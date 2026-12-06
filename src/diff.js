// A line diff between two texts, for the inline diff on the history pages (no side-by-side view).
// Common lines at the start and end are skipped first, so a small edit to a long page costs little; the middle is a
// longest-common-subsequence table. Past MAX_CELLS the middle is shown as all removed, then all added.

const MAX_CELLS = 4_000_000;

const lines = (s) => {
  const t = String(s || '').replace(/\r\n?/g, '\n');
  if (t === '') return [];
  const out = t.split('\n');
  if (out[out.length - 1] === '') out.pop();
  return out;
};

// [{ op: 'same' | 'del' | 'ins', text }]
export function lineDiff(before, after) {
  const a = lines(before);
  const b = lines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const am = a.slice(head, a.length - tail);
  const bm = b.slice(head, b.length - tail);
  const out = a.slice(0, head).map((text) => ({ op: 'same', text }));
  const n = am.length;
  const m = bm.length;
  if (n * m > MAX_CELLS) {
    for (const text of am) out.push({ op: 'del', text });
    for (const text of bm) out.push({ op: 'ins', text });
  } else {
    // lcs[i][j] = length of the common subsequence of am[i..] and bm[j..], in one flat array.
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = am[i] === bm[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j]) { out.push({ op: 'same', text: am[i] }); i++; j++; }
      else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) out.push({ op: 'del', text: am[i++] });
      else out.push({ op: 'ins', text: bm[j++] });
    }
    while (i < n) out.push({ op: 'del', text: am[i++] });
    while (j < m) out.push({ op: 'ins', text: bm[j++] });
  }
  for (const text of a.slice(a.length - tail)) out.push({ op: 'same', text });
  return out;
}

// Runs of unchanged lines longer than 2 * context are folded to a count, keeping `context` lines either side.
export function foldDiff(ops, context = 3) {
  const out = [];
  let run = [];
  const flush = (atStart, atEnd) => {
    const keepHead = atStart ? 0 : context;
    const keepTail = atEnd ? 0 : context;
    if (run.length > keepHead + keepTail + 1) {
      out.push(...run.slice(0, keepHead), { op: 'fold', count: run.length - keepHead - keepTail },
        ...run.slice(run.length - keepTail));
    } else out.push(...run);
    run = [];
  };
  let seenChange = false;
  for (const o of ops) {
    if (o.op === 'same') { run.push(o); continue; }
    flush(!seenChange, false);
    seenChange = true;
    out.push(o);
  }
  flush(!seenChange, true);
  return out;
}
