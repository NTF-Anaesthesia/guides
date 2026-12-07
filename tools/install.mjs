// Installs the packages in package-lock.json: `npm ci` with npm's preparing of git packages turned off for app-wiki.
// npm "prepares" a git package that has a build script (installs its dev packages inside it first), and app-wiki's dev
// packages include the owner's private app-ui, which guides' deploy key and maintainers cannot read. guides uses
// app-wiki's files as they are (nothing to build), so the preparing is skipped: _PACOTE_NO_PREPARE_ is npm's own list
// of git packages already prepared. Drop this once app-wiki no longer has a build script (then plain `npm ci`).
//   node tools/install.mjs [npm ci options]      e.g. --omit=dev in GitHub Actions
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const resolved = lock.packages?.['node_modules/app-wiki']?.resolved;
if (!resolved) throw new Error('package-lock.json has no app-wiki');
const r = spawnSync('npm', ['ci', '--no-audit', '--no-fund', ...process.argv.slice(2)], {
  stdio: 'inherit',
  cwd: new URL('..', import.meta.url),
  env: { ...process.env, _PACOTE_NO_PREPARE_: resolved },
});
process.exit(r.status ?? 1);
