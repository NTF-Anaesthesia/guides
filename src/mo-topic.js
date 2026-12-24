// A whole topic of the MO handbook, for /edit-mo?mode=topic: reads the live content module as data (never as code: no
// eval, no import, so it runs in a Worker) and gives the topic as the Markdown the visual editor takes.
//
// parseModule accepts the same source as literalTree in NTF-Anaesthesia/mo's mo/guide/tools/apply-edit.mjs, and
// topic-md.js is a copy of mo/guide/js/topic-md.js, unchanged: apply-edit compares the stored old text with its own
// Markdown of the topic, so a change there must be copied here.

import { blocksToMarkdown } from './topic-md.js';

export { blocksToMarkdown, markdownToBlocks, proseStrings } from './topic-md.js';

export const MO_GUIDE = 'https://mo.anantf.com/guide/';
export const MO_CONTENT = `${MO_GUIDE}js/content/`;
const TOPIC_SRC = /^([a-z0-9-]+)\/([a-z0-9-]+)$/;
const FETCH_TIMEOUT_MS = 5000;
export const MAX_MO_MODULE_BYTES = 512 * 1024;

export const validTopicSrc = (src) => typeof src === 'string' && TOPIC_SRC.test(src);

const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', v: '\v', f: '\f', 0: '\0' };

/** The value of a string or template literal (no ${}), its quotes included, as JavaScript reads it. */
function stringValue(literal) {
  let body = literal.slice(1, -1);
  if (literal[0] === '`') body = body.replace(/\r\n?/g, '\n');
  return body.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r\n|[\s\S]))/g, (all, point, unit, byte, char, at) => {
    if (point !== undefined) {
      const code = parseInt(point, 16);
      if (code > 0x10ffff) fail('rejected', 'Content module has an invalid string escape.');
      return String.fromCodePoint(code);
    }
    if (unit ?? byte) return String.fromCharCode(parseInt(unit ?? byte, 16));
    if (/^[\r\n\u2028\u2029]/.test(char)) return ''; // a line continued
    // \u and \x without their digits, and octal escapes, are errors in a module
    if (/[ux1-9]/.test(char) || (char === '0' && /[0-9]/.test(body[at + 2] ?? ''))) {
      fail('rejected', 'Content module has an invalid string escape.');
    }
    return Object.hasOwn(ESCAPES, char) ? ESCAPES[char] : char;
  });
}

/** `export default { ... }` made of plain literals -> its value. Anything else throws (code 'rejected'). */
export function parseModule(source) {
  const token = /\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/|(?<string>"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|`(?:\\[\s\S]|\$(?!\{)|[^`\\$])*`)|(?<word>[a-zA-Z_$][\w$]*)|(?<number>-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)|[{}\[\]:,;]/y;
  let offset = 0;

  function read() {
    while (offset < source.length) {
      token.lastIndex = offset;
      const match = token.exec(source);
      if (!match) fail('rejected', 'Content module must use plain object, array and scalar literals.');
      offset = token.lastIndex;
      if (!/^(?:\s|\/)/.test(match[0])) return { text: match[0], ...match.groups };
    }
    return { text: '' };
  }

  let next = read();
  function take(text) {
    const current = next;
    if (!current.text || (text !== undefined && current.text !== text)) fail('rejected', 'Unexpected token in content module.');
    next = read();
    return current;
  }

  function members(end, readMember) {
    while (next.text !== end) {
      readMember();
      if (next.text !== ',') break;
      take(',');
    }
    take(end);
  }

  function value(depth = 0) {
    if (depth > 100) fail('rejected', 'Content module is nested too deeply.');
    const node = take();
    if (node.text === '{') {
      const object = {};
      members('}', () => {
        const keyToken = take();
        // Guide keys are identifiers, optionally quoted. No computed or escaped keys.
        const key = keyToken.word ?? /^(['"])([\w$]+)\1$/.exec(keyToken.text)?.[2];
        if (!key || key === '__proto__' || Object.hasOwn(object, key)) {
          fail('rejected', 'Content module has an unsupported or duplicate property key.');
        }
        take(':');
        object[key] = value(depth + 1);
      });
      return object;
    }
    if (node.text === '[') {
      const list = [];
      members(']', () => list.push(value(depth + 1)));
      return list;
    }
    if (node.string) return stringValue(node.string);
    if (node.number) return Number(node.number);
    if (node.text === 'null') return null;
    if (node.text === 'true' || node.text === 'false') return node.text === 'true';
    return fail('rejected', 'Content module must use plain object, array and scalar literals.');
  }

  take('export');
  take('default');
  const object = next.text === '{';
  const root = value();
  if (next.text === ';') take(';');
  if (!object || next.text) fail('rejected', 'Expected one default-exported object literal.');
  return root;
}

/** The body as text, read no further than MAX_MO_MODULE_BYTES: one byte more and the rest is refused. */
async function boundedText(res) {
  const drop = (stream, why) => { stream?.cancel().catch(() => {}); throw new Error(why); };
  const tooBig = `MO content is over ${MAX_MO_MODULE_BYTES} bytes`;
  if (Number(res.headers.get('Content-Length')) > MAX_MO_MODULE_BYTES) drop(res.body, tooBig);
  if (!res.body) throw new Error('MO content is empty');
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_MO_MODULE_BYTES) drop(reader, tooBig);
    text += decoder.decode(value, { stream: true });
  }
}

/** The live source of one content module; null when there is none. Never from a cache. The time limit covers the body. */
export async function fetchMoModule(moduleId, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(`${MO_CONTENT}${moduleId}.js`, {
    headers: { 'Cache-Control': 'no-store' },
    cf: { cacheTtl: 0 },
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`MO content answered ${res.status}`);
  return boundedText(res);
}

const plain = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const str = (v) => typeof v === 'string';
const nonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0;
const strList = (v) => Array.isArray(v) && v.length > 0 && v.every(str);
const CALLOUT_KINDS = new Set(['stop', 'warn', 'local', 'tip', 'note']);

function validBlock(b, inDetails = false) {
  if (!plain(b) || !str(b.t)) return false;
  if (inDetails && (b.t === 'key' || b.t === 'check' || b.t === 'quiz')) return false;
  switch (b.t) {
    case 'p':
    case 'h':
      return str(b.text);
    case 'key':
    case 'list':
      return strList(b.items) && (b.ordered === undefined || typeof b.ordered === 'boolean');
    case 'steps':
      return Array.isArray(b.items) && b.items.length > 0 && b.items.every((s) =>
        str(s) || (plain(s) && nonEmptyStr(s.title) && (s.text === undefined || str(s.text))));
    case 'callout':
      return CALLOUT_KINDS.has(b.kind) &&
        (b.title === undefined || str(b.title)) &&
        (b.text === undefined || str(b.text)) &&
        (b.items === undefined || strList(b.items)) &&
        Boolean(b.text || b.items);
    case 'table':
      return Array.isArray(b.rows) && b.rows.length > 0 &&
        (b.caption === undefined || str(b.caption)) &&
        (b.head === undefined || strList(b.head)) &&
        b.rows.every((r) => strList(r) && r.length === (b.head?.length || b.rows[0].length));
    case 'dl':
      return Array.isArray(b.items) && b.items.length > 0 && b.items.every((x) => plain(x) && str(x.term) && str(x.def));
    case 'script':
      return strList(b.lines) && (b.title === undefined || str(b.title));
    case 'compare':
      return Array.isArray(b.cols) && b.cols.length >= 2 && b.cols.length <= 3 &&
        b.cols.every((c) => plain(c) && str(c.title) && strList(c.items));
    case 'check':
      return nonEmptyStr(b.id) && str(b.title) && strList(b.items);
    case 'quiz':
      return (b.id === undefined || nonEmptyStr(b.id)) && Array.isArray(b.items) && b.items.length > 0 &&
        b.items.every((q) => plain(q) && nonEmptyStr(q.q) && Array.isArray(q.options) && q.options.length >= 2 &&
          q.options.every(str) && (q.explain === undefined || str(q.explain)));
    case 'drug':
    case 'tool':
    case 'crisis':
    case 'scenario':
    case 'figure':
      return nonEmptyStr(b.id);
    case 'drugs':
      return strList(b.ids) && (b.title === undefined || str(b.title));
    case 'details':
      return nonEmptyStr(b.title) && validBlocks(b.blocks, true);
    case 'links':
      return Array.isArray(b.items) && b.items.length > 0 &&
        b.items.every((l) => plain(l) && nonEmptyStr(l.text) && nonEmptyStr(l.href) && (l.note === undefined || str(l.note)));
    default:
      return false;
  }
}

const validBlocks = (list, inDetails = false) => Array.isArray(list) && list.length > 0 && list.every((b) => validBlock(b, inDetails));

/**
 * The live topic at `module/topic`: { title, blocks, markdown }. Throws with code 'missing' (no such topic) or
 * 'unavailable' (the handbook did not answer, or its module is too long, cannot be read or has the wrong shape).
 */
export async function loadMoTopic(src, fetchModule = fetchMoModule) {
  const [, moduleId, topicId] = TOPIC_SRC.exec(src) ?? fail('missing', 'Invalid topic address.');
  try {
    const source = await fetchModule(moduleId);
    const module = source == null ? { topics: [] } : parseModule(source);
    if (!Array.isArray(module.topics)) throw new Error('the module has no list of topics');
    const topics = module.id === moduleId ? module.topics.filter((t) => t?.id === topicId) : [];
    if (topics.length !== 1) fail('missing', 'No unique matching module and topic.');
    const [{ title, blocks }] = topics;
    if (!validBlocks(blocks)) throw new Error('the topic has no list of blocks');
    // a block with fields of the wrong kind can still throw here
    return { title, blocks, markdown: blocksToMarkdown(blocks) };
  } catch (e) {
    if (e?.code === 'missing') throw e;
    return fail('unavailable', `MO topic ${src}: ${e?.message}`);
  }
}
