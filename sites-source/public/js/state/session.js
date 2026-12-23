export const session = { user: null, ready: false, conversations: new Map(), stickers: [] };
export const student = () => session.user?.role === 'student';
export const admin = () => session.user?.role === 'admin';
export const uid = () => session.user?.id || 0;

export function setUser(user) {
  if (uid() !== (user?.id || 0)) {
    session.conversations.clear();
    for (const src of session.stickers) URL.revokeObjectURL(src);
    session.stickers.length = 0;
    document.dispatchEvent(new Event('account-switch'));
  }
  session.user = user;
  session.ready = true;
}
