// guides: request handling. Kept free of `cloudflare:workers` so the tests run under plain Node; src/index.js wires it.
// Every route that can show page text checks the page's read level first (levels.js), and answers for locked pages
// or signed-in viewers are `private, no-store`.

import { canEdit, canRead, canSeeHistory, isLocked, isMember, readableLevels } from './levels.js';
import {
  getCurrentText, getPageMeta, getRevision, listCards, listRevisions, previousRevision, recentChanges, saveRevision,
} from './store.js';
import { gzipped, hasSessionCookie, html, redirect } from './http.js';
import { renderInline, renderMarkdown, sectionAnchor } from './render.js';
import { findSection, getSection, headingIsUnique, listSections, replaceSection } from './sections.js';
import { foldDiff, lineDiff } from './diff.js';
import {
  changesView, conflictView, editView, fmtDateTime, historyView, homeView, lockedView, messageView, pageView,
  restoreView, revisionView, signInUrl,
} from './views.js';

const SPACE = 'guides';
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const RESERVED = new Set(['changes']);
export const MAX_BODY_BYTES = 92160; // 90 KB, as the revisions table's CHECK
const MAX_FORM_BYTES = 300_000; // 90 KB of text, fully percent-encoded (270 KB), plus the other fields
const MAX_NOTE = 200;
const HISTORY_PAGE = 100; // versions per history page
const ID_TIMEOUT_MS = 5000; // ntf-id answers in milliseconds; past this, treat the check as failed
// Routes that may still be answered, as to a signed-out reader, when the sign-in check fails: open pages only.
const READ_WITHOUT_ID = new Set(['home', 'page']);

const slugOf = (s) => (SLUG.test(s) && !RESERVED.has(s) ? s : null);
const pagePath = (re) => (p) => {
  const m = p.match(re);
  if (!m || !slugOf(m[1])) return null;
  return { slug: m[1], rev: m[2] ? Number(m[2]) : null };
};

// The Worker's route table. Static files (styles, icons, manifest, page script) are served from public/ before the
// Worker runs. test/levels.test.mjs fails if a route here has no entry in its own list.
export const ROUTES = [
  { name: 'home', method: 'GET', match: (p) => (p === '/' ? {} : null), handler: home },
  { name: 'changes', method: 'GET', match: (p) => (p === '/changes' ? {} : null), handler: changes },
  { name: 'page', method: 'GET', match: pagePath(/^\/([^/]+)$/), handler: page },
  { name: 'edit', method: 'GET', match: pagePath(/^\/([^/]+)\/edit$/), handler: edit },
  { name: 'save', method: 'POST', match: pagePath(/^\/([^/]+)\/edit$/), handler: save },
  { name: 'history', method: 'GET', match: pagePath(/^\/([^/]+)\/history$/), handler: history },
  { name: 'revision', method: 'GET', match: pagePath(/^\/([^/]+)\/rev\/([1-9][0-9]{0,9})$/), handler: revision },
  { name: 'restoreAsk', method: 'GET', match: pagePath(/^\/([^/]+)\/rev\/([1-9][0-9]{0,9})\/restore$/), handler: restoreAsk },
  { name: 'restore', method: 'POST', match: pagePath(/^\/([^/]+)\/rev\/([1-9][0-9]{0,9})\/restore$/), handler: restore },
];

// Who is asking, from ntf-id over the service binding. No cookie: signed out without a call. A hanging binding counts
// as a failed check after ID_TIMEOUT_MS.
async function identify(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  if (!hasSessionCookie(cookie)) return { who: null, setCookie: null };
  let timer;
  const limit = Number(env.ID_TIMEOUT_MS) || ID_TIMEOUT_MS;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), limit); });
  try {
    const r = await Promise.race([env.ID.sessionAndCookie(cookie), late]);
    // Anything but { who: <member or null>, setCookie? } is a failed check, never "signed out".
    if (!r || typeof r !== 'object' || !Object.hasOwn(r, 'who') || (r.who !== null && typeof r.who !== 'object')
      || (r.setCookie != null && typeof r.setCookie !== 'string')) throw new Error('unexpected answer');
    return { who: r.who || null, setCookie: r.setCookie || null };
  } finally {
    clearTimeout(timer);
  }
}

// HEAD is answered as GET (same checks, status and headers) without the body.
function allowed(pathname) {
  const m = new Set(ROUTES.filter((r) => r.match(pathname)).map((r) => r.method));
  if (m.has('GET')) m.add('HEAD');
  return ['GET', 'HEAD', 'POST'].filter((x) => m.has(x)).join(', ');
}

export async function handle(request, env) {
  const res = gzipped(request, await answer(request, env));
  if (request.method !== 'HEAD') return res;
  return new Response(null, { status: res.status, headers: res.headers });
}

async function answer(request, env) {
  const url = new URL(request.url);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const ctx = {
    url: url.href,
    origin: url.origin,
    query: url.searchParams,
    idOrigin: env.ID_ORIGIN || 'https://id.anantf.com',
    request,
    who: null,
    setCookie: null,
    idDown: false, // the sign-in check failed; open pages are answered as to a signed-out reader, never cached
  };
  let found = null;
  let params = null;
  let pathKnown = false;
  for (const r of ROUTES) {
    const p = r.match(url.pathname);
    if (!p) continue;
    pathKnown = true;
    if (r.method === method) { found = r; params = p; ctx.route = r.name; break; }
  }
  if (!pathKnown) return html(messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 });
  if (!found) {
    const res = html(messageView(ctx, 'Not allowed', 'That request is not allowed here.'), { status: 405 });
    res.headers.set('Allow', allowed(url.pathname));
    return res;
  }
  try {
    ({ who: ctx.who, setCookie: ctx.setCookie } = await identify(request, env));
  } catch (e) {
    console.error('guides: session check failed', e && e.message);
    if (!READ_WITHOUT_ID.has(found.name)) return idDownView(ctx);
    ctx.idDown = true;
  }
  try {
    return await found.handler(ctx, env, params);
  } catch (e) {
    console.error('guides: error', e && e.message);
    return html(messageView(ctx, 'Error', `Something went wrong. Please try again.${keptNote(ctx)}`, editLink(ctx)), { status: 500, cookies: [ctx.setCookie] });
  }
}

const reply = (ctx, body, opts = {}) => html(body, { cookies: [ctx.setCookie], ...opts, ...(ctx.idDown ? { private: true } : {}) });

function idDownView(ctx) {
  ctx.idFailed = true; // no Sign in link in the bar: he may well be signed in
  return html(messageView(ctx, 'Try again', `The sign-in check did not answer. Please try again in a minute.${keptNote(ctx)}`, editLink(ctx)), { status: 503 });
}

// After a refused or failed Save: say that nothing changed and where his text is. After a Restore: only that nothing
// was restored (there is no text of his to keep).
function keptNote(ctx) {
  if (ctx.request.method !== 'POST') return '';
  const path = new URL(ctx.url).pathname;
  if (/^\/[a-z0-9-]+\/edit$/.test(path)) return ' Nothing was saved. Your text is kept in this tab; go Back to get it.';
  if (/\/restore$/.test(path)) return ' Nothing was restored.';
  return '';
}

// Saves and restores by the test door's bots (ntf-id marks them `bot: true`): allowed only while BOT_WRITES is "on" in
// wrangler.jsonc. Reading, the editor and Preview stay open to bots either way (the live check needs them).
const botBlocked = (ctx, env) => !!(ctx.who && ctx.who.bot) && String(env.BOT_WRITES || '').trim().toLowerCase() !== 'on';

// Link-preview fetchers (WhatsApp, Telegram, Facebook, iMessage, Slack, Discord, LinkedIn, X, Teams). They get the
// padlock page with 200 instead of 403 so the chat shows a card; the body is the same padlock, still private and
// noindex, so a made-up user agent gains nothing.
const PREVIEW_BOT = /facebookexternalhit|facebookcatalog|WhatsApp\/|TelegramBot|Twitterbot|Slackbot|Discordbot|LinkedInBot|SkypeUriPreview|redditbot|Applebot/i;
const previewBot = (ctx) => ctx.request.method !== 'POST' && !hasSessionCookie(ctx.request.headers.get('Cookie'))
  && PREVIEW_BOT.test(ctx.request.headers.get('User-Agent') || '');
// Back to the edit page of a failed Save (the form's own address, which carries the section).
function editLink(ctx) {
  if (ctx.request.method !== 'POST') return null;
  const m = new URL(ctx.url).pathname.match(/^\/([a-z0-9][a-z0-9-]{0,63})\/edit$/);
  if (!m) return null;
  const s = parseSection(ctx.query.get('section'));
  return { href: `/${m[1]}/edit${s === null || Number.isNaN(s) ? '' : `?section=${s}`}`, label: 'Back to the editor' };
}

// The notice after a save or restore (the page script clears the saved draft when it sees data-slug on it). Only for
// someone signed in: a save needs a member, so on anyone else's screen the address was copied or carried over.
function noticeOf(ctx) {
  if (!ctx.who) return {};
  return {
    saved: ctx.query.has('saved'), restored: ctx.query.has('restored'), unchanged: ctx.query.has('unchanged'),
  };
}

// Where a page is shown: the home intro is the page `home`, shown at /.
const pageUrl = (ctx, meta, query = '') => `${ctx.origin}/${meta.slug === 'home' ? '' : meta.slug}${query}`;

async function home(ctx, env) {
  const [intro, cards] = await Promise.all([
    getPageMeta(env.DB, SPACE, 'home').then((p) => (p && canRead(ctx.who, p) ? getCurrentText(env.DB, p) : null)),
    listCards(env.DB, SPACE),
  ]);
  const body = homeView(ctx, {
    intro, cards, renderInline, renderMarkdown, canRead: (p) => canRead(ctx.who, p), ...noticeOf(ctx),
  });
  return reply(ctx, body, { private: !!ctx.who });
}

// The page row if this viewer may read it, else the answer to send instead (404, or the padlock page).
async function readablePage(ctx, env, slug) {
  const meta = await getPageMeta(env.DB, SPACE, slug);
  if (!meta) return { res: reply(ctx, messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 }) };
  if (!canRead(ctx.who, meta)) {
    // Signed in, but the check failed: we cannot tell whether this reader may see it, so ask to try again.
    if (ctx.idDown) return { res: idDownView(ctx) };
    const status = !ctx.who && ctx.route === 'page' && previewBot(ctx) ? 200 : 403;
    return { res: reply(ctx, lockedView(ctx, { page: meta, kept: keptNote(ctx).trim() }), { status, private: true }) };
  }
  return { meta };
}

// A refusal. Signed out: the way forward is to sign in (back to this same address); else back to the page.
function notAllowed(ctx, meta, text) {
  const link = ctx.who
    ? { href: `/${meta.slug}`, label: meta.title }
    : { href: signInUrl(ctx), label: 'Sign in with Google', primary: true };
  return reply(ctx, messageView(ctx, 'Not allowed', `${text}${keptNote(ctx)}`, link), { status: 403 });
}

async function page(ctx, env, { slug }) {
  if (slug === 'home') return redirect(`${ctx.origin}/`, 301);
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return res;
  const rev = await getCurrentText(env.DB, meta);
  const body = pageView(ctx, {
    page: meta, rev, renderMarkdown,
    editable: canEdit(ctx.who, meta), history: canSeeHistory(ctx.who, meta), ...noticeOf(ctx),
  });
  return reply(ctx, body, { private: isLocked(meta) || !!ctx.who });
}

function parseSection(v) {
  if (v === null || v === undefined || v === '') return null;
  return /^(0|[1-9][0-9]{0,4})$/.test(String(v)) ? Number(v) : NaN;
}

async function edit(ctx, env, { slug }) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return res;
  if (!canEdit(ctx.who, meta)) return notAllowed(ctx, meta, editRefusal(ctx, meta));
  const rev = await getCurrentText(env.DB, meta);
  const current = rev ? rev.body : '';
  const section = parseSection(ctx.query.get('section'));
  if (Number.isNaN(section)) return reply(ctx, messageView(ctx, 'Not found', 'There is no such section.'), { status: 404 });
  let text = current;
  if (section !== null) {
    const s = getSection(current, section);
    if (!s) return reply(ctx, messageView(ctx, 'Not found', 'That section is no longer on the page.', { href: `/${meta.slug}`, label: meta.title }), { status: 404 });
    text = s.text;
  }
  return reply(ctx, editView(ctx, { page: meta, text, section, baseRev: rev ? rev.id : null, note: '', anchor: sectionAnchor(current, section) }));
}

function historyRefusal(ctx) {
  return ctx.who ? 'The history is for members (resident or above). Any member can add you.' : 'Sign in to see the history.';
}

function editRefusal(ctx, meta) {
  if (!ctx.who) return 'Sign in to edit this page.';
  return isLocked(meta)
    ? 'You can read this guide but not edit it.'
    : 'Open pages are edited by consultants and admins.';
}

// Changing requests must come from a page on this site (the browser says so in Sec-Fetch-Site, or in Origin).
function sameOrigin(ctx) {
  const site = ctx.request.headers.get('Sec-Fetch-Site');
  if (site) return site === 'same-origin';
  return ctx.request.headers.get('Origin') === ctx.origin;
}

async function readForm(ctx) {
  const len = Number(ctx.request.headers.get('Content-Length') || 0);
  if (len > MAX_FORM_BYTES) return { tooBig: true };
  const type = ctx.request.headers.get('Content-Type') || '';
  if (!/^application\/x-www-form-urlencoded/i.test(type)) return { bad: true };
  try {
    const raw = await ctx.request.text();
    if (raw.length > MAX_FORM_BYTES) return { tooBig: true };
    return { form: new URLSearchParams(raw) };
  } catch {
    return { bad: true };
  }
}

const bytes = (s) => new TextEncoder().encode(s).length;
const oneLine = (s) => String(s || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_NOTE);
const intOrNull = (v) => (/^[1-9][0-9]{0,9}$/.test(String(v || '')) ? Number(v) : null);
// A heading id sent back by the edit form (for Cancel): only the characters headingId() makes.
const anchorOf = (v) => (/^[a-z0-9][a-z0-9-]{0,69}$/.test(String(v || '')) ? String(v) : '');
// '#id' for a page address, or nothing.
const hashOf = (id) => (id ? `#${id}` : '');

// Checks shared by every changing request on a page: read level, edit level, same origin, a readable form.
async function changeGuard(ctx, env, slug) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return { res };
  if (!canEdit(ctx.who, meta)) return { res: notAllowed(ctx, meta, editRefusal(ctx, meta)) };
  if (!sameOrigin(ctx)) return { res: notAllowed(ctx, meta, 'That request did not come from this site.') };
  const { form, tooBig, bad } = await readForm(ctx);
  if (tooBig) return { res: reply(ctx, messageView(ctx, 'Too long', `That is more than a page can hold (90 KB).${keptNote(ctx)}`, editLink(ctx)), { status: 413 }) };
  if (bad) return { res: reply(ctx, messageView(ctx, 'Not allowed', 'That request was not a form from this site.'), { status: 400 }) };
  return { meta, form };
}

const tooLong = (n) => `The page would be ${Math.ceil(n / 1024)} KB; a page holds at most 90 KB. Split it or shorten it.`;

// The headings after a replaced section, as (depth, title): a section save must leave them as they were.
const headsFrom = (body, from) => listSections(body).filter((x) => x.start >= from).map((x) => `${x.depth} ${x.title}`).join('\n');

async function save(ctx, env, { slug }) {
  const { meta, form, res } = await changeGuard(ctx, env, slug);
  if (res) return res;
  const text = String(form.get('body') ?? '').replace(/\r\n?/g, '\n');
  const note = oneLine(form.get('note'));
  const section = parseSection(form.get('section'));
  const baseRev = intOrNull(form.get('base_rev'));
  const anchor = anchorOf(form.get('anchor'));
  if (Number.isNaN(section)) return reply(ctx, messageView(ctx, 'Not found', 'There is no such section.'), { status: 400 });
  const form0 = { page: meta, text, section, baseRev, note, anchor };
  if (!form.has('body')) return reply(ctx, messageView(ctx, 'Not allowed', 'That request was not a form from this site.'), { status: 400 });
  // The cap first, so nothing larger is ever drawn or cut into sections.
  if (bytes(text) > MAX_BODY_BYTES) return reply(ctx, editView(ctx, { ...form0, error: tooLong(bytes(text)) }), { status: 413 });

  if (form.get('action') === 'preview') {
    return reply(ctx, editView(ctx, { ...form0, preview: renderMarkdown(text) }));
  }
  if (botBlocked(ctx, env)) return notAllowed(ctx, meta, 'Test members cannot save on this site just now (test saves are switched off).');
  if (section === null && text.trim() === '') {
    return reply(ctx, editView(ctx, { ...form0, error: 'The box is empty, so nothing was saved. To bring back an older version, use History.' }), { status: 400 });
  }
  const rev = await getCurrentText(env.DB, meta);
  const currentId = rev ? rev.id : null;
  const current = rev ? rev.body : '';
  // `target` is the section in the current text and `onto` the revision the save builds on. If someone saved the page
  // since he opened it but left his section exactly as it was, his section goes onto their version (no false conflict).
  let target = section;
  let onto = baseRev;
  if (currentId !== baseRev) {
    const m = await untouchedSection(env, meta, baseRev, section, current);
    if (m === null) return conflict(ctx, env, meta, { text, section, baseRev, note, rev });
    target = m;
    onto = currentId;
  }
  const next = target === null ? text : replaceSection(current, target, text);
  if (next === null) return conflict(ctx, env, meta, { text, section, baseRev, note, rev });
  if (target !== null) {
    // The rest of the page is kept byte for byte; check its headings still read as headings (an unclosed ``` block or
    // similar in the new text would turn them into part of this section).
    const s = getSection(current, target);
    const tail = current.length - s.end;
    if (headsFrom(current, s.end) !== headsFrom(next, next.length - tail)) {
      return reply(ctx, editView(ctx, { ...form0, error: 'Saving this would swallow the headings after this section, ' +
        'usually because a ``` code block is not closed. Close it (or remove the ```), then save again.' }), { status: 400 });
    }
  }
  if (bytes(next) > MAX_BODY_BYTES) return reply(ctx, editView(ctx, { ...form0, error: tooLong(bytes(next)) }), { status: 413 });
  // Back at the section he edited (its heading as it now reads), or the top for a whole-page save.
  const at = hashOf(target ? sectionAnchor(next, target) : '');
  if (next === current) return redirect(pageUrl(ctx, meta, `?unchanged=1${at}`), 303);
  const saved = await saveRevision(env.DB, meta, { body: next, who: ctx.who, note, baseRev: onto });
  if (saved.conflict) return conflict(ctx, env, meta, { text, section, baseRev, note, rev: await getCurrentText(env.DB, await getPageMeta(env.DB, SPACE, slug)) });
  return redirect(pageUrl(ctx, meta, `?saved=${saved.id}${at}`), 303);
}

// Section `section` of the revision he opened, found in the current text and unchanged there: its number now, or null
// (a whole-page edit, the base is gone, the heading repeats in the base, moved or went, or someone changed this
// section too). Nothing he was not shown is ever written: the merge only goes ahead when his section reads exactly as
// it did when he opened it.
async function untouchedSection(env, meta, baseRev, section, current) {
  if (section === null || !baseRev) return null;
  const base = await getRevision(env.DB, meta, baseRev);
  if (!base) return null;
  // A heading that repeats in the version he opened is found by number only while the page's headings are as they
  // were (the other person may have deleted one twin): otherwise ask rather than guess.
  const m = findSection(base.body, section, current);
  if (m === null) return null;
  const was = getSection(base.body, section);
  const now = getSection(current, m);
  return was && now && was.text === now.text ? m : null;
}

// Someone saved the page after this editor opened it. Nothing is overwritten: the editor's text is kept and shown
// with the newer one, and the form now builds on the newer revision.
async function conflict(ctx, env, meta, { text, section, baseRev, note, rev }) {
  const newer = rev ? rev.body : '';
  const base = baseRev ? await getRevision(env.DB, meta, baseRev) : null;
  let view;
  if (section === null) {
    view = { text, section: null, newerText: newer, yours: null };
  } else {
    const m = base ? findSection(base.body, section, newer) : null;
    view = m === null
      // the section moved or went (or its repeated heading cannot be told apart): edit the whole page
      ? { text: newer, section: null, newerText: null, yours: text, twin: !!base && !headingIsUnique(base.body, section) }
      : { text, section: m, newerText: getSection(newer, m).text, yours: null };
  }
  return reply(ctx, conflictView(ctx, {
    page: meta, ...view, note, anchor: sectionAnchor(newer, view.section), baseRev: rev ? rev.id : null,
    by: rev && canSeeHistory(ctx.who, meta) ? rev.author_name : '', at: rev ? rev.at : null,
  }), { status: 409 });
}

async function history(ctx, env, { slug }) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return res;
  if (!canSeeHistory(ctx.who, meta)) return notAllowed(ctx, meta, historyRefusal(ctx));
  // ?before=<id>: the next 100 older versions. One more is read to know whether there are older ones still.
  const raw = ctx.query.get('before');
  const before = raw === null ? null : intOrNull(raw);
  if (raw !== null && before === null) return reply(ctx, messageView(ctx, 'Not found', 'There is no such page of the history.', { href: `/${meta.slug}/history`, label: 'History' }), { status: 404 });
  const rows = await listRevisions(env.DB, meta, { before, limit: HISTORY_PAGE + 1 });
  const list = rows.slice(0, HISTORY_PAGE);
  const older = rows.length > HISTORY_PAGE ? list[list.length - 1].id : null;
  return reply(ctx, historyView(ctx, { page: meta, list, older, newest: before === null, before }));
}

async function loadRevision(ctx, env, slug, id, { needEdit = false } = {}) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return { res };
  if (!canSeeHistory(ctx.who, meta)) return { res: notAllowed(ctx, meta, historyRefusal(ctx)) };
  if (needEdit && !canEdit(ctx.who, meta)) return { res: notAllowed(ctx, meta, editRefusal(ctx, meta)) };
  const rev = await getRevision(env.DB, meta, id);
  if (!rev) return { res: reply(ctx, messageView(ctx, 'Not found', 'There is no such version of this page.', { href: `/${meta.slug}/history`, label: 'History' }), { status: 404 }) };
  return { meta, rev };
}

async function revision(ctx, env, { slug, rev: id }) {
  const { meta, rev, res } = await loadRevision(ctx, env, slug, id);
  if (res) return res;
  const prev = await previousRevision(env.DB, meta, rev.id);
  const diff = foldDiff(lineDiff(prev ? prev.body : '', rev.body));
  return reply(ctx, revisionView(ctx, {
    page: meta, rev, prev, diff, rendered: renderMarkdown(rev.body),
    current: rev.id === meta.current_rev, editable: canEdit(ctx.who, meta), before: intOrNull(ctx.query.get('before')),
  }));
}

async function restoreAsk(ctx, env, { slug, rev: id }) {
  const { meta, rev, res } = await loadRevision(ctx, env, slug, id, { needEdit: true });
  if (res) return res;
  return reply(ctx, restoreView(ctx, { page: meta, rev, current: rev.id === meta.current_rev, baseRev: meta.current_rev }));
}

async function restore(ctx, env, { slug, rev: id }) {
  const { meta, form, res } = await changeGuard(ctx, env, slug);
  if (res) return res;
  if (botBlocked(ctx, env)) return notAllowed(ctx, meta, 'Test members cannot restore on this site just now (test saves are switched off).');
  const rev = await getRevision(env.DB, meta, id);
  if (!rev) return reply(ctx, messageView(ctx, 'Not found', 'There is no such version of this page.'), { status: 404 });
  if (rev.id === meta.current_rev) return redirect(pageUrl(ctx, meta, '?unchanged=1'), 303);
  const baseRev = intOrNull(form.get('base_rev'));
  const again = { href: `/${meta.slug}/rev/${rev.id}/restore`, label: 'Look again' };
  if (baseRev !== meta.current_rev) {
    return reply(ctx, messageView(ctx, 'The page changed', 'Someone saved this page after you opened the restore page. Nothing was restored.', again), { status: 409 });
  }
  const note = `Restored the version of ${fmtDateTime(rev.at)} (${rev.author_name})`.slice(0, MAX_NOTE);
  const saved = await saveRevision(env.DB, meta, { body: rev.body, who: ctx.who, note, baseRev });
  if (saved.conflict) {
    return reply(ctx, messageView(ctx, 'The page changed', 'Someone saved this page just now. Nothing was restored.', again), { status: 409 });
  }
  return redirect(pageUrl(ctx, meta, `?restored=${saved.id}`), 303);
}

async function changes(ctx, env) {
  if (!ctx.who) {
    return reply(ctx, messageView(ctx, 'Recent changes', 'Sign in to see recent changes.', { href: signInUrl(ctx), label: 'Sign in with Google', primary: true }), { status: 403 });
  }
  if (!isMember(ctx.who)) {
    return reply(ctx, messageView(ctx, 'Recent changes', 'Recent changes are for members (resident or above). Any member can add you.', { href: '/', label: 'All guides' }), { status: 403 });
  }
  const levels = readableLevels(ctx.who);
  const list = await recentChanges(env.DB, SPACE, levels);
  return reply(ctx, changesView(ctx, { list }));
}
