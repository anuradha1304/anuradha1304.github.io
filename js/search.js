/* search.js — the inkwell: search over my notes, and written answers
   Part of anuradha1304.github.io. The page loads desk.js, search.js,
   lamplight.js and main.js in that order; they share one scope, so a
   function in one file can be called from another. main.js starts it all. */

"use strict";

/* =============================================================
   8. THE INKWELL — search over my own notes
   ============================================================= */

var askPanel   = document.getElementById("ask");
var askForm    = document.getElementById("askForm");
var askInput   = document.getElementById("askInput");
var askStatus  = document.getElementById("askStatus");
var askSuggest = document.getElementById("askSuggest");
var askResults = document.getElementById("askResults");

var TOP_K = 3;

/* The Cloudflare Worker that writes answers (chunk 5). Leave it empty
   and the inkwell simply shows the closest notes, as before. */
var ANSWER_URL = "https://inkwell.anuradhav1305.workers.dev/";
/* Below this similarity, we say "nothing matches" rather than show
   three weak results. A guess until real questions are tried —
   tune it once the ledger has test questions. */
var MIN_SCORE = 0.55;

var INDEX = null, VECS = [], SUGG = [];

/* Turn one base64 int8 vector back into floats, and renormalize.
   Rounding to bytes nudges the length slightly off 1, and a dot
   product is only cosine similarity when both lengths are 1. */
function decode(b64) {
  var bin = atob(b64), v = new Float32Array(bin.length), norm = 0;
  for (var i = 0; i < bin.length; i++) {
    var b = bin.charCodeAt(i);
    if (b > 127) b -= 256;               /* unsigned byte -> signed */
    v[i] = b / 127;
    norm += v[i] * v[i];
  }
  norm = Math.sqrt(norm) || 1;
  for (i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

function dot(a, b) {
  var s = 0;
  for (var i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

var indexPromise = null;
function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch("search-index.json")
      .then(function (r) { if (!r.ok) throw new Error("index " + r.status); return r.json(); })
      .then(function (j) {
        INDEX = j;
        VECS  = j.chunks.map(function (c) { return decode(c.v); });
        SUGG  = (j.suggestions || []).map(function (s) { return { q: s.q, v: decode(s.v) }; });
        renderSuggestions();
        return j;
      })
      .catch(function (e) { indexPromise = null; throw e; });
  }
  return indexPromise;
}

/* The query model: the same bge-small the notes were embedded
   with, compiled to run in the browser. Loaded only when someone
   focuses the box or asks, never on page load — 30MB is far too
   much to make every visitor pay for. CLS pooling and normalize
   must match what sentence-transformers did at build time, or the
   two sets of numbers are not comparable. */
var modelPromise = null;
function loadModel() {
  if (!modelPromise) {
    setStatus("fetching the ink — a one-time download of about 30 MB…");
    modelPromise = import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3")
      .then(function (m) {
        return m.pipeline("feature-extraction", "Xenova/bge-small-en-v1.5", { dtype: "q8" });
      })
      .then(function (ex) { setStatus(""); return ex; })
      .catch(function (e) { modelPromise = null; throw e; });
  }
  return modelPromise;
}

async function embedQuery(q) {
  var ex  = await loadModel();
  var out = await ex(INDEX.query_prefix + q, { pooling: "cls", normalize: true });
  return out.data;
}

function rank(qv) {
  return VECS
    .map(function (v, i) { return { i: i, s: dot(qv, v) }; })
    .sort(function (a, b) { return b.s - a.s; })
    .slice(0, TOP_K);
}

function setStatus(t) { askStatus.textContent = t; }

/* Everything below is built with textContent, never innerHTML.
   The query is typed by a stranger, and echoing it back through
   innerHTML would let anyone inject markup into the page. */
function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function renderSuggestions() {
  askSuggest.textContent = "";
  SUGG.forEach(function (s) {
    var b = el("button", "sugg", s.q);
    b.type = "button";
    b.addEventListener("click", function () {
      askInput.value = s.q;
      ask(s.q, s.v);
    });
    askSuggest.appendChild(b);
  });
}

function render(hits, embedMs, searchMs, wasSuggestion) {
  askResults.textContent = "";
  if (!hits.length || hits[0].s < MIN_SCORE) {
    askResults.appendChild(el("p", "empty",
      "Nothing in my notes answers that closely. Try one of the questions above, or write to me — the address is in the letter."));
    return;
  }
  var how = wasSuggestion ? "pre-computed" : "embedded in " + Math.round(embedMs) + " ms";
  askResults.appendChild(el("p", "meta",
    hits.length + " closest notes · " + how + " · searched " + VECS.length +
    " notes in " + searchMs.toFixed(1) + " ms"));

  hits.forEach(function (h, n) {
    var c = INDEX.chunks[h.i];
    var art = el("article", "hit");
    art.id = "hit-" + (n + 1);
    var h4 = el("h4");
    h4.appendChild(el("span", "num", "[" + (n + 1) + "]"));
    h4.appendChild(document.createTextNode(c.doc + " — " + c.heading));
    art.appendChild(h4);
    art.appendChild(el("p", null, c.text));
    var sc  = el("div", "score");
    var bar = el("span", "bar");
    var fill = document.createElement("i");
    fill.style.width = Math.max(0, Math.min(100, h.s * 100)) + "%";
    bar.appendChild(fill);
    sc.appendChild(bar);
    sc.appendChild(el("span", null, "match " + h.s.toFixed(3) + " · " + c.source));
    art.appendChild(sc);
    askResults.appendChild(art);
  });
}

/* ---------- the written answer (chunk 5) ---------- */

var askToken = 0;                 /* bumps on every question, so a slow
                                     answer can't land on a newer one */
var answerCache = {};             /* same question twice = one model call */

function passagesFor(hits) {
  return hits.map(function (h) {
    var c = INDEX.chunks[h.i];
    return { title: c.doc + " — " + c.heading, text: c.text };
  });
}

function flashHit(n) {
  var hit = document.getElementById("hit-" + n);
  if (!hit) return;
  hit.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  hit.classList.add("flash");
  setTimeout(function () { hit.classList.remove("flash"); }, 1400);
}

/* Write the answer like a quill: text appears a few letters at a time,
   and every [n] becomes a small button that jumps to note n. Built with
   text nodes, never innerHTML: the answer comes from a model and is
   treated as untrusted text. */
function quill(target, text, maxCite) {
  var parts = text.split(/(\[\d+\])/);
  return new Promise(function (done) {
    var i = 0;
    function next() {
      if (i >= parts.length) return done();
      var part = parts[i++];
      var m = /^\[(\d+)\]$/.exec(part);
      if (m && +m[1] >= 1 && +m[1] <= maxCite) {
        var b = el("button", "cite", m[1]);
        b.type = "button";
        b.setAttribute("aria-label", "Show note " + m[1]);
        b.addEventListener("click", function () { flashHit(+m[1]); });
        target.appendChild(b);
        return next();
      }
      if (!part) return next();
      var node = document.createTextNode("");
      target.appendChild(node);
      if (reduced) { node.data = part; return next(); }
      var k = 0;
      (function type() {
        k = Math.min(part.length, k + 3);
        node.data = part.slice(0, k);
        if (k < part.length) setTimeout(type, 16); else next();
      })();
    }
    next();
  });
}

async function writeAnswer(q, hits, token) {
  if (!ANSWER_URL) return;
  var box  = el("div", "answer");
  var text = el("p", "answer-text");
  var meta = el("p", "answer-meta", "the quill is writing…");
  box.appendChild(text);
  box.appendChild(meta);
  askResults.insertBefore(box, askResults.firstChild);

  var key = q.toLowerCase();
  var t0 = performance.now();
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 20000);
  try {
    var data = answerCache[key];
    if (!data) {
      var r = await fetch(ANSWER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, passages: passagesFor(hits) }),
        signal: ctrl.signal
      });
      data = await r.json();
      if (!r.ok || !data.answer) throw new Error(data.error || ("status " + r.status));
      answerCache[key] = data;
    }
    if (token !== askToken) return;
    meta.textContent = "written by " + data.model + " in " +
      Math.round(performance.now() - t0) + " ms, using only the notes below";
    await quill(text, data.answer, hits.length);
  } catch (e) {
    if (token !== askToken) return;
    /* No answer is fine: the notes below still answer the question. */
    text.textContent = "";
    meta.textContent = "the quill is resting just now — here are the closest notes instead.";
  } finally {
    clearTimeout(timer);
  }
}

async function ask(q, precomputed) {
  q = (q || "").trim();
  if (!q) {
    setStatus("write a question first — or pick one below.");
    askInput.focus();
    return;
  }
  try {
    await loadIndex();
  } catch (e) {
    setStatus("the notes would not load. refresh the page and try again.");
    return;
  }
  try {
    var t0 = performance.now();
    var qv = precomputed || await embedQuery(q);
    var t1 = performance.now();
    var hits = rank(qv);
    var t2 = performance.now();
    setStatus("");
    var token = ++askToken;
    render(hits, t1 - t0, t2 - t1, !!precomputed);
    if (hits.length && hits[0].s >= MIN_SCORE) writeAnswer(q, hits, token);
  } catch (e) {
    /* The model comes from a CDN and can fail: offline, blocked,
       a slow phone giving up. Suggestions never need it, so point
       there rather than leaving a dead box. */
    setStatus("the ink won't flow right now — the search model didn't load. the suggested questions still work.");
  }
}

askForm.addEventListener("submit", function (e) {
  e.preventDefault();
  ask(askInput.value);
});
askInput.addEventListener("focus", function () { loadModel().catch(function () {}); });
askInput.addEventListener("input", function () {
  if (askInput.value.trim()) setStatus("");
});

document.querySelectorAll("[data-goto]").forEach(function (b) {
  b.addEventListener("click", function () { goToStop(b.dataset.goto); });
});
