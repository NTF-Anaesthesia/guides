// The only script on guides.anantf.com: the app shell. app-ui's router (the owner's core, pinned) holds the screens,
// Back, Forward and each screen's scroll; app-wiki's screens fetch each next screen as a part the Worker draws
// (/_part<address>; Markdown is drawn on the server only, never here) and keep unsaved text, as this script used to.
// The page the server drew is the first screen (adopted), so a page works whole before this runs and without it.
// Installable, never prompted. Imported by full address: an inline import map is an inline script, which the CSP
// refuses. test/shell.test.mjs keeps these two addresses in step with src/http.js and package.json.
import { createRouter } from 'https://core.anawj.com/ui/1.0.0-rc.149/ui/router.js';
import { wikiScreens } from 'https://core.anawj.com/wiki/0.1.0/screens/index.js';

addEventListener('beforeinstallprompt', (e) => e.preventDefault());
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS press states
// The service worker caches nothing (locked pages must never be stored on a device); it is there to install the app.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const host = /** @type {HTMLElement} */ (document.getElementById('main'));
const backLink = /** @type {HTMLAnchorElement | null} */ (document.getElementById('bar-back'));
const account = /** @type {HTMLAnchorElement | null} */ (document.getElementById('bar-account'));
const HOME_LEAD = { href: 'https://anantf.com/', label: 'anantf.com' };
// The server named Back for the first screen (its parent's title); later screens name it after the screen underneath.
const first = { screen: host.querySelector('.ui-screen'), href: backLink?.getAttribute('href') || '', label: backLink?.textContent || '' };
/** Back's words for an address with no screen drawn for it yet @param {string} to */
const labelFor = (to) => (to === '/' ? 'Guides' : /\/history(\?|$)/.test(to) ? 'History' : /\/rev\/\d+$/.test(to) ? 'Version' : 'Back');

// The query words a return address keeps (as src/views.js backUrl): only section and before, only as numbers.
const BACK_KEYS = { section: /^(0|[1-9][0-9]{0,4})$/, before: /^[1-9][0-9]{0,9}$/ };
/** This site's address for a screen, as the way back from the sign-in site @param {string} url */
function backUrl(url) {
  const here = new URL(url, location.origin);
  const u = new URL(here.pathname, location.origin);
  for (const [k, ok] of Object.entries(BACK_KEYS)) {
    const v = here.searchParams.get(k);
    if (v !== null && ok.test(v)) u.searchParams.set(k, v);
  }
  return u.href;
}

// Which address each screen shows (the router marks a screen with its route's pattern, not its address).
/** @type {WeakMap<Element, string>} */
const urls = new WeakMap();

const fullTitle = (/** @type {string} */ t) => (t === 'Guides' ? 'NTF guides' : `${t} · NTF guides`);

// The bar follows the screen showing: its title in the tab, Back named after the screen it goes to (the home page
// leads to anantf.com instead), and Sign in / Sign out coming back to this screen.
function bar() {
  const cur = router.current();
  if (!cur) return;
  urls.set(cur.screen, cur.url);
  const title = cur.screen.dataset.title || '';
  if (title) document.title = fullTitle(title);
  if (backLink) {
    const to = router.backTarget();
    if (cur.route.path === '/' || !to) {
      backLink.href = HOME_LEAD.href;
      backLink.textContent = HOME_LEAD.label;
      delete backLink.dataset.back;
    } else {
      const under = router.screens().find((el) => el !== cur.screen && urls.get(el) === to);
      backLink.href = to;
      backLink.textContent = under?.dataset.title
        || (cur.screen === first.screen && to === first.href && first.label ? first.label : labelFor(to));
      backLink.dataset.back = '1';
    }
  }
  if (account) {
    const u = new URL(account.href);
    const back = u.searchParams.get('return');
    // "Sign out" and "Sign in" both carry a return address; keep the link's own site and only change where it returns.
    if (back !== null) {
      u.searchParams.set('return', backUrl(cur.url));
      account.href = u.href;
    }
  }
}

const wiki = wikiScreens({ prefix: 'guides', onDraw: () => bar() });
const router = createRouter({
  host, routes: wiki.routes, mode: 'path', base: '/', adopt: true, fallback: '/',
  onShow: () => bar(),
});

// Back in the bar is a history step (the router keeps each screen's scroll), not a link to a new screen.
backLink?.setAttribute('data-route', 'off');
backLink?.addEventListener('click', (e) => {
  if (!backLink.dataset.back || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  router.back();
});

router.start();
wiki.start(router);
bar();
