import { label as msg } from '../i18n/index.js';
import {
  $,
  avatar,
  time,
  icon,
  h,
  tagChips,
  empty,
  titleBar,
  submit,
  toast,
  visibilitySelect,
} from '../components/ui.js';
import { profileFields, setupProfile } from '../components/forms.js';
import { stream, streamMarkup, preparePosts } from '../components/posts.js';
import { followButton } from '../components/card.js';
import { mountSidebar } from '../components/sidebar.js';
import { session, setUser, uid } from '../state/session.js';
import { send } from '../api.js';
import { go, accountHome } from '../router.js';

function head(person, self) {
  const commands = self
    ? `<a class="btn plain small" href="#/me/edit">${icon('edit', 16)}<span class="ui-label" data-msg="editProfile">编辑资料</span></a>`
    : `${followButton(person)}<a class="btn plain small" href="#/messages/${person.id}">${icon('mail', 16)}<span class="ui-label" data-msg="messages">私信</span></a>`;
  return `<div class="profile-top">
      ${avatar(person, 84)}<div class="actions">${commands}</div></div>
    <h1>${h(person.nickname)}</h1>
    <p class="bio">${person.bio ? h(person.bio) : msg(self ? 'writeBio' : 'noBio')}</p>
    ${tagChips(person.interests)}
    <div class="metrics">
      <span><b>${person.followingCount}</b> ${msg('following')}</span><span><b>${person.followers}</b> <span class="ui-label" data-msg="followers">粉丝</span></span>
      <span><b>${person.visits}</b> <span class="ui-label" data-msg="visits">访问</span></span>
      <span class="active-time">${icon('clock', 15)} <span class="ui-label" data-msg="activeAt">最近活跃</span> ${time(person.lastActiveAt)}</span></div>`;
}
const album = (items) =>
  items.length
    ? `<div class="panel album">${items
        .map(
          (item) => `<a href="#/post/${item.postId}" class="picture">
    <img ${item.alt ? `alt="${h(item.alt)}"` : 'data-local-alt="albumOpen" alt="打开相册中的动态"'} src="${h(item.thumbnailUrl || item.url)}" referrerpolicy="no-referrer" loading="lazy">
    <span class="retry-image"><span class="ui-label" data-msg="original">查看原动态</span></span></a>`,
        )
        .join('')}</div>`
    : `<div class="panel">${empty('相册还是空的', '这里会显示当前可见的原创动态配图。', '', 'image')}</div>`;
const lost = (items) =>
  items.length
    ? `<div class="panel lost-list">${items
        .map(
          (
            r,
          ) => `<div class="hidden-repost"><span><span class="ui-label" data-msg="repostedAt">转发于</span> ${time(r.createdAt, true)}</span>
    <button class="text-btn warning" data-act="remove" data-id="${r.id}"><span class="ui-label" data-msg="delete">删除</span></button></div>`,
        )
        .join('')}</div>`
    : `<div class="panel">${empty('暂无失效转发')}</div>`;

export async function profile(view) {
  const id = view.id;
  const self = id === uid();
  const path = '/users/' + id;
  if (!self && !view.saved) await send(path + '/visits', {}, 'POST', { signal: view.signal });
  let user = await view.fetch(path);
  const title = self ? '我的动态' : 'TA 的动态';
  const sections = [
    ['posts', title],
    ['album', '相册'],
  ];
  if (self) sections.push(['favorites', '我的收藏'], ['hidden', '失效转发']);
  let active = view.query.get('tab');
  if (!sections.some((x) => x[0] === active)) active = 'posts';
  view.main.innerHTML = `<div class="columns"><div class="primary-column">
    <section class="panel profile-head">${head(user, self)}</section>
    <div class="panel tabs profile-tabs">${sections.map(([key, name]) => `<button data-act="profileTab" data-tab="${key}" aria-pressed="${active === key}">${msg(name)}</button>`).join('')}</div>
    <div data-section>${streamMarkup}</div>
    </div><aside class="sidebar"></aside></div>`;
  const area = $('[data-section]', view.main);
  view.actions.profileTab = (button) => {
    const tab = button.dataset.tab;
    if (active !== tab) go('#/u/' + id + '?tab=' + tab);
  };
  let list;
  const refreshSection = async (background = false) => {
    if (active === 'album') area.innerHTML = album(user.album);
    if (active === 'hidden')
      area.innerHTML = lost((await view.fetch('/me/hidden-reposts', background)).items);
  };
  const display = async () => {
    if (['posts', 'favorites'].includes(active)) {
      list = await stream(view, active === 'posts' ? '/posts?scope=author&authorId=' + id : '/me/favorites');
    } else {
      preparePosts(view);
      await refreshSection();
    }
  };
  await Promise.all([mountSidebar(view), display()]);
  view.poll = async () => {
    const changed = await view.fetch(path, true);
    if (!view.active()) return;
    if (JSON.stringify(user) !== JSON.stringify(changed)) {
      user = changed;
      $('.profile-head', view.main).innerHTML = head(user, self);
      if (active === 'album') await refreshSection(true);
    }
    await Promise.all([view.refreshSide(), list?.poll(), active === 'hidden' ? refreshSection(true) : null]);
  };
}

export async function editProfile(view) {
  const user = session.user;
  view.main.innerHTML = `<div class="narrow">${titleBar('编辑资料')}
    <form class="panel form-panel stack" novalidate>
      <p class="muted"><span class="ui-label" data-msg="studentNo">学号</span>　${h(user.studentNo)}</p>
      ${profileFields(user)}
      <label class="field"><span><span class="ui-label" data-msg="defaultRange">新动态默认可见范围</span></span>${visibilitySelect(user.defaultVisibility)}</label>
      <p class="feedback" role="alert"></p>
      <div class="actions"><a class="btn plain" href="${accountHome()}"><span class="ui-label" data-msg="cancel">取消</span></a><button type="submit" class="btn primary"><span class="ui-label" data-msg="saveProfile">保存资料</span></button></div>
    </form></div>`;
  const form = $('form', view.main);
  const collect = setupProfile(view, form);
  form.oninput = () => {
    view.dirty = () => true;
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(form, async () => {
      const fields = await collect(true);
      const next = await send(
        '/me',
        { ...fields, defaultVisibility: form.elements.visibility.value },
        'PATCH',
        { signal: view.signal },
      );
      view.dirty = null;
      setUser(next);
      toast('个人资料已更新');
      go(accountHome(), true);
    });
  };
}
