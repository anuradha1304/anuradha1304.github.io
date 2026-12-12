/* ledger.js — chapter iv: the evaluation of the search, drawn from data
   Part of anuradha1304.github.io. Loaded after search.js, whose functions
   it uses (loadIndex, embedQuery, rank), so the ledger tests exactly the
   search a visitor gets, not a copy of it.

   Data, both plain JSON in ledger/:
     questions.json   the test set: { q, expect: ["file.md#Heading"], kind }
                      expect [] means "the notes don't answer this", and
                      the right behaviour is to say so.
     results.json     the last recorded run: per-question rankings, the
                      written answers and their grades (graded by hand),
                      the before/after versions, and the errata.

   To add a test:  add a line to questions.json. It shows up at once, and
                   is measured whenever anyone presses "run the trials".
   To re-record:   open the site with #maintain at the end of the address,
                   run the trials (and, if you like, re-ask the quill),
                   then download results.json and upload it in place of
                   the old one. Changed answers come back "ungraded":
                   read them, set grade and note by hand. */

"use strict";

(function () {
  var book = document.getElementById("ledgerBook");
  if (!book) return;
  var card = document.getElementById("ledgerCard");
  var cardFigs = document.getElementById("ledgerCardFigs");
  var coverFig = document.getElementById("ledgerFig");
  var maintain = /maintain/.test(location.hash);

  var QUESTIONS = [], RESULTS = null, BYQ = {};
  var LIVE = null;          /* the visitor's own run, once they press the button */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var SVGNS = "http://www.w3.org/2000/svg";
  function sv(tag, attrs, text) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function ordinal(n) { return n == null ? "—" : n + (["th", "st", "nd", "rd"][n] || "th"); }
  function pct(a, b) { return Math.round(100 * a / b) + "%"; }

  /* ---------- reading a row ---------- */

  function answerable(r) { return r.expect && r.expect.length > 0; }

  /* the verdict mark for one row: what a reader should take from it */
  function measured(r) { return r.top && r.top.length > 0; }

  function verdict(r) {
    if (!measured(r)) return ["gated", "?", "not measured yet"];
    if (answerable(r)) {
      if (r.best < MIN_SCORE) return ["wrong", "✗", "turned away, though my notes answer it"];
      if (!r.rank || r.rank > TOP_K) return ["miss", "✗", "the right note was not in the top " + TOP_K];
      if (r.grade === "wrong") return ["wrong", "✗", "found the right note, but the answer says something untrue"];
      if (r.grade === "embellished") return ["embellished", "~", "right, but the answer adds things the notes don't say"];
      if (r.grade === "right") return ["right", "✓", "right note, faithful answer"];
      return ["right", "✓", "right note in the top " + TOP_K + " (answer not graded yet)"];
    }
    if (r.best < MIN_SCORE) return ["gated", "✓", "turned away before any answer was written"];
    if (r.grade === "refused") return ["refused", "✓", "the answer model said: my notes don't say"];
    if (r.grade === "wrong") return ["wrong", "✗", "answered a question my notes don't cover"];
    return ["gated", "?", "reached the answer model; answer not graded yet"];
  }

  /* the summary figures, from whichever rows are current */
  function tally(rows) {
    rows = rows.filter(measured);
    var ans = rows.filter(answerable), off = rows.filter(function (r) { return !answerable(r); });
    var t = { answerable: ans.length, offtopic: off.length, hit1: 0, hit3: 0, rr: 0, kept: 0, gated: 0, refused: 0, overreach: 0, graded: 0 };
    ans.forEach(function (r) {
      if (r.rank === 1) t.hit1++;
      if (r.rank && r.rank <= TOP_K) t.hit3++;
      if (r.rank) t.rr += 1 / r.rank;
      if (r.best >= MIN_SCORE) t.kept++;
      if (r.grade === "wrong" || r.grade === "embellished") t.overreach++;
      if (r.grade && r.grade !== "ungraded") t.graded++;
    });
    off.forEach(function (r) {
      if (r.best < MIN_SCORE) t.gated++;
      else if (r.grade === "refused") t.refused++;
    });
    t.mrr = ans.length ? t.rr / ans.length : 0;
    return t;
  }

  /* ---------- drawing ---------- */

  function draw() {
    var rows = currentRows(), t = tally(rows);
    var v1 = RESULTS.versions[0], v2 = RESULTS.versions[RESULTS.versions.length - 1];
    book.textContent = "";

    /* 1. the figures */
    var figs = el("div", "lg-figs");
    [[t.hit3, t.answerable, "answerable questions with the right note among the " + TOP_K + " the answer is written from"],
     [t.hit1, t.answerable, "with the right note first"],
     [t.gated + t.refused, t.offtopic, "off-topic questions turned away: " + t.gated + " by the threshold, " + t.refused + " by the answer model"],
     [t.overreach, t.answerable, "answers that say more than the notes do (see errata)", true]
    ].forEach(function (f) {
      var d = el("div", "lg-fig"), n = el("div", "n" + (f[3] && f[0] ? " bad" : ""));
      n.appendChild(document.createTextNode(f[0]));
      n.appendChild(el("small", null, "/" + f[1]));
      d.appendChild(n); d.appendChild(el("p", null, f[2]));
      figs.appendChild(d);
    });
    book.appendChild(figs);

    /* 2. what changed: the old figures struck in red, the new written beside */
    book.appendChild(el("h3", null, "corrections — " + v1.label + "  →  " + v2.label));
    var tb = el("table", "lg-corr"), head = el("tr");
    ["", "before", "after", "why it moved"].forEach(function (h) { head.appendChild(el("th", null, h)); });
    tb.appendChild(head);
    var n = RESULTS.answerable, o = RESULTS.offtopic;
    [["right note in top " + TOP_K, v1.hit3 + "/" + n, v2.hit3 + "/" + n, v2.hit3 - v1.hit3, "keyword search found the note the embedding missed"],
     ["right note first", v1.hit1 + "/" + n, v2.hit1 + "/" + n, v2.hit1 - v1.hit1, "small gain; generic notes still crowd the top"],
     ["mean reciprocal rank", v1.mrr.toFixed(3), v2.mrr.toFixed(3), v2.mrr - v1.mrr, "the right note sits higher on average"],
     ["answerable questions let through", v1.kept + "/" + n, v2.kept + "/" + n, v2.kept - v1.kept, "the old threshold was a guess, and it was too strict"],
     ["off-topic stopped by the threshold", v1.turned_away + "/" + o, v2.turned_away + "/" + o, v2.turned_away - v1.turned_away, "the price of a looser gate: the answer model refuses the other " + (o - v2.turned_away)]
    ].forEach(function (c) {
      var tr = el("tr");
      tr.appendChild(el("td", null, c[0]));
      var before = el("td", "fig"); before.appendChild(el("span", "struck", c[1])); tr.appendChild(before);
      var after = el("td", "fig new"); after.appendChild(document.createTextNode(c[2]));
      after.appendChild(el("span", c[3] > 0 ? "up" : c[3] < 0 ? "down" : "", c[3] > 0 ? " ▲" : c[3] < 0 ? " ▼" : ""));
      tr.appendChild(after);
      tr.appendChild(el("td", "why", c[4]));
      tb.appendChild(tr);
    });
    book.appendChild(tb);

    /* 3. the gate */
    book.appendChild(el("h3", null, "the gate — how close the best note is, for every question"));
    book.appendChild(gateChart(rows));

    /* 4. the entries */
    book.appendChild(el("h3", null, "the entries — every question, what it found, what was written"));
    var filters = el("div", "lg-filters"), list = el("ol", "lg-rows");
    var FILTERS = [["all", function () { return true; }],
                   ["not found first", function (r) { return answerable(r) && r.rank !== 1; }],
                   ["off-topic", function (r) { return !answerable(r); }],
                   ["answer errors", function (r) { return r.grade === "wrong" || r.grade === "embellished"; }]];
    FILTERS.forEach(function (f, i) {
      var b = el("button", null, f[0]);
      b.type = "button";
      b.setAttribute("aria-pressed", i === 0 ? "true" : "false");
      b.addEventListener("click", function () {
        filters.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        list.querySelectorAll(".lg-row").forEach(function (li) { li.hidden = !f[1](li._row); });
      });
      filters.appendChild(b);
    });
    book.appendChild(filters);
    rows.forEach(function (r, i) { list.appendChild(entry(r, i)); });
    book.appendChild(list);

    /* 5. errata */
    book.appendChild(el("h3", null, "errata — what is still wrong, and what was"));
    var er = el("ul", "lg-errata");
    RESULTS.errata.slice().sort(function (a, b) { return (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1); })
      .forEach(function (e) {
        var li = el("li");
        li.appendChild(el("span", "stamp " + e.status, e.status));
        li.appendChild(el("b", null, e.title));
        li.appendChild(el("p", null, e.body));
        er.appendChild(li);
      });
    book.appendChild(er);

    /* 6. method, and the button */
    book.appendChild(el("h3", null, "how it was measured"));
    var p = RESULTS.pipeline;
    [p.notes + " notes, searched by " + p.retrieval + ".",
     "Embeddings: " + p.embedding_model + ". " + cap(p.settings) + ".",
     "Answers: " + p.answer_model + ". Each answer was read against its notes and graded by hand: right, embellished (true but adds things), or wrong.",
     "Recorded " + RESULTS.recorded + ". " + QUESTIONS.length + " questions; a question counts as found if any of its expected notes ranks in the top " + TOP_K + "."
    ].forEach(function (s) { book.appendChild(el("p", "small", s)); });
    book.appendChild(runBlock());

    figuresElsewhere(t);
  }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function entry(r, i) {
    var li = el("li", "lg-row"); li._row = r;
    var v = verdict(r);
    var btn = el("button"); btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    btn.appendChild(el("span", "num", String(i + 1).padStart(2, "0")));
    var q = el("span", "q", r.q); q.appendChild(el("span", "kind", r.kind)); btn.appendChild(q);
    var at = el("span", "at", answerable(r) ? ordinal(r.rank) : "—");
    if (answerable(r) && r.v1 && r.v1.rank !== r.rank)
      at.appendChild(el("span", "was struck", "was " + (r.v1.rank ? ordinal(r.v1.rank) : "5th+")));
    btn.appendChild(at);
    btn.appendChild(el("span", "sc", measured(r) ? r.best.toFixed(3) : "—"));
    var mark = el("span", "v " + v[0], v[1]); mark.title = v[2]; mark.setAttribute("aria-label", v[2]);
    btn.appendChild(mark);
    li.appendChild(btn);

    var det = el("div", "lg-detail"); det.hidden = true;
    var ol = el("ol");
    (r.top || []).slice(0, 5).forEach(function (t, k) {
      var hit = r.expect.indexOf(t[0]) >= 0;
      var item = el("li", hit ? "hit" : "", t[0].replace(".md#", " — ").replace(/^\d\d-/, ""));
      item.appendChild(el("span", "m", "  match " + t[1].toFixed(3) + (t[2] > 0 ? " · shares words" : "") + (hit ? " · expected" : "") + (k >= TOP_K ? " · not given to the answer model" : "")));
      ol.appendChild(item);
    });
    det.appendChild(ol);
    if (r.answer) det.appendChild(el("blockquote", null, r.answer));
    var g = el("p", "grade small");
    g.appendChild(el("b", null, v[2] + ". "));
    if (r.note) g.appendChild(document.createTextNode(r.note));
    if (measured(r) && !answerable(r) && r.best < MIN_SCORE) g.appendChild(document.createTextNode("Best match " + r.best.toFixed(3) + ", below the " + MIN_SCORE.toFixed(2) + " threshold, so nothing was written."));
    det.appendChild(g);
    li.appendChild(det);

    btn.addEventListener("click", function () {
      det.hidden = !det.hidden;
      btn.setAttribute("aria-expanded", det.hidden ? "false" : "true");
    });
    li.id = "entry-" + (i + 1);
    return li;
  }

  /* A strip of dots: one per question, placed by how similar the best note
     is to it. Answerable questions in ink, off-topic in hollow red. The
     threshold is the line between "try to answer" and "say nothing
     matches"; the old guessed threshold is struck through beside it. */
  function gateChart(rows) {
    /* drawn at the width it will show at, so its labels stay readable on a phone */
    var W = Math.max(340, Math.min(720, book.clientWidth || 720)), H = 168, L = W < 500 ? 78 : 96, R = 16, top = 26;
    var lo = 0.35, hi = 0.9;
    var x = function (s) { return L + (W - L - R) * (Math.max(lo, Math.min(hi, s)) - lo) / (hi - lo); };
    var svg = sv("svg", { viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "Similarity of the best note for each question, with the threshold at " + MIN_SCORE });
    rows = rows.filter(measured);
    var lanes = [["answerable", rows.filter(answerable), top + 24], ["off-topic", rows.filter(function (r) { return !answerable(r); }), top + 84]];
    svg.appendChild(sv("rect", { class: "zone", x: L, y: top, width: x(MIN_SCORE) - L, height: H - top - 28 }));
    lanes.forEach(function (ln) {
      svg.appendChild(sv("text", { class: "lane", x: 0, y: ln[2] + 4 }, ln[0]));
      svg.appendChild(sv("line", { class: "axis", x1: L, x2: W - R, y1: ln[2], y2: ln[2] }));
      /* stack dots that would overlap */
      var placed = [];
      ln[1].slice().sort(function (a, b) { return a.best - b.best; }).forEach(function (r) {
        var cx = x(r.best), level = 0;
        while (placed.some(function (p) { return p[1] === level && Math.abs(p[0] - cx) < 9; })) level++;
        placed.push([cx, level]);
        var cy = ln[2] + (level % 2 ? 1 : -1) * Math.ceil(level / 2) * 9;
        var c = sv("circle", { cx: cx.toFixed(1), cy: cy, r: 4.5, class: answerable(r) ? "dot-in" : "dot-off" });
        c.appendChild(sv("title", {}, r.q + " — best match " + r.best.toFixed(3)));
        c.addEventListener("click", function () { openEntry(r); });
        svg.appendChild(c);
      });
    });
    var axisY = H - 18;
    (W < 500 ? [0.4, 0.6, 0.8] : [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]).forEach(function (s) {
      svg.appendChild(sv("text", { class: "tick", x: x(s), y: axisY + 12, "text-anchor": "middle" }, s.toFixed(1)));
    });
    var old = RESULTS.versions[0].label.match(/threshold ([0-9.]+)/);
    if (old && +old[1] !== MIN_SCORE) {
      var ox = x(+old[1]);
      svg.appendChild(sv("line", { class: "thr-old", x1: ox, x2: ox, y1: top - 4, y2: axisY }));
      svg.appendChild(sv("text", { class: "thr-old-label", x: ox + 4, y: top + 2 }, "old guess " + old[1]));
    }
    var tx = x(MIN_SCORE);
    svg.appendChild(sv("line", { class: "thr", x1: tx, x2: tx, y1: top - 14, y2: axisY }));
    svg.appendChild(sv("text", { class: "thr-label", x: tx - 4, y: top - 8, "text-anchor": "end" }, "threshold " + MIN_SCORE.toFixed(2)));
    var wrap = el("div", "lg-gate");
    wrap.appendChild(svg);
    wrap.appendChild(el("p", "small", "Left of the line: “nothing in my notes answers that”. Right of it: the top " + TOP_K +
      " notes go to the answer model. Off-topic questions that cross the line must be refused by the model itself. Click a dot to open its entry."));
    return wrap;
  }

  function openEntry(r) {
    var li = Array.prototype.find.call(book.querySelectorAll(".lg-row"), function (x) { return x._row.q === r.q; });
    if (!li) return;
    li.hidden = false;
    var btn = li.querySelector("button"), det = li.querySelector(".lg-detail");
    det.hidden = false; btn.setAttribute("aria-expanded", "true");
    li.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  /* ---------- run it yourself ---------- */

  function runBlock() {
    var box = el("div", "lg-run");
    box.appendChild(el("p", null, "Don't take my word for it. This runs all " + QUESTIONS.length +
      " questions through the search in your own browser and checks the figures above. The first time, it downloads the 30 MB search model; after that it takes a few seconds. It does not re-write the answers."));
    var go = el("button", null, "run the trials");
    go.type = "button";
    var status = el("p", "status");
    go.addEventListener("click", function () { runTrials(go, status, box); });
    box.appendChild(go); box.appendChild(status);
    return box;
  }

  async function runTrials(go, status, box) {
    go.disabled = true;
    status.className = "status";
    try {
      status.textContent = "opening the notes…";
      await loadIndex();
      status.textContent = "fetching the search model (one time, about 30 MB)…";
      await embedQuery("warm up");
      var rows = [], t0 = performance.now();
      for (var i = 0; i < QUESTIONS.length; i++) {
        var q = QUESTIONS[i];
        status.textContent = "trial " + (i + 1) + " of " + QUESTIONS.length + ": " + q.q;
        var qv = await embedQuery(q.q);
        var hits = rank(qv, q.q, 5);
        var top = hits.map(function (h) {
          var c = INDEX.chunks[h.i];
          return [c.source + "#" + c.heading, +h.s.toFixed(4), +h.k.toFixed(2)];
        });
        var rec = BYQ[q.q] || {};
        var r = { q: q.q, kind: q.kind, expect: q.expect, top: top, best: +hits.best.toFixed(4),
                  rank: null, v1: rec.v1, answer: rec.answer, grade: rec.grade, note: rec.note };
        for (var k = 0; k < top.length; k++) if (q.expect.indexOf(top[k][0]) >= 0) { r.rank = k + 1; break; }
        if (!rec.q) { r.grade = "ungraded"; r.note = "New question: not in the recorded run."; }
        rows.push(r);
        var li = book.querySelectorAll(".lg-row")[i];
        if (li) { li.classList.remove("live"); void li.offsetWidth; li.classList.add("live"); }
      }
      LIVE = rows;
      var secs = ((performance.now() - t0) / 1000).toFixed(1);
      var mine = tally(rows), theirs = tally(RESULTS.rows);
      var same = mine.hit1 === theirs.hit1 && mine.hit3 === theirs.hit3 && mine.kept === theirs.kept &&
                 mine.gated === theirs.gated && QUESTIONS.length === RESULTS.rows.length;
      draw();
      var st = book.querySelector(".lg-run .status");
      st.className = "status " + (same ? "same" : "diff");
      st.textContent = (same ? "Your browser agrees with the recorded run: " : "Your browser's run differs from the recorded one: ") +
        mine.hit3 + "/" + mine.answerable + " in the top " + TOP_K + ", " + mine.hit1 + "/" + mine.answerable + " first, " +
        (mine.gated + mine.refused) + "/" + mine.offtopic + " off-topic turned away. " + QUESTIONS.length + " trials in " + secs + " s." +
        (same ? "" : " The figures above now show your run.");
      book.querySelector(".lg-run button").textContent = "run them again";
      if (maintain) maintainTools(book.querySelector(".lg-run"));
    } catch (e) {
      status.textContent = "the trials could not run here: the search model did not load. The recorded run above still stands.";
      go.disabled = false;
    }
  }

  /* ---------- maintainer tools (only with #maintain in the address) ---------- */

  function maintainTools(box) {
    var bar = el("div", "maint");
    var reask = el("button", null, "re-ask the quill (" + LIVE.filter(function (r) { return r.best >= MIN_SCORE; }).length + " calls)");
    var dl = el("button", null, "download results.json");
    reask.type = dl.type = "button";
    reask.addEventListener("click", async function () {
      reask.disabled = true;
      var byLabel = {};
      INDEX.chunks.forEach(function (c, i) { byLabel[c.source + "#" + c.heading] = i; });
      for (var i = 0; i < LIVE.length; i++) {
        var r = LIVE[i];
        if (r.best < MIN_SCORE) { r.answer = null; if (!answerable(r)) r.grade = "gated"; continue; }
        reask.textContent = "asking " + (i + 1) + "/" + LIVE.length + "…";
        var hits = r.top.slice(0, TOP_K).map(function (t) { return { i: byLabel[t[0]] }; });
        var res = await fetch(ANSWER_URL, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: r.q, passages: passagesFor(hits) }) });
        var d = await res.json();
        if (d.answer && d.answer !== r.answer) {
          r.answer = d.answer;
          if (!answerable(r) && /^My notes don't say/.test(d.answer.trim())) { r.grade = "refused"; r.note = undefined; }
          else { r.grade = "ungraded"; r.note = "Answer changed since the last grading: read it and grade it."; }
        }
      }
      reask.textContent = "quill re-asked";
      draw(); maintainTools(book.querySelector(".lg-run"));
    });
    dl.addEventListener("click", function () {
      var t = tally(LIVE), out = JSON.parse(JSON.stringify(RESULTS));
      var last = out.versions[out.versions.length - 1];
      last.hit1 = t.hit1; last.hit3 = t.hit3; last.mrr = +t.mrr.toFixed(3); last.kept = t.kept;
      last.turned_away = t.gated; last.refused_by_model = t.refused;
      out.recorded = new Date().toISOString().slice(0, 10);
      out.answerable = t.answerable; out.offtopic = t.offtopic;
      out.rows = LIVE;
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
      a.download = "results.json"; a.click();
    });
    bar.appendChild(reask); bar.appendChild(dl);
    box.appendChild(bar);
  }

  /* ---------- the desk: the cover figure and the card ---------- */

  function figuresElsewhere(t) {
    if (coverFig) coverFig.textContent = t.hit3 + "/" + t.answerable + " found · " + (t.gated + t.refused) + "/" + t.offtopic + " refused";
    if (!cardFigs) return;
    cardFigs.textContent = "";
    [[t.hit3 + "/" + t.answerable, "questions find the right note in the top " + TOP_K],
     [(t.gated + t.refused) + "/" + t.offtopic, "off-topic questions turned away"],
     [t.overreach + "/" + t.answerable, "answers say more than the notes — listed as errors", t.overreach > 0]
    ].forEach(function (f) {
      var li = el("li"), b = el("b", f[2] ? "bad" : "", f[0]);
      li.appendChild(b); li.appendChild(el("span", null, f[1]));
      cardFigs.appendChild(li);
    });
  }

  function currentRows() { return LIVE || RESULTS.rows; }

  if (card) {
    var nav = document.getElementById("nav");
    var sync = function () {
      var b = nav.querySelector('button[aria-current="true"]');
      card.classList.toggle("open", !!b && b.dataset.stop === "ledger" && !!RESULTS);
    };
    new MutationObserver(sync).observe(nav, { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
    document.getElementById("ledgerOpen").addEventListener("click", function () {
      document.getElementById("ledger").scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
    });
  }

  /* ---------- start ---------- */

  Promise.all([
    fetch("ledger/questions.json").then(function (r) { if (!r.ok) throw r.status; return r.json(); }),
    fetch("ledger/results.json").then(function (r) { if (!r.ok) throw r.status; return r.json(); })
  ]).then(function (d) {
    QUESTIONS = d[0]; RESULTS = d[1];
    RESULTS.rows.forEach(function (r) { BYQ[r.q] = r; });
    /* questions added since the last recorded run appear as unmeasured
       entries, so the test set and the page never drift apart */
    QUESTIONS.forEach(function (q) {
      if (!BYQ[q.q]) RESULTS.rows.push(BYQ[q.q] = { q: q.q, kind: q.kind, expect: q.expect, top: [], best: 0,
        rank: null, grade: "ungraded", note: "Added after the last recorded run. Press “run the trials” to measure it." });
    });
    draw();
    /* the card now has its figures, so its height is known: re-fit the
       phone camera above it (desk.js, frameNarrow) */
    if (narrow) layout();
    if (card && document.querySelector('#nav button[aria-current="true"][data-stop="ledger"]')) card.classList.add("open");
  }).catch(function () {
    book.textContent = "";
    book.appendChild(el("p", "note", "The ledger could not be opened just now. Refresh to try again."));
  });
})();
