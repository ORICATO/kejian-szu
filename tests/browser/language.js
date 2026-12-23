import assert from 'node:assert/strict';
import { button, card, shown, waitText, noOverflow, shoot } from './harness.js';

const language = (p) => p.locator('#site-header [data-language]');
const toggle = async (p, lang) => {
  // A locator click can scroll a sticky header's parent before pointerdown.
  await shown(language(p));
  const rect = await language(p).boundingBox();
  await p.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await p.locator('html[lang="' + lang + '"]').waitFor({ state: 'attached' });
};
export const languageCases = {
  T27: {
    name: '同名文案与用户资料不混淆，切换时保留检索和评论，英语模式刷新提示保持英文',
    async run({ tab, login }) {
      const a = await login(1);
      await a('PATCH', '/me', { nickname: '首页', bio: '编辑资料' });
      const post = await a.post('发布动态', 'public', { tags: ['用户管理'] });
      const p = await tab(2);
      await shown(card(p, '发布动态'));
      const row = p.locator('article[data-post="' + post.id + '"]');
      const search = p.locator('.global-search input');
      await search.fill('摄影');
      await toggle(p, 'en-US');
      assert.equal(await search.inputValue(), '摄影');
      assert.equal(await row.locator('.name').innerText(), '首页');
      assert.equal(await row.locator('.post-body').innerText(), '发布动态');
      assert.equal(await row.locator('.tag').innerText(), '# 用户管理');
      await a.post('刚刚');
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await shown(button(p, '1 new post'));
      await row.locator('.post-body').click();
      await p.locator('textarea[name=comment]').fill('评论');
      await toggle(p, 'zh-CN');
      await toggle(p, 'en-US');
      assert.equal(await p.locator('textarea[name=comment]').inputValue(), '评论');
      await button(p, 'Post comment').click();
      await shown(p.locator('.reply p').filter({ hasText: '评论' }));
      await p.goto('#/u/1');
      await shown(p.locator('.profile-head'));
      assert.equal(await p.locator('.profile-head .bio').innerText(), '编辑资料');
      await waitText(p, 'Last active');
    },
  },
  T24: {
    name: '中英文切换、留在当前页面、内容不变、刷新与退出后记住偏好',
    async run({ tab }) {
      const p = await tab();
      await shown(card(p, '深大光影'));
      const english = card(p, 'Wenshan Lake');
      await shown(english);
      assert.equal(await language(p).innerText(), 'EN');
      const before = await p.locator('.post-body').allTextContents();
      await button(p, '加载更多').click();
      await shown(p.locator('article.post').nth(19));
      await p.evaluate(() => scrollTo(0, 850));
      const first = [p.url(), await p.evaluate(() => scrollY)];
      await toggle(p, 'en-US');
      await waitText(p, 'All Posts');
      assert.equal(p.url(), first[0]);
      assert.ok(Math.abs((await p.evaluate(() => scrollY)) - first[1]) <= 100);
      assert.equal(await p.locator('article.post').count(), 20);
      assert.deepEqual((await p.locator('.post-body').allTextContents()).slice(0, 10), before);
      assert.match(await p.title(), /Liyuan Square/);
      await p.reload();
      await waitText(p, 'All Posts');
      await waitText(p, 'Shenzhen University');
      await shown(card(p, 'Wenshan Lake'));
      await noOverflow(p);
      await shoot(p, 'T24', 'english-home');
      await p.locator('.login-link').click();
      await p.locator('.demo summary').click();
      await p.locator('.demo [data-no="20260011"]').click();
      await button(p.locator('main'), 'Sign in').click();
      await shown(p.locator('summary[aria-label="Account menu"]'));
      await p.locator('summary[aria-label="Account menu"]').click();
      await button(p, 'Sign out').click();
      await shown(p.locator('.login-link'));
      assert.equal(await p.locator('html').getAttribute('lang'), 'en-US');
      await toggle(p, 'zh-CN');
      await waitText(p, '全站动态');
    },
  },
  T25: {
    name: '切换保留发布草稿、图片、语言无关的标签值和用户原文',
    async run({ tab, db }) {
      const p = await tab(1, '#/compose');
      const body = p.locator('textarea[name=body]');
      await body.fill('首页');
      await p.locator('input[type=file]').setInputFiles('server/db/photos/avatar8.webp');
      await shown(p.locator('.preview img'));
      await button(p, '摄影').click();
      await p.locator('[name=visibility]').selectOption('friends');
      await p.locator('input[name=topic]').fill('首页');
      await button(p, '添加').click();
      await toggle(p, 'en-US');
      assert.equal(await body.inputValue(), '首页');
      assert.equal(await button(p, 'Photography').getAttribute('aria-pressed'), 'true');
      assert.equal(await button(p, '首页').getAttribute('aria-pressed'), 'true');
      assert.equal(await p.locator('[name=visibility]').inputValue(), 'friends');
      assert.ok(await p.locator('.preview img').evaluate((img) => img.naturalWidth > 0));
      await button(p, 'Image URL').click();
      await p.locator('dialog input').fill('https://example.test/pic');
      await p.locator('dialog [data-language]').click();
      assert.equal(await p.locator('dialog input').inputValue(), 'https://example.test/pic');
      await button(p.locator('dialog'), '取消').click();
      await toggle(p, 'en-US');
      await button(p.locator('main'), 'Create Post').click();
      await shown(card(p, '首页'));
      const row = p.locator('.post').first();
      assert.equal(await row.locator('.post-body').innerText(), '首页');
      assert.deepEqual(await row.locator('.tag').allTextContents(), ['# 摄影', '# 首页']);
      assert.equal(await row.locator('.name').innerText(), '林禾');
      assert.equal(
        db.prepare("select count(*) n from posts where body='首页' and visibility='friends'").get().n,
        1,
      );
    },
  },
  T26: {
    name: '表单、接口提示、兴趣推荐、管理与私信动态内容不串译',
    async run({ tab, db }) {
      const p = await tab(null, '#/login');
      await p.locator('input[name=studentNo]').fill('20260001');
      await p.locator('input[name=password]').fill('wrong-password');
      await button(p.locator('main'), '登录').click();
      await waitText(p, '学号或密码不正确');
      await toggle(p, 'en-US');
      await waitText(p, 'Incorrect student ID or password.');
      assert.equal(await p.locator('input[name=password]').inputValue(), 'wrong-password');
      await p.locator('input[name=password]').fill('Campus@2026');
      await button(p.locator('main'), 'Sign in').click();
      await shown(p.locator('.profile-head'));
      await shown(
        p
          .locator('.suggestions')
          .getByText(/Matches your interest/)
          .first(),
      );
      await p.goto('#/messages/2');
      const draft = p.locator('textarea[name=message]');
      await draft.fill('登录');
      await button(p, 'Send').click();
      await draft.fill('待发送');
      await toggle(p, 'zh-CN');
      await toggle(p, 'en-US');
      assert.equal(await draft.inputValue(), '待发送');
      assert.equal(await p.locator('.bubble.mine').innerText(), '登录');
      await p.goto('#/home?tab=all');
      await shown(card(p, '深大光影'));
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitText(p, 'All Posts');
      const admin = await tab(9, '#/admin/users');
      await toggle(admin, 'en-US');
      await waitText(admin, 'User Management');
      await button(admin.locator('[data-rows] .admin-row').first(), 'Ban').click();
      await waitText(admin, 'Confirm ban');
      await admin.locator('dialog [data-language]').click();
      await waitText(admin, '确认封禁');
      await button(admin.locator('dialog'), '取消').click();
    },
  },
};
