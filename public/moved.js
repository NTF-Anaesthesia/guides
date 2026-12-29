// Renamed guides (29 Dec 2026, migration 0009) and the unsaved text a tab still holds under their old addresses
// (app-wiki's drafts: `<prefix>-draft:<member>:<page>:<section>`, and `<prefix>-pending` for a save just sent). The pages
// and their revisions are the same ones, so a draft and the revision it was typed against hold at the new address.
export const RENAMED = { 'new-mo': 'start', junior: 'work' };
// Every old address the Worker sends on (src/retired.js).
export const OLD_ADDRESSES = ['baby-mo', ...Object.keys(RENAMED)];

/**
 * A tapped link to a #heading at an old address is left to the browser: a whole load keeps the #heading through the
 * Worker's redirect, which a page part's 401 cannot. The browser has resolved the link, however it was written, and the
 * Worker still decides where the viewer goes. Listens on the way down, before the router's own click.
 * @param {Event} ev
 */
export function loadWhole(ev) {
  const a = /** @type {HTMLAnchorElement | null} */ (/** @type {Element} */ (ev.target).closest?.('a[href]'));
  if (a?.hash && a.origin === a.ownerDocument.location.origin && OLD_ADDRESSES.includes(a.pathname.split('/')[1])) {
    a.setAttribute('data-route', 'off');
  }
}

/**
 * Moves the member's drafts to the new addresses; one already at the new address is never written over. Run before
 * app-wiki's screens start, which drop the pending mark.
 * @param {Storage | null} s @param {{ PREFIX: string, PENDING: string }} k @param {string} member
 * @returns {{ href: string, moved: boolean } | null} set when a save sent to an old address did not go through: the
 *   editor at the new address, and whether the text of that save is the one it will show
 */
export function moveDrafts(s, k, member) {
  if (!s || !member) return null;
  const pending = s.getItem(k.PENDING);
  let refused = null;
  for (const key of Array.from({ length: s.length }, (_, i) => s.key(i))) {
    if (!key?.startsWith(`${k.PREFIX}${member}:`)) continue;
    const [slug, section] = key.slice(`${k.PREFIX}${member}:`.length).split(':');
    if (!Object.hasOwn(RENAMED, slug)) continue;
    const to = `${k.PREFIX}${member}:${RENAMED[slug]}:${section}`;
    const moved = s.getItem(to) === null;
    if (moved) {
      try { s.setItem(to, s.getItem(key)); } catch { continue; } // full: it stays where it is
      s.removeItem(key);
    }
    if (key === pending) refused = { href: `/${RENAMED[slug]}/edit${section === 'all' ? '' : `?section=${section}`}`, moved };
  }
  return refused;
}

/** The page of a renamed guide, drawn for someone who may not edit it @param {HTMLElement} screen @param {string} url */
const readOnlyRenamed = (screen, url) => {
  const slug = url.split(/[?#]/)[0].slice(1);
  return Object.values(RENAMED).includes(slug) && screen.querySelector('article.guide-text:not(.is-editable)') ? slug : null;
};

/**
 * Someone who could edit before the rename and cannot now has no editor to get their unsaved text back from: the renamed
 * guide's page shows it, read-only, for as long as the tab keeps it. Run after moveDrafts, on every screen drawn.
 * @param {HTMLElement} screen @param {string} url @param {Storage | null} s @param {{ PREFIX: string }} k @param {string} member
 * @returns {boolean} whether any was shown
 */
export function showKept(screen, url, s, k, member) {
  const slug = readOnlyRenamed(screen, url);
  if (!s || !member || !slug || screen.querySelector('.guide-kept')) return false;
  const texts = [];
  for (let i = 0; i < s.length; i++) {
    const key = s.key(i);
    if (!key?.startsWith(`${k.PREFIX}${member}:${slug}:`)) continue;
    try {
      const { text } = JSON.parse(s.getItem(key) || 'null');
      if (typeof text === 'string') texts.push(text);
    } catch { /* not a draft */ }
  }
  if (!texts.length) return false;
  const doc = screen.ownerDocument;
  const kept = doc.createElement('div');
  kept.className = 'guide-kept';
  const note = doc.createElement('p');
  note.className = 'guide-error';
  note.setAttribute('role', 'alert');
  note.textContent = 'This guide has moved and you can no longer edit it, so your unsaved text has not been saved. ' +
    'It is kept in this tab: copy it and ask a senior resident or consultant to add it.';
  kept.append(note);
  for (const text of texts) {
    const box = doc.createElement('textarea');
    box.className = 'app-input guide-box';
    box.readOnly = true;
    box.rows = 8;
    box.setAttribute('aria-label', 'Your unsaved text');
    box.defaultValue = text; // not typed here: an update may still reload the page
    kept.append(box);
  }
  screen.prepend(kept);
  return true;
}

/** Says so at the top of the screen showing @param {HTMLElement} screen @param {{ href: string, moved: boolean }} refused */
export function sayMoved(screen, { href, moved }) {
  const doc = screen.ownerDocument;
  const note = doc.createElement('p');
  note.className = 'guide-error guide-moved';
  note.setAttribute('role', 'alert');
  const link = doc.createElement('a');
  link.href = href;
  link.textContent = 'Open the editor';
  note.append(`This guide has moved, so your save did not go through. Your text is kept in this tab${
    moved ? '' : '; it comes back once you save or throw away the newer unsaved text in the editor'}. `, link);
  screen.prepend(note);
}
