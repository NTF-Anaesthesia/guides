// The home page, the padlock page and the session hand-over. Made-up people and text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { fakeId, req, testEnv } from './helpers.mjs';

const cards = (body) => [...body.matchAll(/<li class="app-card guide-card[^"]*">/g)].length;

test('home: signed out is the sign-in view and nothing else', async () => {
  const env = testEnv();
  const res = await handle(req('/'), env);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.equal(cards(body), 0);
  assert.equal((body.match(/Sign in with Google/g) || []).length, 1);
  assert.ok(body.includes('https://id.anantf.com/signin?return=https%3A%2F%2Fguides.anantf.com%2F'));
  for (const t of ['Leave and call', 'Baby MO', 'New MO', 'Duties', 'Senior resident guide', 'AC guide', 'Handbook', 'href="/settings"', 'mo.anantf.com']) assert.ok(!body.includes(t), t);
});

test('home: the handbook card sits above the senior resident guide, and no Baby MO card or test link', async () => {
  const env = testEnv();
  const body = await (await handle(req('/', { identity: 'none' }), env)).text();
  assert.equal(cards(body), 6);
  const order = ['/leave-and-call"', '/new-mo"', '/junior"', 'https://mo.anantf.com/guide/"', '/senior-resident"', '/ac"'].map((h) => body.indexOf(`href="${h}`));
  assert.ok(order.every((i) => i > 0), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(body.includes('Anaesthesia Clinical Handbook'));
  assert.ok(!body.includes('baby-mo') && !body.includes('Baby MO') && !body.includes('mo.anantf.com/test'));
});

test('home: a senior resident sees who can add them to the AC guide only', async () => {
  const env = testEnv();
  const body = await (await handle(req('/', { identity: 'senior' }), env)).text();
  assert.ok(body.includes('Signed in as Siti Rahman, Senior resident.'));
  assert.equal((body.match(/is-locked/g) || []).length, 1);
  const withLockIcon = body.split('</li>').filter((card) => card.includes('class="guide-lock"'));
  assert.equal(withLockIcon.length, 1);
  assert.ok(withLockIcon[0].includes('href="/ac"'));
  assert.ok(body.includes('Any consultant member or an admin can add you.'));
  assert.ok(!body.includes('Sign in with Google'));
  assert.ok(body.includes('id.anantf.com/signout?return='));
});

test('home: signed in but not added sees all four locked with who can add them', async () => {
  const env = testEnv();
  const body = await (await handle(req('/', { identity: 'none' }), env)).text();
  assert.ok(body.includes(', not a member yet.'));
  assert.equal((body.match(/is-locked/g) || []).length, 4);
  assert.equal((body.match(/class="guide-lock"/g) || []).length, 4);
  assert.ok(body.includes('Any member (MOPEX or above) or an admin can add you.'));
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
  for (const path of ['/', '/ac', '/leave-and-call', '/nope', '/baby-mo']) {
    const res = await handle(req(path, { identity: 'consultant' }), env);
    assert.equal(res.headers.get('Set-Cookie'), renew, path);
  }
});

test('unknown paths, odd slugs and /home', async () => {
  const env = testEnv();
  const as = (path) => handle(req(path, { identity: 'resident' }), env);
  for (const path of ['/nope', '/AC', '/ac/', '/a/b', '/guides']) assert.equal((await as(path)).status, 404, path);
  const home = await as('/home');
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
