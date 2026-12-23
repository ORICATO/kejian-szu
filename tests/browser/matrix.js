import assert from 'node:assert/strict';
import os from 'node:os';
import {
  launch,
  lab,
  browserNames,
  record,
  shoot,
  card,
  button,
  shown,
  noOverflow,
  waitText,
} from './harness.js';

const dimensions = [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [360, 800],
];
const all = process.argv.slice(2);
const names = all.length ? all : Object.keys(browserNames);
const device = {
  platform: os.platform(),
  release: os.release(),
  cpu: os.cpus()[0].model,
  ramGiB: Math.round(os.totalmem() / 2 ** 30),
  node: process.version,
};
const results = [];
async function checkBanner(page, home) {
  const art = await page
    .locator('.banner')
    .evaluate((el) =>
      ['::before', '::after'].map((part) => getComputedStyle(el, part).backgroundImage).join(' '),
    );
  const expected = home ? '/assets/szu-watercolor.webp' : '/assets/shenzhen.webp';
  assert.ok(art.includes(expected), '横幅未使用 ' + expected);
  assert.ok(!art.includes(home ? '/assets/shenzhen.webp' : '/assets/szu-watercolor.webp'));
  const size = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, expected);
  assert.deepEqual(size, [2172, 724]);
}
async function exercise(c, env) {
  const { name, width, height } = env;
  const mobile = width < 768;
  const sizes = name + '-' + width;
  const timings = [];
  let page;
  for (let i = 0; i < 3; i++) {
    page = await c.tab();
    await page.waitForFunction(() => window.__firstReadablePost > 0);
    timings.push(await page.evaluate(() => window.__firstReadablePost));
    if (i < 2) await page.context().close();
  }
  env.coldMs = timings;
  env.medianMs = [...timings].sort((a, b) => a - b)[1];
  assert.ok(env.medianMs <= 2000, '冷加载中位数大于 2 秒');
  const checkpoint = async (label, { save = false } = {}) => {
    await noOverflow(page);
    if (label === 'home' || label === 'discover') await checkBanner(page, label === 'home');
    env.screens.push(label);
    if (save) await shoot(page, 'T11', sizes + '-' + label);
    const language = page.locator(
      label === 'image' ? 'dialog [data-language]' : '#site-header [data-language]',
    );
    const change = async (lang) => {
      const rect = await language.boundingBox();
      assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width, 'language button outside viewport');
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.locator('html[lang="' + lang + '"]').waitFor({ state: 'attached' });
    };
    await change('en-US');
    await noOverflow(page);
    if (label === 'home' || label === 'discover') await checkBanner(page, label === 'home');
    if (label === 'home') await waitText(page, 'Shenzhen University');
    const leftovers = await page.evaluate(() =>
      [...document.querySelectorAll('[data-msg]')]
        .filter(
          (el) =>
            /\p{Script=Han}/u.test(el.textContent) && !['matched', 'adminAction'].includes(el.dataset.msg),
        )
        .map((el) => [el.dataset.msg, el.textContent])
        .slice(0, 4),
    );
    assert.deepEqual(leftovers, []);
    if (save) await shoot(page, 'T11', sizes + '-en-' + label);
    env.englishScreens.push(label);
    await change('zh-CN');
  };
  await checkpoint('home', { save: true });
  assert.equal(await page.locator('article.post').count(), 10);
  if (width === 768) {
    await button(page, '校园发现').click();
    await shown(page.locator('.sidebar .hot-list'));
    await button(page, '校园发现').click();
  }
  await page.locator('.login-link').focus();
  await page.keyboard.press('Enter');
  const number = page.locator('main [name=studentNo]');
  await shown(number);
  await checkpoint('login', { save: width === 390 || width === 1440 });
  await number.fill('20260002');
  await number.press('Tab');
  await page.keyboard.type('Campus@2026');
  await page.keyboard.press('Enter');
  await page.waitForURL(/home\?tab=all/);
  const menu = page.locator('summary[aria-label="账号菜单"]');
  await menu.press('Enter');
  await page.locator('.account a[href="#/u/2"]').press('Enter');
  await shown(page.locator('.profile-head'));
  await checkpoint('profile', { save: width === 360 });
  const nav = page.locator(mobile ? '#bottom-bar' : '.top-nav');
  await nav.getByText('首页', { exact: true }).click();
  await page.locator('a').filter({ hasText: '关注动态' }).first().click();
  await page.waitForURL(/tab=following/);
  await shown(card(page, '校门集合点'));
  await checkpoint('following');
  await page.locator('.tabs a').filter({ hasText: '全站动态' }).click();
  await shown(card(page, '周末球场'));
  const compose = page.locator(mobile ? '.mobile-publish' : '.publish');
  await compose.click();
  const field = page.locator('main textarea[name=body]');
  await field.fill('窄屏测试 <b>纯文本</b> 🥭');
  await page
    .locator('input[type=file]')
    .setInputFiles(['server/db/photos/avatar6.webp', 'server/db/photos/avatar7.webp']);
  await shown(page.locator('.preview img').nth(1));
  await checkpoint('compose', { save: width === 390 });
  await button(page.locator('main'), '发布动态').click();
  const target = card(page, '窄屏测试');
  await shown(target);
  assert.equal(await target.locator('.post-body b').count(), 0);
  await target.locator('.picture').first().click();
  await shown(page.locator('dialog img'));
  await page.keyboard.press('ArrowRight');
  await waitText(page, '2 / 2');
  await checkpoint('image', { save: width === 390 });
  await page.keyboard.press('Escape');
  await button(target, '评论').click();
  const comment = page.locator('[name=comment]');
  await comment.fill('留言已送达');
  await button(page, '发表评论').click();
  await waitText(page, '留言已送达');
  await checkpoint('comments', { save: width === 360 });
  await page.goto('#/messages/1');
  await shown(page.locator('textarea[name=message]'));
  await checkpoint('messages', { save: width === 390 });
  await page.goto('#/discover');
  await waitText(page, '话题广场');
  await checkpoint('discover', { save: width === 768 });
  await page.goto('#/search?q=摄影');
  await shown(card(page, '深大光影'));
  await checkpoint('search');
  await page.locator('summary[aria-label="账号菜单"]').click();
  await button(page, '退出登录').click();
  await shown(page.locator('.login-link'));
  await page.goto('#/register');
  await shown(page.locator('main [name=nickname]'));
  await checkpoint('register', { save: width === 360 });
  await page.goto('#/login');
  await number.fill('90000001');
  await page.locator('[name=password]').fill('Admin@2026');
  await page.locator('main button[type=submit]').click();
  await shown(page.locator('[data-rows] .admin-row').first());
  await checkpoint('admin', { save: width === 360 });
  assert.deepEqual(c.errors, [], '页面控制台错误');
}
for (const name of names) {
  const browser = await launch(name);
  try {
    for (const [width, height] of dimensions) {
      if (process.env.WIDTH && width !== Number(process.env.WIDTH)) continue;
      const reducedMotion = width === 360 ? 'reduce' : 'no-preference';
      const env = {
        name,
        browser: browserNames[name],
        version: browser.version(),
        device,
        width,
        height,
        reducedMotion,
        time: new Date().toISOString(),
        screens: [],
        englishScreens: [],
        outcome: 'failed',
      };
      const c = await lab(browser, { width, height, reducedMotion });
      try {
        await exercise(c, env);
        env.outcome = 'passed';
        console.log('PASS', name, width, env.coldMs, 'median', env.medianMs);
      } catch (error) {
        process.exitCode = 1;
        env.error = error.stack;
        console.error('FAIL', name, width, env.screens.at(-1), error.message.slice(0, 320));
        const active = c.pages().at(-1);
        if (active) await shoot(active, 'failed', name + '-matrix-' + width).catch(() => {});
      } finally {
        results.push(env);
        record('T11/' + name + '-' + width + '.json', env);
        await c.close();
      }
    }
  } finally {
    await browser.close();
  }
}
assert.ok(results.length > 0);
console.log('Matrix', results.filter((x) => x.outcome === 'passed').length + '/' + results.length);
