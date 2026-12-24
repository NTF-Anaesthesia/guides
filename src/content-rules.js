// The writing, table and link rules for the guide's content (CONTENT.md), in one place. test/content.test.mjs uses it, and
// the guides wiki's Worker can import the same file, so keep it pure: no imports and no Node or browser APIs. Whether a link's
// target exists needs the rest of the guide, so content.test.mjs checks that itself.

const AMERICAN = [
  [/\banesthe/i, 'anaesthe-'], [/\bhemorrh/i, 'haemorrh-'], [/\bhemato/i, 'haemato-'], [/\bhemoglobin/i, 'haemoglobin'], [/\besophag/i, 'oesophag-'],
  [/\bcolor/i, 'colour'], [/\bcenter\b/i, 'centre'], [/\bliters?\b/i, 'litre'], [/\bprogram\b/i, 'programme'], [/\b\w+iz(e|es|ed|ing|ation)\b/i, '-ise/-isation'],
  [/\bfavor/i, 'favour'], [/\bbehavior/i, 'behaviour'], [/\bpediatric/i, 'paediatric'], [/\bedema/i, 'oedema'],
  [/\bischemi/i, 'ischaemi-'], [/\bleukocyte/i, 'leucocyte'], [/\bepinephrine/i, 'adrenaline'], [/\bnorepinephrine/i, 'noradrenaline'], [/\bacetaminophen/i, 'paracetamol'],
  [/\bsuccinylcholine/i, 'suxamethonium'], [/\bcheck local (policy|guidelines)/i, 'this is the local guide'], [/µg|\bug\b/, 'mcg'], [/mcg\/kg\/hr\b|mg\/kg\/hr\b|mL\/hr\b/i, '/h not /hr'],
];
const OK_WORDS = /\b(size|sizes|sized|seize\w*|prize\w*|capsize)\b|Clinical Anesthesia/gi;
const ARROWS = /[↗↘↔↩▶]/u;
const EMOJI = /\p{Extended_Pictographic}/u;
// 8 digits that are not part of a longer number or a decimal. A full stop or comma after them may end the sentence.
const PHONE = /(?<!\d|\d[.,])(?:\+65\s?)?[689]\d{3}\s?\d{4}(?!\d|[.,]\d)/;
const DOCTOR = /\bDr\.? [A-Z][a-z]+/;
const ENTITY = /&#(?:x[0-9a-f]+|[0-9]+);/i;

const TAGS = 'a|abbr|b|blockquote|body|br|button|code|details|dialog|div|em|font|form|h[1-6]|head|hr|html|i|input|label|li|link|meta|ol|option|p|pre|s|' +
  'select|small|span|strong|sub|summary|sup|table|tbody|td|textarea|tfoot|th|thead|title|tr|u|ul|video|audio';
/**
 * An HTML tag or comment. "MAP <baseline" and "pH <7.2" are comparisons: a word after "<" is a tag only when it is
 * closed: <b>, <br/>, <details open>, <custom-tag foo>. Only a spaced ">" before a number, after a word that is no real
 * tag, is still a comparison ("MAP <baseline and HR >100"). "</", "<!" and the start of a tag that loads something
 * always count.
 */
export const HTML_TAG = new RegExp('<\\s*[/!]|<\\s*[a-z][\\w:-]*\\s*/?>|<\\s*[a-z][\\w:-]*[\\s/][^<>]*?[\\w:-]=[^<>]*>|' +
  `<\\s*(?:${TAGS})[\\s/][^<>]*>|<[a-z][\\w:-]*\\s[^<>]*(?:[^\\s<>]>|>(?!\\s*=?\\s*\\d))|<(?:script|style|iframe|img|svg|object|embed)\\b`, 'i');

const LINK = /\[([^\]]+)\]\(([^)\s]*)\)/g;
const HREFS = [
  /^https:\/\//, /^\.\.\//,
  /^#\/learn\/[\w-]+(?:\/[\w-]+)?$/, /^#\/(?:drugs|tools|crisis)\/[\w-]+$/, /^#\/practice\/(?:scenario|cards)\/[\w-]+$/,
  /^#\/(?:learn|drugs|tools|crisis|practice|progress|about|search)?$/, /^#\/practice\/drawers$/,
];

/** The addresses of the links in a text. */
export const proseLinks = text => Array.from(text.matchAll(LINK), m => m[2]);

/** Is this address written in a way the guide can link to? (It may still lead nowhere.) */
export const isLinkFormat = href => HREFS.some(re => re.test(href));

/** What is wrong with one piece of text, as a list of messages. An empty list means it is fine. */
export function checkProseText(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  const start = (n = 60) => `"${text.slice(0, n)}"`;
  const words = text.replace(OK_WORDS, '');
  for (const [re, want] of AMERICAN) if (re.test(words)) out.push(`spelling/style "${words.match(re)[0]}" (use ${want}): ${start(80)}`);
  if (ARROWS.test(text)) out.push(`arrow that phones draw as emoji: ${start()}`);
  if (EMOJI.test(text.replace(/[©®™]/g, ''))) out.push(`emoji: ${start()}`);
  if (PHONE.test(text)) out.push(`looks like a phone number: "${text.match(PHONE)[0]}"`);
  if (HTML_TAG.test(text)) out.push(`HTML is shown as text, not markup: ${start()}`);
  if (ENTITY.test(text)) out.push(`garbled character "${text.match(ENTITY)[0]}" (write the character itself): ${start()}`);
  if (DOCTOR.test(text)) out.push(`personal name? "${text.match(DOCTOR)[0]}"`);
  if ((text.match(/`/g) || []).length % 2) out.push(`unpaired backtick: ${start()}`);
  if ((text.match(/\*\*/g) || []).length % 2) out.push(`unpaired **: ${start()}`);
  if (text.includes('~~')) out.push(`strikethrough is not drawn, so the words would look current: ${start()}`);
  for (const href of proseLinks(text)) if (!isLinkFormat(href)) out.push(`link format not allowed: ${href}`);
  return out;
}

const NOT_PROSE = new Set(['id', 'next', 'start', 'href', 'svg']);
/** Calls visit(text, path) for every string that readers see inside a value. */
export function eachText(value, visit, path = '') {
  if (typeof value === 'string') visit(value, path);
  else if (Array.isArray(value)) value.forEach((x, i) => eachText(x, visit, `${path}[${i}]`));
  else if (value && typeof value === 'object') {
    for (const [key, x] of Object.entries(value)) if (!NOT_PROSE.has(key)) eachText(x, visit, `${path}.${key}`);
  }
}

const isStr = x => typeof x === 'string' && x.trim().length > 0;
const NEED = {
  key: ['items'], p: ['text'], h: ['text'], list: ['items'], steps: ['items'], table: ['rows'], callout: [], dl: ['items'], script: ['lines'],
  compare: ['cols'], check: ['id', 'title', 'items'], quiz: ['id', 'items'], drug: ['id'], drugs: ['ids'], tool: ['id'], crisis: ['id'],
  scenario: ['id'], figure: ['id'], details: ['title', 'blocks'], links: ['items'],
};

function checkShape(b, inDetails) {
  const out = [];
  if (!b || !Object.hasOwn(NEED, b.t)) return [`unknown block type "${b?.t}"`];
  for (const f of NEED[b.t]) if (b[f] == null || (Array.isArray(b[f]) && !b[f].length)) out.push(`missing ${f}`);
  if (inDetails && ['key', 'check', 'quiz'].includes(b.t)) out.push(`${b.t} is not allowed inside details`);
  const items = Array.isArray(b.items) ? b.items : [];
  switch (b.t) {
    case 'callout':
      if (!['stop', 'warn', 'local', 'tip', 'note'].includes(b.kind)) out.push(`callout kind "${b.kind}"`);
      if (!b.text && !b.items) out.push('callout needs text or items');
      break;
    case 'table': {
      const rows = Array.isArray(b.rows) ? b.rows : [];
      const n = b.head?.length || rows[0]?.length;
      rows.forEach((r, j) => { if (!Array.isArray(r) || r.length !== n) out.push(`row ${j} has ${r?.length} cells, expected ${n}`); });
      if (n > 4) out.push(`${n} columns: keep tables to 4 or fewer for phones`);
      break;
    }
    case 'quiz':
      items.forEach((q, j) => {
        if (!isStr(q?.q)) out.push(`q${j}: no question`);
        if (!Array.isArray(q?.options) || q.options.length < 2) out.push(`q${j}: needs 2+ options`);
        const answers = Array.isArray(q?.answer) ? q.answer : [q?.answer];
        if (!answers.length || answers.some(a => !Number.isInteger(a) || a < 0 || a >= (q?.options || []).length)) out.push(`q${j}: answer ${JSON.stringify(q?.answer)} out of range`);
        if (!isStr(q?.explain)) out.push(`q${j}: no explanation`);
      });
      break;
    case 'links':
      for (const l of items) {
        if (!isStr(l?.text) || !isStr(l?.href)) out.push('link needs text and href');
        else if (!isLinkFormat(l.href)) out.push(`link format not allowed: ${l.href}`);
      }
      break;
    case 'steps': for (const s of items) if (typeof s !== 'string' && !isStr(s?.title)) out.push('step needs text or {title}'); break;
    case 'compare': if (Array.isArray(b.cols) && (b.cols.length < 2 || b.cols.length > 3)) out.push('compare needs 2 or 3 columns'); break;
  }
  return out;
}

/**
 * What is wrong with a topic's blocks: their fields, tables, links and every text in them. Each message starts with its
 * place, e.g. "#3(details)#0(p).text: ...". An empty list means they are fine.
 */
export function checkTopicBlocks(blocks, inDetails = false) {
  if (!Array.isArray(blocks) || !blocks.length) return [': no blocks'];
  return blocks.flatMap((b, i) => {
    const at = `#${i}(${b?.t})`;
    const out = checkShape(b, inDetails).map(message => `${at}: ${message}`);
    const { blocks: inner, ...own } = b && typeof b === 'object' ? b : {};
    eachText(b?.t === 'details' ? own : b, (text, path) => out.push(...checkProseText(text).map(message => `${at}${path}: ${message}`)));
    if (b?.t === 'details') out.push(...checkTopicBlocks(inner, true).map(message => at + message));
    return out;
  });
}
