import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createHash, randomBytes, pbkdf2Sync } from 'node:crypto';

const files = {};
const types = {
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
const root = 'public';
const paths = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((i) => i.isFile())
  .map((i) => join(i.parentPath, i.name).replaceAll('\\', '/').slice(root.length))
  .sort();
for (const name of paths) {
  const type = types[extname(name)];
  if (!type || name.split('/').some((v) => v.startsWith('.'))) throw new Error('Unsupported asset: ' + name);
  let bytes = readFileSync(root + name);
  if (name === '/index.html') {
    const preload = paths
      .filter((p) => p.startsWith('/js/') && p !== '/js/app.js')
      .map((p) => '<link rel="modulepreload" href="' + p + '">')
      .join('\n');
    bytes = Buffer.from(bytes.toString().replace('</head>', preload + '\n</head>'));
  }
  files[name] = {
    type,
    hash: createHash('sha256').update(bytes).digest('hex').slice(0, 20),
    binary: extname(name) === '.webp',
    body: bytes.toString(extname(name) === '.webp' ? 'base64' : 'utf8'),
  };
}
// Ship one dependency-free ES module. The fragments deliberately share the Worker's module scope.
const inputs = [
  'validation',
  'english',
  'stories',
  'photo-stories',
  'storage',
  'queries',
  'accounts',
  'mutations',
  'handler',
];
// Photos are server-only. Only /api/media may return a file, after checking the current post.
const photoIndex = JSON.parse(readFileSync('worker/photo-index.json', 'utf8'));
const photoFiles = {};
for (const key of Object.keys(photoIndex)) {
  if (!/^sample\/campus\/p\d+\.webp$/.test(key)) throw Error('Unexpected sample path');
  for (const variant of [key, key.replace('.webp', '-small.webp')]) {
    const bytes = readFileSync('worker/' + variant);
    if (
      !bytes.subarray(8, 12).equals(Buffer.from('WEBP')) ||
      bytes.includes('EXIF') ||
      bytes.includes('XMP ')
    )
      throw Error('Unsanitized asset: ' + key);
    photoFiles[variant] = bytes.toString('base64');
  }
}
if (Object.keys(photoFiles).length !== 98) throw Error('Incomplete campus assets');
const source =
  readFileSync('public/js/i18n/api-messages.js', 'utf8').replace(/^export /gm, '') +
  '\n' +
  inputs.map((n) => '// ' + n + '\n' + readFileSync('worker/' + n + '.js', 'utf8')).join('\n');
const samples = JSON.parse(readFileSync('worker/samples.json', 'utf8'));
// Use the same demo format as worker/accounts.js without publishing any stored hashes.
function demoHash(value) {
  const salt = randomBytes(16).toString('hex');
  return salt + '.' + pbkdf2Sync(value, salt, 100000, 32, 'sha256').toString('hex');
}
for (const user of samples.users) {
  const student = user.role === 'student';
  user.password_hash = demoHash(student ? 'Campus@2026' : randomBytes(32));
  user.recovery_hash = demoHash(student ? 'KEJIAN-RESET-' + user.student_no : randomBytes(32));
}
if (
  samples.users.length !== 9 ||
  samples.posts.length !== 33 ||
  samples.media.some((m) => m.purpose !== 'avatar')
)
  throw Error('Version 1 fixtures must stay immutable. Additional fixtures are separate batches.');
mkdirSync('dist/server', { recursive: true });
mkdirSync('dist/.openai', { recursive: true });
cpSync('.openai/hosting.json', 'dist/.openai/hosting.json');
cpSync('drizzle', 'dist/.openai/drizzle', { recursive: true });
writeFileSync(
  'dist/server/index.js',
  'const photoFiles=' +
    JSON.stringify(photoFiles) +
    ';\nconst photoIndex=' +
    JSON.stringify(photoIndex) +
    ';\nconst files=' +
    JSON.stringify(files) +
    ';\nconst samples=' +
    JSON.stringify(samples) +
    ';\n' +
    source,
);
console.log(
  'Packaged',
  paths.length,
  'browser files, bilingual sample posts and',
  Object.keys(photoIndex).length,
  'campus images with thumbnails',
);
