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
/* If no note is at least this similar to the question, we say "nothing
   matches" rather than show three weak results. Chosen from the ledger's
   test questions: the old guess of 0.55 silently dropped 6 of 31
   answerable questions; 0.50 keeps all 31 and still turns away 4 of the
   6 off-topic ones. The other 2 reach the answer model, which says
   "My notes don't say." */
var MIN_SCORE = 0.50;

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

/* ---------- hybrid search: meaning + words ----------
   The embedding finds notes that mean what the question means, but it
   can miss a plain word match: "has she done research work?" ranked the
   note about a research internship below fifth. BM25 keyword scoring
   catches those. The two rankings are merged by reciprocal rank fusion:
   each note scores 1/(60 + its rank) in each list, and the scores add.
   The settings are the textbook defaults (k1 1.2, b 0.75, RRF k 60),
   not tuned to the test questions. The ledger measures the difference. */

var RRF_K = 60, BM25_K1 = 1.2, BM25_B = 0.75;
var STOPWORDS = {};
("a an the and or of to in on at for by with from as is are was were be been being it its " +
 "this that these those she her he his they them their i my me you your what which who whom " +
 "how when where why does do did has have had can could will would should any some about into " +
 "than then so not no").split(" ").forEach(function (w) { STOPWORDS[w] = 1; });

/* lowercase words, minus filler, with a crude plural/tense trim so
   "orders" meets "order" and "analysed" meets "analyse" */
function words(s) {
  return s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").split(" ")
    .filter(function (w) { return w && !STOPWORDS[w]; })
    .map(function (w) { return w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w; });
}

var KW = null;    /* built once from the index: words per note, document frequencies */
function keywordIndex() {
  if (KW) return KW;
  var docs = INDEX.chunks.map(function (c) { return words(c.doc + " " + c.heading + " " + c.text); });
  var df = {}, total = 0;
  docs.forEach(function (d) {
    total += d.length;
    Object.keys(d.reduce(function (seen, w) { seen[w] = 1; return seen; }, {}))
      .forEach(function (w) { df[w] = (df[w] || 0) + 1; });
  });
  KW = { docs: docs, df: df, avg: total / docs.length };
  return KW;
}

function keywordScores(q) {
  var kw = keywordIndex(), N = kw.docs.length, seen = {};
  var qw = words(q).filter(function (w) { return !seen[w] && (seen[w] = 1); });
  return kw.docs.map(function (d) {
    var s = 0;
    qw.forEach(function (w) {
      var f = 0;
      for (var i = 0; i < d.length; i++) if (d[i] === w) f++;
      if (!f) return;
      var n = kw.df[w] || 0, idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * f * (BM25_K1 + 1) / (f + BM25_K1 * (1 - BM25_B + BM25_B * d.length / kw.avg));
    });
    return s;
  });
}

/* Returns the top n notes (TOP_K unless asked) by fused rank. Each hit carries its embedding
   similarity (s) and keyword score (k). The list also carries .best, the
   highest embedding similarity of any note: that is what MIN_SCORE
   gates on, because "is anything here about this?" is a question of
   meaning, not of shared words. */
function rank(qv, q, n) {
  var dense = VECS.map(function (v) { return dot(qv, v); });
  var kws = q ? keywordScores(q) : dense.map(function () { return 0; });
  var fused = dense.map(function () { return 0; });
  function addRanks(scores, onlyPositive) {
    scores.map(function (s, i) { return [i, s]; })
      .sort(function (a, b) { return b[1] - a[1]; })
      .forEach(function (p, r) { if (!onlyPositive || p[1] > 0) fused[p[0]] += 1 / (RRF_K + r + 1); });
  }
  addRanks(dense, false);
  addRanks(kws, true);
  var hits = fused.map(function (f, i) { return { i: i, f: f, s: dense[i], k: kws[i] }; })
    .sort(function (a, b) { return b.f - a.f; })
    .slice(0, n || TOP_K);
  hits.best = Math.max.apply(null, dense);
  return hits;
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
  if (!hits.length || hits.best < MIN_SCORE) {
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
    sc.appendChild(el("span", null, "match " + h.s.toFixed(3) + (h.k > 0 ? " · shares words" : "") + " · " + c.source));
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
    var hits = rank(qv, q);
    var t2 = performance.now();
    setStatus("");
    var token = ++askToken;
    render(hits, t1 - t0, t2 - t1, !!precomputed);
    if (hits.length && hits.best >= MIN_SCORE) writeAnswer(q, hits, token);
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
