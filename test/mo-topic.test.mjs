// Whole-topic edits of the MO handbook: the literal parser, the Markdown codec, and /edit-mo?mode=topic. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle, PART } from '../src/app.js';
import { blocksToMarkdown, fetchMoModule as fetchLive, loadMoTopic, markdownToBlocks, MAX_MO_MODULE_BYTES, parseModule, validTopicSrc } from '../src/mo-topic.js';
import { moTopicBlocksError } from '../src/mo-edits.js';
import { PRIVATE, req, testEnv } from './helpers.mjs';
import { fetchMoModule, MO_SOURCE, MO_SRC } from './mo-fixture.mjs';

const load = (source) => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`).then((m) => m.default);
const rejected = { code: 'rejected' };

// ---- the parser

test('parseModule reads a module as JavaScript itself does', async () => {
  const sources = [
    MO_SOURCE,
    'export default {}',
    'export default { a: [1, -2.5, 1e3, 0, true, false, null,], "b": \'x\', $c: {}, /* c */ d: [[], {}] } // end',
    String.raw`export default { a: '\n\t\b\v\f\r\0\\\'\"\q', b: "\x41\u0042\u{1F600}\u{43}", c: 'one\
two', e: '\0a' };`,
    'export default { d: `raw $ {x} \\${y} \\` $` }',
    'export default { a: `line\r\nnext\rlast`, b: "cont\\\r\ninued" }',
  ];
  for (const source of sources) assert.deepStrictEqual(parseModule(source), await load(source), source);
});

test('parseModule refuses anything but plain literals', () => {
  globalThis.moRan = false;
  for (const body of [
    '{ a: (globalThis.moRan = true) }', '{ a: x }', '{ a: undefined }', '{ a: `${1}` }', '{ [a]: 1 }', '{ a() {} }', '{ get a() { return 1 } }',
    '{ ...a }', '{ a: 1, a: 2 }', '{ __proto__: {} }', '{ "__proto__": {} }', '{ a: 1 + 1 }', '{ a: /x/ }', '{ a: 01 }', '[]', '"text"',
    '{}; globalThis.moRan = true', '{ a: 1', '{ a: [1,,2] }', String.raw`{ a: '\1' }`, String.raw`{ a: '\01' }`, String.raw`{ a: '\u12' }`,
    String.raw`{ a: '\xz' }`, String.raw`{ a: '\u{110000}' }`, "{ a: 'open }", `{ a: ${'['.repeat(5000)}`,
  ]) assert.throws(() => parseModule(`export default ${body}`), rejected, body.slice(0, 60));
  assert.throws(() => parseModule("import x from 'y'; export default {}"), rejected);
  assert.throws(() => parseModule('<!doctype html>'), rejected);
  assert.equal(globalThis.moRan, false);
});

test('no source file evaluates code', () => {
  for (const file of ['mo-topic.js', 'topic-md.js', 'mo-edits.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), /\beval\(|new Function|\bimport\(/, file);
  }
});

// ---- the codec

const topic = () => loadMoTopic(MO_SRC, fetchMoModule);

test('a topic becomes Markdown with locked blocks, and comes back exactly', async () => {
  const { title, blocks, markdown } = await topic();
  assert.equal(title, 'First made-up topic');
  assert.equal(markdown.replace(/^(:::embed mo-block-\d+)-[0-9a-f]{8} /gm, '$1-HASH '), `:::callout key Key points
- First sample point
- Second sample point
:::

## Sample heading

Plain sample words with **bold** and a [link](https://example.com/known).

:::callout local Sample desk
Ask at the made-up desk.
:::

:::embed mo-block-4-HASH Quiz (1 question)
:::

:::embed mo-block-5-HASH Drug: Sample drug
:::

:::embed mo-block-6-HASH Checklist: Sample checklist
:::

Last sample line.`);
  assert.deepStrictEqual(markdownToBlocks(markdown, blocks), blocks);
});

test('every kind of prose block survives the round trip; what Markdown cannot hold is locked', () => {
  const blocks = [
    { t: 'list', items: ['a', '1. b', '# c'] }, { t: 'list', items: ['d'] }, { t: 'list', items: ['e'], ordered: true },
    { t: 'steps', items: [{ title: 'One', text: 'do it' }, 'two'] },
    { t: 'table', caption: 'Made up', head: ['A', 'B|C'], rows: [['1', '2']], rowHead: true }, { t: 'table', rows: [['x', 'y']] },
    { t: 'details', title: 'More', blocks: [{ t: 'p', text: 'inside' }, { t: 'tool', id: 'sum' }] },
    { t: 'callout', kind: 'stop', items: ['x'] }, { t: 'p', text: 'two  spaces \n and space' }, { t: 'unknown', x: 1 },
  ];
  const md = blocksToMarkdown(blocks);
  assert.match(md, /:::embed mo-block-6-1-[0-9a-f]{8} Calculator: Sum/);
  assert.match(md, /:::embed mo-block-9-[0-9a-f]{8} Locked block: Unknown/);
  assert.deepStrictEqual(markdownToBlocks(md, blocks), blocks);
});

test('markdownToBlocks takes edits and refuses lost locked blocks, forged embeds and bad cards', async () => {
  const { blocks, markdown } = await topic();
  const wrapped = markdownToBlocks(markdown.replace('Last sample line.', ':::callout warn Mind\nLast sample line.\n:::'), blocks);
  assert.deepStrictEqual(wrapped.at(-1), { t: 'callout', kind: 'warn', title: 'Mind', text: 'Last sample line.' });
  assert.deepStrictEqual(wrapped.slice(0, -1), blocks.slice(0, -1));
  const [quiz, drug] = [...markdown.matchAll(/^:::embed (\S+)/gm)].map((m) => m[1]);
  for (const [text, message] of [
    [markdown.replace(/:::embed mo-block-5.*\n:::\n/, ''), /Keep existing locked blocks/],
    [markdown.replace(/:::embed mo-block-4.*\n:::\n/, ''), /Keep existing locked blocks/],
    [markdown.replace(/:::embed mo-block-6.*\n:::\n/, ''), /Keep existing locked blocks/],
    [markdown.replace(drug, drug.replace('-5-', '-7-')), /does not match/],
    [markdown.replace(drug, 'mo-block-5'), /does not match/],
    [markdown.replace(drug, 'mo-block-5-00000000'), /does not match/],
    [markdown.replace(drug, quiz), /used twice/],
    [`${markdown}\n\n:::callout tip\n## No\n:::`, /A card can hold/],
    [`${markdown}\n\n:::callout tip\nopen`, /missing its closing/],
  ]) assert.throws(() => markdownToBlocks(text, blocks), (e) => e.code === 'rejected' && message.test(e.message));
});

// ---- the live module

test('the live module is asked for afresh, by its own address only', async () => {
  const calls = [];
  const answer = (status) => async (url, init) => { calls.push([url, init]); return new Response(status === 200 ? MO_SOURCE : null, { status }); };
  assert.equal(await fetchLive('sample', { fetch: answer(200) }), MO_SOURCE);
  const [[url, init]] = calls;
  assert.equal(url, 'https://mo.anantf.com/guide/js/content/sample.js');
  assert.equal(init.headers['Cache-Control'], 'no-store');
  assert.deepEqual(init.cf, { cacheTtl: 0 });
  assert.equal(await fetchLive('sample', { fetch: answer(404) }), null);
  await assert.rejects(fetchLive('sample', { fetch: answer(302) }), /302/);
});

test('a topic must be one module and one topic', async () => {
  for (const src of ['sample/first-topic', 'a-1/b-2']) assert.ok(validTopicSrc(src), src);
  for (const src of ['', 'sample', 'sample/', '/x', 'a/b/c', '../x/y', 'A/b', 'a/b#0/text', 'a/b\n', 'a.b/c', 'a/b?x', null, undefined]) {
    assert.ok(!validTopicSrc(src), String(src));
  }
  const missing = { code: 'missing' };
  await assert.rejects(loadMoTopic('sample/none', fetchMoModule), missing);
  await assert.rejects(loadMoTopic('none/none', fetchMoModule), missing);
  await assert.rejects(loadMoTopic('other/first-topic', async () => MO_SOURCE), missing, 'the module says it is another one');
  await assert.rejects(loadMoTopic(MO_SRC, async () => MO_SOURCE.replace('second-topic', 'first-topic')), missing, 'twins');
  await assert.rejects(loadMoTopic(MO_SRC, async () => { throw new Error('down'); }), { code: 'unavailable' });
  await assert.rejects(loadMoTopic(MO_SRC, async () => 'export default run()'), { code: 'unavailable' });
});

const shaped = (topics) => `export default { id: 'sample', topics: ${topics} }`;
const MALFORMED = {
  'not a module': '<!doctype html>',
  'cut short': MO_SOURCE.slice(0, 400),
  'no topics': "export default { id: 'sample' }",
  'topics not a list': shaped("{ id: 'first-topic' }"),
  'no blocks': shaped("[{ id: 'first-topic' }]"),
  'blocks not a list': shaped("[{ id: 'first-topic', blocks: { length: 1 } }]"),
  'a null block': shaped("[{ id: 'first-topic', blocks: [null] }]"),
  'a text block': shaped("[{ id: 'first-topic', blocks: ['words'] }]"),
  'a list block': shaped("[{ id: 'first-topic', blocks: [[]] }]"),
  'blocks in a folded section': shaped("[{ id: 'first-topic', blocks: [{ t: 'details', title: 'More', blocks: 'abc' }] }]"),
  'a field of the wrong kind': shaped("[{ id: 'first-topic', blocks: [{ t: 'compare', cols: [null] }] }]"),
  'an empty block object': shaped("[{ id: 'first-topic', blocks: [{}] }]"),
  'a paragraph with non-string text': shaped("[{ id: 'first-topic', blocks: [{ t: 'p', text: 42 }] }]"),
  'a drug block without an id': shaped("[{ id: 'first-topic', blocks: [{ t: 'drug' }] }]"),
  'an unknown block type': shaped("[{ id: 'first-topic', blocks: [{ t: 'made-up', text: 'x' }] }]"),
};

test('a malformed module is unavailable, never a TypeError', async () => {
  for (const [name, source] of Object.entries(MALFORMED)) {
    await assert.rejects(loadMoTopic(MO_SRC, async () => source), { code: 'unavailable' }, name);
  }
});

/** An endless body in 64 KB chunks, counting what was read and whether it was cancelled. */
function endless(headers) {
  const seen = { bytes: 0, cancelled: false };
  const body = new ReadableStream({
    pull(c) { seen.bytes += 65536; c.enqueue(new Uint8Array(65536).fill(32)); },
    cancel() { seen.cancelled = true; },
  }, { highWaterMark: 0 });
  return { seen, fetch: async () => new Response(body, { headers }) };
}

test('a module is read up to its byte cap and no further', async () => {
  const streamed = endless();
  await assert.rejects(fetchLive('sample', { fetch: streamed.fetch }), /over 524288 bytes/);
  assert.deepEqual(streamed.seen, { bytes: MAX_MO_MODULE_BYTES + 65536, cancelled: true });
  const declared = endless({ 'Content-Length': String(MAX_MO_MODULE_BYTES + 1) });
  await assert.rejects(fetchLive('sample', { fetch: declared.fetch }), /over 524288 bytes/);
  assert.deepEqual(declared.seen, { bytes: 0, cancelled: true });
  // the cap itself is allowed, and a character split between chunks is put together
  const whole = new TextEncoder().encode('\u4e2d'.padEnd(MAX_MO_MODULE_BYTES - 2));
  const chunks = [whole.slice(0, 1), whole.slice(1)];
  const split = new ReadableStream({ pull(c) { if (chunks.length) c.enqueue(chunks.shift()); else c.close(); } });
  assert.equal(await fetchLive('sample', { fetch: async () => new Response(split) }), '\u4e2d'.padEnd(MAX_MO_MODULE_BYTES - 2));
  await assert.rejects(fetchLive('sample', { fetch: async () => new Response(new Uint8Array([0xff])) }));
  await assert.rejects(fetchLive('sample', { fetch: async () => new Response(null) }), /empty/);
});

// ---- the screens

const env = (over = {}) => testEnv({ fetchMoModule, ...over });
const topicPath = (src = MO_SRC) => '/edit-mo?' + new URLSearchParams({ mode: 'topic', page: 'First made-up topic', src });
const rows = (e) => e.DB.raw.prepare('SELECT * FROM mo_edits ORDER BY id').all();
const post = (e, identity, form, { path = '/edit-mo', headers } = {}) => handle(req(path, { identity, method: 'POST', form, headers }), e);
const text = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const boxOf = (html) => text(/<textarea[^>]*data-wiki-editor="topic"[^>]*>\n([\s\S]*?)<\/textarea>/.exec(html)[1]);
const oldOf = (html) => text(/name="old_text" value="([^"]*)"/.exec(html)[1]);
async function formFor(over = {}) {
  const { markdown } = await topic();
  // a browser sends a form's line ends as CRLF
  return { mode: 'topic', page: 'First made-up topic', src: MO_SRC, old_text: markdown.replace(/\n/g, '\r\n'),
    new_text: markdown.replace('Last sample line.', 'New last line.'), note: 'Synthetic note', action: 'submit', ...over };
}

test('topic mode is closed to everyone but admins and MO editors, and nothing is fetched or stored for them', async () => {
  let fetched = 0;
  const e = env({ DB: undefined, fetchMoModule: async () => { fetched++; return MO_SOURCE; } });
  for (const identity of ['signedout', 'none', 'resident', 'consultant', 'handbookeditor']) {
    for (const prefix of ['', PART]) {
      const status = identity === 'signedout' && prefix ? 401 : 403;
      const got = await handle(req(prefix + topicPath(), { identity }), e);
      assert.equal(got.status, status, identity);
      assert.doesNotMatch(await got.text(), /sample point/i);
      assert.equal((await post(e, identity, await formFor(), { path: `${prefix}/edit-mo` })).status, status, identity);
    }
  }
  assert.equal(fetched, 0);
});

test('GET mode=topic: the form holds the live topic, for a page and a part', async () => {
  const { markdown } = await topic();
  for (const identity of ['moeditor', 'admin']) {
    for (const prefix of ['', PART]) {
      const res = await handle(req(prefix + topicPath(), { identity }), env());
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Cache-Control'), PRIVATE);
      const html = await res.text();
      assert.equal(boxOf(html), markdown);
      assert.equal(oldOf(html), markdown);
      assert.match(html, /<input type="hidden" name="mode" value="topic">/);
      assert.ok(html.includes('Approved new words are published by design; the free note and who sent it never are.'));
      assert.doesNotMatch(html, / style="|<script(?![^>]*\bsrc=)/);
    }
  }
});

test('GET mode=topic: a bad address, a missing topic, a handbook that is down, an unknown mode', async () => {
  for (const src of ['sample', 'sample/first-topic#2/text', '../secret/x', 'https://example.com/x']) {
    assert.equal((await handle(req(topicPath(src), { identity: 'admin' }), env({ fetchMoModule: () => assert.fail('fetched') }))).status, 400, src);
  }
  assert.equal((await handle(req(topicPath('sample/none'), { identity: 'admin' }), env())).status, 404);
  assert.equal((await handle(req(topicPath(), { identity: 'admin' }), env({ fetchMoModule: async () => { throw new Error('down'); } }))).status, 503);
  assert.equal((await handle(req('/edit-mo?mode=other&page=x&src=sample/x&quote=x', { identity: 'admin' }), env())).status, 400);
  assert.equal((await post(env(), 'admin', await formFor({ mode: 'other' }))).status, 400);
});

test('an oversized, timed-out or malformed module is a 503 on GET and POST, and nothing is stored', async () => {
  const form = await formFor();
  const timeout = async () => new Response(new ReadableStream({ pull(c) { c.error(new DOMException('Timed out', 'TimeoutError')); } }));
  const loaders = [
    () => (id) => fetchLive(id, { fetch: endless().fetch }), () => (id) => fetchLive(id, { fetch: timeout }),
    ...Object.values(MALFORMED).map((source) => () => async () => source),
  ];
  for (const loader of loaders) {
    const e = env({ fetchMoModule: loader() });
    assert.equal((await handle(req(topicPath(), { identity: 'admin' }), e)).status, 503);
    const res = await post(e, 'admin', form);
    assert.equal(res.status, 503);
    assert.equal(boxOf(await res.text()), form.new_text);
    assert.deepEqual(rows(e), []);
  }
});

test('a topic edit is stored with its mode: waiting from an editor, approved from an admin', async () => {
  const e = env();
  const { markdown } = await topic();
  for (const [identity, status] of [['moeditor', 'waiting'], ['admin', 'approved']]) {
    const res = await post(e, identity, await formFor());
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('Location'), 'https://guides.anantf.com/edit-mo/queue');
    const row = rows(e).at(-1);
    assert.deepEqual([row.mode, row.status, row.src, row.note], ['topic', status, MO_SRC, 'Synthetic note']);
    assert.equal(row.old_text, markdown, 'byte for byte what apply-edit makes of the topic');
    assert.equal(row.new_text, markdown.replace('Last sample line.', 'New last line.'));
  }
  const quote = JSON.stringify('Old words');
  assert.equal((await post(e, 'moeditor', { page: 'x', src: 'sample/first-topic#2/text', quote, new_text: 'New words' })).status, 303);
  assert.equal(rows(e).at(-1).mode, 'field');
  const queue = await (await handle(req('/edit-mo/queue', { identity: 'moeditor' }), e)).text();
  assert.deepEqual([...queue.matchAll(/<summary><span class="[^"]*">(\w+)<\/span>/g)].map((m) => m[1]), ['Field', 'Topic', 'Topic']);
});

test('Preview shows the cards and the diff, and stores nothing', async () => {
  const e = env();
  const res = await post(e, 'moeditor', await formFor({ action: 'preview' }), { path: `${PART}/edit-mo` });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<ins[^>]*>.*New.*<\/ins>/);
  assert.match(boxOf(html), /New last line\.$/);
  assert.deepEqual(rows(e), []);
});

test('a refused topic edit gives the form back with the reason and the typed text', async () => {
  const e = env();
  const { markdown } = await topic();
  const cases = [
    [`${markdown}\n\n<b>tag</b>`, /HTML tags/],
    [`${markdown}\n\nhttp://example.com/new`, /new HTTP/],
    [`${markdown}\n\n[x](https://example.com/new)`, /new HTTP/],
    [`${markdown}\n\n\\<b>hidden`, /HTML tags/],
    [`${markdown}\n\nhttps\\://example.com/hidden`, /new HTTP/],
    [`${markdown}\n\nbell \x07`, /control characters/],
    [markdown.replace(/:::embed mo-block-4.*\n:::\n/, ''), /Keep existing locked blocks/],
    [markdown.replace(/:::embed mo-block-6.*\n:::\n/, ''), /Keep existing locked blocks/],
    [markdown.replace(/:::embed mo-block-5.*\n:::\n/, ''), /Keep existing locked blocks/],
    [`${markdown}\n\n:::embed mo-block-99 Forged\n:::`, /does not match any block/],
    [`${markdown}\n\n:::callout tip\n## No\n:::`, /A card can hold/],
    ['', /at least one block/],
    ['x'.repeat(64001), /length/],
  ];
  for (const [new_text, reason] of cases) {
    for (const action of ['submit', 'preview']) {
      const res = await post(e, 'admin', await formFor({ new_text, action }));
      // Preview draws the text with its problems; only a text too long to draw is refused there too
      assert.equal(res.status, action === 'submit' || new_text.length > 64000 ? 400 : 200, String(reason));
      const html = await res.text();
      assert.match(/<div class="guide-error" role="alert">([\s\S]*?)<\/div>/.exec(html)[1], reason);
      assert.equal(boxOf(html), new_text);
      assert.equal(oldOf(html), markdown);
      assert.ok(html.includes('Synthetic note'));
    }
  }
  assert.deepEqual(rows(e), []);
});

test('a topic edit against a changed topic, or with the handbook down, stores nothing and keeps the text', async () => {
  const form = await formFor();
  for (const [fetch, status] of [
    [async () => MO_SOURCE.replace('Sample heading', 'Changed heading'), 409],
    [async () => { throw new Error('down'); }, 503], [async () => null, 404],
  ]) {
    const e = env({ fetchMoModule: fetch });
    const res = await post(e, 'admin', form);
    assert.equal(res.status, status);
    assert.equal(boxOf(await res.text()), form.new_text);
    assert.deepEqual(rows(e), []);
  }
  // an old text made up to smuggle a new link in
  const e = env();
  const old_text = `${form.old_text}\nhttps://example.com/forged`;
  assert.equal((await post(e, 'admin', { ...form, old_text, new_text: `${form.new_text}\n\nhttps://example.com/forged` })).status, 409);
  assert.deepEqual(rows(e), []);
});

test('quizzes that swap or change upstream make the edit stale, though their labels stay the same', async () => {
  const quiz = (q) => `{ t: 'quiz', id: 'made-up', items: [{ q: '${q}', options: ['Yes', 'No'], answer: 0, explain: 'Made up.' }] }`;
  const source = (...qs) => shaped(`[{ id: 'first-topic', blocks: [{ t: 'p', text: 'Intro.' }, ${qs.map(quiz)}] }]`);
  const { markdown } = await loadMoTopic(MO_SRC, async () => source('One?', 'Two?'));
  const form = await formFor({ old_text: markdown, new_text: `${markdown}\n\nMore.` });
  for (const [qs, status] of [[['One?', 'Two?'], 303], [['Two?', 'One?'], 409], [['One?', 'Three?'], 409]]) {
    const e = env({ fetchMoModule: async () => source(...qs) });
    assert.equal((await post(e, 'admin', form)).status, status, String(qs));
    assert.equal(rows(e).length, status === 303 ? 1 : 0);
  }
});

test('topic posts keep the same-site check, and a tab becomes spaces', async () => {
  const e = env();
  for (const headers of [{ Origin: 'https://example.com' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await post(e, 'admin', await formFor(), { headers })).status, 403);
  }
  assert.deepEqual(rows(e), []);
  const { markdown } = await topic();
  assert.equal((await post(e, 'admin', await formFor({ new_text: `${markdown}\n\na\tb` }))).status, 303);
  assert.match(rows(e)[0].new_text, /a {4}b$/, 'the publisher refuses tab characters');
});

test('size: a topic may be 64000 characters in any script; a field stays at 8000', async () => {
  const words = '\u4e2d'.repeat(63990);
  const source = `export default { id: 'big', topics: [{ id: 'one', blocks: [{ t: 'p', text: '${words}' }] }] }`;
  const e = env({ fetchMoModule: async () => source });
  const form = { mode: 'topic', page: 'Big', src: 'big/one', old_text: words, new_text: `${words}!` };
  assert.equal((await post(e, 'admin', form)).status, 303);
  const field = { page: 'x', src: 'x', quote: '"x"' };
  assert.equal((await post(e, 'admin', { ...field, new_text: 'x'.repeat(8001) })).status, 400);
  assert.equal((await post(e, 'admin', { ...field, new_text: 'x'.repeat(300_001) })).status, 413);
  assert.equal(rows(e).length, 1);
});

test('moTopicBlocksError lets through only what the topic already said', () => {
  const old = [{ t: 'p', text: 'a <b>tag' }];
  assert.equal(moTopicBlocksError('', old, old), '');
  assert.match(moTopicBlocksError('', old, [{ t: 'p', text: 'another <b>tag' }]), /HTML/);
  assert.equal(moTopicBlocksError('', old, [{ t: 'p', text: 'MAP <baseline' }, { t: 'p', text: 'then a -> b' }]), '', 'each text is read on its own');
});

test('migration 0008: edits stored before it are field edits', () => {
  const db = new DatabaseSync(':memory:');
  const run = (f) => db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  db.exec('CREATE TABLE pages (id INTEGER PRIMARY KEY)');
  run('0007_edit_tag_and_mo_edits.sql');
  db.exec("INSERT INTO mo_edits (page, src, old_text, new_text, status, by_member, by_email, created, updated) VALUES ('p', 's', 'o', 'n', 'waiting', 1, 'x@example.com', 1, 1)");
  run('0008_mo_edits_mode.sql');
  assert.equal(db.prepare('SELECT mode FROM mo_edits').get().mode, 'field');
});
