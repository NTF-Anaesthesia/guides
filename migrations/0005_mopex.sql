-- A MOPEX level below resident (ntf-id has it too). SQLite cannot change a CHECK in place, so the pages table is
-- rebuilt with the same rows (copy, drop, create, copy back: putting the rows back under the same name settles the
-- deferred foreign keys); revisions keep pointing at the same page ids. Then the New MO and Junior guides open
-- from MOPEX up.
PRAGMA defer_foreign_keys = on;

CREATE TABLE pages_copy AS SELECT * FROM pages;
DROP TABLE pages;

CREATE TABLE pages (
  id INTEGER PRIMARY KEY,
  space TEXT NOT NULL DEFAULT 'guides',
  slug TEXT NOT NULL CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  read_level TEXT NOT NULL DEFAULT 'consultant'
    CHECK (read_level IN ('open', 'signedin', 'mopex', 'resident', 'senior', 'consultant')),
  edit_level TEXT NOT NULL DEFAULT 'consultant'
    CHECK (edit_level IN ('signedin', 'mopex', 'resident', 'senior', 'consultant')),
  position INTEGER NOT NULL DEFAULT 0,
  current_rev INTEGER REFERENCES revisions(id),
  UNIQUE (space, slug)
);
INSERT INTO pages (id, space, slug, title, summary, read_level, edit_level, position, current_rev)
  SELECT id, space, slug, title, summary, read_level, edit_level, position, current_rev FROM pages_copy;
DROP TABLE pages_copy;

UPDATE pages SET read_level = 'mopex', edit_level = 'mopex' WHERE space = 'guides' AND slug IN ('new-mo', 'junior');
