// Live check of the ladder with ntf-id's test-door bots (Google's own sign-in cannot be scripted).
// Usage: TEST_DOOR_SECRET=... node tools/live-check.mjs [https://guides.anantf.com] [https://id.anantf.com]
// For each identity and page: the status, the headers, and that a reader below the level gets no page text.
const base = process.argv[2] || 'https://guides.anantf.com';
const idBase = process.argv[3] || 'https://id.anantf.com';
const secret = process.env.TEST_DOOR_SECRET;
if (!secret) { console.error('TEST_DOOR_SECRET missing'); process.exit(2); }

const RANK = { signedout: -1, none: 0, resident: 1, senior: 2, consultant: 3, admin: 3 };
const PAGES = { 'leave-and-call': -1, 'baby-mo': -1, resident: 1, 'senior-resident': 2, ac: 3 };
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };

async function cookieFor(bot) {
  if (bot === 'signedout') return '';
  const r = await fetch(`${idBase}/test/session`, {
    method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bot }),
  });
  if (r.status !== 200) throw new Error(`test door: ${r.status} for ${bot}`);
  return (await r.json()).cookie;
}

for (const who of Object.keys(RANK)) {
  const cookie = await cookieFor(who);
  const headers = cookie ? { Cookie: cookie } : {};
  const home = await fetch(`${base}/`, { headers, redirect: 'manual' });
  const homeText = await home.text();
  const locked = (homeText.match(/is-locked/g) || []).length;
  const expectLocked = Object.values(PAGES).filter((r) => r > RANK[who]).length;
  ok(home.status === 200 && locked === expectLocked, `${who}: home 200, ${locked} locked cards (want ${expectLocked})`);
  ok(/script-src 'self'/.test(home.headers.get('Content-Security-Policy') || ''), `${who}: home has the CSP`);
  for (const [slug, need] of Object.entries(PAGES)) {
    const r = await fetch(`${base}/${slug}`, { headers, redirect: 'manual' });
    const text = await r.text();
    const readable = RANK[who] >= need;
    const hasText = text.includes('class="app-text guide-text"');
    ok(r.status === (readable ? 200 : 403) && hasText === readable, `${who}: /${slug} ${r.status}, text ${hasText ? 'shown' : 'withheld'}`);
    if (need >= 0) {
      ok(r.headers.get('Cache-Control') === 'private, no-store' && r.headers.get('X-Robots-Tag') === 'noindex',
        `${who}: /${slug} private, no-store, noindex`);
    }
  }
}
const post = await fetch(`${base}/ac`, { method: 'POST', redirect: 'manual' });
ok(post.status === 405, `POST /ac is refused (${post.status})`);
for (const f of ['/app.css', '/app.js', '/manifest.webmanifest', '/icon-192.png', '/og.png', '/sw.js']) {
  const r = await fetch(`${base}${f}`);
  ok(r.status === 200, `${f} ${r.status}`);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
