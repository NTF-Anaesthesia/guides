-- Visible titles only (owner, 11 Dec 2026); addresses, levels and text history stay as they are.
UPDATE pages SET title = 'New MO Onboarding' WHERE space = 'guides' AND slug = 'new-mo';
UPDATE pages SET title = 'NTFGH Anaesthesia Duties' WHERE space = 'guides' AND slug = 'junior';
UPDATE pages SET summary = replace(summary, '[MO guide](', '[Anaesthesia Clinical Handbook](') WHERE space = 'guides' AND slug = 'baby-mo';
