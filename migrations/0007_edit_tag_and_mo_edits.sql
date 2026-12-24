ALTER TABLE pages ADD COLUMN edit_tag TEXT;

CREATE TABLE mo_edits (
  id INTEGER PRIMARY KEY,
  page TEXT NOT NULL,
  src TEXT NOT NULL,
  old_text TEXT NOT NULL,
  new_text TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL CHECK (status IN ('waiting','approved','applying','live','declined','stale','failed')),
  by_member INTEGER NOT NULL,
  by_email TEXT NOT NULL,
  pr_url TEXT,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
