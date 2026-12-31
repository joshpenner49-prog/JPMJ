// Learn a circuit's pit lane from converted sessions (src/geometry.mjs).
//   node tools/pitwall/build_geometry.mjs <circuit_id> <session>...      e.g. gb-1948 11326 11321
// Writes data/geometry/<circuit_id>.json. It is derived from provider positions, so it stays in the
// git-ignored data directory with them.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TrackIndex, buildPitLane } from "./src/geometry.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

export function loadCars(id) {
  const by = new Map();
  for (const line of fs.readFileSync(path.join(HERE, "data/jpsf", id, "events.jsonl"), "utf8").split("\n")) {
    if (!line.includes('"kind":"position"')) continue;
    const e = JSON.parse(line);
    if (!by.has(e.driver)) by.set(e.driver, []);
    by.get(e.driver).push([e.t, e.data.x, e.data.y]);
  }
  return [...by].map(([d, s]) => ({ driver: `${id}/${d}`, samples: s.sort((a, b) => a[0] - b[0]) }));
}
export function trackFor(circuit) {
  return new TrackIndex(JSON.parse(fs.readFileSync(path.join(ROOT, "data/trackmap", circuit + ".json"), "utf8")).pts);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [circuit, ...sessions] = process.argv.slice(2);
  const track = trackFor(circuit);
  const cars = sessions.flatMap(loadCars);
  const g = buildPitLane(track, cars);
  g.circuit_id = circuit;
  g.built_from = sessions.map((s) => "openf1 session " + s);
  g.note = "Derived by JP Pit Wall from provider car positions; not an official pit-lane survey.";
  fs.mkdirSync(path.join(HERE, "data/geometry"), { recursive: true });
  fs.writeFileSync(path.join(HERE, "data/geometry", circuit + ".json"), JSON.stringify(g));
  console.log(circuit, JSON.stringify(g.stats), "centreline pieces", g.centreline.map((c) => c.length).join("+"));
}
