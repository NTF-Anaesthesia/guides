// Repo checks (run by .github/workflows/checks.yml after tools/install.mjs): syntax of every source file and the page scripts, then the unit tests.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const run = (args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
for (const dir of ['src', 'tools', 'public']) {
  for (const f of readdirSync(dir).filter((n) => /\.m?js$/.test(n))) run(['--check', `${dir}/${f}`]);
}
const tests = readdirSync('test').filter((n) => n.endsWith('.test.mjs')).map((n) => `test/${n}`);
run(['--no-warnings', '--test', ...tests]);
