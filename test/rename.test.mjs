// The 29 Dec 2026 renames (migration 0009): the rows, who may edit them, the old addresses. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, PART } from '../src/app.js';
import { canEdit } from '../src/levels.js';
import { RETIRED } from '../src/retired.js';
import { renderGuideMarkdown } from '../src/views.js';
import { loadWhole, moveDrafts, OLD_ADDRESSES, RENAMED } from '../public/moved.js';
import { applyMigration, migratedDb, migrationFiles } from './d1.mjs';
import { PEOPLE, PRIVATE, plantMarkers, req, revisionsOf, testEnv } from './helpers.mjs';

const ORIGIN = 'https://guides.anantf.com';
const ACTIVE = ['leave-and-call', 'start', 'work', 'senior-resident', 'ac'];
const OLD = { 'baby-mo': 'start', 'new-mo': 'start', junior: 'work' };
const rows = (db, sql) => db.prepare(sql).all().map((r) => ({ ...r }));
const everyRevision = (env) => rows(env.DB.raw, 'SELECT * FROM revisions ORDER BY id');
const pageRows = (env) => rows(env.DB.raw, 'SELECT * FROM pages ORDER BY id');
const pageOf = (env, slug) => env.DB.raw.prepare("SELECT * FROM pages WHERE space = 'guides' AND slug = ?").get(slug);

test('migration 0009 after 0001-0008: new slugs, titles, summaries and levels; ids, history and order kept', () => {
  const db = migratedDb(8);
  // the same slugs in another space, which the migration must leave alone
  for (const slug of ['leave-and-call', 'new-mo', 'junior', 'senior-resident', 'ac']) {
    db.prepare("INSERT INTO pages (space, slug, title, read_level, edit_level, position) VALUES ('other', ?, 'Other', 'senior', 'consultant', 7)").run(slug);
  }
  const before = { pages: rows(db, 'SELECT * FROM pages ORDER BY id'), revisions: rows(db, 'SELECT * FROM revisions ORDER BY id') };
  const next = migrationFiles().filter((f) => parseInt(f, 10) === 9);
  assert.equal(next.length, 1, 'one migration numbered 0009');
  applyMigration(db, next[0]);
  assert.deepEqual(rows(db, 'SELECT * FROM revisions ORDER BY id'), before.revisions);
  const after = rows(db, 'SELECT * FROM pages ORDER BY id');
  const kept = ({ id, space, position, current_rev, edit_tag }) => ({ id, space, position, current_rev, edit_tag });
  assert.deepEqual(after.map(kept), before.pages.map(kept));
  assert.deepEqual(after.filter((p) => p.space === 'other'), before.pages.filter((p) => p.space === 'other'));
  const got = after.filter((p) => p.space === 'guides').sort((a, b) => a.position - b.position)
    .map((p) => [p.slug, p.title, p.read_level, p.edit_level, p.position]);
  assert.deepEqual(got, [
    ['home', 'Guides', 'open', 'consultant', 0],
    ['leave-and-call', 'Leave & Call Requests', 'open', 'senior', 1],
    ['baby-mo', 'Baby MO', 'open', 'consultant', 2],
    ['start', 'Starting at NTFGH', 'mopex', 'senior', 3],
    ['work', 'Working at NTFGH', 'mopex', 'senior', 4],
    ['senior-resident', 'Registrar On Call & Lists', 'senior', 'senior', 5],
    ['ac', 'AC Guide', 'consultant', 'consultant', 6],
  ]);
  const summaries = Object.fromEntries(after.filter((p) => p.space === 'guides').map((p) => [p.slug, p.summary]));
  const old = Object.fromEntries(before.pages.filter((p) => p.space === 'guides').map((p) => [p.slug, p.summary]));
  assert.deepEqual(summaries, {
    home: old.home,
    'leave-and-call': 'Deadlines, limits by grade, MC and how to put in requests.',
    'baby-mo': old['baby-mo'],
    start: 'Admin for everyone joining: people, first day, access, rosters and claims.',
    work: 'What works differently here: OT, on call, PEC and pain.',
    'senior-resident': 'Registrar calls, manpower and adding cases.',
    ac: old.ac,
  });
  assert.deepEqual(rows(db, 'PRAGMA foreign_key_check'), []);
});

test('who may edit which guide: by the page, the editor, a save and a restore', async () => {
  const env = testEnv();
  plantMarkers(env);
  const may = {
    none: [], mopex: [], resident: [], senior: ['leave-and-call', 'start', 'work', 'senior-resident'],
    consultant: ['home', ...ACTIVE], admin: ['home', ...ACTIVE],
  };
  for (const [identity, editable] of Object.entries(may)) {
    for (const slug of ['home', ...ACTIVE]) {
      const where = `${identity} ${slug}`;
      const allowed = editable.includes(slug);
      const status = allowed ? 200 : 403;
      const [first] = revisionsOf(env)[slug];
      const current = revisionsOf(env)[slug].at(-1);
      if (slug !== 'home') {
        const page = await (await handle(req(`/${slug}`, { identity }), env)).text();
        assert.equal(page.includes('data-edit-toggle'), allowed, `${where}: Edit mode`);
        assert.equal(page.includes(`href="/${slug}/edit`), allowed, `${where}: edit links`);
      }
      assert.equal((await handle(req(`/${slug}/edit`, { identity }), env)).status, status, `${where}: GET edit`);
      assert.equal((await handle(req(`/${slug}/rev/${first}/restore`, { identity }), env)).status, status, `${where}: restore screen`);
      const count = everyRevision(env).length;
      const save = await handle(req(`/${slug}/edit`, {
        identity, method: 'POST', form: { body: `Made-up ${where}.`, section: '', base_rev: String(current), action: 'save' },
      }), env);
      assert.equal(save.status, allowed ? 303 : 403, `${where}: save`);
      const restore = await handle(req(`/${slug}/rev/${first}/restore`, {
        identity, method: 'POST', form: { base_rev: String(revisionsOf(env)[slug].at(-1)) },
      }), env);
      assert.equal(restore.status, allowed ? 303 : 403, `${where}: restore`);
      assert.equal(everyRevision(env).length, count + (allowed ? 2 : 0), `${where}: revisions written`);
    }
  }
});

test('open pages: at least senior, a higher edit level is honoured, an unknown one needs consultant', () => {
  const env = testEnv();
  const who = [null, PEOPLE.none, PEOPLE.mopex, PEOPLE.resident, PEOPLE.senior, PEOPLE.consultant, PEOPLE.admin];
  const editors = (page) => who.map((w) => (canEdit(w, page) ? 1 : 0)).join('');
  for (const edit_level of ['open', 'signedin', 'mopex', 'resident', 'senior']) {
    assert.equal(editors({ read_level: 'open', edit_level }), '0000111', edit_level);
  }
  for (const edit_level of ['consultant', 'senoir', '', undefined]) {
    assert.equal(editors({ read_level: 'open', edit_level }), '0000011', String(edit_level));
  }
  // signed-in pages and tagged pages as before
  assert.equal(editors({ read_level: 'signedin', edit_level: 'signedin' }), '0111111');
  assert.equal(editors({ read_level: 'open', edit_level: 'senior', edit_tag: 'handbook-editor' }), '0000001');
  assert.equal(canEdit(PEOPLE.handbookeditor, { read_level: 'open', edit_level: 'consultant', edit_tag: 'handbook-editor' }), true);
  for (const slug of ACTIVE) {
    assert.equal(canEdit(null, pageOf(env, slug)), false, slug);
    assert.equal(canEdit(PEOPLE.none, pageOf(env, slug)), false, slug);
  }
});

test('read access: leave-and-call open, start and work MOPEX, senior-resident senior, AC consultant', async () => {
  const env = testEnv();
  const need = { 'leave-and-call': 0, start: 1, work: 1, 'senior-resident': 3, ac: 4 };
  const rank = { none: 0, mopex: 1, resident: 2, senior: 3, consultant: 4, admin: 4 };
  for (const [identity, r] of Object.entries(rank)) {
    for (const [slug, n] of Object.entries(need)) {
      assert.equal((await handle(req(`/${slug}`, { identity }), env)).status, r >= n ? 200 : 403, `${identity} ${slug}`);
    }
  }
});

test('old addresses: one hop for members, home for others, the sign-in view signed out; nothing is written', async () => {
  const env = testEnv();
  plantMarkers(env);
  const before = { revisions: everyRevision(env), pages: pageRows(env) };
  for (const [from, successor] of Object.entries(OLD)) {
    // the successor's own revisions, so a stale form from before the rename names real ones
    const [first] = revisionsOf(env)[successor];
    const current = revisionsOf(env)[successor].at(-1);
    const paths = ['', '/edit', '/edit?section=1', '/history', `/rev/${first}`, `/rev/${first}/restore`].map((s) => `/${from}${s}`);
    for (const identity of ['none', 'mopex', 'resident', 'senior', 'consultant', 'admin']) {
      const to = `${ORIGIN}${identity === 'none' ? '/' : `/${successor}`}`;
      for (const path of paths) {
        const res = await handle(req(path, { identity }), env);
        assert.equal(res.status, 302, `${identity} ${path}`);
        assert.equal(res.headers.get('Location'), to, `${identity} ${path}`);
        assert.equal(res.headers.get('Cache-Control'), PRIVATE, path);
        const part = await handle(req(`${PART}${path}`, { identity }), env);
        assert.equal(part.status, 401, `${identity} part ${path}`);
        assert.equal(part.headers.get('Wiki-Sign-In'), to, `${identity} part ${path}`);
      }
      // one hop: where a member lands answers itself
      if (identity !== 'none') assert.equal((await handle(req(`/${successor}`, { identity }), env)).status, 200, to);
    }
    for (const [path, form] of [
      [`/${from}/edit`, { body: 'Made-up stale text.', section: '', base_rev: String(current), action: 'save' }],
      [`/${from}/rev/${first}/restore`, { base_rev: String(current) }],
    ]) {
      for (const identity of ['none', 'resident', 'senior', 'consultant', 'admin']) {
        const res = await handle(req(path, { identity, method: 'POST', form }), env);
        assert.equal(res.status, 303, `${identity} POST ${path}`);
        assert.equal(res.headers.get('Location'), `${ORIGIN}${identity === 'none' ? '/' : `/${successor}`}`);
      }
      assert.equal((await handle(req(path, { method: 'POST', form }), env)).status, 403, `signed out POST ${path}`);
    }
    const calls = env.ID.calls.length;
    const view = async (path) => (await (await handle(req(path), env)).text()).replace(/signin\?return=[^"]*/, '');
    for (const path of paths) assert.equal(await view(path), await view('/no-such-page'), `signed out ${path}`);
    assert.equal(env.ID.calls.length, calls);
  }
  assert.deepEqual(everyRevision(env), before.revisions);
  assert.deepEqual(pageRows(env), before.pages);
});

test('home and Recent changes: one card per active guide, current slugs and titles, one line per revision', async () => {
  const env = testEnv();
  plantMarkers(env);
  env.DB.raw.prepare("UPDATE pages SET position = 0 WHERE slug = 'any-member'").run();
  const home = await (await handle(req('/', { identity: 'consultant' }), env)).text();
  const cards = [...home.matchAll(/<h2 class="app-card-title guide-card-title"><a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(cards, [
    ['/leave-and-call', 'Leave &amp; Call Requests'],
    ['/start', 'Starting at NTFGH'],
    ['/work', 'Working at NTFGH'],
    ['https://mo.anantf.com/guide/', 'Anaesthesia Clinical Handbook'],
    ['/senior-resident', 'Registrar On Call &amp; Lists'],
    ['/ac', 'AC Guide'],
  ]);
  assert.ok(home.includes('Basic clinical anaesthesia teaching for new MOs, open to everyone.'));
  const changes = await (await handle(req('/changes', { identity: 'consultant' }), env)).text();
  for (const old of Object.keys(OLD)) assert.ok(!changes.includes(`/${old}`), old);
  const visible = env.DB.raw.prepare("SELECT p.slug, p.title, r.id FROM revisions r JOIN pages p ON p.id = r.page WHERE p.slug <> 'baby-mo'").all();
  for (const { slug, title, id } of visible) {
    const links = [...changes.matchAll(new RegExp(`href="/${slug}/rev/${id}(?![0-9])`, 'g'))];
    assert.equal(links.length, 1, `${slug} revision ${id}`);
    assert.ok(changes.includes(title.replace('&', '&amp;')), title);
  }
  assert.equal([...changes.matchAll(/href="\/[a-z-]+\/rev\/\d+/g)].length, visible.length);
});

test('a tapped link to a heading on an old address is left to the browser; other links are the router\'s', () => {
  assert.deepEqual([...OLD_ADDRESSES].sort(), [...RETIRED.keys()].sort());
  const tapped = (to) => {
    const u = new URL(to, `${ORIGIN}/work/rev/3`);
    const attrs = {};
    const a = {
      hash: u.hash, origin: u.origin, pathname: u.pathname, ownerDocument: { location: { origin: ORIGIN } },
      setAttribute: (k, v) => { attrs[k] = v; },
    };
    loadWhole({ target: { closest: () => a } });
    return attrs['data-route'] === 'off';
  };
  for (const from of Object.keys(OLD)) {
    for (const to of [`/${from}#a`, `../../${from}#a`, `${ORIGIN}/${from}?x=1#a`, `/${from}/rev/1#a`]) assert.equal(tapped(to), true, to);
    assert.equal(tapped(`/${from}`), false, from); // no heading: the part's 401 sends this one on
  }
  for (const other of ['/junior-notes#a', '/ac#junior', '#junior', 'https://example.com/junior#a', '/start/junior#a']) {
    assert.equal(tapped(other), false, other);
  }
  // the text is stored and drawn as written
  assert.ok(renderGuideMarkdown('[x](/junior#a)').includes('href="/junior#a"'));
});

// sessionStorage, as far as moveDrafts uses it
function store(entries) {
  const m = new Map(Object.entries(entries));
  return {
    m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
}
const KEYS = { PREFIX: 'guides-draft:', PENDING: 'guides-pending' };

test('unsaved text under a renamed address moves to the new one, and a save refused there is reported', () => {
  assert.deepEqual(RENAMED, Object.fromEntries([...RETIRED].filter(([from]) => from !== 'baby-mo')));
  const s = store({
    'guides-draft:7:junior:all': 'a', 'guides-draft:7:new-mo:2': 'b', 'guides-draft:7:ac:all': 'c',
    'guides-draft:8:junior:all': 'another member', 'guides-pending': 'guides-draft:7:new-mo:2',
  });
  assert.deepEqual(moveDrafts(s, KEYS, '7'), { href: '/start/edit?section=2', moved: true });
  assert.deepEqual(Object.fromEntries(s.m), {
    'guides-draft:7:work:all': 'a', 'guides-draft:7:start:2': 'b', 'guides-draft:7:ac:all': 'c',
    'guides-draft:8:junior:all': 'another member', 'guides-pending': 'guides-draft:7:new-mo:2',
  });
  // newer text already at the new address is kept, and the old one waits
  const both = store({ 'guides-draft:7:junior:all': 'old', 'guides-draft:7:work:all': 'new', 'guides-pending': 'guides-draft:7:junior:all' });
  assert.deepEqual(moveDrafts(both, KEYS, '7'), { href: '/work/edit', moved: false });
  assert.equal(both.getItem('guides-draft:7:work:all'), 'new');
  assert.equal(both.getItem('guides-draft:7:junior:all'), 'old');
  // no save on its way: moved quietly; signed out: left alone
  assert.equal(moveDrafts(store({ 'guides-draft:7:junior:all': 'a' }), KEYS, '7'), null);
  const out = store({ 'guides-draft:7:junior:all': 'a' });
  assert.equal(moveDrafts(out, KEYS, ''), null);
  assert.equal(out.getItem('guides-draft:7:junior:all'), 'a');
});
