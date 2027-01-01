// JP Pit Wall: replay source. Loads a session package (src/pack.mjs) around the replay cursor.
//
// - Seek anywhere: one keyframe + one core chunk + one position chunk, never the whole session.
// - Play forwards: the next chunks are ingested into the same store; history the store can no
//   longer use is compacted away behind the cursor, so memory stays flat over a whole race.
// - Rewind: instant within the buffer kept behind the cursor; further back, a rebuild from the
//   nearest keyframe (the keyframe is exact, so the result is identical).
// - Every answer says whether it is complete. Nothing is shown from a partly loaded state:
//   no core data for T means no snapshot; no position data for T means the map says "loading",
//   not a stale car.
//
// `load(path)` returns a Promise of the parsed JSON file (see httpLoader). No Node imports.

import { SessionStore } from "./store.mjs";
import { decodePositions, PACK_VERSION } from "./pack.mjs";

export function httpLoader(base) {
  return async (rel) => {
    const r = await fetch(base.replace(/\/?$/, "/") + rel);
    if (!r.ok) throw new Error(`${r.status} ${r.statusText || ""} for ${rel}`.trim());
    return r.json();
  };
}

// relative path of plain segments (letters, digits, _ -, dot-separated parts): no "..", no "/", no scheme
const SAFE_FILE = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*(?:\/[a-z0-9_-]+(?:\.[a-z0-9_-]+)*)*\.json$/i;
const KEEP_BEHIND_MS = 120000; // instant rewind buffer
const COMPACT_EVERY_MS = 120000;
const AHEAD_MS = 90000; // position prefetch window ahead of the cursor
const POS_CACHE = 24; // position chunks held in memory (12 minutes at 30 s)
const CORE_CACHE = 8; // core chunks and keyframes held

export class ReplaySource {
  static async open(load, opts = {}) {
    const index = await load("index.json");
    if (index.pack !== PACK_VERSION) throw new Error(`Unsupported package version ${index.pack}`);
    return new ReplaySource(index, load, opts);
  }

  constructor(index, load, opts = {}) {
    this.index = index;
    this.manifest = index.manifest;
    this.load = load;
    this.opts = { keepBehindMs: KEEP_BEHIND_MS, aheadMs: AHEAD_MS, ...opts };
    this.cur = null; // { store, validFrom, nextCore, pos:Set }
    this.cache = new Map(); // path -> { p: Promise, kind, used }
    this.errors = new Map(); // path -> message
    this.want = null;
    this.worker = null;
    this.stats = { files: 0, gzip_bytes: 0, bytes: 0, rebuilds: 0, compacted: 0 };
    this.sizes = new Map();
    // file names come from the package and become request paths: plain relative names only
    for (const c of [...index.core.chunks, ...index.keyframes, ...index.positions.chunks, ...(index.geometry ? [index.geometry] : [])]) {
      if (typeof c.file !== "string" || !SAFE_FILE.test(c.file)) throw new Error(`package index: unsafe file name ${JSON.stringify(c.file)}`);
    }
    for (const c of index.core.chunks) this.sizes.set(c.file, c);
    for (const c of index.keyframes) this.sizes.set(c.file, c);
    for (const c of index.positions.chunks) this.sizes.set(c.file, c);
  }

  get span() { return this.index.span; }

  /** Ask for time T. Resolves when T is ready, or when a later seek has replaced it. */
  seek(T) {
    this.want = T;
    if (!this.worker) this.worker = this._run().finally(() => { this.worker = null; });
    return this.worker.then(() => this.status(T));
  }

  /** What is loaded for T: core "ready" | "loading" | "error" | "outside"; positions also "unavailable". */
  status(T) {
    const ix = this.index;
    const out = { t: T, core: "loading", positions: "loading", errors: [] };
    if (T < ix.span.from || T >= ix.span.to) { out.core = "outside"; out.positions = "outside"; return out; }
    const ci = this._coreIndex(T);
    const c = this.cur;
    if (c && T >= c.validFrom && ci < c.nextCore) out.core = "ready";
    else {
      const bad = [ix.core.chunks[ci].file, ix.keyframes[ci].file].filter((f) => this.errors.has(f));
      if (bad.length) { out.core = "error"; out.errors.push(...bad.map((f) => `${f}: ${this.errors.get(f)}`)); }
    }
    if (!ix.positions.available) out.positions = "unavailable";
    else if (T < ix.positions.from) out.positions = out.core === "ready" ? "ready" : out.core; // nothing recorded yet: exact as is
    else {
      const p = ix.positions.chunks[this._posIndex(T)];
      if (c && out.core === "ready" && c.pos.has(p.i)) out.positions = "ready";
      else if (this.errors.has(p.file)) { out.positions = "error"; out.errors.push(`${p.file}: ${this.errors.get(p.file)}`); }
    }
    return out;
  }

  /**
   * The session at T, if T is loaded: { status, snapshot }. snapshot is null unless the core is
   * ready. If positions are not ready, every car's map position is withheld with that state.
   */
  snapshot(T) {
    const status = this.status(T);
    if (status.core !== "ready") return { status, snapshot: null };
    const snap = this.cur.store.snapshot(T);
    if (status.positions !== "ready") {
      const hold = { x: null, y: null, z: null, t: null, age_s: null, state: status.positions, location: null };
      for (const r of snap.tower) r.position_xy = { ...hold };
      snap.map.cars = snap.map.cars.map((c) => ({ driver: c.driver, code: c.code, colour: c.colour, ...hold }));
    }
    snap.map.positions = status.positions;
    return { status, snapshot: snap };
  }

  /** Start fetching what playback from T at `rate` will need next. Does not wait. */
  prefetch(T, rate = 1) {
    const ix = this.index;
    if (T < ix.span.from || T >= ix.span.to) return;
    // never ask for more than half of what the chunk cache holds, or fast playback would evict
    // chunks it is about to ask for again (found in 1C: 8x playback re-fetched files every frame)
    const ahead = Math.min(this.opts.aheadMs * Math.max(1, Math.abs(rate)), (POS_CACHE / 2) * (ix.positions.chunk_ms || 30000));
    const dir = rate < 0 ? -1 : 1;
    const ci = this._coreIndex(T + dir * ahead);
    if (ci >= 0 && ci < ix.core.chunks.length) this._get(ix.core.chunks[ci].file, "core").catch(() => {});
    if (dir < 0 && ci >= 0) this._get(ix.keyframes[ci].file, "core").catch(() => {});
    if (ix.positions.available) {
      const a = this._posIndex(Math.min(T, T + dir * ahead)), b = this._posIndex(Math.max(T, T + dir * ahead));
      for (let i = Math.max(0, a); i <= Math.min(b, ix.positions.chunks.length - 1); i++) this._get(ix.positions.chunks[i].file, "pos").catch(() => {});
    }
  }

  /** The circuit's learnt pit lane for drawing (derived), or null if the package has none. */
  async geometry() {
    if (!this.index.geometry) return null;
    return this._get(this.index.geometry.file, "core");
  }

  /** Time ranges whose position chunks are downloaded and held, merged: [[from, to], ...]. Read-only. */
  loadedRanges() {
    const ix = this.index;
    const r = [];
    for (const c of ix.positions.chunks) {
      const e = this.cache.get(c.file);
      if (!e || !e.done) continue;
      const last = r[r.length - 1];
      if (last && last[1] === c.from) last[1] = c.to; else r.push([c.from, c.to]);
    }
    return r;
  }

  /** Events held in memory, for the memory budget. */
  heldEvents() { return this.cur ? this.cur.store.byId.size : 0; }

  /* ---------------- internals ---------------- */

  async _run() {
    let done;
    while (this.want !== done) {
      const T = this.want;
      try { await this._ensure(T); } catch (e) { /* recorded per file in this.errors; status() reports it */ }
      done = T;
    }
  }

  async _ensure(T) {
    const ix = this.index;
    if (T < ix.span.from || T >= ix.span.to) return;
    const ci = this._coreIndex(T);
    let c = this.cur;
    // rebuild from the keyframe if T is behind what the store can still answer, or far ahead
    if (!c || T < c.validFrom || ci > c.nextCore + 1) {
      const [kf, chunk] = await Promise.all([this._get(ix.keyframes[ci].file, "core"), this._get(ix.core.chunks[ci].file, "core")]);
      if (this.want !== T) return; // superseded while loading
      const store = new SessionStore(this.manifest);
      store.ingest(kf.events);
      store.ingest(chunk);
      c = this.cur = { store, validFrom: kf.t, nextCore: ci + 1, pos: new Set(), lastCompact: kf.t };
      this.stats.rebuilds++;
    }
    while (c.nextCore <= ci) {
      const chunk = await this._get(ix.core.chunks[c.nextCore].file, "core");
      if (this.cur !== c) return;
      c.store.ingest(chunk);
      c.nextCore++;
    }
    if (ix.positions.available && T >= ix.positions.from) {
      const p = ix.positions.chunks[this._posIndex(T)];
      if (!c.pos.has(p.i)) {
        const body = await this._get(p.file, "pos");
        if (this.cur !== c) return;
        c.store.ingest(decodePositions(body));
        c.pos.add(p.i);
      }
    }
    // keep memory flat: drop what no snapshot from (T - buffer) onwards can use
    const cut = T - this.opts.keepBehindMs;
    if (cut - c.lastCompact >= COMPACT_EVERY_MS && cut > c.validFrom) {
      this.stats.compacted += c.store.compact(cut);
      c.validFrom = cut;
      c.lastCompact = cut;
      for (const i of [...c.pos]) if (ix.positions.chunks[i].to <= cut) c.pos.delete(i);
    }
  }

  _coreIndex(T) { return Math.floor((T - this.index.span.from) / this.index.core.chunk_ms); }
  _posIndex(T) { return Math.floor((T - this.index.positions.from) / this.index.positions.chunk_ms); }

  _get(path, kind) {
    const hit = this.cache.get(path);
    if (hit) { hit.used = ++this._tick; return hit.p; }
    const entry = { kind, used: (this._tick = (this._tick || 0) + 1) };
    entry.p = this.load(path).then(
      (body) => {
        entry.done = true;
        this.errors.delete(path);
        const sz = this.sizes.get(path);
        this.stats.files++;
        if (sz) { this.stats.bytes += sz.bytes || 0; this.stats.gzip_bytes += sz.gzip_bytes || 0; }
        return body;
      },
      (err) => {
        this.cache.delete(path); // a failed file can be tried again
        this.errors.set(path, String(err && err.message ? err.message : err));
        throw err;
      },
    );
    this.cache.set(path, entry);
    this._evict(kind, kind === "pos" ? POS_CACHE : CORE_CACHE);
    return entry.p;
  }

  _evict(kind, max) {
    const mine = [...this.cache.entries()].filter(([, v]) => v.kind === kind);
    if (mine.length <= max) return;
    mine.sort((a, b) => a[1].used - b[1].used);
    for (const [k] of mine.slice(0, mine.length - max)) this.cache.delete(k);
  }
}
