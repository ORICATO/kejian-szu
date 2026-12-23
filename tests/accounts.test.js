import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, client, photo, form } from './helpers.js';

const studentNo = '0020260099';
const password = 'Welcome@2026';
const initial = {
  studentNo,
  password,
  confirmPassword: password,
  nickname: '小荔枝',
  bio: '爱骑车',
  interests: ['摄影', '运动', '摄影'],
};

test('T02 · 学号、密码、资料和头像同时校验。恶意角色无效，重复注册不建号', async (t) => {
  const { db, url, guest } = await fixture(t);
  for (const [changes, field] of [
    [{ studentNo: '1234567' }, 'studentNo'],
    [{ studentNo: '1234567890123' }, 'studentNo'],
    [{ studentNo: '2026abcd' }, 'studentNo'],
    [{ password: 'short' }, 'password'],
    [{ confirmPassword: 'xx' }, 'confirmPassword'],
    [{ bio: '字'.repeat(121) }, 'bio'],
    [{ nickname: ' ' }, 'nickname'],
    [{ interests: ['甲', '乙', '丙', '丁', '戊', '己'] }, 'interests'],
    [{ avatar: new File(['abc'], 'x.png', { type: 'image/png' }) }, 'avatar'],
  ]) {
    const error = await guest('POST', '/auth/register', form({ ...initial, ...changes }), 400);
    assert.equal(error.field, field);
  }
  assert.equal(db.prepare('select count(*) n from users').get().n, 12);
  const {
    headers,
    data: { user, recoveryCode },
  } = await guest.send('POST', '/auth/register', form({ ...initial, avatar: photo(), role: 'admin' }), 201);
  assert.equal(user.studentNo, studentNo);
  assert.equal(user.role, 'student');
  assert.match(user.avatarUrl, /^\/api\/media\/\d+$/);
  assert.ok(recoveryCode.length >= 18);
  assert.ok(headers.get('set-cookie').includes('HttpOnly'));
  assert.doesNotMatch(headers.get('set-cookie'), /Max-Age/);
  const { user: me } = await guest.get('/auth/me');
  assert.deepEqual(me.interests, ['摄影', '运动']);
  assert.equal(me.bio, '爱骑车');
  assert.equal(me.nickname, '小荔枝');
  assert.equal((await fetch(url + me.avatarUrl)).status, 200);
  const row = db.prepare('select * from users where id=?').get(me.id);
  assert.ok(!JSON.stringify(row).includes(password) && !JSON.stringify(row).includes(recoveryCode));
  assert.ok(!JSON.stringify(me).includes(row.password_hash));
  const other = client(url);
  await other('POST', '/auth/register', form(initial), 409);
  assert.equal(db.prepare('select count(*) n from users').get().n, 13);
  const saved = await guest('PATCH', '/me', {
    nickname: '一颗荔枝',
    bio: '南山',
    interests: [],
    avatarId: null,
    defaultVisibility: 'private',
    studentNo: '12345678',
    role: 'admin',
  });
  assert.equal(saved.nickname, '一颗荔枝');
  assert.equal(saved.studentNo, studentNo);
  assert.equal(saved.role, 'student');
  assert.equal(saved.avatarUrl, null);
  assert.deepEqual(saved.interests, []);
  assert.equal((await guest.get('/auth/me')).user.defaultVisibility, 'private');
});

test('T02 · 找回成功仅一次，所有旧会话作废，记住我及退出不会保留密码', async (t) => {
  const { url, guest, db } = await fixture(t);
  const { recoveryCode } = await guest('POST', '/auth/register', form(initial), 201);
  const second = client(url);
  const { headers } = await second.send('POST', '/auth/login', { studentNo, password, remember: true });
  assert.match(headers.get('set-cookie'), /Max-Age=604800/);
  assert.match(headers.get('set-cookie'), /SameSite=Lax/);
  assert.equal(db.prepare('select count(*) n from sessions').get().n, 2);
  const visitor = client(url);
  const body = { studentNo, newPassword: 'MuchBetter!', confirmPassword: 'MuchBetter!', recoveryCode };
  await visitor('POST', '/auth/recover', { ...body, recoveryCode: 'incorrect' }, 400);
  const next = await visitor('POST', '/auth/recover', body);
  assert.notEqual(next.recoveryCode, recoveryCode);
  assert.equal((await guest.get('/auth/me')).user, null);
  assert.equal((await second.get('/auth/me')).user, null);
  await visitor('POST', '/auth/recover', body, 400);
  await visitor('POST', '/auth/login', { studentNo, password }, 401);
  await visitor('POST', '/auth/login', { studentNo, password: body.newPassword });
  await visitor('POST', '/auth/logout', {}, 204);
  assert.equal((await visitor.get('/auth/me')).user, null);
  assert.equal(db.prepare('select count(*) n from sessions').get().n, 0);
});

test('T07 · 封禁终止会话，重置只改资料，普通学生和管理员不能越权', async (t) => {
  const { guest, url, db, login } = await fixture(t);
  const [admin, c] = await Promise.all([login(9), login(3)]);
  const target = '/admin/users/3';
  const flag = target + '/status';
  const count = () => db.prepare('select count(*) n from posts where author_id=3').get().n;
  const before = count();
  await guest.get('/admin/users', 401);
  await c.get('/admin/users', 403);
  await c('PATCH', flag, { status: 'banned' }, 403);
  await admin('PATCH', '/admin/users/9/status', { status: 'banned' }, 403);
  await admin('PATCH', '/me', { nickname: '管理' }, 403);
  assert.equal((await admin.get('/admin/users?q=20260003')).items[0].nickname, '陈晓');
  assert.equal((await admin.get('/admin/users?q=陈晓')).items.length, 1);
  await admin('PATCH', flag, { status: 'banned' });
  assert.equal((await c.get('/auth/me')).user, null);
  await c('PATCH', '/me', { nickname: '其他' }, 401);
  await client(url).login(3, false, 403);
  await admin('PATCH', flag, { status: 'active' });
  assert.equal((await c.get('/auth/me')).user, null);
  await admin('POST', target + '/reset-profile', {});
  const me = (await c.login(3)).user;
  assert.notEqual(me.nickname, '陈晓');
  assert.equal(me.avatarUrl, null);
  assert.equal(me.bio, '');
  assert.deepEqual(me.interests, []);
  assert.equal(count(), before);
  assert.equal(db.prepare('select count(*) n from admin_actions').get().n, 3);
  assert.equal(
    (await admin.get('/posts')).items.every((p) => p.visibility === 'public'),
    true,
  );
});

test('T03 · 主页向他人隐藏账号信息，访问计数按天去重，相册随查看身份变化', async (t) => {
  const { login, guest } = await fixture(t);
  const [a, b, c] = await Promise.all([login(1), login(2), login(3)]);
  await guest.get('/users/1', 401);
  const profile = await a.get('/users/1');
  assert.equal(profile.album.length, 4);
  const view = await b.get('/users/1');
  assert.equal(view.album.length, 3);
  assert.equal(view.friends, true);
  assert.ok(view.lastActiveAt > 0);
  assert.ok(!JSON.stringify(view).includes('20260001'));
  assert.equal((await c.get('/users/1')).album.length, 2);
  for (const user of [a, b, c, b, c]) await user('POST', '/users/1/visits', {});
  assert.equal((await a.get('/users/1')).visits, profile.visits + 2);
  await b('PATCH', '/me', { nickname: '无效修改' }, 403, { origin: 'https://example.net' });
});
