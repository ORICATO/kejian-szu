import { once } from 'node:events';
import { dataDir } from './config.js';
import { createApp } from './app.js';
import { openDatabase } from './db/database.js';
import { seed } from './db/seed.js';
import { collectExpired } from './services/media.js';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT 应为有效端口号');
const db = openDatabase();
try {
  if (
    !db.prepare('SELECT 1 FROM users LIMIT 1').get() ||
    db.prepare("SELECT 1 FROM migrations WHERE name='sample-v1'").get()
  )
    await seed(db);
  const maintain = () => {
    try {
      collectExpired(db, dataDir);
    } catch (error) {
      console.error('临时文件清理失败，将于下次重试', error.message);
    }
  };
  maintain();
  const timer = setInterval(maintain, 3600000);
  timer.unref();
  const server = createApp({ db, dir: dataDir }).listen(port, '127.0.0.1');
  await once(server, 'listening');
  console.log(`课间 · 深圳大学校园社区  http://127.0.0.1:${server.address().port}/`);
  console.log('本地数据目录', dataDir);
  const close = () => {
    clearInterval(timer);
    server.close(() => db.close());
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
} catch (error) {
  db.close();
  if (error.code === 'EADDRINUSE') {
    console.error('端口已被占用，请检查现有课间服务，或用 PORT 指定空闲端口');
    process.exitCode = 1;
  } else throw error;
}
