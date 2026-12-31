/* Synthetic JPSF fixtures for the unit tests. Invented data, labelled "simulated":
   no provider data is used here, so these tests can live in the public repo. */
export const T0 = Date.UTC(2026, 6, 5, 14, 0, 0); // 14:00:00 UTC
export const S = 1000;

export function manifest(over = {}) {
  const base = {
    jpsf: "1.0",
    session: {
      id: "sim-test", season: 2026, event: "Test Grand Prix", type: "RACE", format: "laps", circuit_id: "gb-1948",
      circuit_name: "Test", scheduled_start: T0, scheduled_end: T0 + 7200 * S, laps_scheduled: 5,
      laps_scheduled_source: "test fixture",
    },
    drivers: [
      { number: 1, code: "AAA", first_name: "Alpha", last_name: "One", team: "Team A", colour: "#ff0000" },
      { number: 2, code: "BBB", first_name: "Bravo", last_name: "Two", team: "Team B", colour: "#00ff00" },
      { number: 3, code: "CCC", first_name: "Charlie", last_name: "Three", team: "Team C", colour: "#0000ff" },
    ],
    frame: { name: "f1-timing", units: "dm", trackmap: "gb-1948" },
    provenance: { provider: "test", mode: "simulated", terms: "test fixture" },
    streams: {},
  };
  return deepMerge(base, over);
}

function deepMerge(a, b) {
  if (Array.isArray(b) || typeof b !== "object" || b === null) return b;
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = k in a && typeof a[k] === "object" && !Array.isArray(a[k]) && a[k] !== null ? deepMerge(a[k], b[k]) : b[k];
  return out;
}

const DRIVER_KINDS = new Set(["lap", "lap_deleted", "order", "gap", "stint", "pit", "position", "location", "car", "result"]);

/** Build an event with a natural id. */
export function ev(kind, t, driver, data, extra = {}) {
  const idPart = {
    lap: () => `${driver}/${data.lap}`, lap_deleted: () => `${driver}/${data.lap}/${t}`, stint: () => `${driver}/${data.stint}`,
    result: () => `${driver}`, pit: () => `${driver}/${data.exit_t}`, race_control: () => `${t}/${data.message.length}`,
  }[kind];
  return {
    id: `${kind}/${idPart ? idPart() : `${DRIVER_KINDS.has(kind) ? driver : ""}/${t}`}`,
    kind, t, rx: null, driver: DRIVER_KINDS.has(kind) || kind === "race_control" ? driver : null, data, ...extra,
  };
}

export const lap = (driver, n, start, time_s, sectors, more = {}) =>
  ev("lap", start, driver, { lap: n, time_s, sectors_s: sectors, pit_out: false, ...more });

/** A small simulated race: 3 cars, 3 laps, a pit stop, a VSC, weather, race control, result. */
export function smallRace() {
  const E = [];
  E.push(ev("session_status", T0, null, { status: "started" }));
  E.push(ev("track_status", T0, null, { status: "green" }));
  // laps: car 1 = 90 s laps, car 2 = 91 s, car 3 = 92 s
  const specs = { 1: [30, 30, 30], 2: [30, 30.5, 30.5], 3: [31, 30.5, 30.5] };
  for (const d of [1, 2, 3]) {
    let t = T0 + (d - 1) * 500;
    for (let n = 1; n <= 3; n++) {
      const sec = specs[d].map((x) => (n === 2 && d === 1 ? x - 0.5 : x)); // car 1 lap 2 is fastest: 88.5
      const time = +(sec[0] + sec[1] + sec[2]).toFixed(3);
      E.push(lap(d, n, t, time, sec));
      t += Math.round(time * 1000);
    }
  }
  E.push(ev("order", T0, 1, { position: 1 }), ev("order", T0, 2, { position: 2 }), ev("order", T0, 3, { position: 3 }));
  E.push(ev("gap", T0 + 95 * S, 1, { to_leader: { s: 0, laps: 0 }, interval: { s: 0, laps: 0 } }));
  E.push(ev("gap", T0 + 95 * S, 2, { to_leader: { s: 1.5, laps: 0 }, interval: { s: 1.5, laps: 0 } }));
  E.push(ev("gap", T0 + 95 * S, 3, { to_leader: { s: null, laps: 1 }, interval: { s: 40.2, laps: 0 } }));
  E.push(ev("stint", T0, 1, { stint: 1, compound: "medium", lap_start: 1, age_at_start: 0 }));
  E.push(ev("stint", T0, 2, { stint: 1, compound: "hard", lap_start: 1, age_at_start: 3 }));
  E.push(ev("stint", T0, 3, { stint: 1, compound: "soft", lap_start: 1, age_at_start: null }));
  E.push(ev("track_status", T0 + 100 * S, null, { status: "vsc" }));
  E.push(ev("track_status", T0 + 120 * S, null, { status: "vsc_ending" }));
  E.push(ev("track_status", T0 + 125 * S, null, { status: "green" }));
  E.push(ev("race_control", T0 + 100 * S, null, { category: "safety_car", provider_category: "SafetyCar", flag: null, scope: null, sector: null, lap: 2, message: "VSC DEPLOYED" }));
  E.push(ev("weather", T0, null, { source: "circuit", air_c: 22.8, track_c: 37.9, humidity_pct: 55.9, pressure_hpa: 1007, rain: false, wind_ms: 1.4, wind_dir_deg: 212 }));
  return E;
}

/** Deterministic shuffle (mulberry32). */
export function shuffled(list, seed = 7) {
  let a = seed >>> 0;
  const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
