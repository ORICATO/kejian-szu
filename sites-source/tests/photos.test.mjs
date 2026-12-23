import test from 'node:test';
import assert from 'node:assert/strict';
import { local } from '../scripts/local.mjs';
import app from '../dist/server/index.js';
test('Legacy D1 data survives parallel photo-seeding requests and every preview has a protected full image', async (t) => {
  const env = local();
  t.after(() => env.close());
  const db = env.sqlite;
  const run = (path) => app.fetch(new Request('https://example.test/api/' + path), env, {});
  db.exec("INSERT INTO seed_batches VALUES('sample-v1',1700000000000),('sample-en-v1',1700000001000)");
  for (let i = 1; i <= 8; i++)
    db.prepare(
      "INSERT INTO users(student_no,nickname,created_at,last_active_at,password_hash,recovery_hash) VALUES(?, ?, 1, 1, 'foo','bar')",
    ).run('2026000' + i, 'User' + i);
  for (const [i, key] of ['emily', 'daniel', 'sophie'].entries()) {
    const id = db
      .prepare(
        "INSERT INTO users(student_no,nickname,created_at,last_active_at,password_hash,recovery_hash) VALUES(?, ?, 1, 1, 'foo','bar')",
      )
      .run('2026001' + (i + 1), key).lastInsertRowid;
    db.prepare('INSERT INTO demo_students(alias,user_id) VALUES(?,?)').run(key, id);
  }
  db.exec(
    "INSERT INTO posts(id,author_id,body,created_at,updated_at,visibility) VALUES(500,1,'Unchanged',3,3,'public')",
  );
  const responses = await Promise.all([run('posts'), run('posts'), run('hot')]);
  for (const r of responses) assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT count(*) n FROM posts').get().n, 20);
  assert.equal(db.prepare('SELECT body FROM posts WHERE id=500').get().body, 'Unchanged');
  const files = db
    .prepare(
      'SELECT m.id,m.size,p.author_id,m.owner_id FROM post_media pm JOIN media m ON pm.media_id=m.id JOIN posts p ON p.id=pm.post_id',
    )
    .all();
  assert.equal(files.length, 49);
  for (const m of files) {
    assert.equal(m.owner_id, m.author_id);
    const large = await run('media/' + m.id),
      small = await run('media/' + m.id + '?size=small');
    assert.equal(large.status, 200);
    assert.equal(small.status, 200);
    assert.equal((await large.arrayBuffer()).byteLength, m.size);
    assert.ok((await small.arrayBuffer()).byteLength < m.size);
  }
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
