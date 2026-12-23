import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers.js';

test('T08 · 关键词按文字匹配、话题精确，搜索不记录浏览也不外泄账号或私密信息', async (t) => {
  const { db, guest, login } = await fixture(t);
  const a = await login(1),
    c = await login(3);
  const search = (s, type = 'posts') => '/search?' + new URLSearchParams({ q: s, type });
  await guest.get(search('周', 'users'), 401);
  assert.deepEqual((await guest.get(search('  '))).items, []);
  await c.get(search('字'.repeat(41)), 400);
  const students = (await c.get(search('林禾', 'users'))).items;
  assert.equal(students[0].nickname, '林禾');
  assert.ok(!JSON.stringify(students).includes('20260001'));
  assert.ok((await c.get(search('林禾'))).items.every((p) => p.author.id === 1));
  assert.equal((await c.get(search('拍摄备忘'))).items.length, 0);
  assert.equal((await a.get(search('拍摄备忘'))).items.length, 1);
  const post = await a.post('  HELLo_%[abc] ', 'public', { tags: ['胶片摄影'] });
  assert.equal((await guest.get(search(' HeLLo '))).items[0].id, post.id);
  assert.equal((await c.get(search('_%'))).items.length, 1);
  assert.equal((await c.get(search('#胶片摄影'))).items[0].id, post.id);
  assert.ok((await c.get(search('#摄影'))).items.every((p) => p.id !== post.id && p.tags.includes('摄影')));
  assert.equal((await c.get(search('完全没有结果的词'))).items.length, 0);
  await a('PATCH', '/posts/' + post.id, { version: 1, visibility: 'private' });
  assert.equal((await guest.get(search('hello'))).items.length, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM view_history').get().n, 0);
});

test('T08 · 固定样本重现两组推荐分，排除自身与无权阅读的历史，首次使用从热榜开始', async (t) => {
  const { db, login, guest } = await fixture(t);
  const [a, c] = await Promise.all([login(1), login(3)]);
  const picks = async () => (await c.get('/recommendations')).items;
  await guest.get('/recommendations', 401);
  assert.match((await picks())[0].body, /周末球场/);
  db.exec('UPDATE posts SET deleted_at=1');
  const post = async (name, ...tags) => a.post(name, 'public', { tags });
  const p = await post('甲', '摄影'),
    s = await post('乙', '运动'),
    both = await post('丙', '摄影', '运动');
  const h1 = await post('过往1', '摄影'),
    h2 = await post('过往2', '摄影'),
    h3 = await post('过往3', '运动');
  const view = (id) => c('POST', '/posts/' + id + '/views', {});
  for (const item of [h1, h2, h2, h3]) await view(item.id);
  assert.equal(db.prepare('SELECT count(*) n FROM view_history').get().n, 3);
  const me = await c.post('自己写的内容', 'public', { tags: ['运动', '摄影'] });
  await view(me.id);
  await c('PATCH', '/me', { interests: ['摄影'] });
  const sample = async () => {
    const feed = await picks();
    assert.ok(feed.length <= 5 && !feed.some((x) => x.id === me.id));
    return feed.filter((x) => [p.id, s.id, both.id].includes(x.id)).map((x) => [x.body, x.score]);
  };
  assert.deepEqual(await sample(), [
    ['丙', 6],
    ['甲', 5],
    ['乙', 1],
  ]);
  assert.match((await picks())[0].reason, /摄影/);
  await c('PATCH', '/me', { interests: ['运动'] });
  assert.deepEqual(await sample(), [
    ['丙', 6],
    ['乙', 4],
    ['甲', 2],
  ]);
  await a('PATCH', '/posts/' + h1.id, { version: 1, visibility: 'private' });
  await c('POST', '/posts/' + h1.id + '/views', {}, 404);
  assert.deepEqual(await sample(), [
    ['丙', 5],
    ['乙', 4],
    ['甲', 1],
  ]);
  assert.equal(db.prepare('SELECT count(*) n FROM view_history').get().n, 3);
});

test('T08 / T11 · 浏览只保留 20 条，200 条时间流跨三批顺序稳定，新增不导致游标重复', async (t) => {
  const { db, login, guest } = await fixture(t);
  const c = await login(3);
  const add = db.prepare(
    "INSERT INTO posts(author_id,body,visibility,created_at,updated_at) VALUES(1,?,'public',?,?)",
  );
  const now = Date.now();
  const ids = [];
  for (let i = 0; i < 200; i++) ids.unshift(add.run('seed' + i, now, now).lastInsertRowid);
  const first = await guest.get('/posts');
  add.run('latest', now + 1, now + 1);
  const second = await guest.get('/posts?cursor=' + first.nextCursor);
  const third = await guest.get('/posts?cursor=' + second.nextCursor);
  const seen = [...first.items, ...second.items, ...third.items].map((p) => p.id);
  assert.deepEqual(seen, ids.slice(0, 30));
  for (const id of seen) await c('POST', '/posts/' + id + '/views', {});
  assert.equal(db.prepare('SELECT count(*) n FROM view_history WHERE user_id=3').get().n, 20);
  assert.ok(!db.prepare('SELECT 1 FROM view_history WHERE post_id=?').get(seen[0]));
});
