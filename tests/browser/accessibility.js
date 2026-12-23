import { readFileSync } from 'node:fs';
import { lab, launch, record } from './harness.js';

const axe = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const pages = [
  [null, '#/home?tab=all', '.post'],
  [null, '#/login', '.auth'],
  [null, '#/register', '.register'],
  [null, '#/recover', '[name=recoveryCode]'],
  [null, '#/post/33', '.replies'],
  [2, '#/u/1', '.profile-head'],
  [2, '#/me/edit', '.form-panel'],
  [2, '#/compose', '.composer'],
  [2, '#/favorites', '.empty'],
  [2, '#/discover', '.topic-tile'],
  [2, '#/search?q=摄影', '.post'],
  [2, '#/messages/1', '.chat-log'],
  [2, '#/post/33', '.reply'],
  [9, '#/admin/users', '[data-rows] .admin-row'],
];
const browser = await launch('chrome');
const checks = [];
try {
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ]) {
    const c = await lab(browser, { width, height });
    try {
      for (const [user, route, ready] of pages) {
        const p = await c.tab(user, route);
        await p.locator(ready).first().waitFor();
        await p.evaluate(axe);
        for (const language of ['zh-CN', 'en-US']) {
          if (language === 'en-US') await p.locator('#site-header [data-language]').click();
          await p.locator('html[lang="' + language + '"]').waitFor({ state: 'attached' });
          const result = await p.evaluate(async () => {
            await document.fonts.ready;
            const { violations, passes, incomplete } = await window.axe.run({
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
            });
            return {
              passRules: passes.length,
              manualReview: incomplete.map((r) => r.id),
              violations: violations.map((r) => ({
                id: r.id,
                impact: r.impact,
                description: r.help,
                nodes: r.nodes.map((n) => ({ element: n.target.join(' '), summary: n.failureSummary })),
              })),
            };
          });
          checks.push({ width, height, route, user, language, ...result });
          if (result.violations.length) {
            process.exitCode = 1;
            console.log(
              width,
              route,
              result.violations.map((r) => r.id + ' (' + r.nodes.length + ')').join(', '),
            );
          }
        }
        await p.context().close();
      }
    } finally {
      await c.close();
    }
  }
} finally {
  record('T11/accessibility.json', { browser: browser.version(), time: new Date().toISOString(), checks });
  console.log(
    'Checked',
    checks.length,
    'pages,',
    checks.filter((c) => c.violations.length).length,
    'with rule violations',
  );
  await browser.close();
}
