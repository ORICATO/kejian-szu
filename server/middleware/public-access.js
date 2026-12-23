import { isIP } from 'node:net';
import { HttpError, forbidden } from '../services/validation.js';

// A dedicated loopback listener accepts just the HTTPS origin assigned to this tunnel.
// No forwarded host or incoming request can enable owner access.
export function publicAccess(origin) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin) {
    throw new Error('公网入口必须是一个不含路径的 HTTPS 地址');
  }
  const limits = new Map();
  let end = 0;
  let total = 0;
  return (req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    if (req.get('host')?.toLowerCase() !== url.host) forbidden('请从本站操作');
    const read = req.method === 'GET' || req.method === 'HEAD';
    if (req.get('x-forwarded-proto') !== 'https') {
      if (read && req.get('x-forwarded-proto') === 'http') {
        return res.redirect(308, origin + req.originalUrl);
      }
      forbidden('请从本站操作');
    }
    if (read) return next();
    if (req.get('origin') !== origin || req.get('sec-fetch-site') === 'cross-site') {
      forbidden('请求来源不匹配，请从本站操作');
    }

    // Keep the demo responsive under repeated login, registration and upload requests.
    const now = Date.now();
    if (now >= end) {
      end = now + 60000;
      limits.clear();
      total = 0;
    }
    const last = req.get('x-forwarded-for')?.split(',').pop().trim();
    const client = isIP(last || '') ? last : req.ip;
    const usage = limits.get(client) ?? { auth: 0, uploads: 0, writes: 0 };
    if (total < 900) limits.set(client, usage);
    if (
      ++total > 900 ||
      ++usage.writes > 150 ||
      (/^\/api\/auth\/(login|register|recover)\/?$/i.test(req.path) && ++usage.auth > 24) ||
      (req.is('multipart/form-data') && ++usage.uploads > 40)
    ) {
      res.set('Retry-After', String(Math.ceil((end - now) / 1000)));
      throw new HttpError(429, 'RATE_LIMIT', '操作太频繁，请稍后重试');
    }
    next();
  };
}
