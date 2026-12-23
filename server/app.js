import express from 'express';
import { apiIssue } from '../public/js/i18n/api-messages.js';
import { publicDir } from './config.js';
import { reads } from './routes/read.js';
import { accounts } from './routes/accounts.js';
import { social } from './routes/social.js';
import { administration } from './routes/admin.js';
import { HttpError } from './services/validation.js';
import { publicAccess } from './middleware/public-access.js';

export function createApp({ db, dir, publicOrigin = null, tunnelPage }) {
  const app = express();
  app.locals.publicOrigin = publicOrigin;
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' blob: data: https:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    });
    next();
  });
  if (publicOrigin) {
    app.use(publicAccess(publicOrigin));
    if (tunnelPage) app.use(tunnelPage);
  } else
    app.use((req, res, next) => {
      if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(req.get('host') || '')) {
        throw new HttpError(403, 'ORIGIN', '请从本站操作');
      }
      next();
    });
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      const origin = req.get('origin');
      if (
        !publicOrigin &&
        !['GET', 'HEAD'].includes(req.method) &&
        ((origin && origin !== 'http://' + req.get('host')) || req.get('sec-fetch-site') === 'cross-site')
      ) {
        throw new HttpError(403, 'ORIGIN', '请求来源不匹配，请从本站操作');
      }
      next();
    },
    express.json({ limit: '80kb' }),
  );
  app.use('/api', accounts(db, dir));
  app.use('/api', social(db, dir));
  if (publicOrigin)
    app.use('/api/admin', () => {
      throw new HttpError(403, 'FORBIDDEN', '只有站点所有者可以进入管理台');
    });
  else app.use('/api/admin', administration(db));
  app.use('/api', reads(db, dir));
  app.use('/api', (req, res) => res.status(404).json(apiIssue('ROUTE', '接口不存在')));
  app.use(express.static(publicDir, { dotfiles: 'deny', maxAge: 0 }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) {
      const { status, code, message, field } = error;
      return res.status(status).json(apiIssue(code, message, field));
    }
    if (error.status === 400 || error.status === 413 || error.status === 404) {
      return res
        .status(error.status)
        .json(apiIssue('REQUEST', error.status === 404 ? '文件不存在' : '请求内容格式或大小不正确'));
    }
    console.error(error);
    res.status(500).json(apiIssue('INTERNAL', '暂时无法处理，请稍后重试'));
  });
  return app;
}
