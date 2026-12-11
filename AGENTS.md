# guides

Instructions for every AI assistant working here (Claude Code reads this through `CLAUDE.md`).
Members' guides wiki for the department, at https://guides.anantf.com (https://anantf.com/guides forwards
there): the whole site is behind the shared sign-in (`NTF-Anaesthesia/ntf-id`); how-to pages for anyone signed in and
members-only guides.
Pages and their history live in the Worker's D1 database, never in this repo. Deployed by GitHub Actions
(`deploy.yml`) as the Worker `guides`.

## Public here, private elsewhere

Anything merged here is public. Keep only code, docs, general rules and **made-up** sample data. Never commit
secrets, tokens, personal data, real names or patient details. Private notes belong in this repo's private pair
(`guides-private`, in the same organisation; it holds the notes for both `ntf-id` and `guides`) and the shared notes repo; never copy anything from there into this repo,
a PR or an issue (neutral pointers like "ask the owner" are fine).

## Rules that bite

- Guide text never goes into this repo, a static file, a test fixture, a screenshot or a PR: it lives only in the
  database. Tests use made-up pages.
- Sign-in first: signed out, the Worker answers only the one sign-in view (the same for every address; no title, text
  or link of any page, in the screen or the head) and an empty 401 for page parts. The gate sits before the route
  table (`src/app.js`); nothing may be answered ahead of it. Every answer is `private, no-store`.
- A locked page's text is sent only after the Worker has checked the session with `ntf-id`; every route that can show
  page text checks the page's read level first and answers `Cache-Control: private, no-store`.
- Markdown is drawn to HTML by the Worker only (raw HTML off, allow-listed link types); no browser-side rendering.
- No third-party script on any page, except the owner's core at `https://core.anawj.com` (app-ui's router and
  app-wiki's screens, exact pinned versions, never a moving address); a Content-Security-Policy with no inline script.
- The wiki's own code (store, sections, diff, renderer, the wiki's screens and their tests) lives in app-wiki
  (`flamingbeing/app-wiki`, private, read access for the maintainers); fixes there go through the owner, then this
  repo bumps the version (`package.json`, `package-lock.json`, `CORE_WIKI` in `src/http.js`, the import in
  `public/app.js`; `test/shell.test.mjs` fails if they disagree).
- Which core parts this app uses, how they are pinned and the router, Back and part rules: `docs/core.md` in
  `NTF-Anaesthesia/mo` (public). A core or app-wiki fix is the owner's: ask him, then bump the pin here.
- Read `NOTES.md` and `STATUS.md` before changing the app.
- Relative paths inside the app; links to other NTF pages are absolute, e.g. https://anantf.com/.
- Installable web apps cancel the browser's automatic install prompt: here `public/app.js` does it
  (`beforeinstallprompt`, `preventDefault`), not an inline script in the `<head>`, which the CSP would block. Keep the
  manifest, icons and service worker: installable, never prompted. No install buttons (Settings has no Install row).

## Checks before merging

- `npm run install-deps` once (`npm ci` through `tools/install.mjs`; installs app-wiki from its private repo: needs read access, or the deploy key in Actions), then
  `node tools/check.mjs` (run by `.github/workflows/checks.yml`): syntax of every source file, then the unit tests
  (`node:sqlite` stands in for D1 with the real migrations; Node 22 or later). Includes the level matrix
  (`test/levels.test.mjs`): every route in `src/app.js` `ROUTES` must have an entry there, or the test fails.
- New table or column: a new file in `migrations/`, applied with `npx wrangler d1 migrations apply guides --remote`
  **before** merging (the deploy workflow does not apply migrations).
- Browser tests (on a maintainer's machine, never a GitHub job): `npm run e2e` (`e2e/`; `PW_CHROMIUM` for a local
  Chromium). Back, scroll, Forward, saves, locked pages, Sign out, drafts, Settings and the update prompt, the iPhone
  edge swipe, with zero CSP errors on every screen.
- A change to what is read from the database: `node tools/d1-copy-check.mjs` against an export of the live D1 kept
  outside the repo (NOTES.md).
- Push branches inside this repo, not from a fork: forks get no secrets, so their checks cannot install app-wiki.
- After a deploy: `TEST_DOOR_SECRET=... node tools/live-check.mjs` (ntf-id's test-door bots at every level) and read
  the Deploy run's log for `Uploaded guides`, not just the green tick.

## Working with the maintainers

- Instructions mostly come from a phone. Work through a request to the end; ask only when a decision is genuinely
  the maintainers'. When asked to plan, plan and wait.
- Keep each PR small and finished on its own. Start PR titles with the app: "guides: …".
- Merge your own PRs once the checks pass, then report with the PR link and call `unsubscribe_pr_activity`.
- Push once per finished step, not after every small commit (limited build minutes).
- Keep `NOTES.md` (lasting decisions, how to test) and `STATUS.md` (now, waiting, next, dated decisions) up to date.
- Plain words, short; explain technical terms briefly the first time.

## Token savers

- `.claude/settings.json` is only read when a session has exactly one repo attached; sessions usually attach the
  shared notes repo as well, so keep the environment's settings in step.
- Add generated and very large files to the `deny` list in `.claude/settings.json` and say so here.
- Run only the touched app's tests while iterating and the full run once before merge.

## Private notes and repo layout

Private notes: `NTF-Anaesthesia/ntf-hub-attach-always` (private, org members only). At the start of a session attach it
(`add_repo`) and read its `AGENTS.md`; save lasting notes there, never here. Repo layout: one repo per app or app
group, public code plus a `-private` pair; a new app gets its own repo (test in ntf-hub-attach-always `hub/new-repo.md`),
never a folder here.
