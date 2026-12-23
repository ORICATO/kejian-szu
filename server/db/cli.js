import { openDatabase } from './database.js';
import { seed } from './seed.js';
import { dataDir } from '../config.js';

const action = process.argv[2];
if (!['init', 'seed'].includes(action)) throw new Error('可用命令为 init 或 seed');
const db = openDatabase();
try {
  if (action === 'seed') {
    console.log((await seed(db)) ? '已写入课间样例数据' : '样例已存在，原有数据保持不变');
  }
  console.log('数据库已就绪', dataDir);
} finally {
  db.close();
}
