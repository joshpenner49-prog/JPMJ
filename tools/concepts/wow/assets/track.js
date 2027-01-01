// Shared helpers for the concept pages: a circuit outline (metres, 10 m steps, from the site's
// own 3D data) drawn as SVG, and where the car is on it at a given video time. The position is
// estimated by spacing the car evenly between JP's corner turn-ins, so it is close, not exact.
window.Track = {
  async load(name) { return (await fetch(`assets/${name}.json`)).json(); },
  // fit the outline into a w x h box (y flipped: north up), returns projected points
  fit(t, w, h, pad = 0.08, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = t.pts.map(([x, y]) => [x * c - y * s, x * s + y * c]);
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((w * (1 - 2 * pad)) / (x1 - x0), (h * (1 - 2 * pad)) / (y1 - y0));
    const ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
    return P.map(([x, y]) => [ox + (x - x0) * k, h - (oy + (y - y0) * k)]);
  },
  path(P, close = true) { return "M" + P.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L") + (close ? "Z" : ""); },
  // metres along the lap at edited-video time v
  distAt(t, v) {
    const knots = [[t.line[0], 0]];
    t.corners.forEach((c) => { const tt = t.times[c.n]; if (tt != null) knots.push([tt, c.at]); });
    knots.push([t.line[1], t.len]);
    if (v <= knots[0][0]) return 0;
    for (let i = 1; i < knots.length; i++) {
      const [ta, da] = knots[i - 1], [tb, db] = knots[i];
      if (v <= tb) return da + ((v - ta) / (tb - ta)) * (db - da);
    }
    return t.len;
  },
  // point (interpolated) at metres d, in projected coordinates P
  at(P, t, d) {
    const n = P.length, f = ((d / t.len) * n) % n, i = Math.floor(f), j = (i + 1) % n, u = f - i;
    return [P[i][0] + (P[j][0] - P[i][0]) * u, P[i][1] + (P[j][1] - P[i][1]) * u];
  },
  // the corner the car is in (last turn-in passed, within 3.5 s), or null
  cornerAt(t, v) {
    let best = null;
    t.corners.forEach((c) => { const tt = t.times[c.n]; if (tt != null && tt <= v && v - tt < 3.5) best = c; });
    return best;
  },
};
