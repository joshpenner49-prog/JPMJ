// JP Pit Wall 1D: the timing tower never reveals the future.
// For real sessions (when the private data is present): the snapshot at T built from only what was
// known by T (events whose availableAt <= T, as packages deliver them) must equal the snapshot at T
// built from the whole session. If any later event changed what is shown at T, this would fail.
// And every tower cell the page would show (tower-cells.mjs) is equal in both.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SessionStore } from "../src/store.mjs";
import { availableAt } from "../src/pack.mjs";
import { towerCells } from "../app/view/tower-cells.mjs";

const JPSF = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "jpsf");
const IDS = ["11326", "9636", "11295", "7787"].filter((id) => fs.existsSync(path.join(JPSF, id, "events.jsonl")));
const plain = (x) => JSON.parse(JSON.stringify(x));

for (const id of IDS) {
  describe(`session ${id}: nothing from after T is shown at T`, () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(JPSF, id, "manifest.json"), "utf8"));
    const read = (f) => fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    const events = [...read(path.join(JPSF, id, "events.jsonl")), ...read(path.join(JPSF, id, "derived.jsonl"))];
    const full = new SessionStore(manifest);
    full.ingest(events);
    const s0 = manifest.session.scheduled_start - 300000, s1 = manifest.session.scheduled_end + 1800000;
    let seed = Number(id);
    const r = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const times = Array.from({ length: 10 }, () => Math.round(s0 + r() * (s1 - s0)));

    test("snapshot from events known by T equals the full-session snapshot at T (10 random moments)", () => {
      const sorted = events.map((e) => [availableAt(e), e]).sort((a, b) => a[0] - b[0]);
      for (const T of times) {
        const known = sorted.filter(([a]) => a <= T).map(([, e]) => e);
        const cut = new SessionStore(manifest);
        cut.ingest(known);
        const a = plain(cut.snapshot(T)), b = plain(full.snapshot(T));
        // freshness labels depend on which streams the recording has (declared by the package): compare the rest
        delete a.freshness; delete b.freshness;
        assert.deepEqual(a.session, b.session, `session at ${new Date(T).toISOString()}`);
        assert.deepEqual(a.tower, b.tower, `tower at ${new Date(T).toISOString()}`);
        const ca = a.tower.map((row) => towerCells(row, a.session)), cb = b.tower.map((row) => towerCells(row, b.session));
        assert.deepEqual(ca, cb);
      }
    });
  });
}
