// Live check of the ladder with ntf-id's test-door bots (Google's own sign-in cannot be scripted).
// Usage: TEST_DOOR_SECRET=... node tools/live-check.mjs [https://guides.anantf.com] [https://id.anantf.com]
// Signed out: the one sign-in view for every address, nothing of any page. For each member bot and page: the status, the
// headers, and that a reader below the level gets no page text.
const base = process.argv[2] || 'https://guides.anantf.com';
const idBase = process.argv[3] || 'https://id.anantf.com';
const secret = process.env.TEST_DOOR_SECRET;
if (!secret) { console.error('TEST_DOOR_SECRET missing'); process.exit(2); }

const RANK = { none: 0, mopex: 1, resident: 2, senior: 3, consultant: 4, admin: 4 };
const PAGES = { 'leave-and-call': -1, start: 1, work: 1, 'senior-resident': 3, ac: 4 };
const TITLES = {
  'leave-and-call': 'Leave &amp; Call Requests', start: 'Starting at NTFGH', work: 'Working at NTFGH',
  'senior-resident': 'Registrar On Call &amp; Lists', ac: 'AC Guide',
};
// Old addresses and where a member lands, in one hop.
const OLD = { 'baby-mo': 'start', 'new-mo': 'start', junior: 'work' };
const OLD_PATHS = Object.keys(OLD).flatMap((s) => ['', '/edit', '/edit?section=1', '/history', '/rev/1', '/rev/1/restore'].map((t) => `/${s}${t}`));
// Who gets the edit controls and the editor.
const TRAINEE = ['leave-and-call', 'start', 'work', 'senior-resident'];
const ALL = ['home', ...TRAINEE, 'ac'];
const EDIT = { none: [], mopex: [], resident: [], senior: TRAINEE, consultant: ALL, admin: ALL };
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };

async function cookieFor(bot) {
  const r = await fetch(`${idBase}/test/session`, {
    method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bot }),
  });
  if (r.status !== 200) throw new Error(`test door: ${r.status} for ${bot}`);
  return (await r.json()).cookie;
}

// Signed out: every address gives the same view (its sign-in button comes back to that address) and no page part.
const view = (html) => html.replace(/href="https:\/\/id\.anantf\.com\/signin\?return=[^"]*"/, 'href=""');
let first = '';
for (const path of ['/', '/leave-and-call', '/start', '/work', '/ac', '/ac/history', '/work/edit?section=1', ...OLD_PATHS, '/changes', '/settings', '/guides', '/no-such-page']) {
  const r = await fetch(`${base}${path}`, { redirect: 'manual' });
  const text = await r.text();
  first ||= view(text);
  const m = text.match(/id="signin" href="([^"]+)"/);
  const back = m ? new URL(m[1].replace(/&amp;/g, '&')).searchParams.get('return') : '';
  ok(r.status === 200 && view(text) === first && !text.includes('guide-card') && !text.includes('mo.anantf.com'), `signedout: ${path} ${r.status}, the one sign-in view`);
  ok(back === `${base}${path}`, `signedout: ${path} signs in back to ${back}`);
  ok(r.headers.get('Cache-Control') === 'private, no-store, no-transform' && r.headers.get('X-Robots-Tag') === 'noindex', `signedout: ${path} private, noindex`);
  const part = await fetch(`${base}/_part${path}`, { redirect: 'manual' });
  ok(part.status === 401 && (await part.text()) === '', `signedout: part of ${path} ${part.status}, empty`);
}

for (const who of Object.keys(RANK)) {
  const cookie = await cookieFor(who);
  const headers = { Cookie: cookie };
  const home = await fetch(`${base}/`, { headers, redirect: 'manual' });
  const homeText = await home.text();
  const locked = (homeText.match(/is-locked/g) || []).length;
  const lockIcons = (homeText.match(/class="guide-lock"/g) || []).length;
  const expectLocked = Object.values(PAGES).filter((r) => r > RANK[who]).length;
  ok(home.status === 200 && locked === expectLocked, `${who}: home 200, ${locked} locked cards (want ${expectLocked})`);
  ok(lockIcons === expectLocked, `${who}: ${lockIcons} visible lock icons (want ${expectLocked})`);
  ok(/script-src 'self'/.test(home.headers.get('Content-Security-Policy') || ''), `${who}: home has the CSP`);
  const order = ['/work', 'https://mo.anantf.com/guide/', '/senior-resident'].map((h) => homeText.indexOf(`href="${h}"`));
  ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], `${who}: handbook card between Working at NTFGH and the registrar guide`);
  for (const [slug, title] of Object.entries(TITLES)) {
    const cards = homeText.split(`<a href="/${slug}">${title}`).length - 1;
    ok(cards === 1, `${who}: one home card /${slug} "${title}" (${cards})`);
  }
  ok(!Object.keys(OLD).some((old) => homeText.includes(`href="/${old}`)) && !homeText.includes('mo.anantf.com/test'), `${who}: no old address or test link on home`);
  for (const path of OLD_PATHS) {
    const to = `${base}${RANK[who] >= 1 ? `/${OLD[path.split(/[/?]/)[1]]}` : '/'}`;
    const gone = await fetch(`${base}${path}`, { headers, redirect: 'manual' });
    ok(gone.status === 302 && gone.headers.get('Location') === to, `${who}: ${path} ${gone.status} to ${gone.headers.get('Location')}`);
  }
  for (const [slug, need] of Object.entries(PAGES)) {
    const r = await fetch(`${base}/${slug}`, { headers, redirect: 'manual' });
    const text = await r.text();
    const readable = RANK[who] >= need;
    const hasText = text.includes('class="app-text guide-text');
    ok(r.status === (readable ? 200 : 403) && hasText === readable, `${who}: /${slug} ${r.status}, text ${hasText ? 'shown' : 'withheld'}`);
    // The editor's name only for members (resident or above, or admin) who can read the page.
    const named = /class="guide-meta">Last changed [^<]* by /.test(text);
    if (readable) ok(named === (RANK[who] >= 1), `${who}: /${slug} editor name ${named ? 'shown' : 'hidden'}`);
    const head = await fetch(`${base}/${slug}`, { method: 'HEAD', headers, redirect: 'manual' });
    ok(head.status === r.status && (await head.text()) === '', `${who}: HEAD /${slug} ${head.status}, no body`);
    ok(r.headers.get('Cache-Control') === 'private, no-store, no-transform' && r.headers.get('X-Robots-Tag') === 'noindex',
      `${who}: /${slug} private, no-store, noindex`);
    ok(!text.includes('mo.anantf.com/test'), `${who}: /${slug} has no test link`);
    const may = EDIT[who].includes(slug);
    const toggle = text.includes('data-edit-toggle');
    const link = text.includes(`href="/${slug}/edit`);
    ok(toggle === may && link === may, `${who}: /${slug} edit controls ${toggle || link ? 'shown' : 'hidden'} (want ${may ? 'shown' : 'hidden'})`);
  }
}
const post = await fetch(`${base}/ac`, { method: 'POST', redirect: 'manual' });
ok(post.status === 403, `signedout: POST /ac is refused (${post.status})`);

// Editing (S5): who gets the edit form and the history; a cross-site save is refused; a preview is drawn by the server.
for (const who of Object.keys(RANK)) {
  const cookie = await cookieFor(who);
  const headers = cookie ? { Cookie: cookie } : {};
  for (const slug of Object.keys(PAGES)) {
    const r = await fetch(`${base}/${slug}/edit`, { headers, redirect: 'manual' });
    const may = EDIT[who].includes(slug);
    const text = await r.text();
    ok(r.status === (may ? 200 : 403) && text.includes('name="body"') === may, `${who}: /${slug}/edit ${r.status}`);
    const h = await fetch(`${base}/${slug}/history`, { headers, redirect: 'manual' });
    const seen = RANK[who] >= 1 && RANK[who] >= PAGES[slug];
    ok(h.status === (seen ? 200 : 403), `${who}: /${slug}/history ${h.status}`);
    ok(h.headers.get('Cache-Control') === 'private, no-store, no-transform', `${who}: /${slug}/history private`);
  }
  const intro = await fetch(`${base}/home/edit`, { headers, redirect: 'manual' });
  ok(intro.status === (EDIT[who].includes('home') ? 200 : 403), `${who}: /home/edit ${intro.status}`);
  if (who === 'senior') {
    const form = new URLSearchParams({ body: '**hi**', section: '', base_rev: '1', action: 'preview' }).toString();
    const type = { 'Content-Type': 'application/x-www-form-urlencoded' };
    const cross = await fetch(`${base}/work/edit`, { method: 'POST', body: form, headers: { ...headers, ...type, Origin: 'https://example.com' }, redirect: 'manual' });
    ok(cross.status === 403, `senior: cross-site POST refused (${cross.status})`);
    const same = await fetch(`${base}/work/edit`, { method: 'POST', body: form, headers: { ...headers, ...type, Origin: base }, redirect: 'manual' });
    ok(same.status === 200 && (await same.text()).includes('<strong>hi</strong>'), `senior: preview drawn by the server (${same.status})`);
  }
  const ch = await fetch(`${base}/changes`, { headers, redirect: 'manual' });
  ok(ch.status === (RANK[who] >= 1 ? 200 : 403), `${who}: /changes ${ch.status}`);
}
for (const f of ['/app.css', '/app.js', '/manifest.webmanifest', '/icon-192.png', '/og.png', '/sw.js']) {
  const r = await fetch(`${base}${f}`);
  ok(r.status === 200, `${f} ${r.status}`);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
