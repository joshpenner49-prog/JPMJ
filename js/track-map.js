/* ============================================================
   BROADCAST TRACK MAP (circuit-guide-*.html)
   A flat, TV-style map of the lap from F1's own timing trace and corner
   markers (data/trackmap/<id>.json, tools/build_trackmaps.py), turned to
   F1's own map orientation. Shown in the guide's stage (Map / 3D switch)
   and as a picture-in-picture over JP's onboard lap.

   Talks to the 3D guide and the onboard player through window events:
     cg:onboard {f}   onboard video position (fraction of the guide's lap)
     cg:pos     {f}   3D "Ride the lap" position
     cg:selected{k}   a corner picked in the 3D guide (k = index, or null)
     cg:pick    {k}   a corner picked on this map (the 3D guide answers)
   ============================================================ */
(function () {
  const guide = document.querySelector("[data-circuit-guide]");
  if (!guide) return;
  const stage = guide.querySelector(".cg-stage");
  const NS = "http://www.w3.org/2000/svg";
  const src = guide.dataset.circuitGuide;
  Promise.all([fetch(src.replace("/circuit3d/", "/trackmap/")).then((r) => r.json()), fetch(src).then((r) => r.json())])
    .then(([tm, gd]) => init(tm, gd))
    .catch(() => {});

  function init(tm, gd) {
    // F1's orientation (the same transform their timing maps use)
    const r = ((tm.rotation + 90) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const rot = (x, y) => [y * c + x * s, x * c - y * s];
    const P = tm.pts.map(([x, y]) => rot(x, y));
    const cum = [0];
    for (let i = 1; i < tm.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(tm.pts[i][0] - tm.pts[i - 1][0], tm.pts[i][1] - tm.pts[i - 1][1]));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    P.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const span = Math.max(x1 - x0, y1 - y0), u = span / 100;
    const M = innerWidth < 700 ? 1.6 : 1; // phones: bigger numbers and lines, so they can be read and tapped
    const labelOff = Math.max(300, span * 0.045) * M;

    // guide lap fraction -> distance along this trace (exact at the line and every corner)
    const toMap = (f) => {
      const k = tm.knots;
      for (let i = 1; i < k.length; i++) if (f <= k[i][0]) return k[i - 1][1] + ((f - k[i - 1][0]) / Math.max(1e-9, k[i][0] - k[i - 1][0])) * (k[i][1] - k[i - 1][1]);
      return 1;
    };
    const pointAt = (m) => {
      const d = Math.min(tm.len, Math.max(0, m)) % tm.len;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid - 1; }
      const a = P[lo], b = P[(lo + 1) % P.length], seg = (lo + 1 < cum.length ? cum[lo + 1] : tm.len) - cum[lo];
      const t = seg > 0 ? (d - cum[lo]) / seg : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    const labelK = new Map(gd.corners.map((q, k) => [q.label || String(q.n), k]));

    function make(compact) {
      const el = (n, a = {}, parent) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (parent) parent.appendChild(e); return e; };
      const pad = compact ? 6 * u : labelOff + 5 * u;
      const svg = el("svg", { viewBox: `${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`, class: "tm" + (compact ? " tm--pip" : ""), role: "img",
        "aria-label": `Map of ${gd.name}, with the ${gd.corners.length} corners numbered` });
      const d = "M" + P.map((p) => p[0].toFixed(0) + " " + p[1].toFixed(0)).join("L") + "Z";
      const w = compact ? 2.2 : M;
      el("path", { d, class: "tm-casing", "stroke-width": (2.8 * u * w).toFixed(0) }, svg);
      el("path", { d, class: "tm-track", "stroke-width": (1.25 * u * w).toFixed(0) }, svg);
      const done = el("path", { d, class: "tm-done", "stroke-width": (1.25 * u * w).toFixed(0), pathLength: "1000", "stroke-dasharray": "0 1000" }, svg);
      // start / finish: a bar across the track, and an arrow for the direction of the lap
      const a0 = P[0], a1 = P[3], dx = a1[0] - a0[0], dy = a1[1] - a0[1], dl = Math.hypot(dx, dy) || 1, nx = -dy / dl, ny = dx / dl, half = 2.4 * u * w;
      el("line", { x1: a0[0] + nx * half, y1: a0[1] + ny * half, x2: a0[0] - nx * half, y2: a0[1] - ny * half, class: "tm-sf", "stroke-width": (0.9 * u * w).toFixed(0) }, svg);
      if (!compact) {
        const q = pointAt(tm.len * 0.025), q2 = pointAt(tm.len * 0.03), ex = q2[0] - q[0], ey = q2[1] - q[1], el2 = Math.hypot(ex, ey) || 1, fx = ex / el2, fy = ey / el2, o = 3.6 * u;
        const bx = q[0] - fy * o, by = q[1] + fx * o, hs = 1.3 * u;
        el("path", { d: `M${bx + fx * hs} ${by + fy * hs}L${bx - fx * hs - fy * hs} ${by - fy * hs + fx * hs}L${bx - fx * hs + fy * hs} ${by - fy * hs - fx * hs}Z`, class: "tm-dir" }, svg);
      }
      // corner numbers, placed off the track along F1's own label angle
      const tags = new Map();
      const rr = (compact ? 3.4 : 2.3 * M) * u;
      const spots = tm.corners.map((cn) => {
        const ar = (cn.a * Math.PI) / 180;
        return rot(cn.x + labelOff * Math.cos(ar), cn.y + labelOff * Math.sin(ar));
      });
      // nudge numbers that would overlap apart (tight chicanes, parallel sections)
      for (let it = 0; it < 30; it++) for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
        const dx = spots[j][0] - spots[i][0], dy = spots[j][1] - spots[i][1], dd = Math.hypot(dx, dy) || 1, need = rr * 2.35;
        if (dd < need) { const push = (need - dd) / 2, ux = dx / dd, uy = dy / dd; spots[i][0] -= ux * push; spots[i][1] -= uy * push; spots[j][0] += ux * push; spots[j][1] += uy * push; }
      }
      tm.corners.forEach((cn, ci) => {
        const k = labelK.get(cn.t); if (k === undefined) return;
        const [lx, ly] = spots[ci];
        const g = el("g", { class: "tm-c", transform: `translate(${lx.toFixed(0)} ${ly.toFixed(0)})` }, svg);
        el("circle", { r: (cn.t.length > 2 ? rr * 1.25 : rr).toFixed(0), "stroke-width": (0.32 * u * (compact ? 1 : M)).toFixed(0) }, g);
        const tx = el("text", { "text-anchor": "middle", "dominant-baseline": "central", "font-size": (rr * 1.05).toFixed(0) }, g); tx.textContent = cn.t;
        if (!compact) {
          g.setAttribute("tabindex", "0"); g.setAttribute("role", "button"); g.setAttribute("aria-label", `Turn ${cn.t}`);
          const pick = () => window.dispatchEvent(new CustomEvent("cg:pick", { detail: { k } }));
          g.addEventListener("click", pick);
          g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
        }
        tags.set(k, g);
      });
      const car = el("g", { class: "tm-car", visibility: "hidden" }, svg);
      el("circle", { r: (2.6 * u * w).toFixed(0), class: "tm-car-glow" }, car);
      el("circle", { r: (1.25 * u * w).toFixed(0), class: "tm-car-dot", "stroke-width": (0.45 * u * w).toFixed(0) }, car);
      let onK = null;
      return {
        svg,
        setFrac(f) {
          if (f == null) { car.setAttribute("visibility", "hidden"); done.setAttribute("stroke-dasharray", "0 1000"); return; }
          const m = toMap(f), [px, py] = pointAt(m * tm.len);
          car.setAttribute("transform", `translate(${px.toFixed(0)} ${py.toFixed(0)})`); car.setAttribute("visibility", "visible");
          done.setAttribute("stroke-dasharray", `${(m * 1000).toFixed(1)} 1000`);
          // the corner the car is at or heading into
          let next = null; gd.corners.forEach((q, k) => { if (next === null && q.at_m / gd.outline_length_m >= f - 0.004) next = k; });
          this.setCorner(next === null ? 0 : next);
        },
        setCorner(k) {
          if (k === onK) return;
          if (onK !== null && tags.get(onK)) tags.get(onK).classList.remove("is-on");
          onK = k; if (k !== null && tags.get(k)) tags.get(k).classList.add("is-on");
        },
      };
    }

    // ---------- the guide's stage: Map (default) or 3D ----------
    const box = document.createElement("div");
    box.className = "cg-map";
    const big = make(false); box.appendChild(big.svg);
    stage.appendChild(box);
    const actions = guide.querySelector(".cg-actions");
    const sw = document.createElement("div");
    sw.className = "cg-view"; sw.setAttribute("role", "group"); sw.setAttribute("aria-label", "View");
    sw.innerHTML = '<button type="button" class="btn" data-view="map" aria-pressed="true">Map</button><button type="button" class="btn" data-view="3d" aria-pressed="false">3D</button>';
    actions.prepend(sw);
    const setView = (v) => {
      stage.dataset.view = v;
      sw.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
      try { localStorage.setItem("cg-view", v); } catch (e) {}
    };
    let saved = "map"; try { saved = localStorage.getItem("cg-view") || "map"; } catch (e) {}
    setView(saved === "3d" ? "3d" : "map");
    sw.addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); });
    // the ride is a 3D camera: riding switches to the 3D view
    const ride = guide.querySelector('[data-cg="ride"]');
    if (ride) ride.addEventListener("click", () => { if (stage.dataset.view === "map") setView("3d"); }, true);

    window.addEventListener("cg:pos", (e) => big.setFrac(e.detail.f));
    window.addEventListener("cg:selected", (e) => { if (e.detail.k === null) big.setFrac(null); big.setCorner(e.detail.k); });

    // ---------- picture-in-picture over the onboard lap ----------
    const ob = guide.querySelector(".cg-ob-stage");
    let pip = null;
    if (ob) {
      const pbox = document.createElement("div");
      pbox.className = "cg-ob-map"; pip = make(true); pbox.appendChild(pip.svg); ob.appendChild(pbox);
      const bar = guide.querySelector(".cg-ob-bar");
      const lab = document.createElement("label");
      lab.className = "cg-ob-toggle"; lab.innerHTML = '<input type="checkbox" class="cg-ob-maptoggle" checked> Track map';
      bar.insertBefore(lab, bar.children[1] || null);
      lab.querySelector("input").addEventListener("change", (e) => { pbox.hidden = !e.target.checked; });
    }
    window.addEventListener("cg:onboard", (e) => { big.setFrac(e.detail.f); if (pip) pip.setFrac(e.detail.f); });
  }
})();
