-- The first pages, with placeholder text only (the real text is imported into the live database, never into a repo).
-- Locked guides: whoever can read one can edit it. Open pages: edited at consultant level.

INSERT INTO pages (space, slug, title, summary, read_level, edit_level, position) VALUES
  ('guides', 'home', 'Guides', '', 'open', 'consultant', 0),
  ('guides', 'leave-and-call', 'Leave and call requests', 'Deadlines and how to put in leave, call and weekend requests.', 'open', 'consultant', 1),
  ('guides', 'baby-mo', 'Baby MO', '[MO guide](https://mo.anantf.com/guide/) and [Baby MO test](https://mo.anantf.com/test/)', 'open', 'consultant', 2),
  ('guides', 'resident', 'Resident guide', 'For residents.', 'resident', 'resident', 3),
  ('guides', 'senior-resident', 'Senior resident guide', 'For senior residents.', 'senior', 'senior', 4),
  ('guides', 'ac', 'AC guide', 'For associate consultants and above.', 'consultant', 'consultant', 5);

INSERT INTO revisions (page, body, author, author_name, at, note)
SELECT id,
  CASE slug
    WHEN 'home' THEN 'Guides for the department''s anaesthesia trainees and consultants. The open pages are for everyone; the guides need a Google sign-in.'
    WHEN 'leave-and-call' THEN 'The how-to for leave and call requests is being moved here.'
    WHEN 'baby-mo' THEN '- [MO guide](https://mo.anantf.com/guide/)' || char(10) || '- [Baby MO test](https://mo.anantf.com/test/)'
    ELSE 'This guide is being moved here.'
  END,
  NULL, 'Setup', 1796486400000, 'Placeholder'
FROM pages WHERE space = 'guides';

UPDATE pages SET current_rev = (SELECT max(r.id) FROM revisions r WHERE r.page = pages.id);
