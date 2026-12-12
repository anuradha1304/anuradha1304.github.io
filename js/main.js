/* main.js — starts everything once all the parts are loaded
   Part of anuradha1304.github.io. The page loads desk.js, search.js,
   lamplight.js and main.js in that order; they share one scope, so a
   function in one file can be called from another. main.js starts it all. */

"use strict";

/* =============================================================
   9. START
   ============================================================= */

var lastWidth = window.innerWidth;
function layout() {
  /* Turning a phone changes the page's height, so the same scrollY would
     land on another stop. When the width changes, stay on the same stop.
     (A height-only change is the address bar sliding: leave scroll alone.) */
  var turned = window.innerWidth !== lastWidth;
  var keep = turned && onDesk() ? currentStop : null;
  lastWidth = window.innerWidth;
  sizeViewport();                                   /* sets STOPS first */
  /* On a phone the desk is one screen and the camera is moved by hand,
     so the hero needs no scroll length. On a laptop the scroll IS the
     camera: one screen of scrolling per stop. */
  hero.style.height = narrow ? "" : (STOPS.length * 100) + "vh";
  if (narrow) {
    frameNarrow();                                  /* cards are laid out by now */
    markCurrent(narrowStop);
    applyNarrow();
    setTouchMode();
  } else if (keep && STOPS.indexOf(keep) >= 0) {
    window.scrollTo(0, scrollYForStop(STOPS.indexOf(keep)));
  }
  cameraFromScroll();
}

setLight();
window.addEventListener("scroll", onScroll, { passive: true });
window.addEventListener("resize", layout);
layout();

document.getElementById("btnWhole").addEventListener("click", function () { goToStop("desk"); });

var cue = document.getElementById("scrollcue");
if (narrow) cue.textContent = "tap a thing · pinch to zoom · scroll to read it all";
setTimeout(function () { cue.classList.add("show"); }, 1800);
window.addEventListener("scroll", function () {
  if (window.scrollY > 80) cue.classList.remove("show");
}, { passive: true });
