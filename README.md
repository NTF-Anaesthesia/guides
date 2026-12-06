# guides

Members' guides wiki for the department at https://guides.anantf.com (https://anantf.com/guides forwards there),
behind the shared anantf sign-in ([ntf-id](https://github.com/NTF-Anaesthesia/ntf-id)).

Rules for assistants and contributors: [AGENTS.md](AGENTS.md). State: [STATUS.md](STATUS.md). How to test: [NOTES.md](NOTES.md).

## How it works

- One Worker (`src/index.js`), D1 database `guides` (binding `DB`, schema in `migrations/`), and a service binding
  `ID` to `ntf-id`, which says who the `__Secure-ntf_sid` cookie belongs to and at what level.
- Pages have a read level (`open`, `signedin`, `resident`, `senior`, `consultant`) and an edit level. A page's text is
  sent only after the Worker has checked the level; a reader below it gets a padlock page (403), never the text.
  Locked answers are `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`. Admins read everything.
- Markdown is drawn to HTML by the Worker with markdown-it 14.3.3 (vendored in `src/vendor/`, raw HTML off, no
  images) and our own link allow-list (`http`, `https`, `mailto`, `tel`, links within the site): `src/render.js`.
- Styles come from the NTF kit (https://design.anantf.com/v1/app.css) plus `public/app.css`. The only script is
  `public/app.js`. Files in `public/` are served without the Worker.

## Routes

| Route | What |
| --- | --- |
| `GET /` | Home: the intro and one card per page; locked cards show a padlock and "Sign in with Google", or who can add you. |
| `GET /<slug>` | A page, or the padlock page for a reader below its level. |
| `GET /<slug>/edit`, `POST /<slug>/edit` | The editor (whole page or `?section=<n>`); Save and Preview. |
| `GET /<slug>/history`, `GET /<slug>/rev/<id>` | History (`?before=<id>` for older ones) and one version with its diff. |
| `GET`, `POST /<slug>/rev/<id>/restore` | Restore an older version (asks once; makes a new version). |
| `GET /changes` | Recent changes, for members. |

A link-preview fetcher (WhatsApp, Telegram and the like) with no session cookie gets a locked guide's padlock page
with status 200 instead of 403, so the chat shows a card; the body is the same padlock (no page text), still
`private, no-store` and `noindex`, with a neutral "Members only" description.

## Deploy

- Normal route: merge to `main`. `.github/workflows/deploy.yml` runs the unit tests (`node tools/check.mjs`) and
  deploys only if they pass. No other branch deploys.
- New table or column: apply the migration first (`npx wrangler d1 migrations apply guides --remote`).
- By hand, for an urgent fix or rollback when GitHub is slow or red: from a checkout of the version you want, with a
  Cloudflare token for the account, run `npx wrangler@4 deploy`. To go back to an earlier upload without a checkout:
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
