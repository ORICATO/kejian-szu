import { Router } from 'express';
import { join } from 'node:path';
import { sampleDir } from '../config.js';
import { numeric, missing, viewer, requireRole } from '../services/validation.js';
import { recommendations, recordView, search } from '../services/discovery.js';
import { detail, hot, feed, readable, comments } from '../services/feed.js';

export function reads(db, dir) {
  const router = Router();
  router.get('/search', (req, res) => res.json(search(db, req)));
  router.get('/recommendations', (req, res) => res.json(recommendations(db, requireRole(req))));
  router.post('/posts/:id/views', (req, res) =>
    res.json(recordView(db, requireRole(req), numeric(req.params.id))),
  );
  router.get('/posts', (req, res) => res.json(feed(db, req)));
  router.get('/hot', (req, res) => res.json(hot(db, viewer(req))));
  router.get('/posts/:id', (req, res) => res.json(detail(db, viewer(req), numeric(req.params.id))));
  router.get('/posts/:id/comments', (req, res) =>
    res.json(comments(db, viewer(req), numeric(req.params.id), req.query)),
  );
  router.get('/media/:id', (req, res) => {
    const media = db
      .prepare(
        `SELECT m.*,pm.post_id,u.id AS active_avatar FROM media m
      LEFT JOIN post_media pm ON pm.media_id=m.id LEFT JOIN users u ON u.avatar_id=m.id WHERE m.id=?`,
      )
      .get(numeric(req.params.id));
    if (!media) missing('图片不存在');
    if (media.post_id) readable(db, viewer(req), media.post_id);
    else if (!media.active_avatar && media.owner_id !== viewer(req)) missing('图片不可见');
    if (media.external_url) return res.redirect(media.external_url);
    let key = media.storage_key;
    if (key.startsWith('sample/campus/') && req.query.size === 'small')
      key = key.replace(/\.webp$/, '-small.webp');
    const sample = key.startsWith('sample/');
    const root = sample ? sampleDir : join(dir, 'uploads');
    const filename = sample ? key.slice(7) : key;
    res.type(media.mime).sendFile(filename, { root, dotfiles: 'deny', cacheControl: false });
  });
  return router;
}
