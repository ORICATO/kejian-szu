import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { fixture, form, photo } from './helpers.js';

test('T03 · 取关立即撤销权限，关注与取关均不重复计数，好友再次互关后恢复', async (t) => {
  const { db, guest, login } = await fixture(t);
  const a = await login(1),
    b = await login(2),
    c = await login(3);
  const before = await b.get('/users/1');
  const own = await a.get('/posts?scope=author&authorId=1');
  const friends = own.items.find((p) => p.visibility === 'friends');
  const secret = own.items.find((p) => p.visibility === 'private');
  const path = '/posts/' + friends.id;
  const follow = '/users/1/follow';
  const following = async () => (await b.get('/posts?scope=following')).items;
  assert.ok((await following()).some((p) => p.id === friends.id));
  await c.get(path, 404);
  await b.get('/posts/' + secret.id, 404);
  await guest('PUT', follow, {}, 401);
  await a('PUT', follow, {}, 400);
  await b('DELETE', follow);
  await b('DELETE', follow);
  assert.equal((await a.get('/users/1')).followers, before.followers - 1);
  assert.ok(!(await following()).some((p) => p.author.id === 1));
  assert.equal((await b.get('/users/1')).album.length, 2);
  await b.get(path, 404);
  await b.get('/media/' + friends.media[0].id, 404);
  for (const [method, action] of [
    ['PUT', 'like'],
    ['PUT', 'favorite'],
    ['POST', 'comments'],
  ]) {
    await b(method, path + '/' + action, { body: '不应写入' }, 404);
  }
  assert.equal(db.prepare("SELECT count(*) n FROM comments WHERE body='不应写入'").get().n, 0);
  assert.equal((await b('PUT', follow)).friends, true);
  await b('PUT', follow);
  assert.equal((await b.get('/users/1')).followers, before.followers);
  assert.equal((await b.get(path)).id, friends.id);
});

test('T04 · 图文、外链、三档范围、编辑保留互动，禁止改删他人内容', async (t) => {
  const { login, guest, url } = await fixture(t);
  const [a, b, c, admin] = await Promise.all([login(1), login(2), login(3), login(9)]);
  const media = await a('POST', '/media', form({ file: photo(), purpose: 'post' }), 201);
  const externalUrl = 'https://example.org/campus.jpg';
  const link = await a('POST', '/media', { externalUrl, purpose: 'post' }, 201);
  await b.get('/media/' + media.id, 404);
  const p = await a.post('  公开图文  ', 'public', {
    tags: [' #摄影', '摄影', '学 习'],
    mediaIds: [link.id, media.id],
  });
  assert.equal(p.body, '公开图文');
  assert.deepEqual(p.tags, ['摄影', '学 习']);
  assert.deepEqual(
    p.media.map((m) => m.id),
    [link.id, media.id],
  );
  assert.equal(p.media[0].url, externalUrl);
  const path = '/posts/' + p.id;
  const file = '/media/' + media.id;
  assert.equal((await fetch(url + '/api' + file)).status, 200);
  assert.equal((await guest.get('/posts')).items[0].id, p.id);
  for (const [method, route] of [
    ['PUT', '/like'],
    ['PUT', '/favorite'],
    ['POST', '/comments'],
    ['POST', '/reposts'],
  ]) {
    await guest(method, path + route, {}, 401);
    await admin(method, path + route, {}, 403);
  }
  await b('PUT', path + '/like');
  await b('POST', path + '/comments', { body: ' 喜欢！ ' }, 201);
  await b('PATCH', path, { version: 1, body: '替换' }, 403);
  await admin('DELETE', path, undefined, 403);
  const edited = await a('PATCH', path, {
    version: 1,
    body: '改过的正文',
    visibility: 'friends',
    mediaIds: [media.id],
    tags: ['自习'],
  });
  assert.equal(edited.id, p.id);
  assert.equal(edited.createdAt, p.createdAt);
  assert.equal(edited.version, 2);
  assert.equal(edited.likeCount, 1);
  assert.equal(edited.commentCount, 1);
  assert.equal((await b.get(path + '/comments')).items[0].body, '喜欢！');
  await guest.get(path, 404);
  await c.get(path, 404);
  await b.get(file);
  await c.get(file, 404);
  await a('PATCH', path, { body: '过期窗口', version: 1 }, 409);
  assert.equal((await a.get(path)).body, '改过的正文');
  await a('PATCH', path, { version: 2, visibility: 'private' });
  await b.get(path, 404);
  await b.get(file, 404);
  await a.get(path);
  await a('DELETE', path, undefined, 204);
  await a.get(path, 404);
  await a.get(file, 404);
  await a.get(path + '/comments', 404);
});

test('T05 · 互动切换、热榜换位、跨账号新内容提示按可见性统计', async (t) => {
  const { login, guest } = await fixture(t);
  const a = await login(1),
    b = await login(2);
  const [court, lake] = (await guest.get('/hot')).items;
  const path = '/posts/' + lake.id;
  for (let i = 0; i < 2; i++) assert.equal((await b('PUT', path + '/like')).likeCount, 4);
  assert.equal((await guest.get('/hot')).items[0].id, lake.id);
  for (let i = 0; i < 2; i++) assert.equal((await b('DELETE', path + '/like')).likeCount, 3);
  assert.equal((await guest.get('/hot')).items[0].id, court.id);
  const latest = (await b.get('/posts')).items[0].id;
  await a.post('公开新增');
  await a.post('仅自己新增', 'private');
  assert.equal((await b.get('/posts?afterId=' + latest)).count, 1);
  assert.equal((await a.get('/posts?afterId=' + latest)).count, 2);
  const friend = await a.post('好友新增', 'friends');
  assert.equal((await b.get('/posts?scope=following&afterId=' + latest)).latestId, friend.id);
  assert.equal((await guest.get('/posts?afterId=' + latest)).count, 1);
});

test('T06 · 转发只引用公开原文。隐私收紧、恢复、删除后收藏与转发不会泄漏', async (t) => {
  const { login, guest } = await fixture(t);
  const a = await login(1),
    b = await login(2);
  const original = await a.post('独一份的原文');
  const path = '/posts/' + original.id;
  const favorites = async () => (await b.get('/me/favorites')).items;
  await a('POST', path + '/reposts', {}, 400);
  const r = await b('POST', path + '/reposts', { body: '值得一看', visibility: 'public' }, 201);
  const rp = '/posts/' + r.id;
  assert.equal(r.source.body, original.body);
  await a('POST', rp + '/reposts', {}, 400);
  await b('PUT', path + '/favorite');
  await b('PUT', path + '/favorite');
  assert.equal((await favorites()).length, 1);
  await a('PATCH', path, { version: 1, visibility: 'friends' });
  await b.get(path);
  await b.get(rp, 404);
  await b('POST', path + '/reposts', {}, 400);
  assert.equal((await a.get(path)).repostCount, 0);
  await a('PATCH', path, { version: 2, visibility: 'private' });
  assert.equal((await favorites()).length, 0);
  const hidden = await b.get('/me/hidden-reposts');
  assert.equal(hidden.items[0].id, r.id);
  assert.deepEqual(Object.keys(hidden.items[0]).sort(), ['createdAt', 'id']);
  await guest.get(rp, 404);
  await b('DELETE', rp, undefined, 204);
  await a('PATCH', path, { version: 3, visibility: 'public' });
  assert.equal((await favorites()).length, 1);
  await b.get(rp, 404);
  await b('DELETE', path + '/favorite');
  assert.equal((await favorites()).length, 0);
  const r2 = await b('POST', path + '/reposts', {}, 201);
  await a('DELETE', path, undefined, 204);
  await b.get('/posts/' + r2.id, 404);
});

test('T10 · 文件类型与体积、标签、字段、内容范围和图片归属在服务端校验', async (t) => {
  const { db, dir, login, guest } = await fixture(t);
  const a = await login(1),
    b = await login(2);
  await guest('POST', '/posts', { body: '游客' }, 401);
  for (const body of [
    { body: '' },
    { body: '   ' },
    { body: 'a'.repeat(1001) },
    { body: '测试', visibility: 'other' },
    { body: '测试', tags: ['#'] },
    { body: '测试', tags: ['长'.repeat(17)] },
    { body: '测试', mediaIds: Array(10).fill(1) },
  ]) {
    await a('POST', '/posts', body, 400);
  }
  for (const externalUrl of [
    'http://example.org/file',
    'file:///local',
    'not a url',
    'https://foo:bar@localhost/a',
  ]) {
    await a('POST', '/media', { purpose: 'post', externalUrl }, 400);
  }
  await a(
    'POST',
    '/media',
    form({ purpose: 'post', file: new File(['abc'], 'x.png', { type: 'image/png' }) }),
    400,
  );
  await a(
    'POST',
    '/media',
    form({
      purpose: 'post',
      file: new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'x.png', { type: 'image/png' }),
    }),
    413,
  );
  const own = await a('POST', '/media', form({ purpose: 'post', file: photo() }), 201);
  const avatar = await b('POST', '/media', form({ purpose: 'avatar', file: photo() }), 201);
  await a('PATCH', '/me', { avatarId: avatar.id }, 400);
  await b('PATCH', '/me', { avatarId: avatar.id });
  const file = db.prepare('select storage_key from media where id=?').get(own.id).storage_key;
  assert.ok(existsSync(join(dir, 'uploads', file)));
  const count = () => db.prepare('select count(*) n from posts').get().n;
  const before = count();
  await b('POST', '/posts', { body: '无权绑定', mediaIds: [own.id] }, 400);
  await a('POST', '/posts', { body: '重复图片', mediaIds: [own.id, own.id] }, 400);
  await b('POST', '/posts', { body: '图片类型错误', mediaIds: [avatar.id] }, 400);
  assert.equal(count(), before);
  const created = await a.post('图片只能用一次', 'public', { mediaIds: [own.id] });
  await a('POST', '/posts', { body: '重复', mediaIds: [own.id] }, 400);
  await a(
    'PATCH',
    '/posts/' + created.id,
    { body: '这次写入应回滚', mediaIds: [avatar.id], version: 1 },
    400,
  );
  assert.equal((await a.get('/posts/' + created.id)).body, '图片只能用一次');
  const path = '/posts/' + created.id + '/comments';
  await a('POST', path, { body: '  ' }, 400);
  await a('POST', path, { body: '哈'.repeat(301) }, 400);
  assert.equal((await a.get(path)).items.length, 0);
});
