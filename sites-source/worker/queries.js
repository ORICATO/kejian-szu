// One visibility predicate for listings, detail, comments, albums, media, search and recommendations.
// A repost never grants extra access to a source that is no longer public.
const sourceVisible = `(p.source_id IS NULL OR EXISTS(
  SELECT 1 FROM posts src WHERE src.id=p.source_id AND src.deleted_at IS NULL
  AND src.visibility='public' AND src.source_id IS NULL))`;
const visible = `p.deleted_at IS NULL AND ${sourceVisible} AND (
  p.visibility='public' OR p.author_id=:viewer OR (
    p.visibility='friends' AND EXISTS(
      SELECT 1 FROM follows WHERE follower_id=:viewer AND followee_id=p.author_id
    ) AND EXISTS(
      SELECT 1 FROM follows WHERE follower_id=p.author_id AND followee_id=:viewer
    )
  )
)`;

async function readable(db, uid, id) {
  const row = await db
    .prepare(`SELECT p.* FROM posts p WHERE p.id=:id AND ${visible}`)
    .get({ id, viewer: uid });
  return row || missing();
}

const avatarUrl = (id) => (id ? '/api/media/' + id : null);
const publicAuthor = (row) => ({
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

async function collect(db, rows, uid) {
  const result = new Map();
  if (!rows.length) return result;
  const sourceIds = [...new Set(rows.map((r) => r.source_id).filter(Boolean))];
  const sources = sourceIds.length
    ? await db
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
  for (const r of await db
    .prepare(
      'SELECT post_id,tag FROM post_tags WHERE post_id IN (SELECT value FROM json_each(?)) ORDER BY rowid',
    )
    .all(ids)) {
    result.get(r.post_id).tags.push(r.tag);
  }
  const photos = await db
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
async function readPosts(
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
  const rows = await db
    .prepare(
      `${select}, ${time} AS sort_time ${base} ${join} WHERE ${visible} AND (${where})
    ${next ? `AND (${time},p.id)<(:stamp,:lastId)` : ''}
    ORDER BY ${sort} LIMIT :limit`,
    )
    .all(args);
  const data = page(rows, limit, (r) => r.sort_time);
  const map = await collect(db, data.items, uid);
  return {
    ...data,
    items: data.items.map((r) => map.get(r.id)).filter((item, i) => !data.items[i].source_id || item.source),
  };
}
async function detail(db, uid, id) {
  const result = await readPosts(db, uid, { where: 'p.id=:id', params: { id }, limit: 1 });
  return result.items[0] || missing();
}
async function feed(db, req) {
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
      const anchor = await db
        .prepare(`SELECT p.created_at FROM posts p WHERE p.id=:id AND ${visible}`)
        .get({ id: params.afterId, viewer: uid });
      if (anchor) {
        params.fromTime = anchor.created_at;
        newer = '(p.created_at,p.id)>(:fromTime,:afterId)';
      }
    }
    const latest = await db
      .prepare(
        `SELECT count(*) OVER () AS count,p.id AS latestId
      FROM posts p WHERE ${visible} AND ${where} AND ${newer} ORDER BY p.created_at DESC,p.id DESC LIMIT 1`,
      )
      .get({ viewer: uid, ...params });
    return latest || { count: 0, latestId: params.afterId };
  }
  const cursor = pageOptions(query);
  const asOf = Date.now();
  return { ...(await readPosts(db, uid, { where, params, limit: cursor.size, cursor, ids })), asOf };
}
async function hot(db, uid, excludeSelf = false) {
  const result = await readPosts(db, uid, {
    where: `p.visibility='public' AND p.source_id IS NULL${excludeSelf ? ' AND p.author_id<>:viewer' : ''}`,
    sort: 'like_count DESC,comment_count DESC,' + order,
    limit: settings.suggestions,
  });
  return { items: result.items };
}

async function comments(db, uid, id, query) {
  await readable(db, uid, id);
  const { stamp = 0, lastId = 0, size } = pageOptions(query);
  const rows = await db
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

async function student(db, id) {
  const row = await db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!row) missing('未找到该同学');
  if (row.role !== 'student') forbidden();
  return row;
}
async function info(db, id, uid) {
  const row = await db
    .prepare(
      `SELECT u.*,
    (SELECT count(*) FROM follows WHERE follower_id=u.id) AS following_count,
    (SELECT count(*) FROM follows WHERE followee_id=u.id) AS follower_count,
    EXISTS(SELECT 1 FROM follows WHERE follower_id=:uid AND followee_id=u.id) AS following,
    EXISTS(SELECT 1 FROM follows WHERE follower_id=u.id AND followee_id=:uid) AS follows_back,
    (SELECT count(*) FROM profile_visits WHERE owner_id=u.id) AS visits
    FROM users u WHERE u.id=:id`,
    )
    .get({ id, uid });
  if (!row) missing('用户不存在');
  const self = id === uid;
  if (!self && row.role === 'admin') missing('用户不存在');
  const interests = (
    await db.prepare('SELECT tag FROM interests WHERE user_id=? ORDER BY rowid').all(id)
  ).map((r) => r.tag);
  return {
    id,
    nickname: row.nickname,
    avatarUrl: avatarUrl(row.avatar_id),
    bio: row.bio,
    interests,
    followers: row.follower_count,
    followingCount: row.following_count,
    following: !!row.following,
    followsBack: !!row.follows_back,
    friends: !!(row.following && row.follows_back),
    visits: row.visits,
    lastActiveAt: row.last_active_at,
    ...(self ? { studentNo: row.student_no, role: row.role, defaultVisibility: row.default_visibility } : {}),
  };
}

async function profile(db, id, uid) {
  const person = await info(db, id, uid);
  const photos = await db
    .prepare(
      `SELECT p.id AS postId,m.id,m.external_url,m.storage_key
    FROM posts p JOIN post_media pm ON p.id=pm.post_id JOIN media m ON m.id=pm.media_id
    WHERE p.author_id=:id AND p.source_id IS NULL AND ${visible}
    ORDER BY p.created_at DESC,p.id DESC,pm.position`,
    )
    .all({ id, viewer: uid });
  person.album = photos.map((m) => ({ postId: m.postId, ...enrichMedia(m, photoIndex) }));
  return person;
}

async function search(db, req) {
  const type = req.query.type ?? 'posts';
  check(type === 'users' || type === 'posts', '请选择搜索范围');
  const q = text(req.query.q ?? '', 'q', '关键词', 0, 40);
  if (type === 'users') requireRole(req);
  if (!q) return { items: [], nextCursor: null };
  const cursor = pageOptions(req.query);
  const uid = viewer(req);
  if (type === 'users') {
    const rows = await db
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

async function recommendations(db, uid) {
  const interest = new Set(
    (await db.prepare('SELECT tag FROM interests WHERE user_id=?').all(uid)).map((r) => r.tag),
  );
  const history = new Set(
    (await db.prepare('SELECT post_id FROM view_history WHERE user_id=?').all(uid)).map((r) => r.post_id),
  );
  // Rank lightweight topic lists, then fetch full content only for the selected posts.
  const possible = (
    await db
      .prepare(
        `SELECT p.id,p.created_at,
      (SELECT json_group_array(tag) FROM post_tags WHERE post_id=p.id) AS topics
    FROM posts p WHERE p.source_id IS NULL AND p.author_id<>:viewer AND ${visible}
    ORDER BY p.created_at DESC,p.id DESC`,
      )
      .all({ viewer: uid })
  ).map((r) => ({ id: r.id, tags: JSON.parse(r.topics) }));
  const recent = possible.filter((p) => history.has(p.id));
  const cold = !interest.size && !recent.length;
  const popular = cold ? (await hot(db, uid, true)).items.map((p) => p.id) : [];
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
  const rows = (
    await readPosts(db, uid, {
      where: 'p.id IN (SELECT value FROM json_each(:ids))',
      params: { ids: JSON.stringify(ranked.map((r) => r.id)) },
      limit: settings.suggestions,
    })
  ).items;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    items: ranked
      .filter((x) => byId.has(x.id))
      .map(({ id, score, reason, reasonKey, reasonParams }) => ({
        ...byId.get(id),
        score,
        reason,
        reasonKey,
        reasonParams,
      })),
  };
}

async function hiddenReposts(db, uid) {
  const items = await db
    .prepare(
      `SELECT p.id,p.created_at AS createdAt FROM posts p
    WHERE p.author_id=? AND p.deleted_at IS NULL AND NOT ${sourceVisible}
    ORDER BY p.created_at DESC,p.id DESC`,
    )
    .all(uid);
  return { items, nextCursor: null };
}
async function favorites(db, uid, query) {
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
