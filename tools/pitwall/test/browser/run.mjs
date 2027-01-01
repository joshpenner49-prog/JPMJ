#!/usr/bin/env node
// JP Pit Wall browser checks: runner. See README.md.
//   node tools/pitwall/serve.mjs &                          (private, 127.0.0.1:8770)
//   node --max-old-space-size=8000 tools/pitwall/test/browser/run.mjs [outdir] [--only 03,s17,tower] [--list]
//   PITWALL_URL=http://127.0.0.1:8771 ... (against the release build)
// Runs every module in checks/ in order, one shared Chromium. A module that throws is reported as a
// failed check of its own ("<module>: did not complete") and the run carries on with the next one.
// Report: <outdir>/results.json (the flat list, as before) and <outdir>/report.json (per module:
// checks, timing, errors); without an outdir, report.json goes to data/browser-checks/ (git-ignored).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { current, BASE } from "./lib.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = { out: null, only: null, list: false };
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--only") opt.only = argv[++i].split(",");
  else if (argv[i] === "--list") opt.list = true;
  else if (!opt.out) opt.out = argv[i];
  else throw new Error(`unexpected argument ${argv[i]}`);
}
const files = fs.readdirSync(path.join(HERE, "checks")).filter((f) => f.endsWith(".mjs")).sort();
const mods = [];
for (const f of files) {
  const m = await import(pathToFileURL(path.join(HERE, "checks", f)).href);
  const key = f.replace(/\.mjs$/, "");
  if (opt.only && !opt.only.some((o) => key.includes(o) || `s${String(m.section).toLowerCase()}` === o.toLowerCase())) continue;
  mods.push({ key, section: m.section, title: m.title, run: m.default });
}
if (opt.list) { for (const m of mods) console.log(`${m.key}  (section ${m.section}) ${m.title}`); process.exit(0); }
if (opt.out) fs.mkdirSync(opt.out, { recursive: true });

const results = [];
const report = { base: BASE, started: new Date().toISOString(), modules: [] };
const browser = await chromium.launch();
current.browser = browser;
const shot = async (page, name) => { if (opt.out) await page.screenshot({ path: path.join(opt.out, name) }); };
try {
  for (const m of mods) {
    const rec = { module: m.key, section: m.section, title: m.title, checks: [], error: null, seconds: 0 };
    const check = (name, ok, info = "") => {
      const r = { name, ok: !!ok, info };
      results.push({ ...r }); rec.checks.push(r);
      console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? " — " + info : ""}`);
    };
    const t0 = Date.now();
    try { await m.run({ browser, check, shot }); }
    catch (e) { rec.error = String(e && e.stack || e); check(`${m.key}: did not complete`, false, String(e && e.message || e).split("\n")[0]); }
    rec.seconds = (Date.now() - t0) / 1000;
    report.modules.push(rec);
  }
} finally {
  await browser.close();
}
const failures = results.filter((r) => !r.ok).length;
report.finished = new Date().toISOString();
report.passed = results.length - failures; report.total = results.length;
console.log(`\n${results.length - failures}/${results.length} checks passed`);
if (opt.out) { fs.writeFileSync(path.join(opt.out, "results.json"), JSON.stringify(results, null, 1)); fs.writeFileSync(path.join(opt.out, "report.json"), JSON.stringify(report, null, 1)); }
else { const d = path.join(HERE, "..", "..", "data", "browser-checks"); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "report.json"), JSON.stringify(report, null, 1)); }
process.exit(failures ? 1 : 0);
