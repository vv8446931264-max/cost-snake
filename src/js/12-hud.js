/* 12-hud.js — CS.hud: the HUD bar (#hud) and the boss bar (#bossbar). Presentation only: reads state, never writes it.
   update(state) runs every frame, so every displayed value is cached and the DOM is touched only when it changes. */
(function () {
  'use strict';
  const CS = window.CS;
  const SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------------- tiny DOM helpers ---------------- */
  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null && k !== false) e.append(k);
    return e;
  }
  function svgFromMarkup(markup, cls) {
    const d = document.createElement('div');
    d.innerHTML = markup; // static markup only, never user data
    const e = d.firstElementChild;
    if (cls) e.setAttribute('class', cls);
    return e;
  }
  function sfx(name) { if (CS.audio && CS.audio.play) CS.audio.play(name); }
  const SVG_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
  const ICON_SOUND_ON = SVG_OPEN + '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/><path d="M19 6.5a8 8 0 0 1 0 11"/></svg>';
  const ICON_SOUND_OFF = SVG_OPEN + '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6"/><path d="M22 9l-5 6"/></svg>';
  const ICON_SETTINGS = SVG_OPEN + '<path d="M4 7h8"/><path d="M18 7h2"/><path d="M4 12h2"/><path d="M12 12h8"/><path d="M4 17h9"/><path d="M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="16" cy="17" r="2"/></svg>';

  /* ---------------- module state ---------------- */
  let root = null, bossRoot = null;
  let R = null;                       // element refs
  const last = {};                    // last displayed value per key
  let rmKey = null;                   // motion setting the 'rm' class was computed for
  let rmListenerAttached = false;
  const timers = { pulse: { 1: 0, 2: 0 }, shake: { 1: 0, 2: 0 }, banner: 0 };
  const money = { shown: 0, from: 0, to: 0, t0: 0, raf: 0, ready: false, hold: 0 };

  function put(key, node, text) {
    if (last[key] !== text) { last[key] = text; node.textContent = text; }
  }
  function setClass(key, node, name, on) {
    if (last[key] !== on) { last[key] = on; node.classList.toggle(name, on); }
  }
  function setAttr(key, node, name, value) {
    if (last[key] !== value) { last[key] = value; node.setAttribute(name, value); }
  }

  /* ---------------- build ---------------- */
  function group(cls, aria) {
    const g = h('div', 'hud-group ' + cls);
    if (aria) { g.setAttribute('role', 'group'); g.setAttribute('aria-label', aria); }
    return g;
  }

  function init(rootEl) {
    root = rootEl || document.getElementById('hud');
    bossRoot = document.getElementById('bossbar');
    if (!root) return;
    const C = CS.CONFIG;
    root.replaceChildren();
    R = { steps: [] };

    // Savings
    const gSav = group('g-savings', 'Savings');
    R.savings = h('span', 'hud-val', '$0');
    R.streak = h('span', 'streak', '');
    gSav.append(h('span', 'hud-label', 'Savings'), R.savings, R.streak);

    // Month chip
    const gMon = group('g-month', 'Month');
    R.mHead = h('div', 'm-head');
    R.mLabel = h('span', 'hud-label m-label', 'Month');
    R.mName = h('span', 'm-name', C.months[0].name);
    R.mLock = h('span', 'm-lock'); R.mLock.hidden = true;
    R.mHead.append(R.mLabel, R.mName, R.mLock);
    R.mSteps = h('div', 'm-steps');
    for (let i = 0; i < 6; i++) { const s = h('i'); R.steps.push(s); R.mSteps.append(s); }
    R.mPts = h('span', 'm-pts', '$0 / $10,000');
    gMon.append(R.mHead, h('div', 'm-row', R.mSteps, R.mPts));
    R.month = gMon;

    // Spend Forecast
    const gFc = group('g-forecast', 'Spend Forecast');
    R.fPct = h('span', 'f-pct', '0%');
    R.fFill = h('div', 'f-fill');
    R.fTick = h('div', 'f-tick');
    R.fMeter = h('div', 'f-meter', R.fFill, R.fTick);
    R.fMeter.setAttribute('role', 'meter');
    R.fMeter.setAttribute('aria-label', 'Spend Forecast');
    R.fMeter.setAttribute('aria-valuemin', '0');
    R.fMeter.setAttribute('aria-valuemax', '100');
    R.fMeter.style.setProperty('--amber-at', C.forecast.glowAmberAt + '%');
    R.fMeter.style.setProperty('--red-at', C.forecast.glowRedAt + '%');
    gFc.append(h('div', 'f-head', h('span', 'hud-label', 'Spend Forecast'), R.fPct), R.fMeter);

    // Lessons learned (Field Guide progress) and the latest lesson
    const gLes = group('g-lessons', 'Lessons learned');
    R.lCount = h('span', 'hud-val', '0/' + CS.content.lessonIds.length);
    gLes.append(h('span', 'hud-label', 'Lessons'), R.lCount);
    const gTip = group('g-lesson', 'Latest lesson');
    R.lTitle = h('span', 'l-title', 'Collect green items to learn how to save');
    R.lText = h('span', 'l-text', 'Avoid red ones: each is a real cost trap.');
    R.mis = h('span', 'l-mission', '');
    gTip.append(R.mis, R.lTitle, R.lText);

    // Icon buttons
    const gIc = group('g-icons');
    R.mute = h('button', 'icon-btn');
    R.mute.type = 'button';
    R.mute.setAttribute('aria-label', 'Mute sound');
    R.mute.title = 'Mute (M)';
    R.mute.append(svgFromMarkup(ICON_SOUND_ON, 'i-on'), svgFromMarkup(ICON_SOUND_OFF, 'i-off'));
    R.mute.addEventListener('click', () => {
      const st = CS.state && CS.state.current;
      const on = !(st && st.settings && st.settings.sound === false);
      sfx('uiToggle');
      if (CS.main && CS.main.setSetting) CS.main.setSetting('sound', !on);
    });
    R.settings = h('button', 'icon-btn');
    R.settings.type = 'button';
    R.settings.setAttribute('aria-label', 'Settings');
    R.settings.title = 'Settings (S)';
    R.settings.append(svgFromMarkup(ICON_SETTINGS));
    R.settings.addEventListener('click', () => {
      sfx('uiClick');
      CS.bus.emit('ui:action', { action: 'settings' });
    });
    R.pause = h('button', 'icon-btn btn-pause');      // touch screens have no Esc key
    R.pause.type = 'button';
    R.pause.setAttribute('aria-label', 'Pause');
    R.pause.append(svgFromMarkup('<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'));
    R.pause.addEventListener('click', () => { sfx('uiClick'); CS.bus.emit('ui:action', { action: 'pause' }); });
    gIc.append(R.pause, R.mute, R.settings);

    // Banner pill
    R.banner = h('div', 'banner-pill');
    R.banner.setAttribute('role', 'status');
    R.banner.setAttribute('aria-live', 'polite');

    root.append(gSav, gMon, gFc, gLes, gTip, gIc, R.banner);

    // Boss bar: visual text is aria-hidden; one polite sr-only region announces only meaningful changes.
    if (bossRoot) {
      bossRoot.setAttribute('aria-live', 'off');
      bossRoot.replaceChildren();
      R.boss = h('div', 'boss');
      R.bossText = h('div', 'boss-text');
      R.bossText.setAttribute('aria-hidden', 'true');
      R.bossSr = h('span', 'sr-only');
      R.bossSr.setAttribute('aria-live', 'polite');
      R.bossFill = h('i', 'boss-fill');
      const track = h('div', 'boss-track', R.bossFill);
      track.setAttribute('aria-hidden', 'true');
      R.boss.append(R.bossText, R.bossSr, track);
      R.boss.hidden = true;
      bossRoot.append(R.boss);
    }

    for (const k in last) delete last[k];
    money.ready = false; money.shown = 0; money.to = 0;
    if (!rmListenerAttached && window.matchMedia) {
      rmListenerAttached = true;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const onChange = () => { rmKey = null; };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }
    rmKey = null;
  }

  /* ---------------- per-frame update ---------------- */
  function syncMotion(state) {
    const m = (state.settings && state.settings.motion) || 'system';
    if (m === rmKey) return;
    rmKey = m;
    const rm = CS.util.reducedMotion();
    last.rm = rm;
    root.classList.toggle('rm', rm);
  }

  function writeMoney() {
    put('savings', R.savings, CS.util.fmtUSD(money.shown));
  }
  function moneyStep(now) {
    money.raf = 0;
    const ms = CS.CONFIG.fx.countUpMs;
    const k = CS.util.clamp((now - money.t0) / ms, 0, 1);
    money.shown = Math.round(CS.util.lerp(money.from, money.to, CS.util.easeOutQuad(k)));
    writeMoney();
    if (k < 1) money.raf = requestAnimationFrame(moneyStep);
  }
  function setSavings(usd) {
    if (performance.now() < money.hold) return;            // an amount is still flying to the counter
    if (money.ready && usd === money.to) return;
    money.to = usd;
    if (!money.ready || last.rm || !window.requestAnimationFrame) {
      money.ready = true;
      money.shown = usd;
      writeMoney();
      return;
    }
    money.from = money.shown;
    money.t0 = performance.now();
    if (!money.raf) money.raf = requestAnimationFrame(moneyStep);
  }

  function bossProgress(b) {
    if (!b) return 0;
    if (b.defeated) return 1;
    const C = CS.CONFIG.bosses;
    if (b.id === 'nat_beast') return CS.util.clamp((b.count || 0) / (b.toWin || C.nat_beast.endpointsToWin), 0, 1);
    if (b.id === 'snapshot_hydra') return CS.util.clamp((b.timerMs || 0) / (b.surviveMs || C.snapshot_hydra.surviveMs), 0, 1);
    return 0;
  }

  function mmss(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  function updateBoss(state) {
    if (!R.boss) return;
    const b = state.boss;
    if (!b) {
      if (last.bossKey !== 'none') {
        last.bossKey = 'none'; last.bossText = null; last.bossFill = null; last.bossSr = null;
        R.boss.hidden = true; R.bossText.textContent = ''; R.bossSr.textContent = '';
      }
      return;
    }
    const cfg = CS.CONFIG.bosses[b.id];
    const name = (cfg ? cfg.name : String(b.id)).toUpperCase();
    let text, sr;
    if (b.id === 'nat_beast') {
      const need = b.toWin || (cfg && cfg.endpointsToWin) || 5;
      const count = Math.min(b.count || 0, need);
      text = name + ' — Endpoints ' + count + '/' + need;
      sr = cfg.name + ': VPC Endpoints ' + count + ' of ' + need;
    } else {
      const total = b.surviveMs || (cfg && cfg.surviveMs) || 30000;
      text = name + ' — ' + mmss(total - (b.timerMs || 0)) + ' — Snapshots ' + (b.count || 0);
      sr = cfg.name + ': survive ' + Math.round(total / 1000) + ' seconds';
    }
    if (b.defeated) text += ' — Defeated';
    if (last.bossKey !== b.id) { last.bossKey = b.id; R.boss.hidden = false; }
    put('bossText', R.bossText, text);
    const srKey = b.id === 'nat_beast' ? sr : b.id;
    if (last.bossSrKey !== srKey) { last.bossSrKey = srKey; R.bossSr.textContent = sr; }
    const fill = Math.round(bossProgress(b) * 1000) / 10;
    if (last.bossFill !== fill) { last.bossFill = fill; R.bossFill.style.width = fill + '%'; }
    setClass('bossDone', R.boss, 'is-done', !!b.defeated);
  }

  function update(state) {
    if (!R || !state) return;
    const C = CS.CONFIG;
    syncMotion(state);

    // Savings
    setSavings(CS.rules.savingsUSD(state));

    // Month chip
    const mc = CS.rules.goalOf(state);   // the one goal readout, mode-aware (Quick Play targets and boss month)
    put('mName', R.mName, mc.name);
    const adv = mc.advPts;
    let filled;
    if (adv) filled = Math.min(6, Math.floor((Math.min(state.month.points, adv) / adv) * 6));
    else filled = Math.min(6, Math.floor(bossProgress(state.boss) * 6));
    const ptsText = mc.text;
    put('mPts', R.mPts, ptsText);
    if (last.steps !== filled) {
      last.steps = filled;
      for (let i = 0; i < 6; i++) R.steps[i].classList.toggle('on', i < filled);
    }
    setAttr('mAria', R.month, 'aria-label', 'Month ' + mc.full + ', ' + (adv ? ptsText.replace(' / ', ' of ') : 'boss month'));
    const lock = state.snake.lock;
    const lockText = lock && lock.active ? 'Committed ' + (Math.max(0, lock.remainingMs) / 1000).toFixed(1) + 's' : '';
    if (last.lock !== lockText) {
      last.lock = lockText;
      R.mLock.textContent = lockText;
      R.mLock.hidden = !lockText;
      R.mHead.classList.toggle('is-locked', !!lockText);
    }

    // Spend Forecast
    const fv = state.forecast.value;
    const fr = Math.round(fv);
    put('fPct', R.fPct, fr + '%');
    const fw = Math.round(CS.util.clamp(fv, 0, 100) * 10) / 10;
    if (last.fw !== fw) { last.fw = fw; R.fFill.style.width = fw + '%'; }
    const band = fv <= C.forecast.glowAmberAt ? 'ok' : fv <= C.forecast.glowRedAt ? 'warn' : 'danger';
    if (last.band !== band) { last.band = band; R.fPct.className = 'f-pct' + (band === 'ok' ? '' : ' is-' + band); }
    const cr = state.ceiling.row;
    if (last.cr !== cr) {
      last.cr = cr;
      const frac = CS.util.clamp(cr / CS.grid.maxDropRows, 0, 1);
      R.fTick.style.left = (frac * 100).toFixed(2) + '%';
      R.fTick.title = 'Budget Ceiling';
    }
    if (last.fr !== fr || last.cr2 !== cr) {
      last.fr = fr; last.cr2 = cr;
      R.fMeter.setAttribute('aria-valuenow', String(fr));
      R.fMeter.setAttribute('aria-valuetext', fr + '%, Budget Ceiling ' + Math.round((cr / CS.grid.maxDropRows) * 100) + '% of the way down');
    }

    // Streak (combo): visible progress toward the next multiplier
    const tier = CS.content.streakTier(state.streak || 0);
    const stText = state.streak >= 2 ? (tier ? '×' + tier.mult + ' ' + tier.name : 'streak ' + state.streak) : '';
    put('streak', R.streak, stText);
    setClass('streakHot', R.streak, 'is-hot', !!tier);

    // Mission
    const ms = state.mission;
    put('mis', R.mis, ms ? (ms.done ? '◎ Mission complete: ' + ms.title : '◎ Mission: ' + ms.title + ' ' + ms.got + '/' + ms.need) : '');
    setClass('misDone', R.mis, 'is-done', !!(ms && ms.done));

    // Lessons
    const learned = state.learned || {};
    put('lCount', R.lCount, CS.content.lessonIds.filter(id => learned[id]).length + '/' + CS.content.lessonIds.length);
    if (last.lesson !== state.lastLesson && state.lastLesson) {
      last.lesson = state.lastLesson;
      const l = CS.content.lesson(state.lastLesson);
      if (l) {
        R.lTitle.textContent = (l.good ? '✓ ' : '✗ ') + l.title;
        R.lTitle.className = 'l-title ' + (l.good ? 'is-good' : 'is-bad');
        R.lText.textContent = l.lesson;
        R.lText.title = l.lesson;
      }
    }

    updateBoss(state);

    // Mute button
    const snd = !(state.settings && state.settings.sound === false);
    if (last.snd !== snd) {
      last.snd = snd;
      R.mute.classList.toggle('is-muted', !snd);
      R.mute.setAttribute('aria-label', snd ? 'Mute sound' : 'Unmute sound');
      R.mute.setAttribute('aria-pressed', String(!snd));
      R.mute.title = (snd ? 'Mute' : 'Unmute') + ' (M)';
    }
  }

  /* ---------------- imperative effects ---------------- */
  function banner(text, ms) {
    if (!R) return;
    R.banner.textContent = text;
    R.banner.classList.add('show');
    clearTimeout(timers.banner);
    timers.banner = setTimeout(() => R.banner.classList.remove('show'), ms > 0 ? ms : 3000);
  }

  // Motion table: the savings counter waits for a flying amount to land, then counts up (fx.countUpMs).
  function hold(ms) { money.hold = performance.now() + ms; }
  // Waste eaten: the forecast meter (its % on phones, where the meter is hidden) pulses once in --danger.
  function pulse() {
    const e = R && (R.fMeter.offsetParent ? R.fMeter : R.fPct);
    if (e && e.animate) e.animate([{ boxShadow: '0 0 0 3px ' + CS.util.cssVar('--danger') }, { boxShadow: '0 0 0 0 transparent' }], CS.CONFIG.fx.durMs.d4);
  }
  // Tail cut: each freed segment that lands prints one line on a paper tape under the savings counter.
  function tape(text) {
    if (!R) return;
    if (!R.tape) { R.tape = h('div', 'tape'); R.tape.setAttribute('aria-hidden', 'true'); R.savings.parentNode.append(R.tape); }
    if (!R.tape.classList.contains('on')) R.tape.replaceChildren();
    R.tape.append(h('div', '', text));
    if (R.tape.children.length > 3) R.tape.firstChild.remove();
    R.tape.classList.add('on');
    clearTimeout(timers.tape);
    timers.tape = setTimeout(() => R.tape.classList.remove('on'), 1600);
  }
  CS.hud = { init, update, banner, hold, pulse, tape, el: k => R && R[k] };
})();
