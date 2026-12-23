import { label as msg, describe } from '../i18n/index.js';
import {
  $,
  h,
  avatar,
  icon,
  time,
  toast,
  empty,
  confirmAction,
  closeModal,
  failed,
} from '../components/ui.js';
import { send } from '../api.js';

function row(person) {
  const banned = person.status === 'banned';
  return `<div class="admin-row" data-id="${person.id}">
    <div class="student-card">${avatar(person, 42)}<div><strong>${h(person.nickname)}</strong><small>${h(person.studentNo)}</small></div></div>
    <span class="badge ${banned ? 'banned' : ''}">${msg(banned ? 'statusBanned' : 'statusNormal')}</span>
    <span class="muted">${time(person.lastActiveAt, true)}</span>
    <div class="actions"><button class="btn plain small" data-act="adminReset"><span class="ui-label" data-msg="resetProfile">重置资料</span></button>
    <button class="btn small ${banned ? 'soft' : 'plain warning'}" data-act="adminStatus">${msg(banned ? 'unban' : 'ban')}</button></div>
  </div>`;
}
export async function adminPage(view) {
  view.main.innerHTML = `<div class="admin-page"><div class="admin-top"><div><h1><span class="ui-label" data-msg="manageUsers">用户管理</span></h1>
    <p class="muted"><span class="ui-label" data-msg="adminHelp">管理学生账号状态和公开资料</span></p></div>
    <form class="actions"><input class="control" type="search" name="q" data-local-aria-label="searchStudent" aria-label="搜索学生" maxlength="40" data-local-placeholder="searchByNo" placeholder="输入学号或昵称">
    <button type="submit" class="btn primary">${icon('search', 17)}<span class="ui-label" data-msg="search">搜索</span></button></form></div>
    <section class="panel"><div class="admin-row labels"><span><span class="ui-label" data-msg="students">同学</span></span><span><span class="ui-label" data-msg="status">账号状态</span></span><span><span class="ui-label" data-msg="activeAt">最近活跃</span></span><span><span class="ui-label" data-msg="actions">操作</span></span></div>
    <div data-rows></div></section></div>`;
  const results = $('[data-rows]');
  const form = $('form', view.main);
  const field = form.elements.q;
  let users = [];
  let search = '',
    token = 0;
  async function load(background = false) {
    const n = ++token;
    const { items } = await view.fetch('/admin/users?q=' + encodeURIComponent(search), background);
    if (!view.active() || n !== token) return;
    users = items;
    results.innerHTML =
      items.map(row).join('') || empty('没有找到学生账号', '换个学号或昵称再试试。', '', 'search');
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    search = field.value.trim();
    load().catch((error) => {
      results.innerHTML = failed(error);
    });
  };
  field.oninput = () => {
    if (!field.value) form.requestSubmit();
  };
  function update(button, reset) {
    const user = users.find((u) => u.id === Number(button.closest('.admin-row').dataset.id));
    const ban = user.status !== 'banned';
    const action = reset ? '重置' : ban ? '封禁' : '解封';
    const effect = reset
      ? '将重置头像、昵称、简介和兴趣。账号凭据及动态会保留。'
      : ban
        ? '封禁将结束当前所有会话，并禁止该账号登录。'
        : '解封后，同学可以重新登录。';
    confirmAction(
      action + (reset ? '资料' : '账号'),
      {
        key: 'adminAction',
        params: { name: user.nickname, number: user.studentNo, warning: describe(effect) },
      },
      '确认' + action,
      async () => {
        const path = '/admin/users/' + user.id;
        if (reset) await send(path + '/reset-profile', {}, 'POST', { signal: view.signal });
        else
          await send(path + '/status', { status: ban ? 'banned' : 'active' }, 'PATCH', {
            signal: view.signal,
          });
        closeModal();
        await load();
        toast(reset ? 'resetOk' : ban ? 'banOk' : 'unbanOk');
      },
      { danger: reset || ban },
    );
  }
  view.actions.adminReset = (b) => update(b, true);
  view.actions.adminStatus = (b) => update(b, false);
  view.poll = () => load(true);
  await load();
}
