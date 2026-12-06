// Markdown to HTML, on the server only. markdown-it 14.1.0 (vendored) with raw HTML off, no images, and our own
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

export function headingId(text, used) {
  const base = String(text).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'section';
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

function make() {
  const md = new MarkdownIt('default', { html: false, linkify: true, typographer: false, breaks: false });
  md.disable(['image']);
  md.validateLink = safeHref;
  md.core.ruler.push('heading_ids', (state) => {
    const used = new Set();
    const t = state.tokens;
    for (let i = 0; i < t.length; i++) {
      if (t[i].type === 'heading_open' && t[i + 1] && t[i + 1].type === 'inline') {
        t[i].attrSet('id', headingId(t[i + 1].content, used));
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
  return md;
}

const md = make();

export function renderMarkdown(text) {
  return md.render(String(text || ''));
}

export function renderInline(text) {
  return md.renderInline(String(text || ''));
}
