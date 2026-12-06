// HTML for every screen, in the NTF kit (design.anantf.com/v1/), light only. Text from the database is either
// escaped or drawn by render.js; nothing here builds HTML from unescaped input.

import { esc, KIT } from './http.js';
import { isLocked, isMember, memberLevelLabel } from './levels.js';

const ICON_LOCK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/>' +
  '<path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

// "This guide is for ..."
const LEVEL_FOR = {
  signedin: 'anyone signed in',
  resident: 'residents and above',
  senior: 'senior residents and above',
  consultant: 'consultants (AC and above)',
};

const WHO_CAN_ADD = {
  signedin: 'Sign in to read it.',
  resident: 'Any member (resident or above) or an admin can add you.',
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
    ? `<a class="app-bar-btn app-back" href="${esc(backHref)}">${esc(backLabel)}</a>`
    : '<a class="app-bar-btn app-back" href="https://anantf.com/">anantf.com</a>';
  // No account link when the sign-in check itself failed: "Sign in" would loop for someone already signed in.
  const trail = ctx.idFailed ? ''
    : ctx.who
      ? `<a class="app-bar-btn" href="${esc(signOutUrl(ctx))}">Sign out</a>`
      : `<a class="app-bar-btn" href="${esc(signInUrl(ctx))}">Sign in</a>`;
  return `<header class="app-bar app-bar--static"><div class="app-bar-row"><div class="app-bar-lead">${lead}</div>` +
    `<div class="app-bar-title"></div><div class="app-bar-trail">${trail}</div></div></header>`;
}

export function layout(ctx, { title, body, back = false, description = '', backHref = '/', backLabel = 'Guides' }) {
  const full = title === 'Guides' ? 'NTF guides' : `${title} · NTF guides`;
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
<link rel="stylesheet" href="${KIT}"><link rel="stylesheet" href="/app.css?v=6"><script src="/app.js?v=7" defer></script>
</head><body class="app-body" data-member="${esc(ctx.who ? ctx.who.id : '')}">${bar(ctx, { back, backHref, backLabel })}
<main class="app-main" id="main">${body}</main></body></html>`;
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

export function pageView(ctx, { page, rev, renderMarkdown, editable = false, history = false, saved = false, restored = false, unchanged = false }) {
  // The editor's name only for those who may see the history (members who can read the page); the date for all.
  const meta = rev && rev.at
    ? `<p class="guide-meta">Last changed ${esc(fmtDate(rev.at))}${history && rev.author_name ? ` by ${esc(rev.author_name)}` : ''}.</p>`
    : '';
  const editHref = editable ? `/${page.slug}/edit` : '';
  const toc = [];
  const text = rev ? renderMarkdown(rev.body, { editHref, toc }) : '<p>No text yet.</p>';
  const contents = contentsHtml(toc);
  // A long guide (one with a contents list) ends with a way back up to the bar (Sign out) and the contents. "#" is the top of the page.
  const top = contents ? '<p class="guide-top"><a href="#">Back to the top</a></p>' : '';
  const actions = [
    editable ? `<a class="app-btn app-btn--outline app-btn--compact" href="${esc(editHref)}">Edit page</a>` : '',
    history ? `<a class="app-btn app-btn--plain app-btn--compact" href="/${esc(page.slug)}/history">History</a>` : '',
  ].join('');
  return layout(ctx, {
    title: page.title,
    back: true,
    description: summaryText(page),
    body: `<h1 class="app-large-title">${esc(page.title)}</h1>${idDownNote(ctx)}` + noticeHtml(page.slug, { saved, restored, unchanged }) + contents +
      `<article class="app-text guide-text${editable ? ' is-editable' : ''}">${text}</article>${top}${meta}` +
      (actions ? `<div class="app-btn-row guide-actions">${actions}</div>` : ''),
  });
}

// The card summary as plain text for the share card (links reduced to their words). Summaries are shown to everyone.
function summaryText(page) {
  return String(page.summary || '').replace(/\[([^\]]{0,200})\]\([^)]{0,500}\)/g, '$1').slice(0, 300);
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

// --- Editing -------------------------------------------------------------------------------------------------------

const TOOLS = [
  ['bold', 'Bold', '<path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z"/>'],
  ['heading', 'Heading', '<path d="M6 4v16M18 4v16M6 12h12"/>'],
  ['list', 'List', '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'],
  ['link', 'Link', '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'],
  ['table', 'Table', '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>'],
];

function toolbar() {
  const btns = TOOLS.map(([cmd, label, path]) => `<button type="button" class="guide-tool" data-cmd="${cmd}" aria-label="${label}" title="${label}">` +
    `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg></button>`).join('');
  return `<div class="guide-toolbar" role="toolbar" aria-label="Formatting" hidden>${btns}</div>`;
}

function sectionLabel(text, section) {
  if (section === null) return 'Whole page';
  if (section === 0) return 'Top of the page';
  // Cut first, then trim: the trailing-#s pattern is quadratic on a long run of spaces.
  const first = String(text).slice(0, 200).split(/\r\n?|\n/, 1)[0].replace(/^#+\s*/, '').slice(0, 120)
    .replace(/\s*#+\s*$/, '').trim();
  return `Section: ${first}`;
}

// The edit form. `text` goes into the box as typed (escaped); the newline after <textarea> keeps a leading newline.
// `anchor`: the id of the section's heading on the page (checked by the caller), so Cancel lands back at it.
function editForm(ctx, { page, text, section, baseRev, note, anchor = '' }) {
  const draftKey = `${page.slug}:${section === null ? 'all' : section}`;
  // The section is in the address too, so a refused save (signed out meanwhile) signs in back to this section.
  const action = `/${page.slug}/edit${section === null ? '' : `?section=${section}`}`;
  const back = `/${page.slug === 'home' ? '' : page.slug}${anchor ? `#${anchor}` : ''}`;
  return `<form method="post" action="${esc(action)}" class="guide-edit" data-draft="${esc(draftKey)}" data-base="${esc(baseRev ?? '')}">
<input type="hidden" name="section" value="${esc(section ?? '')}"><input type="hidden" name="base_rev" value="${esc(baseRev ?? '')}">
<input type="hidden" name="anchor" value="${esc(anchor)}">
<p class="guide-draft-note" hidden role="status"><span data-draft-text>Your unsaved text from earlier in this tab was brought back.</span>
<button class="app-btn app-btn--plain app-btn--compact" type="button" data-discard>Throw it away</button></p>
${toolbar()}
<label class="app-field"><span class="app-field-label">Text (Markdown: **bold**, ## heading, - list)</span>
<textarea class="app-input guide-box" name="body" rows="16" autocapitalize="sentences" autocomplete="off" spellcheck="true">
${esc(text)}</textarea></label>
<label class="app-field"><span class="app-field-label">What you changed (optional)</span>
<input class="app-input" type="text" name="note" maxlength="200" value="${esc(note)}" autocomplete="off" enterkeyhint="done"></label>
<div class="app-btn-row guide-edit-actions"><button class="app-btn app-btn--primary" type="submit" name="action" value="save">Save</button>
<button class="app-btn app-btn--outline" type="submit" name="action" value="preview" formaction="${esc(`${action}#preview`)}">Preview</button>
<a class="app-btn app-btn--plain" href="${esc(back)}">Cancel</a></div>
</form>`;
}

export function editView(ctx, { page, text, section, baseRev, note, anchor = '', preview = '', error = '' }) {
  return layout(ctx, {
    title: `Edit ${page.title}`,
    back: true, backHref: `/${page.slug}`, backLabel: page.title,
    body: `<h1 class="app-large-title">Edit</h1><p class="guide-sub">${esc(page.title)} · ${esc(sectionLabel(text, section))}</p>` +
      (error ? `<p class="guide-error" role="alert">${esc(error)}</p>` : '') +
      editForm(ctx, { page, text, section, baseRev, note, anchor }) +
      (preview ? `<section class="guide-preview" id="preview" aria-label="Preview"><h2 class="app-section-header">Preview</h2><article class="app-text guide-text">${preview}</article></section>` : ''),
  });
}

// `twin`: his section's heading appears more than once and the page's headings changed, so his part cannot be found.
export function conflictView(ctx, { page, text, section, baseRev, note, anchor = '', newerText, yours, by, at, twin = false }) {
  const who = by ? `${esc(by)}, ${esc(fmtDateTime(at))}` : 'someone else';
  const where = twin
    ? 'and the heading of the part you edited appears more than once on the page, so it cannot be told which one is yours'
    : 'and the part you edited moved';
  const intro = yours === null
    ? `<p class="guide-error" role="alert">This page was saved by ${who} after you opened it. Nothing was overwritten. ` +
      'Your text is in the box; the newer text is below it. Copy across what you need, then save again.</p>'
    : `<p class="guide-error" role="alert">This page was saved by ${who} after you opened it, ${where}. ` +
      'Nothing was overwritten. The box now holds the newer page; your text is below it. Copy your changes in, then save.</p>';
  // The read-only box is named by the heading above it.
  const box = (heading, value) => `<section class="guide-other"><h2 class="app-section-header" id="guide-other-title">${heading}</h2>` +
    `<textarea class="app-input guide-box" readonly rows="10" aria-labelledby="guide-other-title">\n${esc(value)}</textarea></section>`;
  const other = yours === null ? box('The newer text', newerText) : box('Your text (not saved)', yours);
  return layout(ctx, {
    title: `Edit ${page.title}`,
    back: true, backHref: `/${page.slug}`, backLabel: page.title,
    body: `<h1 class="app-large-title">Edit</h1><p class="guide-sub">${esc(page.title)} · ${esc(sectionLabel(text, section))}</p>${intro}` +
      editForm(ctx, { page, text, section, baseRev, note, anchor }).replace('class="guide-edit"', 'class="guide-edit" data-nodraft="1"') + other,
  });
}

// --- History ------------------------------------------------------------------------------------------------------

// `older`: the id to page back from when there are older versions; `newest`: this is the first page; `before`: the
// ?before= of this page (carried to each version, so its back link returns here).
export function historyView(ctx, { page, list, older = null, newest = true, before = null }) {
  const from = before ? `?before=${before}` : '';
  const rows = list.map((r) => `<li><a class="app-row app-row--action guide-rev" href="/${esc(page.slug)}/rev/${r.id}${esc(from)}"><span class="app-row-body">` +
    `<span class="app-row-title">${esc(fmtDateTime(r.at))} · ${esc(r.author_name)}${r.id === page.current_rev ? ' · current' : ''}</span>` +
    `<span class="app-row-sub">${r.note ? esc(r.note) : 'No note'}</span></span></a></li>`).join('');
  return layout(ctx, {
    title: `History of ${page.title}`,
    back: true, backHref: `/${page.slug}`, backLabel: page.title,
    body: `<h1 class="app-large-title">History</h1><p class="guide-sub">${esc(page.title)}. Nothing is ever deleted; restoring makes a new version.</p>` +
      `<ul class="app-list">${rows || `<li class="app-row"><span class="app-row-body">${newest ? 'No versions yet.' : 'No older versions.'}</span></li>`}</ul>` +
      (older || !newest
        ? `<div class="app-btn-row guide-actions">${newest ? '' : `<a class="app-btn app-btn--plain app-btn--compact" href="/${esc(page.slug)}/history">Newest versions</a>`}` +
          `${older ? `<a class="app-btn app-btn--outline app-btn--compact" href="/${esc(page.slug)}/history?before=${esc(older)}">Older versions</a>` : ''}</div>`
        : ''),
  });
}

function diffHtml(diff) {
  if (!diff.some((d) => d.op === 'del' || d.op === 'ins')) return '<p class="app-text">No changes to the text.</p>';
  const rows = diff.map((d) => {
    if (d.op === 'fold') return `<div class="guide-diff-fold">${d.count} unchanged line${d.count === 1 ? '' : 's'}</div>`;
    const tag = d.op === 'del' ? 'del' : d.op === 'ins' ? 'ins' : 'span';
    const sign = d.op === 'del' ? '−' : d.op === 'ins' ? '+' : ' ';
    // The sign is drawn for the eye; a screen reader hears the word (phone readers say nothing for del and ins).
    const said = d.op === 'del' ? '<span class="app-sr">Removed: </span>' : d.op === 'ins' ? '<span class="app-sr">Added: </span>' : '';
    return `<${tag} class="guide-diff-line is-${d.op}"><span class="guide-diff-sign" aria-hidden="true">${sign}</span>${said}${esc(d.text) || ' '}</${tag}>`;
  }).join('');
  return `<div class="guide-diff">${rows}</div>`;
}

// `before`: the history page he came from (?before=), so the back link returns to it.
export function revisionView(ctx, { page, rev, prev, diff, rendered, current, editable, before = null }) {
  const restore = editable && !current
    ? `<div class="app-btn-row guide-actions"><a class="app-btn app-btn--outline app-btn--compact" href="/${esc(page.slug)}/rev/${rev.id}/restore">Restore this version</a></div>`
    : '';
  return layout(ctx, {
    title: `Version of ${page.title}`,
    back: true, backHref: `/${page.slug}/history${before ? `?before=${before}` : ''}`, backLabel: 'History',
    body: `<h1 class="app-large-title">${esc(fmtDateTime(rev.at))}</h1>` +
      `<p class="guide-sub">${esc(page.title)} · saved by ${esc(rev.author_name)}${current ? ' · current version' : ''}</p>` +
      (rev.note ? `<p class="app-text guide-note">“${esc(rev.note)}”</p>` : '') +
      `<h2 class="app-section-header">${prev ? `Changes since ${esc(fmtDateTime(prev.at))}` : 'First version'}</h2>${diffHtml(diff)}${restore}` +
      `<details class="guide-whole"><summary>This version as a page</summary><article class="app-text guide-text">${rendered}</article></details>`,
  });
}

export function restoreView(ctx, { page, rev, current, baseRev }) {
  const body = current
    ? '<p class="app-text">This is already the current version.</p>'
    : `<p class="app-text">Restore the version of ${esc(fmtDateTime(rev.at))} by ${esc(rev.author_name)}? ` +
      'It becomes the newest version; the present text stays in the history.</p>' +
      `<form method="post" action="/${esc(page.slug)}/rev/${rev.id}/restore"><input type="hidden" name="base_rev" value="${esc(baseRev ?? '')}">` +
      `<div class="app-btn-stack"><button class="app-btn app-btn--primary" type="submit">Restore</button>` +
      `<a class="app-btn app-btn--plain" href="/${esc(page.slug)}/rev/${rev.id}">Cancel</a></div></form>`;
  return layout(ctx, {
    title: `Restore ${page.title}`,
    back: true, backHref: `/${page.slug}/rev/${rev.id}`, backLabel: 'Version',
    body: `<h1 class="app-large-title">Restore</h1><p class="guide-sub">${esc(page.title)}</p>${body}`,
  });
}

export function changesView(ctx, { list }) {
  const rows = list.map((r) => `<li><a class="app-row app-row--action guide-rev" href="/${esc(r.slug)}/rev/${r.id}"><span class="app-row-body">` +
    `<span class="app-row-title">${esc(r.title)}</span>` +
    `<span class="app-row-sub">${esc(fmtDateTime(r.at))} · ${esc(r.author_name)}${r.note ? ` · ${esc(r.note)}` : ''}</span></span></a></li>`).join('');
  return layout(ctx, {
    title: 'Recent changes',
    back: true,
    body: '<h1 class="app-large-title">Recent changes</h1><p class="guide-sub">The latest 50 saves on the guides you can read.</p>' +
      `<ul class="app-list">${rows || '<li class="app-row"><span class="app-row-body">No changes yet.</span></li>'}</ul>`,
  });
}
