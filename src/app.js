// guides: request handling. Kept free of `cloudflare:workers` so the tests run under plain Node; src/index.js wires it.
// Sign-in first: nobody signed out gets anything the Worker draws except the one sign-in view, the same for every
// address (so nothing says which pages exist). Past that gate, every route that can show page text checks the page's
// read level (levels.js). Every answer is `private, no-store`.

import { createWiki, intOrNull, parseSection, renderInline, MAX_BODY_BYTES } from 'app-wiki';
import { canEdit, canEditMo, canRead, canSeeHistory, isMember, readableLevels } from './levels.js';
import { gzipped, hasSessionCookie, html, redirect } from './http.js';
import { MAX_MO_TOPIC_TEXT, moFieldProblems, moLengthError, moNewText, moTopicProblems, validMoAddress, validMoTopicAddress } from './mo-edits.js';
import { loadMoTopic } from './mo-topic.js';
import { partHeaders } from 'app-wiki';
import {
  changesView, conflictView, editMoTopicView, editMoView, editView, historyView, homeView, lockedView, messageView, moQueueView, pageView,
  renderGuideMarkdown, restoreView, revisionView, settingsView, signInView,
} from './views.js';

export { MAX_BODY_BYTES };
// The wiki itself (pages, revisions, section merges, history, diffs, restore, Recent changes, Markdown) is app-wiki's;
// guides supplies who may do what (levels.js) and draws the answers.
const wikiOptions = { space: 'guides', canRead, canEdit, canSeeHistory, canSeeChanges: isMember, readableLevels };
const wiki = createWiki(wikiOptions);

// app-wiki 0.3.1 selects only its standard page columns. Supply the Guides edit tag to its synchronous policy hook.
async function wikiForPage(db, slug) {
  const row = await db.prepare('SELECT edit_tag FROM pages WHERE space = ? AND slug = ?').bind(wikiOptions.space, slug).first();
  if (!row?.edit_tag) return wiki;
  return createWiki({
    ...wikiOptions,
    canEdit: (who, page) => canEdit(who, { ...page, edit_tag: row.edit_tag }),
  });
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const RESERVED = new Set(['changes', 'settings', 'edit-mo']);
const MAX_FORM_BYTES = 300_000; // 90 KB of text, fully percent-encoded (270 KB), plus the other fields
const MAX_MO_FORM_BYTES = 1_200_000; // a topic's old and new text, 64000 characters each, at up to 9 bytes a character
const ID_TIMEOUT_MS = 5000; // ntf-id answers in milliseconds; past this, treat the check as failed
// Old addresses: a retired page's (baby-mo, still in the database with its history) and a renamed page's (new-mo and
// junior, now start and work; migration 0009). Every address of theirs sends a signed-in member straight to the page
// there now (anyone who is not a member goes home), before any database read. A slug listed here has no card and no line
// in Recent changes.
const RETIRED = new Map([['baby-mo', 'start'], ['new-mo', 'start'], ['junior', 'work']]);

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
  { name: 'settings', method: 'GET', match: (p) => (p === '/settings' ? {} : null), handler: settings },
  { name: 'editMo', method: 'GET', match: (p) => (p === '/edit-mo' ? {} : null), handler: editMo },
  { name: 'submitMo', method: 'POST', match: (p) => (p === '/edit-mo' ? {} : null), handler: submitMo },
  { name: 'moQueue', method: 'GET', match: (p) => (p === '/edit-mo/queue' ? {} : null), handler: moQueue },
  { name: 'reviewMo', method: 'POST', match: (p) => (p === '/edit-mo/queue' ? {} : null), handler: reviewMo },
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

// Page parts: the shell in the browser (public/app.js, app-ui's router with app-wiki's screens) asks for the next
// screen at /_part<address>, never at the address itself, so a cold load (a shared link, a reload) always gets a whole
// page. A part is answered by the same route, levels and headers as the page, with only the screen's HTML (README
// "Screens" in app-wiki): its title in Wiki-Title; after a save or restore an empty answer whose Wiki-Go says where
// to land (in place of the 303); and 401 with no body where a signed-out reader would be asked to sign in, so the
// shell loads the address itself, whose page (padlock, sign-in button) the server draws whole.
export const PART = '/_part';

async function answer(request, env) {
  const url = new URL(request.url);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const part = url.pathname === PART || url.pathname.startsWith(`${PART}/`);
  if (part) url.pathname = url.pathname.slice(PART.length) || '/';
  const ctx = {
    part,
    url: url.href,
    origin: url.origin,
    query: url.searchParams,
    idOrigin: env.ID_ORIGIN || 'https://id.anantf.com',
    request,
    who: null,
    setCookie: null,
    moEdit: url.pathname.startsWith('/edit-mo'),
  };
  // The gate comes before the route table: signed out, a real page, a made-up address and a wrong method look alike.
  try {
    ({ who: ctx.who, setCookie: ctx.setCookie } = await identify(request, env));
  } catch (e) {
    console.error('guides: session check failed', e && e.message);
    return idDownView(ctx);
  }
  if (!ctx.who) return signedOut(ctx);
  if (ctx.moEdit && !canEditMo(ctx.who)) return moError(ctx, 'MO editor access is required.', 403);
  let found = null;
  let params = null;
  let pathKnown = false;
  for (const r of ROUTES) {
    const p = r.match(url.pathname);
    if (!p) continue;
    pathKnown = true;
    if (r.method === method) { found = r; params = p; ctx.route = r.name; break; }
  }
  if (!pathKnown) return reply(ctx, messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 });
  if (!found) {
    const res = reply(ctx, messageView(ctx, 'Not allowed', 'That request is not allowed here.'), { status: 405 });
    res.headers.set('Allow', allowed(url.pathname));
    return res;
  }
  if (params.slug && RETIRED.has(params.slug)) return retired(ctx, RETIRED.get(params.slug));
  try {
    if (params.slug) ctx.wiki = await wikiForPage(env.DB, params.slug);
    return await found.handler(ctx, env, params);
  } catch (e) {
    console.error('guides: error', e && e.message);
    return reply(ctx, messageView(ctx, 'Error', `Something went wrong. Please try again.${keptNote(ctx)}`, editLink(ctx)), { status: 500 });
  }
}

// Everything the Worker answers to someone signed out. A part is an empty 401: the shell then loads the address itself,
// and gets the sign-in view, which brings him back to that address.
function signedOut(ctx) {
  const cookies = [ctx.setCookie];
  if (ctx.part) return html('', { status: 401, cookies });
  const read = ctx.request.method === 'GET' || ctx.request.method === 'HEAD';
  return reply(ctx, signInView(ctx, { kept: keptNote(ctx).trim() }), { status: read && !ctx.moEdit ? 200 : 403 });
}

// A retired or renamed page's address. For a part, a 401 naming where to go makes app-wiki's screens load that address whole.
function retired(ctx, successor) {
  const to = `${ctx.origin}${isMember(ctx.who) ? `/${successor}` : '/'}`;
  const res = ctx.part ? html('', { status: 401 }) : redirect(to, ctx.request.method === 'POST' ? 303 : 302);
  if (ctx.part) res.headers.set('Wiki-Sign-In', to);
  if (ctx.setCookie) res.headers.append('Set-Cookie', ctx.setCookie);
  return res;
}

function reply(ctx, body, opts = {}) {
  const res = html(body, { cookies: [ctx.setCookie], ...opts });
  if (ctx.moEdit) res.headers.set('Referrer-Policy', 'no-referrer');
  if (ctx.part) for (const [k, v] of Object.entries(partHeaders({ title: ctx.view?.title || '' }))) res.headers.set(k, v);
  return res;
}

// After a save or a restore: a 303 to the page, or for a part an empty answer whose Wiki-Go is that address.
function landAt(ctx, location) {
  if (!ctx.part) return redirect(location, 303);
  const res = html('', { cookies: [ctx.setCookie] });
  const u = new URL(location);
  res.headers.set('Wiki-Go', u.pathname + u.search + u.hash);
  return res;
}

function idDownView(ctx) {
  ctx.idFailed = true; // he may well be signed in: no sign-in button
  return reply(ctx, messageView(ctx, 'Try again', `The sign-in check did not answer. Please try again in a minute.${keptNote(ctx)}`, editLink(ctx)), { status: 503 });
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

// Back to the edit page of a failed Save (the form's own address, which carries the section).
function editLink(ctx) {
  if (ctx.request.method !== 'POST') return null;
  const m = new URL(ctx.url).pathname.match(/^\/([a-z0-9][a-z0-9-]{0,63})\/edit$/);
  if (!m) return null;
  const s = parseSection(ctx.query.get('section'));
  return { href: `/${m[1]}/edit${s === null || Number.isNaN(s) ? '' : `?section=${s}`}`, label: 'Back to the editor' };
}

// The notice after a save or restore (the page script clears the saved draft when it sees data-slug on it).
const noticeOf = (ctx) => ({
  saved: ctx.query.has('saved'), restored: ctx.query.has('restored'), unchanged: ctx.query.has('unchanged'),
});

// Where a page is shown: the home intro is the page `home`, shown at /.
const pageUrl = (ctx, meta, query = '') => `${ctx.origin}/${meta.slug === 'home' ? '' : meta.slug}${query}`;


const W = (ctx, env) => ({ db: env.DB, who: ctx.who, botWrites: env.BOT_WRITES });

async function home(ctx, env) {
  const { intro, cards } = await wiki.home(W(ctx, env));
  const body = homeView(ctx, {
    intro, cards: cards.filter((p) => !RETIRED.has(p.slug)), renderInline, renderMarkdown: renderGuideMarkdown, canRead: (p) => p.readable, ...noticeOf(ctx),
  });
  return reply(ctx, body);
}

// Draws the answer for notFound / locked / refused results.
function refusal(ctx, r) {
  if (r.kind === 'notFound' && r.what === 'page') return reply(ctx, messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 });
  if (r.kind === 'locked') return reply(ctx, lockedView(ctx, { page: r.page, kept: keptNote(ctx).trim() }), { status: 403 });
  if (r.kind === 'refused' && r.need === 'edit') return notAllowed(ctx, r.page, 'You do not have permission to edit this guide.');
  if (r.kind === 'refused' && r.need === 'history') return notAllowed(ctx, r.page, HISTORY_REFUSAL);
  if (r.kind === 'notFound' && r.what === 'revision') return reply(ctx, messageView(ctx, 'Not found', 'There is no such version of this page.', { href: `/${r.page.slug}/history`, label: 'History' }), { status: 404 });
  return null;
}

function notAllowed(ctx, meta, text) {
  const link = { href: `/${meta.slug}`, label: meta.title };
  return reply(ctx, messageView(ctx, 'Not allowed', `${text}${keptNote(ctx)}`, link), { status: 403 });
}

async function page(ctx, env, { slug }) {
  if (slug === 'home') return ctx.part ? home(ctx, env) : redirect(`${ctx.origin}/`, 301);
  const r = await ctx.wiki.page(W(ctx, env), slug);
  if (r.kind !== 'ok') return refusal(ctx, r);
  const body = pageView(ctx, { page: r.page, rev: r.rev, editable: r.editable, history: r.history, ...noticeOf(ctx) });
  return reply(ctx, body);
}

async function edit(ctx, env, { slug }) {
  const r = await ctx.wiki.editor(W(ctx, env), slug, ctx.query.get('section'));
  if (r.kind === 'notFound' && r.what === 'section') {
    return r.gone
      ? reply(ctx, messageView(ctx, 'Not found', 'That section is no longer on the page.', { href: `/${r.page.slug}`, label: r.page.title }), { status: 404 })
      : reply(ctx, messageView(ctx, 'Not found', 'There is no such section.'), { status: 404 });
  }
  if (r.kind !== 'ok') return refusal(ctx, r);
  return reply(ctx, editView(ctx, { page: r.page, text: r.text, section: r.section, baseRev: r.baseRev, note: '', anchor: r.anchor }));
}

const HISTORY_REFUSAL = 'The history is for members (MOPEX or above). Any member can add you.';

function sameOrigin(ctx) {
  const site = ctx.request.headers.get('Sec-Fetch-Site');
  const origin = ctx.request.headers.get('Origin');
  // A native POST with Referrer-Policy: no-referrer can carry an opaque Origin.
  if (origin && origin !== 'null' && origin !== ctx.origin) return false;
  return site ? site === 'same-origin' : origin === ctx.origin;
}

async function readForm(ctx, max = MAX_FORM_BYTES) {
  const len = Number(ctx.request.headers.get('Content-Length') || 0);
  if (len > max) return { tooBig: true };
  const type = ctx.request.headers.get('Content-Type') || '';
  if (!/^application\/x-www-form-urlencoded/i.test(type)) return { bad: true };
  try {
    const raw = await ctx.request.text();
    if (raw.length > max) return { tooBig: true };
    return { form: new URLSearchParams(raw), size: raw.length };
  } catch {
    return { bad: true };
  }
}

function moError(ctx, text, status = 400) {
  return reply(ctx, messageView(ctx, status === 403 ? 'Not allowed' : 'MO edits', text), { status });
}

async function moForm(ctx, max) {
  if (!sameOrigin(ctx)) return { res: moError(ctx, 'That request did not come from this site.', 403) };
  const { form, size, tooBig } = await readForm(ctx, max);
  if (!form) return { res: moError(ctx, tooBig ? 'That form is too long.' : 'Send a form from this site.', tooBig ? 413 : 400) };
  return { form, size };
}

function editMo(ctx, env) {
  const mode = ctx.query.get('mode') || 'field';
  if (mode === 'topic') return editMoTopic(ctx, env);
  if (mode !== 'field') return moError(ctx, UNKNOWN_MODE);
  const fields = { page: ctx.query.get('page'), src: ctx.query.get('src'), oldText: ctx.query.get('quote') };
  if (!validMoAddress(fields)) return moError(ctx, 'Open an edit link from the handbook with a topic, field and quote.');
  return reply(ctx, editMoView(ctx, fields));
}

const UNKNOWN_MODE = 'Open an edit link from the handbook: this kind of edit is not known here.';
const TOPIC_ERR = {
  missing: 'The handbook has no such topic. It may have been renamed or removed.',
  unavailable: 'The handbook could not be read just now. Please try again in a minute.',
};

// The live topic, or { error, status } in words. env.fetchMoModule: the tests' offline stand-in for the handbook.
async function liveTopic(env, src) {
  try {
    return { topic: await loadMoTopic(src, env.fetchMoModule) };
  } catch (e) {
    if (!TOPIC_ERR[e?.code]) throw e;
    if (e.code === 'unavailable') console.error('guides:', e.message);
    return { error: TOPIC_ERR[e.code], status: e.code === 'missing' ? 404 : 503 };
  }
}

async function editMoTopic(ctx, env) {
  const fields = { page: ctx.query.get('page'), src: ctx.query.get('src'), oldText: '' };
  if (!validMoTopicAddress(fields)) return moError(ctx, 'Open an edit link from the handbook with a topic.');
  const { topic, error, status } = await liveTopic(env, fields.src);
  if (error) return moError(ctx, error, status);
  if (topic.markdown.length > MAX_MO_TOPIC_TEXT) return moError(ctx, 'This topic is too long to edit here.');
  return reply(ctx, editMoTopicView(ctx, { ...fields, oldText: topic.markdown }));
}

// A whole topic. Whatever is wrong with the text, the form comes back with the member's text still in it. Preview draws the
// text with its problems above it; Submit saves nothing until there are none.
async function submitMoTopic(ctx, env, form) {
  const lines = (name) => form.get(name)?.replace(/\r\n?/g, '\n');
  const fields = { page: form.get('page'), src: form.get('src'), oldText: lines('old_text'), newText: moNewText(form.get('new_text')), note: lines('note') || '' };
  if (!validMoTopicAddress(fields) || fields.newText == null) return moError(ctx, 'The topic or its text is invalid.');
  const again = (error, status = 400) => reply(ctx, editMoTopicView(ctx, { ...fields, problems: [error].flat() }), { status });
  const lengthError = moLengthError(fields, MAX_MO_TOPIC_TEXT);
  if (lengthError) return again(lengthError);
  const { topic, error, status } = await liveTopic(env, fields.src);
  if (error) return again(error, status);
  // A locked block's id holds its place and a hash of its content, so this also catches a quiz that was changed or swapped
  // upstream. Text made from an older topic cannot be read against this one.
  if (topic.markdown !== fields.oldText) {
    return again('The handbook changed this topic after you opened it, so nothing was saved. Open the topic again and copy your changes over.', 409);
  }
  const problems = moTopicProblems(fields, topic);
  if (form.get('action') === 'preview') return reply(ctx, editMoTopicView(ctx, { ...fields, problems, preview: true }));
  if (problems.length) return again(problems);
  return saveMo(ctx, env, { ...fields, mode: 'topic' });
}

async function submitMo(ctx, env) {
  const { form, size, res } = await moForm(ctx, MAX_MO_FORM_BYTES);
  if (res) return res;
  const mode = form.get('mode') || 'field';
  if (mode === 'topic') return submitMoTopic(ctx, env, form);
  if (mode !== 'field') return moError(ctx, UNKNOWN_MODE);
  if (size > MAX_FORM_BYTES) return moError(ctx, 'That form is too long.', 413);
  let oldText = form.get('old_text');
  if (form.has('quote')) {
    try { oldText = JSON.parse(form.get('quote')); } catch { return moError(ctx, 'The old text is invalid.'); }
  }
  const fields = {
    page: form.get('page'), src: form.get('src'), oldText,
    newText: moNewText(form.get('new_text')), note: form.get('note')?.replace(/\r\n?/g, '\n') || '',
  };
  if (typeof oldText !== 'string' || !validMoAddress(fields) || fields.newText == null) {
    return moError(ctx, 'The topic, field or text is invalid.');
  }
  const again = (problems) => reply(ctx, editMoView(ctx, { ...fields, problems }), { status: 400 });
  const lengthError = moLengthError(fields);
  if (lengthError) return again([lengthError]);
  const problems = moFieldProblems(fields);
  if (form.get('action') === 'preview') return reply(ctx, editMoView(ctx, { ...fields, problems, preview: true }));
  if (problems.length) return again(problems);
  return saveMo(ctx, env, { ...fields, mode: 'field' });
}

async function saveMo(ctx, env, { mode, page, src, oldText, newText, note }) {
  if (botBlocked(ctx, env)) return moError(ctx, 'Test member writes are switched off.', 403);
  const { id, email, admin } = ctx.who;
  if (!Number.isSafeInteger(id) || !email) return moError(ctx, 'A member account is required.', 403);
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO mo_edits (mode, page, src, old_text, new_text, note, status, by_member, by_email, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(mode, page, src, oldText, newText, note || null, admin ? 'approved' : 'waiting', id, email, now, now).run();
  return landAt(ctx, new URL('/edit-mo/queue', ctx.origin));
}

async function moQueue(ctx, env) {
  const { results } = await env.DB.prepare(
    'SELECT id, mode, page, src, old_text, new_text, note, status, by_member, by_email, updated FROM mo_edits ORDER BY id DESC LIMIT 50',
  ).all();
  return reply(ctx, moQueueView(ctx, results));
}

async function reviewMo(ctx, env) {
  if (!ctx.who.admin || botBlocked(ctx, env)) return moError(ctx, 'An admin account is required to review edits.', 403);
  const { form, res } = await moForm(ctx);
  if (res) return res;
  const id = intOrNull(form.get('id'));
  const action = form.get('action');
  if (!id || !['approve', 'decline'].includes(action)) return moError(ctx, 'Choose an edit and a review action.');
  const { meta } = await env.DB.prepare("UPDATE mo_edits SET status = ?, updated = ? WHERE id = ? AND status = 'waiting'")
    .bind(action === 'approve' ? 'approved' : 'declined', Date.now(), id).run();
  if (!meta.changes) return moError(ctx, 'That edit is no longer waiting for review.', 409);
  return landAt(ctx, new URL('/edit-mo/queue', ctx.origin));
}

const hashOf = (id) => (id ? `#${id}` : '');

async function changeGuard(ctx, env, slug) {
  const o = await ctx.wiki.open(W(ctx, env), slug, 'edit');
  if (o.kind !== 'ok') return { res: refusal(ctx, o) };
  const meta = o.page;
  if (!sameOrigin(ctx)) return { res: notAllowed(ctx, meta, 'That request did not come from this site.') };
  const { form, tooBig, bad } = await readForm(ctx);
  if (tooBig) return { res: reply(ctx, messageView(ctx, 'Too long', `That is more than a page can hold (90 KB).${keptNote(ctx)}`, editLink(ctx)), { status: 413 }) };
  if (bad) return { res: reply(ctx, messageView(ctx, 'Not allowed', 'That request was not a form from this site.'), { status: 400 }) };
  return { meta, form };
}

const tooLong = (n) => `The page would be ${Math.ceil(n / 1024)} KB; a page holds at most 90 KB. Split it or shorten it.`;
const ERR = {
  empty: 'The box is empty, so nothing was saved. To bring back an older version, use History.',
  swallow: 'Saving this would swallow the headings after this section, ' +
    'usually because a ``` code block is not closed. Close it (or remove the ```), then save again.',
};

async function save(ctx, env, { slug }) {
  const { meta, form, res } = await changeGuard(ctx, env, slug);
  if (res) return res;
  const r = await ctx.wiki.save(W(ctx, env), meta, {
    body: form.has('body') ? form.get('body') : undefined, note: form.get('note'), section: form.get('section'),
    baseRev: form.get('base_rev'), anchor: form.get('anchor'), action: form.get('action'),
  });
  switch (r.kind) {
    case 'invalid':
      if (r.reason === 'section') return reply(ctx, messageView(ctx, 'Not found', 'There is no such section.'), { status: 400 });
      if (r.reason === 'noBody') return reply(ctx, messageView(ctx, 'Not allowed', 'That request was not a form from this site.'), { status: 400 });
      if (r.reason === 'tooLong') return reply(ctx, editView(ctx, { ...r.form, error: tooLong(r.bytes) }), { status: 413 });
      return reply(ctx, editView(ctx, { ...r.form, error: ERR[r.reason] }), { status: 400 });
    case 'preview': return reply(ctx, editView(ctx, { ...r.form, preview: renderGuideMarkdown(r.form.text) }));
    case 'botBlocked': return notAllowed(ctx, meta, 'Test members cannot save on this site just now (test saves are switched off).');
    case 'unchanged': return landAt(ctx, pageUrl(ctx, meta, `?unchanged=1${hashOf(r.land)}`));
    case 'saved': return landAt(ctx, pageUrl(ctx, meta, `?saved=${r.id}${hashOf(r.land)}`));
    case 'conflict': return reply(ctx, conflictView(ctx, r), { status: 409 });
    default: return refusal(ctx, r);
  }
}

async function history(ctx, env, { slug }) {
  const r = await wiki.history(W(ctx, env), slug, ctx.query.get('before'));
  if (r.kind === 'notFound' && r.what === 'historyPage') return reply(ctx, messageView(ctx, 'Not found', 'There is no such page of the history.', { href: `/${r.page.slug}/history`, label: 'History' }), { status: 404 });
  if (r.kind !== 'ok') return refusal(ctx, r);
  return reply(ctx, historyView(ctx, r));
}

async function revision(ctx, env, { slug, rev: id }) {
  const r = await ctx.wiki.revision(W(ctx, env), slug, id, ctx.query.get('before'));
  if (r.kind !== 'ok') return refusal(ctx, r);
  return reply(ctx, revisionView(ctx, { ...r, rendered: renderGuideMarkdown(r.rev.body) }));
}

async function restoreAsk(ctx, env, { slug, rev: id }) {
  const r = await ctx.wiki.restoreInfo(W(ctx, env), slug, id);
  if (r.kind !== 'ok') return refusal(ctx, r);
  return reply(ctx, restoreView(ctx, r));
}

async function restore(ctx, env, { slug, rev: id }) {
  const { meta, form, res } = await changeGuard(ctx, env, slug);
  if (res) return res;
  const r = await ctx.wiki.restore(W(ctx, env), meta, id, form.get('base_rev'));
  const again = { href: `/${meta.slug}/rev/${id}/restore`, label: 'Look again' };
  switch (r.kind) {
    case 'botBlocked': return notAllowed(ctx, meta, 'Test members cannot restore on this site just now (test saves are switched off).');
    case 'notFound': return reply(ctx, messageView(ctx, 'Not found', 'There is no such version of this page.'), { status: 404 });
    case 'unchanged': return landAt(ctx, pageUrl(ctx, meta, '?unchanged=1'));
    case 'changed': return reply(ctx, messageView(ctx, 'The page changed', r.race ? 'Someone saved this page just now. Nothing was restored.' : 'Someone saved this page after you opened the restore page. Nothing was restored.', again), { status: 409 });
    case 'restored': return landAt(ctx, pageUrl(ctx, meta, `?restored=${r.id}`));
    default: return refusal(ctx, r);
  }
}

async function changes(ctx, env) {
  const r = await wiki.changes(W(ctx, env));
  if (r.kind === 'refused') {
    return reply(ctx, messageView(ctx, 'Recent changes', 'Recent changes are for members (MOPEX or above). Any member can add you.', { href: '/', label: 'All guides' }), { status: 403 });
  }
  return reply(ctx, changesView(ctx, { list: r.list.filter((x) => !RETIRED.has(x.slug)) }));
}

// Settings: app core's settings screen (Install this app, the version, Check for updates), filled in by the shell
// (public/app.js). The server draws only its frame, the same for every member; it holds nothing about any page.
async function settings(ctx) {
  return reply(ctx, settingsView(ctx));
}
