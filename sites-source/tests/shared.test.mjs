import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { local } from '../scripts/local.mjs';
import app from '../dist/server/index.js';

function setup(t) {
  const env = local();
  env.KEJIAN_OWNER_EMAIL = 'owner@example.test';
  t.after(() => env.close());
  function client() {
    let cookie = '';
    const request = async (method, path, data, expected = 200, headers = {}) => {
      const form = data instanceof FormData;
      const req = new Request('https://preview.test/api' + path, {
        method,
        headers: {
          cookie,
          origin: 'https://preview.test',
          'oai-authenticated-user-id': 'private-site-owner',
          'oai-authenticated-user-email': 'owner@example.test',
          ...(!form && data !== undefined ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        body: form ? data : JSON.stringify(data),
      });
      const res = await app.fetch(req, env, { waitUntil: (promise) => promise.catch((e) => assert.fail(e)) });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const result =
        res.status === 204
          ? null
          : res.headers.get('content-type').includes('json')
            ? await res.json()
            : await res.arrayBuffer();
      assert.equal(res.status, expected, method + ' ' + path + ' ' + (result?.message || ''));
      return result;
    };
    return Object.assign(request, {
      get: (path, status) => request('GET', path, undefined, status),
      login: (id, status) =>
        request(
          'POST',
          '/auth/login',
          {
            studentNo: id === 9 ? '90000001' : '2026000' + id,
            password: id === 9 ? 'Admin@2026' : 'Campus@2026',
            remember: true,
          },
          status,
        ),
    });
  }
  return { env, client };
}
test('Public, mutual-follow and private visibility, updates, likes, comments, favorites and shares', async (t) => {
  const { client } = setup(t);
  const a = client(),
    b = client(),
    c = client(),
    guest = client();
  await Promise.all([a.login(1), b.login(2), c.login(3)]);
  const relation = await b.get('/users/1');
  assert.equal(relation.friends, true);
  assert.equal((await c.get('/users/1')).friends, false);
  const friend = (await b.get('/posts?scope=following')).items.find((p) => p.visibility === 'friends');
  await guest.get('/posts/' + friend.id, 404);
  await c.get('/posts/' + friend.id, 404);
  await b('DELETE', '/users/1/follow');
  await b.get('/posts/' + friend.id, 404);
  await b('PUT', '/users/1/follow');
  await b.get('/posts/' + friend.id);
  const headers = { 'Idempotency-Key': crypto.randomUUID() };
  const data = { body: '课间一起吃饭吗？', tags: ['美食', '美食'], visibility: 'public' };
  const p = await a('POST', '/posts', data, 201, headers);
  const path = '/posts/' + p.id;
  assert.equal((await a('POST', '/posts', data, 201, headers)).id, p.id);
  assert.deepEqual(p.tags, ['美食']);
  await guest('PUT', path + '/like', {}, 401);
  assert.equal((await b('PUT', path + '/like')).likeCount, 1);
  assert.equal((await b('PUT', path + '/like')).likeCount, 1);
  assert.equal((await b('POST', path + '/comments', { body: '下课见' }, 201)).commentCount, 1);
  await b('PUT', path + '/favorite');
  const repost = await b('POST', path + '/reposts', { body: '好！' }, 201);
  assert.equal(repost.source.id, p.id);
  assert.equal((await b.get('/me/favorites')).items.length, 1);
  await c('DELETE', path, undefined, 403);
  const updated = await a('PATCH', path, { version: 1, body: '集合了', visibility: 'private' });
  assert.equal(updated.commentCount, 1);
  await a('PATCH', path, { version: 1, body: '不能覆盖' }, 409);
  await b.get(path, 404);
  await b.get('/posts/' + repost.id, 404);
  assert.equal((await b.get('/me/favorites')).items.length, 0);
  assert.equal((await b.get('/me/hidden-reposts')).items[0].id, repost.id);
  await b('DELETE', '/posts/' + repost.id, undefined, 204);
  await a('DELETE', path, undefined, 204);
  await a.get(path, 404);
});
test('Registration, avatar, R2 image and link, media permissions, account recovery and admin revocation', async (t) => {
  const { client } = setup(t);
  const user = client(),
    admin = client(),
    guest = client();
  const studentNo = '20260099';
  const picture = new File([readFileSync('public/assets/avatars/avatar5.webp')], 'portrait.webp', {
    type: 'image/webp',
  });
  const data = new FormData();
  for (const [k, v] of Object.entries({
    studentNo,
    nickname: '深大同学',
    password: 'Example123',
    confirmPassword: 'Example123',
    interests: '["摄影"]',
    avatar: picture,
  }))
    data.set(k, v);
  const result = await user('POST', '/auth/register', data, 201);
  assert.equal(result.user.role, 'student');
  await guest.get(result.user.avatarUrl.slice(4));
  await guest('POST', '/auth/register', data, 409);
  const upload = new FormData();
  upload.set('file', picture);
  upload.set('purpose', 'post');
  const image = await user('POST', '/media', upload, 201);
  const link = await user(
    'POST',
    '/media',
    { purpose: 'post', externalUrl: 'https://example.test/1.jpg' },
    201,
  );
  const p = await user(
    'POST',
    '/posts',
    { body: '我的照片', mediaIds: [image.id, link.id], visibility: 'public' },
    201,
  );
  assert.equal(p.media.length, 2);
  assert.equal((await guest.get('/media/' + image.id)).byteLength, picture.size);
  await user('PATCH', '/posts/' + p.id, { version: 1, visibility: 'private' });
  await guest.get('/media/' + image.id, 404);
  await user.get('/media/' + image.id);
  await guest('POST', '/auth/recover', {
    studentNo,
    recoveryCode: result.recoveryCode,
    newPassword: 'Example002',
    confirmPassword: 'Example002',
  });
  assert.equal((await user.get('/auth/me')).user, null);
  await user('POST', '/auth/login', { studentNo, password: 'Example002' });
  await admin('POST', '/auth/owner', {});
  await admin('PATCH', '/admin/users/' + result.user.id + '/status', { status: 'banned' });
  assert.equal((await user.get('/auth/me')).user, null);
  await user('POST', '/auth/login', { studentNo, password: 'Example002' }, 403);
  await admin('PATCH', '/admin/users/' + result.user.id + '/status', { status: 'active' });
  const reset = await admin('POST', '/admin/users/' + result.user.id + '/reset-profile', {});
  assert.equal(reset.avatarUrl, null);
});
test('Owner access requires verified identity and a separate owner session; ordinary visitors keep public access', async (t) => {
  const { client, env } = setup(t);
  const guest = client(),
    owner = client(),
    student = client();
  const anon = { 'oai-authenticated-user-id': '', 'oai-authenticated-user-email': '' };
  const other = {
    'oai-authenticated-user-id': 'other-user',
    'oai-authenticated-user-email': 'other@example.test',
  };
  assert.ok((await guest('GET', '/posts', undefined, 200, anon)).items.length);
  await guest('POST', '/auth/owner', {}, 403, anon);
  await guest('POST', '/auth/owner', {}, 403, other);
  await guest.login(9, 403);
  await guest('POST', '/auth/recover', { studentNo: '90000001' }, 403, anon);
  await guest('GET', '/admin/users', undefined, 403, anon);
  await student.login(1);
  await student('PATCH', '/admin/users/3/status', { status: 'banned' }, 403);
  const data = await owner('POST', '/auth/owner', {});
  assert.equal(data.user.role, 'admin');
  assert.ok((await owner.get('/admin/users')).items.length);
  await owner('GET', '/admin/users', undefined, 403, other);
  await guest('POST', '/auth/owner', {}, 403, { 'oai-authenticated-user-id': 'other-user' });
  const stored = env.KEJIAN_OWNER_EMAIL;
  delete env.KEJIAN_OWNER_EMAIL;
  await owner('GET', '/admin/users', undefined, 403);
  env.KEJIAN_OWNER_EMAIL = stored;
  const page = await app.fetch(new Request('https://preview.test/js/pages/auth.js'), env, {});
  assert.doesNotMatch(await page.text(), /Admin@2026|90000001/);
});
test('Search, tag and view recommendation ranking, profile edits and session isolation', async (t) => {
  const { client, env } = setup(t);
  const c = client();
  await c.login(3);
  assert.equal((await c.get('/recommendations')).items[0].reason, '校园热门');
  assert.equal((await c.get('/search?q=林禾&type=users')).items.length, 1);
  const hit = await c.get('/search?q=%23摄影');
  assert.ok(hit.items.length && hit.items.every((p) => p.tags.includes('摄影')));
  await c('POST', '/posts/' + hit.items[0].id + '/views', {});
  assert.ok((await c.get('/recommendations')).items.some((p) => p.reason.includes('同类')));
  await c('PATCH', '/me', { interests: ['运动'], bio: '云端资料' });
  assert.ok((await c.get('/recommendations')).items[0].reason.includes('运动'));
  const viewer = await c('GET', '/auth/me', undefined, 200, {
    'oai-authenticated-user-id': 'a-different-visitor',
  });
  assert.equal(viewer.user, null);
  assert.equal(env.sqlite.prepare('select count(*) n from users').get().n, 12);
});
