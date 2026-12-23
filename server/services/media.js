import multer from 'multer';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { writeFileSync, rmSync } from 'node:fs';
import { settings } from '../config.js';
import { check, HttpError } from './validation.js';

export function receive(field, maxBytes) {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes + 1, files: 1, fields: 12, fieldSize: 10000 },
  }).single(field);
  return (req, res, next) =>
    parse(req, res, (error) => {
      if (!error) return next();
      const large = error.code === 'LIMIT_FILE_SIZE';
      next(
        new HttpError(large ? 413 : 400, 'UPLOAD', large ? '图片超过大小限制' : '请上传一张有效图片', field),
      );
    });
}

// Decode and re-encode uploads. This checks the actual image, strips metadata and normalizes orientation.
export async function decodeImage(file, purpose, field = 'file') {
  check(file?.buffer?.length, '请选择图片', field);
  const avatar = purpose === 'avatar';
  if (file.size > (avatar ? settings.maxAvatar : settings.maxImage)) {
    throw new HttpError(413, 'FILE_SIZE', avatar ? '头像不能超过 2 MB' : '单张图片不能超过 5 MB', field);
  }
  try {
    const input = sharp(file.buffer, { limitInputPixels: 36_000_000, failOn: 'error' });
    const { format } = await input.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format) || file.mimetype !== 'image/' + format) throw new Error();
    const side = avatar ? 512 : 2400;
    return await input
      .rotate()
      .resize(side, side, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'INVALID_IMAGE', '请使用完整的 JPEG、PNG 或 WebP 图片', field);
  }
}

export function saveImage(db, dir, owner, purpose, bytes) {
  const key = randomUUID() + '.webp';
  const file = join(dir, 'uploads', key);
  writeFileSync(file, bytes, { flag: 'wx' });
  try {
    return db
      .prepare(
        `INSERT INTO media(owner_id,purpose,storage_key,mime,size,created_at)
      VALUES(?,?,?,'image/webp',?,?)`,
      )
      .run(owner, purpose, key, bytes.length, Date.now()).lastInsertRowid;
  } catch (e) {
    rmSync(file, { force: true });
    throw e;
  }
}

export function collectExpired(db, dir) {
  const cutoff = Date.now() - 24 * 3600_000;
  const unused = db
    .prepare(
      `SELECT id,storage_key FROM media m
    WHERE m.created_at<? AND (m.storage_key IS NULL OR m.storage_key NOT LIKE 'sample/%')
      AND NOT EXISTS(SELECT 1 FROM users WHERE avatar_id=m.id)
      AND NOT EXISTS(SELECT 1 FROM post_media WHERE media_id=m.id)`,
    )
    .all(cutoff);
  for (const row of unused) {
    if (row.storage_key && !/^[a-f0-9-]{36}\.webp$/.test(row.storage_key)) continue;
    if (row.storage_key) rmSync(join(dir, 'uploads', row.storage_key), { force: true });
    db.prepare('DELETE FROM media WHERE id=?').run(row.id);
  }
  db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now());
}
