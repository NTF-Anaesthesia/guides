import { parseBlocks } from 'app-wiki';
import { checkProseText, checkTopicBlocks, HTML_TAG } from './content-rules.js';
import { markdownToBlocks, proseStrings, validTopicSrc } from './mo-topic.js';

export const MAX_MO_TEXT = 8000;
export const MAX_MO_TOPIC_TEXT = 64000;
export const MAX_MO_NOTE = 1000;

// Allow the layout characters used by a multiline text box.
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
// The publisher (mo's apply-edit) takes no control character in new text but the line break, so not a tab either.
const NEW_TEXT_CONTROL = /[^\P{Cc}\n]/u;
const HTTPS = /^https:\/\//i;

/** New text as it is checked and saved, for a field and a topic: line breaks are \n, and a tab is four spaces, as the
 *  handbook's Markdown reads it. */
export const moNewText = (text) => text?.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');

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

/** Checked before anything else: a text this long is neither drawn nor compared. */
export const moLengthError = ({ newText, note }, max = MAX_MO_TEXT) =>
  (newText.length > max || note.length > MAX_MO_NOTE ? 'Check the length of the new text and note.' : '');

const HTML_ERROR = 'Remove the HTML tags from the new text.';

function moTextError({ oldText, newText, note }) {
  if (NEW_TEXT_CONTROL.test(newText) || CONTROL.test(note)) return 'Remove the control characters.';
  if (HTML_TAG.test(newText)) return HTML_ERROR;
  return linkError(oldText, newText);
}

function linkError(oldText, newText) {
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
  if (fresh.some((text) => NEW_TEXT_CONTROL.test(text))) return 'Remove the control characters.';
  // One text at a time, as apply-edit does: a "<" in one paragraph and a ">" in the next are no tag.
  if (fresh.some((text) => HTML_TAG.test(text))) return HTML_ERROR;
  return linkError([oldText, ...old].join('\n\n'), fresh.join('\n\n'));
}

const BLOCK_WORDS = {
  p: 'paragraph', h: 'heading', key: 'key points', callout: 'callout', details: 'folded section', dl: 'definitions', check: 'checklist',
};
/** "#3(details)#0(p).text: message" (content-rules.js) -> "Block 4 (folded section), block 1 (paragraph): message" */
function inWords(problem) {
  const [, places, message] = /^((?:#\d+\(\w+\))*)[^:]*: ([\s\S]*)$/.exec(problem) || [null, '', problem];
  const where = Array.from(places.matchAll(/#(\d+)\((\w+)\)/g), ([, i, t]) => `block ${Number(i) + 1} (${BLOCK_WORDS[t] || t})`).join(', ');
  return where ? `B${where.slice(1)}: ${message}` : message;
}

const unique = (problems) => [...new Set(problems.filter(Boolean))];

/** Everything the publisher would refuse in one field's new text, in words. An empty list: it may be saved. */
export const moFieldProblems = (fields) => unique([moTextError(fields), ...checkProseText(fields.newText)]);

/** The same for a whole topic, against the live one ({ blocks }) that `oldText` is the Markdown of. */
export function moTopicProblems(fields, topic) {
  const textError = moTextError(fields);
  let blocks;
  try {
    blocks = markdownToBlocks(fields.newText, topic.blocks);
  } catch (e) {
    if (e?.code !== 'rejected') throw e;
    return unique([textError, e.message]);
  }
  return unique([textError || moTopicBlocksError(fields.oldText, topic.blocks, blocks), ...checkTopicBlocks(blocks).map(inWords)]);
}
