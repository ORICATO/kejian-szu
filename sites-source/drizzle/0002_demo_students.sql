CREATE TABLE demo_students (
  alias TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id)
);
