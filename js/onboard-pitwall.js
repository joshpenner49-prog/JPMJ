/* ============================================================
   Pit wall: a live data strip under JP's onboard lap
   (circuit guides with a .cg-ob section).
   Live map with the car and the driven line, the corner the car
   is in (number, official name, direction, JP's gear on a lit
   1–8 gearbox), a countdown to the next turn-in, distance and
   lap %, and the elevation profile with a marker.
   Position comes from the same knots as js/onboard.js: the lap
   line and JP's turn-in times, mapped onto each corner's
   distance, so between corners it is interpolated (approximate).
   Heights are the guide's smoothed satellite data (approximate).
   ============================================================ */
(function () {
  "use strict";
  var ob = document.querySelector(".cg-ob[data-onboard]");
  var guide = ob && ob.closest("[data-circuit-guide]");
  var video = ob && ob.querySelector(".cg-ob-video");
  var slot = ob && ob.querySelector(".cg-pw-slot");
  if (!ob || !guide || !video || !window.fetch) { if (slot) slot.remove(); return; }
  var SVG = "http://www.w3.org/2000/svg";

  Promise.all([ob.getAttribute("data-onboard"), guide.getAttribute("data-circuit-guide")].map(function (u) { return fetch(u).then(function (r) { return r.json(); }); }))
    .then(function (res) { build(res[0], res[1]); })
    .catch(function (e) { if (slot) slot.remove(); if (window.console) console.warn("pit wall:", e); });

  function build(lap, trk) {
    var pts = trk.points, N = pts.length, L = trk.outline_length_m, names = trk.corner_names || {};
    var corners = trk.corners.filter(function (c) { return lap.corners[c.n] != null; })
      .map(function (c) { return { c: c, t: lap.corners[c.n] }; }).sort(function (a, b) { return a.t - b.t; });
    var knots = [[lap.line[0], 0]].concat(corners.map(function (k) { return [k.t, k.c.at_m]; }), [[lap.line[1], L]]);
    function distAt(t) {
      if (t <= knots[0][0]) return 0;
      for (var i = 1; i < knots.length; i++) if (t <= knots[i][0]) return knots[i - 1][1] + (t - knots[i - 1][0]) / (knots[i][0] - knots[i - 1][0]) * (knots[i][1] - knots[i - 1][1]);
      return L;
    }
    function cornerAt(t) { var c = null; corners.forEach(function (k) { if (k.t <= t && t - k.t < 3.5) c = k; }); return c; }

    // map: fit the outline into 400 x 300, north up as in the guide's data
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var W = 400, H = 300, pad = 22, k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
    var ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
    var P = pts.map(function (p) { return [ox + (p[0] - x0) * k, H - oy - (p[1] - y0) * k]; });
    var path = function (a, close) { return "M" + a.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("L") + (close ? "Z" : ""); };
    var at = function (d) { var f = (d / L) * N, i = Math.min(N - 1, Math.floor(f)), j = (i + 1) % N, u = f - i; return [P[i][0] + (P[j][0] - P[i][0]) * u, P[i][1] + (P[j][1] - P[i][1]) * u]; };

    var E = pts.map(function (p) { return p[2]; }), lo = Math.floor(trk.elev_min / 5) * 5, hi = Math.ceil(trk.elev_max / 5) * 5;
    if (hi - lo < 10) hi = lo + 10;
    var ex = function (i) { return (i / (N - 1)) * 1000; }, ey = function (e) { return 92 - ((e - lo) / (hi - lo)) * 78; };
    var eline = E.map(function (e, i) { return ex(i).toFixed(1) + " " + ey(e).toFixed(1); }).join("L");

    var el = document.createElement("div");
    el.className = "cg-pw";
    el.setAttribute("aria-label", "Live lap data");
    el.innerHTML =
      '<div class="cg-pw-map"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Track map with the car\'s position"><path class="cg-pw-t" d="' + path(P, true) + '"/><path class="cg-pw-d"/>' +
        corners.map(function (q) { var p = P[q.c.i % N]; return '<text class="cg-pw-n" data-n="' + q.c.n + '" x="' + (p[0] + 7).toFixed(1) + '" y="' + (p[1] - 7).toFixed(1) + '">' + q.c.n + "</text>"; }).join("") +
        '<circle class="cg-pw-car" r="6" cx="' + P[0][0] + '" cy="' + P[0][1] + '"/></svg></div>' +
      '<div class="cg-pw-now" aria-live="off"><span class="cg-pw-k">Corner</span><div class="cg-pw-num">–</div><div class="cg-pw-name">Start / finish</div><div class="cg-pw-meta"></div>' +
        '<div class="cg-pw-box" aria-hidden="true">' + [1, 2, 3, 4, 5, 6, 7, 8].map(function (g) { return '<i data-g="' + g + '">' + g + "</i>"; }).join("") + '</div><span class="cg-pw-k">Gear</span></div>' +
      '<div class="cg-pw-next"><span class="cg-pw-k">Next turn-in</span><div class="cg-pw-nq">–</div><div class="cg-pw-ns">–</div>' +
        '<div class="cg-pw-row"><div><span class="cg-pw-k">Distance</span><b class="cg-pw-dist">0 m</b></div><div><span class="cg-pw-k">Lap</span><b class="cg-pw-pct">0%</b></div></div></div>' +
      '<div class="cg-pw-el"><span class="cg-pw-k">Elevation, approx.</span><svg viewBox="0 0 1000 110" preserveAspectRatio="none" aria-hidden="true">' +
        '<path class="cg-pw-area" d="M0 100L' + eline + 'L1000 100Z"/><path class="cg-pw-ln" d="M' + eline + '"/><line class="cg-pw-mk" y1="6" y2="100"/></svg>' +
        '<div class="cg-pw-elx">' + corners.map(function (q) { return '<span style="left:' + (q.c.i / (N - 1) * 100).toFixed(2) + '%">' + q.c.n + "</span>"; }).join("") + "</div>" +
        '<div class="cg-pw-ely"><span>' + hi + " m</span><span>" + lo + " m</span></div></div>";
    var stage = ob.querySelector(".cg-ob-stage");
    if (slot) slot.replaceWith(el); else stage.parentNode.insertBefore(el, stage.nextSibling);  // the slot held its space
    ob.classList.add("cg-ob--pw");

    var q = function (s) { return el.querySelector(s); };
    var car = q(".cg-pw-car"), driven = q(".cg-pw-d"), mk = q(".cg-pw-mk"), nums = [].slice.call(el.querySelectorAll(".cg-pw-n")), box = [].slice.call(el.querySelectorAll(".cg-pw-box i"));
    var place = (trk.place || "").split(",")[0];
    var lastKey = "";
    function tick() {
      var t = video.currentTime, d = distAt(t), p = at(d), fr = d / L;
      car.setAttribute("cx", p[0].toFixed(1)); car.setAttribute("cy", p[1].toFixed(1));
      driven.setAttribute("d", path(P.slice(0, Math.max(2, Math.round(fr * N) + 1)).concat([p]), false));
      mk.setAttribute("x1", (fr * 1000).toFixed(1)); mk.setAttribute("x2", (fr * 1000).toFixed(1));
      q(".cg-pw-dist").textContent = Math.round(d).toLocaleString("en-GB") + " m"; q(".cg-pw-pct").textContent = Math.round(fr * 100) + "%";
      var c = cornerAt(t), key = c ? "c" + c.c.n : (t < lap.line[0] + 0.5 ? "start" : "between");
      if (key !== lastKey) {
        lastKey = key;
        nums.forEach(function (n) { n.classList.toggle("on", !!c && +n.getAttribute("data-n") === c.c.n); });
        if (c) {
          var g = lap.gears[c.c.n];
          q(".cg-pw-num").textContent = c.c.n; q(".cg-pw-name").textContent = names[c.c.n] || "Turn " + c.c.n;
          q(".cg-pw-meta").textContent = c.c.dir + (g ? " · gear " + g : "");
          box.forEach(function (i) { i.classList.toggle("on", +i.getAttribute("data-g") === g); });
        } else if (key === "start") {
          q(".cg-pw-num").textContent = "–"; q(".cg-pw-name").textContent = "Start / finish";
          q(".cg-pw-meta").textContent = place + " · " + (L / 1000).toFixed(3) + " km outline";
          box.forEach(function (i) { i.classList.remove("on"); });
        }
      }
      var nx = null; for (var i = 0; i < corners.length; i++) if (corners[i].t > t) { nx = corners[i]; break; }
      if (nx) { q(".cg-pw-nq").textContent = (names[nx.c.n] ? names[nx.c.n] + " · " : "") + "Turn " + nx.c.n; q(".cg-pw-ns").textContent = (nx.t - t).toFixed(1) + " s"; }
      else { q(".cg-pw-nq").textContent = "The line"; q(".cg-pw-ns").textContent = Math.max(0, lap.line[1] - t).toFixed(1) + " s"; }
    }
    var running = false;
    function loop() { tick(); if (!video.paused && !video.ended) { (video.requestVideoFrameCallback ? video.requestVideoFrameCallback.bind(video) : requestAnimationFrame)(loop); } else running = false; }
    function start() { if (!running) { running = true; loop(); } }
    video.addEventListener("play", start); video.addEventListener("playing", start);
    video.addEventListener("seeked", tick); video.addEventListener("timeupdate", function () { if (!running) tick(); });
    // the map is also a scrubber: tap near the track to jump there
    q(".cg-pw-map svg").addEventListener("click", function (e) {
      var r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H, bi = 0, bd = Infinity;
      for (var i = 0; i < N; i++) { var dd = (P[i][0] - x) * (P[i][0] - x) + (P[i][1] - y) * (P[i][1] - y); if (dd < bd) { bd = dd; bi = i; } }
      if (bd > 900) return;
      var dm = bi / N * L, tt = lap.line[0];
      for (var j = 1; j < knots.length; j++) if (dm <= knots[j][1]) { tt = knots[j - 1][0] + (dm - knots[j - 1][1]) / (knots[j][1] - knots[j - 1][1]) * (knots[j][0] - knots[j - 1][0]); break; }
      video.currentTime = Math.max(0, tt - 0.3); video.play().catch(function () {});
    });
    tick();

    // ghost lap: while the 3D model follows JP (js/circuit-guide-3d.js), the video floats
    // as a mini player whenever its own spot is scrolled out of view
    var ph = document.createElement("div"); ph.className = "cg-ob-ph"; ph.setAttribute("aria-hidden", "true");
    stage.parentNode.insertBefore(ph, stage);
    var following = false, spotVisible = true;
    function update() {
      var want = following && !spotVisible;
      if (want === ob.classList.contains("cg-ob-float")) return;
      if (want) ph.style.height = stage.offsetHeight + "px"; else ph.style.height = "";
      ob.classList.toggle("cg-ob-float", want);
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.target === (ob.classList.contains("cg-ob-float") ? ph : stage)) spotVisible = e.isIntersecting; });
        update();
      }, { threshold: 0.25 }).observe(stage);
      // the placeholder only has a size while floating; observe it with the same observer settings
      new IntersectionObserver(function (es) { if (ob.classList.contains("cg-ob-float")) { spotVisible = es[0].isIntersecting; update(); } }, { threshold: 0.25 }).observe(ph);
    }
    window.addEventListener("cg:follow", function (e) { following = !!e.detail.mode; update(); });
  }
})();
