import { initLocale } from './i18n/index.js';
import { startRouter } from './router.js';
import { header, initControls } from './components/header.js';
import { home, favorites } from './pages/home.js';
import { detail } from './pages/detail.js';
import { auth } from './pages/auth.js';
import { profile, editProfile } from './pages/profile.js';
import { adminPage } from './pages/admin.js';
import { compose } from './pages/compose.js';
import { discover, search } from './pages/discovery.js';
import { messages } from './pages/messages.js';

if (new URLSearchParams(location.search).get('owner') === '1')
  history.replaceState(null, '', '/#/login?owner=1');
initLocale();
initControls();
startRouter(header, {
  home,
  discover,
  search,
  messages,
  favorites,
  compose,
  post: detail,
  login: auth,
  register: auth,
  recover: auth,
  u: profile,
  me: editProfile,
  admin: adminPage,
});
