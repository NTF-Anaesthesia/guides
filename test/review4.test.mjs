// Fixes from the fourth review of 7 Dec 2026: sign-in links on locked home cards, section saves with a repeated
// heading, return addresses that echo only what the site reads, history paging edges, failed-save pages, odd answers
// from the sign-in service, and the page script (back/forward cache, offline Save). Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { handle } from '../src/app.js';
import { headers } from '../src/http.js';
import { req, testEnv } from './helpers.mjs';

const get = (env, path, identity = 'signedout', h = {}) => handle(req(path, { identity, headers: h }), env);
const post = (env, path, identity, form, h = {}) => handle(req(path, { identity, method: 'POST', form, headers: h }), env);
const unamp = (s) => s.replace(/&amp;/g, '&');
const idLinks = (html) => [...html.matchAll(/href="(https:\/\/id\.anantf\.com\/[^"]+)"/g)].map((m) => unamp(m[1]));

function setBody(env, body, slug = 'resident') {
  const db = env.DB.raw;
  const page = db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug);
  const r = db.prepare("INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 9, 'Other', ?, 'other')").run(page.id, body, Date.now());
  db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), page.id);
  return Number(r.lastInsertRowid);
}
const currentBody = (env, slug = 'resident') => env.DB.raw.prepare('SELECT r.id, r.body FROM pages p JOIN revisions r ON r.id = p.current_rev WHERE p.slug = ?').get(slug);
const saveSection = (env, base, section, body, who = 'resident') =>
  post(env, `/resident/edit?section=${section}`, who, { body, section: String(section), base_rev: String(base), action: 'save' });

// --- K1: locked cards sign in back to their own guide -------------------------------------------------------------

test('each locked card on the home page signs in back to that guide, not to the home page', async () => {
  const env = testEnv();
  const html = await (await get(env, '/')).text();
  for (const slug of ['resident', 'senior-resident', 'ac']) {
    const card = html.slice(html.indexOf(`href="/${slug}"`));
    const link = unamp(card.match(/href="(https:\/\/id\.anantf\.com\/signin\?return=[^"]+)"/)[1]);
    assert.equal(new URL(link).searchParams.get('return'), `https://guides.anantf.com/${slug}`, slug);
  }
  // The bar's own Sign in still returns to the home page.
  const bar = unamp(html.match(/class="app-bar-btn" href="([^"]+)">Sign in</)[1]);
  assert.equal(new URL(bar).searchParams.get('return'), 'https://guides.anantf.com/');
});

// --- Return addresses echo only what the site reads --------------------------------------------------------------

test('sign-in and sign-out return addresses keep only section and before, and only as numbers', async () => {
  const env = testEnv();
  const cases = [
    ['/leave-and-call?q=ZZECHO', 'signedout', 'https://guides.anantf.com/leave-and-call'],
    ['/leave-and-call?q=ZZECHO', 'resident', 'https://guides.anantf.com/leave-and-call'],
    ['/resident/edit?section=2&q=ZZECHO', 'signedout', 'https://guides.anantf.com/resident/edit?section=2'],
    ['/resident/edit?section=ZZECHO', 'signedout', null], // 404 page; the odd value is not echoed either
    ['/resident/history?before=7&x=ZZECHO', 'signedout', 'https://guides.anantf.com/resident/history?before=7'],
  ];
  for (const [path, who, want] of cases) {
    const html = await (await get(env, path, who)).text();
    assert.ok(!html.includes('ZZECHO'), `${who} ${path}: outsider text echoed`);
    const links = idLinks(html);
    assert.ok(links.length > 0);
    if (want) assert.equal(new URL(links[0]).searchParams.get('return'), want, `${who} ${path}`);
  }
});

// --- Section saves with a repeated heading --------------------------------------------------------------------------

test('repeated heading, another member changed only another section: the save lands in his twin', async () => {
  const env = testEnv();
  const base = setBody(env, '# Alpha\n\na\n\n# Notes\n\nTBC\n\n# Beta\n\nb\n\n# Notes\n\nTBC\n');
  setBody(env, '# Alpha\n\na OTHER\n\n# Notes\n\nTBC\n\n# Beta\n\nb\n\n# Notes\n\nTBC\n');
  const res = await saveSection(env, base, 4, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 303);
  assert.equal(currentBody(env).body, '# Alpha\n\na OTHER\n\n# Notes\n\nTBC\n\n# Beta\n\nb\n\n# Notes\n\nZZMINE\n');
});

test('repeated heading, one twin deleted and the same heading added elsewhere: still a conflict', async () => {
  const env = testEnv();
  const base = setBody(env, '# Alpha\n\na\n\n# Notes\n\nTBC\n\n# Beta\n\nb\n\n# Notes\n\nTBC\n');
  const newer = setBody(env, '# Notes\n\nTBC\n\n# Alpha\n\na\n\n# Beta\n\nb\n\n# Notes\n\nTBC\n');
  const res = await saveSection(env, base, 2, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 409);
  assert.equal(currentBody(env).id, newer);
  const html = await res.text();
  assert.ok(html.includes('appears more than once'), 'says why');
  assert.ok(!html.includes('the part you edited moved'));
  assert.ok(html.includes('ZZMINE'));
});

test('repeated heading, the other member changed his twin: conflict on that section, not the whole page', async () => {
  const env = testEnv();
  const base = setBody(env, '# Alpha\n\na\n\n# Notes\n\nTBC\n\n# Notes\n\nTBC\n');
  const newer = setBody(env, '# Alpha\n\na\n\n# Notes\n\nTBC\n\n# Notes\n\nTHEIRS\n');
  const res = await saveSection(env, base, 3, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 409);
  assert.equal(currentBody(env).id, newer);
  const html = await res.text();
  assert.ok(html.includes('name="section" value="3"'), 'the form stays on his section');
  assert.ok(html.includes('THEIRS') && html.includes('ZZMINE'));
});

// --- History paging edges -------------------------------------------------------------------------------------------

test('history past the oldest version says "No older versions."; "current" marks the current version on any page', async () => {
  const env = testEnv();
  const id = setBody(env, '# A\n\nZZTEXT\n');
  const old = await (await get(env, '/resident/history?before=1', 'resident')).text();
  assert.ok(old.includes('No older versions.'));
  assert.ok(!old.includes('No versions yet.'));
  const far = await (await get(env, '/resident/history?before=9999999', 'resident')).text();
  const row = far.slice(far.indexOf(`/resident/rev/${id}`));
  assert.match(row.slice(0, row.indexOf('</li>')), /· current/);
});

test('a version opened from an older history page links back to that page', async () => {
  const env = testEnv();
  const id = setBody(env, '# A\n\nZZTEXT\n');
  const list = await (await get(env, `/resident/history?before=${id + 1}`, 'resident')).text();
  assert.ok(list.includes(`/resident/rev/${id}?before=${id + 1}`));
  const page = await (await get(env, `/resident/rev/${id}?before=${id + 1}`, 'resident')).text();
  assert.ok(page.includes(`href="/resident/history?before=${id + 1}"`));
  const plain = await (await get(env, `/resident/rev/${id}`, 'resident')).text();
  assert.ok(plain.includes('href="/resident/history"'));
});

// --- Failed saves say nothing was saved -----------------------------------------------------------------------------

test('a Save while the sign-in check is down: says nothing was saved, links back, no Sign in in the bar', async () => {
  const env = testEnv({ ID: { async sessionAndCookie() { throw new Error('down'); } } });
  const res = await post(env, '/resident/edit?section=2', 'resident', { body: 'x', section: '2', base_rev: '1', action: 'save' });
  assert.equal(res.status, 503);
  const html = await res.text();
  assert.ok(html.includes('Nothing was saved. Your text is kept in this tab'));
  assert.ok(html.includes('href="/resident/edit?section=2"'));
  assert.ok(!/>Sign in</.test(html), 'no Sign in link for someone who may be signed in');
  // A GET while down: no note about saving.
  const g = await (await get(env, '/resident', 'resident')).text();
  assert.ok(!g.includes('Nothing was saved'));
});

test('a Save that is too long for the form or refused for a signed-out member says nothing was saved', async () => {
  const env = testEnv();
  const big = await handle(req('/resident/edit', { identity: 'resident', method: 'POST', form: { body: 'x'.repeat(310_000), action: 'save' } }), env);
  assert.equal(big.status, 413);
  assert.ok((await big.text()).includes('Nothing was saved'));
  const out = await post(env, '/resident/edit', 'signedout', { body: 'x', action: 'save' });
  assert.ok((await out.text()).includes('Nothing was saved'));
});

test('a server error on a Save says nothing was saved', async () => {
  const env = testEnv();
  const orig = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => { if (/^INSERT/i.test(sql)) throw new Error('boom'); return orig(sql); };
  const base = currentBody(env).id;
  const res = await post(env, '/resident/edit', 'resident', { body: '# New\n\nZZ\n', base_rev: String(base), action: 'save' });
  assert.equal(res.status, 500);
  const html = await res.text();
  assert.ok(html.includes('Nothing was saved'));
  assert.ok(html.includes('Sign out'), 'the member is still shown as signed in');
});

// --- Odd answers from the sign-in service ---------------------------------------------------------------------------

test('an unexpected answer from the sign-in service is a failed check, not "signed out"', async () => {
  for (const odd of ['abc', {}, { who: 'x' }, { who: null, setCookie: 5 }, null]) {
    const env = testEnv({ ID: { async sessionAndCookie() { return odd; } } });
    const locked = await get(env, '/resident', 'resident');
    assert.equal(locked.status, 503, JSON.stringify(odd));
    const open = await get(env, '/leave-and-call', 'resident');
    assert.equal(open.status, 200);
    assert.equal(open.headers.get('Cache-Control'), 'private, no-store, no-transform', 'never cached as a signed-out page');
  }
});

test('a renewed cookie that Headers refuses is skipped, not thrown', async () => {
  assert.doesNotThrow(() => headers({ cookies: ['a=b\nc'] }));
  const env = testEnv({ ID: { async sessionAndCookie() { return { who: { id: 1, name: 'Zed', level: 'resident', rank: 1, admin: false }, setCookie: 'a=b\nc' }; } } });
  const res = await get(env, '/resident', 'resident');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Set-Cookie'), null);
});

// --- The page script: back/forward cache and offline Save ---------------------------------------------------------

const SCRIPT = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function run({ member = '', form = false, online = true } = {}) {
  const win = {};
  let reloads = 0;
  const mk = (props = {}) => {
    const h = {};
    return {
      dataset: {}, hidden: false, ...props, h,
      addEventListener(t, fn) { (h[t] ||= []).push(fn); },
      setAttribute(k, v) { this[k] = v; },
      fire(t, e = {}) {
        let stop = false;
        const ev = { preventDefault() { ev.prevented = true; }, stopImmediatePropagation() { stop = true; }, ...e };
        for (const fn of h[t] || []) { if (stop) break; fn(ev); }
        return ev;
      },
    };
  };
  const s = new Map();
  const storage = { get length() { return s.size; }, key: (i) => [...s.keys()][i] ?? null, getItem: (k) => s.get(k) ?? null, setItem: (k, v) => s.set(k, String(v)), removeItem: (k) => s.delete(k) };
  let added = null;
  const f = form ? mk({ dataset: { draft: 'resident:2' } }) : null;
  const box = mk({ value: 'ZZTEXT', defaultValue: 'ZZTEXT' });
  if (f) {
    f.querySelector = (sel) => (sel === 'textarea[name="body"]' ? box : sel === '.guide-offline' ? added : null);
    f.prepend = (x) => { added = x; };
  }
  const timers = [];
  const ctx = {
    document: {
      body: { dataset: { member } }, addEventListener() {}, querySelectorAll: () => [],
      querySelector: (sel) => (sel === 'form.guide-edit' ? f : null), createElement: () => mk(),
    },
    navigator: { onLine: online }, URL, JSON, Event: class {},
    location: { href: 'https://guides.anantf.com/resident', pathname: '/resident', search: '', hash: '', reload: () => { reloads++; } },
    history: { replaceState() {} },
    addEventListener: (t, fn) => { (win[t] ||= []).push(fn); },
    setTimeout: (fn) => timers.push(fn), sessionStorage: storage,
  };
  ctx.window = ctx;
  vm.runInNewContext(SCRIPT, ctx);
  const pageshow = (persisted) => { for (const fn of win.pageshow || []) fn({ persisted }); };
  return { pageshow, reloads: () => reloads, form: f, added: () => added, storage, tick: () => { while (timers.length) timers.shift()(); } };
}

test('a signed-in page brought back whole by the browser (back/forward cache) is loaded afresh', () => {
  const p = run({ member: '7' });
  p.pageshow(false);
  assert.equal(p.reloads(), 0);
  p.pageshow(true);
  assert.equal(p.reloads(), 1);
  const editor = run({ member: '7', form: true });
  editor.pageshow(true);
  assert.equal(editor.reloads(), 1, 'the editor too, not only read pages');
  const open = run({ member: '' });
  open.pageshow(true);
  assert.equal(open.reloads(), 0, 'an open page for a signed-out reader is left as it is');
});

test('Save while offline sends nothing, marks nothing as sent and says the text is kept', () => {
  const p = run({ member: '7', form: true, online: false });
  const ev = p.form.fire('submit', { submitter: { value: 'save' } });
  assert.ok(ev.prevented);
  assert.equal(p.storage.getItem('guides-pending'), null);
  assert.equal(p.form.dataset.sent, undefined);
  p.tick();
  assert.match(p.added().textContent, /offline.*kept in this tab/);
  const on = run({ member: '7', form: true, online: true });
  const ev2 = on.form.fire('submit', { submitter: { value: 'save' } });
  assert.ok(!ev2.prevented);
  assert.equal(on.form.dataset.sent, '1');
});
