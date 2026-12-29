// Renamed guides (29 Dec 2026, migration 0009) and the unsaved text a tab still holds under their old addresses
// (app-wiki's drafts: `<prefix>-draft:<member>:<page>:<section>`, and `<prefix>-pending` for a save just sent). The pages
// and their revisions are the same ones, so a draft and the revision it was typed against hold at the new address.
export const RENAMED = { 'new-mo': 'start', junior: 'work' };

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
