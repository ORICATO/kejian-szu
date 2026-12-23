import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { buildSync, transformSync } from 'esbuild';
import sharp from 'sharp';
import { publicDir } from '../config.js';

// Limit slow round trips over the relay. The HTML contains only static code, never session data.
export async function buildPage() {
  const source = readFileSync(join(publicDir, 'index.html'), 'utf8');
  const css = [...source.matchAll(/<link rel="stylesheet" href="(\/styles\/[a-z-]+\.css)" \/>/g)]
    .map((match) => readFileSync(join(publicDir, match[1]), 'utf8'))
    .join('\n');
  const styles = transformSync(css, { loader: 'css', minify: true, target: 'es2022' }).code;
  const script = buildSync({
    entryPoints: [join(publicDir, 'js/app.js')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    minify: true,
    write: false,
    charset: 'utf8',
    legalComments: 'none',
  }).outputFiles[0].text;
  const digest = createHash('sha256').update(script).digest('base64');
  const html = source
    .replace(/<link rel="stylesheet" [^>]+>/g, '')
    .replace(
      '<script type="module" src="/js/app.js"></script>',
      () => `<style>${styles}</style><script type="module">${script}</script>`,
    );
  if (!html.includes(script) || !styles.length) throw Error('公网前端打包失败');
  const formats = { br: brotliCompressSync(html), gzip: gzipSync(html), identity: Buffer.from(html) };
  const images = new Map();
  for (const name of ['szu-watercolor.webp', 'shenzhen.webp']) {
    const bytes = await sharp(join(publicDir, 'assets', name))
      .resize({ width: 1280, withoutEnlargement: true })
      .webp({ quality: 79 })
      .toBuffer();
    images.set('/assets/' + name, bytes);
  }
  return (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    if (images.has(req.path)) {
      res.set('Cache-Control', 'private, max-age=3600');
      return res.type('image/webp').send(images.get(req.path));
    }
    if (req.path !== '/' && req.path !== '/index.html') return next();
    const encoding = req.acceptsEncodings('br', 'gzip', 'identity') || 'identity';
    res.vary('Accept-Encoding');
    if (encoding !== 'identity') res.set('Content-Encoding', encoding);
    const csp = res.get('Content-Security-Policy');
    res.set('Content-Security-Policy', csp + `; script-src 'self' 'sha256-${digest}'`);
    res.set('Cache-Control', 'private, no-cache');
    res.type('html').send(formats[encoding]);
  };
}
