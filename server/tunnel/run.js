import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as ipcServer, createConnection } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dataDir } from '../config.js';
import { createApp } from '../app.js';
import { openDatabase } from '../db/database.js';
import { seed } from '../db/seed.js';
import { collectExpired } from '../services/media.js';
import { assignedOrigin, sshArguments } from './provider.js';
import { buildPage } from './page.js';
import { makeQr } from './qr.js';

const dir = join(dataDir, 'tunnel');
const addressFile = join(dir, '公网地址.txt');
const qrFile = join(dir, '手机扫码.png');
const key = createHash('sha256').update(dataDir.toLowerCase()).digest('hex').slice(0, 20);
const pipe = process.platform === 'win32' ? String.raw`\\.\pipe\kejian-${key}` : join(dir, 'control.sock');

function control(command) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(pipe);
    let response = '';
    socket.setEncoding('utf8');
    socket.setTimeout(3000, () => socket.destroy(new Error('本地公网进程没有响应')));
    socket.once('connect', () => socket.write(command + '\n'));
    socket.on('data', (chunk) => {
      response += chunk;
    });
    socket.once('end', () => resolve(response));
    socket.once('error', (e) => (['ENOENT', 'ECONNREFUSED'].includes(e.code) ? resolve(null) : reject(e)));
  });
}

async function serve() {
  const tunnelPage = await buildPage();
  mkdirSync(dir, { recursive: true });
  let db,
    child,
    retry,
    closing = false,
    origin = '',
    web = null,
    attempts = 0,
    connected = false;
  const gateway = createServer((req, res) => {
    if (!web) {
      res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    web(req, res);
  });
  const controlServer = ipcServer((socket) => {
    socket.on('error', () => {});
    socket.setTimeout(3000, () => socket.destroy());
    socket.once('data', (data) => {
      if (data.toString().trim() === 'stop') {
        socket.end('公网入口已关闭。');
        void close();
      } else socket.end(origin ? origin + '/' : '正在连接公网，请稍后查看地址。');
    });
  });
  function publish(value) {
    origin = value;
    web = value ? createApp({ db, dir: dataDir, publicOrigin: value, tunnelPage }) : null;
    writeFileSync(addressFile, value ? value + '/\r\n' : '', 'utf8');
    rmSync(qrFile, { force: true });
    if (value) {
      console.log('课间公网入口  ' + value + '/');
      makeQr(value + '/')
        .then((png) => {
          if (origin === value) writeFileSync(qrFile, png);
        })
        .catch((error) => console.error('生成二维码失败', error.message));
    }
  }
  async function close() {
    if (closing) return;
    closing = true;
    clearTimeout(retry);
    publish('');
    if (child && child.exitCode === null && !child.signalCode) child.kill();
    controlServer.close();
    if (gateway.listening) {
      gateway.closeAllConnections();
      await new Promise((resolve) => gateway.close(resolve));
    }
    db?.close();
  }
  function connect() {
    let ready = false;
    const client = spawn('ssh', sshArguments(gateway.address().port), {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = client;
    const deadline = setTimeout(() => {
      if (!ready) client.kill();
    }, 35000);
    client.once('error', (err) => console.error('OpenSSH 启动失败', err.code));
    for (const stream of [client.stdout, client.stderr]) {
      createInterface({ input: stream }).on('line', (line) => {
        if (closing || client !== child) return;
        const assigned = assignedOrigin(line);
        if (assigned && !ready) {
          ready = connected = true;
          attempts = 0;
          clearTimeout(deadline);
          publish(assigned);
        } else if (
          /Host key verification failed|Permission denied \(|Could not resolve hostname|Connection timed out|remote port forwarding failed|Connection refused/i.test(
            line,
          )
        ) {
          console.error(line.slice(0, 160));
        }
      });
    }
    client.once('close', () => {
      clearTimeout(deadline);
      if (closing) return;
      publish('');
      if (ready && client.exitCode === 0) {
        console.log('服务商已结束本次会话。需要时可再次启动公网。');
        void close();
        return;
      }
      if (attempts >= (connected ? 5 : 2)) {
        console.error('暂时无法建立隧道，请检查网络和系统 OpenSSH 客户端。');
        process.exitCode = 1;
        void close();
        return;
      }
      const seconds = Math.min(60, 5 * 2 ** Math.min(4, attempts++));
      console.log('隧道已断开，' + seconds + ' 秒后重新连接。');
      retry = setTimeout(connect, seconds * 1000);
    });
  }
  controlServer.listen(pipe);
  await once(controlServer, 'listening');
  try {
    publish('');
    db = openDatabase();
    if (
      !db.prepare('SELECT 1 FROM users LIMIT 1').get() ||
      db.prepare("SELECT 1 FROM migrations WHERE name='sample-v1'").get()
    )
      await seed(db);
    collectExpired(db, dataDir);
    setInterval(() => {
      try {
        collectExpired(db, dataDir);
      } catch (error) {
        console.error(error.message);
      }
    }, 3600000).unref();
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    process.on('exit', () => {
      if (child?.exitCode === null && !child.signalCode) child.kill();
    });
    console.log('正在建立公网连接。按 Ctrl+C 或运行“关闭公网”即可停止。');
    connect();
  } catch (err) {
    await close();
    throw err;
  }
}
try {
  const operation = process.argv[2] || 'start';
  if (!['start', 'status', 'stop'].includes(operation)) throw new Error('选择 start、status 或 stop');
  const reply = await control(operation);
  if (reply) console.log(reply);
  else if (operation === 'start') await serve();
  else console.log('公网入口未启动。');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
