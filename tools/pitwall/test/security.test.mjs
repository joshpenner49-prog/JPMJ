// 1F security: provider text and manifest fields are untrusted. Nothing from a package may become
// markup, a script, a style or an attribute break. Fixtures are synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { esc, safeColour } from "../app/view/states.mjs";
import { validateManifest } from "../src/jpsf.mjs";
import { driverModel } from "../app/view/driver-model.mjs";
import { rcModel } from "../app/view/rc-model.mjs";
import { sessionModel } from "../app/view/session-model.mjs";
import { renderDriver, renderRc, renderSession } from "../app/view/panels.mjs";

const EVIL = `<img src=x onerror=alert(1)>"'><script>alert(2)</script>`;
const EVIL_COLOUR = `red;background:url(https://example.invalid/x)"><script>alert(3)</script>`;
const T = 1783264200000;

/** Tokenise the markup the way a browser would (attribute values are double-quoted, and an escaped
 *  value cannot contain a raw quote) and allow only the tags and attributes the renderer writes. */
const TAGS = new Set(["div", "span", "small", "b", "i", "p", "ul", "ol", "li", "dl", "dt", "dd", "section", "h3", "header", "button", "table", "thead", "tbody", "tr", "th", "td"]);
const ATTRS = /^(class|style|title|type|role|aria-[a-z]+|data-[a-z-]+)$/;
function assertInert(html) {
  let rest = html.replace(/<\/([a-z0-9]+)>/g, (m, t) => { assert.ok(TAGS.has(t), `closing tag ${t}`); return ""; });
  rest = rest.replace(/<([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>/g, (m, tag, attrs) => {
    assert.ok(TAGS.has(tag), `tag ${tag}`);
    for (const [, name, val] of attrs.matchAll(/\s+([a-z-]+)(?:="([^"]*)")?/g)) {
      assert.match(name, ATTRS, `attribute ${name} on ${tag}`);
      if (name === "style") assert.match(val, /^(background|--team):#[0-9A-Fa-f]{6}$/, `style ${val}`);
    }
    return "";
  });
  assert.ok(!rest.includes("<") && !rest.includes(">"), `raw markup left: ${rest.slice(rest.search(/[<>]/), rest.search(/[<>]/) + 60)}`);
}

test("esc and safeColour", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(esc(null), "");
  assert.equal(safeColour("#ED1131"), "#ED1131");
  for (const bad of [EVIL_COLOUR, "red", "#fff", "#12345G", "", null, undefined, 7, "#123456;x"]) assert.equal(safeColour(bad), "#888888", String(bad));
});

test("manifest validation rejects hostile or malformed driver fields", () => {
  const base = () => ({ jpsf: "1.0", session: { id: "x", type: "RACE", format: "laps", timezone: "UTC" }, drivers: [{ number: 7, code: "AAA", colour: "#112233", first_name: "A", last_name: "B", team: "T" }], provenance: { mode: "historical", provider: "test" } });
  const probs = (d) => { const m = base(); Object.assign(m.drivers[0], d); return validateManifest(m).filter((p) => p.startsWith("driver 7")); };
  assert.deepEqual(probs({}), []);
  assert.deepEqual(probs({ colour: null }), []);
  assert.equal(probs({ code: EVIL }).length, 1);
  assert.equal(probs({ code: "aaa" }).length, 1);
  assert.equal(probs({ colour: EVIL_COLOUR }).length, 1);
  assert.equal(probs({ team: "x".repeat(81) }).length, 1);
  assert.equal(probs({ last_name: { toString: () => EVIL } }).length, 1);
});

test("race-control text, ids and scope are rendered as text, never markup", () => {
  const drivers = [{ driver: 7, code: "AAA", colour: EVIL_COLOUR }];
  const list = [{ id: `"><script>x</script>`, t: T, lap: 3, category: "other", provider_category: EVIL, flag: null, scope: EVIL, message: EVIL, cars: [{ driver: 7, source: "message" }] }];
  const html = renderRc(rcModel(list, drivers, "all", null), "all", "AAA", true);
  assertInert(html);
  assert.match(html, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/, "message shown verbatim as text");
  assert.match(html, /background:#888888/, "bad colour replaced");
});

test("driver panel and session panel escape every provider string", () => {
  const SESSION = { format: "laps", type: "RACE", lap: { current: 3, total: 10 }, status: "started", segments: [], clock: {} };
  const row = { driver: 7, code: EVIL, name: EVIL, team: EVIL, colour: EVIL_COLOUR, position: 1, position_source: "order", status: "running", gap_to_leader: null, interval: null, lap: { current: 3, completed: 2 }, last_lap: null, best_lap: null, sectors: [], tyre: { stint: 1, compound: EVIL, age_laps: 2, laps_on_set: 2, derived: true }, stints: [{ stint: 1, compound: EVIL, lap_start: 1, lap_end: null, age_at_start: 0 }], pits: { completed: 0, in_pit: false, history: [] }, position_xy: null, result: null, classification: null };
  const snap = { session: SESSION, tower: [row], bests: { complete: false }, race_control: [{ id: "1", t: T, lap: 2, category: "other", message: EVIL, cars: [{ driver: 7, source: "provider" }] }], freshness: {}, weather: null };
  const d = renderDriver(driverModel(row, snap, T, { tyres: { available: true } }), [{ driver: 7, code: EVIL, colour: EVIL_COLOUR }]);
  assertInert(d);
  assertInert(renderDriver(null, [{ driver: 7, code: EVIL, colour: EVIL_COLOUR }]));
  const man = { session: { event: EVIL, circuit_name: EVIL, country: EVIL, type: "RACE", format: "laps", scheduled_start: T, scheduled_end: T, segments: null }, provenance: { provider: EVIL, mode: "historical", retrieved: EVIL, source_ref: { session_key: EVIL }, terms: EVIL }, streams: { locations: { available: false, note: EVIL } }, notes: [EVIL] };
  assertInert(renderSession(sessionModel(snap, man, T, { positions: "ready" })));
});

test("a package index naming a file outside the package is refused before anything is fetched", async () => {
  const { ReplaySource } = await import("../src/replay.mjs");
  const fetched = [];
  const ix = (file) => ({ manifest: { drivers: [] }, span: { from: 0, to: 1 }, core: { chunks: [{ file, from: 0, to: 1 }] }, keyframes: [], positions: { chunks: [] } });
  for (const bad of ["../../secret.json", "/etc/passwd.json", "https://example.invalid/x.json", "a/../../b.json", "x.js", "%2e%2e/x.json", "core/.json", "core//x.json", "core/x..json", "./x.json", "core/x.json?y=1"]) {
    assert.throws(() => new ReplaySource(ix(bad), async (rel) => { fetched.push(rel); return {}; }), /unsafe file name/, bad);
  }
  assert.deepEqual(fetched, []);
  for (const good of ["core/000.json", "core/0000.6dfefe238d.json", "geometry.json"]) assert.doesNotThrow(() => new ReplaySource(ix(good), async () => ({})), good);
});
