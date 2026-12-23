import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture, client, form } from './helpers.js';

test('T10 · 发布与评论请求丢失响应时，同一提交只写一次，结果受作者和当前阅读权限控制', async (t) => {
  const { db, login } = await fixture(t);
  const a = await login(1),
    b = await login(2);
  const key = randomUUID();
  const data = { body: '确认过才发布', visibility: 'public' };
  const create = () => a('POST', '/posts', data, 201, { 'Idempotency-Key': key });
  const first = await create(),
    retry = await create();
  assert.equal(first.id, retry.id);
  assert.equal(db.prepare('select count(*) n from posts where body=?').get(data.body).n, 1);
  const receipt = '/me/submissions/' + key;
  assert.equal((await a.get(receipt)).id, first.id);
  await b.get(receipt, 404);
  await a('POST', '/posts', { body: '不同内容' }, 409, { 'Idempotency-Key': key });
  const commentId = randomUUID(),
    path = '/posts/' + first.id;
  const comment = () =>
    b('POST', path + '/comments', { body: '不要重复' }, 201, { 'Idempotency-Key': commentId });
  const r1 = await comment(),
    r2 = await comment();
  assert.equal(r1.comment.id, r2.comment.id);
  assert.equal((await a.get(path)).commentCount, 1);
  const check = '/me/submissions/' + commentId;
  assert.equal((await b.get(check)).comment.body, '不要重复');
  await a('PATCH', path, { version: 1, visibility: 'private' });
  await b.get(check, 404);
  await a('DELETE', path, undefined, 204);
  await a.get(receipt, 404);
});

test('T02 · 并发注册同一学号只有一条成功，过期会话不再能写入', async (t) => {
  const { url, db } = await fixture(t);
  const input = {
    studentNo: '20260777',
    password: 'ExamplePass',
    confirmPassword: 'ExamplePass',
    nickname: '同名同学',
  };
  const res = await Promise.all(
    [0, 1].map(() => fetch(url + '/api/auth/register', { method: 'POST', body: form(input) })),
  );
  assert.deepEqual(res.map((r) => r.status).sort(), [201, 409]);
  assert.equal(db.prepare('select count(*) n from users where student_no=?').get(input.studentNo).n, 1);
  const a = client(url);
  await a.login(1);
  db.exec('UPDATE sessions SET expires_at=1');
  await a('POST', '/posts', { body: '过期会话' }, 401);
});

test('H05 · 互关变化解锁的旧内容不能算作新发布，关联变化后的陌生人访问被拒绝', async (t) => {
  const { login } = await fixture(t);
  const a = await login(1),
    c = await login(3);
  const old = await a.post('之前只有好友能看到的动态', 'friends');
  const snapshot = await c.get('/posts');
  assert.ok(snapshot.asOf > 0);
  assert.ok(!snapshot.items.some((p) => p.id === old.id));
  await a('PUT', '/users/3/follow');
  const path = '/posts?afterId=' + snapshot.items[0].id + '&asOf=' + snapshot.asOf;
  assert.equal((await c.get(path)).count, 0);
  await a.post('之后的动态', 'friends');
  assert.equal((await c.get(path)).count, 1);
  await a('DELETE', '/users/3/follow');
  assert.equal((await c.get(path)).count, 0);
});

test('P01 / P03 · JPEG、PNG 和 WebP 九图顺序、头像归属、评论分页与可见性变更', async (t) => {
  const sharp = (await import('sharp')).default;
  const { guest, login, url } = await fixture(t, { withPhotos: false });
  const [a, b] = await Promise.all([login(1), login(2)]);
  const ids = [];
  const files = ['png', 'jpeg', 'webp'];
  for (let i = 0; i < 9; i++) {
    const format = files[i % files.length];
    const buffer = await sharp({
      create: { width: 24, height: 24, channels: 3, background: { r: i * 18, g: 100, b: 200 } },
    })
      .toFormat(format)
      .toBuffer();
    const file = new File([buffer], 'test.' + format, { type: 'image/' + format });
    const media = await a('POST', '/media', form({ purpose: 'post', file }), 201);
    ids.push(media.id);
  }
  const p = await a.post('九张图', 'public', { mediaIds: ids.toReversed() });
  const path = '/posts/' + p.id;
  assert.deepEqual(
    (await guest.get(path)).media.map((r) => r.id),
    ids.toReversed(),
  );
  for (const image of p.media) {
    const response = await fetch(url + image.url);
    assert.ok(response.ok);
    assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format, 'webp');
  }
  const body = (n) => '第 ' + n + ' 条评论';
  for (let i = 1; i <= 13; i++) await b('POST', path + '/comments', { body: body(i) }, 201);
  const first = await guest.get(path + '/comments');
  const next = await guest.get(path + '/comments?cursor=' + first.nextCursor);
  assert.equal(first.items.length, 10);
  assert.equal(next.nextCursor, null);
  assert.deepEqual(
    [...first.items, ...next.items].map((r) => r.body),
    Array.from({ length: 13 }, (_, i) => body(i + 1)),
  );
  await a('PATCH', path, { version: 1, mediaIds: [ids[0]], visibility: 'friends' });
  await b.get('/media/' + ids[1], 404);
  await guest.get('/media/' + ids[0], 404);
  await b.get('/media/' + ids[0]);
  assert.equal((await b.get('/users/1')).album.filter((photo) => photo.postId === p.id).length, 1);
});

test('S04 / E01 · 附言编辑可更改范围，原文恢复公开仅复原未删除的转发', async (t) => {
  const { guest, login } = await fixture(t);
  const [a, b] = await Promise.all([login(1), login(2)]);
  const post = await a.post('原始内容');
  const path = '/posts/' + post.id;
  const r = await b('POST', path + '/reposts', { body: '转给同学' }, 201);
  const forwarded = '/posts/' + r.id;
  const changed = await b('PATCH', forwarded, { version: 1, body: '改过的附言', visibility: 'friends' });
  assert.equal(changed.source.body, '原始内容');
  await guest.get(forwarded, 404);
  await a('PATCH', path, { version: 1, visibility: 'private' });
  await b.get(forwarded, 404);
  await a('PATCH', path, { version: 2, body: '恢复后正文', visibility: 'public' });
  assert.equal((await b.get(forwarded)).source.body, '恢复后正文');
  await a.get(forwarded);
  assert.equal((await b.get('/me/hidden-reposts')).items.length, 0);
});
