// Fixes from the second review of 7 Dec 2026: markdown-it advisories, saves on different sections, landing back at
// the section, contents list, preview in view, level none wording, the way back to anantf.com. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, MAX_BODY_BYTES } from '../src/app.js';
import { renderMarkdown, sectionAnchor } from '../src/render.js';
import { listSections } from '../src/sections.js';
import { req, testEnv } from './helpers.mjs';
import { againstBaseline } from './timing.mjs';

async function current(env, slug) {
  return env.DB.raw.prepare('SELECT r.id, r.body, r.base_rev FROM pages p JOIN revisions r ON r.id = p.current_rev WHERE p.slug = ?').get(slug);
}

function setBody(env, slug, body) {
  const db = env.DB.raw;
  const page = db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug);
  const r = db.prepare("INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 9, 'Setup', ?, '')").run(page.id, body, Date.now());
  db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), page.id);
  return Number(r.lastInsertRowid);
}

const get = (env, path, identity = 'signedout') => handle(req(path, { identity }), env);
const post = (env, path, identity, form) => handle(req(path, { identity, method: 'POST', form }), env);

// --- markdown-it advisories (the inputs from GHSA-253c-mchw-3w2r, GHSA-38c4-r59v-3vqw, GHSA-gfr2-rv44-r23c and
// GHSA-vfgh-jcmw-g37q), each filled to the page cap. Each is timed against a render of harmless text of the same size
// in the same run (test/timing.mjs), so a slow or busy machine slows both and the ratio holds. Measured on the build machine,
// 7 Dec 2026 (best of 5 after a warm-up; harmless text 1.3 ms): 14.3.3 gives ratios of 2 to 50 (linkify, html) and 17
// to 20 (reference definitions); 14.1.0 gave 740 to 3300 (linkify, 0.9 to 4.3 s) and 136 to 142 (reference
// definitions, 0.18 s). The limits (200 and 50) sit near the middle on a log scale, about 3 to 4 times from each side.
// An 800 ms ceiling (under the live 1 s CPU cap) backs them up.

const fill = (unit, head = '', tail = '') =>
  head + unit.repeat(Math.floor((MAX_BODY_BYTES - head.length - tail.length) / unit.length)) + tail;

const HARMLESS = fill('Plain words in a line of ordinary text, nothing special here.\n');
// Under the live 1 s CPU cap (wrangler.jsonc limits.cpu_ms), with headroom for a slow shared runner: a slowdown that
// hits every input alike (which the ratio cannot see) still fails here before it is cut off live.
const CEILING_MS = 800;

const SLOW = [
  ['linkify: unknown scheme a:// repeated', fill('a://'), 200],
  ['linkify: an email on every line', fill('a@b.co\n'), 200],
  ['linkify: emails in ordinary lines', fill('ping a@b.co ok\n'), 200],
  ['linkify: a link followed by a long run of *', fill('*', 'https://a.example/', 'x'), 200],
  ['linkify: unknown scheme with text', fill('xx://y '), 200],
  ['reference: title never closed', fill('a\n', '[x]: /u "'), 50],
  ['reference: label never closed', fill('a\n', '['), 50],
  ['reference: title never closed, split lines', fill('\na', '[x]:\n/u\n"'), 50],
  ['html openers (html is off)', fill('<!--', 'x '), 200],
  ['cdata openers (html is off)', fill('<![CDATA[', 'x '), 200],
];

for (const [name, input, most] of SLOW) {
  test(`renderer stays fast at 90 KB: ${name}`, (t) => {
    assert.ok(input.length <= MAX_BODY_BYTES);
    const { took, base, ratio } = againstBaseline(
      () => renderMarkdown(input, { editHref: '/x/edit' }),
      () => renderMarkdown(HARMLESS, { editHref: '/x/edit' }),
    );
    const said = `${name}: ${took.toFixed(1)} ms, harmless text ${base.toFixed(1)} ms, ratio ${ratio.toFixed(1)} (most ${most})`;
    t.diagnostic(said);
    assert.ok(ratio < most, said);
    assert.ok(took < CEILING_MS, said);
  });
}

test('a heading ending in a non-breaking space gives a trimmed section title', () => {
  const s = listSections('# Alpha\u00a0\n\ntext\n\n# Beta\n');
  assert.deepEqual(s.map((x) => x.title), ['Alpha', 'Beta']);
});

// --- Saves on different sections of the same page -------------------------------------------------------------------

const PAGE = '# One\n\nfirst text\n\n# Two\n\nsecond text\n\n# Three\n\nthird text\n';

test('two people saving different sections: the second save goes through and keeps both changes', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', PAGE);
  const a = await post(env, '/resident/edit', 'resident', { body: '# One\n\nfirst text ZZA\n\n', section: '1', base_rev: String(base), action: 'save' });
  assert.equal(a.status, 303);
  const mid = await current(env, 'resident');
  const b = await post(env, '/resident/edit', 'senior', { body: '# Three\n\nthird text ZZB\n', section: '3', base_rev: String(base), action: 'save' });
  assert.equal(b.status, 303);
  const now = await current(env, 'resident');
  assert.ok(now.body.includes('ZZA') && now.body.includes('ZZB'), now.body);
  assert.equal(now.base_rev, mid.id); // built on the newer revision, not the one he opened
  assert.match(b.headers.get('Location'), /\?saved=\d+#three$/);
});

test('the same section changed by someone else is still a conflict', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', PAGE);
  setBody(env, 'resident', PAGE.replace('third text', 'third text changed'));
  const b = await post(env, '/resident/edit', 'resident', { body: '# Three\n\nZZMINE\n', section: '3', base_rev: String(base), action: 'save' });
  assert.equal(b.status, 409);
  assert.ok((await b.text()).includes('ZZMINE'));
});

test('a whole-page save over a newer version is still a conflict', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', PAGE);
  setBody(env, 'resident', PAGE.replace('first text', 'first changed'));
  const b = await post(env, '/resident/edit', 'resident', { body: `${PAGE}ZZ`, section: '', base_rev: String(base), action: 'save' });
  assert.equal(b.status, 409);
});

// --- Back at the section ---------------------------------------------------------------------------------------------

test('after a section save, and on Cancel, the reader lands at that section', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', `${PAGE}\n# Two\n\nanother two\n`);
  assert.equal(sectionAnchor(`${PAGE}\n# Two\n\nx\n`, 4), 'two-2');
  assert.equal(sectionAnchor(PAGE, 0), '');
  const form = await (await get(env, '/resident/edit?section=4', 'resident')).text();
  assert.ok(form.includes('href="/resident#two-2">Cancel'), 'cancel link');
  const res = await post(env, '/resident/edit?section=2', 'resident', { body: '# Two renamed\n\nZZ\n\n', section: '2', base_rev: String(base), action: 'save', anchor: 'two' });
  assert.match(res.headers.get('Location'), /\/resident\?saved=\d+#two-renamed$/);
  // Whole-page saves land at the top.
  const cur = await current(env, 'resident');
  const whole = await post(env, '/resident/edit', 'resident', { body: 'ZZ whole', section: '', base_rev: String(cur.id), action: 'save' });
  assert.match(whole.headers.get('Location'), /\?saved=\d+$/);
});

test('the anchor carried by the form is checked before it reaches a link', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', PAGE);
  const html = await (await post(env, '/resident/edit?section=1', 'resident', { body: '# One\nx', section: '1', base_rev: String(base), action: 'preview', anchor: '"><b>x' })).text();
  assert.ok(!html.includes('<b>x'));
  assert.ok(html.includes('href="/resident">Cancel'));
  const ok = await (await post(env, '/resident/edit?section=1', 'resident', { body: '# One\nx', section: '1', base_rev: String(base), action: 'preview', anchor: 'one' })).text();
  assert.ok(ok.includes('href="/resident#one">Cancel'));
});

// --- Preview in view ---------------------------------------------------------------------------------------------------

test('Preview comes back scrolled to the preview', async () => {
  const env = testEnv();
  const base = setBody(env, 'resident', PAGE);
  const form = await (await get(env, '/resident/edit?section=2', 'resident')).text();
  assert.ok(form.includes('formaction="/resident/edit?section=2#preview"'));
  const html = await (await post(env, '/resident/edit?section=2', 'resident', { body: '# Two\nZZPREV', section: '2', base_rev: String(base), action: 'preview' })).text();
  assert.ok(html.includes('id="preview"'));
});

// --- Contents list -----------------------------------------------------------------------------------------------------

test('a guide with three or more main headings gets a contents list, escaped, linking each heading', async () => {
  const env = testEnv();
  setBody(env, 'resident', `${PAGE}\n# Four <b>bold</b> & more\n\n## Sub part\n`);
  const html = await (await get(env, '/resident', 'resident')).text();
  assert.ok(html.includes('<details class="guide-toc">'));
  for (const id of ['one', 'two', 'three']) assert.ok(html.includes(`<a href="#${id}">`), id);
  assert.ok(html.includes('Four &lt;b&gt;bold&lt;/b&gt; &amp; more'));
  assert.ok(!html.includes('href="#sub-part"'));
  setBody(env, 'resident', '# One\n\nx\n\n# Two\n\ny\n');
  assert.ok(!(await (await get(env, '/resident', 'resident')).text()).includes('guide-toc'));
  // Only a reader of the page gets it: the padlock page has none.
  setBody(env, 'resident', PAGE);
  assert.ok(!(await (await get(env, '/resident', 'none')).text()).includes('guide-toc'));
});

// --- Notices ---------------------------------------------------------------------------------------------------------

test('only "Saved." and "Nothing changed" mark a save as done for the page script; "Restored." does not', async () => {
  const env = testEnv();
  const saved = await (await get(env, '/resident?saved=3', 'resident')).text();
  assert.ok(saved.includes('data-done="1"'));
  const restored = await (await get(env, '/resident?restored=3', 'resident')).text();
  assert.ok(restored.includes('guide-notice') && !restored.includes('data-done'));
});

// --- Level none, padlock, home bar -------------------------------------------------------------------------------------

test('level none: plain label, and the card says which email to send', async () => {
  const env = testEnv();
  const home = await (await get(env, '/', 'none')).text();
  assert.ok(home.includes('not a member yet'));
  assert.ok(!home.includes('not yet added'));
  assert.ok(home.includes('nora.lim@example.com'));
  const res = await (await get(env, '/', 'resident')).text();
  assert.ok(!res.includes('ravi.kumar@example.com'));
});

test('the padlock page says the switch starts with signing out', async () => {
  const env = testEnv();
  const body = await (await get(env, '/resident', 'none')).text();
  assert.ok(body.includes('asks you to sign out first'));
});

test('the home page links back to anantf.com', async () => {
  const env = testEnv();
  const body = await (await get(env, '/')).text();
  assert.ok(body.includes('href="https://anantf.com/"'));
});
