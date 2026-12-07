// Checks this code against a copy of the live database before a deploy that changes what is read from it: the copy's
// tables match the migrations, and every screen (whole and as a part) answers for every kind of reader without a
// server error, with no text of a page a reader may not read in the answer. Reads the copy only; prints counts, never
// page text. On a maintainer's machine:
//   npx wrangler d1 export guides --remote --output=<scratch>/guides.sql     (outside the repo; delete it after)
//   node tools/d1-copy-check.mjs <scratch>/guides.sql
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/app.js';
import { d1Over, migratedDb } from '../test/d1.mjs';
import { PEOPLE, fakeId, req } from '../test/helpers.mjs';

const dump = process.argv[2];
if (!dump) { console.error('usage: node tools/d1-copy-check.mjs <export.sql>'); process.exit(2); }
// An export lists rows before the tables they point at; keys are checked once it is all in.
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
db.exec(readFileSync(dump, 'utf8'));
let bad = 0;
const fail = (msg) => { bad++; console.log('FAIL', msg); };
const broken = db.prepare('PRAGMA foreign_key_check').all();
if (broken.length) fail(`${broken.length} rows point at rows that are not there`);
db.exec('PRAGMA foreign_keys = ON');

// 1. The tables, columns and indexes match what the migrations make.
const shape = (d) => Object.fromEntries(d.prepare(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('d1_migrations', '_cf_KV', '_cf_METADATA') ORDER BY name",
).all().map(({ name }) => [name, {
  columns: d.prepare(`PRAGMA table_info("${name}")`).all().map((c) => `${c.name} ${c.type} ${c.notnull} ${c.dflt_value} ${c.pk}`),
  indexes: d.prepare(`PRAGMA index_list("${name}")`).all().map((i) => `${i.name} ${i.unique} ` +
    d.prepare(`PRAGMA index_info("${i.name}")`).all().map((c) => c.name).join(',')).sort(),
}]));
const want = shape(migratedDb()), got = shape(db);
if (JSON.stringify(want) !== JSON.stringify(got)) fail(`schema differs from the migrations:\n want ${JSON.stringify(want)}\n got  ${JSON.stringify(got)}`);
const applied = db.prepare("SELECT name FROM sqlite_master WHERE name = 'd1_migrations'").get()
  ? db.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map((r) => r.name) : [];
console.log(`schema: ${Object.keys(got).length} tables match; migrations applied: ${applied.join(', ') || 'none recorded'}`);

// 2. Every screen for every reader. Who may read what is the ladder written out again here, not taken from
// src/levels.js, so a mistake there shows.
const RANK = { open: -1, signedin: 0, resident: 1, senior: 2, consultant: 3 };
const canRead = (who, page) => (!who ? -1 : who.admin ? 3 : who.rank) >= (RANK[page.read_level] ?? 3);
const env = { DB: d1Over(db), ID: fakeId(), ID_ORIGIN: 'https://id.anantf.com' };
const pages = db.prepare("SELECT * FROM pages WHERE space = 'guides' ORDER BY position").all();
const revs = db.prepare('SELECT id, page, body FROM revisions ORDER BY id').all();
// What must not show to a reader who may not read the page: stretches of its saved text, 24 letters or longer.
const snippets = (body) => String(body).split(/[\n|*_#`[\]()<>&"']+/).map((t) => t.trim()).filter((t) => t.length >= 24);
const textOf = new Map(pages.map((p) => [p.id, [...new Set(revs.filter((r) => r.page === p.id).flatMap((r) => snippets(r.body)))]]));
const paths = ['/', '/changes', '/settings', '/no-such-page'];
for (const p of pages) {
  paths.push(`/${p.slug}`, `/${p.slug}/edit`, `/${p.slug}/edit?section=1`, `/${p.slug}/history`);
  for (const r of revs.filter((x) => x.page === p.id)) paths.push(`/${p.slug}/rev/${r.id}`, `/${p.slug}/rev/${r.id}/restore`);
}
const readers = ['signedout', ...Object.keys(PEOPLE)];
let answers = 0;
for (const who of readers) {
  const person = who === 'signedout' ? null : PEOPLE[who];
  const hidden = pages.filter((p) => !canRead(person, p));
  // a stretch also saved in a page he may read is no leak (the first placeholder line is the same everywhere)
  const shown = new Set(pages.filter((p) => canRead(person, p)).flatMap((p) => textOf.get(p.id)));
  for (const path of paths) {
    for (const url of [path, `/_part${path === '/' ? '' : path}`]) {
      const res = await handle(req(url, { identity: who }), env);
      answers++;
      if (res.status >= 500) { fail(`${who} ${url}: ${res.status}`); continue; }
      const html = (await res.text()).replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      for (const p of hidden) {
        const n = textOf.get(p.id).filter((t) => !shown.has(t) && html.includes(t)).length;
        if (n) fail(`${who} ${url}: ${n} stretches of the text of ${p.slug} (${p.read_level}) in the answer`);
      }
    }
  }
}
const locked = pages.filter((p) => p.read_level !== 'open').length;
console.log(`screens: ${answers} answers (${paths.length} addresses x whole and part x ${readers.length} readers) over ` +
  `${pages.length} pages (${locked} locked) and ${revs.length} revisions`);
console.log(bad ? `${bad} problems` : 'ok');
process.exit(bad ? 1 : 0);
