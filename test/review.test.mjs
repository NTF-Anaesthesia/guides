// Fixes from the review of 7 Dec 2026: editor names, level none, slow inputs, HEAD, section saves, empty saves, the
// home notice, refusal pages, share cards. Made-up people and text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { renderMarkdown, headingId } from '../src/render.js';
import { replaceSection } from '../src/sections.js';
import { saveRevision, getPageMeta } from '../src/store.js';
import { req, testEnv } from './helpers.mjs';
import { best, bestAsync } from './timing.mjs';

async function current(env, slug) {
  return env.DB.raw.prepare('SELECT r.id, r.body, r.author_name FROM pages p JOIN revisions r ON r.id = p.current_rev WHERE p.slug = ?').get(slug);
}

function setBody(env, slug, body, author = 'Setup') {
  const db = env.DB.raw;
  const page = db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug);
  const r = db.prepare("INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 9, ?, ?, '')").run(page.id, body, author, Date.now());
  db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), page.id);
  return Number(r.lastInsertRowid);
}

const get = (env, path, identity = 'signedout') => handle(req(path, { identity }), env);
const post = (env, path, identity, form, headers = {}) => handle(req(path, { identity, method: 'POST', form, headers }), env);
// Fastest of three runs after a warm-up (test/timing.mjs). The old code took seconds on each of these.
const ms = (fn) => best(fn);

// --- Editor names ----------------------------------------------------------------------------------------------------

test('an open page shows the date to everyone, the editor only to members who may see its history', async () => {
  const env = testEnv();
  setBody(env, 'leave-and-call', 'Invented open text.', 'Editor Zed');
  for (const identity of ['signedout', 'none']) {
    const body = await (await get(env, '/leave-and-call', identity)).text();
    assert.match(body, /Last changed \d+ \w+ \d{4}\./, identity);
    assert.ok(!body.includes('Editor Zed'), identity);
  }
  const member = await (await get(env, '/leave-and-call', 'resident')).text();
  assert.ok(member.includes('by Editor Zed'));
});

test('a member with no Google name is saved as "A member", never by email', async () => {
  const env = testEnv();
  const meta = await getPageMeta(env.DB, 'guides', 'resident');
  const saved = await saveRevision(env.DB, meta, { body: 'x', who: { id: 7, name: '', email: 'no.name@example.com' }, baseRev: meta.current_rev });
  const row = env.DB.raw.prepare('SELECT author_name FROM revisions WHERE id = ?').get(saved.id);
  assert.equal(row.author_name, 'A member');
});

// --- Level none --------------------------------------------------------------------------------------------------

test('level none: no History button, no Recent changes link, history and changes refused', async () => {
  const env = testEnv();
  const page = await (await get(env, '/leave-and-call', 'none')).text();
  assert.ok(!page.includes('/leave-and-call/history'));
  const home = await (await get(env, '/', 'none')).text();
  assert.ok(!home.includes('href="/changes"'));
  assert.equal((await get(env, '/leave-and-call/history', 'none')).status, 403);
  assert.equal((await get(env, '/changes', 'none')).status, 403);
  const resident = await (await get(env, '/', 'resident')).text();
  assert.ok(resident.includes('href="/changes"'));
});

// --- Slow inputs ---------------------------------------------------------------------------------------------------

test('many headings with the same text render in linear time, with unique ids', () => {
  const t = ms(() => renderMarkdown('# a\n'.repeat(16000)));
  assert.ok(t < 1500, `16000 headings took ${Math.round(t)} ms`);
  const t2 = ms(() => renderMarkdown('#\n'.repeat(16000)));
  assert.ok(t2 < 1500, `16000 empty headings took ${Math.round(t2)} ms`);
  const used = new Set();
  const counts = new Map();
  const ids = ['a', 'a', 'a-2', 'a'].map((x) => headingId(x, used, counts));
  assert.equal(new Set(ids).size, 4, ids.join(' '));
});

test('a long run of spaces or line breaks does not stall the section code or the edit form', async () => {
  const t = ms(() => replaceSection('# A\nx\n# B\ny\n', 1, `# A\n${'\n'.repeat(80000)}z`));
  assert.ok(t < 300, `replaceSection took ${Math.round(t)} ms`);
  const env = testEnv();
  setBody(env, 'resident', `# Head${' '.repeat(80000)}x\n\ntext\n`);
  const took = await bestAsync(async () => (await get(env, '/resident/edit?section=1', 'resident')).text());
  assert.ok(took < 500, `edit form took ${Math.round(took)} ms`);
});

test('the size cap comes before preview and section work', async () => {
  const env = testEnv();
  const cur = await current(env, 'resident');
  const big = `${'y'.repeat(100)}\n`.repeat(950);
  for (const form of [
    { body: big, section: '', base_rev: String(cur.id), action: 'preview' },
    { body: big, section: '0', base_rev: String(cur.id), action: 'save' },
  ]) {
    const res = await post(env, '/resident/edit', 'resident', form);
    assert.equal(res.status, 413, form.action);
    assert.ok((await res.text()).includes('at most 90 KB'));
  }
});

// --- HEAD ------------------------------------------------------------------------------------------------------------

test('HEAD answers like GET with no body; other methods say what is allowed', async () => {
  const env = testEnv();
  const head = await handle(req('/leave-and-call', { method: 'HEAD' }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await handle(req('/ac', { method: 'HEAD' }), env)).status, 403);
  const put = await handle(req('/ac', { method: 'PUT' }), env);
  assert.equal(put.status, 405);
  assert.equal(put.headers.get('Allow'), 'GET, HEAD');
  const del = await handle(req('/ac/edit', { method: 'DELETE' }), env);
  assert.equal(del.headers.get('Allow'), 'GET, HEAD, POST');
});

// --- Section saves -------------------------------------------------------------------------------------------------

test('new text above a page that starts with a heading stays off the heading line', () => {
  assert.equal(replaceSection('# A\nalpha\n# B\n', 0, 'intro'), 'intro\n\n# A\nalpha\n# B\n');
});

test('a section save that would swallow the headings after it is refused with the text kept', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', '# A\nx\n\n# B\ny\n');
  const res = await post(env, '/resident/edit', 'resident', { body: '# A\n```\nZZFENCE', section: '1', base_rev: String(base), action: 'save' });
  assert.equal(res.status, 400);
  const html = await res.text();
  assert.ok(html.includes('ZZFENCE'));
  assert.ok(html.includes('guide-error'));
  assert.equal((await current(env, 'resident')).id, base);
  // A section save that adds its own sub-heading is fine.
  const ok = await post(env, '/resident/edit', 'resident', { body: '# A\nx\n\n## A child\nz\n', section: '1', base_rev: String(base), action: 'save' });
  assert.equal(ok.status, 303);
});

// --- Empty saves ---------------------------------------------------------------------------------------------------

test('an empty whole-page save, or a form without the text, is refused', async () => {
  const env = testEnv();
  const cur = await current(env, 'resident');
  for (const form of [
    { body: '  \n ', section: '', base_rev: String(cur.id), action: 'save' },
    { section: '', base_rev: String(cur.id), action: 'save' },
  ]) {
    const res = await post(env, '/resident/edit', 'resident', form);
    assert.equal(res.status, 400);
    if ('body' in form) assert.ok((await res.text()).includes('guide-error'));
  }
  assert.equal((await current(env, 'resident')).id, cur.id);
});

// --- Home notice ---------------------------------------------------------------------------------------------------

test('saving the home intro comes back to the home page with the notice', async () => {
  const env = testEnv();
  const cur = await current(env, 'home');
  const res = await post(env, '/home/edit', 'consultant', { body: 'New intro ZZHOME.', section: '', base_rev: String(cur.id), action: 'save' });
  assert.equal(res.status, 303);
  const loc = res.headers.get('Location');
  assert.match(loc, /^https:\/\/guides\.anantf\.com\/\?saved=\d+$/);
  const home = await (await get(env, new URL(loc).pathname + new URL(loc).search, 'consultant')).text();
  assert.ok(home.includes('Saved.'));
  assert.ok(home.includes('ZZHOME'));
  assert.ok(home.includes('data-slug="home"'));
});

// --- Refusal pages -------------------------------------------------------------------------------------------------

test('padlock page for a member below the level: email, plain wording, switch account', async () => {
  const env = testEnv();
  const body = await (await get(env, '/resident', 'none')).text();
  assert.ok(body.includes('nora.lim@example.com'));
  assert.ok(!body.includes('not yet added'));
  assert.ok(body.includes('https://id.anantf.com/signout?return=' + encodeURIComponent('https://id.anantf.com/signin?return=' + encodeURIComponent('https://guides.anantf.com/resident'))));
});

test('refusals for a signed-out visitor offer Sign in with Google', async () => {
  const env = testEnv();
  for (const path of ['/leave-and-call/history', '/changes', '/leave-and-call/edit']) {
    const body = await (await get(env, path)).text();
    assert.ok(body.includes('app-btn app-btn--primary" href="https://id.anantf.com/signin?return='), path);
  }
});

test('a section save refused for a signed-out visitor signs in back to that section', async () => {
  const env = testEnv();
  setBody(env, 'resident', '# A\nx\n');
  const form = await (await get(env, '/resident/edit?section=1', 'resident')).text();
  assert.ok(form.includes('action="/resident/edit?section=1"'));
  const res = await handle(req('/resident/edit?section=1', { method: 'POST', form: { body: 'x', section: '1', base_rev: '1', action: 'save' } }), env);
  assert.equal(res.status, 403);
  assert.ok((await res.text()).includes('return=' + encodeURIComponent('https://guides.anantf.com/resident/edit?section=1')));
});

// --- Share cards ---------------------------------------------------------------------------------------------------

test('share card: the page\'s own address and its summary', async () => {
  const env = testEnv();
  const body = await (await get(env, '/leave-and-call?x=1')).text();
  assert.ok(body.includes('<meta property="og:url" content="https://guides.anantf.com/leave-and-call">'));
  assert.ok(body.includes('content="Deadlines and how to put in leave, call and weekend requests."'));
});
