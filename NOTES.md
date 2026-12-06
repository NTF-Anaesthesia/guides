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
