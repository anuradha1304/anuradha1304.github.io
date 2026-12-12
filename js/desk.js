/* desk.js — the camera, scrolling, cursor and lamp
   Part of anuradha1304.github.io. The page loads desk.js, search.js,
   lamplight.js and main.js in that order; they share one scope, so a
   function in one file can be called from another. main.js starts it all. */

"use strict";

var reduced = window.matchMedia("(prefers-reduced-motion:reduce)").matches;

var svg    = document.getElementById("scene");
var hero   = document.getElementById("hero");
var camera = document.getElementById("camera");

/* =============================================================
   1. THE VIEWS
   A world coordinate and a zoom. STOPS is the order the camera
   visits them as you scroll — the tour route.
   ============================================================= */

/* nx / ny are optional narrow-screen overrides: where to point the
   camera when the screen is too narrow for the object's full width.
   The open book is the only thing wide enough to need one — on a
   phone we frame its right-hand page, which is where the words are. */
var VIEWS = {
  desk:   { x: 830,  y: 445, scale: 0.80 },
  book:   { x: 845,  y: 540, scale: 1.45, nx: 982, ny: 530 },
  cards:  { x: 340,  y: 552, scale: 1.70 },
  ledger: { x: 800,  y: 196, scale: 1.70 },
  letter: { x: 1262, y: 150, scale: 1.55 },
  /* off-centre on purpose: the search panel opens on the left, so the
     camera parks the inkwell in the right half of the screen. On a
     phone the panel is a bottom sheet, so the inkwell goes up instead. */
  ink:    { x: 1150, y: 650, scale: 1.50, nx: 1320, ny: 820 }
};
var STOPS_WIDE   = ["desk", "book", "cards", "ledger", "letter", "ink"];
var STOPS_NARROW = ["book", "cards", "ledger", "letter", "ink"];
var STOPS = STOPS_WIDE;
var scaleMul = 1, centreYFrac = 0.5, narrow = false;

/* =============================================================
   2. THE VIEWPORT
   The viewBox WIDTH is pinned at 1200 and only its height follows
   the screen's aspect ratio. That is the whole mobile fix: an
   object covers the same fraction of the screen on a phone as on
   a laptop, so one set of scale numbers works everywhere.
   ============================================================= */

var VW = 1200, VH = 750;

function sizeViewport() {
  VH = 1200 * (window.innerHeight / window.innerWidth);
  svg.setAttribute("viewBox", "0 0 " + VW + " " + VH);

  /* A portrait phone cannot show a wide desk as an overview without
     shrinking it to a postage stamp. So on narrow screens we drop
     the wide shot entirely, zoom each object to fill the width, and
     sit it a little above centre to clear the nav bar. The tour
     still works; you just never see the whole desk at once. */
  narrow      = window.innerWidth < 700;
  STOPS       = narrow ? STOPS_NARROW : STOPS_WIDE;
  scaleMul    = narrow ? 1.7 : 1;
  centreYFrac = narrow ? 0.44 : 0.5;
  if (narrow) frameNarrow();
}

/* =============================================================
   2b. PHONE FRAMING
   On a phone each stop has a card of real text at the bottom of the
   screen (#bookCard, #worksCard, #ledgerCard, #letterCard), because
   words drawn on the desk come out at 8px there. So the camera fits
   each object, whole, into the space left above its card. Measured
   from the object's focus ring, so moving an object needs no edit.
   ============================================================= */

var NARROW_FIT = { book: ["oBook", "bookCard"], cards: ["oCards", "worksCard"],
                   ledger: ["oLedger", "ledgerCard"], letter: ["oSeal", "letterCard"] };

function frameNarrow() {
  var k = VW / window.innerWidth;                 /* screen px -> viewBox units */
  var navH = document.getElementById("nav").offsetHeight;
  var camInv = camera.getCTM() && camera.getCTM().inverse();
  if (!camInv) return;
  Object.keys(NARROW_FIT).forEach(function (stop) {
    var ring = document.querySelector("#" + NARROW_FIT[stop][0] + " .focus-ring");
    var card = document.getElementById(NARROW_FIT[stop][1]);
    if (!ring) return;
    var m = camInv.multiply(ring.getCTM()), b = ring.getBBox();
    var xs = [], ys = [];
    [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].forEach(function (c) {
      xs.push(m.a * c[0] + m.c * c[1] + m.e); ys.push(m.b * c[0] + m.d * c[1] + m.f);
    });
    var x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs);
    var y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys);
    /* a small phone on its side: the card sits in the left half (style.css),
       so the object takes the right half and the full height */
    var side = window.innerHeight <= 520;
    var cardH = side ? 0 : (card && card.offsetHeight ? card.offsetHeight : window.innerHeight * 0.42);
    var top = 12, bottom = window.innerHeight - navH - 10 - cardH - 12;
    if (bottom - top < 120) bottom = top + 120;     /* very short screens: overlap a little */
    var fitW = side ? VW * 0.46 : VW * 0.92;
    var s = Math.min(fitW / (x1 - x0), k * (bottom - top) / (y1 - y0));
    var yc = k * (top + bottom) / 2;
    var v = VIEWS[stop];
    v.ns = s;
    v.nx = (x0 + x1) / 2 - (side ? VW * 0.25 / s : 0);
    v.ny = (y0 + y1) / 2 + (VH * centreYFrac - yc) / s;
  });
}

/* =============================================================
   3. THE CAMERA
   Scale the world, then slide the target point to the middle.
   Read the transform right to left — that is the order SVG
   applies it. Swap the two and the zoom flies off target.
   ============================================================= */

var drift = { x: 0, y: 0 };
var cam   = { x: VIEWS.desk.x, y: VIEWS.desk.y, scale: VIEWS.desk.scale };

function apply() {
  var tx = VW / 2 - cam.scale * cam.x + drift.x;
  var ty = VH * centreYFrac - cam.scale * cam.y + drift.y;
  camera.setAttribute("transform", "translate(" + tx + "," + ty + ") scale(" + cam.scale + ")");
}

/* =============================================================
   4. SCROLL DRIVES THE CAMERA
   Six stops over six screens of scrolling. Work out which pair of
   stops we are between, how far between them, and average the two
   views. A keyframe animation whose timeline is the scrollbar.
   ============================================================= */

function lerp(a, b, t) { return a + (b - a) * t; }
function vx(v) { return (narrow && v.nx !== undefined) ? v.nx : v.x; }
function vy(v) { return (narrow && v.ny !== undefined) ? v.ny : v.y; }
function vs(v) { return (narrow && v.ns !== undefined) ? v.ns : v.scale * scaleMul; }

/* Linear t would make the camera arrive and leave at full speed,
   which reads as mechanical. Smoothstep eases both ends, so each
   stop feels like somewhere the camera settles. */
function smoothstep(t) { return t * t * (3 - 2 * t); }

function cameraFromScroll() {
  if (flight) return;   /* a click-jump owns the camera until it lands */
  var span = hero.offsetHeight - window.innerHeight;   // scrollable distance
  var progress = span > 0 ? window.scrollY / span : 0;
  progress = Math.max(0, Math.min(1, progress));

  var p = progress * (STOPS.length - 1);
  var i = Math.min(Math.floor(p), STOPS.length - 2);
  var t = smoothstep(p - i);

  var a = VIEWS[STOPS[i]], b = VIEWS[STOPS[i + 1]];
  cam.x     = lerp(vx(a), vx(b), t);
  cam.y     = lerp(vy(a), vy(b), t);
  cam.scale = lerp(vs(a), vs(b), t);

  markCurrent(STOPS[Math.round(p)]);

  /* just after an interrupted flight, glide from where the camera was
     onto the scroll path instead of snapping to it */
  if (handoff) {
    var h = Math.min(1, (performance.now() - handoff.t0) / 350), e = smoothstep(h);
    cam.x = lerp(handoff.x, cam.x, e); cam.y = lerp(handoff.y, cam.y, e);
    cam.scale = lerp(handoff.scale, cam.scale, e);
    if (h < 1) requestAnimationFrame(cameraFromScroll); else handoff = null;
  }
  apply();
}


/* Scroll fires far more often than the screen refreshes. Doing the
   work inside one rAF per frame means we never compute a transform
   the browser will not get a chance to paint. */
var queued = false;
function onScroll() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(function () { queued = false; cameraFromScroll(); });
}

/* Where in the page a given stop sits. Clicking an object scrolls
   here, which is why click and scroll can never disagree — there
   is only one source of truth, and it is scrollY. */
function scrollYForStop(n) {
  var span = hero.offsetHeight - window.innerHeight;
  return span * (n / (STOPS.length - 1));
}

/* Stops are named, not numbered, because the list differs between
   wide and narrow screens. A name that is not on this screen's tour
   (the wide desk shot, on a phone) falls back to the first stop. */
function stopIndex(name) {
  var i = STOPS.indexOf(name);
  return i < 0 ? 0 : i;
}

/* The browser's own scroll-behavior:smooth runs for a fixed, short
   time whatever the distance, so a jump of three thousand pixels
   arrives as a lurch. This tweens it ourselves instead: the duration
   grows with the distance, and easeInOutCubic means the camera pulls
   away and settles rather than starting and stopping at full speed. */
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

var tween = null;

/* A click-jump flies the camera straight from where it is to where it
   is going. Following the scroll route instead would pass through every
   stop in between and ease to a near-halt at each one, which reads as
   stutter on a long jump (book to letters crosses two other stops).
   The scroll still moves underneath, in step, so scroll position stays
   the one source of truth once the flight lands. */
var flight = null, handoff = null;

function cancelTween() {
  if (tween) { cancelAnimationFrame(tween); tween = null; }
  if (flight) {
    flight = null;
    handoff = { x: cam.x, y: cam.y, scale: cam.scale, t0: performance.now() };
    cameraFromScroll();
  }
}

function smoothScrollTo(targetY, toView) {
  cancelTween(); handoff = null;
  var startY = window.scrollY;
  var dist   = targetY - startY;
  if (Math.abs(dist) < 2) return;
  if (reduced) { window.scrollTo(0, targetY); return; }

  /* longer jumps take a little longer, but never crawl */
  var hops = Math.abs(dist) / Math.max(1, scrollYForStop(1));
  var dur  = Math.min(2000, 900 + hops * 320);
  var from = { x: cam.x, y: cam.y, scale: cam.scale };
  var to   = toView ? { x: vx(toView), y: vy(toView), scale: vs(toView) } : null;
  /* pull back a little mid-flight, more for longer trips */
  var dip  = to ? Math.min(0.3, Math.hypot(to.x - from.x, to.y - from.y) / 2200) : 0;
  flight = to ? true : null;
  var t0 = null;

  function step(ts) {
    if (t0 === null) t0 = ts;
    var p = Math.min(1, (ts - t0) / dur), e = easeInOutCubic(p);
    if (to) {
      cam.x = lerp(from.x, to.x, e);
      cam.y = lerp(from.y, to.y, e);
      cam.scale = lerp(from.scale, to.scale, e) * (1 - dip * Math.sin(Math.PI * e));
      apply();
    }
    window.scrollTo(0, startY + dist * e);
    if (p < 1) tween = requestAnimationFrame(step);
    else { tween = null; flight = null; cameraFromScroll(); }
  }
  tween = requestAnimationFrame(step);
}

/* If the visitor touches the scroll themselves mid-flight, they win.
   Fighting a user's own scroll input is the fastest way to make a
   page feel broken. */
["wheel", "touchstart", "pointerdown"].forEach(function (ev) {
  window.addEventListener(ev, cancelTween, { passive: true });
});
window.addEventListener("keydown", function (e) {
  if (e.key.indexOf("Arrow") === 0 || e.key === "PageDown" || e.key === "PageUp" ||
      e.key === "Home" || e.key === "End" || e.key === " ") cancelTween();
});

function goToStop(name) {
  var i = stopIndex(name);
  smoothScrollTo(scrollYForStop(i), VIEWS[STOPS[i]]);
  if (flight) markCurrent(STOPS[i]);   /* the nav shows where we're going, not what we pass */
}

/* =============================================================
   5. PARALLAX
   The camera drifts a few pixels against the mouse. Small enough
   to be subliminal; most of why the scene reads as a space.
   ============================================================= */

var MAX_DRIFT = 16;
function onMouseMove(e) {
  drift.x = ((e.clientX / window.innerWidth)  - 0.5) * -MAX_DRIFT * 2;
  drift.y = ((e.clientY / window.innerHeight) - 0.5) * -MAX_DRIFT * 2;
  apply();
}

/* =============================================================
   6. THE CURSOR
   nib follows exactly; ring follows with lag; ink dries behind.
   The lag is a lerp toward the target each frame — it never quite
   arrives, which is exactly why it feels like it has weight.
   ============================================================= */

var hasPointer = window.matchMedia("(pointer:fine)").matches;

if (hasPointer) {
  document.body.classList.add("has-pointer");

  var nib  = document.createElement("div"); nib.id  = "nib";
  var ring = document.createElement("div"); ring.id = "ring";
  document.body.appendChild(nib);
  document.body.appendChild(ring);

  var mx = innerWidth / 2, my = innerHeight / 2, rx = mx, ry = my;
  var lastX = mx, lastY = my;

  document.addEventListener("mousemove", function (e) {
    mx = e.clientX; my = e.clientY;
    nib.style.opacity = "1"; ring.style.opacity = ".55";
    onMouseMove(e);
    if (!reduced) dropInk();
  });
  document.addEventListener("mouseleave", function () {
    nib.style.opacity = "0"; ring.style.opacity = "0";
  });

  /* One drop per 30px travelled, not per event. Mousemove can fire
     a hundred times a second; spacing by distance keeps the trail
     even at any speed and caps how many nodes exist at once. */
  function dropInk() {
    if (Math.hypot(mx - lastX, my - lastY) < 30) return;
    lastX = mx; lastY = my;
    var d = document.createElement("div");
    d.className = "drop";
    d.style.transform = "translate(" + mx + "px," + my + "px)";
    document.body.appendChild(d);
    var x = mx, y = my;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        d.style.opacity = "0";
        d.style.transform = "translate(" + x + "px," + y + "px) scale(.2)";
      });
    });
    setTimeout(function () { d.remove(); }, 780);
  }

  (function frame() {
    /* Fraction of the remaining gap closed each frame. Higher is
       snappier: 0.15 trailed noticeably, 0.32 keeps the sense of
       weight without feeling like lag. */
    rx += (mx - rx) * 0.32;
    ry += (my - ry) * 0.32;
    nib.style.transform  = "translate(" + mx + "px," + my + "px)";
    ring.style.transform = "translate(" + rx + "px," + ry + "px)";
    requestAnimationFrame(frame);
  })();

  /* One listener on the document instead of one per element, so
     buttons created later (search results, suggestions) get the
     hover effect too without anyone remembering to wire them up. */
  document.addEventListener("mouseover", function (e) {
    ring.classList.toggle("wide", !!e.target.closest(".obj, button, a, input"));
  });
}

/* =============================================================
   7. INTERACTION
   ============================================================= */

var announce = document.createElement("p");
announce.className = "sr-only";
announce.setAttribute("aria-live", "polite");
document.body.appendChild(announce);

var navButtons = Array.prototype.slice.call(document.querySelectorAll("#nav button[data-stop]"));
var currentStop = null;

function markCurrent(name) {
  if (name === currentStop) return;
  currentStop = name;
  navButtons.forEach(function (b) {
    b.setAttribute("aria-current", b.dataset.stop === name ? "true" : "false");
  });
  announce.textContent = "Viewing " + name;
  var atInk = name === "ink";
  askPanel.classList.toggle("open", atInk && onDesk());
  syncDeskCards();
  centreNavButton();
  if (atInk) loadIndex().catch(function () {});   /* small file: prefetch */
}

navButtons.forEach(function (b) {
  b.addEventListener("click", function () { goToStop(b.dataset.stop); });
});

/* The inkwell is the last stop, so "current stop" stays "ink" after the
   visitor scrolls on past the desk into the reading page. The panel is
   for the desk only: hide it once the desk has mostly scrolled away. */
function onDesk() {
  return window.scrollY < hero.offsetHeight - window.innerHeight * 0.6;
}
window.addEventListener("scroll", function () {
  var show = currentStop === "ink" && onDesk();
  if (askPanel.classList.contains("open") !== show) askPanel.classList.toggle("open", show);
  syncDeskCards();
}, { passive: true });

/* the phone cards (index.html, after #ledgerCard): one per stop, shown
   while the camera is there and the desk is on screen */
var deskCards = Array.prototype.slice.call(document.querySelectorAll(".deskcard"));
function syncDeskCards() {
  var desk = onDesk();
  deskCards.forEach(function (c) {
    var show = desk && c.dataset.for === currentStop;
    if (c.classList.contains("open") !== show) c.classList.toggle("open", show);
  });
}

/* on a phone the nav is one row that scrolls sideways: keep the
   current stop's button in view */
function centreNavButton() {
  var nav = document.getElementById("nav");
  if (nav.scrollWidth <= nav.clientWidth) return;
  var b = nav.querySelector('button[aria-current="true"]');
  if (!b) return;
  var left = b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2;
  if (nav.scrollTo) nav.scrollTo({ left: left, behavior: reduced ? "auto" : "smooth" });
  else nav.scrollLeft = left;
}

var OBJECT_STOP = { oBook: "book", oCards: "cards", oInk: "ink", oLedger: "ledger", oSeal: "letter" };
Object.keys(OBJECT_STOP).forEach(function (id) {
  var el = document.getElementById(id);
  el.addEventListener("click", function () { goToStop(OBJECT_STOP[id]); });
  el.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goToStop(OBJECT_STOP[id]); }
  });
});

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && e.target.tagName !== "INPUT") goToStop(STOPS[0]);
});

function toggleLamp() {
  var next = document.documentElement.getAttribute("data-theme") === "ink" ? "parchment" : "ink";
  document.documentElement.setAttribute("data-theme", next);
  setLight();   /* swap to the light painted for this theme */
  try { localStorage.setItem("desk-theme", next); } catch (err) {}
  announce.textContent = next === "ink" ? "Lamp out" : "Lamp lit";
}
document.getElementById("oLamp").addEventListener("click", toggleLamp);
document.getElementById("oLamp").addEventListener("keydown", function (e) {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleLamp(); }
});
document.getElementById("btnLamp").addEventListener("click", toggleLamp);

/* localStorage throws outright in some private-browsing modes, so
   an unguarded read here would kill every line below it. */
try {
  var saved = localStorage.getItem("desk-theme");
  if (saved) document.documentElement.setAttribute("data-theme", saved);
} catch (err) {}
