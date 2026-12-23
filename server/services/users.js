import { avatarUrl, visible } from './feed.js';
import { enrichMedia } from '../db/photo-stories.js';
import photoIndex from '../db/photo-index.json' with { type: 'json' };
import { check, forbidden, missing, numeric, scope, tags, text } from './validation.js';
import { transaction } from '../db/database.js';

export function student(db, id) {
  const row = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!row) missing('未找到该同学');
  if (row.role !== 'student') forbidden();
  return row;
}
export function info(db, id, uid) {
  const row = db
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
  const interests = db
    .prepare('SELECT tag FROM interests WHERE user_id=? ORDER BY rowid')
    .all(id)
    .map((r) => r.tag);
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

export function profile(db, id, uid) {
  const person = info(db, id, uid);
  const photos = db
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

export function setInterests(db, uid, list) {
  db.prepare('DELETE FROM interests WHERE user_id=?').run(uid);
  const put = db.prepare('INSERT INTO interests VALUES(?,?)');
  for (const name of list) put.run(uid, name);
}

export function updateProfile(db, uid, body) {
  const current = student(db, uid);
  const nickname = text(body.nickname ?? current.nickname, 'nickname', '昵称', 2, 16);
  const bio = text(body.bio ?? current.bio, 'bio', '简介', 0, 120);
  const visibility = scope(body.defaultVisibility ?? current.default_visibility, 'defaultVisibility');
  let avatar = current.avatar_id;
  if (body.avatarId !== undefined) {
    avatar = body.avatarId === null ? null : numeric(body.avatarId);
    if (avatar !== null) {
      check(
        db.prepare("SELECT 1 FROM media WHERE id=? AND purpose='avatar' AND owner_id=?").get(avatar, uid),
        '头像不可用',
        'avatar',
      );
    }
  }
  transaction(db, () => {
    if (body.interests !== undefined) setInterests(db, uid, tags(body.interests, 'interests'));
    db.prepare('UPDATE users SET nickname=?,bio=?,avatar_id=?,default_visibility=? WHERE id=?').run(
      nickname,
      bio,
      avatar,
      visibility,
      uid,
    );
  });
  return info(db, uid, uid);
}

export function trackVisit(db, id, uid) {
  student(db, id);
  if (id !== uid)
    db.prepare(`INSERT OR IGNORE INTO profile_visits VALUES(?,?,date('now','+8 hours'))`).run(id, uid);
  return { visits: db.prepare('SELECT count(*) n FROM profile_visits WHERE owner_id=?').get(id).n };
}
