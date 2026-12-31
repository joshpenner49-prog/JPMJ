// JP Pit Wall view layer: how a car's authoritative state is presented.
// Pure presentation. Every judgement here was made by the store (src/store.mjs): position age
// (fresh / delayed / lost), the derived location state and the tower status. This module only
// translates those values into what the map draws and the words it uses. It computes no timing,
// no location and no age of its own, and it never moves a car.

/** A team colour safe to put in a style or SVG attribute: #RRGGBB only, else a neutral grey. */
export function safeColour(c) { return typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : "#888888"; }
/** Text safe to put in HTML. */
export function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]); }

/** Position states the map may draw. Anything else is listed off the map with its reason. */
const DRAWABLE = new Set(["fresh", "pit", "delayed"]);

/** Words for position states that are not drawn. */
const WHY_NOT = {
  lost: "No current position",
  loading: "Loading positions",
  unavailable: "No positions for this session",
  error: "Positions failed to load",
  outside: "Outside the recording",
};

/** Words for the tower status, where it explains a missing car better than the position does. */
export const STATUS_WORDS = {
  not_started: "Not started", retired: "Retired", dns: "Did not start", dsq: "Disqualified",
  finished: "Finished", eliminated: "Eliminated", waiting: "Waiting", no_timing: "No timing",
  running: "Running", out_lap: "Out lap", pit: "In the pits", suspended: "Suspended",
};

/** Words for derived location states. */
const LOCATION_WORDS = {
  on_track: "On track",
  stopped_on_track: "Stopped on track",
  off_track: "Off the circuit",
  stopped_off_track: "Stopped off the circuit",
  pit_lane: "In the pit lane",
  pit_stop: "Pit stop",
  stopped_in_pit_lane: "Stopped in the pit lane",
};

/** Short tags for the order list. */
const SHORT = { pit_lane: "PIT", pit_stop: "STOP", stopped_in_pit_lane: "STOP", stopped_on_track: "STOP", stopped_off_track: "STOP", off_track: "OFF" };

/**
 * How to show one car. `row` is a tower row from the snapshot (it carries position_xy, with
 * position_xy.location, and status). Returns:
 *   draw     whether the map draws the car at all
 *   x, y     the recorded position (F1 timing frame), unchanged; null when not drawn
 *   kind     the derived location state, or "unknown" when no location is derived
 *   delayed  the position is older than "fresh" (the store's threshold); the car is drawn faded
 *   label    one line for the tooltip
 *   detail   supporting lines (age, since, provenance)
 *   short    a short tag for the order list, or ""
 */
export function carView(row, T) {
  const p = row.position_xy || {};
  const loc = p.location || null;
  const statusWord = STATUS_WORDS[row.status] || row.status || "";
  if (!DRAWABLE.has(p.state) || p.x === null || p.y === null) {
    const terminal = ["retired", "dns", "dsq", "not_started"].includes(row.status);
    return {
      draw: false, x: null, y: null, kind: "none", delayed: false,
      label: terminal ? statusWord : WHY_NOT[p.state] || "No position",
      detail: [...(terminal && WHY_NOT[p.state] ? [WHY_NOT[p.state]] : []), ...(p.state === "lost" && p.age_s !== null && p.age_s !== undefined ? [`last fix ${fmtDur(p.age_s)} ago`] : [])],
      short: terminal ? shortStatus(row.status) : "–",
      why: p.state,
    };
  }
  const delayed = p.state === "delayed";
  const kind = loc ? loc.state : "unknown";
  const detail = [];
  if (delayed) detail.push(`Position ${fmtAge(p.age_s)} old`);
  if (loc && loc.stationary && loc.stationary_since !== null && loc.stationary_since !== undefined) detail.push(`Stationary for ${fmtDur((T - loc.stationary_since) / 1000)}`);
  else if (loc && loc.zone === "pit_lane" && loc.zone_since !== null) detail.push(`In the pit lane for ${fmtDur((T - loc.zone_since) / 1000)}`);
  if (loc && loc.provider_pit) detail.push("Timing: in the pit lane");
  if (loc && loc.suspended) detail.push("Session suspended");
  if (!loc) detail.push("Location not derived for this session");
  else detail.push("Location derived from positions");
  return {
    draw: true, x: p.x, y: p.y, kind, delayed,
    // under a red flag the timing records a car held in the pit lane as in the pits: say it is held
    label: loc ? (loc.suspended && loc.zone === "pit_lane" && loc.stationary ? "Held in the pit lane (red flag)" : LOCATION_WORDS[loc.state] || loc.state) : statusWord || "Position only",
    detail,
    short: row.status === "retired" ? "RET" : loc ? SHORT[loc.state] || "" : "",
    why: null,
  };
}

function shortStatus(s) {
  return { retired: "RET", dns: "DNS", dsq: "DSQ", not_started: "–" }[s] || "–";
}

export function fmtAge(s) {
  if (s === null || s === undefined) return "";
  return s < 10 ? `${s.toFixed(1)} s` : `${Math.round(s)} s`;
}

export function fmtDur(s) {
  if (!(s >= 0)) return "";
  if (s < 60) return `${Math.floor(s)} s`;
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  if (m < 60) return `${m}m ${String(r).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** Race clock text from the store's clock (elapsed_s). */
export function fmtClock(s) {
  if (s === null || s === undefined || !(s >= 0)) return "–";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

export function fmtUtc(t) {
  if (t === null || t === undefined) return "–";
  return new Date(t).toISOString().slice(11, 19);
}

/** Words for the track status shown in the header. */
export const FLAG_WORDS = {
  green: "Green", yellow: "Yellow", double_yellow: "Double yellow", vsc: "VSC", vsc_ending: "VSC ending",
  sc: "Safety car", sc_ending: "SC in this lap", red: "Red flag", chequered: "Chequered",
};

/** The map key: one entry per presented state. */
export const KEY = [
  ["on_track", "On track"],
  ["pit_lane", "In the pit lane"],
  ["pit_stop", "Stationary in the pit lane"],
  ["stopped_on_track", "Stopped on track"],
  ["off_track", "Off the circuit"],
  ["delayed", "Position delayed (faded)"],
];

/** Extra key entry when a session has no derived locations. */
export const KEY_NO_LOCATION = ["unknown", "Location not derived for this session"];
