import { settings } from '../config.js';
import { transaction } from '../db/database.js';
import { pageOptions, page, check, requireRole, text, viewer } from './validation.js';
import { avatarUrl, hot, readable, readPosts, visible } from './feed.js';

export function search(db, req) {
  const type = req.query.type ?? 'posts';
  check(type === 'users' || type === 'posts', '请选择搜索范围');
  const q = text(req.query.q ?? '', 'q', '关键词', 0, 40);
  if (type === 'users') requireRole(req);
  if (!q) return { items: [], nextCursor: null };
  const cursor = pageOptions(req.query);
  const uid = viewer(req);
  if (type === 'users') {
    const rows = db
      .prepare(
        `SELECT u.id,u.nickname,u.bio,u.avatar_id,
      (lower(u.nickname)=lower(:q)) AS exact,
      EXISTS(SELECT 1 FROM follows WHERE follower_id=:uid AND followee_id=u.id) AS following
      FROM users u WHERE role='student' AND instr(lower(u.nickname),lower(:q))>0
      AND ((lower(u.nickname)=lower(:q)),u.id)<(:exact,:lastId)
      ORDER BY exact DESC,u.id DESC LIMIT :limit`,
      )
      .all({ q, uid, exact: cursor.stamp ?? 2, lastId: cursor.lastId ?? 0, limit: cursor.size + 1 });
    const result = page(rows, cursor.size, (r) => r.exact);
    result.items = result.items.map((u) => ({
      id: u.id,
      nickname: u.nickname,
      bio: u.bio,
      avatarUrl: avatarUrl(u.avatar_id),
      following: !!u.following,
    }));
    return result;
  }
  const exact = q.startsWith('#');
  const where = exact
    ? 'EXISTS(SELECT 1 FROM post_tags WHERE post_id=p.id AND lower(tag)=lower(:q))'
    : `instr(lower(p.body),lower(:q))>0 OR instr(lower(u.nickname),lower(:q))>0 OR EXISTS(
        SELECT 1 FROM post_tags WHERE post_id=p.id AND instr(lower(tag),lower(:q))>0)`;
  return readPosts(db, uid, {
    where,
    params: { q: exact ? q.slice(1).trim() : q },
    cursor,
    limit: cursor.size,
    ids: req.query.ids,
  });
}

export function recordView(db, uid, id) {
  const post = readable(db, uid, id);
  if (post.author_id === uid || post.source_id) return { recorded: false };
  transaction(db, () => {
    db.prepare(
      `INSERT INTO view_history VALUES(?,?,?)
      ON CONFLICT(user_id,post_id) DO UPDATE SET viewed_at=excluded.viewed_at`,
    ).run(uid, id, Date.now());
    db.prepare(
      `DELETE FROM view_history WHERE user_id=? AND post_id NOT IN (
      SELECT post_id FROM view_history WHERE user_id=? ORDER BY viewed_at DESC,rowid DESC LIMIT ?)`,
    ).run(uid, uid, settings.history);
  });
  return { recorded: true };
}

export function recommendations(db, uid) {
  const interest = new Set(
    db
      .prepare('SELECT tag FROM interests WHERE user_id=?')
      .all(uid)
      .map((r) => r.tag),
  );
  const history = new Set(
    db
      .prepare('SELECT post_id FROM view_history WHERE user_id=?')
      .all(uid)
      .map((r) => r.post_id),
  );
  // Rank lightweight topic lists, then fetch full content only for the selected posts.
  const possible = db
    .prepare(
      `SELECT p.id,p.created_at,
      (SELECT json_group_array(tag) FROM post_tags WHERE post_id=p.id) AS topics
    FROM posts p WHERE p.source_id IS NULL AND p.author_id<>:viewer AND ${visible}
    ORDER BY p.created_at DESC,p.id DESC`,
    )
    .all({ viewer: uid })
    .map((r) => ({ id: r.id, tags: JSON.parse(r.topics) }));
  const recent = possible.filter((p) => history.has(p.id));
  const cold = !interest.size && !recent.length;
  const popular = cold ? hot(db, uid, true).items.map((p) => p.id) : [];
  const ranked = possible
    .map((p) => {
      const matched = p.tags.filter((tag) => interest.has(tag));
      const hits = recent.filter((h) => h.id !== p.id && h.tags.some((tag) => p.tags.includes(tag))).length;
      const score = settings.interestWeight * matched.length + Math.min(hits, settings.historyCap);
      const reason = matched.length
        ? '与你的兴趣“' + matched[0] + '”匹配'
        : hits
          ? '最近看过同类话题'
          : popular.includes(p.id)
            ? '校园热门'
            : '近期发布';
      const priority = cold && popular.includes(p.id) ? popular.length - popular.indexOf(p.id) : score;
      const reasonKey = matched.length
        ? 'matched'
        : hits
          ? 'viewed'
          : popular.includes(p.id)
            ? 'hotReason'
            : 'recent';
      return {
        id: p.id,
        score,
        reason,
        reasonKey,
        reasonParams: matched.length ? { tag: matched[0] } : {},
        priority,
      };
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, settings.suggestions);
  const rows = readPosts(db, uid, {
    where: 'p.id IN (SELECT value FROM json_each(:ids))',
    params: { ids: JSON.stringify(ranked.map((r) => r.id)) },
    limit: settings.suggestions,
  }).items;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    items: ranked.map(({ id, score, reason, reasonKey, reasonParams }) => ({
      ...byId.get(id),
      score,
      reason,
      reasonKey,
      reasonParams,
    })),
  };
}
