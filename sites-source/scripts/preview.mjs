import './build.mjs';
import { local, serve } from './local.mjs';
const app = (await import('../dist/server/index.js')).default;
const env = local('.sites-runtime/local');
const port = Number(process.env.PORT || 4188);
const server = serve(app, env).listen(port, '127.0.0.1', () =>
  console.log('Local: http://127.0.0.1:' + server.address().port + '/'),
);
process.on('SIGINT', () => server.close(() => env.close()));
