// public/app.js (the page script) run in a small fake browser: drafts, the save notice, sign-out, sign-in links that
// keep the #section. Made-up text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SCRIPT = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

class FakeStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  keys() { return [...this.m.keys()]; }
}

function el(props = {}) {
  const handlers = {};
  return {
    hidden: false, dataset: {}, ...props,
    handlers,
    addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
    fire(type, e = {}) { for (const fn of handlers[type] || []) fn({ preventDefault() {}, target: this, ...e }); },
    getAttribute(n) { return n === 'href' ? this.href : undefined; },
    closest(sel) { return this.matches && this.matches(sel) ? this : null; },
  };
}

// One page load. `page`: { member, url, notice: {slug, done}, links: [href], form: {draft, text, base} }.
function load(storage, page = {}) {
  const url = new URL(page.url || 'https://guides.anantf.com/resident');
  const replaced = [];
  const links = (page.links || []).map((href) => el({ href, matches: (s) => s.startsWith('a') }));
  let form = null;
  let box = null;
  let base = null;
  let note = null;
  let discard = null;
  if (page.form) {
    box = el({ value: page.form.text, defaultValue: page.form.text });
    base = el({ value: page.form.base, defaultValue: page.form.base });
    discard = el({ matches: () => false, textContent: 'Throw it away' });
    const words = el({ textContent: 'Your unsaved text from earlier in this tab was brought back.' });
    note = el({ hidden: true, words, querySelector: (sel) => ({ '[data-discard]': discard, '[data-draft-text]': words })[sel] ?? null });
    form = el({ dataset: { draft: page.form.draft } });
    form.querySelector = (sel) => ({
      'textarea[name="body"]': box, 'input[name="base_rev"]': base, '.guide-draft-note': note,
      '.guide-toolbar': null, '[data-discard]': discard,
    })[sel] ?? null;
  }
  const notice = page.notice
    ? el({ textContent: 'Saved.', dataset: { slug: page.notice.slug, ...(page.notice.done ? { done: '1' } : {}) } })
    : null;
  const docHandlers = {};
  const timers = [];
  const document = {
    body: { dataset: { member: page.member || '' } },
    addEventListener(type, fn) { (docHandlers[type] ||= []).push(fn); },
    querySelector(sel) {
      if (sel.startsWith('.guide-notice')) {
        if (!notice) return null;
        return sel.includes('[data-done]') && !notice.dataset.done ? null : notice;
      }
      if (sel === 'form.guide-edit') return form;
      return null;
    },
    querySelectorAll(sel) { return sel.startsWith('a') ? links : []; },
  };
  const ctx = {
    document, URL, JSON, Event: class { constructor(t) { this.type = t; } },
    navigator: {},
    location: { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, hash: url.hash },
    history: { state: null, replaceState(s, t, u) { replaced.push(u); } },
    addEventListener() {},
    setTimeout: (fn) => { timers.push(fn); },
    sessionStorage: storage,
  };
  ctx.window = ctx;
  vm.runInNewContext(SCRIPT, ctx);
  const click = (a) => { for (const fn of docHandlers.click || []) fn({ target: a }); for (const fn of a.handlers.click || []) fn({ target: a }); };
  const tick = () => { while (timers.length) timers.shift()(); };
  return { box, base, note, form, discard, links, replaced, click, notice, tick };
}

const KEY = 'guides-draft:7:resident:2';
const draft = (text, b = '5') => JSON.stringify({ text, base: b });

test('a failed save, then a later "Saved." for the same page, keeps the draft of the failed save', () => {
  const s = new FakeStorage();
  const edit = load(s, { member: '7', form: { draft: 'resident:2', text: 'server text', base: '5' } });
  edit.box.value = 'typed ZZ';
  edit.box.fire('input');
  edit.form.fire('submit', { submitter: { value: 'save' } });
  assert.ok(s.getItem('guides-pending'));
  // The save is refused (an error page for the same form): no notice.
  load(s, { member: '7', url: 'https://guides.anantf.com/resident/edit?section=2', form: { draft: 'resident:2', text: 'typed ZZ', base: '5' } });
  // Later, another save (or a reload of an old "Saved." address) for the same page.
  load(s, { member: '7', url: 'https://guides.anantf.com/resident?saved=9', notice: { slug: 'resident', done: true } });
  assert.equal(JSON.parse(s.getItem(KEY)).text, 'typed ZZ');
});

test('a save that went through clears its draft; a restore notice never does', () => {
  const s = new FakeStorage({ [KEY]: draft('typed') });
  const edit = load(s, { member: '7', form: { draft: 'resident:2', text: 'typed', base: '5' } });
  edit.form.fire('submit', { submitter: { value: 'save' } });
  const after = load(s, { member: '7', url: 'https://guides.anantf.com/resident?saved=9#two', notice: { slug: 'resident', done: true } });
  assert.equal(s.getItem(KEY), null);
  assert.equal(s.getItem('guides-pending'), null);
  // The notice leaves the address, keeping the #section.
  assert.deepEqual(after.replaced, ['/resident#two']);
  const s2 = new FakeStorage({ [KEY]: draft('typed'), 'guides-pending': KEY });
  load(s2, { member: '7', url: 'https://guides.anantf.com/resident?restored=9', notice: { slug: 'resident' } });
  assert.ok(s2.getItem(KEY));
});

test('tapping Sign out or "Use another Google account" keeps drafts until a signed-out page shows', () => {
  const s = new FakeStorage({ [KEY]: draft('typed') });
  const page = load(s, { member: '7', links: ['https://id.anantf.com/signout?return=https%3A%2F%2Fguides.anantf.com%2Fresident'] });
  page.click(page.links[0]);
  assert.ok(s.getItem(KEY), 'kept on the tap');
  // He cancels and comes back still signed in: kept.
  load(s, { member: '7' });
  assert.ok(s.getItem(KEY), 'kept after a cancel');
  // He signs out for real: the next page (nobody signed in) clears them.
  const again = load(s, { member: '7', links: ['https://id.anantf.com/signout?return=x'] });
  again.click(again.links[0]);
  load(s, { member: '' });
  assert.equal(s.getItem(KEY), null);
});

test('a session that ran out (no sign-out tapped) keeps the drafts through a signed-out page', () => {
  const s = new FakeStorage({ [KEY]: draft('typed') });
  load(s, { member: '' });
  assert.ok(s.getItem(KEY));
  load(s, { member: '8' });
  assert.equal(s.getItem(KEY), null, 'another member signed in');
});

test('sign-in links carry the #section the reader came for, also through "Use another Google account"', () => {
  const page = 'https://guides.anantf.com/resident';
  const signin = `https://id.anantf.com/signin?return=${encodeURIComponent(page)}`;
  const sw = `https://id.anantf.com/signout?return=${encodeURIComponent(signin)}`;
  const p = load(new FakeStorage(), { url: `${page}#on-call`, links: [signin, sw] });
  p.click(p.links[0]);
  p.click(p.links[1]);
  const ret = new URL(p.links[0].href).searchParams.get('return');
  assert.equal(ret, `${page}#on-call`);
  const inner = new URL(new URL(p.links[1].href).searchParams.get('return')).searchParams.get('return');
  assert.equal(inner, `${page}#on-call`);
  // No hash: links unchanged.
  const q = load(new FakeStorage(), { url: page, links: [signin] });
  q.click(q.links[0]);
  assert.equal(q.links[0].href, signin);
});

test('"Throw it away" drops the brought-back text and puts the saved text back', () => {
  const s = new FakeStorage({ [KEY]: draft('old typed', '4') });
  const p = load(s, { member: '7', form: { draft: 'resident:2', text: 'server text', base: '5' } });
  assert.equal(p.box.value, 'old typed');
  assert.equal(p.note.hidden, false);
  p.discard.fire('click');
  assert.equal(p.box.value, 'server text');
  assert.equal(p.base.value, '5');
  assert.equal(s.getItem(KEY), null);
});

test('"Throw it away" can be undone with the same button until he types; the button stays (so does the focus)', () => {
  const s = new FakeStorage({ [KEY]: draft('old typed', '4') });
  const p = load(s, { member: '7', form: { draft: 'resident:2', text: 'server text', base: '5' } });
  p.discard.fire('click');
  assert.equal(p.note.hidden, false, 'the note and its button stay, so the focus is not lost');
  assert.equal(p.discard.textContent, 'Bring it back');
  p.discard.fire('click');
  assert.equal(p.box.value, 'old typed');
  assert.equal(p.base.value, '4');
  assert.equal(JSON.parse(s.getItem(KEY)).text, 'old typed', 'kept again');
  assert.equal(p.discard.textContent, 'Throw it away');
  // Thrown away, then he types: the put-away copy goes and the note hides.
  p.discard.fire('click');
  p.box.value = 'server text plus ZZ';
  p.box.fire('input');
  assert.equal(p.note.hidden, true);
  assert.equal(JSON.parse(s.getItem(KEY)).text, 'server text plus ZZ');
});

test('the notice and the brought-back note are put into their live regions after the page loads', () => {
  const s = new FakeStorage({ [KEY]: draft('old typed', '4') });
  const p = load(s, { member: '7', form: { draft: 'resident:2', text: 'server text', base: '5' } });
  assert.equal(p.note.words.textContent, '', 'empty at load');
  p.tick();
  assert.match(p.note.words.textContent, /brought back/);
  const q = load(new FakeStorage(), { member: '7', url: 'https://guides.anantf.com/resident?saved=9', notice: { slug: 'resident', done: true } });
  assert.equal(q.notice.textContent, '');
  q.tick();
  assert.equal(q.notice.textContent, 'Saved.');
});
