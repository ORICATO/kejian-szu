CREATE TABLE seed_batches (
  name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  student_no TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','banned')),
  nickname TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  default_visibility TEXT NOT NULL DEFAULT 'public' CHECK(default_visibility IN ('public','friends','private')),
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  remember INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX session_owner ON sessions(user_id);
--> statement-breakpoint
CREATE INDEX session_expiry ON sessions(expires_at);
--> statement-breakpoint
CREATE TABLE interests (
  user_id INTEGER NOT NULL REFERENCES users(id), tag TEXT NOT NULL,
  PRIMARY KEY(user_id,tag)
);
--> statement-breakpoint
CREATE TABLE follows (
  follower_id INTEGER NOT NULL REFERENCES users(id),
  followee_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(follower_id,followee_id),
  CHECK(follower_id <> followee_id)
);
--> statement-breakpoint
CREATE INDEX follows_by_target ON follows(followee_id, follower_id);
--> statement-breakpoint
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK(visibility IN ('public','friends','private')),
  source_id INTEGER REFERENCES posts(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  CHECK(id <> source_id)
);
--> statement-breakpoint
CREATE INDEX feed_order ON posts(created_at DESC,id DESC) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE INDEX author_order ON posts(author_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE INDEX repost_source ON posts(source_id) WHERE source_id IS NOT NULL AND deleted_at IS NULL;
--> statement-breakpoint
CREATE TABLE post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id), tag TEXT NOT NULL,
  PRIMARY KEY(post_id,tag)
);
--> statement-breakpoint
CREATE INDEX by_topic ON post_tags(tag,post_id);
--> statement-breakpoint
CREATE TABLE media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL CHECK(purpose IN ('avatar','post')),
  storage_key TEXT UNIQUE,
  external_url TEXT,
  mime TEXT,
  size INTEGER,
  created_at INTEGER NOT NULL,
  CHECK((storage_key IS NULL) <> (external_url IS NULL))
);
--> statement-breakpoint
CREATE TABLE post_media (
  post_id INTEGER NOT NULL REFERENCES posts(id),
  media_id INTEGER NOT NULL UNIQUE REFERENCES media(id),
  position INTEGER NOT NULL,
  PRIMARY KEY(post_id,position)
);
--> statement-breakpoint
CREATE TABLE likes (
  user_id INTEGER NOT NULL REFERENCES users(id), post_id INTEGER NOT NULL REFERENCES posts(id),
  created_at INTEGER NOT NULL, PRIMARY KEY(user_id,post_id)
);
--> statement-breakpoint
CREATE INDEX likes_for_post ON likes(post_id);
--> statement-breakpoint
CREATE TABLE favorites (
  user_id INTEGER NOT NULL REFERENCES users(id), post_id INTEGER NOT NULL REFERENCES posts(id),
  created_at INTEGER NOT NULL, PRIMARY KEY(user_id,post_id)
);
--> statement-breakpoint
CREATE INDEX favorites_order ON favorites(user_id,created_at DESC,post_id DESC);
--> statement-breakpoint
CREATE TABLE comments (
  id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id),
  author_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX comment_order ON comments(post_id,created_at,id);
--> statement-breakpoint
CREATE TABLE profile_visits (
  owner_id INTEGER NOT NULL REFERENCES users(id), visitor_id INTEGER NOT NULL REFERENCES users(id),
  visit_date TEXT NOT NULL, PRIMARY KEY(owner_id,visitor_id,visit_date),
  CHECK(owner_id <> visitor_id)
);
--> statement-breakpoint
CREATE TABLE view_history (
  user_id INTEGER NOT NULL REFERENCES users(id), post_id INTEGER NOT NULL REFERENCES posts(id),
  viewed_at INTEGER NOT NULL, PRIMARY KEY(user_id,post_id)
);
--> statement-breakpoint
CREATE INDEX history_order ON view_history(user_id,viewed_at DESC);
--> statement-breakpoint
CREATE TABLE admin_actions (
  id INTEGER PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES users(id),
  target_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE submissions (
  user_id INTEGER NOT NULL REFERENCES users(id),
  request_key TEXT NOT NULL, digest TEXT NOT NULL,
  post_id INTEGER NOT NULL REFERENCES posts(id),
  comment_id INTEGER REFERENCES comments(id),
  PRIMARY KEY(user_id,request_key)
);
--> statement-breakpoint
CREATE TABLE write_guards (
  ok INTEGER PRIMARY KEY CHECK(ok=1)
);
