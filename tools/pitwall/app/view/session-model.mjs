// JP Pit Wall view layer: session information and data quality, as plain data.
// Everything comes from the package manifest (fixed facts about the recording) and the snapshot
// (what is known at the moment shown). Limitations are listed in full, never tidied away.
import { carView, fmtUtc, fmtClock, fmtDur } from "./states.mjs";

const TYPE_WORDS = { RACE: "Race", SPRINT: "Sprint", Q: "Qualifying", SQ: "Sprint qualifying", FP1: "Practice 1", FP2: "Practice 2", FP3: "Practice 3" };
const STATUS_WORDS = { started: "Running", finished: "Finished", ended: "Ended", aborted: "Stopped (red flag)", inactive: "Not started" };
const STREAMS = [
  ["session", "Session status"], ["timing", "Timing"], ["tyres", "Tyres and pit stops"], ["positions", "Car positions"],
  ["race_control", "Race control"], ["weather", "Weather"], ["result", "Official result"], ["telemetry", "Car telemetry"],
];
/** Limits of this tool that hold for every session, stated plainly. */
export const STANDING_LIMITS = [
  "Times are UTC. Times inside race-control messages are circuit local time, as published.",
  "Best-lap and best-sector marks, tyre age and the order of best laps in qualifying are derived by JP Pit Wall from the published laps, stints and pit stops.",
  "Pit lane entry times are derived (lane exit minus the published pit lane time). Stationary times are the provider's and may have been added after the session.",
  "Car links on race-control messages without a provider tag are read from the message text and checked against the entry list.",
  "Positions are shown as recorded (about 4 per second); cars are never moved between samples.",
];

const ago = (s) => (s < 1 ? "under 1 s earlier" : `${fmtDur(s)} earlier`);
// toLocaleDateString builds a formatter on every call; the date never changes within a session
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayMemo = new Map();
const day = (t) => { if (!dayMemo.has(t)) dayMemo.set(t, DAY.format(new Date(t))); return dayMemo.get(t); };

export function sessionModel(snapshot, manifest, T, replayStatus = {}) {
  const m = manifest.session, prov = manifest.provenance || {}, st = manifest.streams || {};
  const s = snapshot ? snapshot.session : null;
  const c = (s && s.clock) || {};
  const rows = (pairs) => pairs.filter(([, v]) => v !== undefined).map(([k, v, note]) => ({ k, v: v === null || v === "" ? "–" : String(v), note: note || "" }));

  const session = rows([
    ["Event", (m.event || "").replace(/^Formula 1 /, "")],
    ["Circuit", `${m.circuit_name}${m.country ? `, ${m.country}` : ""}`],
    ["Session", TYPE_WORDS[m.type] || m.type],
    ["Date", day(m.scheduled_start)],
    ["Scheduled (UTC)", `${fmtUtc(m.scheduled_start).slice(0, 5)} – ${fmtUtc(m.scheduled_end).slice(0, 5)}`],
    ...(m.laps_scheduled ? [["Scheduled distance", `${m.laps_scheduled} laps`, m.laps_scheduled_source ? `Source: ${m.laps_scheduled_source}` : ""]] : []),
    ...(m.segments ? [["Segments", m.segments.join(", ")]] : []),
    ["Status now", s ? (s.suspended ? "Suspended (red flag)" : s.complete ? "Complete" : STATUS_WORDS[s.status] || s.status || "Not started") : "Loading"],
    ["Started (UTC)", c.started_t ? fmtUtc(c.started_t) : null],
    ["Time since start", c.elapsed_s !== null && c.elapsed_s !== undefined ? fmtClock(c.elapsed_s) : null],
    ...(c.suspended_s ? [["Time suspended", fmtDur(c.suspended_s)]] : []),
    ...(s && s.segments && s.segments.length && m.format === "timed" ? [["Segments so far", s.segments.map((g) => `${g.name || "–"} ${g.state}`).join(" · ")]] : []),
  ]);

  const source = rows([
    ["Provider", prov.provider === "openf1" ? "OpenF1" : prov.provider],
    ["Mode", prov.mode === "historical" ? "Historical replay (recorded session)" : prov.mode],
    ["Retrieved", prov.retrieved ? prov.retrieved.slice(0, 10) : null],
    ["Session key", prov.source_ref && prov.source_ref.session_key],
    ["Terms", prov.terms],
  ]);

  // streams at this moment
  const fr = (snapshot && snapshot.freshness) || {};
  const streams = STREAMS.map(([k, name]) => {
    const f = fr[k] || {}, decl = st[k] || {};
    if (decl.available === false || f.label === "UNAVAILABLE") return { k: name, v: "Not available", cls: "na", note: decl.note || f.note || "" };
    let v = "Recorded", cls = "ok";
    let note = f.last_t !== null && f.last_t !== undefined ? `Latest update ${ago(f.age_s)}` : "Nothing yet at this moment";
    if (f.gap) { v = "Gap in recording"; cls = "warn"; note = f.last_t ? `No ${name.toLowerCase()} for ${fmtDur(f.age_s)} while the session is running` : `No ${name.toLowerCase()} yet although the session is running`; }
    if (k === "positions" && replayStatus.positions && replayStatus.positions !== "ready") {
      v = { loading: "Loading", error: "Failed to load", unavailable: "Not available", outside: "Outside the recording" }[replayStatus.positions] || v;
      cls = replayStatus.positions === "error" ? "bad" : replayStatus.positions === "loading" ? "wait" : "na";
    }
    if (k === "tyres" && decl.note) note = decl.note;
    return { k: name, v, cls, note };
  });
  const loc = st.locations || {};
  streams.splice(4, 0, { k: "Car locations", v: loc.available ? "Derived" : "Withheld", cls: loc.available ? "derived" : "warn", note: loc.note || "Not derived for this session" });

  // positions at this moment
  const tower = snapshot ? snapshot.tower : [];
  const views = tower.map((r) => [r, carView(r, T)]);
  const positions = {
    current: views.filter(([, v]) => v.draw && !v.delayed).length,
    delayed: views.filter(([, v]) => v.draw && v.delayed).length,
    none: views.filter(([, v]) => !v.draw).length,
    off: views.filter(([, v]) => !v.draw).map(([r, v]) => ({ driver: r.driver, code: r.code, colour: r.colour || "#888", why: v.label + (v.detail.length ? " · " + v.detail.join(" · ") : "") })),
  };

  const w = snapshot && snapshot.weather;
  const weather = w ? rows([
    ["Air", w.air_c !== null && w.air_c !== undefined ? `${w.air_c.toFixed(1)} °C` : null],
    ["Track", w.track_c !== null && w.track_c !== undefined ? `${w.track_c.toFixed(1)} °C` : null],
    ["Humidity", w.humidity_pct !== null && w.humidity_pct !== undefined ? `${Math.round(w.humidity_pct)}%` : null],
    ["Rain", w.rain === true ? "Yes" : w.rain === false ? "No" : null],
    ["Wind", w.wind_ms !== null && w.wind_ms !== undefined ? `${w.wind_ms.toFixed(1)} m/s` : null],
    ["Reading", `${fmtUtc(w.t)} UTC, ${ago(w.age_s)}`],
  ]) : null;

  const limits = [...(manifest.notes || [])];
  if (snapshot && snapshot.bests && !snapshot.bests.complete) limits.unshift(`Best-lap marks are withheld at this moment: ${Array.isArray(snapshot.bests.withheld_because) ? snapshot.bests.withheld_because.join(", ") : snapshot.bests.withheld_because || "laps missing"}.`);
  if (!loc.available && loc.note) limits.unshift(loc.note);
  return { session, source, streams, positions, weather, limits, standing: STANDING_LIMITS };
}
