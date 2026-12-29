# guides

Members' guides wiki for the department at https://guides.anantf.com (https://anantf.com/guides forwards there),
behind the shared anantf sign-in ([ntf-id](https://github.com/NTF-Anaesthesia/ntf-id)).

Rules for assistants and contributors: [AGENTS.md](AGENTS.md). State: [STATUS.md](STATUS.md). How to test: [NOTES.md](NOTES.md).

## How it works

- One Worker (`src/index.js`), D1 database `guides` (binding `DB`, schema in `migrations/`), and a service binding
  `ID` to `ntf-id`, which says who the `__Secure-ntf_sid` cookie belongs to and at what level.
- Sign-in first: signed out, every address answers the same sign-in view (`signInView`, status 200; 403 for a POST),
  whose button comes back to the address asked for (`public/app.js` adds the `#heading`).
- Pages have a read level (`open`, meaning anyone signed in, `signedin`, `resident`, `senior`, `consultant`) and an edit level. A page open to
  everyone signed in is edited by senior residents and above, or higher if its edit level says so. A page's text is
  sent only after the Worker has checked the level; a signed-in reader below it gets a padlock page (403), never the
  text. Every answer is `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`. Admins read everything.
- When a page has an `edit_tag`, editing requires read access and either that tag or admin access. Pages with an
  empty or null tag keep their existing edit rules.
- Old addresses (`RETIRED` in `src/app.js`: a retired page's, or a renamed page's old one) send members to the page
  there now and others home. A retired page has no card; it and its history stay in the database.
- The wiki itself (pages and revisions in D1, section saves that merge onto a newer version, conflicts, history,
  diffs, restore, Recent changes, and Markdown drawn on the server with markdown-it 14.3.3, raw HTML off, no images,
  a link allow-list) is **app-wiki** (installed by `npm run install-deps` from the public release tarball in
  `package-lock.json`). This repo keeps sign-in, levels (`src/levels.js`), HTTP (`src/http.js`), the page layout,
  home page and padlock page (`src/views.js`) and the routes (`src/app.js`).
- In the browser, `public/app.js` is the app shell: app-ui's router (`https://core.anawj.com/ui/<version>/`) holds
  the screens, Back, Forward and each screen's scroll; app-wiki's screens (`https://core.anawj.com/wiki/<version>/`)
  fetch each next screen as a **page part** the Worker draws and keep unsaved text. Both are pinned versions
  (`src/http.js` `CORE_UI`, `CORE_WIKI`, and the two imports in `public/app.js`). The page the server draws works
  whole without the script.
- Styles: the NTF kit (https://design.anantf.com/v1/app.css), app-ui's `screens.css`, app-wiki's `wiki.css`, then
  `public/app.css`. Files in `public/` are served without the Worker.

## Page parts

`/_part<address>` (for example `/_part/work/history`) answers the same route as `<address>`, with the same level
checks and headers, but only the screen's HTML: the title in `Wiki-Title`; after a save or restore an empty answer
with `Wiki-Go: <page address>` in place of the 303; and an empty `401` for a signed-out reader (the shell then loads the
address itself, whose sign-in view the server draws whole). The shell never fetches a page's own address, so a reload
or a shared link always gets a whole page.

## Routes

| Route | What |
| --- | --- |
| `GET /` | Home: the intro, one card per page (locked cards show a padlock and who can add you) and the handbook card. |
| `GET /<slug>` | A page, or the padlock page for a member below its level. |
| `GET /<slug>/edit`, `POST /<slug>/edit` | The editor (whole page or `?section=<n>`); Save and Preview. |
| `GET /<slug>/history`, `GET /<slug>/rev/<id>` | History (`?before=<id>` for older ones) and one version with its diff. |
| `GET`, `POST /<slug>/rev/<id>/restore` | Restore an older version (asks once; makes a new version). |
| `GET /changes` | Recent changes, for members. |
| `GET /settings` | Settings: Version, Check for updates, About (app core's settings screen). No page text. |
| `GET /edit-mo?page=<topic>&src=<field>&quote=<old-text>`, `POST /edit-mo` | Preview and propose a handbook edit. Admins and members with the `mo-editor` tag can submit. |
| `GET /edit-mo?mode=topic&page=<title>&src=<module>/<topic>`, `POST /edit-mo` | The same for a whole topic, in the visual editor; Preview draws the cards and the diff. |
| `GET /edit-mo/queue`, `POST /edit-mo/queue` | Admins and MO editors can see recent proposals. Admins can approve or decline waiting edits. |

A link-preview fetcher (WhatsApp, Telegram and the like) has no session, so it gets the sign-in view: a neutral card.

Open handbook edit links while signed in. Guides stores the exact old quote supplied by the handbook link so a
publisher can compare it to the source field before applying a proposal. An admin submission starts approved.
Other submissions wait for review. Notes and submitter emails are visible in the queue to admins and the submitter.

A whole-topic edit (`mode=topic`) starts from the live module at `https://mo.anantf.com/guide/js/content/`, read as data
and never run (`src/mo-topic.js`). Quizzes, checklists, drug cards and the like are locked blocks: they can move, not go. A submission is
checked against the live topic again; a refused one gives the form back with the text still in it.

## Deploy

- Normal route: merge to `main`. `.github/workflows/deploy.yml` installs app-wiki (`tools/install.mjs`), runs the unit tests
  (`node tools/check.mjs`), stamps `public/sw.js` with the deploy's version
  (`tools/stamp-versions.mjs`, so open tabs learn of it) and deploys only if they pass. No other branch deploys.
- New table or column: apply the migration first (`npx wrangler d1 migrations apply guides --remote`).
- By hand, for an urgent fix or rollback when GitHub is slow or red: from a checkout of the version you want, with a
  Cloudflare token for the account, run `npm run install-deps`, `node tools/stamp-versions.mjs`, then `npx wrangler@4 deploy` (then
  `git checkout public/sw.js`). To go back to an earlier upload without a checkout:
  `npx wrangler@4 versions list`, then `npx wrangler@4 rollback <version-id>`. Push the same code to `main`
  afterwards, or the next merge deploys over it.
- After any deploy: `TEST_DOOR_SECRET=... node tools/live-check.mjs`, and read the Deploy run's log for
  `Uploaded guides`.

## Test saves (the BOT_WRITES switch)

ntf-id's test-door bots sign in for the live check. `BOT_WRITES` in `wrangler.jsonc` (`vars`) decides whether they
may also Save and Restore:

- `"on"`: bots save and restore like any member of their level.
- `"off"` (or the line removed): Save and Restore by a bot get a refusal ("Test members cannot save on this site just
  now") on every page and nothing is written. Reading, the editor and Preview still work, so `tools/live-check.mjs`
  passes in both states. Real members are not affected.

To flip it: change the value in `wrangler.jsonc` in a small PR and merge it (the deploy applies it), or deploy by hand
as above. Nothing else needs changing.
