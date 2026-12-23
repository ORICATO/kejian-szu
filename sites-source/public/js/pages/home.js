import { label as msg, today } from '../i18n/index.js';
import { icon, titleBar } from '../components/ui.js';
import { stream, streamMarkup } from '../components/posts.js';
import { mountSidebar } from '../components/sidebar.js';
import { HOME } from '../router.js';
import { admin } from '../state/session.js';

export function banner(heading = '荔园广场') {
  return `<div class="banner"><div><h1>${msg(heading)}<svg viewBox="0 0 30 25" aria-hidden="true"><path d="M3 14 7 3M10 19 22 8M15 25 27 23" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg></h1>
    <p>${icon('pin', 17)}<span><span class="ui-label" data-msg="university">深圳大学</span></span><i></i><span data-today>${today()}</span></p></div></div>`;
}

export async function home(view) {
  const following = view.query.get('tab') === 'following';
  view.main.innerHTML = `${banner()}
    <button class="panel tablet-discover" aria-controls="home-aside" aria-expanded="false" data-act="toggleDiscover">${icon('discover', 19)}<span class="ui-label" data-msg="campusDiscover">校园发现</span> ${icon('down', 16)}</button>
    <div class="columns"><div class="primary-column">
      <div class="panel tabs">
        <a href="${HOME}" aria-current="${!following}"><span class="ui-label" data-msg="all">全站动态</span></a>
        ${admin() ? '' : `<a href="#/home?tab=following" data-student aria-current="${following}"><span class="ui-label" data-msg="following">关注动态</span></a>`}
        <button class="refresh" data-act="refresh" data-local-title="refreshLatest" title="按发布时间刷新">${icon('refresh', 16)}<span class="ui-label" data-msg="refresh">刷新</span></button>
      </div>
      <div class="hint-area"><button class="btn primary" data-act="new" hidden></button></div>
      ${streamMarkup}
    </div><aside id="home-aside" class="sidebar"></aside></div>`;
  view.actions.toggleDiscover = (button) => {
    const expanded = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!expanded));
  };
  view.actions.new = () => view.reload(false);
  view.actions.refresh = () => view.reload(false);
  const [list] = await Promise.all([
    stream(view, '/posts?scope=' + (following ? 'following' : 'all')),
    mountSidebar(view),
  ]);
  view.poll = () => Promise.all([list.poll(), view.refreshSide()]);
}
export async function favorites(view) {
  view.main.innerHTML = `<div class="columns"><div class="primary-column">${titleBar('我的收藏')}${streamMarkup}</div><aside class="sidebar"></aside></div>`;
  const [list] = await Promise.all([stream(view, '/me/favorites'), mountSidebar(view)]);
  view.poll = () => Promise.all([list.poll(), view.refreshSide()]);
}
