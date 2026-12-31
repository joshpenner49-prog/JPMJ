// JP Pit Wall view layer: timing tower cells.
// Pure presentation of one tower row from the replay store. Every value shown is a value the store
// gave for the moment selected: gap and interval as published (with the store's own stale flag),
// lap and sector times as revealed by then, best marks as the store derived them, tyre and pit
// state, and status. Nothing is computed here; a value the store does not have is shown as a dash.

const STATUS = {
  running: null, suspended: null,
  out_lap: { t: "OUT", k: "out", title: "Out lap" },
  pit: { t: "PIT", k: "pit", title: "In the pit lane (timing)" },
  not_started: { t: "–", k: "none", title: "Not started" },
  waiting: { t: "THROUGH", k: "wait", title: "Through to the next segment, waiting" },
  eliminated: { t: "ELIM", k: "elim", title: "Eliminated" },
  finished: { t: "FIN", k: "fin", title: "Finished" },
  no_timing: { t: "N/T", k: "none", title: "No timing received recently" },
  retired: { t: "RET", k: "ret", title: "Retired" },
  dns: { t: "DNS", k: "ret", title: "Did not start" },
  dsq: { t: "DSQ", k: "ret", title: "Disqualified" },
};
const COMPOUND = { soft: "S", medium: "M", hard: "H", intermediate: "I", wet: "W", unknown: "?" };
const RESULT_WORDS = { dnf: "DNF", dns: "DNS", dsq: "DSQ", dnq: "DNQ", nc: "NC" };

export function fmtLap(s) {
  if (s === null || s === undefined) return null;
  const m = Math.floor(s / 60), r = s - m * 60;
  return m ? `${m}:${r.toFixed(3).padStart(6, "0")}` : r.toFixed(3);
}
export function fmtSector(s) { return s === null || s === undefined ? null : s.toFixed(3); }

/** A published gap or interval ({ s, laps }) as text. */
export function fmtGap(g, leader) {
  if (!g) return null;
  if (g.laps) return `+${g.laps} ${g.laps === 1 ? "LAP" : "LAPS"}`;
  if (g.s === null || g.s === undefined) return null;
  if (leader) return null;
  return `+${g.s.toFixed(3)}`;
}

/**
 * The cells of one row. `session` is the snapshot's session block.
 * Returns plain data: { driver, pos, code, name, team, colour, status{t,k,title}|null,
 *   a{t,stale,title}, b{t,stale,title}  (race: interval, gap; timed: best, gap to first)
 *   lap, last{t,cls,title}, sectors[{t,cls,state}], tyre{t,age,compound,title}, pits{t,title},
 *   dim, finished }
 */
export function towerCells(row, session) {
  const timed = session.format === "timed" || (session.type && !["RACE", "SPRINT"].includes(session.type));
  const res = row.result;
  const terminal = ["retired", "dns", "dsq"].includes(row.status);
  const out = {
    driver: row.driver, code: row.code, name: row.name, team: row.team, colour: row.colour,
    pos: row.position ?? null,
    status: STATUS[row.status] === undefined ? { t: String(row.status || "").toUpperCase(), k: "none", title: row.status } : STATUS[row.status],
    lap: row.lap && row.lap.current ? row.lap.current : null,
    dim: terminal || row.status === "eliminated" || row.status === "not_started" || row.status === "no_timing",
    finished: row.status === "finished",
  };
  const leader = row.position === 1;

  if (!timed) {
    // race: interval to the car ahead and gap to the leader, as published; the official result's
    // gap once the result is in
    if (res) {
      const word = RESULT_WORDS[res.status];
      // the result carries the official gap to the winner; it has no interval, so none is shown
      out.b = word ? { t: word, stale: false, title: `Result: ${word}` } : { t: res.position === 1 ? "WINNER" : fmtGap(res.gap), stale: false, title: "Official result" };
      out.a = { t: null, stale: false, title: "" };
    } else {
      const stale = !!row.gap_stale;
      const age = row.gap_age_s !== null && row.gap_age_s !== undefined ? `published ${Math.round(row.gap_age_s)} s ago` : "";
      out.a = { t: leader ? (row.interval ? "INTERVAL" : null) : fmtGap(row.interval), stale, title: stale ? `Interval ${age}: not current` : `Interval to the car ahead${age ? ", " + age : ""}` };
      out.b = { t: leader ? (row.gap_to_leader ? "LEADER" : null) : fmtGap(row.gap_to_leader), stale, title: stale ? `Gap ${age}: not current` : `Gap to the leader${age ? ", " + age : ""}` };
      if (leader) out.a = { t: null, stale: false, title: "" };
    }
  } else {
    // timed sessions: best time and gap to first, from the store's classification
    const cl = row.classification;
    const seg = cl && cl.segment;
    const best = cl && cl.best_s && seg ? cl.best_s[seg] ?? null : row.best_lap ? row.best_lap.time_s : null;
    out.a = { t: fmtLap(best), stale: false, title: seg ? `Best in ${seg}${cl.provisional ? " (provisional)" : ""}` : "Best lap" };
    const g = cl ? cl.gap_to_first_s : null;
    out.b = { t: cl && cl.eliminated_in ? `OUT ${cl.eliminated_in}` : g === 0 ? (best !== null ? "P1" : null) : g !== null && g !== undefined ? `+${g.toFixed(3)}` : null, stale: false, title: "Gap to first" };
    if (res) out.b = { t: RESULT_WORDS[res.status] || out.b.t, stale: false, title: "Official result" };
  }

  // last lap
  const ll = row.last_lap;
  if (ll && ll.time_s !== null && ll.time_s !== undefined) {
    const flags = [];
    if (ll.deleted) flags.push("deleted");
    if (ll.pit_in) flags.push("pit in");
    if (ll.pit_out) flags.push("pit out");
    if (ll.interrupted) flags.push("interrupted by a red flag");
    out.last = {
      t: fmtLap(ll.time_s),
      cls: ll.deleted ? "del" : ll.session_best ? "sb" : ll.personal_best ? "pb" : ll.pit_in || ll.pit_out || ll.interrupted ? "pit" : "",
      title: `Lap ${ll.lap}${flags.length ? " · " + flags.join(", ") : ""}${ll.session_best ? " · session best" : ll.personal_best ? " · personal best" : ""}`,
    };
  } else out.last = { t: null, cls: "", title: "" };

  // sectors of the latest lap, as revealed by the moment shown
  out.sectors = (row.sectors || []).map((s) => ({
    t: s.state === "complete" ? fmtSector(s.time_s) : null,
    state: s.state,
    cls: s.state !== "complete" ? s.state : s.session_best ? "sb" : s.personal_best ? "pb" : "",
  }));

  // tyre
  const ty = row.tyre;
  out.tyre = ty && ty.compound
    ? { compound: ty.compound, t: COMPOUND[ty.compound] || "?", age: ty.age_laps ?? null,
        title: `${ty.compound[0].toUpperCase() + ty.compound.slice(1)}${ty.age_laps !== null && ty.age_laps !== undefined ? `, ${ty.age_laps} ${ty.age_laps === 1 ? "lap" : "laps"} old` : ""}${ty.laps_on_set !== null && ty.laps_on_set !== undefined && ty.laps_on_set !== ty.age_laps ? ` (${ty.laps_on_set} this stint)` : ""} · stint ${ty.stint}${ty.derived ? " · age derived" : ""}` }
    : null;

  // pit stops
  const p = row.pits || {};
  out.pits = { t: p.completed ? String(p.completed) : null, inPit: !!p.in_pit, title: `${p.completed || 0} pit ${p.completed === 1 ? "stop" : "stops"} completed${p.in_pit ? ", in the pit lane now" : ""}` };
  return out;
}

/** Header words for the two gap columns. */
export function gapHeads(session) {
  const timed = session.format === "timed" || (session.type && !["RACE", "SPRINT"].includes(session.type));
  return timed ? ["BEST", "GAP"] : ["INT", "GAP"];
}
