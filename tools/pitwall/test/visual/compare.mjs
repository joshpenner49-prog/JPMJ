#!/usr/bin/env node
// JP Pit Wall visual regression: compare two screenshot sets pixel for pixel.
//   node test/visual/compare.mjs <before-dir>[,<before-dir>...] <after-dir> [<diff-dir>]
// Decodes the PNGs in Chromium (no new dependencies), compares every pixel's RGBA exactly, and for
// any difference reports the count, the bounding box and writes a diff image (changed pixels in
// magenta over a dimmed copy of "before"). Exit 0 only if every shot exists in both and is identical.
// With several before-dirs (repeat captures of the same, unchanged code), a shot passes only if every
// pixel of "after" exactly equals that pixel in at least one "before" capture. No tolerance is ever
// applied to a pixel value. Pixels that match only a repeat capture (not the first) are reported as
// "variant regions" with their boxes, so each run-to-run difference is listed and can be explained
// (see COMMAND_CENTRE.md, "Visual comparison").
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [AS, B, D] = process.argv.slice(2);
if (!AS || !B) throw new Error("usage: compare.mjs <before>[,<before>...] <after> [<diff>]");
const AL = AS.split(",");
const A = AL[0];
const names = [...new Set([...fs.readdirSync(A), ...fs.readdirSync(B)].filter((f) => f.endsWith(".png")))].sort();
const browser = await chromium.launch();
const page = await browser.newPage();
const rows = [];
for (const n of names) {
  const fa = path.join(A, n), fb = path.join(B, n);
  if (!fs.existsSync(fa) || !fs.existsSync(fb)) { rows.push({ name: n, missing: !fs.existsSync(fa) ? "before" : "after" }); continue; }
  if (fs.readFileSync(fa).equals(fs.readFileSync(fb))) { rows.push({ name: n, identical: true, bytes: true }); continue; }
  const befores = AL.filter((d) => fs.existsSync(path.join(d, n))).map((d) => fs.readFileSync(path.join(d, n)).toString("base64"));
  const r = await page.evaluate(async ([list, b, wantDiff]) => {
    const load = (b64) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "data:image/png;base64," + b64; });
    const imgs = await Promise.all(list.map(load)), ib = await load(b), ia = imgs[0];
    if (imgs.some((i) => i.width !== ib.width || i.height !== ib.height)) return { size: [ia.width, ia.height, ib.width, ib.height] };
    const cv = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const x = c.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data; };
    const ds = imgs.map(cv), db = cv(ib), W = ib.width;
    const eq = (d, i) => d[i] === db[i] && d[i + 1] === db[i + 1] && d[i + 2] === db[i + 2] && d[i + 3] === db[i + 3];
    let n = 0, maxd = 0, variant = 0;
    const out = new ImageData(W, ib.height);
    const bad = [], vars = [];
    for (let i = 0; i < db.length; i += 4) {
      const p = i / 4, x = p % W, y = (p - x) / W;
      if (eq(ds[0], i)) { out.data.set([ds[0][i] * 0.35, ds[0][i + 1] * 0.35, ds[0][i + 2] * 0.35, 255], i); continue; }
      if (ds.slice(1).some((d) => eq(d, i))) { variant++; vars.push([x, y]); out.data.set([0, 200, 255, 255], i); continue; }
      n++; bad.push([x, y]); out.data.set([255, 0, 255, 255], i);
      for (let k = 0; k < 4; k++) maxd = Math.max(maxd, Math.abs(ds[0][i + k] - db[i + k]));
    }
    // group points into regions (points within 24 px of a region join it)
    const regions = (pts) => { const R = []; for (const [x, y] of pts) { let r = R.find((b) => x >= b[0] - 24 && x <= b[2] + 24 && y >= b[1] - 24 && y <= b[3] + 24); if (!r) R.push([x, y, x, y, 1]); else { r[0] = Math.min(r[0], x); r[1] = Math.min(r[1], y); r[2] = Math.max(r[2], x); r[3] = Math.max(r[3], y); r[4]++; } } return R.map(([a, b, c, d, k]) => ({ box: [a, b, c, d], pixels: k })); };
    let diff = null;
    if ((n || variant) && wantDiff) { const c = document.createElement("canvas"); c.width = W; c.height = ib.height; c.getContext("2d").putImageData(out, 0, 0); diff = c.toDataURL("image/png").split(",")[1]; }
    return { pixels: n, max_channel_delta: maxd, regions: regions(bad), variant_pixels: variant, variant_regions: regions(vars), captures: list.length, diff };
  }, [befores, fs.readFileSync(fb).toString("base64"), !!D]);
  if (r.diff && D) { fs.mkdirSync(D, { recursive: true }); fs.writeFileSync(path.join(D, n.replace(".png", ".diff.png")), Buffer.from(r.diff, "base64")); }
  delete r.diff;
  rows.push({ name: n, identical: r.pixels === 0 && !r.size, ...r });
}
await browser.close();
let bad = 0;
for (const r of rows) {
  const ok = r.identical;
  if (!ok) bad++;
  const reg = (l) => l.map((g) => `${g.pixels} px in ${g.box.join(",")}`).join("; ");
  console.log(`${ok ? "SAME" : "DIFF"} ${r.name}${r.missing ? " missing in " + r.missing : ""}${r.size ? " size " + r.size.join("×") : ""}${r.pixels ? ` ${r.pixels} px match no capture (max channel delta ${r.max_channel_delta}): ${reg(r.regions)}` : ""}${r.variant_pixels ? ` [run-to-run variant: ${reg(r.variant_regions)}]` : ""}`);
}
console.log(`${rows.length - bad}/${rows.length} identical`);
if (D) { fs.mkdirSync(D, { recursive: true }); fs.writeFileSync(path.join(D, "compare.json"), JSON.stringify(rows, null, 1)); }
process.exit(bad ? 1 : 0);
