// Sign-in first: what a signed-out visitor, a member of no level and a retired address get. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, PART } from '../src/app.js';
import { PRIVATE, pagesOf, plantMarkers, req, revisionsOf, testEnv } from './helpers.mjs';

const returnOf = (html) => new URL(html.match(/id="signin" href="([^"]+)"/)[1].replace(/&amp;/g, '&')).searchParams.get('return');

test('signed out: deep links get one view whose button comes back to the address asked for', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  const [rev] = revisionsOf(env).junior;
  const titles = pagesOf(env).filter((p) => p.slug !== 'home').map((p) => p.title);
  for (const path of ['/leave-and-call', '/junior/edit?section=2', '/junior/history?before=7', `/junior/rev/${rev}`, `/junior/rev/${rev}/restore`, '/changes', '/settings', '/baby-mo', '/guides']) {
    const res = await handle(req(path), env);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('Cache-Control'), PRIVATE, path);
    assert.equal(res.headers.get('X-Robots-Tag'), 'noindex', path);
    const html = await res.text();
    assert.equal(returnOf(html), `https://guides.anantf.com${path}`, path);
    for (const t of [...titles, ...Object.values(markers)]) assert.ok(!html.includes(t), `${path}: ${t}`);
  }
  assert.equal(env.ID.calls.length, 0);
});

test('signed out: parts are an empty 401, and a cookie that is no longer a session counts as signed out', async () => {
  const env = testEnv();
  for (const path of ['', '/settings', '/leave-and-call', '/nope', '/baby-mo']) {
    const res = await handle(req(`${PART}${path}`), env);
    assert.equal(res.status, 401, path);
    assert.equal(await res.text(), '', path);
    assert.equal(res.headers.get('Wiki-Title'), null, path);
    assert.equal(res.headers.get('Wiki-Sign-In'), null, path);
  }
  const stale = await handle(req('/leave-and-call', { headers: { Cookie: '__Secure-ntf_sid=gone' } }), env);
  assert.ok((await stale.text()).includes('id="signin"'));
});

test('signed in at any level, added or not: Leave and call reads; editing it stays with consultants', async () => {
  const env = testEnv();
  for (const identity of ['none', 'mopex', 'resident', 'senior', 'consultant', 'admin']) {
    const res = await handle(req('/leave-and-call', { identity }), env);
    assert.equal(res.status, 200, identity);
    const edit = await handle(req('/leave-and-call/edit', { identity }), env);
    assert.equal(edit.status, ['consultant', 'admin'].includes(identity) ? 200 : 403, identity);
  }
});

test('Baby MO is retired: members go to New MO onboarding, others home; nothing is deleted or listed', async () => {
  const env = testEnv();
  const before = revisionsOf(env)['baby-mo'];
  for (const [identity, to] of [['resident', '/new-mo'], ['admin', '/new-mo'], ['none', '/']]) {
    for (const path of ['/baby-mo', '/baby-mo/history', '/baby-mo/edit']) {
      const res = await handle(req(path, { identity }), env);
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get('Location'), `https://guides.anantf.com${to}`, `${identity} ${path}`);
      assert.equal(res.headers.get('Cache-Control'), PRIVATE);
    }
  }
  const save = await handle(req('/baby-mo/edit', { identity: 'consultant', method: 'POST', form: { body: 'x', action: 'save', section: '', base_rev: String(before.at(-1)) } }), env);
  assert.equal(save.status, 303);
  assert.deepEqual(revisionsOf(env)['baby-mo'], before);
  const changes = await (await handle(req('/changes', { identity: 'consultant' }), env)).text();
  assert.ok(changes.includes('/leave-and-call') && !changes.includes('baby-mo'));
});
