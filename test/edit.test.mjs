// Wiki editing: sections, saves against a base revision, edit levels, history, diff, restore, Recent changes, the
// 90 KB cap. Made-up people and text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { getSection, listSections, matchSection, replaceSection } from 'app-wiki';
import { foldDiff, lineDiff } from 'app-wiki';
import { renderMarkdown } from 'app-wiki';
import { PRIVATE, req, testEnv } from './helpers.mjs';

const PAGE = [
  'Intro line before any heading.',
  '',
  '# Alpha',
  '',
  'Alpha text.',
  '',
  '```',
  '# not a heading, inside a code block',
  '```',
  '',
  '## Alpha child',
  '',
  '- a list',
  '  # not a section either (inside a list item)',
  '',
  'Beta setext',
  '-----------',
  '',
  'Beta text   ',
  '# Gamma #',
  'Gamma text with trailing spaces   ',
  '',
].join('\n');

test('sections: found by the parser, nested parts belong to their parent', () => {
  const s = listSections(PAGE);
  assert.deepEqual(s.map((x) => [x.n, x.depth, x.title]), [
    [1, 1, 'Alpha'], [2, 2, 'Alpha child'], [3, 2, 'Beta setext'], [4, 1, 'Gamma'],
  ]);
  assert.ok(getSection(PAGE, 1).text.includes('## Alpha child'));
  assert.ok(getSection(PAGE, 1).text.includes('Beta text'));
  assert.equal(getSection(PAGE, 0).text, 'Intro line before any heading.\n\n');
  assert.ok(getSection(PAGE, 2).text.startsWith('## Alpha child'));
  assert.ok(!getSection(PAGE, 2).text.includes('Beta'));
  assert.equal(getSection(PAGE, 4).text, '# Gamma #\nGamma text with trailing spaces   \n');
  assert.equal(getSection(PAGE, 5), null);
});

test('replacing a section keeps every other byte of the page unchanged', () => {
  for (const nl of ['\n', '\r\n']) {
    const page = PAGE.replace(/\n/g, nl);
    for (const s of [0, ...listSections(page).map((x) => x.n)]) {
      const old = getSection(page, s);
      const next = replaceSection(page, s, 'New words\r\nsecond line');
      assert.equal(next.slice(0, old.start), page.slice(0, old.start), `prefix ${s}`);
      const tail = page.slice(old.end);
      assert.ok(next.endsWith(tail), `suffix ${s}`);
      const middle = next.slice(old.start, next.length - tail.length);
      assert.ok(middle.startsWith('New words\nsecond line'), `middle ${s}: ${JSON.stringify(middle)}`);
    }
  }
  // Saving a section unchanged gives back the same page, byte for byte.
  for (const s of [0, 1, 2, 3, 4]) assert.equal(replaceSection(PAGE, s, getSection(PAGE, s).text), PAGE);
  // A section typed without its final line break still leaves the next heading on its own line.
  assert.ok(replaceSection(PAGE, 2, '## Alpha child\n\nshort').includes('short\n\nBeta setext'));
});

test('a moved section is found again by its heading line', () => {
  const newer = `New first part\n\n${PAGE}`;
  assert.equal(matchSection(PAGE, 4, newer), 4);
  const renamed = PAGE.replace('# Gamma #', '# Delta');
  assert.equal(matchSection(PAGE, 4, renamed), null);
});

test('the pencils match the sections', () => {
  const html = renderMarkdown(PAGE, { editHref: '/work/edit' });
  const hrefs = [...html.matchAll(/href="\/work\/edit\?section=(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(hrefs, [1, 2, 3, 4]);
  assert.ok(!renderMarkdown(PAGE).includes('guide-pencil'));
});

test('inline diff: removed and added lines, unchanged runs folded', () => {
  const a = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n');
  const b = a.replace('line 10', 'line ten');
  const d = lineDiff(a, b);
  assert.deepEqual(d.filter((x) => x.op !== 'same'), [{ op: 'del', text: 'line 10' }, { op: 'ins', text: 'line ten' }]);
  const f = foldDiff(d);
  assert.deepEqual(f.filter((x) => x.op === 'fold').map((x) => x.count), [7, 6]);
  assert.deepEqual(lineDiff('', 'x\ny'), [{ op: 'ins', text: 'x' }, { op: 'ins', text: 'y' }]);
});

// --- Through the routes ---------------------------------------------------------------------------------------------

async function current(env, slug) {
  return env.DB.raw.prepare('SELECT r.id, r.body, r.author_name, r.note, r.base_rev FROM pages p JOIN revisions r ON r.id = p.current_rev WHERE p.slug = ?').get(slug);
}

function setBody(env, slug, body) {
  const db = env.DB.raw;
  const page = db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug);
  const r = db.prepare("INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 9, 'Setup', ?, '')").run(page.id, body, Date.now());
  db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), page.id);
  return Number(r.lastInsertRowid);
}

const post = (env, path, identity, form, headers = {}) => handle(req(path, { identity, method: 'POST', form, headers }), env);

test('section edit through the site: only that section changes; author, note and base are kept', async () => {
  const env = testEnv();
  const base = setBody(env, 'work', PAGE);
  const form = await (await handle(req('/work/edit?section=2', { identity: 'senior' }), env)).text();
  assert.ok(form.includes('name="base_rev" value="' + base + '"'));
  assert.ok(form.includes('## Alpha child'));
  assert.ok(!form.includes('Gamma text'));
  const res = await post(env, '/work/edit', 'senior', { body: '## Alpha child\r\n\r\nRewritten.\r\n\r\n', section: '2', base_rev: String(base), note: 'tidy\nup', action: 'save' });
  assert.equal(res.status, 303);
  const now = await current(env, 'work');
  assert.match(res.headers.get('Location'), new RegExp(`/work\\?saved=${now.id}#alpha-child$`));
  assert.equal(now.body, PAGE.replace(getSection(PAGE, 2).text, '## Alpha child\n\nRewritten.\n\n'));
  assert.equal(now.author_name, 'Siti Rahman');
  assert.equal(now.note, 'tidy up');
  assert.equal(now.base_rev, base);
});

test('a stale save is refused; the text is kept and shown with the newer one', async () => {
  const env = testEnv();
  const base = setBody(env, 'senior-resident', PAGE);
  // Someone else changed the same section (a change elsewhere on the page would be merged, see review2.test.mjs).
  const newer = setBody(env, 'senior-resident', `Added on top.\n\n${PAGE.replace('Gamma text with', 'Gamma text, edited, with')}`);
  const mine = '# Gamma #\nMy own words ZZMINE\n';
  const res = await post(env, '/senior-resident/edit', 'senior', { body: mine, section: '4', base_rev: String(base), action: 'save' });
  assert.equal(res.status, 409);
  const html = await res.text();
  assert.ok(html.includes('ZZMINE'));
  assert.ok(html.includes('Gamma text, edited, with trailing spaces'));
  assert.ok(html.includes(`name="base_rev" value="${newer}"`));
  assert.ok(html.includes('name="section" value="4"'));
  assert.equal((await current(env, 'senior-resident')).id, newer);
  // Saving again on the newer revision goes through and keeps the newer change.
  const again = await post(env, '/senior-resident/edit', 'senior', { body: mine, section: '4', base_rev: String(newer), action: 'save' });
  assert.equal(again.status, 303);
  const now = await current(env, 'senior-resident');
  assert.ok(now.body.startsWith('Added on top.'));
  assert.ok(now.body.endsWith(mine));
});

test('a stale save whose section went: the box holds the newer page, the text is shown beside it', async () => {
  const env = testEnv();
  const base = setBody(env, 'work', PAGE);
  setBody(env, 'work', PAGE.replace('# Gamma #', '# Renamed'));
  const res = await post(env, '/work/edit', 'senior', { body: '# Gamma #\nZZMINE2\n', section: '4', base_rev: String(base), action: 'save' });
  assert.equal(res.status, 409);
  const html = await res.text();
  assert.ok(html.includes('ZZMINE2'));
  assert.ok(html.includes('# Renamed'));
  assert.ok(html.includes('name="section" value=""'));
});

test('two saves against the same revision: exactly one wins', async () => {
  const env = testEnv();
  const base = setBody(env, 'ac', PAGE);
  const [a, b] = await Promise.all([
    post(env, '/ac/edit', 'consultant', { body: 'one', section: '', base_rev: String(base), action: 'save' }),
    post(env, '/ac/edit', 'consultant', { body: 'two', section: '', base_rev: String(base), action: 'save' }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [303, 409]);
  const n = env.DB.raw.prepare("SELECT count(*) AS n FROM revisions r JOIN pages p ON p.id = r.page WHERE p.slug = 'ac'").get().n;
  assert.equal(n, 3); // placeholder, PAGE, one winner
});

test('edit levels: open pages need senior level at least; each page holds to its edit level', async () => {
  const env = testEnv();
  const status = async (path, identity) => (await handle(req(path, { identity }), env)).status;
  assert.equal(await status('/leave-and-call/edit', 'resident'), 403);
  assert.equal(await status('/leave-and-call/edit', 'senior'), 200);
  assert.equal(await status('/leave-and-call/edit', 'consultant'), 200);
  assert.equal(await status('/leave-and-call/edit', 'admin'), 200);
  assert.equal(await status('/leave-and-call/edit', 'none'), 403);
  assert.equal(await status('/work/edit', 'resident'), 403);
  assert.equal(await status('/work/edit', 'senior'), 200);
  assert.equal(await status('/senior-resident/edit', 'resident'), 403);
  assert.equal(await status('/ac/edit', 'admin'), 200);
  // Pencils only for those who may edit.
  const page = async (path, identity) => (await handle(req(path, { identity }), env)).text();
  assert.ok(!(await page('/leave-and-call', 'resident')).includes('/leave-and-call/edit'));
  assert.ok((await page('/leave-and-call', 'senior')).includes('Edit page'));
  assert.ok((await page('/leave-and-call', 'consultant')).includes('Edit page'));
  // And the save itself is refused the same way.
  const cur = await current(env, 'leave-and-call');
  const res = await post(env, '/leave-and-call/edit', 'resident', { body: 'x', section: '', base_rev: String(cur.id), action: 'save' });
  assert.equal(res.status, 403);
  assert.equal((await current(env, 'leave-and-call')).id, cur.id);
});

test('a save from another site is refused', async () => {
  const env = testEnv();
  const cur = await current(env, 'work');
  const form = { body: 'x', section: '', base_rev: String(cur.id), action: 'save' };
  for (const headers of [{ 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) {
    assert.equal((await post(env, '/work/edit', 'senior', form, headers)).status, 403);
  }
  // An older browser without Sec-Fetch-Site: Origin must match.
  const r = new Request('https://guides.anantf.com/work/edit', {
    method: 'POST', body: new URLSearchParams(form).toString(),
    headers: { Cookie: '__Secure-ntf_sid=tok-resident', 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://evil.example' },
  });
  assert.equal((await handle(r, env)).status, 403);
  assert.equal((await current(env, 'work')).id, cur.id);
});

test('the 90 KB cap: refused with the text kept', async () => {
  const env = testEnv();
  const cur = await current(env, 'work');
  const big = `${'x'.repeat(100)}\n`.repeat(950); // about 96 KB
  const res = await post(env, '/work/edit', 'senior', { body: big, section: '', base_rev: String(cur.id), action: 'save' });
  assert.equal(res.status, 413);
  const html = await res.text();
  assert.ok(html.includes('at most 90 KB'));
  assert.ok(html.includes('x'.repeat(100)));
  assert.equal((await current(env, 'work')).id, cur.id);
  const ok = await post(env, '/work/edit', 'senior', { body: big.slice(0, 90000), section: '', base_rev: String(cur.id), action: 'save' });
  assert.equal(ok.status, 303);
});

test('preview is drawn by the server, safely, and saves nothing', async () => {
  const env = testEnv();
  const cur = await current(env, 'work');
  const res = await post(env, '/work/edit', 'senior', {
    body: '**bold** <script>alert(1)</script> [x](javascript:alert(1))', section: '', base_rev: String(cur.id), action: 'preview',
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('href="javascript:'));
  assert.equal(res.headers.get('Cache-Control'), PRIVATE);
  assert.equal((await current(env, 'work')).id, cur.id);
});

test('saving the same text makes no new revision', async () => {
  const env = testEnv();
  const cur = await current(env, 'work');
  const res = await post(env, '/work/edit', 'senior', { body: cur.body, section: '', base_rev: String(cur.id), action: 'save' });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('Location'), /unchanged=1/);
  assert.equal((await current(env, 'work')).id, cur.id);
});

test('history, inline diff, and restore as a new revision after one confirm', async () => {
  const env = testEnv();
  const first = (await current(env, 'work')).id;
  const second = setBody(env, 'work', 'Line one\nLine two ZZOLD\n');
  setBody(env, 'work', 'Line one\nLine two ZZNEW\n');
  const hist = await (await handle(req('/work/history', { identity: 'resident' }), env)).text();
  assert.equal([...hist.matchAll(/class="app-row app-row--action guide-rev"/g)].length, 3);
  assert.ok(hist.includes(`/work/rev/${first}`));

  const diff = await (await handle(req(`/work/rev/${second}`, { identity: 'senior' }), env)).text();
  assert.match(diff, /<del class="guide-diff-line is-del">.*This guide is being moved here\./);
  assert.match(diff, /<ins class="guide-diff-line is-ins">.*Line two ZZOLD/);
  assert.ok(diff.includes(`/work/rev/${second}/restore`));

  const ask = await handle(req(`/work/rev/${second}/restore`, { identity: 'senior' }), env);
  assert.equal(ask.status, 200);
  const askHtml = await ask.text();
  assert.ok(askHtml.includes('method="post"'));
  const now = await current(env, 'work');
  assert.ok(askHtml.includes(`name="base_rev" value="${now.id}"`));
  // A GET never restores.
  assert.equal((await current(env, 'work')).id, now.id);

  // A stale confirm is refused.
  const stale = await post(env, `/work/rev/${second}/restore`, 'senior', { base_rev: String(second) });
  assert.equal(stale.status, 409);

  const res = await post(env, `/work/rev/${second}/restore`, 'senior', { base_rev: String(now.id) });
  assert.equal(res.status, 303);
  const after = await current(env, 'work');
  assert.ok(after.id > now.id);
  assert.equal(after.body, 'Line one\nLine two ZZOLD\n');
  assert.match(after.note, /^Restored the version of /);
  const total = env.DB.raw.prepare("SELECT count(*) AS n FROM revisions r JOIN pages p ON p.id = r.page WHERE p.slug = 'work'").get().n;
  assert.equal(total, 4);
});

test('history needs a member (resident or above, or an admin) who can read the page', async () => {
  const env = testEnv();
  assert.ok((await (await handle(req('/leave-and-call/history'), env)).text()).includes('id="signin"'));
  assert.equal((await handle(req('/leave-and-call/history', { identity: 'none' }), env)).status, 403);
  assert.equal((await handle(req('/leave-and-call/history', { identity: 'resident' }), env)).status, 200);
  assert.equal((await handle(req('/leave-and-call/history', { identity: 'admin' }), env)).status, 200);
  assert.equal((await handle(req('/ac/history', { identity: 'senior' }), env)).status, 403);
});

test('Recent changes lists only pages the reader may read', async () => {
  const env = testEnv();
  setBody(env, 'ac', 'ZZACTEXT');
  env.DB.raw.prepare("UPDATE revisions SET note = 'ZZACNOTE' WHERE body = 'ZZACTEXT'").run();
  setBody(env, 'work', 'ZZRESTEXT');
  const as = async (identity) => (await handle(req('/changes', { identity }), env));
  assert.ok((await (await as('signedout')).text()).includes('id="signin"'));
  const senior = await (await as('senior')).text();
  assert.ok(senior.includes('Working at NTFGH'));
  assert.ok(!senior.includes('AC Guide'));
  assert.ok(!senior.includes('ZZACNOTE'));
  const consultant = await (await as('consultant')).text();
  assert.ok(consultant.includes('AC Guide'));
  assert.ok(consultant.includes('ZZACNOTE'));
  assert.equal((await as('none')).status, 403);
  const admin = await (await as('admin')).text();
  assert.ok(admin.includes('AC Guide'));
});

test('the edit form: toolbar, text box, preview, draft key tied to the page and section', async () => {
  const env = testEnv();
  const html = await (await handle(req('/work/edit?section=0', { identity: 'senior' }), env)).text();
  for (const cmd of ['bold', 'heading', 'list', 'link', 'table']) assert.ok(html.includes(`data-cmd="${cmd}"`), cmd);
  assert.ok(html.includes('data-draft="work:0"'));
  assert.ok(html.includes('data-member="103"'));
  assert.ok(html.includes('value="preview"'));
  assert.ok(!/ style="/.test(html));
  assert.equal((await handle(req('/work/edit?section=99', { identity: 'senior' }), env)).status, 404);
  assert.equal((await handle(req('/work/edit?section=x', { identity: 'senior' }), env)).status, 404);
});
