// Stamps public/sw.js with this deploy's version, guides-<date of the last commit>-<its first 8 hex>, so every deploy
// is a new service worker: an open guides tab learns of it (app core's update/register.js) and reloads once that loses
// nothing. Run by deploy.yml before `wrangler deploy` (never committed stamped: the repo keeps 'guides-dev').
//   node tools/stamp-versions.mjs [--check]     (--check: say what it would write, change nothing)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../public/sw.js', import.meta.url);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const sha = git('rev-parse', 'HEAD').slice(0, 8);
const date = new Date(Number(git('log', '-1', '--format=%ct')) * 1000).toISOString().slice(0, 10);
const version = `guides-${date}-${sha}`;
const src = readFileSync(file, 'utf8');
const out = src.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`);
if (out === src && !src.includes(`'${version}'`)) { console.error('stamp-versions: no VERSION line in public/sw.js'); process.exit(1); }
if (process.argv.includes('--check')) console.log(version);
else { writeFileSync(file, out); console.log(`public/sw.js: ${version}`); }
