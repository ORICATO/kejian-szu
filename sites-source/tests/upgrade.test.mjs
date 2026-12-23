import test from 'node:test';
import assert from 'node:assert/strict';
import { local } from '../scripts/local.mjs';
import app from '../dist/server/index.js';
test('Existing D1 installation can upgrade once without reusing accounts or resetting posts', async (t) => {
  const env = local();
  t.after(() => env.close());
  const db = env.sqlite;
  db.exec("INSERT INTO seed_batches VALUES('sample-v1',1650000000000)");
  db.exec(
    "INSERT INTO users(student_no,password_hash,recovery_hash,nickname,created_at,last_active_at) VALUES('20260011','unchanged','unchanged','Old account',100,100)",
  );
  db.exec(
    "INSERT INTO posts(author_id,body,visibility,created_at,updated_at) VALUES(1,'Original text','public',1,1)",
  );
  const open = async () => {
    const r = await app.fetch(new Request('https://preview.test/api/auth/me'), env, {});
    assert.equal(r.status, 200);
    return r.json();
  };
  const states = await Promise.all([open(), open(), open()]);
  assert.ok(states.every((s) => s.englishDemo === '20269001'));
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 4);
  assert.equal(db.prepare('SELECT count(*) n FROM posts').get().n, 7);
  assert.equal(db.prepare('SELECT count(*) n FROM posts WHERE author_id=1').get().n, 1);
  assert.equal(db.prepare('SELECT nickname FROM users WHERE id=1').get().nickname, 'Old account');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
