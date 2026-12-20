/* 00-namespace.js — window.CS, the event bus, shared utilities, and the last-resort crash handler. */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  /* ---------------- event bus ---------------- */
  const handlers = new Map();
  CS.bus = {
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event).add(fn);
      return () => CS.bus.off(event, fn);
    },
    off(event, fn) { const set = handlers.get(event); if (set) set.delete(fn); },
    // Subscriber errors are NOT caught: they propagate to window.onerror → crash screen (checklist 20).
    emit(event, payload) {
      const set = handlers.get(event);
      if (set) for (const fn of [...set]) fn(payload);
    },
  };

  /* ---------------- utilities ---------------- */
  const cssCache = new Map();
  let rmQuery;
  CS.util = {
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    easeOutQuad: t => 1 - (1 - t) * (1 - t),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    fmtUSD: n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'),
    cheb: (a, b) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row)),
    // Build-time QR (window.CS_QR: 1 bit per module, base64) -> { n, d } SVG path in module units incl. a 4-module quiet zone.
    qr() {
      const q = window.CS_QR;
      if (!q) return null;
      const bytes = atob(q.bits), dark = i => (bytes.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1;
      let d = '';
      for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) {
        if (!dark(y * q.size + x)) continue;
        let w = 1;
        while (x + w < q.size && dark(y * q.size + x + w)) w++;
        d += 'M' + (x + 4) + ' ' + (y + 4) + 'h' + w + 'v1h-' + w + 'z';
        x += w - 1;
      }
      return { n: q.size + 8, d, url: q.url };
    },
    // Read text aloud with the browser's built-in voice (no download). Cancels whatever was speaking.
    say(text) {
      const sp = window.speechSynthesis;
      if (!sp || !text || !window.SpeechSynthesisUtterance) return;
      sp.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05;
      sp.speak(u);
    },
    themeVersion: 0,
    // Palette changed (colorblind mode): drop cached token values so canvas code re-reads them.
    retheme() { cssCache.clear(); CS.util.themeVersion++; },
    cssVar(name) {
      if (!cssCache.has(name)) cssCache.set(name, getComputedStyle(document.documentElement).getPropertyValue(name).trim());
      return cssCache.get(name);
    },
    // { id, label, glyph, color } for a service id ('ec2' | 'rds' | 'eks' | 's3' | 'lambda')
    svc(id) {
      const s = CS.CONFIG.services[id];
      return { id, label: s.label, glyph: s.glyph, color: CS.util.cssVar(s.token) };
    },
    // Effective reduced-motion flag: Settings ('reduced' | 'full') overrides the OS ('system').
    reducedMotion() {
      const st = CS.state && CS.state.current;
      const m = st && st.settings ? st.settings.motion : 'system';
      if (m === 'reduced') return true;
      if (m === 'full') return false;
      if (rmQuery === undefined) rmQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
      return !!(rmQuery && rmQuery.matches);   // perf: one MediaQueryList, read per call (it updates itself)
    },
  };

  /* ---------------- crash routing (never a blank page) ---------------- */
  CS.crash = function (err) {
    if (CS._crashed) return;
    CS._crashed = true;
    const message = String((err && (err.stack || err.message)) || err || 'Unknown error').slice(0, 600);
    try { if (CS.state && CS.state.current) CS.state.current.screen = 'CRASH'; } catch (e) { /* keep going */ }
    try { if (CS.screens && CS.screens.show) { CS.screens.show('crash', { message }); return; } } catch (e) { /* fall through */ }
    const box = document.createElement('div');
    box.setAttribute('role', 'alertdialog');
    box.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#0a0a1a;color:#e8ecf8;font:14px system-ui,sans-serif;padding:24px';
    const h = document.createElement('h1'); h.textContent = 'Something broke (not your budget).'; h.style.cssText = 'font-size:28px;margin:0';
    const pre = document.createElement('pre'); pre.textContent = message; pre.style.cssText = 'max-width:80vw;white-space:pre-wrap;font:13px Consolas,monospace;color:#9aa3c2';
    const btn = document.createElement('button'); btn.textContent = 'Reload'; btn.onclick = () => location.reload();
    box.append(h, pre, btn);
    document.body.appendChild(box);
    btn.focus();
  };
  window.addEventListener('error', e => CS.crash(e.error || e.message));
  window.addEventListener('unhandledrejection', e => CS.crash(e.reason));
})();
