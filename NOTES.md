# guides: notes

Lasting rules live in `AGENTS.md`. Points worth remembering (how to test, gotchas, why something is the way it is) go here.

- Installable web apps stay installable but are never prompted (see `AGENTS.md`). The prompt is cancelled in
  `public/app.js`, not inline, because the Content-Security-Policy allows no inline script. `public/sw.js` caches
  nothing, so locked pages are never stored on a device.
- Tests: `node tools/check.mjs`. Page text in tests is invented marker text; the level matrix checks that no marker
  reaches a viewer below its page's level and that none is in `public/`, `src/`, `migrations/` or `tools/`.
- Card summaries on the home page are shown to everyone, even for locked pages: never put guide text in a summary.
- markdown-it draws table alignment as `style` attributes, which the CSP blocks; `src/render.js` turns them into
  `ta-left|right|center` classes.
- Local run: `npx wrangler d1 migrations apply guides --local`, then
  `npx wrangler dev --port <free port> --inspector-port <free port>`. Without `ntf-id` running locally every
  visitor is signed out; signed-in checks run live with `tools/live-check.mjs`.
- The zone injects Cloudflare's Web Analytics beacon; the CSP blocks it (one console error per page) until the zone
  stops injecting on this host.
- Who saved a page (the name in "Last changed", History, diffs, Recent changes, the conflict line) is shown only to
  members (resident or above, or admins) who can read the page (`canSeeHistory`). Signing in with any Google account
  gives level none, which is not a member. New revisions store the Google name, never the email.
- When `ntf-id` fails or takes longer than 5 s, the home page and open pages are still answered as to a signed-out
  reader (never cached, with a line saying so); locked pages, history, editing and every POST answer 503.
- HEAD runs the GET handler and drops the body; 405 answers carry `Allow`. The level matrix checks HEAD on every path.
- Drafts (`public/app.js`): the key of a save sent sits in `guides-pending`, which the very next page reads and drops;
  only if that page says "Saved." or "Nothing changed" (`data-done`) for the same page is the draft cleared, so a
  refused save keeps it and a later "Saved." never clears it. Kept through a signed-out page load so a session that
  ran out while typing loses nothing. A tap on Sign out (or "Use another Google account") only marks the tab
  (`guides-signout`); the drafts go on the first page after it with nobody signed in, so cancelling keeps them. Cleared
  when another member signs in. "Throw it away" on the brought-back note drops one. Tested in `test/script.test.mjs`
  (the script in a small fake browser).
- Two saves on different sections of a page: if the section he edited is unchanged in the newer version, his section
  goes onto it (`untouchedSection` in `src/app.js`); the same section changed, or a whole-page edit, is a conflict.
- Saves and Cancel land at the section's heading (`sectionAnchor`); the "Saved." query is taken out of the address by
  the page script. Long guides (three or more main headings) get a folded contents list from the same render.
- markdown-it is 14.3.3 (fixes the linkify and reference-definition slow paths, GHSA-253c-mchw-3w2r,
  GHSA-38c4-r59v-3vqw, GHSA-gfr2-rv44-r23c); `test/review2.test.mjs` times each advisory input at 90 KB. Section
  titles are trimmed (14.3 keeps a trailing non-breaking space). `wrangler.jsonc` caps CPU at 1 s a request.
