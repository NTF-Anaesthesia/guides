// Timing helpers for the tests that guard against slow inputs. One cold run against a fixed limit failed on GitHub's
// shared runners (a cold start plus other test files running beside it), so every timed test here warms up once and
// takes the best of several runs: noise only ever makes a run slower, so the fastest run is the honest one.

// Fastest of `runs` timed calls of fn, after one untimed warm-up call. Milliseconds.
export function best(fn, runs = 3) {
  fn();
  let b = Infinity;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    b = Math.min(b, performance.now() - t);
  }
  return b;
}

export async function bestAsync(fn, runs = 3) {
  await fn();
  let b = Infinity;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await fn();
    b = Math.min(b, performance.now() - t);
  }
  return b;
}

// fn against a harmless baseline of the same size, measured in the same run and interleaved (so a slow machine or a
// busy moment slows both): { took, base, ratio }, each time the fastest of `runs`.
export function againstBaseline(fn, baseline, runs = 5) {
  fn();
  baseline();
  let took = Infinity;
  let base = Infinity;
  for (let i = 0; i < runs; i++) {
    let t = performance.now();
    baseline();
    base = Math.min(base, performance.now() - t);
    t = performance.now();
    fn();
    took = Math.min(took, performance.now() - t);
  }
  return { took, base, ratio: took / Math.max(base, 0.05) };
}
