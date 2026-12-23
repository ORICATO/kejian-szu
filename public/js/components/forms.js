import { label as msg, attr, bindAttr, bindText } from '../i18n/index.js';
import { $, $$, icon, avatar, h, chars, feedback } from './ui.js';
import { ApiError, send } from '../api.js';

export const commonTopics = [
  '摄影',
  '运动',
  '自习',
  '音乐',
  '美食',
  '阅读',
  '绘画',
  '校园生活',
  '小动物',
  '社团活动',
  '咖啡',
  '篮球',
];
export const invalid = (field, message) => {
  throw new ApiError(typeof message === 'string' ? message : '', { field, ...(message?.key ? message : {}) });
};
export function secretField(name = 'password', label = '密码', placeholder = '请输入密码') {
  return `<label class="field"><span>${msg(label)}</span>
    <span class="secret"><input type="password" name="${name}" autocomplete="${name === 'password' && location.hash.startsWith('#/login') ? 'current-password' : 'new-password'}"
      ${attr('placeholder', placeholder)}><button type="button" class="icon-button" data-act="togglePassword" data-local-aria-label="show" aria-label="显示密码">${icon('eye', 18)}</button></span></label>`;
}
export function togglePassword(button) {
  const input = button.previousElementSibling;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  button.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
  bindAttr(button, 'aria-label', show ? 'hide' : 'show');
}
export function tagsInput({ interest = false, tags = [] } = {}) {
  const options = [...new Set([...commonTopics, ...tags])];
  return `<fieldset class="tag-input" data-tags>
    <legend>${msg(interest ? 'interest' : 'topic')} <small class="muted" data-tag-count>${tags.length} / 5</small></legend>
    <div class="tag-choices">${options.map((n) => `<button type="button" data-value="${h(n)}" ${commonTopics.includes(n) ? attr('aria-label', n) : `aria-label="${h(n)}"`} aria-pressed="${tags.includes(n)}">${interest ? '' : '# '}${commonTopics.includes(n) ? msg(n) : h(n)}</button>`).join('')}</div>
    ${interest ? '' : `<div class="add-topic"><input name="topic" data-local-aria-label="customTopic" aria-label="自定义话题" data-local-placeholder="customHint" placeholder="输入自定义话题，回车添加" maxlength="32"><button class="btn plain small" type="button" data-add><span class="ui-label" data-msg="add">添加</span></button></div>`}
    <p class="form-error" role="alert"></p></fieldset>`;
}
export function setupTags(form) {
  const box = $('[data-tags]', form);
  const choices = $('.tag-choices', box);
  const chosen = () => $$('[aria-pressed=true]', choices).map((b) => b.dataset.value);
  const warn = (msg) => {
    bindText($('.form-error', box), msg);
  };
  const refresh = () => {
    $('[data-tag-count]', box).textContent = chosen().length + ' / 5';
    warn('');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  choices.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const on = button.getAttribute('aria-pressed') !== 'true';
    if (on && chosen().length >= 5) return warn('最多选择 5 个标签');
    button.setAttribute('aria-pressed', String(on));
    refresh();
  };
  const input = $('[name=topic]', box);
  const add = () => {
    const tag = input.value.trim().replace(/^#+/, '').trim();
    if (!tag || chars(tag) > 16) return warn('话题长度需要 1 至 16 个字');
    if (chosen().length >= 5 && !chosen().includes(tag)) return warn('最多选择 5 个话题');
    let button = $$('button', choices).find((b) => b.dataset.value === tag);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', tag);
      button.dataset.value = tag;
      button.textContent = '# ' + tag;
      choices.append(button);
    }
    button.setAttribute('aria-pressed', 'true');
    input.value = '';
    refresh();
  };
  if (input) {
    $('[data-add]', box).onclick = add;
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        add();
      }
    };
  }
  return () => {
    if (input?.value.trim()) {
      add();
      if (input.value.trim()) invalid('topic', '请先修改或清空待添加的话题');
    }
    return chosen();
  };
}

export const fileTypes = 'image/jpeg,image/png,image/webp';
export async function validateImage(file, { gif = false, maxMb = 5, field = 'file' } = {}) {
  const allowed = fileTypes.split(',');
  if (gif) allowed.push('image/gif');
  if (!file || !allowed.includes(file.type))
    invalid(field, '请选择 JPEG、PNG、WebP' + (gif ? ' 或 GIF' : '') + ' 图片');
  if (file.size > maxMb * 1024 * 1024) invalid(field, '单张图片不能超过 ' + maxMb + ' MB');
  const src = URL.createObjectURL(file);
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    if (image.naturalWidth * image.naturalHeight > 36_000_000) throw new Error();
  } catch {
    URL.revokeObjectURL(src);
    invalid(field, '图片无法读取或尺寸过大，请重新选择');
  }
  return src;
}
export function profileFields(user) {
  return `<div class="avatar-field">
    <div data-avatar-preview>${user ? avatar(user, 64) : icon('user', 28)}</div>
    <div><button class="text-btn" type="button" data-pick>${msg(user ? 'avatarChange' : 'avatarUpload')}</button>
      <button class="text-btn" type="button" data-clear ${user?.avatarUrl ? '' : 'hidden'}><span class="ui-label" data-msg="remove">移除</span></button>
      <p class="muted"><span class="ui-label" data-msg="avatarHelp">JPEG、PNG 或 WebP，最大 2 MB</span></p></div>
    <input type="file" accept="${fileTypes}" name="avatar" data-local-aria-label="avatar" aria-label="头像" hidden>
    </div>
    <label class="field"><span><span class="ui-label" data-msg="nickname">昵称</span></span><input name="nickname" autocomplete="nickname" data-local-placeholder="nicknameHint" placeholder="2 至 16 个字" value="${h(user?.nickname)}"></label>
    <label class="field"><span><span class="ui-label" data-msg="bio">个人简介</span> <small class="muted"><span class="ui-label" data-msg="optional">选填</span></small></span><textarea rows="2" name="bio" data-local-placeholder="bioHint" placeholder="用一句话介绍自己">${h(user?.bio)}</textarea></label>
    ${tagsInput({ interest: true, tags: user?.interests || [] })}`;
}
export function setupProfile(view, form) {
  const getTags = setupTags(form);
  const input = form.elements.avatar;
  const current = $('[data-avatar-preview]', form);
  const clear = $('[data-clear]', form);
  const pick = $('[data-pick]', form);
  let src = null,
    changed = false,
    selectedFile = null,
    selection = 0;
  view.signal.addEventListener(
    'abort',
    () => {
      if (src) URL.revokeObjectURL(src);
    },
    { once: true },
  );
  pick.onclick = () => input.click();
  clear.onclick = () => {
    if (src) URL.revokeObjectURL(src);
    src = null;
    selectedFile = null;
    selection++;
    input.value = '';
    current.innerHTML = icon('user', 28);
    clear.hidden = true;
    changed = true;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  input.onchange = async () => {
    if (!input.files.length) return;
    const file = input.files[0],
      ticket = ++selection;
    try {
      const url = await validateImage(file, { maxMb: 2, field: 'avatar' });
      if (ticket !== selection || view.signal.aborted) {
        URL.revokeObjectURL(url);
        return;
      }
      if (src) URL.revokeObjectURL(src);
      selectedFile = file;
      src = url;
      current.innerHTML = `<img src="${url}" data-local-alt="avatarSelected" alt="已选择的头像">`;
      clear.hidden = false;
      changed = true;
      feedback(form);
    } catch (e) {
      if (ticket === selection) {
        input.value = '';
        feedback(form, e);
      }
    }
  };
  return async (edit = false) => {
    const nickname = form.elements.nickname.value.trim();
    const bio = form.elements.bio.value.trim();
    if (chars(nickname) < 2 || chars(nickname) > 16) invalid('nickname', '昵称需要 2 至 16 个字');
    if (chars(bio) > 120) invalid('bio', '简介最多 120 个字');
    const data = { nickname, bio, interests: getTags() };
    if (input.files[0] && input.files[0] !== selectedFile) invalid('avatar', '正在校验头像，请稍候');
    const file = selectedFile;
    if (edit && file) {
      const upload = new FormData();
      upload.append('file', file);
      upload.append('purpose', 'avatar');
      data.avatarId = (await send('/media', upload, 'POST', { signal: view.signal })).id;
    } else if (edit && changed) data.avatarId = null;
    else if (file) data.avatar = file;
    return data;
  };
}
