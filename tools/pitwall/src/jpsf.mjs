/* ============================================================
   JPSF 1.1: constants and validation (tools/pitwall/JPSF.md).
   Provider-independent. Used by the store, tests and, later, the
   Pit Wall pages. No dependencies; runs in browsers and Node.
   ============================================================ */

export const JPSF_MAJOR = 1;

export const MODES = ["historical", "live", "simulated"];
export const SESSION_TYPES = ["FP1", "FP2", "FP3", "SQ", "SPRINT", "Q", "RACE", "unknown"];

/** kind -> stream (JPSF.md section 5) */
export const KINDS = {
  session_status: "session",
  track_status: "session",
  sector_flag: "session",
  lap: "timing",
  lap_deleted: "timing",
  order: "timing",
  gap: "timing",
  stint: "tyres",
  pit: "tyres",
  position: "positions",
  location: "positions",
  car: "telemetry",
  race_control: "race_control",
  weather: "weather",
  result: "result",
};
export const STREAMS = [...new Set(Object.values(KINDS))];
export const DRIVER_KINDS = new Set(["lap", "lap_deleted", "order", "gap", "stint", "pit", "position", "location", "car", "result"]);
export const GLOBAL_KINDS = new Set(["session_status", "track_status", "sector_flag", "weather"]);

export const ENUMS = {
  session_status: ["started", "suspended", "finished", "ended", "aborted"],
  track_status: ["green", "yellow", "double_yellow", "vsc", "vsc_ending", "sc", "sc_ending", "red", "chequered"],
  sector_flag: ["yellow", "double_yellow", "clear"],
  compound: ["soft", "medium", "hard", "intermediate", "wet", "unknown"],
  minisector: ["normal", "personal_best", "session_best", "pit", "unknown"],
  rc_category: ["flag", "safety_car", "session", "penalty", "investigation", "track_limits", "other"],
  weather_source: ["circuit", "forecast"],
  result_status: ["classified", "dnf", "dns", "dsq"],
  segment: ["Q1", "Q2", "Q3", "SQ1", "SQ2", "SQ3"],
};

/* A line-to-line time is never dropped for being slow: it can include a red-flag suspension
   (many minutes) or time in the garage (qualifying). The store labels those laps. */
const LONGEST_S = 6 * 3600;

/** Live freshness thresholds in ms (JPSF.md section 6). */
export const FRESHNESS = {
  timing: { delayed: 10000, stale: 30000 },
  positions: { delayed: 2000, stale: 10000 },
  telemetry: { delayed: 2000, stale: 10000 },
  weather: { delayed: 120000, stale: 300000 },
  session: { delayed: 10000, stale: 30000, heartbeat: true },
  tyres: { delayed: 10000, stale: 30000, heartbeat: true },
  race_control: { delayed: 10000, stale: 30000, heartbeat: true },
  result: { delayed: 10000, stale: 30000, heartbeat: true },
};
export const POSITION_AGE = { fresh: 1500, lost: 10000 };

const isInt = (v) => Number.isInteger(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isStr = (v) => typeof v === "string" && v.length > 0;

/* field checkers: return an error string or null */
const num = (lo, hi) => (v) => (v === null ? null : !isNum(v) ? "not a number" : v < lo || v > hi ? `out of range ${lo}..${hi}` : null);
const int = (lo, hi) => (v) => (v === null ? null : !isInt(v) ? "not an integer" : v < lo || v > hi ? `out of range ${lo}..${hi}` : null);
const req = (check) => (v) => (v === null || v === undefined ? "required" : check(v));
const oneOf = (list) => (v) => (v === null ? null : list.includes(v) ? null : `not one of ${list.join(", ")}`);
const bool = (v) => (v === null || typeof v === "boolean" ? null : "not true/false");
const str = (v) => (v === null || typeof v === "string" ? null : "not text");
const ms = (v) => (v === null ? null : isInt(v) && v > 0 ? null : "not a time in ms");
const gap = (v) => {
  if (v === null) return null;
  if (typeof v !== "object") return "not a gap";
  if (!isInt(v.laps) || v.laps < 0 || v.laps > 99) return "gap laps invalid";
  if (v.s === null) return v.laps > 0 ? null : "gap with no seconds must be laps behind";
  return isNum(v.s) && v.s >= 0 && v.s < 36000 ? null : "gap seconds invalid";
};

/** Per-kind data schema: field -> checker. Missing optional fields are treated as null. */
const SCHEMA = {
  session_status: { status: req(oneOf(ENUMS.session_status)), segment: oneOf(ENUMS.segment) },
  track_status: { status: req(oneOf(ENUMS.track_status)) },
  sector_flag: { sector: req(int(1, 99)), flag: req(oneOf(ENUMS.sector_flag)) },
  lap: {
    lap: req(int(1, 200)),
    time_s: num(30, LONGEST_S),
    sectors_s: (v) => {
      if (v === null || v === undefined) return null;
      if (!Array.isArray(v) || v.length !== 3) return "must be three sectors";
      for (const s of v) if (s !== null && (!isNum(s) || s < 3 || s > LONGEST_S)) return `sector out of range 3..${LONGEST_S}`;
      return null;
    },
    pit_out: bool,
    speeds_kph: (v) => {
      if (v === null || v === undefined) return null;
      for (const k of Object.keys(v)) if (num(0, 420)(v[k])) return `speed ${k} out of range`;
      return null;
    },
    minisectors: (v) => {
      if (v === null || v === undefined) return null;
      if (!Array.isArray(v)) return "not a list";
      for (const sec of v) for (const m of sec) if (m !== null && !ENUMS.minisector.includes(m)) return "unknown minisector status";
      return null;
    },
    minisectors_verified: bool,
  },
  lap_deleted: { lap: req(int(1, 200)), reason: str },
  order: { position: req(int(1, 40)) },
  gap: { to_leader: gap, interval: gap },
  stint: { stint: req(int(1, 30)), compound: req(oneOf(ENUMS.compound)), lap_start: req(int(1, 200)), age_at_start: int(0, 200) },
  pit: { lap: int(0, 200), entry_t: ms, exit_t: req(ms), lane_s: num(5, LONGEST_S), stop_s: num(0.5, LONGEST_S) },
  position: { x: req(num(-1e6, 1e6)), y: req(num(-1e6, 1e6)), z: num(-1e6, 1e6) },
  location: { zone: req(oneOf(["track", "pit_lane", "off_track"])), zone_since: req(ms), stationary: req(bool), stationary_since: ms },
  car: {
    speed_kph: num(0, 420), throttle_pct: num(0, 100), brake: num(0, 100), gear: int(0, 8), rpm: num(0, 20000),
    channels: (v) => (v === null || v === undefined || typeof v === "object" ? null : "not an object"),
  },
  race_control: {
    category: req(oneOf(ENUMS.rc_category)), provider_category: str, flag: str, scope: str,
    sector: int(0, 99), lap: int(0, 200), message: req((v) => (isStr(v) ? null : "not text")),
  },
  weather: {
    source: req(oneOf(ENUMS.weather_source)), air_c: num(-30, 60), track_c: num(-20, 80), humidity_pct: num(0, 100),
    pressure_hpa: num(800, 1100), rain: bool, wind_ms: num(0, 60), wind_dir_deg: num(0, 360),
  },
  result: {
    position: int(1, 40), status: req(oneOf(ENUMS.result_status)), laps: int(0, 200), gap, time_s: num(0, 36000), points: num(0, 100),
    segments_s: (v) => {
      if (v === null || v === undefined) return null;
      if (!Array.isArray(v) || v.length < 1 || v.length > 3) return "must list one to three segments";
      for (const x of v) if (x !== null && (!isNum(x) || x < 30 || x > 1200)) return "segment time out of range 30..1200";
      return null;
    },
  },
};

/** Cross-field rules, after the field checks pass. */
const RULES = {
  lap: (d) => {
    const s = d.sectors_s;
    if (s && d.time_s !== null && d.time_s !== undefined && s.every((x) => x !== null)) {
      const sum = s[0] + s[1] + s[2];
      if (Math.abs(sum - d.time_s) > 0.2) return `sectors add up to ${sum.toFixed(3)} s, lap is ${d.time_s} s`;
    }
    return null;
  },
  pit: (d) => {
    if (d.entry_t !== null && d.entry_t !== undefined && d.entry_t >= d.exit_t) return "entry after exit";
    if (d.lane_s !== null && d.lane_s !== undefined && d.stop_s !== null && d.stop_s !== undefined && d.stop_s >= d.lane_s)
      return "stationary longer than the pit-lane transit";
    return null;
  },
  result: (d) => (d.status === "classified" && (d.position === null || d.position === undefined) ? "classified without a position" : null),
};

/**
 * Validate one event. Returns null if valid, "unknown_kind" for kinds this version does not know
 * (to be ignored, JPSF.md section 9), or a reason string.
 * ctx: { drivers: Set<int>, window: [lo, hi] | null }
 */
export function validateEvent(e, ctx = {}) {
  if (!e || typeof e !== "object") return "not an object";
  if (!isStr(e.id)) return "id missing";
  if (!isStr(e.kind)) return "kind missing";
  if (!(e.kind in KINDS)) return "unknown_kind";
  if (!isInt(e.t) || e.t <= 0) return "t is not a time in ms";
  if (!("rx" in e)) return "rx missing (use null when unknown)";
  if (e.rx !== null && (!isInt(e.rx) || e.rx <= 0)) return "rx is not a time in ms";
  if (e.rev !== undefined && (!isInt(e.rev) || e.rev < 0)) return "rev is not a non-negative integer";
  if (e.seq !== undefined && (!isInt(e.seq) || e.seq < 0)) return "seq is not a non-negative integer";
  if (!e.data || typeof e.data !== "object" || Array.isArray(e.data)) return "data missing";
  if (DRIVER_KINDS.has(e.kind)) {
    if (!isInt(e.driver)) return "driver missing";
    if (ctx.drivers && !ctx.drivers.has(e.driver)) return `driver ${e.driver} not in the entry list`;
  } else if (GLOBAL_KINDS.has(e.kind)) {
    if (e.driver !== null && e.driver !== undefined) return "driver must be null for this kind";
  } else if (e.driver !== null && e.driver !== undefined && ctx.drivers && !ctx.drivers.has(e.driver)) {
    return `driver ${e.driver} not in the entry list`;
  }
  if (ctx.window && (e.t < ctx.window[0] || e.t > ctx.window[1])) return "t outside the session window";
  const schema = SCHEMA[e.kind];
  for (const [field, check] of Object.entries(schema)) {
    const v = e.data[field] === undefined ? null : e.data[field];
    const err = check(v);
    if (err) return `data.${field}: ${err}`;
  }
  // a location is never a provider fact: it must say how it was derived
  if (e.kind === "location" && !(e.derived && isStr(e.derived.method))) return "location must carry derived.method";
  const rule = RULES[e.kind];
  return rule ? rule(e.data) : null;
}

/** Validate a manifest. Returns a list of problems (empty when valid). */
export function validateManifest(m) {
  const p = [];
  if (!m || typeof m !== "object") return ["not an object"];
  const major = parseInt(String(m.jpsf || "").split(".")[0], 10);
  if (major !== JPSF_MAJOR) p.push(`jpsf version ${m.jpsf} is not ${JPSF_MAJOR}.x`);
  const s = m.session || {};
  if (!isStr(s.id)) p.push("session.id missing");
  if (!SESSION_TYPES.includes(s.type)) p.push("session.type invalid");
  if (!["laps", "timed"].includes(s.format)) p.push("session.format invalid");
  if (!isInt(s.scheduled_start) || !isInt(s.scheduled_end) || s.scheduled_end <= s.scheduled_start) p.push("scheduled window invalid");
  if (s.laps_scheduled !== null && s.laps_scheduled !== undefined && !isInt(s.laps_scheduled)) p.push("laps_scheduled invalid");
  if (s.segments !== null && s.segments !== undefined) {
    if (!Array.isArray(s.segments) || !s.segments.length) p.push("segments must be a non-empty list");
    else for (const g of s.segments) {
      if (!isStr(g.name)) p.push("segment name missing");
      if (!isNum(g.duration_s) || g.duration_s <= 0) p.push(`segment ${g.name} duration invalid`);
      if (typeof g.clock_stops_when_suspended !== "boolean") p.push(`segment ${g.name} clock_stops_when_suspended must be true or false`);
      if (g.advance !== null && g.advance !== undefined && !isInt(g.advance)) p.push(`segment ${g.name} advance invalid`);
    }
    if (!isStr(s.segments_source)) p.push("segments_source missing (where the durations come from)");
  }
  if (!Array.isArray(m.drivers) || !m.drivers.length) p.push("drivers missing");
  else {
    const seen = new Set();
    for (const d of m.drivers) {
      if (!isInt(d.number) || seen.has(d.number)) p.push(`driver number ${d.number} invalid or repeated`);
      seen.add(d.number);
      // shown in the interface: a code is 2 to 4 capitals or digits; a colour is #RRGGBB or absent
      if (typeof d.code !== "string" || !/^[A-Z0-9]{2,4}$/.test(d.code)) p.push(`driver ${d.number}: code invalid`);
      if (d.colour !== null && d.colour !== undefined && !/^#[0-9A-Fa-f]{6}$/.test(d.colour)) p.push(`driver ${d.number}: colour invalid`);
      for (const k of ["first_name", "last_name", "team"]) if (d[k] !== null && d[k] !== undefined && (typeof d[k] !== "string" || d[k].length > 80)) p.push(`driver ${d.number}: ${k} invalid`);
    }
  }
  if (!m.provenance || !MODES.includes(m.provenance.mode)) p.push("provenance.mode invalid");
  if (!m.provenance || !isStr(m.provenance.provider)) p.push("provenance.provider missing");
  return p;
}

/** Stable content signature of an event, for duplicate detection. */
export function signature(e) {
  return JSON.stringify([e.kind, e.t, e.driver ?? null, sortKeys(e.data), e.derived ? sortKeys(e.derived) : null]);
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
