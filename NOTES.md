# guides: notes

Lasting rules live in `AGENTS.md`. Points worth remembering (how to test, gotchas, why something is the way it is) go here.

- Installable web apps stay installable but are never prompted (see `AGENTS.md`). The prompt is cancelled in
  `public/app.js`, not inline, because the Content-Security-Policy allows no inline script; Settings has no Install
  row (`install: false`). `public/sw.js` caches nothing, so locked pages are never stored on a device.
- app-wiki installs from the public HTTPS release tarball with `node tools/install.mjs` (`npm ci`). The check and
  deploy workflows use the same lockfile and install command.
- The MO edit queue stores proposals in D1. Only the proposed replacement belongs in publication output. Keep the
  private note and submitter details in the queue. The publishing stage needs to match the old quote to the addressed
  source field before applying a proposal.
- `src/topic-md.js` and `src/content-rules.js` mirror `mo/guide/js/topic-md.js` and `mo/guide/js/content-rules.js` in
  `NTF-Anaesthesia/mo`, byte for byte: never edit them here. The publisher compares the stored old text with its own
  Markdown of the topic, so copy any change there here too, or topic edits go stale. `test/mo-rules.test.mjs` compares
  them, and tries every real topic, against a checkout of mo: `MO_REPO=<path> node tools/check.mjs` (skipped without
  one, so also on GitHub).
- `/edit-mo` runs the handbook's rules (`moFieldProblems`, `moTopicProblems` in `src/mo-edits.js`) on Preview and Submit.
  Preview answers 200 with the problems above the preview; Submit saves nothing and answers 400 with the text kept.
  New text goes through `moNewText` first (a tab becomes four spaces): `apply-edit` takes no control character but `\n`.
- What the topic editor leaves out (`TOPIC_EDITOR` in `public/app.js`) follows what `src/topic-md.js` refuses.
  A locked block's id (`mo-block-<path>-<hash8>`) holds a hash of its content, so a changed or swapped quiz is stale too.
- A handbook module is read up to 512 KB (`MAX_MO_MODULE_BYTES`). A longer, unreadable or misshapen one is a 503.
- The wiki's edit screens open in app-wiki's visual editor. Browser tests that type into the plain box start with
  `inMarkdown(page)` (`e2e/helpers.mjs`).
- The app shell (7 Dec 2026): `public/app.js` makes app-ui's router with app-wiki's routes and screens; the first
  screen is the server's page (adopted), later ones are page parts (`/_part<address>`, README "Page parts"). Back is a
  history step that keeps each screen's scroll; the screens under a save are drawn again when Back reaches them.
  Sign in and Sign out are whole page loads (another site), so after Sign out nothing drawn for the member stays in
  memory, and every entry Back reaches is drawn again by the server.
- Settings and the update prompt (7 Dec 2026, B2): `/settings` is a route of its own (the gear in the bar), drawn by
  the server as a frame and filled by app-ui's `settings-screen.js` with only its About group (Version, Check for
  updates, About). Updates are app core's `update/register.js`: `public/sw.js` carries a `VERSION` that the deploy
  stamps (`tools/stamp-versions.mjs`, `guides-<commit date>-<sha8>`; `guides-dev` unstamped) and answers it to
  `{type: 'update:version'}`; a new worker takes over at once and the page reloads by itself only when `canReload` in
  `public/app.js` says nothing would be lost (no Save on its way, no box with unsaved text), else at the next field
  left. sw.js has no fetch handler still.
- After a refused save (409, a conflict) the shell marks the screens under it stale (`router.invalidate()` in
  `onDraw`), so Back shows the newer text; this belongs in app-wiki at its next release.
- Browser tests (`e2e/`, on a maintainer's machine, never a GitHub job): `shell.spec` (Back, scroll, saves,
  parts), `app.spec` (Settings, the update prompt, the iPhone edge swipe, Preview and conflicts in place, zero CSP
  violations on every screen), `drafts.spec` (the drafts rules above, moved from the old page-script tests).
  `e2e/helpers.mjs` holds an auto fixture that fails a test on any CSP violation or page error. The fake sign-in site
  is another origin (`127.0.0.1` while the app is `localhost`), as id.anantf.com is. Chromium's own touch back
  gesture also goes back, so the swipe test checks the app's swipe by its look halfway (the guide moved by the finger).
  Each Back, scroll and update test was shown to fail on the code before the shell, and on one-line breakages (PR #10).
- Before a deploy that changes what is read from the database: `node tools/d1-copy-check.mjs <export.sql>` against a
  copy of the live D1 (exported outside the repo, deleted after): schema against the migrations, and every screen for
  every reader with no text of a page he may not read.
- 29 Dec 2026: open pages are edited at their `edit_level`, never below senior (`canEdit` in `src/levels.js`).
- 29 Dec 2026: renaming a page's address: an UPDATE of `slug` in a migration (ids and history stay) and an entry in
  `RETIRED` (`src/retired.js`) from each old slug straight to the current one, so it stays a single hop. List it in
  `public/moved.js` too: a tapped `#heading` link to an old slug loads whole (a page part's redirect drops the
  heading), unsaved text moves to the new address, a refused save is reported, and someone who can no longer edit is
  shown their text, read-only, on the new page.
- Tests: `node tools/check.mjs`. Page text in tests is invented marker text; the level matrix checks that no marker
  reaches a viewer below its page's level and that none is in `public/`, `src/`, `migrations/` or `tools/`.
- Card summaries on the home page are shown to everyone signed in, even for locked pages: never put guide text in a
  summary.
- Sign-in first (11 Dec 2026): the sign-in view is not a wiki screen, so `public/app.js` makes no router there; it
  still runs the drafts clean-up (Sign out ends on that view) and carries a shared link's `#heading` into the return
  address.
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
- Restore brings back old text, so it needs `canSeeHistory` as well as the edit right: level none may edit a
  signed-in page but not restore it (7 Dec 2026; test in `test/levels.test.mjs`).
- When `ntf-id` fails or takes longer than 5 s, every address asked with a session cookie answers 503 "Try again"
  (without a cookie: the sign-in view). Open pages are no longer served while it is down: nobody can be told apart.
- HEAD runs the GET handler and drops the body; 405 answers (to a member) carry `Allow`, a signed-out POST is 403. The level matrix checks HEAD on every path.
- Drafts (app-wiki's screens, `prefix: 'guides'`, so the keys and drafts from before the shell carry on): the key of a save sent sits in `guides-pending`, which the very next page reads and drops;
  only if that page says "Saved." or "Nothing changed" (`data-done`) for the same page is the draft cleared, so a
  refused save keeps it and a later "Saved." never clears it. Kept through a signed-out page load so a session that
  ran out while typing loses nothing. A tap on Sign out (or "Use another Google account") only marks the tab
  (`guides-signout`); the drafts go on the first page after it with nobody signed in, so cancelling keeps them. Cleared
  when another member signs in. "Throw it away" on the brought-back note drops one; the same button then reads "Bring
  it back" until he types or leaves the page (the copy is kept in the page, not in storage). Tested in app-wiki and
  in `e2e/` here.
- Two saves on different sections of a page: if the section he edited is unchanged in the newer version, his section
  goes onto it (`untouchedSection` in `src/app.js`); the same section changed or a whole-page edit is a conflict. A
  heading line that repeats in the version he opened (two "Notes" sections) is found by number, and only while the
  page's whole heading outline (rank and title of every heading) is unchanged (`findSection` in `src/sections.js`);
  otherwise it is a conflict whose message says the heading appears more than once. Nothing is written that he was
  not shown in his own section.
- Saves and Cancel land at the section's heading (`sectionAnchor`); the "Saved." query is taken out of the address by
  the page script. Long guides (three or more main headings) get a folded contents list from the same render.
- markdown-it is 14.3.3 (fixes the linkify and reference-definition slow paths, GHSA-253c-mchw-3w2r,
  GHSA-38c4-r59v-3vqw, GHSA-gfr2-rv44-r23c); `test/review2.test.mjs` times each advisory input at 90 KB. Section
  titles are trimmed (14.3 keeps a trailing non-breaking space). `wrangler.jsonc` caps CPU at 1 s a request.
- Timed tests (`test/timing.mjs`): one warm-up, then the fastest of several runs, because a single cold run against a
  fixed limit failed on GitHub's shared runners. The renderer inputs are timed against harmless text of the same size
  in the same run (a ratio: 200 for linkify and html inputs, 50 for reference definitions); markdown-it 14.1.0 gave
  740 to 3300 and 136 to 142, 14.3.3 gives 2 to 50 and 17 to 20 (the build machine, 7 Dec 2026). An 800 ms ceiling backs them up (7 Dec 2026, round 4: under the live 1 s CPU cap, so a
  slowdown that hits every input alike, which a ratio cannot see, still fails the tests).
- HTML answers carry `Content-Encoding: gzip` when the browser accepts it (`gzipped()` in `src/http.js`): the runtime
  compresses as it sends. `no-transform` stays (it keeps Cloudflare's beacon out) and would otherwise stop all
  compression. `Vary` is `Accept-Encoding`.
- "Saved.", "Restored." and "Nothing changed" show only to someone signed in and are left out of the sign-in and
  sign-out return addresses. History pages hold 100 versions (`?before=<id>` for older ones).
- Return addresses to id.anantf.com (`backUrl` in `src/views.js`) keep only the query words the site reads (`section`,
  `before`) and only as numbers (7 Dec 2026, round 4): pages are compressed, and outsider-chosen text echoed beside
  guide text in a compressed page is the shape of the BREACH attack. The sign-in view returns to the address asked for.
- Failed or refused Saves (padlock, 403, 413, 500, 503 on a POST) say "Nothing was saved. Your text is kept in this
  tab" and link back to the editor; the 503 page (sign-in check failed) has no Sign in link in the bar. An answer from
  ntf-id that is not `{ who, setCookie }` counts as a failed check, never as signed out; a renewed cookie that
  `Headers` refuses is skipped.
- Page script (now app-wiki's screens): a signed-in page restored from the back/forward cache (Safari keeps even no-store pages) is reloaded,
  so nothing shows after Sign out without a server check; Save while the browser says it is offline sends nothing and
  says the text is kept (a dead Wi-Fi that still claims online ends on the browser's own error page; the text is kept
  either way). No service-worker fetch handler: it would store pages on the device.
- Known and accepted (29 Dec 2026): following an in-app link to a `#heading` at an old address loads the page whole, so
  Back then opens the guides home. No current page has such a link; use the new addresses in new text.
