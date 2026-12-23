import assert from 'node:assert/strict';
import { launch, lab, browserNames, record, shoot } from './harness.js';
import { scenarios } from './scenarios.js';

const name = process.env.BROWSER || 'chrome';
const browser = await launch(name);
const selected = process.argv.slice(2);
const results = [];
try {
  for (const [id, test] of Object.entries(scenarios)) {
    if (selected.length && !selected.includes(id)) continue;
    const c = await lab(browser, { withPhotos: test.withPhotos });
    const result = {
      id,
      name: test.name,
      browser: browserNames[name],
      version: browser.version(),
      viewport: '1440×900',
      time: new Date().toISOString(),
      data: test.withPhotos ? '图文样例与隔离测试图片' : '正式图文种子',
      outcome: 'failed',
    };
    const start = Date.now();
    try {
      await test.run(c);
      assert.deepEqual(c.errors, [], '页面控制台错误');
      result.outcome = 'passed';
      console.log('PASS', id, test.name);
    } catch (error) {
      process.exitCode = 1;
      result.error = error.stack;
      console.error('FAIL', id, error);
      for (const [i, p] of c.pages().entries())
        await shoot(p, 'failed', name + '-' + id + '-' + i).catch(() => {});
    } finally {
      result.durationMs = Date.now() - start;
      results.push(result);
      record(id + '/' + name + '.json', result);
      await c.close();
    }
  }
  assert.ok(results.length > 0, '请选择正确的用例编号');
} finally {
  await browser.close();
}
