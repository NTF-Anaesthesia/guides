// Install the locked dependencies, including the public app-wiki release tarball.
//   node tools/install.mjs [npm ci options]
import { spawnSync } from 'node:child_process';

const r = spawnSync('npm', ['ci', '--no-audit', '--no-fund', ...process.argv.slice(2)], {
  stdio: 'inherit',
  cwd: new URL('..', import.meta.url),
});
if (r.error) console.error(r.error.message);
process.exit(r.status ?? 1);
