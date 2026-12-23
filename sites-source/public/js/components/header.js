import { label as msg, languageControl, title } from '../i18n/index.js';
import { admin, session, uid, setUser } from '../state/session.js';
import { send } from '../api.js';
import { HOME, accountHome, go, loginDestination } from '../router.js';

import { $, $$, icon, avatar, h, toast, searchLink } from './ui.js';

const links = [
  ['home', '首页', 'home', HOME],
  ['discover', '发现', 'discover', '#/discover'],
  ['messages', '私信', 'mail', '#/messages'],
];
const titles = {
  home: '荔园广场',
  discover: '发现',
  post: '动态详情',
  register: '注册',
  recover: '找回密码',
  login: '登录',
  compose: '发布动态',
  favorites: '我的收藏',
  messages: '私信',
  u: '个人主页',
  search: '搜索',
  me: '编辑资料',
  admin: '用户管理',
};
const navItem = (view, [key, label, symbol, path]) =>
  `<a href="${path}" ${view.page === key ? 'aria-current="page"' : ''} ${key === 'messages' ? 'data-student' : ''}>${icon(symbol, 20)}${msg(label)}</a>`;

export function header(view) {
  const user = session.user;
  title(view.page === 'compose' && view.id ? '编辑动态' : titles[view.page] || '首页');
  const next = loginDestination(view.path);
  const linksForRole = links.filter(([key]) => !(admin() && key === 'messages'));
  const searchWord = view.page === 'search' ? view.query.get('q') || '' : '';
  const brand = `<a class="brand" href="${HOME}" data-local-aria-label="brandHome" aria-label="课间首页"><img src="/assets/mark.svg" alt="" width="40" height="40"><b><span class="ui-label" data-msg="brand">课间</span></b></a>`;
  const publish = `<a class="btn primary publish" href="#/compose" data-student>${icon('plus', 19)}<span class="ui-label" data-msg="post">发布动态</span></a>`;
  const menu = user
    ? `<details class="menu account">
    <summary data-local-aria-label="accountMenu" aria-label="账号菜单">${avatar(user, 36)}${icon('down', 15)}</summary>
    <div class="popup"><strong>${h(user.nickname)}</strong>
    ${
      admin()
        ? `<a href="#/admin/users">${icon('shield')}<span class="ui-label" data-msg="manageUsers">用户管理</span></a>`
        : `
    <a href="${accountHome()}">${icon('user')}<span class="ui-label" data-msg="myPage">我的主页</span></a>
    <a href="#/favorites">${icon('favorite')}<span class="ui-label" data-msg="savedPosts">我的收藏</span></a>
    <a href="#/me/edit">${icon('edit')}<span class="ui-label" data-msg="editProfile">编辑资料</span></a>`
    }
    <button data-act="logout">${icon('logout')}<span class="ui-label" data-msg="logout">退出登录</span></button></div>
    </details>`
    : `<a class="login-link" href="${h(next)}">${icon('user', 19)}<span><span class="ui-label" data-msg="signin">登录</span></span></a>`;
  const header = $('#site-header');
  const focus = header.querySelector('input:focus');
  const value = header.querySelector('input')?.value;
  const sameView = header.dataset.path === view.path;
  header.dataset.path = view.path;
  header.innerHTML = `<div class="wrap header-inner">${brand}<nav class="top-nav" data-local-aria-label="mainNav" aria-label="主导航">${linksForRole.map((x) => navItem(view, x)).join('')}</nav>
    <form class="global-search" role="search">
      <button class="icon-button" data-local-aria-label="search" aria-label="搜索" type="submit">${icon('search', 19)}</button>
      <input type="search" autocomplete="off" name="q" value="${h(searchWord)}" maxlength="40" data-local-placeholder="searchHint" placeholder="搜索动态、话题、同学" data-local-aria-label="searchHint" aria-label="搜索动态、话题、同学"><kbd>/</kbd>
    </form>
    <div class="header-end">${admin() ? '<a href="#/admin/users" class="btn soft"><span class="ui-label" data-msg="manageUsers">用户管理</span></a>' : publish}<span class="divider"></span>${languageControl()}${menu}</div>
    </div>`;
  const input = $('.global-search input', header);
  $('.global-search button', header).onclick = (e) => {
    if (matchMedia('(max-width:480px)').matches && !input.value.trim()) {
      e.preventDefault();
      input.focus();
    }
  };
  if (sameView && value !== undefined) input.value = value;
  if (focus) {
    input.value = value;
    input.focus();
  }
  $('.global-search', header).onsubmit = (e) => {
    e.preventDefault();
    input.blur();
    go(searchLink(input.value.trim()));
  };
  const nav = $('#bottom-bar');
  nav.innerHTML = admin()
    ? linksForRole.map((x) => navItem(view, x)).join('') +
      navItem(view, ['admin', '管理', 'shield', '#/admin/users'])
    : navItem(view, links[0]) +
      navItem(view, links[1]) +
      `<a class="mobile-publish" href="#/compose" data-student data-local-aria-label="post" aria-label="发布动态">${icon('plus', 25)}</a>` +
      navItem(view, links[2]) +
      navItem(view, ['u', '我的', 'user', uid() ? accountHome() : '#/login']);
  view.actions.logout = async () => {
    await send('/auth/logout', {});
    view.dirty = null;
    setUser(null);
    document.querySelector('#content').replaceChildren();
    toast('已退出登录');
    go(HOME, true);
  };
}
export function initControls() {
  const backTop = $('#back-top');
  backTop.innerHTML = icon('up');
  backTop.onclick = () =>
    window.scrollTo({
      top: 0,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  window.addEventListener(
    'scroll',
    () => {
      backTop.hidden = scrollY < 550;
    },
    { passive: true },
  );
  document.addEventListener('click', (e) => {
    for (const menu of $$('details.menu[open]'))
      if (!menu.querySelector('summary')?.contains(e.target)) menu.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') for (const menu of $$('details.menu[open]')) menu.open = false;
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !$('dialog[open]')) {
      e.preventDefault();
      $('.global-search input')?.focus();
    }
  });
  document.addEventListener(
    'error',
    (e) => {
      if (e.target.tagName !== 'IMG') return;
      const parent = e.target.parentElement;
      if (parent?.classList.contains('avatar')) e.target.remove();
      else if (parent?.classList.contains('picture')) parent.classList.add('broken');
    },
    true,
  );
  document.addEventListener(
    'load',
    (e) => {
      if (e.target.tagName === 'IMG') e.target.parentElement?.classList.remove('broken');
    },
    true,
  );
}
