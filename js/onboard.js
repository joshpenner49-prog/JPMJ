/* ============================================================
   ONBOARD LAP (circuit-guide-*.html, when data/onboard/<id>.json exists)
   JP's own recorded lap, with a button per corner, an optional stop at
   each corner (showing JP's note when there is one) and a marker that
   follows the lap on the 3D model and the elevation profile.

   data/onboard/<id>.json:
     video   { src, poster }        the clip, served from this site
     line    [start, end]           seconds when the car crosses the line
     corners { "<label>": seconds } the moment each corner is reached
     game, mode, camera             how it was recorded (shown on the page)
   Position between corners is interpolated from those times, so the
   marker is approximate; the corner stops are exact.
   ============================================================ */
(function () {
  const box = document.querySelector("[data-onboard]");
  const guide = document.querySelector("[data-circuit-guide]");
  if (!box || !guide) return;
  const $ = (s) => box.querySelector(s);
  const video = $(".cg-ob-video");
  const card = $(".cg-ob-card");
  const chipsBox = $(".cg-ob-chips");
  const stopBox = $(".cg-ob-stop");

  Promise.all([fetch(box.dataset.onboard).then((r) => r.json()), fetch(guide.dataset.circuitGuide).then((r) => r.json())])
    .then(([ob, cd]) => init(ob, cd))
    .catch(() => { box.hidden = true; });

  function init(ob, cd) {
    const L = cd.outline_length_m;
    const corners = cd.corners
      .map((c) => ({ c, label: c.label || String(c.n), t: ob.corners[c.label || String(c.n)] }))
      .filter((k) => typeof k.t === "number")
      .sort((a, b) => a.t - b.t);
    // time -> fraction of the lap, through the line and every corner
    const knots = [[ob.line[0], 0], ...corners.map((k) => [k.t, k.c.at_m / L]), [ob.line[1], 1]];
    const frac = (t) => {
      if (t <= knots[0][0]) return 0;
      for (let i = 1; i < knots.length; i++) if (t <= knots[i][0]) {
        const [t0, f0] = knots[i - 1], [t1, f1] = knots[i];
        return f0 + ((t - t0) / Math.max(1e-6, t1 - t0)) * (f1 - f0);
      }
      return 1;
    };

    const chips = corners.map((k) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cg-chip";
      b.innerHTML = `<b>T${k.label}</b>${k.c.dir_unsure ? "" : `<span>${k.c.dir === "left" ? "L" : "R"}</span>`}`;
      b.setAttribute("aria-label", `Play from Turn ${k.label}`);
      b.addEventListener("click", () => {
        hideCard();
        video.currentTime = Math.max(0, k.t - 2.5);
        video.play().catch(() => {});
      });
      chipsBox.appendChild(b);
      return b;
    });

    let last = video.currentTime;
    function showCard(k) {
      card.querySelector(".cg-ob-n").textContent = k.label;
      card.querySelector(".cg-ob-dir").textContent = k.c.dir_unsure ? "" : (k.c.dir === "left" ? "Left-hander" : "Right-hander");
      const note = cd.notes && cd.notes[k.label];
      const p = card.querySelector(".cg-ob-note");
      p.hidden = !note; if (note) p.textContent = note;
      card.hidden = false;
      card.querySelector("button").focus({ preventScroll: true });
    }
    function hideCard() { card.hidden = true; }
    card.querySelector("button").addEventListener("click", () => { hideCard(); video.play().catch(() => {}); });

    function tick() {
      const t = video.currentTime;
      // stop at a corner the car has just reached (not ones skipped over by seeking)
      if (stopBox.checked && !video.paused && t > last && t - last < 0.6) {
        const k = corners.find((q) => q.t > last && q.t <= t);
        if (k) { video.pause(); video.currentTime = k.t; last = k.t; showCard(k); }
      }
      last = video.currentTime;
      const f = frac(last);
      window.dispatchEvent(new CustomEvent("cg:onboard", { detail: { f } }));
      let on = -1; corners.forEach((k, i) => { if (k.t <= last + 0.05) on = i; });
      chips.forEach((b, i) => b.setAttribute("aria-pressed", String(i === on)));
    }
    const loop = () => { tick(); if (!video.paused && !video.ended) schedule(); };
    const schedule = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop));
    video.addEventListener("play", () => { if (!card.hidden) hideCard(); schedule(); });
    video.addEventListener("seeked", () => { last = video.currentTime; tick(); });
    video.addEventListener("ended", hideCard);
    box.hidden = false;
  }
})();
