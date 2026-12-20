/* 17-debug.js — CS.debug: the ?debug=1 overlay and hotkeys. Without ?debug=1, init() does nothing at all.
   Hotkeys drive CS.main.debug.*; this module never writes game state itself. */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  let active = false;
  let fallbackState = null;
  let el = null;
  let lastText = '';
  let frames = 0, windowStart = 0, fps = 0;

  function enabled() {
    try { return new URLSearchParams(window.location.search).get('debug') === '1'; } catch (e) { return false; }
  }

  function isEditable(t) {
    if (!t || typeof t !== 'object') return false;
    const tag = typeof t.tagName === 'string' ? t.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (t.isContentEditable === true) return true;
    if (typeof t.getAttribute === 'function') {
      const ce = t.getAttribute('contenteditable');
      if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true;
    }
    return false;
  }

  // ---- hotkeys ----
  function call(name, arg) {
    if (CS.main && CS.main.debug && typeof CS.main.debug[name] === 'function') CS.main.debug[name](arg);
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;   // browser shortcuts keep working
    if (isEditable(e.target)) return;
    const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    switch (k) {
      case ']': call('nextMonth'); break;
      case '[': call('prevMonth'); break;
      case 'b': call('startBoss'); break;
      case 'f': call('addForecast', e.shiftKey ? -10 : 10); break;
      case 'g': call('spawn', 'gpu_cluster'); break;
      case 'k': call('kill'); break;
      default: break;
    }
  }

  // ---- overlay ----
  const f1 = v => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '-');
  const f2 = v => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : '-');

  function describe(s) {
    if (!s) return 'DEBUG  (no state)';
    const mIdx = s.month ? s.month.index : -1;
    const m = CS.CONFIG && CS.CONFIG.months ? CS.CONFIG.months[mIdx] : null;
    const tick = m ? m.tickMs : '-';
    const fc = s.forecast ? f1(s.forecast.value) : '-';
    const c = s.ceiling;
    const ceil = c ? c.row + ' (' + f2(c.current) + ' → ' + c.target + ')' : '-';
    const items = Array.isArray(s.items) ? s.items.length : '-';
    return 'DEBUG  fps ' + (fps || '--') + '  tick ' + tick + ' ms\n' +
      'forecast ' + fc + '%  ceiling row ' + ceil + '\n' +
      'items ' + items + '  seed ' + s.seed + '  ' + s.screen + ' ' + (m ? m.name : '-');
  }

  function paint() {
    let text;
    try { text = describe((CS.state && CS.state.current) || fallbackState); } catch (e) { text = 'DEBUG  state unreadable'; }
    if (text !== lastText) { lastText = text; el.textContent = text; }
  }

  function loop(now) {
    window.requestAnimationFrame(loop);
    if (!windowStart) windowStart = now;
    frames++;
    const span = now - windowStart;
    if (span >= 500) { fps = Math.round(frames * 1000 / span); frames = 0; windowStart = now; }
    paint();
  }

  CS.debug = {
    init(state) {
      if (state) fallbackState = state;
      if (active || !enabled()) return;
      active = true;
      el = document.createElement('div');
      el.id = 'cs-debug';
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:fixed;top:4px;left:4px;z-index:7;pointer-events:none;margin:0;padding:6px 8px;' +
        'background:var(--bg-0);color:var(--text-1);border:1px solid var(--hair);border-radius:var(--r-chip);' +
        'font:12px/1.4 var(--font-mono);font-variant-numeric:tabular-nums;white-space:pre;opacity:0.92';
      (document.body || document.documentElement).appendChild(el);
      window.addEventListener('keydown', onKeyDown);
      paint();
      window.requestAnimationFrame(loop);
    },
  };
})();
