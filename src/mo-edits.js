import { parseBlocks } from 'app-wiki';
import { proseStrings, validTopicSrc } from './mo-topic.js';

export const MAX_MO_TEXT = 8000;
export const MAX_MO_TOPIC_TEXT = 64000;
export const MAX_MO_NOTE = 1000;

// Allow the layout characters used by a multiline text box.
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const HTML_TAG = /<\/?[a-zA-Z!]/;
const HTTPS = /^https:\/\//i;

export function validMoAddress({ page, src, oldText }, max = MAX_MO_TEXT) {
  return Boolean(page?.trim() && page.length <= 256 && src?.trim() && src.length <= 512 &&
    !CONTROL.test(page + src) && !/[\r\n\t]/.test(page + src) &&
    oldText != null && oldText.length <= max && !CONTROL.test(oldText));
}

/** As validMoAddress, for a whole topic (mode=topic): `src` is module/topic. */
export const validMoTopicAddress = (fields) => validMoAddress(fields, MAX_MO_TOPIC_TEXT) && validTopicSrc(fields.src);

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

export function moTextError({ oldText, newText, note }, max = MAX_MO_TEXT) {
  if (newText == null || newText.length > max || note.length > MAX_MO_NOTE) return 'Check the length of the new text and note.';
  if (CONTROL.test(newText) || CONTROL.test(note)) return 'Remove the control characters.';
  if (HTML_TAG.test(newText)) return 'Remove the HTML tags from the new text.';
  // MO can render links in text that the Markdown parser treats as code.
  const oldRawLinks = rawHttpLinks(oldText);
  if ([...rawHttpLinks(newText)].some((link) => !oldRawLinks.has(link))) return 'Remove any new HTTP or HTTPS links.';
  const oldLinks = httpsLinks(oldText);
  if ([...httpsLinks(newText)].some((link) => !oldLinks.has(link))) return 'Remove any new HTTPS links.';
  return '';
}

/** What moTextError would say of the words the handbook will show: a backslash escape can hide a tag or an address in the
 *  Markdown. Text the topic already had is let through, as mo's apply-edit does. */
export function moTopicBlocksError(oldText, oldBlocks, newBlocks) {
  const old = new Set(proseStrings(oldBlocks));
  const fresh = proseStrings(newBlocks).filter((text) => !old.has(text));
  return moTextError({ oldText: [oldText, ...old].join('\n\n'), newText: fresh.join('\n\n'), note: '' }, Infinity);
}
