import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { fixture } from '../helpers.js';

export const evidence = resolve(process.env.EVIDENCE_DIR || '.test-results/evidence');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('.test-results/browsers')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve('.test-results/browsers');
}
export const { chromium, firefox } = await import('playwright');
export const browserNames = { chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox' };
export async function launch(name) {
  return name === 'firefox' ? firefox.launch() : chromium.launch({ channel: name });
}
export function record(path, object) {
  const full = join(evidence, path);
  mkdirSync(resolve(full, '..'), { recursive: true });
  writeFileSync(full, JSON.stringify(object, null, 2) + '\n');
}
export async function shoot(page, group, name, options = {}) {
  const folder = join(evidence, group);
  mkdirSync(folder, { recursive: true });
  const prefix = group === 'T11' || group === 'failed' ? '' : (process.env.BROWSER || 'chrome') + '-';
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(folder, prefix + name + '.jpg'),
    quality: 88,
    animations: 'disabled',
    ...options,
  });
}
export async function lab(
  browser,
  { width = 1440, height = 900, withPhotos = false, reducedMotion = 'no-preference' } = {},
) {
  const setup = await fixture(null, { withPhotos });
  const contexts = [],
    errors = [];
  async function tab(id = null, route = '#/home?tab=all') {
    const ctx = await browser.newContext({
      baseURL: setup.url + '/',
      viewport: { width, height },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      reducedMotion,
    });
    contexts.push(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      // Capture the first animation frame after the first real post becomes visible.
      const observer = new MutationObserver(() => {
        const body = document.querySelector('article.post .post-body');
        if (!body?.textContent.trim() || !body.getClientRects().length) return;
        observer.disconnect();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            window.__firstReadablePost = Math.round(performance.now());
          }),
        );
      });
      observer.observe(document, { subtree: true, childList: true });
    });
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (message) => {
      if (
        message.type() === 'error' &&
        !/Failed to load resource|net::ERR|NetworkError|加载资源失败|请求失败|404 \(Not Found\)/i.test(
          message.text(),
        )
      )
        errors.push(message.text().slice(0, 200));
    });
    if (id) {
      const response = await ctx.request.post(setup.url + '/api/auth/login', {
        data: {
          studentNo: id === 9 ? '90000001' : '2026000' + id,
          password: id === 9 ? 'Admin@2026' : 'Campus@2026',
        },
      });
      assert.ok(response.ok());
    }
    const response = await page.goto(setup.url + '/' + route);
    assert.equal(response.status(), 200, '首页 HTML 必须可用');
    return page;
  }
  async function close() {
    await Promise.all(contexts.map((c) => c.close()));
    await setup.dispose();
  }
  const pages = () => contexts.flatMap((c) => c.pages());
  return { ...setup, tab, close, errors, pages };
}
export function button(page, label) {
  return page.getByRole('button', { name: label, exact: true });
}
export const card = (page, match) => page.locator('article.post').filter({ hasText: match }).first();
export async function shown(locator) {
  await locator.waitFor({ state: 'visible' });
}
export async function waitText(page, txt) {
  await shown(page.getByText(txt, { exact: true }).first());
}
export async function noOverflow(page) {
  const diff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(diff <= 1, '水平溢出 ' + diff + 'px');
}
export async function signIn(page, id = 1) {
  await page.locator('input[name=studentNo]').fill(id === 9 ? '90000001' : '2026000' + id);
  await page.locator('input[name=password]').fill(id === 9 ? 'Admin@2026' : 'Campus@2026');
  await button(page.locator('main'), '登录').click();
}
