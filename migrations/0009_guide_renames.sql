-- New addresses and titles for the guides (29 Dec 2026), and edit levels so senior residents and consultants edit the
-- guides trainees read. UPDATEs only: page ids, revisions, current_rev, positions and read levels stay as they are.
-- Apply before the code that goes with it is deployed. The old addresses are redirected in src/app.js (RETIRED).

UPDATE pages SET title = 'Leave & Call Requests', edit_level = 'senior',
  summary = 'Deadlines, limits by grade, MC and how to put in requests.'
WHERE space = 'guides' AND slug = 'leave-and-call';

UPDATE pages SET slug = 'start', title = 'Starting at NTFGH', edit_level = 'senior',
  summary = 'Admin for everyone joining: people, first day, access, rosters and claims.'
WHERE space = 'guides' AND slug = 'new-mo';

UPDATE pages SET slug = 'work', title = 'Working at NTFGH', edit_level = 'senior',
  summary = 'What works differently here: OT, on call, PEC and pain.'
WHERE space = 'guides' AND slug = 'junior';

UPDATE pages SET title = 'Registrar On Call & Lists', summary = 'Registrar calls, manpower and adding cases.'
WHERE space = 'guides' AND slug = 'senior-resident';

UPDATE pages SET title = 'AC Guide' WHERE space = 'guides' AND slug = 'ac';
