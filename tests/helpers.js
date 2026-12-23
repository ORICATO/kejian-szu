import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../server/db/database.js';
import { seed } from '../server/db/seed.js';
import { createApp } from '../server/app.js';

export function form(body) {
  const f = new FormData();
  for (const [k, v] of Object.entries(body)) f.append(k, Array.isArray(v) ? JSON.stringify(v) : v);
  return f;
}
export function photo(name = 'avatar9') {
  return new File(
    [readFileSync(new URL('../server/db/photos/' + name + '.webp', import.meta.url))],
    name + '.webp',
    { type: 'image/webp' },
  );
}

export function client(url) {
  let cookie = '';
  async function send(method, path, body, status = 200, headers = {}) {
    const formData = body instanceof FormData;
    const r = await fetch(url + '/api' + path, {
      method,
      headers: {
        cookie,
        origin: url,
        ...(!formData && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: formData ? body : JSON.stringify(body),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data =
      r.status === 204
        ? null
        : r.headers.get('content-type')?.includes('application/json')
          ? await r.json()
          : await r.arrayBuffer();
    assert.equal(r.status, status, `${method} ${path} → ${r.status} ${JSON.stringify(data)?.slice(0, 200)}`);
    if (status >= 400) assert.ok(data.code && data.message, 'error response must be structured');
    return { data, headers: r.headers };
  }
  const api = (method, path, body, status, headers) =>
    send(method, path, body, status, headers).then((r) => r.data);
  return Object.assign(api, {
    send,
    cookie: () => cookie,
    get: (p, status) => api('GET', p, undefined, status),
    login: (id, remember = false, status = 200) =>
      api(
        'POST',
        '/auth/login',
        {
          studentNo: id === 9 ? '90000001' : '2026000' + id,
          password: id === 9 ? 'Admin@2026' : 'Campus@2026',
          remember,
        },
        status,
      ),
    post: (body, visibility = 'public', extra = {}) =>
      api('POST', '/posts', { body, visibility, ...extra }, 201),
  });
}

export async function fixture(t, { withPhotos = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kejian-tests-'));
  const db = openDatabase(dir);
  await seed(db);
  // Only test databases bind temporary images to the three visibility levels.
  if (withPhotos) {
    for (const row of db
      .prepare("SELECT id FROM posts WHERE author_id=1 AND (body LIKE '深大光影%' OR visibility<>'public')")
      .all()) {
      const file = 'test-' + row.id + '.webp';
      const data = readFileSync(new URL('../server/db/photos/avatar9.webp', import.meta.url));
      writeFileSync(join(dir, 'uploads', file), data);
      const media = db
        .prepare(
          "INSERT INTO media(owner_id,purpose,storage_key,mime,size,created_at) VALUES(1,'post',?,'image/webp',?,?)",
        )
        .run(file, data.length, Date.now()).lastInsertRowid;
      db.prepare('INSERT INTO post_media VALUES(?,?,0)').run(row.id, media);
    }
  }
  const server = createApp({ db, dir }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const guest = client(url);
  const login = async (id) => {
    const user = client(url);
    await user.login(id);
    return user;
  };
  const dispose = async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  };
  if (t) t.after(dispose);
  return { dir, db, server, url, guest, login, dispose };
}
