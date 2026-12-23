// Real browser channels with separate cookie jars, connected to a single application and database.
import assert from 'node:assert/strict';

import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from '../helpers.js';
import { launch, button, card, record, shown, shoot, waitText } from './harness.js';

const c = await fixture(null, { withPhotos: false });
const browsers = [];
const log = { time: new Date().toISOString(), browsers: [], checks: [], outcome: 'failed' };
try {
  async function tab(name, id) {
    const browser = await launch(name);
    browsers.push(browser);
    const ctx = await browser.newContext({
      baseURL: c.url + '/',
      viewport: { width: 1280, height: 850 },
      locale: 'zh-CN',
    });
    log.browsers.push({ name, version: browser.version(), id });
    if (id) {
      const response = await ctx.request.post('/api/auth/login', {
        data: { studentNo: '2026000' + id, password: 'Campus@2026' },
      });
      assert.ok(response.ok());
    }
    const p = await ctx.newPage();
    p.setDefaultTimeout(7500);
    await p.goto('#/home?tab=all');
    await shown(card(p, '深大光影'));
    return p;
  }
  const a = await tab('chrome', 1),
    b = await tab('msedge', 2),
    visitor = await tab('firefox');
  await a.locator('.publish').click();
  await a.locator('[name=body]').fill('一起散步，跨浏览器验证');
  await a.locator('[name=visibility]').selectOption('friends');
  await button(a.locator('main'), '发布动态').click();
  const published = card(a, '一起散步');
  await shown(published);
  const postId = await published.getAttribute('data-post');
  await button(b, '刷新').click();
  const fromB = card(b, '一起散步');
  await shown(fromB);
  await button(fromB, '点赞').click();
  await shown(button(fromB, '取消点赞'));
  await button(a, '刷新').click();
  await shown(button(published, '点赞').filter({ hasText: '1' }));
  await visitor.goto('#/post/' + postId);
  await waitText(visitor, '动态不存在或已不可见');
  log.checks.push('Chrome 发好友动态，Edge 能点赞，Chrome 获得计数，Firefox 游客访问同一链接被拒');
  await b.goto('#/post/' + postId);
  await waitText(b, '动态详情');
  const first = await c.login(1);
  await first('DELETE', '/users/2/follow');
  await b.getByText('动态不存在或已不可见', { exact: true }).waitFor({ state: 'visible', timeout: 22000 });
  assert.equal(await b.getByText('一起散步，跨浏览器验证').count(), 0);
  log.checks.push('取关后，Edge 停留在旧详情页，无需手动刷新即移除内容');
  await shoot(b, 'T11', 'shared-privacy');
  // Headless engines may keep every tab visible. Report exactly which path ran.
  await visitor.goto('#/home?tab=all');
  await shown(card(visitor, '深大光影'));
  const foreground = await visitor.context().newPage();
  await foreground.goto('about:blank');
  await foreground.bringToFront();
  const hidden = await visitor.evaluate(() => document.hidden);
  log.visibility = hidden ? '真实后台标签页' : '主动切换可见性事件（浏览器未隐藏后台标签页）';
  if (!hidden)
    await visitor.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  const calls = [];
  visitor.on('request', (req) => {
    if (req.url().includes('/api/posts?') && req.url().includes('afterId=')) calls.push(req.url());
  });
  await first.post('后台暂停，回前台更新');
  await delay(16200);
  assert.equal(calls.length, 0, '后台不应发送轮询');
  await visitor.bringToFront();
  await foreground.close();
  if (!hidden)
    await visitor.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  await visitor.getByRole('button', { name: /1 条新动态/ }).waitFor({ state: 'visible', timeout: 4500 });
  assert.ok(calls.length > 0);
  log.checks.push('后台保持 16.2 秒无轮询，回前台立即获取 1 条可见新内容提示');
  log.outcome = 'passed';
  console.log('PASS', log);
} finally {
  record('T11/shared.json', log);
  await Promise.all(browsers.map((b) => b.close()));
  await c.dispose();
}
