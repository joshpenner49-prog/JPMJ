// JP Pit Wall view layer: the circuit map.
// Draws the circuit trace (data/trackmap, F1's own timing frame and map orientation, the same
// transform as the site's circuit guides), the learnt pit lane (derived, from the session package)
// and each car at exactly the position the replay store gives for the moment shown. No tweening,
// no interpolation, no prediction: a car moves only when the store has a newer recorded sample.
import { carView, safeColour } from "./states.mjs";
import { placeTags, SLOTS } from "./labels.mjs";

const NS = "http://www.w3.org/2000/svg";
const el = (n, a = {}, parent) => {
  const e = document.createElementNS(NS, n);
  for (const k in a) e.setAttribute(k, a[k]);
  if (parent) parent.appendChild(e);
  return e;
};

/** F1's map orientation for a trace (as js/track-map.js on the site). */
export function projection(trackmap) {
  const r = ((trackmap.rotation + 90) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return (x, y) => [y * c + x * s, x * c - y * s];
}

/** Label collision pass, at most this often during playback (ms). */
const PLACE_MS = 100;

export class CircuitMap {
  /**
   * @param {HTMLElement} host
   * @param {{trackmap, pitLane, onSelect?, onHover?}} opts  pitLane: list of polylines (dm), or null
   */
  constructor(host, { trackmap, pitLane, onSelect, onHover }) {
    this.host = host;
    this.rot = projection(trackmap);
    this.onSelect = onSelect || (() => {});
    this.onHover = onHover || (() => {});
    this.cars = new Map();
    this.selected = null;
    this.labels = true;
    this.lastViews = new Map();

    const P = trackmap.pts.map(([x, y]) => this.rot(x, y));
    this.bounds = bbox(P);
    const pits = (pitLane || []).map((line) => line.map(([x, y]) => this.rot(x, y)));
    this.pitBounds = pits.length ? bbox(pits.flat()) : null;

    const svg = (this.svg = el("svg", { role: "img", "aria-label": "Circuit map with car positions", preserveAspectRatio: "xMidYMid meet" }));
    host.appendChild(svg);
    this.gTrack = el("g", {}, svg);
    const d = "M" + P.map((p) => p[0].toFixed(0) + " " + p[1].toFixed(0)).join("L") + "Z";
    el("path", { d, class: "trk-casing", "stroke-width": 15, "vector-effect": "non-scaling-stroke" }, this.gTrack);
    for (const line of pits) {
      const pd = "M" + line.map((p) => p[0].toFixed(0) + " " + p[1].toFixed(0)).join("L");
      el("path", { d: pd, class: "trk-pit-casing", "stroke-width": 9, "vector-effect": "non-scaling-stroke" }, this.gTrack);
    }
    el("path", { d, class: "trk-track", "stroke-width": 5, "vector-effect": "non-scaling-stroke" }, this.gTrack);
    for (const line of pits) {
      const pd = "M" + line.map((p) => p[0].toFixed(0) + " " + p[1].toFixed(0)).join("L");
      el("path", { d: pd, class: "trk-pit", "stroke-width": 3, "vector-effect": "non-scaling-stroke" }, this.gTrack);
    }
    // start / finish: a bar across the track
    const a0 = P[0], a1 = P[3], dx = a1[0] - a0[0], dy = a1[1] - a0[1], dl = Math.hypot(dx, dy) || 1;
    this.sf = { x: a0[0], y: a0[1], nx: -dy / dl, ny: dx / dl };
    this.sfLine = el("line", { class: "trk-sf", "stroke-width": 4, "vector-effect": "non-scaling-stroke" }, this.gTrack);
    // corner numbers (official numbering, from the trace's corner markers) and a pit-lane label
    this.gLabels = el("g", { class: "trk-corner" }, svg);
    this.corners = trackmap.corners.map((cn) => {
      const ar = (cn.a * Math.PI) / 180, off = 380;
      const [x, y] = this.rot(cn.x + off * Math.cos(ar), cn.y + off * Math.sin(ar));
      const g = el("g", {}, this.gLabels);
      const t = el("text", { x: 0, y: 0, "font-size": 10 }, g);
      t.textContent = cn.t;
      // the label's box in screen pixels around its centre (monospace, 10 px: about 6.1 px a character)
      return { id: "c" + cn.t, g, x, y, hw: 3.2 * String(cn.t).length + 2, hh: 7, covered: false };
    });
    if (pits.length) {
      const longest = pits.reduce((a, b) => (b.length > a.length ? b : a));
      const mid = longest[Math.floor(longest.length / 2)];
      const g = el("g", {}, this.gLabels);
      const t = el("text", { class: "trk-pitlabel", x: 0, y: 0, "font-size": 9 }, g);
      t.textContent = "PIT LANE";
      this.pitLabel = { id: "pit", g, x: mid[0], y: mid[1], hw: 30, hh: 6.5, covered: false };
    }
    this.gCars = el("g", {}, svg);

    this.fit("circuit");
    this._interact();
    this._ro = new ResizeObserver(() => this._applyView());
    this._ro.observe(host);
  }

  /** Frame the whole circuit, or the pit lane. */
  fit(which) {
    const b = which === "pit" && this.pitBounds ? this.pitBounds : this.bounds;
    const pad = Math.max(b.w, b.h) * (which === "pit" ? 0.18 : 0.06);
    this.view = { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad };
    this.mode = which;
    this._applyView();
  }

  setLabels(on) { this.labels = on; this.svg.classList.toggle("no-tags", !on); this._restyleAll(); this._placeLabels(); }

  select(driver) {
    this.selected = driver;
    for (const [d, c] of this.cars) {
      c.g.classList.toggle("is-sel", d === driver);
      c.g.classList.toggle("is-dim", driver !== null && d !== driver);
    }
    const c = driver !== null ? this.cars.get(driver) : null;
    if (c) this.gCars.appendChild(c.g); // on top
    this._placeLabels();
  }

  /**
   * Label collisions: give each car's name tag a free place around its car (the selected car first,
   * then running order), hide a tag that has no free place (never the selected car's), and fade the
   * corner numbers and pit-lane caption that a car or tag covers. Cars themselves never move.
   * Works in screen pixels (map units / u), where a tag is always 31 x 14.
   */
  /**
   * During playback the collision pass runs at most every PLACE_MS (cars still move every frame, their
   * tags with them); a trailing pass always follows, so a paused or seeked view is settled. Placing on
   * every frame cost the throttled phone profile about 5 fps in restyle and repaint, for no visible gain.
   */
  _schedulePlace() {
    const now = performance.now(), wait = PLACE_MS - (now - (this._placedAt || 0));
    if (wait <= 0) { clearTimeout(this._placeTimer); this._placeTimer = null; this._placeLabels(); return; }
    if (!this._placeTimer) this._placeTimer = setTimeout(() => { this._placeTimer = null; this._placeLabels(); }, wait);
  }

  _placeLabels() {
    if (!this.order || !this.u) return;
    this._placedAt = performance.now();
    const u = this.u, cars = [];
    const push = (d) => { const c = this.cars.get(d); if (c && c.shown) cars.push({ id: d, x: c.x / u, y: c.y / u, prev: c.slot }); };
    if (this.selected !== null) push(this.selected);
    for (const d of this.order) if (d !== this.selected) push(d);
    const statics = [...this.corners, ...(this.pitLabel ? [this.pitLabel] : [])].map((o) => {
      const x = o.x / u, y = o.y / u;
      return { id: o.id, box: [x - o.hw, y - o.hh, x + o.hw, y + o.hh] };
    });
    const { slot, covered } = placeTags(cars, statics, { keep: this.selected, tags: this.labels });
    this.placement = { slot, covered };
    for (const [d, i] of slot) {
      const c = this.cars.get(d);
      if (c.slot === i) continue;
      c.slot = i;
      if (i < 0) c.tag.style.display = "none";
      else { c.tag.style.display = ""; c.tag.setAttribute("transform", `translate(${SLOTS[i][0]} ${SLOTS[i][1]})`); }
    }
    for (const o of [...this.corners, ...(this.pitLabel ? [this.pitLabel] : [])]) {
      const on = covered.has(o.id);
      if (on !== o.covered) { o.covered = on; o.g.classList.toggle("is-covered", on); }
    }
  }

  /**
   * Draw the cars for the moment T. `rows` are the snapshot's tower rows. Returns the views used
   * (driver -> carView), so callers and tests can see exactly what was drawn.
   */
  render(rows, T) {
    const seen = new Set();
    this.lastViews = new Map();
    for (const row of rows) {
      const v = carView(row, T);
      this.lastViews.set(row.driver, v);
      seen.add(row.driver);
      let c = this.cars.get(row.driver);
      if (!c) c = this._makeCar(row);
      if (!v.draw) { if (c.shown) { c.g.style.display = "none"; c.shown = false; } continue; }
      if (!c.shown) { c.g.style.display = ""; c.shown = true; }
      const [x, y] = this.rot(v.x, v.y);
      c.x = x; c.y = y;
      c.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${this.u.toFixed(3)})`);
      if (c.kind !== v.kind || c.delayed !== v.delayed) {
        c.kind = v.kind; c.delayed = v.delayed;
        c.g.dataset.kind = v.kind;
        c.g.dataset.delayed = v.delayed ? "1" : "0";
        this._ring(c, v.kind);
      }
    }
    for (const [d, c] of this.cars) if (!seen.has(d) && c.shown) { c.g.style.display = "none"; c.shown = false; }
    this.order = rows.map((r) => r.driver);
    this._schedulePlace();
    return this.lastViews;
  }

  /** Screen position of a drawn car, for tooltips and tests. */
  screenOf(driver) {
    const c = this.cars.get(driver);
    if (!c || !c.shown) return null;
    const r = this.svg.getBoundingClientRect();
    const s = Math.min(r.width / this.view.w, r.height / this.view.h);
    const ox = r.left + (r.width - this.view.w * s) / 2, oy = r.top + (r.height - this.view.h * s) / 2;
    return { x: ox + (c.x - this.view.x) * s, y: oy + (c.y - this.view.y) * s };
  }

  /* ---------------- internals ---------------- */

  _makeCar(row) {
    const g = el("g", { class: "car", "data-driver": row.driver, tabindex: "0", role: "button", "aria-label": `${row.code} ${row.name || ""}`.trim() }, this.gCars);
    const sel = el("circle", { class: "sel", r: 12, "stroke-width": 1.5 }, g);
    const ring = el("circle", { class: "ring", r: 9, "stroke-width": 2 }, g);
    const dot = el("circle", { class: "dot", r: 6, fill: safeColour(row.colour), "stroke-width": 1.5 }, g);
    const tag = el("g", { class: "tag", transform: "translate(11 -9)" }, g);
    el("rect", { x: 0, y: 0, width: 31, height: 14, rx: 1.5 }, tag);
    el("rect", { x: 0, y: 0, width: 2.5, height: 14, fill: safeColour(row.colour) }, tag);
    const t = el("text", { x: 5.5, y: 7.5, "font-size": 10 }, tag);
    t.textContent = row.code || String(row.driver);
    const c = { g, ring, dot, sel, tag, shown: true, kind: null, delayed: null, x: 0, y: 0, slot: 0 };
    g.addEventListener("click", (e) => { e.stopPropagation(); this.onSelect(row.driver); });
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.onSelect(row.driver); } });
    g.addEventListener("pointerenter", () => this.onHover(row.driver));
    g.addEventListener("pointerleave", () => this.onHover(null));
    this.cars.set(row.driver, c);
    if (this.selected !== null) g.classList.toggle("is-dim", row.driver !== this.selected);
    return c;
  }

  /** The ring says what the car is doing: none on track, a circle moving in the pit lane, a square when stationary. */
  _ring(c, kind) {
    const square = kind === "pit_stop" || kind === "stopped_in_pit_lane" || kind === "stopped_on_track" || kind === "stopped_off_track";
    const want = square ? "rect" : "circle";
    if (c.ring.tagName !== want) {
      const n = square ? el("rect", { class: "ring", x: -9, y: -9, width: 18, height: 18, rx: 1.5, "stroke-width": 2 }) : el("circle", { class: "ring", r: 9, "stroke-width": 2 });
      c.g.replaceChild(n, c.ring);
      c.ring = n;
    }
    c.ring.style.display = kind === "on_track" ? "none" : "";
  }

  _restyleAll() {
    for (const c of this.cars.values()) if (c.shown) c.g.setAttribute("transform", `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) scale(${this.u.toFixed(3)})`);
  }

  _applyView() {
    const v = this.view;
    this.svg.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
    const r = this.host.getBoundingClientRect();
    // map units per screen pixel: cars, labels and the start line keep their size on screen
    this.u = r.width && r.height ? Math.max(v.w / r.width, v.h / r.height) : v.w / 800;
    // phones: smaller marks, so twenty cars stay readable on a small map
    const small = r.width < 520;
    this.svg.classList.toggle("is-small", small);
    if (small) this.u *= 0.72;
    const half = 11 * this.u;
    this.sfLine.setAttribute("x1", this.sf.x + this.sf.nx * half); this.sfLine.setAttribute("y1", this.sf.y + this.sf.ny * half);
    this.sfLine.setAttribute("x2", this.sf.x - this.sf.nx * half); this.sfLine.setAttribute("y2", this.sf.y - this.sf.ny * half);
    const lab = (o) => o.g.setAttribute("transform", `translate(${o.x.toFixed(0)} ${o.y.toFixed(0)}) scale(${this.u.toFixed(3)})`);
    this.corners.forEach(lab);
    if (this.pitLabel) lab(this.pitLabel);
    this._restyleAll();
    this._placeLabels();
  }

  _interact() {
    const svg = this.svg;
    const toMap = (cx, cy) => {
      const r = svg.getBoundingClientRect();
      const s = Math.min(r.width / this.view.w, r.height / this.view.h);
      const ox = r.left + (r.width - this.view.w * s) / 2, oy = r.top + (r.height - this.view.h * s) / 2;
      return [this.view.x + (cx - ox) / s, this.view.y + (cy - oy) / s, s];
    };
    const zoomAt = (cx, cy, f) => {
      const [mx, my] = toMap(cx, cy);
      const maxW = Math.max(this.bounds.w, this.bounds.h) * 1.6, minW = 600; // 60 m across at most zoom
      const nw = Math.min(maxW, Math.max(minW, this.view.w * f));
      const k = nw / this.view.w;
      this.view = { x: mx - (mx - this.view.x) * k, y: my - (my - this.view.y) * k, w: this.view.w * k, h: this.view.h * k };
      this.mode = "free";
      this._applyView();
    };
    svg.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0015)); }, { passive: false });
    const pts = new Map();
    let last = null, moved = 0;
    svg.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      moved = 0;
      if (pts.size === 1) last = [e.clientX, e.clientY];
    });
    svg.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const other = [...pts.entries()].find(([k]) => k !== e.pointerId)[1];
        const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d0 > 0 && d1 > 0) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d0 / d1);
        moved += 10;
        return;
      }
      if (!last) return;
      const [, , s] = toMap(0, 0);
      const ddx = e.clientX - last[0], ddy = e.clientY - last[1];
      moved += Math.abs(ddx) + Math.abs(ddy);
      if (moved > 4) {
        if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);
        this.view = { ...this.view, x: this.view.x - ddx / s, y: this.view.y - ddy / s };
        this.mode = "free";
        this._applyView();
      }
      last = [e.clientX, e.clientY];
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size === 0) last = null; };
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
    svg.addEventListener("click", () => { if (moved <= 4) this.onSelect(null); });
  }
}

function bbox(P) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of P) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
