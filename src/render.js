// Markdown to HTML, on the server only. markdown-it 14.3.3 (vendored) with raw HTML off, no images, and our own
// allow-list of link types: http, https, mailto, tel, and links within the site (a path, ?query or #section).
// Headings get ids so a section can be linked (and later edited) on its own. No style attributes are emitted.

import MarkdownIt from './vendor/markdown-it.mjs';

const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

// `href` here is already normalised by markdown-it (entities decoded, unsafe characters percent-encoded).
export function safeHref(href) {
  const s = String(href || '');
  // Anything a browser would strip or mis-read before the scheme: refuse.
  if (!s || /[\u0000- \u007f-\u009f\\]/.test(s)) return false;
  const m = s.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (m) return ALLOWED_SCHEMES.has(m[1].toLowerCase());
  // No scheme: a relative link. It must not hide a colon before the first slash, ? or # (browsers would read a scheme).
  const head = s.split(/[/?#]/, 1)[0];
  return !head.includes(':') && !/^%/i.test(s);
}

// A unique id per heading. `counts` remembers, per base, the next number to try, so many headings with the same text
// cost linear time (restarting at 2 each time was quadratic); the loop still steps past a literal heading like "a-2".
export function headingId(text, used, counts = new Map()) {
  const base = String(text).slice(0, 200).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'section';
  let id = base;
  let n = counts.get(base) || 2;
  while (used.has(id)) id = `${base}-${n++}`;
  counts.set(base, n);
  used.add(id);
  return id;
}

function headingWords(inline) {
  const parts = (inline.children || []).map((c) => (c.type === 'text' || c.type === 'code_inline' ? c.content
    : c.type === 'softbreak' || c.type === 'hardbreak' ? ' ' : ''));
  const words = parts.join('').slice(0, 400).replace(/\s+/g, ' ').trim().slice(0, 120);
  return words || inline.content.slice(0, 400).replace(/\s+/g, ' ').trim().slice(0, 120);
}

function make() {
  const md = new MarkdownIt('default', { html: false, linkify: true, typographer: false, breaks: false });
  md.disable(['image']);
  md.validateLink = safeHref;
  md.core.ruler.push('heading_ids', (state) => {
    const used = new Set();
    const counts = new Map();
    const t = state.tokens;
    let section = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type === 'heading_open' && t[i + 1] && t[i + 1].type === 'inline') {
        const id = headingId(t[i + 1].content, used, counts);
        t[i].attrSet('id', id);
        // Top-level headings are the editable sections (numbered as in sections.js).
        if (t[i].level === 0 && t[i].map && t[i + 2] && t[i + 2].type === 'heading_close') {
          section += 1;
          // Plain words of the heading (a line break inside it counts as a space), for the contents list and the
          // pencil's name. Whoever puts them into HTML escapes them.
          const words = headingWords(t[i + 1]);
          t[i + 2].meta = { ...(t[i + 2].meta || {}), section, words };
          if (Array.isArray(state.env && state.env.toc)) {
            state.env.toc.push({ depth: Number(t[i].tag.slice(1)), id, text: words });
          }
        }
      }
      // Table alignment comes as a style attribute, which the CSP (no inline styles) would block: use a class.
      if ((t[i].type === 'th_open' || t[i].type === 'td_open') && t[i].attrs) {
        const style = t[i].attrGet('style') || '';
        t[i].attrs = t[i].attrs.filter(([k]) => k !== 'style');
        const m = style.match(/text-align:(left|right|center)/);
        if (m) t[i].attrSet('class', `ta-${m[1]}`);
      }
    }
  });
  const defaultLinkOpen = md.renderer.rules.link_open
    || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet('href') || '';
    if (/^https?:/i.test(href)) tokens[idx].attrSet('rel', 'noopener noreferrer');
    return defaultLinkOpen(tokens, idx, options, env, self);
  };
  // The pencil at each top-level heading, only when the reader may edit (env.editHref is set by the caller).
  md.renderer.rules.heading_close = (tokens, idx, options, env, self) => {
    const n = tokens[idx].meta && tokens[idx].meta.section;
    if (!env || !env.editHref || !n) return self.renderToken(tokens, idx, options);
    const href = md.utils.escapeHtml(`${env.editHref}?section=${n}`);
    // Named after its own section, so a list of links read aloud tells the pencils apart.
    const words = tokens[idx].meta.words;
    const name = md.utils.escapeHtml(words ? `Edit section: ${words}` : 'Edit this section');
    return `<a class="guide-pencil" href="${href}" aria-label="${name}" title="${name}">${PENCIL}</a>` +
      self.renderToken(tokens, idx, options);
  };
  return md;
}

const PENCIL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/>' +
  '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

const md = make();

// `editHref`: the page's edit address; when given, each top-level heading gets a pencil to edit that section.
// `toc`: an array to fill with the top-level headings ({ depth, id, text }) for a contents list.
export function renderMarkdown(text, { editHref = '', toc = null } = {}) {
  return md.render(String(text || ''), { editHref, toc });
}

// Block tokens only (for finding the sections of a page).
export function parseBlocks(text) {
  return md.parse(String(text || ''), {});
}

export function renderInline(text) {
  return md.renderInline(String(text || ''));
}

// The id of section n's heading (as drawn on the page), for landing back at it; '' for the top of the page or none.
export function sectionAnchor(text, n) {
  if (!n) return '';
  const t = md.parse(String(text || ''), {});
  for (let i = 2; i < t.length; i++) {
    if (t[i].type === 'heading_close' && t[i].meta && t[i].meta.section === n) return t[i - 2].attrGet('id') || '';
  }
  return '';
}
