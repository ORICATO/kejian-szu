import { Router } from 'express';
import { transaction } from '../db/database.js';
import { student } from '../services/users.js';
import { avatarUrl } from '../services/feed.js';
import { check, numeric, requireRole, text } from '../services/validation.js';

function summary(row) {
  return {
    id: row.id,
    studentNo: row.student_no,
    nickname: row.nickname,
    avatarUrl: avatarUrl(row.avatar_id),
    status: row.status,
    lastActiveAt: row.last_active_at,
  };
}
export function administration(db) {
  const router = Router();
  router.use((req, res, next) => {
    requireRole(req, 'admin');
    next();
  });
  router.get('/users', (req, res) => {
    const q = text(req.query.q ?? '', 'q', '关键词', 0, 40);
    const rows = db
      .prepare(
        `SELECT * FROM users WHERE role='student'
      AND (instr(student_no,?)>0 OR instr(lower(nickname),lower(?))>0) ORDER BY id`,
      )
      .all(q, q);
    res.json({ items: rows.map(summary), nextCursor: null });
  });
  const action = (type) => (req, res) => {
    const id = numeric(req.params.id);
    student(db, id);
    const what = type === 'reset' ? 'reset' : req.body?.status;
    if (type === 'status') check(['active', 'banned'].includes(what), '请选择有效状态', 'status');
    transaction(db, () => {
      if (what === 'reset') {
        db.prepare("UPDATE users SET nickname=?,bio='',avatar_id=NULL WHERE id=?").run('同学' + id, id);
        db.prepare('DELETE FROM interests WHERE user_id=?').run(id);
      } else {
        db.prepare('UPDATE users SET status=? WHERE id=?').run(what, id);
        if (what === 'banned') db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      }
      db.prepare('INSERT INTO admin_actions(admin_id,target_id,action,created_at) VALUES(?,?,?,?)').run(
        req.user.id,
        id,
        what,
        Date.now(),
      );
    });
    res.json(summary(student(db, id)));
  };
  router.patch('/users/:id/status', action('status'));
  router.post('/users/:id/reset-profile', action('reset'));
  return router;
}
