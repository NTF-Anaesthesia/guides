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
