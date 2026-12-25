/* ============================================================
   Homepage: the Next race hero and the door intro.

   Next race (section.nr): the next round on the 2027 calendar
   (data/season-2027-globe.json), its real outline drawing itself
   in gold with a light lapping it, and a countdown. When the
   round is the one the countdown strip is set up for, the hero
   uses the strip's session times (and says "Live now" while one
   runs); otherwise it counts whole days to the first day of the
   weekend. The page ships with Bahrain filled in, so it reads
   fine without JavaScript.

   The door (once a day, first visit only): the insignia alone in
   the dark. A swipe, scroll, tap or key press and it rushes
   forward while its octagon opens onto the page. Skipped with
   reduced motion, on deep links (#…), for automated browsers
   and after the first time each day (?door=1 forces it). "Skip" is always there.
   ============================================================ */
(function () {
  var reduce = false;
  try { reduce = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}

  /* ---------------- the door ---------------- */
  var KEY = "jpmj-door", today = new Date().toISOString().slice(0, 10), seen = null;
  try { seen = localStorage.getItem(KEY); } catch (e) {}
  var root = document.documentElement;
  if (root.classList.contains("door-pending")) {
    var force = /[?&]door=1/.test(location.search);
    if (!force && (reduce || location.hash || seen === today || navigator.webdriver)) root.classList.remove("door-pending");
    else door();
  }

  function door() {
    var OCT = [[17.5, 8.5], [82.5, 8.5], [91.5, 17.5], [91.5, 82.5], [82.5, 91.5], [17.5, 91.5], [8.5, 82.5], [8.5, 17.5]];
    var el = document.createElement("div");
    el.className = "door"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "JP Motorsport Journal");
    el.innerHTML = '<div class="door-glow"></div>' +
      '<button class="door-badge" type="button" aria-label="Enter the site"><span data-insignia data-size="300" data-theme="light" data-decorative></span></button>' +
      '<p class="door-word">JP MOTORSPORT JOURNAL · EST. 2026</p>' +
      '<p class="door-hint">' + (matchMedia("(pointer: coarse)").matches ? "SWIPE TO ENTER" : "SCROLL OR CLICK TO ENTER") + '</p>' +
      '<button class="door-skip" type="button">Skip</button>';
    document.body.appendChild(el);
    root.classList.add("door-on");
    var badge = el.querySelector(".door-badge"), t = 0, going = false, base = 300;
    var ease = function (x) { return x * x * (3 - 2 * x); }, cl = function (x) { return Math.max(0, Math.min(1, x)); };
    function size() { base = Math.min(300, innerWidth * 0.56, innerHeight * 0.42); el.style.setProperty("--s", base + "px"); draw(); }
    function draw() {
      var sc = 1 + ease(cl(t / 0.8)) * 4;
      badge.style.transform = "translate(-50%,-50%) scale(" + sc + ")";
      badge.style.opacity = 1 - ease(cl((t - 0.1) / 0.35));
      el.querySelector(".door-word").style.opacity = el.querySelector(".door-hint").style.opacity = 1 - cl(t / 0.08);
      el.querySelector(".door-glow").style.opacity = 1 - ease(cl(t / 0.55));
      if (t <= 0) { el.style.clipPath = ""; return; }
      var w0 = base * 0.83 * (1 + ease(cl(t / 0.5)) * 0.9), cover = Math.hypot(innerWidth, innerHeight) / 0.83 * 1.05;
      var s = w0 + (cover - w0) * ease(cl((t - 0.3) / 0.7)), cx = innerWidth / 2, cy = innerHeight / 2;
      var hole = OCT.slice().reverse().map(function (p) { return (cx + (p[0] - 50) / 100 * s).toFixed(1) + "px " + (cy + (p[1] - 50) / 100 * s).toFixed(1) + "px"; });
      el.style.clipPath = "polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, " + hole.join(", ") + ", " + hole[0] + ")";
    }
    function done() {
      try { localStorage.setItem(KEY, today); } catch (e) {}
      root.classList.remove("door-pending", "door-on");
      el.remove(); removeEventListener("wheel", onWheel); removeEventListener("keydown", onKey);
      removeEventListener("touchstart", onTs); removeEventListener("touchmove", onTm); removeEventListener("resize", size);
      var m = document.getElementById("main"); if (m) m.focus({ preventScroll: true });
    }
    function enter() {
      if (going) return; going = true; var t0 = performance.now();
      (function step(now) { t = cl((now - t0) / 1800); draw(); if (t < 1) requestAnimationFrame(step); else done(); })(t0);
    }
    var ty = null;
    function onWheel(e) { if (Math.abs(e.deltaY) > 4) enter(); }
    function onKey(e) { if (["Enter", " ", "ArrowDown", "PageDown", "Escape"].indexOf(e.key) > -1) { e.preventDefault(); e.key === "Escape" ? done() : enter(); } }
    function onTs(e) { ty = e.touches[0].clientY; }
    function onTm(e) { if (ty != null && Math.abs(e.touches[0].clientY - ty) > 24) enter(); }
    addEventListener("wheel", onWheel, { passive: true }); addEventListener("keydown", onKey);
    addEventListener("touchstart", onTs, { passive: true }); addEventListener("touchmove", onTm, { passive: true });
    addEventListener("resize", size);
    badge.addEventListener("click", enter);
    el.querySelector(".door-skip").addEventListener("click", done);
    size();
  }

  /* ---------------- the Next race hero ---------------- */
  var nr = document.querySelector("[data-next-race]");
  if (!nr) return;
  var strip = document.querySelector("[data-countdown][data-sessions]");
  var $ = function (s) { return nr.querySelector(s); };
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  fetch("data/season-2027-globe.json").then(function (r) { return r.json(); }).then(function (d) {
    var rounds = d.rounds, now = new Date();
    // the next round: the first whose weekend hasn't ended (end date, end of day UTC+14 at the latest)
    var o = rounds.filter(function (x) { return new Date(x.end + "T23:59:59-12:00") > now; })[0];
    if (!o) return; // season over: keep what the page shipped with
    var short = o.gp.replace(" Grand Prix", "");
    $("[data-nr-k]").textContent = "Round " + pad(o.r) + " of " + rounds.length + (o.r === 1 ? " · The 2027 opener" : " · Next race");
    $("[data-nr-h]").textContent = short + ".";
    $("[data-nr-p]").textContent = o.circuit + (o.loc && o.loc !== o.country && o.circuit.indexOf(o.loc) < 0 ? ", " + o.loc : "") + ".";
    var a = new Date(o.date + "T12:00:00Z"), b = new Date(o.end + "T12:00:00Z");
    var dates = a.getUTCMonth() === b.getUTCMonth() ? a.getUTCDate() + "–" + b.getUTCDate() + " " + MONTHS[b.getUTCMonth()] : a.getUTCDate() + " " + MONTHS[a.getUTCMonth()] + " – " + b.getUTCDate() + " " + MONTHS[b.getUTCMonth()];
    $("[data-nr-f]").innerHTML = (o.km ? "<span><b>" + o.km.toFixed(3) + "</b> km</span>" : "") + (o.turns ? "<span><b>" + o.turns + "</b> turns</span>" : "") + "<span><b>" + dates + "</b></span>";
    var g = $("[data-nr-guide]");
    if (o.guide) { g.href = "circuit-guide-" + o.guide + ".html"; g.textContent = short + " guide"; g.hidden = false; } else g.hidden = true;
    outline(o);
    // sessions only when the strip is set up for this round
    var sessions = null;
    if (strip && (strip.dataset.event || "").indexOf(short) > -1) { try { sessions = JSON.parse(strip.dataset.sessions); } catch (e) {} }
    var start = new Date(o.date + "T00:00:00Z");
    function tick() {
      var t = Date.now(), lab = $("[data-nr-cl]"), cdn = $("[data-nr-cd]");
      if (sessions) {
        for (var i = 0; i < sessions.length; i++) {
          var s0 = Date.parse(sessions[i].start), s1 = s0 + sessions[i].mins * 60000;
          if (t < s0) { lab.textContent = sessions[i].name + " starts in"; return show(s0 - t, true); }
          if (t < s1) { lab.textContent = sessions[i].name; cdn.innerHTML = '<div class="nr-live">Live now</div>'; return; }
        }
        lab.textContent = "Race weekend complete"; cdn.innerHTML = ""; return;
      }
      lab.textContent = "Race weekend starts in"; show(start - t, false);
    }
    function show(ms, secs) {
      var s = Math.max(0, Math.floor(ms / 1000)), u = [["Days", Math.floor(s / 86400)], ["Hrs", Math.floor(s / 3600) % 24], ["Min", Math.floor(s / 60) % 60]];
      if (secs) u.push(["Sec", s % 60]); else u = u.slice(0, 1);
      $("[data-nr-cd]").innerHTML = u.map(function (x) { return "<div><b>" + pad(x[1]) + "</b>" + x[0] + "</div>"; }).join("");
    }
    tick(); setInterval(tick, 1000);
    nr.classList.add("nr--live");
  }).catch(function () {});

  function outline(o) {
    var p = [];
    for (var i = 0; i < o.pts.length; i += 2) p.push((o.pts[i] * 100).toFixed(1) + " " + (-o.pts[i + 1] * 100).toFixed(1));
    var d = "M" + p.join("L") + "Z", svg = $(".nr-map");
    svg.querySelector(".nr-bg").setAttribute("d", d);
    var l = svg.querySelector(".nr-ln"); l.setAttribute("d", d);
    svg.setAttribute("aria-label", "Track map of " + o.circuit);
    var L = l.getTotalLength(), dot = svg.querySelector(".nr-dot");
    if (reduce) { dot.style.display = "none"; return; }
    l.style.strokeDasharray = L; l.style.strokeDashoffset = L; l.getBoundingClientRect();
    l.style.transition = "stroke-dashoffset 2.6s cubic-bezier(.6,0,.2,1)"; l.style.strokeDashoffset = 0;
    var vis = true, t0 = performance.now();
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; if (vis) requestAnimationFrame(run); }).observe(nr);
    function run(now) {
      if (!vis) return;
      var q = l.getPointAtLength(((now - t0) / 9000 % 1) * L); dot.setAttribute("cx", q.x); dot.setAttribute("cy", q.y);
      requestAnimationFrame(run);
    }
    requestAnimationFrame(run);
  }
})();
