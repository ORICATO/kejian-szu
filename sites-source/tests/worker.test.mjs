import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
test('The worker packages the original front end, API and isolated sample data', async (t) => {
  assert.ok(existsSync('dist/server/index.js'), 'Worker build missing');
  const app = (await import('../dist/server/index.js')).default;
  const { local } = await import('../scripts/local.mjs');
  const env = local();
  t.after(() => env.close());
  const get = (path) => app.fetch(new Request('https://local.test' + path), env, { waitUntil() {} });
  const html = await get('/');
  assert.equal(html.status, 200);
  assert.match(await html.text(), /课间 · 深圳大学校园社区/);
  for (const file of ['szu-watercolor.webp', 'shenzhen.webp']) {
    const response = await get('/assets/' + file);
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get('Content-Type'), 'image/webp');
    assert.equal(Buffer.from(await response.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
  }
  const a = await get('/api/posts');
  const page = await a.json();
  assert.equal(a.status, 200, JSON.stringify(page).slice(0, 120));
  assert.equal(page.items.length, 10);
  assert.match(page.items[0].body, /深大 AIGC 协会/);
  assert.ok(page.items.some((p) => p.body.startsWith('深大光影')));
  assert.ok(page.items.some((p) => p.author.nickname === 'Emily Chen'));
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM posts').get().n, 58);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM comments').get().n, 53);
  assert.equal((await (await get('/api/auth/me')).json()).englishDemo, '20260011');
  assert.equal(page.items[0].media.length, 3);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM post_media').get().n, 49);
  const signed = page.items[0].media[1];
  assert.match(signed.alt, /AIGC/);
  for (const path of [signed.url, signed.thumbnailUrl]) {
    const response = await get(path);
    assert.equal(response.headers.get('Content-Type'), 'image/webp');
    assert.ok((await response.arrayBuffer()).byteLength > 5000);
  }
  assert.equal((await get('/assets/campus/p1143.webp')).status, 404);
  env.sqlite.prepare("UPDATE posts SET visibility='private' WHERE id=?").run(page.items[0].id);
  for (const path of [signed.url, signed.thumbnailUrl]) assert.equal((await get(path)).status, 404);
  assert.equal((await get(page.items[0].author.avatarUrl)).status, 200);
  assert.equal((await get('/api/posts/24')).status, 404);
  assert.equal((await get('/api/posts/25')).status, 404);
  assert.equal((await get('/api/hot')).status, 200);
  assert.equal((await get('/data/demo.sqlite')).status, 404);
});
