// Shared by SQLite and the hosted D1 build. All rows are fictional and use the v1 timeline.
const englishPeople = [
  [
    'Emily Chen',
    'Camera in my bag, always looking for the last light of the day.',
    ['Photography', 'CampusLife'],
  ],
  ['Daniel Wilson', 'Basketball after class, quick runs before breakfast.', ['Basketball', 'Running']],
  ['Sophie Lee', 'Ask me about my latest read or the song I have on repeat.', ['Music', 'Reading', 'Food']],
];
// author, minutes before the original seed time, post, topics, reply by, reply
const englishPosts = [
  [
    2,
    880,
    'Thinking about starting a small acoustic group at SZU. I play guitar and can sing a little. Anyone free to jam after class on Thursday?',
    ['Music', 'CampusLife'],
    0,
    'I can bring a ukulele. What song should we start with?',
  ],
  [
    1,
    510,
    "Finished my first 5K this semester! Looking for a running buddy who doesn't mind stopping for breakfast on the way back.",
    ['Running'],
    2,
    'Count me in if we can stop for rice rolls!',
  ],
  [
    0,
    245,
    "What's your favorite spot on the SZU campus? I'm making a little photo map of places to sit between lectures.",
    ['CampusLife', 'Photography'],
    1,
    "Try the shady benches near the courts. They're quiet before lunch.",
  ],
  [
    2,
    82,
    'Finally found a quiet seat by the library window. A good book and a cup of coffee made my afternoon. Any short story recommendations?',
    ['Reading', 'Food'],
    0,
    "I just finished a great collection. I'll bring it to class tomorrow.",
  ],
  [
    1,
    34,
    'Anyone up for basketball this weekend? We need two more players for a friendly game on Saturday. Beginners welcome!',
    ['Basketball'],
    2,
    'My roommate and I can make it. What time should we meet?',
  ],
  [
    0,
    15,
    'The light around Wenshan Lake is beautiful just before sunset. Anyone interested in a photo walk this Friday?',
    ['Photography', 'CampusLife'],
    1,
    "I'm in! I'll bring my film camera.",
  ],
];
const englishDemoSQL =
  "SELECT u.student_no FROM demo_students d JOIN users u ON d.user_id=u.id WHERE d.alias='emily'";
const englishAliases = ['emily', 'daniel', 'sophie'];
export async function seedEnglish(store, table, hashSecret) {
  const batchName = 'sample-en-v1';
  if (!['migrations', 'seed_batches'].includes(table)) throw Error('Unknown migration table');
  const lookup = (key) => store.one('SELECT applied_at FROM ' + table + ' WHERE name=?', key);
  if (await lookup(batchName)) return false;
  const first = await lookup('sample-v1');
  if (!first) return false;
  const when = (age) => first.applied_at - age * 60000;
  const pending = 'NOT EXISTS(SELECT 1 FROM ' + table + " WHERE name='sample-en-v1')";
  const userRef = '(SELECT user_id FROM demo_students WHERE alias=?)';
  const postRef = '(SELECT max(id) FROM posts WHERE author_id=' + userRef + ')';
  for (let attempt = 0; attempt < 3; attempt++) {
    const taken = new Set(
      (
        await store.all(
          "SELECT student_no FROM users WHERE student_no IN ('20260011','20260012','20260013') OR student_no LIKE '20269%'",
        )
      ).map((u) => u.student_no),
    );
    let fallback = 20269001;
    const numbers = englishPeople.map((_, i) => {
      const preferred = String(20260011 + i);
      if (!taken.has(preferred)) return preferred;
      while (taken.has(String(fallback))) fallback++;
      return String(fallback++);
    });
    const hashes = await Promise.all(
      numbers.map(async (n) => [await hashSecret('Campus@2026'), await hashSecret('KEJIAN-RESET-' + n)]),
    );
    const statements = [];
    const insert = (target, fields, ...params) =>
      statements.push(['INSERT INTO ' + target + ' SELECT ' + fields + ' WHERE ' + pending, ...params]);
    for (const [i, [name, bio, tags]] of englishPeople.entries()) {
      const n = numbers[i],
        alias = englishAliases[i];
      insert(
        'users(student_no,password_hash,recovery_hash,nickname,bio,created_at,last_active_at)',
        '?,?,?,?,?,?,?',
        n,
        ...hashes[i],
        name,
        bio,
        when(20000),
        when(i + 1),
      );
      insert('demo_students(alias,user_id)', '?,(SELECT id FROM users WHERE student_no=?)', alias, n);
      for (const tag of tags) insert('interests', userRef + ',?', alias, tag);
    }
    for (const [a, b] of [
      [0, 1],
      [1, 0],
      [2, 0],
      [1, 2],
    ])
      insert('follows', userRef + ',' + userRef + ',?', englishAliases[a], englishAliases[b], when(4000));
    for (const [author, age, body, tags, visitor, comment] of englishPosts) {
      const alias = englishAliases[author],
        other = englishAliases[visitor];
      insert(
        'posts(author_id,body,visibility,created_at,updated_at)',
        userRef + ",?,'public',?,?",
        alias,
        body,
        when(age),
        when(age),
      );
      for (const tag of tags) insert('post_tags', postRef + ',?', alias, tag);
      insert(
        'comments(post_id,author_id,body,created_at)',
        postRef + ',' + userRef + ',?,?',
        alias,
        other,
        comment,
        when(age - 3),
      );
      insert('likes', userRef + ',' + postRef + ',?', other, alias, when(age - 2));
    }
    insert(table, '?,?', batchName, Date.now());
    try {
      await store.commit(statements);
      return true;
    } catch (error) {
      if (await lookup(batchName)) return false;
      if (!/users.student_no/.test(String(error)) || attempt === 2) throw error;
    }
  }
}
export { englishDemoSQL };
