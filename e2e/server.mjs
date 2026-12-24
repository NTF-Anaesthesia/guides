// The guides Worker on this machine for the browser tests: src/app.js's handle() behind a small Node server, the D1
// stand-in with the real migrations (test/d1.mjs), a fake ntf-id (who is signed in comes from a test cookie) and
// public/ served as Cloudflare serves the assets (before the Worker, with public/_headers). The core (app-ui's router,
// app-wiki's screens and styles) loads from core.anawj.com, pinned, as on the live site. Made-up pages only.
// Test-only: never deployed.
//   node e2e/server.mjs [port]      (E2E_PORT, default 4392; PART_DELAY_MS: each part waits this long, default 80)
import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/app.js';
import { fakeD1 } from '../test/d1.mjs';
import { PEOPLE } from '../test/helpers.mjs';
import { fetchMoModule } from '../test/mo-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.E2E_PORT || 4392);
const DELAY = Number(process.env.PART_DELAY_MS ?? 80);
const TYPES = {
  js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png',
  webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8',
};
const COOKIE = '__Secure-ntf_sid';

// A long made-up guide (many sections, a contents list) and a short one, on top of the seeded pages.
const LONG = ['Made-up opening line.', ...Array.from({ length: 12 }, (_, i) =>
  `## Part ${i + 1}\n\n${Array.from({ length: 6 }, (_, j) => `Line ${j + 1} of part ${i + 1}: placeholder words about nothing in particular.`).join('\n\n')}`)].join('\n\n');
const SHORT = '## First\n\nOld first text.\n\n## Second\n\nOld second text.';

let env;
// The service worker's version as served (the update tests stand in for a deploy by changing it): null = the file's own.
let swVersion = null;
function seed() {
  swVersion = null;
  const DB = fakeD1();
  const raw = DB.raw;
  const set = (slug, body) => {
    const p = raw.prepare("SELECT id FROM pages WHERE space = 'guides' AND slug = ?").get(slug);
    const r = raw.prepare('INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 1, ?, ?, ?)')
      .run(p.id, body, 'Setup Person', Date.UTC(2026, 0, 2), 'First text');
    raw.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), p.id);
  };
  set('leave-and-call', LONG);
  set('ac', SHORT);
  set('junior', `## Members part\n\nMade-up members-only text ZQXLOCKEDTEXT.\n\n${LONG}`);
  set('home', 'Made-up welcome line.');
  env = {
    DB,
    fetchMoModule, // the handbook's made-up module, so no test asks mo.anantf.com
    // The sign-in site on another origin, as id.anantf.com is (its /signin and /signout below, by the Host asked for).
    ID_ORIGIN: `http://127.0.0.1:${PORT}`,
    BOT_WRITES: 'on',
    ID: {
      async sessionAndCookie(cookie) {
        const m = new RegExp(`${COOKIE}=tok-([a-z]+)`).exec(String(cookie || ''));
        return { who: m && PEOPLE[m[1]] ? { ...PEOPLE[m[1]] } : null, setCookie: null };
      },
    },
  };
}
seed();

// public/_headers, as Cloudflare applies it to assets: "/*" for every file, plus a block per exact path.
function assetHeaders(p) {
  const out = {};
  let block = null;
  for (const line of readFileSync(path.join(ROOT, 'public/_headers'), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { block = line.trim(); continue; }
    if (block === '/*' || block === p) {
      const i = line.indexOf(':');
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return out;
}

function asset(res, p) {
  if (p.includes('..') || p === '/' || p.endsWith('/')) return false;
  const f = path.join(ROOT, 'public', p);
  if (!existsSync(f) || !statSync(f).isFile() || p === '/_headers') return false;
  res.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', ...assetHeaders(p) });
  const file = readFileSync(f);
  res.end(p === '/sw.js' && swVersion ? file.toString('utf8').replace(/const VERSION = '[^']*';/, `const VERSION = '${swVersion}';`) : file);
  return true;
}

function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = (title, html) => `<!doctype html><meta charset="utf-8"><title>${title}</title>${html}`;
const back = (u) => {
  const r = u.searchParams.get('return') || '/';
  // Only back to this site (the real ntf-id holds the same rule).
  try { return new URL(r, `http://localhost:${PORT}`).origin === `http://localhost:${PORT}` ? r : '/'; } catch { return '/'; }
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const p = url.pathname;
    // The fake sign-in site's own addresses (http://127.0.0.1:<port>, ID_ORIGIN): into the cookie-setting steps on
    // this site's origin, as the real ntf-id sets the session cookie for the whole domain.
    if (/^127\.0\.0\.1(:|$)/.test(req.headers.host || '') && (p === '/signin' || p === '/signout')) {
      res.writeHead(303, { Location: `http://localhost:${PORT}/~id${p}${url.search}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (p === '/~reset') { seed(); res.writeHead(200); return res.end('ok'); }
    // A deploy, as the page's service worker sees it: sw.js now carries this version (tools/stamp-versions.mjs's form).
    if (p === '/~deploy') { swVersion = url.searchParams.get('v'); res.writeHead(200); return res.end('ok'); }
    // The fake sign-in site (ntf-id): pick a made-up member, or sign out; both go back to "return".
    if (p === '/~id/signin') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      const links = Object.keys(PEOPLE).map((k) => `<a id="as-${k}" href="/~id/in?as=${k}&amp;return=${encodeURIComponent(back(url))}">Sign in as ${k}</a>`).join('<br>');
      return res.end(page('Sign in', `<h1 id="signin-page">Sign in</h1>${links}`));
    }
    if (p === '/~id/in' || p === '/~id/signout') {
      const who = p === '/~id/in' ? url.searchParams.get('as') : null;
      const cookie = who ? `${COOKIE}=tok-${who}; Path=/; Secure; SameSite=Lax` : `${COOKIE}=; Path=/; Secure; Max-Age=0`;
      res.writeHead(303, { Location: back(url), 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
      return res.end();
    }
    // An edit by someone else (for the conflict test): POST /~edit/<slug> with the new body, as the consultant.
    if (p.startsWith('/~edit/') && req.method === 'POST') {
      const slug = p.slice(7);
      const text = (await body(req)).toString('utf8');
      const cookie = `${COOKIE}=tok-consultant`;
      const ed = await (await handle(new Request(`http://localhost:${PORT}/${slug}/edit`, { headers: { Cookie: cookie } }), env)).text();
      const base = /name="base_rev" value="(\d+)"/.exec(ed)?.[1] || '';
      const form = new URLSearchParams({ action: 'save', body: text, section: '', base_rev: base, note: 'other' });
      const r = await handle(new Request(`http://localhost:${PORT}/${slug}/edit`, {
        method: 'POST', body: form, headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin' },
      }), env);
      res.writeHead(200);
      return res.end(String(r.status));
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && asset(res, p)) return;
    const init = { method: req.method, headers: new Headers() };
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') init.headers.set(k, v);
    if (req.method !== 'GET' && req.method !== 'HEAD') init.body = await body(req);
    if (p === '/_part' || p.startsWith('/_part/')) await sleep(DELAY);
    const r = await handle(new Request(url.href, init), env);
    const headers = {};
    r.headers.forEach((v, k) => { if (k !== 'content-encoding' && k !== 'set-cookie') headers[k] = v; });
    const cookies = r.headers.getSetCookie?.() || [];
    if (cookies.length) headers['set-cookie'] = cookies;
    res.writeHead(r.status, headers);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (err) {
    console.error(err);
    res.writeHead(500);
    res.end('error');
  }
}).listen(PORT, () => console.log(`guides e2e server on http://localhost:${PORT}/`));
