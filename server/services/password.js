import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export const token = () => randomBytes(32).toString('base64url');
export const tokenHash = (value) => createHash('sha256').update(value).digest('hex');
export const recoveryCode = () => randomBytes(12).toString('hex').toUpperCase().match(/.{6}/g).join('-');

export async function hashSecret(value) {
  const salt = randomBytes(16).toString('hex');
  const bytes = await derive(value, salt, 64);
  return salt + '.' + bytes.toString('hex');
}

export async function verifySecret(value, hash) {
  const [salt, expected] = hash.split('.');
  const actual = await derive(value, salt, 64);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}
