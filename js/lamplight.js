/* lamplight.js — shows the pre-painted light for the current theme
   Part of anuradha1304.github.io. The page loads desk.js, search.js,
   lamplight.js and main.js in that order; they share one scope, so a
   function in one file can be called from another. main.js starts it all. */

"use strict";

/* =============================================================
   LAMPLIGHT — painted ahead of time, shipped as images
   Soft light needs blur, and blur redrawn every frame inside a
   moving camera made the page crawl. Painting it in the browser
   with a canvas also failed on browsers and privacy settings that
   block canvas read-back, leaving no light at all. So the light is
   painted once, ahead of time (bake.py), saved in lamplight/, and
   the page just shows the image that matches the theme.
   ============================================================= */

var lightBase = document.getElementById("lightBase");

function setLight() {
  var t = document.documentElement.getAttribute("data-theme") === "ink" ? "ink" : "parchment";
  lightBase.setAttribute("href", "lamplight/light-" + t + ".webp");
  document.querySelectorAll("image.ray").forEach(function (im) {
    im.setAttribute("href", "lamplight/ray-" + t + ".webp");
  });
}

/* The book's words only turn to dark ink (ink theme) once the light
   has actually arrived. If the image never loads, they stay light and
   readable on the unlit page instead of vanishing dark-on-dark. */
lightBase.addEventListener("load",  function () { document.documentElement.classList.add("lit"); });
lightBase.addEventListener("error", function () { document.documentElement.classList.remove("lit"); });
