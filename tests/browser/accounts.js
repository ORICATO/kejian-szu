import assert from 'node:assert/strict';
import { button, waitText, shown, noOverflow, shoot } from './harness.js';

const file = 'server/db/photos/avatar8.webp';
async function logout(page) {
  await page.locator('summary[aria-label="账号菜单"]').click();
  await button(page, '退出登录').click();
  await shown(page.locator('.login-link'));
}
export const accountCases = {
  T02: {
    name: '注册校验、资料编辑、登录状态、显示密码、恢复码轮换、退出',
    async run({ tab }) {
      const p = await tab(null, '#/register');
      const main = p.locator('main');
      const field = (key) => main.locator('[name=' + key + ']');
      const studentNo = '20260099';
      const submit = () => main.locator('button[type=submit]').click();
      await field('studentNo').fill('1234');
      await submit();
      await shown(field('studentNo').and(p.locator('[aria-invalid]')));
      await field('studentNo').fill('20260002');
      await field('password').fill('Test@2026');
      await field('confirmPassword').fill('Test@2025');
      await field('nickname').fill('小荔同学');
      await submit();
      await shown(field('confirmPassword').and(p.locator('[aria-invalid]')));
      await field('confirmPassword').fill('Test@2026');
      await button(main, '摄影').click();
      await field('bio').fill('来自荔园');
      await field('avatar').setInputFiles(file);
      await submit();
      await waitText(p, '这个学号已经注册，请直接登录');
      await field('studentNo').fill(studentNo);
      assert.equal(await main.locator('.feedback').textContent(), '');
      assert.equal(await field('studentNo').getAttribute('aria-invalid'), null);
      await shoot(p, 'T02', 'register');
      await submit();
      await shown(p.locator('dialog code'));
      const code = await p.locator('dialog code').innerText();
      await button(p.locator('dialog'), '我已保存').click();
      await waitText(p, '来自荔园');
      await p.locator('.profile-head').getByText('编辑资料').click();
      await field('nickname').fill('小荔枝');
      await field('visibility').selectOption('friends');
      await submit();
      await shown(p.locator('.profile-head').getByText('小荔枝'));
      await shoot(p, 'T02', 'profile');
      await logout(p);
      await p.locator('.login-link').click();
      await field('password').fill('Test@2026');
      await button(main, '显示密码').click();
      assert.equal(await field('password').getAttribute('type'), 'text');
      await main.getByText('忘记密码').click();
      await field('studentNo').fill(studentNo);
      await field('recoveryCode').fill(code);
      await field('newPassword').fill('Next@2026');
      await field('confirmPassword').fill('Next@2026');
      await submit();
      await shown(p.locator('dialog code'));
      assert.notEqual(await p.locator('dialog code').innerText(), code);
      await button(p.locator('dialog'), '我已保存').click();
      await field('studentNo').fill(studentNo);
      await field('password').fill('Next@2026');
      await field('remember').check();
      await submit();
      await shown(p.locator('.profile-head'));
      const sid = (await p.context().cookies()).find((c) => c.name === 'kejian_session');
      assert.ok(sid.expires > Date.now() / 1000 + 6 * 86400);
      await p.reload();
      await shown(p.locator('.profile-head').getByText('小荔枝'));
      await noOverflow(p);
    },
  },
  T07: {
    name: '管理台搜索、封禁、解封、重置和普通用户拒绝访问',
    async run({ tab }) {
      const c = await tab(3, '#/u/3'),
        admin = await tab(9, '#/admin/users');
      await shown(c.locator('.profile-head'));
      await admin.locator('main [name=q]').fill('20260003');
      await admin.locator('main [name=q]').press('Enter');
      const row = admin.locator('.admin-row').filter({ hasText: '20260003' });
      await shown(row);
      await button(row, '封禁').click();
      await button(admin.locator('dialog'), '确认封禁').click();
      await shown(button(row, '解封'));
      await shoot(admin, 'T07', 'banned');
      await c.reload();
      await shown(c.locator('main [name=studentNo]'));
      await button(row, '解封').click();
      await button(admin.locator('dialog'), '确认解封').click();
      await shown(button(row, '封禁'));
      await button(row, '重置资料').click();
      await button(admin.locator('dialog'), '确认重置').click();
      await shown(row.getByText('同学3'));
      const b = await tab(2, '#/admin/users');
      await waitText(b, '当前账号无权访问这个页面');
    },
  },
};
