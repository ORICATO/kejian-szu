import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, client } from './helpers.js';

test('M0 / T01 · 两个会话看到相同公开数据，时间游标无重复，批量查询不返回隐私内容', async (t) => {
  const { db, url, guest } = await fixture(t);
  const first = await guest.get('/posts');
  assert.equal(first.items.length, 10);
  assert.deepEqual((await client(url).get('/posts')).items, first.items);
  const all = [...first.items];
  let cursor = first.nextCursor;
  while (cursor && all.length < 100) {
    const batch = await guest.get('/posts?cursor=' + cursor);
    all.push(...batch.items);
    cursor = batch.nextCursor;
  }
  assert.equal(all.length, 56);
  assert.equal(new Set(all.map((p) => p.id)).size, 56);
  assert.ok(all.every((p, i) => p.visibility === 'public' && (!i || p.createdAt <= all[i - 1].createdAt)));
  assert.match(all[0].body, /深大 AIGC 协会/);
  assert.equal(all[0].author.nickname, '许夏');
  assert.equal(all.find((p) => p.body.startsWith('深大光影征集')).author.nickname, '林禾');
  assert.ok(!JSON.stringify(all).includes('20260001'));
  assert.ok(all.filter((p) => p.source).length === 3);
  const hidden = db.prepare("SELECT id FROM posts WHERE visibility='private'").get().id;
  const batch = await guest.get('/posts?ids=' + all[0].id + ',' + hidden);
  assert.deepEqual(
    batch.items.map((p) => p.id),
    [all[0].id],
  );
  await guest.get('/posts?scope=following', 401);
  await guest.get('/posts?limit=9999', 400);
  await guest.get('/posts?cursor=unknown', 400);
});

test('T01 · 详情与评论、媒体地址受相同的可见性规则保护', async (t) => {
  const { db, guest, url } = await fixture(t);
  const detail = db.prepare("SELECT id FROM posts WHERE body LIKE '深大光影%'").get().id;
  const post = await guest.get('/posts/' + detail);
  assert.equal(post.likeCount, 3);
  assert.equal(post.commentCount, 1);
  assert.equal(post.media.length, 1);
  assert.ok(post.tags.includes('摄影'));
  const comments = await guest.get('/posts/' + detail + '/comments');
  assert.match(comments.items[0].body, /橘子/);
  assert.equal(comments.items[0].author.nickname, '许夏');
  const image = await fetch(url + post.media[0].url);
  assert.equal(image.headers.get('content-type'), 'image/webp');
  assert.match(image.headers.get('cache-control'), /no-store/);
  assert.ok((await image.arrayBuffer()).byteLength > 1000);
  for (const p of db
    .prepare(
      "SELECT p.id,pm.media_id FROM posts p JOIN post_media pm ON p.id=pm.post_id WHERE p.visibility<>'public'",
    )
    .all()) {
    await guest.get('/posts/' + p.id, 404);
    await guest.get('/posts/' + p.id + '/comments', 404);
    await guest.get('/media/' + p.media_id, 404);
  }
  assert.equal((await fetch(url + '/server/db/photos/camera.webp')).status, 404);
});

test('T05 · 热榜以赞数优先、评论破平，同步只报告当前可见的新增', async (t) => {
  const { guest } = await fixture(t);
  const hot = await guest.get('/hot');
  assert.equal(hot.items.length, 5);
  assert.match(hot.items[0].body, /周末球场约局/);
  assert.match(hot.items[1].body, /深大光影征集/);
  const { items } = await guest.get('/posts');
  assert.deepEqual(await guest.get('/posts?afterId=' + items[1].id), { count: 1, latestId: items[0].id });
  assert.equal((await guest.get('/posts?afterId=' + items[0].id)).count, 0);
});
