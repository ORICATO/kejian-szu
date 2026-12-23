import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, client } from './helpers.js';
import { seed } from '../server/db/seed.js';
import { openDatabase } from '../server/db/database.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { apiCopy } from '../public/js/i18n/api-messages.js';
import { copy } from '../public/js/i18n/catalog.js';

test('T23 · API 错误和推荐原因保留中文并包含稳定翻译键与参数', async (t) => {
  const { guest, login } = await fixture(t, { withPhotos: false });
  const user = await login(1);
  const missing = await guest.get('/posts/900000', 404);
  assert.equal(missing.messageKey, 'unavailable');
  assert.equal(missing.message, '动态不存在或已不可见');
  const error = await user('POST', '/posts/33/comments', { body: ' ' }, 400);
  assert.equal(error.messageKey, 'minMax');
  assert.equal(error.messageParams.field, 'fieldComment');
  const picks = await user.get('/recommendations');
  assert.ok(picks.items.some((p) => p.reasonKey === 'matched' && p.reasonParams.tag === '摄影'));
  for (const p of picks.items) assert.ok(p.reason && copy[p.reasonKey]);
  for (const pair of Object.values({ ...copy, ...apiCopy })) {
    assert.ok(pair.length === 2 && pair.every((t) => t.length));
    assert.deepEqual((pair[0].match(/{\w+}/g) || []).sort(), (pair[1].match(/{\w+}/g) || []).sort());
  }
});

test('T23 · 英文图文和纯文字共存、真实登录和话题精确匹配', async (t) => {
  const { url, db, guest } = await fixture(t, { withPhotos: false });
  const first = await guest.get('/posts');
  assert.ok(
    first.items.some((p) => p.author.nickname === 'Emily Chen'),
    'English posts must be visible on the first page',
  );
  assert.ok(first.items.some((p) => p.author.nickname === '林禾'));
  assert.equal(db.prepare('SELECT count(*) n FROM posts').get().n, 58);
  assert.equal(db.prepare('SELECT count(*) n FROM comments').get().n, 53);
  assert.equal(db.prepare('SELECT count(*) n FROM post_media').get().n, 49);
  assert.equal((await guest.get('/auth/me')).englishDemo, '20260011');
  for (const [i, nickname] of ['Emily Chen', 'Daniel Wilson', 'Sophie Lee'].entries()) {
    const user = client(url);
    const { user: me } = await user('POST', '/auth/login', {
      studentNo: String(20260011 + i),
      password: 'Campus@2026',
    });
    assert.equal(me.nickname, nickname);
    assert.equal(me.role, 'student');
    const posts = (await user.get('/posts?scope=author&authorId=' + me.id)).items;
    assert.equal(posts.filter((p) => !p.media.length).length, 2);
    assert.equal(posts.filter((p) => p.media.length).length, [2, 1, 2][i]);
    for (const p of posts) {
      assert.equal(p.visibility, 'public');
      assert.doesNotMatch(p.body, /\p{Script=Han}/u);
      assert.ok(p.commentCount >= 1);
      assert.ok(
        (await user.get('/search?q=' + encodeURIComponent('#' + p.tags[0]))).items.some(
          (item) => item.id === p.id,
        ),
      );
    }
    assert.equal(
      (await user.get('/search?type=users&q=' + encodeURIComponent(nickname.toLowerCase()))).items[0].id,
      me.id,
    );
  }
});
test('T23 · 旧库补入、学号冲突、并发重跑与已有内容保护', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kejian-seed-test-'));
  const db = openDatabase(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  db.exec("INSERT INTO migrations VALUES('sample-v1',1234567890000)");
  const person = db
    .prepare(
      "INSERT INTO users(student_no,password_hash,recovery_hash,nickname,created_at,last_active_at) VALUES(?, 'old','old','原用户',1,1)",
    )
    .run('20260011').lastInsertRowid;
  db.prepare(
    "INSERT INTO posts(author_id,body,visibility,created_at,updated_at) VALUES(?,'现有内容','private',1,1)",
  ).run(person);
  await Promise.all([seed(db), seed(db)]);
  assert.equal(db.prepare('select count(*) n from users').get().n, 4);
  assert.equal(db.prepare('select count(*) n from posts').get().n, 7);
  assert.equal(db.prepare('select count(*) n from posts where author_id=?').get(person).n, 1);
  assert.equal(db.prepare('select nickname from users where id=?').get(person).nickname, '原用户');
  assert.equal(
    db.prepare('select student_no from users where nickname=?').get('Emily Chen').student_no,
    '20269001',
  );
  db.exec("UPDATE posts SET body='修改后' WHERE id=2");
  assert.equal(await seed(db), false);
  assert.equal(db.prepare('select body from posts where id=2').get().body, '修改后');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
