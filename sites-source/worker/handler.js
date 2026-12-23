async function route(db, env, req, ctx) {
  const { method, path } = req;
  if (path.startsWith('/auth/')) return authenticate(db, env, req);
  if (path.startsWith('/admin/')) {
    if (req.user?.role !== 'admin' || !(await isSiteOwner(db, env, req)))
      forbidden('只有站点所有者可以进入管理台');
    return management(db, req);
  }
  if (method === 'GET') {
    if (path === '/posts') return feed(db, req);
    if (path === '/hot') return hot(db, viewer(req));
    if (path === '/search') return search(db, req);
    if (path === '/recommendations') return recommendations(db, requireRole(req));
    if (path === '/me/favorites') return favorites(db, requireRole(req), req.query);
    if (path === '/me/hidden-reposts') return hiddenReposts(db, requireRole(req));
    if (path.startsWith('/me/submissions/'))
      return (
        (await receipt(db, requireRole(req), path.slice('/me/submissions/'.length))) ||
        missing('未找到提交记录')
      );
  }
  if (method === 'PATCH' && path === '/me') return editProfile(db, requireRole(req), req.body);
  if (method === 'POST' && path === '/media') {
    req.status = 201;
    const upload = await mediaUpload(db, env, req, requireRole(req));
    ctx.waitUntil(cleanupMedia(db, env).catch(() => console.warn('Media cleanup deferred')));
    return upload;
  }
  if (method === 'POST' && path === '/posts') {
    req.status = 201;
    return save(db, requireRole(req), req);
  }
  const match = path.match(/^\/(posts|users|media)\/(\d+)(?:\/([a-z]+))?$/);
  if (!match) missing('接口不存在');
  const kind = match[1],
    id = numeric(match[2]),
    action = match[3] || '';
  if (kind === 'media' && !action && method === 'GET') return serveMedia(env, db, req, id);
  if (kind === 'users') {
    if (!action && method === 'GET') return profile(db, id, requireRole(req));
    return visitOrFollow(db, req, id, action);
  }
  if (kind === 'posts') {
    if (method === 'GET' && !action) return detail(db, viewer(req), id);
    if (method === 'GET' && action === 'comments') return comments(db, viewer(req), id, req.query);
    return mutatePost(db, req, id, action);
  }
  missing('接口不存在');
}
async function parseBody(request) {
  const type = request.headers.get('content-type') || '';
  const form = type.startsWith('multipart/form-data');
  if (Number(request.headers.get('content-length')) > (form ? settings.maxImage + 65536 : 81920))
    throw new HttpError(413, 'SIZE', '提交内容过大');
  try {
    if (form) return Object.fromEntries(await request.formData());
    if (type.includes('application/json')) return (await request.json()) || {};
    return {};
  } catch {
    throw new HttpError(400, 'REQUEST', '无法读取提交内容');
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return asset(url.pathname, request);
    const req = {
      request,
      url,
      path: url.pathname.slice(4),
      query: Object.fromEntries(url.searchParams),
      status: 200,
      method: request.method,
    };
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    try {
      const origin = request.headers.get('origin');
      if (
        !['GET', 'HEAD'].includes(req.method) &&
        ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site')
      )
        forbidden('请从本站操作');
      const db = database(env.DB);
      await initialize(env.DB, db);
      await loadSession(db, req, env);
      req.body = await parseBody(request);
      const value = await route(db, env, req, ctx);
      if (value instanceof Response) return value;
      if (req.cookie) headers['Set-Cookie'] = req.cookie;
      if (req.status === 204) return new Response(null, { status: 204, headers });
      return Response.json(value, { status: req.status, headers });
    } catch (e) {
      if (e instanceof HttpError)
        return Response.json(apiIssue(e.code, e.message, e.field), { status: e.status, headers });
      console.error(
        'Campus request failed',
        req.method,
        req.path.split('/')[1],
        String(e.message).slice(0, 200),
      );
      return Response.json(apiIssue('INTERNAL', '服务暂时不可用，请稍后重试'), { status: 500, headers });
    }
  },
};
