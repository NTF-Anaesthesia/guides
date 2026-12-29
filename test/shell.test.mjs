// The shell's page parts (/_part<address>, src/app.js PART): the same routes, levels and headers as the pages, with
// only the screen's HTML. A part never shows what its page would not, and a signed-out reader asked to sign in gets an
// empty 401 (the shell then loads the page whole). Also: the pinned core addresses agree everywhere. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, PART, ROUTES } from '../src/app.js';
import { canRead, canSeeHistory } from '../src/levels.js';
import { CORE_UI, CORE_WIKI, CSP } from '../src/http.js';
import { SETTINGS_BODY } from '../src/views.js';
import { IDENTITIES, PEOPLE, PRIVATE, pagesOf, plantMarkers, req, revisionsOf, testEnv } from './helpers.mjs';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'];
const MATRIX_FORM = { action: 'preview', body: 'Hello', section: '', base_rev: '1' };

function paths(env) {
  const slugs = pagesOf(env).map((p) => p.slug);
  const revs = revisionsOf(env);
  const rev = (suffix) => slugs.flatMap((s) => (revs[s] || []).map((id) => `/${s}/rev/${id}${suffix}`));
  return [
    '/', '/changes', '/settings', '/no-such-page', '/home', '/a/b/c/d',
    ...slugs.flatMap((s) => [`/${s}`, `/${s}/edit`, `/${s}/edit?section=1`, `/${s}/history`]),
    ...rev(''), ...rev('/restore'),
  ];
}

// The screen inside a whole page: what the router adopts as its first screen.
function screenOf(page) {
  const open = page.indexOf('<section class="ui-screen"');
  const start = page.indexOf('>', open) + 1;
  const end = page.lastIndexOf('</section></main>');
  return page.slice(start, end);
}

test('level matrix over page parts: no marker or editor name reaches a lower level; parts are the page\'s screen', async () => {
  const env = testEnv();
  const markers = plantMarkers(env);
  const pages = pagesOf(env);
  let checked = 0;
  for (const identity of IDENTITIES) {
    const who = identity === 'signedout' ? null : PEOPLE[identity];
    for (const path of paths(env)) {
      const pathname = path.split('?')[0];
      for (const method of METHODS) {
        const form = method === 'POST' ? MATRIX_FORM : null;
        const res = await handle(req(`${PART}${path}`, { identity, method, form }), env);
        const body = await res.text();
        const where = `${identity} ${method} ${PART}${path}`;
        for (const p of pages) {
          if (!canRead(who, p)) assert.ok(!body.includes(markers[p.slug]), `${where} leaked ${p.slug}`);
          if (!canSeeHistory(who, p) || !who || who.rank < 1) {
            assert.ok(!body.includes(`Author ${markers[p.slug]}`), `${where} showed the editor of ${p.slug}`);
          }
        }
        assert.ok(!/<!doctype|<header|<html/i.test(body), `${where}: a part is never a whole page`);
        assert.equal(res.headers.get('Location'), null, `${where}: a part never redirects`);
        // The page at the same address, for comparison.
        const pageRes = await handle(req(path, { identity, method, form }), env);
        const page = await pageRes.text();
        const slug = pathname.split('/')[1];
        const target = pages.find((p) => p.slug === slug);
        if (!who) {
          assert.equal(res.status, 401, `${where}: signed out: 401`);
          assert.equal(body, '', `${where}: the 401 carries nothing`);
          assert.equal(res.headers.get('Cache-Control'), PRIVATE, where);
        } else if (target?.slug === 'baby-mo' && [302, 303].includes(pageRes.status)) {
          assert.equal(res.status, 401, `${where}: retired: the shell loads the replacement whole`);
          assert.equal(res.headers.get('Wiki-Sign-In'), pageRes.headers.get('Location'), where);
        } else if (pageRes.status === 303) {
          const to = new URL(pageRes.headers.get('Location'));
          assert.equal(res.status, 200, `${where}: lands with Wiki-Go`);
          assert.equal(res.headers.get('Wiki-Go'), to.pathname + to.search + to.hash, `${where}: Wiki-Go is the page's 303`);
        } else if (pageRes.status === 301 && method !== 'POST') {
          assert.equal(res.status, 200, `${where}: /home's part is the home screen`);
        } else {
          assert.equal(res.status, pageRes.status, `${where}: same status as the page`);
          assert.equal(res.headers.get('Cache-Control'), pageRes.headers.get('Cache-Control'), `${where}: same caching`);
          assert.equal(res.headers.get('Vary'), pageRes.headers.get('Vary'), `${where}: same Vary`);
          if (method === 'GET' && res.status !== 405) {
            assert.equal(body, screenOf(page), `${where}: the part is the page's screen`);
            assert.ok(res.headers.get('Wiki-Title'), `${where}: has a title`);
          }
        }
        assert.equal(res.headers.get('Cache-Control'), PRIVATE, where);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000, `${checked} answers checked`);
});

test('a part of an open page: the screen\'s HTML with its title, private like the page', async () => {
  const env = testEnv();
  const res = await handle(req(`${PART}/leave-and-call`, { identity: 'none' }), env);
  assert.equal(res.status, 200);
  const title = decodeURIComponent(res.headers.get('Wiki-Title'));
  assert.ok(title.length > 0);
  assert.ok((await res.text()).includes(title.replaceAll('&', '&amp;')));
  assert.match(res.headers.get('Content-Security-Policy'), /script-src 'self' https:\/\/core\.anawj\.com;/);
  const home = await handle(req(PART, { identity: 'none' }), env);
  assert.equal(home.status, 200);
  assert.equal(decodeURIComponent(home.headers.get('Wiki-Title')), 'Guides');
});

test('a save sent as a part lands with Wiki-Go (no redirect); signed out it is a bare 401', async () => {
  const env = testEnv();
  const slug = 'leave-and-call';
  const ed = await (await handle(req(`/${slug}/edit`, { identity: 'consultant' }), env)).text();
  const base = ed.match(/name="base_rev" value="(\d+)"/)[1];
  const form = { action: 'save', body: '## One\n\nNew made-up text.', section: '', base_rev: base, note: '' };
  const res = await handle(req(`${PART}/${slug}/edit`, { identity: 'consultant', method: 'POST', form }), env);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '');
  assert.match(res.headers.get('Wiki-Go'), new RegExp(`^/${slug}\\?saved=\\d+(#[a-z0-9-]+)?$`));
  assert.equal(res.headers.get('Location'), null);
  assert.equal(res.headers.get('Cache-Control'), PRIVATE);
  const page = await (await handle(req(`/${slug}`, { identity: 'consultant' }), env)).text();
  assert.ok(page.includes('New made-up text.'));

  const out = await handle(req(`${PART}/${slug}/edit`, { method: 'POST', form }), env);
  assert.equal(out.status, 401);
  assert.equal(await out.text(), '');
  assert.equal(out.headers.get('Wiki-Go'), null);
});

test('a restore sent as a part lands with Wiki-Go', async () => {
  const env = testEnv();
  plantMarkers(env);
  const slug = 'leave-and-call';
  const [first] = revisionsOf(env)[slug];
  const ask = await (await handle(req(`/${slug}/rev/${first}/restore`, { identity: 'consultant' }), env)).text();
  const base = ask.match(/name="base_rev" value="(\d+)"/)[1];
  const res = await handle(req(`${PART}/${slug}/rev/${first}/restore`, { identity: 'consultant', method: 'POST', form: { base_rev: base } }), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Wiki-Go'), new RegExp(`^/${slug}\\?restored=\\d+$`));
});

test('the sign-in check down: a part is drawn (503, its message), never a 401', async () => {
  const env = testEnv({ ID: { sessionAndCookie: async () => { throw new Error('down'); } } });
  const res = await handle(req(`${PART}/work`, { identity: 'resident' }), env);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /did not answer/);
});

test('every route answers parts (the route table is shared)', () => {
  assert.ok(ROUTES.length >= 9);
  assert.equal(PART, '/_part');
});

test('the pinned core addresses agree: page head, page script, CSP and package.json', () => {
  const script = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(script.includes(`'${CORE_UI}ui/router.js'`), 'public/app.js imports the pinned router');
  assert.ok(script.includes(`'${CORE_WIKI}screens/index.js'`), 'public/app.js imports the pinned wiki screens');
  assert.ok(script.includes(`'${CORE_WIKI}screens/drafts.js'`), 'public/app.js imports drafts from the same pinned version');
  assert.ok(script.includes(`const CORE_UI = '${CORE_UI}';`), 'public/app.js loads Settings and updates from the pinned core');
  assert.ok(script.includes(`const CORE_WIKI = '${CORE_WIKI}';`), 'public/app.js loads the topic editor from the same app-wiki');
  const wikiVersion = JSON.parse(readFileSync(new URL('../node_modules/app-wiki/package.json', import.meta.url), 'utf8')).version;
  assert.equal(CORE_WIKI, `https://core.anawj.com/wiki/${wikiVersion}/`, 'the wiki screens match the installed app-wiki');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['app-wiki'], `${CORE_WIKI}app-wiki.tgz`, 'package.json pins the same app-wiki release');
  assert.match(CSP, /script-src 'self' https:\/\/core\.anawj\.com;/);
  assert.match(CSP, /style-src 'self' https:\/\/design\.anantf\.com https:\/\/core\.anawj\.com;/);
  assert.match(CSP, /connect-src 'self';/);
});

test('Settings: the frame drawn in the page is the server\'s (less its noscript line), so both ways in look alike', () => {
  const script = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const inPage = /const SETTINGS_BODY = '([^']*)';/.exec(script)?.[1];
  assert.ok(inPage, 'public/app.js has its SETTINGS_BODY');
  assert.equal(SETTINGS_BODY.replace(/<noscript>[\s\S]*<\/noscript>/, ''), inPage);
});

test('a whole page holds the bar and the screen the router adopts, and loads the shell as a module', async () => {
  const env = testEnv();
  const page = await (await handle(req('/leave-and-call', { identity: 'none' }), env)).text();
  assert.match(page, /<main class="app-main ui-screens" id="main"><section class="ui-screen" data-title="[^"]+">/);
  assert.match(page, /<script type="module" src="\/app\.js\?v=\d+"><\/script>/);
  assert.ok(page.includes(`${CORE_WIKI}screens/wiki.css`));
  assert.ok(page.includes(`${CORE_UI}ui/gestures/screens.css`));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(page), 'no inline script');
});
