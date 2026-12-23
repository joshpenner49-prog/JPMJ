/* ============================================================
   ONBOARD LAP (circuit-guide-*.html, when data/onboard/<id>.json exists)
   JP's own recorded lap, with a button per corner, an optional stop at
   each corner (showing JP's note when there is one) and a marker that
   follows the lap on the track map, the 3D model and the elevation profile.

   data/onboard/<id>.json:
     video   { youtube: "<id>" }    the lap on YouTube (loaded only when the
             or { src, poster }     visitor presses play), or a clip on this site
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
  const card = $(".cg-ob-card");
  const chipsBox = $(".cg-ob-chips");
  const stopBox = $(".cg-ob-stop");

  Promise.all([fetch(box.dataset.onboard).then((r) => r.json()), fetch(guide.dataset.circuitGuide).then((r) => r.json())])
    .then(([ob, cd]) => init(ob, cd))
    .catch(() => { box.hidden = true; });

  /* ---------- players: one interface for a site clip and a YouTube video ---------- */
  // { ready: Promise, time(), paused(), play(), pause(), seek(t) } plus onPlay / onEnded hooks
  function filePlayer(video, hooks) {
    video.addEventListener("play", hooks.onPlay);
    video.addEventListener("ended", hooks.onEnded);
    video.addEventListener("seeked", hooks.onSeek);
    return {
      ready: Promise.resolve(),
      time: () => video.currentTime,
      paused: () => video.paused || video.ended,
      play: () => video.play().catch(() => {}),
      pause: () => video.pause(),
      seek: (t) => { video.currentTime = t; },
      frame: (fn) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(fn) : requestAnimationFrame(fn)),
    };
  }
  let ytApi = null;
  const loadYT = () => ytApi || (ytApi = new Promise((res, rej) => {
    if (window.YT && window.YT.Player) return res(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) prev(); res(window.YT); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api"; s.onerror = rej;
    document.head.appendChild(s);
  }));
  function youtubePlayer(slot, id, hooks) {
    let yt = null, state = -1, readyRes;
    const ready = new Promise((r) => { readyRes = r; });
    const go = slot.querySelector(".cg-ob-ytgo");
    const start = () => {
      if (yt) return ready;
      go.disabled = true; go.classList.add("is-loading");
      const mount = document.createElement("div"); slot.appendChild(mount);
      loadYT().then((YT) => {
        yt = new YT.Player(mount, {
          host: "https://www.youtube-nocookie.com", videoId: id,
          playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
          events: {
            onReady: () => { go.remove(); readyRes(); },
            onStateChange: (e) => {
              const was = state; state = e.data;
              if (state === 1 && was !== 1) hooks.onPlay();
              if (state === 0) hooks.onEnded();
            },
          },
        });
      }).catch(() => { go.disabled = false; go.classList.remove("is-loading"); go.querySelector("span").textContent = "YouTube could not be reached"; });
      return ready;
    };
    go.addEventListener("click", () => start().then(() => yt.playVideo()));
    return {
      get ready() { return start(); },
      time: () => (yt && yt.getCurrentTime ? yt.getCurrentTime() : 0),
      paused: () => state !== 1,
      play: () => start().then(() => yt.playVideo()),
      pause: () => { if (yt) yt.pauseVideo(); },
      seek: (t) => start().then(() => yt.seekTo(t, true)),
      frame: (fn) => requestAnimationFrame(fn),
    };
  }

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

    let last = 0, looping = false;
    const hooks = {
      onPlay: () => { if (!card.hidden) hideCard(); if (!looping) { looping = true; player.frame(loop); } },
      onEnded: () => hideCard(),
      onSeek: () => { last = player.time(); tick(); },
    };
    const yt = $(".cg-ob-yt");
    const player = yt ? youtubePlayer(yt, yt.dataset.yt, hooks) : filePlayer($("video.cg-ob-video"), hooks);

    const chips = corners.map((k) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cg-chip";
      b.innerHTML = `<b>T${k.label}</b>${k.c.dir_unsure ? "" : `<span>${k.c.dir === "left" ? "L" : "R"}</span>`}`;
      b.setAttribute("aria-label", `Play from Turn ${k.label}`);
      b.addEventListener("click", () => {
        hideCard();
        Promise.resolve(player.seek(Math.max(0, k.t - 2.5))).then(() => { last = Math.max(0, k.t - 2.5); player.play(); });
      });
      chipsBox.appendChild(b);
      return b;
    });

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
    card.querySelector("button").addEventListener("click", () => { hideCard(); player.play(); });

    function tick() {
      const t = player.time();
      // stop at a corner the car has just reached; a jump (seek, scrub) never stops
      if (stopBox.checked && !player.paused() && t > last && t - last < 0.6) {
        const k = corners.find((q) => q.t > last && q.t <= t);
        if (k) { player.pause(); player.seek(k.t); last = k.t; showCard(k); }
        else last = t;
      } else last = t;
      const f = frac(last);
      window.dispatchEvent(new CustomEvent("cg:onboard", { detail: { f } }));
      let on = -1; corners.forEach((k, i) => { if (k.t <= last + 0.05) on = i; });
      chips.forEach((b, i) => b.setAttribute("aria-pressed", String(i === on)));
    }
    function loop() { tick(); if (!player.paused()) player.frame(loop); else looping = false; }
    box.hidden = false;
  }
})();
