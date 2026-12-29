// Sign-in first: what a signed-out visitor, a member of no level and a retired address get. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, PART } from '../src/app.js';
import { canEdit, canEditMo } from '../src/levels.js';
import { PRIVATE, pagesOf, plantMarkers, req, revisionsOf, testEnv } from './helpers.mjs';

const returnOf = (html) => new URL(html.match(/id="signin" href="([^"]+)"/)[1].replace(/&amp;/g, '&')).searchParams.get('return');

test('signed out: deep links get one view whose button comes back to the address asked for', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  const [rev] = revisionsOf(env).work;
  const titles = pagesOf(env).filter((p) => p.slug !== 'home').map((p) => p.title);
  for (const path of ['/leave-and-call', '/work/edit?section=2', '/work/history?before=7', `/work/rev/${rev}`, `/work/rev/${rev}/restore`, '/changes', '/settings', '/baby-mo', '/guides']) {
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

test('signed in at any level, added or not: Leave & Call Requests reads; editing it starts at senior resident', async () => {
  const env = testEnv();
  for (const identity of ['none', 'mopex', 'resident', 'senior', 'consultant', 'admin']) {
    const res = await handle(req('/leave-and-call', { identity }), env);
    assert.equal(res.status, 200, identity);
    const edit = await handle(req('/leave-and-call/edit', { identity }), env);
    assert.equal(edit.status, ['senior', 'consultant', 'admin'].includes(identity) ? 200 : 403, identity);
  }
});

test('Baby MO is retired: members go to Starting at NTFGH, others home; nothing is deleted or listed', async () => {
  const env = testEnv();
  const before = revisionsOf(env)['baby-mo'];
  for (const [identity, to] of [['resident', '/start'], ['admin', '/start'], ['none', '/']]) {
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

const oldText = '  Original & quoted\r\nsecond line  ';
const moEditPath = '/edit-mo?' + new URLSearchParams({ page: 'sample-topic', src: 'sections.0.text', quote: oldText });
const moForm = { page: 'sample-topic', src: 'sections.0.text', quote: JSON.stringify(oldText), new_text: 'Revised text', note: 'Synthetic private note' };
const moRows = (env) => env.DB.raw.prepare('SELECT * FROM mo_edits ORDER BY id').all();
const moPost = (env, identity, form, { path = '/edit-mo', headers } = {}) =>
  handle(req(path, { identity, method: 'POST', form, headers }), env);

test('MO routes and parts block signed-out users and signed-in users without the MO edit tag', async () => {
  const env = testEnv({ DB: undefined }); // A refused request must reach no query.
  for (const identity of ['signedout', 'none', 'resident', 'consultant', 'handbookeditor']) {
    for (const path of [moEditPath, '/edit-mo/queue', '/edit-mo/unknown']) {
      for (const prefix of ['', PART]) {
        for (const method of ['GET', 'HEAD', 'POST']) {
          const form = method === 'POST' ? moForm : null;
          const res = await handle(req(prefix + path, { identity, method, form }), env);
          const signedOut = identity === 'signedout';
          assert.equal(res.status, signedOut && prefix ? 401 : 403, `${identity} ${method} ${prefix}${path}`);
          assert.equal(res.headers.get('Cache-Control'), PRIVATE);
          const body = await res.text();
          assert.doesNotMatch(body, /Original|Synthetic private note|Propose an MO edit/);
          if (signedOut && !prefix && method !== 'HEAD') assert.match(body, /id="signin"/);
        }
      }
    }
  }
});

test('MO edit form shows the quote and previews a diff without writing', async () => {
  const env = testEnv();
  const form = await handle(req(moEditPath, { identity: 'moeditor' }), env);
  assert.equal(form.status, 200);
  assert.equal(form.headers.get('Referrer-Policy'), 'no-referrer');
  const body = await form.text();
  assert.match(body, /sample-topic.*sections\.0\.text/);
  assert.match(body, /  Original &amp; quoted\r\nsecond line  /);
  assert.ok(body.includes('Approved new words are published by design; the free note and who sent it never are.'));
  const preview = await moPost(env, 'moeditor', { ...moForm, action: 'preview' }, { path: PART + '/edit-mo' });
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /<ins[^>]*>.*Revised text<\/ins>/);
  assert.deepEqual(moRows(env), []);
});

test('MO editor submits for review and admins can submit, approve and decline', async () => {
  const env = testEnv();
  for (const [identity, status] of [['moeditor', 'waiting'], ['admin', 'approved'], ['moeditor', 'waiting']]) {
    const note = identity === 'admin' ? 'Synthetic admin note' : moForm.note;
    const res = await moPost(env, identity, { ...moForm, note });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('Location'), 'https://guides.anantf.com/edit-mo/queue');
    const row = moRows(env).at(-1);
    assert.equal(row.status, status);
    assert.equal(row.old_text, oldText);
    assert.equal(row.new_text, 'Revised text');
    assert.equal(row.note, note);
    assert.equal(row.created, row.updated);
    assert.equal(row.by_email, identity === 'admin' ? 'ada.ong@example.com' : 'mo-editor@example.com');
  }
  const review = (identity, id, action, headers) => moPost(env, identity, { id, action }, { path: '/edit-mo/queue', headers });
  const queue = async (identity) => {
    const res = await handle(req('/edit-mo/queue', { identity }), env);
    assert.equal(res.status, 200);
    return res.text();
  };
  const editorQueue = await queue('moeditor');
  assert.match(editorQueue, /waiting/);
  assert.doesNotMatch(editorQueue, /value="approve"|value="decline"|ada\.ong@example\.com|Synthetic admin note/);
  const adminQueue = await queue('admin');
  assert.match(adminQueue, /value="approve"/);
  assert.match(adminQueue, /value="decline"/);
  assert.match(adminQueue, /mo-editor@example\.com/);
  assert.equal((await review('moeditor', 1, 'approve')).status, 403);
  assert.equal((await review('moeditor', 1, 'decline')).status, 403);
  assert.equal((await review('admin', 1, 'approve', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal(moRows(env)[0].status, 'waiting');
  assert.equal((await review('admin', 1, 'approve')).status, 303);
  assert.equal((await review('admin', 1, 'decline')).status, 409);
  assert.equal((await review('admin', 3, 'decline')).status, 303);
  assert.deepEqual(moRows(env).map((row) => row.status), ['approved', 'approved', 'declined']);
});

test('MO submissions reject cross-origin forms, HTML, controls and new HTTP or HTTPS destinations', async () => {
  const env = testEnv();
  assert.equal((await moPost(env, 'admin', moForm, { headers: { Origin: 'https://example.com' } })).status, 403);
  for (const new_text of ['<b>HTML</b>', '<!-- HTML -->', 'NUL\0', 'Control\u0085',
    'A new http://example.com/link', 'A new https://example.com/link', '[link](https&#58;//example.com/encoded)']) {
    assert.equal((await moPost(env, 'moeditor', { ...moForm, new_text })).status, 400, new_text);
  }
  assert.deepEqual(moRows(env), []);
  const res = await moPost(env, 'moeditor', {
    ...moForm, quote: JSON.stringify('[Old](https://example.com/link)'), new_text: '[New](https://example.com/link)',
  });
  assert.equal(res.status, 303);
  assert.equal(moRows(env).length, 1);
});

test('MO submissions reject a new URL in an indented Markdown link', async () => {
  const env = testEnv();
  const res = await moPost(env, 'moeditor', { ...moForm, new_text: '    [ref](https://[@evil.test/x)' });
  assert.equal(res.status, 400);
  assert.deepEqual(moRows(env), []);
});

test('canEditMo needs an admin or the exact tag and a tagged page still needs read access', () => {
  assert.equal(canEditMo(null), false);
  assert.equal(canEditMo({ tags: 'mo-editor' }), false);
  assert.equal(canEditMo({ tags: ['mo-editor-extra'] }), false);
  assert.equal(canEditMo({ tags: ['mo-editor'] }), true);
  assert.equal(canEditMo({ admin: true }), true);
  const page = { read_level: 'senior', edit_level: 'consultant', edit_tag: 'handbook-editor' };
  assert.equal(canEdit({ level: 'mopex', tags: ['handbook-editor'] }, page), false);
  assert.equal(canEdit({ level: 'senior', tags: ['handbook-editor'] }, page), true);
  assert.equal(canEdit({ level: 'consultant', tags: 'handbook-editor' }, page), false);
  assert.equal(canEdit({ admin: true }, page), true);
  assert.equal(canEdit({ level: 'consultant' }, { ...page, edit_tag: '' }), true);
});

test('page edit_tag applies to affordances, direct saves and restores', async () => {
  const env = testEnv();
  plantMarkers(env);
  env.DB.raw.prepare("UPDATE pages SET edit_tag = 'handbook-editor' WHERE slug = 'leave-and-call'").run();
  const [old, , current] = revisionsOf(env)['leave-and-call'];
  const rev = `/leave-and-call/rev/${old}`;
  for (const [identity, allowed] of [['consultant', false], ['handbookeditor', true], ['admin', true]]) {
    for (const path of ['/leave-and-call', rev]) {
      const res = await handle(req(path, { identity }), env);
      assert.equal(res.status, 200);
      assert.equal(/Edit page|Restore this version/.test(await res.text()), allowed, path);
    }
    for (const path of ['/leave-and-call/edit', `${rev}/restore`]) {
      const res = await handle(req(path, { identity }), env);
      assert.equal(res.status, allowed ? 200 : 403, path);
    }
  }
  for (const path of ['/leave-and-call/edit', `${rev}/restore`]) {
    const opts = { method: 'POST', form: { base_rev: current, body: 'Synthetic replacement' } };
    assert.equal((await handle(req(path, { identity: 'consultant', ...opts }), env)).status, 403);
  }
  assert.equal((await handle(req('/leave-and-call/edit', {
    identity: 'handbookeditor', method: 'POST', form: { base_rev: current, body: 'Synthetic replacement' },
  }), env)).status, 303);
});

test('Guides renders app-wiki containers with the local label and escaped titles', async () => {
  const env = testEnv();
  plantMarkers(env);
  const current = revisionsOf(env)['leave-and-call'].at(-1);
  const body = [
    ':::card Card title\nCard body\n:::',
    ':::callout local\nLocal body\n:::',
    ':::details <test>\nDetails body\n:::',
    ':::steps Steps title\n1. First step\n:::',
  ].join('\n\n');
  env.DB.raw.prepare('UPDATE revisions SET body = ? WHERE id = ?').run(body, current);
  for (const path of ['/leave-and-call', PART + '/leave-and-call', `/leave-and-call/rev/${current}`]) {
    const res = await handle(req(path, { identity: 'admin' }), env);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<section class="wk-card">[\s\S]*Card body[\s\S]*<\/section>/);
    assert.match(html, /class="wk-callout wk-callout--local"[\s\S]*At NTFGH[\s\S]*Local body/);
    assert.match(html, /<details class="wk-details"><summary>&lt;test&gt;<\/summary>/);
    assert.match(html, /<section class="wk-steps">[\s\S]*<li>First step<\/li>/);
  }
});
