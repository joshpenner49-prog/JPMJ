/* The Flip (F1 Academy hub).
   Three orders of the same eight drivers: qualifying, reverse-grid race finish and
   feature race finish. Each order is a permutation, so two drivers can never share a
   place. Points come from the page's #flip-data (built from data/f1-academy-2027.json).
   Reorder by dragging a plate, with its arrow buttons, or with the keyboard (the
   buttons are ordinary buttons). Reduced motion: plates fade into place instead of
   travelling. */
(function () {
  "use strict";
  var root = document.querySelector("[data-flip]");
  var dataEl = document.getElementById("flip-data");
  if (!root || !dataEl) return;

  var DATA = JSON.parse(dataEl.textContent);
  var D = DATA.drivers, P = DATA.points, N = D.length;
  var REV = Math.min(P.reversed_places, N);
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var start = D.map(function (d) { return d.id; });
  var S = { q: start.slice(), rg: null, fr: null, flipped: false, touched: { rg: false, fr: false }, revealed: false };

  function flipped(order) {          // reverse the top REV places; its own inverse
    return order.slice(0, REV).reverse().concat(order.slice(REV));
  }
  function syncRaces() {
    if (!S.touched.rg) S.rg = flipped(S.q);
    if (!S.touched.fr) S.fr = S.q.slice();
  }
  syncRaces();

  var lists = {
    grid: root.querySelector('[data-list="grid"]'),
    rg: root.querySelector('[data-list="rg"]'),
    fr: root.querySelector('[data-list="fr"]')
  };
  var stages = {
    rg: root.querySelector('[data-stage="rg"]'),
    fr: root.querySelector('[data-stage="fr"]'),
    score: root.querySelector('[data-stage="score"]')
  };
  var live = root.querySelector("[data-live]");
  var flipBtn = root.querySelector("[data-flip-btn]");
  var flipExplain = root.querySelector("[data-flip-explain]");
  var gridTitle = root.querySelector("[data-grid-title]");
  var gridHint = root.querySelector("[data-grid-hint]");

  function shown(key) { return key === "grid" ? (S.flipped ? flipped(S.q) : S.q) : S[key]; }
  function setShown(key, order) {
    if (key === "grid") S.q = S.flipped ? flipped(order) : order;
    else { S[key] = order; S.touched[key] = true; }
    if (key === "grid") syncRaces();
  }

  // ---------------------------------------------------------------- plates
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function makePlate(key, d) {
    var li = el("li", "fa-plate");
    li.dataset.id = d.id;
    var grab = el("span", "fa-grab");
    grab.setAttribute("aria-hidden", "true");
    grab.appendChild(el("span", "fa-pos"));
    grab.appendChild(el("span", "fa-num", d.mark));
    li.appendChild(grab);
    var who = el("span", "fa-who");
    who.appendChild(el("span", "fa-name", d.name));
    who.appendChild(el("span", "fa-meta", d.meta));
    li.appendChild(who);
    var pts = el("span", "fa-pts");
    pts.setAttribute("aria-hidden", "true");
    if (key !== "grid") li.appendChild(pts);
    var btns = el("span", "fa-move");
    var up = el("button", "fa-arrow", "↑"), down = el("button", "fa-arrow", "↓");
    up.type = down.type = "button";
    up.dataset.dir = "-1"; down.dataset.dir = "1";
    btns.appendChild(up); btns.appendChild(down);
    li.appendChild(btns);
    return li;
  }
  var byId = {};
  D.forEach(function (d) { byId[d.id] = d; });

  function placeName(i) {
    var n = i + 1, s = ["th", "st", "nd", "rd"], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  function labelFor(key) {
    return key === "grid" ? (S.flipped ? "on the reverse grid" : "in qualifying")
      : key === "rg" ? "in the reverse-grid race" : "in the feature race";
  }

  // put list items in order (moving existing nodes keeps focus) and refresh labels
  function paint(key) {
    var list = lists[key], order = shown(key);
    var nodes = {};
    Array.prototype.forEach.call(list.children, function (li) { nodes[li.dataset.id] = li; });
    order.forEach(function (id, i) {
      var li = nodes[id] || makePlate(key, byId[id]);
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
      li.querySelector(".fa-pos").textContent = i + 1;
      var name = byId[id].short, where = labelFor(key);
      var up = li.querySelector('[data-dir="-1"]'), down = li.querySelector('[data-dir="1"]');
      up.disabled = i === 0; down.disabled = i === N - 1;
      up.setAttribute("aria-label", "Move " + name + " up, now " + placeName(i) + " " + where);
      down.setAttribute("aria-label", "Move " + name + " down, now " + placeName(i) + " " + where);
      var p = li.querySelector(".fa-pts");
      if (p) p.textContent = racePoints(key, id) ? "+" + racePoints(key, id) : "";
    });
  }

  // FLIP animation: First (rects), Last (paint), Invert + Play
  function animate(key, change, mode) {
    var list = lists[key];
    var first = {};
    Array.prototype.forEach.call(list.children, function (li) { first[li.dataset.id] = li.getBoundingClientRect().top; });
    change();
    paint(key);
    Array.prototype.forEach.call(list.children, function (li) {
      var dy = first[li.dataset.id] - li.getBoundingClientRect().top;
      if (!dy || !li.animate) return;
      if (reduce) {
        li.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
        return;
      }
      if (mode === "flip") {
        // rising plates take a lane to the left, falling plates a lane to the right,
        // and each one leaves a beat after the one above it, so you can watch them cross
        var rising = dy > 0, lane = Math.min(80, list.clientWidth * 0.09) * (rising ? -1 : 1);
        var idx = Array.prototype.indexOf.call(list.children, li);
        li.style.zIndex = rising ? 3 : 2;
        var a = li.animate([
          { transform: "translate(0," + dy + "px)" },
          { transform: "translate(" + lane + "px," + dy * 0.72 + "px) scale(" + (rising ? 1.02 : 0.97) + ")", offset: 0.28 },
          { transform: "translate(" + lane + "px," + dy * 0.28 + "px) scale(" + (rising ? 1.02 : 0.97) + ")", offset: 0.72 },
          { transform: "none" }
        ], { duration: 1050, delay: (rising ? (N - 1 - idx) : idx) * 35, easing: "cubic-bezier(.45,0,.25,1)", fill: "backwards" });
        a.onfinish = a.oncancel = function () { li.style.zIndex = ""; };      } else {
        li.animate([{ transform: "translateY(" + dy + "px)" }, { transform: "none" }],
          { duration: 180, easing: "ease-out" });
      }
    });
  }

  function move(key, id, dir) {
    var order = shown(key).slice(), i = order.indexOf(id), j = i + dir;
    if (j < 0 || j >= N) return;
    order.splice(i, 1); order.splice(j, 0, id);
    animate(key, function () { setShown(key, order); }, "step");
    afterChange(key);
    live.textContent = byId[id].short + " now " + placeName(j) + " " + labelFor(key) + ".";
  }

  function afterChange() {
    paint("rg"); paint("fr");
    score();
  }

  // ---------------------------------------------------------------- points
  function racePoints(key, id) {
    if (key === "rg") { var i = S.rg.indexOf(id); return P.reverse_grid[i] || 0; }
    if (key === "fr") {
      var j = S.fr.indexOf(id);
      return (P.feature[j] || 0) + (S.q[0] === id ? P.pole : 0);
    }
    return 0;
  }
  function totals() {
    return D.map(function (d) {
      var rg = racePoints("rg", d.id), fr = racePoints("fr", d.id);
      return { d: d, q: S.q.indexOf(d.id) + 1, rgPos: S.rg.indexOf(d.id) + 1, frPos: S.fr.indexOf(d.id) + 1,
               rg: rg, fr: fr, pole: S.q[0] === d.id, total: rg + fr };
    });
  }
  var tbody = root.querySelector("[data-score]");
  function score() {
    var rows = totals().sort(function (a, b) { return b.total - a.total || a.frPos - b.frPos; });
    tbody.textContent = "";
    rows.forEach(function (r) {
      var tr = el("tr");
      var th = el("th", null, r.d.name); th.scope = "row"; tr.appendChild(th);
      tr.appendChild(el("td", null, "P" + r.q));
      tr.appendChild(el("td", null, "P" + r.rgPos + " · " + r.rg));
      tr.appendChild(el("td", null, "P" + r.frPos + " · " + r.fr + (r.pole ? " (incl. pole)" : "")));
      tr.appendChild(el("td", "fa-total", String(r.total)));
      tbody.appendChild(tr);
    });
    var all = totals();
    var p1 = all.filter(function (r) { return r.q === 1; })[0];
    var p8 = all.filter(function (r) { return r.q === REV; })[0];
    root.querySelector("[data-q1]").textContent = p1.total + " pts";
    root.querySelector("[data-q1-who]").textContent = p1.d.name;
    root.querySelector("[data-q8]").textContent = p8.total + " pts";
    root.querySelector("[data-q8-who]").textContent = p8.d.name;
  }

  // ---------------------------------------------------------------- flip button
  function reveal() {
    if (S.revealed) return;
    S.revealed = true;
    stages.rg.hidden = stages.fr.hidden = stages.score.hidden = false;
    root.classList.add("is-revealed");
  }
  function setFlipLabels() {
    flipBtn.textContent = S.flipped ? "Flip it back" : "Flip the grid";
    flipBtn.setAttribute("aria-pressed", S.flipped ? "true" : "false");
    gridTitle.textContent = S.flipped ? "1 · Reverse grid: starting order" : "1 · Qualifying";
    gridHint.textContent = S.flipped
      ? "This is how the reverse-grid race starts. You can still drag: changes go back into qualifying."
      : "Drag a plate, or use its arrows, to set the qualifying order.";
    lists.grid.classList.toggle("is-flipped", S.flipped);
  }
  flipBtn.addEventListener("click", function () {
    animate("grid", function () { S.flipped = !S.flipped; }, "flip");
    setFlipLabels();
    reveal();
    afterChange("grid");
    live.textContent = S.flipped ? "Grid flipped. " + byId[shown("grid")[0]].short + " starts on pole." : "Back to qualifying order.";
  });

  // ---------------------------------------------------------------- arrows
  root.addEventListener("click", function (e) {
    var b = e.target.closest(".fa-arrow");
    if (!b || b.disabled) return;
    var li = b.closest(".fa-plate"), key = li.parentNode.dataset.list;
    move(key, +li.dataset.id, +b.dataset.dir);
  });

  // ---------------------------------------------------------------- drag
  // Mouse and pen drag from anywhere on a plate; touch drags from the number
  // block on the left (so the page still scrolls when you swipe elsewhere).
  var drag = null;
  root.addEventListener("pointerdown", function (e) {
    var li = e.target.closest(".fa-plate");
    if (!li || !li.parentNode.dataset.list || e.target.closest("button")) return;
    if (e.pointerType === "touch" && !e.target.closest(".fa-grab")) return;
    if (e.button !== 0) return;
    e.preventDefault();
    var list = li.parentNode;
    drag = { li: li, list: list, key: list.dataset.list, id: +li.dataset.id, y0: e.clientY, shift: 0, pid: e.pointerId };
    li.setPointerCapture(e.pointerId);
    li.classList.add("is-dragging");
  });
  root.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerId !== drag.pid) return;
    var li = drag.li, list = drag.list;
    var dy = e.clientY - drag.y0 + drag.shift;
    li.style.transform = "translateY(" + dy + "px)";
    var r = li.getBoundingClientRect(), mid = r.top + r.height / 2;
    var prev = li.previousElementSibling, next = li.nextElementSibling;
    var target = null, before = null;
    if (prev) { var pr = prev.getBoundingClientRect(); if (mid < pr.top + pr.height / 2) { target = prev; before = true; } }
    if (!target && next) { var nr = next.getBoundingClientRect(); if (mid > nr.top + nr.height / 2) { target = next; before = false; } }
    if (!target) return;
    // move in the DOM, keep the plate under the finger, slide the neighbour
    var tTop = target.getBoundingClientRect().top;
    var lTop = li.getBoundingClientRect().top - dy;
    list.insertBefore(li, before ? target : target.nextElementSibling);
    var lTop2 = li.getBoundingClientRect().top - dy;
    drag.shift -= (lTop2 - lTop);
    li.style.transform = "translateY(" + (e.clientY - drag.y0 + drag.shift) + "px)";
    var t2 = target.getBoundingClientRect().top;
    if (target.animate && !reduce) target.animate([{ transform: "translateY(" + (tTop - t2) + "px)" }, { transform: "none" }], { duration: 150, easing: "ease-out" });
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.pid)) return;
    var li = drag.li, key = drag.key;
    li.classList.remove("is-dragging");
    var order = Array.prototype.map.call(drag.list.children, function (n) { return +n.dataset.id; });
    var dyNow = li.getBoundingClientRect().top;
    li.style.transform = "";
    var settle = dyNow - li.getBoundingClientRect().top;
    if (settle && li.animate && !reduce) li.animate([{ transform: "translateY(" + settle + "px)" }, { transform: "none" }], { duration: 160, easing: "ease-out" });
    drag = null;
    setShown(key, order);
    paint(key);
    afterChange(key);
  }
  root.addEventListener("pointerup", endDrag);
  root.addEventListener("pointercancel", endDrag);

  // ---------------------------------------------------------------- copy / reset
  function names(order) {
    return order.map(function (id, i) { return (i + 1) + " " + byId[id].short; }).join(", ");
  }
  function summary() {
    var all = totals().sort(function (a, b) { return b.total - a.total || a.frPos - b.frPos; });
    var p1 = all.filter(function (r) { return r.q === 1; })[0], p8 = all.filter(function (r) { return r.q === REV; })[0];
    return [
      "My F1 Academy Flip (my own scenario, not a prediction)",
      "Qualifying: " + names(S.q),
      "Reverse grid finish: " + names(S.rg),
      "Feature finish: " + names(S.fr),
      "Points: " + all.map(function (r) { return r.d.short + " " + r.total; }).join(", "),
      "Qualified 1st: " + p1.total + " pts. Qualified 8th: " + p8.total + " pts.",
      "Try it: jpmotorsportjournal.com/f1-academy.html#flip"
    ].join("\n");
  }
  var msg = root.querySelector("[data-copy-msg]");
  root.querySelector("[data-copy]").addEventListener("click", function () {
    var text = summary();
    function done(ok) { msg.textContent = ok ? "Copied. Paste it into a story or comment." : "Couldn't copy. Select the text and copy it."; }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta); done(ok);
    }
  });
  root.querySelector("[data-reset]").addEventListener("click", function () {
    var wasFlipped = S.flipped;
    animate("grid", function () {
      S.q = start.slice(); S.flipped = false; S.touched = { rg: false, fr: false }; syncRaces();
    }, wasFlipped ? "flip" : "step");
    setFlipLabels();
    afterChange("grid");
    msg.textContent = "";
  });

  // ---------------------------------------------------------------- start
  lists.grid.textContent = "";
  paint("grid"); paint("rg"); paint("fr"); score();
  flipBtn.hidden = false;
  flipExplain.hidden = false;
  setFlipLabels();
  root.classList.add("is-ready");

  // test hook for tools/site_check.js and manual checks
  window.__flip = { state: S, flipped: flipped, totals: totals, move: move, flipBtn: flipBtn };
})();
