import { parseBlocks } from 'app-wiki';

export const MAX_MO_TEXT = 8000;
export const MAX_MO_NOTE = 1000;

// Allow the layout characters used by a multiline text box.
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const HTML_TAG = /<\/?[a-zA-Z!]/;
const HTTPS = /^https:\/\//i;

export function validMoAddress({ page, src, oldText }) {
  return Boolean(page?.trim() && page.length <= 256 && src?.trim() && src.length <= 512 &&
    !CONTROL.test(page + src) && !/[\r\n\t]/.test(page + src) &&
    oldText != null && oldText.length <= MAX_MO_TEXT && !CONTROL.test(oldText));
}

function rawHttpLinks(text) {
  const links = new Set();
  for (const [url] of text.matchAll(/https?:\/\/[^\s)]*/gi)) links.add(url);
  // A Markdown destination can start inside a run already matched above.
  for (const [, url] of text.matchAll(/\]\((https?:\/\/[^)\s]*)/gi)) links.add(url);
  return links;
}

function httpsLinks(text) {
  const links = new Set();
  for (const [url] of text.matchAll(/https:\/\/[^\s<>"'()[\]]+/gi)) {
    links.add(url.replace(/[.,;:!?]+$/, ''));
  }
  // Parsed destinations catch escapes, character references and Markdown reference links.
  for (const token of parseBlocks(text)) {
    for (const child of token.children || []) {
      const href = child.type === 'link_open' && child.attrGet('href');
      if (href && HTTPS.test(href)) links.add(href);
    }
  }
  return links;
}

export function moTextError({ oldText, newText, note }) {
  if (newText == null || newText.length > MAX_MO_TEXT || note.length > MAX_MO_NOTE) return 'Check the length of the new text and note.';
  if (CONTROL.test(newText) || CONTROL.test(note)) return 'Remove the control characters.';
  if (HTML_TAG.test(newText)) return 'Remove the HTML tags from the new text.';
  // MO can render links in text that the Markdown parser treats as code.
  const oldRawLinks = rawHttpLinks(oldText);
  if ([...rawHttpLinks(newText)].some((link) => !oldRawLinks.has(link))) return 'Remove any new HTTP or HTTPS links.';
  const oldLinks = httpsLinks(oldText);
  if ([...httpsLinks(newText)].some((link) => !oldLinks.has(link))) return 'Remove any new HTTPS links.';
  return '';
}
