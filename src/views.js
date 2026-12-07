// HTML for every screen, in the NTF kit (design.anantf.com/v1/), light only. Text from the database is either
// escaped or drawn by render.js; nothing here builds HTML from unescaped input.

import { CORE_UI, CORE_WIKI, esc, KIT } from './http.js';
import { isLocked, isMember, memberLevelLabel } from './levels.js';
import { createViews } from 'app-wiki';

const V = createViews({ changesSub: 'The latest 50 saves on the guides you can read.' });

// Lucide "settings" (ISC licence; the same drawing as app-ui's icons/lucide.js), in the bar; the link's name is "Settings".
const ICON_SETTINGS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0' +
  'l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-' +
  '.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a' +
  '2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.7' +
  '3l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.' +
  '73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';

const ICON_LOCK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/>' +
  '<path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

// "This guide is for ..."
const LEVEL_FOR = {
  signedin: 'anyone signed in',
  mopex: 'MOPEX MOs and above',
  resident: 'residents and above',
  senior: 'senior residents and above',
  consultant: 'consultants (AC and above)',
};

const WHO_CAN_ADD = {
  signedin: 'Sign in to read it.',
  mopex: 'Any member (MOPEX or above) or an admin can add you.',
  resident: 'Any resident, senior resident or consultant member, or an admin, can add you.',
  senior: 'Any senior resident or consultant member, or an admin, can add you.',
  consultant: 'Any consultant member or an admin can add you.',
};

export function fmtDate(ms) {
  if (!ms) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' })
    .format(new Date(ms));
}

export function fmtDateTime(ms) {
  if (!ms) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore',
  }).format(new Date(ms));
}

// The way back from id.anantf.com: this page's address (or `path` on this site, such as a guide's own address on its
// home card), keeping only the query words the site reads, and only in the form it reads them. Everything else is
// dropped: the one-time notices ("Saved." and friends), which would come back after signing in or out, and any text an
// outsider put in the address, which would otherwise be echoed into a compressed page beside guide text.
const BACK_KEYS = { section: /^(0|[1-9][0-9]{0,4})$/, before: /^[1-9][0-9]{0,9}$/ };
export function backUrl(ctx, path = null) {
  try {
    const here = new URL(ctx.url);
    const home = new URL(ctx.origin);
    const u = path === null ? new URL(here.pathname, home) : new URL(path, home);
    if (u.origin !== home.origin) return `${home.origin}/`;
    if (path === null) {
      for (const [k, ok] of Object.entries(BACK_KEYS)) {
        const v = here.searchParams.get(k);
        if (v !== null && ok.test(v)) u.searchParams.set(k, v);
      }
    }
    return u.href;
  } catch {
    return `${ctx.origin}/`;
  }
}

// `path`: where to come back to, if not this page (a path on this site, checked by backUrl).
export function signInUrl(ctx, path = null) {
  return `${ctx.idOrigin}/signin?return=${encodeURIComponent(backUrl(ctx, path))}`;
}

function signOutUrl(ctx) {
  return `${ctx.idOrigin}/signout?return=${encodeURIComponent(backUrl(ctx))}`;
}

// Sign out, then straight into sign-in again (to pick another Google account), back to this page.
function switchAccountUrl(ctx) {
  return `${ctx.idOrigin}/signout?return=${encodeURIComponent(signInUrl(ctx))}`;
}

// The share card's address: this page without its query.
function pageAddress(ctx) {
  try {
    const u = new URL(ctx.url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return `${ctx.origin}/`;
  }
}

function bar(ctx, { back = false, backHref = '/', backLabel = 'Guides' } = {}) {
  // The home page leads back to the department site; every other page back up the wiki.
  const lead = back
    ? `<a class="app-bar-btn app-back" href="${esc(backHref)}" id="bar-back">${esc(backLabel)}</a>`
    : '<a class="app-bar-btn app-back" href="https://anantf.com/" id="bar-back">anantf.com</a>';
  // No account link when the sign-in check itself failed: "Sign in" would loop for someone already signed in.
  const trail = ctx.idFailed ? ''
    : ctx.who
      ? `<a class="app-bar-btn" href="${esc(signOutUrl(ctx))}" id="bar-account">Sign out</a>`
      : `<a class="app-bar-btn" href="${esc(signInUrl(ctx))}" id="bar-account">Sign in</a>`;
  const gear = `<a class="app-bar-btn guide-bar-icon" href="/settings" id="bar-settings" aria-label="Settings" title="Settings">${ICON_SETTINGS}</a>`;
  return `<header class="app-bar app-bar--static"><div class="app-bar-row"><div class="app-bar-lead">${lead}</div>` +
    `<div class="app-bar-title"></div><div class="app-bar-trail">${gear}${trail}</div></div></header>`;
}

// The title in the browser's tab and a link preview ("Guides" on its own is the home page).
export const fullTitle = (title) => (title === 'Guides' ? 'NTF guides' : `${title} · NTF guides`);

// A whole page: the bar, and the screen app-ui's router adopts as its first (public/app.js). For a page part
// (ctx.part: the shell asking for the next screen, see src/app.js) only the screen's HTML is answered; its title goes
// in the Wiki-Title header, so ctx.view keeps it for the reply.
export function layout(ctx, { title, body, back = false, description = '', backHref = '/', backLabel = 'Guides' }) {
  ctx.view = { title };
  if (ctx.part) return body;
  const full = fullTitle(title);
  const desc = description || 'Guides for anaesthesia trainees and consultants at NTF: open how-to pages and members-only guides.';
  return `<!doctype html><html lang="en-GB" class="app" data-theme="light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light"><meta name="theme-color" content="#f1ede4"><meta name="robots" content="noindex">
<title>${esc(full)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="NTF Anaesthesia">
<meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(pageAddress(ctx))}"><meta property="og:image" content="${esc(ctx.origin)}/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="stylesheet" href="${KIT}"><link rel="stylesheet" href="${CORE_UI}ui/gestures/screens.css">
<link rel="stylesheet" href="${CORE_UI}ui/gestures/list.css"><link rel="stylesheet" href="${CORE_UI}ui/gestures/settings.css">
<link rel="stylesheet" href="${CORE_WIKI}screens/wiki.css"><link rel="stylesheet" href="/app.css?v=10">
<link rel="modulepreload" href="${CORE_UI}ui/router.js"><link rel="modulepreload" href="${CORE_WIKI}screens/index.js">
<script type="module" src="/app.js?v=10"></script>
</head><body class="app-body" data-member="${esc(ctx.who ? ctx.who.id : '')}">${bar(ctx, { back, backHref, backLabel })}
<main class="app-main ui-screens" id="main"><section class="ui-screen" data-title="${esc(title)}">${body}</section></main></body></html>`;
}

function card(ctx, page, readable, renderInline) {
  const locked = isLocked(page);
  // The padlock is a picture; a screen reader hears "(locked)" in the link's name instead, only where it is locked.
  const shut = locked && !readable ? '<span class="app-sr"> (locked)</span>' : '';
  const title = `<h2 class="app-card-title guide-card-title">${locked ? `<span class="guide-lock">${ICON_LOCK}</span>` : ''}` +
    `<a href="/${esc(page.slug)}">${esc(page.title)}${shut}</a></h2>`;
  const summary = page.summary ? `<p class="guide-card-sub">${renderInline(page.summary)}</p>` : '';
  let extra = '';
  if (locked && !readable) {
    // Not a member yet: say which email to send to whoever adds them (their own, shown only to them).
    const send = ctx.who && !isMember(ctx.who) && ctx.who.email ? ` Send them the email you signed in with: ${ctx.who.email}.` : '';
    extra = ctx.who
      ? `<p class="guide-card-note">For ${esc(LEVEL_FOR[page.read_level] || LEVEL_FOR.consultant)}. ` +
        `${esc(WHO_CAN_ADD[page.read_level] || WHO_CAN_ADD.consultant)}${esc(send)}</p>`
      : `<div class="app-card-actions"><a class="app-btn app-btn--secondary app-btn--compact" href="${esc(signInUrl(ctx, `/${page.slug}`))}">Sign in with Google</a></div>`;
  }
  return `<li class="app-card guide-card${locked && !readable ? ' is-locked' : ''}">${title}${summary}${extra}</li>`;
}

// "Saved." and friends, after a save or a restore. data-done (a save went through, or had nothing to save) and
// data-slug tell the page script that the draft of the save it just sent for this page is finished.
function noticeHtml(slug, { saved = false, restored = false, unchanged = false }) {
  const text = saved ? 'Saved.' : restored ? 'Restored. The old version is now the newest one; nothing was lost.' : unchanged ? 'Nothing changed, so nothing was saved.' : '';
  if (!text) return '';
  return `<p class="guide-notice" role="status"${saved || unchanged ? ' data-done="1"' : ''} data-slug="${esc(slug)}">${esc(text)}</p>`;
}

// A folded contents list for a long guide: the main headings (the shallowest rank among the page's sections), when
// there are at least three. Built from the text this reader is already shown.
function contentsHtml(toc) {
  if (!toc || !toc.length) return '';
  const top = Math.min(...toc.map((h) => h.depth));
  const main = toc.filter((h) => h.depth === top);
  if (main.length < 3) return '';
  const items = main.map((h) => `<li><a href="#${esc(h.id)}">${esc(h.text || 'Section')}</a></li>`).join('');
  return `<details class="guide-toc"><summary>Contents</summary><ol>${items}</ol></details>`;
}

// Shown when the sign-in check did not answer and the page is drawn as for a signed-out reader.
function idDownNote(ctx) {
  return ctx.idDown ? '<p class="guide-error" role="alert">The sign-in check is not answering just now, so this shows only the open pages. Please try again in a minute.</p>' : '';
}

export function homeView(ctx, { intro, cards, renderInline, renderMarkdown, canRead, saved = false, restored = false, unchanged = false }) {
  const who = ctx.who
    ? `<p class="app-large-sub">Signed in as ${esc(ctx.who.name || ctx.who.email || 'member')}, ${esc(memberLevelLabel(ctx.who))}.</p>`
    : '';
  const introHtml = intro ? `<div class="app-text guide-intro">${renderMarkdown(intro.body)}</div>` : '';
  const list = cards.map((p) => card(ctx, p, canRead(p), renderInline)).join('');
  return layout(ctx, {
    title: 'Guides',
    body: `<h1 class="app-large-title">Guides</h1>${idDownNote(ctx)}${noticeHtml('home', { saved, restored, unchanged })}${who}${introHtml}` +
      `<ul class="guide-cards">${list}</ul>` +
      (isMember(ctx.who) ? '<p class="guide-foot"><a href="/changes">Recent changes</a></p>' : '') +
      (ctx.who || ctx.idFailed ? '' : SHARED_NOTE),
  });
}

const LOCKED_DESC = 'Members only: sign in with Google to read this guide.';
// For a signed-out reader, wherever a sign-in starts: a sign-in is renewed on each visit, so it does not run out.
const SHARED_NOTE = '<p class="guide-foot guide-shared">On a shared computer, tap Sign out when you finish: you stay signed in on this device until you tap Sign out. Sign out of Google too if you used your own Google account.</p>';

// What a reader below the page's level gets instead of its text.
// `kept`: a line for a refused Save (nothing was saved, his text is kept in the tab).
export function lockedView(ctx, { page, kept = '' }) {
  const level = LEVEL_FOR[page.read_level] || LEVEL_FOR.consultant;
  const who = ctx.who
    ? `${ctx.who.name ? `${esc(ctx.who.name)} (${esc(ctx.who.email || '')})` : esc(ctx.who.email || 'a Google account')}`
    : '';
  const standing = ctx.who && !isMember(ctx.who) ? 'not added as a member yet' : ctx.who ? `added as ${esc(memberLevelLabel(ctx.who))}` : '';
  const body = ctx.who
    ? `<p class="app-text">This guide is for ${esc(level)}. You are signed in as ${who}, ${standing}.</p>` +
      `<p class="app-text">${esc(WHO_CAN_ADD[page.read_level] || WHO_CAN_ADD.consultant)} ` +
      'If you were added with another Google account, switch to it: the next page asks you to sign out first, then you pick the account.</p>' +
      `<div class="app-btn-stack"><a class="app-btn app-btn--outline" href="${esc(switchAccountUrl(ctx))}">Use another Google account</a>` +
      '<a class="app-btn app-btn--plain" href="/">All guides</a></div>'
    : `<p class="app-text">This guide is for ${esc(level)}. Sign in with the Google account you were added with.</p>` +
      `<div class="app-btn-stack"><a class="app-btn app-btn--primary" href="${esc(signInUrl(ctx))}">Sign in with Google</a>` +
      `<a class="app-btn app-btn--plain" href="/">All guides</a></div>${SHARED_NOTE}`;
  return layout(ctx, {
    title: page.title,
    back: true,
    // Neutral words for a link preview of a locked guide: nothing from the page or its card.
    description: LOCKED_DESC,
    body: `<div class="app-empty guide-locked"><div class="app-empty-icon">${ICON_LOCK}</div>` +
      `<h1 class="app-empty-title">${esc(page.title)}</h1></div>${kept ? `<p class="guide-error" role="alert">${esc(kept)}</p>` : ''}${body}`,
  });
}

export function messageView(ctx, title, text, link = null) {
  const more = link
    ? `<div class="app-btn-stack"><a class="app-btn ${link.primary ? 'app-btn--primary' : 'app-btn--outline'}" href="${esc(link.href)}">${esc(link.label)}</a></div>`
    : '';
  return layout(ctx, {
    title,
    back: true,
    body: `<h1 class="app-large-title">${esc(title)}</h1><p class="app-text">${esc(text)}</p>${more}`,
  });
}

// Settings: the frame the shell fills with app core's settings screen (public/app.js draws the same frame for a
// Settings screen it opens itself). Without the script: a line saying so.
export const SETTINGS_BODY = '<h1 class="app-large-title">Settings</h1><div class="guide-settings" data-guide-settings></div>' +
  '<noscript><p class="app-text">Settings need JavaScript.</p></noscript>';
export function settingsView(ctx) {
  return layout(ctx, { title: 'Settings', back: true, body: SETTINGS_BODY });
}

// --- The wiki's screens, from app-wiki ---------------------------------------------------------------------------
export const pageView = (ctx, d) => layout(ctx, V.page({ ...d, lead: idDownNote(ctx) }));
export const editView = (ctx, d) => layout(ctx, V.edit(d));
export const conflictView = (ctx, d) => layout(ctx, V.conflict(d));
export const historyView = (ctx, d) => layout(ctx, V.history(d));
export const revisionView = (ctx, d) => layout(ctx, V.revision(d));
export const restoreView = (ctx, d) => layout(ctx, V.restore(d));
export const changesView = (ctx, d) => layout(ctx, V.changes(d));
