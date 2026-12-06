// HTML for every screen, in the NTF kit (design.anantf.com/v1/), light only. Text from the database is either
// escaped or drawn by render.js; nothing here builds HTML from unescaped input.

import { esc, KIT } from './http.js';
import { isLocked, memberLevelLabel } from './levels.js';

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

export function signInUrl(ctx) {
  return `${ctx.idOrigin}/signin?return=${encodeURIComponent(ctx.url)}`;
}

function signOutUrl(ctx) {
  return `${ctx.idOrigin}/signout?return=${encodeURIComponent(ctx.url)}`;
}

function bar(ctx, { back = false } = {}) {
  const lead = back
    ? '<a class="app-bar-btn app-back" href="/">Guides</a>'
    : '';
  const trail = ctx.who
    ? `<a class="app-bar-btn" href="${esc(signOutUrl(ctx))}">Sign out</a>`
    : `<a class="app-bar-btn" href="${esc(signInUrl(ctx))}">Sign in</a>`;
  return `<header class="app-bar app-bar--static"><div class="app-bar-row"><div class="app-bar-lead">${lead}</div>` +
    `<div class="app-bar-title"></div><div class="app-bar-trail">${trail}</div></div></header>`;
}

export function layout(ctx, { title, body, back = false, description = '' }) {
  const full = title === 'Guides' ? 'NTF guides' : `${title} · NTF guides`;
  const desc = description || 'Guides for anaesthesia trainees and consultants at NTF: open how-to pages and members-only guides.';
  return `<!doctype html><html lang="en-GB" class="app" data-theme="light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light"><meta name="theme-color" content="#f1ede4"><meta name="robots" content="noindex">
<title>${esc(full)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="NTF Anaesthesia">
<meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(ctx.origin)}/"><meta property="og:image" content="${esc(ctx.origin)}/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="stylesheet" href="${KIT}"><link rel="stylesheet" href="/app.css?v=1"><script src="/app.js?v=1" defer></script>
</head><body class="app-body">${bar(ctx, { back })}
<main class="app-main" id="main">${body}</main></body></html>`;
}

function card(ctx, page, readable, renderInline) {
  const locked = isLocked(page);
  const title = `<h2 class="app-card-title guide-card-title">${locked ? `<span class="guide-lock">${ICON_LOCK}</span>` : ''}` +
    `<a href="/${esc(page.slug)}">${esc(page.title)}</a></h2>`;
  const summary = page.summary ? `<p class="guide-card-sub">${renderInline(page.summary)}</p>` : '';
  let extra = '';
  if (locked && !readable) {
    extra = ctx.who
      ? `<p class="guide-card-note">For ${esc(LEVEL_FOR[page.read_level] || LEVEL_FOR.consultant)}. ` +
        `${esc(WHO_CAN_ADD[page.read_level] || WHO_CAN_ADD.consultant)}</p>`
      : `<div class="app-card-actions"><a class="app-btn app-btn--secondary app-btn--compact" href="${esc(signInUrl(ctx))}">Sign in with Google</a></div>`;
  }
  return `<li class="app-card guide-card${locked && !readable ? ' is-locked' : ''}">${title}${summary}${extra}</li>`;
}

export function homeView(ctx, { intro, cards, renderInline, renderMarkdown, canRead }) {
  const who = ctx.who
    ? `<p class="app-large-sub">Signed in as ${esc(ctx.who.name || ctx.who.email || 'member')}, ${esc(memberLevelLabel(ctx.who))}.</p>`
    : '';
  const introHtml = intro ? `<div class="app-text guide-intro">${renderMarkdown(intro.body)}</div>` : '';
  const list = cards.map((p) => card(ctx, p, canRead(p), renderInline)).join('');
  return layout(ctx, {
    title: 'Guides',
    body: `<h1 class="app-large-title">Guides</h1>${who}${introHtml}<ul class="guide-cards">${list}</ul>`,
  });
}

export function pageView(ctx, { page, rev, renderMarkdown }) {
  const meta = rev && rev.at
    ? `<p class="guide-meta">Last changed ${esc(fmtDate(rev.at))} by ${esc(rev.author_name)}.</p>`
    : '';
  const text = rev ? renderMarkdown(rev.body) : '<p>No text yet.</p>';
  return layout(ctx, {
    title: page.title,
    back: true,
    body: `<h1 class="app-large-title">${esc(page.title)}</h1><article class="app-text guide-text">${text}</article>${meta}`,
  });
}

// What a reader below the page's level gets instead of its text.
export function lockedView(ctx, { page }) {
  const level = LEVEL_FOR[page.read_level] || LEVEL_FOR.consultant;
  const body = ctx.who
    ? `<p class="app-text">This guide is for ${esc(level)}. You are signed in as ` +
      `${esc(ctx.who.name || ctx.who.email || 'a member')}, ${esc(memberLevelLabel(ctx.who))}.</p>` +
      `<p class="app-text">${esc(WHO_CAN_ADD[page.read_level] || WHO_CAN_ADD.consultant)}</p>` +
      `<div class="app-btn-stack"><a class="app-btn app-btn--outline" href="/">All guides</a></div>`
    : `<p class="app-text">This guide is for ${esc(level)}. Sign in with the Google account you were added with.</p>` +
      `<div class="app-btn-stack"><a class="app-btn app-btn--primary" href="${esc(signInUrl(ctx))}">Sign in with Google</a>` +
      `<a class="app-btn app-btn--plain" href="/">All guides</a></div>`;
  return layout(ctx, {
    title: page.title,
    back: true,
    body: `<div class="app-empty guide-locked"><div class="app-empty-icon">${ICON_LOCK}</div>` +
      `<h1 class="app-empty-title">${esc(page.title)}</h1></div>${body}`,
  });
}

export function messageView(ctx, title, text) {
  return layout(ctx, {
    title,
    back: true,
    body: `<h1 class="app-large-title">${esc(title)}</h1><p class="app-text">${esc(text)}</p>`,
  });
}
