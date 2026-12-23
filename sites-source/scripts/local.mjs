// Local development only. Match the D1 statement/batch interface against a separate SQLite store.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';

function localDB(raw) {
  class Query {
    constructor(sql, values = []) {
      this.sql = sql;
      this.values = values;
    }
    bind(...values) {
      if (values.length > 100 || values.includes(undefined)) throw Error('Unsupported D1 parameters');
      return new Query(this.sql, values);
    }
    first(key) {
      const row = raw.prepare(this.sql).get(...this.values);
      return key ? (row?.[key] ?? null) : (row ?? null);
    }
    all() {
      return { results: raw.prepare(this.sql).all(...this.values), success: true };
    }
    run() {
      const stmt = raw.prepare(this.sql);
      if (stmt.columns().length) return this.all();
      const info = stmt.run(...this.values);
      return {
        success: true,
        results: [],
        meta: { changes: info.changes, last_row_id: info.lastInsertRowid },
      };
    }
  }
  return {
    prepare: (sql) => new Query(sql),
    batch(queries) {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const results = queries.map((q) => q.run());
        raw.exec('COMMIT');
        return results;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
export function local(dir) {
  if (dir) mkdirSync(join(dir, 'uploads'), { recursive: true });
  const sqlite = new DatabaseSync(dir ? join(dir, 'preview.sqlite') : ':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON;CREATE TABLE IF NOT EXISTS applied (file TEXT PRIMARY KEY)');
  for (const name of readdirSync('drizzle')
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    if (sqlite.prepare('SELECT file FROM applied WHERE file=?').get(name)) continue;
    sqlite.exec('BEGIN');
    for (const sql of readFileSync(join('drizzle', name), 'utf8').split('--> statement-breakpoint'))
      sqlite.exec(sql);
    sqlite.prepare('INSERT INTO applied VALUES(?)').run(name);
    sqlite.exec('COMMIT');
  }
  const memory = new Map();
  const bucketPath = (key) => {
    if (!/^[a-z0-9.-]+$/.test(key) || key.startsWith('.')) throw Error('Invalid local media ID');
    return join(dir, 'uploads', key);
  };
  return {
    sqlite,
    DB: localDB(sqlite),
    BUCKET: {
      put(key, bytes) {
        if (dir) writeFileSync(bucketPath(key), new Uint8Array(bytes));
        else memory.set(key, bytes);
      },
      get(key) {
        const body = dir
          ? existsSync(bucketPath(key))
            ? readFileSync(bucketPath(key))
            : null
          : memory.get(key);
        return body ? { body } : null;
      },
      delete(key) {
        if (dir) rmSync(bucketPath(key), { force: true });
        else memory.delete(key);
      },
    },
    close() {
      sqlite.close();
    },
  };
}
export function serve(app, env) {
  const server = createServer(async (req, res) => {
    try {
      const payload = ['GET', 'HEAD'].includes(req.method)
        ? {}
        : { body: Readable.toWeb(req), duplex: 'half' };
      const request = new Request('http://' + req.headers.host + req.url, {
        method: req.method,
        headers: req.headers,
        ...payload,
      });
      const response = await app.fetch(request, env, { waitUntil: (work) => work.catch(console.error) });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      console.error(e);
      res.writeHead(500).end();
    }
  });
  return server;
}
