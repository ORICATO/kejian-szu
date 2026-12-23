import { admin, session, student } from '../state/session.js';
import { createOnce, send } from '../api.js';
import {
  $,
  h,
  avatar,
  titleBar,
  time,
  submit,
  empty,
  chars,
  toast,
  failed,
  closeModal,
} from '../components/ui.js';
import { authorLink } from '../components/card.js';
import { preparePosts } from '../components/posts.js';
import { mountSidebar } from '../components/sidebar.js';

export async function detail(view) {
  const path = '/posts/' + view.id;
  const post = await view.fetch(path);
  if (!view.active()) return;
  if (student() && !post.mine && !post.source)
    await send(path + '/views', {}, 'POST', { signal: view.signal });
  view.main.innerHTML = `<div class="columns"><div class="primary-column">${titleBar('动态详情')}
      <div data-posts></div><section class="panel replies"><h2><span class="ui-label" data-msg="commentsTitle">评论</span> <span data-count>${post.commentCount}</span></h2>
      ${
        student()
          ? `<form class="reply-editor">${avatar(session.user, 38)}
        <div><textarea name="comment" rows="2" data-local-placeholder="commentHint" placeholder="写下你的评论…" data-local-aria-label="commentLabel" aria-label="评论内容"></textarea>
        <p class="feedback" role="alert"></p>
        <div class="actions"><small class="muted" data-chars>0 / 300</small><button type="submit" class="btn primary small"><span class="ui-label" data-msg="sendComment">发表评论</span></button></div></div>
      </form>`
          : admin()
            ? ''
            : '<button class="comment-guest" data-student><span class="ui-label" data-msg="loginComment">登录后参与讨论</span></button>'
      }
      <div data-comments></div><button class="text-btn" data-act="older" hidden><span class="ui-label" data-msg="moreComments">加载更多评论</span></button>
      </section>
    </div><aside class="sidebar"></aside></div>`;
  const posts = preparePosts(view, { detail: true });
  posts.draw([post]);
  const list = $('[data-comments]');
  const more = $('[data-act=older]');
  let cursor,
    loaded = 0;
  const render = (c) => `<div class="reply" id="comment-${c.id}">${authorLink(c.author, 38)}<div>
    <a href="#/u/${c.author.id}" data-student class="name">${h(c.author.nickname)}</a> ${time(c.createdAt, true)}
    <p>${h(c.body)}</p></div></div>`;
  async function comments(reset = false, background = false) {
    const data = await view.fetch(path + '/comments' + (reset ? '' : '?cursor=' + cursor), background);
    if (!view.active()) return;
    if (reset) {
      list.replaceChildren();
      loaded = 0;
    }
    list.insertAdjacentHTML('beforeend', data.items.map(render).join(''));
    loaded += data.items.length;
    cursor = data.nextCursor;
    more.hidden = !cursor;
    if (!loaded) list.innerHTML = empty('还没有评论', student() ? '来写下第一条评论吧。' : '');
  }
  view.actions.older = () => comments();
  await Promise.all([comments(true), mountSidebar(view)]);
  const editor = $('.reply-editor');
  if (editor) {
    const field = editor.elements.comment;
    const counter = $('[data-chars]');
    field.oninput = () => {
      counter.textContent = chars(field.value) + ' / 300';
    };
    if (view.query.has('reply')) view.after = () => field.focus();
    editor.onsubmit = (e) => {
      e.preventDefault();
      submit(editor, async () => {
        const result = await createOnce(editor, path + '/comments', { body: field.value }, view.signal);
        field.value = '';
        field.oninput();
        posts.set(result.post);
        $('[data-count]').textContent = result.commentCount;
        if (!loaded) list.replaceChildren();
        if (cursor) {
          while (cursor && view.active()) await comments();
        }
        if (!$('#comment-' + result.comment.id)) {
          list.insertAdjacentHTML('beforeend', render(result.comment));
          loaded++;
        }
        $('#comment-' + result.comment.id)?.scrollIntoView({ block: 'nearest' });
        toast('评论已发表');
        await view.refreshSide();
      });
    };
  }
  view.poll = async () => {
    try {
      const updated = await view.fetch(path, true);
      if (!view.active()) return;
      const prev = posts.entries.get(updated.id);
      if (prev.commentCount !== updated.commentCount) await comments(true, true);
      posts.set(updated);
      $('[data-count]').textContent = updated.commentCount;
      await view.refreshSide();
    } catch (e) {
      if (e.status !== 404) throw e;
      closeModal();
      view.main.innerHTML = failed(e);
      view.poll = null;
    }
  };
}
