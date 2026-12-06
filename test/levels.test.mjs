// The level matrix: 5 identities x every route in the Worker's route table. A marker from each page must never reach
// a viewer below that page's read level, and locked answers must be no-store and noindex.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { handle, ROUTES } from '../src/app.js';
import { canEdit, canRead, LEVEL_RANK } from '../src/levels.js';
import { IDENTITIES, PEOPLE, PRIVATE, PUBLIC, pagesOf, plantMarkers, req, revisionsOf, testEnv } from './helpers.mjs';

// Paths to request for each route in src/app.js ROUTES. A new route without an entry here fails the first test.
// Revision paths include one that asks a page for another page's revision (it must not be found).
function samplePaths(env) {
  const slugs = pagesOf(env).map((p) => p.slug);
  const revs = revisionsOf(env);
  const revPaths = (suffix) => [
    ...slugs.flatMap((s) => (revs[s] || []).map((id) => `/${s}/rev/${id}${suffix}`)),
    `/leave-and-call/rev/${(revs.ac || [1]).at(-1)}${suffix}`,
    `/no-such-page/rev/1${suffix}`,
  ];
  return {
    home: ['/'],
    changes: ['/changes'],
    page: [...slugs.map((s) => `/${s}`), '/no-such-page'],
    edit: [...slugs.map((s) => `/${s}/edit`), ...slugs.map((s) => `/${s}/edit?section=1`), '/no-such-page/edit'],
    save: [...slugs.map((s) => `/${s}/edit`)],
    history: [...slugs.map((s) => `/${s}/history`), '/no-such-page/history'],
    revision: revPaths(''),
    restoreAsk: revPaths('/restore'),
    restore: revPaths('/restore'),
  };
}

// The form sent with every POST in the matrix: a preview, so the matrix changes nothing in the database.
const MATRIX_FORM = { action: 'preview', body: 'Hello', section: '', base_rev: '1' };

const METHODS = ['GET', 'POST', 'PUT', 'DELETE'];

test('every route in the route table is in the matrix', () => {
  const env = testEnv();
  const names = ROUTES.map((r) => r.name).sort();
  assert.deepEqual(names, Object.keys(samplePaths(env)).sort());
  for (const r of ROUTES) assert.ok(samplePaths(env)[r.name].length > 0, r.name);
});

test('the seeded pages: six, three locked at the three levels', () => {
  const env = testEnv();
  const levels = Object.fromEntries(pagesOf(env).map((p) => [p.slug, p.read_level]));
  assert.deepEqual(levels, {
    home: 'open', 'leave-and-call': 'open', 'baby-mo': 'open',
    resident: 'resident', 'senior-resident': 'senior', ac: 'consultant',
  });
});

test('level matrix: no marker reaches a lower level, on any route or method', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  const pages = pagesOf(env);
  const paths = [...new Set(Object.values(samplePaths(env)).flat())];
  let checked = 0;
  for (const identity of IDENTITIES) {
    const who = identity === 'signedout' ? null : PEOPLE[identity];
    for (const path of paths) {
      const pathname = path.split('?')[0];
      for (const method of METHODS) {
        const routed = ROUTES.some((r) => r.method === method && r.match(pathname));
        const res = await handle(req(path, { identity, method, form: method === 'POST' ? MATRIX_FORM : null }), env);
        const body = await res.text();
        const where = `${identity} ${method} ${path}`;
        for (const p of pages) {
          if (!canRead(who, p)) {
            assert.ok(!body.includes(markers[p.slug]), `${where} leaked ${p.slug}`);
          }
        }
        if (!routed) assert.ok([404, 405].includes(res.status), `${where}: ${res.status}`);
        const slug = pathname.split('/')[1];
        const target = pages.find((p) => p.slug === slug);
        if (routed && method === 'GET' && target && pathname === `/${slug}` && slug !== 'home') {
          const readable = canRead(who, target);
          assert.equal(res.status, readable ? 200 : 403, where);
          if (readable) assert.ok(body.includes(markers[slug]), `${where} should show its text`);
        }
        if (target && target.read_level !== 'open' && (res.status < 300 || res.status >= 400)) {
          assert.equal(res.headers.get('Cache-Control'), PRIVATE, where);
          assert.equal(res.headers.get('X-Robots-Tag'), 'noindex', where);
        }
        if (routed && target && !canRead(who, target) && pathname !== `/${slug}`) {
          assert.equal(res.status, 403, `${where}: a reader below the level is refused`);
        }
        if (routed && target && canRead(who, target) && !canEdit(who, target) && /\/(edit|restore)$/.test(pathname)) {
          assert.equal(res.status, 403, `${where}: a reader who may not edit is refused`);
        }
        if (res.status < 300 || res.status >= 400) assert.match(res.headers.get('Content-Security-Policy') || '', /script-src 'self'/, where);
        if (who) assert.equal(res.headers.get('Cache-Control'), PRIVATE, `${where} signed in`);
        checked++;
      }
    }
  }
  assert.equal(checked, IDENTITIES.length * paths.length * METHODS.length);
});

test('admins read every page whatever their level', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  for (const p of pagesOf(env).filter((x) => x.slug !== 'home')) {
    const res = await handle(new Request(`https://guides.anantf.com/${p.slug}`, { headers: { Cookie: '__Secure-ntf_sid=tok-admin' } }), env);
    assert.equal(res.status, 200, p.slug);
    assert.ok((await res.text()).includes(markers[p.slug]), p.slug);
  }
});

test('open pages are cacheable for signed-out readers; locked pages never', async () => {
  const env = testEnv();
  plantMarkers(env);
  for (const p of pagesOf(env).filter((x) => x.slug !== 'home')) {
    const res = await handle(req(`/${p.slug}`), env);
    const cc = res.headers.get('Cache-Control');
    if (p.read_level === 'open') assert.equal(cc, PUBLIC, p.slug);
    else assert.equal(cc, PRIVATE, p.slug);
  }
  const home = await handle(req('/'), env);
  assert.equal(home.headers.get('Cache-Control'), PUBLIC);
});

test('a level typo locks the page rather than opening it', () => {
  assert.equal(canRead(PEOPLE.senior, { read_level: 'senoir' }), false);
  assert.equal(canRead(PEOPLE.consultant, { read_level: 'senoir' }), true);
  assert.equal(LEVEL_RANK.open, -1);
});

test('the sign-in check failing shows no text and asks to try again', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  env.ID = { async sessionAndCookie() { throw new Error('down'); } };
  for (const path of ['/', '/ac', '/resident', '/leave-and-call']) {
    const res = await handle(req(path, { identity: 'consultant' }), env);
    assert.equal(res.status, 503, path);
    const body = await res.text();
    for (const m of Object.values(markers)) assert.ok(!body.includes(m), path);
  }
});

test('no cookie means no call to the sign-in service', async () => {
  const env = testEnv();
  await handle(req('/ac'), env);
  await handle(req('/', { headers: { Cookie: 'other=1' } }), env);
  assert.equal(env.ID.calls.length, 0);
});

// Markers are invented in these tests; they must not exist in any file the site serves or builds from.
test('markers never appear in a static file or the source', () => {
  const env = testEnv();
  const markers = Object.values(plantMarkers(env));
  const root = new URL('../', import.meta.url);
  const walk = (dir) => readdirSync(new URL(dir, root)).flatMap((n) => {
    const rel = `${dir}${n}`;
    return statSync(new URL(rel, root)).isDirectory() ? walk(`${rel}/`) : [rel];
  });
  const files = ['public/', 'src/', 'migrations/', 'tools/'].flatMap(walk);
  assert.ok(files.some((f) => f.startsWith('public/')));
  for (const f of files) {
    const text = readFileSync(new URL(f, root), 'latin1');
    for (const m of markers) assert.ok(!text.includes(m), `${m} in ${f}`);
    assert.ok(!/ZQX[A-Z]+MARK\d/.test(text), `marker pattern in ${f}`);
  }
});
