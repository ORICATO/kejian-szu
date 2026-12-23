import assert from 'node:assert/strict';
import { button, card, shown, waitText, noOverflow, shoot } from './harness.js';

const file = 'server/db/photos/avatar9.webp';
const openPost = async (page, keyword) => {
  await card(page, keyword).locator('.post-body').click();
  await waitText(page, '动态详情');
};
export const socialCases = {
  T03: {
    name: '双向关注、相册和时间流按关系更新',
    withPhotos: true,
    async run({ tab }) {
      const p = await tab(2, '#/u/1');
      await shown(card(p, '校门集合点'));
      assert.equal(await p.getByText('拍摄备忘', { exact: false }).count(), 0);
      await button(p, '相册').click();
      await shown(p.locator('.album a').first());
      assert.equal(await p.locator('.album a').count(), 3);
      await button(p, '取消关注').click();
      await shown(button(p.locator('.profile-head'), '关注'));
      await button(p, '相册').click();
      await p.locator('.album a').first().waitFor();
      assert.equal(await p.locator('.album a').count(), 2);
      await button(p.locator('.profile-head'), '关注').click();
      await shown(button(p.locator('.profile-head'), '取消关注'));
      await p.goto('#/home?tab=following');
      await shown(card(p, '校门集合点'));
      await shoot(p, 'T03', 'following');
    },
  },
  T04: {
    name: '发布、图集、评论点赞、编辑删除',
    async run({ tab, db }) {
      const a = await tab(1, '#/compose'),
        b = await tab(2);
      await a.locator('textarea[name=body]').fill('校园生活的美好瞬间');
      await a.locator('input[type=file]').setInputFiles(file);
      await shown(a.locator('.preview img').first());
      await button(a, '摄影').click();
      await a.locator('[name=visibility]').selectOption('friends');
      await shoot(a, 'T04', 'compose');
      await button(a.locator('main'), '发布动态').click();
      const keyword = '校园生活的美好瞬间';
      await shown(card(a, keyword));
      await b.reload();
      const row = card(b, keyword);
      await row.locator('.picture').click();
      await shown(b.locator('dialog img'));
      await b.keyboard.press('Escape');
      await button(row, '点赞').click();
      await shown(button(row, '取消点赞'));
      await openPost(b, keyword);
      await b.locator('textarea[name=comment]').fill('很喜欢这张图！');
      await button(b, '发表评论').click();
      await waitText(b, '很喜欢这张图！');
      await shoot(b, 'T04', 'comments');
      await card(a, keyword).locator('summary').click();
      await card(a, keyword).getByText('编辑动态', { exact: true }).click();
      await a.locator('[name=body]').fill('把日常珍藏起来');
      await button(a, '保存修改').click();
      await shown(card(a, '把日常珍藏起来'));
      const changed = card(a, '把日常珍藏起来');
      await changed.locator('summary').click();
      await button(changed, '删除动态').click();
      await button(a.locator('dialog'), '确认删除').click();
      await changed.waitFor({ state: 'detached' });
      assert.ok(db.prepare("select deleted_at from posts where body='把日常珍藏起来'").get()?.deleted_at);
    },
  },
  T05: {
    name: '真实 15 秒轮询，新增提示保留位置，点赞改变热榜',
    async run({ tab, login }) {
      const b = await tab(2);
      const a = await login(1);
      const post = card(b, '深大光影');
      const top = b.locator('.hot-list a').first();
      await shown(post);
      await shown(top);
      assert.match(await top.innerText(), /周末球场/);
      await button(post, '点赞').click();
      await shown(b.locator('.hot-list a:first-child').filter({ hasText: '深大光影' }));
      await button(post, '取消点赞').click();
      await shown(b.locator('.hot-list a:first-child').filter({ hasText: '周末球场' }));
      await b.evaluate(() => scrollTo(0, 650));
      const pos = await b.evaluate(() => scrollY);
      await a.post('新鲜事新鲜事');
      await a.post('不能通知好友', 'private');
      const hint = b.getByRole('button', { name: /1 条新动态/ });
      await hint.waitFor({ timeout: 20000, state: 'visible' });
      assert.equal(await b.evaluate(() => scrollY), pos);
      await shoot(b, 'T05', 'new');
      await hint.click();
      await shown(card(b, '新鲜事新鲜事'));
      assert.ok(!(await b.locator('body').innerText()).includes('不能通知好友'));
    },
  },
  T06: {
    name: '收藏和转发，来源改私密后旧入口不可访问',
    async run({ tab, login }) {
      const a = await login(1);
      const post = await a.post('口袋里的荔枝');
      const p = await tab(2);
      const row = card(p, '口袋里的荔枝');
      await button(row, '收藏').click();
      await shown(button(row, '取消收藏'));
      await button(row, '转发').click();
      await p.locator('dialog textarea').fill('好想吃');
      await button(p.locator('dialog'), '确认转发').click();
      await shown(card(p, '好想吃'));
      await p.goto('#/favorites');
      await shown(card(p, '口袋里的荔枝'));
      await a('PATCH', '/posts/' + post.id, { version: 1, visibility: 'private' });
      await p.reload();
      await waitText(p, '还没有收藏');
      await p.goto('#/u/2');
      await button(p, '失效转发').click();
      await shown(p.locator('.hidden-repost'));
      assert.ok(!(await p.locator('body').innerText()).includes('口袋里的荔枝'));
      await shoot(p, 'T06', 'hidden');
      await button(p.locator('.hidden-repost'), '删除').click();
      await button(p.locator('dialog'), '确认删除').click();
      await p.locator('.hidden-repost').waitFor({ state: 'detached' });
      await noOverflow(p);
    },
  },
};
