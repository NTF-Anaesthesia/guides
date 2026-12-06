-- guides: pages and their revisions. Times are milliseconds since 1970 (Date.now()).
-- Levels: 'open' (anyone, signed in or not), 'signedin' (any signed-in person), 'resident', 'senior', 'consultant'.
-- A page's text is the body of its current revision; nothing is ever deleted (a restore is a new revision).

CREATE TABLE pages (
  id INTEGER PRIMARY KEY,
  space TEXT NOT NULL DEFAULT 'guides',   -- other parts of anantf can become wiki spaces later
  slug TEXT NOT NULL CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',       -- one line for the home card (Markdown, links allowed)
  read_level TEXT NOT NULL DEFAULT 'consultant'
    CHECK (read_level IN ('open', 'signedin', 'resident', 'senior', 'consultant')),
  edit_level TEXT NOT NULL DEFAULT 'consultant'
    CHECK (edit_level IN ('signedin', 'resident', 'senior', 'consultant')),
  position INTEGER NOT NULL DEFAULT 0,    -- order on the home page; 0 = not a card (the home page itself)
  current_rev INTEGER REFERENCES revisions(id),
  UNIQUE (space, slug)
);

CREATE TABLE revisions (
  id INTEGER PRIMARY KEY,
  page INTEGER NOT NULL REFERENCES pages(id),
  body TEXT NOT NULL CHECK (length(CAST(body AS BLOB)) <= 92160),   -- 90 KB of Markdown
  author INTEGER,                         -- ntf-id member id; empty for the first placeholder text
  author_name TEXT NOT NULL,              -- the name at the time of the save
  at INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',          -- the optional one-line edit note
  base_rev INTEGER REFERENCES revisions(id)   -- the revision the editor opened (conflict check)
);
CREATE INDEX revisions_page ON revisions(page, id);
CREATE INDEX revisions_at ON revisions(at);
