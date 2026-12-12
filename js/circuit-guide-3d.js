/* ============================================================
   3D CIRCUIT GUIDE
   One engine for every circuit: the page names a data file built by
   tools/build_circuit3d.py (real outline from f1-circuits, smoothed
   Copernicus elevation, water mask, official corner numbering).
   Drag to orbit, scroll or pinch to zoom, tap a corner to fly to it,
   "Ride the lap" for an onboard camera. Without WebGL the page keeps
   its 2D outline (drawn below from the same data).
   three.js is vendored in js/vendor (MIT, licenses/three-LICENSE).
   ============================================================ */
import * as THREE from "./vendor/three.module.min.js";

const root = document.querySelector("[data-circuit-guide]");
const SRC = root && root.dataset.circuitGuide;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TRACK_HALF = 7; // metres: a 14 m wide ribbon

const $ = (s, el = root) => el.querySelector(s);
const ordinalDir = (d) => (d === "left" ? "Left-hander" : "Right-hander");

if (root && SRC) {
  fetch(SRC).then((r) => r.json()).then(init).catch(() => root.classList.add("cg-failed"));
}

function init(data) {
  // k: position in the list (selection); t: the label shown ("9" or "9a")
  data.corners.forEach((c, k) => { c.k = k; c.t = c.label || String(c.n); });
  const pts = data.points.map(([x, y, z]) => ({ x, y, z }));
  const N = pts.length;
  drawProfile(data);
  drawFallback(data);
  fillFacts(data);
  buildChips(data);

  const canvas = $(".cg-canvas");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  } catch (e) { return; }
  root.classList.add("cg-3d");
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111315);
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 30000);

  scene.add(new THREE.HemisphereLight(0xdfe6ea, 0x1a1c1e, 1.4));
  const sun = new THREE.DirectionalLight(0xfff2dc, 1.6);
  sun.position.set(-2000, 3000, 1500);
  scene.add(sun);

  // ---------- geometry helpers ----------
  let EX = 1; // vertical exaggeration
  const world = new THREE.Group();
  scene.add(world);
  const minZ = data.elev_min;
  const P = (p, lift = 0) => new THREE.Vector3(p.x, (p.z - minZ) * EX + lift, -p.y);
  const tangent = (i) => {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const t = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
    return t;
  };

  let bbox = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  pts.forEach((p) => { bbox.x0 = Math.min(bbox.x0, p.x); bbox.x1 = Math.max(bbox.x1, p.x); bbox.y0 = Math.min(bbox.y0, p.y); bbox.y1 = Math.max(bbox.y1, p.y); });
  const cx = (bbox.x0 + bbox.x1) / 2, cy = (bbox.y0 + bbox.y1) / 2;
  const span = Math.max(bbox.x1 - bbox.x0, bbox.y1 - bbox.y0);
  scene.fog = new THREE.Fog(0x111315, span * 1.6, span * 3.6);

  // ribbon between two lateral offsets, closed loop
  function ribbon(off0, off1, lift, color, opts = {}) {
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const p = pts[i % N], t = tangent(i % N), n = { x: -t.y, y: t.x };
      for (const o of [off0, off1]) {
        const v = P({ x: p.x + n.x * o, y: p.y + n.y * o, z: p.z }, lift);
        pos.push(v.x, v.y, v.z);
      }
      if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, ...opts });
    return new THREE.Mesh(g, m);
  }
  // vertical skirt from the track edge down to the ground: shows height when exaggerated
  function skirt(off, color) {
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const p = pts[i % N], t = tangent(i % N), n = { x: -t.y, y: t.x };
      const top = P({ x: p.x + n.x * off, y: p.y + n.y * off, z: p.z }, 0.2);
      pos.push(top.x, top.y, top.z, top.x, -0.5, top.z);
      if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide }));
  }

  // ground with the water mask painted in
  const groundSize = span * 10;
  function groundTexture() {
    const c = document.createElement("canvas"); c.width = c.height = 2048;
    const g = c.getContext("2d");
    g.fillStyle = "#1A1E1C"; g.fillRect(0, 0, 2048, 2048);
    const toPx = (x, y) => [((x - (cx - groundSize / 2)) / groundSize) * 2048, ((cy + groundSize / 2 - y) / groundSize) * 2048];
    if (data.water) {
      const w = data.water;
      // one pixel per mask cell, then a single scaled, blurred draw (cell-by-cell
      // blurred fills stall the page where there is a lot of sea, e.g. Monaco)
      const cols = w.rows[0].length, nr = w.rows.length;
      const m = document.createElement("canvas"); m.width = cols; m.height = nr;
      const mg = m.getContext("2d"), img = mg.createImageData(cols, nr);
      w.rows.forEach((row, r) => {
        for (let k = 0; k < row.length; k++) if (row[k] === "1") {
          const o = (r * cols + k) * 4; img.data[o] = 0x1C; img.data[o + 1] = 0x3A; img.data[o + 2] = 0x52; img.data[o + 3] = 255;
        }
      });
      mg.putImageData(img, 0, 0);
      const [px, py] = toPx(w.x0, w.y0);
      g.filter = "blur(3px)"; g.imageSmoothingEnabled = true;
      g.drawImage(m, px, py, (cols * w.dx / groundSize) * 2048, (nr * w.dy / groundSize) * 2048);
      g.filter = "none";
    }
    // faint 500 m grid
    g.strokeStyle = "rgba(255,255,255,0.035)"; g.lineWidth = 1;
    for (let m = -groundSize; m <= groundSize; m += 500) {
      const [a] = toPx(cx + m, 0), [, b] = toPx(0, cy + m);
      g.beginPath(); g.moveTo(a, 0); g.lineTo(a, 2048); g.stroke();
      g.beginPath(); g.moveTo(0, b); g.lineTo(2048, b); g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.6, -cy);
  scene.add(ground);

  let trackGroup, halo, pins, ride = null;
  const markers = [];
  function buildTrack() {
    if (trackGroup) { world.remove(trackGroup); trackGroup.traverse((o) => o.geometry && o.geometry.dispose()); }
    trackGroup = new THREE.Group();
    halo = ribbon(-34, 34, -0.05, 0xC5283D, { transparent: true, opacity: 0.16, depthWrite: false }); // readable from afar; hidden onboard
    trackGroup.add(halo);
    pins = new THREE.Group(); trackGroup.add(pins);
    trackGroup.add(ribbon(-TRACK_HALF, TRACK_HALF, 0.15, 0x4A4D52));
    trackGroup.add(ribbon(TRACK_HALF - 0.9, TRACK_HALF, 0.25, 0xECE8E1));
    trackGroup.add(ribbon(-TRACK_HALF, -TRACK_HALF + 0.9, 0.25, 0xECE8E1));
    if (EX > 1) { trackGroup.add(skirt(TRACK_HALF, 0x2A2C30)); trackGroup.add(skirt(-TRACK_HALF, 0x2A2C30)); }
    // start/finish straight marker: chequered strip at the outline's first point
    const t = tangent(0), n = { x: -t.y, y: t.x }, p0 = pts[0];
    const cTex = (() => { const c = document.createElement("canvas"); c.width = 64; c.height = 16; const g = c.getContext("2d"); for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? "#111" : "#F5F2EC"; g.fillRect(i * 4, j * 4, 4, 4); } const tx = new THREE.CanvasTexture(c); tx.magFilter = THREE.NearestFilter; return tx; })();
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF * 2, 3.5), new THREE.MeshBasicMaterial({ map: cTex, side: THREE.DoubleSide }));
    const fp = P(p0, 0.4);
    flag.position.copy(fp); flag.rotation.x = -Math.PI / 2;
    flag.rotation.z = Math.atan2(n.y, n.x);
    trackGroup.add(flag);
    // corner pins
    data.corners.forEach((c) => {
      const base = P(pts[c.i], 0.3);
      const h = 60;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, h, 6), new THREE.MeshBasicMaterial({ color: 0xE3C46F, transparent: true, opacity: 0.55 }));
      pin.position.set(base.x, base.y + h / 2, base.z);
      pins.add(pin);
    });
    halo.visible = pins.visible = !ride;
    world.add(trackGroup);
  }
  buildTrack();

  // ---------- HTML labels ----------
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

  // ---------- camera rig: orbit around a target ----------
  // overview distance that fits the whole lap whatever the stage's shape
  const fitRadius = () => span * 1.2 * Math.max(1, 1.7 / Math.max(0.5, canvas.clientWidth / Math.max(1, canvas.clientHeight)));
  const rig = { target: new THREE.Vector3(cx, 0, -cy), theta: -0.6, phi: 0.95, radius: fitRadius() };
  let anim = null; // {from, to, t0, dur}
  const OVERVIEW = () => ({ target: new THREE.Vector3(cx, 0, -cy), theta: rig.theta, phi: 0.95, radius: fitRadius() });

  function applyRig() {
    const { target, theta, phi, radius } = rig;
    camera.position.set(target.x + radius * Math.sin(phi) * Math.sin(theta), target.y + radius * Math.cos(phi), target.z + radius * Math.sin(phi) * Math.cos(theta));
    camera.lookAt(target);
  }
  function flyTo(to, dur = 1100) {
    anim = { from: { target: rig.target.clone(), theta: rig.theta, phi: rig.phi, radius: rig.radius }, to, t0: performance.now(), dur: REDUCED ? 1 : dur };
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // pointer: drag to orbit, wheel / pinch to zoom
  const ptrs = new Map(); let lastPinch = 0; let interacted = false;
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); stopRide(); anim = null; interacted = true; });
  canvas.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      rig.theta -= (e.clientX - prev.x) * 0.006;
      rig.phi = Math.min(1.45, Math.max(0.12, rig.phi - (e.clientY - prev.y) * 0.005));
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
  function zoom(f) { rig.radius = Math.min(span * 4, Math.max(120, rig.radius * f)); }

  // ---------- corner selection ----------
  let selected = null;
  function selectCorner(n) {
    stopRide();
    const c = data.corners[n]; if (!c) return;
    selected = n;
    const p = pts[c.i], t = tangent(c.i);
    // look along the direction of travel, from behind and above
    flyTo({ target: P(p), theta: Math.atan2(-t.x, t.y) + Math.PI, phi: 0.9, radius: 520 });
    showCorner(c);
    markers.forEach((m) => m.el.classList.toggle("is-on", m.c.k === n));
    root.querySelectorAll(".cg-chip").forEach((ch) => ch.setAttribute("aria-pressed", String(+ch.dataset.n === n)));
    setProfileMarker(c.i);
  }
  function showCorner(c) {
    $(".cg-panel-corner").hidden = false;
    $(".cg-panel-intro").hidden = true;
    $(".cg-turn-n").textContent = c.t;
    $(".cg-turn-dir").textContent = c.dir_unsure ? "" : ordinalDir(c.dir);
    $(".cg-turn-elev").textContent = data.elevation === false ? "" : `About ${Math.round(c.elev)} m above sea level`;
    const next = data.corners[(c.k + 1) % data.corners.length];
    $(".cg-turn-next").textContent = `Next: Turn ${next.t}${next.dir_unsure ? "" : `, ${next.dir}`}`;
    // JP's own note on the corner, when he has written one
    const note = data.notes && data.notes[c.t];
    $(".cg-jp-note").hidden = !note;
    if (note) $(".cg-jp-note p").textContent = note;
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cg]"); if (!b) return;
    const a = b.dataset.cg;
    if (a === "overview") { stopRide(); selected = null; markers.forEach((m) => m.el.classList.remove("is-on")); root.querySelectorAll(".cg-chip").forEach((ch) => ch.setAttribute("aria-pressed", "false")); $(".cg-panel-corner").hidden = true; $(".cg-panel-intro").hidden = false; flyTo(OVERVIEW()); }
    if (a === "ride") ride ? stopRide() : startRide();
    if (a === "height") { EX = EX === 1 ? 10 : 1; b.setAttribute("aria-pressed", String(EX > 1)); b.querySelector("span").textContent = EX > 1 ? "×10" : "×1"; buildTrack(); }
    if (a === "corner") selectCorner(+b.dataset.n);
  });

  // ---------- ride the lap: onboard-style chase camera ----------
  const curv = pts.map((_, i) => { const a = tangent(i - 2 < 0 ? i - 2 + N : i - 2), b = tangent((i + 2) % N); return Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)); });
  function startRide() {
    anim = null; ride = { s: selected !== null ? data.corners[selected].i - 12 : 0, last: performance.now() };
    if (ride.s < 0) ride.s += N;
    root.classList.add("cg-riding");
    halo.visible = false; pins.visible = false;
    $(".cg-panel-corner").hidden = true; $(".cg-panel-intro").hidden = false;
    const btn = root.querySelector('[data-cg="ride"]'); btn.setAttribute("aria-pressed", "true"); btn.querySelector("span").textContent = "Stop";
  }
  function stopRide() {
    if (!ride) return; ride = null;
    root.classList.remove("cg-riding");
    halo.visible = true; pins.visible = true;
    const btn = root.querySelector('[data-cg="ride"]'); btn.setAttribute("aria-pressed", "false"); btn.querySelector("span").textContent = "Ride the lap";
    // hand the camera back to the orbit rig where the ride stopped
    const d = new THREE.Vector3(); camera.getWorldDirection(d);
    rig.target.copy(camera.position).addScaledVector(d, 300); rig.radius = 300;
    rig.theta = Math.atan2(camera.position.x - rig.target.x, camera.position.z - rig.target.z);
    rig.phi = Math.acos(Math.min(1, Math.max(-1, (camera.position.y - rig.target.y) / 300)));
  }
  const sample = (s) => { const i = Math.floor(s) % N, f = s - Math.floor(s); const a = P(pts[i]), b = P(pts[(i + 1) % N]); return a.lerp(b, f); };
  const ridePos = new THREE.Vector3(), rideLook = new THREE.Vector3();
  function stepRide(now) {
    const dt = Math.min(0.05, (now - ride.last) / 1000); ride.last = now;
    const i = Math.floor(ride.s) % N;
    // illustrative pace: quicker on straights, slower through corners (not real speed)
    const pace = 26 * (1 - Math.min(0.6, curv[i] * 3.2)); // points per second (10 m each)
    ride.s = (ride.s + pace * dt) % N;
    const eye = sample((ride.s - 3 + N) % N), look = sample((ride.s + 9) % N);
    eye.y += 9; look.y += 2;
    ridePos.lerp(eye, 0.2); rideLook.lerp(look, 0.2);
    camera.position.copy(ridePos); camera.lookAt(rideLook);
    setProfileMarker(Math.floor(ride.s));
    const next = data.corners.find((k) => k.i > ride.s) || data.corners[0];
    $(".cg-ride-next").textContent = `Next: Turn ${next.t}${next.dir_unsure ? "" : ` · ${next.dir}`}`;
  }

  // ---------- render loop ----------
  const v = new THREE.Vector3();
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  applyRig();
  ridePos.copy(camera.position); rideLook.copy(rig.target);
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) return;
    resize();
    if (ride) stepRide(now);
    else {
      if (anim) {
        const t = Math.min(1, (now - anim.t0) / anim.dur), e = ease(t);
        rig.target.lerpVectors(anim.from.target, anim.to.target, e);
        let dTheta = anim.to.theta - anim.from.theta; dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
        rig.theta = anim.from.theta + dTheta * e;
        rig.phi = anim.from.phi + (anim.to.phi - anim.from.phi) * e;
        rig.radius = anim.from.radius + (anim.to.radius - anim.from.radius) * e;
        if (t >= 1) anim = null;
      } else if (!interacted && !REDUCED && selected === null) rig.theta += 0.0006;
      applyRig();
      ridePos.copy(camera.position); const d = new THREE.Vector3(); camera.getWorldDirection(d); rideLook.copy(camera.position).addScaledVector(d, 100);
    }
    renderer.render(scene, camera);
    // project labels
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const place = (el, p3) => {
      v.copy(p3).project(camera);
      const show = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      el.style.opacity = show ? "" : "0"; el.style.pointerEvents = show ? "" : "none";
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
    };
    markers.forEach((m) => place(m.el, P(pts[m.c.i], 62)));
    place(sfLabel, P(pts[0], 14));
  }
  requestAnimationFrame(frame);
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
