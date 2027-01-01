// JP Pit Wall view layer: where the circuit map puts each car's name tag.
// Pure geometry, no DOM and no data: given where cars are drawn (in screen pixels), choose for each
// tag one of a few places around its car so that no tag covers another tag or another car, and say
// which fixed labels (corner numbers, the pit-lane caption) are covered and should give way.
// It only moves tags; cars are always drawn exactly where the engine puts them.

export const TAG = { w: 31, h: 14 };
/** A car's dot and ring, as a square of this half-size around its position. */
export const DOT_R = 10;
/** Places for a tag, as its top-left corner relative to the car: right, then left, above, below. */
export const SLOTS = [
  [11, -9], [11, -23], [11, 5],
  [-42, -9], [-42, -23], [-42, 5],
  [-15.5, -27], [-15.5, 13],
];
const HARD = 1000; // covering a tag or a car
const SOFT = 1;    // covering a corner number or the pit-lane caption

const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const tagBox = (x, y, s) => [x + s[0], y + s[1], x + s[0] + TAG.w, y + s[1] + TAG.h];
const dotBox = (x, y) => [x - DOT_R, y - DOT_R, x + DOT_R, y + DOT_R];

/**
 * @param {{id, x, y, prev?: number}[]} cars  drawn cars, most important first (selected, then running order);
 *        x, y in screen pixels; prev: the slot used last frame (-1 or undefined: none)
 * @param {{id, box: number[]}[]} statics  fixed labels, box = [x0, y0, x1, y1] in screen pixels
 * @param {{keep?: any, tags?: boolean}} opts  keep: a car whose tag is always shown (the selected car);
 *        tags: false when tags are switched off (only cars then cover fixed labels)
 * @returns {{slot: Map<any, number>, covered: Set<any>}}  slot -1 = tag hidden (no free place)
 */
export function placeTags(cars, statics, { keep = null, tags = true } = {}) {
  const slot = new Map();
  const dots = cars.map((c) => ({ id: c.id, box: dotBox(c.x, c.y) }));
  const placed = [];
  if (tags) {
    for (const c of cars) {
      const order = c.prev >= 0 ? [c.prev, ...SLOTS.keys()].filter((v, i, a) => a.indexOf(v) === i) : [...SLOTS.keys()];
      let best = -1, bestCost = Infinity;
      for (const i of order) {
        const box = tagBox(c.x, c.y, SLOTS[i]);
        let cost = 0;
        for (const p of placed) if (hit(box, p)) cost += HARD;
        for (const d of dots) if (d.id !== c.id && hit(box, d.box)) cost += HARD;
        if (cost < HARD) for (const s of statics) if (hit(box, s.box)) cost += SOFT;
        if (cost < bestCost) { best = i; bestCost = cost; }
        // stability: a tag stays where it was while no car or tag covers it (no flicker in playback)
        if (cost === 0 || (i === c.prev && cost < HARD)) { best = i; bestCost = cost; break; }
      }
      if (bestCost >= HARD && c.id !== keep) { slot.set(c.id, -1); continue; }
      slot.set(c.id, best);
      placed.push(tagBox(c.x, c.y, SLOTS[best]));
    }
  }
  const covered = new Set();
  for (const s of statics) {
    if (placed.some((p) => hit(s.box, p)) || dots.some((d) => hit(s.box, d.box))) covered.add(s.id);
  }
  return { slot, covered };
}
