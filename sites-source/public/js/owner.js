import { send } from './api.js';
import { setUser } from './state/session.js';
import { go } from './router.js';
import { feedback } from './components/ui.js';
import { bindText } from './i18n/index.js';

export function ownerEntry(view, form) {
  if (view.page !== 'login') return;
  const verified = view.query.get('owner') === '1';
  const entry = document.createElement(verified ? 'button' : 'a');
  entry.className = 'text-btn';
  bindText(entry, verified ? 'ownerPanel' : 'ownerLogin');
  if (verified) {
    entry.type = 'button';
    entry.onclick = async () => {
      entry.disabled = true;
      try {
        const { user } = await send('/auth/owner', {}, 'POST', { signal: view.signal });
        setUser(user);
        go('#/admin/users', true);
      } catch (e) {
        feedback(form, e);
      } finally {
        entry.disabled = false;
      }
    };
  } else {
    entry.href = '/signin-with-chatgpt?return_to=%2F%3Fowner%3D1';
    entry.target = '_top';
  }
  form.append(entry);
}
