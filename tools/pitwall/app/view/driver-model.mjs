// JP Pit Wall view layer: the driver panel, as plain data.
// Pure presentation of one tower row from the snapshot at the moment shown. Timing values come
// through tower-cells.mjs (the same text the tower shows), the car's location through states.mjs
// (the same words the map uses). Nothing here computes a time, a gap or a state; where the store has
// no value the panel says so.
import { towerCells, gapHeads, fmtLap, fmtSector } from "./tower-cells.mjs";
import { carView, fmtUtc, STATUS_WORDS } from "./states.mjs";

const COMPOUND_WORDS = { soft: "Soft", medium: "Medium", hard: "Hard", intermediate: "Intermediate", wet: "Wet", unknown: "Unknown" };
const LETTER = { soft: "S", medium: "M", hard: "H", intermediate: "I", wet: "W", unknown: "?" };
const RESULT_STATUS = { classified: "Classified", dnf: "Did not finish", dns: "Did not start", dsq: "Disqualified", dnq: "Did not qualify", nc: "Not classified" };
const POS_SOURCE = { order: "Running order", result: "Official result", derived_best_lap: "Best-lap order (derived)" };

const dash = (x) => (x === null || x === undefined || x === "" ? "–" : String(x));
const num = (x, d = 1) => (x === null || x === undefined ? null : Number(x).toFixed(d));

/**
 * @param row       tower row (snapshot.tower[i])
 * @param snapshot  the whole snapshot at T (session, bests, race_control, freshness)
 * @param T         the replay moment
 * @param streams   manifest.streams (what the recording has at all)
 */
export function driverModel(row, snapshot, T, streams = {}) {
  const s = snapshot.session;
  const c = towerCells(row, s);
  const v = carView(row, T);
  const heads = gapHeads(s);
  const timed = heads[0] === "BEST";
  const out = {
    driver: row.driver, number: String(row.driver), code: row.code, name: row.name || row.code, team: row.team || "–", colour: row.colour || "#888",
    pos: row.position !== null && row.position !== undefined ? `P${row.position}` : "–",
    pos_note: POS_SOURCE[row.position_source] || "No position",
    status: STATUS_WORDS[row.status] || dash(row.status),
    status_k: c.status ? c.status.k : "run",
    location: v.label,
    location_detail: v.detail.join(" · "),
  };

  // timing: the tower's own cells, labelled in full
  const ll = row.last_lap;
  const best = row.best_lap;
  const bestIsSb = !!(best && snapshot.bests && snapshot.bests.complete && best.time_s === snapshot.bests.lap_s);
  out.timing = timed
    ? [
        // two different "best" times sit side by side in qualifying: name which is which
        [`${(row.classification && row.classification.segment) || "Segment"} best`, c.a.t, "", c.a.title],
        ["Gap to first", c.b.t, "", c.b.title],
      ]
    : [
        ["Gap to leader", c.b.t, c.b.stale ? "stale" : "", c.b.title],
        ["Interval", c.a.t, c.a.stale ? "stale" : "", c.a.title],
      ];
  out.timing.push(
    ["Lap", row.lap && row.lap.current ? `${row.lap.current}${!timed && s.lap && s.lap.total ? ` of ${s.lap.total}` : ""}` : null, "", "The lap the car is on"],
    ["Completed", row.lap && row.lap.completed !== null && row.lap.completed !== undefined ? String(row.lap.completed) : null, "", "Laps completed"],
    ["Last lap", c.last.t ? `${c.last.t}` : null, c.last.cls, c.last.title],
    [timed ? "Best lap, all segments" : "Best lap", best ? fmtLap(best.time_s) : null, bestIsSb ? "sb" : best ? "pb" : "", best ? `Lap ${best.lap} · personal best${bestIsSb ? " · session best" : ""} (derived from the laps published by then)` : "No timed lap yet"],
  );
  out.timing = out.timing.map(([k, t, cls, title]) => ({ k, t: dash(t), cls: t === null || t === undefined ? "none" : cls, title }));
  out.last_lap_no = ll ? ll.lap : null;

  // sectors of the lap the tower shows
  const lapOf = (row.sectors || []).find((x) => x && x.lap !== null && x.lap !== undefined);
  out.sector_lap = lapOf ? lapOf.lap : null;
  out.sectors = c.sectors.map((x, i) => ({ k: `S${i + 1}`, t: x.state === "pending" ? "…" : dash(x.t), cls: x.cls || (x.t === null ? "none" : "") }));

  // tyres
  const tyresOn = !streams.tyres || streams.tyres.available !== false;
  const ty = row.tyre;
  out.tyre = !tyresOn ? { none: "Tyre data is not available for this session" }
    : !ty || !ty.compound ? { none: "No tyre information yet" }
    : {
        compound: ty.compound, letter: LETTER[ty.compound] || "?", word: COMPOUND_WORDS[ty.compound] || ty.compound,
        age: ty.age_laps !== null && ty.age_laps !== undefined ? `${ty.age_laps} ${ty.age_laps === 1 ? "lap" : "laps"} old` : "Age unknown",
        stint: `Stint ${ty.stint}`,
        this_stint: ty.laps_on_set !== null && ty.laps_on_set !== undefined ? `${ty.laps_on_set} ${ty.laps_on_set === 1 ? "lap" : "laps"} this stint` : "",
        derived: !!ty.derived,
      };
  out.stints = (row.stints || []).map((st) => ({
    stint: st.stint, compound: st.compound, letter: LETTER[st.compound] || "?",
    laps: `Lap ${st.lap_start}${st.lap_end === null || st.lap_end === undefined ? " –" : st.lap_end !== st.lap_start ? `–${st.lap_end}` : ""}`,
    current: st.lap_end === null || st.lap_end === undefined,
    used: st.age_at_start ? `used set (${st.age_at_start} ${st.age_at_start === 1 ? "lap" : "laps"} old)` : "",
  }));

  // pit stops (completed ones only: the store adds a stop once the car has left the pit lane)
  const p = row.pits || {};
  out.pits_note = !tyresOn ? "Pit data is not available for this session" : p.in_pit ? "In the pit lane now" : (p.completed ? "" : "No pit stops yet");
  out.pits = (p.history || []).map((h, i) => ({
    n: String(i + 1), lap: dash(h.lap), exit: fmtUtc(h.exit_t),
    lane: h.lane_s !== null && h.lane_s !== undefined ? `${num(h.lane_s)} s` : "–",
    stop: h.stop_s !== null && h.stop_s !== undefined ? `${num(h.stop_s)} s` : "–",
  }));

  // result and qualifying classification
  const r = row.result;
  out.result = r ? {
    pos: r.position !== null && r.position !== undefined ? `P${r.position}` : "–",
    status: RESULT_STATUS[r.status] || dash(r.status),
    gap: r.position === 1 ? "Winner" : c.b.t || "–",
    laps: r.laps !== null && r.laps !== undefined ? String(r.laps) : "–",
    points: r.points !== null && r.points !== undefined ? String(r.points) : null,
  } : null;
  const cl = row.classification;
  out.segments = timed && cl && cl.best_s
    ? Object.entries(cl.best_s).map(([seg, t]) => ({ seg, t: dash(fmtLap(t)), out: cl.eliminated_in === seg }))
    : [];

  // race control about this car, newest first
  out.rc = (snapshot.race_control || []).filter((m) => (m.cars || []).some((x) => x.driver === row.driver)).reverse().map((m) => ({
    id: m.id, time: fmtUtc(m.t), lap: m.lap ?? null, message: m.message,
    source: (m.cars.find((x) => x.driver === row.driver) || {}).source,
  }));
  return out;
}
