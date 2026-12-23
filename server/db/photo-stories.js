import { stories } from './stories.js';

// SQLite and D1 execute these six set-based writes and the marker together.
// Never reseed on a new connection or overwrite sample edits.
export async function seedPhotoStories(store, table, photoIndex) {
  if (!['migrations', 'seed_batches'].includes(table)) throw new Error('Unknown migration table');
  const batch = 'sample-dt-photos-v1';
  const lookup = (name) => store.one('SELECT applied_at FROM ' + table + ' WHERE name=?', name);
  if (await lookup(batch)) return false;
  const baseline = await lookup('sample-v1');
  if (!baseline) return false;
  const roster = await store.all(`SELECT u.id,u.student_no,d.alias FROM users u
 LEFT JOIN demo_students d ON d.user_id=u.id WHERE u.role='student'
 AND (d.alias IS NOT NULL OR u.student_no BETWEEN '20260001' AND '20260008')`);
  const byName = new Map(
    roster.map((person) => [person.alias ?? Number(person.student_no.slice(-2)), person.id]),
  );
  // Older test or imported databases without the original cohort must not be attributed posts.
  if (!stories.every((s) => byName.has(s.author) && s.replies.every(([person]) => byName.has(person))))
    return false;
  const items = stories.map(({ author, age, body, tags, photos, replies }, slot) => {
    const uid = byName.get(author),
      time = baseline.applied_at - 60000 * age;
    return {
      slot,
      uid,
      time,
      body,
      tags,
      photos: photos.map((n) => {
        const key = 'sample/campus/p' + n + '.webp';
        return { key, size: photoIndex[key].size };
      }),
      replies: replies.map(([who, body], j) => ({
        uid: byName.get(who),
        body,
        time: time + 60000 + j * 15000,
      })),
    };
  });
  const rows = JSON.stringify(items);
  const pending = 'NOT EXISTS (SELECT 1 FROM ' + table + " WHERE name='sample-dt-photos-v1')";
  const inserts = [];
  // Newest sample has slot zero and is inserted last. Only this transaction can allocate post IDs here.
  const post = "(SELECT max(id) FROM posts)-json_extract(s.value,'$.slot')";
  const time = "json_extract(s.value,'$.time')";
  const author = "json_extract(s.value,'$.uid')";
  const key = "json_extract(e.value,'$.key')";
  const insert = (name, columns, join = '', suffix = '') =>
    inserts.push([
      `INSERT INTO ${name} SELECT ${columns} FROM json_each(?) s ${join} WHERE ${pending} ${suffix}`,
      rows,
    ]);
  insert(
    'posts(author_id,body,visibility,created_at,updated_at)',
    `${author},json_extract(s.value,'$.body'),'public',${time},${time}`,
    '',
    'ORDER BY s.key DESC',
  );
  insert(
    'post_tags(post_id,tag)',
    post + ',e.value',
    "JOIN json_each(s.value,'$.tags') e",
    'ORDER BY s.key,e.key',
  );
  const photos = "JOIN json_each(s.value,'$.photos') e";
  insert(
    'media(owner_id,purpose,storage_key,mime,size,created_at)',
    `${author},'post',${key},'image/webp',json_extract(e.value,'$.size'),${time}`,
    photos,
  );
  insert(
    'post_media(post_id,media_id,position)',
    post + ',m.id,e.key',
    photos + ' JOIN media m ON m.storage_key=' + key,
  );
  const replies = "JOIN json_each(s.value,'$.replies') e";
  insert(
    'comments(post_id,author_id,body,created_at)',
    `${post},json_extract(e.value,'$.uid'),json_extract(e.value,'$.body'),json_extract(e.value,'$.time')`,
    replies,
  );
  insert('likes(user_id,post_id,created_at)', `json_extract(e.value,'$.uid'),${post},${time}+30000`, replies);
  inserts.push(['INSERT INTO ' + table + ' SELECT ?,? WHERE ' + pending, batch, Date.now()]);
  await store.commit(inserts);
  return true;
}

export function enrichMedia(m, photoIndex) {
  const url = m.external_url || '/api/media/' + m.id;
  const item = photoIndex[m.storage_key];
  return item
    ? {
        id: m.id,
        url,
        thumbnailUrl: url + '?size=small',
        alt: item.alt,
        width: item.width,
        height: item.height,
      }
    : { id: m.id, url };
}
