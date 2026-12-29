// HTML for every screen, in the NTF kit (design.anantf.com/v1/), light only. Text from the database is either
// escaped or drawn by render.js; nothing here builds HTML from unescaped input.

import { CORE_UI, CORE_WIKI, esc, KIT } from './http.js';
import { canEditMo, isMember, memberLevelLabel } from './levels.js';
import { MAX_MO_NOTE, MAX_MO_TEXT } from './mo-edits.js';
import { MO_GUIDE } from './mo-topic.js';
import { contentsHtml as wikiContentsHtml, createViews, diffHtml, foldDiff, lineDiff, PATHS, renderMarkdown, summaryText } from 'app-wiki';
import { RETIRED } from './retired.js';

const V = createViews({ changesSub: 'The latest 50 saves on the guides you can read.' });

// A link to a heading on an old address is drawn with the new one: the shell's page parts are sent on by a 401, which
// cannot carry the #heading. (Links without one are sent on by the redirect.)
const OLD_HEADING_LINK = new RegExp(
  `(<a href="(?:(?:https://guides\\.anantf\\.com)?/|\\./)?)(${[...RETIRED.keys()].join('|')})(?=(?:/[^"?#]*)?(?:\\?[^"#]*)?#)`, 'g');

export const renderGuideMarkdown = (text, options = {}) =>
  renderMarkdown(text, { ...options, calloutLabels: { local: 'At NTFGH' } })
    .replace(OLD_HEADING_LINK, (_, start, slug) => `${start}${RETIRED.get(slug)}`);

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

// The way back from id.anantf.com: this page's address, keeping only the query words the site reads, and only in the form it reads them. Everything else is
// dropped: the one-time notices ("Saved." and friends), which would come back after signing in or out, and any text an
// outsider put in the address, which would otherwise be echoed into a compressed page beside guide text.
const BACK_KEYS = { section: /^(0|[1-9][0-9]{0,4})$/, before: /^[1-9][0-9]{0,9}$/ };
export function backUrl(ctx) {
  try {
    const here = new URL(ctx.url);
    const home = new URL(ctx.origin);
    const u = new URL(here.pathname, home);
    if (u.origin !== home.origin) return `${home.origin}/`;
    for (const [k, ok] of Object.entries(BACK_KEYS)) {
      const v = here.searchParams.get(k);
      if (v !== null && ok.test(v)) u.searchParams.set(k, v);
    }
    return u.href;
  } catch {
    return `${ctx.origin}/`;
  }
}

export function signInUrl(ctx) {
  return `${ctx.idOrigin}/signin?return=${encodeURIComponent(backUrl(ctx))}`;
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
  // Nobody signed in (the sign-in view, or the sign-in check failed): no Settings and no account link.
  const trail = ctx.who ? `<a class="app-bar-btn" href="${esc(signOutUrl(ctx))}" id="bar-account">Sign out</a>` : '';
  const gear = ctx.who ? `<a class="app-bar-btn guide-bar-icon" href="/settings" id="bar-settings" aria-label="Settings" title="Settings">${ICON_SETTINGS}</a>` : '';
  return `<header class="app-bar app-bar--static"><div class="app-bar-row"><div class="app-bar-lead">${lead}</div>` +
    `<div class="app-bar-title"></div><div class="app-bar-trail">${gear}${trail}</div></div></header>`;
}

// The title in the browser's tab and a link preview ("Guides" on its own is the home page).
export const fullTitle = (title) => (title === 'Guides' ? 'NTF guides' : `${title} · NTF guides`);

// A whole page: the bar, and the screen app-ui's router adopts as its first (public/app.js). For a page part
// (ctx.part: the shell asking for the next screen, see src/app.js) only the screen's HTML is answered; its title goes
// in the Wiki-Title header, so ctx.view keeps it for the reply.
export function layout(ctx, { title, body, back = false, description = '', backHref = '/', backLabel = 'Guides', address = '' }) {
  ctx.view = { title };
  if (ctx.part) return body;
  const full = fullTitle(title);
  const desc = description || 'Guides for anaesthesia trainees and consultants at NTF. Sign in to read.';
  return `<!doctype html><html lang="en-GB" class="app" data-theme="light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light"><meta name="theme-color" content="#f1ede4"><meta name="robots" content="noindex">
<title>${esc(full)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="NTF Anaesthesia">
<meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(address || pageAddress(ctx))}"><meta property="og:image" content="${esc(ctx.origin)}/og.png?v=2">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="stylesheet" href="${KIT}"><link rel="stylesheet" href="${CORE_UI}ui/gestures/screens.css">
<link rel="stylesheet" href="${CORE_UI}ui/gestures/list.css"><link rel="stylesheet" href="${CORE_UI}ui/gestures/settings.css">
<link rel="stylesheet" href="${CORE_WIKI}screens/wiki.css"><link rel="stylesheet" href="/app.css?v=14">
<link rel="modulepreload" href="${CORE_UI}ui/router.js"><link rel="modulepreload" href="${CORE_WIKI}screens/index.js">
<script type="module" src="/app.js?v=15"></script>
</head><body class="app-body" data-member="${esc(ctx.who ? ctx.who.id : '')}">${bar(ctx, { back, backHref, backLabel })}
<main class="app-main ui-screens" id="main"><section class="ui-screen" data-title="${esc(title)}">${body}</section></main></body></html>`;
}

function card(ctx, page, readable, renderInline) {
  const locked = !readable;
  // The padlock is a picture; a screen reader hears "(locked)" in the link's name instead, only where it is locked.
  const shut = locked ? '<span class="app-sr"> (locked)</span>' : '';
  const title = `<h2 class="app-card-title guide-card-title">${locked ? `<span class="guide-lock">${ICON_LOCK}</span>` : ''}` +
    `<a href="/${esc(page.slug)}">${esc(page.title)}${shut}</a></h2>`;
  const summary = page.summary ? `<p class="guide-card-sub">${renderInline(page.summary)}</p>` : '';
  let extra = '';
  if (locked) {
    // Not a member yet: say which email to send to whoever adds them (their own, shown only to them).
    const send = !isMember(ctx.who) && ctx.who.email ? ` Send them the email you signed in with: ${ctx.who.email}.` : '';
    extra = `<p class="guide-card-note">For ${esc(LEVEL_FOR[page.read_level] || LEVEL_FOR.consultant)}. ` +
      `${esc(WHO_CAN_ADD[page.read_level] || WHO_CAN_ADD.consultant)}${esc(send)}</p>`;
  }
  return `<li class="app-card guide-card${locked ? ' is-locked' : ''}">${title}${summary}${extra}</li>`;
}

// The public handbook lives on another site (open to everyone there): a card of its own, above this guide's.
const HANDBOOK_ABOVE = 'senior-resident';
const HANDBOOK_CARD = '<li class="app-card guide-card"><h2 class="app-card-title guide-card-title">' +
  '<a href="https://mo.anantf.com/guide/">Anaesthesia Clinical Handbook</a></h2>' +
  '<p class="guide-card-sub">Basic clinical anaesthesia teaching for new MOs, open to everyone.</p></li>';

// "Saved." and friends, after a save or a restore. data-done (a save went through, or had nothing to save) and
// data-slug tell the page script that the draft of the save it just sent for this page is finished.
function noticeHtml(slug, { saved = false, restored = false, unchanged = false }) {
  const text = saved ? 'Saved.' : restored ? 'Restored. The old version is now the newest one; nothing was lost.' : unchanged ? 'Nothing changed, so nothing was saved.' : '';
  if (!text) return '';
  return `<p class="guide-notice" role="status"${saved || unchanged ? ' data-done="1"' : ''} data-slug="${esc(slug)}">${esc(text)}</p>`;
}

export function homeView(ctx, { intro, cards, renderInline, renderMarkdown, canRead, saved = false, restored = false, unchanged = false }) {
  const who = `<p class="app-large-sub">Signed in as ${esc(ctx.who.name || ctx.who.email || 'member')}, ${esc(memberLevelLabel(ctx.who))}.</p>`;
  const introHtml = intro ? `<div class="app-text guide-intro">${renderMarkdown(intro.body)}</div>` : '';
  const items = cards.map((p) => card(ctx, p, canRead(p), renderInline));
  const at = cards.findIndex((p) => p.slug === HANDBOOK_ABOVE);
  items.splice(at < 0 ? items.length : at, 0, HANDBOOK_CARD);
  const list = items.join('');
  return layout(ctx, {
    title: 'Guides',
    body: `<h1 class="app-large-title">Guides</h1>${noticeHtml('home', { saved, restored, unchanged })}${who}${introHtml}` +
      `<ul class="guide-cards">${list}</ul>` +
      (isMember(ctx.who) ? '<p class="guide-foot"><a href="/changes">Recent changes</a></p>' : '') +
      (canEditMo(ctx.who) ? '<p class="guide-foot"><a href="/edit-mo/queue">MO edit queue</a></p>' : ''),
  });
}

// On the sign-in view: a sign-in is renewed on each visit, so it does not run out.
const SHARED_NOTE = '<p class="guide-foot guide-shared">On a shared computer, tap Sign out when you finish: you stay signed in on this device until you tap Sign out. Sign out of Google too if you used your own Google account.</p>';

// Everything a signed-out visitor sees, whatever the address: no title, text or link of any page, in the screen or in
// the head (a link preview gets the same neutral card). The button comes back to the address asked for; public/app.js
// adds the #heading, which never reaches the server. `kept`: a line for a refused Save.
export function signInView(ctx, { kept = '' } = {}) {
  return layout(ctx, {
    title: 'Guides',
    address: `${ctx.origin}/`,
    body: '<h1 class="app-large-title">Guides</h1><p class="app-text">Guides for anaesthesia trainees and consultants at NTF. Sign in to read them.</p>' +
      (kept ? `<p class="guide-error" role="alert">${esc(kept)}</p>` : '') +
      `<div class="app-btn-stack"><a class="app-btn app-btn--primary" id="signin" href="${esc(signInUrl(ctx))}">Sign in with Google</a></div>${SHARED_NOTE}`,
  });
}

// What a signed-in reader below the page's level gets instead of its text.
// `kept`: a line for a refused Save (nothing was saved, his text is kept in the tab).
export function lockedView(ctx, { page, kept = '' }) {
  const level = LEVEL_FOR[page.read_level] || LEVEL_FOR.consultant;
  const who = ctx.who.name ? `${esc(ctx.who.name)} (${esc(ctx.who.email || '')})` : esc(ctx.who.email || 'a Google account');
  const standing = isMember(ctx.who) ? `added as ${esc(memberLevelLabel(ctx.who))}` : 'not added as a member yet';
  const body = `<p class="app-text">This guide is for ${esc(level)}. You are signed in as ${who}, ${standing}.</p>` +
    `<p class="app-text">${esc(WHO_CAN_ADD[page.read_level] || WHO_CAN_ADD.consultant)} ` +
    'If you were added with another Google account, switch to it: the next page asks you to sign out first, then you pick the account.</p>' +
    `<div class="app-btn-stack"><a class="app-btn app-btn--outline" href="${esc(switchAccountUrl(ctx))}">Use another Google account</a>` +
    '<a class="app-btn app-btn--plain" href="/">All guides</a></div>';
  return layout(ctx, {
    title: page.title,
    back: true,
    description: 'Members only.',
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

const MAX_PROBLEMS = 20;
/** What is wrong with the new text. After Preview it stands above the preview (the screen scrolls there), else above the form. */
function moProblems(problems, { preview = false, live = '' } = {}) {
  if (!problems.length) return '';
  const kept = preview ? 'The handbook would refuse this, so it cannot be submitted yet.' : 'Your text is still below.';
  const more = problems.length - MAX_PROBLEMS;
  const words = problems.length === 1 ? `<p>${esc(problems[0])} ${kept}</p>`
    : `<p>${problems.length} things to put right. ${preview ? 'The handbook would refuse them, so this cannot be submitted yet.' : kept}</p><ul>${problems.slice(0, MAX_PROBLEMS).map((p) => `<li>${esc(p)}</li>`).join('')}` +
      `${more > 0 ? `<li>And ${more} more.</li>` : ''}</ul>`;
  const link = live ? `<p><a href="${esc(live)}" target="_blank" rel="noopener">Open the live topic in a new tab</a></p>` : '';
  return `<div class="guide-error" role="alert">${words}${link}</div>`;
}

/** The topic as cards. Its links are the handbook's own, and open in a new tab so the text in the box is not lost. */
const moTopicHtml = (text) => renderGuideMarkdown(text).replace(/<a href="([^"]*)"/g, (_, href) =>
  `<a target="_blank" href="${/^(?:#|\.\.\/)/.test(href) ? MO_GUIDE : ''}${href}"`);

export function editMoView(ctx, { page, src, oldText, newText = oldText, note = '', preview = false, problems = [] }) {
  // JSON preserves line endings in the quote through browser form encoding.
  return layout(ctx, {
    title: 'Propose an MO edit',
    back: true,
    body: `<h1 class="app-large-title">Propose an MO edit</h1>
${preview ? '' : moProblems(problems)}
<p class="app-text">Topic <strong>${esc(page)}</strong> · Field <code>${esc(src)}</code></p>
<h2 class="app-section-header">Old text</h2><pre class="guide-mo-text">${esc(oldText)}</pre>
<form method="post" action="/edit-mo">
<input type="hidden" name="page" value="${esc(page)}"><input type="hidden" name="src" value="${esc(src)}">
<input type="hidden" name="quote" value="${esc(JSON.stringify(oldText))}">
<label class="app-field"><span class="app-field-label">New text</span>
<textarea class="app-input guide-box" name="new_text" rows="8" maxlength="${MAX_MO_TEXT}">\n${esc(newText)}</textarea></label>
${moFormEnd({ note, previewLabel: 'Preview diff' })}` + (preview ? `<section class="guide-preview" id="preview">${moProblems(problems, { preview })}
<h2 class="app-section-header">Diff preview</h2>
${moDiff(oldText, newText)}</section>` : ''),
  });
}

// A whole topic, in the visual editor (public/app.js puts it on the box; without it the box takes the Markdown).
export function editMoTopicView(ctx, { page, src, oldText, newText = oldText, note = '', preview = false, problems = [] }) {
  const live = `/edit-mo?${new URLSearchParams({ mode: 'topic', page, src })}`;
  return layout(ctx, {
    title: 'Edit an MO topic',
    back: true,
    body: `<h1 class="app-large-title">Edit an MO topic</h1>
${preview ? '' : moProblems(problems, { live })}
<p class="app-text">Topic <strong>${esc(page)}</strong> · <code>${esc(src)}</code></p>
<p class="app-text">Quizzes, checklists, drug cards and other special blocks are locked: you can move them, not change them.</p>
<form method="post" action="/edit-mo">
<input type="hidden" name="mode" value="topic">
<input type="hidden" name="page" value="${esc(page)}"><input type="hidden" name="src" value="${esc(src)}">
<input type="hidden" name="old_text" value="${esc(oldText)}">
<label class="app-field"><span class="app-field-label">Topic text</span>
<textarea class="app-input guide-box" name="new_text" rows="20" data-wiki-editor="topic">\n${esc(newText)}</textarea></label>
${moFormEnd({ note, previewLabel: 'Preview' })}` + (preview ? `<section class="guide-preview" id="preview">${moProblems(problems, { preview })}
<h2 class="app-section-header">Preview</h2>
<div class="app-text guide-text">${moTopicHtml(newText)}</div>
<h2 class="app-section-header">What changed</h2>
${moDiff(oldText, newText)}</section>` : ''),
  });
}

const moDiff = (oldText, newText) => diffHtml(foldDiff(lineDiff(oldText, newText)));

// The end of both MO forms: the note, what gets published and the buttons.
function moFormEnd({ note, previewLabel }) {
  return `<label class="app-field"><span class="app-field-label">Private note (optional)</span>
<textarea class="app-input" name="note" rows="3" maxlength="${MAX_MO_NOTE}">\n${esc(note)}</textarea></label>
<p class="app-text">Approved new words are published by design; the free note and who sent it never are.</p>
<div class="app-btn-row"><button class="app-btn app-btn--primary" type="submit" name="action" value="submit">Submit edit</button>
<button class="app-btn app-btn--outline" type="submit" name="action" value="preview" formaction="/edit-mo#preview">${previewLabel}</button>
<a class="app-btn app-btn--plain" href="/edit-mo/queue">MO edit queue</a></div>
</form>`;
}

export function moQueueView(ctx, rows) {
  const items = rows.map((row) => {
    const privateFields = ctx.who.admin || ctx.who.id === row.by_member;
    const actions = ctx.who.admin && row.status === 'waiting'
      ? `<form method="post" action="/edit-mo/queue" class="app-btn-row">
<input type="hidden" name="id" value="${row.id}">
<button class="app-btn app-btn--primary" type="submit" name="action" value="approve">Approve</button>
<button class="app-btn app-btn--outline" type="submit" name="action" value="decline">Decline</button>
</form>` : '';
    return `<li class="app-card"><details>
<summary><span class="app-badge app-badge--ink">${row.mode === 'topic' ? 'Topic' : 'Field'}</span> ${esc(row.page)} · ${esc(row.src)} · ${esc(row.status)} · ${esc(fmtDateTime(row.updated))}</summary>
<h2 class="app-section-header">Old text</h2><pre class="guide-mo-text">${esc(row.old_text)}</pre>
<h2 class="app-section-header">New text</h2><pre class="guide-mo-text">${esc(row.new_text)}</pre>
${privateFields ? `<p class="app-text">Submitted by ${esc(row.by_email)}</p>` : ''}
${privateFields && row.note ? `<p class="app-text guide-mo-text">Private note — ${esc(row.note)}</p>` : ''}
${actions}</details></li>`;
  }).join('');
  return layout(ctx, {
    title: 'MO edit queue',
    back: true,
    body: '<h1 class="app-large-title">MO edit queue</h1>' +
      (items ? `<ul class="guide-cards">${items}</ul>` : '<p class="app-text">No edits yet.</p>'),
  });
}

// app-wiki 0.3.1's page view has no renderer options. Use the shared page helpers with Guides' callout labels.
export function pageView(ctx, { page, rev, editable, history, saved, restored, unchanged }) {
  const editHref = editable ? PATHS.edit(page.slug) : '';
  const toc = [];
  const text = rev ? renderGuideMarkdown(rev.body, { editHref, toc }) : '<p>No text yet.</p>';
  const contents = wikiContentsHtml(toc);
  const meta = rev?.at
    ? `<p class="guide-meta">Last changed ${esc(fmtDate(rev.at))}${history && rev.author_name ? ` by ${esc(rev.author_name)}` : ''}.</p>`
    : '';
  const actions = [
    editable ? `<a class="app-btn app-btn--outline app-btn--compact" href="${esc(editHref)}">Edit page</a>` : '',
    history ? `<a class="app-btn app-btn--plain app-btn--compact" href="${esc(PATHS.history(page.slug))}">History</a>` : '',
  ].join('');
  const editMode = editable
    ? '<div class="app-btn-row guide-page-actions"><button type="button" class="app-btn app-btn--outline app-btn--compact" data-edit-toggle aria-pressed="false">Edit mode</button></div>'
    : '';
  return layout(ctx, {
    title: page.title,
    back: true,
    description: summaryText(page),
    body: `<h1 class="app-large-title">${esc(page.title)}</h1>${editMode}${noticeHtml(page.slug, { saved, restored, unchanged })}${contents}
<article class="app-text guide-text${editable ? ' is-editable' : ''}">${text}</article>` +
      (contents ? '<p class="guide-top"><a href="#">Back to the top</a></p>' : '') + meta +
      (actions ? `<div class="app-btn-row guide-actions">${actions}</div>` : ''),
  });
}

// The remaining wiki screens come from app-wiki.
export const editView = (ctx, d) => layout(ctx, V.edit(d));
export const conflictView = (ctx, d) => layout(ctx, V.conflict(d));
export const historyView = (ctx, d) => layout(ctx, V.history(d));
export const revisionView = (ctx, d) => layout(ctx, V.revision(d));
export const restoreView = (ctx, d) => layout(ctx, V.restore(d));
export const changesView = (ctx, d) => layout(ctx, V.changes(d));
