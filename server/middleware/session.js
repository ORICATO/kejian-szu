import { settings } from '../config.js';
import { token, tokenHash } from '../services/password.js';
import { HttpError } from '../services/validation.js';

const attrs = { httpOnly: true, sameSite: 'lax', path: '/' };
function sessionOptions(req) {
  const origin = req.app.locals.publicOrigin;
  return origin
    ? { name: '__Host-kejian_session', attrs: { ...attrs, secure: true }, prefix: origin + '\0' }
    : { name: 'kejian_session', attrs, prefix: '' };
}

export function attachSession(db) {
  const find = db.prepare(`SELECT u.id,u.role,u.last_active_at FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.status='active'`);
  return (req, res, next) => {
    const { name, attrs: options, prefix } = sessionOptions(req);
    const value = (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(name + '='));
    if (value) {
      req.sessionHash = tokenHash(prefix + value.slice(name.length + 1));
      req.user = find.get(req.sessionHash, Date.now());
      if (prefix && req.user?.role === 'admin') req.user = null;
      if (!req.user) res.clearCookie(name, options);
    }
    const uid = req.user?.id || 0;
    res.set('X-Kejian-User', String(uid));
    // A second tab may have switched accounts while this tab still shows the old form.
    if (req.get('X-Acting-User') !== undefined && String(uid) !== req.get('X-Acting-User')) {
      throw new HttpError(401, 'SESSION_CHANGED', '账号状态已变化，请刷新后重试');
    }
    if (
      uid &&
      req.get('X-Background') !== '1' &&
      !req.path.startsWith('/media/') &&
      Date.now() - req.user.last_active_at >= 60000
    ) {
      db.prepare('UPDATE users SET last_active_at=? WHERE id=?').run(Date.now(), uid);
    }
    next();
  };
}

export function establish(db, req, res, id, remember = false) {
  const { name, attrs: options, prefix } = sessionOptions(req);
  const now = Date.now();
  const duration = (remember ? settings.rememberHours : settings.sessionHours) * 3600_000;
  const sid = token();
  if (req.sessionHash) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.sessionHash);
  db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(
    tokenHash(prefix + sid),
    id,
    now + duration,
    Number(remember),
    now,
  );
  db.prepare('UPDATE users SET last_active_at=? WHERE id=?').run(now, id);
  res
    .set('X-Kejian-User', String(id))
    .cookie(name, sid, { ...options, ...(remember ? { maxAge: duration } : {}) });
}

export function endSession(db, req, res) {
  const { name, attrs: options } = sessionOptions(req);
  if (req.sessionHash) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.sessionHash);
  res.set('X-Kejian-User', '0').clearCookie(name, options);
}
