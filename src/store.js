// D1 queries. Every read that returns page text goes through getPage(); callers check the read level first.

const PAGE_COLS = 'p.id, p.space, p.slug, p.title, p.summary, p.read_level, p.edit_level, p.position, p.current_rev';

export async function listCards(db, space) {
  const { results } = await db.prepare(
    `SELECT ${PAGE_COLS} FROM pages p WHERE p.space = ? AND p.position > 0 ORDER BY p.position, p.id`,
  ).bind(space).all();
  return results || [];
}

// The page row only (no text): enough to decide whether the viewer may read it.
export async function getPageMeta(db, space, slug) {
  return db.prepare(`SELECT ${PAGE_COLS} FROM pages p WHERE p.space = ? AND p.slug = ?`).bind(space, slug).first();
}

// The text of the current revision, with who saved it and when.
export async function getCurrentText(db, page) {
  if (!page.current_rev) return null;
  return db.prepare('SELECT id, body, author_name, at, note FROM revisions WHERE id = ? AND page = ?')
    .bind(page.current_rev, page.id).first();
}

// One revision of a page (callers check the page's read level first).
export async function getRevision(db, page, id) {
  return db.prepare('SELECT id, page, body, author_name, at, note, base_rev FROM revisions WHERE id = ? AND page = ?')
    .bind(id, page.id).first();
}

// The revision saved just before `id` on the same page.
export async function previousRevision(db, page, id) {
  return db.prepare('SELECT id, body, author_name, at, note FROM revisions WHERE page = ? AND id < ? ORDER BY id DESC LIMIT 1')
    .bind(page.id, id).first();
}

// Newest first, without the text: `limit` versions older than `before` (a revision id), or the newest ones.
export async function listRevisions(db, page, { before = null, limit = 100 } = {}) {
  const { results } = before
    ? await db.prepare('SELECT id, author_name, at, note FROM revisions WHERE page = ? AND id < ? ORDER BY id DESC LIMIT ?')
      .bind(page.id, before, limit).all()
    : await db.prepare('SELECT id, author_name, at, note FROM revisions WHERE page = ? ORDER BY id DESC LIMIT ?')
      .bind(page.id, limit).all();
  return results || [];
}

// Saves a new revision only if the page's current revision is still `baseRev` (the one the editor opened). The insert
// and the move of current_rev run in one batch (one transaction), and the insert itself re-checks current_rev, so of
// two saves against the same revision exactly one wins. Returns { id } or { conflict: true }.
export async function saveRevision(db, page, { body, who, note = '', baseRev }) {
  const author = who && who.id != null ? who.id : null;
  // The Google name only, never the email (names can be shown to other members; emails are not).
  const name = (who && who.name) || 'A member';
  const [ins] = await db.batch([
    db.prepare(
      'INSERT INTO revisions (page, body, author, author_name, at, note, base_rev) ' +
      'SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pages WHERE id = ? AND current_rev IS ?)',
    ).bind(page.id, body, author, name, Date.now(), note, baseRev, page.id, baseRev),
    db.prepare('UPDATE pages SET current_rev = (SELECT max(id) FROM revisions WHERE page = ?) WHERE id = ? AND current_rev IS ?')
      .bind(page.id, page.id, baseRev),
  ]);
  if (!ins || !ins.meta || ins.meta.changes !== 1) return { conflict: true };
  return { id: ins.meta.last_row_id };
}

// The latest changes on pages whose read level is in `levels` (the ones this reader may read).
export async function recentChanges(db, space, levels, limit = 50) {
  if (!levels.length) return [];
  const marks = levels.map(() => '?').join(', ');
  const { results } = await db.prepare(
    `SELECT r.id, r.author_name, r.at, r.note, p.slug, p.title FROM revisions r JOIN pages p ON p.id = r.page ` +
    `WHERE p.space = ? AND p.read_level IN (${marks}) ORDER BY r.id DESC LIMIT ?`,
  ).bind(space, ...levels, limit).all();
  return results || [];
}
