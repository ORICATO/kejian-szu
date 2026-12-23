import assert from 'node:assert/strict';
import { button, card, shown, waitText, noOverflow, shoot } from './harness.js';

const publishRows = (db, count) => {
  const now = Date.now();
  const add = db.prepare(
    "INSERT INTO posts(author_id,body,visibility,created_at,updated_at) VALUES(1,?,'public',?,?)",
  );
  const mark = db.prepare('INSERT INTO favorites(user_id,post_id,created_at) VALUES(2,?,?)');
  for (let i = 0; i < count; i++) {
    const id = add.run('阅读位置样例 ' + String(i).padStart(3, '0'), now + i, now + i).lastInsertRowid;
    mark.run(id, now + i);
  }
};
export const continuityCases = {
  T21: {
    name: '个人页取消收藏后原位清除，空列表正确提示',
    async run({ tab }) {
      const p = await tab(2);
      const item = card(p, '深大光影');
      await button(item, '收藏').click();
      await shown(button(item, '取消收藏'));
      await p.goto('#/u/2?tab=favorites');
      await button(item, '取消收藏').click();
      await waitText(p, '还没有收藏');
      assert.equal(await p.locator('article.post').count(), 0);
    },
  },
  T22: {
    name: '联系方式与学号不出现在搜索，未登录点击登录后返回原详情',
    async run({ tab }) {
      const p = await tab();
      await card(p, '深大光影').locator('.post-body').click();
      await waitText(p, '动态详情');
      const previous = p.url();
      await button(card(p, '深大光影'), '点赞').click();
      await button(p.locator('dialog'), '去登录').click();
      await p.locator('.demo summary').click();
      await p.locator('.demo [data-no="20260002"]').click();
      await button(p.locator('main'), '登录').click();
      await p.waitForURL(previous);
      await shown(button(card(p, '深大光影'), '点赞'));
      await p.goto('#/search?q=林禾&type=users');
      await shown(p.locator('.person-result'));
      assert.ok(!(await p.locator('.person-result').textContent()).includes('20260001'));
    },
  },
  T17: {
    name: '编辑模式下过滤无效头像，保留原有效选择，清除过期校验提示',
    async run({ tab }) {
      const p = await tab(2, '#/me/edit');
      const file = p.locator('input[name=avatar]');
      await file.setInputFiles('server/db/photos/avatar6.webp');
      await shown(p.locator('[data-avatar-preview] img[src^="blob:"]'));
      await file.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('abc') });
      await shown(p.locator('.feedback').filter({ hasText: '图片' }));
      await p.locator('[name=nickname]').fill('新昵称');
      await button(p, '保存资料').click();
      await shown(p.locator('.profile-head'));
      const image = p.locator('.profile-head .avatar img');
      await shown(image);
      assert.notEqual(await image.getAttribute('src'), '/api/media/2');
    },
  },
  T18: {
    name: '同时删除同一条动态不会留下失效确认框',
    async run({ tab, login }) {
      const a = await login(1);
      const post = await a.post('另一个窗口已删');
      const p = await tab(1);
      const row = card(p, '另一个窗口已删');
      await row.locator('summary').click();
      await button(row, '删除动态').click();
      await a('DELETE', '/posts/' + post.id, undefined, 204);
      await button(p.locator('dialog'), '确认删除').click();
      await p.locator('dialog').waitFor({ state: 'hidden', timeout: 2000 });
      await row.waitFor({ state: 'detached' });
    },
  },
  T19: {
    name: '他人收窄范围后，前台复查同步关闭已失效的图片和详情',
    withPhotos: true,
    async run({ tab, db, login }) {
      const a = await login(1);
      const p = await tab(2, '#/u/1');
      const cardA = card(p, '校门集合点');
      await cardA.locator('.post-body').click();
      await waitText(p, '动态详情');
      await p.locator('.gallery .picture').click();
      await shown(p.locator('dialog img'));
      await a('DELETE', '/users/2/follow');
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await p.locator('dialog').waitFor({ state: 'hidden', timeout: 2500 });
      await waitText(p, '动态不存在或已不可见');
    },
  },
  T20: {
    name: '从另一个标签页换号后，原标签页不会丢失新账号或错误覆盖旧稿',
    async run({ tab, url, db }) {
      const p = await tab(1, '#/compose');
      await p.locator('textarea[name=body]').fill('不能通过新身份提交');
      await p
        .context()
        .request.post(url + '/api/auth/login', { data: { studentNo: '20260002', password: 'Campus@2026' } });
      await button(p.locator('main'), '发布动态').click();
      await shown(
        p
          .locator('.account')
          .filter({ has: p.locator('a[href="#/u/2"]') })
          .locator('summary'),
      );
      assert.equal(db.prepare("SELECT count(*) n FROM posts WHERE body='不能通过新身份提交'").get().n, 0);
      await shown(p.locator('.profile-head').getByText('周宁'));
      assert.equal(await p.locator('textarea[name=body]').count(), 0);
    },
  },
  T16: {
    name: '服务端已保存但首次响应丢失，前端按提交编号找回帖子和评论，不生成副本',
    async run({ tab, db }) {
      const p = await tab(1, '#/compose');
      let recoveries = 0;
      p.on('request', (req) => {
        if (req.url().includes('/me/submissions/')) recoveries++;
      });
      const drop = async (route) => {
        const actual = await route.fetch();
        assert.equal(actual.status(), 201);
        await route.abort('failed');
      };
      await p.route('**/api/posts', drop, { times: 1 });
      await p.locator('textarea[name=body]').fill('响应丢失的投稿');
      await button(p.locator('main'), '发布动态').click();
      const row = card(p, '响应丢失的投稿');
      await shown(row);
      await row.locator('.post-body').click();
      await waitText(p, '动态详情');
      await p.route('**/api/posts/*/comments', drop, { times: 1 });
      await p.locator('[name=comment]').fill('响应丢失的留言');
      await button(p, '发表评论').click();
      await waitText(p, '响应丢失的留言');
      assert.equal(recoveries, 2);
      assert.equal(db.prepare("select count(*) n from posts where body='响应丢失的投稿'").get().n, 1);
      assert.equal(db.prepare("select count(*) n from comments where body='响应丢失的留言'").get().n, 1);
    },
  },
  T12: {
    name: '200 条追加数据下三批分页、详情返回后保留阅读位置、收起长文',
    async run({ tab, db }) {
      publishRows(db, 200);
      const p = await tab(2);
      await shown(card(p, '阅读位置样例 199'));
      const rows = p.locator('article.post');
      for (let i = 1; i <= 2; i++) {
        await button(p, '加载更多').click();
        await shown(rows.nth((i + 1) * 10 - 1));
      }
      const ids = await rows.evaluateAll((posts) => posts.map((x) => +x.dataset.post));
      assert.equal(new Set(ids).size, 30);
      assert.deepEqual(
        ids,
        Array.from({ length: 30 }, (_, i) => ids[0] - i),
      );
      const reading = rows.nth(25).locator('.post-body');
      await reading.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const before = await p.evaluate(() => scrollY);
      await reading.click();
      await waitText(p, '动态详情');
      await p.goBack();
      await shown(rows.nth(29));
      await p.waitForFunction((scroll) => Math.abs(window.scrollY - scroll) < 6, before, { timeout: 2500 });
      await shoot(p, 'T12', 'back');
      await p.goto('#/u/7');
      const long = card(p, '上周读书会');
      await button(long, '展开全文').click();
      assert.ok(await long.locator('.post-body').evaluate((el) => el.scrollHeight === el.clientHeight));
      await button(long, '收起').click();
      await noOverflow(p);
    },
  },
  T13: {
    name: '搜索与收藏翻页后复查权限不会丢掉后续页，隐藏收权的旧条目',
    async run({ tab, db, login }) {
      publishRows(db, 22);
      const a = await login(1);
      const p = await tab(2);
      for (const [i, path] of ['#/search?q=阅读位置样例', '#/favorites'].entries()) {
        await p.goto(path);
        await button(p, '加载更多').click();
        const rows = p.locator('article.post');
        await shown(rows.nth(19));
        const id = Number(await rows.nth(1).getAttribute('data-post'));
        await a('PATCH', '/posts/' + id, { visibility: 'private', version: 1 });
        await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await p.locator('[data-post="' + id + '"]').waitFor({ state: 'detached' });
        assert.equal(await rows.count(), 19, '复查后须保留其余全部批次');
        await shown(card(p, '阅读位置样例 00' + (2 - i)));
        await noOverflow(p);
      }
    },
  },
  T14: {
    name: '提示随下一次操作消失，聊天内容不混入额外空白',
    async run({ tab }) {
      const p = await tab(2);
      const post = card(p, '深大光影');
      await button(post, '收藏').click();
      await shown(p.locator('#toast.show'));
      await p.locator('.top-nav').getByText('私信').click();
      await waitText(p, '找同学聊一聊');
      assert.equal(await p.locator('#toast.show').count(), 0);
      await p.goto('#/messages/1');
      const field = p.locator('textarea[name=message]');
      await field.fill('Hi\n第二行');
      await button(p, '发送').click();
      assert.equal(await p.locator('.bubble.mine').textContent(), 'Hi\n第二行');
    },
  },
  T15: {
    name: '草稿取消离开后仍可继续编辑和提交，跨标签页切换用户不能代发',
    async run({ tab, db, url }) {
      const p = await tab(1, '#/compose');
      const text = p.locator('textarea[name=body]');
      await text.fill('待提交的内容');
      p.once('dialog', (d) => d.dismiss());
      await p.locator('.top-nav').getByText('首页').click();
      await p.waitForURL(/compose/);
      await text.fill('确认保留这份草稿');
      await button(p.locator('main'), '发布动态').click();
      await shown(card(p, '确认保留这份草稿'));
      await p.goto('#/compose');
      await text.fill('阻止切换后代发');
      await p
        .context()
        .request.post(url + '/api/auth/login', { data: { studentNo: '20260002', password: 'Campus@2026' } });
      await button(p.locator('main'), '发布动态').click();
      await shown(p.locator('main [name=studentNo],.account'));
      await p.waitForFunction(() => !/compose/.test(location.hash.split('?')[0]));
      assert.equal(db.prepare("select count(*) n from posts where body='阻止切换后代发'").get().n, 0);
      await p.reload();
      await shown(p.locator('summary[aria-label="账号菜单"]'));
    },
  },
};
