// Fixes from the fifth review of 7 Dec 2026: the switch for test-member saves (BOT_WRITES), section saves with twins
// spelled differently, wording after a failed Restore, link previews of locked guides, a word about shared computers,
// a way back to the top of a long guide, and a second Save tap while the browser says offline. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { handle } from '../src/app.js';
import { PEOPLE, PRIVATE, req, testEnv } from './helpers.mjs';

const get = (env, path, identity = 'signedout', h = {}) => handle(req(path, { identity, headers: h }), env);
const post = (env, path, identity, form, h = {}) => handle(req(path, { identity, method: 'POST', form, headers: h }), env);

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

// A sign-in service that also knows the test door's bots (ntf-id marks them `bot: true`).
function idWithBots() {
  return {
    async sessionAndCookie(cookie) {
      const m = String(cookie || '').match(/__Secure-ntf_sid=tok-([a-z]+)/);
      if (!m) return { who: null, setCookie: null };
      const kind = m[1].replace(/^bot/, '');
      const who = PEOPLE[kind] ? { ...PEOPLE[kind], bot: m[1].startsWith('bot') } : null;
      return { who, setCookie: null };
    },
  };
}

// --- K2: the switch for saves and restores by test members ----------------------------------------------------------

for (const state of ['off', undefined]) {
  test(`BOT_WRITES ${state === undefined ? 'unset' : state}: a test member cannot Save or Restore, but still reads, edits and previews`, async () => {
    const env = testEnv({ ID: idWithBots(), ...(state ? { BOT_WRITES: state } : {}) });
    const first = setBody(env, '# A\n\nZZONE\n');
    const second = setBody(env, '# A\n\nZZTWO\n');
    const read = await get(env, '/resident', 'botconsultant');
    assert.equal(read.status, 200);
    assert.ok((await read.text()).includes('ZZTWO'));
    assert.equal((await get(env, '/resident/edit', 'botconsultant')).status, 200);
    const prev = await post(env, '/resident/edit', 'botconsultant', { body: '**ZZPREVIEW**', section: '', base_rev: String(second), action: 'preview' });
    assert.equal(prev.status, 200);
    assert.ok((await prev.text()).includes('<strong>ZZPREVIEW</strong>'));

    const save = await post(env, '/resident/edit', 'botconsultant', { body: '# A\n\nZZBOT\n', section: '', base_rev: String(second), action: 'save' });
    assert.equal(save.status, 403);
    const saveHtml = await save.text();
    assert.match(saveHtml, /Test members cannot save/);
    assert.match(saveHtml, /Nothing was saved/);
    const restore = await post(env, `/resident/rev/${first}/restore`, 'botconsultant', { base_rev: String(second) });
    assert.equal(restore.status, 403);
    assert.match(await restore.text(), /Test members cannot restore/);
    assert.equal(currentBody(env).id, second, 'nothing written');

    // A real member is not affected.
    const real = await post(env, '/resident/edit', 'consultant', { body: '# A\n\nZZREAL\n', section: '', base_rev: String(second), action: 'save' });
    assert.equal(real.status, 303);
  });
}

test('BOT_WRITES on: a test member saves and restores as before', async () => {
  const env = testEnv({ ID: idWithBots(), BOT_WRITES: 'on' });
  const first = setBody(env, '# A\n\nZZONE\n');
  const second = setBody(env, '# A\n\nZZTWO\n');
  const save = await post(env, '/resident/edit', 'botconsultant', { body: '# A\n\nZZBOT\n', section: '', base_rev: String(second), action: 'save' });
  assert.equal(save.status, 303);
  const now = currentBody(env);
  assert.equal(now.body, '# A\n\nZZBOT\n');
  const restore = await post(env, `/resident/rev/${first}/restore`, 'botconsultant', { base_rev: String(now.id) });
  assert.equal(restore.status, 303);
  assert.equal(currentBody(env).body, '# A\n\nZZONE\n');
});

test('wrangler.jsonc carries the BOT_WRITES switch (on tonight)', () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(cfg, /"BOT_WRITES":\s*"(on|off)"/);
});

// --- Twins spelled differently (=== underline, closing #, two spaces) -----------------------------------------------

const TWIN_CASES = [
  ['setext underline', 'Notes\n=====\n'],
  ['closing #', '# Notes #\n'],
  ['two spaces', '#  Notes\n'],
];
for (const [name, twin] of TWIN_CASES) {
  test(`twins spelled differently (${name}): his twin deleted by another member gives the conflict screen`, async () => {
    const env = testEnv();
    const base = setBody(env, `# Notes\n\nTBC\n\n# Beta\n\nb\n\n${twin}\nTBC\n\n# End\n\ne\n`);
    const newer = setBody(env, '# Beta\n\nb\n\n# Notes\n\nTBC\n\n# End\n\ne\n');
    const res = await saveSection(env, base, 1, '# Notes\n\nZZMINE\n');
    assert.equal(res.status, 409);
    assert.equal(currentBody(env).id, newer, 'nothing written');
    assert.ok((await res.text()).includes('appears more than once'));
  });
}

test('adjacent twins, the other member deleted his: conflict, nothing written', async () => {
  const env = testEnv();
  const base = setBody(env, '# Notes\n\nTBC\n\n# Notes\n\nTBC\n\n# Beta\n\nb\n');
  const newer = setBody(env, '# Notes\n\nTBC\n\n# Beta\n\nb\n');
  const res = await saveSection(env, base, 1, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 409);
  assert.equal(currentBody(env).id, newer);
});

test('adjacent twins, another member changed only another section: the save lands by number', async () => {
  const env = testEnv();
  const base = setBody(env, '# Notes\n\nTBC\n\n# Notes\n\nTBC\n\n# Beta\n\nb\n');
  setBody(env, '# Notes\n\nTBC\n\n# Notes\n\nTBC\n\n# Beta\n\nb OTHER\n');
  const res = await saveSection(env, base, 2, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 303);
  assert.equal(currentBody(env).body, '# Notes\n\nTBC\n\n# Notes\n\nZZMINE\n\n# Beta\n\nb OTHER\n');
});

test('a heading respelled by another member (same words) still takes his one-of-a-kind section', async () => {
  const env = testEnv();
  const base = setBody(env, '# Alpha\n\na\n\n# Notes\n\nTBC\n');
  setBody(env, 'Alpha\n=====\n\na\n\n# Notes\n\nTBC\n');
  const res = await saveSection(env, base, 2, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 303);
  assert.equal(currentBody(env).body, 'Alpha\n=====\n\na\n\n# Notes\n\nZZMINE\n');
});

// --- Wording after a failed Restore ---------------------------------------------------------------------------------

test('a failed or refused Restore says nothing was restored, not that his text is kept', async () => {
  const down = testEnv({ ID: { async sessionAndCookie() { throw new Error('down'); } } });
  const first = setBody(down, '# A\n\nZZONE\n');
  const second = setBody(down, '# A\n\nZZTWO\n');
  const res = await post(down, `/resident/rev/${first}/restore`, 'resident', { base_rev: String(second) });
  assert.equal(res.status, 503);
  const html = await res.text();
  assert.match(html, /Nothing was restored/);
  assert.doesNotMatch(html, /Nothing was saved|kept in this tab/);

  const env = testEnv();
  const a = setBody(env, '# A\n\nZZONE\n', 'leave-and-call');
  const b = setBody(env, '# A\n\nZZTWO\n', 'leave-and-call');
  const out = await post(env, `/leave-and-call/rev/${a}/restore`, 'signedout', { base_rev: String(b) });
  assert.equal(out.status, 403);
  const t = await out.text();
  assert.match(t, /Nothing was restored/);
  assert.doesNotMatch(t, /kept in this tab/);
  const locked = await post(env, `/resident/rev/1/restore`, 'none', { base_rev: '1' });
  assert.equal(locked.status, 403);
  assert.doesNotMatch(await locked.text(), /kept in this tab/);

  // A failed Save still says so.
  const save = await post(down, '/resident/edit', 'resident', { body: 'x', section: '', base_rev: String(second), action: 'save' });
  assert.match(await save.text(), /Nothing was saved\. Your text is kept in this tab/);
});

// --- Link previews of locked guides ---------------------------------------------------------------------------------

const CRAWLERS = ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'WhatsApp/2.23.20.0 A', 'TelegramBot (like TwitterBot)', 'Mozilla/5.0 (compatible; Discordbot/2.0)'];

test('a link-preview bot gets the padlock page with 200, private, noindex, a members-only line and no page text', async () => {
  const env = testEnv();
  setBody(env, '# A\n\nZZSECRET\n');
  for (const ua of CRAWLERS) {
    const res = await get(env, '/resident', 'signedout', { 'User-Agent': ua });
    assert.equal(res.status, 200, ua);
    assert.equal(res.headers.get('Cache-Control'), PRIVATE);
    assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
    const html = await res.text();
    assert.ok(!html.includes('ZZSECRET'), 'no page text');
    assert.ok(!html.includes('guide-text'), 'no article');
    assert.match(html, /property="og:description" content="Members only[^"]*sign in/);
  }
  // A browser still gets 403, and so does a bot with a session cookie below the level.
  assert.equal((await get(env, '/resident', 'signedout', { 'User-Agent': 'Mozilla/5.0 (iPhone) Safari/604.1' })).status, 403);
  assert.equal((await get(env, '/resident', 'none', { 'User-Agent': CRAWLERS[0] })).status, 403);
  // A crawler-looking browser that is signed in at the level reads as usual.
  const member = await get(env, '/resident', 'resident', { 'User-Agent': CRAWLERS[1] });
  assert.equal(member.status, 200);
  assert.ok((await member.text()).includes('ZZSECRET'));
  // Other locked routes are unchanged for bots.
  assert.equal((await get(env, '/resident/history', 'signedout', { 'User-Agent': CRAWLERS[0] })).status, 403);
  assert.equal((await get(env, '/resident/edit', 'signedout', { 'User-Agent': CRAWLERS[0] })).status, 403);
});

test('every locked padlock has the neutral description, never the card summary', async () => {
  const env = testEnv();
  env.DB.raw.prepare("UPDATE pages SET summary = 'ZZSUMMARY' WHERE slug = 'resident'").run();
  const html = await (await get(env, '/resident')).text();
  assert.ok(!html.includes('content="ZZSUMMARY"'));
  assert.match(html, /name="description" content="Members only/);
});

// --- Shared computers -----------------------------------------------------------------------------------------------

test('the signed-out padlock and home page say how long a sign-in lasts on a shared computer', async () => {
  const env = testEnv();
  const pad = await (await get(env, '/resident')).text();
  assert.match(pad, /shared computer.*Sign out/);
  assert.match(pad, /until you tap Sign out/);
  const home = await (await get(env, '/')).text();
  assert.match(home, /shared computer.*until you tap Sign out/);
  const signedIn = await (await get(env, '/', 'resident')).text();
  assert.doesNotMatch(signedIn, /shared computer/);
  // Sign out ends only the anantf session; the Google account stays signed in in that browser.
  const google = 'Sign out of Google too if you used your own Google account.';
  const count = (html) => html.split(google).length - 1;
  assert.equal(count(pad), 1);
  assert.equal(count(home), 1);
  assert.match(pad, /until you tap Sign out\. Sign out of Google too if you used your own Google account\.<\/p>/);
  assert.match(home, /until you tap Sign out\. Sign out of Google too if you used your own Google account\.<\/p>/);
  assert.equal(count(signedIn), 0);
  assert.doesNotMatch(signedIn, /Sign out of Google/);
});

// --- Back to the top of a long guide --------------------------------------------------------------------------------

test('a guide with a contents list ends with a link back to the top; a short one does not', async () => {
  const env = testEnv();
  setBody(env, '# One\n\na\n\n# Two\n\nb\n\n# Three\n\nc\n');
  const long = await (await get(env, '/resident', 'resident')).text();
  assert.match(long, /<p class="guide-top"><a href="#">Back to the top<\/a><\/p>/);
  assert.ok(long.indexOf('guide-top') > long.indexOf('</article>'));
  setBody(env, '# One\n\na\n');
  assert.ok(!(await (await get(env, '/resident', 'resident')).text()).includes('guide-top'));
  const css = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
  assert.match(css.slice(css.indexOf('@media print')), /\.guide-top/);
});

// --- Offline Save: a second tap goes out ----------------------------------------------------------------------------

const SCRIPT = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function run({ online = false } = {}) {
  const win = {};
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
  const f = mk({ dataset: { draft: 'resident:2' } });
  const box = mk({ value: 'ZZTEXT', defaultValue: 'ZZTEXT' });
  f.querySelector = (sel) => (sel === 'textarea[name="body"]' ? box : sel === '.guide-offline' ? added : null);
  f.prepend = (x) => { added = x; };
  const timers = [];
  const nav = { onLine: online };
  const ctx = {
    document: {
      body: { dataset: { member: '7' } }, addEventListener() {}, querySelectorAll: () => [],
      querySelector: (sel) => (sel === 'form.guide-edit' ? f : null), createElement: () => mk(),
    },
    navigator: nav, URL, JSON, Event: class {},
    location: { href: 'https://guides.anantf.com/resident/edit', pathname: '/resident/edit', search: '', hash: '', reload() {} },
    history: { replaceState() {} },
    addEventListener: (t, fn) => { (win[t] ||= []).push(fn); },
    setTimeout: (fn) => timers.push(fn), sessionStorage: storage,
  };
  ctx.window = ctx;
  vm.runInNewContext(SCRIPT, ctx);
  const fireWin = (t) => { for (const fn of win[t] || []) fn({}); };
  return { form: f, added: () => added, tick: () => { while (timers.length) timers.shift()(); }, fireWin };
}

test('offline Save: the first tap is held with "Tap Save again to try anyway"; the second tap goes out', () => {
  const p = run({ online: false });
  const one = p.form.fire('submit', { submitter: { value: 'save' } });
  assert.ok(one.prevented);
  p.tick();
  assert.match(p.added().textContent, /Tap Save again to try anyway/);
  const two = p.form.fire('submit', { submitter: { value: 'save' } });
  assert.ok(!two.prevented, 'the second tap is sent');
  assert.equal(p.form.dataset.sent, '1');
});

test('offline Save: coming back online clears the warning mark, so a later offline tap warns again', () => {
  const p = run({ online: false });
  p.form.fire('submit', { submitter: { value: 'save' } });
  assert.equal(p.form.dataset.offlineWarned, '1');
  p.fireWin('online');
  assert.equal(p.form.dataset.offlineWarned, undefined);
});
