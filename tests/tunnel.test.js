import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { createHash } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { assignedOrigin, sshArguments } from '../server/tunnel/provider.js';
import { buildPage } from '../server/tunnel/page.js';
import { makeQr } from '../server/tunnel/qr.js';
import { fixture } from './helpers.js';
import { createApp } from '../server/app.js';

const publicOrigin = 'https://demo.example.test';
const login = { studentNo: '20260001', password: 'Campus@2026' };
const admin = { studentNo: '90000001', password: 'Admin@2026' };

async function setup(t, tunnelPage) {
  const local = await fixture(t, { withPhotos: false });
  const server = createApp({ ...local, publicOrigin, tunnelPage }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function visit(path, { data, headers = {}, method = data ? 'POST' : 'GET' } = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: server.address().port,
          path,
          method,
          headers: {
            host: new URL(publicOrigin).host,
            origin: publicOrigin,
            'x-forwarded-proto': 'https',
            'content-type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          const parts = [];
          res.on('data', (s) => parts.push(s));
          res.on('end', () => {
            const bytes = Buffer.concat(parts);
            const body = (
              res.headers['content-encoding'] === 'br' ? brotliDecompressSync(bytes) : bytes
            ).toString('utf8');
            resolve({
              status: res.statusCode,
              headers: res.headers,
              bytes,
              body: res.headers['content-type']?.includes('application/json') ? JSON.parse(body) : body,
            });
          });
        },
      );
      req.on('error', reject);
      req.end(data ? JSON.stringify(data) : undefined);
    });
  }
  return { ...local, visit };
}

test('公网 · 使用实际的 HTTPS 来源、独立安全会话并与本机共享动态', async (t) => {
  const { visit, guest } = await setup(t);
  const a = await visit('/api/auth/login', { data: login });
  assert.equal(a.status, 200);
  const cookie = a.headers['set-cookie'][0];
  assert.match(cookie, /^__Host-kejian_session=/);
  for (const attr of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.includes(attr));
  assert.equal((await visit('/api/auth/me', { headers: { cookie } })).body.user.id, 1);
  const post = await visit('/api/posts', {
    headers: { cookie },
    data: { body: '隧道同库测试', visibility: 'public', tags: [], mediaIds: [] },
  });
  assert.equal(post.status, 201);
  assert.equal((await guest.get('/posts')).items[0].body, '隧道同库测试');
  const end = await visit('/api/auth/logout', { headers: { cookie }, data: {} });
  assert.equal(end.status, 204);
  assert.match(end.headers['set-cookie'][0], /Secure/);
  assert.equal((await visit('/api/auth/me', { headers: { cookie } })).body.user, null);
});
test('公网 · 不公开管理员凭据、登录、恢复、管理操作或本机登录态', async (t) => {
  const { visit, login: signIn } = await setup(t);
  const owner = await signIn(9);
  const ownCookie = owner.cookie().replace(/^kejian_session=/, '__Host-kejian_session=');
  assert.equal((await visit('/api/auth/me', { headers: { cookie: ownCookie } })).body.user, null);
  for (const path of ['/api/auth/me', '/js/pages/auth.js']) {
    const r = await visit(path);
    assert.equal(r.status, 200);
    assert.doesNotMatch(JSON.stringify(r.body), /Admin@2026|90000001/);
  }
  assert.equal((await visit('/api/auth/login', { data: admin })).status, 403);
  for (const user of [admin, login]) {
    const data = {
      studentNo: user.studentNo,
      recoveryCode: 'KEJIAN-RESET-' + user.studentNo,
      newPassword: 'Sample@2026',
      confirmPassword: 'Sample@2026',
    };
    assert.equal((await visit('/api/auth/recover', { data })).status, 403);
  }
  assert.equal((await visit('/api/admin/users', { headers: { cookie: ownCookie } })).status, 403);
  assert.equal(
    (
      await visit('/api/admin/users/1/status', {
        headers: { cookie: ownCookie },
        data: { status: 'banned' },
        method: 'PATCH',
      })
    ).status,
    403,
  );
  assert.equal((await owner.get('/admin/users')).items.length, 11);
});
test('公网 · 未配置的域名、跨站写入与伪造代理来源均被拒绝', async (t) => {
  const { visit } = await setup(t);
  for (const headers of [
    { origin: 'https://other.example.test' },
    { origin: '' },
    { host: 'example.test' },
    { origin: 'http://demo.example.test' },
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'https://other.example.test', 'x-forwarded-host': 'other.example.test' },
  ]) {
    assert.equal((await visit('/api/auth/login', { data: login, headers })).status, 403);
  }
  const redirect = await visit('/', { headers: { 'x-forwarded-proto': 'http' } });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.location, publicOrigin + '/');
  assert.equal(
    (await visit('/api/auth/login', { data: login, headers: { 'x-forwarded-proto': 'http' } })).status,
    403,
  );
  assert.equal((await visit('/data/demo.sqlite')).status, 404);
});

test('公网 · 自主注册的账号可以使用自己的恢复码，限流不影响阅读', async (t) => {
  const { visit } = await setup(t);
  const fresh = {
    studentNo: '20260999',
    nickname: '遥遥',
    password: 'Example@2026',
    confirmPassword: 'Example@2026',
    role: 'admin',
  };
  const registered = await visit('/api/auth/register', { data: fresh });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.role, 'student');
  const data = {
    studentNo: fresh.studentNo,
    recoveryCode: registered.body.recoveryCode,
    newPassword: 'Example@2027',
    confirmPassword: 'Example@2027',
  };
  assert.equal((await visit('/api/auth/recover', { data })).status, 200);
  assert.equal((await visit('/api/auth/recover', { data })).status, 400);
  const signIn = await visit('/api/auth/login', {
    data: { studentNo: fresh.studentNo, password: data.newPassword },
  });
  assert.equal(signIn.status, 200);
  for (let n = 0; n < 20; n++) await visit('/api/auth/login', { data: {} });
  const limited = await visit('/api/auth/login', { data: {} });
  assert.equal(limited.status, 429);
  assert.ok(+limited.headers['retry-after'] > 0);
  assert.equal((await visit('/api/posts')).status, 200);
});

test('公网 · 入口合并压缩页面，脚本摘要与内容一致，媒体权限保留', async (t) => {
  const { visit, db } = await setup(t, await buildPage());
  const html = await visit('/', { headers: { 'accept-encoding': 'br' } });
  assert.equal(html.headers['content-encoding'], 'br');
  assert.ok(html.bytes.length < 75 * 1024);
  const script = html.body.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const hash = createHash('sha256').update(script).digest('base64');
  assert.ok(html.headers['content-security-policy'].includes("'sha256-" + hash + "'"));
  assert.doesNotMatch(html.body, /Admin@2026|90000001|KEJIAN-RESET-|<script[^>]+ src=|rel="stylesheet"/);
  assert.equal((await visit('/index.html')).body, html.body);
  const banner = await visit('/assets/szu-watercolor.webp');
  assert.equal(banner.headers['content-type'], 'image/webp');
  assert.ok(banner.bytes.length < 160 * 1024);
  const initial = (await visit('/api/posts')).body.items[0];
  const img = initial.media[0].thumbnailUrl;
  assert.equal((await visit(img)).status, 200);
  db.prepare("UPDATE posts SET visibility='private' WHERE id=?").run(initial.id);
  assert.equal((await visit(img)).status, 404);
});

test('公网 · 只接收服务商分配事件，固定 SSH 主机身份，仅转发回环地址', async () => {
  const msg = { event: 'tunnel', subdomain: 'sample-demo-1234', url: 'https://sample-demo-1234.tunnl.gg' };
  assert.equal(assignedOrigin(JSON.stringify(msg)), msg.url);
  for (const other of [
    { event: 'request' },
    { url: 'http://sample-demo-1234.tunnl.gg' },
    { url: 'https://example.test' },
    { subdomain: 'admin.local' },
  ])
    assert.equal(assignedOrigin(JSON.stringify({ ...msg, ...other })), null);
  assert.equal(assignedOrigin('invalid'), null);
  const args = sshArguments(41505);
  for (const arg of [
    '80:127.0.0.1:41505',
    'IdentityFile=none',
    'IdentityAgent=none',
    'StrictHostKeyChecking=yes',
  ])
    assert.ok(args.includes(arg));
  assert.throws(() => sshArguments(0));
  const publicKey = readFileSync('server/tunnel/tunnl.host', 'utf8').trim().split(' ')[2];
  const fingerprint = createHash('sha256')
    .update(Buffer.from(publicKey, 'base64'))
    .digest('base64')
    .replace(/=+$/, '');
  assert.equal(fingerprint, '5uQ6VobmUpY4wyMmm5jnAwFtt3aX06WYDDM4ER+2WUw');
  const image = await makeQr(msg.url + '/');
  assert.equal(image.toString('ascii', 1, 4), 'PNG');
});
