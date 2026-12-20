/* 13-toast.js — CS.toast: stacked, queued notifications rendered into #toasts (SPEC 5.2, 6.4).
   Max CONFIG.fx.maxToasts visible, each CONFIG.fx.toastMs (or opts.ms); the rest queue (cap 6, oldest dropped).
   Styling lives in 20-hud.css (.toast*). The container is aria-live="polite" and ignores the pointer. */
(function () {
  'use strict';
  const CS = window.CS;
  const QUEUE_CAP = 6, OUT_MS = 200;
  const DEFAULT_GLYPH = { ok: '✓', danger: '!', info: 'i' };

  const visible = [];   // { el, text, timer }
  const queue = [];     // { text, kind, glyph, ms }

  function host() { return document.getElementById('toasts'); }

  function build(item) {
    const el = document.createElement('div');
    el.className = 'toast toast-' + item.kind;
    if (CS.util.reducedMotion()) el.classList.add('rm');
    const g = document.createElement('span');
    g.className = 'toast-glyph';
    g.setAttribute('aria-hidden', 'true');
    g.textContent = item.glyph;
    const t = document.createElement('span');
    t.className = 'toast-text';
    t.textContent = item.text;
    el.append(g, t);
    return el;
  }

  let leaving = 0;

  function dismiss(rec) {
    const i = visible.indexOf(rec);
    if (i === -1) return;
    visible.splice(i, 1);
    clearTimeout(rec.timer);
    leaving++;
    rec.el.classList.remove('in');
    rec.el.classList.add('out');
    // The next toast waits for the fade so no more than the allowed number are ever on screen.
    setTimeout(() => { rec.el.remove(); leaving--; pump(); }, OUT_MS);
  }

  function start(item) {
    const h = host();
    if (!h) return;
    const el = build(item);
    const rec = { el, text: item.text, timer: 0 };
    visible.push(rec);
    h.append(el);
    void el.offsetWidth;                       // commit the start state (opacity 0, 8 px below)
    requestAnimationFrame(() => el.classList.add('in'));
    rec.timer = setTimeout(() => dismiss(rec), item.ms);
  }

  function pump() {
    const max = (CS.CONFIG && CS.CONFIG.fx.maxToasts) || 2;
    while (queue.length && visible.length + leaving < max) start(queue.shift());
  }

  function show(text, opts) {
    const o = opts || {};
    const kind = o.kind === 'ok' || o.kind === 'danger' ? o.kind : 'info';
    const str = String(text == null ? '' : text);
    if (!str) return;
    const ms = o.ms > 0 ? o.ms : ((CS.CONFIG && CS.CONFIG.fx.toastMs) || 2400);
    // The same message already on screen only refreshes its timer; the same message already queued is dropped.
    const same = visible.find(v => v.text === str);
    if (same) {
      clearTimeout(same.timer);
      same.timer = setTimeout(() => dismiss(same), ms);
      return;
    }
    if (queue.some(q => q.text === str)) return;
    queue.push({ text: str, kind, glyph: o.glyph || DEFAULT_GLYPH[kind], ms });
    while (queue.length > QUEUE_CAP) queue.shift();
    pump();
  }

  CS.toast = { show };
})();
