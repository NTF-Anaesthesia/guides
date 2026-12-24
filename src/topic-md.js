// Topic blocks (CONTENT.md, "Blocks") <-> the wiki's ":::" Markdown, for editing a whole topic at once.
// Pure and self-contained (no imports), so Node, a Worker and the browser can all use it.
//
// Prose and cards become Markdown. Everything else (quizzes, checklists, drug cards, calculators...) becomes a locked
// ":::embed mo-block-<path>-<hash8>" card that stands for the original block, which is copied back untouched. A prose
// block that Markdown cannot hold exactly is locked the same way, so a round trip never loses anything. The hash is of
// the block's content, so the Markdown of a topic changes whenever a locked block changes or moves.

const KINDS = ['stop', 'warn', 'local', 'tip', 'note'];
const PROSE = new Set(['h', 'p', 'list', 'key', 'callout', 'steps', 'details', 'table']);
const EMBED_ID = /^mo-block-(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*))*-[0-9a-f]{8}$/;
const PUNCT = '[!-\\/:-@\\[-`{-~]';
const CODE = '(?<!`)(`+)(?!`)[^`](?:[\\s\\S]*?[^`])??\\1(?!`)';
const CAPTION = /^Table: (?=\S)/;
const DELIMITER = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/;
const LIST_ITEM = /^(?:([-*+])|(\d{1,9})([.)]))(?:\s+(.*))?$/;
// "**Title** — text" or "**Title**: text"; the wiki's editor may write the spaces as &#x20; or &#xa0;
const STEP = /^\*\*([^*]+)\*\*(?:(?:(?: |&#x(?:20|a0);)—|:)(?: |&#x(?:20|a0);)([\s\S]+))?$/i;
const FENCE = /^(:{3,})\s*(.*)$/;

const reject = message => { throw Object.assign(new Error(message), { code: 'rejected' }); };
const clone = value => JSON.parse(JSON.stringify(value));

/** Deep equality of plain data, ignoring the order of object keys. */
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

/** JSON with the keys of every object in order, so equal data gives equal text. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}

/** 8 hex digits for a block's content: 32-bit FNV-1a with Murmur3's final mix. It notices changes; it is no signature. */
function hash8(block) {
  const text = canonical(block);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    h = Math.imul(h ^ (unit & 0xff), 0x01000193);
    h = Math.imul(h ^ (unit >>> 8), 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------- inline text
// The guide has no backslash escapes, so they exist only in the Markdown (one at a line's end is a hard break). Code
// spans are left alone, as in CommonMark.
const REF = '&#(?:x([0-9a-f]+)|([0-9]+));';
const ESCAPED = new RegExp(`${CODE}|\\\\(${PUNCT}|\n)|${REF}`, 'gi');

// The wiki's editor writes some characters beside bold text, and spaces at the edge of a line, as &#x72; or &#xa0;.
function character(hex, decimal) {
  const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
  if ([0x09, 0x0a, 0x0d, 0x20, 0xa0].includes(code)) return ' ';
  if (code < 0x20 || (code >= 0x7f && code < 0xa0) || (code >= 0xd800 && code < 0xe000) || !(code <= 0x10ffff)) {
    reject('The text has a hidden control character. Delete it and type the words again.');
  }
  return String.fromCodePoint(code);
}

/**
 * Where the text has ~~strikethrough~~ or *italic* marks, as { mark, at, length }. A mark is counted only where Markdown
 * would read one, so "a * b", "2*3*4", "~5 to ~10" and snake_case are left alone.
 */
function emphasis(text) {
  const masked = text.replace(new RegExp(`${CODE}|\\\\${PUNCT}|(?<=\\]\\()[^)\\s]*|https?://[^\\s)*~]*`, 'gi'), all => '.'.repeat(all.length));
  const found = [];
  const open = {};
  for (const { 0: run, index: at } of masked.matchAll(/\*+|_+|~+/g)) {
    const mark = run[0], length = run.length;
    if (mark === '~' && length > 1) { found.push({ mark, at, length }); continue; }
    if (mark === '*' && length % 2 === 0) continue; // bold
    const before = masked[at - 1] ?? ' ', after = masked[at + length] ?? ' ';
    const word = /[\p{L}\p{N}]/u;
    // Between digits a mark is a sum (2*3*4), unless it closes a "*" that opened outside a word (*5*10)
    if (/\d/.test(before) && /\d/.test(after) && !(mark === '*' && open[mark]?.outside)) continue;
    // Inside a word on both sides, a mark is a sum or a name. Otherwise it opens before text and closes after it.
    const outside = !word.test(before) || !word.test(after);
    const opens = /\S/.test(after) && (word.test(after) || !word.test(before));
    const closes = /\S/.test(before) && (word.test(before) || !word.test(after));
    const start = open[mark];
    // "*" may have one end inside a word (Fo*od*); "_" and a single "~" may not
    const canClose = closes && (mark === '*' ? start?.outside || outside : !word.test(after));
    if (start && canClose) {
      found.push(start, { mark, at, length });
      open[mark] = undefined;
    } else if (opens && (mark === '*' || !word.test(before))) open[mark] = { mark, at, length, outside };
  }
  return found;
}

function unescapeText(text) {
  const marks = emphasis(text);
  if (marks.some(m => m.mark === '~')) reject('Remove strikethrough — the MO handbook does not draw crossed-out text.');
  if (marks.length) reject('Remove italics — the MO handbook does not draw them. Use bold instead, or type \\* or \\_ for the character itself.');
  // spaces at the edge of a line mean nothing, however they were written
  return text.replace(ESCAPED, (all, ticks, char, hex, decimal) => char ?? (hex || decimal ? character(hex, decimal) : all))
    .replace(/[ \t]*\n[ \t]*/g, '\n').trim();
}

function escapeText(text) {
  const slashes = text.replace(new RegExp(`${CODE}|\\\\(?=${PUNCT})|&(?=#)|\n`, 'g'), (all, ticks) => ticks ? all : '\\' + all);
  const marks = new Set(emphasis(slashes).flatMap(({ at, length }) => Array.from({ length }, (_, i) => at + i)));
  return Array.from({ length: slashes.length }, (_, i) => (marks.has(i) ? '\\' : '') + slashes[i]).join('')
    // a line that would start a heading, list, quote or card
    .replace(/^(?=#{1,6}(?:\s|$)|[-+*](?:\s|$)|>|:{3})/gm, '\\')
    .replace(/^(\d{1,9})(?=[.)](?:\s|$))/gm, '$1\\');
}

// ---------------------------------------------------------------- blocks -> Markdown
const words = id => {
  const text = String(id ?? '').replace(/-/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const count = (list, noun) => `${list?.length ?? 0} ${noun}${list?.length === 1 ? '' : 's'}`;

function label(b) {
  const text = {
    quiz: () => `Quiz (${count(b.items, 'question')})`,
    check: () => `Checklist: ${b.title}`,
    drug: () => `Drug: ${words(b.id)}`,
    drugs: () => `Drug doses: ${b.title || (b.ids || []).map(words).join(', ')}`,
    tool: () => `Calculator: ${words(b.id)}`,
    crisis: () => `Crisis card: ${words(b.id)}`,
    scenario: () => `Scenario: ${words(b.id)}`,
    figure: () => `Figure: ${words(b.id)}`,
    compare: () => `Comparison: ${(b.cols || []).map(c => c.title).join(' vs ')}`,
    dl: () => `Definitions (${count(b.items, 'term')})`,
    script: () => `Script: ${b.title || 'What to say'}`,
    links: () => `Links: ${b.title || 'Related'}`,
  }[b?.t]?.() ?? `Locked block: ${words(b?.t)}`;
  // plain words on one line: no markup, tags or addresses
  const plain = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S*/gi, '')
    .replace(/[*`<>\\]/g, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return plain.length > 80 ? plain.slice(0, 79).trimEnd() + '…' : plain;
}

function fenced(info, body) {
  const inner = Math.max(2, ...Array.from(body.matchAll(/^:{3,}/gm), m => m[0].length));
  const fence = ':'.repeat(inner + 1); // the wiki closes a card at the first fence as long as its own
  return `${fence}${info.trimEnd()}\n${body ? body + '\n' : ''}${fence}`;
}

function listText(items, marker) {
  return items.map((item, i) => {
    const start = marker(i) + ' ';
    return start + escapeText(item).replace(/\n/g, '\n' + ' '.repeat(start.length));
  }).join('\n');
}
const bullet = () => '-';
const numbered = i => `${i + 1}.`;

function tableText({ caption, head, rows }) {
  const line = cells => `| ${cells.map(c => escapeText(c).replace(/\|/g, '\\|')).join(' | ')} |`;
  const top = head ?? rows[0].map(() => '');
  return [...(caption === undefined ? [] : ['Table: ' + escapeText(caption), '']),
    line(top), `|${' --- |'.repeat(top.length)}`, ...rows.map(line)].join('\n');
}

/** Markdown for one prose block. Throws or gives a poor copy when Markdown cannot hold it: see fits(). */
function proseText(b, path, issued) {
  switch (b.t) {
    case 'h': return '## ' + escapeText(b.text);
    case 'p': return escapeText(b.text);
    case 'list': return listText(b.items, b.ordered ? numbered : bullet);
    case 'key': return fenced('callout key Key points', listText(b.items, bullet));
    case 'callout':
      return fenced(`callout ${b.kind} ${b.title === undefined ? '' : escapeText(b.title)}`,
        [...(b.text === undefined ? [] : [escapeText(b.text)]), ...(b.items ? [listText(b.items, bullet)] : [])].join('\n\n'));
    case 'steps': return fenced('steps', b.items.map((s, i) => {
      if (typeof s === 'string') return listText([s], () => numbered(i));
      const text = `**${escapeText(s.title)}**${s.text === undefined ? '' : ' — ' + escapeText(s.text)}`;
      return `${numbered(i)} ${text.replace(/\n/g, '\n' + ' '.repeat(numbered(i).length + 1))}`;
    }).join('\n'));
    case 'table': return tableText(b);
    case 'details': return fenced('details ' + escapeText(b.title), sequence(b.blocks, path, issued));
  }
}

/** Does this block come back from Markdown exactly as it is? (Blocks inside details are judged one by one.) */
function fits(b) {
  if (!b || !PROSE.has(b.t)) return false;
  try {
    const shell = b.t === 'details' ? { ...b, blocks: [{ t: 'p', text: 'x' }] } : b;
    if (b.t === 'details' && !b.blocks.length) return false;
    const parsed = parse(proseText(shell, [], new Map()), { issued: new Map(), originals: [shell] });
    return parsed.length === 1 && same(parsed[0], shell);
  } catch {
    return false;
  }
}

function sequence(blocks, path, issued) {
  let marker;
  return blocks.map((b, i) => {
    const at = [...path, i], next = blocks[i + 1];
    // a paragraph that would be read as the caption of the table after it
    const captionLike = b?.t === 'p' && CAPTION.test(b.text) && next?.t === 'table' && next.caption === undefined;
    if (captionLike || !fits(b)) {
      const id = `mo-block-${at.join('-')}-${hash8(b)}`;
      issued.set(id, b);
      marker = undefined;
      return fenced(`embed ${id} ${label(b)}`, '');
    }
    const text = proseText(b, at, issued);
    if (b.t !== 'list') { marker = undefined; return text; }
    // two lists in a row stay two lists when their markers differ
    const usual = b.ordered ? '.' : '-', other = b.ordered ? ')' : '*';
    marker = marker === usual ? other : usual;
    return marker === usual ? text : listText(b.items, b.ordered ? n => `${n + 1})` : () => '*');
  }).join('\n\n');
}

/** A topic's blocks as Markdown. */
export function blocksToMarkdown(blocks) {
  return sequence(blocks, [], new Map());
}

// ---------------------------------------------------------------- Markdown -> blocks
function parse(md, context) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n').map(line => {
    const body = line.trim();
    return { body, indent: body ? line.replace(/\t/g, '    ').search(/\S/) : 0 };
  });
  const end = lines.length;
  let at = 0;

  const isTable = i => i + 1 < end && lines[i].body.includes('|') && lines[i + 1].body.includes('|') &&
    DELIMITER.test(lines[i + 1].body);
  // Can this line end a paragraph with no blank line between? (An ordered list only when it starts at 1.)
  const interrupts = i => {
    const { body } = lines[i], item = LIST_ITEM.exec(body);
    return !body || FENCE.test(body) || /^#{1,6}(?:\s|$)/.test(body) || isTable(i) ||
      (item && item[4] && (item[1] || item[2] === '1'));
  };
  const skipBlank = () => { while (at < end && !lines[at].body) at++; };

  const noQuote = text => {
    if (text.startsWith('>')) reject('Quote blocks are not supported. Remove the > at the start of the line. For “more than”, type \\> or put the value in `backticks`.');
  };

  function paragraph() {
    const text = [];
    do {
      const { body } = lines[at];
      if (/^(?:`{3,}|~{3,})/.test(body)) reject('Code blocks are not supported. Use `value` inside a sentence.');
      if (/^(?:=+|-{2,}|(?:[-*_]\s*){3,})$/.test(body)) reject('Lines and underlined headings are not supported. Use ## for a heading.');
      noQuote(body);
      text.push(body);
      at++;
    } while (at < end && !interrupts(at));
    return { t: 'p', raw: text.join('\n') };
  }

  function list() {
    const first = LIST_ITEM.exec(lines[at].body);
    const kind = first[1] ?? first[3], base = lines[at].indent;
    const raw = [];
    while (at < end) {
      const item = LIST_ITEM.exec(lines[at].body);
      if (!item || (item[1] ?? item[3]) !== kind) break;
      if (lines[at].indent > base + 1) reject('Lists inside lists are not supported.');
      const inner = lines[at].indent + lines[at].body.length - (item[4]?.length ?? 0);
      if (!item[4]) reject('A list has an empty item. Fill it in or delete it.');
      if (/^(?:#{1,6}\s|:{3}|[-+*]\s|\d{1,9}[.)]\s|`{3}|~{3})/.test(item[4])) reject('A list item can only hold plain text.');
      const text = [item[4]];
      noQuote(item[4]);
      at++;
      while (at < end && lines[at].body && !LIST_ITEM.test(lines[at].body) && !interrupts(at)) {
        noQuote(lines[at].body);
        text.push(lines[at++].body);
      }
      if (at < end && lines[at].body && !LIST_ITEM.test(lines[at].body) && lines[at].indent >= inner) reject('A list item can only hold plain text.');
      raw.push(text.join('\n'));
      const after = at;
      skipBlank();
      const more = at < end && LIST_ITEM.exec(lines[at].body);
      if (at > after && at < end && !more && lines[at].indent >= inner) reject('A list item can only hold one paragraph.');
      if (!more || (more[1] ?? more[3]) !== kind) break;
    }
    return { t: 'list', raw, ordered: !first[1] };
  }

  function cells(line) {
    const out = [''];
    const body = line.replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '\\' && body[i + 1] === '|') { out[out.length - 1] += '|'; i++; }
      else if (body[i] === '|') out.push('');
      else out[out.length - 1] += body[i];
    }
    return out.map(c => unescapeText(c.trim()));
  }

  function table() {
    const head = cells(lines[at].body);
    if (cells(lines[at + 1].body).length !== head.length) reject('A table’s heading row and its --- row need the same number of columns.');
    at += 2;
    const rows = [];
    while (at < end && lines[at].body && !FENCE.test(lines[at].body)) {
      if (!lines[at].body.includes('|')) reject('Leave a blank line after a table.');
      const row = cells(lines[at++].body);
      if (row.length > head.length) reject('A table row has more cells than its heading row.');
      while (row.length < head.length) row.push('');
      rows.push(row);
    }
    if (!rows.length) reject('A table needs at least one row under its heading.');
    return { t: 'table', ...(head.some(Boolean) ? { head } : {}), rows };
  }

  function container(depth) {
    const [, fence, info] = FENCE.exec(lines[at++].body);
    const name = info.split(/\s/, 1)[0], rest = info.slice(name.length).trim();
    if (!name) reject('There is a closing ::: with no card to close.');
    const body = blocks(depth + 1, fence.length);
    if (name === 'embed') return embed(rest, body);
    if (name === 'callout') return callout(rest, body);
    if (name === 'card') return callout('note ' + rest, body);
    if (name === 'steps') return steps(rest, body);
    if (name === 'details') {
      const inner = finish(body);
      if (!inner.length) reject('A folded section is empty. Add something to it or delete it.');
      if (inner.some(b => ['key', 'check', 'quiz'].includes(b.t))) {
        reject('Key points, checklists and quizzes cannot go inside a folded section.');
      }
      return { t: 'details', title: unescapeText(rest || 'More'), blocks: inner };
    }
    return reject(`Unknown card type ":::${name.slice(0, 40)}".`);
  }

  function embed(rest, body) {
    const id = rest.split(/\s/, 1)[0];
    if (body.length) reject(`The locked block ${EMBED_ID.test(id) ? id : ''} must stay empty.`);
    if (!EMBED_ID.test(id) || !context.issued.has(id)) reject('A locked block does not match any block in this topic.');
    if (context.used.has(id)) reject(`The locked block ${id} is used twice.`);
    context.used.add(id);
    return { t: 'embed', block: clone(context.issued.get(id)) };
  }

  function callout(info, body) {
    const kind = info.split(/\s/, 1)[0] || 'note', title = unescapeText(info.slice(kind.length).trim());
    if (kind !== 'key' && !KINDS.includes(kind)) reject(`Unknown card kind "${kind.slice(0, 40)}". Use key, ${KINDS.join(', ')}.`);
    const rest = [...body];
    const paragraphs = [];
    while (rest[0]?.t === 'p') paragraphs.push(unescapeText(rest.shift().raw));
    const text = paragraphs.join('\n'); // the guide draws a line break between them
    const items = rest[0]?.t === 'list' ? rest.shift() : undefined;
    if (rest.length || items?.ordered) {
      reject('A card can hold paragraphs, then one bullet list. Move anything else outside the card, or use a folded section.');
    }
    if (kind === 'key') {
      if (title && !/^key points?$/i.test(title)) reject('The key points card has a fixed title. Remove yours, or choose another kind.');
      if (text || !items) reject('The key points card holds one bullet list and nothing else.');
      return { t: 'key', items: items.raw.map(unescapeText) };
    }
    if (!text && !items) reject('A card is empty. Add something to it or delete it.');
    return { t: 'callout', kind, ...(title ? { title } : {}), ...(text ? { text } : {}),
      ...(items ? { items: items.raw.map(unescapeText) } : {}) };
  }

  function steps(title, body) {
    if (body.length !== 1 || body[0].t !== 'list') reject('A steps card holds one list and nothing else.');
    const card = { t: 'steps', items: body[0].raw.map(raw => {
      const text = unescapeText(raw);
      // a plain step that only looks like "title: text" stays as it was
      if (context.plainSteps.has(text)) return text;
      const m = STEP.exec(raw);
      return m ? { title: unescapeText(m[1]), ...(m[2] ? { text: unescapeText(m[2]) } : {}) } : text;
    }) };
    // A steps block has no title (another card turned into steps may): keep the words as a heading above it.
    return title ? [{ t: 'h', text: unescapeText(title) }, card] : [card];
  }

  /** Blocks up to the closing fence (or the end), with list and paragraph text still raw. */
  function blocks(depth, fence) {
    if (depth > 8) reject('Too many cards inside cards.');
    const out = [];
    for (;;) {
      skipBlank();
      if (at >= end) {
        if (fence) reject('A card is missing its closing ::: line.');
        return out;
      }
      const { body } = lines[at];
      const close = /^(:{3,})$/.exec(body);
      if (fence && close && close[1].length >= fence) { at++; return out; }
      const heading = /^#{1,6}(?:\s+(.*))?$/.exec(body);
      if (heading) {
        const text = (heading[1] ?? '').replace(/(?:^|\s+)#+$/, '');
        if (!text) reject('A heading is empty.');
        out.push({ t: 'h', text: unescapeText(text) });
        at++;
      } else if (FENCE.test(body)) out.push(...[container(depth)].flat());
      else if (isTable(at)) {
        const caption = out.at(-1)?.t === 'p' && CAPTION.test(out.at(-1).raw) ? out.pop().raw.replace(CAPTION, '') : undefined;
        const parsed = table();
        out.push(caption === undefined ? parsed : { t: 'table', caption: unescapeText(caption), ...without(parsed) });
      } else if (/^(?:[-*_]\s*){3,}$/.test(body)) paragraph(); // rejects it
      else if (LIST_ITEM.test(body)) out.push(list());
      else out.push(paragraph());
    }
  }

  /** Parsed pieces -> the guide's blocks. An untouched block keeps its original key order. */
  function finish(parsed) {
    return parsed.map(piece => {
      if (piece.t === 'embed') return piece.block;
      let b = piece;
      if (piece.t === 'p') b = { t: 'p', text: unescapeText(piece.raw) };
      if (piece.t === 'list') b = { t: 'list', items: piece.raw.map(unescapeText), ...(piece.ordered ? { ordered: true } : {}) };
      if (piece.t === 'table') b = withRowHead(piece, context.prose);
      const original = context.prose.find(o => same(o, b));
      return original ? clone(original) : b;
    });
  }

  context.used ??= new Set();
  context.prose = [];
  const collect = list => list.forEach(b => {
    if (PROSE.has(b?.t)) context.prose.push(b);
    if (b?.t === 'details' && Array.isArray(b.blocks)) collect(b.blocks);
  });
  collect(context.originals);
  context.plainSteps = new Set(context.prose.flatMap(b => b.t === 'steps' && Array.isArray(b.items) ? b.items.filter(s => typeof s === 'string') : []));
  return finish(blocks(0, 0));
}

const without = ({ t, ...rest }) => rest;

/** Markdown has no row headings: a table takes the setting of the original table it most resembles. */
function withRowHead(table, prose) {
  let best, bestScore = 0;
  for (const o of prose) {
    if (o.t !== 'table' || !Array.isArray(o.rows)) continue;
    const firsts = new Set(o.rows.map(r => r?.[0]));
    const score = (o.head && same(o.head, table.head) ? 3 : 0) + (o.caption !== undefined && o.caption === table.caption ? 3 : 0) +
      table.rows.filter(r => firsts.has(r[0])).length + (same(o.rows, table.rows) ? 1 : 0);
    if (score > bestScore) { best = o; bestScore = score; }
  }
  return best && Object.hasOwn(best, 'rowHead') ? { ...table, rowHead: best.rowHead } : table;
}

/**
 * Markdown -> a topic's blocks. originalBlocks are the blocks the Markdown was made from; the locked cards are copied
 * from them, and each must be there exactly once. Throws an Error (code 'rejected') with a message for the editor when
 * the text cannot be used.
 */
export function markdownToBlocks(md, originalBlocks) {
  const issued = new Map(), used = new Set();
  sequence(originalBlocks, [], issued);
  const blocks = parse(md, { issued, used, originals: originalBlocks });
  if (!blocks.length) reject('A topic needs at least one block.');
  if (originalBlocks[0]?.t === 'key' && blocks[0].t !== 'key') reject('Keep the key points card first in the topic.');
  if ([...issued.keys()].some(id => !used.has(id))) {
    reject('Keep existing locked blocks (quiz, checklist, drug, tool, or special card) in the topic.');
  }
  return blocks;
}

/** Every string an editor can change in these blocks (the prose blocks, with details opened). */
export function proseStrings(blocks) {
  const strings = value => typeof value === 'string' ? [value]
    : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
  return blocks.flatMap(b => !PROSE.has(b?.t) ? []
    : b.t === 'details' && Array.isArray(b.blocks) ? [...strings(b.title), ...proseStrings(b.blocks)]
      : strings(without(b)));
}
