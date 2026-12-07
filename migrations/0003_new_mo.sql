-- A locked New MO guide (first month and admin) after Baby MO; the Resident guide is renamed Junior guide (same address).
-- Placeholder text only: the real text goes into the live database through the save route.

UPDATE pages SET position = position + 1 WHERE space = 'guides' AND position >= 3;

INSERT INTO pages (space, slug, title, summary, read_level, edit_level, position) VALUES
  ('guides', 'new-mo', 'New MO guide', 'Your first month, people, first day, leave and call, rosters.', 'resident', 'resident', 3);

INSERT INTO revisions (page, body, author, author_name, at, note)
SELECT id, 'This guide is being moved here.', NULL, 'Setup', 1796572800000, 'Placeholder'
FROM pages WHERE space = 'guides' AND slug = 'new-mo';

UPDATE pages SET current_rev = (SELECT max(r.id) FROM revisions r WHERE r.page = pages.id)
WHERE space = 'guides' AND slug = 'new-mo';

UPDATE pages SET title = 'Junior guide', summary = 'For MOs and residents: daily work, on call, PEC, periop and APS.'
WHERE space = 'guides' AND slug = 'resident';
