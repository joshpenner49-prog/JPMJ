// Derive car locations (track / pit lane / off track, stationary) for converted sessions.
//   node tools/pitwall/derive_locations.mjs <session> [<geometry-file>]
// Uses data/geometry/<circuit>.json unless another geometry file is given. Writes
// data/jpsf/<session>/derived.jsonl (git-ignored). build_pack.mjs includes it in the package.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deriveLocations, checkAgainstPitOutLaps } from "./src/geometry.mjs";
import { trackFor } from "./build_geometry.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export function deriveFor(id, geometryFile) {
  const dir = path.join(HERE, "data/jpsf", id);
  const man = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const circuit = man.session.circuit_id;
  const geo = JSON.parse(fs.readFileSync(geometryFile || path.join(HERE, "data/geometry", circuit + ".json"), "utf8"));
  const pos = [], laps = [];
  for (const line of fs.readFileSync(path.join(dir, "events.jsonl"), "utf8").split("\n")) {
    if (line.includes('"kind":"position"')) pos.push(JSON.parse(line));
    else if (line.includes('"kind":"lap"')) laps.push(JSON.parse(line));
  }
  const events = deriveLocations(trackFor(circuit), geo, pos, { basis: `pit lane learnt from ${geo.built_from.join(", ")}; racing line ${circuit}` });
  // quality gate: the geometry must agree with this session's own pit-out laps
  const check = checkAgainstPitOutLaps(events, pos, laps);
  const pass = check.checked >= MIN_CHECKED && check.ratio >= MIN_AGREE;
  return { events: pass ? events : [], check, pass };
}
export const MIN_CHECKED = 2, MIN_AGREE = 0.95;
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [id, geo] = process.argv.slice(2);
  const { events, check, pass } = deriveFor(id, geo);
  const dir = path.join(HERE, "data/jpsf", id);
  const manPath = path.join(dir, "manifest.json");
  const man = JSON.parse(fs.readFileSync(manPath, "utf8"));
  man.streams.locations = pass
    ? { available: true, derived: true, note: `Car locations (track, pit lane, off track, stationary) derived by JP Pit Wall from positions and a learnt pit lane. Checked: ${check.agree} of ${check.checked} pit-out laps begin in the detected pit lane.` }
    : { available: false, note: `Car locations withheld: the pit-lane geometry failed this session's check (${check.agree} of ${check.checked} pit-out laps begin in the detected pit lane; ${Math.round(MIN_AGREE * 100)}% needed, at least ${MIN_CHECKED} laps).` };
  fs.writeFileSync(manPath, JSON.stringify(man, null, 1));
  if (pass) fs.writeFileSync(path.join(dir, "derived.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  else fs.rmSync(path.join(dir, "derived.jsonl"), { force: true });
  console.log(id, pass ? "PASS" : "WITHHELD", `${check.agree}/${check.checked} pit-out laps`, events.length, "location events", check.failures.slice(0, 5).join("; "));
}
