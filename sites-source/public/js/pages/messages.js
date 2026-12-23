import { label as msg, attr } from '../i18n/index.js';
import { $, icon, avatar, h, dateTime, dialog, closeModal, empty, feedback } from '../components/ui.js';
import { validateImage, fileTypes } from '../components/forms.js';
import { session, uid } from '../state/session.js';
import { ApiError } from '../api.js';

function bubble(entry, current, peer) {
  const who = entry.mine ? current : peer;
  return `<div class="chat-row ${entry.mine ? 'outgoing' : ''}">
    ${avatar(who, 34)}
    <div class="bubble ${entry.mine ? 'mine' : ''}${entry.image ? ' sticker' : ''}" data-time-title="${entry.when}" title="${dateTime(entry.when)}">${
      entry.image
        ? `<img src="${h(entry.image)}" data-local-alt="sentSticker" alt="已发送表情">`
        : entry.sample
          ? msg('hello')
          : h(entry.text)
    }</div></div>`;
}

export async function messages(view) {
  if (view.id === uid()) throw new ApiError('请选择其他同学发起会话', { status: 400 });
  const threads = session.conversations;
  let thread;
  if (view.id) {
    const peer = await view.fetch('/users/' + view.id);
    thread = threads.get(peer.id) || { items: [] };
    thread.peer = peer;
    threads.set(peer.id, thread);
  }
  const conversations = () => {
    if (!threads.size)
      return '<p class="muted no-history"><span class="ui-label" data-msg="noChat">还没有会话记录</span></p>';
    return [...threads.values()]
      .reverse()
      .map(({ peer, items }) => {
        const last = items.at(-1);
        const note = last?.image ? msg('stickerMsg') : last?.text ? h(last.text) : msg('sayHi');
        return `<a class="student-card ${view.id === peer.id ? 'current' : ''}" href="#/messages/${peer.id}">${avatar(peer, 42)}<div><strong>${h(peer.nickname)}</strong><small>${note}</small></div></a>`;
      })
      .join('');
  };
  const prompt = `<span class="chat-notice">${icon('info', 15)}<span><span class="ui-label" data-msg="mock">仅本机演示，对方不会收到</span></span></span>`;
  view.main.innerHTML = `<div class="panel messages ${thread ? 'chat-active' : ''}">
    <aside><div class="section-head"><h1><span class="ui-label" data-msg="messages">私信</span></h1><a class="icon-button" href="#/search?type=users" data-local-aria-label="findStudents" aria-label="查找同学">${icon('edit')}</a></div>
      <div data-conversations>${conversations()}</div>
    </aside>
    ${
      thread
        ? `<div class="chat-main">
      <div class="chat-head"><a href="#/messages" class="chat-back icon-button" data-local-aria-label="backChats" aria-label="返回会话列表">${icon('back')}</a>
        <a class="name" href="#/u/${view.id}">${h(thread.peer.nickname)}</a>${prompt}</div>
      <div class="chat-log" role="log"><p class="chat-time"><span class="ui-label" data-msg="chatSample">示例对话</span></p>
        ${bubble({ mine: false, sample: true, when: Date.now() }, session.user, thread.peer)}
        ${thread.items.map((m) => bubble(m, session.user, thread.peer)).join('')}
      </div>
      <form class="chat-input">
        <div class="sticker-tray" hidden></div>
        <div class="actions"><button type="button" class="icon-button" data-tray data-local-aria-label="stickers" aria-label="常用表情" data-local-title="stickers" title="常用表情">${icon('smile', 22)}</button>
          <button type="button" class="text-btn" data-pick>${icon('image', 19)}<span class="ui-label" data-msg="addSticker">上传表情包</span></button>
          <input type="file" accept="${fileTypes},image/gif" hidden name="sticker" data-local-aria-label="sticker" aria-label="表情包">
          <small class="muted"><span class="ui-label" data-msg="fileLimit">最大 2 MB</span></small></div>
        <p class="feedback" role="alert"></p>
        <div class="actions"><textarea rows="2" name="message" data-local-aria-label="message" aria-label="消息内容" maxlength="1000" data-local-placeholder="messageHint" placeholder="输入消息，Enter 发送"></textarea>
          <button class="btn primary" type="submit" disabled><span class="ui-label" data-msg="send">发送</span></button></div>
      </form>
    </div>`
        : `<div class="chat-placeholder">${empty(
            threads.size ? '选择一个会话' : '找同学聊一聊',
            '在同学主页点击“私信”，就可以开始对话。',
            '<a class="btn primary" href="#/search?type=users"><span class="ui-label" data-msg="findStudents">查找同学</span></a>',
            'mail',
          )}${prompt}</div>`
    }</div>`;
  if (!thread) return;
  const log = $('.chat-log');
  const form = $('.chat-input');
  const input = form.elements.message;
  const picker = form.elements.sticker;
  const send = $('[type=submit]', form);
  const tray = $('.sticker-tray');
  const bottom = () => {
    log.scrollTop = log.scrollHeight;
  };
  log.addEventListener('load', bottom, true);
  view.after = bottom;
  const append = (entry) => {
    const item = { ...entry, mine: true, when: Date.now() };
    thread.items.push(item);
    threads.delete(view.id);
    threads.set(view.id, thread);
    log.insertAdjacentHTML('beforeend', bubble(item, session.user, thread.peer));
    $('[data-conversations]').innerHTML = conversations();
    tray.hidden = true;
    feedback(form);
    bottom();
  };
  input.oninput = () => {
    send.disabled = !input.value.trim();
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    append({ text });
    input.value = '';
    input.oninput();
    input.focus();
  };
  $('[data-pick]', form).onclick = () => picker.click();
  picker.onchange = async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    try {
      const url = await validateImage(file, { gif: true, maxMb: 2, field: 'sticker' });
      if (!view.active()) {
        URL.revokeObjectURL(url);
        return;
      }
      feedback(form);
      const preview = dialog(
        '表情预览',
        `<img class="sticker-preview" src="${url}" data-local-alt="preview" alt="表情预览">
        <div class="actions"><button class="btn plain" data-act="close"><span class="ui-label" data-msg="cancel">取消</span></button>
        <button class="btn primary" data-send><span class="ui-label" data-msg="sendSticker">发送表情</span></button></div>`,
      );
      preview.addEventListener(
        'close',
        () => {
          if (!session.stickers.includes(url)) URL.revokeObjectURL(url);
        },
        { once: true },
      );
      $('[data-send]', preview).onclick = () => {
        session.stickers.push(url);
        append({ image: url });
        closeModal();
      };
    } catch (e) {
      feedback(form, e);
    }
  };
  $('[data-tray]', form).onclick = () => {
    tray.hidden = !tray.hidden;
    if (tray.hidden) return;
    tray.innerHTML =
      session.stickers
        .map(
          (url, i) =>
            `<button type="button" data-idx="${i}" ${attr('aria-label', 'stickerN', { n: i + 1 })}><img src="${url}" alt=""></button>`,
        )
        .join('') ||
      '<small class="muted"><span class="ui-label" data-msg="emptyStickers">先上传一张表情，发送后可在这里再次选择。</span></small>';
  };
  tray.onclick = (e) => {
    const b = e.target.closest('button');
    if (b) append({ image: session.stickers[Number(b.dataset.idx)] });
  };
}
