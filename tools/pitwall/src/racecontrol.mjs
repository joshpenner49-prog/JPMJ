// Race-control messages: which cars a message is about.
// The provider tags some messages with one car (OpenF1 driver_number; JPSF envelope `driver`): that is
// official. Many more name cars only in their text, always written "CAR <number> (<CODE>)", one or several per
// message. Reading those is our interpretation, so it is reported separately
// (source "message") and only when the number AND the code both match the session's entry list:
// a number without a code or a pair that does not match is not linked.
const PAIR = /\b(\d{1,2}) \(([A-Z]{3})\)/g;

/** @returns [{ driver, source: "provider" | "message" }] in the order first named */
export function carRefs(message, providerDriver, entryList) {
  const out = [];
  const seen = new Set();
  if (providerDriver !== null && providerDriver !== undefined) { out.push({ driver: providerDriver, source: "provider" }); seen.add(providerDriver); }
  for (const m of String(message || "").matchAll(PAIR)) {
    const n = Number(m[1]);
    if (seen.has(n)) continue;
    const d = entryList.find((x) => x.number === n);
    if (!d || d.code !== m[2]) continue;
    out.push({ driver: n, source: "message" });
    seen.add(n);
  }
  return out;
}
