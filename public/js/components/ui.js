import { label as msg, dateTime, relative, bindText, languageControl } from '../i18n/index.js';
import { icon } from './icons.js';
export { icon };
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);
export const chars = (value) => Array.from(value || '').length;
export const $ = (key, root = document) => root.querySelector(key);
export const $$ = (key, root = document) => [...root.querySelectorAll(key)];
export const timeZone = 'Asia/Shanghai';
export { dateTime };
export function time(stamp, full = false) {
  return (
    '<time datetime="' +
    new Date(stamp).toISOString() +
    '" title="' +
    h(dateTime(stamp)) +
    '"' +
    (full ? ' data-full' : '') +
    '>' +
    (full ? dateTime(stamp) : relative(stamp)) +
    '</time>'
  );
}
export function avatar(person, size = 44) {
  const style = `style="--size:${size}px"`;
  const first = h([...person.nickname][0]);
  return `<span class="avatar tone-${person.id % 5}" aria-hidden="true" ${style}>${first}${person.avatarUrl ? `<img src="${h(person.avatarUrl)}" alt="">` : ''}</span>`;
}
export const visibility = {
  public: ['globe', '公开'],
  friends: ['users', '仅好友'],
  private: ['lock', '仅自己'],
};
export function visibilitySelect(current = 'public') {
  return `<select class="select" data-local-aria-label="range" aria-label="可见范围" name="visibility">${Object.entries(
    visibility,
  )
    .map(
      ([v, [, label]]) =>
        `<option data-msg="${v}" value="${v}" ${v === current ? 'selected' : ''}>${label}</option>`,
    )
    .join('')}</select>`;
}
export const searchLink = (word, type = 'posts') => '#/search?' + new URLSearchParams({ q: word, type });
export function tagChips(tags) {
  return tags?.length
    ? `<div class="chips">${tags.map((tag) => `<a href="${h(searchLink('#' + tag))}" class="tag"># ${h(tag)}</a>`).join('')}</div>`
    : '';
}
export function titleBar(name, extra = '') {
  return `<div class="titlebar"><button class="icon-button" data-act="back" data-local-aria-label="back" aria-label="返回">${icon('back')}</button><h1>${msg(name)}</h1>${extra}</div>`;
}
export function empty(title, message = '', action = '', symbol = 'comment') {
  return `<div class="empty"><span>${icon(symbol, 28)}</span><strong>${msg(title)}</strong>${message ? `<p>${msg(message)}</p>` : ''}${action}</div>`;
}
export function failed(error) {
  const missing = [404, 403].includes(error.status);
  const cta = missing
    ? '<a class="btn soft" href="#/home?tab=all"><span class="ui-label" data-msg="backHome">返回首页</span></a>'
    : '<button class="btn soft" data-act="retry"><span class="ui-label" data-msg="retry">重新加载</span></button>';
  return `<section class="panel">${empty(error, '', cta, 'info')}</section>`;
}
let toastTimer;
export function toast(message) {
  const el = $('#toast');
  bindText(el, message);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

export const modal = $('#modal');
export function closeModal() {
  if (modal.open) modal.close();
  delete modal.dataset.boundPost;
  modal.className = '';
  modal.replaceChildren();
}
export function dialog(title, content, theme = '') {
  closeModal();
  modal.className = theme;
  modal.innerHTML = `<div class="modal-top"><h2 id="modal-title">${msg(title)}</h2>${languageControl()}
    <button class="icon-button" data-act="close" type="button" data-local-aria-label="close" aria-label="关闭">${icon('close')}</button></div>${content}`;
  modal.showModal();
  return modal;
}
export function confirmAction(title, message, ok, work, { danger = false } = {}) {
  const root = dialog(
    title,
    `<p class="dialog-copy">${msg(message)}</p><p class="feedback" role="alert"></p>
    <div class="actions"><button class="btn plain" data-act="close"><span class="ui-label" data-msg="cancel">取消</span></button>
    <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-ok>${msg(ok)}</button></div>`,
  );
  const accept = $('[data-ok]', root);
  accept.onclick = async () => {
    accept.disabled = true;
    try {
      await work();
      if (accept.isConnected) closeModal();
    } catch (e) {
      if (accept.isConnected) bindText($('.feedback', root), e);
      accept.disabled = false;
    }
  };
  return root;
}
export function feedback(form, error) {
  $$('[aria-invalid]', form).forEach((el) => el.removeAttribute('aria-invalid'));
  const box = $('.feedback', form);
  if (box) bindText(box, error || '');
  if (error?.field) {
    const field = form.elements.namedItem(error.field);
    if (field?.focus) {
      field.setAttribute('aria-invalid', 'true');
      field.addEventListener(
        'input',
        () => {
          if (field.hasAttribute('aria-invalid')) feedback(form);
        },
        { once: true },
      );
      field.focus();
    }
  }
}
export async function submit(form, work) {
  const button = $('[type=submit]', form);
  if (form.dataset.busy === 'yes') return;
  form.dataset.busy = 'yes';
  button.disabled = true;
  feedback(form);
  try {
    await work();
  } catch (e) {
    if (form.isConnected) feedback(form, e);
  } finally {
    delete form.dataset.busy;
    button.disabled = false;
  }
}
