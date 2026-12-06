// guides: request handling. Kept free of `cloudflare:workers` so the tests run under plain Node; src/index.js wires it.
// Every route that can show page text checks the page's read level first (levels.js), and answers for locked pages
// or signed-in viewers are `private, no-store`.

import { canRead, isLocked } from './levels.js';
import { getCurrentText, getPageMeta, listCards } from './store.js';
import { hasSessionCookie, html, redirect } from './http.js';
import { renderInline, renderMarkdown } from './render.js';
import { homeView, lockedView, messageView, pageView } from './views.js';

const SPACE = 'guides';
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

// The Worker's route table. Static files (styles, icons, manifest, page script) are served from public/ before the
// Worker runs. test/levels.test.mjs fails if a route here has no entry in its own list.
export const ROUTES = [
  { name: 'home', method: 'GET', match: (p) => (p === '/' ? {} : null), handler: home },
  { name: 'page', method: 'GET', match: (p) => { const m = p.match(/^\/([^/]+)$/); return m && SLUG.test(m[1]) ? { slug: m[1] } : null; }, handler: page },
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
    idOrigin: env.ID_ORIGIN || 'https://id.anantf.com',
    who: null,
    setCookie: null,
  };
  let found = null;
  let params = null;
  for (const r of ROUTES) {
    params = r.match(url.pathname);
    if (params) { found = r; break; }
  }
  if (!found) return html(messageView(ctx, 'Not found', 'There is no page here.'), { status: 404 });
  if (request.method !== found.method) {
    return html(messageView(ctx, 'Not allowed', 'That request is not allowed here.'), { status: 405 });
  }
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

async function home(ctx, env) {
  const [intro, cards] = await Promise.all([
    getPageMeta(env.DB, SPACE, 'home').then((p) => (p && canRead(ctx.who, p) ? getCurrentText(env.DB, p) : null)),
    listCards(env.DB, SPACE),
  ]);
  const body = homeView(ctx, { intro, cards, renderInline, renderMarkdown, canRead: (p) => canRead(ctx.who, p) });
  return html(body, { private: !!ctx.who, cookies: [ctx.setCookie] });
}

async function page(ctx, env, { slug }) {
  if (slug === 'home') return redirect(`${ctx.origin}/`, 301);
  const meta = await getPageMeta(env.DB, SPACE, slug);
  if (!meta) return html(messageView(ctx, 'Not found', 'There is no page here.'), { status: 404, cookies: [ctx.setCookie] });
  const locked = isLocked(meta);
  if (!canRead(ctx.who, meta)) {
    return html(lockedView(ctx, { page: meta }), { status: 403, cookies: [ctx.setCookie] });
  }
  const rev = await getCurrentText(env.DB, meta);
  return html(pageView(ctx, { page: meta, rev, renderMarkdown }), { private: locked || !!ctx.who, cookies: [ctx.setCookie] });
}
