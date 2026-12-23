import { check, missing, numeric, page, pageOptions, requireRole, viewer } from './validation.js';
import { settings } from '../config.js';
import { enrichMedia } from '../db/photo-stories.js';
import photoIndex from '../db/photo-index.json' with { type: 'json' };

// One visibility predicate for listings, detail, comments, albums, media, search and recommendations.
// A repost never grants extra access to a source that is no longer public.
export const sourceVisible = `(p.source_id IS NULL OR EXISTS(
  SELECT 1 FROM posts src WHERE src.id=p.source_id AND src.deleted_at IS NULL
  AND src.visibility='public' AND src.source_id IS NULL))`;
export const visible = `p.deleted_at IS NULL AND ${sourceVisible} AND (
  p.visibility='public' OR p.author_id=:viewer OR (
    p.visibility='friends' AND EXISTS(
      SELECT 1 FROM follows WHERE follower_id=:viewer AND followee_id=p.author_id
    ) AND EXISTS(
      SELECT 1 FROM follows WHERE follower_id=p.author_id AND followee_id=:viewer
    )
  )
)`;

export function readable(db, uid, id) {
  const row = db.prepare(`SELECT p.* FROM posts p WHERE p.id=:id AND ${visible}`).get({ id, viewer: uid });
  return row || missing();
}

export const avatarUrl = (id) => (id ? '/api/media/' + id : null);
export const publicAuthor = (row) => ({
  id: row.author_id,
  nickname: row.nickname,
  avatarUrl: avatarUrl(row.avatar_id),
});

const select = `SELECT p.id,p.author_id,p.body,p.visibility,p.source_id,p.created_at,p.updated_at,p.version,
  u.nickname,u.avatar_id,
  EXISTS(SELECT 1 FROM follows WHERE follower_id=:viewer AND followee_id=p.author_id) AS following,
  EXISTS(SELECT 1 FROM likes WHERE user_id=:viewer AND post_id=p.id) AS liked,
  EXISTS(SELECT 1 FROM favorites WHERE user_id=:viewer AND post_id=p.id) AS favorite,
  (SELECT count(*) FROM likes WHERE post_id=p.id) AS like_count,
  (SELECT count(*) FROM comments WHERE post_id=p.id) AS comment_count,
  (SELECT count(*) FROM posts r WHERE r.source_id=p.id AND ${visible.replaceAll('p.', 'r.')}) AS repost_count`;
const base = ' FROM posts p JOIN users u ON u.id=p.author_id ';
const order = 'p.created_at DESC,p.id DESC';

function collect(db, rows, uid) {
  const result = new Map();
  if (!rows.length) return result;
  const sourceIds = [...new Set(rows.map((r) => r.source_id).filter(Boolean))];
  const sources = sourceIds.length
    ? db
        .prepare(
          `${select} ${base} WHERE ${visible}
    AND p.id IN (SELECT value FROM json_each(:ids))`,
        )
        .all({ viewer: uid, ids: JSON.stringify(sourceIds) })
    : [];
  for (const r of [...sources, ...rows]) {
    const mine = uid === r.author_id;
    result.set(r.id, {
      id: r.id,
      author: { ...publicAuthor(r), following: Boolean(r.following) },
      body: r.body,
      visibility: r.visibility,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      likeCount: r.like_count,
      commentCount: r.comment_count,
      repostCount: r.repost_count,
      liked: Boolean(r.liked),
      favorite: Boolean(r.favorite),
      mine,
      canRepost: Boolean(uid && !mine && !r.source_id && r.visibility === 'public'),
      media: [],
      tags: [],
      source: null,
    });
  }
  const ids = JSON.stringify([...result.keys()]);
  for (const r of db
    .prepare(
      'SELECT post_id,tag FROM post_tags WHERE post_id IN (SELECT value FROM json_each(?)) ORDER BY rowid',
    )
    .all(ids)) {
    result.get(r.post_id).tags.push(r.tag);
  }
  const photos = db
    .prepare(
      `SELECT pm.post_id,m.id,m.external_url,m.storage_key FROM post_media pm JOIN media m ON m.id=pm.media_id
    WHERE pm.post_id IN (SELECT value FROM json_each(?)) ORDER BY pm.position`,
    )
    .all(ids);
  for (const m of photos) result.get(m.post_id).media.push(enrichMedia(m, photoIndex));
  for (const r of rows) if (r.source_id) result.get(r.id).source = result.get(r.source_id);
  return result;
}

// SQL fragments and ordering come only from the fixed query builders here, never from a client.
export function readPosts(
  db,
  uid,
  {
    where = '1',
    params = {},
    sort = order,
    limit = settings.batch,
    join = '',
    time = 'p.created_at',
    cursor,
    ids,
  } = {},
) {
  if (ids !== undefined) {
    check(typeof ids === 'string' && ids.split(',').length <= settings.maxPage, '一次最多读取 50 条动态');
    params.ids = JSON.stringify(ids.split(',').map((s) => numeric(s)));
    where = '(' + where + ') AND p.id IN (SELECT value FROM json_each(:ids))';
    limit = settings.maxPage;
  }
  const next = cursor?.stamp !== undefined;
  const args = { viewer: uid, ...params, limit: limit + 1 };
  if (next) Object.assign(args, { stamp: cursor.stamp, lastId: cursor.lastId });
  const rows = db
    .prepare(
      `${select}, ${time} AS sort_time ${base} ${join} WHERE ${visible} AND (${where})
    ${next ? `AND (${time},p.id)<(:stamp,:lastId)` : ''}
    ORDER BY ${sort} LIMIT :limit`,
    )
    .all(args);
  const data = page(rows, limit, (r) => r.sort_time);
  const map = collect(db, data.items, uid);
  return { ...data, items: data.items.map((r) => map.get(r.id)) };
}
export function detail(db, uid, id) {
  const result = readPosts(db, uid, { where: 'p.id=:id', params: { id }, limit: 1 });
  return result.items[0] || missing();
}
export function feed(db, req) {
  const uid = viewer(req);
  const query = req.query;
  const { scope = 'all', afterId, ids } = query;
  check(['all', 'following', 'author'].includes(scope), '未知的动态视图');
  const params = {};
  let where = '1';
  if (scope !== 'all') requireRole(req);
  if (scope === 'following')
    where = 'EXISTS(SELECT 1 FROM follows WHERE follower_id=:viewer AND followee_id=p.author_id)';
  if (scope === 'author') {
    where = 'p.author_id=:authorId';
    params.authorId = numeric(query.authorId);
  }
  if (afterId !== undefined) {
    params.afterId = numeric(afterId, 0);
    let newer = 'p.id>:afterId';
    if (query.asOf !== undefined) {
      params.asOf = numeric(query.asOf, 0);
      where += ' AND p.created_at>=:asOf';
    } else if (params.afterId) {
      // Appended examples can be older than the post with the preceding ID.
      const anchor = db
        .prepare(`SELECT p.created_at FROM posts p WHERE p.id=:id AND ${visible}`)
        .get({ id: params.afterId, viewer: uid });
      if (anchor) {
        params.fromTime = anchor.created_at;
        newer = '(p.created_at,p.id)>(:fromTime,:afterId)';
      }
    }
    const latest = db
      .prepare(
        `SELECT count(*) OVER () AS count,p.id AS latestId
      FROM posts p WHERE ${visible} AND ${where} AND ${newer} ORDER BY p.created_at DESC,p.id DESC LIMIT 1`,
      )
      .get({ viewer: uid, ...params });
    return latest || { count: 0, latestId: params.afterId };
  }
  const cursor = pageOptions(query);
  const asOf = Date.now();
  return { ...readPosts(db, uid, { where, params, limit: cursor.size, cursor, ids }), asOf };
}
export function hot(db, uid, excludeSelf = false) {
  const result = readPosts(db, uid, {
    where: `p.visibility='public' AND p.source_id IS NULL${excludeSelf ? ' AND p.author_id<>:viewer' : ''}`,
    sort: 'like_count DESC,comment_count DESC,' + order,
    limit: settings.suggestions,
  });
  return { items: result.items };
}

export function comments(db, uid, id, query) {
  readable(db, uid, id);
  const { stamp = 0, lastId = 0, size } = pageOptions(query);
  const rows = db
    .prepare(
      `SELECT c.id,c.body,c.author_id,c.created_at,u.nickname,u.avatar_id
    FROM comments c JOIN users u ON u.id=c.author_id WHERE c.post_id=?
    AND (c.created_at,c.id)>(?,?) ORDER BY c.created_at,c.id LIMIT ?`,
    )
    .all(id, stamp, lastId, size + 1);
  return page(
    rows.map((r) => ({ id: r.id, body: r.body, createdAt: r.created_at, author: publicAuthor(r) })),
    size,
  );
}
