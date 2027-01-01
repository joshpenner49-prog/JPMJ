/* ============================================================
   The season in one line (season-<year>.html, section.sl)
   One outline morphs from circuit to circuit through the
   calendar, with each round set big beside it. It plays by
   itself while on screen (a round every few seconds) and
   stops for good once someone takes over: a click on the rail,
   a drag along it, or the arrow keys. It never scrolls the page.
   Reduced motion: no autoplay and no morph, rounds just swap.
   Data: the same file as the globe (data/season-<year>-globe.json).
   ============================================================ */
(function () {
  "use strict";
  var root = document.querySelector("[data-season-line]");
  if (!root || !window.fetch) return;
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (s) { return root.querySelector(s); };

  fetch(root.getAttribute("data-src")).then(function (r) { return r.json(); }).then(function (data) {
    var S = data.rounds, N = S[0].pts.length / 2;
    var onboard = (root.getAttribute("data-onboard") || "").split(",");
    // outlines as points, each shifted to line up with the round before so the morph never twists
    var R = S.map(function (o) { var p = []; for (var i = 0; i < o.pts.length; i += 2) p.push([o.pts[i] * 100, -o.pts[i + 1] * 100]); return p; });
    for (var k = 1; k < R.length; k++) {
      var best = 0, bd = Infinity;
      for (var s = 0; s < N; s++) {
        var d = 0;
        for (var i = 0; i < N; i += 3) { var a = R[k - 1][i], b = R[k][(i + s) % N]; d += (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]); }
        if (d < bd) { bd = d; best = s; }
      }
      R[k] = R[k].map(function (_, i) { return R[k][(i + best) % N]; });
    }

    var rail = $("[data-sl-rail]");
    rail.innerHTML = S.map(function (o, i) { return '<button type="button" data-i="' + i + '" aria-label="Round ' + o.r + ": " + o.gp + '"><i></i></button>'; }).join("");
    var ticks = [].slice.call(rail.children);
    var fmt = function (a, b) { var o = { day: "numeric", month: "short" }; return new Date(a + "T12:00").toLocaleDateString("en-GB", o) + " – " + new Date(b + "T12:00").toLocaleDateString("en-GB", o); };

    var pos = 0, target = 0, cur = -1, auto = !reduce, inView = false, last = 0, phase = 0;
    var smooth = function (x) { return x * x * (3 - 2 * x); };
    function show(i) {
      if (i === cur) return; cur = i; var o = S[i], sw = $("[data-sl-swap]");
      sw.classList.add("sl-out");
      setTimeout(function () {
        $("[data-sl-r]").textContent = String(o.r).padStart(2, "0");
        $("[data-sl-gp]").textContent = o.gp;
        $("[data-sl-c]").textContent = o.circuit;
        $("[data-sl-facts]").innerHTML = [["Length", o.km && o.km + " km"], ["Corners", o.turns], ["Laps", o.laps]].filter(function (f) { return f[1]; }).map(function (f) { return "<div>" + f[0] + "<b>" + f[1] + "</b></div>"; }).join("");
        $("[data-sl-when]").textContent = fmt(o.date, o.end);
        var g = $("[data-sl-guide]"); g.hidden = !o.guide;
        if (o.guide) { g.href = "circuit-guide-" + o.guide + ".html"; g.textContent = onboard.indexOf(o.guide) >= 0 ? "3D guide + JP's onboard lap →" : "Open the 3D guide →"; }
        sw.classList.remove("sl-out");
      }, reduce ? 0 : 200);
      ticks.forEach(function (b, k) { b.setAttribute("aria-current", k === i ? "true" : "false"); b.classList.toggle("sl-past", k < i); });
    }
    function go(i, byHand) { target = Math.max(0, Math.min(S.length - 1, i)); if (byHand) auto = false; if (reduce) pos = target; }
    rail.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) go(+b.getAttribute("data-i"), true); });
    var dragging = false;
    function railAt(x) { var r = rail.getBoundingClientRect(); return Math.round((x - r.left) / r.width * (S.length - 1)); }
    rail.addEventListener("pointerdown", function (e) { dragging = true; go(railAt(e.clientX), true); });
    addEventListener("pointermove", function (e) { if (dragging) go(railAt(e.clientX), true); });
    addEventListener("pointerup", function () { dragging = false; });
    root.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") { go(Math.round(target) + 1, true); e.preventDefault(); }
      if (e.key === "ArrowLeft") { go(Math.round(target) - 1, true); e.preventDefault(); }
    });

    var line = $("[data-sl-line]"), glow = $("[data-sl-glow]"), tail = $("[data-sl-tail]"), comet = $("[data-sl-comet]");
    function draw(P) {
      var d = "M" + P.map(function (p) { return p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("L") + "Z";
      line.setAttribute("d", d); glow.setAttribute("d", d);
      if (reduce) return;
      phase = (phase + 0.0035) % 1; var h = Math.floor(phase * N), tl = [];
      for (var j = 10; j >= 0; j--) tl.push(P[(h - j + N) % N]);
      tail.setAttribute("d", "M" + tl.map(function (p) { return p[0].toFixed(2) + " " + p[1].toFixed(2); }).join("L"));
      comet.setAttribute("cx", P[h][0]); comet.setAttribute("cy", P[h][1]);
    }
    function frame(ts) {
      if (!inView) return;
      if (auto && ts - last > 2800) { last = ts; target = target >= S.length - 1 ? 0 : Math.round(target) + 1; if (target === 0) pos = 0; }
      pos += (target - pos) * 0.09; if (Math.abs(target - pos) < 0.001) pos = target;
      var k = Math.min(S.length - 2, Math.floor(pos)), f = pos - k, A = R[k], B = R[k + 1];
      var P = A.map(function (a, i) { return [a[0] + (B[i][0] - a[0]) * f, a[1] + (B[i][1] - a[1]) * f]; });
      draw(P); show(f > 0.5 ? k + 1 : k);
      requestAnimationFrame(frame);
    }
    show(0); draw(R[0]);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { var was = inView; inView = es[0].isIntersecting; if (inView && !was) { last = performance.now(); requestAnimationFrame(frame); } }, { threshold: 0.3 }).observe(root);
    } else { inView = true; requestAnimationFrame(frame); }
    root.classList.add("sl--live");
  }).catch(function () { root.hidden = true; });
})();
