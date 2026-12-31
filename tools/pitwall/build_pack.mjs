// Build a session package (src/pack.mjs) from a converted JPSF session.
//   node tools/pitwall/build_pack.mjs <session-dir-name>...   e.g. 11326
// Reads data/jpsf/<id>/, writes data/pack/<id>/ (git-ignored, like all provider data).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { buildPackage } from "./src/pack.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const id of process.argv.slice(2)) {
  const src = path.join(HERE, "data/jpsf", id);
  const out = path.join(HERE, "data/pack", id);
  const manifest = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8"));
  const events = fs.readFileSync(path.join(src, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  // derived events (car locations), if derive_locations.mjs has been run
  if (fs.existsSync(path.join(src, "derived.jsonl"))) events.push(...fs.readFileSync(path.join(src, "derived.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  const { index, files } = buildPackage(manifest, events);
  fs.rmSync(out, { recursive: true, force: true });
  const sizes = { core: [0, 0], kf: [0, 0], pos: [0, 0] };
  for (const [rel, body] of files) {
    const text = JSON.stringify(body);
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), text);
    const group = rel.split("/")[0];
    const gz = zlib.gzipSync(text).length;
    sizes[group][0] += text.length; sizes[group][1] += gz;
    const entry = (group === "core" ? index.core.chunks : group === "kf" ? index.keyframes : index.positions.chunks).find((c) => c.file === rel);
    entry.bytes = text.length; entry.gzip_bytes = gz;
  }
  // the pit lane, for drawing (derived; only when this session's locations passed their check)
  const geoFile = path.join(HERE, "data/geometry", (manifest.session.circuit_id || "") + ".json");
  if (manifest.streams.locations && manifest.streams.locations.available && fs.existsSync(geoFile)) {
    const g = JSON.parse(fs.readFileSync(geoFile, "utf8"));
    const body = { circuit_id: g.circuit_id, frame: "f1-timing", units: "dm", pit_lane: g.centreline, cell_dm: g.cell_dm, cells: g.cells,
      derived: true, method: "pitwall-geometry-" + g.version, built_from: g.built_from, note: g.note };
    fs.writeFileSync(path.join(out, "geometry.json"), JSON.stringify(body));
    index.geometry = { file: "geometry.json", bytes: JSON.stringify(body).length };
  }
  fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(index));
  const mb = (n) => (n / 1e6).toFixed(2);
  const orig = fs.statSync(path.join(src, "events.jsonl")).size;
  console.log(`${id}: ${events.length} events, original ${mb(orig)} MB; ` +
    `core ${index.core.chunks.length} chunks ${mb(sizes.core[0])} MB (gzip ${mb(sizes.core[1])}); ` +
    `keyframes ${mb(sizes.kf[0])} MB (gzip ${mb(sizes.kf[1])}, largest gzip ${mb(Math.max(...index.keyframes.map((k) => k.gzip_bytes)))}); ` +
    `positions ${index.positions.chunks.length} chunks ${mb(sizes.pos[0])} MB (gzip ${mb(sizes.pos[1])}, largest gzip ${(Math.max(0, ...index.positions.chunks.map((k) => k.gzip_bytes)) / 1e3).toFixed(0)} kB)`);
}
