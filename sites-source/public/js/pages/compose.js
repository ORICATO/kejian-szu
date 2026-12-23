import { label as msg, attr, describe } from '../i18n/index.js';
import {
  $,
  h,
  chars,
  icon,
  avatar,
  titleBar,
  dialog,
  closeModal,
  visibilitySelect,
  toast,
  feedback,
  submit,
} from '../components/ui.js';
import { tagsInput, setupTags, validateImage, invalid, fileTypes } from '../components/forms.js';
import { sourceBox } from '../components/card.js';
import { session } from '../state/session.js';
import { ApiError, createOnce, send } from '../api.js';
import { HOME, go } from '../router.js';

function imageEditor(view, form, post) {
  const media = post?.media.map((m) => ({ ...m })) || [];
  const file = form.elements.file;
  const previews = $('.preview', form);
  const controls = $('.media-controls', form);
  let reading = false;
  const clean = (m) => {
    if (m.file) URL.revokeObjectURL(m.url);
  };
  view.signal.addEventListener('abort', () => media.forEach(clean), { once: true });
  function paint() {
    previews.innerHTML = media
      .map(
        (m, i) => `<div class="picture" data-idx="${i}">
      <img src="${h(m.url)}" ${attr('alt', 'photo', { n: i + 1 })} referrerpolicy="no-referrer">
      <span class="retry-image"><span class="ui-label" data-msg="broken">链接不可用</span></span>
      <button type="button" ${attr('aria-label', 'removePhoto', { n: i + 1 })}>${icon('close', 16)}</button>
    </div>`,
      )
      .join('');
    $('[data-size]', controls).textContent = media.length + ' / 9';
    for (const btn of controls.querySelectorAll('button')) btn.disabled = reading || media.length >= 9;
  }
  previews.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button || form.dataset.busy) return;
    const [item] = media.splice(Number(button.parentElement.dataset.idx), 1);
    clean(item);
    view.dirty = () => true;
    paint();
    feedback(form);
  };
  $('[data-local]', form).onclick = () => file.click();
  file.onchange = async () => {
    if (!file.files.length) return;
    feedback(form);
    const files = [...file.files];
    file.value = '';
    if (files.length + media.length > 9) {
      feedback(form, { message: '上传和链接合计最多 9 张，请减少选择数量。' });
      return;
    }
    reading = true;
    paint();
    const errors = [];
    try {
      for (const blob of files) {
        try {
          const url = await validateImage(blob);
          if (!view.active()) {
            URL.revokeObjectURL(url);
            return;
          }
          media.push({ file: blob, url });
          view.dirty = () => true;
        } catch (e) {
          errors.push({ name: blob.name, error: describe(e) });
        }
      }
    } finally {
      reading = false;
      paint();
    }
    if (errors.length) feedback(form, { key: 'fileProblem', params: errors[0] });
  };
  $('[data-external]', form).onclick = () => {
    const root = dialog(
      '添加图片链接',
      `<form class="stack" novalidate>
      <label class="field"><span><span class="ui-label" data-msg="urlLabel">HTTPS 图片地址</span></span><input autofocus type="url" name="externalUrl" placeholder="https://…" maxlength="2048"></label>
      <p class="muted"><span class="ui-label" data-msg="externalNote">外链由原网站提供。即使动态限制可见范围，原地址仍可能公开。</span></p>
      <p class="feedback" role="alert"></p>
      <div class="actions"><button type="button" class="btn plain" data-act="close"><span class="ui-label" data-msg="cancel">取消</span></button>
        <button class="btn primary" type="submit"><span class="ui-label" data-msg="addImage">添加图片</span></button></div></form>`,
    );
    const linkForm = $('form', root);
    linkForm.onsubmit = (e) => {
      e.preventDefault();
      submit(linkForm, async () => {
        const raw = linkForm.elements.externalUrl.value.trim();
        let url;
        try {
          url = new URL(raw);
        } catch {
          invalid('externalUrl', '请输入有效的 HTTPS 图片链接');
        }
        if (url.protocol !== 'https:' || url.username || url.password)
          invalid('externalUrl', '仅支持不含登录凭据的 HTTPS 图片链接');
        if (media.length >= 9) invalid('externalUrl', '最多添加 9 张配图');
        media.push({ url: url.href });
        view.dirty = () => true;
        paint();
        closeModal();
      });
    };
  };
  paint();
  // Persist one media ID at a time. A retry reuses IDs returned by previous successful uploads.
  return async () => {
    if (reading) invalid('file', '正在读取图片，请稍候');
    for (const [index, m] of media.entries()) {
      if (m.id) continue;
      let body = { purpose: 'post', externalUrl: m.url };
      if (m.file) {
        body = new FormData();
        body.append('file', m.file);
        body.append('purpose', 'post');
      }
      try {
        m.id = (await send('/media', body, 'POST', { signal: view.signal })).id;
      } catch (e) {
        throw new ApiError(e.message, {
          field: 'file',
          key: 'imageNumber',
          params: { n: index + 1, error: describe(e) },
        });
      }
    }
    return media.map((m) => m.id);
  };
}

export async function compose(view) {
  const post = view.id ? await view.fetch('/posts/' + view.id) : null;
  if (post && !post.mine) throw new ApiError('只能编辑自己的动态', { status: 403 });
  const repost = Boolean(post?.source);
  const limit = repost ? 200 : 1000;
  const person = session.user;
  view.main.innerHTML = `<div class="narrow composer">${titleBar(post ? '编辑动态' : '发布动态')}
    <form class="panel form-panel stack" novalidate>
      <div class="student-card">${avatar(person, 44)}<div><strong>${h(person.nickname)}</strong><small><span class="ui-label" data-msg="university">深圳大学</span></small></div></div>
      <div class="writing"><textarea name="body" ${attr('aria-label', repost ? 'shareNote' : 'body')} rows="${repost ? 3 : 6}" ${attr('placeholder', repost ? 'shareIdea' : 'whatsNew')}>${h(post?.body)}</textarea>
        <div class="muted" data-length></div></div>
      ${
        repost
          ? sourceBox(post.source)
          : `
        <div class="preview"></div>
        <div class="media-controls">
          <button type="button" data-local>${icon('image', 19)}<span class="ui-label" data-msg="upload">上传图片</span></button>
          <button type="button" data-external>${icon('link', 18)}<span class="ui-label" data-msg="url">图片链接</span></button>
          <small class="muted" data-size></small>
          <input type="file" name="file" multiple hidden data-local-aria-label="chooseImages" aria-label="选择配图" accept="${fileTypes}">
        </div>
        <small class="muted upload-help"><span class="ui-label" data-msg="imageFormats">支持 JPEG、PNG 和 WebP，单张不超过 5 MB</span></small>
        ${tagsInput({ tags: post?.tags })}`
      }
      <p class="feedback" role="alert"></p>
      <div class="actions spread compose-submit">
        <label><span><span class="ui-label" data-msg="range">可见范围</span></span>${visibilitySelect(post?.visibility || person.defaultVisibility)}</label>
        <button type="submit" class="btn primary">${icon(post ? 'check' : 'send', 18)}${msg(post ? 'saveEdit' : 'post')}</button>
      </div>
    </form></div>`;
  const form = $('form', view.main);
  const field = form.elements.body;
  const counter = $('[data-length]', form);
  const count = () => {
    const n = chars(field.value.trim());
    counter.textContent = n + ' / ' + limit;
    counter.classList.toggle('warning', n > limit);
  };
  count();
  form.oninput = () => {
    count();
    view.dirty = () => true;
  };
  const upload = repost ? null : imageEditor(view, form, post);
  const selected = repost ? null : setupTags(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(form, async () => {
      const body = field.value.trim();
      if (!body && !repost) invalid('body', '请填写动态正文');
      if (chars(body) > limit) invalid('body', { key: 'bodyLong', params: { n: limit } });
      const data = { body, visibility: form.elements.visibility.value };
      if (!repost) {
        data.tags = selected();
        data.mediaIds = await upload();
      }
      if (post) data.version = post.version;
      const saved = post
        ? await send('/posts/' + post.id, data, 'PATCH', { signal: view.signal })
        : await createOnce(form, '/posts', data, view.signal);
      view.dirty = null;
      toast(post ? '动态已更新' : '发布成功');
      go(post ? '#/post/' + saved.id : HOME, true);
    });
  };
}
