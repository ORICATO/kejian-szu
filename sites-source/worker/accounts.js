// Public visitors use student personas. Only the platform-verified Site owner can be an administrator.
async function isSiteOwner(db, env, req, claim = false) {
  const identity = req.request.headers.get('oai-authenticated-user-id');
  const email = req.request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  if (!identity || !email || !env.KEJIAN_OWNER_EMAIL || email !== env.KEJIAN_OWNER_EMAIL) return false;
  const hash = await digestString(identity);
  if (claim) await db.prepare('INSERT OR IGNORE INTO site_owner(slot,identity_hash) VALUES(1,?)').run(hash);
  return Boolean(await db.prepare('SELECT 1 FROM site_owner WHERE slot=1 AND identity_hash=?').get(hash));
}
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function digestString(value) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}
async function deriveSecret(value, salt = randomHex(16)) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits']);
  const data = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  );
  return salt + '.' + hex(data);
}
async function matchesSecret(value, stored) {
  if (typeof value !== 'string' || value.length > 128 || !stored) return false;
  const derived = await deriveSecret(value, stored.split('.')[0]);
  let difference = derived.length ^ stored.length;
  for (let i = 0; i < derived.length; i++) difference |= derived.charCodeAt(i) ^ stored.charCodeAt(i);
  return !difference;
}
const recoveryString = () => randomHex(12).toUpperCase().match(/.{6}/g).join('-');
const cookieName = 'kejian_session';
function setCookie(req, session, maxAge) {
  req.cookie =
    cookieName +
    '=' +
    session +
    '; Path=/; HttpOnly; SameSite=Lax' +
    (req.url.protocol === 'https:' ? '; Secure' : '') +
    (maxAge !== null ? '; Max-Age=' + maxAge : '');
}
function scopedSession(req, sid) {
  return digestString((req.request.headers.get('oai-authenticated-user-id') || '') + '|' + sid);
}
async function loadSession(db, req, env) {
  const session = (req.request.headers.get('cookie') || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(cookieName + '='));
  const now = Date.now();
  if (session) {
    req.session = await scopedSession(req, session.slice(cookieName.length + 1));
    req.user = await db
      .prepare(
        `SELECT u.id,u.role,u.last_active_at FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>? AND u.status='active'`,
      )
      .get(req.session, now);
    if (req.user?.role === 'admin' && !(await isSiteOwner(db, env, req))) req.user = null;
    if (!req.user) setCookie(req, '', 0);
  }
  const actor = req.request.headers.get('X-Acting-User');
  if (actor !== null && actor !== String(req.user?.id || 0))
    throw new HttpError(401, 'SESSION_CHANGED', '账号状态已变化，请刷新后重试');
  if (
    req.user &&
    now - req.user.last_active_at >= 60000 &&
    req.request.headers.get('X-Background') !== '1' &&
    !req.path.startsWith('/media/')
  ) {
    await db
      .prepare('UPDATE users SET last_active_at=? WHERE id=? AND last_active_at<=?')
      .run(now, req.user.id, now - 60000);
  }
}
async function signIn(db, req, row, remember) {
  const sid = randomHex(32);
  const stamp = Date.now();
  const duration = (remember ? settings.rememberHours : settings.sessionHours) * 3600;
  const hash = await scopedSession(req, sid);
  const values = await db.batch([
    db.statement('DELETE FROM sessions WHERE token_hash=? OR expires_at<=?', req.session || '', stamp),
    db.statement(
      `INSERT INTO sessions(token_hash,user_id,expires_at,remember,created_at)
      SELECT ?,id,?,?,? FROM users WHERE id=? AND status='active' AND password_hash=?`,
      hash,
      stamp + duration * 1000,
      remember ? 1 : 0,
      stamp,
      row.id,
      row.password_hash,
    ),
    db.statement(
      'UPDATE users SET last_active_at=? WHERE id=? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)',
      stamp,
      row.id,
      hash,
    ),
  ]);
  if (!values[1].meta.changes) forbidden('账号状态已变化，请重新登录');
  setCookie(req, sid, remember ? duration : null);
  return info(db, row.id, row.id);
}
function getStudent(db, num) {
  return db.prepare('SELECT * FROM users WHERE student_no=?').get(num);
}
function avatarOrPost(file, purpose) {
  if (!file || typeof file.arrayBuffer !== 'function') check(false, '请上传有效图片', 'file');
  if (file.size > (purpose === 'avatar' ? settings.maxAvatar : settings.maxImage))
    throw new HttpError(
      413,
      'FILE_SIZE',
      purpose === 'avatar' ? '头像不能超过 2 MB' : '单张图片不能超过 5 MB',
      purpose === 'avatar' ? 'avatar' : 'file',
    );
}
async function uploadObject(env, file, purpose, field) {
  avatarOrPost(file, purpose);
  const bytes = await file.arrayBuffer(),
    a = new Uint8Array(bytes);
  const ascii = (start, end) => String.fromCharCode(...a.slice(start, end));
  let mime;
  if (
    a.length >= 32 &&
    a[0] === 0x89 &&
    ascii(1, 4) === 'PNG' &&
    ascii(12, 16) === 'IHDR' &&
    ascii(a.length - 8, a.length - 4) === 'IEND'
  )
    mime = 'image/png';
  if (a.length >= 32 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' && /^VP8[ LX]$/.test(ascii(12, 16)))
    mime = 'image/webp';
  if (a.length >= 32 && a[0] === 255 && a[1] === 216 && a[2] === 255 && a.at(-2) === 255 && a.at(-1) === 217)
    mime = 'image/jpeg';
  if (!mime || mime !== file.type)
    throw new HttpError(400, 'INVALID_IMAGE', '请使用完整的 JPEG、PNG 或 WebP 图片', field);
  const key = crypto.randomUUID() + '.' + mime.split('/')[1];
  await env.BUCKET.put(key, bytes, { httpMetadata: { contentType: mime } });
  return { key, mime, size: a.length };
}

async function register(db, env, req) {
  const data = req.body;
  const num = studentNumber(data.studentNo);
  const pwd = password(data.password, data.confirmPassword);
  const nickname = text(data.nickname, 'nickname', '昵称', 2, 16);
  const bio = text(data.bio ?? '', 'bio', '简介', 0, 120);
  const interests = tags(data.interests ?? [], 'interests');
  const duplicate = () => {
    throw new HttpError(409, 'DUPLICATE', '这个学号已经注册，请直接登录', 'studentNo');
  };
  if (await getStudent(db, num)) duplicate();
  const recoveryCode = recoveryString();
  const [pwHash, codeHash] = await Promise.all([deriveSecret(pwd), deriveSecret(recoveryCode)]);
  const image = data.avatar ? await uploadObject(env, data.avatar, 'avatar', 'avatar') : null;
  const now = Date.now();
  const items = [
    db.statement(
      `INSERT INTO users(student_no,password_hash,recovery_hash,nickname,bio,created_at,last_active_at) VALUES(?,?,?,?,?,?,?)`,
      num,
      pwHash,
      codeHash,
      nickname,
      bio,
      now,
      now,
    ),
  ];
  for (const name of interests)
    items.push(db.statement('INSERT INTO interests SELECT id,? FROM users WHERE student_no=?', name, num));
  if (image) {
    items.push(
      db.statement(
        `INSERT INTO media(owner_id,purpose,storage_key,mime,size,created_at)
      SELECT id,'avatar',?,?,?,? FROM users WHERE student_no=?`,
        image.key,
        image.mime,
        image.size,
        now,
        num,
      ),
    );
    items.push(
      db.statement(
        'UPDATE users SET avatar_id=(SELECT id FROM media WHERE storage_key=?) WHERE student_no=?',
        image.key,
        num,
      ),
    );
  }
  try {
    await db.batch(items);
  } catch (e) {
    if (image) await env.BUCKET.delete(image.key);
    if (await getStudent(db, num)) duplicate();
    throw e;
  }
  const row = await getStudent(db, num);
  const user = await signIn(db, req, row, false);
  return { user, recoveryCode };
}
async function authenticate(db, env, req) {
  const data = req.body;
  switch (req.method + ' ' + req.path) {
    case 'GET /auth/me':
      return {
        user: req.user ? await info(db, req.user.id, req.user.id) : null,
        englishDemo: (await db.prepare(englishDemoSQL).get())?.student_no,
      };
    case 'POST /auth/register':
      req.status = 201;
      return register(db, env, req);
    case 'POST /auth/owner': {
      if (!(await isSiteOwner(db, env, req, true))) forbidden('只有站点所有者可以进入管理台');
      const account = await db
        .prepare("SELECT * FROM users WHERE role='admin' AND status='active' ORDER BY id LIMIT 1")
        .get();
      if (!account) forbidden('管理员账号不可用');
      return { user: await signIn(db, req, account, false) };
    }
    case 'POST /auth/login': {
      const account = await getStudent(db, studentNumber(data.studentNo));
      if (account?.role === 'admin') forbidden('管理员请使用站点所有者登录');
      if (!account || !(await matchesSecret(data.password, account.password_hash)))
        throw new HttpError(401, 'INVALID_CREDENTIALS', '学号或密码不正确', 'password');
      if (account.status === 'banned') forbidden('账号已封禁，请联系管理员');
      return { user: await signIn(db, req, account, data.remember === true) };
    }
    case 'POST /auth/logout':
      if (req.session) await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.session);
      setCookie(req, '', 0);
      req.status = 204;
      return null;
    case 'POST /auth/recover': {
      const account = await getStudent(db, studentNumber(data.studentNo));
      if (account?.role === 'admin') forbidden('管理员请使用站点所有者登录');
      const pwd = password(data.newPassword, data.confirmPassword, 'newPassword');
      const code = text(data.recoveryCode, 'recoveryCode', '恢复码', 1, 80);
      const message = '学号或恢复码不正确，或恢复码已失效';
      check(account && (await matchesSecret(code, account.recovery_hash)), message, 'recoveryCode');
      const recoveryCode = recoveryString();
      const [ph, rh] = await Promise.all([deriveSecret(pwd), deriveSecret(recoveryCode)]);
      const [result] = await db.batch([
        db.statement(
          'UPDATE users SET password_hash=?,recovery_hash=? WHERE id=? AND recovery_hash=?',
          ph,
          rh,
          account.id,
          account.recovery_hash,
        ),
        db.statement(
          'DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND recovery_hash=?)',
          account.id,
          account.id,
          rh,
        ),
      ]);
      check(result.meta.changes === 1, message, 'recoveryCode');
      if (req.user?.id === account.id) setCookie(req, '', 0);
      return { recoveryCode };
    }
    default:
      missing('接口不存在');
  }
}

async function editProfile(db, uid, body) {
  const row = await student(db, uid);
  const nickname = text(body.nickname ?? row.nickname, 'nickname', '昵称', 2, 16);
  const bio = text(body.bio ?? row.bio, 'bio', '简介', 0, 120);
  const audience = scope(body.defaultVisibility ?? row.default_visibility, 'defaultVisibility');
  let avatar = row.avatar_id;
  if (body.avatarId !== undefined) {
    avatar = body.avatarId === null ? null : numeric(body.avatarId);
    if (avatar !== null)
      check(
        await db
          .prepare("SELECT 1 FROM media WHERE id=? AND purpose='avatar' AND owner_id=?")
          .get(avatar, uid),
        '头像不可用',
        'avatar',
      );
  }
  const plan = [
    db.statement(
      'UPDATE users SET nickname=?,bio=?,avatar_id=?,default_visibility=? WHERE id=?',
      nickname,
      bio,
      avatar,
      audience,
      uid,
    ),
  ];
  if (body.interests !== undefined) {
    const interests = tags(body.interests, 'interests');
    plan.push(db.statement('DELETE FROM interests WHERE user_id=?', uid));
    for (const n of interests) plan.push(db.statement('INSERT INTO interests VALUES(?,?)', uid, n));
  }
  await db.batch(plan);
  return info(db, uid, uid);
}
async function management(db, req) {
  const admin = requireRole(req, 'admin');
  const summary = (row) => ({
    id: row.id,
    studentNo: row.student_no,
    nickname: row.nickname,
    avatarUrl: avatarUrl(row.avatar_id),
    status: row.status,
    lastActiveAt: row.last_active_at,
  });
  if (req.method === 'GET' && req.path === '/admin/users') {
    const q = text(req.query.q ?? '', 'q', '关键词', 0, 40);
    const rows = await db
      .prepare(
        `SELECT * FROM users WHERE role='student'
      AND (instr(student_no,?)>0 OR instr(lower(nickname),lower(?))>0) ORDER BY id`,
      )
      .all(q, q);
    return { items: rows.map(summary), nextCursor: null };
  }
  const match = req.path.match(/^\/admin\/users\/(\d+)\/(status|reset-profile)$/);
  if (!match) missing();
  const id = numeric(match[1]);
  await student(db, id);
  const plan = [];
  let action;
  if (req.method === 'POST' && match[2] === 'reset-profile') {
    action = 'reset';
    plan.push(db.statement("UPDATE users SET nickname=?,bio='',avatar_id=NULL WHERE id=?", '同学' + id, id));
    plan.push(db.statement('DELETE FROM interests WHERE user_id=?', id));
  } else if (req.method === 'PATCH' && match[2] === 'status') {
    action = req.body.status;
    check(['active', 'banned'].includes(action), '请选择有效状态', 'status');
    plan.push(db.statement('UPDATE users SET status=? WHERE id=?', action, id));
    if (action === 'banned') plan.push(db.statement('DELETE FROM sessions WHERE user_id=?', id));
  } else missing();
  plan.push(
    db.statement(
      'INSERT INTO admin_actions(admin_id,target_id,action,created_at) VALUES(?,?,?,?)',
      admin,
      id,
      action,
      Date.now(),
    ),
  );
  await db.batch(plan);
  return summary(await student(db, id));
}
