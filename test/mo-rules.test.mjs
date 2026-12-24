// The handbook's own writing rules on /edit-mo (Preview and Submit, topic and field), and the drawn preview of a topic.
// The last tests compare with a checkout of NTF-Anaesthesia/mo (MO_REPO, else $STEPRUN_SCRATCH/mo-ref); they are skipped
// where there is none. Its text is only read, never copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { handle } from '../src/app.js';
import { checkTopicBlocks } from '../src/content-rules.js';
import { loadMoTopic, markdownToBlocks } from '../src/mo-topic.js';
import { req, testEnv } from './helpers.mjs';
import { fetchMoModule, MO_SRC } from './mo-fixture.mjs';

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

test('all 48 handbook topics load, pass the rules, and take an edit in apply-edit (dryRun)', { skip }, async () => {
  const read = async (id) => readFileSync(path.join(guide, 'js/content', `${id}.js`), 'utf8');
  const topics = [];
  for (const file of readdirSync(path.join(guide, 'js/content')).filter((f) => f !== 'index.js')) {
    const id = file.replace(/\.js$/, '');
    const module = (await import(path.join(guide, 'js/content', file))).default;
    for (const t of module.topics) topics.push({ src: `${id}/${t.id}`, blocks: t.blocks });
  }
  assert.equal(topics.length, 48);
  const applyEdit = (request) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(guide, 'tools/apply-edit.mjs'), '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', () => { try { resolve(JSON.parse(out)); } catch { reject(new Error(out)); } });
    child.stdin.end(JSON.stringify(request));
  });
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
