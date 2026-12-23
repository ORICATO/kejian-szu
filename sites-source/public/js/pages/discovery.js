import { label as msg } from '../i18n/index.js';
import { $, h, icon, searchLink, empty, avatar } from '../components/ui.js';
import { hotPanel, suggestionPanel, mountSidebar } from '../components/sidebar.js';
import { followButton } from '../components/card.js';
import { stream, streamMarkup, preparePosts } from '../components/posts.js';
import { student } from '../state/session.js';
import { banner } from './home.js';
import { go } from '../router.js';

const titleLink = (post) => `<a href="#/post/${post.id}">${h(post.body.slice(0, 100))}</a>`;
export async function discover(view) {
  view.main.innerHTML = `${banner('校园发现')}<div class="columns discover-columns"><div class="primary-column">
    <div class="panel topic-directory">
      <div class="section-head"><h2>${icon('hash')}<span class="ui-label" data-msg="topicHub">话题广场</span></h2><a href="#/search" class="text-btn">${icon('search', 16)}<span class="ui-label" data-msg="search">搜索</span></a></div>
      <div data-topics></div>
    </div>
    <div class="panel recent"><h2><span class="ui-label" data-msg="discussion">最新讨论</span></h2><div data-recent></div></div></div>
    <aside class="sidebar"></aside></div>`;
  async function load(background = false) {
    const [feed, hot, picks] = await Promise.all([
      view.fetch('/posts?limit=50', background),
      view.fetch('/hot', background),
      student() ? view.fetch('/recommendations', background) : null,
    ]);
    if (!view.active()) return;
    const counts = new Map();
    for (const post of feed.items) for (const tag of post.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    $('[data-topics]').innerHTML =
      [...counts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(
          ([tag, n], i) =>
            `<a href="${h(searchLink('#' + tag))}" class="topic-tile tint-${i % 4}"><strong># ${h(tag)}</strong><small>${msg(n === 1 ? 'recentPost' : 'recentPosts', { n })}</small></a>`,
        )
        .join('') || '<p class="muted"><span class="ui-label" data-msg="noTopics">暂时没有话题</span></p>';
    $('[data-recent]').innerHTML =
      feed.items
        .filter((p) => p.commentCount > 0)
        .slice(0, 5)
        .map(
          (post) => `<div>${avatar(post.author, 32)}
      ${titleLink(post)}<small class="muted">${icon('comment', 15)} ${post.commentCount}</small></div>`,
        )
        .join('') ||
      '<p class="muted"><span class="ui-label" data-msg="noDiscussion">暂时没有讨论</span></p>';
    $('.sidebar', view.main).innerHTML = hotPanel(hot.items) + (picks ? suggestionPanel(picks.items) : '');
  }
  view.poll = () => load(true);
  view.actions.refreshSide = () => load();
  await load();
}

function personResult(user) {
  return `<div class="person-result"><a class="student-card" href="#/u/${user.id}">${avatar(user, 46)}<div>
    <strong>${h(user.nickname)}</strong><small>${user.bio ? h(user.bio) : msg('noBio')}</small></div></a>${followButton(user)}</div>`;
}

export async function search(view) {
  const keyword = (view.query.get('q') || '').trim();
  const users = student() && view.query.get('type') === 'users';
  const emptySearch = empty(
    '输入关键词开始搜索',
    '可以搜索正文或话题，输入 #摄影 精确查找话题。',
    `<a class="btn soft" href="#/discover"><span class="ui-label" data-msg="exploreTopics">逛逛话题广场</span></a>`,
    'search',
  );
  view.main.innerHTML = `<div class="columns"><div class="primary-column">
    <div class="search-panel panel">
      <form class="actions"><input class="control" name="q" maxlength="40" type="search" value="${h(keyword)}" data-local-placeholder="searchHint" placeholder="搜索动态、话题、同学" data-local-aria-label="query" aria-label="关键词">
      <button type="submit" class="btn primary">${icon('search', 17)}<span class="ui-label" data-msg="search">搜索</span></button></form>
      <div class="tabs"><a href="${h(searchLink(keyword))}" aria-current="${!users}"><span class="ui-label" data-msg="posts">动态</span></a>
      ${student() ? `<a href="${h(searchLink(keyword, 'users'))}" aria-current="${users}"><span class="ui-label" data-msg="students">同学</span></a>` : ''}
      ${keyword ? '<a class="refresh" href="#/search"><span class="ui-label" data-msg="clear">清空搜索</span></a>' : ''}</div>
    </div>
    ${
      !keyword
        ? `<div class="panel">${emptySearch}</div>`
        : users
          ? '<div class="panel" data-people></div><div class="more-posts"><button class="btn plain" data-act="morePeople" hidden><span class="ui-label" data-msg="more">加载更多</span></button></div>'
          : streamMarkup
    }
    </div><aside class="sidebar"></aside></div>`;
  const form = $('form', view.main);
  form.onsubmit = (e) => {
    e.preventDefault();
    go(searchLink(form.elements.q.value.trim(), users ? 'users' : 'posts'));
  };
  if (!keyword) view.after = () => form.elements.q.focus();
  const path = '/search?' + new URLSearchParams({ q: keyword, type: users ? 'users' : 'posts' });
  let list;
  const people = async () => {
    preparePosts(view);
    const results = $('[data-people]', view.main);
    const more = $('[data-act=morePeople]', view.main);
    let cursor,
      nextPages = 0;
    async function batch() {
      const data = await view.fetch(path + (cursor ? '&cursor=' + cursor : ''));
      results.insertAdjacentHTML('beforeend', data.items.map(personResult).join(''));
      if (!cursor && !data.items.length)
        results.innerHTML = empty('没有找到相关同学', '换一个昵称试试。', '', 'user');
      cursor = data.nextCursor;
      more.hidden = !cursor;
      view.batches = ++nextPages;
    }
    await batch();
    while (cursor && nextPages < (view.saved?.batches || 1)) await batch();
    view.actions.morePeople = batch;
  };
  const load = async () => {
    if (!keyword) return;
    if (users) await people();
    else list = await stream(view, path);
  };
  await Promise.all([mountSidebar(view), load()]);
  view.poll = () => Promise.all([list?.poll(), view.refreshSide()]);
}
