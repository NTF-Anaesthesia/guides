// The only script on guides.anantf.com. Installable, never prompted. On edit pages: the small toolbar and the
// unsaved-text keeper. It never turns Markdown into HTML (the Worker draws every preview). Unsaved text lives in this
// tab's sessionStorage only, keyed to the signed-in member. It is cleared when a different member is signed in, on the
// first page with nobody signed in after Sign out was tapped (not on the tap itself, so cancelling keeps it), and once
// the Worker confirms the save just sent ("Saved." on the very next page). It is kept through a page where nobody is
// signed in without a Sign out (a session that ran out while typing), so it comes back after signing in again.
addEventListener('beforeinstallprompt', (e) => e.preventDefault());
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS press states
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const PREFIX = 'guides-draft:';
const PENDING = 'guides-pending'; // the draft key of a save sent, read (and dropped) by the very next page
const SIGNOUT = 'guides-signout'; // Sign out was tapped in this tab
const member = document.body ? document.body.dataset.member || '' : '';

function store() {
  try { return window.sessionStorage; } catch { return null; }
}

function clearDrafts(keep) {
  const s = store();
  if (!s) return;
  for (let i = s.length - 1; i >= 0; i--) {
    const k = s.key(i);
    if (k && k.startsWith(PREFIX) && !(keep && k.startsWith(`${PREFIX}${keep}:`))) s.removeItem(k);
  }
}

{
  const s = store();
  // After a tap on Sign out (or "Use another Google account"): a page with nobody signed in means it went through.
  if (s && s.getItem(SIGNOUT)) {
    if (!member) clearDrafts(null);
    s.removeItem(SIGNOUT);
  }
  // Drafts of anyone but the member signed in now go.
  if (member) clearDrafts(member);

  // The page right after a Save: if it says the save went through (or had nothing to save) for that page, its draft is
  // done. Any other page (a refused save, a later visit) only drops the mark, so a later "Saved." never clears it.
  const pending = s && s.getItem(PENDING);
  if (s) s.removeItem(PENDING);
  const done = document.querySelector('.guide-notice[data-done]');
  if (done && member && pending && pending.startsWith(`${PREFIX}${member}:${done.dataset.slug}:`)) s.removeItem(pending);
}

// Put words into a live region a moment after the page is drawn: screen readers often skip a region that already
// held its words when the page loaded.
function say(el, text) {
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 150);
}

// "Saved." and friends say it once: take the notice out of the address (a reload or a copied link would repeat it).
{
  const notice = document.querySelector('.guide-notice');
  if (notice) say(notice, notice.textContent);
  if (notice && location.search) {
    try { history.replaceState(history.state, '', location.pathname + location.hash); } catch { /* old browser: leave it */ }
  }
}

for (const a of document.querySelectorAll('a[href*="/signout"]')) {
  a.addEventListener('click', () => { try { store().setItem(SIGNOUT, '1'); } catch { /* no storage */ } });
}

// The server never sees the #section of the address, so sign-in links add it to their way back (inside the inner
// sign-in of "Use another Google account" too): a shared link to a heading in a locked guide lands at that heading.
function withHash(href) {
  const h = location.hash;
  if (!h || h.length < 2) return href;
  try {
    const u = new URL(href, location.href);
    const back = u.searchParams.get('return');
    if (!back) return href;
    const r = new URL(back);
    let target = r;
    if (r.pathname === '/signin' && r.searchParams.get('return')) target = new URL(r.searchParams.get('return'));
    if (target.origin !== location.origin) return href;
    target.hash = h;
    if (target !== r) r.searchParams.set('return', target.href);
    u.searchParams.set('return', r.href);
    return u.href;
  } catch {
    return href;
  }
}
document.addEventListener('click', (e) => {
  const a = e.target && e.target.closest ? e.target.closest('a[href*="/signin"], a[href*="/signout"]') : null;
  if (a) a.href = withHash(a.getAttribute('href'));
}, true);

// Back to a page kept whole by the browser (Safari keeps even private, no-store pages in its back/forward cache): no
// script runs again, so a signed-in page could show after Sign out with nothing checking it. Any page drawn for a
// member is loaded afresh instead; unsaved text comes back from this tab's storage.
addEventListener('pageshow', (e) => { if (e && e.persisted && member) location.reload(); });

const form = document.querySelector('form.guide-edit');
if (form && member) {
  // Offline (the browser says so): the first tap sends nothing, says so and keeps the text. Runs before the handlers
  // below, so no save is marked as sent. The browser can be wrong about being offline, so a second tap is sent anyway.
  // The text is already kept in this tab by the input handler.
  addEventListener('online', () => { delete form.dataset.offlineWarned; });
  form.addEventListener('submit', (e) => {
    if (navigator.onLine !== false || form.dataset.offlineWarned) return;
    form.dataset.offlineWarned = '1';
    e.preventDefault();
    e.stopImmediatePropagation();
    let msg = form.querySelector('.guide-offline');
    if (!msg) {
      msg = document.createElement('p');
      msg.className = 'guide-error guide-offline';
      msg.setAttribute('role', 'alert');
      form.prepend(msg);
    }
    say(msg, 'You seem to be offline, so nothing was sent. Your text is kept in this tab. Tap Save again to try anyway.');
  });

  const box = form.querySelector('textarea[name="body"]');
  const base = form.querySelector('input[name="base_rev"]');
  const key = `${PREFIX}${member}:${form.dataset.draft}`;
  const s = store();

  // Bring back text typed earlier in this tab, with the revision it was typed against (so a stale one still meets the
  // conflict check). Not on a page where the Worker already handed back the member's text (preview, conflict).
  if (s && box) {
    let saved = null;
    try { saved = JSON.parse(s.getItem(key) || 'null'); } catch { saved = null; }
    const fresh = !form.dataset.nodraft && !document.querySelector('.guide-preview, .guide-error');
    const note = form.querySelector('.guide-draft-note');
    const words = note && note.querySelector('[data-draft-text]');
    const keep = () => {
      try { s.setItem(key, JSON.stringify({ text: box.value, base: base ? base.value : '' })); } catch { /* full: skip */ }
    };
    if (saved && typeof saved.text === 'string' && saved.text !== box.value && fresh) {
      box.value = saved.text;
      if (base && saved.base) base.value = saved.base;
      if (note) {
        note.hidden = false;
        if (words) say(words, words.textContent);
      }
    }
    // "Throw it away": back to the text as saved on the site. The thrown-away text stays in this page (not in storage)
    // and the same button brings it back, until he types in the box or leaves the page. Focus stays on the button.
    const discard = note && note.querySelector('[data-discard]');
    let putAway = null;
    if (discard) {
      discard.addEventListener('click', () => {
        if (putAway) {
          box.value = putAway.text;
          if (base) base.value = putAway.base;
          putAway = null;
          keep();
          discard.textContent = 'Throw it away';
          say(words, 'Your unsaved text is back in the box.');
          return;
        }
        putAway = { text: box.value, base: base ? base.value : '' };
        s.removeItem(key);
        box.value = box.defaultValue;
        if (base) base.value = base.defaultValue;
        discard.textContent = 'Bring it back';
        say(words, 'Thrown away; the box shows the saved text. You can bring yours back until you type.');
      });
    }
    box.addEventListener('input', () => {
      if (putAway) {
        putAway = null;
        if (note) note.hidden = true;
      }
      keep();
    });
    form.addEventListener('submit', (e) => {
      keep();
      if (e.submitter && e.submitter.value === 'save') {
        try { s.setItem(PENDING, key); } catch { /* full: skip */ }
      }
    });
  }

  // One submit at a time: a second tap on Save would otherwise arrive as a false "saved by someone else".
  form.addEventListener('submit', (e) => {
    if (form.dataset.sent) { e.preventDefault(); return; }
    form.dataset.sent = '1';
  });
  addEventListener('pageshow', () => { delete form.dataset.sent; }); // back to this page from the next one

  // Toolbar: works on the text box's own selection, so the phone keyboard, autocorrect and dictation stay as they are.
  const bar = form.querySelector('.guide-toolbar');
  if (bar && box) {
    bar.hidden = false;
    // Keep the focus (and the phone keyboard) in the box when a button is pressed.
    bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cmd]');
      if (btn) apply(box, btn.dataset.cmd);
    });
  }
}

function lineStart(v, i) { return v.lastIndexOf('\n', i - 1) + 1; }

function replace(box, start, end, text, selStart, selEnd) {
  box.focus();
  box.setRangeText(text, start, end, 'end');
  if (selStart !== undefined) box.setSelectionRange(selStart, selEnd ?? selStart);
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

function apply(box, cmd) {
  const v = box.value;
  const a = box.selectionStart;
  const b = box.selectionEnd;
  const sel = v.slice(a, b);
  if (cmd === 'bold') {
    const inner = sel || 'bold text';
    replace(box, a, b, `**${inner}**`, a + 2, a + 2 + inner.length);
  } else if (cmd === 'link') {
    const label = sel || 'link text';
    const text = `[${label}](https://)`;
    const urlAt = a + label.length + 3;
    replace(box, a, b, text, urlAt, urlAt + 8);
  } else if (cmd === 'heading' || cmd === 'list') {
    const from = lineStart(v, a);
    const lines = v.slice(from, b).split('\n');
    const mark = cmd === 'heading' ? '## ' : '- ';
    const out = lines.map((l) => {
      if (cmd === 'heading') return /^#{1,6} /.test(l) ? l.replace(/^#{1,6} /, '') : `${mark}${l}`;
      return l.startsWith(mark) ? l.slice(mark.length) : `${mark}${l}`;
    }).join('\n');
    replace(box, from, b, out, from + out.length);
  } else if (cmd === 'table') {
    // Inserted after the selection (never over it), on its own lines.
    const before = b > 0 && v[b - 1] !== '\n' ? '\n\n' : (b > 1 && v[b - 2] !== '\n' ? '\n' : '');
    const t = `${before}| Column 1 | Column 2 |\n|---|---|\n| | |\n`;
    const cell = b + t.lastIndexOf('| |') + 2;
    replace(box, b, b, t, cell);
  }
}
