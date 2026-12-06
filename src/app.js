// guides: request handling. Kept free of `cloudflare:workers` so the tests run under plain Node; src/index.js wires it.
// Every route that can show page text checks the page's read level first (levels.js), and answers for locked pages
// or signed-in viewers are `private, no-store`.

import { canEdit, canRead, canSeeHistory, isLocked, readableLevels } from './levels.js';
import {
  getCurrentText, getPageMeta, getRevision, listCards, listRevisions, previousRevision, recentChanges, saveRevision,
} from './store.js';
import { hasSessionCookie, html, redirect } from './http.js';
import { renderInline, renderMarkdown } from './render.js';
import { getSection, matchSection, replaceSection } from './sections.js';
import { foldDiff, lineDiff } from './diff.js';
import {
  changesView, conflictView, editView, fmtDateTime, historyView, homeView, lockedView, messageView, pageView,
  restoreView, revisionView,
} from './views.js';

const SPACE = 'guides';
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const RESERVED = new Set(['changes']);
export const MAX_BODY_BYTES = 92160; // 90 KB, as the revisions table's CHECK
const MAX_FORM_BYTES = 600_000; // 90 KB of text, URL-encoded, fits well inside this
const MAX_NOTE = 200;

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

// Who is asking, from ntf-id over the service binding. No cookie: signed out without a call.
async function identify(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  if (!hasSessionCookie(cookie)) return { who: null, setCookie: null };
  const r = await env.ID.sessionAndCookie(cookie);
  return { who: (r && r.who) || null, setCookie: (r && r.setCookie) || null };
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const ctx = {
    url: url.href,
    origin: url.origin,
    query: url.searchParams,
    idOrigin: env.ID_ORIGIN || 'https://id.anantf.com',
    request,
    who: null,
    setCookie: null,
  };
  let found = null;
  let params = null;
  let pathKnown = false;
  for (const r of ROUTES) {
    const p = r.match(url.pathname);
    if (!p) continue;
    pathKnown = true;
    if (r.method === request.method) { found = r; params = p; break; }
  }
  if (!pathKnown) return html(messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 });
  if (!found) return html(messageView(ctx, 'Not allowed', 'That request is not allowed here.'), { status: 405 });
  try {
    ({ who: ctx.who, setCookie: ctx.setCookie } = await identify(request, env));
  } catch (e) {
    console.error('guides: session check failed', e && e.message);
    return html(messageView(ctx, 'Try again', 'The sign-in check did not answer. Please try again in a minute.'), { status: 503 });
  }
  try {
    return await found.handler(ctx, env, params);
  } catch (e) {
    console.error('guides: error', e && e.message);
    return html(messageView(ctx, 'Error', 'Something went wrong. Please try again.'), { status: 500, cookies: [ctx.setCookie] });
  }
}

const reply = (ctx, body, opts = {}) => html(body, { cookies: [ctx.setCookie], ...opts });

async function home(ctx, env) {
  const [intro, cards] = await Promise.all([
    getPageMeta(env.DB, SPACE, 'home').then((p) => (p && canRead(ctx.who, p) ? getCurrentText(env.DB, p) : null)),
    listCards(env.DB, SPACE),
  ]);
  const body = homeView(ctx, { intro, cards, renderInline, renderMarkdown, canRead: (p) => canRead(ctx.who, p) });
  return reply(ctx, body, { private: !!ctx.who });
}

// The page row if this viewer may read it, else the answer to send instead (404, or the padlock page).
async function readablePage(ctx, env, slug) {
  const meta = await getPageMeta(env.DB, SPACE, slug);
  if (!meta) return { res: reply(ctx, messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 }) };
  if (!canRead(ctx.who, meta)) return { res: reply(ctx, lockedView(ctx, { page: meta }), { status: 403 }) };
  return { meta };
}

function notAllowed(ctx, meta, text) {
  return reply(ctx, messageView(ctx, 'Not allowed', text, { href: `/${meta.slug}`, label: meta.title }), { status: 403 });
}

async function page(ctx, env, { slug }) {
  if (slug === 'home') return redirect(`${ctx.origin}/`, 301);
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return res;
  const rev = await getCurrentText(env.DB, meta);
  const body = pageView(ctx, {
    page: meta, rev, renderMarkdown,
    editable: canEdit(ctx.who, meta), history: canSeeHistory(ctx.who, meta),
    saved: ctx.query.has('saved'), restored: ctx.query.has('restored'), unchanged: ctx.query.has('unchanged'),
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
  return reply(ctx, editView(ctx, { page: meta, text, section, baseRev: rev ? rev.id : null, note: '' }));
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

// Checks shared by every changing request on a page: read level, edit level, same origin, a readable form.
async function changeGuard(ctx, env, slug) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return { res };
  if (!canEdit(ctx.who, meta)) return { res: notAllowed(ctx, meta, editRefusal(ctx, meta)) };
  if (!sameOrigin(ctx)) return { res: notAllowed(ctx, meta, 'That request did not come from this site.') };
  const { form, tooBig, bad } = await readForm(ctx);
  if (tooBig) return { res: reply(ctx, messageView(ctx, 'Too long', 'That is more than a page can hold (90 KB).'), { status: 413 }) };
  if (bad) return { res: reply(ctx, messageView(ctx, 'Not allowed', 'That request was not a form from this site.'), { status: 400 }) };
  return { meta, form };
}

async function save(ctx, env, { slug }) {
  const { meta, form, res } = await changeGuard(ctx, env, slug);
  if (res) return res;
  const text = String(form.get('body') ?? '').replace(/\r\n?/g, '\n');
  const note = oneLine(form.get('note'));
  const section = parseSection(form.get('section'));
  const baseRev = intOrNull(form.get('base_rev'));
  if (Number.isNaN(section)) return reply(ctx, messageView(ctx, 'Not found', 'There is no such section.'), { status: 400 });
  const form0 = { page: meta, text, section, baseRev, note };

  if (form.get('action') === 'preview') {
    return reply(ctx, editView(ctx, { ...form0, preview: renderMarkdown(text) }));
  }
  const rev = await getCurrentText(env.DB, meta);
  const currentId = rev ? rev.id : null;
  if (currentId !== baseRev) return conflict(ctx, env, meta, { text, section, baseRev, note, rev });
  const current = rev ? rev.body : '';
  const next = section === null ? text : replaceSection(current, section, text);
  if (next === null) return conflict(ctx, env, meta, { text, section, baseRev, note, rev });
  if (bytes(next) > MAX_BODY_BYTES) {
    return reply(ctx, editView(ctx, { ...form0, error: `The page would be ${Math.ceil(bytes(next) / 1024)} KB; a page holds at most 90 KB. Split it or shorten it.` }), { status: 413 });
  }
  if (next === current) return redirect(`${ctx.origin}/${meta.slug}?unchanged=1`, 303);
  const saved = await saveRevision(env.DB, meta, { body: next, who: ctx.who, note, baseRev });
  if (saved.conflict) return conflict(ctx, env, meta, { text, section, baseRev, note, rev: await getCurrentText(env.DB, await getPageMeta(env.DB, SPACE, slug)) });
  return redirect(`${ctx.origin}/${meta.slug}?saved=${saved.id}`, 303);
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
    const m = base ? matchSection(base.body, section, newer) : null;
    view = m === null
      ? { text: newer, section: null, newerText: null, yours: text } // the section moved or went: edit the whole page
      : { text, section: m, newerText: getSection(newer, m).text, yours: null };
  }
  return reply(ctx, conflictView(ctx, {
    page: meta, ...view, note, baseRev: rev ? rev.id : null,
    by: rev ? rev.author_name : '', at: rev ? rev.at : null,
  }), { status: 409 });
}

async function history(ctx, env, { slug }) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return res;
  if (!canSeeHistory(ctx.who, meta)) return notAllowed(ctx, meta, 'Sign in to see the history.');
  const list = await listRevisions(env.DB, meta);
  return reply(ctx, historyView(ctx, { page: meta, list, editable: canEdit(ctx.who, meta) }));
}

async function loadRevision(ctx, env, slug, id, { needEdit = false } = {}) {
  const { meta, res } = await readablePage(ctx, env, slug);
  if (res) return { res };
  if (!canSeeHistory(ctx.who, meta)) return { res: notAllowed(ctx, meta, 'Sign in to see the history.') };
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
    current: rev.id === meta.current_rev, editable: canEdit(ctx.who, meta),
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
  const rev = await getRevision(env.DB, meta, id);
  if (!rev) return reply(ctx, messageView(ctx, 'Not found', 'There is no such version of this page.'), { status: 404 });
  if (rev.id === meta.current_rev) return redirect(`${ctx.origin}/${meta.slug}?unchanged=1`, 303);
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
  return redirect(`${ctx.origin}/${meta.slug}?restored=${saved.id}`, 303);
}

async function changes(ctx, env) {
  if (!ctx.who) {
    return reply(ctx, messageView(ctx, 'Recent changes', 'Sign in to see recent changes.', { href: '/', label: 'All guides' }), { status: 403 });
  }
  const levels = readableLevels(ctx.who);
  const list = await recentChanges(env.DB, SPACE, levels);
  return reply(ctx, changesView(ctx, { list }));
}
