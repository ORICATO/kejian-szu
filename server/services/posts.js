import { transaction } from '../db/database.js';
import { settings } from '../config.js';
import {
  check,
  forbidden,
  HttpError,
  missing,
  numeric,
  pageOptions,
  scope,
  tags,
  text,
} from './validation.js';
import { detail, readPosts, readable, sourceVisible } from './feed.js';
import { student } from './users.js';
import { tokenHash } from './password.js';

function submission(db, uid, key, digest) {
  if (key === undefined) return null;
  check(typeof key === 'string' && /^[a-zA-Z0-9_-]{16,80}$/.test(key), '提交编号无效');
  const row = db.prepare('SELECT * FROM submissions WHERE user_id=? AND request_key=?').get(uid, key);
  if (!row) return null;
  if (digest && digest !== row.digest)
    throw new HttpError(409, 'REUSED_KEY', '这次提交的内容已变化，请重新提交');
  // Re-fetch under the current viewer's permissions. Do not retain response bodies in receipts.
  const post = detail(db, uid, row.post_id);
  if (!row.comment_id) return post;
  const comment = db
    .prepare('SELECT id,body,created_at AS createdAt FROM comments WHERE id=? AND author_id=?')
    .get(row.comment_id, uid);
  if (!comment) missing();
  return commentResult(db, uid, post, comment);
}
export function receipt(db, uid, key) {
  return submission(db, uid, key) || missing('未找到提交记录');
}
function remember(db, uid, key, digest, postId, commentId = null) {
  if (key) db.prepare('INSERT INTO submissions VALUES(?,?,?,?,?)').run(uid, key, digest, postId, commentId);
}
function commentResult(db, uid, post, comment) {
  const person = student(db, uid);
  const author = {
    id: uid,
    nickname: person.nickname,
    avatarUrl: person.avatar_id ? '/api/media/' + person.avatar_id : null,
  };
  return { comment: { ...comment, author }, commentCount: post.commentCount, post };
}

function setAttachments(db, uid, id, list) {
  check(Array.isArray(list) && list.length <= settings.maxMedia, '每条动态最多 9 张图片', 'media');
  const ids = list.map((value) => numeric(value));
  check(new Set(ids).size === ids.length, '不能重复添加图片', 'media');
  const lookup = db.prepare(`SELECT pm.post_id FROM media m LEFT JOIN post_media pm ON pm.media_id=m.id
    WHERE m.id=? AND m.owner_id=? AND m.purpose='post'`);
  for (const key of ids) {
    const row = lookup.get(key, uid);
    check(
      row && (row.post_id === null || row.post_id === id),
      '有图片已被使用、过期或不属于当前账号',
      'media',
    );
  }
  db.prepare('DELETE FROM post_media WHERE post_id=?').run(id);
  const add = db.prepare('INSERT INTO post_media(post_id,media_id,position) VALUES(?,?,?)');
  ids.forEach((key, i) => add.run(id, key, i));
}
function setTopics(db, id, values) {
  const clean = tags(values);
  db.prepare('DELETE FROM post_tags WHERE post_id=?').run(id);
  for (const value of clean) db.prepare('INSERT INTO post_tags VALUES(?,?)').run(id, value);
}

export function savePost(db, uid, data, { editId, sourceId, key } = {}) {
  return transaction(db, () => {
    const digest = key && tokenHash(JSON.stringify(['post', sourceId, data]));
    const prior = submission(db, uid, key, digest);
    if (prior) return prior;
    const old = editId ? readable(db, uid, editId) : null;
    if (old && old.author_id !== uid) forbidden('只能编辑自己的动态');
    if (old && old.version !== data.version)
      throw new HttpError(409, 'VERSION', '动态已被修改，请重新加载再编辑');
    const source = old?.source_id || sourceId;
    if (source) {
      const row = readable(db, uid, source);
      check(
        row.author_id !== uid && !row.source_id && row.visibility === 'public',
        '只能转发其他同学的公开原创动态',
      );
      check(!data.tags?.length && !data.mediaIds?.length, '转发仅支持附言和可见范围');
    }
    const body = text(
      data.body ?? old?.body ?? '',
      'body',
      source ? '附言' : '正文',
      source ? 0 : 1,
      source ? 200 : 1000,
    );
    const visibility = scope(data.visibility ?? old?.visibility ?? student(db, uid).default_visibility);
    const now = Date.now();
    let id = editId;
    if (old) {
      db.prepare('UPDATE posts SET body=?,visibility=?,updated_at=?,version=version+1 WHERE id=?').run(
        body,
        visibility,
        now,
        id,
      );
    } else {
      id = db
        .prepare(
          `INSERT INTO posts(author_id,body,visibility,source_id,created_at,updated_at)
        VALUES(?,?,?,?,?,?)`,
        )
        .run(uid, body, visibility, source || null, now, now).lastInsertRowid;
    }
    if (!source && data.tags !== undefined) setTopics(db, id, data.tags);
    if (!source && data.mediaIds !== undefined) setAttachments(db, uid, id, data.mediaIds);
    remember(db, uid, key, digest, id);
    return detail(db, uid, id);
  });
}

export function removePost(db, uid, id) {
  // A hidden repost's author may still remove their reference, without reading the original.
  const row = db.prepare('SELECT author_id FROM posts WHERE id=? AND deleted_at IS NULL').get(id);
  if (!row) missing();
  if (row.author_id !== uid) {
    readable(db, uid, id);
    forbidden('只有作者可以删除这条动态');
  }
  db.prepare('UPDATE posts SET deleted_at=? WHERE id=?').run(Date.now(), id);
}
export function hiddenReposts(db, uid) {
  const items = db
    .prepare(
      `SELECT p.id,p.created_at AS createdAt FROM posts p
    WHERE p.author_id=? AND p.deleted_at IS NULL AND NOT ${sourceVisible}
    ORDER BY p.created_at DESC,p.id DESC`,
    )
    .all(uid);
  return { items, nextCursor: null };
}
export function toggle(db, uid, id, kind, on) {
  const table = kind === 'like' ? 'likes' : 'favorites';
  return transaction(db, () => {
    readable(db, uid, id);
    if (on) db.prepare(`INSERT OR IGNORE INTO ${table} VALUES(?,?,?)`).run(uid, id, Date.now());
    else db.prepare(`DELETE FROM ${table} WHERE user_id=? AND post_id=?`).run(uid, id);
    return detail(db, uid, id);
  });
}
export function favorites(db, uid, query) {
  const cursor = pageOptions(query);
  return readPosts(db, uid, {
    join: 'JOIN favorites f ON f.post_id=p.id AND f.user_id=:viewer',
    time: 'f.created_at',
    sort: 'f.created_at DESC,p.id DESC',
    cursor,
    limit: cursor.size,
    ids: query.ids,
  });
}
export function reply(db, uid, id, data, key) {
  return transaction(db, () => {
    const digest = key && tokenHash(JSON.stringify(['comment', id, data]));
    const prior = submission(db, uid, key, digest);
    if (prior) return prior;
    readable(db, uid, id);
    const body = text(data.body, 'body', '评论', 1, 300);
    const now = Date.now();
    const commentId = db
      .prepare('INSERT INTO comments(post_id,author_id,body,created_at) VALUES(?,?,?,?)')
      .run(id, uid, body, now).lastInsertRowid;
    remember(db, uid, key, digest, id, commentId);
    return commentResult(db, uid, detail(db, uid, id), { id: commentId, body, createdAt: now });
  });
}
