/* ============================================================
   Season globe (season-<year>.html, section.sg)
   Every round on a dot globe, joined by arcs in race order.
   "Fly the season" travels round to round; a round chip or a
   drag turns it by hand. Data: data/season-<year>-globe.json and
   data/land-dots.json. Built only when the section nears the
   viewport; without WebGL the section keeps its static list.
   ============================================================ */
import * as THREE from "./vendor/three.module.min.js";

const root = document.querySelector("[data-season-globe]");
if (root) {
  const go = () => build(root).catch((e) => { console.warn("season globe:", e); root.classList.add("sg--off"); });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: "400px" });
    io.observe(root);
  } else go();
}

async function build(root) {
  const $ = (s) => root.querySelector(s);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [data, land] = await Promise.all([root.dataset.src, "data/land-dots.json"].map((u) => fetch(u).then((r) => r.json())));
  const S = data.rounds, LAND = land.dots, onboard = new Set((root.dataset.onboard || "").split(","));
  const cv = $("canvas");
  const R = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.outputColorSpace = THREE.SRGBColorSpace;
  root.classList.add("sg--live");
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x09080a);
  const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  const globe = new THREE.Group(); scene.add(globe);
  const v3 = (lat, lon, r = 1) => { const p = (90 - lat) * Math.PI / 180, t = (lon + 180) * Math.PI / 180; return new THREE.Vector3(-Math.sin(p) * Math.cos(t) * r, Math.cos(p) * r, Math.sin(p) * Math.sin(t) * r); };

  globe.add(new THREE.Mesh(new THREE.SphereGeometry(0.995, 64, 64), new THREE.MeshBasicMaterial({ color: 0x0d0c0f })));
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.09, 64, 64), new THREE.ShaderMaterial({
    transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec3 n; void main(){ n = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "varying vec3 n; void main(){ float i = pow(0.66 - dot(n, vec3(0,0,1.)), 4.0); gl_FragColor = vec4(0.85,0.66,0.33,1.)*i*0.9; }",
  }));
  scene.add(atmo);
  const dot = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.5, "rgba(255,255,255,.9)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const lp = new Float32Array(LAND.length / 2 * 3);
  for (let i = 0; i < LAND.length; i += 2) { const v = v3(LAND[i], LAND[i + 1], 1.001); lp.set([v.x, v.y, v.z], i / 2 * 3); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.BufferAttribute(lp, 3));
  globe.add(new THREE.Points(lg, new THREE.PointsMaterial({ color: 0xb3a487, size: 0.017, map: dot, transparent: true, depthWrite: false, alphaTest: 0.05 })));

  const P = S.map((o) => v3(o.lat, o.lon, 1.003));
  const mk = new THREE.Points(new THREE.BufferGeometry().setFromPoints(P), new THREE.PointsMaterial({ color: 0xe8c77e, size: 0.05, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  globe.add(mk);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffe2a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(0.16); globe.add(halo);
  const arcs = []; let total = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], ang = a.angleTo(b); total += ang * 6371;
    const mid = a.clone().add(b).normalize().multiplyScalar(1.02 + ang * 0.22);
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b), g = new THREE.BufferGeometry().setFromPoints(curve.getPoints(80));
    globe.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xd9b26a, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false })));
    g.setDrawRange(0, 0); arcs.push({ curve, g });
  }
  // great-circle distance between consecutive circuits: an estimate, not the teams' routes
  $("[data-sg-km]").textContent = "≈" + Math.round(total / 1000) + "k km";
  const comet = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); comet.scale.setScalar(0.07); globe.add(comet);

  const list = $("[data-sg-list]"), btns = [...list.querySelectorAll("button")];
  const fly = $("[data-sg-fly]"), card = $("[data-sg-card]"), tag = $("[data-sg-tag]");
  list.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { touring = false; fly.textContent = "Fly the season"; focus(+b.dataset.i); } });
  const fmt = (a, b) => { const o = { day: "numeric", month: "short" }; return new Date(a + "T12:00").toLocaleDateString("en-GB", o) + " – " + new Date(b + "T12:00").toLocaleDateString("en-GB", o); };
  let cur = -1, rx = 0.35, ry = 0, trx = 0.35, tgy = 0, flightFrom = -1, flightT = 1, touring = false, tourAt = 0;
  function focus(i, flying) {
    const o = S[i]; cur = i;
    const v = v3(o.lat, o.lon); let t = Math.atan2(-v.x, v.z); while (t - ry > Math.PI) t -= 2 * Math.PI; while (t - ry < -Math.PI) t += 2 * Math.PI;
    tgy = t; trx = Math.atan2(v.y, Math.hypot(v.x, v.z)) * 0.85;
    flightFrom = flying ? i - 1 : -1; flightT = flying ? 0 : 1;
    btns.forEach((b, k) => b.setAttribute("aria-pressed", k === i));
    list.scrollTo({ left: btns[i].offsetLeft - list.clientWidth / 2 + btns[i].offsetWidth / 2, behavior: reduce ? "auto" : "smooth" });
    card.classList.add("sg-card--hide");
    setTimeout(() => {
      $("[data-sg-r]").textContent = "Round " + String(o.r).padStart(2, "0"); $("[data-sg-gp]").textContent = o.gp; $("[data-sg-c]").textContent = o.circuit;
      const pts = []; for (let k = 0; k < o.pts.length; k += 2) pts.push(o.pts[k] * 100 + " " + -o.pts[k + 1] * 100);
      const path = $("[data-sg-path]"); path.setAttribute("d", "M" + pts.join("L") + "Z"); const L = path.getTotalLength();
      path.style.transition = "none"; path.style.strokeDasharray = L; path.style.strokeDashoffset = reduce ? 0 : L; path.getBoundingClientRect();
      path.style.transition = "stroke-dashoffset 1.6s cubic-bezier(.3,.7,.2,1)"; path.style.strokeDashoffset = 0;
      $("[data-sg-facts]").innerHTML = [["Length", o.km && o.km + " km"], ["Corners", o.turns], ["Laps", o.laps]].filter((f) => f[1]).map((f) => `<div>${f[0]}<b>${f[1]}</b></div>`).join("");
      $("[data-sg-when]").textContent = fmt(o.date, o.end);
      const g = $("[data-sg-guide]"); g.hidden = !o.guide; if (o.guide) { g.href = `circuit-guide-${o.guide}.html`; g.textContent = onboard.has(o.guide) ? "3D guide + JP's onboard lap →" : "Open the 3D guide →"; }
      card.classList.remove("sg-card--hide");
    }, 320);
  }
  fly.addEventListener("click", () => {
    touring = !touring; fly.textContent = touring ? "Pause" : "Fly the season";
    if (touring) { if (cur >= S.length - 1 || cur < 0) { arcs.forEach((a) => a.g.setDrawRange(0, 0)); focus(0); } tourAt = performance.now(); }
  });

  let drag = null;
  cv.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointermove", (e) => { if (!drag) return; tgy += (e.clientX - drag[0]) * 0.006; trx = Math.max(-1.2, Math.min(1.2, trx + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; });
  addEventListener("pointerup", () => { drag = null; });
  let W = 0, H = 0;
  function size() {
    W = cv.clientWidth; H = cv.clientHeight; R.setSize(W, H, false); cam.aspect = W / H;
    const narrow = W < 860; cam.position.set(0, 0, narrow ? 4.1 : 4.6); cam.updateProjectionMatrix();
    const x = narrow ? 0 : 0.15, y = 0; globe.position.set(x, y, 0); atmo.position.set(x, y, 0);
  }
  new ResizeObserver(size).observe(cv); size();

  // pause the loop while the section is off screen
  let visible = true;
  new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) requestAnimationFrame(loop); }).observe(root);
  const clock = new THREE.Clock(), tmp = new THREE.Vector3();
  function loop() {
    if (!visible) { clock.getDelta(); return; }
    const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
    if (!drag && cur < 0 && !reduce) tgy += dt * 0.08;
    rx += (trx - rx) * 0.05; ry += (tgy - ry) * 0.05; globe.rotation.set(rx, ry, 0);
    arcs.forEach((a, k) => { if (k < cur - 1 || (k === cur - 1 && flightFrom < 0)) a.g.setDrawRange(0, 81); else if (k >= cur) a.g.setDrawRange(0, 0); });
    if (flightFrom >= 0 && cur > 0) {
      flightT = Math.min(1, flightT + dt / (reduce ? 0.01 : 1.6)); const a = arcs[cur - 1], e = flightT < 0.5 ? 2 * flightT * flightT : 1 - (-2 * flightT + 2) ** 2 / 2;
      a.g.setDrawRange(0, Math.round(e * 81)); comet.visible = flightT < 1; a.curve.getPoint(e, comet.position);
    } else comet.visible = false;
    halo.visible = cur >= 0; if (cur >= 0) { halo.position.copy(P[cur]).multiplyScalar(1.01); halo.material.opacity = 0.7 + Math.sin(t * 4) * 0.3; }
    if (touring && performance.now() - tourAt > 3400) { tourAt = performance.now(); if (cur < S.length - 1) focus(cur + 1, true); else { touring = false; fly.textContent = "Fly it again"; } }
    if (cur >= 0) { tmp.copy(P[cur]).applyMatrix4(globe.matrixWorld); const facing = tmp.clone().sub(cam.position).dot(tmp) < 0; tmp.project(cam);
      tag.style.left = cv.offsetLeft + (tmp.x * 0.5 + 0.5) * W + "px"; tag.style.top = cv.offsetTop + (-tmp.y * 0.5 + 0.5) * H + "px"; tag.textContent = S[cur].loc; tag.style.opacity = facing ? 1 : 0; }
    R.render(scene, cam); requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
