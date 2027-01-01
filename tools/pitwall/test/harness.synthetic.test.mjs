// JP Pit Wall: the snapshot harness on the invented session, as part of the unit suite.
// Compares the frozen baseline engine (commit a234601, extracted read-only from git into the
// git-ignored data/harness/) with the working tree on invented data only. Skips, with the reason,
// if the baseline commit is not in this clone (a shallow clone): the full harness needs it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { BASELINE_COMMIT, REPO } from "./harness/baseline.mjs";

let have = true;
try { execFileSync("git", ["-C", REPO, "cat-file", "-e", `${BASELINE_COMMIT}^{commit}`], { stdio: "ignore" }); } catch { have = false; }

test("harness, invented session: the working tree shows exactly what the frozen baseline shows", { skip: have ? false : `baseline commit ${BASELINE_COMMIT.slice(0, 7)} not in this clone` }, async () => {
  const { runSynthetic } = await import("./harness/synthetic.mjs");
  const r = await runSynthetic(undefined, { gridMs: 1000, randomN: 200, posSampleN: 500, boundaryEvery: 1, jumps: 120 });
  assert.equal(r.rejected, 0, "every invented event is accepted");
  assert.equal(r.not_ready_count, 0, "every moment is loaded after seeking");
  const diffs = Object.entries(r.comparisons).flatMap(([c, v]) => Object.entries(v.sections).map(([k, x]) => `${c} / ${k}: ${x.count} moments, e.g. ${JSON.stringify(x.examples[0])}`));
  assert.deepEqual(diffs, []);
  assert.ok(r.moments.total > 5000, `compared ${r.moments.total} moments`);
});
