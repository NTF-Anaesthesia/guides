-- The Junior guide (was the Resident guide) moves to /junior.
UPDATE pages SET slug = 'junior' WHERE space = 'guides' AND slug = 'resident';
