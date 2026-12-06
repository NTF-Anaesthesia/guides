// Sections of a page for the pencil at each heading (as in MediaWiki). Section 0 is the text before the first
// heading; section n is the n-th top-level heading with everything under it, up to the next heading of the same or a
// higher rank (so a ## section includes its ### parts). Headings are found by markdown-it's own parser, so a `#` line
// inside a code block or a list is never taken for a heading. Replacing a section touches only that section's
// characters: the rest of the page stays byte-for-byte the same.

import { parseBlocks } from './render.js';

// The same line breaks markdown-it counts (it turns \r\n and \r into \n before parsing).
const NEWLINE = /\r\n?|\n/g;

function lineStarts(body) {
  const starts = [0];
  NEWLINE.lastIndex = 0;
  for (let m; (m = NEWLINE.exec(body));) starts.push(m.index + m[0].length);
  return starts;
}

// [{ n, depth, title, start, end }], n from 1; start and end are character offsets into body.
export function listSections(body) {
  const text = String(body || '');
  const starts = lineStarts(text);
  const heads = [];
  const tokens = parseBlocks(text);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'heading_open' && t.level === 0 && t.map) {
      // trim(): markdown-it 14.3 keeps a trailing non-breaking space in the heading text.
      heads.push({ depth: Number(t.tag.slice(1)), line: t.map[0], title: tokens[i + 1] ? tokens[i + 1].content.trim() : '' });
    }
  }
  return heads.map((h, i) => {
    let end = text.length;
    for (let j = i + 1; j < heads.length; j++) {
      if (heads[j].depth <= h.depth) { end = starts[heads[j].line] ?? text.length; break; }
    }
    return { n: i + 1, depth: h.depth, title: h.title, start: starts[h.line] ?? text.length, end };
  });
}

// The text of section n (0 = before the first heading), or null if there is no such section.
export function getSection(body, n) {
  const text = String(body || '');
  const list = listSections(text);
  if (n === 0) {
    const end = list.length ? list[0].start : text.length;
    return { n: 0, depth: 0, title: '', start: 0, end, text: text.slice(0, end) };
  }
  const s = list.find((x) => x.n === n);
  return s ? { ...s, text: text.slice(s.start, s.end) } : null;
}

// The page with section n replaced by `replacement`. Line breaks typed in the browser come as \r\n; they become \n.
// If the old section ended with a line break (or a blank line) and more text follows, the new one keeps that ending,
// so the next heading stays on its own line.
export function replaceSection(body, n, replacement) {
  const text = String(body || '');
  const s = getSection(text, n);
  if (!s) return null;
  let next = String(replacement ?? '').replace(/\r\n?/g, '\n');
  if (s.end < text.length && next !== '') {
    // An empty old section (text above a page that starts with a heading) gets a blank line before the heading.
    const ending = s.text === '' || /(\r\n?|\n)(\r\n?|\n)$/.test(s.text) ? '\n\n' : /(\r\n?|\n)$/.test(s.text) ? '\n' : '';
    if (ending && !next.endsWith(ending)) {
      let cut = next.length; // trimmed by hand: /\n*$/ is quadratic on a long run of line breaks
      while (cut > 0 && next[cut - 1] === '\n') cut--;
      next = next.slice(0, cut) + ending;
    }
  }
  return text.slice(0, s.start) + next + text.slice(s.end);
}

const firstLine = (s) => s.split(/\r\n?|\n/, 1)[0].trim();
// How many sections of body start with this heading line.
const countHeading = (body, line) => listSections(body).filter((x) => firstLine(String(body).slice(x.start, x.end)) === line).length;

// Find, in a newer text, the section that has the same heading line as section n of an older text.
export function matchSection(oldBody, n, newBody) {
  if (n === 0) return 0;
  const old = getSection(oldBody, n);
  if (!old) return null;
  const want = firstLine(old.text);
  const hits = listSections(newBody).filter((x) => firstLine(String(newBody).slice(x.start, x.end)) === want);
  return hits.length === 1 ? hits[0].n : null;
}

// True if section n's heading line appears on no other section of body (section 0, the text above the first heading,
// is always one of a kind).
export function headingIsUnique(body, n) {
  if (n === 0) return true;
  const s = getSection(body, n);
  return !!s && countHeading(body, firstLine(s.text)) === 1;
}

// The page's headings in order, as (rank, title): two texts with the same outline have the same sections by number.
const outline = (body) => listSections(body).map((x) => `${x.depth} ${x.title}`).join('\n');

// Section n of an older text, found in a newer one: by its heading line when that heading is one of a kind in the
// older text; when it repeats there (two "Notes"), by number, and only if the whole heading outline is unchanged (the
// full list, so one twin deleted and another added elsewhere does not pass). Null if it cannot be told.
export function findSection(oldBody, n, newBody) {
  if (headingIsUnique(oldBody, n)) return matchSection(oldBody, n, newBody);
  if (!getSection(oldBody, n) || outline(oldBody) !== outline(newBody)) return null;
  return getSection(newBody, n) ? n : null;
}
