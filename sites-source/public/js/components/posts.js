import { label as msg, bindText } from '../i18n/index.js';
import { createOnce, send } from '../api.js';
import { HOME, go } from '../router.js';
import { uid, student, session } from '../state/session.js';
import {
  $,
  $$,
  icon,
  dialog,
  closeModal,
  visibilitySelect,
  toast,
  empty,
  confirmAction,
  submit,
  modal,
} from './ui.js';
import { postCard, sourceBox, lightbox } from './card.js';

function updateExpand(element) {
  for (const body of $$('.post:not(.full) .post-body', element)) {
    const button = body.nextElementSibling;
    if (button)
      button.hidden = !body.classList.contains('expanded') && body.scrollHeight <= body.clientHeight + 1;
  }
}
const savedList = (view) =>
  view.page === 'favorites' || (view.page === 'u' && view.query.get('tab') === 'favorites');
function emptyPosts(view) {
  if (view.page === 'home' && view.query.get('tab') === 'following')
    return empty(
      '暂无关注动态',
      '关注同学后，TA 的新动态会出现在这里。',
      `<a href="${HOME}" class="btn soft"><span class="ui-label" data-msg="browse">浏览全站</span></a>`,
      'users',
    );
  if (savedList(view))
    return empty(
      '还没有收藏',
      '收藏喜欢的动态，就能在这里找到。',
      `<a href="${HOME}" class="btn soft"><span class="ui-label" data-msg="browseShort">去看看</span></a>`,
      'favorite',
    );
  if (view.page === 'search')
    return empty(
      '没有找到相关动态',
      '换个关键词，或者试试搜索话题。',
      '<a class="btn soft" href="#/search"><span class="ui-label" data-msg="clear">清空搜索</span></a>',
      'search',
    );
  return empty(
    '暂时还没有动态',
    '',
    student() && (view.page !== 'u' || view.id === uid())
      ? '<a class="btn soft" href="#/compose"><span class="ui-label" data-msg="firstPost">发布第一条动态</span></a>'
      : '',
    'comment',
  );
}

export function preparePosts(view, options = {}) {
  const { detail = false } = options;
  const entries = new Map();
  const postOf = (el) => entries.get(Number(el.closest('[data-post]').dataset.post));
  const html = (p) => postCard(p, options);
  const elFor = (id) => $('[data-post="' + id + '"]', view.main);
  const renderButtons = () => updateExpand(view.main);
  view.on(window, 'resize', renderButtons);
  view.on(document, 'languagechange', renderButtons);
  const api = {
    entries,
    draw(posts, append = false) {
      const area = $('[data-posts]', view.main);
      if (!append) {
        area.replaceChildren();
        entries.clear();
      }
      const fresh = posts.filter((p) => !entries.has(p.id));
      for (const post of fresh) entries.set(post.id, post);
      if (!entries.size) area.innerHTML = `<div class="panel">${emptyPosts(view)}</div>`;
      else area.insertAdjacentHTML('beforeend', fresh.map(html).join(''));
      renderButtons();
    },
    set(post) {
      const row = elFor(post.id);
      if (!row || JSON.stringify(entries.get(post.id)) === JSON.stringify(post)) return;
      if (Number(modal.dataset.boundPost) === post.id && post.version !== entries.get(post.id)?.version)
        closeModal();
      const expanded = !!$('.expanded', row);
      const focus = row.contains(document.activeElement) ? document.activeElement?.dataset.act : null;
      entries.set(post.id, post);
      row.outerHTML = html(post);
      const updated = elFor(post.id);
      if (expanded) {
        $('.post-body', updated)?.classList.add('expanded');
        bindText($('.expand', updated), 'collapse');
      }
      if (focus) $('[data-act="' + focus + '"]', updated)?.focus({ preventScroll: true });
      renderButtons();
    },
    drop(id) {
      if (Number(modal.dataset.boundPost) === id) closeModal();
      entries.delete(id);
      elFor(id)?.remove();
      if (!entries.size && !detail) {
        api.draw([]);
        $('[data-end]', view.main).hidden = true;
      }
    },
  };
  Object.assign(view.actions, {
    expand(button) {
      const open = button.previousElementSibling.classList.toggle('expanded');
      bindText(button, open ? 'collapse' : 'expand');
    },
    gallery(button) {
      if (button.classList.contains('broken')) {
        const image = $('img', button);
        image.src = image.getAttribute('src');
        return;
      }
      lightbox(postOf(button).media, Number(button.dataset.index));
      modal.dataset.boundPost = postOf(button).id;
    },
    async copy(button) {
      const post = postOf(button);
      await navigator.clipboard.writeText(location.origin + '/#/post/' + post.id);
      toast('已复制动态链接');
    },
    async follow(button) {
      const id = Number(button.dataset.id);
      const on = button.getAttribute('aria-pressed') !== 'true';
      const result = await send('/users/' + id + '/follow', undefined, on ? 'PUT' : 'DELETE', {
        signal: view.signal,
      });
      session.user.followingCount = result.myFollowingCount;
      toast(on ? (result.friends ? '已互相关注，成为好友' : '已关注') : '已取消关注');
      await view.reload(true);
    },
    comment(button) {
      if (detail) return $('textarea[name=comment]')?.focus();
      go('#/post/' + postOf(button).id + '?reply=1');
    },
    repost(button) {
      const post = postOf(button);
      const root = dialog(
        '转发动态',
        `<form class="stack">
        <textarea name="body" data-local-aria-label="shareNote" aria-label="转发附言" autofocus rows="3" data-local-placeholder="shareHint" placeholder="说说你的想法…（选填）" maxlength="200"></textarea>
        ${sourceBox(post)}<p role="alert" class="feedback"></p>
        <div class="actions spread">${visibilitySelect(session.user.defaultVisibility)}
        <button type="submit" class="btn primary"><span class="ui-label" data-msg="shareSubmit">确认转发</span></button></div></form>`,
      );
      const form = $('form', root);
      modal.dataset.boundPost = post.id;
      form.onsubmit = (e) => {
        e.preventDefault();
        submit(form, async () => {
          await createOnce(
            form,
            '/posts/' + post.id + '/reposts',
            Object.fromEntries(new FormData(form)),
            view.signal,
          );
          closeModal();
          toast('已转发到全站动态');
          if (location.hash === HOME) await view.reload(false);
          else go(HOME);
        });
      };
    },
    remove(button) {
      const id = button.dataset.id || postOf(button).id;
      confirmAction(
        '删除动态',
        '删除后将无法恢复，确定删除这条动态吗？',
        '确认删除',
        async () => {
          try {
            await send('/posts/' + id, undefined, 'DELETE', { signal: view.signal });
          } catch (error) {
            if (error.status !== 404) throw error;
          }
          closeModal();
          toast('动态已删除');
          if (detail) go(HOME, true);
          else await view.reload(true);
        },
        { danger: true },
      );
    },
  });
  for (const kind of ['like', 'favorite']) {
    view.actions[kind] = async (button) => {
      const post = postOf(button);
      const on = kind === 'like' ? !post.liked : !post.favorite;
      const updated = await send('/posts/' + post.id + '/' + kind, undefined, on ? 'PUT' : 'DELETE', {
        signal: view.signal,
      });
      if (kind === 'favorite' && !on && savedList(view)) api.drop(updated.id);
      else api.set(updated);
      if (kind === 'favorite') toast(on ? '已添加到我的收藏' : '已取消收藏');
      if (kind === 'like') await view.refreshSide?.();
    };
  }
  return api;
}

export const streamMarkup = `<div data-posts></div><div class="more-posts">
  <button class="btn plain" type="button" data-act="more" hidden><span class="ui-label" data-msg="more">加载更多</span></button>
  <span class="muted" data-end hidden><span class="ui-label" data-msg="end">已经到底啦</span></span></div>`;

export async function stream(view, path) {
  const posts = preparePosts(view, { profile: view.page === 'u' });
  const more = $('[data-act=more]', view.main);
  const end = $('[data-end]', view.main);
  const fetchPage = (extra, bg) => view.fetch(path + (path.includes('?') ? '&' : '?') + extra, bg);
  let cursor,
    loaded = 0,
    latestId = 0,
    asOf = 0;
  async function next(background = false) {
    const data = await fetchPage(cursor ? 'cursor=' + cursor : 'limit=10', background);
    if (!view.active()) return;
    if (!loaded) {
      latestId = data.items[0]?.id || 0;
      asOf = data.asOf;
    }
    posts.draw(data.items, loaded > 0);
    loaded++;
    view.batches = loaded;
    cursor = data.nextCursor;
    more.hidden = !cursor;
    end.hidden = Boolean(cursor) || !posts.entries.size;
  }
  view.actions.more = async () => {
    more.disabled = true;
    try {
      await next();
    } finally {
      more.disabled = false;
    }
  };
  await next();
  while (cursor && loaded < (view.saved?.batches || 1) && view.active()) await next();
  async function poll() {
    if (view.page === 'home') {
      const stats = await fetchPage('afterId=' + latestId + '&asOf=' + asOf, true);
      const hint = $('[data-act=new]', view.main);
      if (hint) {
        hint.hidden = !stats.count;
        hint.innerHTML = icon('up', 17) + msg(stats.count === 1 ? 'newPost' : 'newPosts', { n: stats.count });
      }
    }
    const ids = [...posts.entries.keys()];
    if (!ids.length) return;
    const updated = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const batch = await fetchPage('ids=' + ids.slice(i, i + 50).join(','), true);
      for (const p of batch.items) updated.set(p.id, p);
    }
    if (!view.active()) return;
    for (const id of ids) {
      if (!updated.has(id)) posts.drop(id);
      else posts.set(updated.get(id));
    }
  }
  return { poll, posts };
}
