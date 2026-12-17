/* ============================================================================
   app.js — «Русь — Империя: карточная дуэль и историческая энциклопедия»
   ----------------------------------------------------------------------------
   Связывает index.html + style.css + data.js. Логика интерфейса, игрового
   стола (онлайн и компаньон), оценивания, тактик, энциклопедии, ленты,
   каталога, печати, звука и анимаций.
   ========================================================================== */

(function () {
  'use strict';

  var D = window.RUS_DATA;
  if (!D) { console.error('data.js не загружен'); return; }

  var BALANCE = D.BALANCE, CATEGORY_ORDER = D.CATEGORY_ORDER, CATS = D.CATEGORIES,
      GRADE_LABELS = D.GRADE_LABELS, CARDS = D.CARDS, CARD_BY_ID = D.CARD_BY_ID,
      CARDS_BY_CATEGORY = D.CARDS_BY_CATEGORY, RULES_CARDS = D.RULES_CARDS,
      ENC_ERAS = D.ENC_ERAS, ENCYCLOPEDIA = D.ENCYCLOPEDIA, ENC_BY_ID = D.ENC_BY_ID,
      TIMELINE = D.TIMELINE, SECRET_CHARTERS = D.SECRET_CHARTERS,
      TSAR_DECREES = D.TSAR_DECREES, DECREE_TYPES = D.DECREE_TYPES, RANKS = D.RANKS;

  document.documentElement.classList.add('js');

  /* ==========================================================================
     УТИЛИТЫ
     ========================================================================== */
  function $(id) { return document.getElementById(id); }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtNum(v) { return Number.isInteger(v) ? String(v) : String(v).replace('.', ','); }
  function ptsWord(v) {
    if (v === 0) return 'баллов';
    if (!Number.isInteger(v)) return 'балла';
    return v === 1 ? 'балл' : 'балла';
  }
  function fmtPts(v) { return fmtNum(v) + ' ' + ptsWord(v); }
  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function show(el, on) { if (el) el.classList.toggle('hidden', !on); }
  function setText(id, v) { var e = $(id); if (e) e.textContent = v; }
  function setHTML(id, v) { var e = $(id); if (e) e.innerHTML = v; }
  function setUse(id, href) { var e = $(id); if (e) e.setAttribute('href', href); }
  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }
  function store(key, val) {
    try {
      if (arguments.length > 1) { localStorage.setItem(key, JSON.stringify(val)); return val; }
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3400);
  }

  /* ==========================================================================
     01. ЗВУКОВОЙ ДВИЖОК (Web Audio API)
     ========================================================================== */
  var SFX = {
    ctx: null, master: null, on: true,
    init: function () {
      if (this.ctx) return;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        var comp = this.ctx.createDynamicsCompressor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.on ? 0.9 : 0;
        this.master.connect(comp); comp.connect(this.ctx.destination);
      } catch (e) { /* звук недоступен */ }
    },
    resume: function () { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
    ready: function () { if (!this.ctx || !this.on) return false; this.resume(); return true; },
    setOn: function (v) {
      this.on = v;
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(v ? 0.9 : 0, this.ctx.currentTime, 0.02);
      store('rus-sound', v ? '1' : '0');
    },
    tone: function (o) {
      if (!this.ctx) return;
      var c = this.ctx, t0 = c.currentTime + (o.t || 0), d = o.d || 0.3;
      var osc = c.createOscillator(), g = c.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f, t0);
      if (o.glide) osc.frequency.exponentialRampToValueAtTime(o.glide, t0 + d);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(o.v || 0.2, t0 + (o.attack || 0.012));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      osc.connect(g);
      var out = g;
      if (o.filter) { var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.filter; g.connect(f); out = f; }
      out.connect(this.master);
      osc.start(t0); osc.stop(t0 + d + 0.06);
    },
    noise: function (o) {
      if (!this.ctx) return;
      var c = this.ctx, d = o.d || 0.15, t0 = c.currentTime + (o.t || 0);
      var len = Math.max(1, Math.floor(d * c.sampleRate));
      var buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      var src = c.createBufferSource(); src.buffer = buf;
      var f = c.createBiquadFilter(); f.type = o.ftype || 'bandpass'; f.Q.value = o.q || 1;
      f.frequency.setValueAtTime(o.f || 1500, t0);
      if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, t0 + d);
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(o.v || 0.2, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0); src.stop(t0 + d + 0.03);
    },
    draw: function () { if (!this.ready()) return; this.noise({ d: .14, v: .5, f: 1900, q: .8, sweep: 850 }); this.tone({ f: 880, glide: 290, d: .06, type: 'triangle', v: .14 }); },
    pick: function () { if (!this.ready()) return; this.noise({ d: .1, v: .34, f: 2400, q: 1.1, sweep: 1100 }); this.tone({ f: 1046.5, d: .07, type: 'triangle', v: .13 }); this.tone({ f: 1567.98, t: .06, d: .14, v: .08 }); },
    flip: function () { if (!this.ready()) return; this.noise({ d: .38, v: .28, f: 550, sweep: 2700, q: .7, ftype: 'lowpass' }); this.tone({ f: 270, glide: 520, d: .32, v: .07 }); },
    paper: function () { if (!this.ready()) return; this.noise({ d: .3, v: .3, f: 1500, q: .6, sweep: 600 }); this.tone({ f: 320, glide: 210, d: .2, v: .05, filter: 900 }); },
    hint: function () { if (!this.ready()) return; this.noise({ d: .12, v: .16, f: 2400, q: 1, sweep: 1200 }); this.tone({ f: 659.25, d: .22, v: .1 }); this.tone({ f: 880, t: .12, d: .3, v: .1 }); },
    good: function (lvl) {
      if (!this.ready()) return;
      var n = [523.25, 659.25, 783.99]; if (lvl >= 2) n.push(1046.5);
      for (var i = 0; i < n.length; i++) { this.tone({ f: n[i], t: i * .045, d: lvl >= 2 ? .95 : .7, type: 'triangle', v: .16 }); this.tone({ f: n[i] * 2, t: i * .045, d: .4, v: .035 }); }
      if (lvl >= 3) this.tone({ f: 1567.98, t: .22, d: .6, v: .06 });
    },
    partial: function () { if (!this.ready()) return; this.tone({ f: 440, d: .24, type: 'triangle', v: .14 }); this.tone({ f: 587.33, t: .11, d: .34, type: 'triangle', v: .12 }); },
    bad: function () { if (!this.ready()) return; this.tone({ f: 150, glide: 70, d: .5, v: .4, filter: 420 }); this.tone({ f: 98, d: .45, t: .02, v: .24, filter: 300 }); },
    timeout: function () { if (!this.ready()) return; this.bad(); this.tone({ f: 120, glide: 58, d: .5, t: .28, v: .34, filter: 350 }); },
    tick: function () { if (!this.ready()) return; this.tone({ f: 1150, d: .05, v: .07 }); },
    roulette: function () { if (!this.ready()) return; this.tone({ f: 900 + Math.random() * 260, d: .04, type: 'square', v: .05, filter: 2600 }); },
    streak: function () { if (!this.ready()) return; var s = [659.25, 783.99, 987.77, 1318.5]; for (var i = 0; i < s.length; i++) this.tone({ f: s[i], t: i * .09, d: .4, type: 'triangle', v: .16 }); this.tone({ f: 1975.5, t: .36, d: .7, v: .05 }); },
    fate: function () { if (!this.ready()) return; this.tone({ f: 392, d: .2, type: 'triangle', v: .16 }); this.tone({ f: 587.33, t: .13, d: .26, type: 'triangle', v: .15 }); this.tone({ f: 880, t: .27, d: .5, v: .11 }); this.noise({ d: .25, v: .12, f: 2600, q: 1.1, sweep: 1200, t: .2 }); },
    veto: function () { if (!this.ready()) return; this.noise({ d: .22, v: .35, f: 1400, q: .9, sweep: 500 }); this.tone({ f: 220, glide: 110, d: .3, v: .25, filter: 500 }); },
    vetoReady: function () { if (!this.ready()) return; this.tone({ f: 523.25, d: .18, type: 'triangle', v: .14 }); this.tone({ f: 783.99, t: .12, d: .26, type: 'triangle', v: .14 }); this.tone({ f: 1046.5, t: .26, d: .5, v: .09 }); },
    offer: function () { if (!this.ready()) return; this.tone({ f: 392, d: .18, type: 'triangle', v: .16 }); this.tone({ f: 523.25, t: .14, d: .26, type: 'triangle', v: .16 }); },
    bluff: function () { if (!this.ready()) return; this.tone({ f: 311.13, d: .16, type: 'sawtooth', v: .12, filter: 1400 }); this.tone({ f: 466.16, t: .13, d: .3, type: 'sawtooth', v: .11, filter: 1600 }); this.noise({ d: .2, v: .14, f: 900, q: .8, sweep: 2200 }); },
    bluffWin: function () { if (!this.ready()) return; var s = [523.25, 783.99, 1046.5, 1567.98]; for (var i = 0; i < s.length; i++) this.tone({ f: s[i], t: i * .08, d: .5, type: 'triangle', v: .15 }); },
    auction: function () { if (!this.ready()) return; this.tone({ f: 220, d: .12, type: 'square', v: .1, filter: 1200 }); this.noise({ d: .1, v: .2, f: 1800, q: 1.2 }); this.tone({ f: 330, t: .14, d: .16, type: 'square', v: .09, filter: 1400 }); },
    coup: function () { if (!this.ready()) return; this.tone({ f: 73.42, glide: 49, d: .9, v: .42, filter: 260 }); this.tone({ f: 146.83, t: .05, d: .7, type: 'triangle', v: .2, filter: 600 }); this.noise({ d: .6, v: .24, f: 400, q: .7, sweep: 2200 }); this.tone({ f: 392, t: .42, d: .5, type: 'triangle', v: .16 }); this.tone({ f: 587.33, t: .56, d: .7, type: 'triangle', v: .14 }); },
    gramota: function () { if (!this.ready()) return; this.noise({ d: .24, v: .22, f: 1300, q: .8, sweep: 700 }); var c = [415.3, 554.37, 659.25]; for (var i = 0; i < c.length; i++) this.tone({ f: c[i], t: .1 + i * .06, d: .9, type: 'triangle', v: .13, attack: .03 }); },
    decree: function () { if (!this.ready()) return; this.noise({ d: .3, v: .3, f: 1200, q: .8, sweep: 600 }); var c = [392, 523.25, 659.25]; for (var i = 0; i < c.length; i++) this.tone({ f: c[i], t: .1 + i * .05, d: .8, type: 'triangle', v: .12, attack: .03 }); },
    fanfare: function () {
      if (!this.ready()) return;
      var s = [392, 523.25, 659.25, 783.99], i;
      this.tone({ f: 82, glide: 48, d: .32, v: .5, filter: 220 });
      for (i = 0; i < s.length; i++) { this.tone({ f: s[i], t: i * .17, d: .34, type: 'triangle', v: .22 }); this.tone({ f: s[i], t: i * .17, d: .3, type: 'square', v: .045, filter: 2200 }); }
      var c = [523.25, 659.25, 783.99, 1046.5];
      for (i = 0; i < c.length; i++) this.tone({ f: c[i], t: .72, d: 1.5, type: 'triangle', v: .14, attack: .03 });
      this.tone({ f: 130.81, t: .72, d: 1.3, v: .22, attack: .03 });
      this.tone({ f: 2093, t: .9, d: .9, v: .045 });
    }
  };
  SFX.on = store('rus-sound') !== '0';

  function updateSoundBtn() {
    var b = $('sound-toggle'); if (!b) return;
    b.classList.toggle('off', !SFX.on);
    b.setAttribute('aria-pressed', SFX.on ? 'true' : 'false');
    setText('sound-label', SFX.on ? 'Звук: ВКЛ' : 'Звук: ВЫКЛ');
    setUse('sound-icon', SFX.on ? '#i-sound-on' : '#i-sound-off');
  }
  $('sound-toggle').addEventListener('click', function () {
    SFX.init(); SFX.resume(); SFX.setOn(!SFX.on); updateSoundBtn();
    if (SFX.on) SFX.tick();
    toast(SFX.on ? 'Звуковые эффекты включены' : 'Звуковые эффекты выключены');
  });
  function firstGesture() { SFX.init(); SFX.resume(); }
  document.addEventListener('pointerdown', firstGesture, { once: true });
  document.addEventListener('keydown', firstGesture, { once: true });
  updateSoundBtn();

  /* ==========================================================================
     02. ЗОЛОТЫЕ ПЫЛИНКИ (фон)
     ========================================================================== */
  var dustCv = $('dust'), dustCtx = dustCv.getContext('2d'), dust = [], dustDpr = Math.min(window.devicePixelRatio || 1, 1.5);
  function seedDust() {
    if (!dustCv) return;
    dustCv.width = Math.floor(innerWidth * dustDpr);
    dustCv.height = Math.floor(innerHeight * dustDpr);
    dustCv.style.width = innerWidth + 'px';
    dustCv.style.height = innerHeight + 'px';
    dustCtx.setTransform(dustDpr, 0, 0, dustDpr, 0, 0);
    var n = reduced ? 0 : Math.min(85, Math.floor(innerWidth / 15));
    dust = [];
    for (var i = 0; i < n; i++) {
      var sp = Math.random() < 0.14;
      dust.push({
        x: Math.random() * innerWidth, y: Math.random() * innerHeight,
        r: sp ? 1.1 + Math.random() * 1.4 : 0.5 + Math.random() * 1.7,
        s: 0.05 + Math.random() * 0.22,
        a: sp ? 0.14 + Math.random() * 0.3 : 0.07 + Math.random() * 0.26,
        ph: Math.random() * Math.PI * 2, warm: Math.random() < 0.75, spark: sp
      });
    }
  }
  function drawDust(t) {
    dustCtx.clearRect(0, 0, innerWidth, innerHeight);
    for (var i = 0; i < dust.length; i++) {
      var p = dust[i];
      p.y -= p.s; p.x += Math.sin(t * 0.0003 + p.ph) * 0.15;
      if (p.y < -14) { p.y = innerHeight + 14; p.x = Math.random() * innerWidth; }
      if (p.x < -14) p.x = innerWidth + 14;
      if (p.x > innerWidth + 14) p.x = -14;
      var al = p.a * (0.55 + 0.45 * Math.sin(t * 0.0011 + p.ph));
      if (p.spark) {
        var L = p.r * 3.4 * (0.55 + 0.45 * Math.sin(t * 0.002 + p.ph));
        dustCtx.strokeStyle = 'rgba(232,207,154,' + Math.min(1, al * 1.6).toFixed(3) + ')';
        dustCtx.lineWidth = 0.8;
        dustCtx.beginPath();
        dustCtx.moveTo(p.x - L, p.y); dustCtx.lineTo(p.x + L, p.y);
        dustCtx.moveTo(p.x, p.y - L); dustCtx.lineTo(p.x, p.y + L);
        dustCtx.stroke();
      }
      dustCtx.beginPath();
      dustCtx.fillStyle = p.warm ? 'rgba(212,181,124,' + al.toFixed(3) + ')' : 'rgba(244,235,216,' + (al * .8).toFixed(3) + ')';
      dustCtx.arc(p.x, p.y, p.r, 0, 6.2832); dustCtx.fill();
    }
  }
  seedDust();
  (function dustLoop(t) { if (!document.hidden && dust.length) drawDust(t || 0); requestAnimationFrame(dustLoop); })(0);

  /* ==========================================================================
     03. КОНФЕТТИ ПОБЕДЫ
     ========================================================================== */
  var cf = { raf: 0, pieces: [], t0: 0, active: false, last: 0 };
  var cfCv = $('confetti'), cfCtx = cfCv ? cfCv.getContext('2d') : null;
  var CF_COLORS = ['#e8cf9a', '#c9a86a', '#a08145', '#f4ebd8', '#d99a2b', '#8e2f32', '#7d5ba6', '#8fc7b4', '#fff6dd'];
  function cfResize() {
    if (!cfCv) return;
    var d = Math.min(window.devicePixelRatio || 1, 2);
    cfCv.width = Math.floor(innerWidth * d); cfCv.height = Math.floor(innerHeight * d);
    cfCtx.setTransform(d, 0, 0, d, 0, 0);
  }
  function cfPiece(x, y, vx, vy) {
    var r = Math.random();
    return {
      x: x, y: y, vx: vx, vy: vy, w: 5 + r * 7, h: 8 + r * 10,
      rot: Math.random() * 6.283, vr: (Math.random() - .5) * .26,
      sway: Math.random() * 6.283, ph: Math.random() * 6.283,
      color: CF_COLORS[Math.floor(Math.random() * CF_COLORS.length)],
      shape: Math.random() < .22 ? 'circle' : (Math.random() < .3 ? 'ribbon' : 'rect')
    };
  }
  function launchConfetti() {
    if (!cfCv) return;
    stopConfetti(); cfResize();
    cf.active = true; cf.t0 = performance.now(); cf.last = 0;
    var n = reduced ? 40 : 130, i;
    for (i = 0; i < n; i++) cf.pieces.push(cfPiece(Math.random() * innerWidth, -20 - Math.random() * innerHeight * .4, (Math.random() - .5) * 2, 2 + Math.random() * 3));
    if (!reduced) for (i = 0; i < 36; i++) {
      cf.pieces.push(cfPiece(innerWidth * .1, innerHeight * .92, 2.5 + Math.random() * 4.5, -8 - Math.random() * 6));
      cf.pieces.push(cfPiece(innerWidth * .9, innerHeight * .92, -2.5 - Math.random() * 4.5, -8 - Math.random() * 6));
    }
    cf.raf = requestAnimationFrame(cfLoop);
  }
  function cfLoop(t) {
    if (!cf.active) return;
    var el = t - cf.t0;
    cfCtx.clearRect(0, 0, innerWidth, innerHeight);
    if (!reduced && el < 4200 && t - cf.last > 110 && cf.pieces.length < 300) {
      cf.last = t;
      for (var s = 0; s < 5; s++) cf.pieces.push(cfPiece(Math.random() * innerWidth, -20, (Math.random() - .5) * 2, 2 + Math.random() * 3));
    }
    for (var i = cf.pieces.length - 1; i >= 0; i--) {
      var p = cf.pieces[i];
      p.vy += .16; p.vx *= .992;
      p.x += p.vx + Math.sin(p.sway + t * .003) * .6; p.y += p.vy; p.rot += p.vr;
      if (p.y > innerHeight + 50) { cf.pieces.splice(i, 1); continue; }
      cfCtx.save();
      cfCtx.globalAlpha = Math.min(1, (innerHeight + 50 - p.y) / 140);
      cfCtx.translate(p.x, p.y); cfCtx.rotate(p.rot); cfCtx.fillStyle = p.color;
      if (p.shape === 'circle') { cfCtx.beginPath(); cfCtx.arc(0, 0, p.w / 2, 0, 6.2832); cfCtx.fill(); }
      else {
        var fl = .45 + .55 * Math.abs(Math.sin(p.ph + t * .006));
        var hh = p.shape === 'ribbon' ? p.w * 2.6 : p.h;
        cfCtx.fillRect(-p.w / 2, -hh * fl / 2, p.w, hh * fl);
      }
      cfCtx.restore();
    }
    if ((cf.pieces.length === 0 && el > 4400) || el > 12000) { stopConfetti(); return; }
    cf.raf = requestAnimationFrame(cfLoop);
  }
  function stopConfetti() {
    cf.active = false;
    if (cf.raf) { cancelAnimationFrame(cf.raf); cf.raf = 0; }
    cf.pieces = [];
    if (cfCtx) cfCtx.clearRect(0, 0, innerWidth, innerHeight);
  }

  /* ==========================================================================
     04. МУЗЕЙНАЯ ЗАГЛУШКА ДЛЯ ИЗОБРАЖЕНИЙ (если файла нет)
     ========================================================================== */
  function museumPlate(opts) {
    opts = opts || {};
    return '<div class="museum-plate">' +
      '<svg class="mp-orn" aria-hidden="true"><use href="#o-star"/></svg>' +
      (opts.year ? '<span class="mp-year">' + esc(opts.year) + '</span>' : '') +
      '<span class="mp-title">' + esc(opts.title || 'Историческая живопись') + '</span>' +
      (opts.author ? '<span class="mp-author">' + esc(opts.author) + '</span>' : '') +
      '<svg class="mp-fleur" viewBox="0 0 220 20" aria-hidden="true"><use href="#o-fleuron"/></svg>' +
      '</div>';
  }
  /* Ставит <img> с плавным появлением и заменой на заглушку при ошибке. */
  function mountImage(host, src, alt, plateOpts) {
    if (!host) return;
    host.innerHTML = '';
    host.classList.add('is-loading');
    var img = new Image();
    img.loading = 'lazy'; img.decoding = 'async';
    img.alt = alt || '';
    var done = false;
    var guard = setTimeout(function () { if (!done) { done = true; fallback(); } }, 9000);
    function fallback() {
      host.classList.remove('is-loading');
      host.innerHTML = museumPlate(plateOpts || { title: alt });
    }
    img.onload = function () {
      if (done) return; done = true; clearTimeout(guard);
      host.classList.remove('is-loading');
      host.innerHTML = ''; host.appendChild(img);
    };
    img.onerror = function () { if (done) return; done = true; clearTimeout(guard); fallback(); };
    img.src = src;
  }

  /* ==========================================================================
     05. ПОЯВЛЕНИЕ ПРИ СКРОЛЛЕ / АКТИВНАЯ НАВИГАЦИЯ
     ========================================================================== */
  var revealIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); revealIO.unobserve(en.target); } });
  }, { threshold: 0.1 });
  function observeReveals(root) { qsa('.reveal', root || document).forEach(function (el) { revealIO.observe(el); }); }
  observeReveals();

  var navLinks = qsa('.nav-link');
  var spyIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      var id = en.target.id;
      navLinks.forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === '#' + id); });
    });
  }, { rootMargin: '-40% 0px -55% 0px' });
  ['duel', 'rules', 'encyclopedia', 'epochs', 'chronicle', 'catalog', 'print'].forEach(function (id) {
    var e = $(id); if (e) spyIO.observe(e);
  });

  /* ==========================================================================
     06. СОСТОЯНИЕ ИГРЫ
     ========================================================================== */
  var state = {
    screen: 'setup', mode: 'online', phase: 'idle',
    players: [], active: 0, turn: 1, drawn: 0,
    timerMode: 30, timeLeft: 30000, timerInt: null, timerEnd: 0, lastTick: 0,
    pools: {}, current: null, session: 0, exists: false, solo: false,
    target: 20, decrees: true, gramotyOn: true,
    interceptor: null, offerFrom: null, mistakes: [], boon: null,
    hintUsed: false, fateCard: false, roulette: false, log: [],
    bluff: null, auctionBid: 0, coup: false, coupPending: false,
    played: {}, fateCat: null, pending: null
  };
  var setup = {
    mode: 'online', count: 2,
    names: ['Игрок 1', 'Игрок 2', 'Игрок 3', 'Игрок 4'],
    timer: 30, target: 20, decrees: true, gramoty: true
  };
  var lastConfig = null, chips = [], currentWinner = null, lastDecree = -1;
  var bannerTimers = { streak: null, fate: null, bluff: null, coup: null };

  function newPlayer(name) {
    return {
      name: name, score: 0, attempts: 0, correct: 0, fullAnswers: 0, partialAnswers: 0,
      streak: 0, maxStreak: 0, vetoCd: 0, vetoUses: 0, vetoFree: false, hints: 0,
      intercepts: 0, interceptWins: 0, fateUses: 0, fateBonus: 0, combos: 0,
      bluffWins: 0, bluffLosses: 0, bluffDefends: 0, auctions: 0, auctionWins: 0,
      coups: 0, coupWins: 0, modernAnswers: 0, critEarned: 0, critMax: 0,
      gramota: null, gramotaDone: false, gramotaBonus: 0,
      catPoints: { dates: 0, persons: 0, terms: 0, causes: 0 }
    };
  }
  function isLive() { return state.mode === 'live'; }
  function maxOf() { return state.current ? CATS[state.current.category].points : 1; }
  function awardFor(level, max, hint) {
    if (level <= 0) return 0;
    if (max === 1) return hint ? BALANCE.HINT_MIN_SINGLE : 1;
    return Math.max(0, level - (hint ? BALANCE.HINT_PENALTY : 0));
  }
  function effMax() { return awardFor(maxOf(), maxOf(), state.hintUsed); }
  function actorIndex() { return state.interceptor !== null ? state.interceptor : state.active; }
  function leaderIndex() {
    var b = 0;
    state.players.forEach(function (p, i) { if (p.score > state.players[b].score) b = i; });
    return b;
  }
  function strictLeader(i) {
    var s = state.players[i].score;
    return state.players.every(function (p, k) { return k === i || p.score < s; });
  }
  function coupRequired() {
    if (state.screen !== 'game' || state.phase !== 'idle' || state.players.length < 2) return false;
    var gap = state.target - state.players[state.active].score;
    return gap > 0 && gap <= BALANCE.COUP_GAP && strictLeader(state.active) &&
      state.pools.causes && state.pools.causes.length > 0;
  }
  function totalRemaining() {
    var t = 0;
    CATEGORY_ORDER.forEach(function (k) { t += state.pools[k] ? state.pools[k].length : 0; });
    return t;
  }

  /* ==========================================================================
     07. НАСТРОЙКА ПАРТИИ
     ========================================================================== */
  function setMode(m) {
    setup.mode = m;
    qsa('.mode-opt', $('mode-switch')).forEach(function (b) {
      var on = b.dataset.mode === m;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    setText('mode-note', m === 'live'
      ? 'Компаньон: играем бумажной колодой. Соперник держит телефон, нажимает номер вытянутой карты №1–№32 — таймер стартует сразу, а ответ и тезисы открываются по кнопке.'
      : 'Онлайн-режим: карты тянутся из виртуальных стопок, ответы скрыты на обороте пергаментной карточки.');
    updateModeHint();
  }
  function renderNames() {
    var g = $('names-grid'), out = '';
    for (var i = 0; i < setup.count; i++) {
      var nm = setup.names[i] || ('Игрок ' + (i + 1));
      out += '<div class="name-field"><span class="nmedal">' + esc((nm.trim()[0] || 'И').toUpperCase()) + '</span>' +
        '<input type="text" maxlength="24" data-i="' + i + '" value="' + esc(nm) + '" placeholder="Игрок ' + (i + 1) + '" aria-label="Имя участника ' + (i + 1) + '"></div>';
    }
    g.innerHTML = out;
    setText('names-label', setup.count === 1 ? 'Ваше имя' : 'Имена игроков или названия команд');
  }
  function updateModeHint() {
    var h = setup.mode === 'live' ? 'Компаньон для живых карт: ' : 'Онлайн-дуэль: ';
    if (setup.count === 1) h += 'соло-тренировка, отвечайте вслух и оценивайте себя честно.';
    else if (setup.count === 2) h += 'классическая дуэль, ход переходит после каждой карты.';
    else h += 'круговой ход на ' + setup.count + ' ' + plural(setup.count, 'участника', 'участников', 'участников') + '.';
    if (setup.timer === 15) h += ' Блиц — 15 секунд на ответ.';
    else if (setup.timer === 30) h += ' Стандарт — 30 секунд на ответ.';
    else if (setup.timer === 60) h += ' Вдумчиво — 60 секунд.';
    else h += ' Таймер отключён.';
    h += ' Цель — ' + setup.target + ' баллов.';
    if (setup.count >= 2) {
      h += setup.gramoty ? ' Тайные грамоты выданы.' : ' Тайные грамоты выключены.';
      h += ' Доступны блеф, аукцион и переворот.';
    }
    h += setup.decrees ? ' Царские указы включены.' : ' Царские указы выключены.';
    setText('mode-hint', h);
  }
  function setCount(n) {
    setup.count = n;
    qsa('.seg-btn', $('count-seg')).forEach(function (b) { b.classList.toggle('on', +b.dataset.count === n); });
    for (var i = 0; i < 4; i++) if (!setup.names[i]) setup.names[i] = 'Игрок ' + (i + 1);
    renderNames(); updateModeHint();
  }
  function setTimer(v) {
    setup.timer = v;
    qsa('.t-opt', $('timer-seg')).forEach(function (l) {
      var on = +l.dataset.val === v;
      l.classList.toggle('on', on); qs('input', l).checked = on;
    });
    updateModeHint();
  }
  function setTarget(v) {
    setup.target = v;
    qsa('.t-opt', $('target-seg')).forEach(function (l) {
      var on = +l.dataset.val === v;
      l.classList.toggle('on', on); qs('input', l).checked = on;
    });
    updateModeHint();
  }
  $('mode-switch').addEventListener('click', function (e) {
    var b = e.target.closest('.mode-opt'); if (!b) return;
    SFX.init(); SFX.pick(); setMode(b.dataset.mode);
  });
  $('count-seg').addEventListener('click', function (e) {
    var b = e.target.closest('.seg-btn'); if (!b) return;
    SFX.init(); SFX.tick(); setCount(+b.dataset.count);
  });
  $('names-grid').addEventListener('input', function (e) {
    var inp = e.target.closest('input'); if (!inp) return;
    setup.names[+inp.dataset.i] = inp.value;
    qs('.nmedal', inp.parentNode).textContent = (inp.value.trim()[0] || 'И').toUpperCase();
  });
  $('timer-seg').addEventListener('change', function (e) {
    var i = e.target.closest('input'); if (!i) return;
    SFX.init(); SFX.tick(); setTimer(+i.value);
  });
  $('target-seg').addEventListener('change', function (e) {
    var i = e.target.closest('input'); if (!i) return;
    SFX.init(); SFX.tick(); setTarget(+i.value);
  });
  $('decree-toggle').addEventListener('change', function (e) {
    setup.decrees = e.target.checked;
    setText('decree-state', setup.decrees ? 'ВКЛ' : 'ВЫКЛ');
    SFX.init(); SFX.tick(); updateModeHint();
  });
  $('gramota-toggle').addEventListener('change', function (e) {
    setup.gramoty = e.target.checked;
    setText('gramota-state', setup.gramoty ? 'ВКЛ' : 'ВЫКЛ');
    SFX.init(); SFX.tick(); updateModeHint();
  });

  function showSetup() {
    pauseTimer(); state.screen = 'setup';
    show($('game-screen'), false); show($('setup-screen'), true);
    show($('btn-resume'), state.exists && state.phase !== 'over');
  }
  function showGame() {
    state.screen = 'game';
    show($('setup-screen'), false); show($('game-screen'), true);
  }
  function resumeGame() {
  // 1. Добавляем новых игроков или убираем лишних, сохраняя очки текущих
  if (setup.count > state.players.length) {
    for (var i = state.players.length; i < setup.count; i++) {
      var pObj = newPlayer(setup.names[i] || ('Игрок ' + (i + 1)));
      if (typeof assignGramota === 'function' && setup.gramoty) {
        pObj.gramota = assignGramota(i);
      }
      state.players.push(pObj);
    }
  } else if (setup.count < state.players.length) {
    state.players.length = setup.count;
    if (state.active >= setup.count) state.active = 0;
  }

  // 2. Обновляем имена, цель победы, режим игры, указы и таймер
  for (var j = 0; j < state.players.length; j++) {
    state.players[j].name = setup.names[j] || ('Игрок ' + (j + 1));
  }
  state.target = setup.target;
  state.mode = setup.mode;
  state.decrees = setup.decrees;
  // Обработка переключателя «Тайные грамоты» на лету
  if (setup.gramoty && state.players.length >= 2) {
    var pool = (typeof SECRET_CHARTERS !== 'undefined' ? SECRET_CHARTERS : (typeof GRAMOTY !== 'undefined' ? GRAMOTY : [])).slice();
    for (var g = 0; g < state.players.length; g++) {
      if (!state.players[g].gramota) {
        if (typeof assignGramota === 'function') {
          state.players[g].gramota = assignGramota(g);
        } else if (pool.length) {
          var rIdx = Math.floor(Math.random() * pool.length);
          state.players[g].gramota = pool.splice(rIdx, 1)[0];
        }
      }
    }
  } else {
    for (var g2 = 0; g2 < state.players.length; g2++) {
      state.players[g2].gramota = null;
    }
  }
  state.timerMode = setup.timer;
  state.timeLeft = setup.timer * 1000;

  // 3. Возвращаемся на игровой экран и полностью перерисовываем табло и стол
  showGame();
  applyMode();

  if (typeof buildScoreboard === 'function') buildScoreboard();
  if (typeof renderScoreboard === 'function') renderScoreboard();
  if (typeof updateScoreboard === 'function') updateScoreboard();
  if (typeof updateDecks === 'function') updateDecks();
  updateTurnbar();
  updateIntrigue();

  // Обновляем цифры таймера и запускаем его, если открыт вопрос
  if (state.timerMode === 0) {
    resetTimerDisplay();
  } else if (state.phase === 'question') {
    startTimer(state.timerMode);
  } else {
    resetTimerDisplay();
  }

  toast('Настройки применены к текущей партии');
}
// Пауза по клику прямо на круглый таймер в центре панели
(function bindCircleTimerPause() {
  var paused = false;
  document.addEventListener('click', function(e) {
    // Ловим клик по кружку таймера (рядом с кнопкой «Статистика партии»)
    var ring = e.target.closest('[class*="timer"], [id*="timer"]');
    if (!ring || state.screen !== 'game' || state.timerMode === 0) return;
    if (state.phase !== 'question') {
      toast('Таймер запустится, когда вытянете карту');
      return;
    }
    paused = !paused;
    if (paused) {
      pauseTimer();
      ring.style.opacity = '0.5';
      toast('⏸ Таймер на паузе (нажмите на кружок ещё раз, чтобы продолжить)');
    } else {
      resumeTimer();
      ring.style.opacity = '1';
      toast('▶ Отсчёт продолжен');
    }
  });
})();


  function applyMode() {
    document.body.classList.toggle('live-mode', isLive());
    show($('live-col'), isLive());
    show($('decks-col'), !isLive());
    $('table-grid').classList.toggle('live-layout', isLive());
    $('mode-pill').classList.toggle('online', !isLive());
    setUse('mode-pill-ico', isLive() ? '#i-hand' : '#i-monitor');
    setText('mode-pill-txt', isLive() ? 'Живая колода' : 'Онлайн');
    setText('flip-label', isLive() ? 'Показать ответ и тезисы' : 'Показать ответ');
  }

  qsa('.preset-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = b.dataset.mode; showSetup();
      if (m === 'teams') { setup.names[0] = 'Команда А'; setup.names[1] = 'Команда Б'; setMode('online'); setCount(2); setTimer(30); setTarget(20); }
      else if (m === 'blitz') { setMode('online'); setCount(Math.max(2, setup.count)); setTimer(15); setTarget(12); }
      else if (m === 'live') { setMode('live'); setCount(Math.max(2, setup.count)); setTimer(30); setTarget(20); }
      else if (m === 'solo') { setMode('online'); setCount(1); setTimer(0); setTarget(20); }
      $('duel').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      toast(m === 'teams' ? 'Командный турнир 2×2 настроен.'
        : m === 'blitz' ? 'Блиц: 15 секунд, дуэль до 12 баллов.'
        : m === 'live' ? 'Компаньон для живых карт: распечатайте колоду и нажимайте номера вытянутых карт.'
        : 'Соло-тренировка настроена.');
    });
  });

  /* ==========================================================================
     08. КОЛОДЫ И ПАНЕЛЬ ЖИВЫХ КАРТ
     ========================================================================== */
  function buildDecks() {
    $('decks').innerHTML = CATEGORY_ORDER.map(function (k) {
      var c = CATS[k];
      return '<button type="button" class="deck ' + c.cls + '" data-cat="' + k + '" aria-label="' + esc(c.num + '. ' + c.title + ' • ' + c.price) + '">' +
        '<svg class="deck-orn" aria-hidden="true"><use href="#o-star"/></svg>' +
        '<span class="deck-top"><span class="deck-num">' + c.num + '.</span><span class="deck-name">' + esc(c.title) + '</span></span>' +
        '<span class="deck-bottom"><span class="deck-count"><b>8</b> карт</span><span class="deck-val">' + esc(c.price) + '</span></span></button>';
    }).join('');
  }
  function buildLivePicker() {
    $('lp-groups').innerHTML = CATEGORY_ORDER.map(function (k) {
      var c = CATS[k], nums = '';
      for (var n = c.from; n <= c.to; n++) {
        nums += '<button type="button" class="lp-num" data-n="' + n + '" data-cat="' + k + '" aria-label="Карта №' + n + ', ' + esc(c.title) + '">№' + n + '<small>' + c.num + '</small></button>';
      }
      return '<div class="lp-group ' + c.cls + '" data-cat="' + k + '">' +
        '<div class="lp-head"><span class="lp-roman">' + c.num + '.</span><span class="lp-title">' + esc(c.title) + '</span>' +
        '<span class="lp-price">' + esc(c.price) + '</span><span class="lp-left">осталось <b data-left="' + k + '">8</b></span></div>' +
        '<div class="lp-nums">' + nums + '</div></div>';
    }).join('');
  }
  function updateDecks() {
    var coupReq = coupRequired() || state.coupPending;
    var locked = state.phase !== 'idle' || state.roulette || coupReq;
    qsa('.deck', $('decks')).forEach(function (b) {
      var k = b.dataset.cat, n = state.pools[k] ? state.pools[k].length : 0;
      qs('.deck-count', b).innerHTML = '<b>' + n + '</b> ' + (n === 0 ? '— пусто' : 'карт');
      b.disabled = locked || n === 0;
      b.classList.toggle('empty', n === 0);
    });
    setText('decks-left', totalRemaining() + ' / 32');
    $('btn-fate').disabled = state.phase !== 'idle' || state.roulette || totalRemaining() === 0 || coupReq;
    $('btn-fate-live').disabled = state.phase !== 'idle' || state.roulette || totalRemaining() === 0 || coupReq || !!state.fateCat;
    updateLivePicker();
  }
  function updateLivePicker() {
    if (!isLive()) return;
    var coupReq = coupRequired() || state.coupPending;
    var busy = state.phase !== 'idle' || state.roulette;
    var played = 0, vetoed = 0;
    Object.keys(state.played).forEach(function (k) { if (state.played[k] === 'vetoed') vetoed++; else played++; });
    setText('lp-left', totalRemaining());
    setText('lp-played', played);
    setText('lp-vetoed', vetoed);
    CATEGORY_ORDER.forEach(function (k) {
      var left = qs('[data-left="' + k + '"]', $('lp-groups'));
      if (left) left.textContent = state.pools[k] ? state.pools[k].length : 0;
      var g = qs('.lp-group[data-cat="' + k + '"]', $('lp-groups'));
      if (g) {
        g.classList.toggle('fate-target', state.fateCat === k);
        g.classList.toggle('coup-target-group', coupReq && k === 'causes');
        var dim = false;
        if (coupReq && k !== 'causes') dim = true;
        if (state.fateCat && k !== state.fateCat) dim = true;
        g.classList.toggle('dimmed', dim);
      }
    });
    qsa('.lp-num', $('lp-groups')).forEach(function (b) {
      var n = +b.dataset.n, k = b.dataset.cat, st = state.played[n];
      b.classList.remove('played', 'vetoed', 'current', 'locked');
      var dis = busy;
      if (st === 'played') { b.classList.add('played'); dis = true; }
      else if (st === 'vetoed') { b.classList.add('vetoed'); dis = true; }
      if (state.current && state.current.id === n) { b.classList.add('current'); dis = true; }
      if (!st && coupReq && k !== 'causes') { b.classList.add('locked'); dis = true; }
      if (!st && state.fateCat && k !== state.fateCat) { b.classList.add('locked'); dis = true; }
      if (!st && state.pools[k] && state.pools[k].indexOf(CARD_BY_ID[n]) === -1) { b.classList.add('locked'); dis = true; }
      b.disabled = dis;
      b.title = 'Карта №' + n + ' • ' + CATS[k].title + (st === 'played' ? ' • сыграна' : st === 'vetoed' ? ' • сброшена вето' : '');
    });
    updateLiveInstruction();
  }
  function updateLiveInstruction() {
    if (!isLive()) return;
    var box = $('lp-instruction'), cancel = $('lp-cancel');
    box.classList.remove('fate', 'coup'); show(cancel, false);
    if (state.coupPending) {
      box.classList.add('coup'); setUse('lp-instruction-ico', '#i-coup');
      setHTML('lp-instruction-text', '<b>Дворцовый переворот объявлен.</b> Тяните бумажную карту из стопки IV и нажмите её номер. Нужны все 3 тезиса, без подсказок и вето.');
    } else if (state.fateCat) {
      box.classList.add('fate'); setUse('lp-instruction-ico', '#i-dice');
      setHTML('lp-instruction-text', '<b>Жребий брошен:</b> судьба указала стопку <b>' + esc(CATS[state.fateCat].num + '. ' + CATS[state.fateCat].title) + '</b>. Тяните бумажную карту оттуда и нажмите её номер — за полный ответ +0,5 балла.');
      show(cancel, true);
    } else if (coupRequired()) {
      box.classList.add('coup'); setUse('lp-instruction-ico', '#i-coup');
      setText('lp-instruction-text', 'Лидер обязан объявить Дворцовый переворот — кнопка выше. Обычные карты закрыты.');
    } else if (state.phase === 'question' && state.current) {
      setUse('lp-instruction-ico', '#i-hourglass');
      setHTML('lp-instruction-text', 'Карта <b>№' + state.current.id + '</b> в игре. Зачитайте вопрос вслух — таймер уже идёт. Ответ и тезисы откроются по кнопке ниже.');
    } else if (state.phase === 'answer' || state.phase === 'offer') {
      setUse('lp-instruction-ico', '#i-list');
      setText('lp-instruction-text', 'Оцените ответ по тезисам на обороте карты и начислите баллы кнопками ниже.');
    } else if (state.phase === 'over') {
      setUse('lp-instruction-ico', '#i-crown');
      setText('lp-instruction-text', 'Партия завершена. Итоги, чины и Царский указ — в окне победы.');
    } else {
      setUse('lp-instruction-ico', '#i-hand');
      setText('lp-instruction-text', 'Соперник тянет бумажную карту — нажмите её номер ниже. Таймер запустится сразу.');
    }
  }
  $('lp-cancel').addEventListener('click', function () {
    if (!state.fateCat) return;
    state.fateCat = null; SFX.init(); SFX.tick();
    logChron('live', 'Жребий судьбы отменён — игрок выбирает стопку сам.');
    updateDecks(); setHintText('Выберите номер бумажной карты на панели.');
  });
  $('lp-groups').addEventListener('click', function (e) {
    var b = e.target.closest('.lp-num'); if (!b || b.disabled) return;
    pickLiveCard(+b.dataset.n);
  });

  /* ==========================================================================
     09. ТАБЛО, ТАЙМЕР, ЛЕТОПИСЬ
     ========================================================================== */
  function buildScoreboard() {
    var sb = $('scoreboard'); sb.innerHTML = ''; chips = [];
    state.players.forEach(function (p, i) {
      var el = document.createElement('div'); el.className = 'pchip';
      var gram = p.gramota
        ? '<button type="button" class="gramota-btn" data-i="' + i + '" title="Подсмотреть свою тайную грамоту"><svg aria-hidden="true"><use href="#i-seal"/></svg><span class="gt-txt">Моя тайная грамота</span></button>'
        : '';
      el.innerHTML = '<svg class="pcrown" aria-hidden="true"><use href="#i-crown"/></svg>' +
        '<div class="pmedal">' + esc((p.name.trim()[0] || 'И').toUpperCase()) + '</div>' +
        '<div class="pinfo"><div class="pname">' + esc(p.name) + '</div>' +
        '<div class="pchips-row"><span class="veto-token ready" title="Думское право вето"><svg aria-hidden="true"><use href="#i-shield"/></svg><span class="vt-txt">Вето: Готово</span></span>' + gram + '</div>' +
        '<div class="pscore"><b>0</b><span>/ ' + state.target + '</span><span class="streak-pips" title="Полководческая серия"><i></i><i></i><i></i></span></div>' +
        '<div class="pbar"><i></i></div></div>';
      sb.appendChild(el);
      chips.push({
        el: el, score: qs('.pscore b', el), bar: qs('.pbar i', el), medal: qs('.pmedal', el),
        token: qs('.veto-token', el), vt: qs('.vt-txt', el), pips: qs('.streak-pips', el),
        gram: qs('.gramota-btn', el), gramTxt: qs('.gt-txt', el)
      });
    });
    updateScoreboard();
  }
  function updateScoreboard() {
    var max = 0; state.players.forEach(function (p) { if (p.score > max) max = p.score; });
    var li = leaderIndex();
    state.players.forEach(function (p, i) {
      var c = chips[i]; if (!c) return;
      c.score.textContent = fmtNum(p.score);
      c.bar.style.width = Math.min(100, p.score / state.target * 100) + '%';
      c.el.classList.toggle('active', i === state.active && state.phase !== 'over');
      c.el.classList.toggle('leader', max > 0 && p.score === max);
      var gap = state.target - p.score;
      c.el.classList.toggle('coup-target', state.phase !== 'over' && i === li && state.players.length >= 2 && gap > 0 && gap <= BALANCE.COUP_GAP && strictLeader(i));
      var ready = p.vetoCd <= 0;
      c.token.classList.toggle('ready', ready);
      c.token.classList.toggle('cooldown', !ready);
      c.vt.textContent = ready ? (p.vetoFree ? 'Вето: Готово ★' : 'Вето: Готово') : 'Вето: КД (' + p.vetoCd + ' х.)';
      c.token.title = ready ? (p.vetoFree ? 'Вето готово: одно использование без перезарядки' : 'Думское право вето готово') : 'Перезарядка: осталось ' + p.vetoCd + ' собственных хода';
      if (c.gram) {
        var done = p.gramota.check(p, state.players);
        c.gram.classList.toggle('done', done);
        c.gramTxt.textContent = done ? 'Грамота: выполнена' : 'Моя тайная грамота';
      }
      var pips = qsa('i', c.pips);
      for (var k = 0; k < pips.length; k++) pips[k].classList.toggle('on', k < p.streak);
      c.pips.title = 'Полководческая серия: ' + p.streak + ' / ' + BALANCE.COMBO_LEN;
    });
  }
  function popup(i, pts, kind) {
    var c = chips[i]; if (!c) return;
    var el = document.createElement('span');
    el.className = 'pop' + (pts === 0 ? ' zero' : '') + (kind === 'bonus' ? ' bonus' : '') + (kind === 'fate' ? ' fate' : '') + (kind === 'bluff' ? ' bluff' : '') + (kind === 'penalty' ? ' penalty' : '');
    el.textContent = (pts > 0 ? '+' : '') + fmtNum(pts);
    c.el.appendChild(el);
    el.addEventListener('animationend', function () { el.remove(); });
    setTimeout(function () { if (el.parentNode) el.remove(); }, 1700);
    c.medal.classList.remove('bump'); void c.medal.offsetWidth; c.medal.classList.add('bump');
  }
  function banner(id, key, text) {
    var b = $(id); if (!b) return;
    if (text) { var sp = qs('span', b); if (sp) sp.textContent = text; }
    b.classList.remove('hidden');
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    clearTimeout(bannerTimers[key]);
    bannerTimers[key] = setTimeout(function () { b.classList.add('hidden'); }, 2800);
  }
  function flashCard(cls) {
    var w = $('card-wrap');
    w.classList.remove('flash-good', 'shake-bad'); void w.offsetWidth; w.classList.add(cls);
    setTimeout(function () { w.classList.remove(cls); }, 780);
  }

  var LOG_ICONS = {
    start: 'i-quill', draw: 'i-scroll', live: 'i-hand', fate: 'i-dice', hint: 'i-lamp', veto: 'i-shield',
    good: 'i-check', part: 'i-medal', bad: 'i-x', timeout: 'i-hourglass', intercept: 'i-swords',
    pass: 'i-chevron', combo: 'i-crown', bonus: 'i-dice', ready: 'i-shield', win: 'i-crown',
    bluff: 'i-masks', auction: 'i-gavel', coup: 'i-coup', gramota: 'i-seal'
  };
  function logChron(type, text) {
    state.log.unshift({ turn: state.turn, type: type, text: text });
    if (state.log.length > 120) state.log.pop();
    renderLog();
  }
  function renderLog() {
    var box = $('cl-scroll'), n = state.log.length;
    setText('cl-count', n + ' ' + plural(n, 'запись', 'записи', 'записей'));
    if (!n) { box.innerHTML = '<p class="cl-empty">Летопись ещё не начата — сделайте первый ход, и летописец возьмётся за перо.</p>'; return; }
    box.innerHTML = state.log.map(function (e) {
      return '<div class="cl-entry t-' + esc(e.type) + '"><span class="cl-turn">ход ' + e.turn + '</span>' +
        '<span class="cl-ico"><svg aria-hidden="true"><use href="#' + (LOG_ICONS[e.type] || 'i-scroll') + '"/></svg></span>' +
        '<span class="cl-text">' + e.text + '</span></div>';
    }).join('');
  }
  $('cl-toggle').addEventListener('click', function () {
    var w = $('chronicle-log'), open = w.classList.toggle('open');
    this.setAttribute('aria-expanded', open ? 'true' : 'false');
    SFX.init(); SFX.tick();
  });

  function updateTurnbar() {
    var offer = state.phase === 'offer';
    var idx = offer ? (state.offerFrom + 1) % state.players.length : actorIndex();
    var p = state.players[idx];
    setText('turn-label',
      state.phase === 'over' ? 'Партия завершена'
        : state.coup ? 'Дворцовый переворот'
        : (offer || state.interceptor !== null) ? 'Перехват хода'
        : state.solo ? 'Соло-тренировка' : 'Текущий ход');
    setText('turn-name', p ? p.name : '—');
    setText('turn-count', state.solo ? ('Сыграно: ' + state.drawn + ' / 32') : ('Ход ' + state.turn));
    setText('target-pill', 'Цель: ' + state.target);
    show($('solo-chip'), state.solo);
    show($('intercept-chip'), offer || state.interceptor !== null);
    show($('fate-chip'), state.fateCard && !!state.current && state.phase !== 'over');
    show($('bluff-chip'), !!state.bluff);
    show($('auction-chip'), state.auctionBid > 0 && !!state.current);
    show($('coup-chip'), state.coup);
    if (state.bluff) setText('bluff-chip', 'Не верю: ' + state.players[state.bluff.doubter].name);
    if (state.auctionBid > 0) setText('auction-chip', 'Аукцион: ' + state.auctionBid + ' ' + plural(state.auctionBid, 'тезис', 'тезиса', 'тезисов'));
  }
  function renderTimer() {
    var t = $('timer'), ring = $('ring-fg');
    if (!state.timerMode) { setText('timer-sec', '∞'); setText('timer-cap', 'без таймера'); ring.style.strokeDashoffset = '0'; t.classList.remove('danger'); return; }
    var s = Math.max(0, Math.ceil(state.timeLeft / 1000));
    setText('timer-sec', s); setText('timer-cap', 'сек');
    var frac = clamp(state.timeLeft / (state.timerMode * 1000), 0, 1);
    ring.style.strokeDashoffset = (163.36 * (1 - frac)).toFixed(1);
    t.classList.toggle('danger', s <= 5 && state.phase === 'question');
  }
  function tickTimer() {
    var ms = state.timerEnd - performance.now();
    state.timeLeft = Math.max(0, ms);
    if (ms <= 0) { pauseTimer(); renderTimer(); onTimeout(); return; }
    var s = Math.ceil(ms / 1000);
    if (s !== state.lastTick) { state.lastTick = s; if (s <= 5 && s > 0) SFX.tick(); }
    renderTimer();
  }
  function startTimer(sec) {
    clearInterval(state.timerInt);
    state.timeLeft = sec * 1000; state.lastTick = sec;
    state.timerEnd = performance.now() + state.timeLeft;
    state.timerInt = setInterval(tickTimer, 100);
    renderTimer();
  }
  function pauseTimer() {
    if (state.timerInt) { clearInterval(state.timerInt); state.timerInt = null; state.timeLeft = Math.max(0, state.timerEnd - performance.now()); }
  }
  function resumeTimer() {
    if (state.timerInt || state.timeLeft <= 0) return;
    state.timerEnd = performance.now() + state.timeLeft;
    state.timerInt = setInterval(tickTimer, 100);
  }
  function resetTimerDisplay() {
    clearInterval(state.timerInt); state.timerInt = null;
    state.timeLeft = state.timerMode * 1000; renderTimer();
  }
window.extPauseTimer = pauseTimer;
window.extResumeTimer = resumeTimer;
window.extResetTimer = resetTimerDisplay;

  function tickVeto(idx) {
    var p = state.players[idx]; if (!p || p.vetoCd <= 0) return;
    p.vetoCd--;
    if (p.vetoCd === 0) {
      SFX.vetoReady();
      var c = chips[idx];
      if (c) { c.token.classList.remove('flash-ready'); void c.token.offsetWidth; c.token.classList.add('flash-ready'); }
      toast('Думское право вето снова готово: ' + p.name + '.');
      logChron('ready', 'Жетон <b>' + esc(p.name) + '</b> вновь готов: думское право вето восстановлено.');
    }
    updateScoreboard();
  }

  /* ==========================================================================
     10. КАРТА, РУБРИКА ОЦЕНКИ, ПОДСКАЗКА
     ========================================================================== */
  function setControls(mode) {
    show($('question-row'), mode === 'question');
    show($('grade-rubric'), mode === 'grade');
    show($('intercept-panel'), mode === 'offer');
    show($('live-actions'), isLive() && mode === 'question');
    if (mode !== 'grade') show($('grade-cap'), false);
    var bluffOk = mode === 'question' && state.players.length >= 2 && state.interceptor === null && !state.coup;
    show($('bluff-zone'), bluffOk && !state.bluff);
    show($('bluff-badge'), !!state.bluff);
    if (!bluffOk) show($('bluff-chooser'), false);
    updateVetoBtn(); updateLiveActions();
  }
  function updateVetoBtn() {
    var p = state.players[state.active];
    var ok = state.phase === 'question' && state.interceptor === null && !state.coup && p && p.vetoCd <= 0;
    var title = state.coup ? 'При перевороте вето запрещено'
      : ok ? 'Думское право вето: сбросить карту без штрафа (КД 4 хода)'
      : (p && p.vetoCd > 0) ? 'Вето на перезарядке: осталось ' + p.vetoCd + ' собственных хода'
      : 'Вето доступно только активному игроку, пока открыт вопрос';
    $('btn-veto').disabled = !ok; $('btn-veto').title = title;
    $('btn-live-veto').disabled = !ok; $('btn-live-veto').title = title;
    setText('live-veto-label', (p && p.vetoCd > 0) ? 'Вето: КД ' + p.vetoCd + ' х.' : 'Использовать Вето (КД 4 хода)');
  }
  function updateLiveActions() {
    if (!isLive()) return;
    var hintOk = state.phase === 'question' && !state.hintUsed && !state.coup;
    $('btn-live-hint').disabled = !hintOk;
    setText('live-hint-label', state.coup ? 'Подсказка запрещена при перевороте'
      : state.hintUsed ? 'Подсказка взята'
      : (maxOf() === 1 ? 'Подсказка эпохи (награда 0,5)' : 'Подсказка эпохи (−1 балл)'));
    $('btn-live-bluff').disabled = !(state.phase === 'question' && state.players.length >= 2 && state.interceptor === null && !state.coup && !state.bluff);
  }
  function setHintText(t) { setText('game-hint', t); }
  function setPlaceholder(mode, sub) {
  if (mode === 'over') {
    setUse('ph-orn-use', '#i-crown'); setText('ph-title', 'Партия завершена');
    setText('ph-sub', sub || ''); show($('ph-btn'), true);
  } else {
    setUse('ph-orn-use', isLive() ? '#i-hand' : '#o-star');
    setText('ph-title', isLive() ? 'Ждём номер карты' : 'Вытяните карту');
    setText('ph-sub', sub || (isLive() ? 'Соперник тянет бумажную карту и нажимает её номер на панели сверху.' : 'Выберите любую из четырёх стопок — или доверьтесь жребию «Вызова судьбы».'));
    show($('ph-btn'), false);
  }
  show($('grade-rubric'), false);
  show($('grade-cap'), false);
}
  function renderValueChips() {
    var max = maxOf(), eff = effMax(), red = state.hintUsed;
    ['f-value', 'b-value'].forEach(function (id) {
      var el = $(id);
      el.innerHTML = 'до ' + fmtNum(eff) + (red ? ' <em>−1</em>' : '');
      el.classList.toggle('reduced', red);
      el.title = red ? ('Подсказка снизила максимум с ' + max + ' до ' + fmtNum(eff)) : ('Максимум за карту: ' + max);
    });
  }
  function renderMarks() {
    var m = '';
    if (isLive()) m += '<span class="card-mark cm-live">Бумажная карта</span>';
    if (state.fateCard) m += '<span class="card-mark cm-fate">Вызов судьбы +0,5</span>';
    if (state.bluff) m += '<span class="card-mark cm-bluff">Не верю ×2</span>';
    if (state.auctionBid > 0) m += '<span class="card-mark cm-auction">Аукцион: ' + state.auctionBid + '</span>';
    if (state.coup) m += '<span class="card-mark cm-coup">Дворцовый переворот</span>';
    setHTML('f-marks', m);
  }
  function gradeLabelBase(level, max) {
    if (level === 0) return 'Неверно';
    if (max === 1) return 'Точно';
    if (max === 2) return level === 1 ? 'Только термин' : 'Термин + пояснение';
    if (level === 1) return 'Кратко: 1 тезис';
    if (level === 2) return 'Полный ответ';
    return 'Ответ + исторический контекст';
  }
  function buildRubric() {
    var max = maxOf(), hint = state.hintUsed, out = '';
    for (var lv = 0; lv <= max; lv++) {
      var award = awardFor(lv, max, hint);
      var cls = lv === 0 ? 'g-zero' : (lv === max ? 'g-full' : 'g-part');
      var pts = award > 0 ? ('+' + fmtPts(award)) : '0 баллов';
      var x2 = (state.bluff && lv === max && award > 0) ? ' ×2' : '';
      out += '<button type="button" class="grade-btn ' + cls + '" data-level="' + lv + '">' +
        '<span class="gb-num">' + lv + '</span><span class="gb-label">' + esc(gradeLabelBase(lv, max) + ' (' + pts + x2 + ')') + '</span></button>';
    }
    var rub = $('grade-rubric');
    rub.className = 'grade-rubric' + (max === 1 ? ' two' : '');
    rub.innerHTML = out;
    show(rub, true);
    var caps = [];
    if (state.hintUsed) caps.push(max === 1 ? 'Подсказка эпохи: за точный ответ остаётся 0,5 балла.' : 'Подсказка эпохи: каждый уровень оценки снижен на 1 балл.');
    if (state.bluff) caps.push('Блеф: полный ответ удваивает баллы, 0 — отдаёт стоимость карты сопернику.');
    if (state.auctionBid > 0) caps.push('Аукцион: нужно раскрыть заявленное число тезисов — иначе 0 баллов.');
    if (state.coup) caps.push('Переворот: победа только при максимальном ответе, без подсказок.');
    if (isLive()) caps.push('Зачитайте тезисы вслух и отметьте, сколько раскрыл игрок.');
    var cap = $('grade-cap');
    if (caps.length) { cap.textContent = caps.join(' '); show(cap, true); cap.classList.toggle('coup', state.coup); }
    else show(cap, false);
  }
  function updateHintBtn() {
    var b = $('btn-hint');
    if (state.coup) { b.disabled = true; setText('hint-label', 'Подсказка запрещена при перевороте'); return; }
    if (state.hintUsed) { b.disabled = true; setText('hint-label', 'Подсказка взята'); return; }
    b.disabled = false;
    setText('hint-label', maxOf() === 1 ? 'Подсказка эпохи (награда 0,5)' : 'Подсказка эпохи (−1 балл)');
  }
  function fillCard(card) {
    var c = CATS[card.category];
    $('card-wrap').style.setProperty('--cc', c.color);
    $('card-wrap').classList.toggle('coup-card', state.coup);
    setText('f-num', 'Карта № ' + card.id); setText('b-num', 'Карта № ' + card.id);
    setText('f-cat', c.num + '. ' + c.title); setText('b-cat', c.num + '. ' + c.title);
    setText('f-q', card.question); setText('b-a', card.answer); setText('b-note', card.explanation);
    setText('b-era', card.era); setText('f-era', card.era);
    show($('timeout-badge'), false);
    /* Тезисы для Терминов (2) и Причин (3) */
    var isRubric = card.points >= 2;
    show($('b-crit'), isRubric);
    $('b-body').classList.toggle('rubric', isRubric);
    if (isRubric) {
      setText('b-crit-title', c.rubricTitle);
      var steps = [];
      if (card.points === 2) {
        steps = ['Суть понятия: ' + card.answer, 'Историческая роль: ' + card.explanation];
      } else {
        steps = ['Краткий ответ: ' + card.answer, 'Развёрнутый ответ: ' + card.explanation, 'Исторический контекст эпохи: ' + card.era];
      }
      setHTML('b-crit-list', steps.map(function (t, i) {
        return '<li><b>' + (i + 1) + '</b><span>' + esc(t) + '</span></li>';
      }).join(''));
    } else setHTML('b-crit-list', '');
    renderValueChips(); renderMarks(); updateHintBtn(); buildRubric();
  }
  function resetHintUI() {
    state.hintUsed = false;
    $('f-era-plate').classList.remove('show');
    updateHintBtn(); renderValueChips(); buildRubric(); updateLiveActions();
  }
  function flyOut(cb) {
    var w = $('card-wrap'), sess = state.session;
    w.classList.remove('deal-in'); w.classList.add('deal-out');
    setTimeout(function () {
      if (sess !== state.session) return;
      w.classList.add('hidden'); w.classList.remove('deal-out', 'coup-card');
      $('card-inner').classList.remove('flipped');
      if (cb) cb();
    }, 400);
  }

  /* ==========================================================================
     11. ИГРОВАЯ ЛОГИКА: СТАРТ, ВЗЯТИЕ КАРТЫ, ОЦЕНКА
     ========================================================================== */
  function assignGramoty() {
    if (!state.gramotyOn || state.players.length < 2) return;
    var pool = shuffle(SECRET_CHARTERS);
    state.players.forEach(function (p, i) { p.gramota = pool[i % pool.length]; });
  }
  function startGame(cfg) {
    state.session++;
    clearInterval(state.timerInt); state.timerInt = null;
    var names, timer, target, decrees, gramoty, mode;
    if (cfg) { names = cfg.names.slice(); timer = cfg.timer; target = cfg.target; decrees = cfg.decrees; gramoty = cfg.gramoty; mode = cfg.mode; }
    else {
      names = [];
      var inputs = qsa('input', $('names-grid'));
      for (var i = 0; i < setup.count; i++) {
        var v = inputs[i] ? inputs[i].value.trim() : '';
        names.push(v || ('Игрок ' + (i + 1)));
      }
      timer = setup.timer; target = setup.target; decrees = setup.decrees; gramoty = setup.gramoty; mode = setup.mode;
    }
    state.players = names.map(newPlayer);
    state.mode = mode; state.solo = names.length === 1;
    state.active = 0; state.turn = 1; state.drawn = 0;
    state.timerMode = timer; state.target = target; state.decrees = decrees; state.gramotyOn = gramoty;
    state.phase = 'idle'; state.current = null; state.exists = true;
    state.interceptor = null; state.offerFrom = null; state.mistakes = []; state.log = [];
    state.hintUsed = false; state.fateCard = false; state.roulette = false;
    state.bluff = null; state.auctionBid = 0; state.coup = false; state.coupPending = false;
    state.played = {}; state.fateCat = null; state.pending = null;
    state.pools = {};
    CATEGORY_ORDER.forEach(function (k) { state.pools[k] = shuffle(CARDS_BY_CATEGORY[k].slice()); });
    lastConfig = { names: names.slice(), timer: timer, target: target, decrees: decrees, gramoty: gramoty, mode: mode };
    assignGramoty();
    var boonMsg = '';
    if (state.boon) {
      var bi = names.indexOf(state.boon.name);
      if (bi >= 0) {
        if (state.boon.vetoFree) state.players[bi].vetoFree = true;
        if (state.boon.firstTurn) state.active = bi;
        boonMsg = ' Царская милость: ' + state.boon.name + (state.boon.vetoFree ? ' ходит первым и получает Вето без перезарядки' : ' получает право первого хода') + '.';
      }
      state.boon = null;
    }
    applyMode(); buildScoreboard(); closeAuction();
    var w = $('card-wrap');
    w.classList.add('hidden'); w.classList.remove('deal-in', 'deal-out', 'flash-good', 'shake-bad', 'coup-card');
    $('card-inner').classList.remove('flipped');
    show($('placeholder'), true);
    ['streak-banner', 'fate-banner', 'bluff-banner', 'coup-banner', 'bluff-badge'].forEach(function (id) { show($(id), false); });
    resetHintUI(); setPlaceholder('idle'); setControls('none');
    setHintText(isLive() ? 'Соперник тянет бумажную карту — нажмите её номер на панели.' : (state.solo ? 'Вытяните карту и ответьте вслух.' : state.players[state.active].name + ', вытяните карту из любой стопки.'));
    resetTimerDisplay(); updateTurnbar(); renderLog();
    $('chronicle-log').classList.add('open'); $('cl-toggle').setAttribute('aria-expanded', 'true');
    logChron('start', 'Летопись открыта. Режим: <i>' + (isLive() ? 'компаньон для живых карт' : 'онлайн-игра без карт') + '</i>. За стол сели: <b>' + esc(names.join(', ')) + '</b>. Цель — ' + target + ' баллов.');
    if (state.gramotyOn && state.players.length >= 2) logChron('gramota', 'Тайные грамоты розданы закрытыми: каждый вправе подсмотреть свою по кнопке на табло. Выполнение — <i>+3 балла</i> в финале.');
    updateIntrigue(); updateDecks();
    showGame();
    $('duel').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    toast((state.solo ? 'Соло-тренировка началась. Удачи!' : 'Партия началась — первый ход: ' + state.players[state.active].name) + boonMsg);
  }
  function draw(cat, opts) {
    opts = opts || {};
    if (state.screen !== 'game') return;
    if (state.phase === 'over') { toast('Партия завершена — начните новую.'); return; }
    if (state.phase !== 'idle') { toast('Сначала завершите текущую карту.'); return; }
    var pool = state.pools[cat];
    if (!pool || !pool.length) { toast('Эта стопка пуста — выберите другую.'); return; }
    var card, idx;
    if (opts.cardId) {
      card = CARD_BY_ID[opts.cardId];
      idx = pool.indexOf(card);
      if (idx === -1) { toast('Карта недоступна.'); return; }
    } else { idx = Math.floor(Math.random() * pool.length); card = pool[idx]; }
    pool.splice(idx, 1);
    state.current = card; state.phase = 'question'; state.drawn++; state.interceptor = null;
    state.fateCard = !!opts.fate; state.auctionBid = opts.auctionBid || 0; state.coup = !!opts.coup; state.bluff = null;
    if (state.coup) state.coupPending = false;
    if (isLive()) state.played[card.id] = 'played';
    var p = state.players[state.active];
    if (state.fateCard) p.fateUses++;
    if (state.auctionBid > 0) p.auctions++;
    if (state.coup) p.coups++;
    resetHintUI(); fillCard(card);
    var w = $('card-wrap'), ci = CATEGORY_ORDER.indexOf(cat);
    w.style.setProperty('--fx', ((ci - 1.5) * 70) + 'px');
    w.style.setProperty('--fr', ((ci - 1.5) * 3.2) + 'deg');
    show($('placeholder'), false);
    $('card-inner').classList.remove('flipped');
    w.classList.remove('hidden', 'deal-out', 'deal-in', 'flash-good', 'shake-bad');
    void w.offsetWidth; w.classList.add('deal-in');
    if (state.coup) SFX.coup(); else if (!isLive()) SFX.draw();
    updateDecks(); updateTurnbar(); setControls('question'); closeAuction();
    var c = CATS[cat];
    var liveTag = isLive() ? ' (бумажная карта №' + card.id + ')' : '';
    if (state.coup) {
      setHintText('Дворцовый переворот: раскройте все 3 тезиса без подсказок — и престол ваш.');
      logChron('coup', '<b>' + esc(p.name) + '</b> объявляет <i>Дворцовый переворот!</i> Карта № ' + card.id + ' из стопки IV' + liveTag + ': нужен максимум, без подсказок и вето.');
      banner('coup-banner', 'coup', 'Дворцовый переворот объявлен!');
    } else if (state.fateCard) {
      setHintText('Вызов судьбы: максимум — ' + fmtPts(effMax()) + '. За полный ответ — +0,5 балла за отвагу.');
      logChron('fate', '<b>' + esc(p.name) + '</b> вверяет судьбу колоде — <i>вызов судьбы!</i> Жребий указал «' + esc(c.num + '. ' + c.title) + '», карта № ' + card.id + liveTag + '.');
    } else if (state.auctionBid > 0) {
      setHintText('Аукцион знаний: заявлено ' + state.auctionBid + ' ' + plural(state.auctionBid, 'тезис', 'тезиса', 'тезисов') + '. Выполните ставку — +1 балл за смелость.');
      logChron('auction', '<b>' + esc(p.name) + '</b> объявляет <i>аукцион знаний</i> на карте № ' + card.id + liveTag + ': ставка — ' + state.auctionBid + ' ' + plural(state.auctionBid, 'тезис', 'тезиса', 'тезисов') + '.');
      SFX.auction();
    } else {
      setHintText(isLive() ? ('Зачитайте вопрос карты №' + card.id + ' вслух. Максимум — ' + fmtPts(effMax()) + '.') : ('Отвечайте вслух. Максимум — ' + fmtPts(effMax()) + '.'));
      logChron(isLive() ? 'live' : 'draw', '<b>' + esc(p.name) + '</b> ' + (isLive() ? 'играет бумажную карту' : 'тянет карту') + ' № ' + card.id + ' из стопки «' + esc(c.num + '. ' + c.title) + '» (до ' + fmtPts(c.points) + ').');
    }
    if (state.timerMode > 0) startTimer(state.timerMode); else resetTimerDisplay();
    updateIntrigue(); updateLivePicker();
  }
  function pickLiveCard(id) {
    if (!isLive() || state.phase !== 'idle') return;
    var card = CARD_BY_ID[id]; if (!card) return;
    if (state.played[id]) { toast('Карта №' + id + ' уже сыграна или сброшена.'); return; }
    if (state.pools[card.category].indexOf(card) === -1) { toast('Карта №' + id + ' недоступна.'); return; }
    if ((coupRequired() || state.coupPending) && card.category !== 'causes') { toast('Переворот требует карту из стопки IV.'); return; }
    var fate = false;
    if (state.fateCat) {
      if (card.category !== state.fateCat) { toast('Жребий указал стопку ' + CATS[state.fateCat].num + '. Тяните карту оттуда.'); return; }
      fate = true; state.fateCat = null;
    }
    SFX.init(); SFX.pick();
    if (card.category === 'causes' && state.players.length >= 2 && !state.coupPending && !fate) { openAuction('causes', id); return; }
    draw(card.category, { cardId: id, fate: fate, coup: state.coupPending });
  }

  /* ---- Вызов судьбы ---- */
  function fateDraw() {
    if (state.screen !== 'game' || state.phase !== 'idle' || state.roulette) return;
    if (coupRequired() || state.coupPending) { toast('Лидер обязан объявить Дворцовый переворот.'); return; }
    var avail = CATEGORY_ORDER.filter(function (k) { return state.pools[k] && state.pools[k].length; });
    if (!avail.length) { toast('Все стопки пусты — судьба бессильна.'); return; }
    state.roulette = true; updateDecks();
    setHintText('Жребий брошен: судьба выбирает стопку…');
    SFX.init();
    var sess = state.session, steps = 12 + Math.floor(Math.random() * 4), i = 0, delay = 60;
    if (isLive()) {
      var groups = {};
      qsa('.lp-group', $('lp-groups')).forEach(function (g) { groups[g.dataset.cat] = g; });
      var clearG = function () { avail.forEach(function (k) { if (groups[k]) groups[k].classList.remove('roulette-hit'); }); };
      (function stepG() {
        if (sess !== state.session) { state.roulette = false; clearG(); updateDecks(); return; }
        clearG();
        var k = avail[i % avail.length]; if (groups[k]) groups[k].classList.add('roulette-hit');
        SFX.roulette(); i++;
        if (i < steps) { delay *= 1.16; setTimeout(stepG, delay); }
        else {
          var pick = avail[Math.floor(Math.random() * avail.length)];
          clearG(); state.roulette = false; state.fateCat = pick;
          SFX.fate();
          toast('Судьба указала стопку ' + CATS[pick].num + '. ' + CATS[pick].title + '.');
          logChron('fate', '<i>Вызов судьбы:</i> жребий указал стопку <b>' + esc(CATS[pick].num + '. ' + CATS[pick].title) + '</b>. Тяните бумажную карту оттуда и нажмите её номер.');
          setHintText('Тяните бумажную карту из стопки ' + CATS[pick].num + ' и нажмите её номер.');
          updateDecks(); updateLiveInstruction();
        }
      })();
      return;
    }
    var els = {};
    qsa('.deck', $('decks')).forEach(function (b) { els[b.dataset.cat] = b; });
    var clearHits = function () { avail.forEach(function (k) { if (els[k]) els[k].classList.remove('roulette-hit'); }); };
    (function step() {
      if (sess !== state.session) { state.roulette = false; clearHits(); updateDecks(); return; }
      clearHits();
      var k = avail[i % avail.length]; if (els[k]) els[k].classList.add('roulette-hit');
      SFX.roulette(); i++;
      if (i < steps) { delay *= 1.16; setTimeout(step, delay); }
      else {
        var pick = avail[Math.floor(Math.random() * avail.length)];
        clearHits(); if (els[pick]) els[pick].classList.add('roulette-hit');
        setTimeout(function () {
          if (sess !== state.session) { state.roulette = false; clearHits(); updateDecks(); return; }
          clearHits(); state.roulette = false; draw(pick, { fate: true });
        }, 300);
      }
    })();
  }

  /* ---- Аукцион знаний ---- */
  function openAuction(cat, cardId) {
    if (state.phase !== 'idle') return;
    state.pending = { cat: cat, cardId: cardId || null };
    show($('auction-panel'), true);
    setHintText('Аукцион знаний: объявите ставку или тяните карту без риска.');
    SFX.init(); SFX.auction();
  }
  function closeAuction() { show($('auction-panel'), false); state.pending = null; }
  function resolveAuction(bid) {
    var p = state.pending;
    show($('auction-panel'), false);
    if (!p) { state.pending = null; return; }
    state.pending = null;
    draw(p.cat, { auctionBid: bid, cardId: p.cardId });
  }
  $('btn-auction-plain').addEventListener('click', function () { resolveAuction(0); });
  $('btn-auction-2').addEventListener('click', function () { resolveAuction(2); });
  $('btn-auction-3').addEventListener('click', function () { resolveAuction(3); });
  $('btn-auction-cancel').addEventListener('click', function () { closeAuction(); setHintText('Аукцион отменён — выберите карту.'); SFX.init(); SFX.tick(); updateDecks(); });

  /* ---- Блеф ---- */
  function openBluffChooser() {
    if (state.phase !== 'question' || state.bluff || state.players.length < 2 || state.coup) return;
    var actor = actorIndex(), out = '';
    state.players.forEach(function (p, i) {
      if (i === actor) return;
      out += '<button class="btn btn-bluff btn-sm" type="button" data-doubter="' + i + '"><svg aria-hidden="true"><use href="#i-masks"/></svg>' + esc(p.name) + '</button>';
    });
    out += '<button class="btn btn-ghost btn-sm" type="button" data-doubter="-1">Отмена</button>';
    setHTML('bluff-chooser-btns', out);
    show($('bluff-zone'), true); show($('bluff-chooser'), true);
    SFX.init(); SFX.bluff();
  }
  $('btn-bluff').addEventListener('click', openBluffChooser);
  $('btn-live-bluff').addEventListener('click', openBluffChooser);
  $('bluff-chooser-btns').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var d = +b.dataset.doubter;
    show($('bluff-chooser'), false);
    if (d < 0) { setHintText('Крик «Не верю!» отозван.'); setControls('question'); return; }
    declareBluff(d);
  });
  function declareBluff(d) {
    if (state.phase !== 'question' || state.bluff) return;
    state.bluff = { doubter: d };
    var actor = state.players[actorIndex()], dp = state.players[d];
    setHTML('bluff-badge-text', '<b>' + esc(dp.name) + '</b> кричит «НЕ ВЕРЮ!» игроку <b>' + esc(actor.name) + '</b>. Полный ответ — двойные баллы; провал — стоимость карты уходит сопернику, а крикун теряет 1 балл, если отвечающий прав.');
    setControls('question'); renderMarks(); buildRubric(); updateTurnbar();
    SFX.bluff(); banner('bluff-banner', 'bluff', 'Не верю! Ставка сделана');
    toast(dp.name + ' не верит: ставка на блеф принята.');
    logChron('bluff', '<b>' + esc(dp.name) + '</b> кричит <i>«Не верю!»</i> — ставка против <b>' + esc(actor.name) + '</b>. Полный ответ удвоит баллы, провал отдаст карту крикуну.');
  }

  /* ---- Подсказка эпохи ---- */
  function takeHint() {
    if (state.screen !== 'game' || state.phase !== 'question' || state.hintUsed || !state.current) return;
    if (state.coup) { toast('При Дворцовом перевороте подсказки запрещены.'); return; }
    var idx = actorIndex(), p = state.players[idx], before = effMax();
    state.hintUsed = true; p.hints++;
    setText('f-era', state.current.era);
    $('f-era-plate').classList.add('show');
    updateHintBtn(); renderValueChips(); buildRubric(); updateLiveActions();
    SFX.hint(); updateScoreboard();
    var after = effMax();
    toast('Подсказка эпохи: максимум снижен с ' + fmtPts(before) + ' до ' + fmtPts(after) + '.');
    setHintText('Эпоха раскрыта: ' + state.current.era + '. Максимум — ' + fmtPts(after) + '.');
    logChron('hint', '<b>' + esc(p.name) + '</b> берёт подсказку эпохи: <i>«' + esc(state.current.era) + '»</i>. Награда снижена до ' + fmtPts(after) + '.');
  }
  $('btn-hint').addEventListener('click', takeHint);
  $('btn-live-hint').addEventListener('click', takeHint);

  /* ---- Вето ---- */
  function useVeto() {
    if (state.phase !== 'question' || state.interceptor !== null) return;
    if (state.coup) { toast('При Дворцовом перевороте вето запрещено.'); return; }
    var p = state.players[state.active]; if (!p) return;
    if (p.vetoCd > 0) { toast('Вето на перезарядке: осталось ' + p.vetoCd + ' собственных хода.'); return; }
    pauseTimer();
    var free = p.vetoFree;
    if (free) p.vetoFree = false; else p.vetoCd = BALANCE.VETO_CD;
    p.vetoUses++; SFX.veto();
    var c = chips[state.active];
    if (c) { c.token.classList.remove('burn'); void c.token.offsetWidth; c.token.classList.add('burn'); }
    var id = state.current ? state.current.id : '—';
    if (isLive() && state.current) state.played[state.current.id] = 'vetoed';
    var hadBluff = !!state.bluff;
    state.bluff = null; state.auctionBid = 0; state.fateCard = false;
    updateScoreboard(); setControls('none');
    setHintText(free ? 'Царская милость: карта сброшена без штрафа и без перезарядки.' : 'Вето: карта сброшена без штрафа, ход сохранён. Перезарядка — 4 хода.');
    toast(free ? ('Вето без перезарядки: ' + p.name + ' тянет другую карту.') : ('Вето использовано: ' + p.name + ' тянет другую карту. КД — 4 хода.'));
    logChron('veto', '<b>' + esc(p.name) + '</b> упражняет думское право вето: карта № ' + id + ' сброшена без штрафа, ход сохранён. ' +
      (free ? 'Милость избавила от перезарядки.' : 'Жетон на перезарядке — 4 собственных хода.') +
      (hadBluff ? ' Крик «Не верю!» снят вместе с картой.' : '') + (isLive() ? ' Отложите бумажную карту в отбой.' : ''));
    flyOut(function () {
      state.current = null; state.phase = 'idle'; state.hintUsed = false;
      show($('placeholder'), true); resetHintUI(); renderMarks();
      setPlaceholder('idle', p.name + ', ход сохранён — ' + (isLive() ? 'нажмите номер другой бумажной карты.' : 'вытяните другую карту из любой стопки.'));
      setHintText(p.name + ', ' + (isLive() ? 'нажмите номер другой карты на панели.' : 'вытяните другую карту из любой стопки.'));
      updateDecks(); updateTurnbar(); updateScoreboard(); resetTimerDisplay(); updateIntrigue();
      if (totalRemaining() === 0) finishGame('exhaust', null);
    });
  }
  $('btn-veto').addEventListener('click', useVeto);
  $('btn-live-veto').addEventListener('click', useVeto);

  /* ---- Переворот карты (показать ответ) ---- */
  function flip() {
    if (state.phase !== 'question') return;
    state.phase = 'answer'; pauseTimer(); renderTimer();
    $('card-inner').classList.add('flipped'); SFX.flip();
    buildRubric(); setControls('grade');
    var max = maxOf();
    setHintText(state.coup ? 'Переворот: зачтите все 3 тезиса — или престол ускользнёт.'
      : isLive() ? 'Зачитайте ответ и тезисы вслух, затем начислите баллы.'
      : max === 1 ? 'Сверьте точный факт и оцените ответ.'
      : 'Отметьте, сколько тезисов раскрыл игрок — от 0 до ' + max + '.');
    updateLivePicker();
  }
  $('btn-flip').addEventListener('click', flip);

  /* ---- Таймаут ---- */
  function onTimeout() {
    if (state.phase !== 'question') return;
    state.phase = 'busy';
    var idx = actorIndex(), p = state.players[idx], max = maxOf();
    $('card-inner').classList.add('flipped');
    show($('timeout-badge'), true);
    SFX.timeout();
    p.attempts++; p.streak = 0; p.critMax += max;
    addMistake(state.current, p.name, 0, max);
    popup(idx, 0, 'zero'); flashCard('shake-bad');
    logChron('timeout', 'Время истекло: <b>' + esc(p.name) + '</b> не успевает раскрыть карту № ' + state.current.id + ' — 0 баллов, серия прервана.');
    if (state.coup) {
      updateScoreboard(); setControls('none'); setHintText('Время вышло — переворот провален.');
      var s1 = state.session;
      setTimeout(function () { if (s1 !== state.session) return; resolveCoup(0, max); }, 900);
      return;
    }
    if (state.bluff) {
      var d = state.bluff.doubter, dp = state.players[d], gain = CATS[state.current.category].points;
      dp.score += gain; dp.bluffWins++; p.bluffLosses++;
      popup(d, gain, 'bluff');
      logChron('bluff', 'Время вышло — <b>' + esc(dp.name) + '</b> был прав в своём недоверии и забирает ' + fmtPts(gain) + ' себе.');
      banner('bluff-banner', 'bluff', 'Блеф раскрыт: +' + fmtNum(gain) + ' крикуну');
      SFX.bluffWin(); state.bluff = null;
    }
    if (state.auctionBid > 0) { logChron('auction', 'Аукцион провален: время вышло, ставка не выполнена — 0 баллов.'); state.auctionBid = 0; }
    updateScoreboard(); setControls('none'); setHintText('Время вышло!'); updateLivePicker();
    var sess = state.session;
    setTimeout(function () {
      if (sess !== state.session) return;
      if (state.players.length >= 2 && state.interceptor === null) enterOffer(state.active);
      else afterFailure(idx);
    }, 900);
  }

  /* ---- Дворцовый переворот ---- */
  function updateIntrigue() {
    var req = coupRequired();
    show($('coup-alert'), req || state.coupPending);
    if (req) {
      var p = state.players[state.active], gap = state.target - p.score;
      setHTML('coup-alert-text', '<b>' + esc(p.name) + '</b> ведёт с ' + fmtNum(p.score) + ' баллами — до престола всего ' + fmtNum(gap) + '. По уставу лидер обязан рискнуть: карта из стопки IV, максимум без подсказок и вето. Успех — мгновенная победа. Провал — счёт падает до уровня ближайшего соперника.');
      show($('btn-coup'), true);
      if (state.phase === 'idle') setHintText(isLive() ? 'Лидер обязан объявить Дворцовый переворот — нажмите кнопку выше.' : 'Лидер обязан объявить Дворцовый переворот — обычные стопки закрыты.');
    } else if (state.coupPending) {
      setHTML('coup-alert-text', 'Переворот объявлен. Тяните бумажную карту из стопки <b>IV. Причины и последствия</b> и нажмите её номер на панели. Нужен максимум — без подсказок и вето.');
      show($('btn-coup'), false);
    }
    updateDecks();
  }
  function startCoup() {
    if (state.coupPending || !coupRequired()) return;
    closeAuction();
    if (isLive()) {
      state.coupPending = true; SFX.init(); SFX.coup();
      logChron('coup', '<b>' + esc(state.players[state.active].name) + '</b> объявляет <i>Дворцовый переворот</i>. Тяните бумажную карту из стопки IV и нажмите её номер.');
      setHintText('Переворот объявлен: тяните карту из стопки IV и нажмите её номер на панели.');
      updateIntrigue(); updateDecks(); updateLiveInstruction();
      $('live-col').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    draw('causes', { coup: true });
  }
  $('btn-coup').addEventListener('click', startCoup);
  function resolveCoup(level, max) {
    var idx = state.active, p = state.players[idx];
    p.attempts++; p.critEarned += level; p.critMax += max;
    var id = state.current.id;
    state.coup = false; state.bluff = null; state.auctionBid = 0; state.fateCard = false; state.coupPending = false;
    if (level >= max) {
      p.correct++; p.fullAnswers++; p.coupWins++;
      if (state.current.cent >= 18) p.modernAnswers++;
      SFX.coup(); SFX.fanfare();
      banner('coup-banner', 'coup', 'Переворот удался! Престол взят');
      logChron('coup', '<i>Дворцовый переворот удался!</i> <b>' + esc(p.name) + '</b> раскрывает карту № ' + id + ' на максимум и берёт престол — мгновенная победа.');
      updateScoreboard(); finishGame('coup', p); return;
    }
    var rivals = state.players.filter(function (o, i) { return i !== idx; }).map(function (o) { return o.score; });
    var nearest = rivals.length ? Math.max.apply(null, rivals) : 0;
    var old = p.score;
    p.score = Math.min(p.score, nearest);
    p.streak = 0; if (level > 0) p.partialAnswers++;
    addMistake(state.current, p.name, level, max);
    SFX.bad(); flashCard('shake-bad');
    banner('coup-banner', 'coup', 'Переворот провален: власть потеряна');
    logChron('coup', '<i>Переворот провален.</i> <b>' + esc(p.name) + '</b> раскрыл лишь ' + level + ' из ' + max + ' тезисов карты № ' + id + '. Счёт падает с ' + fmtNum(old) + ' до уровня ближайшего соперника — ' + fmtNum(p.score) + '.');
    toast('Переворот провален: ' + p.name + ' теряет лидерство (' + fmtNum(old) + ' → ' + fmtNum(p.score) + ').');
    updateScoreboard(); setControls('none');
    var sess = state.session;
    setTimeout(function () {
      if (sess !== state.session) return;
      if (totalRemaining() === 0) { finishGame('exhaust', null); return; }
      endTurn(idx);
    }, 1500);
  }

  /* ---- Оценивание ---- */
  function grade(level) {
    if (state.phase !== 'answer' || !state.current) return;
    var max = maxOf();
    level = clamp(level | 0, 0, max);
    state.phase = 'busy'; resetTimerDisplay();
    if (state.coup) { resolveCoup(level, max); return; }
    var idx = actorIndex(), p = state.players[idx];
    var id = state.current.id, c = CATS[state.current.category];
    var award = awardFor(level, max, state.hintUsed), extra = 0;
    var auctionFailed = false, auctionWon = false, bluffDouble = false, bluffCaught = false;
    p.attempts++; p.critEarned += level; p.critMax += max;
    /* Аукцион */
    if (state.auctionBid > 0) {
      if (level >= state.auctionBid) {
        auctionWon = true; extra += BALANCE.AUCTION_BONUS; p.auctionWins++;
        logChron('auction', 'Ставка выполнена: <b>' + esc(p.name) + '</b> раскрыл ' + level + ' из ' + state.auctionBid + ' заявленных — <i>+1 балл за смелость</i>.');
        SFX.auction();
      } else {
        auctionFailed = true; award = 0;
        logChron('auction', '<i>Аукцион провален:</i> <b>' + esc(p.name) + '</b> раскрыл ' + level + ' вместо заявленных ' + state.auctionBid + ' — 0 баллов, ход переходит дальше.');
      }
      state.auctionBid = 0;
    }
    /* Блеф */
    var bluff = state.bluff;
    if (bluff) {
      var dp = state.players[bluff.doubter];
      if (level === max && award > 0) {
        award *= 2; bluffDouble = true; p.bluffDefends++;
        var before = dp.score;
        dp.score = Math.max(0, dp.score - BALANCE.BLUFF_PENALTY);
        popup(bluff.doubter, -(before - dp.score), 'penalty');
        logChron('bluff', '<b>' + esc(p.name) + '</b> был прав на максимум — <i>двойные баллы</i>! <b>' + esc(dp.name) + '</b> теряет ' + (before - dp.score) + ' балл за напрасное недоверие.');
        banner('bluff-banner', 'bluff', 'Блеф отбит: двойные баллы!'); SFX.bluffWin();
      } else if (award === 0) {
        var gain = CATS[state.current.category].points;
        dp.score += gain; dp.bluffWins++; p.bluffLosses++; bluffCaught = true;
        popup(bluff.doubter, gain, 'bluff');
        logChron('bluff', '<b>' + esc(dp.name) + '</b> подловил соперника на блефе и забирает ' + fmtPts(gain) + ' за карту № ' + id + ' себе.');
        banner('bluff-banner', 'bluff', 'Блеф раскрыт: +' + fmtNum(gain) + ' крикуну'); SFX.bluffWin();
      } else {
        logChron('bluff', 'Ответ частичный — ставка «Не верю!» не сыграла: баллы остаются у <b>' + esc(p.name) + '</b>.');
      }
      state.bluff = null;
    }
    var success = level >= max - 1 && award > 0;
    var combo = false, fateBonus = false;
    if (award > 0) {
      p.correct++;
      if (level === max) p.fullAnswers++; else p.partialAnswers++;
      p.score += award; p.catPoints[state.current.category] += award;
      if (state.current.cent >= 18) p.modernAnswers++;
      if (state.interceptor !== null) p.interceptWins++;
      if (success) {
        p.streak++; p.maxStreak = Math.max(p.maxStreak, p.streak);
        if (p.streak >= BALANCE.COMBO_LEN) {
          p.streak = 0; p.score += BALANCE.COMBO_BONUS; p.combos++; combo = true;
          SFX.streak(); banner('streak-banner', 'streak'); popup(idx, BALANCE.COMBO_BONUS, 'bonus');
          var ch = chips[idx];
          if (ch) { ch.pips.classList.remove('flash'); void ch.pips.offsetWidth; ch.pips.classList.add('flash'); }
          toast('Полководческая серия! ' + p.name + ' получает +1 бонусный балл.');
          logChron('combo', '<i>Полководческая серия!</i> <b>' + esc(p.name) + '</b> трижды подряд раскрыл ответ почти сполна — +1 бонусный балл.');
        }
      } else p.streak = 0;
      if (state.fateCard && level === max) {
        p.score += BALANCE.FATE_BONUS; p.fateBonus += BALANCE.FATE_BONUS; fateBonus = true;
        SFX.fate(); banner('fate-banner', 'fate'); popup(idx, BALANCE.FATE_BONUS, 'fate');
        toast('За отвагу полководца: ' + p.name + ' получает +0,5 балла.');
        logChron('bonus', '<i>За отвагу полководца!</i> <b>' + esc(p.name) + '</b> полностью раскрыл карту, доверенную жребию, — +0,5 балла.');
      }
      if (level === max) SFX.good(max); else SFX.partial();
      popup(idx, award, 'score'); flashCard('flash-good');
      var lvlTxt = max === 1 ? 'точный факт назван' : ('раскрыто ' + level + ' из ' + max + ' ' + (max === 2 ? 'тезисов' : 'тезисов'));
      logChron(level === max ? 'good' : 'part', '<b>' + esc(p.name) + '</b> — ' + lvlTxt + ' по карте № ' + id + ' («' + esc(c.num + '. ' + c.title) + '»): <i>+' + fmtPts(award + extra) + '</i>' +
        (bluffDouble ? ' (удвоено за отбитый блеф)' : '') + (state.hintUsed ? ' с учётом подсказки' : '') + '.' + (success ? '' : ' Серия прервана.'));
      setHintText('Зачтено: ' + fmtPts(award + extra) + (combo ? ' + серия' : '') + (fateBonus ? ' + отвага' : '') + '.');
    } else {
      p.streak = 0;
      addMistake(state.current, p.name, level, max);
      SFX.bad(); popup(idx, 0, 'zero'); flashCard('shake-bad');
      logChron('bad', '<b>' + esc(p.name) + '</b> не раскрывает карту № ' + id + ' («' + esc(c.num + '. ' + c.title) + '»): 0 баллов' +
        (auctionFailed ? ' (аукцион провален)' : (state.hintUsed ? ' (подсказка обнулила частичный ответ)' : '')) + '. Серия прервана.');
      setHintText('0 баллов.' + (auctionFailed ? ' Ставка аукциона не выполнена.' : ''));
    }
    if (extra > 0) { p.score += extra; popup(idx, extra, 'bonus'); }
    state.fateCard = false;
    updateScoreboard(); setControls('none'); renderMarks(); updateLivePicker();
    var sess = state.session, wait = (combo || fateBonus || bluffDouble || bluffCaught || auctionWon) ? 1400 : 800;
    if (award > 0) {
      setTimeout(function () {
        if (sess !== state.session) return;
        if (p.score >= state.target) { finishGame('target', p); return; }
        if (totalRemaining() === 0) { finishGame('exhaust', null); return; }
        endTurn(idx);
      }, wait);
    } else if (state.players.length >= 2 && state.interceptor === null && !auctionFailed) {
      setTimeout(function () { if (sess !== state.session) return; enterOffer(state.active); }, 600);
    } else {
      setTimeout(function () {
        if (sess !== state.session) return;
        if (totalRemaining() === 0) { finishGame('exhaust', null); return; }
        endTurn(idx);
      }, wait);
    }
  }
  $('grade-rubric').addEventListener('click', function (e) {
    var b = e.target.closest('.grade-btn'); if (!b) return;
    grade(+b.dataset.level);
  });

  /* ---- Перехват ---- */
  function enterOffer(from) {
    state.phase = 'offer'; state.offerFrom = from;
    $('card-inner').classList.remove('flipped');
    show($('timeout-badge'), false);
    var next = (from + 1) % state.players.length, max = maxOf();
    setText('intercept-text', state.players[next].name + ', перехватите ход! Раскройте ' +
      (max === 1 ? 'точный факт' : (max + ' тезиса')) + ' этой карты и заберите до ' + fmtPts(effMax()) + ' себе.');
    setControls('offer'); SFX.offer(); updateTurnbar(); resetTimerDisplay(); updateLivePicker();
    setHintText('Перехват хода: следующий игрок может ответить на эту же карту или спасовать.');
    logChron('intercept', 'Соперник вправе перехватить ход: <b>' + esc(state.players[next].name) + '</b> может взять карту № ' + state.current.id + ' себе.');
  }
  function acceptIntercept() {
    if (state.phase !== 'offer') return;
    state.interceptor = (state.offerFrom + 1) % state.players.length;
    var p = state.players[state.interceptor]; p.intercepts++;
    state.phase = 'question';
    $('card-inner').classList.remove('flipped');
    setControls('question'); updateTurnbar(); updateScoreboard(); SFX.draw(); updateLivePicker();
    setHintText(p.name + ' отвечает на перехвате. Максимум — ' + fmtPts(effMax()) + '.');
    logChron('intercept', '<b>' + esc(p.name) + '</b> перехватывает ход и берётся за ту же карту № ' + state.current.id + '.');
    if (state.timerMode > 0) startTimer(state.timerMode); else resetTimerDisplay();
  }
  function passIntercept() {
    if (state.phase !== 'offer') return;
    var from = state.offerFrom, next = (from + 1) % state.players.length;
    state.phase = 'busy'; setControls('none'); setHintText('Пас. Ход переходит дальше.');
    logChron('pass', '<b>' + esc(state.players[next].name) + '</b> пасует — перехват не состоялся.');
    if (totalRemaining() === 0) { finishGame('exhaust', null); return; }
    endTurn(from);
  }
  $('btn-intercept').addEventListener('click', acceptIntercept);
  $('btn-pass').addEventListener('click', passIntercept);

  function afterFailure(idx) {
    if (totalRemaining() === 0) { finishGame('exhaust', null); return; }
    endTurn(idx);
  }
  function endTurn(from) {
    state.phase = 'busy'; setControls('none');
    flyOut(function () {
      state.current = null;
      state.active = (from + 1) % state.players.length;
      state.turn++;
      state.interceptor = null; state.offerFrom = null;
      state.phase = 'idle'; state.hintUsed = false; state.fateCard = false;
      state.bluff = null; state.auctionBid = 0; state.coup = false; state.coupPending = false;
      show($('placeholder'), true); resetHintUI(); renderMarks();
      tickVeto(state.active);
      var np = state.players[state.active];
      setPlaceholder('idle', state.solo ? 'Продолжайте тренировку — тяните следующую карту.' : np.name + ', ваш ход — ' + (isLive() ? 'нажмите номер бумажной карты.' : 'вытяните карту из любой стопки.'));
      setHintText(np.name + ', ' + (isLive() ? 'нажмите номер вытянутой бумажной карты.' : 'вытяните карту из любой стопки.'));
      updateDecks(); updateTurnbar(); updateScoreboard(); resetTimerDisplay(); updateIntrigue();
    });
  }

  /* ==========================================================================
     12. ФИНАЛ: ГРАМОТЫ, ЧИНЫ, УКАЗЫ, ОШИБКИ, СТАТИСТИКА
     ========================================================================== */
  function accuracy(p) { return p.attempts ? Math.round(p.correct / p.attempts * 100) : 0; }
  function critRate(p) { return p.critMax ? Math.round(p.critEarned / p.critMax * 100) : 0; }
  function bestCat(p) {
    var b = null, v = 0;
    CATEGORY_ORDER.forEach(function (k) { if (p.catPoints[k] > v) { v = p.catPoints[k]; b = k; } });
    return b ? { k: b, pts: v } : null;
  }
  function rankFor(p) {
    var a = accuracy(p), c = critRate(p);
    for (var i = 0; i < RANKS.length; i++) {
      var r = RANKS[i];
      if (r.needTarget && p.score < state.target) continue;
      if (a >= r.minAcc && c >= r.minCrit) return r;
    }
    return RANKS[RANKS.length - 1];
  }
  function accClass(a) { return a >= 70 ? 'acc-high' : a >= 50 ? 'acc-mid' : 'acc-low'; }

  function addMistake(card, name, level, max) {
    var m = null;
    for (var i = 0; i < state.mistakes.length; i++) if (state.mistakes[i].card.id === card.id) { m = state.mistakes[i]; break; }
    if (!m) { m = { card: card, max: max, entries: [] }; state.mistakes.push(m); }
    m.entries.push({ name: name, level: level });
  }
  function renderMistakes() {
    var n = state.mistakes.length;
    setText('mistakes-label', 'Работа над ошибками (' + n + ')');
    if (!n) { setHTML('mistakes-list', '<p class="m-none">Ни одной ошибки — все тезисы раскрыты. Летописцы довольны.</p>'); return; }
    setHTML('mistakes-list', state.mistakes.map(function (m) {
      var c = CATS[m.card.category];
      var who = m.entries.map(function (e) { return esc(e.name) + ' — раскрыто ' + e.level + ' из ' + m.max; }).join('; ');
      return '<div class="m-item"><div class="m-top"><span>Карта № ' + m.card.id + '</span><span>' + esc(c.num + '. ' + c.title) + '</span><span>' + esc(m.card.era) + '</span></div>' +
        '<p class="m-q">' + esc(m.card.question) + '</p>' +
        '<p class="m-a">Ответ: ' + esc(m.card.answer) + '</p>' +
        '<p class="m-who">' + who + '</p></div>';
    }).join(''));
  }
  $('mistakes-toggle').addEventListener('click', function () {
    var w = $('mistakes-wrap'), open = w.classList.toggle('open');
    this.setAttribute('aria-expanded', open ? 'true' : 'false');
    SFX.init(); SFX.tick();
  });

  function checkGramoty() {
    var res = [];
    state.players.forEach(function (p) {
      if (!p.gramota) { res.push({ p: p, ok: false, none: true }); return; }
      var ok = p.gramota.check(p, state.players);
      p.gramotaDone = ok;
      if (ok) {
        p.gramotaBonus = BALANCE.CHARTER_BONUS; p.score += BALANCE.CHARTER_BONUS;
        logChron('gramota', 'Тайная грамота <b>' + esc(p.name) + '</b> «<i>' + esc(p.gramota.title) + '</i>» выполнена: <i>+3 балла</i> в финале.');
      } else {
        logChron('gramota', 'Тайная грамота <b>' + esc(p.name) + '</b> «<i>' + esc(p.gramota.title) + '</i>» осталась невыполненной.');
      }
      res.push({ p: p, ok: ok, none: false });
    });
    return res;
  }
  function renderGramotyResults(res) {
    var any = res.some(function (r) { return !r.none; });
    show($('vm-gramoty'), any);
    if (!any) return;
    setHTML('vm-gramoty-list', res.map(function (r) {
      if (r.none) return '';
      return '<div class="vg-row' + (r.ok ? ' done' : '') + '"><span class="vg-seal"><svg aria-hidden="true"><use href="#i-seal"/></svg></span>' +
        '<div class="vg-txt"><b>' + esc(r.p.name) + ' — «' + esc(r.p.gramota.title) + '»</b><span>' + esc(r.p.gramota.desc) + '</span></div>' +
        '<span class="vg-res ' + (r.ok ? 'ok' : 'no') + '">' + (r.ok ? '+3 балла' : 'не выполнена') + '</span></div>';
    }).join(''));
  }
  function renderStats(host, highlight) {
    var sorted = state.players.slice().sort(function (a, b) { return b.score - a.score || accuracy(b) - accuracy(a); });
    var out = '<div class="stats-scroll"><div class="stats-table">' +
      '<div class="stats-head"><span>Участник и чин</span><span>Баллы</span><span>Точность и тезисы</span><span>Лучшая стопка</span><span>Серия</span><span>Тайная грамота</span><span>Вето · Подсказки · Перехваты · Судьба · Блеф · Аукцион</span></div><div class="stats-rows">';
    sorted.forEach(function (p, i) {
      var a = accuracy(p), cr = critRate(p), bc = bestCat(p), rk = rankFor(p);
      var gram = p.gramota
        ? '<b>' + esc(p.gramota.title) + '</b><span>' + (p.gramotaDone ? 'выполнена · +3 балла' : 'не выполнена') + '</span>'
        : '<b>—</b><span>грамоты выключены</span>';
      out += '<div class="stat-row' + (p.name === highlight ? ' win' : '') + '">' +
        '<div class="sc-player"><span class="st-rank rank' + (i + 1) + '">' + (i + 1) + '</span>' +
        '<div class="sc-id"><b>' + esc(p.name) + '</b><span class="sc-rank-title">' + esc(rk.t) + '</span></div></div>' +
        '<div class="sc-score"><b>' + fmtNum(p.score) + '</b><span>из ' + state.target + '</span></div>' +
        '<div class="sc-acc"><div class="acc-top"><b>' + (p.attempts ? a + '%' : '—') + '</b><span>' + p.correct + '/' + p.attempts + '</span></div>' +
        '<div class="acc-bar ' + accClass(a) + '"><i style="width:' + a + '%"></i></div>' +
        '<span class="acc-sub">полных ' + p.fullAnswers + ' · частичных ' + p.partialAnswers + ' · тезисов ' + p.critEarned + '/' + p.critMax + ' (' + cr + '%)</span></div>' +
        '<div class="sc-best"><b>' + (bc ? CATS[bc.k].num + '. ' + CATS[bc.k].short : '—') + '</b><span>' + (bc ? fmtPts(bc.pts) : 'нет очков') + '</span></div>' +
        '<div class="sc-streak"><b>' + p.maxStreak + '</b><span>подряд</span></div>' +
        '<div class="sc-gram' + (p.gramotaDone ? ' done' : '') + '">' + gram + '</div>' +
        '<div class="sc-tools">' +
        '<span title="Вето"><svg aria-hidden="true"><use href="#i-shield"/></svg>' + p.vetoUses + '</span>' +
        '<span title="Подсказки"><svg aria-hidden="true"><use href="#i-lamp"/></svg>' + p.hints + '</span>' +
        '<span title="Перехваты (успешных ' + p.interceptWins + ')"><svg aria-hidden="true"><use href="#i-swords"/></svg>' + p.intercepts + '</span>' +
        '<span title="Вызовы судьбы"><svg aria-hidden="true"><use href="#i-dice"/></svg>' + p.fateUses + '</span>' +
        '<span title="Блеф: разоблачено ' + p.bluffWins + ', защищено ' + p.bluffDefends + ', проиграно ' + p.bluffLosses + '"><svg aria-hidden="true"><use href="#i-masks"/></svg>' + p.bluffWins + '</span>' +
        '<span title="Аукционы (выиграно ' + p.auctionWins + ') / перевороты ' + p.coups + '"><svg aria-hidden="true"><use href="#i-gavel"/></svg>' + p.auctions + '</span>' +
        '</div></div>';
    });
    out += '</div></div></div>';
    host.innerHTML = out;
  }

  function finishGame(trigger, player) {
    state.phase = 'over'; state.exists = false;
    clearInterval(state.timerInt); state.timerInt = null;
    var w = $('card-wrap');
    w.classList.add('hidden'); w.classList.remove('deal-in', 'deal-out', 'flash-good', 'shake-bad', 'coup-card');
    $('card-inner').classList.remove('flipped');
    setControls('none'); closeAuction(); show($('coup-alert'), false);
    state.bluff = null; state.auctionBid = 0; state.coup = false; state.fateCard = false; state.coupPending = false; state.fateCat = null;
    updateDecks();
    var gramRes = checkGramoty();
    renderGramotyResults(gramRes);
    updateScoreboard(); updateTurnbar(); updateLivePicker();
    var sorted = state.players.slice().sort(function (a, b) { return b.score - a.score || accuracy(b) - accuracy(a); });
    var overline, title, sub, phSub, winner = null;
    if (trigger === 'coup') {
      winner = player; overline = 'Дворцовый переворот удался'; title = player.name;
      sub = 'Престол взят одним дерзким ходом: карта раскрыта на максимум без подсказок. ' + fmtNum(player.score) + ' баллов и мгновенная победа!';
      phSub = player.name + ' совершил дворцовый переворот и победил.';
      setHintText('Дворцовый переворот удался — ' + player.name + ' победил!');
    } else {
      var top = sorted[0].score;
      var leaders = sorted.filter(function (p) { return p.score === top; });
      if (trigger === 'target') {
        overline = state.solo ? 'Соло-тренировка завершена' : 'Победа в дуэли';
        if (leaders.length === 1) {
          winner = leaders[0]; title = winner.name;
          sub = fmtNum(winner.score) + ' баллов — цель в ' + state.target + ' очков взята. Тайные грамоты проверены, чин присвоен.';
          phSub = winner.name + ' побеждает со счётом ' + fmtNum(winner.score) + '.';
          if (winner !== player) logChron('win', 'Тайные грамоты изменили исход: после начисления бонусов лидирует <b>' + esc(winner.name) + '</b>.');
        } else {
          title = 'Ничья';
          sub = 'Цель достигнута, но ' + leaders.map(function (p) { return p.name; }).join(' и ') + ' делят первое место (' + fmtNum(top) + ' б.).';
          phSub = 'Ничья: ' + leaders.map(function (p) { return p.name; }).join(' и ') + '.';
        }
      } else {
        overline = 'Колода исчерпана';
        if (leaders.length === 1) {
          winner = leaders[0]; title = winner.name;
          sub = 'Все карты сыграны. Лидер табло — ' + winner.name + ' (' + fmtNum(top) + ' б.). Тайные грамоты проверены.';
          phSub = 'Лидер табло — ' + winner.name + ' (' + fmtNum(top) + ' б.).';
        } else {
          title = 'Ничья';
          sub = 'Все карты сыграны. ' + leaders.map(function (p) { return p.name; }).join(' и ') + ' делят первое место (' + fmtNum(top) + ' б.).';
          phSub = 'Ничья: ' + leaders.map(function (p) { return p.name; }).join(' и ') + '.';
        }
      }
      setHintText(trigger === 'target' ? 'Цель партии взята — партия завершена.' : 'Колода исчерпана — партия завершена.');
    }
    currentWinner = winner;
    show($('placeholder'), true); setPlaceholder('over', phSub);
    setText('vm-overline', overline); setText('vm-title', title); setText('vm-sub', sub);
    var rb = $('vm-rank');
    if (winner) {
      var rk = rankFor(winner);
      rb.classList.remove('norank');
      setText('rank-over', state.solo ? 'Чин за тренировку' : 'Чин победителя');
      setText('rank-title', rk.t); setText('rank-cls', rk.c);
      setText('rank-desc', rk.d + ' Точность: ' + accuracy(winner) + '%, раскрыто тезисов: ' + critRate(winner) + '%.');
      logChron('win', '<b>' + esc(winner.name) + '</b> венчает дуэль со счётом ' + fmtNum(winner.score) + '. Присвоен чин: <i>' + esc(rk.t) + '</i>.');
    } else {
      rb.classList.add('norank');
      setText('rank-over', 'Итог дуэли'); setText('rank-title', 'Чин не присвоен'); setText('rank-cls', 'Ничья в дуэли');
      setText('rank-desc', 'Соперники разделили первое место — Табель о рангах ждёт нового претендента.');
      logChron('win', 'Дуэль завершена ничьёй. Чин не присвоен.');
    }
    show($('decree-zone'), state.decrees && !!winner);
    show($('decree-box'), false); show($('btn-decree'), true);
    lastDecree = -1;
    renderMistakes();
    $('mistakes-wrap').classList.remove('open');
    $('mistakes-toggle').setAttribute('aria-expanded', 'false');
    renderStats($('vm-stats'), winner ? winner.name : null);
    openModal('victory-modal');
    SFX.fanfare(); launchConfetti();
  }
  function drawDecree() {
    if (!currentWinner) return;
    var idx;
    do { idx = Math.floor(Math.random() * TSAR_DECREES.length); } while (idx === lastDecree && TSAR_DECREES.length > 1);
    lastDecree = idx;
    var d = TSAR_DECREES[idx], tp = DECREE_TYPES[d.type];
    setText('db-type', tp.label); $('db-type').className = 'db-type ' + tp.cls;
    setText('db-title', d.title); setText('db-text', d.text);
    var box = $('decree-box');
    show(box, true); box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
    show($('btn-decree'), false);
    SFX.decree();
    logChron('win', 'Зачитан Царский указ «<i>' + esc(d.title) + '</i>» (' + tp.label.toLowerCase() + ').');
    if (d.boon) {
      state.boon = { name: currentWinner.name, vetoFree: !!d.boon.vetoFree, firstTurn: !!d.boon.firstTurn };
      toast('Царская милость запомнена для следующей партии.');
    }
  }
  $('btn-decree').addEventListener('click', drawDecree);
  $('btn-decree-reroll').addEventListener('click', drawDecree);

  /* ==========================================================================
     13. МОДАЛЫ
     ========================================================================== */
  var modals = {};
  function openModal(id) {
    var m = $(id); if (!m) return;
    var rec = modals[id] || (modals[id] = { last: null, paused: false });
    rec.last = document.activeElement; rec.paused = false;
    if (state.screen === 'game' && state.phase === 'question' && state.timerInt) { pauseTimer(); rec.paused = true; }
    m.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }
  function closeModal(id) {
    var m = $(id); if (!m) return;
    m.classList.add('hidden');
    var anyOpen = ['victory-modal', 'gramota-modal', 'stats-modal', 'art-modal'].some(function (x) { return !$(x).classList.contains('hidden'); });
    if (!anyOpen) document.body.style.overflow = '';
    if (id === 'victory-modal') stopConfetti();
    var rec = modals[id];
    if (rec) {
      if (rec.paused && state.screen === 'game' && state.phase === 'question') resumeTimer();
      rec.paused = false;
      if (rec.last && rec.last.focus) rec.last.focus();
    }
  }
  function trap(container, e) {
    var f = qsa('button, input, select, [tabindex]:not([tabindex="-1"])', container).filter(function (el) { return el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  [['victory-modal', 'vm-backdrop', 'vm-close'], ['gramota-modal', 'gr-backdrop', 'gr-close'],
   ['stats-modal', 'stats-backdrop', 'stats-close'], ['art-modal', 'art-backdrop', 'art-close']].forEach(function (t) {
    var b = $(t[1]), c = $(t[2]);
    if (b) b.addEventListener('click', function () { closeModal(t[0]); });
    if (c) c.addEventListener('click', function () { closeModal(t[0]); });
  });
  $('vm-rematch').addEventListener('click', function () { closeModal('victory-modal'); startGame(lastConfig); });
  $('vm-setup').addEventListener('click', function () { closeModal('victory-modal'); showSetup(); $('duel').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); });
  $('vm-close').addEventListener('click', function () { closeModal('victory-modal'); });
  $('gr-hide').addEventListener('click', function () { closeModal('gramota-modal'); });
  $('gr-close').addEventListener('click', function () { closeModal('gramota-modal'); });
  $('btn-stats-continue').addEventListener('click', function () { closeModal('stats-modal'); });
  $('stats-close').addEventListener('click', function () { closeModal('stats-modal'); });
  $('art-close').addEventListener('click', function () { closeModal('art-modal'); });

  $('btn-stats').addEventListener('click', function () {
    SFX.init(); SFX.tick();
    var leader = state.players.slice().sort(function (a, b) { return b.score - a.score; })[0];
    setText('stats-sub', leader
      ? ('Режим: ' + (isLive() ? 'компаньон для живых карт' : 'онлайн-игра') + '. Лидер — ' + leader.name + ' (' + fmtPts(leader.score) + '). Цель: ' + state.target + ' баллов. Сыграно карт: ' + state.drawn + ' из 32.')
      : 'Партия ещё не началась.');
    renderStats($('stats-table'), leader ? leader.name : null);
    openModal('stats-modal');
  });
  $('scoreboard').addEventListener('click', function (e) {
    var b = e.target.closest('.gramota-btn'); if (!b) return;
    var p = state.players[+b.dataset.i]; if (!p || !p.gramota) return;
    setText('gr-owner', p.name);
    setText('gr-title', '«' + p.gramota.title + '»');
    setText('gr-desc', p.gramota.desc);
    setText('gr-progress', p.gramota.progress(p, state.players) + ' ' + (p.gramota.hint || ''));
    var ok = p.gramota.check(p, state.players);
    $('gr-status').className = 'gr-status ' + (ok ? 'ok' : 'pending');
    setUse('gr-status-ico', ok ? '#i-check' : '#i-hourglass');
    setText('gr-status-text', ok ? 'Условие выполнено — +3 в финале' : 'В процессе — условие ещё не выполнено');
    SFX.init(); SFX.gramota();
    logChron('gramota', '<b>' + esc(p.name) + '</b> тайно заглядывает в свою грамоту.');
    openModal('gramota-modal');
  });

  /* ==========================================================================
     14. КОДЕКС ДУЭЛИ — 6 3D-СВИТКОВ
     ========================================================================== */
  function buildRules() {
    $('rules-grid').innerHTML = RULES_CARDS.map(function (r, i) {
      return '<div class="rule-flip reveal" data-i="' + i + '" style="--d:' + (0.05 + i * 0.06).toFixed(2) + 's">' +
        '<button type="button" class="rf-inner" aria-pressed="false" aria-label="Правило ' + r.num + '. ' + esc(r.title) + '. Нажмите, чтобы развернуть свиток">' +
        '<span class="rf-face rf-front">' +
        '<span class="rf-crest"><svg class="crest-shield" aria-hidden="true"><use href="#o-crest"/></svg><svg class="crest-ico" aria-hidden="true"><use href="#' + r.icon + '"/></svg></span>' +
        '<span class="rf-num">' + r.num + '</span><span class="rf-title">' + esc(r.title) + '</span>' +
        '<span class="rf-cap"><svg aria-hidden="true"><use href="#i-flip"/></svg>Нажмите, чтобы развернуть свиток ↻</span></span>' +
        '<span class="rf-face rf-back"><span class="rf-back-head"><span class="rf-back-num">' + r.num + '</span><b>' + esc(r.title) + '</b></span>' +
        '<span class="rf-text">' + r.text + '</span>' +
        '<span class="rf-back-cap">Нажмите ещё раз, чтобы свернуть ↺</span></span></button></div>';
    }).join('');
    qsa('.rule-flip', $('rules-grid')).forEach(function (el) {
      qs('.rf-inner', el).addEventListener('click', function () { toggleRule(el); });
    });
    observeReveals($('rules-grid'));
    updateRulesLabel();
  }
  function toggleRule(el, force) {
    var inner = qs('.rf-inner', el);
    var want = typeof force === 'boolean' ? force : !el.classList.contains('flipped');
    if (want === el.classList.contains('flipped')) return;
    el.classList.toggle('flipped', want);
    inner.setAttribute('aria-pressed', want ? 'true' : 'false');
    SFX.init(); SFX.paper();
    updateRulesLabel();
  }
  function updateRulesLabel() {
    var all = qsa('.rule-flip', $('rules-grid'));
    var open = all.filter(function (e) { return e.classList.contains('flipped'); }).length;
    setText('rules-all-label', (all.length && open === all.length) ? 'Свернуть все' : 'Развернуть все правила');
  }
  $('btn-rules-all').addEventListener('click', function () {
    var all = qsa('.rule-flip', $('rules-grid'));
    var open = all.filter(function (e) { return e.classList.contains('flipped'); }).length;
    var target = !(open === all.length);
    SFX.init(); SFX.paper();
    all.forEach(function (el, i) { setTimeout(function () { toggleRule(el, target); }, reduced ? 0 : i * 90); });
  });
  $('btn-rules-random').addEventListener('click', function () {
    var all = qsa('.rule-flip', $('rules-grid'));
    if (!all.length) return;
    var closed = all.filter(function (e) { return !e.classList.contains('flipped'); });
    var pool = closed.length ? closed : all;
    var pick = pool[Math.floor(Math.random() * pool.length)];
    toggleRule(pick, true);
    pick.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  });

  /* ==========================================================================
     15. ЭНЦИКЛОПЕДИЯ
     ========================================================================== */
  var ENC = { era: ENC_ERAS[0].key, tag: 'all', q: '', sort: 'chrono', onlySaved: false, id: null, font: 0, saved: store('rus-enc-saved') || {} };

  function encTags() {
    var set = {};
    ENCYCLOPEDIA.forEach(function (a) { (a.tags || []).forEach(function (t) { set[t] = 1; }); });
    return Object.keys(set);
  }
  function buildEncChips() {
    var out = '<button type="button" class="enc-chip on" data-tag="all"><svg aria-hidden="true"><use href="#i-books"/></svg>Все темы</button>';
    encTags().forEach(function (t) {
      out += '<button type="button" class="enc-chip" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    });
    setHTML('enc-chips', out);
  }
  function encFiltered() {
    var q = ENC.q.trim().toLowerCase();
    var list = ENCYCLOPEDIA.filter(function (a) {
      if (a.era !== ENC.era) return false;
      if (ENC.tag !== 'all' && (a.tags || []).indexOf(ENC.tag) === -1) return false;
      if (ENC.onlySaved && !ENC.saved[a.id]) return false;
      if (!q) return true;
      var hay = [a.title, a.lead, a.kicker, a.period, (a.tags || []).join(' '),
        a.body.map(function (b) { return b.x; }).join(' '),
        a.facts.map(function (f) { return f.label + ' ' + f.value; }).join(' '),
        a.timeline.map(function (t) { return t.year + ' ' + t.text; }).join(' '),
        a.persons.map(function (p) { return p.name + ' ' + p.role; }).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    if (ENC.sort === 'alpha') list.sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    else if (ENC.sort === 'depth') list.sort(function (a, b) { return (b.depth || 0) - (a.depth || 0); });
    else list.sort(function (a, b) { return (parseInt(a.period) || 0) - (parseInt(b.period) || 0); });
    return list;
  }
  function buildEncTabs() {
    setHTML('enc-era-tabs', ENC_ERAS.map(function (e) {
      var n = ENCYCLOPEDIA.filter(function (a) { return a.era === e.key; }).length;
      return '<button type="button" class="enc-era-tab ' + e.cls + '" role="tab" data-era="' + e.key + '" aria-selected="false">' +
        '<span class="eet-num">' + e.num + '</span>' +
        '<span class="eet-body"><b>' + esc(e.title) + '</b><span>' + esc(e.years) + ' · ' + n + ' ' + plural(n, 'статья', 'статьи', 'статей') + '</span></span></button>';
    }).join(''));
  }
  function renderEncList() {
    var list = encFiltered();
    var host = $('enc-article-list');
    host.innerHTML = list.map(function (a) {
      var saved = !!ENC.saved[a.id];
      return '<button type="button" class="enc-item' + (a.id === ENC.id ? ' on' : '') + '" data-id="' + a.id + '" role="option" aria-selected="' + (a.id === ENC.id) + '">' +
        '<span class="enc-item-thumb"><img src="' + esc(a.image) + '" alt="" onerror="this.style.display=\'none\'"></span>' +
        '<span class="enc-item-body"><b>' + esc(a.title) + '</b><span class="enc-item-meta">' + esc(a.period) + ' · ' + esc(a.readingTime) + '</span></span>' +
        (saved ? '<span class="enc-item-mark" title="В закладках"><svg aria-hidden="true"><use href="#i-bookmark"/></svg></span>' : '') +
        '</button>';
    }).join('');
    setText('enc-rail-count', list.length);
    setHTML('enc-count', 'Статей: <b>' + list.length + '</b>');
    show($('enc-list-empty'), list.length === 0);
    qsa('.enc-era-tab', $('enc-era-tabs')).forEach(function (b) {
      var on = b.dataset.era === ENC.era;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    return list;
  }
  function renderArticle(id, silent) {
    var a = ENC_BY_ID[id]; if (!a) return;
    ENC.id = id;
    show($('enc-empty'), false); show($('enc-article'), true);
    var era = ENC_ERAS.filter(function (e) { return e.key === a.era; })[0];
    setText('enc-crumb-text', 'Энциклопедия · ' + (era ? era.title : '') + ' · ' + a.period);
    setText('enc-kicker', a.kicker);
    setText('enc-title', a.title);
    setText('enc-lead', a.lead);
    mountImage($('enc-art'), a.image, a.title, { year: a.period, title: a.title, author: '' });
    setHTML('enc-art-caption', esc(a.imageCaption) + '');
    var meta = '<span class="enc-meta-chip"><svg aria-hidden="true"><use href="#i-hourglass"/></svg>' + esc(a.period) + '</span>' +
      '<span class="enc-meta-chip"><svg aria-hidden="true"><use href="#i-book"/></svg>' + esc(a.readingTime) + '</span>' +
      '<span class="enc-meta-chip"><svg aria-hidden="true"><use href="#i-temple"/></svg>' + esc(era ? era.title : '') + '</span>' +
      (a.tags || []).map(function (t) { return '<span class="enc-meta-tag">' + esc(t) + '</span>'; }).join('');
    setHTML('enc-meta', meta);
    setHTML('enc-body', a.body.map(function (b) {
      if (b.t === 'h') return '<h4>' + b.x + '</h4>';
      if (b.t === 'note') return '<p class="enc-note">' + b.x + '</p>';
      return '<p>' + b.x + '</p>';
    }).join(''));
    show($('enc-facts-block'), a.facts && a.facts.length);
    setHTML('enc-facts', (a.facts || []).map(function (f) {
      return '<div class="enc-fact"><span>' + esc(f.label) + '</span><b>' + esc(f.value) + '</b></div>';
    }).join(''));
    show($('enc-quote-block'), !!a.quote);
    if (a.quote) { setText('enc-quote-text', a.quote.text); setText('enc-quote-src', a.quote.source + (a.quote.author ? ' · ' + a.quote.author : '')); }
    show($('enc-timeline-block'), a.timeline && a.timeline.length);
    setHTML('enc-timeline', (a.timeline || []).map(function (t, i) {
      return '<li style="--i:' + i + '"><b>' + t.year + '</b><span>' + esc(t.text) + '</span></li>';
    }).join(''));
    show($('enc-persons-block'), a.persons && a.persons.length);
    var PORTRAITS = {
  'Владимир Святославич': 'p_vladimir.jpg',
  'Ярослав Мудрый': 'p_yaroslav.jpg',
  'Княгиня Ольга': 'p_olga.jpg',
  'Владимир Мономах': 'p_monomakh.jpg',
  'Александр Невский': 'p_nevsky.jpg',
  'Иван I Калита': 'p_kalita.jpg',
  'Дмитрий Донской': 'p_donskoy.jpg',
  'Иван III': 'p_ivan3.jpg',
  'Иван IV Грозный': 'p_ivan4.jpg',
  'Борис Годунов': 'p_godunov.jpg',
  'Кузьма Минин': 'p_minin.jpg',
  'Дмитрий Пожарский': 'p_pozharsky.jpg',
  'Пётр I Великий': 'p_petr1.jpg',
  'Елизавета Петровна': 'p_elizaveta.jpg',
  'Екатерина II Великая': 'p_ekaterina2.jpg',
  'Александр II Освободитель': 'p_alex2.jpg',
  'Сергей Витте': 'p_vitte.jpg',
  'Пётр Столыпин': 'p_stolypin.jpg',
  'Николай II': 'p_nikolay2.jpg'
};
setHTML('enc-persons', (a.persons || []).map(function (p) {
  var imgFile = PORTRAITS[p.name] || '';
  var artHtml = imgFile
    ? '<img src="' + imgFile + '" alt="' + esc(p.name) + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;" onerror="if(!this.dataset.t){this.dataset.t=1;this.src=this.src.replace(\'.jpg\',\'.png\');}else{this.style.display=\'none\';}">'
    : '<svg viewBox="0 0 96 96" aria-hidden="true"><rect width="96" height="96" fill="#1e2129"/><circle cx="48" cy="38" r="16" fill="#c9a86a" opacity=".85"/><path d="M20 88c0-16 12-26 28-26s28 10 28 26z" fill="#c9a86a" opacity=".85"/></svg>';
  return '<figure class="enc-person"><div class="enc-person-art">' + artHtml + '</div>' +
    '<figcaption><b>' + esc(p.name) + '</b><span class="enc-person-years">' + esc(p.years) + '</span><span class="enc-person-role">' + esc(p.role) + '</span></figcaption></figure>';
}).join(''));

    show($('enc-gallery-block'), false); /* галерея не используется при локальных картинках */
    show($('enc-cards-block'), a.cards && a.cards.length);
    setHTML('enc-cards', (a.cards || []).map(function (n) {
      var c = CARD_BY_ID[n]; if (!c) return '';
      var cat = CATS[c.category];
      return '<button type="button" class="enc-card-link" data-card="' + n + '" style="--ccc:' + cat.color + '">' +
        '<span class="ecl-num">Карта № ' + c.id + '</span>' +
        '<span class="ecl-cat">' + esc(cat.num + '. ' + cat.title) + '</span>' +
        '<span class="ecl-q">' + esc(c.question) + '</span>' +
        '<span class="ecl-price">' + esc(cat.price) + '</span></button>';
    }).join(''));
    /* Читать дальше: другие статьи */
    var rel = ENCYCLOPEDIA.filter(function (x) { return x.id !== id; }).slice(0, 3);
    show($('enc-related-block'), rel.length);
    setHTML('enc-related', rel.map(function (r) {
      return '<button type="button" class="enc-rel" data-article="' + r.id + '">' +
        '<span class="enc-rel-art"><img src="' + esc(r.image) + '" alt="" onerror="this.style.display=\'none\'"></span>' +
        '<span class="enc-rel-body"><b>' + esc(r.title) + '</b><span>' + esc(r.period) + '</span></span></button>';
    }).join(''));
    /* Предыдущая / следующая в рамках эпохи */
    var list = renderEncList();
    var idx = list.findIndex(function (x) { return x.id === id; });
    var prev = idx > 0 ? list[idx - 1] : null;
    var next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
    $('enc-prev').disabled = !prev; $('enc-next').disabled = !next;
    setText('enc-prev-title', prev ? prev.title : '—');
    setText('enc-next-title', next ? next.title : '—');
    $('enc-prev').dataset.id = prev ? prev.id : '';
    $('enc-next').dataset.id = next ? next.id : '';
    var saved = !!ENC.saved[id];
    $('enc-bookmark').setAttribute('aria-pressed', saved ? 'true' : 'false');
    $('enc-bookmark').classList.toggle('bookmarked', saved);
    qs('span', $('enc-bookmark')).textContent = saved ? 'В закладках' : 'Закладка';
    $('enc-scroll').scrollTop = 0;
    updateEncProgress();
    if (!silent) SFX.paper();
  }
  function openArticle(id, scroll) {
    var a = ENC_BY_ID[id]; if (!a) return;
    if (a.era !== ENC.era) ENC.era = a.era;
    if (!encFiltered().some(function (x) { return x.id === id; })) { ENC.tag = 'all'; ENC.q = ''; $('enc-search').value = ''; ENC.onlySaved = false; $('enc-only-saved').checked = false; }
    renderEncList();
    renderArticle(id);
    if (scroll) $('encyclopedia').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }
  function updateEncProgress() {
    var sc = $('enc-scroll');
    var max = sc.scrollHeight - sc.clientHeight;
    var p = max > 4 ? clamp(sc.scrollTop / max, 0, 1) : 0;
    $('enc-progress-bar').style.width = (p * 100).toFixed(1) + '%';
  }
  $('enc-scroll').addEventListener('scroll', updateEncProgress);
  $('enc-era-tabs').addEventListener('click', function (e) {
    var b = e.target.closest('.enc-era-tab'); if (!b) return;
    ENC.era = b.dataset.era; SFX.init(); SFX.tick();
    var list = renderEncList();
    if (list.length) renderArticle(list[0].id);
    else { show($('enc-article'), false); show($('enc-empty'), true); ENC.id = null; }
  });
  $('enc-chips').addEventListener('click', function (e) {
    var b = e.target.closest('.enc-chip'); if (!b) return;
    ENC.tag = b.dataset.tag;
    qsa('.enc-chip', $('enc-chips')).forEach(function (x) { x.classList.toggle('on', x === b); });
    SFX.init(); SFX.tick();
    var list = renderEncList();
    if (list.length && !list.some(function (x) { return x.id === ENC.id; })) renderArticle(list[0].id, true);
    else if (!list.length) { show($('enc-article'), false); show($('enc-empty'), true); ENC.id = null; }
  });
  $('enc-search').addEventListener('input', debounce(function (e) {
    ENC.q = e.target.value;
    show($('enc-search-clear'), !!ENC.q);
    var list = renderEncList();
    if (list.length && !list.some(function (x) { return x.id === ENC.id; })) renderArticle(list[0].id, true);
    else if (!list.length) { show($('enc-article'), false); show($('enc-empty'), true); ENC.id = null; }
  }, 180));
  $('enc-search-clear').addEventListener('click', function () {
    ENC.q = ''; $('enc-search').value = ''; show(this, false);
    var list = renderEncList();
    if (list.length) renderArticle(list[0].id, true);
  });
  $('enc-sort').addEventListener('change', function (e) { ENC.sort = e.target.value; renderEncList(); });
  $('enc-only-saved').addEventListener('change', function (e) {
    ENC.onlySaved = e.target.checked;
    var list = renderEncList();
    if (list.length) renderArticle(list[0].id, true);
    else { show($('enc-article'), false); show($('enc-empty'), true); ENC.id = null; }
  });
  $('enc-article-list').addEventListener('click', function (e) {
    var b = e.target.closest('.enc-item'); if (!b) return;
    renderArticle(b.dataset.id);
  });
  $('enc-open-first').addEventListener('click', function () {
    var list = renderEncList();
    if (list.length) renderArticle(list[0].id);
  });
  $('enc-prev').addEventListener('click', function () { if (this.dataset.id) renderArticle(this.dataset.id); });
  $('enc-next').addEventListener('click', function () { if (this.dataset.id) renderArticle(this.dataset.id); });
  $('enc-related').addEventListener('click', function (e) {
    var b = e.target.closest('[data-article]'); if (!b) return;
    openArticle(b.dataset.article, true);
  });
  $('enc-cards').addEventListener('click', function (e) {
    var b = e.target.closest('[data-card]'); if (!b) return;
    var n = +b.dataset.card;
    $('catalog').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    setTimeout(function () {
      var el = qs('.cat-card[data-n="' + n + '"]', $('cat-grid'));
      if (el) { el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); el.classList.add('flash-focus'); setTimeout(function () { el.classList.remove('flash-focus'); }, 1700); }
    }, 400);
  });
  $('enc-font-minus').addEventListener('click', function () { setEncFont(ENC.font - 1); });
  $('enc-font-plus').addEventListener('click', function () { setEncFont(ENC.font + 1); });
  function setEncFont(step) {
    ENC.font = clamp(step, -2, 4);
    var scale = 1 + ENC.font * 0.08;
    $('enc-body').style.fontSize = scale.toFixed(2) + 'rem';
    setText('enc-font-value', Math.round(scale * 100) + '%');
    SFX.init(); SFX.tick();
  }
  $('enc-bookmark').addEventListener('click', function () {
    if (!ENC.id) return;
    if (ENC.saved[ENC.id]) delete ENC.saved[ENC.id]; else ENC.saved[ENC.id] = 1;
    store('rus-enc-saved', ENC.saved);
    var saved = !!ENC.saved[ENC.id];
    this.setAttribute('aria-pressed', saved ? 'true' : 'false');
    this.classList.toggle('bookmarked', saved);
    qs('span', this).textContent = saved ? 'В закладках' : 'Закладка';
    SFX.init(); SFX.pick();
    toast(saved ? 'Статья добавлена в закладки.' : 'Статья убрана из закладок.');
    renderEncList();
  });
  $('enc-copy').addEventListener('click', function () {
    if (!ENC.id) return;
    var url = location.origin + location.pathname + '#enc-' + ENC.id;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('Ссылка на статью скопирована.'); }, function () { toast(url); });
    else toast(url);
    SFX.init(); SFX.tick();
  });
  $('enc-print').addEventListener('click', function () { if (ENC.id) printArticle(ENC.id); });
  qsa('.epoch-open').forEach(function (b) {
    b.addEventListener('click', function () {
      var eraMap = { rus: 'rus', moscow: 'moscow', smuta: 'tsardom', empire: 'empire19' };
      var key = eraMap[b.dataset.era] || 'rus';
      if (ENC_BY_ID && ENCYCLOPEDIA.some(function (a) { return a.era === key; })) ENC.era = key;
      var list = renderEncList();
      if (list.length) renderArticle(list[0].id, true);
      $('encyclopedia').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      SFX.init(); SFX.paper();
    });
  });

  /* Витрина издания */
  var SHOWCASE = [
    { article: 'drevnyaya-rus', img: 'ep1.jpg', kicker: '862', title: 'Призвание варягов', text: 'Летописный миф основания и археология Великого водного пути.' },
    { article: 'drevnyaya-rus', img: 'ep1.jpg', kicker: '988', title: 'Крещение Руси', text: 'Выбор веры как выбор цивилизации и союз с Византией.' },
    { article: 'udel-i-moskva', img: 'ep2.jpg', kicker: '1242', title: 'Александр Невский', text: 'Как удержали северо-запад и что значила формула «Не в силе Бог».' },
    { article: 'udel-i-moskva', img: 'ep2.jpg', kicker: '1380', title: 'Куликовская битва', text: 'Победа, которая не отменила дань, но изменила самосознание.' },
    { article: 'tsarstvo-i-smuta', img: 'ep3.jpg', kicker: '1547', title: 'Царский титул', text: 'Византийское наследство и спор Ивана IV с Курбским.' },
    { article: 'tsarstvo-i-smuta', img: 'ep3.jpg', kicker: '1612', title: 'Когда общество спасло государство', text: 'Ополчение Минина и Пожарского в эпоху Смуты.' },
    { article: 'petr-i-ekaterina', img: 'ep4.jpg', kicker: '1721', title: 'Рождение империи', text: 'Флот, Сенат, Табель о рангах — и цена петровского рывка.' },
    { article: 'petr-i-ekaterina', img: 'ep4.jpg', kicker: '1764', title: 'Эрмитаж и «Наказ»', text: 'Просвещённый абсолютизм и крепостное право в одном правлении.' },
    { article: 'imperiya-xix-xx', img: 'ep5.jpg', kicker: '1861', title: 'Свобода', text: '22 миллиона человек, община и выкупные платежи до 1907 года.' },
    { article: 'imperiya-xix-xx', img: 'ep5.jpg', kicker: '1917', title: 'Февраль', text: 'Почему шестьдесят лет реформ не спасли монархию за три дня.' }
  ];
  function buildShowcase() {
    setHTML('enc-showcase-grid', SHOWCASE.map(function (s, i) {
      return '<button type="button" class="enc-tile" data-article="' + s.article + '" data-i="' + i + '" aria-label="' + esc(s.kicker + ' — ' + s.title + '. Открыть статью энциклопедии') + '">' +
        '<span class="enc-tile-art" data-tile="' + i + '"></span>' +
        '<span class="enc-tile-body">' +
        '<span class="enc-tile-kicker">' + esc(s.kicker) + '</span>' +
        '<b>' + esc(s.title) + '</b>' +
        '<span>' + esc(s.text) + '</span>' +
        '<span class="enc-tile-credit">Карточка эпохи из энциклопедии</span>' +
        '<span class="enc-tile-more">Читать статью<svg aria-hidden="true"><use href="#i-chevron"/></svg></span>' +
        '</span></button>';
    }).join(''));
    SHOWCASE.forEach(function (s, i) {
      var host = qs('.enc-tile-art[data-tile="' + i + '"]', $('enc-showcase-grid'));
      mountImage(host, s.img, s.title, { year: s.kicker, title: s.title });
    });
  }
  $('enc-showcase-grid').addEventListener('click', function (e) {
    var t = e.target.closest('.enc-tile'); if (!t) return;
    SFX.init(); SFX.paper();
    openArticle(t.dataset.article, true);
    toast('Открыта статья: ' + ENC_BY_ID[t.dataset.article].title);
  });
  /* Клик по большой иллюстрации — открыть крупнее */
  $('enc-art').addEventListener('click', function () {
    if (!ENC.id) return;
    var a = ENC_BY_ID[ENC.id];
    mountImage($('art-stage'), a.image, a.title, { year: a.period, title: a.title });
    setText('art-title', a.title);
    setText('art-caption', a.imageCaption);
    show($('art-prev'), false); show($('art-next'), false);
    openModal('art-modal');
  });

  /* ==========================================================================
     16. ХРОНОЛОГИЧЕСКАЯ ЛЕНТА
     ========================================================================== */
  var eraIdx = 0, eraToken = 0, ERA_BOUNDS = [862, 1240, 1598, 1801, 1917], ERA_SPAN = 1055;
  function buildChronicle() {
    setHTML('era-tabs', TIMELINE.map(function (e, i) {
      return '<button type="button" class="era-tab ' + e.cls + '" role="tab" data-i="' + i + '" aria-selected="' + (i === 0) + '">' +
        '<span class="et-num">' + e.num + '</span><span class="et-body"><b>' + esc(e.short) + '</b><span>' + esc(e.years) + '</span></span></button>';
    }).join(''));
    var track = $('ruler-track');
    TIMELINE.forEach(function (e, i) {
      var seg = document.createElement('button');
      seg.type = 'button'; seg.className = 'ruler-seg ' + e.cls; seg.dataset.i = i;
      seg.style.left = ((e.from - 862) / ERA_SPAN * 100) + '%';
      seg.style.width = ((e.to - e.from) / ERA_SPAN * 100 - 0.35) + '%';
      seg.setAttribute('aria-label', 'Эпоха ' + e.num + ': ' + e.title + ' (' + e.years + ')');
      seg.innerHTML = '<span>' + e.num + '</span>';
      track.appendChild(seg);
    });
    setHTML('ruler-ticks', ERA_BOUNDS.map(function (y) {
      return '<span style="left:' + ((y - 862) / ERA_SPAN * 100) + '%">' + y + '</span>';
    }).join(''));
    $('era-tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.era-tab'); if (!b) return;
      SFX.init(); SFX.tick(); selectEra(+b.dataset.i, true);
    });
    track.addEventListener('click', function (e) {
      var b = e.target.closest('.ruler-seg'); if (!b) return;
      SFX.init(); SFX.tick(); selectEra(+b.dataset.i, true);
    });
    $('era-tabs').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); selectEra((eraIdx + 1) % TIMELINE.length, true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); selectEra((eraIdx + TIMELINE.length - 1) % TIMELINE.length, true); }
    });
    $('era-prev').addEventListener('click', function () { SFX.init(); SFX.tick(); selectEra((eraIdx + TIMELINE.length - 1) % TIMELINE.length, true); });
    $('era-next').addEventListener('click', function () { SFX.init(); SFX.tick(); selectEra((eraIdx + 1) % TIMELINE.length, true); });
    selectEra(0, false);
  }
  function renderEra(e) {
    setText('era-num', e.num);
    $('era-detail').className = 'era-detail ' + e.cls;
    setText('era-title', e.title); setText('era-years', e.years); setText('era-step', 'Эпоха ' + e.num + ' из ' + TIMELINE.length);
    setHTML('era-processes', e.processes.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join(''));
    setHTML('era-rulers', e.rulers.map(function (r) { return '<div class="ruler-chip"><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></div>'; }).join(''));
    setHTML('era-milestones', e.milestones.map(function (m, i) {
      return '<li style="--i:' + i + '"><b>' + m[0] + '</b><span>' + esc(m[1]) + '</span></li>';
    }).join(''));
  }
  function selectEra(i, animate) {
    if (i === eraIdx && animate) return;
    eraIdx = i; var e = TIMELINE[i];
    qsa('.era-tab', $('era-tabs')).forEach(function (b, bi) { b.classList.toggle('on', bi === i); b.setAttribute('aria-selected', bi === i ? 'true' : 'false'); });
    qsa('.ruler-seg', $('ruler-track')).forEach(function (b, bi) { b.classList.toggle('on', bi === i); });
    $('ruler-marker').style.left = (((e.from + e.to) / 2 - 862) / ERA_SPAN * 100) + '%';
    var token = ++eraToken, d = $('era-detail');
    if (animate && !reduced) {
      d.classList.add('switching');
      setTimeout(function () { if (token !== eraToken) return; renderEra(e); void d.offsetWidth; d.classList.remove('switching'); }, 240);
    } else { renderEra(e); d.classList.remove('switching'); }
  }

  /* ==========================================================================
     17. КАТАЛОГ 32 КАРТ
     ========================================================================== */
  var CAT = { cat: 'all', q: '', showAnswers: true };
  function buildCatChips() {
    var out = '<button type="button" class="cat-chip on" data-cat="all">Все<b>32</b></button>';
    CATEGORY_ORDER.forEach(function (k) {
      var c = CATS[k];
      out += '<button type="button" class="cat-chip" data-cat="' + k + '">' + esc(c.num + '. ' + c.title) + '<b>' + esc(c.price) + '</b></button>';
    });
    setHTML('cat-chips', out);
  }
  function renderCatalog() {
    var q = CAT.q.trim().toLowerCase();
    var list = CARDS.filter(function (c) {
      if (CAT.cat !== 'all' && c.category !== CAT.cat) return false;
      if (!q) return true;
      var hay = [c.question, c.answer, c.explanation, c.era, CATS[c.category].title, '№' + c.id].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    setHTML('cat-grid', list.map(function (c) {
      var cat = CATS[c.category];
      var masked = !CAT.showAnswers;
      var critHtml = '';
      if (c.points >= 2) {
        var steps = c.points === 2
          ? ['Суть понятия: ' + c.answer, 'Историческая роль: ' + c.explanation]
          : ['Краткий ответ: ' + c.answer, 'Развёрнутый ответ: ' + c.explanation, 'Исторический контекст: ' + c.era];
        critHtml = '<span class="cc-a-label">' + (c.points === 2 ? 'Тезисы оценивания (2)' : 'Тезисы оценивания (3)') + '</span>' +
          '<ol class="cc-crit">' + steps.map(function (t, i) { return '<li><b>' + (i + 1) + '</b><span>' + esc(t) + '</span></li>'; }).join('') + '</ol>';
      } else {
        critHtml = '<span class="cc-a-label">Ответ</span><p class="cc-a">' + esc(c.answer) + '</p>';
      }
      return '<article class="cat-card' + (masked ? ' masked' : '') + '" data-n="' + c.id + '" style="--ccc:' + cat.color + '">' +
        '<div class="cc-ribbon"><span class="cc-num">Карта № ' + c.id + '</span>' +
        '<span class="cc-right"><span class="cc-val">' + esc(cat.price) + '</span><span class="cc-cat">' + esc(cat.num + '. ' + cat.title) + '</span></span></div>' +
        '<p class="cc-q">' + esc(c.question) + '</p>' +
        '<span class="cc-era"><svg aria-hidden="true"><use href="#i-hourglass"/></svg>' + esc(c.era) + '</span>' +
        '<div class="cc-answer">' + critHtml + '<p class="cc-e">' + esc(c.explanation) + '</p>' +
        '<button type="button" class="cc-cover" aria-label="Открыть ответ карты № ' + c.id + '"><svg aria-hidden="true"><use href="#i-lock"/></svg>Ответ скрыт<br>нажмите, чтобы открыть</button>' +
        '</div></article>';
    }).join(''));
    setHTML('cat-count', 'Показано: <b>' + list.length + '</b> из 32');
    show($('cat-empty'), list.length === 0);
    show($('cat-grid'), list.length > 0);
  }
  $('cat-search').addEventListener('input', debounce(function (e) { CAT.q = e.target.value; renderCatalog(); }, 160));
  $('cat-chips').addEventListener('click', function (e) {
    var b = e.target.closest('.cat-chip'); if (!b) return;
    CAT.cat = b.dataset.cat;
    qsa('.cat-chip', this).forEach(function (x) { x.classList.toggle('on', x === b); });
    SFX.init(); SFX.tick(); renderCatalog();
  });
  $('answers-toggle').addEventListener('change', function (e) { CAT.showAnswers = e.target.checked; renderCatalog(); });
  $('cat-grid').addEventListener('click', function (e) {
    var cover = e.target.closest('.cc-cover'); if (!cover) return;
    var card = cover.closest('.cat-card');
    card.classList.remove('masked');
    SFX.init(); SFX.flip();
  });
  $('cat-reset').addEventListener('click', function () {
    CAT.cat = 'all'; CAT.q = ''; $('cat-search').value = '';
    qsa('.cat-chip', $('cat-chips')).forEach(function (x) { x.classList.toggle('on', x.dataset.cat === 'all'); });
    renderCatalog();
  });
  if ($('btn-catalog')) {
  $('btn-catalog').addEventListener('click', function () {
    $('catalog').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  });
}
if ($('btn-catalog-setup')) {
  $('btn-catalog-setup').addEventListener('click', function () {
    $('catalog').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  });
}


  /* ==========================================================================
     18. ПЕЧАТЬ
     ========================================================================== */
  function buildPrintDeck() {
    var out = '';
    CATEGORY_ORDER.forEach(function (k, si) {
      var c = CATS[k], cards = CARDS_BY_CATEGORY[k];
      out += '<div class="print-sheet"><div class="ps-head"><b>Колода ' + c.num + '. ' + esc(c.title) + ' • ' + esc(c.price) + '</b>' +
        '<span>Русь — Империя • лист ' + (si + 1) + ' из 4 • резать по контуру</span></div><div class="ps-grid">';
      cards.forEach(function (card) {
        var body = card.points >= 2
          ? '<ul class="pc-crit">' + (card.points === 2
              ? ['Суть: ' + card.answer, 'Роль: ' + card.explanation]
              : ['Кратко: ' + card.answer, 'Полно: ' + card.explanation, 'Контекст: ' + card.era]
            ).map(function (t, i) { return '<li><b>' + (i + 1) + '.</b><span>' + esc(t) + '</span></li>'; }).join('') + '</ul>'
          : '<p class="pc-a">' + esc(card.answer) + '</p>';
        out += '<div class="pc"><div class="pc-meta"><span>№ ' + card.id + ' • ' + esc(card.era) + '</span><span>' + esc(c.num + '. ' + c.title) + '</span></div>' +
          '<p class="pc-q">' + esc(card.question) + '</p><div class="pc-body">' + body + '<p class="pc-n">' + esc(card.explanation) + '</p></div></div>';
      });
      out += '</div></div>';
    });
    setHTML('print-deck', out);
  }
  function printArticle(id) {
    var a = ENC_BY_ID[id]; if (!a) return;
    var era = ENC_ERAS.filter(function (e) { return e.key === a.era; })[0];
    var out = '<div class="pr-art-head"><span class="pr-kicker">' + esc(a.kicker) + '</span><h1>' + esc(a.title) + '</h1>' +
      '<p class="pr-lead">' + esc(a.lead) + '</p>' +
      '<div class="pr-art-meta"><span>' + esc(a.period) + '</span><span>' + esc(a.readingTime) + '</span><span>' + esc(era ? era.title : '') + '</span></div></div>' +
      '<div class="pr-art-body">' + a.body.map(function (b) {
        if (b.t === 'h') return '<h4>' + b.x + '</h4>';
        if (b.t === 'note') return '<p class="pr-note">' + b.x + '</p>';
        return '<p>' + b.x + '</p>';
      }).join('') + '</div>';
    if (a.quote) out += '<blockquote class="pr-quote"><p>«' + esc(a.quote.text) + '»</p><cite>' + esc(a.quote.source) + (a.quote.author ? ' — ' + esc(a.quote.author) : '') + '</cite></blockquote>';
    if (a.facts && a.facts.length) {
      out += '<h2>Ключевые факты</h2><table class="pr-table"><tr><th>Показатель</th><th>Значение</th></tr>' +
        a.facts.map(function (f) { return '<tr><td>' + esc(f.label) + '</td><td>' + esc(f.value) + '</td></tr>'; }).join('') + '</table>';
    }
    if (a.timeline && a.timeline.length) {
      out += '<h2>Ход событий</h2><ol class="pr-timeline">' + a.timeline.map(function (t) { return '<li><b>' + t.year + '</b><span>' + esc(t.text) + '</span></li>'; }).join('') + '</ol>';
    }
    out += '<p class="pr-foot">Русь — Империя • Историческая энциклопедия • материал подготовлен к карточной дуэли</p>';
    setHTML('print-article', out);
    doPrint('print-article');
  }
  function doPrint(mode) {
    document.body.classList.remove('print-rules', 'print-deck', 'print-article');
    document.body.classList.add(mode);
    setTimeout(function () { window.print(); }, 60);
  }
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('print-rules', 'print-deck', 'print-article');
  });
  $('btn-print-rules').addEventListener('click', function () { doPrint('print-rules'); });
  $('btn-print-deck').addEventListener('click', function () { doPrint('print-deck'); });

  /* ==========================================================================
     19. СОБЫТИЯ СТОЛА И КЛАВИАТУРА
     ========================================================================== */
  $('btn-start').addEventListener('click', function () { SFX.init(); SFX.draw(); startGame(); });
  $('btn-resume').addEventListener('click', function () { resumeGame(); toast('Вы вернулись к текущей партии.'); });
  $('btn-settings').addEventListener('click', function () { closeAuction(); showSetup(); });
  $('decks').addEventListener('click', function (e) {
    var b = e.target.closest('.deck'); if (!b || b.disabled) return;
    var cat = b.dataset.cat;
    if (cat === 'causes' && state.players.length >= 2 && state.phase === 'idle' && !coupRequired()) { openAuction(cat, null); return; }
    draw(cat, {});
  });
  $('btn-fate').addEventListener('click', fateDraw);
  $('btn-fate-live').addEventListener('click', fateDraw);
  $('ph-btn').addEventListener('click', function () { showSetup(); });

  document.addEventListener('keydown', function (e) {
    var order = ['art-modal', 'gramota-modal', 'stats-modal', 'victory-modal'];
    var dialogs = { 'art-modal': 'art-dialog', 'gramota-modal': 'gr-dialog', 'stats-modal': 'stats-dialog', 'victory-modal': 'vm-dialog' };
    for (var i = 0; i < order.length; i++) {
      var id = order[i];
      if (!$(id).classList.contains('hidden')) {
        if (e.key === 'Escape') { e.preventDefault(); closeModal(id); }
        else if (e.key === 'Tab') trap($(dialogs[id]), e);
        return;
      }
    }
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (state.screen !== 'game') return;
    if ((e.key === ' ' || e.key === 'Enter') && state.phase === 'question' && tag !== 'button') { e.preventDefault(); flip(); }
    else if (e.code === 'KeyH' && state.phase === 'question') takeHint();
    else if (e.code === 'KeyV' && state.phase === 'question') useVeto();
    else if (e.code === 'KeyF' && state.phase === 'idle') fateDraw();
    else if (e.code === 'KeyB' && state.phase === 'question' && !state.bluff) openBluffChooser();
    else if (state.phase === 'answer' && /^[0-3]$/.test(e.key)) { var lv = +e.key; if (lv <= maxOf()) grade(lv); }
  });

  var onResize = debounce(function () {
    seedDust();
    if (cf.active) cfResize();
    updateEncProgress();
  }, 150);
  window.addEventListener('resize', onResize);

  /* ==========================================================================
     20. ИНИЦИАЛИЗАЦИЯ
     ========================================================================== */
  function init() {
    setMode('online');
    renderNames(); updateModeHint();
    buildDecks(); buildLivePicker();
    buildRules(); buildChronicle(); buildPrintDeck();
    buildEncTabs(); buildEncChips(); buildShowcase(); buildCatChips();
    renderLog(); renderCatalog();
    state.pools = {};
    CATEGORY_ORDER.forEach(function (k) { state.pools[k] = CARDS_BY_CATEGORY[k].slice(); });
    applyMode(); updateDecks(); resetTimerDisplay(); buildRubric();
    setEncFont(0);
    renderEncList();
    var first = ENCYCLOPEDIA[0];
    if (first) renderArticle(first.id, true);
    /* deep-link #enc-<id> */
    var hash = (location.hash || '').replace('#', '');
    if (hash.indexOf('enc-') === 0 && ENC_BY_ID[hash.slice(4)]) {
      openArticle(hash.slice(4), false);
      setTimeout(function () { $('encyclopedia').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }); }, 200);
    }
    updateRulesLabel();
  }
  init();

})();