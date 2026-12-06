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
- Markdown is drawn to HTML by the Worker with markdown-it 14.1.0 (vendored in `src/vendor/`, raw HTML off, no
  images) and our own link allow-list (`http`, `https`, `mailto`, `tel`, links within the site): `src/render.js`.
- Styles come from the NTF kit (https://design.anantf.com/v1/app.css) plus `public/app.css`. The only script is
  `public/app.js`. Files in `public/` are served without the Worker.

## Routes

| Route | What |
| --- | --- |
| `GET /` | Home: the intro and one card per page; locked cards show a padlock and "Sign in with Google", or who can add you. |
| `GET /<slug>` | A page, or the padlock page for a reader below its level. |
