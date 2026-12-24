// The handbook's own writing rules on /edit-mo (Preview and Submit, topic and field), and the drawn preview of a topic.
// The last tests compare with a checkout of NTF-Anaesthesia/mo (MO_REPO, else $STEPRUN_SCRATCH/mo-ref); they are skipped
// where there is none. Its text is only read, never copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { handle } from '../src/app.js';
import { checkTopicBlocks } from '../src/content-rules.js';
import { loadMoTopic, markdownToBlocks } from '../src/mo-topic.js';
import { req, testEnv } from './helpers.mjs';
import { fetchMoModule, MO_SOURCE, MO_SRC } from './mo-fixture.mjs';

const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const boxOf = (html) => plain(/<textarea[^>]*name="new_text"[^>]*>\n([\s\S]*?)<\/textarea>/.exec(html)[1]);
const alertOf = (html) => plain(/<div class="guide-error" role="alert">([\s\S]*?)<\/div>/.exec(html)?.[1] || '');
const previewOf = (html) => html.split('id="preview">')[1] || '';
const rows = (e) => e.DB.raw.prepare('SELECT * FROM mo_edits').all();
const env = () => testEnv({ fetchMoModule });
const { markdown } = await loadMoTopic(MO_SRC, fetchMoModule);

const post = async (e, form) => {
  const res = await handle(req('/edit-mo', { identity: 'moeditor', method: 'POST', form: { note: 'Synthetic note', ...form } }), e);
  return { status: res.status, html: await res.text() };
};
const MODES = {
  topic: (e, words, action) => post(e, { mode: 'topic', page: 'First made-up topic', src: MO_SRC, old_text: markdown, new_text: `${markdown}\n\n${words}`, action }),
  field: (e, words, action) => post(e, { page: 'Sample', src: 'sample/first-topic#2/text', quote: '"Old words"', new_text: words, action }),
};

const TABLE5 = '| A | B | C | D | E |\n| --- | --- | --- | --- | --- |\n| 1 | 2 | 3 | 4 | 5 |';
const BAD = [
  ['Run at 10 mL/hr', /mL\/hr.*\/h not \/hr/], ['Give 50 µg', /µg.*mcg/], ['Watch for hemorrhage', /haemorrh/], ['Ask Dr Tan', /personal name.*Dr Tan/],
  ['Call 91234567.', /phone number.*91234567/], ['Well done \u{1F600}', /emoji/], ['One ` alone', /unpaired backtick/], ['One ** alone', /unpaired \*\*/],
  ['See [guides](/guides)', /link format not allowed: \/guides/], ['Write [here](mailto:a@example.com)', /link format not allowed: mailto:/],
  ['~~old dose~~ new dose', /strikethrough/i], ['<details open>more', /HTML/], ['A <b>bold</b> word', /HTML/],
];

for (const [mode, send] of Object.entries(MODES)) {
  const cases = [...BAD, ...(mode === 'topic'
    ? [[TABLE5, /5 columns/], ['Dash \\&#8211; here', /garbled character/], ['Some *slanted* words', /Remove italics/],
      [':::details More\nRun at 10 mL/hr\n:::', /Block 9 \(folded section\), block 1 \(paragraph\): .*mL\/hr/]]
    : [['Dash &#8211; here', /garbled character/]])];

  test(`${mode}: what the handbook refuses is said at once, on Submit and on Preview, and the text is kept`, async () => {
    for (const [words, reason] of cases) {
      const e = env();
      const submitted = await send(e, words, 'submit');
      assert.equal(submitted.status, 400, words);
      assert.match(alertOf(submitted.html), reason, words);
      assert.ok(!submitted.html.includes('id="preview"'), 'no preview after Submit');

      const preview = await send(e, words, 'preview');
      assert.equal(preview.status, 200, words);
      assert.match(alertOf(previewOf(preview.html)), reason, `${words}: said above the preview`);
      assert.match(previewOf(preview.html), /<ins/, 'the diff is there too');

      for (const { html } of [submitted, preview]) {
        assert.ok(boxOf(html).endsWith(words), `${words}: kept in the box`);
        assert.ok(html.includes('Synthetic note'));
        assert.equal(html.match(/role="alert"/g).length, 1);
      }
      assert.deepEqual(rows(e), [], words);
    }
  });

  test(`${mode}: comparisons and allowed links pass`, async () => {
    for (const words of ['MAP <baseline', 'pH <7.2 or HR >100', 'MAP <baseline and HR >100', 'Give 50 mcg at 10 mL/h', 'See [this](#/learn/sample/first-topic)']) {
      const e = env();
      const preview = await send(e, words, 'preview');
      assert.equal(preview.status, 200, words);
      assert.equal(alertOf(preview.html), '', words);
      assert.equal((await send(e, words, 'submit')).status, 303, words);
      assert.equal(rows(e).length, 1, words);
    }
  });
}

// Every control character there is, inside a line.
const CONTROLS = [...Array(0x20).keys(), ...Array.from({ length: 0x21 }, (_, i) => 0x7f + i)].map((n) => String.fromCharCode(n));
const hex = (s) => JSON.stringify(s).replace(/[\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16)}`);

for (const [mode, send] of Object.entries(MODES)) {
  test(`${mode}: a tab is saved as four spaces, and no control character but a line break is saved`, async () => {
    const saved = { '\t': 'Synthetic    text.', '\n': 'Synthetic\ntext.', '\r': 'Synthetic\ntext.' };
    for (const c of CONTROLS) {
      const words = `Synthetic${c}text.`;
      const e = env();
      const { status, html } = await send(e, words, 'submit');
      if (saved[c]) {
        assert.equal(status, 303, hex(c));
        assert.equal(rows(e).length, 1, hex(c));
        assert.ok(rows(e)[0].new_text.endsWith(saved[c]), hex(c));
        assert.doesNotMatch(rows(e)[0].new_text, /[^\P{Cc}\n]/u, hex(c));
      } else {
        assert.equal(status, 400, hex(c));
        assert.match(alertOf(html), /control characters/, hex(c));
        assert.ok(boxOf(html).endsWith(words), `${hex(c)}: kept in the box`);
        assert.deepEqual(rows(e), [], hex(c));
      }
    }
  });
}

test('all problems of a text are listed, in words', async () => {
  const { html } = await MODES.topic(env(), 'Ask Dr Tan\n\nRun at 10 mL/hr', 'submit');
  assert.match(alertOf(html), /2 things to put right.*<li>Block 9 \(paragraph\): personal name.*<li>Block 10 \(paragraph\): spelling/s);
  const many = await MODES.topic(env(), Array(30).fill('Run at 10 mL/hr').map((x, i) => `${x} ${i}`).join('\n\n'), 'submit');
  assert.match(alertOf(many.html), /30 things.*And 10 more\./s);
});

test('a topic Preview draws the cards, with no inline style, then the diff', async () => {
  const words = [':::callout local\nMade-up local words.\n:::', ':::callout warn Mind this\nMade-up caution.\n:::', ':::details More\nFolded words.\n:::',
    ':::steps\n1. First step\n2. Second step\n:::', '| A | B |\n| :-- | --: |\n| 1 | 2 |',
    'See [this](#/learn/sample) and [that](../qbank/).'].join('\n\n');
  const { status, html } = await MODES.topic(env(), words, 'preview');
  assert.equal(status, 200);
  assert.equal(alertOf(html), '');
  const drawn = previewOf(html);
  assert.match(drawn, /wk-callout--local" role="note">\s*<p class="wk-callout-t">At NTFGH<\/p>\s*<p>Made-up local words\./);
  assert.match(drawn, /wk-callout-t">Mind this</);
  assert.match(drawn, /<details class="wk-details"/);
  assert.match(drawn, /class="wk-steps"/);
  assert.match(drawn, /class="wk-embed"[^>]*><p class="wk-embed-t">Quiz \(1 question\)/);
  // links lead to the handbook, in a tab of their own: the box keeps its text
  assert.ok(drawn.includes('<a target="_blank" href="https://mo.anantf.com/guide/#/learn/sample">'));
  assert.ok(drawn.includes('<a target="_blank" href="https://mo.anantf.com/guide/../qbank/">'));
  assert.ok(drawn.indexOf('wk-callout') < drawn.indexOf('What changed') && drawn.indexOf('What changed') < drawn.indexOf('<ins'));
  assert.doesNotMatch(html, /\sstyle=|<style|<script(?![^>]*\bsrc=)/);
});

test('Preview draws HTML in the text as text', async () => {
  const { html } = await MODES.topic(env(), '<img src=x onerror=alert(1)>', 'preview');
  assert.ok(!html.includes('<img'));
  assert.match(alertOf(html), /HTML/);
});

test('content-rules.js and topic-md.js run in a Worker: no Node or browser module', () => {
  for (const f of ['content-rules.js', 'topic-md.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'), /^\s*import\b|\bimport\(|\brequire\(|\bprocess\.|node:/m, f);
  }
});

// ---- against the handbook itself

const MO = process.env.MO_REPO || (process.env.STEPRUN_SCRATCH ? path.join(process.env.STEPRUN_SCRATCH, 'mo-ref') : '');
const skip = process.env.MO_REPO || existsSync(MO) ? false : 'no checkout of NTF-Anaesthesia/mo (set MO_REPO)';
const guide = path.join(MO, 'mo/guide');

test('topic-md.js and content-rules.js are the handbook\'s, byte for byte', { skip }, () => {
  for (const f of ['topic-md.js', 'content-rules.js']) {
    assert.ok(readFileSync(new URL(`../src/${f}`, import.meta.url)).equals(readFileSync(path.join(guide, 'js', f))), f);
  }
});

const applyEdit = (request, root = guide) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(root, 'tools/apply-edit.mjs'), '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => { out += d; });
  child.on('error', reject);
  child.on('close', () => { try { resolve(JSON.parse(out)); } catch { reject(new Error(out)); } });
  child.stdin.end(JSON.stringify(request));
});

// The handbook's own apply-edit, beside the made-up module only.
function sampleGuide(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'guides-mo-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of ['tools/apply-edit.mjs', 'js/content-rules.js', 'js/md.js', 'js/topic-md.js']) cpSync(path.join(guide, f), path.join(root, f));
  mkdirSync(path.join(root, 'js/content'));
  writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(root, 'js/content/sample.js'), MO_SOURCE);
  return root;
}

test('whatever control character is sent, apply-edit (dryRun) takes every edit that was saved', { skip }, async (t) => {
  const root = sampleGuide(t);
  const FIELD = { src: `${MO_SRC}#7/text`, oldText: 'Last sample line.' };
  // the dry run does refuse what must never be saved
  for (const c of ['\t', '\x0b', '\x0c', '\x7f']) {
    for (const request of [{ ...FIELD, newText: `Synthetic${c}text.` },
      { mode: 'topic', src: MO_SRC, oldText: markdown, newText: `${markdown}\n\nSynthetic${c}text.` }]) {
      const res = await applyEdit({ ...request, dryRun: true }, root);
      assert.equal(res.error?.message, 'newText contains an HTML tag or control character.', hex(c));
    }
  }

  const sendField = (e, words) => post(e, { page: 'Sample', src: FIELD.src, quote: JSON.stringify(FIELD.oldText), new_text: words, action: 'submit' });
  const shapes = [...CONTROLS, '\r\n', '\t\t'].map((c) => `Synthetic${c}text.`);
  const jobs = [
    ...[...shapes, '\tSynthetic text.\t'].map((words) => [sendField, words]),
    ...[...shapes, '\tSynthetic text.\t', '- One\titem\n-\tTwo', ':::callout local\nMade-up\twords.\n:::', '| A\t| B |\n| --- | --- |\n| 1\t| 2 |']
      .map((words) => [MODES.topic, words]),
  ];
  let taken = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) {
      const [send, words] = jobs.pop();
      const e = env();
      await send(e, words, 'submit');
      for (const { mode, src, old_text: oldText, new_text: newText } of rows(e)) {
        const res = await applyEdit({ mode, src, oldText, newText, dryRun: true }, root);
        assert.equal(res.ok, true, `${mode} ${hex(words)}: ${JSON.stringify(res)}`);
        assert.equal(res.changed, true);
        taken += 1;
      }
    }
  }));
  // tab, \n, \r, \r\n, two tabs and tabs at the ends, in both modes; and the three topic blocks
  assert.equal(taken, 15);
});

test('all 48 handbook topics load, pass the rules, and take an edit in apply-edit (dryRun)', { skip }, async () => {
  const read = async (id) => readFileSync(path.join(guide, 'js/content', `${id}.js`), 'utf8');
  const topics = [];
  for (const file of readdirSync(path.join(guide, 'js/content')).filter((f) => f !== 'index.js')) {
    const id = file.replace(/\.js$/, '');
    const module = (await import(path.join(guide, 'js/content', file))).default;
    for (const t of module.topics) topics.push({ src: `${id}/${t.id}`, blocks: t.blocks });
  }
  assert.equal(topics.length, 48);
  const check = async ({ src, blocks }) => {
    const live = await loadMoTopic(src, read);
    assert.deepEqual(live.blocks, blocks, src);
    assert.deepEqual(markdownToBlocks(live.markdown, blocks), blocks, `${src}: round trip`);
    assert.deepEqual(checkTopicBlocks(live.blocks), [], src);
    for (const [newText, changed] of [[live.markdown, false], [`${live.markdown}\n\nMade-up last line, MAP <baseline.`, true]]) {
      assert.deepEqual(await applyEdit({ mode: 'topic', src, oldText: live.markdown, newText, dryRun: true }),
        { ok: true, mode: 'topic', src, dryRun: true, changed, checks: [] }, src);
    }
  };
  // a few at a time: each apply-edit is a process of its own
  await Promise.all(Array.from({ length: 4 }, async () => { while (topics.length) await check(topics.pop()); }));
});
