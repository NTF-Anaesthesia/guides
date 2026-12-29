# guides: status

## Now
- 29 Dec 2026: guide renames and edit levels prepared (migration 0009, not yet applied): `/new-mo` is now `/start`,
  `/junior` is now `/work`, new titles and summaries, and senior residents and above edit the trainee guides. Apply the
  migration before the code is merged and deployed; then run `tools/live-check.mjs`.
- 11 Dec 2026: the directory marks only the guides the signed-in viewer cannot open with a lock icon.
- 11 Dec 2026: sign-in first. Signed out, the whole site is one sign-in view; `/baby-mo` retired (members go to
  `/new-mo`); the home page links the public handbook.
- Live at https://guides.anantf.com (6 Dec 2026): home with five cards and the reading side, levels checked on the
  server through `ntf-id`. Pages hold placeholder text until the guide text is imported.

## Waiting on the owners
- Nothing recorded here yet.

## Waiting on core
- Nothing.

## Next
- 24 Dec 2026: app-wiki 0.3.1, the handbook's writing rules on `/edit-mo` (Preview and Submit) and a drawn topic preview
  are prepared for review. `src/topic-md.js` and `src/content-rules.js` come from `NTF-Anaesthesia/mo` PR #51: merge
  that one first.
- 24 Dec 2026: app-wiki 0.3.0 (visual editor) and whole-topic MO edits (`/edit-mo?mode=topic`) are prepared for review.
  Apply migration 0008 before merging. The handbook's side is `NTF-Anaesthesia/mo` PR #50.
- 24 Dec 2026: app-wiki 0.2.0 and the MO edit queue are prepared for review. Migration 0007 adds page edit tags
  and proposal storage. Publication is a separate stage.
1. Wiki editing: section edit, preview, history, restore, recent changes.
2. Import of the guide text into the live database (never into this repo).

## Recently done
- 7 Dec 2026: app core rc.154: core fills the window for a short screen sliding away too, so the app's own
  `.is-leaving` rule goes; core's loading ring now shows on a slow part (since rc.153: it read colours and keyframes
  from theme.css and ui.css, which guides does not link). Tests for both, shown failing on rc.152 and rc.153.
- 7 Dec 2026: app core rc.152 (PR #15; rc.150 in #13, the app's own full-height rule in #14): a screen sliding in or
  still loading fills the window from core, so the app keeps only its rule for a screen sliding away.
- 7 Dec 2026: guides on the owner's core (PR #10): the wiki's server code from app-wiki 0.1.0 (installed with a
  read-only deploy key), an app shell on app-ui's router (Back, Forward, scroll and the iPhone edge swipe; screens
  drawn in place as page parts), Settings with core's About group and the update prompt (sw.js stamped at deploy);
  browser tests in `e2e/` on a maintainer's machine; `tools/d1-copy-check.mjs` run against a copy of the live D1.
- 7 Dec 2026: fifth review: deploys only from main and only after the unit tests pass; a `BOT_WRITES` switch for
  test-member saves (on for now); section saves treat twins spelled differently as twins; a failed Restore says
  nothing was restored; a locked guide's link gets a preview card with a neutral "Members only" line; a word about
  signing out on shared computers; "Back to the top" at the end of long guides; a second Save tap goes out when the
  browser wrongly says it is offline.
- 7 Dec 2026: fourth review: a locked card's Sign in returns to that guide; a section save on a page with a repeated
  heading goes through when the headings are unchanged; return addresses echo only the section and history page;
  failed saves say nothing was saved and the text is kept; a signed-in page is reloaded on Back after Sign out
  (Safari); Save while offline says so; odd sign-in answers count as a failed check; history paging edges; timed
  tests' ceiling under the CPU cap.
- 7 Dec 2026: third review: timed tests steady on slow runners (main was red); a section save on a page with two
  identical headings now asks instead of guessing; "Throw it away" can be undone; "Saved." no longer comes back after
  sign-in; pages go out gzip-compressed; history in pages of 100; pencils named after their section; screen-reader
  words for locked cards and the diff; print rules; long words wrap; the editor follows the phone's text size.
- 7 Dec 2026: second review: markdown-it 14.3.3 (slow-input advisories) and a 1 s CPU cap; a refused save's draft
  is no longer cleared by a later "Saved."; Sign out clears drafts only once it went through; saves on different
  sections no longer show a false conflict; back at the section after Save or Cancel; contents list on long guides;
  preview scrolled into view; "Saved." leaves the address; shared links to a heading survive sign-in; plainer level
  none wording; a link back to anantf.com on the home page.
- 7 Dec 2026: review fixes: editor names shown only to members who may see the history (the date to everyone);
  level none no longer opens History or Recent changes; HEAD answered like GET; open pages still open when the
  sign-in check is down; unsaved text kept through a failed save; section saves that would break the next heading
  refused; empty saves refused; faster heading ids; clearer padlock and refusal pages; 44 px pencils.
- 6 Dec 2026: reading side, level matrix, renderer with hostile-input tests, deploy workflow fixed (it skipped every deploy).
- 6 Dec 2026: repo created and filled from the template.

## Decisions
- 6 Dec 2026: a reader below a page's level gets a padlock page with status 403 (browsers log the 403 in the console).
- 6 Dec 2026: images are off in the renderer for now (the CSP allows images from this site only).
