import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('M0 · 建库与样例脚本可重跑，保留用户修改和固定热榜数据', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kejian-setup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'demo.sqlite');
  const run = (command) => {
    const result = spawnSync(process.execPath, ['server/db/cli.js', command], {
      env: { ...process.env, DATA_DIR: dir },
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(result.status, 0, '初始化命令尚未成功 ' + result.stderr);
  };
  run('init');
  assert.ok(existsSync(path));
  run('seed');
  const db = new DatabaseSync(path);
  try {
    const count = (table, where = '1') =>
      db.prepare('select count(*) n from ' + table + ' where ' + where).get().n;
    assert.equal(count('users', "role='student'"), 11);
    assert.equal(count('users', "role='admin'"), 1);
    assert.equal(count('users', "student_no='20260099'"), 0);
    assert.ok(count('posts', 'source_id IS NULL') >= 30);
    assert.ok(count('posts', 'source_id IS NOT NULL') >= 3);
    assert.ok(count('comments') >= 20);
    assert.equal(count('post_media'), 49, '每张配图只关联一条原帖');
    const total = count('posts');
    const lake = db.prepare("SELECT id,author_id FROM posts WHERE body LIKE '深大光影征集%'").get();
    assert.equal(lake.author_id, 1);
    assert.equal(count('likes', 'post_id=' + lake.id), 3);
    assert.equal(count('comments', 'post_id=' + lake.id), 1);
    assert.equal(count('likes', 'user_id=2 and post_id=' + lake.id), 0);
    assert.deepEqual(db.prepare('pragma foreign_key_check').all(), []);
    db.prepare('update users set nickname=? where id=2').run('改过的名字');
    run('init');
    run('seed');
    assert.equal(db.prepare('select nickname from users where id=2').get().nickname, '改过的名字');
    assert.equal(count('posts'), total);
  } finally {
    db.close();
  }
});
