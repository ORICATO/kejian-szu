import { label as msg } from '../i18n/index.js';
import { $, h, icon, tagChips } from './ui.js';
import { admin, student } from '../state/session.js';
import { loginDestination } from '../router.js';

const title = (section, symbol) => `<h2>${icon(symbol, 21)}${msg(section)}</h2>`;
function hotTitle(post) {
  const part = post.body.split(/[。！？！\n｜!]/)[0].trim();
  return h(part || post.body);
}
export function hotPanel(posts) {
  return `<section class="panel side-panel hot"><div class="section-head">${title('校园热门', 'flame')}
    <button class="icon-button" data-act="refreshSide" data-local-aria-label="refreshHot" aria-label="刷新热门" data-local-title="refreshHot" title="刷新热门">${icon('refresh', 17)}</button></div>
    <div class="hot-list">${
      posts
        .map(
          (post, i) => `<a href="#/post/${post.id}" title="${h(post.body.slice(0, 100))}">
      <b>${i + 1}</b><span>${hotTitle(post)}</span><small>${icon('heart', 14)}${post.likeCount}</small></a>`,
        )
        .join('') || '<p class="muted"><span class="ui-label" data-msg="noPublic">暂时没有公开动态</span></p>'
    }</div>
    </section>`;
}
export function suggestionPanel(posts) {
  return `<section class="panel side-panel suggestions"><div class="section-head">${title('猜你喜欢', 'spark')}
    <a class="muted" href="#/me/edit"><span class="ui-label" data-msg="interestsEdit">调整兴趣</span></a></div>
    ${posts.map((p) => `<a href="#/post/${p.id}"><span>${hotTitle(p)}</span><small>${msg(p.reasonKey || p.reason, p.reasonParams)}</small></a>`).join('') || '<p class="muted"><span class="ui-label" data-msg="noPicks">有更多同学发布动态后，这里会出现推荐。</span></p>'}
  </section>`;
}
export function topicPanel(posts) {
  const tags = [...new Set(posts.flatMap((p) => p.tags))].slice(0, 8);
  return tags.length
    ? `<section class="panel side-panel topics"><div class="section-head">${title('热门话题', 'hash')}
    <a class="muted" href="#/discover"><span class="ui-label" data-msg="moreTopics">发现更多</span> ${icon('right', 14)}</a></div>${tagChips(tags)}</section>`
    : '';
}
function guestPanel(view) {
  return `<section class="panel side-panel join">
    <strong><span class="ui-label" data-msg="join">来课间，认识新同学</span></strong>
    <p><span class="ui-label" data-msg="joinHelp">登录后就能关注、评论和分享动态</span></p>
    <div class="actions"><a href="${h(loginDestination(view.path))}" class="btn primary"><span class="ui-label" data-msg="signin">登录</span></a><a href="#/register" class="btn plain"><span class="ui-label" data-msg="register">注册</span></a></div>
  </section>`;
}
export function mountSidebar(view) {
  const sidebar = $('.sidebar', view.main);
  let snapshot = '';
  let serial = 0;
  async function load(background = false) {
    const n = ++serial;
    const [hot, personal] = await Promise.all([
      view.fetch('/hot', background),
      student() ? view.fetch('/recommendations', background) : null,
    ]);
    if (!view.active() || n !== serial) return;
    const content =
      hotPanel(hot.items) +
      (personal ? suggestionPanel(personal.items) : topicPanel(hot.items)) +
      (!admin() && !student() ? guestPanel(view) : '') +
      '<p class="fineprint"><span class="ui-label" data-msg="siteName">课间 · 深圳大学校园社区</span><br><span class="ui-label" data-msg="project">非官方课程项目</span></p>';
    if (content !== snapshot) sidebar.innerHTML = content;
    snapshot = content;
  }
  view.refreshSide = () => load(true);
  view.actions.refreshSide = async (button) => {
    button.classList.add('spin');
    try {
      await load();
    } finally {
      setTimeout(() => button.classList.remove('spin'), 380);
    }
  };
  return load();
}
