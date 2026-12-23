import { Router } from 'express';
import { settings } from '../config.js';
import { check, HttpError, numeric, requireRole } from '../services/validation.js';
import { decodeImage, receive, saveImage } from '../services/media.js';
import { info, student } from '../services/users.js';
import { favorites, hiddenReposts, receipt, removePost, reply, savePost, toggle } from '../services/posts.js';

export function social(db, dir) {
  const router = Router();
  const follow = (on) => (req, res) => {
    const uid = requireRole(req);
    const id = numeric(req.params.id);
    student(db, id);
    check(id !== uid, '不能关注自己');
    if (on) db.prepare('INSERT OR IGNORE INTO follows VALUES(?,?,?)').run(uid, id, Date.now());
    else db.prepare('DELETE FROM follows WHERE follower_id=? AND followee_id=?').run(uid, id);
    const target = info(db, id, uid);
    res.json({ ...target, myFollowingCount: info(db, uid, uid).followingCount });
  };
  router.put('/users/:id/follow', follow(true));
  router.delete('/users/:id/follow', follow(false));

  router.post(
    '/media',
    (req, res, next) => {
      requireRole(req);
      next();
    },
    receive('file', settings.maxImage),
    async (req, res) => {
      const uid = requireRole(req);
      const { purpose, externalUrl } = req.body || {};
      check(['avatar', 'post'].includes(purpose), '请选择图片用途', 'purpose');
      if (externalUrl !== undefined) {
        check(
          purpose === 'post' &&
            !req.file &&
            typeof externalUrl === 'string' &&
            externalUrl.length <= 2048 &&
            URL.canParse(externalUrl),
          '请输入有效的 HTTPS 图片链接',
          'externalUrl',
        );
        const url = new URL(externalUrl);
        check(
          url.protocol === 'https:' && !url.username && !url.password,
          '仅支持不含登录凭据的 HTTPS 图片链接',
          'externalUrl',
        );
        const id = db
          .prepare(`INSERT INTO media(owner_id,purpose,external_url,created_at) VALUES(?,'post',?,?)`)
          .run(uid, url.href, Date.now()).lastInsertRowid;
        return res.status(201).json({ id, url: url.href });
      }
      const bytes = await decodeImage(req.file, purpose);
      if (
        !db
          .prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?')
          .get(req.sessionHash, Date.now())
      ) {
        throw new HttpError(401, 'SESSION_CHANGED', '账号状态已变化，请重新登录');
      }
      const id = saveImage(db, dir, uid, purpose, bytes);
      res.status(201).json({ id, url: '/api/media/' + id });
    },
  );

  router.get('/me/submissions/:key', (req, res) => res.json(receipt(db, requireRole(req), req.params.key)));
  router.post('/posts', (req, res) =>
    res.status(201).json(savePost(db, requireRole(req), req.body || {}, { key: req.get('Idempotency-Key') })),
  );
  router.patch('/posts/:id', (req, res) => {
    res.json(savePost(db, requireRole(req), req.body || {}, { editId: numeric(req.params.id) }));
  });
  router.delete('/posts/:id', (req, res) => {
    removePost(db, requireRole(req), numeric(req.params.id));
    res.sendStatus(204);
  });
  router.post('/posts/:id/reposts', (req, res) => {
    res.status(201).json(
      savePost(db, requireRole(req), req.body || {}, {
        sourceId: numeric(req.params.id),
        key: req.get('Idempotency-Key'),
      }),
    );
  });
  router.get('/me/hidden-reposts', (req, res) => res.json(hiddenReposts(db, requireRole(req))));
  router.get('/me/favorites', (req, res) => res.json(favorites(db, requireRole(req), req.query)));
  for (const kind of ['like', 'favorite']) {
    const handle = (on) => (req, res) =>
      res.json(toggle(db, requireRole(req), numeric(req.params.id), kind, on));
    router
      .route('/posts/:id/' + kind)
      .put(handle(true))
      .delete(handle(false));
  }
  router.post('/posts/:id/comments', (req, res) => {
    res
      .status(201)
      .json(reply(db, requireRole(req), numeric(req.params.id), req.body || {}, req.get('Idempotency-Key')));
  });
  return router;
}
