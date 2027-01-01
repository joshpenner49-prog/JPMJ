// Map label placement (app/view/labels.mjs): pure geometry, invented positions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeTags, SLOTS, TAG, DOT_R } from "../app/view/labels.mjs";

const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const tagBox = (c, i) => [c.x + SLOTS[i][0], c.y + SLOTS[i][1], c.x + SLOTS[i][0] + TAG.w, c.y + SLOTS[i][1] + TAG.h];
const dotBox = (c) => [c.x - DOT_R, c.y - DOT_R, c.x + DOT_R, c.y + DOT_R];

function assertNoOverlap(cars, slot) {
  const shown = cars.filter((c) => slot.get(c.id) >= 0);
  for (const a of shown) {
    for (const b of shown) if (a !== b) assert.ok(!hit(tagBox(a, slot.get(a.id)), tagBox(b, slot.get(b.id))), `tags ${a.id} and ${b.id} overlap`);
    for (const b of cars) if (a !== b) assert.ok(!hit(tagBox(a, slot.get(a.id)), dotBox(b)), `tag ${a.id} covers car ${b.id}`);
  }
}

test("a lone car keeps its tag in the first place (right of the car)", () => {
  const { slot } = placeTags([{ id: 1, x: 100, y: 100 }], []);
  assert.equal(slot.get(1), 0);
});

test("two cars side by side: the second tag moves instead of covering", () => {
  const cars = [{ id: 1, x: 100, y: 100 }, { id: 2, x: 130, y: 100 }];
  const { slot } = placeTags(cars, []);
  assert.equal(slot.get(1) >= 0 && slot.get(2) >= 0, true);
  assertNoOverlap(cars, slot);
});

test("a tight pack: no shown tag covers another tag or car; tags with no room are hidden", () => {
  const cars = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, x: 200 + (i % 4) * 6, y: 200 + Math.floor(i / 4) * 6 }));
  const { slot } = placeTags(cars, []);
  assertNoOverlap(cars, slot);
  assert.ok([...slot.values()].some((v) => v === -1), "some tags hidden");
});

test("the selected car (keep) always shows its tag, even in a pack", () => {
  const cars = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, x: 200 + (i % 4) * 6, y: 200 + Math.floor(i / 4) * 6 }));
  const sel = cars.splice(13, 1)[0];
  const { slot } = placeTags([sel, ...cars], [], { keep: sel.id });
  assert.ok(slot.get(sel.id) >= 0);
});

test("earlier cars win: order is priority", () => {
  const cars = [{ id: "first", x: 100, y: 100 }, { id: "second", x: 100, y: 100.5 }];
  const { slot } = placeTags(cars, []);
  assert.ok(slot.get("first") >= 0);
});

test("stability: a tag keeps last frame's place while nothing covers it", () => {
  const cars = [{ id: 1, x: 100, y: 100, prev: 3 }];
  assert.equal(placeTags(cars, []).slot.get(1), 3);
});

test("stability gives way: last frame's place is left when a car moves under it", () => {
  const cars = [{ id: 1, x: 100, y: 100 }, { id: 2, x: 100 - 30, y: 100, prev: 0 }]; // car 2's right-hand tag would cover car 1
  const { slot } = placeTags(cars, []);
  assert.notEqual(slot.get(2), 0);
  assertNoOverlap(cars, slot);
});

test("fixed labels: a tag avoids a corner number when it can, and covered labels are reported", () => {
  const corner = { id: "c1", box: [110, 88, 150, 106] }; // over slot 0 of the car below
  const { slot, covered } = placeTags([{ id: 1, x: 100, y: 100 }], [corner]);
  assert.notEqual(slot.get(1), 0);
  assert.equal(covered.has("c1"), false);
  const { covered: c2 } = placeTags([{ id: 1, x: 130, y: 97 }], [corner]); // the car itself sits on the label
  assert.equal(c2.has("c1"), true);
});

test("tags switched off: no slots, but cars still make labels give way", () => {
  const { slot, covered } = placeTags([{ id: 1, x: 130, y: 97 }], [{ id: "c1", box: [110, 88, 150, 106] }], { tags: false });
  assert.equal(slot.size, 0);
  assert.equal(covered.has("c1"), true);
});

test("cost: 22 cars in a pack with 20 corner labels places in well under a millisecond", () => {
  const cars = Array.from({ length: 22 }, (_, i) => ({ id: i, x: 300 + (i % 5) * 9, y: 300 + Math.floor(i / 5) * 9, prev: i % 8 }));
  const statics = Array.from({ length: 20 }, (_, i) => ({ id: "c" + i, box: [280 + i * 4, 290, 300 + i * 4, 304] }));
  const N = 2000, t0 = performance.now();
  for (let k = 0; k < N; k++) placeTags(cars, statics, { keep: 3 });
  const ms = (performance.now() - t0) / N;
  assert.ok(ms < 0.5, `${ms.toFixed(3)} ms per placement`);
});
