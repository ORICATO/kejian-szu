import { translate } from './i18n/index.js';
import { api } from './api.js';
import { session, uid, student, admin, setUser } from './state/session.js';
import { $, closeModal, confirmAction, failed, toast } from './components/ui.js';

export const HOME = '#/home?tab=all';
export const main = $('#content');
let current;
let previous = '';
let rendering = 0;
const scrollPositions = new Map();
export function parse(hash = location.hash) {
  if (typeof hash !== 'string') return null;
  const match = hash.match(
    /^#\/(home|discover|post|login|register|recover|u|me|compose|favorites|messages|search|admin)(?:\/([1-9]\d*|users|edit))?(?:\?(.*))?$/,
  );
  if (!match) return null;
  const [, page, part, query] = match;
  if ((page === 'admin' && part !== 'users') || (page === 'me' && part !== 'edit')) return null;
  if (['post', 'u'].includes(page) && !Number(part)) return null;
  if (['compose', 'messages'].includes(page) && part && !Number(part)) return null;
  if (part && !['admin', 'me', 'post', 'u', 'compose', 'messages'].includes(page)) return null;
  return { page, id: Number(part) || null, query: new URLSearchParams(query), path: hash };
}
export function go(hash, replace = false) {
  if (!parse(hash)) hash = HOME;
  if (location.hash === hash) return current?.reload();
  if (replace) location.replace(hash);
  else location.hash = hash;
}
export function accountHome() {
  return admin() ? '#/admin/users' : student() ? '#/u/' + uid() : HOME;
}
export function loginDestination(path) {
  return (
    '#/login' +
    (parse(path) && !/^#\/(login|register|recover|admin)/.test(path)
      ? '?next=' + encodeURIComponent(path)
      : '')
  );
}
export function requireStudent(next = location.hash) {
  if (student()) return true;
  if (admin()) toast('当前使用管理员账号，请切换至学生账号');
  else
    confirmAction('登录后继续', '使用学号登录，即可和深大同学互动。', '去登录', () =>
      go(loginDestination(next)),
    );
  return false;
}

export function startRouter(renderHeader, routes) {
  history.scrollRestoration = 'manual';
  document.addEventListener('account-switch', () => scrollPositions.clear());
  let resyncing = false;
  async function resync() {
    if (resyncing) return;
    resyncing = true;
    if (current) {
      current.dirty = null;
      current.controller.abort();
    }
    setUser(null);
    closeModal();
    main.replaceChildren();
    try {
      const { user } = await api('/auth/me', { background: true });
      if (user) {
        setUser(user);
        toast('其他标签页已切换账号');
        return go(accountHome(), true);
      }
    } catch {
      session.ready = false;
    } finally {
      resyncing = false;
    }
    toast('账号状态已变化，请重新登录');
    go(loginDestination(location.hash), true);
  }
  document.addEventListener('session-lost', resync);
  async function pulse() {
    const view = current;
    if (!view || document.hidden || !view.loaded || view.syncing || !view.active()) return;
    view.syncing = true;
    try {
      const { user, englishDemo, localAdmin } = await view.fetch('/auth/me', true);
      session.englishDemo = englishDemo;
      session.localAdmin = localAdmin;
      if (!view.active()) return;
      if ((user?.id || 0) !== uid()) {
        return resync();
      }
      if (JSON.stringify(user) !== JSON.stringify(session.user)) {
        setUser(user);
        renderHeader(view);
      }
      await view.poll?.();
    } catch (e) {
      if (e.name !== 'AbortError' && view.active()) {
        if ([403, 404].includes(e.status)) main.innerHTML = failed(e);
        else if (!view.networkWarning) toast('暂时无法刷新，已保留当前内容');
        view.networkWarning = true;
      }
    } finally {
      view.syncing = false;
    }
  }

  async function render({ restore = false } = {}) {
    const dest = parse();
    if (!dest) return go(HOME, true);
    if (current) {
      if (current.dirty?.() && dest.path !== current.path && !confirm(translate('leave'))) {
        history.replaceState(null, '', current.path);
        return;
      }
      if (current.owner === uid())
        scrollPositions.set(current.path, { top: scrollY, batches: current.batches });
      previous = current.path;
      current.controller.abort();
      current.cleanup?.();
    }
    const n = ++rendering;
    closeModal();
    const controller = new AbortController();
    const { signal } = controller;
    const saved = restore ? scrollPositions.get(dest.path) : null;
    const view = {
      ...dest,
      main,
      controller,
      signal,
      owner: uid(),
      saved,
      batches: 1,
      actions: {},
      loaded: false,
      active: () => !signal.aborted && n === rendering,
      fetch: (path, background = false) => api(path, { signal, background }),
      on: (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal }),
      reload: (keep = true) => render({ restore: keep }),
      header: () => renderHeader(view),
      back: () =>
        previous && previous !== view.path && !/^#\/(login|register|recover|compose)/.test(previous)
          ? history.back()
          : go(HOME),
    };
    current = view;
    try {
      if (!session.ready || (uid() && !['login', 'register', 'recover'].includes(dest.page))) {
        const { user, englishDemo, localAdmin } = await view.fetch('/auth/me');
        session.englishDemo = englishDemo;
        session.localAdmin = localAdmin;
        if (!view.active()) return;
        if (uid() && uid() !== user?.id) return resync();
        setUser(user);
        view.owner = uid();
      }
      if (uid() && ['login', 'register', 'recover'].includes(dest.page)) return go(accountHome(), true);
      const studentOnly =
        ['u', 'me', 'compose', 'favorites', 'messages'].includes(dest.page) ||
        (dest.page === 'home' && dest.query.get('tab') === 'following');
      if (!uid() && studentOnly) return go(loginDestination(dest.path), true);
      renderHeader(view);
      if ((studentOnly && !student()) || (dest.page === 'admin' && !admin())) {
        main.innerHTML = failed({ message: '当前账号无权访问这个页面', status: 403 });
        return;
      }
      main.className = 'wrap page-' + dest.page;
      const old = main.firstChild;
      const wait = setTimeout(() => {
        if (view.active() && old === main.firstChild)
          main.innerHTML =
            '<div class="page-wait" role="status"><span class="ui-label" data-msg="loading">正在加载…</span></div>';
      }, 320);
      try {
        await routes[dest.page](view);
      } finally {
        clearTimeout(wait);
      }
      if (!view.active()) return;
      view.loaded = true;
      scrollTo(0, saved?.top ?? 0);
      if (!saved) main.focus({ preventScroll: true });
      view.after?.();
    } catch (error) {
      if (view.active() && error.name !== 'AbortError') {
        if (!error.status && !error.network) console.error(error);
        main.innerHTML = failed(error);
        scrollTo(0, 0);
      }
    }
  }

  document.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-act]');
    const link = e.target.closest('a[href]');
    const guarded = e.target.closest('[data-student]');
    if (link?.classList.contains('skip')) {
      e.preventDefault();
      main.focus();
      return;
    }
    if (guarded && !student()) {
      e.preventDefault();
      requireStudent(guarded.dataset.student || link?.getAttribute('href') || location.hash);
      return;
    }
    if (link?.hash === location.hash && !button) {
      e.preventDefault();
      if (!current?.dirty?.()) render();
    }
    if (!button || button.disabled || button.dataset.pending) return;
    const action = button.dataset.act;
    if (!action) return;
    e.preventDefault();
    if (action === 'retry') return render();
    if (action === 'close') return closeModal();
    if (action === 'back') return current.back();
    const handler = current?.actions[action];
    if (!handler) return;
    button.dataset.pending = '1';
    try {
      await handler(button, e);
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (!error.status && !error.network) console.error(error);
      if (error.status === 404 && current?.poll) await current.poll().catch(() => {});
      toast(error.message);
    } finally {
      delete button.dataset.pending;
    }
  });
  for (const event of ['pointerdown', 'keydown']) {
    document.addEventListener(event, () => $('#toast').classList.remove('show'), { capture: true });
  }
  window.addEventListener('hashchange', () => render({ restore: history.state?.visited === true }));
  window.addEventListener('beforeunload', (event) => {
    if (current?.dirty?.()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pulse();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) pulse();
  });
  setInterval(pulse, 15000);
  const mark = () => history.replaceState({ visited: true }, '', location.href);
  window.addEventListener('hashchange', mark);
  if (!parse()) history.replaceState(null, '', HOME);
  mark();
  return render();
}
