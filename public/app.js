// The only script on guides.anantf.com. Installable, never prompted. On edit pages: the small toolbar and the
// unsaved-text keeper. It never turns Markdown into HTML (the Worker draws every preview). Unsaved text lives in this
// tab's sessionStorage only, keyed to the signed-in member, and is cleared when a different member (or nobody) is
// signed in, on sign-out, and on save.
addEventListener('beforeinstallprompt', (e) => e.preventDefault());
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS press states
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const PREFIX = 'guides-draft:';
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

// Drafts of anyone but the member signed in now go.
clearDrafts(member || null);
for (const a of document.querySelectorAll('a[href*="/signout"]')) a.addEventListener('click', () => clearDrafts(null));

const form = document.querySelector('form.guide-edit');
if (form && member) {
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
    if (saved && typeof saved.text === 'string' && saved.text !== box.value && fresh) {
      box.value = saved.text;
      if (base && saved.base) base.value = saved.base;
      const note = form.querySelector('.guide-draft-note');
      if (note) note.hidden = false;
    }
    const keep = () => {
      try { s.setItem(key, JSON.stringify({ text: box.value, base: base ? base.value : '' })); } catch { /* full: skip */ }
    };
    box.addEventListener('input', keep);
    form.addEventListener('submit', (e) => {
      if (e.submitter && e.submitter.value === 'save') s.removeItem(key);
      else keep();
    });
  }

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
