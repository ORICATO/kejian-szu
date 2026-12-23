CREATE TABLE site_owner (
  slot INTEGER PRIMARY KEY CHECK(slot = 1),
  identity_hash TEXT NOT NULL UNIQUE
);
