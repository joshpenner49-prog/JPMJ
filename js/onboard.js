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
    // a streamed lap (data-hls) is attached (playlist only, a few KB) as the player nears the
    // screen, so the video's own controls work from the start; the picture itself only loads
    // on the first play or seek, never on page load
    let ready = null, pending = null;
    const attach = () => video._obAttach || (video._obAttach = attachStream(video));
    if (video.dataset.hls && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); attach(); } }, { rootMargin: "600px" });
      io.observe(video);
    } else if (video.dataset.hls) attach();
    const ensure = () => ready || (ready = attach().then(() => { if (video._obStart) video._obStart(); }).then(() => new Promise((res) => {
      if (video.readyState >= 1) return res();
      video.addEventListener("loadedmetadata", () => res(), { once: true });
    })).then(() => { if (pending != null) { video.currentTime = pending; pending = null; } }));
    // the video's own play button, pressed before the stream is attached
    if (video.dataset.hls) video.addEventListener("play", () => { if (!ready) ensure().then(() => video.play()).catch(() => {}); });
    // a click on the picture before anything is attached (some browsers grey the controls out)
    if (video.dataset.hls) video.addEventListener("pointerdown", () => { if (!ready) ensure(); });
    return {
      ready: Promise.resolve(),
      loaded: () => true,
      time: () => (pending != null ? pending : video.currentTime),
      paused: () => video.paused || video.ended,
      play: () => ensure().then(() => video.play()).catch(() => {}),
      pause: () => video.pause(),
      seek: (t) => { if (video.readyState >= 1) { video.currentTime = t; return Promise.resolve(); } pending = t; return ensure(); },
      frame: (fn) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(fn) : requestAnimationFrame(fn)),
    };
  }
  // HLS: Safari plays it natively; other browsers get hls.js (vendored, loaded on demand)
  let hlsLib = null;
  function attachStream(video) {
    const url = video.dataset.hls;
    if (!url) return Promise.resolve();
    // hls.js (Media Source) first wherever the browser has it: Chrome's newer built-in HLS can
    // play the sound while the picture stays frozen until full screen. Built-in HLS only where
    // there is no Media Source (older iPhones), which is Safari's own, reliable player.
    const mse = !!(window.ManagedMediaSource || window.MediaSource);
    const native = () => { video.preload = "none"; video.src = url; video._obStart = () => { video.preload = "auto"; }; };
    if (!mse && video.canPlayType("application/vnd.apple.mpegurl")) { native(); return Promise.resolve(); }
    hlsLib = hlsLib || new Promise((res, rej) => {
      const sc = document.createElement("script"); sc.src = "js/vendor/hls.light.min.js";
      sc.onload = () => res(window.Hls); sc.onerror = rej; document.head.appendChild(sc);
    });
    return hlsLib.then((Hls) => {
      if (!Hls || !Hls.isSupported()) { native(); return; }
      const h = new Hls({ maxBufferLength: 20, autoStartLoad: false });
      h.loadSource(url); h.attachMedia(video);
      let started = false;
      video._obStart = () => { if (!started) { started = true; h.startLoad(-1); } };
      video.addEventListener("play", video._obStart);
    }).catch(() => native());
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
      loaded: () => !!yt,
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

    // run-up to a corner: 2.5 s, but never back past the previous corner's stop (Jeddah's come close together)
    const leadIn = (k) => {
      const i = corners.indexOf(k), prev = i > 0 ? corners[i - 1].t + 0.05 : 0;
      return Math.max(0, prev, k.t - 2.5);
    };
    let last = 0, looping = false;
    // aim: a corner picked on the map / 3D, where the lap stops once even with "Stop at each corner" off.
    // hl: the corner whose button stays lit after a jump, until the car reaches it.
    let aim = null, hl = null;
    const stage = $(".cg-ob-stage"), again = $(".cg-ob-again");
    stage.classList.add("is-idle");            // the poster shows clean; the track map joins when the lap plays
    again.addEventListener("click", () => { again.hidden = true; hl = null; Promise.resolve(player.seek(0)).then(() => { last = 0; player.play(); }); });
    const hooks = {
      onPlay: () => { stage.classList.remove("is-idle"); again.hidden = true; if (!card.hidden) hideCard(); if (!looping) { looping = true; player.frame(loop); } },
      onEnded: () => { hideCard(); again.hidden = false; },
      onSeek: () => { last = player.time(); tick(); },
    };
    const yt = $(".cg-ob-yt");
    const player = yt ? youtubePlayer(yt, yt.dataset.yt, hooks) : filePlayer($("video.cg-ob-video"), hooks);

    const chips = corners.map((k) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cg-chip";
      b.innerHTML = `<b>T${k.label}</b>${k.c.dir_unsure ? "" : `<span>${k.c.dir === "left" ? "L" : "R"}</span>`}`;
      b.setAttribute("aria-label", `Play from Turn ${k.label}${(cd.corner_names || {})[k.label] ? `, ${cd.corner_names[k.label]}` : ""}`);
      b.addEventListener("click", () => {
        hideCard();
        const t0 = leadIn(k); hl = k; aim = null;
        Promise.resolve(player.seek(t0)).then(() => { last = t0; player.play(); });
      });
      chipsBox.appendChild(b);
      return b;
    });

    function gearText(k) {
      const g = ob.gears && ob.gears[k.label];
      return g ? `${g}${["", "st", "nd", "rd"][g] || "th"} gear · ${g <= 3 ? "low" : g <= 5 ? "medium" : "high"} speed` : "";
    }
    function showCard(k, quiet) {
      card.querySelector(".cg-ob-n").textContent = k.label;
      const nm = card.querySelector(".cg-ob-name"), cname = (cd.corner_names || {})[k.label];
      if (nm) { nm.hidden = !cname; nm.textContent = cname || ""; }
      card.querySelector(".cg-ob-dir").textContent = k.c.dir_unsure ? "" : (k.c.dir === "left" ? "Left-hander" : "Right-hander");
      // gear from JP's lap; speed type by a fixed rule: 2nd-3rd low, 4th-5th medium, 6th+ high
      const gp = card.querySelector(".cg-ob-gear");
      gp.hidden = !gearText(k); gp.textContent = gearText(k);
      const note = cd.notes && cd.notes[k.label];
      const p = card.querySelector(".cg-ob-note");
      p.hidden = !note; if (note) p.textContent = note;
      card.hidden = false;
      if (!quiet) card.querySelector("button").focus({ preventScroll: true });
    }
    function hideCard() { card.hidden = true; }
    card.querySelector("button").addEventListener("click", () => { hideCard(); player.play(); });

    function tick() {
      const t = player.time();
      // stop at a corner the car has just reached; a jump (seek, scrub) never stops
      if (!player.paused() && t > last && t - last < 0.6) {
        const k = corners.find((q) => q.t > last && q.t <= t);
        if (k && (stopBox.checked || k === aim)) { player.pause(); player.seek(k.t); last = k.t; aim = null; showCard(k); }
        else last = t;
      } else last = t;
      if (aim && last > aim.t + 0.1) aim = null;
      if (hl && last >= hl.t - 0.01) hl = null;
      const f = frac(last);
      window.dispatchEvent(new CustomEvent("cg:onboard", { detail: { f } }));
      let on = -1; corners.forEach((k, i) => { if (k.t <= last + 0.05) on = i; });
      if (hl) on = corners.indexOf(hl);
      chips.forEach((b, i) => b.setAttribute("aria-pressed", String(i === on)));
    }
    // With an onboard lap, it replaces the 3D ride-along: "Ride the lap" and every corner pick
    // (track map, 3D markers, corner buttons) take you to the onboard. The 3D and map stay free to explore.
    function goTo(k) {
      box.scrollIntoView({ behavior: "smooth", block: "start" });
      hideCard();
      const t0 = k ? leadIn(k) : 0; aim = k; hl = k; again.hidden = true;
      Promise.resolve(player.seek(t0)).then(() => { last = t0; player.play(); });
    }
    const byIndex = (n) => { const c = cd.corners[n]; return c && corners.find((k) => k.c === c); };
    window.addEventListener("cg:selected", (e) => {
      const k = e.detail.k == null ? null : byIndex(e.detail.k);
      if (!k) return;
      goTo(k);
      panelGear(k);
    });
    // runs before the 3D guide's own Ride handler (capture on window)
    window.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest('[data-cg="ride"]');
      if (!b) return;
      e.preventDefault(); e.stopImmediatePropagation();
      goTo(null);
    }, true);
    document.querySelectorAll('[data-cg="ride"]').forEach((b) => b.setAttribute("aria-label", "Ride the lap: play JP's onboard lap"));
    // the corner panel shows JP's gear for the picked corner
    function panelGear(k) {
      const panel = document.querySelector(".cg-panel-corner"); if (!panel) return;
      let gp = panel.querySelector(".cg-ob-pgear");
      if (!gp) { gp = document.createElement("p"); gp.className = "cg-ob-pgear"; panel.appendChild(gp); }
      gp.hidden = !gearText(k); gp.textContent = gearText(k) ? `${gearText(k)} in JP's lap` : "";
    }
    function loop() { tick(); if (!player.paused()) player.frame(loop); else looping = false; }
    box.hidden = false;
    // #onboard deep link (calendar cards, social posts): the section only appears once the lap data has loaded
    const toHash = () => { if (location.hash === "#onboard") requestAnimationFrame(() => box.scrollIntoView({ block: "start" })); };
    toHash(); window.addEventListener("hashchange", toHash);
  }
})();
