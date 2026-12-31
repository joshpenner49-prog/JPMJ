/* ============================================================
   JP Pit Wall session store (JPSF 1.0, tools/pitwall/JPSF.md).

   Holds one session. Takes JPSF events in any order and any number of
   times, drops duplicates, applies corrections without letting older
   data overwrite newer, and answers "what did the session look like at
   time T" using only what was knowable at T. The same store serves
   historical replay, simulated sessions and live sessions: only the
   manifest's mode differs, and every output carries it.

   No dependencies; runs in browsers and Node.
   ============================================================ */
import { KINDS, STREAMS, FRESHNESS, POSITION_AGE, validateEvent, validateManifest, signature } from "./jpsf.mjs";

const PER_DRIVER = new Set(["lap", "lap_deleted", "order", "gap", "stint", "pit", "position", "car", "result"]);
const SECTIONS = ["session", "tower", "map", "race_control", "weather", "freshness"];
const MAX_KEPT_REJECTS = 500;

export class SessionStore {
  /**
   * @param manifest JPSF manifest (validated; throws if invalid)
   * @param opts { now: () => ms }   wall clock, for live freshness (default Date.now)
   */
  constructor(manifest, opts = {}) {
    const problems = validateManifest(manifest);
    if (problems.length) throw new Error("Invalid JPSF manifest: " + problems.join("; "));
    this.manifest = manifest;
    this.mode = manifest.provenance.mode;
    this.drivers = new Map(manifest.drivers.map((d) => [d.number, d]));
    const s = manifest.session;
    this.ctx = { drivers: new Set(this.drivers.keys()), window: [s.scheduled_start - 6 * 3600e3, s.scheduled_end + 6 * 3600e3] };
    this.now = opts.now || (() => Date.now());
    this.time = s.scheduled_start;
    this.byId = new Map();
    this.series = new Map(); // "kind|driver" -> { list, dirty }
    this.stats = { received: 0, accepted: 0, duplicate: 0, corrected: 0, stale_correction: 0, rejected: 0, ignored_unknown_kind: 0 };
    this.rejectCounts = {};
    this.rejects = [];
    this.lastRx = {};
    this.connection = { state: this.mode === "live" ? "connecting" : null, heartbeat: null };
    this.subs = new Map();
    this.lastSig = {};
  }

  /* ---------------- ingest ---------------- */

  /** Add events (any order, duplicates allowed). Returns counts for this batch. */
  ingest(events) {
    const batch = { received: 0, accepted: 0, duplicate: 0, corrected: 0, stale_correction: 0, rejected: 0, ignored_unknown_kind: 0 };
    for (const e of events) {
      batch.received++;
      const reason = validateEvent(e, this.ctx);
      if (reason === "unknown_kind") { batch.ignored_unknown_kind++; continue; }
      if (reason) { batch.rejected++; this._reject(reason, e); continue; }
      const old = this.byId.get(e.id);
      if (!old) {
        this.byId.set(e.id, e);
        this._seriesFor(e).push(e);
        batch.accepted++;
      } else if (signature(old) === signature(e)) {
        batch.duplicate++;
        continue;
      } else if ((e.rev ?? 0) > (old.rev ?? 0) || ((e.rev ?? 0) === (old.rev ?? 0) && e.rx !== null && old.rx !== null && e.rx > old.rx)) {
        if (old.kind !== e.kind || (old.driver ?? null) !== (e.driver ?? null)) { batch.rejected++; this._reject("correction changes kind or driver", e); continue; }
        this.byId.set(e.id, e);
        const ser = this.series.get(this._key(e));
        ser.list[ser.list.indexOf(old)] = e;
        ser.dirty = true;
        batch.corrected++;
      } else {
        batch.stale_correction++;
        continue;
      }
      if (e.rx !== null) {
        const st = KINDS[e.kind];
        if (!(this.lastRx[st] >= e.rx)) this.lastRx[st] = e.rx;
      }
    }
    for (const k of Object.keys(batch)) this.stats[k] += batch[k];
    if (batch.accepted || batch.corrected) this._notify();
    return batch;
  }

  /** Live: a connection heartbeat (keeps event-driven streams fresh when nothing happens). */
  heartbeat(rx) {
    this.connection.heartbeat = rx;
    if (this.connection.state !== "disconnected") this.connection.state = "connected";
    this._notify();
  }

  /** Live: the transport reports the connection state ("connected" | "disconnected"). */
  setConnection(state) {
    this.connection.state = state;
    this._notify();
  }

  /** Move the cursor (replay position, or "now" for live) and notify panels whose data changed. */
  setTime(T) {
    this.time = T;
    return this._notify();
  }

  /** Panels subscribe to one section; fn(sectionData, fullSnapshot) runs only when it changes. */
  subscribe(section, fn) {
    if (!SECTIONS.includes(section)) throw new Error("Unknown section " + section);
    if (!this.subs.has(section)) this.subs.set(section, new Set());
    this.subs.get(section).add(fn);
    delete this.lastSig[section];
    return () => this.subs.get(section).delete(fn);
  }

  /** Quality report: what was dropped and why. */
  quality() {
    return { stats: { ...this.stats }, rejected_by_reason: { ...this.rejectCounts }, examples: this.rejects.slice(0, 50) };
  }

  /* ---------------- reconstruction ---------------- */

  snapshot(T = this.time) {
    const m = this.manifest;
    const sess = m.session;
    const status = this._lastAt("session_status", null, T);
    const started = this._first("session_status", null, (e) => e.data.status === "started" && e.t <= T);
    const chequer = this._first("track_status", null, (e) => e.data.status === "chequered" && e.t <= T);
    const track = this._lastAt("track_status", null, T);
    const sectorFlags = {};
    for (const e of this._upTo("sector_flag", null, T)) {
      if (e.data.flag === "clear") delete sectorFlags[e.data.sector];
      else sectorFlags[e.data.sector] = e.data.flag;
    }
    const sessionStatus = status ? status.data.status : "scheduled";

    // pass 1: each driver's laps as revealed at T
    const perDriver = new Map();
    for (const d of this.drivers.keys()) perDriver.set(d, this._lapsAt(d, T));
    // session bests, only meaningful if every driver's laps are complete
    const missing = [];
    let sbLap = null;
    const sbSector = [null, null, null];
    for (const [d, L] of perDriver) {
      if (L.missing.length) missing.push(`car ${d} missing lap${L.missing.length > 1 ? "s" : ""} ${L.missing.join(", ")}`);
      for (const lap of L.completed) {
        if (lap.deleted) continue;
        if (lap.time_s !== null && (sbLap === null || lap.time_s < sbLap)) sbLap = lap.time_s;
      }
      for (const lap of L.started) {
        if (lap.deleted) continue;
        lap.sectors.forEach((s, i) => {
          if (s.revealed && s.time_s !== null && (sbSector[i] === null || s.time_s < sbSector[i])) sbSector[i] = s.time_s;
        });
      }
    }
    const bestsComplete = missing.length === 0;

    // pass 2: tower rows
    const rows = [];
    for (const [d, info] of this.drivers) {
      rows.push(this._row(d, info, perDriver.get(d), T, { sbLap, sbSector, bestsComplete, sessionStatus, chequer }));
    }
    // classified/running order first; cars without a position by laps completed (as official
    // classifications order retirements), then car number
    const lapsOf = (r) => (r.result && r.result.laps !== null ? r.result.laps : r.lap.completed);
    rows.sort((a, b) => (a.position ?? 999) - (b.position ?? 999) || lapsOf(b) - lapsOf(a) || a.driver - b.driver);

    const leader = rows.find((r) => r.position === 1);
    let lapNow = leader ? leader.lap.current : null;
    if (lapNow === null) lapNow = rows.reduce((mx, r) => (r.lap.current !== null && (mx === null || r.lap.current > mx) ? r.lap.current : mx), null);
    if (lapNow !== null && sess.laps_scheduled) lapNow = Math.min(lapNow, sess.laps_scheduled);

    const weather = this._lastAt("weather", null, T);
    return {
      mode: this.mode,
      provider: m.provenance.provider,
      t: T,
      session: {
        id: sess.id, season: sess.season, event: sess.event ?? null, type: sess.type, format: sess.format,
        circuit_id: sess.circuit_id, circuit_name: sess.circuit_name,
        status: sessionStatus,
        track_status: track ? track.data.status : null,
        sector_flags: sectorFlags,
        lap: { current: lapNow, total: sess.laps_scheduled ?? null, total_source: sess.laps_scheduled_source ?? null },
        clock: {
          started_t: started ? started.t : null,
          elapsed_s: started ? (T - started.t) / 1000 : null,
          remaining_s: sess.format === "timed" && started ? Math.max(0, (sess.scheduled_end - T) / 1000) : null,
          remaining_basis: sess.format === "timed" ? "scheduled_end" : null,
        },
        last_event_t: this._lastEventT(T),
      },
      bests: {
        complete: bestsComplete,
        withheld_because: bestsComplete ? null : missing,
        lap_s: sbLap,
        sectors_s: sbSector,
        derived: true,
      },
      tower: rows,
      map: {
        frame: m.frame || null,
        cars: rows.map((r) => ({ driver: r.driver, code: r.code, colour: r.colour, ...r.position_xy })),
      },
      race_control: this._upTo("race_control", null, T).map((e) => ({ id: e.id, t: e.t, driver: e.driver ?? null, ...e.data })),
      weather: weather ? { ...weather.data, t: weather.t, age_s: (T - weather.t) / 1000 } : null,
      freshness: this._freshness(T, sessionStatus),
    };
  }

  /* ---------------- internals ---------------- */

  _lapsAt(d, T) {
    const all = this._list("lap", d);
    const deleted = new Map();
    for (const e of this._upTo("lap_deleted", d, T)) deleted.set(e.data.lap, e.t);
    const started = [];
    for (let i = 0; i < all.length && all[i].t <= T; i++) {
      const e = all[i];
      const next = all[i + 1] && all[i + 1].t <= T ? all[i + 1] : null;
      const end = e.data.time_s !== null && e.data.time_s !== undefined ? e.t + Math.round(e.data.time_s * 1000) : null;
      const timeKnown = end !== null && end <= T;
      const complete = timeKnown || next !== null;
      const secs = e.data.sectors_s || [null, null, null];
      let cum = e.t, chain = true;
      const sectors = secs.map((s) => {
        let revealed = false;
        if (s !== null && chain) { cum += Math.round(s * 1000); revealed = cum <= T; }
        if (s === null) chain = false;
        if (timeKnown && s !== null) revealed = true;
        return { time_s: revealed ? s : null, revealed, state: revealed ? "complete" : complete ? "none" : "pending" };
      });
      started.push({
        lap: e.data.lap, t: e.t, next_t: next ? next.t : null,
        time_s: timeKnown ? e.data.time_s : null, complete, pit_out: e.data.pit_out ?? null,
        deleted: deleted.has(e.data.lap), sectors,
      });
    }
    // contiguity: laps 1..current must all be present
    const nums = new Set(started.map((l) => l.lap));
    const maxLap = started.length ? Math.max(...nums) : 0;
    const missing = [];
    for (let n = 1; n <= maxLap; n++) if (!nums.has(n)) missing.push(n);
    return { started, completed: started.filter((l) => l.complete), missing };
  }

  _row(d, info, L, T, g) {
    const current = L.started.length ? L.started[L.started.length - 1] : null;
    const last = L.completed.length ? L.completed[L.completed.length - 1] : null;
    let pb = null;
    for (const l of L.completed) if (!l.deleted && l.time_s !== null && (pb === null || l.time_s < pb.time_s)) pb = l;
    const pbSector = [null, null, null];
    for (const l of L.started) if (!l.deleted) l.sectors.forEach((s, i) => { if (s.revealed && s.time_s !== null && (pbSector[i] === null || s.time_s < pbSector[i])) pbSector[i] = s.time_s; });
    const ownComplete = L.missing.length === 0;
    // sectors shown: the lap in progress once it has a completed sector; until then the last
    // completed lap; before any lap is complete, the lap in progress (pending)
    const shown = (current && !current.complete && current.sectors.some((s) => s.revealed) ? current : null) || last || current;
    const sectors = shown
      ? shown.sectors.map((s, i) => ({
          time_s: s.time_s, state: s.state, lap: shown.lap,
          personal_best: ownComplete && s.revealed && !shown.deleted && s.time_s === pbSector[i],
          session_best: g.bestsComplete && s.revealed && !shown.deleted && s.time_s === g.sbSector[i],
        }))
      : [null, null, null].map(() => ({ time_s: null, state: "none", lap: null, personal_best: false, session_best: false }));

    // pits
    const pits = this._list("pit", d);
    let inPit = null;
    const done = [];
    for (const p of pits) {
      if (p.data.exit_t <= T) done.push({ lap: p.data.lap, entry_t: p.data.entry_t, exit_t: p.data.exit_t, lane_s: p.data.lane_s, stop_s: p.data.stop_s });
      else if (p.data.entry_t !== null && p.data.entry_t <= T) inPit = { entry_t: p.data.entry_t, lap: p.data.lap };
    }
    const lastPitIn = last && pits.find((p) => p.data.entry_t !== null && p.data.entry_t <= T && p.data.entry_t >= last.t && (last.next_t === null || p.data.entry_t <= last.next_t + 5000));

    // tyres
    const stints = this._upTo("stint", d, T).slice().sort((a, b) => a.data.stint - b.data.stint);
    const completedLaps = last ? last.lap : 0;
    let tyre = null;
    if (stints.length) {
      const s = stints[stints.length - 1].data;
      const onSet = Math.max(0, completedLaps - s.lap_start + 1);
      tyre = { stint: s.stint, compound: s.compound, lap_start: s.lap_start, laps_on_set: onSet,
               age_laps: s.age_at_start === null || s.age_at_start === undefined ? null : s.age_at_start + onSet, derived: true };
    }
    const stintHistory = stints.map((e, i) => ({
      stint: e.data.stint, compound: e.data.compound, lap_start: e.data.lap_start,
      lap_end: stints[i + 1] ? stints[i + 1].data.lap_start - 1 : null, age_at_start: e.data.age_at_start ?? null,
    }));

    // timing
    const order = this._lastAt("order", d, T);
    const gapE = this._lastAt("gap", d, T);
    const result = this._lastAt("result", d, T);
    const position = result ? result.data.position ?? null : order ? order.data.position : null;

    // status
    let status;
    if (result) status = { classified: "finished", dnf: "retired", dns: "dns", dsq: "dsq" }[result.data.status];
    else if (inPit) status = "pit";
    else if (g.sessionStatus === "scheduled") status = "not_started";
    else if (g.chequer && L.completed.some((l) => l.time_s !== null && l.t + l.time_s * 1000 >= g.chequer.t)) status = "finished";
    else if (current && !current.complete && current.pit_out) status = "out_lap";
    else {
      const times = L.completed.map((l) => l.time_s).filter((x) => x !== null).sort((a, b) => a - b);
      const typical = times.length ? times[Math.floor(times.length / 2)] : 120;
      const lastActivity = Math.max(current ? current.t : 0, gapE ? gapE.t : 0, done.length ? done[done.length - 1].exit_t : 0);
      status = lastActivity && T - lastActivity > Math.max(180, 2.5 * typical) * 1000 ? "no_timing" : current ? "running" : "no_timing";
    }

    // position on the map
    const p = this._lastAt("position", d, T);
    let position_xy;
    if (!p) position_xy = { x: null, y: null, z: null, t: null, age_s: null, state: "lost" };
    else {
      const age = T - p.t;
      const state = inPit ? "pit" : age <= POSITION_AGE.fresh ? "fresh" : age <= POSITION_AGE.lost ? "delayed" : "lost";
      position_xy = { x: p.data.x, y: p.data.y, z: p.data.z ?? null, t: p.t, age_s: age / 1000, state };
    }
    const car = this._lastAt("car", d, T);

    return {
      driver: d, code: info.code, name: `${info.first_name ?? ""} ${info.last_name ?? ""}`.trim(), team: info.team ?? null, colour: info.colour ?? null,
      position, position_source: result ? "result" : order ? "order" : null,
      status,
      gap_to_leader: gapE ? gapE.data.to_leader ?? null : null,
      interval: gapE ? gapE.data.interval ?? null : null,
      gap_age_s: gapE ? (T - gapE.t) / 1000 : null,
      gap_stale: gapE ? T - gapE.t > FRESHNESS.timing.stale : null, // an old gap must never look current
      lap: { current: current ? current.lap : null, completed: completedLaps },
      last_lap: last ? {
        lap: last.lap, time_s: last.time_s, deleted: last.deleted, pit_out: last.pit_out, pit_in: !!lastPitIn,
        personal_best: ownComplete && !last.deleted && last.time_s !== null && pb !== null && last.time_s === pb.time_s,
        session_best: g.bestsComplete && !last.deleted && last.time_s !== null && last.time_s === g.sbLap,
      } : null,
      best_lap: pb ? { lap: pb.lap, time_s: pb.time_s, derived: true } : null,
      sectors,
      tyre, stints: stintHistory,
      pits: { completed: done.length, in_pit: !!inPit, history: done },
      position_xy,
      telemetry: car ? { ...car.data, t: car.t, age_s: (T - car.t) / 1000 } : null,
      result: result ? { ...result.data } : null,
    };
  }

  _freshness(T, sessionStatus) {
    const out = {};
    const running = sessionStatus === "started" || sessionStatus === "suspended";
    for (const st of STREAMS) {
      const declared = this.manifest.streams && this.manifest.streams[st];
      const kinds = Object.keys(KINDS).filter((k) => KINDS[k] === st);
      const any = kinds.some((k) => [...this.series.keys()].some((key) => key.startsWith(k + "|")));
      if ((declared && declared.available === false) || (!declared && !any)) {
        out[st] = { label: "UNAVAILABLE", note: declared && declared.note ? declared.note : null };
        continue;
      }
      let lastT = null;
      for (const k of kinds) for (const [key] of this.series) if (key.startsWith(k + "|")) {
        const e = this._lastAtKey(key, T);
        if (e && (lastT === null || e.t > lastT)) lastT = e.t;
      }
      const th = FRESHNESS[st];
      const age = lastT === null ? null : (T - lastT) / 1000;
      if (this.mode !== "live") {
        out[st] = {
          label: this.mode === "historical" ? "HISTORICAL" : "SIMULATED",
          last_t: lastT, age_s: age,
          gap: !th.heartbeat && running && (lastT === null || T - lastT > th.stale),
        };
        continue;
      }
      if (this.connection.state === "disconnected") { out[st] = { label: "DISCONNECTED", last_rx: this.lastRx[st] ?? null }; continue; }
      const now = this.now();
      const base = th.heartbeat ? Math.max(this.connection.heartbeat ?? -Infinity, this.lastRx[st] ?? -Infinity) : this.lastRx[st] ?? -Infinity;
      if (base === -Infinity) { out[st] = { label: "STALE", note: "nothing received yet", last_rx: null }; continue; }
      const rxAge = now - base;
      out[st] = { label: rxAge <= th.delayed ? "LIVE" : rxAge <= th.stale ? "DELAYED" : "STALE", last_rx: base, rx_age_s: rxAge / 1000, last_t: lastT };
    }
    return out;
  }

  _reject(reason, e) {
    const key = reason.replace(/\d+(\.\d+)?/g, "#");
    this.rejectCounts[key] = (this.rejectCounts[key] || 0) + 1;
    if (this.rejects.length < MAX_KEPT_REJECTS) this.rejects.push({ reason, id: e && e.id, kind: e && e.kind });
  }

  _key(e) {
    return e.kind + "|" + (PER_DRIVER.has(e.kind) ? e.driver : "");
  }
  _seriesFor(e) {
    const k = this._key(e);
    let s = this.series.get(k);
    if (!s) this.series.set(k, (s = { list: [], dirty: false }));
    s.dirty = true;
    return s.list;
  }
  _list(kind, driver) {
    const s = this.series.get(kind + "|" + (PER_DRIVER.has(kind) ? driver : ""));
    if (!s) return [];
    if (s.dirty) {
      s.list.sort((a, b) => a.t - b.t || (a.seq ?? 0) - (b.seq ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      s.dirty = false;
    }
    return s.list;
  }
  _lastAtKey(key, T) {
    const [kind, driver] = key.split("|");
    return this._lastAt(kind, driver === "" ? null : Number(driver), T);
  }
  /** latest event with t <= T (binary search) */
  _lastAt(kind, driver, T) {
    const L = this._list(kind, driver);
    let lo = 0, hi = L.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L[mid].t <= T) lo = mid + 1; else hi = mid; }
    return lo ? L[lo - 1] : null;
  }
  _upTo(kind, driver, T) {
    const L = this._list(kind, driver);
    let lo = 0, hi = L.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L[mid].t <= T) lo = mid + 1; else hi = mid; }
    return L.slice(0, lo);
  }
  _first(kind, driver, pred) {
    for (const e of this._list(kind, driver)) if (pred(e)) return e;
    return null;
  }
  _lastEventT(T) {
    let best = null;
    for (const key of this.series.keys()) {
      const e = this._lastAtKey(key, T);
      if (e && (best === null || e.t > best)) best = e.t;
    }
    return best;
  }
  _notify() {
    if (!this.subs.size) return null;
    const snap = this.snapshot(this.time);
    for (const [section, fns] of this.subs) {
      if (!fns.size) continue;
      const sig = JSON.stringify(snap[section]);
      if (sig === this.lastSig[section]) continue;
      this.lastSig[section] = sig;
      for (const fn of fns) fn(snap[section], snap);
    }
    return snap;
  }
}
