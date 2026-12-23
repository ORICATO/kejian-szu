import { statSync } from 'node:fs';
import { join } from 'node:path';
import { sampleDir } from '../config.js';
import { hashSecret } from '../services/password.js';
import { transaction } from './database.js';
import { seedEnglish } from './english.js';
import { seedPhotoStories } from './photo-stories.js';
import photoIndex from './photo-index.json' with { type: 'json' };

const people = [
  ['林禾', '捡一些校园里的光，存进相机里。', ['摄影']],
  ['周宁', '在球场和实验室之间来回跑。', ['运动']],
  ['陈晓', '最近在学做手冲。', []],
  ['糯米团子', '学校里的每只猫，我都认识。', ['小动物', '校园生活']],
  ['许夏', '随身听里装了一整个夏天。', ['音乐', '自习']],
  ['阿远', '建筑系，喜欢骑车和画速写。', ['绘画', '运动']],
  ['青屿', '每周和一本书见面。', ['自习', '阅读']],
  ['宋小满', '吃遍食堂的计划进度缓慢。', ['美食', '摄影']],
  ['校园管理员', '', []],
];

// Newest first. Insert in reverse order to keep id and time in the same order.
// [author, text, topics, minutes ago, visibility, index of original]
const entries = [
  [
    1,
    '深大光影征集 ｜ 一起记录下课后的荔园吧！\n周五傍晚想去文山湖边拍落日，约几位喜欢摄影的同学一起走走。手机、相机都可以，评论区见！',
    ['摄影', '校园生活'],
    8,
  ],
  [
    4,
    '又在图书馆门口偶遇了橘学长。每天准点来晒太阳，这个学期出勤率最高的可能是它。',
    ['校园萌宠', '小动物'],
    22,
  ],
  [
    2,
    '周末球场约局！周六下午四点，南区球场见，三对三还差两位。新手也欢迎，一起来出出汗。',
    ['运动', '篮球'],
    42,
  ],
  [7, '图书馆里的宝藏自习位。三楼靠窗一排，下午四点阳光刚好落到桌上，旁边还有插座。', ['自习', '阅读'], 57],
  [
    8,
    '刚吃完一大碗番茄牛肉面，汤底酸甜。想收集一份深大美食地图，大家平时喜欢去哪个餐厅？',
    ['美食', '食堂探店'],
    86,
  ],
  [5, '草坪音乐会开放点歌啦！周五傍晚六点，带上你想听的那首歌，来湖畔见。', ['音乐', '社团活动'], 115],
  [6, '给昨晚在走廊借我橡皮的同学：模型展顺利收工啦，祝你的图也一遍过！', ['校园生活'], 170],
  [1, '校门集合点。周六傍晚六点，在粤海校区门口等，带上三脚架。', ['摄影'], 201, 'friends'],
  [1, '拍摄备忘。出门前记得给备用电池充电，带上读卡器和清洁布。', ['摄影'], 223, 'private'],
  [
    3,
    '第四周咖啡学习笔记：同一支豆子，水温降两度，酸味就柔和了不少。今天终于没有加糖。',
    ['自习', '咖啡'],
    261,
  ],
  [6, '雨后的荔园好适合拍倒影。有人想带上相机去转一圈吗？', ['摄影', '建筑'], 352],
  [5, '你们复习的时候听什么？我最近在循环一张只有雨声的专辑。', ['音乐', '自习'], 433],
  [
    7,
    '分享一下上周读书会的笔记。\n这学期我们试着取消每人轮流讲书的环节，换成把最想念出来的一段话抄在纸上。到场以后先交换纸条，读到喜欢的句子就去找抄下它的人。\n一开始大家都有点犹豫，后来有人拿着同一本书的两个译本对照着读，围观的人越来越多。临散场前，桌上还剩下一张没人认领的便签，写着一行关于黄昏的诗。\n下周三晚上七点在图书馆附近，我们准备继续试一次。带书来就可以，小说、散文、漫画都欢迎。如果你也有想读给别人听的一段话，欢迎来坐一会儿。',
    ['阅读', '社团活动'],
    589,
  ],
  [1, '今天去文山湖边绕了一圈，终于明白为什么有人愿意绕远路去上课。', ['摄影', '校园生活'], 734],
  [2, '晨跑第一天，沿着内圈跑了三公里。明天也要早起！', ['运动', '跑步'], 810],
  [8, '本周野餐清单：饭团、热茶、水果、坐垫。还有那只一直不肯飞高的小风筝。', ['校园生活', '美食'], 970],
  [
    3,
    '请问哪位同学在东区水房捡到蓝色保温杯了？杯盖上贴了一只小狗。已经找到啦，谢谢大家！',
    ['失物招领'],
    1111,
  ],
  [4, '花圃旁边的小路重新开放了，路过的时候别踩到花苗。', ['花草', '校园生活'], 1320],
  [5, '今晚排练室空出一小时，有想试试尤克里里的同学吗？我带了两把。', ['音乐'], 1500],
  [1, '准备拍一组文山湖的清晨，来得早的朋友可以一起取景。', ['摄影', '小动物'], 1580],
  [6, '想在创意市集摆个小摊，把这学期画的风景做成明信片。', ['绘画', '校园生活'], 1800],
  [7, '今晚的月亮好圆，读完书推门出来刚好看见。', ['摄影', '阅读'], 2170],
  [
    4,
    '明天中午有领养咨询活动，地点在学生活动中心。欢迎先来了解一下照顾小猫需要做哪些准备。',
    ['小动物', '社团活动'],
    2358,
  ],
  [3, '有没有同学一起去看周五的英语话剧？我抢到了两张靠前的票。', ['戏剧'], 2543],
  [2, '校队训练随记：练投篮前先做十分钟热身，结束后记得拉伸。', ['篮球'], 2800],
  [5, '把最喜欢的歌刻成了一张小小的 CD，封面画了宿舍窗外那棵树。', ['音乐', '绘画'], 3230],
  [8, '想吃桂花酒酿圆子了，有没有荔园附近的甜品店推荐？', ['美食'], 3560],
  [1, '准备整理一次校园里的拍照机位。你们最喜欢早晨的湖边，还是傍晚的操场？', ['摄影'], 3680],
  [7, '今天的自习任务全部完成，奖励自己去湖边散步半小时。', ['自习'], 4160],
  [6, '素描本还剩最后一页了，决定留给明年的第一朵木棉花。', ['绘画'], 4460],
  [3, '一起去看看！', [], 98, 'public', 5],
  [2, '上次经过的时候就觉得这里很适合画画。', [], 620, 'public', 13],
  [4, '下次记得叫上我呀。', [], 930, 'public', 15],
];
const replies = [
  [0, 5, '我也想去！上次在文山湖边看到了橘子汽水色的晚霞。'],
  [2, 7, '我来，给我留一个位置。'],
  [2, 6, '带上我的篮球。'],
  [1, 8, '难怪每次路过都能见到它。'],
  [1, 1, '它很会挑晒太阳的位置。'],
  [1, 3, '比我起得早。'],
  [3, 3, '下午去试试看。'],
  [3, 6, '谢谢分享！'],
  [4, 2, '刚好在想午饭吃什么。'],
  [5, 1, '想听一首晴天。'],
  [5, 4, '周五见。'],
  [6, 3, '展览很精彩！'],
  [7, 2, '到时候见。'],
  [9, 8, '下次一起去买豆子。'],
  [10, 1, '雨后路面上的倒影特别好看。'],
  [11, 7, '我比较喜欢纯钢琴。'],
  [12, 3, '我能带两本吗？'],
  [13, 4, '我也喜欢从湖边走。'],
  [15, 5, '风筝下次一定能起飞。'],
  [19, 7, '我可以带一支长焦镜头。'],
  [20, 1, '做好后想留一张给朋友。'],
  [21, 8, '昨晚的月光很温柔。'],
];

async function seedOriginal(db, now) {
  const already = () => db.prepare("SELECT 1 FROM migrations WHERE name='sample-v1'").get();
  if (already()) return false;
  const credentials = await Promise.all(
    people.map(async (_, i) => [
      await hashSecret(i === 8 ? 'Admin@2026' : 'Campus@2026'),
      await hashSecret('KEJIAN-RESET-' + (i === 8 ? '90000001' : '2026000' + (i + 1))),
    ]),
  );
  return transaction(db, () => {
    if (already()) return false;
    const run = (sql, ...args) => db.prepare(sql).run(...args);
    const ago = (minutes) => now - minutes * 60_000;
    const addAvatar = (uid, name) => {
      const file = name + '.webp';
      const size = statSync(join(sampleDir, file)).size;
      return run(
        `INSERT INTO media(owner_id,purpose,storage_key,mime,size,created_at)
        VALUES(?,?,?,'image/webp',?,?)`,
        uid,
        'avatar',
        'sample/' + file,
        size,
        now,
      ).lastInsertRowid;
    };
    const peopleIds = people.map(([nickname, bio, tags], index) => {
      const isAdmin = index === 8;
      const number = isAdmin ? '90000001' : '2026000' + (index + 1);
      const uid = run(
        `INSERT INTO users(student_no,password_hash,recovery_hash,role,nickname,bio,created_at,last_active_at)
        VALUES(?,?,?,?,?,?,?,?)`,
        number,
        ...credentials[index],
        isAdmin ? 'admin' : 'student',
        nickname,
        bio,
        ago(50000),
        ago(2 + index * 4),
      ).lastInsertRowid;
      run('UPDATE users SET avatar_id=? WHERE id=?', addAvatar(uid, 'avatar' + (index + 1)), uid);
      for (const tag of tags) run('INSERT INTO interests VALUES(?,?)', uid, tag);
      return uid;
    });
    const user = (n) => peopleIds[n - 1];
    for (const [from, to] of [
      [1, 2],
      [2, 1],
      [3, 1],
      [1, 4],
      [4, 1],
      [2, 5],
      [5, 7],
      [7, 2],
      [6, 4],
      [8, 1],
      [4, 5],
      [7, 8],
      [6, 1],
    ]) {
      run('INSERT INTO follows VALUES(?,?,?)', user(from), user(to), ago(5000));
    }
    const ids = [];
    const order = entries.map((row, i) => i).sort((a, b) => entries[b][3] - entries[a][3]);
    for (const i of order) {
      const [author, body, tags, age, visibility = 'public', source] = entries[i];
      const uid = user(author);
      if (source !== undefined && !ids[source]) throw new Error('转发时间必须晚于原文');
      const id = run(
        `INSERT INTO posts(author_id,body,visibility,source_id,created_at,updated_at)
        VALUES(?,?,?,?,?,?)`,
        uid,
        body,
        visibility,
        ids[source] ?? null,
        ago(age),
        ago(age),
      ).lastInsertRowid;
      ids[i] = id;
      for (const tag of tags) run('INSERT INTO post_tags VALUES(?,?)', id, tag);
    }
    const likes = [
      [3, 5, 8],
      [1, 3],
      [1, 5, 6],
      [3, 6],
      [1],
      [2, 4],
      [7],
      [2],
      [],
      [8],
      [1],
      [5],
      [],
      [3, 4],
      [1],
      [2],
      [4],
      [3],
      [1],
      [7, 8],
      [8],
      [1],
    ];
    likes.forEach((list, i) =>
      list.forEach((n) => run('INSERT INTO likes VALUES(?,?,?)', user(n), ids[i], ago(entries[i][3] - 1))),
    );
    replies.forEach(([i, author, body], j) => {
      run(
        'INSERT INTO comments(post_id,author_id,body,created_at) VALUES(?,?,?,?)',
        ids[i],
        user(author),
        body,
        ago(entries[i][3] - 2) + j * 1000,
      );
    });
    run("INSERT INTO migrations VALUES('sample-v1',?)", now);
    return true;
  });
}

export async function seed(db, now = Date.now()) {
  const original = await seedOriginal(db, now);
  const store = {
    one: (sql, ...args) => db.prepare(sql).get(...args),
    all: (sql, ...args) => db.prepare(sql).all(...args),
    commit: (items) =>
      transaction(db, () => {
        for (const [sql, ...args] of items) db.prepare(sql).run(...args);
      }),
  };
  const appended = await seedEnglish(store, 'migrations', hashSecret);
  const pictures = await seedPhotoStories(store, 'migrations', photoIndex);
  return original || appended || pictures;
}
