import test from 'node:test';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { client, form, photo } from './helpers.js';
import { openDatabase } from '../server/db/database.js';

test('T10 · 真实服务重启保留账号、帖子、会话与已关联文件，只回收过期孤立媒体', async (t) => {
  // 允许解压目录或 DATA_DIR 的上级路径以点开头，上传文件本身仍受可见性限制。
  const dir = mkdtempSync(join(tmpdir(), '.kejian-start-'));
  let proc;
  async function stop() {
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      const exit = once(proc, 'exit');
      proc.kill();
      await exit;
    }
  }
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  });
  async function start() {
    proc = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, PORT: '0', DATA_DIR: dir },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    proc.stderr.on('data', (data) => {
      logs += data.toString();
    });
    const output = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(''), 12000);
      proc.stdout.on('data', (data) => {
        logs += data.toString();
        const match = logs.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve('');
      });
    });
    assert.ok(output, '本地服务未启动 ' + logs.slice(0, 200));
    return output;
  }
  const url = await start();
  const a = client(url);
  await a.login(1, true);
  const media = await a('POST', '/media', form({ purpose: 'post', file: photo() }), 201);
  const p = await a.post('持久化动态', 'private', { mediaIds: [media.id] });
  const orphan = await a('POST', '/media', form({ purpose: 'post', file: photo() }), 201);
  const fresh = await a('POST', '/media', form({ purpose: 'post', file: photo() }), 201);
  await stop();
  const db = openDatabase(dir);
  const file = join(
    dir,
    'uploads',
    db.prepare('SELECT storage_key FROM media WHERE id=?').get(orphan.id).storage_key,
  );
  db.prepare('UPDATE media SET created_at=1 WHERE id IN (?,?)').run(media.id, orphan.id);
  db.close();
  const newUrl = await start();
  const b = client(newUrl);
  const headers = { cookie: a.cookie() };
  assert.equal((await b('GET', '/posts/' + p.id, undefined, 200, headers)).body, '持久化动态');
  await b('GET', '/media/' + media.id, undefined, 200, headers);
  await b('GET', '/media/' + fresh.id, undefined, 200, headers);
  await b('GET', '/media/' + orphan.id, undefined, 404, headers);
  assert.equal(existsSync(file), false);
  assert.equal((await b.get('/posts')).items.length, 10);
});
