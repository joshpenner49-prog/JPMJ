/* ============================================================
   3D CIRCUIT GUIDE
   One engine for every circuit: the page names a data file built by
   tools/build_circuit3d.py (real outline from f1-circuits, smoothed
   Copernicus elevation, water mask, official corner numbering).

   The track is a smooth spline through the real outline, resampled
   every 2 m. The ground is a terrain mesh built from the track's own
   elevation, so the circuit sits in its landscape (with the sea, lakes
   and rivers from the water mask). "Ride the lap" puts the camera at a
   driver's eye height with the Halo in view.

   Real: the line of the track, its length, corner numbering, heights
   and water. Drawn for feel, not surveyed: the 14 m width, kerbs,
   verges, street-circuit walls and the pace of the ride.

   Drag to orbit, scroll or pinch to zoom, tap a corner to fly to it.
   Without WebGL the page keeps its 2D outline (drawn from the same data).
   three.js is vendored in js/vendor (MIT, licenses/three-LICENSE).
   ============================================================ */
import * as THREE from "./vendor/three.module.min.js";

const root = document.querySelector("[data-circuit-guide]");
const SRC = root && root.dataset.circuitGuide;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const HALF = 7;        // half the drawn track width, m
const KERB = 1.5;      // kerb width, m
const VERGE = 18;      // verge beyond the kerb line, m
const DS = 2;          // resample step along the lap, m
const EYE = 1.0;       // driver's eye above the track, m

// ground style by circuit (what surrounds the track, not survey data)
const STYLE = {
  "bh-2002": "sand", "qa-2004": "sand", "ae-2009": "sand", "sa-2021": "street",
  "mc-1929": "street", "az-2016": "street", "sg-2008": "street", "us-2023": "street", "us-2022": "street",
};
const PALETTE = {
  grass: { near: 0x4F7A36, far: 0x5E7546, verge: "grass", water: 0x2C5670, sky: [0x8FB3D1, 0xDCE5EA] },
  sand: { near: 0xC8AD82, far: 0xD4BE97, verge: "runoff", water: 0x2D6A82, sky: [0x9CBBD6, 0xEEE6D6] },
  street: { near: 0x8C8E90, far: 0x6E7175, verge: "pavement", water: 0x2A5873, sky: [0x8EAECB, 0xDDE3E7] },
};

const $ = (s, el = root) => el.querySelector(s);
const ordinalDir = (d) => (d === "left" ? "Left-hander" : "Right-hander");
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

if (root && SRC) {
  fetch(SRC).then((r) => r.json()).then(init).catch((e) => { console.error(e); root.classList.add("cg-failed"); });
}

/* ---------- the lap as an even, smooth sequence of samples ---------- */
function buildLap(data) {
  const raw = data.points;
  const n = raw.length;
  // light smoothing of the outline (removes 10 m step jitter, keeps corner shapes)
  let xy = raw.map((p) => [p[0], p[1]]);
  for (let pass = 0; pass < 2; pass++) {
    xy = xy.map((_, i) => {
      const a = xy[(i - 1 + n) % n], b = xy[i], c = xy[(i + 1) % n];
      return [0.25 * a[0] + 0.5 * b[0] + 0.25 * c[0], 0.25 * a[1] + 0.5 * b[1] + 0.25 * c[1]];
    });
  }
  // heavier smoothing of height (about ±40 m), so the road has no bumps
  let h = raw.map((p) => p[2]);
  for (let pass = 0; pass < 8; pass++) h = h.map((_, i) => 0.25 * h[(i - 1 + n) % n] + 0.5 * h[i] + 0.25 * h[(i + 1) % n]);

  const curve = new THREE.CatmullRomCurve3(xy.map((p, i) => new THREE.Vector3(p[0], h[i], p[1])), true, "centripetal");
  const len = curve.getLength();
  const M = Math.round(len / DS);
  curve.arcLengthDivisions = M * 3;
  curve.updateArcLengths();
  const sp = curve.getSpacedPoints(M); sp.pop(); // closed: last equals first
  const ds = len / M;
  const X = new Float64Array(M), Y = new Float64Array(M), H = new Float64Array(M);
  sp.forEach((v, i) => { X[i] = v.x; Y[i] = v.z; H[i] = v.y; });
  // unit tangent and left normal in the plan
  const TX = new Float64Array(M), TY = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const a = (i - 1 + M) % M, b = (i + 1) % M;
    const dx = X[b] - X[a], dy = Y[b] - Y[a], l = Math.hypot(dx, dy) || 1;
    TX[i] = dx / l; TY[i] = dy / l;
  }
  // signed curvature (1/m, + = turning left) over ±8 m
  const K = new Float64Array(M), w = 4;
  for (let i = 0; i < M; i++) {
    const a = (i - w + M) % M, b = (i + w) % M;
    const ha = Math.atan2(TY[a], TX[a]), hb = Math.atan2(TY[b], TX[b]);
    K[i] = Math.atan2(Math.sin(hb - ha), Math.cos(hb - ha)) / (2 * w * ds);
  }
  // illustrative pace: corner speed from grip, then braking and traction limits
  const V = new Float64Array(M);
  const VMAX = 90, ALAT = 40;
  for (let i = 0; i < M; i++) V[i] = Math.min(VMAX, Math.sqrt(ALAT / Math.max(1e-4, Math.abs(K[i]))));
  for (let rep = 0; rep < 2; rep++) {
    for (let k = 1; k < 2 * M; k++) { // accelerate out of corners
      const i = k % M, p = (i - 1 + M) % M, acc = Math.max(4, 14 - 0.11 * V[p]);
      V[i] = Math.min(V[i], Math.sqrt(V[p] * V[p] + 2 * acc * ds));
    }
    for (let k = 2 * M; k > 0; k--) { // brake into them
      const i = k % M, nx = (i + 1) % M, dec = 26 + 0.18 * V[nx];
      V[i] = Math.min(V[i], Math.sqrt(V[nx] * V[nx] + 2 * dec * ds));
    }
  }
  return { M, ds, len, X, Y, H, TX, TY, K, V, nData: n };
}

function init(data) {
  data.corners.forEach((c, k) => { c.k = k; c.t = c.label || String(c.n); });
  drawProfile(data);
  drawFallback(data);
  fillFacts(data);
  buildChips(data);

  const canvas = $(".cg-canvas");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  } catch (e) { return; }
  root.classList.add("cg-3d");
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const lap = buildLap(data);
  const { M, ds, X, Y, H, TX, TY, K, V } = lap;
  const style = STYLE[data.id] || "grass";
  const pal = PALETTE[style];
  const minZ = data.elev_min;
  const sOfData = (i) => (i / lap.nData) * lap.len; // data point index -> metres along the lap
  data.corners.forEach((c) => { c.s = sOfData(c.i); });

  let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
  for (let i = 0; i < M; i++) { bx0 = Math.min(bx0, X[i]); bx1 = Math.max(bx1, X[i]); by0 = Math.min(by0, Y[i]); by1 = Math.max(by1, Y[i]); }
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
  const span = Math.max(bx1 - bx0, by1 - by0);

  const scene = new THREE.Scene();
  const horizon = new THREE.Color(pal.sky[1]);
  scene.background = horizon.clone();
  scene.fog = new THREE.Fog(horizon, span * 1.6, span * 4);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, span * 12);

  scene.add(new THREE.HemisphereLight(0xE8EEF2, 0x4A4A3E, 1.25));
  const sun = new THREE.DirectionalLight(0xFFF1DC, 2.0);
  sun.position.set(-0.45, 0.8, 0.35);
  scene.add(sun);

  // sky dome that follows the camera
  const sky = (() => {
    const g = new THREE.SphereGeometry(1, 32, 16), col = [], top = new THREE.Color(pal.sky[0]), bot = horizon;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = Math.max(0, p.getY(i)); const c = bot.clone().lerp(top, Math.pow(t, 0.6)); col.push(c.r, c.g, c.b); }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    m.renderOrder = -1; m.frustumCulled = false;
    return m;
  })();
  scene.add(sky);

  /* ---------- textures (procedural, tiny) ---------- */
  const rnd = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  function tex(w, h, paint, rep = true) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    paint(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  const noise = (g, w, h, base, amp, n = 4000) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let k = 0; k < n; k++) { const v = (rnd() - 0.5) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } };
  const T = {
    asphalt: tex(256, 256, (g, w, h) => noise(g, w, h, "#45474B", 0.22, 9000)),
    grass: tex(128, 256, (g, w, h) => { noise(g, w, h, "#4C7A33", 0.16, 3000); g.fillStyle = "rgba(255,255,255,0.07)"; g.fillRect(0, 0, w, h / 2); }),
    runoff: tex(128, 128, (g, w, h) => noise(g, w, h, "#7B7E80", 0.16, 2500)),
    pavement: tex(128, 128, (g, w, h) => { noise(g, w, h, "#9A9C9C", 0.12, 2000); g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(0, h - 2, w, 2); }),
    kerb: tex(16, 64, (g, w, h) => { g.fillStyle = "#C8202E"; g.fillRect(0, 0, w, h / 2); g.fillStyle = "#F2EFEA"; g.fillRect(0, h / 2, w, h / 2); }),
    wall: tex(64, 64, (g, w, h) => { noise(g, w, h, "#C9C6BF", 0.1, 600); g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(0, 0, 2, h); }),
    ground: tex(256, 256, (g, w, h) => noise(g, w, h, "#FFFFFF", 0.22, 7000)),
  };
  T.kerb.magFilter = THREE.NearestFilter;

  const mat = {
    asphalt: new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: 0.92 }),
    line: new THREE.MeshStandardMaterial({ color: 0xF2F0EA, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    kerb: new THREE.MeshStandardMaterial({ map: T.kerb, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    verge: new THREE.MeshStandardMaterial({ map: T[pal.verge], roughness: 1 }),
    wall: new THREE.MeshStandardMaterial({ map: T.wall, roughness: 0.9, side: THREE.DoubleSide }),
    ground: new THREE.MeshStandardMaterial({ map: T.ground, vertexColors: true, roughness: 1 }),
    halo: new THREE.MeshBasicMaterial({ color: 0xC5283D, transparent: true, opacity: 0.22, depthWrite: false }),
    pin: new THREE.MeshBasicMaterial({ color: 0xE3C46F, transparent: true, opacity: 0.6 }),
  };

  /* ---------- world builders ---------- */
  let EX = 1; // vertical exaggeration
  const wy = (h, lift = 0) => (h - minZ) * EX + lift;
  const world = new THREE.Group(); scene.add(world);

  // a strip along the lap between lateral offsets o0..o1 (+ = left), with lifts; mask picks samples
  function strip(o0, o1, lift0, lift1, material, vLen, mask) {
    const pos = [], uv = [], idx = [];
    let run = -1;
    for (let k = 0; k <= M; k++) {
      const i = k % M, on = !mask || mask[i];
      if (!on) { run = -1; continue; }
      const nx = -TY[i], ny = TX[i];
      const base = pos.length / 3;
      // on the inside of a tight corner, stop short of the centre of the turn so the strip never folds
      const lim = 0.9 / Math.max(1e-6, Math.abs(K[i])), sg = Math.sign(K[i]);
      const cl = (o) => (Math.sign(o) === sg && Math.abs(o) > lim ? sg * lim : o);
      for (const [o, l, u] of [[cl(o0), lift0, 0], [cl(o1), lift1, 1]]) {
        pos.push(X[i] + nx * o, wy(H[i], l), -(Y[i] + ny * o));
        uv.push(u, (k * ds) / vLen);
      }
      if (run >= 0) idx.push(run, run + 1, base, run + 1, base + 1, base);
      run = base;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    // wind the triangles so flat strips face the sky (lit from above, not below)
    if (idx.length && Math.abs(lift1 - lift0) < 0.5) {
      const a = new THREE.Vector3().fromArray(pos, idx[0] * 3), b = new THREE.Vector3().fromArray(pos, idx[1] * 3), c = new THREE.Vector3().fromArray(pos, idx[2] * 3);
      if (b.sub(a).cross(c.sub(a)).y < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
    }
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }
  [mat.asphalt, mat.line, mat.kerb, mat.verge].forEach((m) => { m.side = THREE.DoubleSide; });

  // spatial hash of the samples, for terrain and wall checks
  const CELL = 25, hash = new Map();
  for (let i = 0; i < M; i++) {
    const key = Math.floor(X[i] / CELL) + "," + Math.floor(Y[i] / CELL);
    (hash.get(key) || hash.set(key, []).get(key)).push(i);
  }
  function near(x, y, r, fn) {
    const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((y - r) / CELL), d1 = Math.floor((y + r) / CELL);
    for (let a = c0; a <= c1; a++) for (let b = d0; b <= d1; b++) { const l = hash.get(a + "," + b); if (l) for (const i of l) fn(i); }
  }

  // kerbs on the inside of corners tighter than ~150 m radius, run on a little either side
  const kerbL = new Uint8Array(M), kerbR = new Uint8Array(M);
  for (let i = 0; i < M; i++) if (Math.abs(K[i]) > 1 / 150) for (let d = -7; d <= 7; d++) (K[i] > 0 ? kerbL : kerbR)[(i + d + M) % M] = 1;
  // street circuits: walls, except where another part of the lap runs close by
  const wallL = new Uint8Array(M), wallR = new Uint8Array(M);
  if (style === "street") {
    for (let i = 0; i < M; i++) for (const [side, arr] of [[1, wallL], [-1, wallR]]) {
      const o = (HALF + 3.5) * side, x = X[i] - TY[i] * o, y = Y[i] + TX[i] * o;
      let clear = true;
      near(x, y, HALF + 6, (j) => { const gap = Math.min(Math.abs(j - i), M - Math.abs(j - i)); if (gap > 15 && Math.hypot(X[j] - x, Y[j] - y) < HALF + 6) clear = false; });
      arr[i] = clear ? 1 : 0;
    }
  }

  /* ---------- terrain: grid shaped by the track's own heights ---------- */
  function buildTerrain() {
    const margin = Math.max(450, span * 0.4);
    const x0 = bx0 - margin, y0 = by0 - margin, ex = bx1 - bx0 + 2 * margin, ey = by1 - by0 + 2 * margin;
    const G = innerWidth < 700 ? 200 : 300;
    const c = Math.max(ex, ey) / G, nx = Math.ceil(ex / c) + 1, ny = Math.ceil(ey / c) + 1, NV = nx * ny;
    const hBase = new Float64Array(NV), off = new Float64Array(NV), dist = new Float64Array(NV), fixed = new Uint8Array(NV);
    const step = 25; // coarse nearest-sample search, every 50 m
    const corridor = HALF + KERB + VERGE + 2;
    for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
      const v = gy * nx + gx, x = x0 + gx * c, y = y0 + gy * c;
      let best = Infinity, bi = 0;
      for (let i = 0; i < M; i += step) { const d = (X[i] - x) ** 2 + (Y[i] - y) ** 2; if (d < best) { best = d; bi = i; } }
      let d = Math.sqrt(best), hn = H[bi];
      if (d < 150) {
        let cmin = Infinity; best = Infinity;
        near(x, y, 110, (i) => { const dd = Math.hypot(X[i] - x, Y[i] - y); if (dd < best) { best = dd; hn = H[i]; } if (dd < corridor) cmin = Math.min(cmin, H[i]); });
        d = best;
        if (cmin < Infinity) { hBase[v] = cmin; off[v] = -0.9; }
        else { hBase[v] = hn; off[v] = -0.9 * (1 - smoothstep(corridor, 110, d)); }
        fixed[v] = d < corridor + 8 ? 1 : 0;
      } else hBase[v] = hn;
      dist[v] = d;
    }
    // smooth the far field so hills roll away from the track instead of stepping
    const tmp = new Float64Array(NV);
    for (let pass = 0; pass < 24; pass++) {
      for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
        const v = gy * nx + gx;
        if (fixed[v]) { tmp[v] = hBase[v]; continue; }
        const l = gx > 0 ? hBase[v - 1] : hBase[v], r = gx < nx - 1 ? hBase[v + 1] : hBase[v], u = gy > 0 ? hBase[v - nx] : hBase[v], dn = gy < ny - 1 ? hBase[v + nx] : hBase[v];
        tmp[v] = (l + r + u + dn + hBase[v]) / 5;
      }
      hBase.set(tmp);
    }
    // water from the Copernicus mask
    const W = data.water;
    // 0..1, blended between mask cells so shorelines are smooth rather than stepped
    let cell = () => 0;
    if (W) {
      // blur the 30 m mask cells (two box passes) so coastlines come out rounded
      const nr = W.rows.length, nc = W.rows[0].length;
      let a = new Float32Array(nr * nc);
      W.rows.forEach((row, r) => { for (let k = 0; k < nc; k++) a[r * nc + k] = row[k] === "1" ? 1 : 0; });
      for (let pass = 0; pass < 2; pass++) {
        const b = new Float32Array(nr * nc);
        for (let r = 0; r < nr; r++) for (let k = 0; k < nc; k++) {
          let sum = 0, n = 0;
          for (let dr = -1; dr <= 1; dr++) for (let dk = -1; dk <= 1; dk++) { const rr = r + dr, kk = k + dk; if (rr >= 0 && rr < nr && kk >= 0 && kk < nc) { sum += a[rr * nc + kk]; n++; } }
          b[r * nc + k] = sum / n;
        }
        a = b;
      }
      cell = (k, r) => (r >= 0 && r < nr && k >= 0 && k < nc ? a[r * nc + k] : 0);
    }
    const wetness = (x, y) => {
      if (!W) return 0;
      const fk = (x - W.x0) / W.dx - 0.5, fr = (W.y0 - y) / W.dy - 0.5, k = Math.floor(fk), r = Math.floor(fr), a = fk - k, b = fr - r;
      const f = (cell(k, r) * (1 - a) + cell(k + 1, r) * a) * (1 - b) + (cell(k, r + 1) * (1 - a) + cell(k + 1, r + 1) * a) * b;
      return smoothstep(0.38, 0.62, f);
    };
    const pos = new Float32Array(NV * 3), col = new Float32Array(NV * 3), uv = new Float32Array(NV * 2);
    const cNear = new THREE.Color(pal.near), cFar = new THREE.Color(pal.far), cWater = new THREE.Color(pal.water), tmpC = new THREE.Color();
    let edgeMin = Infinity;
    for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
      const v = gy * nx + gx, x = x0 + gx * c, y = y0 + gy * c;
      const wet = dist[v] > HALF + KERB + 4 ? wetness(x, y) : 0;
      const o = Math.min(off[v], off[v] * (1 - wet) - 1.6 * wet);
      pos[v * 3] = x; pos[v * 3 + 1] = wy(hBase[v], o); pos[v * 3 + 2] = -y;
      uv[v * 2] = x / 24; uv[v * 2 + 1] = y / 24;
      tmpC.copy(cNear).lerp(cFar, smoothstep(40, 420, dist[v])).multiplyScalar(0.94 + rnd() * 0.1).lerp(cWater, wet);
      col[v * 3] = tmpC.r; col[v * 3 + 1] = tmpC.g; col[v * 3 + 2] = tmpC.b;
      if (gx === 0 || gy === 0 || gx === nx - 1 || gy === ny - 1) edgeMin = Math.min(edgeMin, hBase[v]);
    }
    const idx = [];
    for (let gy = 0; gy < ny - 1; gy++) for (let gx = 0; gx < nx - 1; gx++) { const a = gy * nx + gx; idx.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(g, mat.ground));
    // beyond the grid: a wide plain at the grid edge's height, lost in the haze
    const plain = new THREE.Mesh(new THREE.CircleGeometry(span * 14, 48), new THREE.MeshStandardMaterial({ color: cFar.clone().multiplyScalar(0.97), roughness: 1 }));
    plain.rotation.x = -Math.PI / 2; plain.position.set(cx, wy(edgeMin, -3), -cy);
    grp.add(plain);
    return grp;
  }

  let trackGroup, haloRibbon, pins, terrain;
  function buildWorld() {
    if (trackGroup) { world.remove(trackGroup); trackGroup.traverse((o) => o.geometry && o.geometry.dispose()); }
    if (terrain) { world.remove(terrain); terrain.traverse((o) => o.geometry && o.geometry.dispose()); }
    terrain = buildTerrain(); world.add(terrain);
    trackGroup = new THREE.Group();
    const add = (m) => { trackGroup.add(m); return m; };
    add(strip(-HALF, HALF, 0, 0, mat.asphalt, 7));
    add(strip(HALF - 0.45, HALF - 0.2, 0.03, 0.03, mat.line, 10));
    add(strip(-HALF + 0.2, -HALF + 0.45, 0.03, 0.03, mat.line, 10));
    add(strip(HALF, HALF + KERB, 0.05, 0.08, mat.kerb, 2.4, kerbL));
    add(strip(-HALF - KERB, -HALF, 0.08, 0.05, mat.kerb, 2.4, kerbR));
    add(strip(HALF, HALF + KERB + VERGE, -0.03, -0.12, mat.verge, 16));
    add(strip(-HALF - KERB - VERGE, -HALF, -0.12, -0.03, mat.verge, 16));
    add(strip(HALF + KERB + VERGE, HALF + KERB + VERGE + 1.5, -0.12, -1.6, mat.verge, 16));
    add(strip(-HALF - KERB - VERGE - 1.5, -HALF - KERB - VERGE, -1.6, -0.12, mat.verge, 16));
    if (style === "street") {
      add(strip(HALF + 3.5, HALF + 3.5, -0.4, 1.1, mat.wall, 4, wallL));
      add(strip(-HALF - 3.5, -HALF - 3.5, -0.4, 1.1, mat.wall, 4, wallR));
    }
    // start / finish: a white line and a chequered strip across the track
    const cTex = tex(64, 8, (g) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? "#111" : "#F5F2EC"; g.fillRect(i * 4, j * 4, 4, 4); } }, false);
    cTex.magFilter = THREE.NearestFilter;
    const sfMat = new THREE.MeshBasicMaterial({ map: cTex, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(new THREE.BufferGeometry(), sfMat);
    {
      const nx0 = -TY[0], ny0 = TX[0], q = [];
      for (const [o, a] of [[-HALF, -0.8], [HALF, -0.8], [-HALF, 0.8], [HALF, 0.8]]) q.push(X[0] + nx0 * o + TX[0] * a, wy(H[0], 0.05), -(Y[0] + ny0 * o + TY[0] * a));
      const g = flag.geometry; g.setAttribute("position", new THREE.Float32BufferAttribute(q, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 1, 2, 1, 3, 2]); g.computeVertexNormals();
    }
    trackGroup.add(flag);
    // overview aids: a wide translucent band and corner pins, hidden onboard
    haloRibbon = add(strip(-34, 34, 0.6, 0.6, mat.halo, 50));
    pins = new THREE.Group(); trackGroup.add(pins);
    data.corners.forEach((cn) => {
      const i = Math.round(cn.s / ds) % M, hgt = 60;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, hgt, 6), mat.pin);
      pin.position.set(X[i], wy(H[i], hgt / 2), -Y[i]);
      pins.add(pin);
    });
    haloRibbon.visible = pins.visible = !ride;
    world.add(trackGroup);
  }
  let ride = null;
  const tBuild = performance.now();
  buildWorld();
  const buildMs = Math.round(performance.now() - tBuild);

  /* ---------- HTML labels ---------- */
  const markers = [];
  const overlay = $(".cg-labels");
  data.corners.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "cg-label"; b.textContent = c.t;
    b.setAttribute("aria-label", `Turn ${c.t}${c.dir_unsure ? "" : `, ${c.dir}-hander`}`);
    b.addEventListener("click", () => selectCorner(c.k));
    overlay.appendChild(b);
    markers.push({ c, el: b });
  });
  const sfLabel = document.createElement("span");
  sfLabel.className = "cg-label cg-label--sf"; sfLabel.textContent = "Start / finish straight";
  overlay.appendChild(sfLabel);

  // the driver's view: the Halo in front of the eyes, drawn over the scene while riding
  const stage = $(".cg-stage");
  const haloSvg = document.createElement("div");
  haloSvg.className = "cg-cockpit"; haloSvg.setAttribute("aria-hidden", "true");
  haloSvg.innerHTML = `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="cgHalo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A2C30"/><stop offset="1" stop-color="#0B0C0E"/></linearGradient></defs>
    <path d="M-10 21 Q80 3 170 21 L170 29 Q80 12 -10 29 Z" fill="url(#cgHalo)"/>
    <path d="M77.4 90 L78.9 13.2 Q80 12.4 81.1 13.2 L82.6 90 Z" fill="url(#cgHalo)"/>
    <path d="M-10 90 L-10 78 Q40 70 80 69 Q120 70 170 78 L170 90 Z" fill="#0E0F11"/></svg>`;
  stage.appendChild(haloSvg);
  const rideNote = document.createElement("span");
  rideNote.className = "cg-ride-note"; rideNote.textContent = "Illustrative pace · kerbs and verges drawn for feel";
  $(".cg-ride-hud").appendChild(rideNote);

  /* ---------- camera rig: orbit around a target ---------- */
  const fitRadius = () => span * 1.2 * Math.max(1, 1.7 / Math.max(0.5, canvas.clientWidth / Math.max(1, canvas.clientHeight)));
  const midH = wy((minZ + data.elev_max) / 2);
  const rig = { target: new THREE.Vector3(cx, midH, -cy), theta: -0.6, phi: 0.95, radius: fitRadius() };
  let anim = null;
  const OVERVIEW = () => ({ target: new THREE.Vector3(cx, wy((minZ + data.elev_max) / 2), -cy), theta: rig.theta, phi: 0.95, radius: fitRadius() });
  function applyRig() {
    const { target, theta, phi, radius } = rig;
    camera.position.set(target.x + radius * Math.sin(phi) * Math.sin(theta), target.y + radius * Math.cos(phi), target.z + radius * Math.sin(phi) * Math.cos(theta));
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
  }
  function flyTo(to, dur = 1100) {
    anim = { from: { target: rig.target.clone(), theta: rig.theta, phi: rig.phi, radius: rig.radius }, to, t0: performance.now(), dur: REDUCED ? 1 : dur };
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const ptrs = new Map(); let lastPinch = 0; let interacted = false;
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); stopRide(); anim = null; interacted = true; });
  canvas.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      rig.theta -= (e.clientX - prev.x) * 0.006;
      rig.phi = Math.min(1.38, Math.max(0.12, rig.phi - (e.clientY - prev.y) * 0.005));
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch) zoom(lastPinch / d);
      lastPinch = d;
    }
  });
  const endPtr = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) lastPinch = 0; };
  canvas.addEventListener("pointerup", endPtr); canvas.addEventListener("pointercancel", endPtr);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); stopRide(); anim = null; zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  canvas.addEventListener("dblclick", () => flyTo(OVERVIEW()));
  function zoom(f) { rig.radius = Math.min(span * 4, Math.max(60, rig.radius * f)); }

  /* ---------- sampling the lap ---------- */
  const at = (s, lift, out) => {
    s = ((s % lap.len) + lap.len) % lap.len;
    const f = s / ds, i = Math.floor(f) % M, j = (i + 1) % M, t = f - Math.floor(f);
    out.set(X[i] + (X[j] - X[i]) * t, wy(H[i] + (H[j] - H[i]) * t, lift), -(Y[i] + (Y[j] - Y[i]) * t));
    return out;
  };
  const idxAt = (s) => Math.floor((((s % lap.len) + lap.len) % lap.len) / ds) % M;

  /* ---------- corner selection ---------- */
  let selected = null;
  function selectCorner(n) {
    stopRide();
    const c = data.corners[n]; if (!c) return;
    selected = n;
    const i = idxAt(c.s);
    const tgt = at(c.s, 0, new THREE.Vector3());
    // look along the direction of travel, from behind and above
    flyTo({ target: tgt, theta: Math.atan2(-TX[i], TY[i]), phi: 1.02, radius: 300 });
    showCorner(c);
    markers.forEach((m) => m.el.classList.toggle("is-on", m.c.k === n));
    root.querySelectorAll(".cg-chip").forEach((ch) => ch.setAttribute("aria-pressed", String(+ch.dataset.n === n)));
    setProfileMarker(c.i);
    window.dispatchEvent(new CustomEvent("cg:selected", { detail: { k: n } }));
  }
  window.addEventListener("cg:pick", (e) => selectCorner(e.detail.k));
  function showCorner(c) {
    $(".cg-panel-corner").hidden = false;
    $(".cg-panel-intro").hidden = true;
    $(".cg-turn-n").textContent = c.t;
    const nm = $(".cg-turn-name"), cname = (data.corner_names || {})[c.t];   // verified names only (data/circuit-guides.json)
    if (nm) { nm.hidden = !cname; nm.textContent = cname || ""; }
    $(".cg-turn-dir").textContent = c.dir_unsure ? "" : ordinalDir(c.dir);
    $(".cg-turn-elev").textContent = data.elevation === false ? "" : `About ${Math.round(c.elev)} m above sea level`;
    const next = data.corners[(c.k + 1) % data.corners.length];
    $(".cg-turn-next").textContent = `Next: Turn ${next.t}${next.dir_unsure ? "" : `, ${next.dir}`}`;
    const note = data.notes && data.notes[c.t];
    $(".cg-jp-note").hidden = !note;
    if (note) $(".cg-jp-note p").textContent = note;
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cg]"); if (!b) return;
    const a = b.dataset.cg;
    if (a === "overview") { stopRide(); selected = null; markers.forEach((m) => m.el.classList.remove("is-on")); root.querySelectorAll(".cg-chip").forEach((ch) => ch.setAttribute("aria-pressed", "false")); $(".cg-panel-corner").hidden = true; $(".cg-panel-intro").hidden = false; flyTo(OVERVIEW()); window.dispatchEvent(new CustomEvent("cg:selected", { detail: { k: null } })); }
    if (a === "ride") ride ? stopRide() : startRide();
    if (a === "height") { EX = EX === 1 ? 10 : 1; b.setAttribute("aria-pressed", String(EX > 1)); b.querySelector("span").textContent = EX > 1 ? "×10" : "×1"; buildWorld(); }
    if (a === "corner") selectCorner(+b.dataset.n);
  });

  /* ---------- ride the lap: the driver's eye ---------- */
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const qTarget = new THREE.Quaternion(), mLook = new THREE.Matrix4(), qRoll = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
  function startRide() {
    anim = null;
    const s0 = selected !== null ? data.corners[selected].s - 260 : -60;
    ride = { s: (s0 + lap.len) % lap.len, last: performance.now(), v: V[idxAt(s0)], roll: 0, fov: camera.fov };
    root.classList.add("cg-riding");
    haloRibbon.visible = false; pins.visible = false;
    $(".cg-panel-corner").hidden = true; $(".cg-panel-intro").hidden = false;
    const btn = root.querySelector('[data-cg="ride"]'); btn.setAttribute("aria-pressed", "true"); btn.querySelector("span").textContent = "Stop";
    scene.fog.near = 350; scene.fog.far = Math.max(2600, span * 1.4);
    // start already in place, looking down the road
    at(ride.s, EYE, eye); at(ride.s + 30, EYE - 0.35, look);
    camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look);
  }
  function stopRide() {
    if (!ride) return; ride = null;
    root.classList.remove("cg-riding");
    haloRibbon.visible = true; pins.visible = true;
    scene.fog.near = span * 1.6; scene.fog.far = span * 4;
    camera.fov = 38; camera.updateProjectionMatrix();
    const btn = root.querySelector('[data-cg="ride"]'); btn.setAttribute("aria-pressed", "false"); btn.querySelector("span").textContent = "Ride the lap";
    // hand the camera back to the orbit rig, a little above and behind where the ride stopped
    const d = new THREE.Vector3(); camera.getWorldDirection(d); d.y = 0; d.normalize();
    rig.target.copy(camera.position).addScaledVector(d, 120); rig.radius = 260; rig.phi = 1.05;
    rig.theta = Math.atan2(-d.x, -d.z);
  }
  function stepRide(now) {
    const dt = Math.min(0.1, (now - ride.last) / 1000); ride.last = now;
    const i = idxAt(ride.s);
    // ease towards the target speed so changes of pace never jump
    ride.v += (V[i] - ride.v) * (1 - Math.exp(-dt * 6));
    ride.s = (ride.s + ride.v * dt) % lap.len;
    const ahead = Math.min(55, 16 + ride.v * 0.42);
    at(ride.s, EYE, eye);
    at(ride.s + ahead, EYE - 0.45, look);
    camera.position.copy(eye);
    mLook.lookAt(eye, look, up);
    qTarget.setFromRotationMatrix(mLook);
    // a touch of roll from the car leaning in corners
    const rollTo = REDUCED ? 0 : Math.max(-0.045, Math.min(0.045, -K[i] * ride.v * ride.v * 0.00055));
    ride.roll += (rollTo - ride.roll) * (1 - Math.exp(-dt * 4));
    qRoll.setFromAxisAngle(zAxis, ride.roll);
    qTarget.multiply(qRoll);
    camera.quaternion.slerp(qTarget, 1 - Math.exp(-dt * 12));
    // a wider view as speed builds
    const fovTo = 70 + (REDUCED ? 0 : Math.min(8, ride.v / 12));
    if (Math.abs(camera.fov - fovTo) > 0.05) { camera.fov += (fovTo - camera.fov) * (1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    setProfileMarker((ride.s / lap.len) * lap.nData);
    window.dispatchEvent(new CustomEvent("cg:pos", { detail: { f: ride.s / lap.len } }));
    const next = data.corners.find((k) => k.s > ride.s + 5) || data.corners[0];
    const dist = ((next.s - ride.s) + lap.len) % lap.len;
    $(".cg-ride-next").textContent = `Turn ${next.t}${next.dir_unsure ? "" : ` · ${next.dir}`} in ${dist < 100 ? Math.round(dist / 10) * 10 : Math.round(dist / 50) * 50} m`;
  }

  /* ---------- onboard video: a ghost car that follows JP's recorded lap ----------
     While the onboard plays, a glowing ghost with a light trail runs where JP is
     (position interpolated between his turn-ins, see js/onboard.js). The Follow
     buttons put the camera behind it (Chase) or above it (Helicopter); a drag on
     the model hands the camera back. */
  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "#fff"); gr.addColorStop(0.3, "rgba(255,226,160,.9)"); gr.addColorStop(1, "rgba(255,200,100,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const obMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe2a0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
  obMark.visible = false; obMark.renderOrder = 3; scene.add(obMark);
  const TRAIL = 64, trailPos = new Float32Array(TRAIL * 3), trailG = new THREE.BufferGeometry();
  trailG.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Line(trailG, new THREE.LineBasicMaterial({ color: 0xffe3a6, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  trail.visible = false; trail.frustumCulled = false; trail.renderOrder = 2; scene.add(trail);
  const obP = new THREE.Vector3(), trP = new THREE.Vector3();
  let obS = null, follow = null;
  const fLookNow = new THREE.Vector3();
  const followBar = document.createElement("div");
  followBar.className = "cg-follow"; followBar.hidden = true; followBar.setAttribute("role", "group"); followBar.setAttribute("aria-label", "Follow JP's lap");
  followBar.innerHTML = '<span>Follow JP</span><button type="button" data-f="chase" aria-pressed="false">Chase</button><button type="button" data-f="heli" aria-pressed="false">Helicopter</button>';
  stage.appendChild(followBar);
  function setFollow(m) {
    if (!m && follow) {
      // hand the camera back to the orbit rig exactly where the follow left it
      const off = camera.position.clone().sub(fLookNow); rig.target.copy(fLookNow); rig.radius = Math.max(60, off.length());
      rig.phi = Math.acos(Math.max(-1, Math.min(1, off.y / rig.radius))); rig.theta = Math.atan2(off.x, off.z);
    }
    // following happens in the 3D model, so switch the stage from the flat map if needed
    if (m && stage.dataset.view === "map") { const b = root.querySelector('[data-view="3d"]'); if (b) b.click(); }
    follow = m; if (m) { stopRide(); anim = null; interacted = true; }
    followBar.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.f === m)));
    window.dispatchEvent(new CustomEvent("cg:follow", { detail: { mode: m } }));
  }
  followBar.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setFollow(follow === b.dataset.f ? null : b.dataset.f); });
  canvas.addEventListener("pointerdown", () => { if (follow) setFollow(null); });
  window.addEventListener("cg:onboard", (e) => {
    const f = e.detail.f; obS = f * lap.len; followBar.hidden = false;
    at(obS, 9, obP); obMark.position.copy(obP); obMark.visible = trail.visible = !ride;
    for (let k = 0; k < TRAIL; k++) { at(Math.max(0, obS - k * 9), 6, trP); trailPos.set([trP.x, trP.y, trP.z], k * 3); }
    trailG.attributes.position.needsUpdate = true;
    if (!ride) setProfileMarker(f * lap.nData);
  });
  const fEye = new THREE.Vector3(), fLook = new THREE.Vector3();
  function stepFollow(dt) {
    const k = 1 - Math.exp(-dt * (follow === "chase" ? 5 : 2.5));
    if (follow === "chase") { at(obS - 70, 30, fEye); at(obS + 110, 4, fLook); }
    else { at(obS, 0, fLook); fEye.copy(fLook).add(new THREE.Vector3(-260, 380, 260)); }
    camera.position.lerp(fEye, REDUCED ? 1 : k); fLookNow.lerp(fLook, REDUCED ? 1 : k); camera.lookAt(fLookNow);
  }

  /* ---------- render loop ---------- */
  const v = new THREE.Vector3(), labelP = new THREE.Vector3();
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  applyRig();
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible) { if (ride) ride.last = now; return; }
    resize();
    if (ride) stepRide(now);
    else if (follow && obS !== null) { stepFollow(dt); mat.halo.opacity = 0; }
    else {
      if (anim) {
        const t = Math.min(1, (now - anim.t0) / anim.dur), e = ease(t);
        rig.target.lerpVectors(anim.from.target, anim.to.target, e);
        let dTheta = anim.to.theta - anim.from.theta; dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
        rig.theta = anim.from.theta + dTheta * e;
        rig.phi = anim.from.phi + (anim.to.phi - anim.from.phi) * e;
        rig.radius = anim.from.radius + (anim.to.radius - anim.from.radius) * e;
        if (t >= 1) anim = null;
      } else if (!interacted && !REDUCED && selected === null) rig.theta += 0.035 * dt;
      if (camera.fov !== 38) { camera.fov += (38 - camera.fov) * Math.min(1, dt * 6); if (Math.abs(camera.fov - 38) < 0.05) camera.fov = 38; camera.updateProjectionMatrix(); }
      applyRig();
      // the red band helps read the lap from afar; it fades away as you come close
      mat.halo.opacity = 0.3 * smoothstep(700, 3200, rig.radius);
    }
    // depth range to suit the view: close-up onboard, wide from the sky
    const nr = ride ? 0.25 : follow ? 2 : Math.max(1, rig.radius * 0.004), fr = ride ? 12000 : span * 12;
    if (camera.near !== nr || camera.far !== fr) { camera.near = nr; camera.far = fr; camera.updateProjectionMatrix(); }
    if (obMark.visible) obMark.scale.setScalar(16 * Math.max(1, camera.position.distanceTo(obMark.position) / 450));
    sky.position.copy(camera.position); sky.scale.setScalar(camera.far * 0.9);
    renderer.render(scene, camera);
    if (ride) return; // labels are hidden onboard
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const place = (el, p3) => {
      v.copy(p3).project(camera);
      const show = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      el.style.opacity = show ? "" : "0"; el.style.pointerEvents = show ? "" : "none";
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
    };
    markers.forEach((m) => place(m.el, at(m.c.s, 62, labelP)));
    place(sfLabel, at(0, 14, labelP));
  }
  requestAnimationFrame(frame);
  if (/[?&]cgdebug/.test(location.search)) window.__cg = { buildMs, THREE, scene, camera, lap, rig, terrain: () => terrain, track: () => trackGroup, wy, stop: () => { interacted = true; } };
}

// ---------- 2D pieces built from the same data ----------
function buildChips(data) {
  const box = $(".cg-chips");
  data.corners.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "cg-chip"; b.dataset.cg = "corner"; b.dataset.n = c.k;
    b.setAttribute("aria-pressed", "false");
    b.innerHTML = `<b>T${c.t}</b>${c.dir_unsure ? "" : `<span>${c.dir === "left" ? "L" : "R"}</span>`}`;
    b.setAttribute("aria-label", `Turn ${c.t}${c.dir_unsure ? "" : `, ${c.dir}-hander`}`);
    box.appendChild(b);
  });
}

function fillFacts(data) {
  const f = data.f1db;
  const set = (k, val) => { const el = root.querySelector(`[data-fact="${k}"]`); if (el) el.textContent = val; };
  set("length", `${f.length_km.toFixed(3)} km`);
  set("laps", String(f.laps));
  set("corners", String(data.corners.length));
  if (data.elevation === false) {
    // no public satellite elevation for this country: drawn flat, said plainly
    set("height", "No data");
    root.querySelectorAll(".cg-profile, [data-cg=\"height\"]").forEach((el) => { el.hidden = true; });
  } else set("height", `About ${Math.round(data.elev_max - data.elev_min)} m`);
}

let profileMarker;
function drawProfile(data) {
  const svg = $(".cg-profile svg"); if (!svg) return;
  const W = 1000, H = 120, pad = 6, n = data.points.length;
  const lo = Math.floor(data.elev_min) - 1, hi = Math.ceil(data.elev_max) + 1;
  const X = (i) => (i / n) * W, Y = (z) => H - pad - ((z - lo) / (hi - lo)) * (H - 2 * pad);
  let d = `M0 ${H} `; data.points.forEach((p, i) => { d += `L${X(i).toFixed(1)} ${Y(p[2]).toFixed(1)} `; }); d += `L${W} ${H} Z`;
  let ticks = "";
  const labels = $(".cg-profile-labels");
  let lastPct = -10, row = 0;
  data.corners.forEach((c) => {
    ticks += `<line x1="${X(c.i)}" x2="${X(c.i)}" y1="0" y2="${H}" class="cg-pt"/>`;
    const pct = (c.i / n) * 100;
    // corners closer than ~2.5% of the lap (chicanes) take turns on a second row
    row = pct - lastPct < 2.5 ? 1 - row : 0; lastPct = pct;
    const s = document.createElement("span"); s.className = "cg-pl" + (row ? " cg-pl--up" : ""); s.style.left = `${pct}%`; s.textContent = c.t; labels.appendChild(s);
  });
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="${d}" class="cg-pa"/>${ticks}<line class="cg-pm" x1="0" x2="0" y1="0" y2="${H}"/>`;
  profileMarker = svg.querySelector(".cg-pm");
  $(".cg-profile-range").textContent = `${lo}–${hi} m above sea level (approx.)`;
  profileMarker.dataset.n = n;
}
function setProfileMarker(i) {
  if (!profileMarker) return;
  const x = (i / +profileMarker.dataset.n) * 1000;
  profileMarker.setAttribute("x1", x); profileMarker.setAttribute("x2", x);
}

function drawFallback(data) {
  const svg = $(".cg-fallback svg"); if (!svg) return;
  const xs = data.points.map((p) => p[0]), ys = data.points.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), m = 120;
  svg.setAttribute("viewBox", `${x0 - m} ${-y1 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`);
  const d = "M" + data.points.map((p) => `${p[0]} ${-p[1]}`).join("L") + "Z";
  let labels = "";
  data.corners.forEach((c) => { const p = data.points[c.i]; labels += `<g class="cg-fl"><circle cx="${p[0]}" cy="${-p[1]}" r="46"/><text x="${p[0]}" y="${-p[1] + 17}">${c.t}</text></g>`; });
  svg.innerHTML = `<path d="${d}" class="cg-ft"/>${labels}`;
}
