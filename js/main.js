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
  hero.style.height = (STOPS.length * 100) + "vh";  /* one screen per stop */
  if (keep && STOPS.indexOf(keep) >= 0) window.scrollTo(0, scrollYForStop(STOPS.indexOf(keep)));
  cameraFromScroll();
}

setLight();
window.addEventListener("scroll", onScroll, { passive: true });
window.addEventListener("resize", layout);
layout();

var cue = document.getElementById("scrollcue");
setTimeout(function () { cue.classList.add("show"); }, 1800);
window.addEventListener("scroll", function () {
  if (window.scrollY > 80) cue.classList.remove("show");
}, { passive: true });
