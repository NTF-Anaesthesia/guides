// A whole topic of the MO handbook, for /edit-mo?mode=topic: reads the live content module as data (never as code: no
// eval, no import, so it runs in a Worker) and gives the topic as the Markdown the visual editor takes.
//
// parseModule accepts the same source as literalTree in NTF-Anaesthesia/mo's mo/guide/tools/apply-edit.mjs, and
// topic-md.js is a copy of mo/guide/js/topic-md.js, unchanged: apply-edit compares the stored old text with its own
// Markdown of the topic, so a change there must be copied here.

import { blocksToMarkdown } from './topic-md.js';

export { blocksToMarkdown, markdownToBlocks, proseStrings } from './topic-md.js';

export const MO_CONTENT = 'https://mo.anantf.com/guide/js/content/';
const TOPIC_SRC = /^([a-z0-9-]+)\/([a-z0-9-]+)$/;
const FETCH_TIMEOUT_MS = 5000;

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

/** The live source of one content module; null when there is none. Never from a cache. */
export async function fetchMoModule(moduleId, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(`${MO_CONTENT}${moduleId}.js`, {
    headers: { 'Cache-Control': 'no-store' },
    cf: { cacheTtl: 0 },
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`MO content answered ${res.status}`);
  return res.text();
}

/**
 * The live topic at `module/topic`: { title, blocks, markdown }. Throws with code 'missing' (no such topic) or
 * 'unavailable' (the handbook did not answer, or its module cannot be read).
 */
export async function loadMoTopic(src, fetchModule = fetchMoModule) {
  const [, moduleId, topicId] = TOPIC_SRC.exec(src) ?? fail('missing', 'Invalid topic address.');
  let source;
  let module;
  try {
    source = await fetchModule(moduleId);
    if (source != null) module = parseModule(source);
  } catch (e) {
    fail('unavailable', `MO topic ${src}: ${e?.message}`);
  }
  const topics = module?.id === moduleId && Array.isArray(module.topics) ? module.topics.filter((t) => t?.id === topicId) : [];
  if (topics.length !== 1 || !Array.isArray(topics[0].blocks)) fail('missing', 'No unique matching module and topic.');
  const [{ title, blocks }] = topics;
  return { title, blocks, markdown: blocksToMarkdown(blocks) };
}
