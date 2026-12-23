import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from '../config.js';

// Only synchronous SQLite statements belong inside a transaction. Decode files and hash passwords first.
export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(dir = dataDir) {
  mkdirSync(join(dir, 'uploads'), { recursive: true });
  const db = new DatabaseSync(join(dir, 'demo.sqlite'));
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
  transaction(db, () => {
    const current = db.prepare('PRAGMA user_version').get().user_version;
    if (current > 3) throw new Error('数据版本较新，请使用对应的程序版本');
    if (current === 0) {
      db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES(?,?)').run('schema-v1', Date.now());
      db.exec('PRAGMA user_version=1');
    }
    if (current < 2) {
      db.exec(`CREATE TABLE submissions (
        user_id INTEGER NOT NULL REFERENCES users(id),
        request_key TEXT NOT NULL, digest TEXT NOT NULL,
        post_id INTEGER NOT NULL REFERENCES posts(id),
        comment_id INTEGER REFERENCES comments(id),
        PRIMARY KEY(user_id,request_key)
      )`);
      db.prepare('INSERT INTO migrations VALUES(?,?)').run('submission-receipts', Date.now());
      db.exec('PRAGMA user_version=2');
    }
    if (current < 3) {
      db.exec(
        'CREATE TABLE demo_students(alias TEXT PRIMARY KEY,user_id INTEGER NOT NULL UNIQUE REFERENCES users(id))',
      );
      db.exec('PRAGMA user_version=3');
    }
  });
  return db;
}
