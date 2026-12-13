/* cozy.js — the small living things on the desk
   Part of anuradha1304.github.io. Loaded after desk.js, search.js and
   lamplight.js; it only listens to the page and never changes how the
   camera or the search work.

     0. stillness  while the camera travels, every animation pauses, so
                   the camera gets the whole frame budget
     1. sound      off until the visitor turns it on. Each thing on the
                   desk has its own sound, all made in the browser from
                   noise and sine waves (no audio files):
                   book: a page turns · works: cards slide · letter: the
                   seal cracks, paper slides out, a pen writes · inkwell:
                   a drop of ink · lamp: the pull-chain · coffee: a spoon
                   against porcelain · cat: snores asleep, purrs awake
     2. arrival    when the camera settles on something, it reacts
     3. book       a page turns over
     4. coffee     steam leans away from the cursor; a click ripples it
     5. letter     opens on arrival, closes when you leave
     6. cat        sleeps; wakes and watches a nearby cursor; purrs while
                   you stay; slow-blinks (cat for "I like you") on a click */

"use strict";

(function () {
  var root = document.documentElement;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion:reduce)").matches;
  var finePointer = window.matchMedia("(pointer:fine)").matches;

  function currentStop() {
    var b = document.querySelector('#nav button[aria-current="true"]');
    return b ? b.dataset.stop : null;
  }

  /* =============================================================
     1. SOUND
     master -> (dry + a small room reverb) -> speakers
     ============================================================= */

  var AC = null, master = null, bus = null;
  var soundOn = false;
  var btnSound = document.getElementById("btnSound");

  function audio() {
    if (!AC) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      AC = new Ctx();
      master = AC.createGain(); master.gain.value = 0; master.connect(AC.destination);
      bus = AC.createGain(); bus.gain.value = 1;
      /* a small wooden room: 1.1s of decaying noise as an impulse response */
      var len = AC.sampleRate * 1.1, ir = AC.createBuffer(2, len, AC.sampleRate);
      for (var c = 0; c < 2; c++) {
        var d = ir.getChannelData(c);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      var verb = AC.createConvolver(); verb.buffer = ir;
      var wet = AC.createGain(); wet.gain.value = 0.22;
      var warm = AC.createBiquadFilter(); warm.type = "lowpass"; warm.frequency.value = 5200;
      bus.connect(warm); warm.connect(master);
      warm.connect(verb); verb.connect(wet); wet.connect(master);
    }
    if (AC.state === "suspended") AC.resume();
    return AC;
  }

  var WHITE = null;
  function white() {
    if (!WHITE) {
      WHITE = AC.createBuffer(1, AC.sampleRate * 3, AC.sampleRate);
      var d = WHITE.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return WHITE;
  }

  /* One shaped burst of filtered noise: the building block of paper,
     cards, pens, breath and purring. */
  function burst(t, o) {
    var src = AC.createBufferSource(); src.buffer = white();
    var f = AC.createBiquadFilter(); f.type = o.type || "bandpass";
    f.frequency.setValueAtTime(o.f, t); f.Q.value = o.q || 1;
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.ft || o.dur));
    var g = AC.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.peak, t + o.a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(o.to || bus);
    src.start(t, Math.random() * 1.2); src.stop(t + o.dur + 0.05);
    return g;
  }

  /* A struck object: a few sine partials, each ringing down. */
  function ring(t, partials, peak, decay) {
    partials.forEach(function (p, i) {
      var o = AC.createOscillator(), g = AC.createGain();
      o.frequency.value = p;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak / (i + 1), t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay / (1 + i * 0.5));
      o.connect(g); g.connect(bus); o.start(t); o.stop(t + decay + 0.05);
    });
  }

  var SFX = {
    /* a page lifting, sweeping over, and settling */
    page: function (t) {
      burst(t, { f: 700, f2: 2600, ft: 0.38, q: 0.7, a: 0.3, dur: 0.62, peak: 0.75 });
      for (var i = 0; i < 6; i++)          /* the papery crinkle along the way */
        burst(t + 0.08 + i * 0.07 + Math.random() * 0.03, { type: "highpass", f: 3000, a: 0.005, dur: 0.03, peak: 0.07 + Math.random() * 0.06 });
      burst(t + 0.6, { type: "lowpass", f: 380, a: 0.01, dur: 0.22, peak: 0.55 });   /* lands */
    },
    /* the fanned cards sliding over each other */
    cards: function (t) {
      [0, 0.16, 0.3].forEach(function (d, i) {
        burst(t + d, { f: 2400 + i * 400, f2: 3800, q: 1.2, a: 0.04, dur: 0.17, peak: 0.22 });
        burst(t + d + 0.15, { type: "lowpass", f: 900, a: 0.003, dur: 0.05, peak: 0.25 });
      });
    },
    /* the wax seal cracks, the flap opens, the paper slides out */
    seal: function (t) {
      [0, 0.018, 0.041, 0.07].forEach(function (d, i) {
        burst(t + d, { type: "highpass", f: 1800 + i * 500, a: 0.002, dur: 0.025, peak: 0.45 - i * 0.08 });
      });
      burst(t, { f: 650, q: 1.5, a: 0.004, dur: 0.07, peak: 0.3 });
      burst(t + 0.55, { f: 1300, f2: 2200, q: 0.8, a: 0.2, dur: 0.6, peak: 0.16 });    /* flap */
      burst(t + 1.25, { f: 3600, f2: 2600, q: 0.6, a: 0.5, dur: 1.4, peak: 0.13 });     /* paper */
      SFX.pen(t + 2.3, 2.0);                                                              /* handwriting */
    },
    /* a nib scratching: short irregular strokes */
    pen: function (t, len) {
      var x = t, end = t + (len || 1.1);
      while (x < end) {
        var d = 0.05 + Math.random() * 0.12;
        burst(x, { f: 3800 + Math.random() * 1800, q: 3, a: 0.01, dur: d, peak: 0.06 + Math.random() * 0.07 });
        x += d + 0.02 + Math.random() * 0.08;
      }
    },
    /* a drop of ink: a tiny rising plip, and a smaller echo */
    ink: function (t) {
      [[0, 650, 1500, 0.32], [0.13, 1000, 2100, 0.13]].forEach(function (p) {
        var o = AC.createOscillator(), g = AC.createGain();
        o.frequency.setValueAtTime(p[1], t + p[0]);
        o.frequency.exponentialRampToValueAtTime(p[2], t + p[0] + 0.05);
        g.gain.setValueAtTime(0.0001, t + p[0]);
        g.gain.exponentialRampToValueAtTime(p[3], t + p[0] + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + p[0] + 0.11);
        o.connect(g); g.connect(bus); o.start(t + p[0]); o.stop(t + p[0] + 0.15);
      });
    },
    /* the lamp's pull-chain: down click, up click */
    lamp: function (t) {
      ring(t, [3100, 4900, 7200], 0.16, 0.05);
      burst(t, { type: "highpass", f: 2500, a: 0.001, dur: 0.02, peak: 0.25 });
      ring(t + 0.11, [2300, 3700], 0.11, 0.05);
      burst(t + 0.11, { type: "highpass", f: 2000, a: 0.001, dur: 0.02, peak: 0.16 });
    },
    /* a teaspoon touching a porcelain cup, twice */
    clink: function (t) {
      ring(t, [2380, 3870, 5640, 7310], 0.2, 0.9);
      ring(t + 0.16, [2380, 3870, 5640], 0.08, 0.6);
      burst(t + 0.05, { type: "lowpass", f: 700, a: 0.08, dur: 0.4, peak: 0.08 });     /* the coffee sloshes */
    }
  };

  function play(name) {
    if (!soundOn || !AC) return;
    SFX[name](AC.currentTime + 0.02);
  }

  function setSound(on) {
    soundOn = on;
    btnSound.setAttribute("aria-pressed", on ? "true" : "false");
    btnSound.textContent = on ? "sound on" : "sound";
    try { localStorage.setItem("desk-sound", on ? "on" : "off"); } catch (e) {}
    if (on) {
      var a = audio(); if (!a) return;
      master.gain.cancelScheduledValues(a.currentTime);
      master.gain.setTargetAtTime(0.9, a.currentTime, 0.15);
      setTimeout(function () { play("ink"); }, 120);          /* a little hello */
    } else if (AC) {
      master.gain.cancelScheduledValues(AC.currentTime);
      master.gain.setTargetAtTime(0, AC.currentTime, 0.15);
    }
    catSound();
  }
  btnSound.addEventListener("click", function () { setSound(!soundOn); });

  /* Browsers only allow sound after the visitor does something, so a
     remembered "on" waits for their first click or key press. */
  try {
    if (localStorage.getItem("desk-sound") === "on") {
      btnSound.textContent = "sound (tap anywhere)";
      var wakeAudio = function () {
        window.removeEventListener("pointerdown", wakeAudio);
        window.removeEventListener("keydown", wakeAudio);
        setSound(true);
      };
      window.addEventListener("pointerdown", wakeAudio);
      window.addEventListener("keydown", wakeAudio);
    }
  } catch (e) {}

  /* the lamp */
  ["btnLamp", "oLamp"].forEach(function (id) {
    var el = document.getElementById(id);
    el.addEventListener("click", function () { play("lamp"); });
    el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") play("lamp"); });
  });

  /* the inkwell: a drop when you ask, a pen when the answer is written */
  document.getElementById("askForm").addEventListener("submit", function () { play("ink"); });
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      if (m.target.classList && m.target.classList.contains("answer-text") &&
          m.target.childNodes.length === 1 && m.addedNodes.length && soundOn) SFX.pen(AC.currentTime + 0.02, 1.4);
    });
  }).observe(document.getElementById("askResults"), { childList: true, subtree: true });

  /* =============================================================
     0 + 2. STILLNESS WHILE MOVING, AND ARRIVALS
     The camera is driven by scrolling, so "moving" is simply "the page
     scrolled in the last moment". When it settles on a new stop, that
     thing on the desk reacts.
     ============================================================= */

  var moveTimer = null, settled = null;

  window.addEventListener("scroll", function () {
    if (!root.classList.contains("moving")) root.classList.add("moving");
    clearTimeout(moveTimer);
    moveTimer = setTimeout(settle, 140);
  }, { passive: true });

  function settle() {
    root.classList.remove("moving");
    var s = currentStop();
    if (s && s !== settled) { settled = s; arrive(s); }
    catSound();
  }
  setTimeout(function () { settled = currentStop(); }, 300);  /* no fanfare on page load */

  function arrive(stop) {
    if (stop === "book") turnPage();
    if (stop === "cards") play("cards");
    if (stop === "ink") play("ink");
    if (stop === "letter") openLetter();
  }

  /* On a phone nothing scrolls when you tap a thing — the camera flies
     to it — so arrivals cannot wait on a scroll settling. Watch the
     stop itself, and react once the flight has landed. */
  var arriveTimer = null;
  function stopChanged() {
    clearTimeout(arriveTimer);
    arriveTimer = setTimeout(function () {
      var s = currentStop();
      if (s && s !== settled) { settled = s; arrive(s); }
    }, 700);
  }

  /* the letter closes as soon as the camera starts to leave it */
  var letter = document.getElementById("oSeal");
  new MutationObserver(function () {
    if (currentStop() !== "letter") letter.classList.remove("open");
    /* on a laptop the scroll settling still does this, and waits for the
       camera to land rather than guessing at a duration */
    if (typeof narrow !== "undefined" && narrow) stopChanged();
  }).observe(document.getElementById("nav"), { attributes: true, subtree: true, attributeFilter: ["aria-current"] });

  /* =============================================================
     3. BOOK — a page turns over from right to left
     ============================================================= */

  var turn = document.getElementById("turnPage");
  var SPINE = 850, turning = false;

  function turnPage() {
    if (turning) return;
    play("page");
    if (reduceMotion) return;
    turning = true;
    var t0 = null, DUR = 1050;
    function ease(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
    function frame(ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min(1, (ts - t0) / DUR);
      var th = Math.PI * (0.06 + 0.94 * ease(p));
      var sx = Math.cos(th), lift = Math.sin(th);
      /* foreshortened as it rises, a slight curl at the top edge */
      turn.setAttribute("transform",
        "translate(" + SPINE + " 465) scale(" + sx.toFixed(4) + " " + (1 + lift * 0.025).toFixed(4) + ") skewY(" + (-lift * 3).toFixed(2) + ") translate(" + (-SPINE) + " -465)");
      turn.setAttribute("opacity", (p < 0.08 ? p / 0.08 : p > 0.82 ? (1 - p) / 0.18 : 1).toFixed(3));
      if (p < 1) requestAnimationFrame(frame);
      else { turn.setAttribute("opacity", "0"); turning = false; }
    }
    requestAnimationFrame(frame);
  }
  /* already at the book? clicking it turns another page */
  document.getElementById("oBook").addEventListener("click", function () {
    if (settled === "book" && !root.classList.contains("moving")) turnPage();
  });

  /* =============================================================
     4. COFFEE — steam leans away from the cursor; click to stir
     ============================================================= */

  var steam = document.getElementById("steamLean");
  var coffee = document.getElementById("coffee");
  var cup = coffee.querySelector("circle");
  var lean = 0, leanTarget = 0, leaning = false;

  function leanFrame() {
    lean += (leanTarget - lean) * 0.08;
    steam.setAttribute("transform", "skewX(" + lean.toFixed(2) + ")");
    if (Math.abs(leanTarget - lean) > 0.05) requestAnimationFrame(leanFrame);
    else leaning = false;
  }

  if (finePointer && !reduceMotion) {
    window.addEventListener("mousemove", function (e) {
      if (root.classList.contains("moving")) return;
      var r = cup.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = e.clientX - cx, dy = e.clientY - (cy - r.height * 0.6);
      var d = Math.hypot(dx, dy), reach = Math.max(150, r.width * 1.6);
      leanTarget = d < reach ? Math.max(-24, Math.min(24, (dx > 0 ? 1 : -1) * (1 - d / reach) * 30)) : 0;
      if (!leaning) { leaning = true; requestAnimationFrame(leanFrame); }
    }, { passive: true });
  }

  coffee.addEventListener("click", function (e) {
    e.stopPropagation();
    coffee.classList.remove("sip");
    void coffee.getBoundingClientRect();     /* restart the ripple */
    coffee.classList.add("sip");
    setTimeout(function () { coffee.classList.remove("sip"); }, 1700);
    play("clink");
  });

  /* =============================================================
     5. LETTER — opens when the camera arrives
     ============================================================= */

  function openLetter() {
    if (letter.classList.contains("open")) return;
    letter.classList.add("open");
    play("seal");
  }

  /* =============================================================
     6. CAT
     ============================================================= */

  var cat = document.getElementById("cat");
  var head = cat.querySelector(".head");
  var pupils = cat.querySelectorAll(".pupil");
  var breath = cat.querySelector(".breath");
  var EYES = [[-33.5, -4], [-15.5, -4]];
  var sleepTimer = null, awake = false, petting = false;

  function wake(ms) {
    if (!awake) { awake = true; cat.classList.add("awake"); catSound(); }
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(function () {
      awake = false; petting = false; cat.classList.remove("awake"); catSound();
    }, ms || 2800);
  }

  function lookAt(clientX, clientY) {
    var m = head.getScreenCTM();
    if (!m) return;
    var p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    pupils.forEach(function (el, i) {
      var ex = EYES[i][0], ey = EYES[i][1];
      var dx = p.x - ex, dy = p.y - ey, d = Math.hypot(dx, dy) || 1;
      el.setAttribute("cx", (ex + dx / d * 2.3).toFixed(2));
      el.setAttribute("cy", (ey + dy / d * 1.3).toFixed(2));
    });
  }

  if (finePointer) {
    window.addEventListener("mousemove", function (e) {
      if (root.classList.contains("moving")) return;
      var r = cat.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var d = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (d < Math.max(160, r.width * 1.3)) {
        var over = d < r.width * 0.45;          /* hand right on the cat: petting */
        if (over !== petting) { petting = over; catSound(); }
        wake(over ? 4000 : 2800);
        lookAt(e.clientX, e.clientY);
      }
    }, { passive: true });
  }

  cat.addEventListener("click", function (e) {
    e.stopPropagation();
    wake(5000);
    ["blinking", "purr"].forEach(function (c) { cat.classList.remove(c); });
    void cat.getBoundingClientRect();
    cat.classList.add("blinking", "purr");
    setTimeout(function () { cat.classList.remove("blinking", "purr"); }, 1900);
    petting = true; catSound();
  });

  /* ---- the cat's voice: snoring while asleep, purring while awake.
     Only near the ledger: full volume there, faint from across the
     desk, silent anywhere else. ---- */

  var purrNode = null, snoreTimer = null;

  function catNear() {
    var s = currentStop();
    return s === "ledger" ? 1 : s === "desk" ? 0.35 : 0;
  }

  function startPurr() {
    if (purrNode) return purrNode;
    var t = AC.currentTime;
    var src = AC.createBufferSource(); src.buffer = white(); src.loop = true;
    var lp = AC.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 260;
    var am = AC.createGain(); am.gain.value = 0.5;           /* 0.5 ± 0.5: the flutter */
    var flutter = AC.createOscillator(); flutter.frequency.value = 26;
    var fd = AC.createGain(); fd.gain.value = 0.5; flutter.connect(fd); fd.connect(am.gain);
    var breathe = AC.createOscillator(); breathe.frequency.value = 0.42;  /* in, out */
    var bd = AC.createGain(); bd.gain.value = 0.25;
    var vol = AC.createGain(); vol.gain.value = 0.0001;
    var body = AC.createGain(); body.gain.value = 0.75; breathe.connect(bd); bd.connect(body.gain);
    src.connect(lp); lp.connect(am); am.connect(body); body.connect(vol); vol.connect(bus);
    src.start(t); flutter.start(t); breathe.start(t);
    purrNode = { vol: vol, stop: function (at) { [src, flutter, breathe].forEach(function (n) { n.stop(at); }); } };
    return purrNode;
  }

  function stopPurr() {
    if (!purrNode) return;
    var t = AC.currentTime, p = purrNode; purrNode = null;
    p.vol.gain.cancelScheduledValues(t);
    p.vol.gain.setTargetAtTime(0.0001, t, 0.25);
    p.stop(t + 1.5);
  }

  /* One snore, timed to the breathing animation: a rattly inhale while
     the body swells, a soft breathy exhale as it settles. */
  function snoreOnce(level) {
    var t = AC.currentTime + 0.02;
    var g = AC.createGain(); g.gain.value = level; g.connect(bus);
    var src = AC.createBufferSource(); src.buffer = white();
    var lp = AC.createBiquadFilter(); lp.type = "bandpass"; lp.frequency.value = 420; lp.Q.value = 0.9;
    var rattle = AC.createGain(); rattle.gain.value = 0.55;
    var osc = AC.createOscillator(); osc.frequency.value = 34;
    var od = AC.createGain(); od.gain.value = 0.45; osc.connect(od); od.connect(rattle.gain);
    var env = AC.createGain(); env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.32, t + 1.1);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    src.connect(lp); lp.connect(rattle); rattle.connect(env); env.connect(g);
    src.start(t, Math.random()); osc.start(t); src.stop(t + 2); osc.stop(t + 2);
    burst(t + 2.15, { f: 1500, q: 0.5, a: 0.5, dur: 1.6, peak: 0.07, to: g });   /* exhale */
  }

  function breathPhase() {
    var a = breath.getAnimations ? breath.getAnimations()[0] : null;
    if (!a || a.currentTime == null) return 0;
    return (a.currentTime % 4200) / 4200;
  }

  function catSound() {
    if (!AC) return;
    var near = soundOn ? catNear() : 0;
    if (awake && near) {
      clearTimeout(snoreTimer); snoreTimer = null;
      var p = startPurr();
      p.vol.gain.setTargetAtTime((petting ? 0.9 : 0.5) * near, AC.currentTime, 0.3);
    } else {
      stopPurr();
      if (!awake && near && !snoreTimer) {
        var loop = function () {
          var lvl = soundOn ? catNear() : 0;
          if (awake || !lvl) { snoreTimer = null; return; }
          snoreOnce(lvl);
          snoreTimer = setTimeout(loop, 4200);
        };
        /* start the first snore at the next inhale, so sound and body agree */
        snoreTimer = setTimeout(loop, (1 - breathPhase()) * 4200);
      }
    }
  }
})();
