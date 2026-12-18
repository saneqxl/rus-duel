/* ============================================================================
   app.js — «Русь — Империя: карточная дуэль» (862–1917)
   ----------------------------------------------------------------------------
   Оживляет index.html, используя данные из data.js.

   ВАЖНО: система баллов строго целочисленная.
     • Никаких дробных наград: все начисления — целые числа.
     • «Вызов судьбы» тянет карту из случайной непустой стопки; +1 балл
       начисляется только за полный ответ на сложной карте стопки III или IV.
     • «Подсказка эпохи» снижает награду на 1 балл, но не ниже 1 балла
       (3-балльная → 2, 2-балльная → 1, 1-балльная → 1) и сжигает серию:
       бонус за серию на этом ходу не начисляется, счётчик серии обнуляется.
   Тексты правил и памятки, приходящие из data.js, приводятся к целочисленным
   формулировкам на лету (см. раздел 01 «Целочисленные правила»).

   Разделы:
     00 Утилиты                      11 Тактика: подсказка, вето, блеф
     01 Целочисленные правила        12 Оценивание, перехват, переворот
     02 Звуковой движок              13 Финал: грамоты, чины, указы, ошибки
     03 Фон: пылинки, тон, аура      14 Модальные окна и статистика
     04 Шапка, меню, часы, факты     15 Кодекс дуэли (3D)
     05 Wake Lock                    16 Энциклопедия эпох
     06 Состояние и игроки           17 Хронологическая лента
     07 Настройка партии             18 Каталог 32 карт
     08 Табло, ход, таймер           19 Битва эпох (мини-игра)
     09 Колоды и номера №1–32        20 QR-коды и печать (колода, памятка, вкладыш, коробка)
     10 Карта, рубрика, летопись     21 События, клавиши, инициализация
   ========================================================================== */

(function () {
  'use strict';

  /* ==========================================================================
     00. УТИЛИТЫ
     ========================================================================== */

  const D = window.RUS_DATA;
  if (!D) {
    console.error('[Русь — Империя] data.js не загружен — игра не может стартовать.');
    return;
  }

  const BALANCE_RAW = D.BALANCE;
  const DEFAULTS = D.DEFAULTS;
  const CATEGORY_ORDER = D.CATEGORY_ORDER;
  const CATEGORIES = D.CATEGORIES;
  const GRADE_LABELS = D.GRADE_LABELS;
  const CARDS = D.CARDS;
  const CARD_BY_ID = D.CARD_BY_ID;
  const CARDS_BY_CATEGORY = D.CARDS_BY_CATEGORY;
  const ENCYCLOPEDIA = D.ENCYCLOPEDIA;
  const TIMELINE = D.TIMELINE;
  const ERA_BATTLE_EVENTS = D.ERA_BATTLE_EVENTS;
  const SECRET_CHARTERS = D.SECRET_CHARTERS;
  const TSAR_DECREES = D.TSAR_DECREES;
  const DECREE_TYPES = D.DECREE_TYPES;
  const RANKS = D.RANKS;
  const FACTS = D.FACTS;
  const BOX_TEMPLATE = D.BOX_TEMPLATE;

  const $ = function (id) { return document.getElementById(id); };
  const qs = function (sel, root) { return (root || document).querySelector(sel); };
  const qsa = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* Страховка: любые дробные «0,5 / 0.5» в данных приводятся к целому 1. */
  function stripFractions(text) {
    return String(text == null ? '' : text)
      .replace(/\b0\s*[.,]\s*5\b/g, '1')
      .replace(/\+0\s*[.,]\s*5/g, '+1');
  }

  function clean(value) {
    return stripFractions(String(value == null ? '' : value))
      .replace(/立刻/g, 'сразу')
      .replace(/然后/g, 'затем')
      .replace(/[\u4e00-\u9fff\u3040-\u30ff]+/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function cleanHTML(value) {
    return stripFractions(String(value == null ? '' : value))
      .replace(/立刻/g, 'сразу')
      .replace(/然后/g, 'затем')
      .replace(/[\u4e00-\u9fff\u3040-\u30ff]+/g, '');
  }

  function fmtNum(v) { return String(Math.round(v)); }

  function pointsWord(v) {
    const n = Math.abs(Math.round(v));
    const a = n % 100, b = n % 10;
    if (a > 10 && a < 20) return 'баллов';
    if (b > 1 && b < 5) return 'балла';
    if (b === 1) return 'балл';
    return 'баллов';
  }

  function fmtPts(v) { return fmtNum(v) + ' ' + pointsWord(v); }

  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function show(el, on) { if (el) el.hidden = !on; }
  function setText(id, value) { const el = $(id); if (el) el.textContent = value; }
  function setHTML(id, value) { const el = $(id); if (el) el.innerHTML = value; }
  function setUse(id, href) { const el = $(id); if (el) el.setAttribute('href', href); }

  function debounce(fn, ms) {
    let timer = null;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  function store(key, value) {
    try {
      if (arguments.length > 1) {
        localStorage.setItem(key, JSON.stringify(value));
        return value;
      }
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE_POINTER = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  let toastTimer = null;
  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = stripFractions(message);
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 3400);
  }

  /* ==========================================================================
     01. ЦЕЛОЧИСЛЕННЫЕ ПРАВИЛА
     -------------------------------------------------------------------------
     Единый источник игровой математики. Значения из data.js, содержащие
     дробные награды, здесь переопределяются целыми числами.
     ========================================================================== */

  const BALANCE = {
    VETO_CD: BALANCE_RAW.VETO_CD || 4,
    HINT_PENALTY: 1,          // подсказка снимает 1 балл
    HINT_MIN: 1,              // но награда не опускается ниже 1 балла
    FATE_BONUS: 1,            // «Вызов судьбы»: +1 за полный ответ на III–IV
    FATE_CATEGORIES: ['terms', 'causes'],
    COMBO_LEN: BALANCE_RAW.COMBO_LEN || 3,
    COMBO_BONUS: 1,
    CHARTER_BONUS: BALANCE_RAW.CHARTER_BONUS || 3,
    BLUFF_PENALTY: 1,
    COUP_GAP: BALANCE_RAW.COUP_GAP || 4,
    TIMER_RING: BALANCE_RAW.TIMER_RING || 163.36,
    DANGER_SEC: BALANCE_RAW.DANGER_SEC || 5
  };

  /* Своды правил с целочисленными формулировками. */
  const RULES_CARDS = D.RULES_CARDS.map(function (rule) {
    return { num: rule.num, icon: rule.icon, title: rule.title, text: rule.text };
  });

  RULES_CARDS[1].text =
    'Цена вопроса зависит от стопки: <b>I. Даты</b> и <b>II. Исторические деятели</b> — <b>1 балл</b> за точный факт; ' +
    '<b>III. Термины</b> — <b>до 2 баллов</b> (1 балл за сам термин, ещё 1 за пояснение); ' +
    '<b>IV. Причины и последствия</b> — <b>до 3 баллов</b> (краткий ответ — 1, полный — 2, ответ с историческим контекстом — 3). ' +
    'За <b>три полных ответа подряд</b> начисляется <b>+1 бонусный балл</b> — «Полководческая серия». ' +
    '<b>Вызов судьбы</b> тянет карту из случайной непустой стопки и даёт <b>+1 балл</b>, если полный ответ дан на сложной карте стопки III или IV. ' +
    'Все баллы в игре — <b>целые числа</b>.';

  RULES_CARDS[2].text =
    '<b>Подсказка эпохи</b> открывает век или период вопроса и снижает награду на <b>1 балл</b>, но <b>не ниже 1 балла</b>: ' +
    'за 3-балльную карту даётся 2, за 2-балльную — 1, за 1-балльную — 1. Подсказка <b>сжигает серию</b>: ' +
    'бонус за серию на этом ходу не начисляется, счётчик серии обнуляется. ' +
    '<b>Думское право вето</b> сбрасывает сложную карту без штрафа и без потери хода, после чего жетон уходит на перезарядку ' +
    '<b>ровно на 4 собственных хода</b> — статус виден на табло. Если игрок набрал <b>0 баллов</b> или не уложился в таймер, ' +
    'соперник вправе объявить <b>Перехват хода</b> и забрать баллы за эту же карту себе.';

  /* Тексты интерфейса. */
  const TEXT = {
    modeNote: D.TEXT.modeNote,
    modeChip: D.TEXT.modeChip,
    flipLabel: D.TEXT.flipLabel,
    pickTitle: D.TEXT.pickTitle,
    placeholder: D.TEXT.placeholder,
    numbersNote: Object.assign({}, D.TEXT.numbersNote, {
      fate: 'Жребий указал стопку. Тяните бумажную карту оттуда и нажмите её номер — за полный ответ на карте стопки III или IV начисляется +1 балл.'
    }),
    gradeNote: Object.assign({}, D.TEXT.gradeNote, {
      hint: 'Подсказка взята: награда снижена на 1 балл, но не ниже 1 балла. Серия на этом ходу сгорает.',
      hintSingle: 'Подсказка взята: за точный факт остаётся 1 балл. Серия на этом ходу сгорает.',
      fateHard: 'Вызов судьбы: полный ответ на этой карте принесёт +1 балл за отвагу.'
    })
  };

  /* Памятка для печати — целочисленная редакция. */
  const PRINT_MEMO = {
    title: D.PRINT_MEMO.title,
    sub: D.PRINT_MEMO.sub,
    sections: D.PRINT_MEMO.sections.map(function (section) {
      if (section.h === 'Тактика и интриги') {
        return {
          h: section.h,
          list: [
            'Подсказка эпохи открывает век вопроса и снижает награду на 1 балл, но не ниже 1 балла: 3-балльная карта даёт 2, 2-балльная — 1, 1-балльная — 1. Подсказка сжигает серию: бонус за серию на этом ходу не начисляется, счётчик серии обнуляется.',
            'Думское право вето сбрасывает карту без штрафа и без потери хода; перезарядка — ровно 4 собственных хода.',
            'Перехват хода: если игрок набрал 0 баллов или не уложился в таймер, соперник может ответить на эту же карту и забрать баллы себе.',
            'Ставка «Не верю!»: полный ответ — двойные баллы отвечающему и −1 балл крикуну; любой другой исход — базовая стоимость карты уходит крикуну.',
            'Вызов судьбы: жребий тянет карту из случайной непустой стопки; за полный ответ на карте стопки III или IV — +1 балл за отвагу.',
            'Полководческая серия: три полных ответа подряд дают +1 бонусный балл.',
            'Дворцовый переворот: когда лидеру остаётся 4 балла или меньше, он обязан взять карту стопки IV и раскрыть её на максимум без подсказок. Успех — мгновенная победа, провал — счёт падает до уровня ближайшего соперника.',
            'Все баллы в игре — целые числа.'
          ]
        };
      }
      if (section.p) return { h: section.h, p: section.p.map(clean) };
      if (section.table) return { h: section.h, table: section.table };
      if (section.list) return { h: section.h, list: section.list.map(clean) };
      return { h: section.h };
    }),
    foot: D.PRINT_MEMO.foot
  };

  const BOX_INSERT = {
    title: D.BOX_INSERT.title,
    sub: D.BOX_INSERT.sub,
    rows: D.BOX_INSERT.rows,
    qrCap: D.BOX_INSERT.qrCap,
    rules: [
      'Карту тянет и читает соперник.',
      'Подсказка эпохи: −1 балл, минимум 1; серия сгорает.',
      'Вето: сброс карты, КД 4 хода.',
      '0 баллов — соперник может перехватить.',
      '«Не верю!»: максимум ×2, иначе карта крикуну.',
      'Судьба: +1 балл за полный ответ на III–IV.',
      '3 полных ответа подряд: +1 балл.',
      'Тайная грамота: +3 балла в финале.'
    ]
  };

  /* ==========================================================================
     02. ЗВУКОВОЙ ДВИЖОК (Web Audio API, без внешних файлов)
     ========================================================================== */

  const SFX = {
    ctx: null,
    master: null,
    on: true,

    init: function () {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const comp = this.ctx.createDynamicsCompressor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.on ? 0.85 : 0;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
      } catch (e) { /* звук недоступен — игра продолжается молча */ }
    },

    resume: function () {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },

    ready: function () {
      if (!this.ctx || !this.on) return false;
      this.resume();
      return true;
    },

    setOn: function (value) {
      this.on = value;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(value ? 0.85 : 0, this.ctx.currentTime, 0.02);
      }
      store('rus.sound', value ? '1' : '0');
    },

    tone: function (o) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const t0 = ctx.currentTime + (o.t || 0);
      const dur = o.d || 0.3;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f, t0);
      if (o.glide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.glide), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(o.v || 0.2, t0 + (o.attack || 0.012));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      let out = gain;
      if (o.filter) {
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.value = o.filter;
        gain.connect(flt);
        out = flt;
      }
      out.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.06);
    },

    noise: function (o) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const dur = o.d || 0.15;
      const t0 = ctx.currentTime + (o.t || 0);
      const len = Math.max(1, Math.floor(dur * ctx.sampleRate));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const flt = ctx.createBiquadFilter();
      flt.type = o.ftype || 'bandpass';
      flt.Q.value = o.q || 1;
      flt.frequency.setValueAtTime(o.f || 1500, t0);
      if (o.sweep) flt.frequency.exponentialRampToValueAtTime(Math.max(60, o.sweep), t0 + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(o.v || 0.2, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(flt); flt.connect(gain); gain.connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
    },

    ui: function () { if (!this.ready()) return; this.tone({ f: 1150, d: 0.05, v: 0.06 }); },
    draw: function () { if (!this.ready()) return; this.noise({ d: 0.14, v: 0.45, f: 1900, q: 0.8, sweep: 850 }); this.tone({ f: 880, glide: 300, d: 0.07, type: 'triangle', v: 0.13 }); },
    pick: function () { if (!this.ready()) return; this.noise({ d: 0.1, v: 0.3, f: 2400, q: 1.1, sweep: 1100 }); this.tone({ f: 1046.5, d: 0.07, type: 'triangle', v: 0.12 }); this.tone({ f: 1568, t: 0.06, d: 0.14, v: 0.07 }); },
    flip: function () { if (!this.ready()) return; this.noise({ d: 0.38, v: 0.26, f: 550, sweep: 2700, q: 0.7, ftype: 'lowpass' }); this.tone({ f: 270, glide: 520, d: 0.32, v: 0.06 }); },
    paper: function () { if (!this.ready()) return; this.noise({ d: 0.3, v: 0.28, f: 1500, q: 0.6, sweep: 600 }); this.tone({ f: 320, glide: 210, d: 0.2, v: 0.05, filter: 900 }); },
    hint: function () { if (!this.ready()) return; this.noise({ d: 0.12, v: 0.14, f: 2400, q: 1, sweep: 1200 }); this.tone({ f: 659.25, d: 0.22, v: 0.09 }); this.tone({ f: 880, t: 0.12, d: 0.3, v: 0.09 }); },
    good: function (level) {
      if (!this.ready()) return;
      const notes = [523.25, 659.25, 783.99];
      if (level >= 2) notes.push(1046.5);
      for (let i = 0; i < notes.length; i++) {
        this.tone({ f: notes[i], t: i * 0.045, d: level >= 2 ? 0.95 : 0.7, type: 'triangle', v: 0.15 });
        this.tone({ f: notes[i] * 2, t: i * 0.045, d: 0.4, v: 0.03 });
      }
      if (level >= 3) this.tone({ f: 1567.98, t: 0.22, d: 0.6, v: 0.055 });
    },
    partial: function () { if (!this.ready()) return; this.tone({ f: 440, d: 0.24, type: 'triangle', v: 0.13 }); this.tone({ f: 587.33, t: 0.11, d: 0.34, type: 'triangle', v: 0.11 }); },
    bad: function () { if (!this.ready()) return; this.tone({ f: 150, glide: 70, d: 0.5, v: 0.36, filter: 420 }); this.tone({ f: 98, d: 0.45, t: 0.02, v: 0.22, filter: 300 }); },
    timeout: function () { if (!this.ready()) return; this.bad(); this.tone({ f: 120, glide: 58, d: 0.5, t: 0.28, v: 0.3, filter: 350 }); },
    tick: function () { if (!this.ready()) return; this.tone({ f: 1150, d: 0.05, v: 0.06 }); },
    roulette: function () { if (!this.ready()) return; this.tone({ f: 900 + Math.random() * 260, d: 0.04, type: 'square', v: 0.045, filter: 2600 }); },
    streak: function () { if (!this.ready()) return; const s = [659.25, 783.99, 987.77, 1318.5]; for (let i = 0; i < s.length; i++) this.tone({ f: s[i], t: i * 0.09, d: 0.4, type: 'triangle', v: 0.15 }); this.tone({ f: 1975.5, t: 0.36, d: 0.7, v: 0.045 }); },
    fate: function () { if (!this.ready()) return; this.tone({ f: 392, d: 0.2, type: 'triangle', v: 0.15 }); this.tone({ f: 587.33, t: 0.13, d: 0.26, type: 'triangle', v: 0.14 }); this.tone({ f: 880, t: 0.27, d: 0.5, v: 0.1 }); this.noise({ d: 0.25, v: 0.11, f: 2600, q: 1.1, sweep: 1200, t: 0.2 }); },
    veto: function () { if (!this.ready()) return; this.noise({ d: 0.22, v: 0.32, f: 1400, q: 0.9, sweep: 500 }); this.tone({ f: 220, glide: 110, d: 0.3, v: 0.22, filter: 500 }); },
    vetoReady: function () { if (!this.ready()) return; this.tone({ f: 523.25, d: 0.18, type: 'triangle', v: 0.13 }); this.tone({ f: 783.99, t: 0.12, d: 0.26, type: 'triangle', v: 0.13 }); this.tone({ f: 1046.5, t: 0.26, d: 0.5, v: 0.08 }); },
    offer: function () { if (!this.ready()) return; this.tone({ f: 392, d: 0.18, type: 'triangle', v: 0.15 }); this.tone({ f: 523.25, t: 0.14, d: 0.26, type: 'triangle', v: 0.15 }); },
    bluff: function () { if (!this.ready()) return; this.tone({ f: 311.13, d: 0.16, type: 'sawtooth', v: 0.11, filter: 1400 }); this.tone({ f: 466.16, t: 0.13, d: 0.3, type: 'sawtooth', v: 0.1, filter: 1600 }); this.noise({ d: 0.2, v: 0.13, f: 900, q: 0.8, sweep: 2200 }); },
    bluffWin: function () { if (!this.ready()) return; const s = [523.25, 783.99, 1046.5, 1567.98]; for (let i = 0; i < s.length; i++) this.tone({ f: s[i], t: i * 0.08, d: 0.5, type: 'triangle', v: 0.14 }); },
    coup: function () { if (!this.ready()) return; this.tone({ f: 73.42, glide: 49, d: 0.9, v: 0.38, filter: 260 }); this.tone({ f: 146.83, t: 0.05, d: 0.7, type: 'triangle', v: 0.18, filter: 600 }); this.noise({ d: 0.6, v: 0.22, f: 400, q: 0.7, sweep: 2200 }); this.tone({ f: 392, t: 0.42, d: 0.5, type: 'triangle', v: 0.15 }); this.tone({ f: 587.33, t: 0.56, d: 0.7, type: 'triangle', v: 0.13 }); },
    charter: function () { if (!this.ready()) return; this.noise({ d: 0.24, v: 0.2, f: 1300, q: 0.8, sweep: 700 }); const c = [415.3, 554.37, 659.25]; for (let i = 0; i < c.length; i++) this.tone({ f: c[i], t: 0.1 + i * 0.06, d: 0.9, type: 'triangle', v: 0.12, attack: 0.03 }); },
    decree: function () { if (!this.ready()) return; this.noise({ d: 0.3, v: 0.28, f: 1200, q: 0.8, sweep: 600 }); const c = [392, 523.25, 659.25]; for (let i = 0; i < c.length; i++) this.tone({ f: c[i], t: 0.1 + i * 0.05, d: 0.8, type: 'triangle', v: 0.11, attack: 0.03 }); },
    fanfare: function () {
      if (!this.ready()) return;
      const seq = [392, 523.25, 659.25, 783.99];
      this.tone({ f: 82, glide: 48, d: 0.32, v: 0.45, filter: 220 });
      for (let i = 0; i < seq.length; i++) {
        this.tone({ f: seq[i], t: i * 0.17, d: 0.34, type: 'triangle', v: 0.2 });
        this.tone({ f: seq[i], t: i * 0.17, d: 0.3, type: 'square', v: 0.04, filter: 2200 });
      }
      const chord = [523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < chord.length; i++) this.tone({ f: chord[i], t: 0.72, d: 1.5, type: 'triangle', v: 0.13, attack: 0.03 });
      this.tone({ f: 130.81, t: 0.72, d: 1.3, v: 0.2, attack: 0.03 });
      this.tone({ f: 2093, t: 0.9, d: 0.9, v: 0.04 });
    }
  };

  SFX.on = store('rus.sound') !== '0';

  function renderSoundButton() {
    const btn = $('btn-sound');
    if (!btn) return;
    btn.classList.toggle('is-off', !SFX.on);
    btn.setAttribute('aria-pressed', SFX.on ? 'true' : 'false');
    btn.title = SFX.on ? 'Звук включён — нажмите, чтобы выключить' : 'Звук выключен — нажмите, чтобы включить';
    setText('sound-label', SFX.on ? 'Звук: ВКЛ' : 'Звук: ВЫКЛ');
    setUse('sound-icon', SFX.on ? '#i-sound-on' : '#i-sound-off');
  }

  /* ==========================================================================
     03. ФОН: ПЫЛИНКИ, ТОН ПРОКРУТКИ, ЗОЛОТАЯ АУРА КУРСОРА
     ========================================================================== */

  const dustCanvas = $('dust-canvas');
  const dustCtx = dustCanvas ? dustCanvas.getContext('2d') : null;
  let dustParticles = [];
  const dustDpr = Math.min(window.devicePixelRatio || 1, 1.5);

  function seedDust() {
    if (!dustCtx) return;
    dustCanvas.width = Math.floor(window.innerWidth * dustDpr);
    dustCanvas.height = Math.floor(window.innerHeight * dustDpr);
    dustCanvas.style.width = window.innerWidth + 'px';
    dustCanvas.style.height = window.innerHeight + 'px';
    dustCtx.setTransform(dustDpr, 0, 0, dustDpr, 0, 0);
    const count = REDUCED ? 0 : Math.min(80, Math.floor(window.innerWidth / 16));
    dustParticles = [];
    for (let i = 0; i < count; i++) {
      const spark = Math.random() < 0.14;
      dustParticles.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: spark ? 1.1 + Math.random() * 1.3 : 0.5 + Math.random() * 1.6,
        speed: 0.05 + Math.random() * 0.2,
        alpha: spark ? 0.14 + Math.random() * 0.28 : 0.07 + Math.random() * 0.24,
        phase: Math.random() * Math.PI * 2,
        warm: Math.random() < 0.75,
        spark: spark
      });
    }
  }

  function paintDust(time) {
    if (!dustCtx) return;
    dustCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (let i = 0; i < dustParticles.length; i++) {
      const p = dustParticles[i];
      p.y -= p.speed;
      p.x += Math.sin(time * 0.0003 + p.phase) * 0.14;
      if (p.y < -14) { p.y = window.innerHeight + 14; p.x = Math.random() * window.innerWidth; }
      if (p.x < -14) p.x = window.innerWidth + 14;
      if (p.x > window.innerWidth + 14) p.x = -14;
      const a = p.alpha * (0.55 + 0.45 * Math.sin(time * 0.0011 + p.phase));
      if (p.spark) {
        const len = p.r * 3.3 * (0.55 + 0.45 * Math.sin(time * 0.002 + p.phase));
        dustCtx.strokeStyle = 'rgba(232,207,154,' + Math.min(1, a * 1.6).toFixed(3) + ')';
        dustCtx.lineWidth = 0.8;
        dustCtx.beginPath();
        dustCtx.moveTo(p.x - len, p.y); dustCtx.lineTo(p.x + len, p.y);
        dustCtx.moveTo(p.x, p.y - len); dustCtx.lineTo(p.x, p.y + len);
        dustCtx.stroke();
      }
      dustCtx.beginPath();
      dustCtx.fillStyle = p.warm
        ? 'rgba(212,181,124,' + a.toFixed(3) + ')'
        : 'rgba(244,235,216,' + (a * 0.8).toFixed(3) + ')';
      dustCtx.arc(p.x, p.y, p.r, 0, 6.2832);
      dustCtx.fill();
    }
  }

  let toneRaf = 0;
  function updateScrollTone() {
    toneRaf = 0;
    const doc = document.documentElement;
    const max = Math.max(1, doc.scrollHeight - window.innerHeight);
    const progress = clamp(window.scrollY / max, 0, 1);
    const tone = clamp(Math.floor(progress * 6), 0, 5);
    for (let i = 0; i <= 5; i++) document.body.classList.toggle('tone-' + i, i === tone);
  }
  function requestToneUpdate() {
    if (toneRaf) return;
    toneRaf = requestAnimationFrame(updateScrollTone);
  }

  let aura = null, auraRaf = 0;
  let auraX = 0, auraY = 0, auraCurX = 0, auraCurY = 0;

  function initCandleAura() {
    if (!FINE_POINTER || REDUCED) return;
    aura = document.createElement('div');
    aura.id = 'candle-aura';
    aura.setAttribute('aria-hidden', 'true');
    document.body.appendChild(aura);

    window.addEventListener('pointermove', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      auraX = e.clientX; auraY = e.clientY;
      aura.classList.add('is-on');
      if (!auraRaf) auraRaf = requestAnimationFrame(auraLoop);
    }, { passive: true });

    document.addEventListener('mouseleave', function () { aura.classList.remove('is-on'); });
  }

  function auraLoop() {
    auraCurX += (auraX - auraCurX) * 0.16;
    auraCurY += (auraY - auraCurY) * 0.16;
    if (aura) aura.style.transform = 'translate3d(' + auraCurX.toFixed(1) + 'px,' + auraCurY.toFixed(1) + 'px,0)';
    if (Math.abs(auraX - auraCurX) > 0.4 || Math.abs(auraY - auraCurY) > 0.4) {
      auraRaf = requestAnimationFrame(auraLoop);
    } else {
      auraRaf = 0;
    }
  }

  /* ==========================================================================
     04. ШАПКА: МОБИЛЬНОЕ МЕНЮ, ЧАСЫ, ФАКТЫ, АКТИВНЫЙ РАЗДЕЛ
     ========================================================================== */

  function setMenu(open) {
    const nav = $('mobile-nav');
    const btn = $('btn-menu');
    if (!nav || !btn) return;
    if (open) { nav.hidden = false; nav.classList.add('is-open'); }
    else { nav.classList.remove('is-open'); nav.hidden = true; }
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Закрыть меню разделов' : 'Открыть меню разделов');
    setUse('menu-icon', open ? '#i-close' : '#i-menu');
  }

  function initMenu() {
    const btn = $('btn-menu');
    const nav = $('mobile-nav');
    if (!btn || !nav) return;

    btn.addEventListener('click', function () {
      SFX.init(); SFX.ui();
      setMenu(nav.hidden);
    });

    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) setMenu(false);
    });

    document.addEventListener('click', function (e) {
      if (nav.hidden) return;
      if (nav.contains(e.target) || btn.contains(e.target)) return;
      setMenu(false);
    });

    window.addEventListener('resize', debounce(function () {
      if (window.innerWidth > 768) setMenu(false);
    }, 160));
  }

  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function tickClock() {
    const now = new Date();
    setText('footer-time', pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ':' + pad2(now.getSeconds()));
    setText('footer-date', WEEKDAYS[now.getDay()] + ', ' + now.getDate() + ' ' + MONTHS[now.getMonth()] + ' ' + now.getFullYear() + ' г.');
  }

  let lastFactIndex = -1;
  function showRandomFact() {
    if (!FACTS || !FACTS.length) return;
    let idx = Math.floor(Math.random() * FACTS.length);
    if (FACTS.length > 1) {
      let guard = 0;
      while (idx === lastFactIndex && guard < 12) { idx = Math.floor(Math.random() * FACTS.length); guard++; }
    }
    lastFactIndex = idx;
    const fact = FACTS[idx];
    const textEl = $('fact-text');
    const srcEl = $('fact-source');
    if (textEl) {
      textEl.style.opacity = '0';
      setTimeout(function () {
        textEl.textContent = clean(fact.text);
        textEl.style.transition = 'opacity .35s ease';
        textEl.style.opacity = '1';
      }, 140);
    }
    if (srcEl) srcEl.textContent = clean(fact.source);
  }

  function initSectionSpy() {
    const links = qsa('.top-nav-link');
    if (!links.length || !('IntersectionObserver' in window)) return;
    const map = {};
    links.forEach(function (a) { map[a.getAttribute('href').slice(1)] = a; });
    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        links.forEach(function (a) { a.classList.remove('is-active'); });
        const link = map[entry.target.id];
        if (link) link.classList.add('is-active');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    Object.keys(map).forEach(function (id) {
      const section = $(id);
      if (section) observer.observe(section);
    });
  }

  function initReveals() {
    if (!('IntersectionObserver' in window) || REDUCED) return;
    const targets = qsa('.section-head, .panel, .print-step');
    targets.forEach(function (el) { el.classList.add('reveal'); });
    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    targets.forEach(function (el) { observer.observe(el); });
  }

  /* ==========================================================================
     05. SCREEN WAKE LOCK
     ========================================================================== */

  const WakeLock = {
    sentinel: null,
    supported: 'wakeLock' in navigator,
    request: async function () {
      if (!this.supported || this.sentinel) return;
      if (document.visibilityState !== 'visible') return;
      if (S.screen !== 'game' || S.phase === 'over') return;
      try {
        this.sentinel = await navigator.wakeLock.request('screen');
        this.sentinel.addEventListener('release', function () { WakeLock.sentinel = null; });
      } catch (e) { this.sentinel = null; }
    },
    release: async function () {
      if (!this.sentinel) return;
      try { await this.sentinel.release(); } catch (e) { /* уже освобождён */ }
      this.sentinel = null;
    }
  };

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { SFX.resume(); WakeLock.request(); }
  });
  window.addEventListener('pagehide', function () { WakeLock.release(); });

  /* ==========================================================================
     06. СОСТОЯНИЕ И ИГРОКИ
     ========================================================================== */

  const S = {
    screen: 'setup',
    mode: DEFAULTS.mode,
    phase: 'idle',
    players: [],
    active: 0,
    turn: 1,
    drawn: 0,
    target: DEFAULTS.target,
    timerMode: DEFAULTS.timer,
    chartersOn: DEFAULTS.charters,
    decreesOn: DEFAULTS.decrees,
    pools: {},
    current: null,
    session: 0,
    exists: false,
    solo: false,
    hintUsed: false,
    fateCard: false,
    bluff: null,
    coup: false,
    coupPending: false,
    fateCat: null,
    interceptor: null,
    offerFrom: null,
    played: {},
    mistakes: [],
    log: [],
    boon: null,
    roulette: false,
    lastConfig: null,
    winner: null,
    lastDecree: -1
  };

  const setup = {
    mode: DEFAULTS.mode,
    count: DEFAULTS.count,
    names: DEFAULTS.names.slice(),
    target: DEFAULTS.target,
    timer: DEFAULTS.timer,
    charters: DEFAULTS.charters,
    decrees: DEFAULTS.decrees
  };

  const timer = {
    left: 0, end: 0, interval: null, lastTick: 0,
    userPaused: false
  };

  let scoreRefs = [];

  function makePlayer(name) {
    return {
      name: name, score: 0, attempts: 0, correct: 0,
      fullAnswers: 0, partialAnswers: 0,
      streak: 0, maxStreak: 0,
      vetoCd: 0, vetoUses: 0, vetoFree: false,
      hintUses: 0, hintsBurned: 0,
      intercepts: 0, interceptWins: 0,
      fateUses: 0, fateBonus: 0, combos: 0,
      bluffWins: 0, bluffDefends: 0, bluffLosses: 0,
      coups: 0, coupWins: 0, modernAnswers: 0,
      critEarned: 0, critMax: 0,
      charter: null, charterDone: false, charterBonus: 0,
      catPoints: { dates: 0, persons: 0, terms: 0, causes: 0 }
    };
  }

  function isCompanion() { return S.mode === 'companion'; }
  function cardMax() { return S.current ? S.current.points : 1; }
  function actorIndex() { return S.interceptor !== null ? S.interceptor : S.active; }

  /* Целочисленная награда. Подсказка: −1 балл, но не ниже 1. */
  function awardFor(level, max, hintUsed) {
    if (level <= 0) return 0;
    if (!hintUsed) return level;
    return Math.max(BALANCE.HINT_MIN, level - BALANCE.HINT_PENALTY);
  }

  function effectiveMax() { return awardFor(cardMax(), cardMax(), S.hintUsed); }

  function fateBonusAvailable() {
    return S.fateCard && !!S.current &&
      BALANCE.FATE_CATEGORIES.indexOf(S.current.category) !== -1;
  }

  function leaderIndex() {
    let best = 0;
    S.players.forEach(function (p, i) { if (p.score > S.players[best].score) best = i; });
    return best;
  }

  function isStrictLeader(index) {
    const score = S.players[index].score;
    return S.players.every(function (p, i) { return i === index || p.score < score; });
  }

  function coupRequired() {
    if (S.screen !== 'game' || S.phase !== 'idle' || S.players.length < 2) return false;
    const gap = S.target - S.players[S.active].score;
    return gap > 0 && gap <= BALANCE.COUP_GAP && isStrictLeader(S.active) &&
      S.pools.causes && S.pools.causes.length > 0;
  }

  function remainingTotal() {
    let total = 0;
    CATEGORY_ORDER.forEach(function (k) { total += S.pools[k] ? S.pools[k].length : 0; });
    return total;
  }

  function accuracyOf(p) { return p.attempts ? Math.round(p.correct / p.attempts * 100) : 0; }
  function critRateOf(p) { return p.critMax ? Math.round(p.critEarned / p.critMax * 100) : 0; }

  function bestCategoryOf(p) {
    let key = null, value = 0;
    CATEGORY_ORDER.forEach(function (k) {
      if (p.catPoints[k] > value) { value = p.catPoints[k]; key = k; }
    });
    return key ? { key: key, points: value } : null;
  }

  function rankFor(p) {
    const acc = accuracyOf(p), crit = critRateOf(p);
    for (let i = 0; i < RANKS.length; i++) {
      const r = RANKS[i];
      if (r.needTarget && p.score < S.target) continue;
      if (acc >= r.minAcc && crit >= r.minCrit) return r;
    }
    return RANKS[RANKS.length - 1];
  }

  /* ==========================================================================
     07. НАСТРОЙКА ПАРТИИ
     ========================================================================== */

  function renderNames() {
    const grid = $('names-grid');
    if (!grid) return;
    let html = '';
    for (let i = 0; i < setup.count; i++) {
      const name = setup.names[i] || ('Игрок ' + (i + 1));
      const letter = (name.trim()[0] || 'И').toUpperCase();
      html += '<div class="name-field">' +
        '<span class="name-medal">' + esc(letter) + '</span>' +
        '<input type="text" maxlength="24" data-i="' + i + '" value="' + esc(name) + '" ' +
        'placeholder="Игрок ' + (i + 1) + '" aria-label="Имя участника ' + (i + 1) + '">' +
        '</div>';
    }
    grid.innerHTML = html;
    setText('names-label', setup.count === 1 ? 'Ваше имя' : 'Имена игроков или названия команд');
  }

  function updateSetupHint() {
    let text = setup.mode === 'companion' ? 'Компаньон для бумажных карт: ' : 'Онлайн-дуэль: ';
    if (setup.count === 1) text += 'соло-тренировка, отвечайте вслух и оценивайте себя честно.';
    else if (setup.count === 2) text += 'классическая дуэль, ход переходит после каждой карты.';
    else text += 'круговой ход на ' + setup.count + ' ' + plural(setup.count, 'участника', 'участников', 'участников') + '.';

    if (setup.timer === 0) text += ' Таймер отключён.';
    else if (setup.timer === 15) text += ' Блиц — 15 секунд на ответ.';
    else if (setup.timer === 30) text += ' Стандарт — 30 секунд на ответ.';
    else text += ' Вдумчиво — 60 секунд на ответ.';

    text += ' Цель — ' + setup.target + ' ' + pointsWord(setup.target) + '.';
    if (setup.count >= 2) {
      text += setup.charters ? ' Тайные грамоты выданы.' : ' Тайные грамоты выключены.';
      text += ' Доступны блеф, перехват и переворот.';
    }
    text += setup.decrees ? ' Царские указы включены.' : ' Царские указы выключены.';
    text += ' Все баллы — целые числа.';
    if (S.exists) text += ' «Вернуться к текущей партии» применит настройки без сброса баллов.';
    setText('setup-hint', text);
  }

  function setSetupMode(mode) {
    setup.mode = mode;
    qsa('.mode-opt', $('mode-switch')).forEach(function (btn) {
      const on = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    setText('mode-note', clean(TEXT.modeNote[mode]));
    updateSetupHint();
  }

  function setSetupCount(count) {
    setup.count = count;
    qsa('.seg-btn', $('count-seg')).forEach(function (btn) {
      btn.classList.toggle('is-active', Number(btn.dataset.count) === count);
    });
    for (let i = 0; i < 4; i++) if (!setup.names[i]) setup.names[i] = 'Игрок ' + (i + 1);
    renderNames();
    updateSetupHint();
  }

  function setSetupTarget(value) {
    setup.target = value;
    qsa('.opt', $('target-seg')).forEach(function (label) {
      const on = Number(label.dataset.val) === value;
      label.classList.toggle('is-active', on);
      const input = qs('input', label);
      if (input) input.checked = on;
    });
    updateSetupHint();
  }

  function setSetupTimer(value) {
    setup.timer = value;
    qsa('.opt', $('timer-seg')).forEach(function (label) {
      const on = Number(label.dataset.val) === value;
      label.classList.toggle('is-active', on);
      const input = qs('input', label);
      if (input) input.checked = on;
    });
    updateSetupHint();
  }

  function initSetupControls() {
    $('mode-switch').addEventListener('click', function (e) {
      const btn = e.target.closest('.mode-opt');
      if (!btn) return;
      SFX.init(); SFX.pick();
      setSetupMode(btn.dataset.mode);
    });

    $('count-seg').addEventListener('click', function (e) {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      SFX.init(); SFX.ui();
      setSetupCount(Number(btn.dataset.count));
    });

    $('names-grid').addEventListener('input', function (e) {
      const input = e.target.closest('input');
      if (!input) return;
      setup.names[Number(input.dataset.i)] = input.value;
      const medal = qs('.name-medal', input.parentNode);
      if (medal) medal.textContent = (input.value.trim()[0] || 'И').toUpperCase();
    });

    $('target-seg').addEventListener('change', function (e) {
      const input = e.target.closest('input');
      if (!input) return;
      SFX.init(); SFX.ui();
      setSetupTarget(Number(input.value));
    });

    $('timer-seg').addEventListener('change', function (e) {
      const input = e.target.closest('input');
      if (!input) return;
      SFX.init(); SFX.ui();
      setSetupTimer(Number(input.value));
    });

    $('toggle-charters').addEventListener('change', function (e) {
      setup.charters = e.target.checked;
      setText('charters-state', setup.charters ? 'ВКЛ' : 'ВЫКЛ');
      SFX.init(); SFX.ui();
      updateSetupHint();
    });

    $('toggle-decrees').addEventListener('change', function (e) {
      setup.decrees = e.target.checked;
      setText('decrees-state', setup.decrees ? 'ВКЛ' : 'ВЫКЛ');
      SFX.init(); SFX.ui();
      updateSetupHint();
    });

    qsa('.preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const preset = btn.dataset.preset;
        SFX.init(); SFX.ui();
        if (preset === 'teams') {
          setup.names[0] = 'Команда А'; setup.names[1] = 'Команда Б';
          setSetupMode('online'); setSetupCount(2); setSetupTimer(30); setSetupTarget(20);
          toast('Командный турнир 2×2 настроен.');
        } else if (preset === 'blitz') {
          setSetupMode('online'); setSetupCount(Math.max(2, setup.count)); setSetupTimer(15); setSetupTarget(12);
          toast('Блиц: 15 секунд на ответ, дуэль до 12 баллов.');
        } else if (preset === 'companion') {
          setSetupMode('companion'); setSetupCount(Math.max(2, setup.count)); setSetupTimer(30); setSetupTarget(20);
          toast('Компаньон включён: распечатайте колоду и нажимайте номера вытянутых карт.');
        } else if (preset === 'solo') {
          setSetupMode('online'); setSetupCount(1); setSetupTimer(0); setSetupTarget(20);
          toast('Соло-тренировка: без таймера, цель 20 баллов.');
        }
        renderNames();
        updateSetupHint();
      });
    });
  }

  function showSetup() {
    stopTimerInterval();
    S.screen = 'setup';
    show($('game-screen'), false);
    show($('setup-screen'), true);
    show($('btn-resume'), S.exists && S.phase !== 'over');
    WakeLock.release();
    updateSetupHint();
  }

  function showGame() {
    S.screen = 'game';
    show($('setup-screen'), false);
    show($('game-screen'), true);
    WakeLock.request();
  }

  function applySetupLive() {
    const changes = [];
    const newCount = setup.count;
    const oldCount = S.players.length;

    for (let i = 0; i < Math.min(newCount, oldCount); i++) {
      const desired = (setup.names[i] || '').trim() || ('Игрок ' + (i + 1));
      if (S.players[i].name !== desired) {
        changes.push('«' + S.players[i].name + '» → «' + desired + '»');
        S.players[i].name = desired;
      }
    }

    if (newCount > oldCount) {
      for (let i = oldCount; i < newCount; i++) {
        const name = (setup.names[i] || '').trim() || ('Игрок ' + (i + 1));
        S.players.push(makePlayer(name));
        changes.push('добавлен ' + name);
      }
      assignCharters();
    }

    if (newCount < oldCount) {
      const removed = S.players.splice(newCount).map(function (p) { return p.name; });
      changes.push('удалены: ' + removed.join(', '));
      if (S.active >= S.players.length) S.active = 0;
      if (S.interceptor !== null && S.interceptor >= S.players.length) S.interceptor = null;
      if (S.offerFrom !== null && S.offerFrom >= S.players.length) S.offerFrom = 0;
      if (S.bluff && S.bluff.doubter >= S.players.length) S.bluff = null;
    }

    if (S.target !== setup.target) { changes.push('цель ' + S.target + ' → ' + setup.target); S.target = setup.target; }
    if (S.decreesOn !== setup.decrees) { S.decreesOn = setup.decrees; changes.push('указы ' + (setup.decrees ? 'вкл' : 'выкл')); }
    if (S.chartersOn !== setup.charters) {
      S.chartersOn = setup.charters;
      changes.push('грамоты ' + (setup.charters ? 'вкл' : 'выкл'));
      if (S.chartersOn) assignCharters();
    }
    if (S.mode !== setup.mode) { S.mode = setup.mode; changes.push('режим: ' + TEXT.modeChip[setup.mode]); }

    if (S.timerMode !== setup.timer) {
      changes.push('таймер ' + (S.timerMode || '∞') + ' → ' + (setup.timer || '∞'));
      S.timerMode = setup.timer;
      adaptTimerToNewMode();
    }

    S.solo = S.players.length === 1;
    S.lastConfig = {
      mode: S.mode, names: S.players.map(function (p) { return p.name; }),
      target: S.target, timer: S.timerMode, charters: S.chartersOn, decrees: S.decreesOn
    };

    applyMode();
    renderScoreboard();
    updateTurnbar();
    updatePickPanel();
    setControls(S.phase);
    renderTimerFace();
    updateCoupAlert();

    if (changes.length) {
      logChron('ui', 'Настройки применены без сброса партии: ' + esc(changes.join('; ')) + '.');
      toast('Настройки применены: прогресс сохранён.');
    } else {
      toast('Вы вернулись к текущей партии.');
    }

    if (S.phase === 'idle') {
      const leader = S.players.slice().sort(function (a, b) { return b.score - a.score; })[0];
      if (leader && leader.score >= S.target) finishGame('target', leader);
    }
  }

  function resumeGame() {
    applySetupLive();
    showGame();
    if (S.phase === 'question' && S.timerMode > 0 && !timer.userPaused) startTimerInterval();
    $('duel').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
  }

  function assignCharters() {
    if (!S.chartersOn || S.players.length < 2) return;
    const pool = shuffle(SECRET_CHARTERS);
    let cursor = 0;
    S.players.forEach(function (p) {
      if (p.charter) return;
      p.charter = pool[cursor % pool.length];
      cursor++;
    });
  }

  /* ==========================================================================
     08. ТАБЛО, ПАНЕЛЬ ХОДА, ТАЙМЕР
     ========================================================================== */

  function renderScoreboard() {
    const board = $('scoreboard');
    if (!board) return;
    board.innerHTML = '';
    scoreRefs = [];

    S.players.forEach(function (p, index) {
      const card = document.createElement('div');
      card.className = 'score-card';
      const letter = (p.name.trim()[0] || 'И').toUpperCase();
      const charterBtn = (S.chartersOn && p.charter)
        ? '<button type="button" class="badge-charter" data-i="' + index + '" title="Подсмотреть свою тайную грамоту">' +
          '<svg aria-hidden="true"><use href="#i-seal"/></svg><span class="charter-label">Тайная грамота</span></button>'
        : '';
      card.innerHTML =
        '<svg class="score-crown" aria-hidden="true"><use href="#i-crown"/></svg>' +
        '<div class="score-medal">' + esc(letter) + '</div>' +
        '<div class="score-info">' +
          '<span class="score-name">' + esc(p.name) + '</span>' +
          '<div class="score-badges">' +
            '<span class="badge-veto is-ready" title="Думское право вето">' +
              '<svg aria-hidden="true"><use href="#i-shield"/></svg><span class="veto-label">Вето: готово</span>' +
            '</span>' + charterBtn +
          '</div>' +
          '<div class="score-value"><b>0</b><span>/ ' + S.target + '</span>' +
            '<span class="score-streak" title="Полководческая серия"><i></i><i></i><i></i></span>' +
          '</div>' +
          '<div class="score-progress"><i></i></div>' +
        '</div>';
      board.appendChild(card);
      scoreRefs.push({
        el: card,
        medal: qs('.score-medal', card),
        name: qs('.score-name', card),
        value: qs('.score-value b', card),
        target: qs('.score-value span', card),
        bar: qs('.score-progress i', card),
        veto: qs('.badge-veto', card),
        vetoLabel: qs('.veto-label', card),
        charter: qs('.badge-charter', card),
        charterLabel: qs('.charter-label', card),
        streak: qs('.score-streak', card)
      });
    });

    updateScoreboard();
  }

  function updateScoreboard() {
    let best = 0;
    S.players.forEach(function (p) { if (p.score > best) best = p.score; });
    const leader = leaderIndex();

    S.players.forEach(function (p, i) {
      const ref = scoreRefs[i];
      if (!ref) return;
      ref.name.textContent = p.name;
      ref.value.textContent = fmtNum(p.score);
      ref.target.textContent = '/ ' + S.target;
      ref.bar.style.width = Math.min(100, p.score / S.target * 100) + '%';
      ref.el.classList.toggle('is-turn', i === S.active && S.phase !== 'over');
      ref.el.classList.toggle('is-leader', best > 0 && p.score === best);
      const gap = S.target - p.score;
      ref.el.classList.toggle('is-coup-target',
        S.phase !== 'over' && S.players.length >= 2 && i === leader && gap > 0 && gap <= BALANCE.COUP_GAP && isStrictLeader(i));

      const ready = p.vetoCd <= 0;
      ref.veto.classList.toggle('is-ready', ready);
      ref.veto.classList.toggle('is-cooldown', !ready);
      ref.vetoLabel.textContent = ready
        ? (p.vetoFree ? 'Вето: готово ★' : 'Вето: готово')
        : 'Вето: КД ' + p.vetoCd + ' ' + plural(p.vetoCd, 'ход', 'хода', 'ходов');
      ref.veto.title = ready
        ? (p.vetoFree ? 'Вето готово: одно применение без перезарядки' : 'Думское право вето готово')
        : 'Перезарядка: осталось ' + p.vetoCd + ' ' + plural(p.vetoCd, 'собственный ход', 'собственных хода', 'собственных ходов');

      if (ref.charter && p.charter) {
        const done = p.charter.check(p, S.players);
        ref.charter.classList.toggle('is-done', done);
        ref.charterLabel.textContent = done ? 'Грамота выполнена' : 'Тайная грамота';
      }

      const pips = qsa('i', ref.streak);
      pips.forEach(function (pip, k) { pip.classList.toggle('is-on', k < p.streak); });
      ref.streak.title = 'Полководческая серия: ' + p.streak + ' / ' + BALANCE.COMBO_LEN;
    });
  }

  function scorePop(index, points, kind) {
    const ref = scoreRefs[index];
    if (!ref) return;
    const pop = document.createElement('span');
    pop.className = 'score-pop' +
      (points === 0 ? ' is-zero' : '') +
      (kind === 'bonus' ? ' is-bonus' : '') +
      (kind === 'penalty' ? ' is-penalty' : '');
    pop.textContent = (points > 0 ? '+' : '') + fmtNum(points);
    ref.el.appendChild(pop);
    pop.addEventListener('animationend', function () { pop.remove(); });
    setTimeout(function () { if (pop.parentNode) pop.remove(); }, 1800);
    ref.medal.classList.remove('is-bump');
    void ref.medal.offsetWidth;
    ref.medal.classList.add('is-bump');
  }

  function updateTurnbar() {
    const offer = S.phase === 'offer';
    const index = offer ? (S.offerFrom + 1) % S.players.length : actorIndex();
    const player = S.players[index];

    let label = 'Текущий ход';
    if (S.phase === 'over') label = 'Партия завершена';
    else if (S.coup) label = 'Дворцовый переворот';
    else if (offer || S.interceptor !== null) label = 'Перехват хода';
    else if (S.solo) label = 'Соло-тренировка';
    setText('turn-label', label);
    setText('turn-name', player ? player.name : '—');

    $('chip-mode').classList.toggle('is-online', !isCompanion());
    setUse('chip-mode-icon', isCompanion() ? '#i-hand' : '#i-monitor');
    setText('chip-mode-text', TEXT.modeChip[S.mode]);

    setText('chip-turn', S.solo ? ('Сыграно: ' + S.drawn + ' / 32') : ('Ход ' + S.turn));
    setText('chip-target', 'Цель: ' + S.target);
    show($('chip-fate'), S.fateCard && !!S.current && S.phase !== 'over');
    show($('chip-bluff'), !!S.bluff);
    show($('chip-coup'), S.coup || S.coupPending);
    show($('chip-intercept'), offer || S.interceptor !== null);
  }

  function renderTimerFace() {
    const box = $('timer-box');
    const ring = $('timer-ring');
    if (!box || !ring) return;

    if (!S.timerMode) {
      setText('timer-value', '∞');
      setText('timer-caption', 'без таймера');
      ring.style.strokeDashoffset = '0';
      box.classList.remove('is-danger', 'is-paused');
      box.classList.add('is-idle');
      show($('timer-pause-mark'), false);
      box.title = 'Таймер отключён в настройках';
      return;
    }

    box.classList.remove('is-idle');
    const seconds = Math.max(0, Math.ceil(timer.left / 1000));
    setText('timer-value', String(seconds));
    setText('timer-caption', timer.userPaused ? 'пауза' : 'сек');
    const frac = clamp(timer.left / (S.timerMode * 1000), 0, 1);
    ring.style.strokeDashoffset = (BALANCE.TIMER_RING * (1 - frac)).toFixed(1);

    const running = S.phase === 'question' && !timer.userPaused;
    box.classList.toggle('is-danger', running && seconds <= BALANCE.DANGER_SEC);
    box.classList.toggle('is-paused', timer.userPaused);
    show($('timer-pause-mark'), timer.userPaused);
    box.title = timer.userPaused
      ? 'Отсчёт на паузе — нажмите, чтобы продолжить'
      : 'Нажмите, чтобы поставить отсчёт на паузу';
  }

  function stopTimerInterval() {
    if (timer.interval) { clearInterval(timer.interval); timer.interval = null; }
  }

  function startTimerInterval() {
    stopTimerInterval();
    if (!S.timerMode || timer.left <= 0) return;
    timer.end = performance.now() + timer.left;
    timer.interval = setInterval(timerTick, 100);
  }

  function timerTick() {
    const ms = timer.end - performance.now();
    timer.left = Math.max(0, ms);
    if (ms <= 0) {
      stopTimerInterval();
      renderTimerFace();
      onTimeout();
      return;
    }
    const sec = Math.ceil(ms / 1000);
    if (sec !== timer.lastTick) {
      timer.lastTick = sec;
      if (sec <= BALANCE.DANGER_SEC && sec > 0) SFX.tick();
    }
    renderTimerFace();
  }

  function startTimer(seconds) {
    stopTimerInterval();
    timer.userPaused = false;
    timer.left = seconds * 1000;
    timer.lastTick = seconds;
    renderTimerFace();
    startTimerInterval();
  }

  function resetTimerFace() {
    stopTimerInterval();
    timer.userPaused = false;
    timer.left = S.timerMode * 1000;
    timer.lastTick = S.timerMode;
    renderTimerFace();
  }

  function pauseTimer(byUser) {
    if (!timer.interval) return;
    timer.left = Math.max(0, timer.end - performance.now());
    stopTimerInterval();
    if (byUser) timer.userPaused = true;
    renderTimerFace();
  }

  function unpauseTimer() {
    if (timer.interval || timer.left <= 0 || !S.timerMode) return;
    startTimerInterval();
    renderTimerFace();
  }

  function toggleTimerPause() {
    if (S.screen !== 'game') return;
    if (!S.timerMode) { toast('Таймер отключён в настройках партии.'); return; }
    if (S.phase !== 'question') { toast('Пауза доступна, пока идёт отсчёт на ответ.'); return; }
    SFX.init();
    if (timer.userPaused) {
      timer.userPaused = false;
      unpauseTimer();
      SFX.ui();
      toast('Отсчёт продолжен.');
      setHintText('Отсчёт продолжен — отвечайте вслух.');
    } else {
      timer.userPaused = true;
      pauseTimer(true);
      SFX.ui();
      toast('Отсчёт на паузе. Нажмите на таймер, чтобы продолжить.');
      setHintText('Пауза: время остановлено. Нажмите на таймер ещё раз, чтобы продолжить.');
    }
    renderTimerFace();
  }

  function adaptTimerToNewMode() {
    if (!S.timerMode) {
      stopTimerInterval();
      timer.left = 0;
      renderTimerFace();
      return;
    }
    if (S.phase === 'question') {
      const wasRunning = !!timer.interval;
      timer.left = Math.min(timer.left > 0 ? timer.left : S.timerMode * 1000, S.timerMode * 1000);
      timer.lastTick = Math.ceil(timer.left / 1000);
      if (wasRunning && !timer.userPaused) startTimerInterval();
    } else {
      timer.left = S.timerMode * 1000;
      timer.lastTick = S.timerMode;
    }
    renderTimerFace();
  }

  function tickVetoCooldown(index) {
    const player = S.players[index];
    if (!player || player.vetoCd <= 0) return;
    player.vetoCd--;
    if (player.vetoCd === 0) {
      SFX.vetoReady();
      const ref = scoreRefs[index];
      if (ref) { ref.veto.style.animation = 'none'; void ref.veto.offsetWidth; ref.veto.style.animation = ''; }
      toast('Думское право вето снова готово: ' + player.name + '.');
      logChron('ui', 'Жетон <b>' + esc(player.name) + '</b> восстановлен: думское право вето снова доступно.');
    }
    updateScoreboard();
  }

  /* ==========================================================================
     09. КОЛОДЫ И ПАНЕЛЬ НОМЕРОВ №1–32
     ========================================================================== */

  function buildDecks() {
    const panel = $('decks-panel');
    if (!panel) return;
    panel.innerHTML = CATEGORY_ORDER.map(function (key) {
      const cat = CATEGORIES[key];
      return '<button type="button" class="deck ' + cat.cls + '" data-cat="' + key + '" ' +
        'aria-label="' + esc(cat.num + '. ' + cat.title + ' • ' + cat.price) + '">' +
        '<span class="deck-top"><span class="deck-num">' + cat.num + '.</span>' +
        '<span class="deck-name">' + esc(cat.title) + '</span></span>' +
        '<span class="deck-bottom"><span class="deck-count"><b>8</b>карт</span>' +
        '<span class="deck-price">' + esc(cat.price) + '</span></span>' +
        '</button>';
    }).join('');
  }

  function buildNumbers() {
    const grid = $('numbers-grid');
    if (!grid) return;
    grid.innerHTML = CARDS.map(function (card) {
      const cat = CATEGORIES[card.category];
      return '<button type="button" class="num-btn ' + cat.cls + '" data-n="' + card.id + '" ' +
        'data-cat="' + card.category + '" aria-label="Карта №' + card.id + ', ' + esc(cat.title) + '">' +
        '№' + card.id + '<small>' + cat.num + '</small></button>';
    }).join('');
  }

  function applyMode() {
    const companion = isCompanion();
    document.body.classList.toggle('is-companion', companion);
    show($('decks-panel'), !companion);
    show($('numbers-panel'), companion);
    $('play-area').classList.toggle('is-companion', companion);
    setText('pick-title', TEXT.pickTitle[S.mode]);
    setText('flip-label', TEXT.flipLabel[S.mode]);
    const fateBtn = $('btn-fate');
    if (fateBtn) {
      fateBtn.innerHTML = '<svg aria-hidden="true"><use href="#i-dice"/></svg>' +
        (companion ? 'Вызов судьбы: жребий укажет стопку' : 'Вызов судьбы (+1 б. на III–IV)');
    }
  }

  function updatePickPanel() {
    const coupLock = coupRequired() || S.coupPending;
    const busy = S.phase !== 'idle' || S.roulette;

    qsa('.deck', $('decks-panel')).forEach(function (btn) {
      const key = btn.dataset.cat;
      const left = S.pools[key] ? S.pools[key].length : 0;
      const countEl = qs('.deck-count', btn);
      if (countEl) countEl.innerHTML = '<b>' + left + '</b>' + (left === 0 ? 'пусто' : 'карт');
      btn.disabled = busy || left === 0 || (coupLock && key !== 'causes');
      btn.classList.toggle('is-empty', left === 0);
    });

    setText('pick-count', remainingTotal() + ' / 32');

    const fateBtn = $('btn-fate');
    if (fateBtn) fateBtn.disabled = busy || remainingTotal() === 0 || coupLock || !!S.fateCat;

    updateNumbers();
    updateNumbersNote();
  }

  function updateNumbers() {
    if (!isCompanion()) return;
    const coupLock = coupRequired() || S.coupPending;
    const busy = S.phase !== 'idle' || S.roulette;
    let played = 0, vetoed = 0;
    Object.keys(S.played).forEach(function (key) {
      if (S.played[key] === 'vetoed') vetoed++; else played++;
    });

    qsa('.num-btn', $('numbers-grid')).forEach(function (btn) {
      const id = Number(btn.dataset.n);
      const cat = btn.dataset.cat;
      const status = S.played[id];
      btn.classList.remove('is-played', 'is-veto', 'is-current', 'is-locked');
      let disabled = busy;

      if (status === 'played') { btn.classList.add('is-played'); disabled = true; }
      else if (status === 'vetoed') { btn.classList.add('is-veto'); disabled = true; }

      if (S.current && S.current.id === id) { btn.classList.add('is-current'); disabled = true; }
      if (!status && coupLock && cat !== 'causes') { btn.classList.add('is-locked'); disabled = true; }
      if (!status && S.fateCat && cat !== S.fateCat) { btn.classList.add('is-locked'); disabled = true; }
      if (!status && S.pools[cat] && S.pools[cat].indexOf(CARD_BY_ID[id]) === -1) {
        btn.classList.add('is-locked'); disabled = true;
      }

      btn.disabled = disabled;
      btn.title = 'Карта №' + id + ' • ' + CATEGORIES[cat].title +
        (status === 'played' ? ' • сыграна' : status === 'vetoed' ? ' • сброшена вето' : '');
    });

    const legend = qs('.numbers-legend');
    if (legend) {
      legend.innerHTML =
        '<span><i class="lg lg-current"></i>в игре</span>' +
        '<span><i class="lg lg-played"></i>сыграна (' + played + ')</span>' +
        '<span><i class="lg lg-veto"></i>в отбое (' + vetoed + ')</span>';
    }
  }

  function updateNumbersNote() {
    if (!isCompanion()) return;
    let text = TEXT.numbersNote.idle;
    if (S.coupPending) text = TEXT.numbersNote.coup;
    else if (S.fateCat) {
      text = 'Жребий указал стопку <b>' + esc(CATEGORIES[S.fateCat].num + '. ' + CATEGORIES[S.fateCat].title) +
        '</b>. Тяните бумажную карту оттуда и нажмите её номер — за полный ответ на карте III–IV начисляется +1 балл.';
    }
    else if (coupRequired()) text = TEXT.numbersNote.coupRequired;
    else if (S.phase === 'question' && S.current) text = 'Карта <b>№' + S.current.id + '</b> в игре. ' + TEXT.numbersNote.question;
    else if (S.phase === 'answer' || S.phase === 'offer') text = TEXT.numbersNote.answer;
    else if (S.phase === 'over') text = TEXT.numbersNote.over;
    setHTML('numbers-note', text);
  }

  /* ==========================================================================
     10. КАРТА, РУБРИКА ОЦЕНКИ, ЛЕТОПИСЬ
     ========================================================================== */

  function setHintText(text) { setText('game-hint', stripFractions(text)); }

  function setPlaceholder(title, sub) {
    setText('ph-title', title);
    setText('ph-sub', stripFractions(sub));
  }

  function renderCardFace(card) {
    const cat = CATEGORIES[card.category];
    const wrap = $('card-3d');
    wrap.style.setProperty('--cc', cat.color);
    wrap.classList.toggle('is-coup', S.coup);

    setText('card-num', 'Карта № ' + card.id);
    setText('card-num-back', 'Карта № ' + card.id);
    setText('card-cat', cat.num + '. ' + cat.title);
    setText('card-cat-back', cat.num + '. ' + cat.title);
    setText('card-question', clean(card.question));
    setText('card-answer', clean(card.answer));
    setText('card-explanation', clean(card.explanation));
    setText('card-era', clean(card.era));
    show($('card-era-plate'), false);
    show($('timeout-badge'), false);

    const hasTheses = Array.isArray(card.theses) && card.theses.length > 0;
    show($('card-theses'), hasTheses);
    if (hasTheses) {
      setText('theses-title', cat.rubricTitle);
      setHTML('theses-list', card.theses.map(function (text, i) {
        return '<li><b>' + (i + 1) + '</b><span>' + esc(clean(text)) + '</span></li>';
      }).join(''));
    } else {
      setHTML('theses-list', '');
    }

    renderPriceChip();
    updateHintButton();
  }

  function renderPriceChip() {
    const chip = $('card-price');
    if (!chip) return;
    const max = cardMax();
    const eff = effectiveMax();
    chip.textContent = 'до ' + fmtNum(eff) + (S.hintUsed ? ' (−1)' : '');
    chip.classList.toggle('is-reduced', S.hintUsed);
    chip.title = S.hintUsed
      ? 'Подсказка снизила максимум с ' + max + ' до ' + fmtNum(eff) + ' (не ниже 1 балла)'
      : 'Максимум за карту: ' + max;
  }

  function updateHintButton() {
    const btn = $('btn-hint');
    if (!btn) return;
    if (S.coup) {
      btn.disabled = true;
      setText('hint-label', 'Подсказка запрещена при перевороте');
      return;
    }
    if (S.hintUsed) {
      btn.disabled = true;
      setText('hint-label', 'Подсказка взята');
      return;
    }
    btn.disabled = S.phase !== 'question';
    setText('hint-label', cardMax() === 1
      ? 'Подсказка эпохи (минимум 1 балл)'
      : 'Подсказка эпохи (-1 балл)');
  }

  function buildRubric() {
    const rubric = $('grade-rubric');
    if (!rubric) return;
    const max = cardMax();
    const labels = GRADE_LABELS[max] || GRADE_LABELS[1];
    let html = '';

    labels.forEach(function (item) {
      const award = awardFor(item.level, max, S.hintUsed);
      const points = award > 0 ? ('+' + fmtPts(award)) : '0 баллов';
      let suffix = '';
      if (S.bluff && item.level === max) suffix = ' ×2 за блеф';
      else if (S.bluff && item.level < max) suffix = ' → карта крикуну';
      else if (!S.bluff && item.level === max && fateBonusAvailable()) suffix = ' +1 судьба';
      html += '<button type="button" class="grade-btn ' + item.cls + '" data-level="' + item.level + '">' +
        '<span class="grade-num">' + item.level + '</span>' +
        '<span class="grade-label">' + esc(item.label + ' (' + points + suffix + ')') + '</span>' +
        '</button>';
    });

    rubric.className = 'grade-rubric' + (max === 1 ? ' is-two' : '');
    rubric.innerHTML = html;

    const notes = [];
    if (S.hintUsed) notes.push(max === 1 ? TEXT.gradeNote.hintSingle : TEXT.gradeNote.hint);
    if (S.bluff) notes.push(TEXT.gradeNote.bluff);
    if (S.coup) notes.push(TEXT.gradeNote.coup);
    if (fateBonusAvailable()) notes.push(TEXT.gradeNote.fateHard);
    if (isCompanion()) notes.push(TEXT.gradeNote.companion);

    const noteEl = $('grade-note');
    if (notes.length) {
      noteEl.textContent = stripFractions(notes.join(' '));
      noteEl.classList.toggle('is-coup', S.coup);
      show(noteEl, true);
    } else {
      show(noteEl, false);
    }
  }

  function setControls(phase) {
    const coupNeeded = phase === 'idle' && coupRequired();
    const question = phase === 'question';
    const answer = phase === 'answer';
    const offer = phase === 'offer';

    show($('row-question'), question);
    show($('row-tactics'), question || coupNeeded);
    show($('btn-hint'), question);
    show($('btn-bluff'), question && S.players.length >= 2 && S.interceptor === null && !S.coup);
    show($('btn-coup'), coupNeeded);

    show($('grade-rubric'), answer);
    if (!answer) show($('grade-note'), false);

    show($('intercept-panel'), offer);
    show($('bluff-badge'), !!S.bluff && (question || answer));
    if (!question) show($('bluff-chooser'), false);

    updateHintButton();
    updateVetoButton();
    updateBluffButton();
  }

  function updateVetoButton() {
    const player = S.players[S.active];
    const allowed = S.phase === 'question' && S.interceptor === null && !S.coup && player && player.vetoCd <= 0;
    const btn = $('btn-veto');
    if (!btn) return;
    btn.disabled = !allowed;
    if (S.coup) {
      setText('veto-label', 'Вето запрещено при перевороте');
      btn.title = 'При дворцовом перевороте вето недоступно';
    } else if (player && player.vetoCd > 0) {
      setText('veto-label', 'Вето: КД ' + player.vetoCd + ' ' + plural(player.vetoCd, 'ход', 'хода', 'ходов'));
      btn.title = 'Перезарядка: осталось ' + player.vetoCd + ' ' + plural(player.vetoCd, 'собственный ход', 'собственных хода', 'собственных ходов');
    } else {
      setText('veto-label', player && player.vetoFree ? 'Вето без перезарядки ★' : 'Использовать Вето');
      btn.title = 'Думское право вето: сбросить карту без штрафа, перезарядка 4 собственных хода';
    }
  }

  function updateBluffButton() {
    const btn = $('btn-bluff');
    if (!btn) return;
    btn.disabled = !(S.phase === 'question' && S.players.length >= 2 && S.interceptor === null && !S.coup && !S.bluff);
  }

  function showBanner(text, kind, icon) {
    const banner = $('stage-banner');
    if (!banner) return;
    banner.className = 'stage-banner' + (kind ? ' is-' + kind : '');
    setUse('stage-banner-icon', icon || '#i-crown');
    setText('stage-banner-text', stripFractions(text));
    banner.hidden = false;
    banner.style.animation = 'none';
    void banner.offsetWidth;
    banner.style.animation = '';
    clearTimeout(showBanner._t);
    showBanner._t = setTimeout(function () { banner.hidden = true; }, 2800);
  }

  function flashCard(kind) {
    const wrap = $('card-3d');
    if (!wrap) return;
    wrap.classList.remove('is-good', 'is-bad');
    void wrap.offsetWidth;
    wrap.classList.add(kind === 'good' ? 'is-good' : 'is-bad');
    setTimeout(function () { wrap.classList.remove('is-good', 'is-bad'); }, 800);
  }

  function flyCardOut(callback) {
    const wrap = $('card-3d');
    const session = S.session;
    wrap.classList.remove('is-dealing');
    wrap.classList.add('is-leaving');
    setTimeout(function () {
      if (session !== S.session) return;
      wrap.hidden = true;
      wrap.classList.remove('is-leaving', 'is-coup');
      $('card-inner').classList.remove('is-flipped');
      if (callback) callback();
    }, 400);
  }

  const CHRON_ICONS = {
    start: 'i-quill', draw: 'i-scroll', pick: 'i-hand', fate: 'i-dice', hint: 'i-lamp',
    veto: 'i-shield', good: 'i-check', part: 'i-medal', bad: 'i-close', timeout: 'i-hourglass',
    intercept: 'i-swords', pass: 'i-chevron', combo: 'i-crown', bluff: 'i-masks',
    coup: 'i-coup', charter: 'i-seal', win: 'i-crown', ui: 'i-sliders'
  };

  const CHRON_TONE = {
    good: 't-good', part: 't-part', bad: 't-bad', timeout: 't-timeout',
    fate: 't-fate', bluff: 't-bluff', charter: 't-charter', coup: 't-coup', win: 't-win'
  };

  function logChron(type, html) {
    S.log.unshift({ turn: S.turn, type: type, html: stripFractions(html) });
    if (S.log.length > 140) S.log.pop();
    renderChron();
  }

  function renderChron() {
    const list = $('chronicle-list');
    if (!list) return;
    const count = S.log.length;
    setText('chronicle-count', count + ' ' + plural(count, 'запись', 'записи', 'записей'));
    if (!count) {
      list.innerHTML = '<p class="chronicle-empty">Летопись ещё не начата — сделайте первый ход, и летописец возьмётся за перо.</p>';
      return;
    }
    list.innerHTML = S.log.map(function (entry) {
      const tone = CHRON_TONE[entry.type] || '';
      const icon = CHRON_ICONS[entry.type] || 'i-scroll';
      return '<div class="chron-entry ' + tone + '">' +
        '<span class="chron-turn">ход ' + entry.turn + '</span>' +
        '<span class="chron-ico"><svg aria-hidden="true"><use href="#' + icon + '"/></svg></span>' +
        '<span class="chron-text">' + entry.html + '</span>' +
        '</div>';
    }).join('');
  }

  /* ==========================================================================
     11. СТАРТ ПАРТИИ, ВЗЯТИЕ КАРТЫ, ПОДСКАЗКА, ВЕТО, БЛЕФ
     ========================================================================== */

  function startGame(config) {
    S.session++;
    stopTimerInterval();

    const cfg = config || {
      mode: setup.mode,
      names: (function () {
        const list = [];
        const inputs = qsa('input', $('names-grid'));
        for (let i = 0; i < setup.count; i++) {
          const value = inputs[i] ? inputs[i].value.trim() : '';
          list.push(value || ('Игрок ' + (i + 1)));
        }
        return list;
      })(),
      target: setup.target,
      timer: setup.timer,
      charters: setup.charters,
      decrees: setup.decrees
    };

    S.players = cfg.names.map(makePlayer);
    S.mode = cfg.mode;
    S.target = cfg.target;
    S.timerMode = cfg.timer;
    S.chartersOn = cfg.charters;
    S.decreesOn = cfg.decrees;
    S.solo = S.players.length === 1;
    S.active = 0;
    S.turn = 1;
    S.drawn = 0;
    S.phase = 'idle';
    S.current = null;
    S.exists = true;
    S.hintUsed = false;
    S.fateCard = false;
    S.bluff = null;
    S.coup = false;
    S.coupPending = false;
    S.fateCat = null;
    S.interceptor = null;
    S.offerFrom = null;
    S.played = {};
    S.mistakes = [];
    S.log = [];
    S.roulette = false;
    S.winner = null;
    S.lastDecree = -1;

    S.pools = {};
    CATEGORY_ORDER.forEach(function (key) { S.pools[key] = shuffle(CARDS_BY_CATEGORY[key]); });

    let boonText = '';
    if (S.boon) {
      const index = cfg.names.indexOf(S.boon.name);
      if (index >= 0) {
        if (S.boon.vetoFree) S.players[index].vetoFree = true;
        if (S.boon.firstTurn) S.active = index;
        boonText = ' Царская милость: ' + S.boon.name +
          (S.boon.vetoFree ? ' ходит первым и получает Вето без перезарядки' : ' получает право первого хода') + '.';
      }
      S.boon = null;
    }

    assignCharters();

    S.lastConfig = {
      mode: S.mode, names: cfg.names.slice(), target: S.target,
      timer: S.timerMode, charters: S.chartersOn, decrees: S.decreesOn
    };

    setup.mode = S.mode; setup.count = S.players.length;
    setup.names = cfg.names.slice(); setup.target = S.target;
    setup.timer = S.timerMode; setup.charters = S.chartersOn; setup.decrees = S.decreesOn;
    setSetupMode(setup.mode); setSetupCount(setup.count);
    setSetupTarget(setup.target); setSetupTimer(setup.timer);
    $('toggle-charters').checked = setup.charters;
    $('toggle-decrees').checked = setup.decrees;
    setText('charters-state', setup.charters ? 'ВКЛ' : 'ВЫКЛ');
    setText('decrees-state', setup.decrees ? 'ВКЛ' : 'ВЫКЛ');

    applyMode();
    renderScoreboard();
    resetTimerFace();
    updateTurnbar();
    renderChron();

    const wrap = $('card-3d');
    wrap.hidden = true;
    wrap.classList.remove('is-dealing', 'is-leaving', 'is-good', 'is-bad', 'is-coup');
    $('card-inner').classList.remove('is-flipped');
    show($('card-placeholder'), true);
    show($('stage-banner'), false);
    show($('bluff-badge'), false);
    show($('bluff-chooser'), false);

    const ph = TEXT.placeholder[S.mode];
    setPlaceholder(ph.title, ph.sub);
    setControls('idle');
    setHintText(S.solo
      ? 'Вытяните карту и ответьте вслух.'
      : S.players[S.active].name + ', вытяните карту из любой стопки.');

    $('chronicle-toggle').setAttribute('aria-expanded', 'true');

    logChron('start', 'Летопись открыта. Режим: <i>' + esc(TEXT.modeChip[S.mode]) +
      '</i>. За стол сели: <b>' + esc(cfg.names.join(', ')) + '</b>. Цель — ' + S.target + ' ' + pointsWord(S.target) +
      ', таймер — ' + (S.timerMode ? S.timerMode + ' сек' : 'без лимита') + '. Все баллы — целые числа.');
    if (S.chartersOn && S.players.length >= 2) {
      logChron('charter', 'Тайные грамоты розданы закрытыми: каждый подсматривает свою по кнопке на табло. Выполнение — <i>+3 балла</i> в финале.');
    }

    updatePickPanel();
    updateCoupAlert();
    showGame();
    $('duel').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    toast((S.solo ? 'Соло-тренировка началась. Удачи!' : 'Партия началась — первый ход: ' + S.players[S.active].name) + boonText);
  }

  function drawCard(category, options) {
    options = options || {};
    if (S.screen !== 'game') return;
    if (S.phase === 'over') { toast('Партия завершена — начните новую.'); return; }
    if (S.phase !== 'idle') { toast('Сначала завершите текущую карту.'); return; }

    const pool = S.pools[category];
    if (!pool || !pool.length) { toast('Эта стопка пуста — выберите другую.'); return; }

    let card, index;
    if (options.cardId) {
      card = CARD_BY_ID[options.cardId];
      index = pool.indexOf(card);
      if (index === -1) { toast('Карта №' + options.cardId + ' недоступна.'); return; }
    } else {
      index = Math.floor(Math.random() * pool.length);
      card = pool[index];
    }
    pool.splice(index, 1);

    S.current = card;
    S.phase = 'question';
    S.drawn++;
    S.interceptor = null;
    S.hintUsed = false;
    S.fateCard = !!options.fate;
    S.coup = !!options.coup;
    S.bluff = null;
    if (S.coup) S.coupPending = false;
    if (isCompanion()) S.played[card.id] = 'played';

    const player = S.players[S.active];
    if (S.fateCard) player.fateUses++;
    if (S.coup) player.coups++;

    renderCardFace(card);
    buildRubric();

    const wrap = $('card-3d');
    show($('card-placeholder'), false);
    $('card-inner').classList.remove('is-flipped');
    wrap.hidden = false;
    wrap.classList.remove('is-leaving', 'is-good', 'is-bad', 'is-dealing');
    void wrap.offsetWidth;
    wrap.classList.add('is-dealing');

    if (S.coup) SFX.coup(); else SFX.draw();

    setControls('question');
    updateTurnbar();
    updatePickPanel();
    updateCoupAlert();

    const cat = CATEGORIES[category];
    const suffix = isCompanion() ? ' (бумажная карта №' + card.id + ')' : '';

    if (S.coup) {
      setHintText('Дворцовый переворот: раскройте карту на максимум без подсказок — и престол ваш.');
      logChron('coup', '<b>' + esc(player.name) + '</b> объявляет <i>Дворцовый переворот!</i> Карта №' + card.id + suffix + ': нужен максимум, без подсказок и вето.');
      showBanner('Дворцовый переворот объявлен!', 'coup', '#i-coup');
    } else if (S.fateCard) {
      const hard = fateBonusAvailable();
      setHintText(hard
        ? 'Вызов судьбы: сложная карта стопки ' + cat.num + '. Полный ответ принесёт +1 балл за отвагу.'
        : 'Вызов судьбы: карта выбрана жребием. Максимум — ' + fmtPts(effectiveMax()) + '.');
      logChron('fate', '<b>' + esc(player.name) + '</b> доверяется жребию — <i>вызов судьбы!</i> Стопка «' +
        esc(cat.num + '. ' + cat.title) + '», карта №' + card.id + suffix + '.' +
        (hard ? ' За полный ответ — <i>+1 балл</i> за отвагу.' : ''));
      showBanner(hard ? 'Вызов судьбы: +1 балл за полный ответ' : 'Вызов судьбы: карта выбрана жребием', 'fate', '#i-dice');
    } else {
      setHintText(isCompanion()
        ? 'Зачитайте вопрос карты №' + card.id + ' вслух. Максимум — ' + fmtPts(effectiveMax()) + '.'
        : 'Отвечайте вслух. Максимум — ' + fmtPts(effectiveMax()) + '.');
      logChron(isCompanion() ? 'pick' : 'draw',
        '<b>' + esc(player.name) + '</b> ' + (isCompanion() ? 'играет бумажную карту' : 'тянет карту') +
        ' №' + card.id + ' из стопки «' + esc(cat.num + '. ' + cat.title) + '» (до ' + fmtPts(cat.points) + ').');
    }

    if (S.timerMode > 0) startTimer(S.timerMode); else resetTimerFace();
    WakeLock.request();
  }

  function pickNumber(id) {
    if (!isCompanion() || S.phase !== 'idle') return;
    const card = CARD_BY_ID[id];
    if (!card) return;
    if (S.played[id]) { toast('Карта №' + id + ' уже сыграна или сброшена в отбой.'); return; }
    if (S.pools[card.category].indexOf(card) === -1) { toast('Карта №' + id + ' недоступна.'); return; }
    if ((coupRequired() || S.coupPending) && card.category !== 'causes') {
      toast('Переворот требует карту из стопки IV. Причины и последствия.');
      return;
    }
    let fate = false;
    if (S.fateCat) {
      if (card.category !== S.fateCat) {
        toast('Жребий указал стопку ' + CATEGORIES[S.fateCat].num + '. Тяните карту оттуда.');
        return;
      }
      fate = true;
      S.fateCat = null;
    }
    SFX.init(); SFX.pick();
    drawCard(card.category, { cardId: id, fate: fate, coup: S.coupPending });
  }

  function callFate() {
    if (S.screen !== 'game' || S.phase !== 'idle' || S.roulette) return;
    if (coupRequired() || S.coupPending) { toast('Лидер обязан объявить Дворцовый переворот.'); return; }

    const available = CATEGORY_ORDER.filter(function (k) { return S.pools[k] && S.pools[k].length; });
    if (!available.length) { toast('Все стопки пусты — судьба бессильна.'); return; }

    S.roulette = true;
    updatePickPanel();
    setHintText('Жребий брошен: судьба выбирает стопку…');
    SFX.init();

    const session = S.session;
    const steps = 12 + Math.floor(Math.random() * 4);
    let step = 0;
    let delay = 60;

    const numberGroups = {};
    if (isCompanion()) {
      qsa('.num-btn', $('numbers-grid')).forEach(function (btn) {
        const cat = btn.dataset.cat;
        if (!numberGroups[cat]) numberGroups[cat] = [];
        numberGroups[cat].push(btn);
      });
    }
    const decks = {};
    qsa('.deck', $('decks-panel')).forEach(function (btn) { decks[btn.dataset.cat] = btn; });

    function clearHits() {
      Object.keys(decks).forEach(function (k) { decks[k].classList.remove('is-rolling'); });
      qsa('.num-btn', $('numbers-grid')).forEach(function (btn) { btn.classList.remove('is-current'); });
    }

    function highlight(cat) {
      if (isCompanion()) {
        (numberGroups[cat] || []).forEach(function (btn) {
          if (!btn.disabled) btn.classList.add('is-current');
        });
      } else if (decks[cat]) {
        decks[cat].classList.add('is-rolling');
      }
    }

    function tick() {
      if (session !== S.session) { S.roulette = false; clearHits(); updatePickPanel(); return; }
      clearHits();
      const cat = available[step % available.length];
      highlight(cat);
      SFX.roulette();
      step++;
      if (step < steps) {
        delay *= 1.16;
        setTimeout(tick, delay);
      } else {
        const chosen = available[Math.floor(Math.random() * available.length)];
        clearHits();
        S.roulette = false;
        if (isCompanion()) {
          S.fateCat = chosen;
          SFX.fate();
          updatePickPanel();
          updateNumbersNote();
          setHintText('Судьба указала стопку ' + CATEGORIES[chosen].num + '. Тяните бумажную карту оттуда и нажмите её номер.');
          toast('Судьба указала стопку ' + CATEGORIES[chosen].num + '. ' + CATEGORIES[chosen].title + '.');
          logChron('fate', '<i>Вызов судьбы:</i> жребий указал стопку <b>' + esc(CATEGORIES[chosen].num + '. ' + CATEGORIES[chosen].title) + '</b>. Тяните бумажную карту оттуда.');
          showBanner('Судьба: стопка ' + CATEGORIES[chosen].num, 'fate', '#i-dice');
        } else {
          drawCard(chosen, { fate: true });
        }
      }
    }
    tick();
  }

  function takeHint() {
    if (S.screen !== 'game' || S.phase !== 'question' || S.hintUsed || !S.current) return;
    if (S.coup) { toast('При Дворцовом перевороте подсказки запрещены.'); return; }

    const index = actorIndex();
    const player = S.players[index];
    const before = effectiveMax();

    S.hintUsed = true;
    player.hintUses++;
    player.hintsBurned++;
    /* Подсказка сжигает серию: счётчик обнуляется, бонус на этом ходу не начисляется. */
    player.streak = 0;

    setText('card-era', clean(S.current.era));
    show($('card-era-plate'), true);

    renderPriceChip();
    updateHintButton();
    buildRubric();
    updateScoreboard();
    SFX.hint();

    const after = effectiveMax();
    toast('Подсказка эпохи: максимум снижен с ' + fmtPts(before) + ' до ' + fmtPts(after) + '. Серия на этом ходу сгорает.');
    setHintText('Эпоха раскрыта: ' + clean(S.current.era) + '. Максимум — ' + fmtPts(after) + '. Серия обнулена.');
    logChron('hint', '<b>' + esc(player.name) + '</b> берёт подсказку эпохи: <i>«' + esc(clean(S.current.era)) +
      '»</i>. Награда снижена до ' + fmtPts(after) + ' (не ниже 1 балла), серия на этом ходу сгорает.');
  }

  function useVeto() {
    if (S.phase !== 'question' || S.interceptor !== null) return;
    if (S.coup) { toast('При Дворцовом перевороте вето запрещено.'); return; }
    const player = S.players[S.active];
    if (!player) return;
    if (player.vetoCd > 0) {
      toast('Вето на перезарядке: осталось ' + player.vetoCd + ' ' + plural(player.vetoCd, 'собственный ход', 'собственных хода', 'собственных ходов') + '.');
      return;
    }

    pauseTimer(false);
    const free = player.vetoFree;
    if (free) player.vetoFree = false; else player.vetoCd = BALANCE.VETO_CD;
    player.vetoUses++;
    SFX.veto();

    const cardId = S.current ? S.current.id : '—';
    if (isCompanion() && S.current) S.played[S.current.id] = 'vetoed';
    const hadBluff = !!S.bluff;

    S.bluff = null;
    S.fateCard = false;
    S.hintUsed = false;

    updateScoreboard();
    setControls('busy');
    setHintText(free
      ? 'Царская милость: карта сброшена без штрафа и без перезарядки.'
      : 'Вето: карта сброшена без штрафа, ход сохранён. Перезарядка — 4 собственных хода.');
    toast(free
      ? 'Вето без перезарядки: ' + player.name + ' тянет другую карту.'
      : 'Вето использовано: ' + player.name + ' тянет другую карту. КД — 4 хода.');
    logChron('veto', '<b>' + esc(player.name) + '</b> упражняет думское право вето: карта №' + cardId +
      ' сброшена без штрафа, ход сохранён. ' +
      (free ? 'Милость избавила от перезарядки.' : 'Жетон на перезарядке — 4 собственных хода.') +
      (hadBluff ? ' Крик «Не верю!» снят вместе с картой.' : '') +
      (isCompanion() ? ' Отложите бумажную карту в отбой.' : ''));

    flyCardOut(function () {
      S.current = null;
      S.phase = 'idle';
      show($('card-placeholder'), true);
      const ph = TEXT.placeholder[S.mode];
      setPlaceholder(ph.title, player.name + ', ход сохранён — ' +
        (isCompanion() ? 'нажмите номер другой бумажной карты.' : 'вытяните другую карту из любой стопки.'));
      setControls('idle');
      renderPriceChip();
      updatePickPanel();
      updateTurnbar();
      resetTimerFace();
      updateCoupAlert();
      if (remainingTotal() === 0) finishGame('exhaust', null);
    });
  }

  function openBluffChooser() {
    if (S.phase !== 'question' || S.bluff || S.players.length < 2 || S.coup) return;
    const actor = actorIndex();
    let html = '';
    S.players.forEach(function (p, i) {
      if (i === actor) return;
      html += '<button class="btn btn-bluff btn-sm" type="button" data-doubter="' + i + '">' +
        '<svg aria-hidden="true"><use href="#i-masks"/></svg>' + esc(p.name) + '</button>';
    });
    html += '<button class="btn btn-ghost btn-sm" type="button" data-doubter="-1">Отмена</button>';
    setHTML('bluff-chooser-btns', html);
    show($('bluff-chooser'), true);
    SFX.init(); SFX.bluff();
  }

  function declareBluff(doubterIndex) {
    if (S.phase !== 'question' || S.bluff) return;
    S.bluff = { doubter: doubterIndex };
    const actor = S.players[actorIndex()];
    const doubter = S.players[doubterIndex];
    setHTML('bluff-badge-text',
      '<b>' + esc(doubter.name) + '</b> кричит «НЕ ВЕРЮ!» игроку <b>' + esc(actor.name) + '</b>. ' +
      'Полный ответ — ' + fmtPts(S.current.points * 2) + ' отвечающему и −1 балл крикуну. ' +
      'Любой другой исход — ' + fmtPts(S.current.points) + ' забирает крикун.');
    show($('bluff-badge'), true);
    show($('bluff-chooser'), false);
    buildRubric();
    setControls('question');
    updateTurnbar();
    SFX.bluff();
    showBanner('Не верю! Ставка сделана', 'bluff', '#i-masks');
    toast(doubter.name + ' не верит: ставка на блеф принята.');
    logChron('bluff', '<b>' + esc(doubter.name) + '</b> кричит <i>«Не верю!»</i> против <b>' + esc(actor.name) +
      '</b>. Полный ответ удвоит баллы, иначе карта уйдёт крикуну.');
  }

  /* ==========================================================================
     12. ОТКРЫТИЕ ОТВЕТА, ОЦЕНИВАНИЕ, ПЕРЕХВАТ, ПЕРЕВОРОТ
     ========================================================================== */

  function flipCard() {
    if (S.phase !== 'question') return;
    S.phase = 'answer';
    pauseTimer(false);
    timer.userPaused = false;
    renderTimerFace();
    $('card-inner').classList.add('is-flipped');
    SFX.flip();
    buildRubric();
    setControls('answer');
    updateNumbersNote();
    const max = cardMax();
    setHintText(S.coup
      ? 'Переворот: зачтите все ' + max + ' ' + plural(max, 'тезис', 'тезиса', 'тезисов') + ' — или престол ускользнёт.'
      : isCompanion()
        ? 'Зачитайте ответ и тезисы вслух, затем начислите баллы.'
        : max === 1
          ? 'Сверьте точный факт и оцените ответ.'
          : 'Отметьте, сколько тезисов раскрыл игрок — от 0 до ' + max + '.');
  }

  function addMistake(card, name, level, max) {
    let entry = null;
    for (let i = 0; i < S.mistakes.length; i++) {
      if (S.mistakes[i].card.id === card.id) { entry = S.mistakes[i]; break; }
    }
    if (!entry) {
      entry = { card: card, max: max, tries: [] };
      S.mistakes.push(entry);
    }
    entry.tries.push({ name: name, level: level });
  }

  function onTimeout() {
    if (S.phase !== 'question') return;
    S.phase = 'busy';
    const index = actorIndex();
    const player = S.players[index];
    const max = cardMax();

    $('card-inner').classList.add('is-flipped');
    show($('timeout-badge'), true);
    SFX.timeout();

    player.attempts++;
    player.streak = 0;
    player.critMax += max;
    addMistake(S.current, player.name, 0, max);
    scorePop(index, 0, 'zero');
    flashCard('bad');
    logChron('timeout', 'Время истекло: <b>' + esc(player.name) + '</b> не успевает раскрыть карту №' + S.current.id + ' — 0 баллов, серия прервана.');

    if (S.coup) {
      updateScoreboard();
      setControls('busy');
      setHintText('Время вышло — переворот провален.');
      const session = S.session;
      setTimeout(function () { if (session === S.session) resolveCoup(0, max); }, 900);
      return;
    }

    let bluffCaught = false;
    if (S.bluff) {
      const doubter = S.players[S.bluff.doubter];
      const gain = S.current.points;
      doubter.score += gain;
      doubter.bluffWins++;
      player.bluffLosses++;
      scorePop(S.bluff.doubter, gain, 'bonus');
      logChron('bluff', 'Время вышло — <b>' + esc(doubter.name) + '</b> был прав в недоверии и забирает ' + fmtPts(gain) + ' себе.');
      showBanner('Блеф раскрыт: +' + fmtNum(gain) + ' крикуну', 'bluff', '#i-masks');
      SFX.bluffWin();
      S.bluff = null;
      bluffCaught = true;
    }

    updateScoreboard();
    setControls('busy');
    setHintText('Время вышло!');
    updateNumbers();

    const session = S.session;
    setTimeout(function () {
      if (session !== S.session) return;
      if (!bluffCaught && S.players.length >= 2 && S.interceptor === null) enterOffer(S.active);
      else endTurn(index);
    }, 950);
  }

  function updateCoupAlert() {
    const required = coupRequired();
    const alert = $('coup-alert');
    if (!alert) return;
    alert.hidden = !(required || S.coupPending);
    if (required) {
      const player = S.players[S.active];
      const gap = S.target - player.score;
      setHTML('coup-alert-text',
        '<b>' + esc(player.name) + '</b> ведёт с ' + fmtNum(player.score) + ' ' + pointsWord(player.score) +
        ' — до престола всего ' + fmtNum(gap) + '. По уставу лидер обязан рискнуть: карта из стопки ' +
        '<b>IV. Причины и последствия</b>, максимум без подсказок и вето. Успех — мгновенная победа. ' +
        'Провал — счёт падает до уровня ближайшего соперника.');
      if (S.phase === 'idle') {
        setHintText(isCompanion()
          ? 'Лидер обязан объявить Дворцовый переворот — нажмите кнопку ниже.'
          : 'Лидер обязан объявить Дворцовый переворот — обычные стопки закрыты.');
      }
    } else if (S.coupPending) {
      setHTML('coup-alert-text', 'Переворот объявлен. Тяните бумажную карту из стопки <b>IV. Причины и последствия</b> и нажмите её номер на панели. Нужен максимум — без подсказок и вето.');
    }
    setControls(S.phase);
    updatePickPanel();
  }

  function startCoup() {
    if (S.coupPending || !coupRequired()) return;
    SFX.init();
    if (isCompanion()) {
      S.coupPending = true;
      SFX.coup();
      logChron('coup', '<b>' + esc(S.players[S.active].name) + '</b> объявляет <i>Дворцовый переворот</i>. Тяните бумажную карту из стопки IV и нажмите её номер.');
      setHintText('Переворот объявлен: тяните карту из стопки IV и нажмите её номер.');
      updateCoupAlert();
      updateNumbersNote();
      showBanner('Переворот: тяните карту стопки IV', 'coup', '#i-coup');
      $('numbers-panel').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    drawCard('causes', { coup: true });
  }

  function resolveCoup(level, max) {
    const index = S.active;
    const player = S.players[index];
    const cardId = S.current.id;

    player.attempts++;
    player.critEarned += level;
    player.critMax += max;
    S.coup = false;
    S.coupPending = false;
    S.bluff = null;
    S.fateCard = false;

    if (level >= max) {
      player.correct++;
      player.fullAnswers++;
      player.coupWins++;
      if (S.current.cent >= 18) player.modernAnswers++;
      SFX.coup(); SFX.fanfare();
      showBanner('Переворот удался! Престол взят', 'coup', '#i-coup');
      logChron('coup', '<i>Дворцовый переворот удался!</i> <b>' + esc(player.name) +
        '</b> раскрывает карту №' + cardId + ' на максимум и берёт престол — мгновенная победа.');
      updateScoreboard();
      finishGame('coup', player);
      return;
    }

    const rivals = S.players.filter(function (p, i) { return i !== index; }).map(function (p) { return p.score; });
    const nearest = rivals.length ? Math.max.apply(null, rivals) : 0;
    const before = player.score;
    player.score = Math.min(player.score, nearest);
    player.streak = 0;
    if (level > 0) player.partialAnswers++;
    addMistake(S.current, player.name, level, max);

    SFX.bad();
    flashCard('bad');
    showBanner('Переворот провален: власть потеряна', 'coup', '#i-coup');
    logChron('coup', '<i>Переворот провален.</i> <b>' + esc(player.name) + '</b> раскрыл лишь ' + level +
      ' из ' + max + ' тезисов карты №' + cardId + '. Счёт падает с ' + fmtNum(before) +
      ' до уровня ближайшего соперника — ' + fmtNum(player.score) + '.');
    toast('Переворот провален: ' + player.name + ' теряет лидерство (' + fmtNum(before) + ' → ' + fmtNum(player.score) + ').');
    updateScoreboard();
    setControls('busy');

    const session = S.session;
    setTimeout(function () {
      if (session !== S.session) return;
      if (remainingTotal() === 0) { finishGame('exhaust', null); return; }
      endTurn(index);
    }, 1500);
  }

  function gradeAnswer(level) {
    if (S.phase !== 'answer' || !S.current) return;
    const max = cardMax();
    level = clamp(level | 0, 0, max);
    S.phase = 'busy';
    resetTimerFace();

    if (S.coup) { resolveCoup(level, max); return; }

    const index = actorIndex();
    const player = S.players[index];
    const card = S.current;
    const cat = CATEGORIES[card.category];
    const basePrice = card.points;
    const hintUsed = S.hintUsed;

    let award = awardFor(level, max, hintUsed);
    let bluffDoubled = false;
    let bluffCaught = false;

    player.attempts++;
    player.critEarned += level;
    player.critMax += max;

    /* Ставка «Не верю!»: полный ответ → базовая цена ×2; иначе карта уходит крикуну. */
    const bluff = S.bluff;
    if (bluff) {
      const doubter = S.players[bluff.doubter];
      if (level === max) {
        award = basePrice * 2;
        bluffDoubled = true;
        player.bluffDefends++;
        const before = doubter.score;
        doubter.score = Math.max(0, doubter.score - BALANCE.BLUFF_PENALTY);
        const lost = before - doubter.score;
        scorePop(bluff.doubter, -lost, 'penalty');
        logChron('bluff', '<b>' + esc(player.name) + '</b> дал полный ответ — <i>удвоенные баллы ' +
          fmtPts(award) + '</i>! <b>' + esc(doubter.name) + '</b> теряет ' + fmtPts(lost) + ' за напрасное недоверие.');
        showBanner('Блеф отбит: двойные баллы!', 'bluff', '#i-masks');
        SFX.bluffWin();
      } else {
        award = 0;
        bluffCaught = true;
        doubter.score += basePrice;
        doubter.bluffWins++;
        player.bluffLosses++;
        scorePop(bluff.doubter, basePrice, 'bonus');
        logChron('bluff', level === 0
          ? '<b>' + esc(doubter.name) + '</b> подловил соперника на блефе: ответ неверен, крикун забирает ' + fmtPts(basePrice) + ' за карту №' + card.id + ' себе.'
          : '<b>' + esc(doubter.name) + '</b> был прав: ответ неполный (' + level + ' из ' + max + '), карта уходит крикуну — ' + fmtPts(basePrice) + '.');
        showBanner('Ставка сыграла: +' + fmtNum(basePrice) + ' крикуну', 'bluff', '#i-masks');
        SFX.bluffWin();
      }
      S.bluff = null;
    }

    const fullAnswer = level === max && award > 0;
    const streakAllowed = !hintUsed;
    const successForStreak = level >= max - 1 && award > 0 && streakAllowed;
    let combo = false;
    let fateBonus = false;

    if (award > 0) {
      player.correct++;
      if (level === max) player.fullAnswers++; else player.partialAnswers++;
      player.score += award;
      player.catPoints[card.category] += award;
      if (card.cent >= 18) player.modernAnswers++;
      if (S.interceptor !== null) player.interceptWins++;

      if (successForStreak) {
        player.streak++;
        player.maxStreak = Math.max(player.maxStreak, player.streak);
        if (player.streak >= BALANCE.COMBO_LEN) {
          player.streak = 0;
          player.score += BALANCE.COMBO_BONUS;
          player.combos++;
          combo = true;
          SFX.streak();
          showBanner('Полководческая серия! +1 балл', '', '#i-crown');
          scorePop(index, BALANCE.COMBO_BONUS, 'bonus');
          toast('Полководческая серия! ' + player.name + ' получает +1 бонусный балл.');
          logChron('combo', '<i>Полководческая серия!</i> <b>' + esc(player.name) +
            '</b> трижды подряд раскрыл ответ почти сполна — +1 бонусный балл.');
        }
      } else {
        player.streak = 0;
      }

      /* «Вызов судьбы»: +1 балл только за полный ответ на карте стопки III или IV. */
      if (S.fateCard && level === max && BALANCE.FATE_CATEGORIES.indexOf(card.category) !== -1) {
        player.score += BALANCE.FATE_BONUS;
        player.fateBonus += BALANCE.FATE_BONUS;
        fateBonus = true;
        SFX.fate();
        showBanner('За отвагу полководца! +1 балл', 'fate', '#i-dice');
        scorePop(index, BALANCE.FATE_BONUS, 'bonus');
        toast('За отвагу полководца: ' + player.name + ' получает +1 балл.');
        logChron('fate', '<i>За отвагу полководца!</i> <b>' + esc(player.name) +
          '</b> полностью раскрыл сложную карту стопки ' + esc(cat.num) + ', доверенную жребию, — <i>+1 балл</i>.');
      }

      if (fullAnswer) SFX.good(max); else SFX.partial();
      scorePop(index, award, 'score');
      flashCard('good');

      const levelText = max === 1
        ? 'точный факт назван'
        : 'раскрыто ' + level + ' из ' + max + ' ' + plural(max, 'тезис', 'тезиса', 'тезисов');
      logChron(fullAnswer ? 'good' : 'part',
        '<b>' + esc(player.name) + '</b> — ' + levelText + ' по карте №' + card.id +
        ' («' + esc(cat.num + '. ' + cat.title) + '»): <i>+' + fmtPts(award) + '</i>' +
        (bluffDoubled ? ' (удвоено за отбитый блеф)' : '') +
        (hintUsed ? ' с учётом подсказки, серия сгорела' : '') + '.' +
        (successForStreak ? '' : ' Серия прервана.'));
      setHintText('Зачтено: ' + fmtPts(award + (fateBonus ? BALANCE.FATE_BONUS : 0) + (combo ? BALANCE.COMBO_BONUS : 0)) +
        (combo ? ' + серия' : '') + (fateBonus ? ' + отвага' : '') + '.');
    } else {
      player.streak = 0;
      addMistake(card, player.name, level, max);
      SFX.bad();
      scorePop(index, 0, 'zero');
      flashCard('bad');
      logChron('bad', '<b>' + esc(player.name) + '</b> не раскрывает карту №' + card.id +
        ' («' + esc(cat.num + '. ' + cat.title) + '»): 0 баллов' +
        (bluffCaught ? ' (ставка ушла крикуну)' : (hintUsed ? ' (подсказка обнулила частичный ответ)' : '')) +
        '. Серия прервана.');
      setHintText('0 баллов.' + (bluffCaught ? ' Стоимость карты забрал усомнившийся.' : ''));
    }

    S.fateCard = false;
    updateScoreboard();
    setControls('busy');
    updateNumbers();

    const session = S.session;
    const wait = (combo || fateBonus || bluffDoubled || bluffCaught) ? 1450 : 820;

    if (award > 0) {
      setTimeout(function () {
        if (session !== S.session) return;
        if (player.score >= S.target) { finishGame('target', player); return; }
        if (remainingTotal() === 0) { finishGame('exhaust', null); return; }
        endTurn(index);
      }, wait);
    } else if (!bluffCaught && S.players.length >= 2 && S.interceptor === null) {
      setTimeout(function () {
        if (session !== S.session) return;
        enterOffer(S.active);
      }, 620);
    } else {
      setTimeout(function () {
        if (session !== S.session) return;
        if (remainingTotal() === 0) { finishGame('exhaust', null); return; }
        endTurn(index);
      }, wait);
    }
  }

  function enterOffer(fromIndex) {
    if (remainingTotal() === 0 && !S.current) { finishGame('exhaust', null); return; }
    S.phase = 'offer';
    S.offerFrom = fromIndex;
    $('card-inner').classList.remove('is-flipped');
    show($('timeout-badge'), false);
    const next = (fromIndex + 1) % S.players.length;
    const max = cardMax();
    setText('intercept-text', S.players[next].name + ', перехватите ход! Раскройте ' +
      (max === 1 ? 'точный факт' : max + ' ' + plural(max, 'тезис', 'тезиса', 'тезисов')) +
      ' этой карты и заберите до ' + fmtPts(effectiveMax()) + ' себе.');
    setControls('offer');
    SFX.offer();
    updateTurnbar();
    resetTimerFace();
    updateNumbersNote();
    setHintText('Перехват хода: следующий игрок может ответить на эту же карту или спасовать.');
    logChron('intercept', 'Право перехвата: <b>' + esc(S.players[next].name) + '</b> может взять карту №' + S.current.id + ' себе.');
  }

  function acceptIntercept() {
    if (S.phase !== 'offer') return;
    S.interceptor = (S.offerFrom + 1) % S.players.length;
    const player = S.players[S.interceptor];
    player.intercepts++;
    S.phase = 'question';
    $('card-inner').classList.remove('is-flipped');
    setControls('question');
    updateTurnbar();
    updateScoreboard();
    updateNumbersNote();
    SFX.draw();
    setHintText(player.name + ' отвечает на перехвате. Максимум — ' + fmtPts(effectiveMax()) + '.');
    logChron('intercept', '<b>' + esc(player.name) + '</b> перехватывает ход и берётся за ту же карту №' + S.current.id + '.');
    if (S.timerMode > 0) startTimer(S.timerMode); else resetTimerFace();
  }

  function passIntercept() {
    if (S.phase !== 'offer') return;
    const from = S.offerFrom;
    const next = (from + 1) % S.players.length;
    S.phase = 'busy';
    setControls('busy');
    setHintText('Пас. Ход переходит дальше.');
    logChron('pass', '<b>' + esc(S.players[next].name) + '</b> пасует — перехват не состоялся.');
    if (remainingTotal() === 0) { finishGame('exhaust', null); return; }
    endTurn(from);
  }

  function endTurn(fromIndex) {
    S.phase = 'busy';
    setControls('busy');
    flyCardOut(function () {
      S.current = null;
      S.active = (fromIndex + 1) % S.players.length;
      S.turn++;
      S.interceptor = null;
      S.offerFrom = null;
      S.phase = 'idle';
      S.hintUsed = false;
      S.fateCard = false;
      S.bluff = null;
      S.coup = false;
      S.coupPending = false;
      S.fateCat = null;

      show($('card-placeholder'), true);
      show($('bluff-badge'), false);
      tickVetoCooldown(S.active);

      const player = S.players[S.active];
      const ph = TEXT.placeholder[S.mode];
      setPlaceholder(ph.title, S.solo
        ? 'Продолжайте тренировку — тяните следующую карту.'
        : player.name + ', ваш ход — ' + (isCompanion() ? 'нажмите номер бумажной карты.' : 'вытяните карту из любой стопки.'));
      setHintText(player.name + ', ' + (isCompanion()
        ? 'нажмите номер вытянутой бумажной карты.'
        : 'вытяните карту из любой стопки.'));

      renderPriceChip();
      setControls('idle');
      updatePickPanel();
      updateTurnbar();
      updateScoreboard();
      resetTimerFace();
      updateCoupAlert();

      if (remainingTotal() === 0) finishGame('exhaust', null);
    });
  }

  /* ==========================================================================
     13. ФИНАЛ: ГРАМОТЫ, ЧИНЫ, УКАЗЫ, ОШИБКИ
     ========================================================================== */

  function checkCharters() {
    const results = [];
    S.players.forEach(function (p) {
      if (!S.chartersOn || !p.charter) { results.push({ player: p, ok: false, none: true }); return; }
      const ok = p.charter.check(p, S.players);
      p.charterDone = ok;
      if (ok) {
        p.charterBonus = BALANCE.CHARTER_BONUS;
        p.score += BALANCE.CHARTER_BONUS;
        logChron('charter', 'Тайная грамота <b>' + esc(p.name) + '</b> «<i>' + esc(p.charter.title) +
          '</i>» выполнена: <i>+3 балла</i> в финале.');
      } else {
        logChron('charter', 'Тайная грамота <b>' + esc(p.name) + '</b> «<i>' + esc(p.charter.title) + '</i>» осталась невыполненной.');
      }
      results.push({ player: p, ok: ok, none: false });
    });
    return results;
  }

  function renderCharterResults(results) {
    const any = results.some(function (r) { return !r.none; });
    show($('victory-charters'), any);
    if (!any) return;
    setHTML('victory-charters-list', results.map(function (r) {
      if (r.none) return '';
      const p = r.player;
      return '<div class="charter-row' + (r.ok ? ' is-done' : '') + '">' +
        '<span class="charter-seal"><svg aria-hidden="true"><use href="#' + (p.charter.icon || 'i-seal') + '"/></svg></span>' +
        '<span class="charter-txt"><b>' + esc(p.name) + ' — «' + esc(p.charter.title) + '»</b>' +
        '<span>' + esc(clean(p.charter.desc)) + '</span></span>' +
        '<span class="charter-res ' + (r.ok ? 'is-ok' : 'is-no') + '">' + (r.ok ? '+3 балла' : 'не выполнена') + '</span>' +
        '</div>';
    }).join(''));
  }

  function renderMistakes() {
    const count = S.mistakes.length;
    setText('mistakes-label', 'Работа над ошибками (' + count + ')');
    const list = $('mistakes-list');
    if (!count) {
      list.innerHTML = '<p class="mistake-none">Ни одной ошибки — все тезисы раскрыты. Летописцы довольны.</p>';
      return;
    }
    list.innerHTML = S.mistakes.map(function (entry) {
      const card = entry.card;
      const cat = CATEGORIES[card.category];
      const who = entry.tries.map(function (t) {
        return esc(t.name) + ' — раскрыто ' + t.level + ' из ' + entry.max;
      }).join('; ');
      return '<div class="mistake-item">' +
        '<div class="mistake-top"><span>Карта №' + card.id + '</span>' +
        '<span>' + esc(cat.num + '. ' + cat.title) + '</span>' +
        '<span>' + esc(clean(card.era)) + '</span></div>' +
        '<p class="mistake-q">' + esc(clean(card.question)) + '</p>' +
        '<p class="mistake-a">Ответ: ' + esc(clean(card.answer)) + '</p>' +
        '<p class="mistake-who">' + who + '</p>' +
        '</div>';
    }).join('');
  }

  function renderStatsTable(host, highlightName) {
    const sorted = S.players.slice().sort(function (a, b) {
      return b.score - a.score || accuracyOf(b) - accuracyOf(a);
    });
    let html = '<table class="stats-table"><thead><tr>' +
      '<th>Участник и чин</th><th>Баллы</th><th>Точность</th><th>Тезисы</th><th>Серия</th><th>Тактика</th>' +
      '</tr></thead><tbody>';

    sorted.forEach(function (p, i) {
      const acc = accuracyOf(p);
      const crit = critRateOf(p);
      const rank = rankFor(p);
      const accClass = acc >= 70 ? 'is-high' : acc >= 50 ? 'is-mid' : 'is-low';
      const best = bestCategoryOf(p);
      html += '<tr' + (p.name === highlightName ? ' class="is-winner"' : '') + '>' +
        '<td><div class="stats-name"><span class="stats-place p' + (i + 1) + '">' + (i + 1) + '</span>' +
        '<span><b>' + esc(p.name) + '</b><span>' + esc(rank.title) + '</span></span></div></td>' +
        '<td><span class="stats-score">' + fmtNum(p.score) + '</span>' +
        '<span class="acc-sub">из ' + S.target + (best ? ' · ' + esc(CATEGORIES[best.key].short) + ' ' + fmtNum(best.points) : '') + '</span></td>' +
        '<td><span class="acc-value">' + (p.attempts ? acc + '%' : '—') + '</span>' +
        '<div class="acc-bar ' + accClass + '"><i style="width:' + acc + '%"></i></div>' +
        '<span class="acc-sub">' + p.correct + ' из ' + p.attempts + ' · полных ' + p.fullAnswers + '</span></td>' +
        '<td><span class="acc-value">' + (p.critMax ? crit + '%' : '—') + '</span>' +
        '<span class="acc-sub">' + p.critEarned + ' / ' + p.critMax + '</span></td>' +
        '<td><span class="stats-score">' + p.maxStreak + '</span>' +
        '<span class="acc-sub">серий ' + p.combos + '</span></td>' +
        '<td><div class="stats-tools">' +
        '<span title="Вето"><svg aria-hidden="true"><use href="#i-shield"/></svg>' + p.vetoUses + '</span>' +
        '<span title="Подсказки"><svg aria-hidden="true"><use href="#i-lamp"/></svg>' + p.hintUses + '</span>' +
        '<span title="Перехваты (успешных ' + p.interceptWins + ')"><svg aria-hidden="true"><use href="#i-swords"/></svg>' + p.intercepts + '</span>' +
        '<span title="Вызовы судьбы (бонус ' + p.fateBonus + ')"><svg aria-hidden="true"><use href="#i-dice"/></svg>' + p.fateUses + '</span>' +
        '<span title="Блеф: разоблачено ' + p.bluffWins + ', отбито ' + p.bluffDefends + '"><svg aria-hidden="true"><use href="#i-masks"/></svg>' + p.bluffWins + '</span>' +
        '<span title="Перевороты (успешных ' + p.coupWins + ')"><svg aria-hidden="true"><use href="#i-coup"/></svg>' + p.coups + '</span>' +
        '</div></td>' +
        '</tr>';
    });

    html += '</tbody></table>';
    host.innerHTML = html;
  }

  function finishGame(trigger, player) {
    S.phase = 'over';
    S.exists = false;
    stopTimerInterval();
    WakeLock.release();

    const wrap = $('card-3d');
    wrap.hidden = true;
    wrap.classList.remove('is-dealing', 'is-leaving', 'is-good', 'is-bad', 'is-coup');
    $('card-inner').classList.remove('is-flipped');
    setControls('over');
    show($('coup-alert'), false);
    show($('bluff-badge'), false);
    show($('bluff-chooser'), false);
    S.bluff = null; S.coup = false; S.coupPending = false; S.fateCat = null; S.fateCard = false;
    updatePickPanel();

    const charterResults = checkCharters();
    renderCharterResults(charterResults);
    updateScoreboard();
    updateTurnbar();

    const sorted = S.players.slice().sort(function (a, b) {
      return b.score - a.score || accuracyOf(b) - accuracyOf(a);
    });

    let overline, title, sub, phSub, winner = null;

    if (trigger === 'coup') {
      winner = player;
      overline = 'Дворцовый переворот удался';
      title = player.name;
      sub = 'Престол взят одним дерзким ходом: карта раскрыта на максимум без подсказок. ' +
        fmtNum(player.score) + ' ' + pointsWord(player.score) + ' и мгновенная победа!';
      phSub = player.name + ' совершил дворцовый переворот и победил.';
      setHintText('Дворцовый переворот удался — ' + player.name + ' победил!');
    } else {
      const top = sorted[0].score;
      const leaders = sorted.filter(function (p) { return p.score === top; });
      overline = trigger === 'target'
        ? (S.solo ? 'Соло-тренировка завершена' : 'Победа в дуэли')
        : 'Колода исчерпана';
      if (leaders.length === 1) {
        winner = leaders[0];
        title = winner.name;
        sub = trigger === 'target'
          ? fmtNum(winner.score) + ' ' + pointsWord(winner.score) + ' — цель в ' + S.target + ' взята. Тайные грамоты проверены, чин присвоен.'
          : 'Все карты сыграны. Лидер табло — ' + winner.name + ' (' + fmtNum(top) + '). Тайные грамоты проверены.';
        phSub = winner.name + ' побеждает со счётом ' + fmtNum(winner.score) + '.';
        if (trigger === 'target' && player && winner !== player) {
          logChron('win', 'Тайные грамоты изменили исход: после начисления бонусов лидирует <b>' + esc(winner.name) + '</b>.');
        }
      } else {
        title = 'Ничья';
        sub = leaders.map(function (p) { return p.name; }).join(' и ') + ' делят первое место (' + fmtNum(top) + ').';
        phSub = 'Ничья: ' + leaders.map(function (p) { return p.name; }).join(' и ') + '.';
      }
      setHintText(trigger === 'target' ? 'Цель партии взята — партия завершена.' : 'Колода исчерпана — партия завершена.');
    }

    S.winner = winner;
    show($('card-placeholder'), true);
    setPlaceholder('Партия завершена', phSub);

    setText('victory-over', overline);
    setText('victory-title', title);
    setText('victory-sub', sub);

    const rankBox = $('victory-rank');
    rankBox.hidden = false;
    if (winner) {
      const rank = rankFor(winner);
      setText('rank-over', S.solo ? 'Чин за тренировку' : 'Чин победителя');
      setText('rank-title', rank.title);
      setText('rank-class', rank.class);
      setText('rank-desc', rank.desc + ' Точность: ' + accuracyOf(winner) + '%, раскрыто тезисов: ' + critRateOf(winner) + '%.');
      logChron('win', '<b>' + esc(winner.name) + '</b> венчает дуэль со счётом ' + fmtNum(winner.score) +
        '. Присвоен чин: <i>' + esc(rank.title) + '</i>.');
    } else {
      setText('rank-over', 'Итог дуэли');
      setText('rank-title', 'Чин не присвоен');
      setText('rank-class', 'Ничья в дуэли');
      setText('rank-desc', 'Соперники разделили первое место — Табель о рангах ждёт нового претендента.');
      logChron('win', 'Дуэль завершена ничьёй. Чин не присвоен.');
    }

    show($('decree-zone'), S.decreesOn && !!winner);
    show($('decree-box'), false);
    show($('btn-decree'), true);
    S.lastDecree = -1;

    renderMistakes();
    $('mistakes-toggle').setAttribute('aria-expanded', 'false');
    renderStatsTable($('victory-stats'), winner ? winner.name : null);

    openModal('modal-victory');
    SFX.fanfare();
    launchConfetti();
  }

  function readDecree() {
    if (!S.winner) return;
    let index, guard = 0;
    do {
      index = Math.floor(Math.random() * TSAR_DECREES.length);
      guard++;
    } while (index === S.lastDecree && TSAR_DECREES.length > 1 && guard < 20);
    S.lastDecree = index;

    const decree = TSAR_DECREES[index];
    const type = DECREE_TYPES[decree.type] || DECREE_TYPES.trial;
    const typeEl = $('decree-type');
    typeEl.textContent = type.label;
    typeEl.className = 'decree-type' + (type.cls ? ' ' + type.cls : '');
    setText('decree-title', clean(decree.title));
    setText('decree-text', clean(decree.text));

    const box = $('decree-box');
    box.hidden = false;
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';
    show($('btn-decree'), false);
    SFX.decree();
    logChron('win', 'Зачитан Царский указ «<i>' + esc(clean(decree.title)) + '</i>» (' + type.label.toLowerCase() + ').');

    if (decree.boon) {
      S.boon = {
        name: S.winner.name,
        firstTurn: !!decree.boon.firstTurn,
        vetoFree: !!decree.boon.vetoFree
      };
      toast('Царская милость запомнена для следующей партии.');
    }
  }

  /* ==========================================================================
     14. МОДАЛЬНЫЕ ОКНА И КОНФЕТТИ
     ========================================================================== */

  const modalState = {};

  function openModal(id) {
    const modal = $(id);
    if (!modal) return;
    const rec = modalState[id] || (modalState[id] = { last: null, paused: false });
    rec.last = document.activeElement;
    rec.paused = false;
    if (S.screen === 'game' && S.phase === 'question' && timer.interval && !timer.userPaused) {
      pauseTimer(false);
      rec.paused = true;
    }
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    const focusTarget = qs('.modal-close', modal) || qs('button', modal);
    if (focusTarget) setTimeout(function () { focusTarget.focus(); }, 60);
  }

  function closeModal(id) {
    const modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    const anyOpen = ['modal-victory', 'modal-stats', 'modal-era-battle', 'modal-multiplayer', 'modal-charter']
      .some(function (other) { const el = $(other); return el && !el.hidden; });
    if (!anyOpen) document.body.style.overflow = '';
    if (id === 'modal-victory') stopConfetti();
    const rec = modalState[id];
    if (rec) {
      if (rec.paused && S.screen === 'game' && S.phase === 'question' && !timer.userPaused) unpauseTimer();
      rec.paused = false;
      if (rec.last && rec.last.focus) rec.last.focus();
    }
  }

  function trapFocus(container, event) {
    const focusable = qsa('button, input, select, a[href], [tabindex]:not([tabindex="-1"])', container)
      .filter(function (el) { return el.offsetParent !== null && !el.disabled; });
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  let charterModal = null;

  function ensureCharterModal() {
    if (charterModal) return charterModal;
    charterModal = document.createElement('div');
    charterModal.className = 'modal';
    charterModal.id = 'modal-charter';
    charterModal.hidden = true;
    charterModal.setAttribute('role', 'dialog');
    charterModal.setAttribute('aria-modal', 'true');
    charterModal.innerHTML =
      '<div class="modal-backdrop" data-charter-close></div>' +
      '<div class="modal-dialog modal-narrow">' +
        '<button class="modal-close" type="button" data-charter-close aria-label="Скрыть грамоту">' +
          '<svg aria-hidden="true"><use href="#i-close"/></svg></button>' +
        '<svg class="modal-crown" aria-hidden="true"><use href="#i-seal"/></svg>' +
        '<span class="modal-badge">Тайно: не показывайте соперникам</span>' +
        '<h3 class="modal-title modal-title-sm" id="charter-title">Грамота</h3>' +
        '<p class="modal-sub" id="charter-owner"></p>' +
        '<div class="mp-fact">' +
          '<span class="mp-fact-cap"><svg aria-hidden="true"><use href="#i-seal"/></svg>Условие грамоты</span>' +
          '<p id="charter-desc"></p>' +
        '</div>' +
        '<div class="mp-fact">' +
          '<span class="mp-fact-cap"><svg aria-hidden="true"><use href="#i-chart"/></svg>Текущий прогресс</span>' +
          '<p id="charter-progress"></p>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-primary" type="button" data-charter-close>' +
            '<svg aria-hidden="true"><use href="#i-lock"/></svg>Скрыть грамоту</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(charterModal);
    charterModal.addEventListener('click', function (e) {
      if (e.target.closest('[data-charter-close]')) closeModal('modal-charter');
    });
    return charterModal;
  }

  function showCharter(player) {
    ensureCharterModal();
    setText('charter-title', '«' + player.charter.title + '»');
    setText('charter-owner', player.name);
    setText('charter-desc', clean(player.charter.desc) + ' ' + clean(player.charter.hint || ''));
    const done = player.charter.check(player, S.players);
    setText('charter-progress', clean(player.charter.progress(player, S.players)) + ' ' +
      (done ? 'Условие выполнено — +3 балла в финале.' : 'Условие ещё не выполнено.'));
    openModal('modal-charter');
  }

  function initModals() {
    qsa('[data-close]').forEach(function (el) {
      el.addEventListener('click', function () {
        SFX.init(); SFX.ui();
        closeModal(el.dataset.close);
      });
    });

    $('btn-stats').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      const leader = S.players.slice().sort(function (a, b) { return b.score - a.score; })[0];
      setText('stats-sub', leader
        ? 'Режим: ' + TEXT.modeChip[S.mode] + '. Лидер — ' + leader.name + ' (' + fmtPts(leader.score) +
          '). Цель: ' + S.target + '. Сыграно карт: ' + S.drawn + ' из 32.'
        : 'Партия ещё не началась.');
      renderStatsTable($('stats-holder'), leader ? leader.name : null);
      openModal('modal-stats');
    });

    $('scoreboard').addEventListener('click', function (e) {
      const btn = e.target.closest('.badge-charter');
      if (!btn) return;
      const player = S.players[Number(btn.dataset.i)];
      if (!player || !player.charter) return;
      SFX.init(); SFX.charter();
      toast(player.name + ' тайно заглядывает в свою грамоту.');
      logChron('charter', '<b>' + esc(player.name) + '</b> подсматривает свою тайную грамоту.');
      showCharter(player);
    });

    $('btn-decree').addEventListener('click', readDecree);
    $('btn-decree-again').addEventListener('click', readDecree);

    $('mistakes-toggle').addEventListener('click', function () {
      const open = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', open ? 'false' : 'true');
      SFX.init(); SFX.ui();
    });

    $('btn-rematch').addEventListener('click', function () {
      closeModal('modal-victory');
      startGame(S.lastConfig);
    });

    $('btn-to-setup').addEventListener('click', function () {
      closeModal('modal-victory');
      showSetup();
      $('duel').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    });

    $('btn-multiplayer').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      openModal('modal-multiplayer');
    });
  }

  const confetti = { raf: 0, pieces: [], start: 0, active: false, lastSpawn: 0 };
  const confettiCanvas = $('confetti-canvas');
  const confettiCtx = confettiCanvas ? confettiCanvas.getContext('2d') : null;
  const CONFETTI_COLORS = ['#e8cf9a', '#c9a86a', '#a08145', '#f4ebd8', '#d99a2b', '#8e2f32', '#7d5ba6', '#8fc7b4', '#fff6dd'];

  function sizeConfetti() {
    if (!confettiCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    confettiCanvas.width = Math.floor(window.innerWidth * dpr);
    confettiCanvas.height = Math.floor(window.innerHeight * dpr);
    confettiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makePiece(x, y, vx, vy) {
    const r = Math.random();
    return {
      x: x, y: y, vx: vx, vy: vy,
      w: 5 + r * 7, h: 8 + r * 10,
      rot: Math.random() * 6.283, vr: (Math.random() - 0.5) * 0.26,
      sway: Math.random() * 6.283, phase: Math.random() * 6.283,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      shape: Math.random() < 0.22 ? 'circle' : (Math.random() < 0.3 ? 'ribbon' : 'rect')
    };
  }

  function launchConfetti() {
    if (!confettiCtx) return;
    stopConfetti();
    sizeConfetti();
    confetti.active = true;
    confetti.start = performance.now();
    confetti.lastSpawn = 0;
    const count = REDUCED ? 36 : 120;
    for (let i = 0; i < count; i++) {
      confetti.pieces.push(makePiece(
        Math.random() * window.innerWidth,
        -20 - Math.random() * window.innerHeight * 0.4,
        (Math.random() - 0.5) * 2,
        2 + Math.random() * 3
      ));
    }
    if (!REDUCED) {
      for (let i = 0; i < 34; i++) {
        confetti.pieces.push(makePiece(window.innerWidth * 0.1, window.innerHeight * 0.92, 2.5 + Math.random() * 4.5, -8 - Math.random() * 6));
        confetti.pieces.push(makePiece(window.innerWidth * 0.9, window.innerHeight * 0.92, -2.5 - Math.random() * 4.5, -8 - Math.random() * 6));
      }
    }
    confetti.raf = requestAnimationFrame(confettiLoop);
  }

  function confettiLoop(time) {
    if (!confetti.active) return;
    const elapsed = time - confetti.start;
    confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (!REDUCED && elapsed < 4200 && time - confetti.lastSpawn > 110 && confetti.pieces.length < 280) {
      confetti.lastSpawn = time;
      for (let i = 0; i < 5; i++) {
        confetti.pieces.push(makePiece(Math.random() * window.innerWidth, -20, (Math.random() - 0.5) * 2, 2 + Math.random() * 3));
      }
    }
    for (let i = confetti.pieces.length - 1; i >= 0; i--) {
      const p = confetti.pieces[i];
      p.vy += 0.16;
      p.vx *= 0.992;
      p.x += p.vx + Math.sin(p.sway + time * 0.003) * 0.6;
      p.y += p.vy;
      p.rot += p.vr;
      if (p.y > window.innerHeight + 50) { confetti.pieces.splice(i, 1); continue; }
      confettiCtx.save();
      confettiCtx.globalAlpha = Math.min(1, (window.innerHeight + 50 - p.y) / 140);
      confettiCtx.translate(p.x, p.y);
      confettiCtx.rotate(p.rot);
      confettiCtx.fillStyle = p.color;
      if (p.shape === 'circle') {
        confettiCtx.beginPath();
        confettiCtx.arc(0, 0, p.w / 2, 0, 6.2832);
        confettiCtx.fill();
      } else {
        const flutter = 0.45 + 0.55 * Math.abs(Math.sin(p.phase + time * 0.006));
        const height = p.shape === 'ribbon' ? p.w * 2.6 : p.h;
        confettiCtx.fillRect(-p.w / 2, -height * flutter / 2, p.w, height * flutter);
      }
      confettiCtx.restore();
    }
    if ((confetti.pieces.length === 0 && elapsed > 4400) || elapsed > 12000) { stopConfetti(); return; }
    confetti.raf = requestAnimationFrame(confettiLoop);
  }

  function stopConfetti() {
    confetti.active = false;
    if (confetti.raf) { cancelAnimationFrame(confetti.raf); confetti.raf = 0; }
    confetti.pieces = [];
    if (confettiCtx) confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  /* ==========================================================================
     15. КОДЕКС ДУЭЛИ — 6 КРУТЯЩИХСЯ КАРТОЧЕК
     ========================================================================== */

  function buildRules() {
    const grid = $('rules-grid');
    if (!grid) return;
    grid.innerHTML = RULES_CARDS.map(function (rule, i) {
      return '<div class="rule-card" data-i="' + i + '">' +
        '<button type="button" class="rule-inner" aria-pressed="false" ' +
        'aria-label="Правило ' + rule.num + '. ' + esc(rule.title) + '. Нажмите, чтобы развернуть свиток">' +
          '<span class="rule-face rule-front">' +
            '<span class="rule-crest">' +
              '<svg aria-hidden="true"><use href="#o-crest"/></svg>' +
              '<svg class="rule-crest-ico" aria-hidden="true"><use href="#' + rule.icon + '"/></svg>' +
            '</span>' +
            '<span class="rule-num">' + rule.num + '</span>' +
            '<span class="rule-title">' + esc(rule.title) + '</span>' +
            '<span class="rule-hint"><svg aria-hidden="true"><use href="#i-flip"/></svg>Нажмите, чтобы развернуть ↻</span>' +
          '</span>' +
          '<span class="rule-face rule-back">' +
            '<span class="rule-back-head"><span class="rule-back-num">' + rule.num + '</span>' +
            '<b>' + esc(rule.title) + '</b></span>' +
            '<span class="rule-text">' + cleanHTML(rule.text) + '</span>' +
            '<span class="rule-back-foot">Нажмите ещё раз, чтобы свернуть ↺</span>' +
          '</span>' +
        '</button>' +
        '</div>';
    }).join('');

    qsa('.rule-card', grid).forEach(function (card) {
      qs('.rule-inner', card).addEventListener('click', function () { flipRule(card); });
    });
    updateRulesAllLabel();
  }

  function flipRule(card, force) {
    const inner = qs('.rule-inner', card);
    const want = typeof force === 'boolean' ? force : !card.classList.contains('is-flipped');
    if (want === card.classList.contains('is-flipped')) return;
    card.classList.toggle('is-flipped', want);
    inner.setAttribute('aria-pressed', want ? 'true' : 'false');
    SFX.init(); SFX.paper();
    updateRulesAllLabel();
  }

  function updateRulesAllLabel() {
    const cards = qsa('.rule-card', $('rules-grid'));
    const opened = cards.filter(function (c) { return c.classList.contains('is-flipped'); }).length;
    setText('rules-all-label', cards.length && opened === cards.length ? 'Свернуть все' : 'Развернуть все');
  }

  function initRulesControls() {
    $('btn-rules-all').addEventListener('click', function () {
      const cards = qsa('.rule-card', $('rules-grid'));
      const opened = cards.filter(function (c) { return c.classList.contains('is-flipped'); }).length;
      const target = !(cards.length && opened === cards.length);
      SFX.init(); SFX.paper();
      cards.forEach(function (card, i) {
        setTimeout(function () { flipRule(card, target); }, REDUCED ? 0 : i * 85);
      });
    });
  }

  /* ==========================================================================
     16. ЭНЦИКЛОПЕДИЯ ЭПОХ
     ========================================================================== */

  let currentEpoch = 0;

  function fallbackArt(title, subtitle) {
    return '<div style="width:100%;height:100%;min-height:220px;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;' +
      'background:radial-gradient(120% 100% at 50% 0%,rgba(201,168,106,.16),transparent 70%),' +
      'linear-gradient(160deg,#242833,#15171d);border-radius:4px">' +
      '<svg viewBox="0 0 96 96" style="width:64px;height:64px;color:#c9a86a;opacity:.85" aria-hidden="true"><use href="#o-star"/></svg>' +
      '<b style="font:700 1.1rem/1.3 \'Cormorant Garamond\',serif;color:#e8cf9a">' + esc(title) + '</b>' +
      '<span style="font:600 .58rem/1.5 Montserrat,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#a08145">' +
      esc(subtitle || 'Иллюстрация эпохи') + '</span>' +
      '<svg viewBox="0 0 220 20" style="width:150px;height:14px;color:#a08145;opacity:.6" aria-hidden="true"><use href="#o-fleuron"/></svg>' +
      '</div>';
  }

  function buildEpochTabs() {
    const tabs = $('enc-tabs');
    if (!tabs) return;
    tabs.innerHTML = ENCYCLOPEDIA.map(function (epoch, i) {
      return '<button type="button" class="enc-tab' + (i === 0 ? ' is-active' : '') + '" role="tab" ' +
        'data-i="' + i + '" aria-selected="' + (i === 0 ? 'true' : 'false') + '">' +
        '<span class="enc-tab-num">' + epoch.num + '</span>' +
        '<span class="enc-tab-name">' + esc(epoch.short) + '</span>' +
        '<span class="enc-tab-years">' + esc(epoch.years) + '</span>' +
        '</button>';
    }).join('');

    tabs.addEventListener('click', function (e) {
      const tab = e.target.closest('.enc-tab');
      if (!tab) return;
      SFX.init(); SFX.paper();
      selectEpoch(Number(tab.dataset.i));
    });
  }

  function selectEpoch(index) {
    currentEpoch = clamp(index, 0, ENCYCLOPEDIA.length - 1);
    const epoch = ENCYCLOPEDIA[currentEpoch];

    qsa('.enc-tab', $('enc-tabs')).forEach(function (tab, i) {
      const on = i === currentEpoch;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    const img = $('enc-img');
    if (img) {
      const frame = img.parentNode;
      const old = qs('[data-art-fallback]', frame);
      if (old) old.remove();
      img.style.display = '';
      img.alt = clean(epoch.caption);
      img.onerror = function () {
        img.style.display = 'none';
        if (qs('[data-art-fallback]', frame)) return;
        const holder = document.createElement('div');
        holder.setAttribute('data-art-fallback', '1');
        holder.style.aspectRatio = '4 / 3';
        holder.innerHTML = fallbackArt(epoch.title, epoch.span);
        frame.appendChild(holder);
      };
      img.src = epoch.img;
    }
    setText('enc-caption', clean(epoch.caption));

    setText('enc-kicker', epoch.kicker);
    setText('enc-title', epoch.heading);
    setText('enc-lead', clean(epoch.lead));
    setHTML('enc-meta', (epoch.meta || []).map(function (m) {
      return '<span>' + esc(clean(m)) + '</span>';
    }).join(''));

    setHTML('enc-article', (epoch.article || []).map(function (block) {
      const text = cleanHTML(block.x);
      if (block.t === 'h') return '<h4>' + text + '</h4>';
      if (block.t === 'note') return '<p class="enc-note">' + text + '</p>';
      return '<p>' + text + '</p>';
    }).join(''));

    const quoteBox = $('enc-quote');
    if (epoch.quote) {
      quoteBox.hidden = false;
      setText('enc-quote-text', '«' + clean(epoch.quote.text) + '»');
      setText('enc-quote-src', clean(epoch.quote.source));
    } else {
      quoteBox.hidden = true;
    }

    setHTML('enc-persons', (epoch.persons || []).map(function (person) {
      const initials = person.name.split(/\s+/).map(function (w) { return w[0]; }).slice(0, 2).join('');
      return '<figure class="person-card">' +
        '<span class="person-photo">' +
          '<img src="' + esc(person.img) + '" alt="' + esc(person.name) + '" loading="lazy" ' +
          'data-initials="' + esc(initials) + '">' +
        '</span>' +
        '<span class="person-name">' + esc(person.name) + '</span>' +
        '<span class="person-years">' + esc(person.years) + '</span>' +
        '<span class="person-role">' + esc(clean(person.role)) + '</span>' +
        '</figure>';
    }).join(''));

    qsa('.person-photo img', $('enc-persons')).forEach(function (portrait) {
      portrait.onerror = function () {
        const holder = portrait.parentNode;
        const initials = portrait.dataset.initials || '•';
        holder.innerHTML = '<span style="display:grid;place-items:center;width:100%;height:100%;' +
          'background:radial-gradient(circle at 35% 30%,#3a2f1c,#1b1e26);' +
          'font:700 1.6rem/1 \'Cormorant Garamond\',serif;color:#e8cf9a">' + esc(initials) + '</span>';
      };
    });

    const trainBtn = $('btn-train-era');
    if (trainBtn) {
      trainBtn.innerHTML = '<svg aria-hidden="true"><use href="#i-grid"/></svg>Тренировать вопросы эпохи «' +
        esc(epoch.short) + '» (' + (epoch.cards || []).length + ')';
    }
  }

  function initEpochControls() {
    $('btn-train-era').addEventListener('click', function () {
      const epoch = ENCYCLOPEDIA[currentEpoch];
      catalog.era = epoch.key;
      catalog.cat = 'all';
      catalog.q = '';
      $('catalog-search').value = '';
      show($('catalog-search-clear'), false);
      renderCatalogFilters();
      renderCatalog();
      SFX.init(); SFX.ui();
      $('catalog').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
      toast('Каталог отфильтрован по эпохе «' + epoch.short + '»: ' + (epoch.cards || []).length + ' ' +
        plural((epoch.cards || []).length, 'карта', 'карты', 'карт') + '.');
    });
  }

  /* ==========================================================================
     17. ХРОНОЛОГИЧЕСКАЯ ЛЕНТА
     ========================================================================== */

  let timelineIndex = 0;

  function buildTimeline() {
    const scale = $('timeline-scale');
    const ruler = $('timeline-ruler');
    if (!scale) return;

    scale.innerHTML = TIMELINE.map(function (item, i) {
      return '<button type="button" class="tl-badge' + (i === 0 ? ' is-active' : '') + '" role="listitem" data-i="' + i + '">' +
        '<b>' + item.year + '</b><span>' + esc(item.title) + '</span></button>';
    }).join('');

    if (ruler) {
      const from = 862, to = 1917, span = to - from;
      ruler.innerHTML = TIMELINE.map(function (item) {
        const left = ((item.year - from) / span * 100).toFixed(2);
        return '<span style="position:absolute;left:' + left + '%;top:-4px;width:2px;height:12px;' +
          'border-radius:1px;background:rgba(232,207,154,.55);transform:translateX(-1px)"></span>';
      }).join('') +
        '<span style="position:absolute;left:0;top:10px;font:700 .6rem/1 Montserrat,sans-serif;color:#a08145">862</span>' +
        '<span style="position:absolute;right:0;top:10px;font:700 .6rem/1 Montserrat,sans-serif;color:#a08145">1917</span>';
    }

    scale.addEventListener('click', function (e) {
      const badge = e.target.closest('.tl-badge');
      if (!badge) return;
      SFX.init(); SFX.ui();
      selectTimeline(Number(badge.dataset.i));
    });

    selectTimeline(0);
  }

  function selectTimeline(index) {
    timelineIndex = clamp(index, 0, TIMELINE.length - 1);
    const item = TIMELINE[timelineIndex];
    qsa('.tl-badge', $('timeline-scale')).forEach(function (badge, i) {
      badge.classList.toggle('is-active', i === timelineIndex);
    });

    const epoch = ENCYCLOPEDIA.filter(function (e) { return e.key === item.eraKey; })[0];
    let html = '<span class="tl-year">' + item.year + ' г.</span>' +
      '<h3>' + esc(item.title) + '</h3>' +
      '<p>' + esc(clean(item.text)) + '</p>';
    if (epoch) {
      html += '<p style="margin-top:10px;font:600 .62rem/1.5 Montserrat,sans-serif;letter-spacing:.12em;' +
        'text-transform:uppercase;color:#a08145">Эпоха ' + epoch.num + ' • ' + esc(epoch.short) + '</p>';
    }
    if (item.cardId && CARD_BY_ID[item.cardId]) {
      html += '<button class="tl-link" type="button" data-card="' + item.cardId + '">' +
        '<svg aria-hidden="true"><use href="#i-grid"/></svg>Открыть карту №' + item.cardId + ' в каталоге</button>';
    }
    const detail = $('timeline-detail');
    detail.innerHTML = html;
    detail.style.animation = 'none';
    void detail.offsetWidth;
    detail.style.animation = '';

    const link = qs('.tl-link', detail);
    if (link) link.addEventListener('click', function () { focusCatalogCard(Number(link.dataset.card)); });
  }

  /* ==========================================================================
     18. КАТАЛОГ 32 КАРТ
     ========================================================================== */

  const catalog = { cat: 'all', era: null, q: '', answers: true };

  function renderCatalogFilters() {
    const host = $('catalog-filters');
    if (!host) return;
    let html = '<button type="button" class="filter-chip' + (catalog.cat === 'all' && !catalog.era ? ' is-active' : '') +
      '" data-cat="all">Все<b>32</b></button>';
    CATEGORY_ORDER.forEach(function (key) {
      const cat = CATEGORIES[key];
      html += '<button type="button" class="filter-chip' + (catalog.cat === key ? ' is-active' : '') +
        '" data-cat="' + key + '">' + esc(cat.num + '. ' + cat.short) + '<b>' + esc(cat.price) + '</b></button>';
    });
    if (catalog.era) {
      const epoch = ENCYCLOPEDIA.filter(function (e) { return e.key === catalog.era; })[0];
      if (epoch) {
        html += '<button type="button" class="filter-chip is-active" data-era-clear="1">' +
          'Эпоха: ' + esc(epoch.short) + ' ✕</button>';
      }
    }
    host.innerHTML = html;
  }

  function catalogList() {
    const query = catalog.q.trim().toLowerCase();
    const epoch = catalog.era ? ENCYCLOPEDIA.filter(function (e) { return e.key === catalog.era; })[0] : null;
    const allowed = epoch ? epoch.cards : null;

    return CARDS.filter(function (card) {
      if (catalog.cat !== 'all' && card.category !== catalog.cat) return false;
      if (allowed && allowed.indexOf(card.id) === -1) return false;
      if (!query) return true;
      const haystack = [
        card.question, card.answer, card.explanation, card.era,
        CATEGORIES[card.category].title, '№' + card.id,
        (card.theses || []).join(' ')
      ].join(' ').toLowerCase();
      return haystack.indexOf(query) !== -1;
    });
  }

  function renderCatalog() {
    const list = catalogList();
    const grid = $('catalog-grid');

    grid.innerHTML = list.map(function (card) {
      const cat = CATEGORIES[card.category];
      const masked = !catalog.answers;
      let answerBlock;
      if (Array.isArray(card.theses) && card.theses.length) {
        answerBlock = '<span class="cc-answer-cap">' + esc(cat.rubricTitle) + '</span>' +
          '<ol class="cc-theses">' + card.theses.map(function (text, i) {
            return '<li><b>' + (i + 1) + '</b><span>' + esc(clean(text)) + '</span></li>';
          }).join('') + '</ol>';
      } else {
        answerBlock = '<span class="cc-answer-cap">Ответ</span>' +
          '<p class="cc-answer-text">' + esc(clean(card.answer)) + '</p>';
      }
      return '<article class="catalog-card' + (masked ? ' is-masked' : '') + '" data-n="' + card.id + '" ' +
        'style="--cc-color:' + cat.color + '">' +
        '<div class="cc-head"><span class="cc-num">Карта №' + card.id + '</span>' +
        '<span class="cc-tags"><span class="cc-price">' + esc(cat.price) + '</span>' +
        '<span class="cc-cat">' + esc(cat.num + '. ' + cat.short) + '</span></span></div>' +
        '<p class="cc-question">' + esc(clean(card.question)) + '</p>' +
        '<span class="cc-era"><svg aria-hidden="true"><use href="#i-hourglass"/></svg>' + esc(clean(card.era)) + '</span>' +
        '<div class="cc-answer">' + answerBlock +
        '<p class="cc-explanation">' + esc(clean(card.explanation)) + '</p>' +
        '<button type="button" class="cc-cover" aria-label="Открыть ответ карты №' + card.id + '">' +
        '<svg aria-hidden="true"><use href="#i-lock"/></svg>Ответ скрыт<br>нажмите, чтобы открыть</button>' +
        '</div></article>';
    }).join('');

    qsa('.catalog-card', grid).forEach(function (cardEl) {
      const cover = qs('.cc-cover', cardEl);
      if (cover) cover.style.display = catalog.answers ? 'none' : '';
    });

    setHTML('catalog-count', 'Показано: <b>' + list.length + '</b> из 32');
    show($('catalog-empty'), list.length === 0);
    grid.hidden = list.length === 0;
  }

  function focusCatalogCard(id) {
    catalog.cat = 'all'; catalog.era = null; catalog.q = ''; catalog.answers = true;
    $('catalog-search').value = '';
    $('catalog-answers').checked = true;
    show($('catalog-search-clear'), false);
    renderCatalogFilters();
    renderCatalog();
    $('catalog').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    setTimeout(function () {
      const el = qs('.catalog-card[data-n="' + id + '"]', $('catalog-grid'));
      if (!el) return;
      el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
      el.classList.add('is-highlight');
      setTimeout(function () { el.classList.remove('is-highlight'); }, 1900);
    }, 420);
    SFX.init(); SFX.ui();
  }

  function initCatalogControls() {
    $('catalog-search').addEventListener('input', debounce(function (e) {
      catalog.q = e.target.value;
      show($('catalog-search-clear'), !!catalog.q);
      renderCatalog();
    }, 170));

    $('catalog-search-clear').addEventListener('click', function () {
      catalog.q = '';
      $('catalog-search').value = '';
      show(this, false);
      renderCatalog();
    });

    $('catalog-filters').addEventListener('click', function (e) {
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;
      SFX.init(); SFX.ui();
      if (chip.dataset.eraClear) catalog.era = null;
      else catalog.cat = chip.dataset.cat;
      renderCatalogFilters();
      renderCatalog();
    });

    $('catalog-answers').addEventListener('change', function (e) {
      catalog.answers = e.target.checked;
      renderCatalog();
    });

    $('catalog-grid').addEventListener('click', function (e) {
      const cover = e.target.closest('.cc-cover');
      if (!cover) return;
      cover.style.display = 'none';
      SFX.init(); SFX.flip();
    });

    $('catalog-reset').addEventListener('click', function () {
      catalog.cat = 'all'; catalog.era = null; catalog.q = ''; catalog.answers = true;
      $('catalog-search').value = '';
      $('catalog-answers').checked = true;
      show($('catalog-search-clear'), false);
      renderCatalogFilters();
      renderCatalog();
      SFX.init(); SFX.ui();
      toast('Фильтры каталога сброшены.');
    });
  }

  /* ==========================================================================
     19. МИНИ-ИГРА «БИТВА ЭПОХ: ЧТО БЫЛО РАНЬШЕ?»
     ========================================================================== */

  const battle = {
    streak: 0,
    best: store('rus.battleBest') || 0,
    round: 1,
    pair: null,
    answered: false
  };

  function battlePair() {
    const pool = shuffle(ERA_BATTLE_EVENTS);
    return [pool[0], pool[1]];
  }

  function renderBattle() {
    setText('battle-streak', String(battle.streak));
    setText('battle-best', String(battle.best));
    setText('battle-round', String(battle.round));

    $('battle-cards').innerHTML = battle.pair.map(function (event, i) {
      const epoch = ENCYCLOPEDIA.filter(function (e) { return e.key === event.eraKey; })[0];
      return '<button type="button" class="battle-card" data-i="' + i + '">' +
        '<span>' + esc(epoch ? epoch.short : 'Эпоха') + '</span>' +
        '<b>' + esc(event.title) + '</b>' +
        '<span>' + esc(event.detail) + '</span>' +
        '<span class="battle-year" data-year="' + event.year + '">' + (battle.answered ? event.year : '????') + '</span>' +
        '</button>';
    }).join('');

    const result = $('battle-result');
    result.className = 'battle-result';
    if (!battle.answered) result.textContent = 'Какое событие произошло раньше? Нажмите на карточку.';
    show($('btn-battle-next'), battle.answered);
  }

  function battleAnswer(index) {
    if (battle.answered) return;
    battle.answered = true;
    const chosen = battle.pair[index];
    const other = battle.pair[1 - index];
    const correctIndex = chosen.year < other.year ? index : 1 - index;
    const correct = chosen.year < other.year;

    qsa('.battle-card', $('battle-cards')).forEach(function (card, i) {
      card.disabled = true;
      const yearEl = qs('.battle-year', card);
      yearEl.textContent = yearEl.dataset.year;
      if (i === correctIndex) card.classList.add('is-right');
      else if (i === index) card.classList.add('is-wrong');
    });

    const result = $('battle-result');
    if (correct) {
      battle.streak++;
      battle.best = Math.max(battle.best, battle.streak);
      store('rus.battleBest', battle.best);
      result.className = 'battle-result is-good';
      result.textContent = 'Верно! ' + chosen.title + ' (' + chosen.year + ') раньше, чем ' + other.title + ' (' + other.year + ').';
      SFX.good(2);
    } else {
      battle.streak = 0;
      result.className = 'battle-result is-bad';
      result.textContent = 'Мимо. Раньше было «' + battle.pair[correctIndex].title + '» (' +
        battle.pair[correctIndex].year + '), а не «' + chosen.title + '» (' + chosen.year + ').';
      SFX.bad();
    }
    setText('battle-streak', String(battle.streak));
    setText('battle-best', String(battle.best));
    show($('btn-battle-next'), true);
  }

  function battleNext() {
    battle.round++;
    battle.pair = battlePair();
    battle.answered = false;
    $('battle-result').textContent = 'Какое событие произошло раньше? Нажмите на карточку.';
    renderBattle();
    SFX.init(); SFX.pick();
  }

  function initBattle() {
    battle.pair = battlePair();
    renderBattle();

    $('btn-era-battle').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      if (battle.answered) battleNext();
      openModal('modal-era-battle');
    });

    $('battle-cards').addEventListener('click', function (e) {
      const card = e.target.closest('.battle-card');
      if (!card || card.disabled) return;
      battleAnswer(Number(card.dataset.i));
    });

    $('btn-battle-next').addEventListener('click', battleNext);
  }

  /* ==========================================================================
     20. QR-КОДЫ И ПЕЧАТЬ (колода, памятка, вкладыш, коробка)
     ========================================================================== */

  const SITE_URL = (window.location.href || '').split('?')[0] || 'https://rus-empire.ru/';
  const qrData = { insert: null, box: null };

  function makeQR(host, size) {
    if (!host) return null;
    host.innerHTML = '';
    if (typeof window.QRCode !== 'function') {
      host.innerHTML = '<span style="display:grid;place-items:center;width:100%;height:100%;' +
        'padding:4px;text-align:center;font:600 6px/1.3 Montserrat,sans-serif;color:#241d15;' +
        'word-break:break-all">' + esc(SITE_URL) + '</span>';
      return null;
    }
    try {
      new window.QRCode(host, {
        text: SITE_URL,
        width: size,
        height: size,
        colorDark: '#241d15',
        colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel.M
      });
    } catch (e) {
      host.innerHTML = '<span style="display:grid;place-items:center;width:100%;height:100%;' +
        'font:600 7px/1.3 Montserrat,sans-serif;color:#241d15">' + esc(SITE_URL) + '</span>';
      return null;
    }
    const canvas = qs('canvas', host);
    if (canvas) { try { return canvas.toDataURL('image/png'); } catch (e) { return null; } }
    const img = qs('img', host);
    return img ? img.src : null;
  }

  function buildQRCodes() {
    qrData.insert = makeQR($('insert-qr'), 104);
    qrData.box = makeQR($('box-qr'), 64);
    setTimeout(function () {
      const insertImg = qs('img', $('insert-qr'));
      const boxImg = qs('img', $('box-qr'));
      if (!qrData.insert && insertImg) qrData.insert = insertImg.src;
      if (!qrData.box && boxImg) qrData.box = boxImg.src;
    }, 80);
  }

  function qrImgHTML(data) {
    if (!data) return '<div style="width:20mm;height:20mm;border:.3mm solid #8a6d3f"></div>';
    return '<img src="' + data + '" alt="QR-код на онлайн-версию">';
  }

  /* --- Печатная сетка колоды: 4 листа по 8 карт (сетка 4×2) + ключ ответов --- */
  function buildDeckPrintArea() {
    let html = '';

    CATEGORY_ORDER.forEach(function (key, sheetIndex) {
      const cat = CATEGORIES[key];
      const cards = CARDS_BY_CATEGORY[key];
      html += '<section class="deck-sheet">' +
        '<div class="ds-head">' +
          '<b>Колода ' + cat.num + '. ' + esc(cat.title) + ' • ' + esc(cat.price) + '</b>' +
          '<span>Русь — Империя • лист ' + (sheetIndex + 1) + ' из 4<br>8 карт • сетка 4×2 • резать по пунктиру</span>' +
        '</div>' +
        '<div class="ds-grid">';

      cards.forEach(function (card) {
        html += '<article class="ds-card">' +
          '<div class="ds-meta">' +
            '<span class="ds-num">№' + card.id + '</span>' +
            '<span class="ds-cat">' + esc(cat.num + '. ' + cat.short) + '</span>' +
            '<span class="ds-price">' + esc(cat.price) + '</span>' +
          '</div>' +
          '<p class="ds-question">' + esc(clean(card.question)) + '</p>' +
          '<div class="ds-foot"><span>Русь — Империя</span><span>862–1917</span></div>' +
          '</article>';
      });

      html += '</div>' +
        '<p class="ds-note">Вопрос читает соперник. Ответ и тезисы — на телефоне-компаньоне или в «Ключе ответов» (последний лист).</p>' +
        '</section>';
    });

    html += '<section class="key-sheet">' +
      '<div class="key-head"><b>Ключ ответов — только для ведущего</b>' +
      '<span>Русь — Империя • 32 карты • целые баллы: 1 / 2 / 3</span></div>' +
      '<div class="key-grid">';

    CARDS.forEach(function (card) {
      const cat = CATEGORIES[card.category];
      html += '<div class="key-row">' +
        '<b>№' + card.id + '</b>' +
        '<span>' + esc(clean(card.answer)) +
        '<i>' + esc(cat.num + '. ' + cat.short) + ' • ' + esc(cat.price) + '</i></span>' +
        '</div>';
    });

    html += '</div>' +
      '<p class="ds-note">Подсказка эпохи: −1 балл, но не ниже 1 балла, и серия на этом ходу сгорает. ' +
      'Вызов судьбы: +1 балл за полный ответ на карте стопки III или IV.</p>' +
      '</section>';

    setHTML('deck-print-area', html);
  }

  function buildRulesPrintArea() {
    let html = '<h1>' + esc(PRINT_MEMO.title) + '</h1>' +
      '<p class="pr-sub">' + esc(PRINT_MEMO.sub) + '</p>';
    PRINT_MEMO.sections.forEach(function (section) {
      html += '<h2>' + esc(section.h) + '</h2>';
      if (section.p) section.p.forEach(function (text) { html += '<p>' + esc(clean(text)) + '</p>'; });
      if (section.list) {
        html += '<ul>' + section.list.map(function (text) { return '<li>' + esc(clean(text)) + '</li>'; }).join('') + '</ul>';
      }
      if (section.table) {
        html += '<table><thead><tr><th>Стопка</th><th>Цена</th><th>Кнопки оценки</th></tr></thead><tbody>' +
          section.table.map(function (row) {
            return '<tr><td>' + esc(row[0]) + '</td><td>' + esc(row[1]) + '</td><td>' + esc(row[2]) + '</td></tr>';
          }).join('') + '</tbody></table>';
      }
    });
    html += '<p class="pr-foot">' + esc(clean(PRINT_MEMO.foot)) + '</p>';
    setHTML('rules-print-area', html);
  }

  function buildInsertPrintArea() {
    const html =
      '<div class="ins-title">' + esc(BOX_INSERT.title) + '</div>' +
      '<div class="ins-sub">' + esc(BOX_INSERT.sub) + '</div>' +
      BOX_INSERT.rows.map(function (row) {
        return '<div class="ins-row"><span>' + esc(row.label) + '</span><b>' + esc(row.value) + '</b></div>';
      }).join('') +
      '<ul class="ins-rules">' + BOX_INSERT.rules.map(function (text) {
        return '<li>' + esc(clean(text)) + '</li>';
      }).join('') + '</ul>' +
      '<div class="ins-qr">' + qrImgHTML(qrData.insert) +
      '<span class="ins-qr-cap">' + esc(BOX_INSERT.qrCap) + '</span></div>';
    setHTML('box-insert-print-area', html);
  }

  function buildBoxPrintArea() {
    const html =
      '<div class="bx-caption">' + esc(BOX_TEMPLATE.caption) + '</div>' +
      '<div class="bx-net">' +
        '<div class="bx-face bx-top"><span class="bx-fold">клапан крышки</span></div>' +
        '<div class="bx-face bx-left"><span class="bx-side">' + esc(BOX_TEMPLATE.side) + '</span></div>' +
        '<div class="bx-face bx-front">' +
          '<div class="bx-title">' + esc(BOX_TEMPLATE.title) + '</div>' +
          '<div class="bx-sub">' + esc(BOX_TEMPLATE.sub) + '</div>' +
          '<div class="bx-qr">' + qrImgHTML(qrData.box) + '</div>' +
          '<div class="bx-sub">' + esc(BOX_TEMPLATE.side) + '</div>' +
        '</div>' +
        '<div class="bx-face bx-right"><span class="bx-side">' + esc(BOX_TEMPLATE.side) + '</span></div>' +
        '<div class="bx-face bx-glue"><span class="bx-fold">клей</span></div>' +
        '<div class="bx-face bx-back"><span class="bx-fold">дно коробки</span></div>' +
      '</div>' +
      '<p class="bx-note">' + esc(BOX_TEMPLATE.note) + '</p>' +
      '<p class="bx-fold">' + esc(BOX_TEMPLATE.fold) + '</p>';
    setHTML('box-template-print-area', html);
  }

  function printMode(mode) {
    buildDeckPrintArea();
    buildRulesPrintArea();
    buildInsertPrintArea();
    buildBoxPrintArea();
    document.body.classList.remove('print-deck', 'print-rules', 'print-insert', 'print-box');
    document.body.classList.add(mode);
    setTimeout(function () { window.print(); }, 90);
  }

  function initPrint() {
    $('btn-print-deck').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      printMode('print-deck');
      toast('Колода готова к печати: 4 листа А4 по 8 карт + ключ ответов.');
    });
    $('btn-print-rules').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      printMode('print-rules');
    });
    $('btn-print-insert').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      printMode('print-insert');
    });
    $('btn-print-box').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      printMode('print-box');
    });
    window.addEventListener('afterprint', function () {
      document.body.classList.remove('print-deck', 'print-rules', 'print-insert', 'print-box');
    });
  }

  /* ==========================================================================
     21. СОБЫТИЯ, КЛАВИАТУРА, ИНИЦИАЛИЗАЦИЯ
     ========================================================================== */

  function initGameControls() {
    $('btn-start').addEventListener('click', function () { SFX.init(); SFX.draw(); startGame(); });

    $('btn-resume').addEventListener('click', function () { SFX.init(); SFX.ui(); resumeGame(); });

    $('btn-settings').addEventListener('click', function () {
      SFX.init(); SFX.ui();
      showSetup();
      $('duel').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
      toast('Настройки открыты. «Вернуться к текущей партии» применит их без сброса баллов.');
    });

    $('decks-panel').addEventListener('click', function (e) {
      const deck = e.target.closest('.deck');
      if (!deck || deck.disabled) return;
      drawCard(deck.dataset.cat, {});
    });

    $('numbers-grid').addEventListener('click', function (e) {
      const btn = e.target.closest('.num-btn');
      if (!btn || btn.disabled) return;
      pickNumber(Number(btn.dataset.n));
    });

    $('btn-fate').addEventListener('click', callFate);
    $('btn-flip').addEventListener('click', flipCard);
    $('btn-veto').addEventListener('click', useVeto);
    $('btn-hint').addEventListener('click', takeHint);
    $('btn-bluff').addEventListener('click', openBluffChooser);
    $('btn-coup').addEventListener('click', startCoup);
    $('btn-intercept').addEventListener('click', acceptIntercept);
    $('btn-pass').addEventListener('click', passIntercept);
    $('timer-box').addEventListener('click', toggleTimerPause);

    $('bluff-chooser-btns').addEventListener('click', function (e) {
      const btn = e.target.closest('button');
      if (!btn) return;
      const doubter = Number(btn.dataset.doubter);
      show($('bluff-chooser'), false);
      if (doubter < 0) {
        setHintText('Крик «Не верю!» отозван.');
        setControls('question');
        return;
      }
      declareBluff(doubter);
    });

    $('grade-rubric').addEventListener('click', function (e) {
      const btn = e.target.closest('.grade-btn');
      if (!btn) return;
      gradeAnswer(Number(btn.dataset.level));
    });

    $('chronicle-toggle').addEventListener('click', function () {
      const open = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', open ? 'false' : 'true');
      SFX.init(); SFX.ui();
    });
  }

  function initKeyboard() {
    document.addEventListener('keydown', function (e) {
      const openModals = ['modal-charter', 'modal-victory', 'modal-stats', 'modal-era-battle', 'modal-multiplayer']
        .filter(function (id) { const el = $(id); return el && !el.hidden; });
      if (openModals.length) {
        const id = openModals[0];
        if (e.key === 'Escape') { e.preventDefault(); closeModal(id); }
        else if (e.key === 'Tab') {
          const dialog = qs('.modal-dialog', $(id));
          if (dialog) trapFocus(dialog, e);
        }
        return;
      }

      const menu = $('mobile-nav');
      if (menu && !menu.hidden && e.key === 'Escape') { setMenu(false); return; }

      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (S.screen !== 'game') return;

      if ((e.key === ' ' || e.key === 'Enter') && S.phase === 'question' && tag !== 'button') {
        e.preventDefault(); flipCard();
      } else if (e.code === 'KeyH' && S.phase === 'question') takeHint();
      else if (e.code === 'KeyV' && S.phase === 'question') useVeto();
      else if (e.code === 'KeyF' && S.phase === 'idle') callFate();
      else if (e.code === 'KeyB' && S.phase === 'question' && !S.bluff) openBluffChooser();
      else if (e.code === 'KeyP') { e.preventDefault(); toggleTimerPause(); }
      else if (S.phase === 'answer' && /^[0-3]$/.test(e.key)) {
        const level = Number(e.key);
        if (level <= cardMax()) gradeAnswer(level);
      }
    });
  }

  function initSound() {
    renderSoundButton();
    $('btn-sound').addEventListener('click', function () {
      SFX.init(); SFX.resume();
      SFX.setOn(!SFX.on);
      renderSoundButton();
      if (SFX.on) SFX.ui();
      toast(SFX.on ? 'Звуковые эффекты включены.' : 'Звуковые эффекты выключены.');
    });
    const unlock = function () { SFX.init(); SFX.resume(); };
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
  }

  function initResize() {
    window.addEventListener('resize', debounce(function () {
      seedDust();
      if (confetti.active) sizeConfetti();
      requestToneUpdate();
    }, 160));
    window.addEventListener('scroll', requestToneUpdate, { passive: true });
  }

  function init() {
    seedDust();
    (function dustLoop(time) {
      if (!document.hidden && dustParticles.length) paintDust(time || 0);
      requestAnimationFrame(dustLoop);
    })(0);
    initCandleAura();
    updateScrollTone();

    initMenu();
    initSound();
    tickClock();
    setInterval(tickClock, 1000);
    showRandomFact();
    $('btn-fact-refresh').addEventListener('click', function () {
      SFX.init(); SFX.paper();
      showRandomFact();
    });
    initSectionSpy();
    initReveals();

    setSetupMode(DEFAULTS.mode);
    setSetupCount(DEFAULTS.count);
    setSetupTarget(DEFAULTS.target);
    setSetupTimer(DEFAULTS.timer);
    renderNames();
    updateSetupHint();
    initSetupControls();

    buildDecks();
    buildNumbers();
    S.pools = {};
    CATEGORY_ORDER.forEach(function (key) { S.pools[key] = CARDS_BY_CATEGORY[key].slice(); });
    applyMode();
    updatePickPanel();
    resetTimerFace();
    renderChron();
    initGameControls();

    buildRules();
    initRulesControls();
    buildEpochTabs();
    selectEpoch(0);
    initEpochControls();
    buildTimeline();
    renderCatalogFilters();
    renderCatalog();
    initCatalogControls();
    initBattle();

    initModals();
    buildQRCodes();
    initPrint();
    initKeyboard();
    initResize();

    show($('game-screen'), false);
    show($('setup-screen'), true);
    show($('btn-resume'), false);
    setControls('idle');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();