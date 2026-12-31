// JP Pit Wall: circuit geometry and car locations (Phase 1B).
//
// - TrackIndex: distance from our racing-line trace (data/trackmap/<circuit>.json, the F1 timing
//   frame, decimetres).
// - buildPitLane: the pit lane of a circuit, learnt from where cars actually drive: places off the
//   racing line, at pit-lane speeds, used by many different cars, forming one connected area.
//   No trackmap we hold has a pit lane, so this is the only source. It is derived and says so.
// - LocationTracker: per car, causal. Each sample is classified using only that sample and the
//   ones before it, so a replay can never show a location before it was evident.
//
// What it does not do: it never says "garage". In the provider's data a car in its garage keeps
// reporting its last fix (the pit box area), indistinguishable from a car stopped at its box.
// A long stop in the pit lane is reported as exactly that, with its duration.
//
// No Node imports: runs in the browser and, later, on a live feed.

export const GEOMETRY_VERSION = 1;

export const RULES = {
  cell_dm: 30, // pit-lane grid cell: 3 m
  off_line_m: 8, // a sample this far from the racing line can be in the pit lane
  max_speed_kph: 130, // pit-lane candidates move slower than this (pit limit 60-80, entry braking)
  min_cars: 4, // a pit-lane cell is used by at least this many different cars
  grow_cells: 1, // membership margin around the learnt cells: 3 m
  confirm_samples: 2, // samples in a new zone before the zone changes (noise)
  still_m: 1.5, // stationary: has moved less than this...
  still_s: 2.0, // ...for at least this long
  move_m: 2.5, // moving again once this far from where it stopped
  track_m: 12, // within this of the racing line, not in the pit lane: on track
  link_s: 20, // an area joins the pit lane if cars drive between them within this time
};

/* ---------------- racing line ---------------- */

export class TrackIndex {
  constructor(pts, { cell = 300, step = 10 } = {}) {
    this.cell = cell;
    this.grid = new Map();
    this.pts = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = 0; k < n; k++) this.pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    this.pts.forEach((p, i) => {
      const key = this._key(Math.floor(p[0] / cell), Math.floor(p[1] / cell));
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    });
  }
  _key(cx, cy) { return cx * 100003 + cy; }
  /** distance in metres to the racing line, exact up to 30 m (Infinity beyond), and the nearest point */
  nearest(x, y) {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    let best = Infinity, bi = -1;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const L = this.grid.get(this._key(cx + dx, cy + dy));
      if (!L) continue;
      for (const i of L) { const p = this.pts[i]; const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < best) { best = d; bi = i; } }
    }
    const m = Math.sqrt(best) / 10;
    return { m: m <= this.cell / 10 ? m : Infinity, i: bi };
  }
}

/* ---------------- pit lane ---------------- */

/**
 * Learn the pit lane from position samples. `cars` is a list of { driver, samples: [[t,x,y]...] }
 * (several sessions at the same circuit can be passed together; driver keys should then be unique
 * per session, e.g. "11326/44"). Returns a geometry object (JSON-serialisable).
 */
export function buildPitLane(track, cars, rules = RULES) {
  const cell = rules.cell_dm;
  const seen = new Map(); // cell key -> Set(driver)
  const speeds = new Map();
  const visits = []; // [driver, t, cell key] of each candidate sample, to link areas later
  for (const { driver, samples } of cars) {
    for (let i = 1; i < samples.length; i++) {
      const [t0, x0, y0] = samples[i - 1], [t1, x1, y1] = samples[i];
      if (t1 - t0 <= 0 || t1 - t0 > 2000) continue;
      const v = (Math.hypot(x1 - x0, y1 - y0) / 10 / ((t1 - t0) / 1000)) * 3.6;
      if (v > rules.max_speed_kph) continue;
      if (track.nearest(x1, y1).m <= rules.off_line_m || track.nearest(x0, y0).m <= rules.off_line_m) continue;
      // every cell the car passed through between the two samples (samples are 5 m apart at 70 km/h)
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (cell / 2)));
      for (let j = 1; j <= n; j++) {
        const x = x0 + ((x1 - x0) * j) / n, y = y0 + ((y1 - y0) * j) / n;
        const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
        if (!seen.has(k)) { seen.set(k, new Set()); speeds.set(k, []); }
        seen.get(k).add(driver);
        if (v > 5 && j === n) speeds.get(k).push(v);
        if (j === n) visits.push([driver, t1, k]);
      }
    }
  }
  const keep = new Set([...seen].filter(([, s]) => s.size >= rules.min_cars).map(([k]) => k));
  // connected areas (8-neighbour); the pit lane is the largest
  const comps = [];
  const done = new Set();
  for (const k of keep) {
    if (done.has(k)) continue;
    const comp = [], stack = [k];
    done.add(k);
    while (stack.length) {
      const c = stack.pop(); comp.push(c);
      const [cx, cy] = c.split(",").map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const n = `${cx + dx},${cy + dy}`;
        if (keep.has(n) && !done.has(n)) { done.add(n); stack.push(n); }
      }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  // A pit entry or exit road can be cut off from the lane where it runs close to the racing line
  // (Austria, Hungary: entry beside the last corner; Monaco: the exit to Sainte Devote). Join an
  // area to the lane only if at least min_cars different cars drive between the two within
  // link_s: the evidence that it is one road. Run-off areas do not feed the pit lane like that.
  const compOf = new Map();
  comps.forEach((c, i) => { for (const k of c) compOf.set(k, i); });
  const merged = new Set([0]);
  for (let pass = 0; pass < 3; pass++) {
    const links = new Map(); // comp -> Set(driver)
    const byDriver = new Map();
    for (const [d, t, k] of visits) { if (!compOf.has(k)) continue; if (!byDriver.has(d)) byDriver.set(d, []); byDriver.get(d).push([t, compOf.get(k)]); }
    for (const [d, L] of byDriver) {
      L.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < L.length; i++) {
        const [ta, ca] = L[i - 1], [tb, cb] = L[i];
        if (tb - ta > rules.link_s * 1000 || ca === cb) continue;
        const other = merged.has(ca) && !merged.has(cb) ? cb : merged.has(cb) && !merged.has(ca) ? ca : null;
        if (other === null) continue;
        if (!links.has(other)) links.set(other, new Set());
        links.get(other).add(d);
      }
    }
    let grew = false;
    for (const [c, ds] of links) if (ds.size >= rules.min_cars && comps[c].length >= 10) { merged.add(c); grew = true; }
    if (!grew) break;
  }
  const lane = [...merged].flatMap((i) => comps[i]);
  const cells = lane.map((k) => k.split(",").map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const v = lane.flatMap((k) => speeds.get(k));
  v.sort((a, b) => a - b);
  // a drawable centreline: cells ordered along the nearest racing-line point, averaged in 10 m steps
  const along = cells.map(([cx, cy]) => {
    const x = (cx + 0.5) * cell, y = (cy + 0.5) * cell;
    return { x, y, i: track.nearest(x, y).i };
  }).filter((p) => p.i >= 0);
  const centreline = orderedCentreline(along, track.pts.length); // list of polylines
  return {
    version: GEOMETRY_VERSION,
    // centreline: polylines (decimetres, F1 timing frame) for drawing; cells: the lane itself
    rules,
    cell_dm: cell,
    cells,
    centreline,
    stats: {
      cells: cells.length,
      area_m2: cells.length * (cell / 10) ** 2,
      joined_areas: [...merged].filter((i) => i).map((i) => comps[i].length),
      other_areas: comps.filter((c, i) => !merged.has(i)).slice(0, 5).map((c) => c.length),
      // kept for audit: busy places off the line that are not the pit lane (run-off, a grid box...)
      rejected_areas: comps.filter((c, i) => !merged.has(i) && c.length >= 10).slice(0, 5).map((c) => c.map((k) => k.split(",").map(Number))),
      median_moving_kph: v.length ? Math.round(v[Math.floor(v.length / 2)]) : null,
      cars: new Set(cars.map((c) => c.driver)).size,
    },
  };
}

function orderedCentreline(pts, n) {
  if (!pts.length) return [];
  // unwrap around the start/finish line: start the ordering at the largest gap in racing-line index
  const idx = [...new Set(pts.map((p) => p.i))].sort((a, b) => a - b);
  let gapAt = 0, gap = -1;
  for (let k = 0; k < idx.length; k++) {
    const g = (idx[(k + 1) % idx.length] - idx[k] + n) % n;
    if (g > gap) { gap = g; gapAt = idx[(k + 1) % idx.length]; }
  }
  const rel = (i) => (i - gapAt + n) % n;
  const bins = new Map();
  for (const p of pts) {
    const b = Math.floor(rel(p.i) / 10); // racing-line points are 1 m apart: 10 m bins
    if (!bins.has(b)) bins.set(b, []);
    bins.get(b).push(p);
  }
  const cent = [...bins.keys()].sort((a, b) => a - b).map((b) => {
    const L = bins.get(b);
    return [Math.round(L.reduce((s, p) => s + p.x, 0) / L.length), Math.round(L.reduce((s, p) => s + p.y, 0) / L.length)];
  });
  // Chain the points by nearest neighbour (the racing-line order jumps where a lane doubles back,
  // Monaco), breaking the line wherever the next point is more than 30 m away: a gap in the learnt
  // lane is drawn as a gap, never as a straight line across it.
  const pieces = [];
  while (cent.length) {
    const piece = [cent.shift()];
    for (let grow = true; grow && cent.length;) {
      grow = false;
      for (const end of [0, 1]) {
        const tip = end ? piece[piece.length - 1] : piece[0];
        let bi = -1, bd = 300;
        cent.forEach((p, i) => { const d = Math.hypot(p[0] - tip[0], p[1] - tip[1]); if (d < bd) { bd = d; bi = i; } });
        if (bi >= 0) { const p = cent.splice(bi, 1)[0]; if (end) piece.push(p); else piece.unshift(p); grow = true; }
      }
    }
    if (piece.length >= 2) pieces.push(piece);
  }
  return pieces.sort((a, b) => b.length - a.length);
}

export class PitLaneIndex {
  constructor(geometry) {
    this.cell = geometry.cell_dm;
    this.set = new Set();
    const g = geometry.rules.grow_cells;
    for (const [cx, cy] of geometry.cells) for (let dx = -g; dx <= g; dx++) for (let dy = -g; dy <= g; dy++) this.set.add(`${cx + dx},${cy + dy}`);
  }
  has(x, y) { return this.set.has(`${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`); }
}

/* ---------------- per-car location ---------------- */

/** The zone a single sample is in, before any smoothing. */
export function zoneOf(track, pit, x, y, rules = RULES) {
  const d = track.nearest(x, y).m;
  if (pit.has(x, y) && d > rules.off_line_m - rules.grow_cells * (rules.cell_dm / 10)) return "pit_lane";
  if (d <= rules.track_m) return "track";
  return "off_track";
}

/**
 * Causal location state for one car. push() each accepted position sample in time order; it
 * returns the state changes that sample made evident (usually none). A change is stamped with the
 * time of the sample that confirmed it; `since` says when the new state actually began.
 */
export class LocationTracker {
  constructor(track, pit, rules = RULES) {
    this.track = track; this.pit = pit; this.rules = rules;
    this.zone = null; this.zoneSince = null;
    this.pending = null; // { zone, since, n }
    this.stillFrom = null; // index into window of the stationary candidate
    this.window = []; // recent samples [t,x,y]
    this.stationary = false; this.stationarySince = null; this.stopAt = null;
  }

  push(t, x, y) {
    const R = this.rules, out = [];
    const z = zoneOf(this.track, this.pit, x, y, R);
    let changed = false;
    if (this.zone === null) { this.zone = z; this.zoneSince = t; changed = true; }
    else if (z === this.zone) this.pending = null;
    else {
      if (!this.pending || this.pending.zone !== z) this.pending = { zone: z, since: t, n: 0 };
      this.pending.n++;
      if (this.pending.n >= R.confirm_samples) { this.zone = z; this.zoneSince = this.pending.since; this.pending = null; changed = true; }
    }
    // stationary: every sample of the last still_s within still_m of the earliest of them
    this.window.push([t, x, y]);
    while (this.window.length && t - this.window[0][0] > 30000) this.window.shift();
    if (this.stationary) {
      if (Math.hypot(x - this.stopAt[0], y - this.stopAt[1]) / 10 > R.move_m) {
        this.stationary = false; this.stationarySince = null; this.stopAt = null; changed = true;
        this.window = [[t, x, y]]; // a new stop needs new evidence, never the samples of the last one
      }
    } else {
      // earliest sample from which the car has stayed within still_m
      let k = this.window.length - 1;
      while (k > 0 && Math.hypot(this.window[k - 1][1] - x, this.window[k - 1][2] - y) / 10 < R.still_m) k--;
      const first = this.window[k];
      if (t - first[0] >= R.still_s * 1000 && k < this.window.length - 1) {
        this.stationary = true; this.stationarySince = first[0]; this.stopAt = [first[1], first[2]]; changed = true;
      }
    }
    if (changed) out.push(this.state(t));
    return out;
  }

  state(t) {
    return { t, zone: this.zone, zone_since: this.zoneSince, stationary: this.stationary, stationary_since: this.stationarySince };
  }
}

/**
 * Check a pit-lane geometry against a session's own provider evidence: every lap the timing marks
 * as a pit-out lap must begin in the pit lane. Returns { checked, agree, ratio, failures }.
 * Laps with no position samples around their start cannot be checked and are not counted.
 */
export function checkAgainstPitOutLaps(locations, positions, laps) {
  const pitIv = new Map(); // driver -> [[from, to]] pit-lane intervals
  const open = new Map();
  for (const e of [...locations].sort((a, b) => a.t - b.t)) {
    const d = e.driver;
    if (!pitIv.has(d)) pitIv.set(d, []);
    if (e.data.zone === "pit_lane" && !open.has(d)) open.set(d, e.data.zone_since);
    if (e.data.zone !== "pit_lane" && open.has(d)) { pitIv.get(d).push([open.get(d), e.data.zone_since]); open.delete(d); }
  }
  for (const [d, from] of open) pitIv.get(d).push([from, Infinity]);
  const posT = new Map();
  for (const e of positions) { if (!posT.has(e.driver)) posT.set(e.driver, []); posT.get(e.driver).push(e.t); }
  let checked = 0, agree = 0;
  const failures = [];
  for (const l of laps) {
    if (!l.data.pit_out) continue;
    const a = l.t - 60000, b = l.t + 20000;
    if (!(posT.get(l.driver) || []).some((t) => t >= a && t <= b)) continue;
    checked++;
    if ((pitIv.get(l.driver) || []).some(([f, to]) => f <= b && to >= a)) agree++;
    else failures.push(`car ${l.driver} lap ${l.data.lap}`);
  }
  return { checked, agree, ratio: checked ? agree / checked : null, failures };
}

/** Run the trackers over a session's position events; returns JPSF `location` events (derived). */
export function deriveLocations(track, geometry, positions, { method = "pitwall-geometry-" + GEOMETRY_VERSION, basis = "" } = {}) {
  const pit = new PitLaneIndex(geometry);
  const by = new Map();
  for (const e of positions) { if (!by.has(e.driver)) by.set(e.driver, []); by.get(e.driver).push(e); }
  const out = [];
  for (const [d, L] of by) {
    L.sort((a, b) => a.t - b.t);
    const tr = new LocationTracker(track, pit, geometry.rules);
    for (const e of L) for (const s of tr.push(e.t, e.data.x, e.data.y)) {
      out.push({
        id: `location/${d}/${s.t}`, kind: "location", t: s.t, rx: null, driver: d,
        data: { zone: s.zone, zone_since: s.zone_since, stationary: s.stationary, stationary_since: s.stationary_since },
        derived: { fields: ["zone", "zone_since", "stationary", "stationary_since"], method, basis },
      });
    }
  }
  return out.sort((a, b) => a.t - b.t || (a.driver - b.driver));
}
