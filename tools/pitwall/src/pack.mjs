// JP Pit Wall: session packages, the chunked form of a JPSF session for the browser.
//
// A package is a directory:
//   index.json        manifest, the chunk tables, sizes
//   core/NNNN.json    every non-position event whose available time falls in the chunk
//   kf/NNNN.json      keyframe at the start of core chunk NNNN: what the store needs from before it
//   pos/NNNNN.json    positions in the chunk, columnar, with each car's last sample before it
//
// Guarantee (tested on real sessions): for any time T inside the package, a store that ingests
//   kf[i] + core[i..j] (covering T) + pos[p] (the chunk containing T)
// gives exactly the snapshot a store holding the whole session gives. Nothing is approximated:
// a keyframe is the whole cumulative history plus the latest value of each latest-only series,
// the same rule as SessionStore.compact().
//
// No Node imports: the decoder runs in the browser too.

import { LATEST_ONLY } from "./store.mjs";
import { KINDS } from "./jpsf.mjs";

export const PACK_VERSION = 1;

/** When an event can first matter to a snapshot. Pits are shown "in the pit lane" from entry. */
export function availableAt(e) {
  if (e.kind === "pit" && e.data && e.data.entry_t !== null && e.data.entry_t !== undefined) return Math.min(e.t, e.data.entry_t);
  return e.t;
}

/** The store's own ordering within a series. */
export function cmpEvents(a, b) {
  return a.t - b.t || (a.seq ?? 0) - (b.seq ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const seriesKey = (e) => e.kind + "|" + (e.driver ?? "");

/**
 * Split a session into a package. Returns { index, files: Map(path -> object) }.
 * Throws if the events cannot be packed losslessly (duplicate ids, a position that does not fit).
 */
export function buildPackage(manifest, events, { coreMs = 300000, posMs = 30000 } = {}) {
  const ids = new Set();
  for (const e of events) {
    if (ids.has(e.id)) throw new Error("duplicate event id " + e.id + ": corrections are not packed (historical files have none)");
    ids.add(e.id);
  }
  const core = events.filter((e) => e.kind !== "position").sort((a, b) => availableAt(a) - availableAt(b) || cmpEvents(a, b));
  const pos = events.filter((e) => e.kind === "position").sort(cmpEvents);
  let lo = Infinity, hi = -Infinity;
  for (const e of events) { lo = Math.min(lo, availableAt(e)); hi = Math.max(hi, e.t); }
  const first = Math.floor(lo / 60000) * 60000;
  const end = first + Math.ceil((hi + 1 - first) / coreMs) * coreMs;
  const files = new Map();

  // core chunks and keyframes
  const coreChunks = [];
  const keyframes = [];
  const cumulative = [];
  const latest = new Map();
  let k = 0;
  for (let from = first, i = 0; from < end; from += coreMs, i++) {
    const to = from + coreMs;
    const kfEvents = cumulative.concat([...latest.values()]).sort(cmpEvents);
    const kfPath = `kf/${String(i).padStart(4, "0")}.json`;
    files.set(kfPath, { t: from, events: kfEvents });
    keyframes.push({ i, t: from, file: kfPath, events: kfEvents.length });
    const chunk = [];
    while (k < core.length && availableAt(core[k]) < to) chunk.push(core[k++]);
    const path = `core/${String(i).padStart(4, "0")}.json`;
    files.set(path, chunk);
    coreChunks.push({ i, from, to, file: path, events: chunk.length });
    for (const e of chunk) {
      if (LATEST_ONLY.has(e.kind)) {
        const key = seriesKey(e), old = latest.get(key);
        if (!old || cmpEvents(old, e) < 0) latest.set(key, e);
      } else cumulative.push(e);
    }
  }

  // position chunks: from the first sample to the end of the package
  const posChunks = [];
  if (pos.length) {
    const pFirst = Math.floor(pos[0].t / posMs) * posMs;
    const lastBefore = new Map();
    let j = 0;
    for (let from = pFirst, i = 0; from < end; from += posMs, i++) {
      const to = from + posMs;
      const carry = [...lastBefore.values()].sort(cmpEvents);
      const inChunk = [];
      while (j < pos.length && pos[j].t < to) inChunk.push(pos[j++]);
      const body = encodePositions(from, to, carry, inChunk);
      const back = decodePositions(body);
      const want = carry.concat(inChunk);
      if (back.length !== want.length || back.some((e, n) => JSON.stringify(e) !== JSON.stringify(want[n]))) {
        throw new Error(`position chunk ${i} does not round-trip`);
      }
      const path = `pos/${String(i).padStart(5, "0")}.json`;
      files.set(path, body);
      posChunks.push({ i, from, to, file: path, events: inChunk.length });
      for (const e of inChunk) lastBefore.set(e.driver, e);
    }
  }

  // A stream the manifest does not declare counts as available if the recording contains it.
  // The store would otherwise decide that from events it has not loaded yet, so the package states it.
  const streams = { ...(manifest.streams || {}) };
  for (const e of events) {
    const st = KINDS[e.kind];
    if (st && !streams[st]) streams[st] = { available: true, note: "declared by the packager: the recording contains this stream" };
  }
  const index = {
    pack: PACK_VERSION,
    manifest: { ...manifest, streams },
    span: { from: first, to: end },
    core: { chunk_ms: coreMs, chunks: coreChunks },
    keyframes,
    positions: {
      available: !(manifest.streams && manifest.streams.positions && manifest.streams.positions.available === false) && pos.length > 0,
      chunk_ms: posMs,
      from: posChunks.length ? posChunks[0].from : null,
      chunks: posChunks,
    },
  };
  return { index, files };
}

/** Positions as columns: per car, time/x/y as differences from the previous sample, z as is. */
export function encodePositions(from, to, carry, list) {
  const cars = {};
  for (const e of list) {
    if (e.id !== `position/${e.driver}/${e.t}` || e.rx !== null || Object.keys(e).length !== 6 || Object.keys(e.data).length !== 3
        || !Number.isInteger(e.data.x) || !Number.isInteger(e.data.y) || !(e.data.z === null || Number.isInteger(e.data.z))) {
      throw new Error("position event does not fit the packed form: " + e.id);
    }
    const c = cars[e.driver] || (cars[e.driver] = { t: [], x: [], y: [], z: [], _t: from, _x: 0, _y: 0 });
    c.t.push(e.t - c._t); c.x.push(e.data.x - c._x); c.y.push(e.data.y - c._y); c.z.push(e.data.z);
    c._t = e.t; c._x = e.data.x; c._y = e.data.y;
  }
  for (const c of Object.values(cars)) { delete c._t; delete c._x; delete c._y; }
  return { from, to, carry: carry.map((e) => [e.driver, e.t, e.data.x, e.data.y, e.data.z]), cars };
}

/** Back to JPSF position events: the carried samples first, then the chunk's, in time order. */
export function decodePositions(body) {
  const ev = (d, t, x, y, z) => ({ id: `position/${d}/${t}`, kind: "position", t, rx: null, driver: d, data: { x, y, z } });
  const out = body.carry.map(([d, t, x, y, z]) => ev(d, t, x, y, z));
  const fresh = [];
  for (const [ds, c] of Object.entries(body.cars)) {
    const d = Number(ds);
    let t = body.from, x = 0, y = 0;
    for (let n = 0; n < c.t.length; n++) {
      t += c.t[n]; x += c.x[n]; y += c.y[n];
      fresh.push(ev(d, t, x, y, c.z[n]));
    }
  }
  fresh.sort(cmpEvents);
  return out.sort(cmpEvents).concat(fresh);
}
