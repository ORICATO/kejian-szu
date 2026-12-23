import assert from 'node:assert/strict';
import { languageCases } from './language.js';
import { socialCases } from './social.js';
import { accountCases } from './accounts.js';
import { extraCases } from './extras.js';
import { continuityCases } from './continuity.js';
import { card, button, waitText, shown, noOverflow, shoot } from './harness.js';

export const scenarios = {
  T30: {
    name: '首屏图文、缩略图、大图切换、活动招牌和相册跳转',
    async run({ tab }) {
      const p = await tab();
      const first = p.locator('article.post').first();
      await shown(first);
      assert.match(await first.innerText(), /深大 AIGC 协会/);
      const photos = first.locator('.gallery .picture img');
      assert.equal(await photos.count(), 3);
      for (const img of await photos.all()) {
        assert.match(await img.getAttribute('src'), /\?size=small$/);
        assert.ok(
          await img.evaluate(async (im) => {
            await im.decode();
            return im.naturalWidth <= 530;
          }),
        );
      }
      await shoot(p, 'T30', 'campus');
      await first.locator('.picture').nth(1).click();
      const full = p.locator('dialog img');
      await shown(full);
      assert.match(await full.getAttribute('alt'), /AIGC/);
      assert.ok(
        await full.evaluate(async (im) => {
          await im.decode();
          return im.naturalHeight >= 1200;
        }),
      );
      await shoot(p, 'T30', 'booth');
      await p.keyboard.press('ArrowRight');
      await waitText(p, '3 / 3');
      await p.keyboard.press('ArrowRight');
      await waitText(p, '1 / 3');
      await p.keyboard.press('Escape');
      await first.locator('.post-body').click();
      await waitText(p, '放大第二张，招牌上面居然还有个船舵！');
      const s = await tab(2, '#/u/5?tab=album');
      await shown(s.locator('.album a').first());
      assert.equal(await s.locator('.album img').count(), 5);
      await s.locator('.album a').first().click();
      await shown(card(s, '深大 AIGC 协会'));
      await noOverflow(s);
    },
  },
  ...languageCases,
  ...socialCases,
  ...accountCases,
  ...extraCases,
  ...continuityCases,
  T01: {
    name: '游客首页、公开详情和登录引导',
    async run({ tab, db }) {
      const p = await tab();
      await shown(card(p, '深大光影征集'));
      assert.equal(await p.locator('article.post').count(), 10);
      await waitText(p, '深圳大学');
      await waitText(p, '校园热门');
      const first = card(p, '深大光影征集');
      assert.match(await first.innerText(), /深大光影/);
      await noOverflow(p);
      await shoot(p, 'T01', 'home');
      for (const label of ['关注', '点赞', '收藏', '评论', '转发']) {
        await button(first, label).click();
        await shown(p.getByRole('dialog'));
        await button(p.getByRole('dialog'), '取消').click();
      }
      await first.locator('.post-body').click();
      await waitText(p, '我也想去！上次在文山湖边看到了橘子汽水色的晚霞。');
      assert.match(p.url(), /#\/post\//);
      await shoot(p, 'T01', 'detail');
      await p.goBack();
      await shown(card(p, '深大光影征集'));
      await button(p, '加载更多').click();
      await shown(p.locator('article.post').nth(19));
      const hidden = db.prepare("SELECT id FROM posts WHERE visibility='private'").get().id;
      await p.goto('#/post/' + hidden);
      await waitText(p, '动态不存在或已不可见');
      assert.ok(!(await p.locator('body').innerText()).includes('拍摄备忘'));
    },
  },
};
