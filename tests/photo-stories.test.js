import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { fixture } from './helpers.js';
import { seed } from '../server/db/seed.js';

test('T28 · 19 条图文动态绑定 49 张不同照片，英文作者、评论和图片顺序正确', async (t) => {
  const { db, guest } = await fixture(t, { withPhotos: false });
  const count = (table) => db.prepare('SELECT count(*) n FROM ' + table).get().n;
  assert.equal(count('post_media'), 49);
  assert.equal(count('posts'), 58);
  assert.equal(count('comments'), 53);
  const rows = db
    .prepare(
      'SELECT p.id,p.body,p.author_id,count(*) n FROM posts p JOIN post_media pm ON p.id=pm.post_id GROUP BY p.id ORDER BY created_at DESC',
    )
    .all();
  assert.equal(rows.length, 19);
  assert.ok(rows.every((p) => p.n >= 1 && p.n <= 9));
  assert.equal(rows.filter((p) => p.author_id > 9).length, 5);
  const first = (await guest.get('/posts')).items[0];
  assert.match(first.body, /深大 AIGC 协会/);
  assert.equal(first.media.length, 3);
  assert.equal(first.author.nickname, '许夏');
  assert.equal(first.commentCount, 2);
  assert.equal((await guest.get('/posts/' + first.id)).media[1].id, first.media[1].id);
  const keys = db
    .prepare(
      'SELECT storage_key FROM media m JOIN post_media pm ON pm.media_id=m.id WHERE post_id=? ORDER BY position',
    )
    .all(first.id)
    .map((m) => m.storage_key);
  assert.deepEqual(keys, [
    'sample/campus/p1142.webp',
    'sample/campus/p1143.webp',
    'sample/campus/p1141.webp',
  ]);
  assert.equal((await guest.get('/search?q=AIGC')).items[0].id, first.id);
  const before = first.id;
  db.prepare('UPDATE posts SET body=? WHERE id=?').run('用户已编辑', before);
  await seed(db);
  await seed(db);
  assert.equal((await guest.get('/posts/' + before)).body, '用户已编辑');
  assert.equal(count('post_media'), 49);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('T29 · 大图和缩略图都不带原始元数据，定位行已清除，两种尺寸共用权限', async (t) => {
  const { db, guest, login } = await fixture(t, { withPhotos: false });
  const entries = db.prepare("SELECT * FROM media WHERE purpose='post' ORDER BY id").all();
  assert.equal(entries.length, 49);
  const masked = new Set([1139, 1141, 1142, 1143, 1144]);
  for (const row of entries) {
    const id = Number(row.storage_key.match(/p(\d+)\.webp/)[1]);
    for (const small of [false, true]) {
      const bytes = await guest.get('/media/' + row.id + (small ? '?size=small' : ''));
      const img = sharp(Buffer.from(bytes));
      const md = await img.metadata();
      assert.equal(md.format, 'webp');
      assert.ok(!md.exif && !md.iptc && !md.xmp);
      assert.equal(Math.max(md.width, md.height), small ? 530 : 1200);
      if (masked.has(id)) {
        const sx = id === 1143 ? 1440 : 1664;
        const scale = md.width / sx;
        const left = { 1139: 1090, 1141: 1130, 1142: 1098, 1143: 790, 1144: 1130 }[id];
        const top = id === 1143 ? 2044 : 1355;
        const pixels = await img
          .extract({
            left: Math.round(left * scale),
            top: Math.round(top * scale),
            width: Math.floor((sx - left - 15) * scale),
            height: Math.floor(30 * scale),
          })
          .greyscale()
          .raw()
          .toBuffer();
        assert.ok(Math.min(...pixels) > 242, '定位行未清除 ' + id);
      }
    }
  }
  const p = (await guest.get('/posts')).items[0];
  const a = await login(5);
  await a('PATCH', '/posts/' + p.id, { version: 1, visibility: 'private' });
  for (const img of p.media) {
    await guest.get(img.url.slice(4), 404);
    await guest.get(img.thumbnailUrl.slice(4), 404);
    await a.get(img.thumbnailUrl.slice(4));
  }
});
