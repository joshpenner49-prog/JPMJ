// JP Pit Wall snapshot harness: which moments to compare.
//
// Computed from the session's events alone, never from the engine under test, and using the
// thresholds of the FROZEN baseline (passed in), so a change in the candidate cannot shift the moments
// it is tested at. Three sets:
//
//  1. Boundaries (exhaustive for discrete, non-position state): every moment at which a non-position
//     fact can change what a snapshot shows, each taken at b-1, b and b+1 ms:
//       - every non-position event's time t (laps, deletions, order, gaps, stints, pits, flags, status,
//         race control, weather, results, derived locations);
//       - every sector completion (t + running sum of sectors, rounded as the reveal rule rounds) and
//         every lap end (t + time_s);
//       - every pit entry and exit;
//       - every freshness limit a fact starts: t + the stale threshold of its stream (non-heartbeat
//         streams), which is also when a gap becomes stale.
//  2. Positions (over 95% of events):
//     - exhaustive for position STATE: a car's map state (fresh / delayed / lost) can only change at
//       an age limit of its latest sample, so for every sample followed by a gap longer than the fresh
//       limit (or by nothing), its limits t + 1.5 s and t + 10 s are boundaries (-1/0/+1 ms), as is
//       the next sample after the gap (the car reappears);
//     - sampled for position VALUES: a seeded sample of position samples, each at t and its limits.
//  3. A regular grid (every gridMs across the span) and seeded random moments: continuous quantities
//     (ages, clocks, elapsed time) and engine-internal thresholds the event list cannot predict (the
//     "no timing" silence rule) are covered only here, at the grid's resolution.
//
// Returns sorted, unique integer moments inside [span.from, span.to).

export function rng(seed) { // mulberry32: small, deterministic
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function moments(events, { span, KINDS, FRESHNESS, POSITION_AGE, seed = 20270101, gridMs = 1000, randomN = 2000, posSampleN = 5000, boundaryEvery = 1 } = {}) {
  const inSpan = (t) => Number.isFinite(t) && t >= span.from && t < span.to;
  const bset = new Set();
  const addB = (b) => { if (Number.isFinite(b)) { b = Math.round(b); for (const d of [-1, 0, 1]) if (inSpan(b + d)) bset.add(b + d); } };
  const positions = [];
  let k = 0;
  const counts = { boundary_events: 0, position_events: 0 };
  for (const e of events) {
    if (e.kind === "position") { positions.push(e); continue; }
    if (boundaryEvery > 1 && (k++ % boundaryEvery)) continue;
    counts.boundary_events++;
    addB(e.t);
    const d = e.data || {};
    if (e.kind === "lap") {
      let cum = e.t;
      for (const s of d.sectors_s || []) { if (s === null || s === undefined) break; cum += Math.round(s * 1000); addB(cum); }
      if (d.time_s !== null && d.time_s !== undefined) addB(e.t + Math.round(d.time_s * 1000));
    }
    if (e.kind === "pit") { addB(d.entry_t); addB(d.exit_t); }
    const th = FRESHNESS[KINDS[e.kind]];
    if (th && !th.heartbeat) addB(e.t + th.stale);
  }
  const byCar = new Map();
  for (const p of positions) { if (!byCar.has(p.driver)) byCar.set(p.driver, []); byCar.get(p.driver).push(p.t); }
  let gaps = 0;
  for (const ts of byCar.values()) {
    ts.sort((a, b) => a - b);
    for (let i = 0; i < ts.length; i++) {
      const next = i + 1 < ts.length ? ts[i + 1] : Infinity;
      if (next - ts[i] <= POSITION_AGE.fresh) continue;
      gaps++;
      addB(ts[i] + POSITION_AGE.fresh);
      if (next - ts[i] > POSITION_AGE.lost) addB(ts[i] + POSITION_AGE.lost);
      if (next !== Infinity) addB(next);
    }
  }
  counts.position_gaps = gaps;
  const r = rng(seed);
  counts.position_events = positions.length;
  const nPos = Math.min(posSampleN, positions.length);
  for (let i = 0; i < nPos; i++) {
    const p = positions[Math.floor(r() * positions.length)];
    addB(p.t); addB(p.t + POSITION_AGE.fresh); addB(p.t + POSITION_AGE.lost);
  }
  const all = new Set(bset);
  let grid = 0;
  for (let t = span.from; t < span.to; t += gridMs) { all.add(t); grid++; }
  for (let i = 0; i < randomN; i++) all.add(span.from + Math.floor(r() * (span.to - span.from)));
  const list = [...all].sort((a, b) => a - b);
  return { list, stats: { ...counts, boundary_moments: bset.size, grid, random: randomN, position_samples: nPos, total: list.length } };
}
