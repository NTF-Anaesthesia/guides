// Test helpers: the D1 stand-in with the real migrations, and a fake ntf-id binding. Made-up people and text only.
import { fakeD1 } from './d1.mjs';

// Cookie value -> who, as ntf-id's session() would answer. Made-up members.
export const PEOPLE = {
  none: { id: 101, name: 'Nora Lim', email: 'nora.lim@example.com', level: 'none', rank: 0, tags: [], admin: false },
  mopex: { id: 106, name: 'Mei Tan', email: 'mei.tan@example.com', level: 'mopex', rank: 1, tags: [], admin: false },
  resident: { id: 102, name: 'Ravi Kumar', email: 'ravi.kumar@example.com', level: 'resident', rank: 2, tags: [], admin: false },
  senior: { id: 103, name: 'Siti Rahman', email: 'siti.rahman@example.com', level: 'senior', rank: 3, tags: [], admin: false },
  consultant: { id: 104, name: 'Chen Wei', email: 'chen.wei@example.com', level: 'consultant', rank: 4, tags: [], admin: false },
  admin: { id: 105, name: 'Ada Ong', email: 'ada.ong@example.com', level: 'none', rank: 0, tags: [], admin: true },
  moeditor: { id: 107, email: 'mo-editor@example.com', level: 'mopex', rank: 1, tags: ['mo-editor'], admin: false },
  handbookeditor: { id: 108, email: 'handbook-editor@example.com', level: 'mopex', rank: 1, tags: ['handbook-editor'], admin: false },
};

export const IDENTITIES = ['signedout', 'none', 'mopex', 'resident', 'senior', 'consultant'];

export function cookieFor(identity) {
  return identity === 'signedout' ? '' : `other=1; __Secure-ntf_sid=tok-${identity}`;
}

export function fakeId({ fail = false, renew = null } = {}) {
  const calls = [];
  return {
    calls,
    async sessionAndCookie(cookie) {
      calls.push(cookie);
      if (fail) throw new Error('binding down');
      const m = String(cookie || '').match(/__Secure-ntf_sid=tok-([a-z]+)/);
      const who = m && PEOPLE[m[1]] ? { ...PEOPLE[m[1]] } : null;
      return { who, setCookie: who && renew ? renew : null };
    },
  };
}

export function testEnv(over = {}) {
  return { DB: fakeD1(), ID: fakeId(), ID_ORIGIN: 'https://id.anantf.com', ...over };
}

export function req(path, { identity = 'signedout', method = 'GET', headers = {}, form = null } = {}) {
  const h = new Headers(headers);
  const c = cookieFor(identity);
  if (c) h.set('Cookie', c);
  let body;
  if (form) {
    body = new URLSearchParams(form).toString();
    h.set('Content-Type', 'application/x-www-form-urlencoded');
    if (!h.has('Sec-Fetch-Site')) h.set('Sec-Fetch-Site', 'same-origin');
  }
  return new Request(`https://guides.anantf.com${path}`, { method, headers: h, body });
}

export const PRIVATE = 'private, no-store, no-transform';

// Gives every page two revisions whose body (and note and author name) carry an invented marker; the second is
// current. Returns slug -> marker.
export function plantMarkers(env) {
  const db = env.DB.raw;
  db.prepare("INSERT INTO pages (space, slug, title, summary, read_level, edit_level, position) VALUES " +
    "('guides', 'any-member', 'Signed-in page', 'For anyone signed in.', 'signedin', 'signedin', 9)").run();
  const markers = {};
  for (const p of db.prepare("SELECT id, slug FROM pages WHERE space = 'guides'").all()) {
    const marker = `ZQX${p.slug.replace(/-/g, '').toUpperCase()}MARK${p.id}`;
    markers[p.slug] = marker;
    for (const v of ['OLD', 'NEW']) {
      const body = `# Heading ${marker}\n\nSome invented ${v} text ${marker} with a [link](https://example.com/${marker}).\n\n` +
        `## Part ${marker}\n\n| a | b |\n|---|---|\n| ${marker} | ${v} |\n`;
      const r = db.prepare('INSERT INTO revisions (page, body, author, author_name, at, note) VALUES (?, ?, 1, ?, ?, ?)')
        .run(p.id, body, `Author ${marker}`, Date.now(), `note ${v} ${marker}`);
      db.prepare('UPDATE pages SET current_rev = ? WHERE id = ?').run(Number(r.lastInsertRowid), p.id);
    }
  }
  return markers;
}

// slug -> [revision ids], oldest first.
export function revisionsOf(env) {
  const out = {};
  for (const r of env.DB.raw.prepare("SELECT p.slug, r.id FROM revisions r JOIN pages p ON p.id = r.page ORDER BY r.id").all()) {
    (out[r.slug] ||= []).push(r.id);
  }
  return out;
}

export function pagesOf(env) {
  return env.DB.raw.prepare("SELECT slug, read_level, edit_level FROM pages WHERE space = 'guides'").all();
}
