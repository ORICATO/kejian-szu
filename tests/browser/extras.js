import assert from 'node:assert/strict';
import { button, card, shown, waitText, noOverflow, shoot } from './harness.js';

const file = 'server/db/photos/avatar4.webp';
export const extraCases = {
  T08: {
    name: '话题、正文、昵称搜索，浏览和兴趣改变推荐',
    async run({ tab, db }) {
      const c = await tab(3);
      await shown(card(c, '深大光影'));
      const search = c.locator('.global-search input');
      await search.fill('  周末球场  ');
      await search.press('Enter');
      await shown(card(c, '周末球场'));
      await card(c, '周末球场').locator('.tag').first().click();
      await c.waitForURL(/search.*%23/);
      await shown(card(c, '晨跑第一天'));
      await noOverflow(c);
      await shoot(c, 'T08', 'topic');
      await card(c, '周末球场').locator('.post-body').click();
      await waitText(c, '动态详情');
      await c.goto('#/home?tab=all');
      await waitText(c, '最近看过同类话题');
      await c.locator('.suggestions').getByText('调整兴趣').click();
      await button(c.locator('main'), '摄影').click();
      await c.locator('main button[type=submit]').click();
      await waitText(c, '与你的兴趣“摄影”匹配');
      assert.equal(db.prepare('select count(*) n from view_history where user_id=3').get().n, 1);
      await search.fill('林禾');
      await search.press('Enter');
      await c.locator('main').getByText('同学', { exact: true }).click();
      await shown(c.locator('.person-result'));
      assert.equal(await c.locator('.person-result').count(), 1);
      await search.fill('拍摄备忘');
      await search.press('Enter');
      await waitText(c, '没有找到相关动态');
      await search.fill('');
      await search.press('Enter');
      await waitText(c, '输入关键词开始搜索');
      await c.goto('#/discover');
      await waitText(c, '话题广场');
      await shoot(c, 'T08', 'discover');
    },
  },
  T09: {
    name: '模拟私信、图片预览、取消与重发，不向其他账号发送',
    async run({ tab, db }) {
      const [a, b] = await Promise.all([tab(1, '#/messages/2'), tab(2, '#/messages/1')]);
      await waitText(b, '仅本机演示，对方不会收到');
      const before = db.prepare('select count(*) n from media').get().n;
      await b
        .locator('input[type=file]')
        .setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') });
      await shown(b.locator('.feedback').filter({ hasText: 'GIF' }));
      await b
        .locator('input[type=file]')
        .setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(2097153) });
      await shown(b.locator('.feedback').filter({ hasText: '2 MB' }));
      await b.locator('input[type=file]').setInputFiles(file);
      await shown(b.locator('dialog img'));
      await button(b.locator('dialog'), '取消').click();
      assert.equal(await b.locator('.bubble.mine').count(), 0);
      await b.locator('input[type=file]').setInputFiles(file);
      await button(b.locator('dialog'), '发送表情').click();
      await shown(b.locator('.bubble.mine img'));
      await button(b, '常用表情').click();
      await b.locator('.sticker-tray button').first().click();
      await b.locator('textarea[name=message]').fill('一起去文山湖吗？');
      await button(b, '发送').click();
      await waitText(b, '一起去文山湖吗？');
      assert.equal(await b.locator('.bubble.mine img').count(), 2);
      assert.equal(db.prepare('select count(*) n from media').get().n, before);
      assert.equal(await a.getByText('一起去文山湖吗？').count(), 0);
      await shoot(b, 'T09', 'messages');
      await b.reload();
      await waitText(b, '仅本机演示，对方不会收到');
      assert.equal(await b.locator('.bubble.mine').count(), 0);
    },
  },
  T10: {
    name: '异常输入、断网保留草稿、并发编辑冲突、重复提交与图片外链',
    async run({ tab, db, login }) {
      const a = await tab(1, '#/compose');
      const field = a.locator('textarea[name=body]');
      const submit = a.locator('main button[type=submit]');
      await submit.click();
      await shown(a.locator('.feedback').filter({ hasText: '正文' }));
      await field.fill('草稿不应被清除');
      await a.context().setOffline(true);
      await submit.click();
      await shown(a.locator('.feedback').filter({ hasText: '网络' }));
      assert.equal(await field.inputValue(), '草稿不应被清除');
      await a.context().setOffline(false);
      await a
        .locator('input[type=file]')
        .setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('abc') });
      await shown(a.locator('.feedback').filter({ hasText: '图片' }));
      await button(a, '图片链接').click();
      await a.locator('dialog input').fill('http://example.test/a.jpg');
      await button(a.locator('dialog'), '添加图片').click();
      await shown(a.locator('dialog .feedback').filter({ hasText: 'HTTPS' }));
      await a.locator('dialog input').fill('https://example.test/campus.jpg');
      await a.route('https://example.test/campus.jpg', (route) =>
        route.fulfill({ path: file, contentType: 'image/webp' }),
      );
      await button(a.locator('dialog'), '添加图片').click();
      await shown(a.locator('.preview img'));
      await submit.evaluate((b) => {
        b.click();
        b.click();
      });
      await shown(card(a, '草稿不应被清除'));
      await a.waitForFunction(() => document.querySelector('.post .picture img')?.naturalWidth > 0);
      const rows = db.prepare("select id from posts where body='草稿不应被清除'").all();
      assert.equal(rows.length, 1);
      const id = rows[0].id;
      await a.goto('#/compose/' + id);
      await field.fill('旧窗口的值');
      await (
        await login(1)
      )('PATCH', '/posts/' + id, { version: 1, body: '另一个窗口修改' });
      await submit.click();
      await shown(a.locator('.feedback').filter({ hasText: '重新加载' }));
      assert.equal(await field.inputValue(), '旧窗口的值');
      assert.equal(db.prepare('SELECT body FROM posts WHERE id=?').get(id).body, '另一个窗口修改');
      await shoot(a, 'T10', 'conflict');
    },
  },
};
