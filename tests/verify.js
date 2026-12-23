// Run from the project root. Every test owns a fresh SQLite database in the OS temp directory.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const folder = resolve(process.env.EVIDENCE_DIR || '.test-results/verification');
const sources = ['package.json', 'package-lock.json', '.prettierrc.json'];
for (const name of ['server', 'public', 'tests']) {
  for (const entry of readdirSync(name, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) sources.push(join(entry.parentPath, entry.name).replaceAll('\\', '/'));
  }
}
const hash = createHash('sha256');
for (const file of sources.sort()) hash.update(file + '\0').update(readFileSync(file));
const build = hash.digest('hex');
if (process.argv.includes('--fingerprint')) {
  console.log(build);
  process.exit(0);
}
mkdirSync(folder, { recursive: true });
const stats = {
  build,
  started: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  steps: [],
};
function save() {
  writeFileSync(join(folder, 'verification.json'), JSON.stringify(stats, null, 2) + '\n');
}
function run(label, args, env = {}) {
  const started = Date.now();
  console.log('Running', label);
  const result = spawnSync(process.execPath, args, {
    env: { ...process.env, EVIDENCE_DIR: folder, ...env },
    windowsHide: true,
    encoding: 'utf8',
    timeout: 10 * 60_000,
  });
  const report = (result.stdout || '') + (result.stderr || '') + (result.error?.message || '');
  writeFileSync(join(folder, label + '.txt'), report);
  const passed = result.status === 0;
  if (!passed) {
    console.error(label, 'failed', report.slice(-1200));
    process.exitCode = 1;
  } else console.log('PASS', label);
  stats.steps.push({ label, exitCode: result.status, passed, durationMs: Date.now() - started });
  save();
}
run('format', [
  'node_modules/prettier/bin/prettier.cjs',
  '--check',
  'public',
  'server',
  'tests',
  'package.json',
]);
run('api', ['--test', '--test-concurrency=1', 'tests/*.test.js']);
for (const type of ['chrome', 'msedge', 'firefox'])
  run('ui-' + type, ['tests/browser/run.js'], { BROWSER: type });
run('matrix', ['tests/browser/matrix.js'], { WIDTH: '' });
run('shared', ['tests/browser/shared.js']);
run('accessibility', ['tests/browser/accessibility.js']);
stats.finished = new Date().toISOString();
stats.passed = stats.steps.every((s) => s.passed);
save();
console.log('Verification', stats.passed ? 'passed' : 'failed', build);
