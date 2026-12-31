// JP Pit Wall view layer: the race-control feed, as plain data.
// Each message is shown whole, as race control published it: text, time and lap untouched. What
// race control did not publish is marked as ours: the type label for messages without a flag (the
// adapter groups them by provider category and keywords) and car links read from the message text.

const FLAG_LABEL = {
  green: "Green", yellow: "Yellow", double_yellow: "Double yellow", red: "Red flag", chequered: "Chequered",
  blue: "Blue flag", clear: "Clear", black_and_white: "Black and white", black_and_orange: "Black and orange", black: "Black",
};
const TYPE_LABEL = { safety_car: "Safety car", session: "Session", penalty: "Penalty", investigation: "Stewards", track_limits: "Deleted lap", other: "Notice", flag: "Flag" };

/** Filters: [key, label, predicate] */
export const RC_FILTERS = [
  ["all", "All", () => true],
  ["track", "Track & session", (m) => (m.category === "flag" && m.flag !== "blue") || m.category === "safety_car" || m.category === "session"],
  ["stewards", "Stewards", (m) => m.category === "penalty" || m.category === "investigation"],
  ["limits", "Deleted laps", (m) => m.category === "track_limits"],
  ["blue", "Blue flags", (m) => m.flag === "blue"],
  ["other", "Notices", (m) => m.category === "other"],
];

/** One message for display. `entry` maps car number -> { code, colour }. */
export function rcItem(m, entry) {
  const flag = m.flag || null;
  const official = !!(flag && FLAG_LABEL[flag]);
  const kind = flag === "double_yellow" ? "yellow" : flag === "black_and_white" || flag === "black_and_orange" || flag === "black" ? "bw" : flag || m.category || "other";
  return {
    id: m.id, t: m.t,
    lap: m.lap !== null && m.lap !== undefined ? `L${m.lap}` : "",
    type: official ? FLAG_LABEL[flag] : TYPE_LABEL[m.category] || "Notice",
    type_source: official ? "provider" : "derived",
    type_title: official ? `Flag as published (${m.provider_category || "race control"})` : `Grouped by JP Pit Wall from race control's category "${m.provider_category || "–"}"${m.category !== "safety_car" && m.category !== "session" && m.category !== "flag" ? " and the message wording" : ""}`,
    kind,
    scope: m.scope === "sector" && m.sector !== null && m.sector !== undefined ? `Sector ${m.sector}` : "",
    message: m.message,
    cars: (m.cars || []).map((c) => ({ driver: c.driver, source: c.source, code: (entry.get(c.driver) || {}).code || String(c.driver), colour: (entry.get(c.driver) || {}).colour || "#888" })),
  };
}

/**
 * The feed at the moment shown: newest first, filtered. `list` is snapshot.race_control (everything
 * published up to T, oldest first). `selected` is a car number or null.
 */
export function rcModel(list, drivers, filter = "all", selected = null) {
  const entry = new Map((drivers || []).map((d) => [d.number, d]));
  const all = list || [];
  const counts = Object.fromEntries(RC_FILTERS.map(([k, , f]) => [k, all.filter(f).length]));
  const about = (m) => selected !== null && (m.cars || []).some((c) => c.driver === selected);
  counts.car = selected === null ? 0 : all.filter(about).length;
  const pred = filter === "car" ? about : (RC_FILTERS.find(([k]) => k === filter) || RC_FILTERS[0])[2];
  const items = all.filter(pred).map((m) => ({ ...rcItem(m, entry), about: about(m) })).reverse();
  return { items, counts, total: all.length };
}
