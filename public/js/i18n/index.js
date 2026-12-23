import { copy } from './catalog.js';
import { apiCopy, messageFields } from './api-messages.js';
import { icon } from '../components/icons.js';

const messages = { ...apiCopy, ...copy };
const keys = new Map([...Object.entries(apiCopy), ...Object.entries(copy)].map(([k, [v]]) => [v, k]));
const storageKey = 'kejian.language';
let locale = 'zh-CN';
try {
  if (localStorage.getItem(storageKey) === 'en-US') locale = 'en-US';
} catch {
  /* Storage blocked, use in-memory preference. */
}
const english = () => locale === 'en-US';
const zone = 'Asia/Shanghai';
const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const messageId = (key) => (Object.hasOwn(messages, key) ? key : keys.get(key));
export function translate(key, args = {}) {
  const pair = messages[messageId(key)];
  if (!pair) return key;
  return pair[english() ? 1 : 0].replace(/\{(\w+)\}/g, (_, param) => {
    const value = args[param];
    return value && typeof value === 'object' && value.key
      ? translate(value.key, value.params)
      : String(value ?? '');
  });
}
function description(input, params = {}) {
  if (typeof input === 'object' && input) {
    if (input.key) return input;
    if (input.messageKey) {
      const raw = { ...input.messageParams };
      if (raw.field) raw.field = { key: raw.field };
      return { key: input.messageKey, params: raw };
    }
    input = input.message;
  }
  if (!input) return { key: '' };
  const id = messageId(input);
  if (id) return { key: id, params };
  const fields = messageFields(input);
  if (fields.messageKey) return description(fields);
  return { key: input, params };
}
function meta({ key, params }) {
  const values =
    params && Object.keys(params).length ? ' data-args="' + esc(JSON.stringify(params)) + '"' : '';
  return 'data-msg="' + esc(key) + '"' + values;
}
// Mark only interface text. Names, bios, post bodies and user-entered tags use ordinary escaped markup.
export function label(input, params) {
  const d = description(input, params);
  if (!d.key) return '';
  return `<span class="ui-label" ${meta(d)}>${esc(translate(d.key, d.params))}</span>`;
}
export function attr(name, input, params) {
  const d = description(input, params);
  return `data-local-${name}="${esc(JSON.stringify(d))}" ${name}="${esc(translate(d.key, d.params))}"`;
}
export function bindAttr(node, name, key, params) {
  const d = description(key, params);
  node.setAttribute('data-local-' + name, JSON.stringify(d));
  node.setAttribute(name, translate(d.key, d.params));
}
export function bindText(node, value, params) {
  const d = description(value, params);
  if (d.key) node.dataset.msg = d.key;
  else delete node.dataset.msg;
  if (d.params && Object.keys(d.params).length) node.dataset.args = JSON.stringify(d.params);
  else delete node.dataset.args;
  node.textContent = translate(d.key, d.params);
}
export const describe = description;
export function dateTime(stamp, withClock = true) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    year: 'numeric',
    month: english() ? 'short' : '2-digit',
    day: '2-digit',
    ...(withClock ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).format(stamp);
}
export function relative(stamp) {
  const minutes = Math.max(0, Math.floor((Date.now() - stamp) / 60000));
  if (!minutes) return translate('now');
  if (minutes >= 10080) return dateTime(stamp, false);
  const [unit, n, zh] =
    minutes < 60
      ? ['minute', minutes, '分钟前']
      : minutes < 1440
        ? ['hour', Math.floor(minutes / 60), '小时前']
        : ['day', Math.floor(minutes / 1440), '天前'];
  return english() ? new Intl.RelativeTimeFormat(locale).format(-n, unit) : n + ' ' + zh;
}
export function today() {
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    month: english() ? 'short' : 'long',
    day: 'numeric',
    weekday: english() ? 'short' : 'long',
  })
    .format(new Date())
    .replace('星期', '  星期');
}
export function languageControl() {
  return `<button type="button" class="language-toggle" data-language>${icon('globe', 17)}<span>${english() ? '中文' : 'EN'}</span></button>`;
}
const attributes = ['aria-label', 'title', 'placeholder', 'alt'];
const selectors = [
  '[data-msg]',
  '[data-language]',
  'time[datetime]',
  '[data-today]',
  '[data-time-title]',
  ...attributes.map((n) => '[data-local-' + n + ']'),
].join(',');
const update = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};
function paint(node) {
  if (node.hasAttribute('data-language')) {
    const action = translate(english() ? 'switchChinese' : 'switchEnglish');
    node.setAttribute('aria-label', action);
    node.title = action;
    update(node.querySelector('span'), english() ? '中文' : 'EN');
  }
  if (node.hasAttribute('data-msg'))
    update(node, translate(node.dataset.msg, JSON.parse(node.dataset.args || '{}')));
  for (const name of attributes) {
    const token = node.getAttribute('data-local-' + name);
    if (token) {
      const { key, params } = token.startsWith('{') ? JSON.parse(token) : { key: token };
      node.setAttribute(name, translate(key, params));
    }
  }
  if (node.hasAttribute('data-today')) update(node, today());
  if (node.tagName === 'TIME') {
    const stamp = Date.parse(node.dateTime);
    node.title = dateTime(stamp);
    update(node, node.hasAttribute('data-full') ? dateTime(stamp) : relative(stamp));
  }
  if (node.dataset.timeTitle) node.title = dateTime(Number(node.dataset.timeTitle));
}
function apply(root) {
  if (root.nodeType === 1 && root.matches(selectors)) paint(root);
  root.querySelectorAll(selectors).forEach(paint);
}
let currentTitle = 'square';
export function title(value) {
  currentTitle = value;
  document.title = translate(value) + ' · ' + translate('brand');
}
function switchTo(next) {
  if (next === locale) return;
  const anchor = Array.from(document.querySelectorAll('article.post')).find(
    (el) => el.getBoundingClientRect().bottom > 85,
  );
  const top = anchor?.getBoundingClientRect().top;
  const wasAtTop = window.scrollY < 40;
  locale = next;
  document.documentElement.lang = locale;
  title(currentTitle);
  apply(document);
  document.dispatchEvent(new Event('languagechange'));
  if (!wasAtTop && anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - top);
}
export function initLocale() {
  document.documentElement.lang = locale;
  title(currentTitle);
  apply(document);
  // Existing templates also insert UI after network polls and dialogs. Only explicitly marked nodes participate.
  new MutationObserver((records) => {
    for (const record of records)
      for (const el of record.addedNodes) if (el.nodeType === 1 && el.isConnected) apply(el);
  }).observe(document.body, { subtree: true, childList: true });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-language]')) return;
    switchTo(english() ? 'zh-CN' : 'en-US');
    try {
      localStorage.setItem(storageKey, locale);
    } catch {
      /* Keep working without storage. */
    }
  });
  window.addEventListener('storage', (e) => {
    if (e.key === storageKey) switchTo(e.newValue === 'en-US' ? 'en-US' : 'zh-CN');
  });
}
