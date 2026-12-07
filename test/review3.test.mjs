// Fixes from the third review of 7 Dec 2026: section saves on pages with repeated headings, notices that travelled
// through sign-in, the contents list, compressed pages, history paging, names for screen readers, print and zoom.
// Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../src/app.js';
import { renderMarkdown } from 'app-wiki';
import { req, testEnv } from './helpers.mjs';

async function current(env, slug = 'resident') {
  return env.DB.raw.prepare('SELECT r.id, r.body, r.base_rev FROM pages p JOIN revisions r ON r.id = p.current_rev WHERE p.slug = ?').get(slug);
}

function setBody(env, body, slug = 'resident') {
  const db = env.DB.raw;
  const page = db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug);
  const r = db.prepare("INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 9, 'Other', ?, 'other')").run(page.id, body, Date.now());
  db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), page.id);
  return Number(r.lastInsertRowid);
}

const get = (env, path, identity = 'signedout', headers = {}) => handle(req(path, { identity, headers }), env);
const post = (env, path, identity, form) => handle(req(path, { identity, method: 'POST', form }), env);
const saveSection = (env, base, section, body, who = 'resident') =>
  post(env, '/resident/edit', who, { body, section: String(section), base_rev: String(base), action: 'save' });

// --- Section saves onto a newer version (the cases the reviewers built) ------------------------------------------------

test('two sections with the same heading and text, the other person deleted one: conflict, nothing written', async () => {
  for (const [label, mine] of [['first twin edited', 2], ['second twin edited', 4]]) {
    const env = testEnv();
    const base = setBody(env, '# A\n\na\n\n# Notes\n\nTBC\n\n# B\n\nb\n\n# Notes\n\nTBC\n\n# C\n\nc\n');
    const newer = setBody(env, '# A\n\na\n\n# B\n\nb\n\n# Notes\n\nTBC\n\n# C\n\nc\n');
    const res = await saveSection(env, base, mine, '# Notes\n\nZZMINE\n\n');
    assert.equal(res.status, 409, label);
    const now = await current(env);
    assert.equal(now.id, newer, `${label}: nothing written`);
    assert.ok((await res.text()).includes('ZZMINE'), `${label}: his text kept on the screen`);
  }
});

test('a heading that repeats in the version he opened: the save goes through when only another section changed', async () => {
  // Round 4: both twins still there and the heading outline unchanged, so section 3 is still section 3.
  const env = testEnv();
  const base = setBody(env, '# A\n\na\n\n# Notes\n\nTBC\n\n# Notes\n\nTBC\n');
  setBody(env, '# A\n\na changed\n\n# Notes\n\nTBC\n\n# Notes\n\nTBC\n');
  const res = await saveSection(env, base, 3, '# Notes\n\nZZMINE\n');
  assert.equal(res.status, 303);
  assert.equal((await current(env)).body, '# A\n\na changed\n\n# Notes\n\nTBC\n\n# Notes\n\nZZMINE\n');
});

test('his section moved, unchanged, elsewhere on the page: the save lands in it', async () => {
  const env = testEnv();
  const base = setBody(env, '# One\n\n1\n\n# Two\n\n2\n\n# Three\n\n3\n\n');
  setBody(env, '# One\n\n1\n\n# Three\n\n3\n\n# Two\n\n2\n\n');
  const res = await saveSection(env, base, 2, '# Two\n\nZZMINE\n\n');
  assert.equal(res.status, 303);
  assert.equal((await current(env)).body, '# One\n\n1\n\n# Three\n\n3\n\n# Two\n\nZZMINE\n\n');
});

test('a copy of his heading inside a code block in the newer version is not taken for his section', async () => {
  const env = testEnv();
  const base = setBody(env, '# One\n\n1\n\n# Two\n\n2\n');
  setBody(env, '# One\n\n```\n# Two\n```\n\n# Two\n\n2\n');
  const res = await saveSection(env, base, 2, '# Two\n\nZZMINE\n');
  assert.equal(res.status, 303);
  assert.equal((await current(env)).body, '# One\n\n```\n# Two\n```\n\n# Two\n\nZZMINE\n');
});

test('a heading changed from one rank to another in the newer version: conflict', async () => {
  const env = testEnv();
  const base = setBody(env, '# One\n\n1\n\nTwo\n---\n\n2\n');
  const newer = setBody(env, '# One\n\n1\n\nTwo\n===\n\n2\n');
  const res = await saveSection(env, base, 2, 'Two\n---\n\nZZMINE\n');
  assert.equal(res.status, 409);
  assert.equal((await current(env)).id, newer);
});

test('a third save between reading and writing: conflict, the third save kept', async () => {
  const env = testEnv();
  const base = setBody(env, '# One\n\n1\n\n# Two\n\n2\n\n# Three\n\n3\n');
  setBody(env, '# One\n\n1 OTHER\n\n# Two\n\n2\n\n# Three\n\n3\n');
  const orig = env.DB.prepare.bind(env.DB);
  let fired = false;
  env.DB.prepare = (sql) => {
    if (!fired && sql.startsWith('SELECT id, page, body')) {
      fired = true;
      setBody(env, '# One\n\n1 OTHER\n\n# Two\n\n2 THIRD\n\n# Three\n\n3\n');
    }
    return orig(sql);
  };
  const res = await saveSection(env, base, 3, '# Three\n\nZZMINE\n');
  assert.equal(res.status, 409);
  assert.equal((await current(env)).body, '# One\n\n1 OTHER\n\n# Two\n\n2 THIRD\n\n# Three\n\n3\n');
});

test('an old version stored with CRLF line breaks: the rest of the newer page is kept byte for byte', async () => {
  const env = testEnv();
  const base = setBody(env, '# One\r\n\r\n1\r\n\r\n# Two\r\n\r\n2\r\n\r\n# Three\r\n\r\n3\r\n');
  const a = await saveSection(env, base, 1, '# One\n\n1 OTHER\n\n', 'senior');
  assert.equal(a.status, 303);
  const mid = (await current(env)).body;
  const b = await saveSection(env, base, 3, '# Three\n\nZZMINE\n');
  assert.equal(b.status, 303);
  const now = (await current(env)).body;
  assert.equal(now.slice(0, mid.indexOf('# Three')), mid.slice(0, mid.indexOf('# Three')));
  assert.ok(now.endsWith('# Three\n\nZZMINE\n'));
});

// --- Notices ---------------------------------------------------------------------------------------------------------

test('"Saved." is not carried into the sign-in, sign-out or switch-account return addresses', async () => {
  const env = testEnv();
  for (const who of ['signedout', 'resident', 'none']) {
    for (const path of ['/leave-and-call?saved=1', '/resident?restored=2#x', '/?unchanged=1', '/resident?saved=1&x=2']) {
      const html = await (await get(env, path, who)).text();
      const links = [...html.matchAll(/href="(https:\/\/id\.anantf\.com\/[^"]+)"/g)].map((m) => decodeURIComponent(decodeURIComponent(m[1].replace(/&amp;/g, '&'))));
      assert.ok(links.length > 0, `${who} ${path}: has a sign-in or sign-out link`);
      for (const l of links) assert.ok(!/[?&](saved|restored|unchanged)=/.test(l), `${who} ${path}: ${l}`);
    }
  }
  // Round 4: only the query words the site reads stay (here: section); anything else is dropped.
  const html = await (await get(env, '/resident/edit?saved=1&x=2&section=3', 'signedout')).text();
  assert.ok(html.includes(encodeURIComponent('https://guides.anantf.com/resident/edit?section=3')));
  assert.ok(!html.includes('x%3D2'));
});

test('"Saved." shows only to someone signed in (a save needs a member)', async () => {
  const env = testEnv();
  assert.ok(!(await (await get(env, '/leave-and-call?saved=1')).text()).includes('guide-notice'));
  assert.ok(!(await (await get(env, '/?restored=1')).text()).includes('guide-notice'));
  assert.ok((await (await get(env, '/leave-and-call?saved=1', 'consultant')).text()).includes('Saved.'));
});

// --- Contents list -----------------------------------------------------------------------------------------------------

test('the contents list keeps a space between the lines of a two-line heading', () => {
  const toc = [];
  renderMarkdown('# One\n\n1\n\nMulti\nline\n===\n\n2\n\n# Three\n', { toc });
  assert.equal(toc[1].text, 'Multi line');
  const toc2 = [];
  renderMarkdown('Hard  \nbreak\n===\n', { toc: toc2 });
  assert.equal(toc2[0].text, 'Hard break');
});

// --- Compressed pages --------------------------------------------------------------------------------------------------

test('pages go out compressed (gzip) when the browser accepts it, keeping Vary: Cookie on open pages', async () => {
  const env = testEnv();
  const gz = { 'Accept-Encoding': 'gzip, deflate, br' };
  const open = await get(env, '/leave-and-call', 'signedout', gz);
  assert.equal(open.headers.get('Content-Encoding'), 'gzip');
  assert.equal(open.headers.get('Vary'), 'Cookie, Accept-Encoding');
  assert.match(open.headers.get('Cache-Control'), /no-transform/);
  const locked = await get(env, '/resident', 'resident', gz);
  assert.equal(locked.headers.get('Content-Encoding'), 'gzip');
  assert.equal(locked.headers.get('Vary'), 'Accept-Encoding');
  // No gzip asked: none sent.
  const plain = await get(env, '/leave-and-call', 'signedout');
  assert.equal(plain.headers.get('Content-Encoding'), null);
  assert.equal(plain.headers.get('Vary'), 'Cookie, Accept-Encoding');
  // Redirects have no body: no encoding.
  const moved = await get(env, '/home', 'signedout', gz);
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get('Content-Encoding'), null);
  // HEAD answers with the same headers as GET.
  const head = await handle(req('/leave-and-call', { method: 'HEAD', headers: gz }), env);
  assert.equal(head.headers.get('Content-Encoding'), 'gzip');
  assert.equal(await head.text(), '');
  // Refusals and errors too.
  const nf = await get(env, '/no-such-page', 'signedout', gz);
  assert.equal(nf.headers.get('Content-Encoding'), 'gzip');
});

// --- History paging ----------------------------------------------------------------------------------------------------

test('history shows 100 versions at a time with a link to older ones', async () => {
  const env = testEnv();
  const ids = [];
  for (let i = 0; i < 205; i++) ids.push(setBody(env, `# Page\n\nversion ${i}\n`));
  const first = await (await get(env, '/resident/history', 'resident')).text();
  const rows = (h) => [...h.matchAll(/href="\/resident\/rev\/(\d+)(?:\?before=\d+)?"/g)].map((m) => Number(m[1]));
  const one = rows(first);
  assert.equal(one.length, 100);
  assert.equal(one[0], ids.at(-1));
  const older = first.match(/href="\/resident\/history\?before=(\d+)"[^>]*>Older versions/);
  assert.ok(older, 'older link');
  assert.equal(Number(older[1]), one.at(-1));
  assert.ok(first.includes('· current'));
  const second = await (await get(env, `/resident/history?before=${older[1]}`, 'resident')).text();
  const two = rows(second);
  assert.equal(two.length, 100);
  assert.equal(two[0], one.at(-1) - 1);
  assert.ok(!second.includes('· current'), 'the current mark only on the newest');
  assert.ok(second.includes('href="/resident/history">Newest versions'));
  // The last page: no older link (205 here plus the seeded ones).
  const third = await (await get(env, `/resident/history?before=${two.at(-1)}`, 'resident')).text();
  assert.ok(rows(third).length > 0 && rows(third).length < 100);
  assert.ok(!third.includes('Older versions'));
  // A bad value is refused, never put into SQL.
  assert.equal((await get(env, '/resident/history?before=1%20OR%201', 'resident')).status, 404);
  assert.equal((await get(env, '/resident/history?before=-3', 'resident')).status, 404);
  // Levels hold with the query too.
  assert.equal((await get(env, `/resident/history?before=${older[1]}`, 'none')).status, 403);
});

// --- Names for screen readers ------------------------------------------------------------------------------------------

test('each pencil is named after its own section', () => {
  const html = renderMarkdown('# Alpha `x`\n\n1\n\n# Beta\n2\n', { editHref: '/resident/edit' });
  assert.ok(html.includes('aria-label="Edit section: Alpha x"'), html);
  assert.ok(html.includes('aria-label="Edit section: Beta"'));
});

test('the diff says Removed and Added in words for screen readers', async () => {
  const env = testEnv();
  setBody(env, '# P\n\nold line\n');
  const id = setBody(env, '# P\n\nnew line\n');
  const html = await (await get(env, `/resident/rev/${id}`, 'resident')).text();
  assert.ok(html.includes('<span class="app-sr">Removed: </span>'));
  assert.ok(html.includes('<span class="app-sr">Added: </span>'));
});

test('a locked card says it is locked in words; a card the reader can open does not', async () => {
  const env = testEnv();
  const out = await (await get(env, '/')).text();
  assert.ok(/<a href="\/resident">Resident guide<span class="app-sr"> \(locked\)<\/span><\/a>/.test(out), 'locked card');
  assert.ok(!/href="\/leave-and-call">[^<]*<span class="app-sr">/.test(out));
  const res = await (await get(env, '/', 'resident')).text();
  assert.ok(!/href="\/resident">[^<]*<span class="app-sr">/.test(res));
});

test('the read-only box on the conflict screen is named by its heading', async () => {
  const env = testEnv();
  const base = setBody(env, '# One\n\n1\n');
  setBody(env, '# One\n\n1 changed\n');
  const html = await (await saveSection(env, base, 1, '# One\n\nmine\n')).text();
  assert.ok(html.includes('<h2 class="app-section-header" id="guide-other-title">'));
  assert.ok(html.includes('aria-labelledby="guide-other-title"'));
});

// --- Styles: print, long words, larger text, tap sizes -------------------------------------------------------------------

test('the stylesheet has print rules, wraps long words, follows the reader\'s text size, and 44 px folds', () => {
  // guides' own styles, then the wiki's (app-wiki's screens/wiki.css, linked after them on every page).
  const css = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8') +
    readFileSync(new URL('../node_modules/app-wiki/screens/wiki.css', import.meta.url), 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(css.includes('@media print'));
  for (const sel of ['.guide-pencil', '.guide-toc', '.guide-actions', '.guide-toolbar']) assert.ok(print.includes(sel), sel);
  assert.match(print, /a\[href\^="http"\]::after/);
  assert.match(css, /\.guide-text \{[^}]*overflow-wrap: break-word/);
  assert.match(css, /textarea\.guide-box \{[^}]*font-size: max\(16px, 1rem\)/);
  assert.match(css, /\.guide-diff \{[^}]*font-size: var\(--app-t-footnote/);
  assert.match(css, /\.guide-whole summary \{[^}]*min-height: 44px/);
  assert.match(css, /content: ' \\2192' \/ ''/);
});
