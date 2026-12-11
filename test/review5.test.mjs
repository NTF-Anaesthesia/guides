// Fixes from the fifth review of 7 Dec 2026: the switch for test-member saves (BOT_WRITES), section saves with twins
// spelled differently, wording after a failed Restore, link previews of locked guides, a word about shared computers,
// a way back to the top of a long guide, and a second Save tap while the browser says offline. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../src/app.js';
import { PEOPLE, PRIVATE, req, testEnv } from './helpers.mjs';

const get = (env, path, identity = 'signedout', h = {}) => handle(req(path, { identity, headers: h }), env);
const post = (env, path, identity, form, h = {}) => handle(req(path, { identity, method: 'POST', form, headers: h }), env);

function setBody(env, body, slug = 'junior') {
  const db = env.DB.raw;
  const page = db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug);
  const r = db.prepare("INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 9, 'Other', ?, 'other')").run(page.id, body, Date.now());
  db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), page.id);
  return Number(r.lastInsertRowid);
}
const currentBody = (env, slug = 'junior') => env.DB.raw.prepare('SELECT r.id, r.body FROM pages p JOIN revisions r ON r.id = p.current_rev WHERE p.slug = ?').get(slug);
const saveSection = (env, base, section, body, who = 'resident') =>
  post(env, `/junior/edit?section=${section}`, who, { body, section: String(section), base_rev: String(base), action: 'save' });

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
    const read = await get(env, '/junior', 'botconsultant');
    assert.equal(read.status, 200);
    assert.ok((await read.text()).includes('ZZTWO'));
    assert.equal((await get(env, '/junior/edit', 'botconsultant')).status, 200);
    const prev = await post(env, '/junior/edit', 'botconsultant', { body: '**ZZPREVIEW**', section: '', base_rev: String(second), action: 'preview' });
    assert.equal(prev.status, 200);
    assert.ok((await prev.text()).includes('<strong>ZZPREVIEW</strong>'));

    const save = await post(env, '/junior/edit', 'botconsultant', { body: '# A\n\nZZBOT\n', section: '', base_rev: String(second), action: 'save' });
    assert.equal(save.status, 403);
    const saveHtml = await save.text();
    assert.match(saveHtml, /Test members cannot save/);
    assert.match(saveHtml, /Nothing was saved/);
    const restore = await post(env, `/junior/rev/${first}/restore`, 'botconsultant', { base_rev: String(second) });
    assert.equal(restore.status, 403);
    assert.match(await restore.text(), /Test members cannot restore/);
    assert.equal(currentBody(env).id, second, 'nothing written');

    // A real member is not affected.
    const real = await post(env, '/junior/edit', 'consultant', { body: '# A\n\nZZREAL\n', section: '', base_rev: String(second), action: 'save' });
    assert.equal(real.status, 303);
  });
}

test('BOT_WRITES on: a test member saves and restores as before', async () => {
  const env = testEnv({ ID: idWithBots(), BOT_WRITES: 'on' });
  const first = setBody(env, '# A\n\nZZONE\n');
  const second = setBody(env, '# A\n\nZZTWO\n');
  const save = await post(env, '/junior/edit', 'botconsultant', { body: '# A\n\nZZBOT\n', section: '', base_rev: String(second), action: 'save' });
  assert.equal(save.status, 303);
  const now = currentBody(env);
  assert.equal(now.body, '# A\n\nZZBOT\n');
  const restore = await post(env, `/junior/rev/${first}/restore`, 'botconsultant', { base_rev: String(now.id) });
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
  const res = await post(down, `/junior/rev/${first}/restore`, 'resident', { base_rev: String(second) });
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
  const locked = await post(env, `/junior/rev/1/restore`, 'none', { base_rev: '1' });
  assert.equal(locked.status, 403);
  assert.doesNotMatch(await locked.text(), /kept in this tab/);

  // A failed Save still says so.
  const save = await post(down, '/junior/edit', 'resident', { body: 'x', section: '', base_rev: String(second), action: 'save' });
  assert.match(await save.text(), /Nothing was saved\. Your text is kept in this tab/);
});

// --- Link previews and shared computers ----------------------------------------------------------------------------

const CRAWLERS = ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'WhatsApp/2.23.20.0 A', 'TelegramBot (like TwitterBot)', 'Mozilla/5.0 (compatible; Discordbot/2.0)'];

test('a link-preview bot gets what any signed-out visitor gets: private, noindex, nothing from the page', async () => {
  const env = testEnv();
  setBody(env, '# A\n\nZZSECRET\n');
  env.DB.raw.prepare("UPDATE pages SET title = 'ZZTITLE', summary = 'ZZSUMMARY' WHERE slug = 'junior'").run();
  const plain = await (await get(env, '/junior')).text();
  for (const ua of CRAWLERS) {
    const res = await get(env, '/junior', 'signedout', { 'User-Agent': ua });
    assert.equal(res.status, 200, ua);
    assert.equal(res.headers.get('Cache-Control'), PRIVATE);
    assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
    const html = await res.text();
    assert.equal(html, plain, ua);
    assert.ok(!/ZZ(SECRET|TITLE|SUMMARY)/.test(html));
  }
});

test('the sign-in view says how long a sign-in lasts on a shared computer; a member is not told', async () => {
  const env = testEnv();
  const out = await (await get(env, '/junior')).text();
  assert.match(out, /shared computer.*until you tap Sign out\. Sign out of Google too if you used your own Google account\.<\/p>/);
  assert.doesNotMatch(await (await get(env, '/', 'resident')).text(), /shared computer|Sign out of Google/);
});

// --- Back to the top of a long guide --------------------------------------------------------------------------------

test('a guide with a contents list ends with a link back to the top; a short one does not', async () => {
  const env = testEnv();
  setBody(env, '# One\n\na\n\n# Two\n\nb\n\n# Three\n\nc\n');
  const long = await (await get(env, '/junior', 'resident')).text();
  assert.match(long, /<p class="guide-top"><a href="#">Back to the top<\/a><\/p>/);
  assert.ok(long.indexOf('guide-top') > long.indexOf('</article>'));
  setBody(env, '# One\n\na\n');
  assert.ok(!(await (await get(env, '/junior', 'resident')).text()).includes('guide-top'));
  // guides' own styles, then the wiki's (app-wiki's screens/wiki.css, linked after them on every page).
  const css = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8') +
    readFileSync(new URL('../node_modules/app-wiki/screens/wiki.css', import.meta.url), 'utf8');
  assert.match(css.slice(css.indexOf('@media print')), /\.guide-top/);
});
