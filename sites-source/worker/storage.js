// Bind every request value separately. D1 only accepts positional parameters.
function database(binding) {
  const statement = (sql, ...args) => {
    if (args.length === 1 && args[0] !== null && typeof args[0] === 'object') {
      const input = args[0];
      args = [];
      sql = sql.replace(/:([a-zA-Z]\w*)/g, (_, name) => {
        if (!(name in input)) throw Error('Missing SQL parameter ' + name);
        args.push(input[name]);
        return '?';
      });
    }
    const query = binding.prepare(sql);
    return args.length ? query.bind(...args) : query;
  };
  return {
    statement,
    batch: (items) => binding.batch(items),
    prepare: (sql) => ({
      get: (...args) => statement(sql, ...args).first(),
      all: async (...args) => (await statement(sql, ...args).all()).results,
      run: (...args) => statement(sql, ...args).run(),
    }),
  };
}

// A single transaction populates the empty site. Concurrent initial requests cannot reset an edited sample.
const initialized = new WeakSet();
async function initialize(binding, db) {
  if (initialized.has(binding)) return;
  const init = async () => {
    if (await db.prepare('SELECT name FROM seed_batches WHERE name=?').get('sample-v1')) return;
    const now = Date.now();
    const batch = [];
    const pending = "NOT EXISTS (SELECT 1 FROM seed_batches WHERE name='sample-v1')";
    for (const [name, rows] of Object.entries(samples)) {
      const keys = Object.keys(rows[0]);
      const records = rows.map((o) =>
        Object.fromEntries(keys.map((k) => [k, k.endsWith('_at') && o[k] != null ? now + o[k] : o[k]])),
      );
      const fields = keys.map((k) => "json_extract(value,'$." + k + "')").join(',');
      batch.push(
        db.statement(
          `INSERT INTO ${name} (${keys.join(',')}) SELECT ${fields} FROM json_each(?) WHERE ${pending}`,
          JSON.stringify(records),
        ),
      );
    }
    batch.push(db.statement('UPDATE users SET avatar_id=id WHERE id<=9 AND ' + pending));
    batch.push(db.statement("INSERT OR IGNORE INTO seed_batches VALUES('sample-v1',?)", now));
    await db.batch(batch);
  };
  await init();
  const store = {
    one: (sql, ...values) => db.prepare(sql).get(...values),
    all: (sql, ...values) => db.prepare(sql).all(...values),
    commit: (items) => db.batch(items.map(([sql, ...values]) => db.statement(sql, ...values))),
  };
  await seedEnglish(store, 'seed_batches', deriveSecret);
  await seedPhotoStories(store, 'seed_batches', photoIndex);
  initialized.add(binding);
}

function asset(path, request) {
  const item = files[path === '/' ? '/index.html' : path];
  if (!item?.type) return new Response('Not found', { status: 404 });
  const tag = '"' + item.hash + '"';
  const headers = {
    'Content-Type': item.type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': item.binary ? 'private, max-age=86400' : 'private, no-cache',
    ETag: tag,
  };
  if (request.headers.get('if-none-match') === tag) return new Response(null, { status: 304, headers });
  const data = item.binary ? Uint8Array.from(atob(item.body), (c) => c.charCodeAt(0)) : item.body;
  return new Response(request.method === 'HEAD' ? null : data, { headers });
}

async function serveMedia(env, db, req, id) {
  const row = await db
    .prepare(
      `SELECT m.*,pm.post_id,u.id AS active_avatar FROM media m
    LEFT JOIN post_media pm ON pm.media_id=m.id LEFT JOIN users u ON u.avatar_id=m.id WHERE m.id=?`,
    )
    .get(id);
  if (!row) missing('图片不存在');
  if (row.post_id) await readable(db, viewer(req), row.post_id);
  else if (!row.active_avatar && row.owner_id !== viewer(req)) missing('图片不可见');
  if (row.external_url) return Response.redirect(row.external_url, 302);
  let data;
  if (row.storage_key.startsWith('sample/campus/')) {
    const key =
      req.query.size === 'small' ? row.storage_key.replace(/\.webp$/, '-small.webp') : row.storage_key;
    const encoded = photoFiles[key];
    if (encoded) data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  } else if (row.storage_key.startsWith('sample/')) {
    const file = files['/assets/avatars/' + row.storage_key.slice(7)];
    if (file) data = Uint8Array.from(atob(file.body), (c) => c.charCodeAt(0));
  } else {
    data = (await env.BUCKET.get(row.storage_key))?.body;
  }
  if (!data) missing('图片已失效');
  return new Response(data, {
    headers: { 'Content-Type': row.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
