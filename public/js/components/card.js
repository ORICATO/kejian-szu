import { label as msg, attr, bindAttr } from '../i18n/index.js';
import { uid, admin } from '../state/session.js';
import { $, icon, avatar, h, time, tagChips, dialog, visibility } from './ui.js';

export function followButton(user) {
  if (user.id === uid() || admin()) return '';
  const label = user.following ? '取消关注' : '关注';
  return `<button type="button" class="follow ${user.following ? 'is-following' : ''}" data-id="${user.id}" data-act="follow"
    data-student ${attr('aria-label', label)} ${attr('title', label)} aria-pressed="${!!user.following}">${icon(user.following ? 'check' : 'plus', 15)}${msg(user.friends ? '互相关注' : user.following ? '已关注' : '关注')}</button>`;
}
export function authorLink(author, size = 44) {
  return `<a class="portrait" data-student href="#/u/${author.id}" ${attr('aria-label', 'byline', { name: author.nickname })}>${avatar(author, size)}</a>`;
}
export function postText(post) {
  return post.body || (post.source ? '转发了动态' : '');
}
export function sourceBox(post) {
  const count = post.media.length;
  return `<a class="source" href="#/post/${post.id}">${count ? `<img src="${h(post.media[0].thumbnailUrl || post.media[0].url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span>
    <strong>@${h(post.author.nickname)}</strong><span>${h(postText(post))}</span></span></a>`;
}
function gallery(post, full) {
  if (!post.media.length) return '';
  const length = post.media.length;
  const sample = post.media.every((m) => m.thumbnailUrl);
  const tiles = post.media.map(
    (m, i) => `
    <button class="picture ${m.height > m.width ? 'portrait-photo' : ''}" ${sample ? `style="--ratio:${m.width / m.height}"` : ''} data-act="gallery" data-index="${i}" ${attr('aria-label', 'viewPhoto', { n: i + 1 })}>
      <img src="${h(length > 1 ? m.thumbnailUrl || m.url : m.url)}" ${m.alt ? `alt="${h(m.alt)}"` : attr('alt', 'photoBy', { name: post.author.nickname, n: i + 1 })} loading="${full ? 'eager' : 'lazy'}" referrerpolicy="no-referrer">
      <span class="retry-image">${icon('refresh')}<span class="ui-label" data-msg="imgFail">图片加载失败，点击重试</span></span>
    </button>`,
  );
  if (sample && length > 1) {
    const rows =
      length <= 3
        ? [tiles]
        : length <= 5
          ? [tiles.slice(0, 2), tiles.slice(2)]
          : [tiles.slice(0, 3), tiles.slice(3, 6), tiles.slice(6)].filter((row) => row.length);
    return `<div class="gallery photo-set">${rows.map((row) => `<div class="photo-row">${row.join('')}</div>`).join('')}</div>`;
  }
  return `<div class="gallery cols-${length === 1 ? 1 : [2, 4].includes(length) ? 2 : 3} ${sample ? 'photo-set count-1' : ''}">${tiles.join('')}</div>`;
}
export function lightbox(media, i = 0) {
  const root = dialog(
    '查看图片',
    `<div class="lightbox-content">
    <button class="icon-button" data-prev data-local-aria-label="prev" aria-label="上一张">${icon('left', 26)}</button>
    <img alt="" referrerpolicy="no-referrer">
    <button class="icon-button" data-next data-local-aria-label="next" aria-label="下一张">${icon('right', 26)}</button></div>`,
    'lightbox',
  );
  const step = (delta) => {
    i = (i + delta + media.length) % media.length;
    const img = $('img', root);
    if (media[i].alt) {
      img.removeAttribute('data-local-alt');
      img.alt = media[i].alt;
    } else bindAttr(img, 'alt', 'photo', { n: i + 1 });
    img.src = media[i].url;
    $('#modal-title', root).textContent = i + 1 + ' / ' + media.length;
  };
  step(0);
  for (const [selector, delta] of [
    ['[data-prev]', -1],
    ['[data-next]', 1],
  ]) {
    const control = $(selector, root);
    control.disabled = media.length < 2;
    control.onclick = () => step(delta);
  }
  root.onkeydown = (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  };
  root.addEventListener(
    'close',
    () => {
      root.onkeydown = null;
    },
    { once: true },
  );
}
function actionBar(post) {
  const item = (
    act,
    name,
    symbol,
    count,
    selected = false,
    enabled = true,
  ) => `<button data-act="${act}" ${attr('aria-label', name)} ${attr('title', name)}
    ${act === 'like' || act === 'favorite' ? `aria-pressed="${selected}"` : ''}
    ${enabled ? 'data-student' : 'disabled'} class="interaction ${selected ? 'on' : ''}">${icon(symbol, 19)}<span>${typeof count === 'number' && count ? count : msg(count || name)}</span></button>`;
  if (admin())
    return `<div class="readonly">${msg('stats', { likes: post.likeCount, comments: post.commentCount })}</div>`;
  return `<div class="post-actions">
    ${item('like', post.liked ? '取消点赞' : '点赞', 'heart', post.likeCount, post.liked)}
    ${item('comment', '评论', 'comment', post.commentCount)}
    ${item('repost', '转发', 'share', post.repostCount, false, !post.mine && !post.source && post.visibility === 'public')}
    ${item('favorite', post.favorite ? '取消收藏' : '收藏', 'favorite', post.favorite ? '已收藏' : '收藏', post.favorite)}
  </div>`;
}
export function postCard(post, { detail = false, profile = false } = {}) {
  const { author } = post;
  const [symbol, label] = visibility[post.visibility];
  const destination = '#/post/' + post.id;
  const body = post.body ? h(post.body) : msg('reposted');
  return `<article class="panel post${detail ? ' full' : ''}" data-post="${post.id}">
    <div class="post-head">
      ${authorLink(author)}
      <div class="byline">
        <a class="name" href="#/u/${author.id}" data-student>${h(author.nickname)}</a>
        <div class="metadata"><a href="${destination}">${time(post.createdAt, detail)}</a><i></i>
          <span>${icon(symbol, 13)}${msg(label)}</span>${post.version > 1 ? '<i></i><span><span class="ui-label" data-msg="edited">已编辑</span></span>' : ''}
        </div>
      </div>
      ${profile ? '' : followButton(author)}
      <details class="menu"><summary data-local-aria-label="options" aria-label="动态选项">${icon('more')}</summary>
        <div class="popup">${
          post.mine
            ? `<a href="#/compose/${post.id}">${icon('edit', 17)}<span class="ui-label" data-msg="editPost">编辑动态</span></a>
        <button data-act="remove" class="warning">${icon('trash', 17)}<span class="ui-label" data-msg="deletePost">删除动态</span></button>`
            : ''
        }
        <button data-act="copy">${icon('link', 17)}<span class="ui-label" data-msg="copyLink">复制链接</span></button></div>
      </details>
    </div>
    ${detail ? `<p class="post-body">${body}</p>` : `<a class="post-body" href="${destination}">${body}</a><button type="button" class="text-btn expand" data-act="expand" hidden><span class="ui-label" data-msg="expand">展开全文</span></button>`}
    ${tagChips(post.tags)}${post.source ? sourceBox(post.source) : gallery(post, detail)}
    ${actionBar(post)}
  </article>`;
}
