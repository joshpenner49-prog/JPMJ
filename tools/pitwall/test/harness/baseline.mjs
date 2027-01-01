// JP Pit Wall snapshot harness: the frozen baseline engine.
//
// The baseline is the engine exactly as committed at BASELINE_COMMIT (the Phase 1 closure): src/ and
// app/view/, extracted read-only with `git archive` (no checkout, no worktree, no branch change) into
// data/harness/baseline-<commit>/ (git-ignored). Its integrity is verified against git itself, not
// against a list we wrote: every extracted file's git blob id must equal the id git records for that
// path in the commit, the set of files must be exactly the commit's set, and the commit must resolve to
// the expected full hash. verifyBaseline() runs before every harness run and at the end of it.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const BASELINE_COMMIT = "a2346014db314194e9fd297bf85ea27740006a38";
export const BASELINE_PATHS = ["tools/pitwall/src", "tools/pitwall/app/view"];
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PITWALL = path.resolve(HERE, "..", "..");
export const REPO = path.resolve(PITWALL, "..", "..");
export const BASELINE_DIR = path.join(PITWALL, "data", "harness", `baseline-${BASELINE_COMMIT.slice(0, 7)}`);

const git = (...args) => execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });

/** git's blob id for a file's bytes: sha1("blob <len>\0" + bytes). */
export function blobId(buf) {
  return crypto.createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
}

/** What git says the baseline holds: { "tools/pitwall/src/store.mjs": "<blob id>", ... }. */
export function expectedBlobs() {
  const full = git("rev-parse", "--verify", `${BASELINE_COMMIT}^{commit}`).trim();
  if (full !== BASELINE_COMMIT) throw new Error(`baseline commit resolves to ${full}, expected ${BASELINE_COMMIT}`);
  const out = {};
  for (const line of git("ls-tree", "-r", BASELINE_COMMIT, "--", ...BASELINE_PATHS).split("\n")) {
    if (!line) continue;
    const m = /^(\d+) blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    if (!m) throw new Error(`unexpected ls-tree line: ${line}`);
    out[m[3]] = m[2];
  }
  if (!Object.keys(out).length) throw new Error("baseline paths are empty in the commit");
  return out;
}

function listFiles(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out;
}

/**
 * Verify the extracted baseline against the commit. Returns a record:
 * { ok, commit, files, problems[], digest } where digest is a sha256 over the sorted (path, blob id) list.
 */
export function verifyBaseline(dir = BASELINE_DIR) {
  const want = expectedBlobs();
  const have = listFiles(dir);
  const problems = [];
  for (const p of have) if (!(p in want)) problems.push(`extra file ${p}`);
  for (const [p, id] of Object.entries(want)) {
    const f = path.join(dir, p);
    if (!fs.existsSync(f)) { problems.push(`missing ${p}`); continue; }
    const got = blobId(fs.readFileSync(f));
    if (got !== id) problems.push(`${p}: blob ${got} != ${id}`);
  }
  const digest = crypto.createHash("sha256").update(Object.entries(want).sort().map(([p, id]) => `${p} ${id}`).join("\n")).digest("hex");
  return { ok: problems.length === 0, commit: BASELINE_COMMIT, files: Object.keys(want).length, problems, digest };
}

/** Extract the baseline if it is absent, then verify it. Throws if it is present but altered. */
export function ensureBaseline(dir = BASELINE_DIR) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    const tar = execFileSync("git", ["-C", REPO, "archive", "--format=tar", BASELINE_COMMIT, "--", ...BASELINE_PATHS], { maxBuffer: 64 << 20 });
    execFileSync("tar", ["-x", "-C", dir], { input: tar });
    // read-only on disk, so a stray edit fails loudly (verification is still the real guard)
    for (const p of listFiles(dir)) fs.chmodSync(path.join(dir, p), 0o444);
  }
  const v = verifyBaseline(dir);
  if (!v.ok) throw new Error(`baseline ${BASELINE_COMMIT.slice(0, 7)} failed verification:\n  ${v.problems.join("\n  ")}\nDelete ${dir} to re-extract it from git.`);
  return v;
}

/** Module paths of an engine rooted at `root` (a directory holding tools/pitwall/{src,app/view}). */
export function engineAt(root) {
  const p = (rel) => path.join(root, "tools", "pitwall", rel);
  return {
    root,
    store: p("src/store.mjs"), replay: p("src/replay.mjs"), pack: p("src/pack.mjs"), jpsf: p("src/jpsf.mjs"),
    towerCells: p("app/view/tower-cells.mjs"), driverModel: p("app/view/driver-model.mjs"),
    rcModel: p("app/view/rc-model.mjs"), sessionModel: p("app/view/session-model.mjs"),
  };
}
export const CANDIDATE_ROOT = REPO; // the working tree

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v = ensureBaseline();
  console.log(JSON.stringify(v, null, 1));
  process.exit(v.ok ? 0 : 1);
}
