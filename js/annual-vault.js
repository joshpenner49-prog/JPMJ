/* ============================================================
   The vault (the-annual.html, section.an-vault)
   The Annual as a 3D book under a spotlight. It turns in the
   light (pointer or drag), then as the section scrolls past it
   settles flat, opens and turns real pages from the print file,
   and closes again for the buy button. The pages are small
   (640 px) previews, not a readable copy.
   Built only when the section nears the viewport; without
   WebGL, or with reduced motion, the section keeps its static
   cover image and captions.
   ============================================================ */
import * as THREE from "./vendor/three.module.min.js";

const root = document.querySelector("[data-annual-vault]");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (root && !reduce) {
  const go = () => build(root).catch((e) => { console.warn("annual vault:", e); });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: "600px" });
    io.observe(root);
  } else go();
}

async function build(root) {
  const dir = root.dataset.dir, pages = root.dataset.pages.split(",");
  const cv = root.querySelector("canvas");
  const R = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.shadowMap.enabled = true;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x070607);
  scene.fog = new THREE.Fog(0x070607, 6, 14);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  scene.add(new THREE.AmbientLight(0xffffff, 0.12));
  const spot = new THREE.SpotLight(0xfff1d6, 60, 14, 0.42, 0.55, 1.4); spot.position.set(0.6, 5.5, 3.2); spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024); scene.add(spot); scene.add(spot.target);
  const rim = new THREE.PointLight(0xd9b26a, 14, 8); rim.position.set(-2.4, 0.8, -1.6); scene.add(rim);
  const fill = new THREE.PointLight(0x8aa0ff, 2.5, 8); fill.position.set(2.6, -0.5, 2.5); scene.add(fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x0c0a0b, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.25; floor.receiveShadow = true; scene.add(floor);

  const TL = new THREE.TextureLoader();
  const tex = (u) => new Promise((res, rej) => TL.load(u, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));
  const W = 1.0, H = 1.41, D = 0.11;  // portrait, like the A4 print
  const [cover, last, ...P] = await Promise.all([tex(`${dir}/cover-tex.jpg`), tex(`${dir}/${root.dataset.last}.jpg`), ...pages.map((p) => tex(`${dir}/${p}.jpg`))]);
  root.classList.add("an-vault--live");

  const book = new THREE.Group(); scene.add(book);
  const paper = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.85 });
  const board = new THREE.MeshStandardMaterial({ color: 0x0d0c0e, roughness: 0.5, metalness: 0.2 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a14f, roughness: 0.32, metalness: 1 });
  const ec = document.createElement("canvas"); ec.width = 8; ec.height = 256; const g = ec.getContext("2d");
  for (let y = 0; y < 256; y++) { const v = 228 + ((y * 37) % 20); g.fillStyle = `rgb(${v},${v - 4},${v - 12})`; g.fillRect(0, y, 8, 1); }
  const edgeT = new THREE.CanvasTexture(ec); edgeT.colorSpace = THREE.SRGBColorSpace;
  const edge = new THREE.MeshStandardMaterial({ map: edgeT, roughness: 0.9 });
  const block = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, H - 0.03, D - 0.03), [edge, board, edge, edge, new THREE.MeshStandardMaterial({ map: last, roughness: 0.85 }), paper]);
  block.position.set((W - 0.02) / 2, 0, 0); block.castShadow = block.receiveShadow = true; book.add(block);
  const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.012), board); back.position.set(W / 2, 0, -D / 2); back.castShadow = true; book.add(back);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.02, H, D + 0.012), gold); spine.position.set(-0.005, 0, 0); book.add(spine);

  // leaves that turn: the cover, then pairs of real pages; each bends as it turns
  const SEG = 24, leaves = [];
  function leaf(front, backT, z, isCover) {
    const geo = new THREE.PlaneGeometry(W, H, SEG, 1); geo.translate(W / 2, 0, 0);
    const base = geo.attributes.position.array.slice();
    const fm = new THREE.MeshStandardMaterial({ map: front, roughness: isCover ? 0.45 : 0.8, metalness: isCover ? 0.1 : 0, side: THREE.FrontSide });
    const bt = backT ? backT.clone() : null; if (bt) { bt.wrapS = THREE.RepeatWrapping; bt.repeat.x = -1; bt.needsUpdate = true; }
    const bm = new THREE.MeshStandardMaterial({ map: bt, color: bt ? 0xffffff : 0xf4efe4, roughness: 0.85, side: THREE.BackSide });
    const grp = new THREE.Group(); grp.position.z = z;
    const a = new THREE.Mesh(geo, fm), b = new THREE.Mesh(geo, bm); a.castShadow = true; grp.add(a, b); book.add(grp);
    leaves.push({ geo, base, grp, z });
  }
  leaf(cover, null, D / 2 + 0.006, true);
  for (let i = 0; i < P.length; i += 2) leaf(P[i], P[i + 1], D / 2 - 0.012 - i * 0.0012, false);
  function bend(L, turn) {
    const pos = L.geo.attributes.position.array, ang = turn * Math.PI, curl = Math.sin(turn * Math.PI) * 0.9;
    for (let k = 0; k < pos.length; k += 3) {
      const x = L.base[k], u = x / W, a = ang + curl * u * u * (turn < 0.5 ? 1 : -1) * 0.6;
      pos[k] = Math.cos(a) * x * (1 - 0.04 * Math.sin(turn * Math.PI)); pos[k + 2] = Math.sin(a) * x; pos[k + 1] = L.base[k + 1];
    }
    L.geo.attributes.position.needsUpdate = true; L.geo.computeVertexNormals();
  }

  // gold dust drifting up through the light
  const n = 700, dp = new Float32Array(n * 3), sp = new Float32Array(n);
  for (let i = 0; i < n; i++) { dp[i * 3] = (Math.random() - 0.5) * 6; dp[i * 3 + 1] = Math.random() * 4 - 1.4; dp[i * 3 + 2] = (Math.random() - 0.5) * 5; sp[i] = 0.2 + Math.random(); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(dp, 3));
  scene.add(new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xe8c77e, size: 0.018, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending })));

  let mx = 0, my = 0, tmx = 0, tmy = 0, drag = null, spin = 0, tspin = 0;
  root.addEventListener("pointermove", (e) => { tmx = e.clientX / innerWidth - 0.5; tmy = e.clientY / innerHeight - 0.5; if (drag != null) { tspin += (e.clientX - drag) * 0.008; drag = e.clientX; } });
  cv.addEventListener("pointerdown", (e) => { drag = e.clientX; }); addEventListener("pointerup", () => { drag = null; });
  const caps = [...root.querySelectorAll("[data-at]")].map((el) => ({ el, a: +el.dataset.at, b: +el.dataset.to }));
  function progress() { const r = root.getBoundingClientRect(), span = root.offsetHeight - innerHeight; return span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0; }
  function size() { const w = cv.clientWidth, h = cv.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  new ResizeObserver(size).observe(cv); size();
  const clamp = (x) => Math.min(1, Math.max(0, x)), ease = (x) => x * x * (3 - 2 * x);

  let visible = true, sp0 = 0;
  new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) requestAnimationFrame(loop); }).observe(root);
  const clock = new THREE.Clock();
  function loop() {
    if (!visible) return;
    const t = clock.getElapsedTime();
    mx += (tmx - mx) * 0.06; my += (tmy - my) * 0.06; spin += (tspin - spin) * 0.08; tspin *= 0.985;
    sp0 += (progress() - sp0) * 0.08; const s = sp0;
    const settle = ease(clamp(s / 0.22)), narrow = cv.clientWidth < 760;
    book.rotation.y = (1 - settle) * (-0.55 + Math.sin(t * 0.4) * 0.12 + mx * 0.6 + spin) + settle * (mx * 0.15 + spin * 0.3);
    book.rotation.x = (1 - settle) * (0.05 + my * 0.25) + settle * (-1.0 + my * 0.12);
    book.position.y = (1 - settle) * (Math.sin(t * 0.9) * 0.04 + 0.05) + settle * -0.15;
    const open = ease(clamp((s - 0.15) / 0.12)), closing = ease(clamp((s - 0.86) / 0.1));
    book.position.x = narrow ? (-W / 2) * (1 - open) + closing * (-W / 2) : (0.25 - W / 2) * (1 - open) + closing * (-1.05);
    cam.position.set(0, 0.25 + settle * 1.5, (narrow ? 6.2 : 4.6) + settle * (narrow ? 2.9 : 0.9));
    cam.lookAt(0, -0.1 - settle * 0.55 + (narrow ? settle * -0.35 : 0), 0);
    leaves.forEach((L, i) => {
      const a = 0.18 + i * 0.13, turn = ease(clamp((s - a) / 0.1)) * (1 - closing);
      bend(L, turn); L.grp.position.z = turn > 0.5 ? -D / 2 + 0.02 + i * 0.0025 : L.z;
    });
    const pa = dg.attributes.position.array;
    for (let i = 0; i < n; i++) { pa[i * 3 + 1] += 0.0016 * sp[i]; pa[i * 3] += Math.sin(t + i) * 0.0006; if (pa[i * 3 + 1] > 2.6) pa[i * 3 + 1] = -1.4; }
    dg.attributes.position.needsUpdate = true;
    spot.position.x = 0.6 + mx * 1.2;
    caps.forEach((c) => { const on = s >= c.a && s < c.b; c.el.classList.toggle("on", on); });
    R.render(scene, cam); requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
