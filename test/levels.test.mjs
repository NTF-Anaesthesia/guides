// The level matrix: 5 identities x every route in the Worker's route table. A marker from each page must never reach
// a viewer below that page's read level, and locked answers must be no-store and noindex.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { handle, ROUTES } from '../src/app.js';
import { canEdit, canRead, canSeeHistory, LEVEL_RANK } from '../src/levels.js';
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
    settings: ['/settings'],
    page: [...slugs.map((s) => `/${s}`), '/no-such-page'],
    edit: [...slugs.map((s) => `/${s}/edit`), ...slugs.map((s) => `/${s}/edit?section=1`), '/no-such-page/edit'],
    save: [...slugs.map((s) => `/${s}/edit`)],
    history: [...slugs.map((s) => `/${s}/history`), ...slugs.map((s) => `/${s}/history?before=999999`), '/no-such-page/history'],
    revision: revPaths(''),
    restoreAsk: revPaths('/restore'),
    restore: revPaths('/restore'),
  };
}

// The form sent with every POST in the matrix: a preview, so the matrix changes nothing in the database.
const MATRIX_FORM = { action: 'preview', body: 'Hello', section: '', base_rev: '1' };

// HEAD comes right after GET: it must answer exactly as GET (status, headers, level checks) with no body.
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'];

test('every route in the route table is in the matrix', () => {
  const env = testEnv();
  const names = ROUTES.map((r) => r.name).sort();
  assert.deepEqual(names, Object.keys(samplePaths(env)).sort());
  for (const r of ROUTES) assert.ok(samplePaths(env)[r.name].length > 0, r.name);
});

test('the seeded pages: seven, four locked at the three levels', () => {
  const env = testEnv();
  const levels = Object.fromEntries(pagesOf(env).map((p) => [p.slug, p.read_level]));
  assert.deepEqual(levels, {
    home: 'open', 'leave-and-call': 'open', 'baby-mo': 'open',
    'new-mo': 'resident', resident: 'resident', 'senior-resident': 'senior', ac: 'consultant',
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
      let getAnswer = null;
      for (const method of METHODS) {
        const routeMethod = method === 'HEAD' ? 'GET' : method;
        const routed = ROUTES.some((r) => r.method === routeMethod && r.match(pathname));
        const res = await handle(req(path, { identity, method, form: method === 'POST' ? MATRIX_FORM : null }), env);
        const body = await res.text();
        const where = `${identity} ${method} ${path}`;
        for (const p of pages) {
          if (!canRead(who, p)) {
            assert.ok(!body.includes(markers[p.slug]), `${where} leaked ${p.slug}`);
          }
          // Who saved a page is shown only to those who may see its history: never signed out, never level none.
          if (!canSeeHistory(who, p) || !who || who.rank < 1) {
            assert.ok(!body.includes(`Author ${markers[p.slug]}`), `${where} showed the editor of ${p.slug}`);
          }
        }
        if (method === 'GET') getAnswer = { status: res.status, cc: res.headers.get('Cache-Control'), robots: res.headers.get('X-Robots-Tag') };
        if (method === 'HEAD') {
          assert.equal(body, '', `${where}: no body`);
          assert.equal(res.status, getAnswer.status, `${where}: same status as GET`);
          assert.equal(res.headers.get('Cache-Control'), getAnswer.cc, `${where}: same Cache-Control as GET`);
          assert.equal(res.headers.get('X-Robots-Tag'), getAnswer.robots, `${where}: same X-Robots-Tag as GET`);
        }
        if (res.status === 405) assert.ok(res.headers.get('Allow'), `${where}: 405 says what is allowed`);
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
        if (routed && target && canRead(who, target) && !canSeeHistory(who, target) && /\/(history|rev\/\d+)$/.test(pathname)) {
          assert.equal(res.status, 403, `${where}: history needs a member who can read the page`);
        }
        if (routed && pathname === '/changes' && (!who || who.rank < 1)) assert.equal(res.status, 403, `${where}: changes need a member`);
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

// When ntf-id fails or hangs, open pages are still served (as to a signed-out reader, but never cached); locked pages,
// history and every change answer 503 with no text.
for (const [label, ID] of [
  ['fails', { async sessionAndCookie() { throw new Error('down'); } }],
  ['hangs', { sessionAndCookie() { return new Promise(() => {}); } }],
]) {
  test(`the sign-in check ${label}: open pages still open, locked ones and changes ask to try again`, async () => {
    const env = testEnv({ ID, ID_TIMEOUT_MS: 50 });
    const markers = plantMarkers(env);
    for (const path of ['/', '/leave-and-call', '/baby-mo']) {
      const res = await handle(req(path, { identity: 'consultant' }), env);
      assert.equal(res.status, 200, path);
      assert.equal(res.headers.get('Cache-Control'), PRIVATE, path);
      const body = await res.text();
      for (const p of pagesOf(env)) if (p.read_level !== 'open') assert.ok(!body.includes(markers[p.slug]), path);
      assert.ok(body.includes('sign-in check'), `${path} says the sign-in check did not answer`);
    }
    for (const path of ['/ac', '/resident', '/any-member', '/leave-and-call/history', '/changes', '/leave-and-call/edit']) {
      const res = await handle(req(path, { identity: 'consultant' }), env);
      assert.equal(res.status, 503, path);
      const body = await res.text();
      for (const m of Object.values(markers)) assert.ok(!body.includes(m), path);
    }
    const save = await handle(req('/leave-and-call/edit', { identity: 'consultant', method: 'POST', form: { body: 'x', action: 'save', section: '', base_rev: '1' } }), env);
    assert.equal(save.status, 503);
  });
}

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

// A restore brings back old text, so it needs the history right too, not only the edit right. On a page for anyone
// signed in, a signed-in reader below resident level may edit but not see the history: his restore is refused and the
// page stays as it was (the restore route before 30f69c4 let it through: this test fails there). A resident
// still restores.
test('restore needs the history right: level none may edit a signed-in page but not restore an old version', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  const [old, now] = revisionsOf(env)['any-member'];
  const target = pagesOf(env).find((p) => p.slug === 'any-member');
  assert.ok(canEdit(PEOPLE.none, target) && !canSeeHistory(PEOPLE.none, target), 'the case: may edit, may not see history');
  const restore = (identity) => handle(req(`/any-member/rev/${old}/restore`, { identity, method: 'POST', form: { base_rev: String(now) } }), env);
  const ask = await handle(req(`/any-member/rev/${old}/restore`, { identity: 'none' }), env);
  assert.equal(ask.status, 403, 'the confirm screen is refused');
  const res = await restore('none');
  assert.equal(res.status, 403, 'the restore is refused');
  assert.ok(!(await res.text()).includes(`OLD text ${markers['any-member']}`), 'no old text in the answer');
  assert.deepEqual(revisionsOf(env)['any-member'], [old, now], 'no new revision');
  const ok = await restore('resident');
  assert.equal(ok.status, 303, 'a resident restores');
  assert.equal(revisionsOf(env)['any-member'].length, 3);
});
