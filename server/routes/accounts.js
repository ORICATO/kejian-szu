import { Router } from 'express';
import { settings } from '../config.js';
import { englishDemoSQL } from '../db/english.js';
import { transaction } from '../db/database.js';
import { attachSession, endSession, establish } from '../middleware/session.js';
import {
  check,
  forbidden,
  HttpError,
  password,
  requireRole,
  studentNumber,
  tags,
  text,
  numeric,
} from '../services/validation.js';
import { info, profile, setInterests, trackVisit, updateProfile } from '../services/users.js';
import { hashSecret, recoveryCode, verifySecret } from '../services/password.js';
import { receive, decodeImage, saveImage } from '../services/media.js';

export function accounts(db, dir) {
  const router = Router();
  const byNumber = db.prepare('SELECT * FROM users WHERE student_no=?');
  router.use(attachSession(db));
  router.get('/auth/me', (req, res) => {
    const id = req.user?.id;
    res.json({
      user: id ? info(db, id, id) : null,
      englishDemo: db.prepare(englishDemoSQL).get()?.student_no,
      ...(!req.app.locals.publicOrigin && { localAdmin: { studentNo: '90000001', password: 'Admin@2026' } }),
    });
  });
  router.post('/auth/register', receive('avatar', settings.maxAvatar), async (req, res) => {
    const data = req.body || {};
    const number = studentNumber(data.studentNo);
    const pass = password(data.password, data.confirmPassword);
    const nickname = text(data.nickname, 'nickname', '昵称', 2, 16);
    const bio = text(data.bio ?? '', 'bio', '简介', 0, 120);
    const interests = tags(data.interests ?? [], 'interests');
    const ensureNew = () => {
      if (byNumber.get(number))
        throw new HttpError(409, 'DUPLICATE', '这个学号已经注册，请直接登录', 'studentNo');
    };
    ensureNew();
    const avatar = req.file ? await decodeImage(req.file, 'avatar', 'avatar') : null;
    const recovery = recoveryCode();
    const [passwordHash, recoveryHash] = await Promise.all([hashSecret(pass), hashSecret(recovery)]);
    const id = transaction(db, () => {
      ensureNew();
      const now = Date.now();
      const uid = db
        .prepare(
          `INSERT INTO users(student_no,password_hash,recovery_hash,nickname,bio,created_at,last_active_at)
        VALUES(?,?,?,?,?,?,?)`,
        )
        .run(number, passwordHash, recoveryHash, nickname, bio, now, now).lastInsertRowid;
      setInterests(db, uid, interests);
      if (avatar)
        db.prepare('UPDATE users SET avatar_id=? WHERE id=?').run(
          saveImage(db, dir, uid, 'avatar', avatar),
          uid,
        );
      establish(db, req, res, uid);
      return uid;
    });
    res.status(201).json({ user: info(db, id, id), recoveryCode: recovery });
  });
  router.post('/auth/login', async (req, res) => {
    const data = req.body || {};
    const number = studentNumber(data.studentNo);
    const row = byNumber.get(number);
    if (req.app.locals.publicOrigin && row?.role === 'admin') forbidden('管理员账号不可用');
    const invalid = () => {
      throw new HttpError(401, 'INVALID_CREDENTIALS', '学号或密码不正确', 'password');
    };
    if (
      !row ||
      typeof data.password !== 'string' ||
      data.password.length > 128 ||
      !(await verifySecret(data.password, row.password_hash))
    )
      invalid();
    const current = byNumber.get(number);
    if (current.password_hash !== row.password_hash) invalid();
    if (current.status === 'banned') forbidden('账号已封禁，请联系管理员');
    establish(db, req, res, row.id, data.remember === true);
    res.json({ user: info(db, row.id, row.id) });
  });
  router.post('/auth/logout', (req, res) => {
    endSession(db, req, res);
    res.sendStatus(204);
  });
  router.post('/auth/recover', async (req, res) => {
    const data = req.body || {};
    const row = byNumber.get(studentNumber(data.studentNo));
    const pass = password(data.newPassword, data.confirmPassword, 'newPassword');
    const recovery = text(data.recoveryCode, 'recoveryCode', '恢复码', 1, 80);
    if (req.app.locals.publicOrigin && (row?.role === 'admin' || recovery.startsWith('KEJIAN-RESET-')))
      forbidden();
    const msg = '学号或恢复码不正确，或恢复码已失效';
    check(row && (await verifySecret(recovery, row.recovery_hash)), msg, 'recoveryCode');
    const newCode = recoveryCode();
    const [ph, rh] = await Promise.all([hashSecret(pass), hashSecret(newCode)]);
    transaction(db, () => {
      const result = db
        .prepare('UPDATE users SET password_hash=?,recovery_hash=? WHERE id=? AND recovery_hash=?')
        .run(ph, rh, row.id, row.recovery_hash);
      check(result.changes === 1, msg, 'recoveryCode');
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.id);
    });
    if (req.user?.id === row.id) endSession(db, req, res);
    res.json({ recoveryCode: newCode });
  });
  router.get('/users/:id', (req, res) => res.json(profile(db, numeric(req.params.id), requireRole(req))));
  router.post('/users/:id/visits', (req, res) =>
    res.json(trackVisit(db, numeric(req.params.id), requireRole(req))),
  );
  router.patch('/me', (req, res) => res.json(updateProfile(db, requireRole(req), req.body || {})));
  return router;
}
