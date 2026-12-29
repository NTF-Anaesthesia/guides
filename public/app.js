// The only script on guides.anantf.com: the app shell. app-ui's router (the owner's core, pinned) holds the screens,
// Back, Forward and each screen's scroll; app-wiki's screens fetch each next screen as a part the Worker draws
// (/_part<address>; Markdown is drawn on the server only, never here) and keep unsaved text, as this script used to.
// The page the server drew is the first screen (adopted), so a page works whole before this runs and without it.
// Settings and the update prompt are app core's too (its settings screen and update/register.js), loaded on first use.
// Installable, never prompted. Imported by full address: an inline import map is an inline script, which the CSP
// refuses. test/shell.test.mjs keeps these addresses in step with src/http.js and package.json.
import { createRouter } from 'https://core.anawj.com/ui/1.0.0-rc.154/ui/router.js';
import { wikiScreens } from 'https://core.anawj.com/wiki/0.3.1/screens/index.js';
import { draftKeys, sessionStore, settlePending, startDrafts } from 'https://core.anawj.com/wiki/0.3.1/screens/drafts.js';
import { loadWhole, moveDrafts, sayMoved, showKept } from './moved.js';

const CORE_UI = 'https://core.anawj.com/ui/1.0.0-rc.154/';
const CORE_WIKI = 'https://core.anawj.com/wiki/0.3.1/';

// The browser's install prompt is never shown: installable, never prompted (AGENTS.md).
addEventListener('beforeinstallprompt', (e) => e.preventDefault());
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS press states

const host = /** @type {HTMLElement} */ (document.getElementById('main'));
// The sign-in view (src/views.js signInView) is not a wiki screen: no router, no screens, nothing to fetch.
const signIn = /** @type {HTMLAnchorElement | null} */ (document.getElementById('signin'));
const backLink = /** @type {HTMLAnchorElement | null} */ (document.getElementById('bar-back'));
const account = /** @type {HTMLAnchorElement | null} */ (document.getElementById('bar-account'));
const HOME_LEAD = { href: 'https://anantf.com/', label: 'anantf.com' };
// The server named Back for the first screen (its parent's title); later screens name it after the screen underneath.
const first = { screen: host.querySelector('.ui-screen'), href: backLink?.getAttribute('href') || '', label: backLink?.textContent || '' };
/** Back's words for an address with no screen drawn for it yet @param {string} to */
const labelFor = (to) => (to === '/' ? 'Guides' : to === '/settings' ? 'Settings' : /\/history(\?|$)/.test(to) ? 'History' : /\/rev\/\d+$/.test(to) ? 'Version' : 'Back');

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

// ---- Settings: app core's settings screen. Guides keeps no options of its own, so it is core's About group: Install
// this app (until installed), the version, Check for updates and the About sheet. The frame is the server's
// (src/views.js SETTINGS_BODY: a cold load or a reload draws it whole); a Settings screen opened in the page draws the
// same frame here.
const SETTINGS_BODY = '<h1 class="app-large-title">Settings</h1><div class="guide-settings" data-guide-settings></div>';
const NO_OPTIONS = {
  get: () => undefined, set: async () => {}, watch: () => () => {}, activeProfile: () => null, profile: async () => {},
  isCustom: () => false, profiles: () => [], exportFile: () => '{}', importFile: async () => ({ changed: [], dropped: [] }), addable: () => null,
};
/** Puts core's settings screen in the frame @param {HTMLElement} screen @param {AbortSignal} [signal] */
async function mountSettings(screen, signal) {
  const box = /** @type {HTMLElement | null} */ (screen.querySelector('[data-guide-settings]'));
  if (!box || box.dataset.mounted) return;
  box.dataset.mounted = '1';
  try {
    const { settingsScreen } = await import(`${CORE_UI}ui/settings-screen.js`);
    if (signal?.aborted || !box.isConnected) return;
    const stop = settingsScreen(box, {
      settings: NO_OPTIONS, file: false, sections: [],
      // install: false: installable, never prompted, no install button (AGENTS.md)
      about: { name: 'NTF guides', update: updateApi, install: false },
      labels: { checkButton: 'Check' },
    });
    signal?.addEventListener('abort', stop, { once: true }); // the screen was dropped or drawn again
  } catch {
    delete box.dataset.mounted;
    box.innerHTML = '<p class="app-text">Settings could not load. Check the connection, then try again.</p>';
  }
}
const settingsRoute = {
  path: '/settings',
  parent: () => '/',
  /** @param {HTMLElement} screen @param {any} _m @param {{ signal: AbortSignal }} ctx */
  render: (screen, _m, ctx) => {
    screen.innerHTML = SETTINGS_BODY;
    screen.dataset.title = 'Settings';
    return mountSettings(screen, ctx?.signal);
  },
};

// ---- Updates: app core's update/register.js over public/sw.js, which caches nothing (locked pages are never stored on
// a device) and only carries the version (tools/stamp-versions.mjs, at each deploy). A new version takes over at once;
// the page reloads by itself only when that loses nothing: no Save on its way, no unsaved text in the box showing.
// It is checked for when the tab comes back to the front, on coming back online, and every few hours.
/** @type {any} */
let updates = null;
function canReload() {
  const cur = router?.current();
  if (!cur) return true;
  const form = /** @type {HTMLFormElement | null} */ (cur.screen.querySelector('form.guide-edit'));
  if (form?.dataset.sent) return false;
  return ![...cur.screen.querySelectorAll('textarea, input:not([type=hidden])')]
    .some((el) => /** @type {HTMLInputElement} */ (el).value !== /** @type {HTMLInputElement} */ (el).defaultValue);
}
const updateApi = {
  versionLabel: async () => (updates ? updates.versionLabel() : ''),
  /** -> true when a new version installed (it takes over; the page reloads once that loses nothing) */
  async checkNow() {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return false;
    await reg.update();
    const w = reg.installing || reg.waiting;
    if (!w) return false;
    return new Promise((resolve) => {
      const end = (/** @type {boolean} */ ok) => { clearTimeout(timer); w.removeEventListener('statechange', done); resolve(ok); };
      const done = () => { if (w.state === 'activated' || w.state === 'redundant') end(w.state === 'activated'); };
      const timer = setTimeout(() => end(false), 15000);
      w.addEventListener('statechange', done);
      done();
    });
  },
  retryUpdate: () => updates?.retryUpdate(),
};
async function startUpdates() {
  if (!('serviceWorker' in navigator)) return;
  try {
    updates = await import(`${CORE_UI}update/register.js`);
    await updates.register({ app: 'guides', sw: '/sw.js', canReload });
  } catch { /* offline or blocked: the page works without it */ }
}

// ---- Whole MO topics (/edit-mo?mode=topic): app-wiki's visual editor on the topic's box. (The wiki's own edit screens
// get theirs from wikiScreens.) If it does not load, the box still takes the Markdown.
/** @type {Map<HTMLTextAreaElement, { destroy(): void }>} */
const topicEditors = new Map();
/** Lets go of the editors whose screen was dropped or drawn again */
function sweepTopicEditors() {
  for (const [box, editor] of topicEditors) if (!box.isConnected) { topicEditors.delete(box); editor.destroy(); }
}
const CALLOUT_LABELS = { local: 'At NTFGH' }; // as src/views.js renderGuideMarkdown
const TOPIC_EDITOR = {
  label: 'Topic text',
  allowDeleteEmbed: false,
  calloutLabels: CALLOUT_LABELS,
  // What the handbook cannot draw (src/topic-md.js refuses it, or makes every heading the same), and the plain card.
  disabledTools: ['italic', 'strike', 'blockquote', 'h3', 'h4', 'codeBlock', 'rule'],
  allowedCardKinds: ['callout', 'details', 'steps'],
  stepsHideTitle: true,
};
/** @param {HTMLElement} screen */
async function mountTopicEditor(screen) {
  const box = /** @type {HTMLTextAreaElement | null} */ (screen.querySelector('textarea[data-wiki-editor="topic"]'));
  if (!box) return;
  try {
    const { mountWikiEditor } = await import(`${CORE_WIKI}screens/editor.js`);
    if (!box.isConnected || topicEditors.has(box)) return;
    // The box starts from the live topic, not from text the server handed back (a refusal, a preview): a locked block
    // missing from that text is then named, and it counts as unsaved.
    const old = /** @type {HTMLInputElement | null} */ (box.form?.querySelector('input[name="old_text"]'));
    if (old) {
      const text = box.value;
      box.defaultValue = old.value;
      box.value = text;
    }
    topicEditors.set(box, mountWikiEditor(box, TOPIC_EDITOR));
    screen.querySelector('#preview')?.scrollIntoView(); // the editor is taller or shorter than the box
  } catch (err) { console.warn('guides: the visual editor did not load', err); }
}

// A screen drawn with 409 (a conflict on Save, "The page changed" on Restore) means the page was saved by someone else
// meanwhile: the screens kept under it are drawn again when Back reaches them, so Back never shows the older text.
// app-wiki marks them after its own save.
const member = () => document.body.dataset.member || '';
const wiki = wikiScreens({
  prefix: 'guides',
  editor: { calloutLabels: CALLOUT_LABELS },
  onDraw: (screen, info) => {
    void mountTopicEditor(screen);
    if (info?.status === 409) router.invalidate();
    showKept(screen, info.url, sessionStore(window), draftKeys('guides'), member());
    bar();
  },
});
const moRoutes = ['/edit-mo', '/edit-mo/queue'].map((path) => ({ path, parent: () => '/', render: wiki.render }));
const router = signIn ? null : createRouter({
  host, routes: [settingsRoute, ...moRoutes, ...wiki.routes], mode: 'path', base: '/', adopt: true, fallback: '/',
  onShow: () => { sweepTopicEditors(); bar(); },
});

// Signed out: the part of the wiki's start that still matters (drafts go after Sign out, and a save that never got its
// answer is forgotten), and the #heading of a shared link carried through the sign-in (ntf-id returns to it).
function startSignIn(/** @type {HTMLAnchorElement} */ link) {
  const s = sessionStore(window);
  startDrafts(s, draftKeys('guides'), '');
  settlePending(s, draftKeys('guides'), '', document);
  if (/^#[\w.~%-]{1,200}$/.test(location.hash)) {
    const to = new URL(link.href);
    const back = new URL(to.searchParams.get('return') || '/', location.origin);
    back.hash = location.hash;
    to.searchParams.set('return', back.href);
    link.href = to.href;
  }
  // Back from the sign-in site may show this view from memory: ask the server again.
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
}

function startShell() {
  // Back in the bar is a history step (the router keeps each screen's scroll), not a link to a new screen.
  backLink?.setAttribute('data-route', 'off');
  backLink?.addEventListener('click', (e) => {
    if (!backLink.dataset.back || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    router.back();
  });

  // Before wiki.start, which drops the mark of a save just sent.
  const refused = moveDrafts(sessionStore(window), draftKeys('guides'), member());
  document.addEventListener('click', loadWhole, true);
  router.start();
  wiki.start(router);
  bar();
  const landed = router.current();
  // Someone who can no longer edit is shown the text itself; anyone else whose save was refused, the way to the editor.
  if (landed && !showKept(landed.screen, landed.url, sessionStore(window), draftKeys('guides'), member()) && refused) {
    sayMoved(landed.screen, refused);
  }
  // A cold load or reload of /settings: the server drew the frame, the router adopted it; fill it.
  {
    const cur = router.current();
    if (cur && cur.route === settingsRoute) void mountSettings(cur.screen);
    if (cur) void mountTopicEditor(cur.screen); // the server drew this one too
  }
}

if (signIn) startSignIn(signIn);
else startShell();
// The owed reload waits while something would be lost; leaving a field or sending a form may end that.
document.addEventListener('focusout', () => setTimeout(() => updateApi.retryUpdate(), 0));
void startUpdates();
