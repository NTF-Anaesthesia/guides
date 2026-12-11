// The home page, the padlock page and the session hand-over. Made-up people and text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { fakeId, req, testEnv } from './helpers.mjs';

const cards = (body) => [...body.matchAll(/<li class="app-card guide-card[^"]*">/g)].length;

test('home: six cards, four with a padlock and Sign in with Google when signed out', async () => {
  const env = testEnv();
  const res = await handle(req('/'), env);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.equal(cards(body), 6);
  assert.equal((body.match(/is-locked/g) || []).length, 4);
  assert.equal((body.match(/Sign in with Google/g) || []).length, 4);
  for (const t of ['Leave and call requests', 'Baby MO', 'New MO Onboarding', 'NTFGH Anaesthesia Duties', 'Senior resident guide', 'AC guide']) assert.ok(body.includes(t), t);
  assert.ok(body.includes('href="https://mo.anantf.com/guide/"'));
  assert.ok(body.includes('href="https://mo.anantf.com/test/"'));
  assert.ok(body.includes('https://id.anantf.com/signin?return=https%3A%2F%2Fguides.anantf.com%2F'));
  assert.ok(!body.includes('Signed in as'));
});

test('home: a senior resident sees who can add them to the AC guide only', async () => {
  const env = testEnv();
  const body = await (await handle(req('/', { identity: 'senior' }), env)).text();
  assert.ok(body.includes('Signed in as Siti Rahman, Senior resident.'));
  assert.equal((body.match(/is-locked/g) || []).length, 1);
  assert.ok(body.includes('Any consultant member or an admin can add you.'));
  assert.ok(!body.includes('Sign in with Google'));
  assert.ok(body.includes('id.anantf.com/signout?return='));
});

test('home: signed in but not added sees all four locked with who can add them', async () => {
  const env = testEnv();
  const body = await (await handle(req('/', { identity: 'none' }), env)).text();
  assert.ok(body.includes(', not a member yet.'));
  assert.equal((body.match(/is-locked/g) || []).length, 4);
  assert.ok(body.includes('Any member (MOPEX or above) or an admin can add you.'));
});

test('padlock page: signed out gets a sign-in button back to the same page', async () => {
  const env = testEnv();
  const res = await handle(req('/senior-resident'), env);
  assert.equal(res.status, 403);
  const body = await res.text();
  assert.ok(body.includes('Sign in with Google'));
  assert.ok(body.includes('return=https%3A%2F%2Fguides.anantf.com%2Fsenior-resident'));
  assert.ok(!body.includes('This guide is being moved here.'));
});

test('a reader at the level gets the text, who saved it and when', async () => {
  const env = testEnv();
  const res = await handle(req('/junior', { identity: 'resident' }), env);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.ok(body.includes('This guide is being moved here.'));
  assert.ok(body.includes('Last changed 6 Dec 2026 by Setup.'));
});

test('a renewed session cookie from ntf-id is passed on', async () => {
  const renew = '__Secure-ntf_sid=new; Domain=anantf.com; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000';
  const env = testEnv({ ID: fakeId({ renew }) });
  for (const path of ['/', '/ac', '/leave-and-call', '/nope']) {
    const res = await handle(req(path, { identity: 'consultant' }), env);
    assert.equal(res.headers.get('Set-Cookie'), renew, path);
  }
});

test('unknown paths, odd slugs and /home', async () => {
  const env = testEnv();
  assert.equal((await handle(req('/nope'), env)).status, 404);
  assert.equal((await handle(req('/AC'), env)).status, 404);
  assert.equal((await handle(req('/ac/'), env)).status, 404);
  assert.equal((await handle(req('/a/b'), env)).status, 404);
  const home = await handle(req('/home'), env);
  assert.equal(home.status, 301);
  assert.equal(home.headers.get('Location'), 'https://guides.anantf.com/');
});

test('every page: CSP with no inline script, the kit, the manifest, no inline script tags', async () => {
  const env = testEnv();
  const res = await handle(req('/'), env);
  const csp = res.headers.get('Content-Security-Policy');
  assert.ok(!csp.includes('unsafe-inline'));
  assert.match(csp, /frame-ancestors 'none'/);
  const body = await res.text();
  assert.ok(body.includes('https://design.anantf.com/v1/app.css'));
  assert.ok(body.includes('rel="manifest"'));
  for (const m of body.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(m[1], /src="\/app\.js/);
    assert.equal(m[2], '');
  }
  assert.ok(!/ style="/.test(body));
});
