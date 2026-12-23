// An optimistic assertion in a D1 batch. A failed CHECK rolls the whole batch back.
const writeGuard = (db, condition, ...values) =>
  db.statement(
    'INSERT OR REPLACE INTO write_guards(ok) SELECT CASE WHEN (' + condition + ') THEN 1 ELSE 0 END',
    ...values,
  );
const postVisible = (db, id, uid) =>
  writeGuard(db, `EXISTS(SELECT 1 FROM posts p WHERE p.id=:id AND ${visible})`, { id, viewer: uid });

async function mediaUpload(db, env, req, uid) {
  const { purpose, file, externalUrl } = req.body;
  check(['avatar', 'post'].includes(purpose), '请选择图片用途', 'purpose');
  if (externalUrl !== undefined) {
    check(
      purpose === 'post' && !file && typeof externalUrl === 'string' && externalUrl.length <= 2048,
      '请输入有效的 HTTPS 图片链接',
      'externalUrl',
    );
    let url;
    try {
      url = new URL(externalUrl);
    } catch {
      check(false, '请输入有效的 HTTPS 图片链接', 'externalUrl');
    }
    check(
      url.protocol === 'https:' && !url.username && !url.password,
      '仅支持不含登录凭据的 HTTPS 图片链接',
      'externalUrl',
    );
    const row = await db
      .prepare(
        "INSERT INTO media(owner_id,purpose,external_url,created_at) VALUES(?,'post',?,?) RETURNING id",
      )
      .get(uid, url.href, Date.now());
    return { id: row.id, url: url.href };
  }
  const image = await uploadObject(env, file, purpose, 'file');
  try {
    const row = await db
      .prepare(
        `INSERT INTO media(owner_id,purpose,storage_key,mime,size,created_at)
      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?) RETURNING id`,
      )
      .get(uid, purpose, image.key, image.mime, image.size, Date.now(), req.session, Date.now());
    if (!row) throw new HttpError(401, 'SESSION_CHANGED', '账号状态已变化，请重新登录');
    return { id: row.id, url: '/api/media/' + row.id };
  } catch (e) {
    await env.BUCKET.delete(image.key);
    throw e;
  }
}
async function cleanupMedia(db, env) {
  const cutoff = Date.now() - 86400_000;
  const rows = await db
    .prepare(
      `DELETE FROM media WHERE id IN (SELECT m.id FROM media m
    WHERE m.created_at<? AND (m.storage_key IS NULL OR m.storage_key NOT LIKE 'sample/%')
    AND NOT EXISTS(SELECT 1 FROM users WHERE avatar_id=m.id)
    AND NOT EXISTS(SELECT 1 FROM post_media WHERE media_id=m.id) LIMIT 10) RETURNING storage_key`,
    )
    .all(cutoff);
  await Promise.all(rows.filter((r) => r.storage_key).map((r) => env.BUCKET.delete(r.storage_key)));
}
async function receipt(db, uid, key, digest) {
  check(typeof key === 'string' && /^[a-zA-Z0-9_-]{16,80}$/.test(key), '提交编号无效');
  const row = await db.prepare('SELECT * FROM submissions WHERE user_id=? AND request_key=?').get(uid, key);
  if (!row) return null;
  if (digest && row.digest !== digest)
    throw new HttpError(409, 'REUSED_KEY', '这次提交的内容已变化，请重新提交');
  const post = await detail(db, uid, row.post_id);
  if (!row.comment_id) return post;
  const comment = await db
    .prepare(
      `SELECT c.id,c.body,c.created_at,c.author_id,u.avatar_id,u.nickname
    FROM comments c JOIN users u ON u.id=c.author_id WHERE c.id=? AND c.author_id=?`,
    )
    .get(row.comment_id, uid);
  if (!comment) missing();
  return {
    comment: {
      id: comment.id,
      body: comment.body,
      createdAt: comment.created_at,
      author: publicAuthor(comment),
    },
    commentCount: post.commentCount,
    post,
  };
}
async function save(db, uid, req, { edit, origin, comment } = {}) {
  const data = req.body;
  const key = req.request.headers.get('Idempotency-Key') || crypto.randomUUID();
  const hash = await digestString(JSON.stringify([req.path, data]));
  if (!edit) {
    const previous = await receipt(db, uid, key, hash);
    if (previous) return previous;
  }
  const now = Date.now();
  const plan = [
    writeGuard(
      db,
      'EXISTS(SELECT 1 FROM sessions WHERE user_id=? AND token_hash=? AND expires_at>?)',
      uid,
      req.session,
      now,
    ),
  ];
  if (comment) {
    await readable(db, uid, comment);
    const body = text(data.body, 'body', '评论', 1, 300);
    plan.push(postVisible(db, comment, uid));
    plan.push(
      db.statement(
        'INSERT INTO comments(post_id,author_id,body,created_at) VALUES(?,?,?,?)',
        comment,
        uid,
        body,
        now,
      ),
    );
    plan.push(
      db.statement(
        `INSERT INTO submissions VALUES(?,?,?,?,(SELECT max(id) FROM comments WHERE author_id=? AND post_id=?))`,
        uid,
        key,
        hash,
        comment,
        uid,
        comment,
      ),
    );
  } else {
    const old = edit ? await readable(db, uid, edit) : null;
    if (old && old.author_id !== uid) forbidden('只能编辑自己的动态');
    if (old && old.version !== data.version)
      throw new HttpError(409, 'VERSION', '动态已被修改，请重新加载再编辑');
    const source = old?.source_id || origin;
    if (source) {
      const row = await readable(db, uid, source);
      check(
        row.author_id !== uid && !row.source_id && row.visibility === 'public',
        '只能转发其他同学的公开原创动态',
      );
      check(!data.tags?.length && !data.mediaIds?.length, '转发仅支持附言和可见范围');
      plan.push(
        writeGuard(
          db,
          "EXISTS(SELECT 1 FROM posts WHERE id=? AND visibility='public' AND deleted_at IS NULL AND source_id IS NULL)",
          source,
        ),
      );
    }
    const body = text(
      data.body ?? old?.body ?? '',
      'body',
      source ? '附言' : '正文',
      source ? 0 : 1,
      source ? 200 : 1000,
    );
    const vis = scope(data.visibility ?? old?.visibility ?? (await student(db, uid)).default_visibility);
    if (edit) {
      plan.push(
        writeGuard(
          db,
          'EXISTS(SELECT 1 FROM posts WHERE id=? AND author_id=? AND version=? AND deleted_at IS NULL)',
          edit,
          uid,
          data.version,
        ),
      );
      plan.push(
        db.statement(
          'UPDATE posts SET body=?,visibility=?,updated_at=?,version=version+1 WHERE id=?',
          body,
          vis,
          now,
          edit,
        ),
      );
    } else {
      plan.push(
        db.statement(
          'INSERT INTO posts(author_id,body,visibility,source_id,created_at,updated_at) VALUES(?,?,?,?,?,?)',
          uid,
          body,
          vis,
          source || null,
          now,
          now,
        ),
      );
      // The D1 batch is atomic. No other writer can add a post before the ID is captured.
      plan.push(
        db.statement(
          'INSERT INTO submissions VALUES(?,?,?,(SELECT max(id) FROM posts),NULL)',
          uid,
          key,
          hash,
        ),
      );
    }
    const target = edit ? '?' : '(SELECT post_id FROM submissions WHERE user_id=? AND request_key=?)';
    const targetParams = edit ? [edit] : [uid, key];
    if (!source && data.tags !== undefined) {
      const clean = tags(data.tags);
      if (edit) plan.push(db.statement('DELETE FROM post_tags WHERE post_id=?', edit));
      for (const tag of clean)
        plan.push(db.statement(`INSERT INTO post_tags VALUES(${target},?)`, ...targetParams, tag));
    }
    if (!source && data.mediaIds !== undefined) {
      check(Array.isArray(data.mediaIds) && data.mediaIds.length <= 9, '每条动态最多 9 张图片', 'media');
      const ids = data.mediaIds.map((v) => numeric(v));
      check(new Set(ids).size === ids.length, '不能重复添加图片', 'media');
      if (ids.length) {
        const condition = `(SELECT count(*) FROM media m LEFT JOIN post_media pm ON m.id=pm.media_id
          WHERE m.owner_id=? AND m.purpose='post' AND m.id IN (SELECT value FROM json_each(?))
          AND (pm.post_id IS NULL OR pm.post_id=?))=?`;
        const params = [uid, JSON.stringify(ids), edit || 0, ids.length];
        check(
          (await db.prepare('SELECT ' + condition + ' AS valid').get(...params)).valid,
          '有图片已被使用、过期或不属于当前账号',
          'media',
        );
        plan.push(writeGuard(db, condition, ...params));
      }
      if (edit) plan.push(db.statement('DELETE FROM post_media WHERE post_id=?', edit));
      ids.forEach((id, pos) =>
        plan.push(db.statement(`INSERT INTO post_media VALUES(${target},?,?)`, ...targetParams, id, pos)),
      );
    }
  }
  try {
    await db.batch(plan);
  } catch (e) {
    if (!edit) {
      const recorded = await receipt(db, uid, key, hash);
      if (recorded) return recorded;
    }
    if (edit || comment || origin) await readable(db, uid, edit || comment || origin);
    if (edit) throw new HttpError(409, 'VERSION', '动态已被修改，请重新加载再编辑');
    if (String(e).includes('constraint')) throw new HttpError(409, 'CONFLICT', '内容已变化，请刷新后重试');
    throw e;
  }
  return edit ? detail(db, uid, edit) : receipt(db, uid, key, hash);
}
async function mutatePost(db, req, id, action) {
  const uid = requireRole(req);
  const method = req.method;
  if (action === '' && method === 'DELETE') {
    const row = await db.prepare('SELECT author_id FROM posts WHERE id=? AND deleted_at IS NULL').get(id);
    if (!row) missing();
    if (row.author_id !== uid) {
      await readable(db, uid, id);
      forbidden('只有作者可以删除这条动态');
    }
    await db.prepare('UPDATE posts SET deleted_at=? WHERE id=? AND author_id=?').run(Date.now(), id, uid);
    req.status = 204;
    return null;
  }
  if (action === '' && method === 'PATCH') return save(db, uid, req, { edit: id });
  if (method === 'POST' && ['reposts', 'comments'].includes(action)) {
    req.status = 201;
    return save(db, uid, req, action === 'comments' ? { comment: id } : { origin: id });
  }
  const row = await readable(db, uid, id);
  if (method === 'POST' && action === 'views') {
    if (row.author_id === uid || row.source_id) return { recorded: false };
    await db.batch([
      db.statement(
        'INSERT INTO view_history VALUES(?,?,?) ON CONFLICT(user_id,post_id) DO UPDATE SET viewed_at=excluded.viewed_at',
        uid,
        id,
        Date.now(),
      ),
      db.statement(
        `DELETE FROM view_history WHERE user_id=? AND post_id NOT IN
        (SELECT post_id FROM view_history WHERE user_id=? ORDER BY viewed_at DESC,rowid DESC LIMIT ?)`,
        uid,
        uid,
        settings.history,
      ),
    ]);
    return { recorded: true };
  }
  if (['like', 'favorite'].includes(action) && ['PUT', 'DELETE'].includes(method)) {
    const table = action === 'like' ? 'likes' : 'favorites';
    if (method === 'PUT')
      await db
        .prepare(
          `INSERT OR IGNORE INTO ${table} SELECT :viewer,p.id,:now FROM posts p WHERE p.id=:id AND ${visible}`,
        )
        .run({ viewer: uid, now: Date.now(), id });
    else await db.prepare(`DELETE FROM ${table} WHERE user_id=? AND post_id=?`).run(uid, id);
    return detail(db, uid, id);
  }
  missing('接口不存在');
}
async function visitOrFollow(db, req, id, action) {
  const uid = requireRole(req);
  await student(db, id);
  if (action === 'visits' && req.method === 'POST') {
    if (id !== uid)
      await db
        .prepare("INSERT OR IGNORE INTO profile_visits VALUES(?,?,date('now','+8 hours'))")
        .run(id, uid);
    return { visits: (await db.prepare('SELECT count(*) n FROM profile_visits WHERE owner_id=?').get(id)).n };
  }
  if (action === 'follow' && ['PUT', 'DELETE'].includes(req.method)) {
    check(uid !== id, '不能关注自己');
    if (req.method === 'PUT')
      await db.prepare('INSERT OR IGNORE INTO follows VALUES(?,?,?)').run(uid, id, Date.now());
    else await db.prepare('DELETE FROM follows WHERE follower_id=? AND followee_id=?').run(uid, id);
    const [target, me] = await Promise.all([info(db, id, uid), info(db, uid, uid)]);
    return { ...target, myFollowingCount: me.followingCount };
  }
  missing();
}
