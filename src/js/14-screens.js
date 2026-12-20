/* 14-screens.js — CS.screens: every full-screen view and overlay (SPEC 5.1-5.9), rendered into #screens.
   Presentation only: reads the data shapes in CONTRACTS §4, never writes game state. Styles: 30-screens.css, 40-receipt.css.
   Buttons emit ui:click (ui:toggle for toggles) and, for game actions, ui:action {action}; main plays those sounds.
   printTick and cashRegister are played here. No innerHTML with data: every dynamic string goes through textContent. */
(function () {
  'use strict';
  const CS = window.CS;

  const SVGNS = 'http://www.w3.org/2000/svg';
  const OVERLAYS = ['settings', 'howto', 'check', 'calc', 'video'];
  const END_SCREENS = ['gameover', 'victory'];
  const CFO_SCREENS = ['invoice', 'gameover', 'victory'];
  const Z = { start: 1, pause: 2, invoice: 2, gameover: 2, victory: 2, spotlight: 3, coach: 3, check: 5, howto: 4, calc: 5, video: 6, settings: 5, crash: 6 };
  const LEAVE_MS = 200, LEAVE_RM_MS = 150;
  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

  const reg = {};          // name -> record of an open (not leaving) screen
  let seq = 0, uid = 0;
  const narr = { state: '', msg: '' };   // narrator status shown in Settings; never holds the key

  /* ---------------- tiny helpers ---------------- */
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function sv(tag, attrs) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function add(parent, ...nodes) { for (const n of nodes) if (n != null && n !== false) parent.append(n); return parent; }
  function emit(ev, payload) { if (CS.bus) CS.bus.emit(ev, payload); }
  function play(name) { if (CS.audio && CS.audio.play) CS.audio.play(name); }
  function rm() { return !!(CS.util && CS.util.reducedMotion && CS.util.reducedMotion()); }
  function usd(n) { return CS.util.fmtUSD(n); }
  function settingsNow() { const s = CS.state && CS.state.current; return (s && s.settings) || {}; }
  function setSetting(k, v) { if (CS.main && CS.main.setSetting) CS.main.setSetting(k, v); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function id(prefix) { return prefix + '-' + (++uid); }
  function host() {
    let r = document.getElementById('screens');
    if (!r) { r = h('div'); r.id = 'screens'; document.body.append(r); }
    return r;
  }
  function later(rec, fn, ms) {
    const t = setTimeout(() => { if (reg[rec.name] === rec) fn(); }, ms);
    rec.timers.push(t);
    return t;
  }

  /* A real <button>. opts: primary, key (shortcut hint), action (ui:action), onClick, toggle (emits ui:toggle instead of ui:click), cls. */
  function button(label, opts) {
    const o = opts || {};
    const b = h('button', 'btn' + (o.primary ? ' btn-primary' : '') + (o.cls ? ' ' + o.cls : ''), label);
    b.type = 'button';
    if (o.key) { b.dataset.key = o.key; b.setAttribute('aria-keyshortcuts', o.key); }
    if (o.autofocus) b.dataset.autofocus = '1';
    b.addEventListener('click', e => {
      emit(o.toggle ? 'ui:toggle' : 'ui:click');
      if (o.onClick) o.onClick(e, b);
      if (o.action) emit('ui:action', { action: o.action });
    });
    return b;
  }

  function focusables(root) {
    return Array.from(root.querySelectorAll(FOCUSABLE)).filter(el => el.getClientRects().length > 0 && !el.closest('[hidden]'));
  }
  function focusFirst(rec) {
    const list = focusables(rec.el);
    const pick = list.find(e => e.dataset.autofocus) || list[0];
    if (pick) pick.focus({ preventScroll: true });
  }

  function topRec(names) {
    let best = null;
    for (const n in reg) {
      if (names && names.indexOf(n) === -1) continue;
      const r = reg[n];
      if (!best || Z[n] > Z[best.name] || (Z[n] === Z[best.name] && r.seq > best.seq)) best = r;
    }
    return best;
  }

  /* ---------------- open / close ---------------- */
  const builders = {};

  function show(name, data) {
    const build = builders[name];
    if (!build) return;
    if (reg[name]) {
      if (OVERLAYS.indexOf(name) !== -1) { focusFirst(reg[name]); return; }
      dropNow(name);
    }
    const rec = { name, seq: ++seq, data, timers: [], offs: [], opener: null, el: null, body: null };
    if (OVERLAYS.indexOf(name) !== -1) rec.opener = document.activeElement;
    const sec = h('section', 'scr scr-' + name);
    sec.style.zIndex = String(Z[name]);
    sec.dataset.screen = name;
    if (rm()) sec.classList.add('rm');
    const dim = h('div', 'scr-dim');
    const body = h('div', 'scr-body');
    rec.el = sec; rec.body = body;
    reg[name] = rec;
    try {
      build(body, data || {}, rec);
    } catch (err) {
      delete reg[name];
      throw err;
    }
    sec.append(dim, body);
    if (rec.beforeMount) rec.beforeMount(sec);
    host().append(sec);
    if (rec.mounted) rec.mounted();
    focusFirst(rec);
  }

  function teardown(rec) {
    rec.timers.forEach(clearTimeout);
    rec.timers = [];
    rec.offs.forEach(fn => { try { fn(); } catch (e) { /* teardown must finish */ } });
    rec.offs = [];
  }

  function dropNow(name) {
    const rec = reg[name];
    if (!rec) return;
    delete reg[name];
    teardown(rec);
    rec.el.remove();
  }

  function hide(name) {
    const rec = reg[name];
    if (!rec) return;
    delete reg[name];
    teardown(rec);
    const el = rec.el;
    el.inert = true;
    el.classList.add('leaving');
    if (rm()) el.classList.add('rm');
    setTimeout(() => el.remove(), rm() ? LEAVE_RM_MS + 30 : LEAVE_MS + 30);
    if (rec.opener) {
      const o = rec.opener;
      if (o !== document.body && document.contains(o) && typeof o.focus === 'function' && !o.closest('.leaving')) o.focus({ preventScroll: true });
    }
  }

  function isOpen(name) { return !!reg[name]; }

  /* Keyboard: Escape closes the topmost overlay (and stops there); Tab stays inside the topmost open screen. */
  window.addEventListener('keydown', e => {
    const top = topRec(null);
    if (!top) return;
    if (e.key === 'Escape') {
      const ov = topRec(OVERLAYS);
      if (ov) { e.preventDefault(); e.stopImmediatePropagation(); hide(ov.name); }
      return;
    }
    if (e.key !== 'Tab') return;
    const list = focusables(top.el);
    if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1], a = document.activeElement;
    if (!top.el.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }, true);

  function dialog(rec, labelledBy) {
    rec.el.setAttribute('role', 'dialog');
    rec.el.setAttribute('aria-modal', 'true');
    if (labelledBy) rec.el.setAttribute('aria-labelledby', labelledBy);
  }

  /* ---------------- shared pieces ---------------- */
  function kbdStrip(items) {
    const strip = h('div', 'keystrip');
    items.forEach(([k, label]) => {
      const it = h('span', 'ks');
      add(it, h('kbd', 'kbd', k), h('span', null, label));
      strip.append(it);
    });
    return strip;
  }

  function seg(group, label, options, current, onPick) {
    const wrap = h('div', 'seg');
    wrap.setAttribute('role', 'radiogroup');
    wrap.setAttribute('aria-label', label);
    const btns = options.map(([value, text]) => {
      const b = h('button', 'seg-btn', text);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.value = value;
      b.addEventListener('click', () => { onPick(value); set(value); emit('ui:toggle'); });
      wrap.append(b);
      return b;
    });
    function set(v) { btns.forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === v))); }
    set(current);
    wrap.set = set;
    return wrap;
  }

  function cfoBlock() {
    const root = h('div', 'cfo');
    const av = h('div', 'cfo-avatar');
    av.setAttribute('aria-hidden', 'true');
    const svg = sv('svg', { viewBox: '0 0 40 40', width: 40, height: 40 });
    svg.append(
      sv('circle', { cx: 20, cy: 20, r: 19.5, class: 'av-bg' }),
      sv('path', { d: 'M5 36 C8 27 14 25 20 25 C26 25 32 27 35 36 A19.5 19.5 0 0 1 5 36 Z', class: 'av-suit' }),
      sv('path', { d: 'M15 25.5 L20 32 L25 25.5 Z', class: 'av-shirt' }),
      sv('circle', { cx: 20, cy: 15, r: 6, class: 'av-head' }),
      sv('path', { d: 'M18.4 27.5 H21.6 L22.6 31 L20 38 L17.4 31 Z', class: 'av-tie' }),
    );
    av.append(svg);
    const col = h('div', 'cfo-col');
    const who = h('div', 'cfo-who label', 'CFO');
    const bubble = h('div', 'bubble');
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-live', 'polite');
    const text = h('div', 'bubble-text');
    const typing = h('span', 'typing');
    typing.setAttribute('aria-label', 'CFO is typing');
    typing.append(h('i'), h('i'), h('i'));
    text.append(typing);
    bubble.append(text);
    const model = h('div', 'cfo-model');
    add(col, who, bubble, model);
    add(root, av, col);
    return { el: root, text, model };
  }

  function setCfoLine(text, modelLabel) {
    const rec = topRec(CFO_SCREENS);
    if (!rec || !rec.cfo) return;
    const t = rec.cfo.text;
    t.replaceChildren(document.createTextNode(String(text == null ? '' : text)));
    t.classList.remove('fade');
    void t.offsetWidth;
    t.classList.add('fade');
    rec.cfo.model.textContent = modelLabel || '';
  }

  /* ---------------- START ---------------- */
  function qrCard(caption) {
    const q = CS.util.qr();
    if (!q) return null;
    const box = h('div', 'qr-card');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + q.n + ' ' + q.n);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'QR code: ' + q.url);
    svg.setAttribute('shape-rendering', 'crispEdges');
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', q.n); bg.setAttribute('height', q.n); bg.setAttribute('fill', '#fff');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', q.d); p.setAttribute('fill', '#000');
    svg.append(bg, p);
    add(box, svg, h('span', 'qr-cap', caption));
    return box;
  }

  /* Start-screen backdrop: the game's thesis in motion. Your bill runs along the horizon as a glowing line; the snake
     rides above it eating green savings; every bite dips the bill and prints a line on the receipt (onBite).
     Draws at most 1.5x DPR, pauses while the tab is hidden, stops when the Start screen goes away, one still frame
     under reduced motion. */
  function heroScene(cv, onBite) {
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const RM = CS.util.reducedMotion(), tok = n => CS.util.cssVar(n);
    const OK = tok('--ok') || '#35e07a';
    const glow = document.createElement('canvas'), gx = glow.getContext('2d');
    glow.width = 192; glow.height = 108;
    let W = 1, H = 1, DPR = 1, narrow = false;
    const fit = () => {
      const r = cv.getBoundingClientRect();
      DPR = Math.min(1.5, window.devicePixelRatio || 1); W = Math.max(1, r.width); H = Math.max(1, r.height); narrow = W < 760;
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    };
    fit();
    let mx = 0, my = 0;
    const onMove = e => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; };
    window.addEventListener('resize', fit);
    window.addEventListener('pointermove', onMove);
    const st = CS.state.current && CS.state.current.settings;
    const greens = Object.keys(CS.CONFIG.items).filter(k => {
      const it = CS.CONFIG.items[k];
      return it.kind === 'green' && !it.boss && !it.rare && CS.content.lesson(k) && CS.content.inTrack(k, st && st.track);
    });
    // Head path: a slow loop on the right (desktop) or along the bottom (phones), so the copy stays readable.
    const head = tt => narrow
      ? [W * (0.5 + 0.42 * Math.sin(tt * 0.00034)), H - 44 + 8 * Math.sin(tt * 0.0011)]
      : [W * (0.71 + 0.2 * Math.sin(tt * 0.00031)), H * (0.56 + 0.12 * Math.sin(tt * 0.00067))];
    const lineBase = () => (narrow ? H - 10 : H * 0.88);
    let dip = 0, saved = 0, nextAt = 600;
    const tokens = [], P = [], labels = [];
    const trail = Array.from({ length: 80 }, (_, i) => head(-1300 + i * 16));   // the snake already has a body on frame one
    const t0 = performance.now();
    let last = t0;
    function frame(now) {
      if (!cv.isConnected) { window.removeEventListener('resize', fit); window.removeEventListener('pointermove', onMove); return; }
      if (!RM) requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(50, now - last), tt = now - t0;
      last = now;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#06071a'); bg.addColorStop(1, '#0b0d22');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const hz = H * 0.62, vx = W * (narrow ? 0.5 : 0.66) + mx * 30;
      // floor grid rushing toward the viewer
      ctx.lineWidth = 1;
      for (let i = -14; i <= 14; i++) { ctx.strokeStyle = 'rgba(154,163,194,0.07)'; ctx.beginPath(); ctx.moveTo(vx + i * 8, hz); ctx.lineTo(vx + i * W * 0.11, H); ctx.stroke(); }
      const sp = RM ? 0 : (tt / 2600) % 1;
      for (let k = 0; k < 10; k++) {
        const z = (k + sp) / 10, y = hz + (H - hz) * z * z;
        ctx.strokeStyle = 'rgba(154,163,194,' + (0.12 * z) + ')'; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      // far skyline (parallax)
      ctx.fillStyle = 'rgba(154,163,194,0.05)';
      for (let i = 0; i < 46; i++) { const bw = W / 46, bh = H * (0.03 + 0.06 * Math.abs(Math.sin(i * 1.9))); ctx.fillRect(i * bw + mx * 10, hz - bh, bw - 2, bh); }
      // the bill: a line across the horizon, lower while savings land
      dip *= Math.pow(0.5, dt / 5000);
      const by = x => lineBase() - (narrow ? 14 : H * 0.08) * (0.55 + 0.45 * Math.sin(x * 0.005 + tt * 0.00018) * Math.cos(x * 0.0019 - tt * 0.00011)) + dip * H * 0.06 + my * 8;
      const ag = ctx.createLinearGradient(0, lineBase() - H * 0.2, 0, H);
      ag.addColorStop(0, 'rgba(232,236,248,0.10)'); ag.addColorStop(1, 'rgba(232,236,248,0)');
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W + 12; x += 12) ctx.lineTo(x, by(x));
      ctx.lineTo(W, H); ctx.closePath(); ctx.fillStyle = ag; ctx.fill();
      ctx.beginPath();
      for (let x = 0; x <= W + 12; x += 12) (x ? ctx.lineTo(x, by(x)) : ctx.moveTo(x, by(x)));
      const g = Math.min(1, dip);
      ctx.strokeStyle = 'rgba(' + Math.round(232 - 179 * g) + ',' + Math.round(236 - 12 * g) + ',' + Math.round(248 - 126 * g) + ',0.75)';
      ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = 'rgba(154,163,194,0.7)'; ctx.font = '600 10px ' + (tok('--font-mono') || 'monospace'); ctx.textAlign = 'right';
      if (!narrow) ctx.fillText('YOUR MONTHLY BILL', W - 16, by(W - 16) - 10);
      // savings to eat: placed on the snake's own future path, so it always arrives
      if (!RM && tt > nextAt && tokens.length < 3 && greens.length) {
        const at = tt + 1800 + Math.random() * 1400;
        tokens.push({ at, k: greens[Math.floor(Math.random() * greens.length)], born: tt });
        nextAt = tt + 1100 + Math.random() * 900;
      }
      const [hx0, hy0] = head(tt), hx = hx0 + mx * 18, hy = hy0 + my * 12;
      trail.push([hx, hy]);
      if (trail.length > 400) trail.shift();
      const S = narrow ? 13 : 15;
      for (let i = tokens.length - 1; i >= 0; i--) {
        const o = tokens[i], [x0, y0] = head(o.at), x = x0 + mx * 18, y = y0 + my * 12 + 3 * Math.sin(tt / 300 + i);
        if (Math.hypot(x - hx, y - hy) < S * 1.2 || tt > o.at + 400) {
          tokens.splice(i, 1);
          const it = CS.CONFIG.items[o.k], amt = Math.round((300 + Math.random() * 2100) / 10) * 10;
          saved += amt; dip = Math.min(1.6, dip + 0.6);
          for (let c = 0; c < 14; c++) P.push({ x, y, vx: (Math.random() - 0.5) * 220, vy: (Math.random() - 0.7) * 200, age: 0, life: 700 + Math.random() * 400 });
          labels.push({ x, y, txt: '−$' + amt.toLocaleString('en-US'), age: 0 });
          if (onBite) onBite(it.name, amt, saved);
          continue;
        }
        const k = Math.min(1, (tt - o.born) / 400), s = 22 * (0.6 + 0.4 * k);
        ctx.save(); ctx.globalAlpha = k; ctx.translate(x, y);
        ctx.shadowColor = OK; ctx.shadowBlur = 16;
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-s / 2, -s / 2, s, s, 6); else ctx.rect(-s / 2, -s / 2, s, s);
        ctx.fillStyle = '#0c1a16'; ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = OK; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = OK; ctx.font = '700 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(CS.CONFIG.items[o.k].glyph, 0, 1); ctx.restore();
      }
      // the snake: segments spaced along its own trail
      const segs = [[hx, hy]], gap = S * 1.15;      // exact spacing along the trail, whatever the frame rate
      let cur = [hx, hy], need = gap;
      for (let i = trail.length - 1; i > 0 && segs.length < 16;) {
        const p = trail[i - 1], dx = p[0] - cur[0], dy = p[1] - cur[1], dl = Math.hypot(dx, dy);
        if (dl >= need && dl > 0) { cur = [cur[0] + dx * need / dl, cur[1] + dy * need / dl]; segs.push(cur); need = gap; }
        else { need -= dl; cur = p; i--; }
      }
      for (let j = segs.length - 1; j >= 0; j--) {
        const [x, y] = segs[j], s = S * (j === 0 ? 1.1 : 1 - j * 0.015);
        if (j === 0) { ctx.shadowColor = CS.util.cssVar('--head'); ctx.shadowBlur = 18; }
        ctx.fillStyle = j === 0 ? CS.util.cssVar('--head') : '#ff9f43';
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - s / 2, y - s / 2, s, s, 4); else ctx.rect(x - s / 2, y - s / 2, s, s); ctx.fill();
        ctx.shadowBlur = 0;
      }
      // bursts and floating amounts
      for (let i = P.length - 1; i >= 0; i--) {
        const q = P[i]; q.age += dt; q.vy += 300 * dt / 1000; q.x += q.vx * dt / 1000; q.y += q.vy * dt / 1000;
        if (q.age > q.life) { P.splice(i, 1); continue; }
        ctx.globalAlpha = 1 - q.age / q.life; ctx.fillStyle = OK; ctx.fillRect(q.x - 1.5, q.y - 1.5, 3, 3);
      }
      ctx.font = '700 13px ' + (tok('--font-mono') || 'monospace'); ctx.textAlign = 'center';
      for (let i = labels.length - 1; i >= 0; i--) {
        const o = labels[i]; o.age += dt;
        if (o.age > 1400) { labels.splice(i, 1); continue; }
        ctx.globalAlpha = 1 - o.age / 1400; ctx.fillStyle = OK; ctx.fillText(o.txt, o.x, o.y - 18 - o.age * 0.03);
      }
      ctx.globalAlpha = 1;
      // keep the copy readable: a soft ink scrim behind the left column (desktop) or the top (phones)
      const sc = narrow ? ctx.createLinearGradient(0, 0, 0, H * 0.8) : ctx.createLinearGradient(0, 0, W * 0.62, 0);
      sc.addColorStop(0, 'rgba(6,7,26,0.86)'); sc.addColorStop(1, 'rgba(6,7,26,0)');
      ctx.fillStyle = sc; ctx.fillRect(0, 0, W, H);
      // bloom: shrink the frame (free blur) and add it back
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      gx.clearRect(0, 0, 192, 108); gx.drawImage(cv, 0, 0, 192, 108);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35; ctx.drawImage(glow, 0, 0, cv.width, cv.height);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    requestAnimationFrame(frame);
  }

  builders.start = function (body, data, rec) {
    rec.el.setAttribute('role', 'region');
    rec.el.setAttribute('aria-label', 'Cost Snake title screen');
    const hero = h('div', 'start-hero');
    const title = h('h1', 'title');
    title.setAttribute('aria-label', 'COST SNAKE');
    [...'COST SNAKE'].forEach((ch, i) => {                // letters rise in one by one (CSS), the underline is the snake
      const sp = h('span', ch === ' ' ? 'ch sp' : 'ch', ch === ' ' ? ' ' : ch);
      sp.style.setProperty('--i', i); sp.setAttribute('aria-hidden', 'true'); title.append(sp);
    });
    const sub = h('p', 'subtitle');
    add(sub, document.createTextNode('Learn how companies cut their '), h('span', 'sub-sonnet', 'cloud'), document.createTextNode(' and '), h('span', 'sub-opus', 'AI'), document.createTextNode(' bills'));
    const actions = h('div', 'start-actions');
    const startBtn = button('Start', {
      primary: true, key: 'Enter', action: 'start',
      onClick: () => { if (data.firstVisit) CS.persist.set('seenHint', true); },
    });
    add(actions, startBtn,
      button('Quick Play · 2 min', { action: 'quick' }),
      button('Daily challenge', { action: 'daily' }),
      button('Knowledge check', { action: 'check' }),
      button('What would I save?', { action: 'calc' }),
      button('How to play', { key: 'H', action: 'howto' }),
      button('Settings', { key: 'S', action: 'settings' }));
    const st0 = (CS.state && CS.state.current && CS.state.current.settings) || {};
    const trackRow = h('div', 'track-row');
    add(trackRow, h('span', 'label', 'What do you want to learn?'),
      seg('track', 'Learning track', [['all', 'Everything'], ['cloud', 'Cloud (AWS)'], ['ai', 'AI costs']],
        st0.track || 'all', v => { if (CS.main) CS.main.setSetting('track', v); }));
    add(hero,
      h('p', 'eyebrow label', 'A FinOps game'), title, sub,
      h('p', 'tagline', 'Every resource has a price.'),
      kbdStrip([['← ↑ → ↓', 'move'], ['H', 'Field Guide'], ['P', 'pause']]),
      trackRow, actions);
    if (data.due) hero.append(h('p', 'review-due', '↻ ' + data.due + (data.due === 1 ? ' lesson is' : ' lessons are') + ' due for review: watch for them in this run\'s quizzes.'));
    if (data.firstVisit) {
      const hint = h('div', 'start-hint');
      hint.setAttribute('role', 'note');
      const dismiss = h('button', 'btn-link', 'Dismiss');
      dismiss.type = 'button';
      dismiss.addEventListener('click', () => {
        emit('ui:click');
        CS.persist.set('seenHint', true);
        hint.remove();
        startBtn.focus();
      });
      add(hint, h('span', null, 'Collect green savings, avoid red spend, and keep the ceiling up.'), dismiss);
      hero.append(hint);
    }
    const qrc = qrCard('Scan to play on your phone');
    if (qrc) { qrc.classList.add('qr-start'); body.append(qrc); }
    // Live backdrop + the receipt it prints: every saving the snake eats becomes a line.
    const bgc = h('canvas', 'hero-bg');
    bgc.setAttribute('aria-hidden', 'true');
    const rcpt = h('aside', 'hero-receipt'), lines = h('ol', 'hr-lines'), total = h('b', null, '$0');
    rcpt.setAttribute('aria-hidden', 'true');
    const tot = h('div', 'hr-total');
    add(tot, h('span', null, 'SAVED'), total);
    add(rcpt, h('div', 'hr-head', 'SAVINGS RECEIPT'), h('div', 'hr-sub', 'live demo · the snake is eating'), lines, tot);
    body.prepend(bgc, rcpt);
    requestAnimationFrame(() => heroScene(bgc, (name, amt, sum) => {
      const li = h('li');
      add(li, h('span', null, name), h('span', 'hr-amt', '−$' + amt.toLocaleString('en-US')));
      lines.append(li);
      while (lines.children.length > 6) lines.firstChild.remove();
      total.textContent = '$' + sum.toLocaleString('en-US');
    }));
    const foot = h('p', 'start-foot mono');
    foot.textContent = 'v' + (data.version || CS.CONFIG.version) + ' · seed ' + data.seed + ' · ' + CS.CONFIG.credits;
    add(body, hero, foot);
  };

  /* ---------------- PAUSE ---------------- */
  builders.pause = function (body, d, rec) {
    const C = CS.CONFIG;
    const card = h('div', 'card scr-card pause-card');
    const tid = id('t');
    dialog(rec, tid);
    const title = h('h2', 'panel-title', 'Paused');
    title.id = tid;
    const legend = h('div', 'legend');
    add(legend, h('div', 'label', 'Legend'),
      h('p', 'legend-len', plural(d.length || 0, 'segment', 'segments') + ' long'));
    const ow = h('div', 'ow');
    const optim = h('span', 'ow-opt');
    add(optim, h('b', 'mono', (d.optimizedPct || 0) + '%'), document.createTextNode(' OPTIMIZED'));
    const waste = h('span', 'ow-waste');
    add(waste, h('b', 'mono', (d.wastePct || 0) + '%'), document.createTextNode(' WASTE'));
    add(ow, optim, waste);
    const owBar = h('div', 'ow-bar');
    owBar.setAttribute('aria-hidden', 'true');
    const optFill = h('i', 'ow-bar-opt');
    optFill.style.flexGrow = String(d.optimizedPct || 0);
    const wasteFill = h('i', 'ow-bar-waste');
    wasteFill.style.flexGrow = String(d.wastePct || 0);
    add(owBar, optFill, wasteFill);
    const stack = h('div', 'stack');
    stack.setAttribute('aria-hidden', 'true');
    const list = h('ul', 'svc-list');
    (d.services || []).forEach(s => {
      const color = CS.util.svc(s.service).color;
      if (s.count > 0) {
        const part = h('i');
        part.style.flexGrow = String(s.count);
        part.style.background = color;
        part.title = s.label + ' ' + s.pct + '%';
        stack.append(part);
      }
      const li = h('li', 'svc-item');
      const g = h('span', 'svc-glyph mono', s.glyph);
      g.style.color = color;
      g.setAttribute('aria-hidden', 'true');
      add(li, g, h('span', 'svc-name', s.label), h('span', 'svc-pct mono', s.pct + '%'));
      list.append(li);
    });
    add(legend, ow, owBar, h('div', 'label legend-sub', 'By service'), stack, list);
    const controls = kbdStrip([['← ↑ → ↓', 'move'], ['H', 'Field Guide'], ['P', 'pause'], ['M', 'mute']]);
    controls.classList.add('controls');
    const actions = h('div', 'btn-row');
    add(actions,
      button('Resume', { primary: true, key: 'Enter', action: 'resume' }),
      button('Restart', { key: 'R', action: 'restart' }),
      button('Settings', { key: 'S', action: 'settings' }),
      button('Quit to title', { key: 'Q', action: 'title' }));
    add(card, title, legend, controls, actions);
    body.append(card);
  };

  /* ---------------- SETTINGS ---------------- */
  builders.settings = function (body, d, rec) {
    const C = CS.CONFIG;
    const card = h('div', 'card scr-card settings-card');
    const tid = id('t');
    dialog(rec, tid);
    const title = h('h2', 'panel-title', 'Settings');
    title.id = tid;
    const st = settingsNow();

    /* Sound */
    const secSound = h('section', 'set-sec');
    secSound.append(h('h3', 'label', 'Sound'));
    const soundRow = h('div', 'set-row');
    const soundLabel = h('span', 'set-name', 'Sound');
    const soundBtn = h('button', 'btn toggle');
    soundBtn.type = 'button';
    soundBtn.setAttribute('role', 'switch');
    soundBtn.dataset.key = 'M';
    soundBtn.setAttribute('aria-keyshortcuts', 'M');
    soundBtn.setAttribute('aria-label', 'Sound');
    const syncSound = () => {
      const on = settingsNow().sound !== false;
      soundBtn.textContent = on ? 'On' : 'Off';
      soundBtn.setAttribute('aria-checked', String(on));
    };
    soundBtn.addEventListener('click', () => {
      setSetting('sound', !(settingsNow().sound !== false));
      syncSound();
      emit('ui:toggle');
    });
    syncSound();
    add(soundRow, soundLabel, soundBtn);

    const volRow = h('div', 'set-row');
    const volId = id('vol');
    const volLabel = h('label', 'set-name', 'Volume');
    volLabel.htmlFor = volId;
    const volWrap = h('div', 'vol-wrap');
    const vol = h('input', 'range');
    vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.step = '1'; vol.id = volId;
    const volOut = h('output', 'vol-out mono');
    const showVol = () => { volOut.textContent = vol.value + '%'; };
    vol.value = String(Math.round((st.volume == null ? 0.8 : st.volume) * 100));
    vol.addEventListener('input', () => { showVol(); setSetting('volume', Number(vol.value) / 100); });
    vol.addEventListener('change', () => emit('ui:click'));
    showVol();
    add(volWrap, vol, volOut);
    add(volRow, volLabel, volWrap);
    add(secSound, soundRow, volRow);

    /* Motion */
    const secMotion = h('section', 'set-sec');
    secMotion.append(h('h3', 'label', 'Motion'));
    const motionRow = h('div', 'set-row');
    const motion = seg('motion', 'Motion', [['system', 'System'], ['reduced', 'Reduced'], ['full', 'Full']],
      st.motion || 'system', v => setSetting('motion', v));
    add(motionRow, h('span', 'set-name', 'Animation'), motion);
    secMotion.append(motionRow);
    const cardRow = h('div', 'set-row');
    const cards = seg('lessonCards', 'Lesson cards', [['on', 'Spotlight + slow-mo'], ['off', 'Toasts only']],
      st.lessonCards === false ? 'off' : 'on', v => setSetting('lessonCards', v === 'on'));
    add(cardRow, h('span', 'set-name', 'Lesson cards'), cards);
    secMotion.append(cardRow);
    const musRow = h('div', 'set-row');
    add(musRow, h('span', 'set-name', 'Music'), seg('music', 'Music', [['on', 'On'], ['off', 'Off']],
      st.music === false ? 'off' : 'on', v => setSetting('music', v === 'on')));
    const cvdRow = h('div', 'set-row');
    add(cvdRow, h('span', 'set-name', 'Colors'), seg('cvd', 'Colors', [['off', 'Default'], ['on', 'Colorblind-safe']],
      st.cvd ? 'on' : 'off', v => setSetting('cvd', v === 'on')));
    const steerRow = h('div', 'set-row');
    add(steerRow, h('span', 'set-name', 'Touch steering'), seg('steer', 'Touch steering', [['swipe', 'Swipe'], ['tap', 'Tap sides'], ['pad', 'Arrow pad']],
      st.steer || 'swipe', v => setSetting('steer', v)));
    secMotion.append(musRow, cvdRow, steerRow);
    if (window.speechSynthesis) {
      const spRow = h('div', 'set-row');
      add(spRow, h('span', 'set-name', 'Read lessons aloud'), seg('speak', 'Read lessons aloud', [['on', 'On'], ['off', 'Off']],
        st.speak ? 'on' : 'off', v => setSetting('speak', v === 'on')));
      secMotion.append(spRow);
    }
    if (navigator.vibrate) {
      const hapRow = h('div', 'set-row');
      add(hapRow, h('span', 'set-name', 'Vibration'), seg('haptics', 'Vibration', [['on', 'On'], ['off', 'Off']],
        st.haptics === false ? 'off' : 'on', v => setSetting('haptics', v === 'on')));
      secMotion.append(hapRow);
    }

    /* CFO narrator */
    const secCfo = h('section', 'set-sec');
    secCfo.append(h('h3', 'label', 'CFO narrator (Claude)'));
    const keyId = id('key');
    const keyLabel = h('label', 'set-name', 'API key');
    keyLabel.htmlFor = keyId;
    const key = h('input', 'field mono');
    key.id = keyId; key.type = 'password'; key.autocomplete = 'off'; key.spellcheck = false;
    key.setAttribute('autocapitalize', 'off');
    key.setAttribute('data-lpignore', 'true');
    const hasKey = () => !!(CS.narrator && CS.narrator.hasKey && CS.narrator.hasKey());
    key.placeholder = hasKey() ? 'Key held in memory for this tab' : 'Paste an Anthropic API key';
    const showBtn = h('button', 'btn', 'Show');
    showBtn.type = 'button';
    showBtn.setAttribute('aria-pressed', 'false');
    showBtn.addEventListener('click', () => {
      const on = key.type === 'password';
      key.type = on ? 'text' : 'password';
      showBtn.setAttribute('aria-pressed', String(on));
      emit('ui:toggle');
    });
    const keyRow = h('div', 'key-row');
    add(keyRow, key, showBtn);

    const status = h('p', 'status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const paintStatus = () => {
      let text, cls = '';
      if (narr.state === 'busy') text = 'Testing…';
      else if (narr.state === 'ok' && hasKey()) { text = 'Connected'; cls = 'is-ok'; }
      else if (narr.state === 'err' && hasKey()) { text = narr.msg; cls = 'is-err'; }
      else text = hasKey() ? 'Key set' : 'Not set';
      status.textContent = text;
      status.className = 'status' + (cls ? ' ' + cls : '');
    };
    key.addEventListener('input', () => {
      if (CS.narrator) CS.narrator.setKey(key.value);
      narr.state = ''; narr.msg = '';
      paintStatus();
    });

    const testBtn = button('Test connection', {
      onClick: async (e, b) => {
        if (narr.state === 'busy') return;
        if (!hasKey()) { narr.state = ''; paintStatus(); return; }
        narr.state = 'busy'; b.disabled = true; paintStatus();
        let res;
        try { res = await CS.narrator.test(); } catch (err) { res = { ok: false, message: 'Test failed' }; }
        narr.state = res && res.ok ? 'ok' : 'err';
        narr.msg = (res && res.message) || 'Test failed';
        b.disabled = false;
        if (reg.settings === rec) paintStatus();
      },
    });
    const forgetBtn = button('Forget key', {
      onClick: () => {
        if (CS.narrator) CS.narrator.forgetKey();
        key.value = ''; key.type = 'password';
        showBtn.setAttribute('aria-pressed', 'false');
        key.placeholder = 'Paste an Anthropic API key';
        narr.state = ''; narr.msg = '';
        paintStatus();
      },
    });
    const keyActions = h('div', 'btn-row btn-row-start');
    add(keyActions, testBtn, forgetBtn);

    const modelRow = h('div', 'set-row');
    const model = seg('model', 'Narrator model', [['sonnet', 'Sonnet — fast and cheap'], ['opus', 'Opus — premium roast']],
      st.narratorModel || 'sonnet', v => { setSetting('narratorModel', v); narr.state = ''; narr.msg = ''; paintStatus(); });
    add(modelRow, h('span', 'set-name', 'Model'), model);

    const statusRow = h('div', 'set-row');
    add(statusRow, h('span', 'set-name', 'Status'), status);
    paintStatus();

    add(secCfo, add(h('div', 'set-row set-row-stack'), keyLabel, keyRow), keyActions, modelRow, statusRow,
      h('p', 'note', 'Your key stays in this tab\'s memory and is sent only to api.anthropic.com. It is never saved. Use a key with a small spend limit.'),
      h('p', 'note', 'Offline lines are used whenever Claude can\'t answer within 4 seconds.'));

    const actions = h('div', 'btn-row');
    add(actions, button('Close', { primary: true, key: 'Esc', onClick: () => hide('settings') }));
    add(card, title, secSound, secMotion, secCfo, actions);
    body.append(card);

    // M toggles sound in main even while this panel is open; keep the switch honest.
    const onKey = e => {
      if ((e.key === 'm' || e.key === 'M') && !(e.target && e.target.matches && e.target.matches('input, textarea'))) setTimeout(syncSound, 0);
    };
    window.addEventListener('keydown', onKey);
    rec.offs.push(() => window.removeEventListener('keydown', onKey));
  };

  /* ---------------- HOW TO PLAY ---------------- */
  builders.howto = function (body, d, rec) {
    const card = h('div', 'card scr-card howto-card');
    const tid = id('t');
    dialog(rec, tid);
    const title = h('h2', 'panel-title', 'How to play');
    title.id = tid;
    const list = h('ol', 'howto-list');
    (CS.content.howTo || []).forEach(line => {
      const li = h('li', 'howto-item');
      const g = h('span', 'howto-glyph mono', line.glyph);
      g.setAttribute('aria-hidden', 'true');
      add(li, g, h('span', 'howto-text', line.text));
      list.append(li);
    });
    const gid = id('gl');
    const toggle = h('button', 'btn', 'Glossary');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', gid);
    const gloss = h('dl', 'glossary');
    gloss.id = gid;
    gloss.hidden = true;
    (CS.content.glossary || []).forEach(g => add(gloss, h('dt', null, g.term), h('dd', null, g.def)));
    toggle.addEventListener('click', () => {
      const open = gloss.hidden;
      gloss.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      emit('ui:toggle');
    });
    const actions = h('div', 'btn-row');
    add(actions, button('Close', { primary: true, key: 'Esc', onClick: () => hide('howto') }));
    const guide = fieldGuide();
    add(card, title, list, guide, toggle, gloss, actions);
    body.append(card);
  };

  /* ---------------- SMALL SCREEN / CRASH ---------------- */
  // Spotlight: a glanceable, non-blocking headline for a first discovery. No buttons, no focus, no pause;
  // the snake is in bullet-time underneath. Details are read later in the invoice debrief / Field Guide.
  builders.spotlight = function (body, L) {
    const el = h('div', 'spot ' + (L.good ? 'is-good' : 'is-bad'));
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    const g = h('span', 'spot-glyph mono', L.glyph || '');
    g.setAttribute('aria-hidden', 'true');
    const txt = h('div', 'spot-text');
    add(txt, h('span', 'spot-kind', (L.good ? 'NEW SAVING · ' : 'NEW TRAP · ') + L.title + '  ·  ' + (L.index || 1) + '/' + (L.total || 1)),
      h('strong', 'spot-head', L.headline || L.title));
    add(el, g, txt);
    body.append(el);
  };

  // Coach mark for the guided start: a bubble pointing at a board cell. Non-blocking, never focused.
  builders.coach = function (body, d) {
    const el = h('div', 'coachmark');
    el.setAttribute('role', 'status');
    el.textContent = d.text;
    body.append(el);
    const place = () => {
      const fr = document.getElementById('frame');
      if (!fr || !CS.renderBoard) return;
      const fb = fr.getBoundingClientRect(), c = CS.renderBoard.cellToPx(d.col, d.row);
      const half = el.offsetWidth / 2 + 8;            // keep the bubble on screen on narrow phones
      el.style.left = Math.round(CS.util.clamp(fb.left + c.x + c.size / 2, half, innerWidth - half)) + 'px';
      el.style.top = Math.round(fb.top + c.y - 10) + 'px';
    };
    requestAnimationFrame(place);
  };

  // Before/after knowledge check (3 questions). phase 'pre' | 'post' asks; 'result' shows the before -> after score.
  builders.check = function (body, d, rec) {
    const card = h('div', 'card scr-card check-card');
    const tid = id('ck');
    dialog(rec, tid);
    if (d.phase === 'result') {
      const t = h('h2', 'panel-title', 'You went from ' + d.pre + '/' + d.n + ' to ' + d.post + '/' + d.n);
      t.id = tid;
      const ul = h('ul', 'learn-list');
      d.review.forEach(x => {
        const li = h('li', 'learn-item ' + (x.after ? 'is-good' : 'is-bad'));
        const txt = h('div', 'learn-text');
        add(txt, h('strong', null, x.q), h('span', null, 'Answer: ' + x.answer + ' · ' + x.why),
          h('em', 'guide-fact', 'Before: ' + (x.before ? 'right' : 'wrong') + ' · After: ' + (x.after ? 'right' : 'wrong')));
        li.append(txt);
        ul.append(li);
      });
      add(card, t, ul, h('div', 'btn-row', button('Close', { primary: true, action: 'checkDone', autofocus: true })));
    } else {
      const t = h('h2', 'panel-title', (d.phase === 'pre' ? 'Before you play' : 'After the run') + ' · question ' + (d.i + 1) + ' of ' + d.n);
      t.id = tid;
      const q = h('p', 'lc-how', d.q);
      const opts = h('div', 'rc-opts');
      d.options.forEach((o, i) => opts.append(button((i + 1) + '. ' + o, { onClick: () => emit('ui:action', { action: 'checkAnswer', choice: i }) })));
      add(card, t, q, opts, h('p', 'caption', d.phase === 'pre' ? 'No peeking: answers come after your run.' : 'Same questions as before the run.'));
    }
    body.append(card);
  };

  /* Lesson film: a ~32-second motion piece generated from the lesson (no video files; every lesson gets one).
     Seven shots joined by studio transitions: sting → (curtain) chart hook → (zoom-through) glass-tile hero →
     (diagonal wipe) orbiting 3D bill → (whip pan) how it works → (dip) proof number → (dip) snake outro.
     Expo easing, masked type, odometer rolls, cheap bloom (downsampled frame added back), music + synced sound. */
  builders.video = function (body, d, rec) {
    const l = CS.content.lesson(d.id);
    if (!l) return;
    const decoy = !!(CS.CONFIG.items[d.id] || {}).decoy, good = l.good, ai = l.topic === 'ai', RM = CS.util.reducedMotion();
    const card = h('div', 'card scr-card video-card');
    const tid = id('t');
    dialog(rec, tid);
    const title = h('h2', 'panel-title', l.title);
    title.id = tid;
    const cv = h('canvas', 'video-canvas');
    const VW = 640, VH = 360, DPR = 2;
    cv.width = VW * DPR; cv.height = VH * DPR;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Lesson film: ' + l.headline);
    const cap = h('p', 'video-cap');
    cap.setAttribute('aria-live', 'polite');
    const bar = h('div', 'video-bar'), fill = h('i');
    bar.append(fill);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const off = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
    const glowC = off(160, 90), gx = glowC.getContext('2d'), prevC = off(cv.width, cv.height), px2 = prevC.getContext('2d');

    // ---- look ----
    const tok = n => CS.util.cssVar(n);
    const C1 = tok('--text-1') || '#e8ecf8', C2 = tok('--text-2') || '#9aa3c2', OK = tok('--ok') || '#35e07a',
      BAD = tok('--danger') || '#ff3b5c', WARN = tok('--warn') || '#ffb020', INK = '#06071a';
    const TONE = decoy ? WARN : good ? OK : BAD;
    const UI = tok('--font-ui') || 'system-ui, sans-serif', MONO = tok('--font-mono') || 'monospace', DISP = tok('--font-display') || UI;
    const F = (w, px, fam) => w + ' ' + px + 'px ' + (fam || UI);
    const rgb = c => { const m = /^#([0-9a-f]{6})$/i.exec(String(c).trim()); const n = m ? parseInt(m[1], 16) : 0x9aa3c2; return [n >> 16, (n >> 8) & 255, n & 255]; };
    const rgba = (c, a) => 'rgba(' + rgb(c).join(',') + ',' + a + ')';
    const shade = (c, k) => 'rgb(' + c.map(v => Math.min(255, Math.round(v * k))).join(',') + ')';
    const clamp01 = v => Math.max(0, Math.min(1, v));
    const L = (u, a, b) => clamp01((u - a) / (b - a));
    const eo = v => (v = clamp01(v)) >= 1 ? 1 : 1 - Math.pow(2, -10 * v);                                   // expo out
    const eio = v => { v = clamp01(v); return v < 0.5 ? Math.pow(2, 20 * v - 10) / 2 : (2 - Math.pow(2, -20 * v + 10)) / 2; };
    const back = v => { v = clamp01(v); return 1 + 2.7 * Math.pow(v - 1, 3) + 1.7 * Math.pow(v - 1, 2); };  // overshoot

    // ---- lesson data ----
    const calc = [].concat(CS.content.calc.cloud, CS.content.calc.ai).find(r => r[0] === d.id);
    const pct = Math.round((good ? (calc ? (calc[2] + calc[3]) / 2 : 0.2) : 0.3) * 100);
    const KIND = decoy ? 'Look-alike trap' : good ? 'Saving technique' : 'Cost trap';
    const sentences = (l.how.match(/[^.!?]+[.!?]*/g) || [l.how]).map(x => x.trim()).filter(Boolean).slice(0, 3);
    const titleWords = new Set(l.title.toLowerCase().split(/\W+/).filter(w => w.length > 2));
    const isKey = w => /[\d$%]/.test(w) || /^[A-Z]{2,}/.test(w) || titleWords.has(w.toLowerCase().replace(/[^a-z]/g, ''));
    const num = [/\$\d[\d,.]*\s?(?:k|K|M|B)?/, /\d[\d,.]*%/, /\d[\d.]*x\b/, /\b(?!(?:19|20)\d\d\b)\d[\d,.]*\b/]
      .map(r => (l.fact.match(r) || [])[0]).find(Boolean) || null;
    const vals = Array.from({ length: 12 }, (_, i) => 32 + i * 2.6 + 6 * Math.sin(i * 1.25) + (good ? 0 : Math.max(0, i - 7) * 8));
    const vmax = Math.max(...vals) * 1.12;

    // ---- timeline ----
    const T = [0, 2000, 6400, 10600, 17000, 24000, 29000, 32500], TOTAL = T[7];
    const sw = (T[5] - T[4]) / sentences.length;
    const CUES = [[0, 'swell'], [1650, 'whoosh'], [5950, 'whoosh'], [6400, 'boom'], [7150, 'tick'], [10600, 'whoosh'], [10750, 'swell'],
      [12800, good ? 'cleanup' : 'breach'], [13400, good ? 'cashRegister' : 'bigSpike'], [16720, 'whoosh'],
      [25400, 'boom'], [25460, 'cashRegister'], [29000, 'swell'], [30350, 'victory']];
    for (let m = 0; m < 12; m++) CUES.push([2600 + m * 170, m === 8 && !good ? 'spike' : 'tick']);
    sentences.forEach((s, i) => CUES.push([T[4] + i * sw + 80, 'tick']));
    for (let k = 0; k < 9; k++) CUES.push([24300 + k * 115, 'tick']);
    const IMPACTS = [[6400, 5, 1], [12800, 3, 0.4], [25400, 4, 0.6]];

    // ---- helpers ----
    function wrapLines(text, maxW) {
      const out = [];
      let line = '';
      String(text).split(' ').forEach(w => { const tt = line ? line + ' ' + w : w; if (ctx.measureText(tt).width > maxW && line) { out.push(line); line = w; } else line = tt; });
      if (line) out.push(line);
      return out;
    }
    // Masked line: the text rises into a clip window (k 0→1) and leaves upward (ex 0→1).
    function mline(txt, x, y, k, font, col, align, lh, ex) {
      if (k <= 0 || ex >= 1) return;
      ctx.font = font;
      const w = ctx.measureText(txt).width, x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
      ctx.save(); ctx.beginPath(); ctx.rect(x0 - 6, y - lh, w + 12, lh * 1.3); ctx.clip();
      ctx.textAlign = 'left'; ctx.fillStyle = col;
      ctx.fillText(txt, x0, y + (1 - eo(k)) * lh - eo(ex || 0) * lh);
      ctx.restore();
    }
    function rrect(x, y, w, hh, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, hh, r); else ctx.rect(x, y, w, hh); }
    // Odometer: each digit column rolls to its value, left to right.
    function odo(str, cx, y, k, px, col) {
      ctx.font = F(800, px, DISP);
      const chars = [...str], ws = chars.map(ch => ctx.measureText(ch).width), tw = ws.reduce((a, b) => a + b, 0), lh = px * 1.05;
      let x = cx - tw / 2;
      ctx.save(); ctx.beginPath(); ctx.rect(cx - tw / 2 - 12, y - px * 0.95, tw + 24, px * 1.2); ctx.clip();
      ctx.textAlign = 'left'; ctx.fillStyle = col;
      chars.forEach((ch, i) => {
        if (/\d/.test(ch)) {
          const v = (+ch + 10 * (2 + i)) * eo((k - i * 0.05) / 0.75), n = Math.floor(v), f = v - n;
          ctx.fillText(String(n % 10), x, y - f * lh);
          ctx.fillText(String((n + 1) % 10), x, y + (1 - f) * lh);
        } else { ctx.globalAlpha = clamp01(k * 3); ctx.fillText(ch, x, y); ctx.globalAlpha = 1; }
        x += ws[i];
      });
      ctx.restore();
    }
    const sprite = col => {
      const c = off(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, col); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return c;
    };
    const SPT = sprite(rgba(TONE, 0.9)), SPW = sprite('rgba(255,255,255,0.75)');
    const BOKEH = Array.from({ length: RM ? 8 : 26 }, (_, i) => ({ x: (i * 97) % VW, y: (i * 53) % VH, r: 6 + (i * 7) % 26, z: 0.25 + ((i * 13) % 10) / 12, s: i % 3 ? SPW : SPT }));
    function bg(glow) {
      ctx.fillStyle = INK; ctx.fillRect(0, 0, VW, VH);
      const g = ctx.createRadialGradient(VW / 2, VH * 0.42, 10, VW / 2, VH * 0.42, VW * 0.62);
      g.addColorStop(0, rgba(TONE, glow == null ? 0.12 : glow)); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
    }
    function bokeh(a) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      BOKEH.forEach(b => {
        const y = ((b.y - t * 0.012 * b.z) % (VH + 60) + VH + 60) % (VH + 60) - 30;
        ctx.globalAlpha = a * 0.14 * b.z;
        ctx.drawImage(b.s, b.x + Math.sin(t / 2000 + b.r) * 10 - b.r, y - b.r, b.r * 2, b.r * 2);
      });
      ctx.restore();
    }

    // ---- particles (screen space) ----
    const P = [];
    const spawn = o => { if (P.length < (RM ? 40 : 300)) P.push(Object.assign({ vx: 0, vy: 0, g: 0, life: 1200, age: 0, size: 3, col: TONE }, o)); };

    // ---- state ----
    let t = 0, last = null, playing = true, fired = new Set(), shake = 0, flash = 0, capText = '', narrate = false, lay = null, cut = new Set();
    const settings = (CS.state.current && CS.state.current.settings) || {};
    const musicOn = on => { if (settings.music !== false) { CS.audio.music(on); if (on) CS.audio.setIntensity(0.7); } };
    musicOn(true);
    function caption(text) {
      if (text === capText) return;
      capText = text; cap.textContent = text;
      if (narrate && playing) CS.util.say(text);
    }

    // ================= shots =================
    function s0(u) {                                    // sting: a hairline draws, type tracks in, the line splits
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VW, VH);
      const k = eio(L(u, 150, 950)), w = VW * 0.56 * k, sp = eio(L(u, 1550, 2000));
      ctx.fillStyle = TONE;
      ctx.fillRect(VW / 2 - w / 2, VH / 2 - sp * VH / 2 - 0.75, w, 1.5);
      ctx.fillRect(VW / 2 - w / 2, VH / 2 + sp * VH / 2 - 0.75, w, 1.5);
      if ('letterSpacing' in ctx) ctx.letterSpacing = (8 - 5 * eo(L(u, 300, 1300))).toFixed(1) + 'px';
      mline('COST SNAKE FIELD GUIDE', VW / 2, VH / 2 - 14, L(u, 300, 1000), F(700, 11), C2, 'center', 16, L(u, 1450, 1750));
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      mline(KIND + ' · ' + (ai ? 'AI' : 'Cloud'), VW / 2, VH / 2 + 28, L(u, 550, 1250), F(600, 13), TONE, 'center', 18, L(u, 1450, 1750));
      caption(KIND + ': ' + l.title + '.');
    }
    function s1(u) {                                    // hook: headline + the bill drawing itself
      const X0 = 52, X1 = 588, Y0 = 312, Y1 = 168, dur = T[2] - T[1];
      const pts = vals.map((v, i) => [X0 + i * (X1 - X0) / 11, Y0 - (v / vmax) * (Y0 - Y1)]);
      const pr = eio(L(u, 600, 2700)) * 11, pi = Math.min(10, Math.floor(pr)), pf = pr - pi;
      const tip = pr >= 11 ? pts[11] : [pts[pi][0] + (pts[pi + 1][0] - pts[pi][0]) * pf, pts[pi][1] + (pts[pi + 1][1] - pts[pi][1]) * pf];
      ctx.save();
      const z = RM ? 1 : 1 + 0.05 * eo(u / dur) + 7 * eio(L(u, dur - 450, dur));             // slow push, then zoom through the tip
      ctx.translate(tip[0], tip[1]); ctx.scale(z, z); ctx.translate(-tip[0], -tip[1]);
      bg(0.07);
      mline(KIND.toUpperCase(), X0, 54, L(u, 100, 700), F(700, 11), TONE, 'left', 14);
      ctx.font = F(800, 27, DISP);
      wrapLines(l.headline, 520).slice(0, 2).forEach((line, i) => mline(line, X0, 90 + i * 33, L(u, 220 + i * 130, 900 + i * 130), F(800, 27, DISP), C1, 'left', 33));
      ctx.strokeStyle = rgba(C2, 0.12); ctx.lineWidth = 1; ctx.fillStyle = rgba(C2, 0.6); ctx.font = F(500, 9, MONO); ctx.textAlign = 'right';
      for (let g = 0; g <= 3; g++) {
        const y = Y0 - g * (Y0 - Y1) / 3;
        ctx.globalAlpha = L(u, 300 + g * 80, 800 + g * 80);
        ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X1, y); ctx.stroke();
        ctx.fillText('$' + Math.round(vmax * g / 3) + 'k', X1 + 30, y + 3);
      }
      ctx.textAlign = 'center';
      'JFMAMJJASOND'.split('').forEach((m, i) => { ctx.globalAlpha = L(u, 400 + i * 30, 800 + i * 30) * 0.6; ctx.fillText(m, pts[i][0], Y0 + 16); });
      ctx.globalAlpha = 1;
      // area + line up to the tip
      const upto = pts.slice(0, pi + 1).concat([tip]);
      const ag = ctx.createLinearGradient(0, Y1, 0, Y0);
      ag.addColorStop(0, rgba(good ? C1 : BAD, 0.22)); ag.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.beginPath(); ctx.moveTo(X0, Y0); upto.forEach(p => ctx.lineTo(p[0], p[1])); ctx.lineTo(tip[0], Y0); ctx.closePath(); ctx.fillStyle = ag; ctx.fill();
      ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
      ctx.beginPath(); upto.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.strokeStyle = C1; ctx.stroke();
      if (!good && pr > 7) {                              // the spike months turn red
        ctx.beginPath(); upto.slice(7).forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.strokeStyle = BAD; ctx.stroke();
      }
      // tip: dot + halo (+ alarm rings once a trap spikes)
      const pulse = 0.5 + 0.5 * Math.sin(u / 160);
      ctx.fillStyle = rgba(good ? C1 : (pr > 7.5 ? BAD : C1), 0.18 + 0.12 * pulse); ctx.beginPath(); ctx.arc(tip[0], tip[1], 10 + 3 * pulse, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tip[0], tip[1], 3.5, 0, 7); ctx.fill();
      if (!good && pr > 7.5) for (let r = 0; r < 3; r++) {
        const ph = ((u + r * 330) % 1000) / 1000;
        ctx.strokeStyle = rgba(BAD, 0.6 * (1 - ph)); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(tip[0], tip[1], 8 + 40 * ph, 0, 7); ctx.stroke();
      }
      if (u > 2900) {
        ctx.globalAlpha = eo(L(u, 2900, 3300)); ctx.font = F(700, 12, MONO); ctx.textAlign = 'right'; ctx.fillStyle = good ? C2 : BAD;
        ctx.fillText(good ? 'Full price, every month' : 'Spend spike', tip[0] - 14, tip[1] - 14); ctx.globalAlpha = 1;
      }
      ctx.restore();
      caption(l.headline);
    }
    function tile(cx, cy, u) {                          // glass tile that flips in on a spring, with a light sweep
      const a = RM ? 0 : (Math.PI / 2) * (1 - back(L(u, 120, 1100)));
      const sx = Math.max(0.02, Math.cos(a));
      ctx.save(); ctx.translate(cx, cy); ctx.transform(sx, Math.sin(a) * 0.22, 0, 1, 0, 0);
      ctx.shadowColor = TONE; ctx.shadowBlur = RM ? 0 : 36;
      rrect(-60, -60, 120, 120, 26); ctx.fillStyle = '#0b0d22'; ctx.fill(); ctx.shadowBlur = 0;
      const gl = ctx.createLinearGradient(0, -60, 0, 60); gl.addColorStop(0, 'rgba(255,255,255,0.16)'); gl.addColorStop(0.5, 'rgba(255,255,255,0.03)'); gl.addColorStop(1, 'rgba(255,255,255,0.06)');
      ctx.fillStyle = gl; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = TONE; if (decoy) ctx.setLineDash([9, 6]); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = TONE; ctx.font = F(800, 58); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(l.glyph, 0, 3); ctx.textBaseline = 'alphabetic';
      const sw2 = ((u - 1150) % 3200) / 900;                                           // specular sweep, repeats
      if (u > 1150 && sw2 < 1) {
        ctx.save(); rrect(-60, -60, 120, 120, 26); ctx.clip(); ctx.rotate(-0.5);
        const x = -140 + 280 * eio(sw2), sg = ctx.createLinearGradient(x - 40, 0, x + 40, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.35)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg; ctx.fillRect(x - 40, -120, 80, 240); ctx.restore();
      }
      ctx.restore();
    }
    function ring(cx, cy, u, front) {                   // particle orbit around the tile, with depth
      const k = eo(L(u, 500, 1400));
      if (k <= 0) return;
      for (let i = 0; i < 46; i++) {
        const th = i / 46 * Math.PI * 2 + u / 1500, dz = Math.sin(th);
        if ((dz > 0) !== front) continue;
        const r = 128 + 6 * Math.sin(i * 2.3), x = Math.cos(th) * r * k, y = dz * 30 * k;
        ctx.globalAlpha = (0.25 + 0.6 * (dz + 1) / 2) * k; ctx.fillStyle = i % 5 ? C1 : TONE;
        const s = 1.2 + 1.6 * (dz + 1);
        ctx.fillRect(cx + x * 0.97 - y * 0.24 - s / 2, cy + y + x * 0.06 - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
    }
    function s2(u) {                                    // hero: the item as a glass tile
      bg(0.16); bokeh(eo(u / 800));
      const s = RM ? 1 : 1 + 0.22 * (1 - eo(L(u, 0, 800)));
      ctx.save(); ctx.translate(VW / 2, VH / 2); ctx.scale(s, s); ctx.translate(-VW / 2, -VH / 2);
      const cx = VW / 2, cy = 142;
      ring(cx, cy, u, false); tile(cx, cy, u); ring(cx, cy, u, true);
      ctx.font = F(800, 36, DISP);
      const tw = ctx.measureText(l.title).width, sc = Math.min(1, (VW - 70) / tw);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 232, VW, 52); ctx.clip();
      ctx.translate(VW / 2 - tw * sc / 2, 270); ctx.scale(sc, sc); ctx.textAlign = 'left'; ctx.fillStyle = C1;
      let x = 0;
      [...l.title].forEach((ch, i) => { const k = eo(L(u, 900 + i * 26, 1500 + i * 26)); ctx.fillText(ch, x, (1 - k) * 46); x += ctx.measureText(ch).width; });
      ctx.restore();
      if (u > 1700) {
        const k = eo(L(u, 1700, 2200)), txt = KIND.toUpperCase() + '   ' + (ai ? 'AI' : 'CLOUD') + '   ' + String(l.lever || '').toUpperCase() + ' LEVER';
        ctx.font = F(700, 11); if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
        const w = ctx.measureText(txt).width + 30;
        ctx.globalAlpha = k; rrect(VW / 2 - w / 2, 296 + 10 * (1 - k), w, 24, 12);
        ctx.fillStyle = rgba(TONE, 0.12); ctx.fill(); ctx.strokeStyle = rgba(TONE, 0.7); ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = TONE; ctx.textAlign = 'center'; ctx.fillText(txt, VW / 2, 312 + 10 * (1 - k));
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      caption(l.title + '.');
    }
    // 3D: yaw/pitch camera over a 12-month bar city.
    function P3(x, y, z, yaw, pitch) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const X = x * cy - z * sy, Z1 = x * sy + z * cy;
      const Y = y * cp + Z1 * sp, Z = -y * sp + Z1 * cp + 560, s = 540 / Z;
      return [320 + X * s, 268 - Y * s, Z];
    }
    function bar3(cx, hh, col, yaw, pitch) {
      const w = 11, V = [[cx - w, 0, -w], [cx + w, 0, -w], [cx + w, 0, w], [cx - w, 0, w], [cx - w, hh, -w], [cx + w, hh, -w], [cx + w, hh, w], [cx - w, hh, w]]
        .map(p => P3(p[0], p[1], p[2], yaw, pitch));
      [[4, 5, 6, 7, 1.25], [0, 1, 5, 4, 0.9], [1, 2, 6, 5, 0.62], [2, 3, 7, 6, 0.5], [3, 0, 4, 7, 0.75]]
        .map(f => [f, (V[f[0]][2] + V[f[1]][2] + V[f[2]][2] + V[f[3]][2]) / 4]).sort((a, b) => b[1] - a[1])
        .forEach(([f]) => {
          ctx.beginPath(); ctx.moveTo(V[f[0]][0], V[f[0]][1]);
          for (let i = 1; i < 4; i++) ctx.lineTo(V[f[i]][0], V[f[i]][1]);
          ctx.closePath(); ctx.fillStyle = shade(col, f[4]); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1; ctx.stroke();
        });
      return P3(cx, hh, 0, yaw, pitch);
    }
    function s3(u) {                                    // the bill in 3D: a laser slices it down, or it swells red
      bg(0.08);
      const yaw = RM ? -0.35 : -0.75 + 0.6 * eio(u / (T[4] - T[3])), pitch = 0.42;
      ctx.lineWidth = 1;
      for (let gz = -5; gz <= 5; gz++) {                // floor grid
        const a = P3(-260, 0, gz * 36, yaw, pitch), b = P3(260, 0, gz * 36, yaw, pitch);
        ctx.strokeStyle = rgba(C2, 0.1 - Math.abs(gz) * 0.012); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
      for (let gx2 = -7; gx2 <= 7; gx2++) {
        const a = P3(gx2 * 36, 0, -180, yaw, pitch), b = P3(gx2 * 36, 0, 180, yaw, pitch);
        ctx.strokeStyle = rgba(C2, 0.07); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
      const base = rgb(C2), tone = rgb(TONE), E = 2200;
      const order = vals.map((v, i) => i).sort((a, b) => P3((b - 5.5) * 36, 0, 0, yaw, pitch)[2] - P3((a - 5.5) * 36, 0, 0, yaw, pitch)[2]);
      order.forEach(i => {
        const H0 = vals[i] / vmax * 170, rise = eo(L(u, 250 + i * 70, 1050 + i * 70));
        let hh = H0 * rise, col = base.map(v => v * 0.55), k = 0;
        if (good) {
          k = eo(L(u, E + 500 + i * 35, E + 1100 + i * 35));
          hh = H0 * (1 - pct / 100 * k);
          if (k > 0 && !cut.has(i)) {                    // slice: shards fly off the top
            cut.add(i);
            const top = P3((i - 5.5) * 36, H0, 0, yaw, pitch);
            for (let c = 0; c < 7; c++) spawn({ x: top[0], y: top[1], vx: (Math.random() - 0.4) * 180, vy: -90 - Math.random() * 160, g: 420, size: 2 + Math.random() * 3, col: OK, life: 1100 });
          }
        } else if (i >= 6) {
          k = back(L(u, E + (i - 6) * 70, E + 800 + (i - 6) * 70));
          hh = Math.min(168, H0 * rise * (1 + pct / 100 * 1.3 * k + (RM ? 0 : 0.02 * Math.sin(u / 90 + i) * (k > 0 ? 1 : 0))));   // stays in frame
        }
        if (k > 0) col = col.map((v, j) => v + (tone[j] * 0.85 - v) * clamp01(k));
        bar3((i - 5.5) * 36, Math.max(1, hh), col, yaw, pitch);
      });
      if (good && u > E && u < E + 1400) {             // the laser plane
        const yv = 190 - (190 - 120) * eio(L(u, E, E + 700)), q = [[-250, yv, -30], [250, yv, -30], [250, yv, 30], [-250, yv, 30]].map(p => P3(p[0], p[1], p[2], yaw, pitch));
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - L(u, E + 1000, E + 1400);
        ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
        ctx.fillStyle = rgba(OK, 0.16); ctx.fill(); ctx.strokeStyle = OK; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
      }
      if (!good && u > E && !RM && Math.floor(u / 260) % 2 === 0) { ctx.fillStyle = rgba(BAD, 0.07); ctx.fillRect(0, 0, VW, VH); }
      // HUD panel with the odometer
      if (u > E + 300) {
        const k = eo(L(u, E + 300, E + 800));
        ctx.save(); ctx.globalAlpha = k; ctx.translate(14 * (1 - k), 0);
        rrect(418, 40, 186, 84, 12); ctx.fillStyle = 'rgba(8,9,24,0.78)'; ctx.fill(); ctx.strokeStyle = rgba(TONE, 0.45); ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = C2; ctx.font = F(700, 10); ctx.textAlign = 'left'; ctx.fillText(good ? 'MONTHLY BILL' : 'WASTE ADDED', 434, 60);
        odo((good ? '−' : '+') + pct + '%', 511, 104, L(u, E + 400, E + 1500), 38, TONE);
        ctx.restore();
      }
      ctx.fillStyle = rgba(C2, 0.7); ctx.font = F(500, 9, MONO); ctx.textAlign = 'left';
      ctx.fillText('MONTHLY SPEND · 12 MONTHS', 36, 336);
      caption(good ? (calc ? 'Typical saving: ' + Math.round(calc[2] * 100) + '–' + Math.round(calc[3] * 100) + '% of the bill.' : 'A smaller bill, month after month.')
        : 'It adds waste every month until someone fixes it.');
    }
    function s4(u) {                                    // how it works: editorial type with highlighter marks
      bg(0.08); bokeh(0.8);
      const si = Math.min(sentences.length - 1, Math.floor(u / sw)), lu = u - si * sw;
      mline('HOW IT WORKS', 52, 56, L(u, 0, 600), F(700, 11), TONE, 'left', 14);
      ctx.font = F(600, 11, MONO); ctx.fillStyle = C2; ctx.textAlign = 'left';
      ctx.fillText((si + 1) + ' / ' + sentences.length, 52, 82);
      sentences.forEach((x, i) => { ctx.fillStyle = i <= si ? TONE : rgba(C2, 0.25); ctx.fillRect(96 + i * 22, 77, 16, 3); });
      if (!lay || lay.si !== si) {
        ctx.font = F(700, 25, DISP);
        lay = { si, lines: wrapLines(sentences[si], 536).slice(0, 5).map((line, li) => {
          let x = 52;
          return { y: 140 + li * 38, words: line.split(' ').map(w => { const o = { w, x, wd: ctx.measureText(w).width, key: isKey(w) }; x += ctx.measureText(w + ' ').width; return o; }) };
        }) };
      }
      ctx.font = F(700, 25, DISP); ctx.textAlign = 'left';
      lay.lines.forEach((ln, li) => {
        const k = eo(L(lu, li * 90, li * 90 + 650)), ex = eo(L(lu, sw - 380 + li * 40, sw - 20));
        if (k <= 0 || ex >= 1) return;
        const dy = (1 - k) * 38 - ex * 38;
        ctx.save(); ctx.beginPath(); ctx.rect(40, ln.y - 30, 560, 40); ctx.clip();
        ln.words.forEach(o => {
          if (o.key) {
            const m = eo(L(lu, li * 90 + 550, li * 90 + 950));
            ctx.fillStyle = rgba(TONE, 0.22); ctx.fillRect(o.x - 3, ln.y - 22 + dy, (o.wd + 6) * m, 28);
          }
          ctx.fillStyle = o.key ? TONE : C1; ctx.fillText(o.w, o.x, ln.y + dy);
        });
        ctx.restore();
      });
      caption(sentences[si]);
    }
    function s5(u) {                                    // proof: the fact's number rolls in
      bg(0.14); bokeh(0.6);
      mline('DID YOU KNOW?', VW / 2, 70, L(u, 0, 500), F(800, 13), WARN, 'center', 18);
      let ty = 196;
      if (num) {
        ctx.font = F(800, 86, DISP);
        const px = Math.min(86, (VW - 80) / Math.max(1, ctx.measureText(num).width) * 86);
        odo(num, VW / 2, 168, L(u, 250, 1400), px, C1);
        if (u > 1400 && !RM) {
          const ph = L(u, 1400, 2200);
          ctx.strokeStyle = rgba(TONE, 0.7 * (1 - ph)); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(VW / 2, 140, 60 + 220 * eo(ph), 30 + 90 * eo(ph), 0, 0, 7); ctx.stroke();
        }
        ty = 222;
      }
      ctx.font = F(500, num ? 17 : 22);
      wrapLines(l.fact, VW - 130).slice(0, 4).forEach((line, i) =>
        mline(line, VW / 2, ty + i * (num ? 25 : 32), L(u, (num ? 1500 : 400) + i * 110, (num ? 2100 : 1000) + i * 110), F(500, num ? 17 : 22), C1, 'center', num ? 25 : 32));
      caption('Did you know? ' + l.fact);
    }
    function s6(u) {                                    // outro: the snake draws the underline under the wordmark
      bg(0.1);
      ctx.font = F(900, 54, DISP);
      const word = 'COST SNAKE', ww = ctx.measureText(word).width, x0 = VW / 2 - ww / 2;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 150, VW, 66); ctx.clip(); ctx.textAlign = 'left'; ctx.fillStyle = C1;
      let x = x0;
      [...word].forEach((ch, i) => { const k = eo(L(u, 350 + i * 40, 950 + i * 40)); ctx.fillText(ch, x, 205 + (1 - k) * 60); x += ctx.measureText(ch).width; });
      if (u > 1800 && !RM) {                            // light sweep across the letters
        const sx = x0 - 80 + (ww + 160) * eio(L(u, 1800, 2700)), sg = ctx.createLinearGradient(sx - 50, 0, sx + 50, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.9)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg; x = x0;
        [...word].forEach(ch => { ctx.fillText(ch, x, 205); x += ctx.measureText(ch).width; });
      }
      ctx.restore();
      const n = Math.floor(ww / 17), head = x0 - 40 + (ww + 40) * eo(L(u, 200, 1500));
      for (let j = n - 1; j >= 0; j--) {
        const sx = head - j * 17;
        if (sx < x0 - 2) continue;
        const sy = 230 + (RM ? 0 : 6 * Math.sin(sx / 24 - u / 150) * (1 - eo(L(u, 900, 1700))));
        ctx.fillStyle = j === 0 ? CS.util.cssVar('--head') : '#ff9f43';
        rrect(sx - 7, sy - 7, 14, 14, 4); ctx.fill();
      }
      mline(good ? 'Collect it in the game.' : 'Dodge it in the game.', VW / 2, 284, L(u, 1300, 1900), F(700, 17), TONE, 'center', 24);
      caption(good ? 'Collect it in the game.' : 'Dodge it in the game.');
    }
    const SHOTS = [s0, s1, s2, s3, s4, s5, s6];

    // ================= compositor =================
    let vignette = null;
    function draw(dt) {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      let i = 0;
      while (i < 6 && t >= T[i + 1]) i++;
      const u = t - T[i], dur = T[i + 1] - T[i];
      if (!RM && shake > 0.2) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      let ghost = 0;
      if (i === 1 && u < 550) {                           // curtain: the sting's split lines open onto the chart
        const hh = VH * eio(u / 550);
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VW, VH);
        ctx.save(); ctx.beginPath(); ctx.rect(0, VH / 2 - hh / 2, VW, hh); ctx.clip(); s1(u); ctx.restore();
        ctx.fillStyle = TONE; ctx.globalAlpha = 1 - eo(u / 550);
        ctx.fillRect(0, VH / 2 - hh / 2 - 0.75, VW, 1.5); ctx.fillRect(0, VH / 2 + hh / 2 - 0.75, VW, 1.5); ctx.globalAlpha = 1;
      } else if (i === 3 && u < 650 && !RM) {            // diagonal wipe with a light slab
        s2(T[3] - T[2]);
        const X = -80 + (VW + 160) * eio(u / 650);
        ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(X + 70, 0); ctx.lineTo(X - 70, VH); ctx.lineTo(0, VH); ctx.closePath(); ctx.clip(); s3(u); ctx.restore();
        ctx.fillStyle = TONE; ctx.beginPath(); ctx.moveTo(X + 70, 0); ctx.lineTo(X + 78, 0); ctx.lineTo(X - 62, VH); ctx.lineTo(X - 70, VH); ctx.closePath(); ctx.fill();
      } else if ((i === 3 && u > dur - 320 || i === 4 && u < 320) && !RM) {   // whip pan with motion ghosting
        const k = i === 3 ? eio(L(u, dur - 320, dur)) : 1 - eio(u / 320);
        ctx.save(); ctx.translate((i === 3 ? -1 : 1) * VW * 0.7 * k, 0); SHOTS[i](u); ctx.restore();
        ghost = 0.55;
      } else SHOTS[i](u);
      if (i >= 4 && !(i === 4 && u < 320)) {              // dips to black between the last shots
        const dip = Math.max(i < 6 ? L(u, dur - 300, dur) : L(u, dur - 600, dur), i > 4 ? 1 - L(u, 0, 300) : 0);
        if (dip > 0) { ctx.fillStyle = 'rgba(0,0,0,' + dip + ')'; ctx.fillRect(0, 0, VW, VH); }
      }
      // particles
      for (let k = P.length - 1; k >= 0; k--) {
        const q = P[k];
        q.age += dt; q.vy += q.g * dt / 1000; q.x += q.vx * dt / 1000; q.y += q.vy * dt / 1000;
        if (q.age >= q.life) { P.splice(k, 1); continue; }
        ctx.globalAlpha = 1 - q.age / q.life; ctx.fillStyle = q.col; ctx.fillRect(q.x, q.y, q.size, q.size);
      }
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (ghost) { ctx.globalAlpha = ghost; ctx.drawImage(prevC, 0, 0); ctx.globalAlpha = 1; px2.clearRect(0, 0, prevC.width, prevC.height); px2.drawImage(cv, 0, 0); }
      // bloom: the frame shrunk to 160x90 (free blur) and added back on top
      gx.clearRect(0, 0, 160, 90); gx.drawImage(cv, 0, 0, 160, 90);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3; ctx.drawImage(glowC, 0, 0, cv.width, cv.height);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      if (flash > 0.01 && !RM) { ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.55) + ')'; ctx.fillRect(0, 0, VW, VH); }
      if (!vignette) { vignette = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.4, VW / 2, VH / 2, VW * 0.66); vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.6)'); }
      ctx.fillStyle = vignette; ctx.fillRect(0, 0, VW, VH);
      if (!RM) for (let g = 0; g < 40; g++) { ctx.fillStyle = g % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)'; ctx.fillRect(Math.random() * VW, Math.random() * VH, 1.5, 1.5); }
      fill.style.width = (100 * t / TOTAL).toFixed(1) + '%';
    }

    const playBtn = button('Pause', { onClick: () => setPlaying(!playing) });
    const again = button('Replay', { onClick: () => { reset(); setPlaying(true); } });
    const nBtn = button('Narration off', { onClick: () => { narrate = !narrate && !!window.speechSynthesis; nBtn.textContent = narrate ? 'Narration on' : 'Narration off'; if (narrate) CS.util.say(capText); else if (window.speechSynthesis) speechSynthesis.cancel(); } });
    const close = button('Close', { primary: true, key: 'Esc', onClick: () => hide('video') });
    function reset() { t = 0; fired = new Set(); P.length = 0; lay = null; cut = new Set(); }
    function setPlaying(on) {
      if (on && t >= TOTAL) reset();
      playing = on; playBtn.textContent = on ? 'Pause' : 'Play'; musicOn(on);
      if (!on && window.speechSynthesis) speechSynthesis.cancel();
    }
    cv.addEventListener('click', () => setPlaying(!playing));
    cv.seek = ms => { t = Math.max(0, Math.min(TOTAL, ms)); lay = null; };   // QA: jump to a shot (also handy for a booth loop)
    function loop(now) {
      if (!cv.isConnected) {                           // closed: stop voice, hand the music back to the game
        if (window.speechSynthesis) speechSynthesis.cancel();
        const st = CS.state.current;
        CS.audio.music(!!(st && st.screen === 'PLAY' && st.settings.music));
        return;
      }
      const dt = last == null || !playing ? 0 : Math.min(50, now - last);
      last = now;
      if (playing) {
        t = Math.min(TOTAL, t + dt);
        CUES.forEach(c => { if (!fired.has(c) && t >= c[0]) { fired.add(c); if (t - c[0] < 400) CS.audio.play(c[1]); } });
        IMPACTS.forEach(c => { if (!fired.has(c) && t >= c[0]) { fired.add(c); if (t - c[0] < 400) { shake = c[1]; flash = c[2]; } } });
        shake *= 0.86; flash *= 0.86;
        if (t >= TOTAL) setPlaying(false);
      }
      draw(dt);
      requestAnimationFrame(loop);
    }
    const row = h('div', 'btn-row');
    add(row, playBtn, again, nBtn, close);
    add(card, title, cv, bar, cap, row);
    body.append(card);
    requestAnimationFrame(loop);
  };

  builders.calc = function (body, d, rec) {
    const card = h('div', 'card scr-card calc-card');
    const tid = id('t');
    dialog(rec, tid);
    const title = h('h2', 'panel-title', 'What would this save me?');
    title.id = tid;
    const learned = (CS.state.current && CS.state.current.learned) || {};
    const field = label => {
      const l = h('label', 'calc-field'), i = h('input', 'field mono');
      i.type = 'number'; i.min = '0'; i.step = '100'; i.inputMode = 'decimal'; i.placeholder = '0';
      add(l, h('span', 'set-name', label), i);
      return [l, i];
    };
    const [fc, ic] = field('Monthly cloud bill ($)'), [fa, ia] = field('Monthly AI API bill ($)');
    const out = h('div', 'calc-out'), fmt = CS.util.fmtUSD;
    const draw = () => {
      out.textContent = '';
      [['cloud', +ic.value || 0, 'Cloud'], ['ai', +ia.value || 0, 'AI']].forEach(([k, bill, name]) => {
        if (bill <= 0) return;
        out.append(h('h3', 'label', name + ': rough monthly saving per technique'));
        const ul = h('ul', 'calc-list');
        CS.content.calc[k].forEach(([lid, label, lo, hi]) => {
          const li = h('li', learned[lid] ? 'is-learned' : '');
          add(li, h('span', null, (learned[lid] ? '✓ ' : '') + label), h('b', 'mono', fmt(bill * lo) + '–' + fmt(bill * hi)));
          ul.append(li);
        });
        out.append(ul);
      });
      if (!out.childNodes.length) out.append(h('p', 'caption', 'Type your monthly bills to see a rough saving for each technique.'));
    };
    ic.addEventListener('input', draw); ia.addEventListener('input', draw); draw();
    add(card, title, fc, fa, out,
      h('p', 'caption', 'Rough planning ranges from public FinOps guidance, not a quote. They overlap, so don\'t add them up. ✓ = learned in the game. Nothing you type leaves this page.'),
      h('div', 'btn-row', button('Close', { primary: true, key: 'Esc', onClick: () => hide('calc') })));
    body.append(card);
  };

  builders.crash = function (body, d, rec) {
    rec.el.setAttribute('role', 'alertdialog');
    rec.el.setAttribute('aria-modal', 'true');
    const card = h('div', 'card scr-card crash-card');
    const title = h('h2', 'panel-title', 'Something broke (not your budget).');
    const pre = h('pre', 'crash-msg mono', String((d && d.message) || 'Unknown error'));
    const btn = h('button', 'btn btn-primary', 'Reload');
    btn.type = 'button';
    btn.addEventListener('click', () => location.reload());
    add(card, title, pre, btn);
    body.append(card);
  };

  /* ---------------- INVOICE (the signature moment) ---------------- */
  function zigzag(n, depth) {
    // Torn top edge: teeth of uneven depth (fixed hash, no random draws), then the flat sides and bottom.
    const pts = ['0 100%', '100% 100%'];
    for (let i = n; i >= 0; i--) pts.push((i / n * 100).toFixed(3) + '% ' + (i % 2 ? ((Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * 0.6 + 0.4) * depth : 0).toFixed(1) + 'px');
    return 'polygon(' + pts.join(', ') + ')';
  }

  function momText(p) {
    return (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%';
  }

  builders.invoice = function (body, L, rec) {
    dialog(rec, null);
    rec.el.setAttribute('aria-label', 'Invoice');
    const inv = rec.inv = { steps: [], started: false, finished: false };

    const wrap = h('div', 'rc-wrap');
    const paper = h('article', 'rc-paper');
    paper.setAttribute('aria-label', 'Invoice for ' + (L.monthFull || L.month) + ' ' + (L.year || ''));
    paper.style.clipPath = zigzag(40, 7);
    const slot = h('div', 'rc-slot');
    slot.setAttribute('aria-hidden', 'true');

    const row = (cls, ...cells) => {
      const r = h('div', 'rc-row rc-line' + (cls ? ' ' + cls : ''));
      cells.forEach(c => r.append(c));
      return r;
    };
    const cell = (text, cls) => h('span', cls || null, text);
    const sep = () => h('div', 'rc-sep rc-line');
    const step = (...els) => { inv.steps.push(els); els.forEach(e => paper.append(e)); return els; };

    step(row('rc-center rc-bold', cell(L.account || CS.CONFIG.account)));
    step(row(null, cell('BILLING PERIOD'), cell((L.month || '') + ' ' + (L.year || ''))));
    // Every dollar row adds into NET. L.rows (from the rules) lists usage a pickup grew beside the saving it came with;
    // older ledgers without rows fall back to the per-service lines and one savings line.
    const rows = L.rows || (L.lines || []).map(ln => ({ type: 'usage', glyph: ln.glyph, label: ln.label, units: ln.units, usd: ln.usd }))
      .concat([{ type: 'baseline', label: 'PLATFORM BASELINE', usd: L.baselineUSD },
               { type: 'saving', label: 'SAVINGS CAPTURED', usd: -Math.abs(L.savingsUSD || 0) }]);
    let first = true;
    rows.forEach(rw => {
      let r;
      if (rw.type === 'usage') r = row('rc-svc', cell(rw.glyph + ' ' + String(rw.label).toUpperCase(), 'rc-lbl'), cell(plural(rw.units, 'unit', 'units'), 'rc-u'), cell(usd(rw.usd), 'rc-v'));
      else if (rw.type === 'pickup-usage') r = row('rc-svc rc-from', cell(rw.glyph + ' ' + rw.label + ' · ' + rw.from, 'rc-lbl'), cell(plural(rw.units, 'unit', 'units'), 'rc-u'), cell('+' + usd(rw.usd), 'rc-v'));
      else if (rw.type === 'baseline') r = row('rc-base', cell(rw.label), cell(usd(rw.usd)));
      else r = row('rc-save', cell(rw.label), cell(usd(rw.usd)));
      step.apply(null, first ? [sep(), r] : [r]);
      first = false;
    });
    step(sep(), row('rc-waste rc-memo', cell('  of which WASTE (' + plural(L.wasteUnits || 0, 'unit', 'units') + ')'), cell(usd(L.wasteUSD || 0))));
    if (L.wasteHours) step(row('rc-fun', cell('  = ' + L.wasteHours.toLocaleString('en-US') + ' engineer-hours, gone'), cell('')));
    step(row('rc-net', cell('NET'), cell(usd(L.netUSD))))[0].pause = CS.CONFIG.fx.receiptPauseMs;   // the total waits a beat before it prints
    if (L.bonus && L.bonus.pts) step(row('rc-memo rc-bonus', cell('  bonus points (score only, not dollars)'), cell('+' + L.bonus.pts + ' pts')));
    step(row(null, cell('BUDGET'), cell(usd(L.budgetUSD))));
    if (L.whatIf) step(row('rc-whatif', cell('WHAT-IF ' + L.whatIf.text), cell(usd(-L.whatIf.usd))));
    if (L.momPct != null && L.prevMonth) {
      step(row(L.momPct > 0 ? 'rc-up' : 'rc-down', cell('vs ' + L.prevMonth), cell(momText(L.momPct))));
    }
    const verdict = h('p', 'rc-verdict rc-line', (L.verdict && L.verdict.text) || '');
    step(sep(), verdict);

    const zone = h('div', 'rc-stampzone');
    const over = L.stamp === 'OVER BUDGET' || (L.stamp == null && L.netUSD > L.budgetUSD);
    const stamp = h('div', 'rc-stamp ' + (over ? 'is-over' : 'is-paid'), L.stamp || (over ? 'OVER BUDGET' : 'PAID'));
    zone.append(stamp);
    paper.append(zone);
    Object.assign(inv, { wrap, paper, stamp, slot });

    wrap.append(paper);

    const cfo = rec.cfo = cfoBlock();
    cfo.el.classList.add('rc-cfo');

    const side = h('div', 'rc-side');
    const cont = button('Continue', { primary: true, key: 'Enter', action: 'continue', autofocus: true });
    if (L.monthLessons && L.monthLessons.length) {
      const learned = h('div', 'rc-learned');
      learned.append(h('strong', null, 'Learned this month'));
      const ul = h('ul');
      L.monthLessons.forEach(l => {
        const li = h('li', l.good ? 'is-good' : 'is-bad');
        const w = h('button', 'btn-link rc-watch', '▶ Watch');
        w.type = 'button';
        w.addEventListener('click', () => show('video', { id: l.id }));
        add(li, h('span', 'mono', l.glyph), h('b', null, ' ' + (l.headline || l.title)), h('span', 'rc-how', l.how || ''), w);
        ul.append(li);
      });
      learned.append(ul);
      side.append(learned);
    }
    if (L.mission) {
      const m = L.mission;
      side.append(h('div', 'rc-mission ' + (m.done ? 'is-good' : 'is-bad'),
        (m.done ? '◎ Mission complete: ' : '◎ Mission missed: ') + m.title + ' (' + m.got + '/' + m.need + '). ' + m.teach));
    }
    if (L.fact) {
      const fact = h('div', 'rc-fact');
      add(fact, h('strong', null, 'Did you know?'), h('p', null, L.fact));
      side.append(fact);
    }
    if (L.quiz) {
      const qz = h('div', 'rc-quiz');
      add(qz, h('strong', null, (L.quiz.review ? 'Review · ' : '') + (matchMedia('(pointer: coarse)').matches ? 'Pop quiz · tap an answer' : 'Pop quiz · press 1, 2 or 3')), h('p', 'rc-q', L.quiz.q));
      const opts = h('div', 'rc-opts');
      L.quiz.options.forEach((o, i) => {
        const b = h('button', 'btn rc-opt', (i + 1) + '. ' + o);
        b.type = 'button';
        b.addEventListener('click', () => { emit('ui:click'); emit('ui:action', { action: 'quiz', choice: i }); });
        opts.append(b);
      });
      const res = h('p', 'rc-qres');
      add(qz, opts, res);
      inv.quiz = { opts, res };
      side.append(qz);
    }
    add(side, cont, h('p', 'caption rc-hint', 'Press Enter to continue'));

    add(body, wrap, slot, cfo.el, side);

    rec.mounted = () => {
      // The slot sits on the bottom edge of the board frame; the paper rises out of it.
      const frame = document.getElementById('frame');
      const r = frame ? frame.getBoundingClientRect() : null;
      const b = r && r.height ? Math.max(12, window.innerHeight - r.bottom) : 24;
      body.style.setProperty('--slot-b', Math.round(b) + 'px');
      body.style.setProperty('--rc-h', paper.offsetHeight + 'px');
    };
  };

  function printInvoice(ledger, onDone) {
    const rec = reg.invoice;
    if (!rec || !rec.inv || rec.inv.started) return;
    const inv = rec.inv;
    inv.started = true;
    if (rec.mounted) rec.mounted();           // re-measure: the frame may have been resized since show()
    const finish = () => { inv.finished = true; if (typeof onDone === 'function') onDone(); };
    const on = els => els.forEach(e => e.classList.add('on'));

    if (rm()) {
      inv.paper.classList.add('instant', 'done');
      inv.steps.forEach(on);
      inv.stamp.classList.add('static');
      play('cashRegister');
      later(rec, finish, 200);
      return;
    }

    // Each line is fed in at the top: the paper advances by that line's height (its --rc-y), one line per receiptLineMs.
    const p = inv.paper, H = p.offsetHeight, lineMs = CS.CONFIG.fx.receiptLineMs;
    p.style.setProperty('--rc-ms', lineMs + 'ms');
    p.classList.add('feed');
    let i = 0;
    const tick = () => {
      if (i < inv.steps.length) {
        const els = inv.steps[i++], last = els[els.length - 1];
        on(els);
        p.style.setProperty('--rc-y', Math.max(0, H - last.offsetTop - last.offsetHeight - 6) + 'px');
        play('printTick');
        // The line after a pause (the total) waits its pause first.
        const nx = inv.steps[i];
        later(rec, tick, lineMs + (nx && nx.pause || 0));
      } else {
        p.style.setProperty('--rc-y', '0px');
        later(rec, () => { p.classList.add('done'); inv.stamp.classList.add('slam'); play('cashRegister'); later(rec, finish, 200); }, lineMs);
      }
    };
    tick();
  }

  /* ---------------- shared end-screen panels ---------------- */
  function drawDonut(canvas, donut, total) {
    const size = 160, dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr; canvas.height = size * dpr;
    canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const cx = size / 2, cy = size / 2, r = 63, lw = 26;
    ctx.lineWidth = lw;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = CS.util.cssVar('--bg-3');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    if (!total) return;
    const live = donut.filter(s => s.count > 0);
    const gap = live.length > 1 ? 0.035 : 0;
    let a = -Math.PI / 2;
    live.forEach(s => {
      const span = s.count / total * Math.PI * 2;
      ctx.strokeStyle = CS.util.svc(s.service).color;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a + gap / 2, a + span - gap / 2);
      ctx.stroke();
      a += span;
    });
  }

  function donutPanel(d) {
    const donut = d.donut || [];
    const total = donut.reduce((t, s) => t + s.count, 0) || d.bodyLength || 0;
    const panel = h('div', 'panel donut-panel');
    panel.append(h('h3', 'label', 'Body by service'));
    const wrap = h('div', 'donut');
    const canvas = h('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Body by service: ' + donut.map(s => s.label + ' ' + s.pct + '%').join(', '));
    const center = h('div', 'donut-center');
    add(center, h('b', 'mono', String(total)), h('span', null, total === 1 ? 'segment' : 'segments'));
    add(wrap, canvas, center);
    drawDonut(canvas, donut, total);
    const row = h('div', 'donut-row');
    const legend = h('ul', 'svc-list donut-legend');
    donut.forEach(s => {
      const li = h('li', 'svc-item');
      const g = h('span', 'svc-glyph mono', s.glyph);
      g.style.color = CS.util.svc(s.service).color;
      g.setAttribute('aria-hidden', 'true');
      add(li, g, h('span', 'svc-name', s.label), h('span', 'svc-pct mono', s.pct + '%'));
      legend.append(li);
    });
    add(row, wrap, legend);
    panel.append(row);
    return panel;
  }

  function lessonRow(l) {
    const li = h('li', 'learn-item ' + (l.good ? 'is-good' : 'is-bad'));
    const g = h('span', 'learn-glyph mono', l.glyph);
    g.setAttribute('aria-hidden', 'true');
    const txt = h('div', 'learn-text');
    add(txt, h('strong', null, (l.good ? 'Saved with ' : 'Avoid: ') + l.title + (l.topic === 'ai' ? '  · AI' : '')), h('span', null, l.lesson));
    add(li, g, txt);
    return li;
  }

  function quizResult(res) {
    const rec = reg.invoice, qz = rec && rec.inv && rec.inv.quiz;
    if (!qz) return;
    Array.from(qz.opts.children).forEach((b, i) => {
      b.disabled = true;
      if (i === res.answer) b.classList.add('is-right');
      else if (i === res.choice) b.classList.add('is-wrong');
    });
    qz.res.textContent = (res.right ? 'Correct! ' + res.bonus + '. ' : 'Not quite. ' + (res.no ? 'Why not: ' + res.no + ' ' : '')) + res.why;
    qz.res.className = 'rc-qres ' + (res.right ? 'is-right' : 'is-wrong');
  }

  let checklistEl = null;
  function checklistPanel(d) {
    const box = h('div', 'checklist');
    box.append(h('h3', 'label', 'Your Monday-morning checklist'));
    const ul = h('ol', 'check-list');
    const note = h('p', 'caption check-note', 'Built from the traps you hit and the techniques you skipped.');
    checklistEl = { ul, note };
    fillChecklist(d.checklist || []);
    add(box, ul, note);
    return box;
  }
  function fillChecklist(items) {
    if (!checklistEl) return;
    checklistEl.ul.replaceChildren(...items.map(x => {
      const li = h('li');
      add(li, h('strong', null, x.action), h('span', null, x.why ? ' · ' + x.why : ''));
      return li;
    }));
  }
  function setChecklist(items, label) {
    if (!checklistEl) return;
    if (items) fillChecklist(items);
    if (label) checklistEl.note.textContent = label;
  }

  function learnPanel(d) {
    const L = d.lessons || { learned: [], total: 0, techniques: [], traps: [], aiCount: 0 };
    const panel = h('div', 'panel learn-panel');
    if (d.rank) {
      const rk = h('div', 'rank-line');
      add(rk, h('span', 'label', 'Career title'), h('strong', 'rank-title', d.rank.title), h('span', 'rank-sub', d.rank.line));
      panel.append(rk);
    }
    if (d.achievementsTotal) {
      const badges = h('div', 'badges');
      badges.append(h('span', 'label', 'Achievements ' + (d.achievements || []).length + '/' + d.achievementsTotal));
      (d.achievements || []).forEach(a => { const b = h('span', 'badge', '★ ' + a.name); b.title = a.desc; badges.append(b); });
      if (d.bestStreak) badges.append(h('span', 'badge is-stat', 'Best streak ' + d.bestStreak));
      if (d.closeCalls) badges.append(h('span', 'badge is-stat', 'Close calls ' + d.closeCalls));
      panel.append(badges);
    }
    panel.append(checklistPanel(d));
    // The full lesson list folds away (native <details>): the checklist above is the takeaway, this is the detail.
    const more = h('details', 'learn-more');
    more.append(h('summary', 'label', 'What you learned · ' + L.learned.length + '/' + L.total + ' lessons'));
    const list = h('ul', 'learn-list');
    L.techniques.concat(L.traps).forEach(l => list.append(lessonRow(l)));
    if (!L.learned.length) list.append(h('li', 'learn-empty', 'Collect green items to learn how companies save money.'));
    more.append(list);
    if (d.fact) {
      const f = h('p', 'learn-fact');
      add(f, h('strong', null, 'Did you know? '), document.createTextNode(d.fact));
      more.append(f);
    }
    panel.append(more);
    return panel;
  }

  // Every lesson in the game; the ones met this run are marked. Shown in How to play.
  function fieldGuide() {
    const st = CS.state && CS.state.current;
    const learned = (st && st.learned) || {};
    const wrap = h('div', 'guide');
    wrap.append(h('h3', 'label', 'Field Guide: how to save money'));
    const groups = [['Cloud savings', l => l.good && l.topic === 'cloud'], ['AI savings', l => l.good && l.topic === 'ai'],
                    ['Cost traps to avoid', l => !l.good]];
    const track = (st && st.settings && st.settings.track) || 'all';
    const all = (CS.content.lessonIds || []).filter(id => CS.content.inTrack(id, track)).map(id => CS.content.lesson(id)).filter(Boolean);
    const mastered = all.filter(l => CS.main.mastery(l.id) === 3).length;
    const prog = h('p', 'guide-progress', 'Mastered ' + mastered + '/' + all.length + ' (★ seen · ★★ answered right · ★★★ right again on a later run).');
    wrap.append(prog);
    if (mastered === all.length && all.length) wrap.append(button('Get your FinOps Ready certificate', { primary: true, action: 'certificate' }));
    else prog.append(' Master them all to unlock the FinOps Ready certificate.');
    groups.forEach(([name, pickFn]) => {
      const items = all.filter(pickFn);
      if (!items.length) return;
      // Each group folds (native <details>) instead of scrolling inside the scrolling card.
      const grp = h('details', 'guide-fold');
      grp.append(h('summary', 'guide-group', name + ' · ' + items.filter(l => learned[l.id]).length + '/' + items.length + ' met'));
      const ul = h('ul', 'learn-list');
      items.forEach(l => {
        const li = lessonRow(l);
        if (learned[l.id]) li.classList.add('is-learned');
        const lv = CS.main.mastery(l.id);
        const stars = h('span', 'mastery', '★★★'.slice(0, lv) + '☆☆☆'.slice(lv));
        stars.title = ['Not met yet', 'Seen', 'Recalled', 'Mastered'][lv];
        stars.setAttribute('aria-label', stars.title);
        li.querySelector('strong').append(' ', stars);
        const txt = li.querySelector('.learn-text');
        txt.append(h('em', 'guide-fact', l.fact));
        const tools = h('div', 'guide-tools'), ans = h('p', 'guide-ans');
        ans.setAttribute('aria-live', 'polite');
        const mini = (label, fn) => { const b = h('button', 'btn-link', label); b.type = 'button'; b.addEventListener('click', fn); return b; };
        tools.append(mini('▶ Watch the film', () => show('video', { id: l.id })));
        if (window.speechSynthesis) tools.append(mini('🔊 Read aloud', () => CS.util.say(l.headline + '. ' + l.how)));
        const ask = h('input', 'field guide-q');
        ask.placeholder = 'Ask the CFO about this…';
        ask.setAttribute('aria-label', 'Question about ' + l.title);
        const go = () => {
          ans.textContent = 'Thinking…';
          CS.narrator.ask(l, ask.value.trim() || 'Why does this save money? Give one concrete example.')
            .then(t => { ans.textContent = t; }, e => { ans.textContent = /key/i.test(e.message) ? e.message : 'Could not reach Claude (' + e.message + ').'; });
        };
        ask.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
        tools.append(ask, mini('Ask why', go));
        txt.append(tools, ans);
        ul.append(li);
      });
      grp.append(ul);
      wrap.append(grp);
    });
    return wrap;
  }

  function renderLb(area, entries, rank) {
    const old = area.querySelector('.lb-table');
    const wrap = h('div', 'lb-table');
    const t = h('table', 'lb');
    const cap = h('caption', 'sr-only', 'Top 5 by Savings');
    const head = h('tr');
    ['#', 'Initials', 'Savings', 'Month', 'Grade'].forEach(c => { const th = h('th', null, c); th.scope = 'col'; head.append(th); });
    const thead = h('thead'); thead.append(head);
    const tb = h('tbody');
    const list = Array.isArray(entries) ? entries : [];
    const rows = Math.max(5, list.length);
    for (let i = 0; i < rows; i++) {
      const e = list[i];
      const tr = h('tr', e ? '' : 'is-empty');
      if (e && rank === i + 1) { tr.classList.add('hl'); tr.setAttribute('aria-current', 'true'); }
      add(tr, h('td', 'mono', String(i + 1)), h('td', 'mono lb-ini', e ? e.initials : '—'),
        h('td', 'mono lb-sav', e ? usd(e.savings) : '—'), h('td', 'mono', e ? (e.month || '—') : '—'),
        h('td', 'mono', e ? (e.grade || '—') : '—'));
      tb.append(tr);
    }
    add(t, cap, thead, tb);
    wrap.append(t);
    if (old) old.replaceWith(wrap); else area.append(wrap);
  }

  function lbPanel(rec, d) {
    const area = h('div', 'panel lb-panel');
    area.append(h('h3', 'label', 'Leaderboard'));
    area.append(h('div', 'lb-slot'));
    renderLb(area, d.leaderboard, null);
    rec.lb = area;
    return area;
  }

  function updateLeaderboard(entries, rank) {
    const rec = topRec(END_SCREENS);
    if (!rec || !rec.lb) return;
    renderLb(rec.lb, entries, rank == null ? null : rank);
  }

  function initialsEntry(onDone) {
    const rec = topRec(END_SCREENS);
    if (!rec || !rec.lb) return;
    const slot = rec.lb.querySelector('.lb-slot');
    slot.replaceChildren();
    const inputId = id('ini');
    const wrap = h('div', 'lb-entry');
    const label = h('label', 'lb-entry-label', 'New high score. Initials:');
    label.htmlFor = inputId;
    const input = h('input', 'lb-input mono');
    input.id = inputId; input.type = 'text'; input.maxLength = 3; input.autocomplete = 'off'; input.spellcheck = false;
    input.setAttribute('autocapitalize', 'characters');
    input.setAttribute('aria-describedby', inputId + '-h');
    const hint = h('p', 'caption', '↑ ↓ letter · → add · Enter');
    hint.id = inputId + '-h';
    add(wrap, label, hint, input);
    slot.append(wrap);

    const clean = () => { const v = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3); if (v !== input.value) input.value = v; };
    const cycle = (dir) => {
      clean();
      let v = input.value;
      if (!v) { input.value = dir > 0 ? 'A' : 'Z'; input.setSelectionRange(0, 1); return; }
      const caret = input.selectionStart == null ? v.length : input.selectionStart;
      const idx = Math.min(caret >= v.length ? v.length - 1 : caret, v.length - 1);
      const code = (v.charCodeAt(idx) - 65 + dir + 26) % 26;
      input.value = v.slice(0, idx) + String.fromCharCode(65 + code) + v.slice(idx + 1);
      input.setSelectionRange(idx, idx + 1);
    };
    let done = false;
    input.addEventListener('input', clean);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        if (done) return;
        done = true;
        clean();
        const v = input.value;
        slot.replaceChildren();
        if (typeof onDone === 'function') onDone(v);
        const btn = rec.el.querySelector('[data-autofocus], .btn');
        if (reg[rec.name] === rec && btn) btn.focus({ preventScroll: true });
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        cycle(e.key === 'ArrowUp' ? 1 : -1);
      } else if (e.key === 'ArrowRight' && input.value.length < 3 && input.selectionEnd === input.value.length && input.value.length > 0) {
        e.preventDefault();
        input.value += 'A';
        input.setSelectionRange(input.value.length - 1, input.value.length);
      }
    });
    // no focus() here: Play again keeps initial focus; the field is one click or Tab away
  }

  function statTile(label, value) {
    const t = h('div', 'tile');
    add(t, h('span', 'tile-val mono', value), h('span', 'tile-label', label));
    return t;
  }

  function footerSeed(seed) {
    return h('p', 'end-foot mono', 'seed ' + seed + ' · press C to copy');
  }

  /* ---------------- GAME OVER ---------------- */
  builders.gameover = function (body, d, rec) {
    const card = h('div', 'card scr-card end-card over-card');
    const tid = id('t');
    dialog(rec, tid);
    const reason = d.reason || 'BUDGET BREACHED';
    const banner = h('h2', 'banner ' + (reason === 'AUDIT FAILED' ? 'is-audit' : 'is-breach'), reason);
    banner.id = tid;
    const tiles = h('div', 'tiles');
    add(tiles, statTile('Savings', usd(d.savingsUSD || 0)), statTile('Month reached', d.month || '—'),
      statTile('Peak Forecast', Math.round(d.peakForecast || 0) + '%'), statTile('WASTE share', Math.round(d.wastePct || 0) + '%'));
    const goalNote = h('p', 'end-foot mono', d.goalLine ? 'Goal when it ended: ' + d.goalLine : '');
    // Three columns so the whole debrief fits one screen: the numbers | what to do Monday | CFO + leaderboard + QR.
    const left = h('div', 'panel');
    add(left, tiles, goalNote, donutPanel(d));
    rec.cfo = cfoBlock();
    const right = h('div', 'panel');
    add(right, rec.cfo.el, lbPanel(rec, d));
    const q = qrCard('Play again on your phone');
    if (q) right.append(q);
    const cols = h('div', 'cols cols-over');
    add(cols, left, learnPanel(d), right);
    const actions = h('div', 'btn-row');
    add(actions,
      button('Play again', { primary: true, key: 'Enter', action: 'playAgain', autofocus: true }),
      button('Download report', { key: 'D', action: 'download' }),
      button('Share', { action: 'share' }),
      button('What would I save?', { action: 'calc' }),
      button('Settings', { key: 'S', action: 'settings' }),
      button('Title', { key: 'Q', action: 'title' }));
    const tip = h('div', 'death-tip');
    if (d.deathTip) {
      add(tip, h('p', null, 'Next run: ' + d.deathTip.game));
      if (d.deathTip.trap) add(tip, h('p', null, 'Hit by ' + d.deathTip.trap + ' ' + d.deathTip.times + '×. In real life: ' + (d.deathTip.real || '')));
    }
    add(card, banner, h('p', 'reason', d.reasonLine || ''), actions, tip, cols, footerSeed(d.seed));   // Play again sits right under the cause of death
    body.append(card);
  };

  /* ---------------- VICTORY ---------------- */
  function startConfetti(canvas, rec) {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.scale(dpr, dpr);
    const colors = CS.CONFIG.serviceOrder.map(s => CS.util.svc(s).color);
    const reduced = rm();
    const n = Math.round(CS.CONFIG.fx.particles.victory * (reduced ? CS.CONFIG.fx.reducedParticleScale : 1));
    const parts = [];
    for (let i = 0; i < n; i++) {
      parts.push({
        t0: reduced ? 0 : Math.random() * 1500,
        x: W / 2 + (Math.random() - 0.5) * W * 0.9, y: -12,
        vx: (Math.random() - 0.5) * 220, vy: 80 + Math.random() * 220,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9,
        w: 6 + Math.random() * 6, hgt: 4 + Math.random() * 5, color: colors[i % colors.length],
      });
    }
    const piece = (p, x, y, rot) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.hgt / 2, p.w, p.hgt);
      ctx.restore();
    };
    if (reduced) {
      // Static spray: pieces frozen mid-fall, clustered above the card and down both margins. No animation.
      parts.forEach((p, i) => {
        const u = (i * 0.618034) % 1, v = (i * 0.381966 + 0.13) % 1;
        const side = i % 3 === 0;
        const x = side ? (i % 2 ? u * W * 0.16 : W - u * W * 0.16) : u * W;
        const y = side ? 20 + v * (H - 60) : 8 + v * v * H * 0.22;
        piece(p, x, y, p.rot);
      });
      return;
    }
    const DURATION = 3000, FADE = 500;
    let raf = 0, start = 0;
    const frame = now => {
      if (reg[rec.name] !== rec) return;
      if (!start) start = now;
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      if (t >= DURATION) { raf = 0; return; }
      ctx.globalAlpha = t > DURATION - FADE ? (DURATION - t) / FADE : 1;
      parts.forEach(p => {
        const s = (t - p.t0) / 1000;
        if (s < 0) return;
        piece(p, p.x + p.vx * s, p.y + p.vy * s + 260 * s * s * 0.5, p.rot + p.vr * s);
      });
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    rec.offs.push(() => { if (raf) cancelAnimationFrame(raf); raf = 0; });
  }

  function barChart(d) {
    const ledgers = d.ledgers || [];
    const W = 440, H = 150, padL = 4, top = 22, base = 122;
    const budget = (ledgers[0] && ledgers[0].budgetUSD) || CS.CONFIG.economy.budgetUSD;
    const max = Math.max(budget * 1.2, Math.max.apply(null, ledgers.map(l => l.netUSD).concat([0])));
    const y = v => base - (v / max) * (base - top);
    const slots = d.mode === 'quick' ? 3 : 12;
    const slotW = (W - padL * 2) / slots, barW = slotW * Math.min(0.62, 0.3 * 12 / slots);
    const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'bars', role: 'img' });
    svg.setAttribute('aria-label', 'Net spend per month against the ' + usd(budget) + ' budget');
    svg.append(sv('line', { x1: padL, x2: W - padL, y1: base + 0.5, y2: base + 0.5, class: 'bars-axis' }));
    for (let i = 0; i < slots; i++) {
      const l = ledgers[i];
      const cx = padL + slotW * i + slotW / 2;
      const name = l ? l.month : CS.CONFIG.months[i].name;
      if (l) {
        const top2 = y(Math.max(0, l.netUSD));
        const r = sv('rect', { x: (cx - barW / 2).toFixed(1), y: top2.toFixed(1), width: barW.toFixed(1), height: Math.max(1, base - top2).toFixed(1), rx: 2,
          class: l.netUSD <= l.budgetUSD ? 'bar-ok' : 'bar-over' });
        r.append(sv('title', {}));
        r.firstChild.textContent = name + ': ' + usd(l.netUSD) + ' of ' + usd(l.budgetUSD);
        svg.append(r);
      }
      const tx = sv('text', { x: cx.toFixed(1), y: H - 6, 'text-anchor': 'middle', class: 'bars-label' });
      tx.textContent = name;
      svg.append(tx);
    }
    const by = y(budget);
    svg.append(sv('line', { x1: padL, x2: W - padL, y1: by.toFixed(1), y2: by.toFixed(1), class: 'bars-budget' }));
    const bl = sv('text', { x: W - padL, y: (by - 5).toFixed(1), 'text-anchor': 'end', class: 'bars-label' });
    bl.textContent = 'Budget ' + usd(budget);
    svg.append(bl);
    return svg;
  }

  builders.victory = function (body, d, rec) {
    const confetti = h('canvas', 'confetti');
    confetti.setAttribute('aria-hidden', 'true');
    rec.confetti = confetti;
    rec.beforeMount = sec => sec.insertBefore(confetti, sec.querySelector('.scr-body'));
    rec.mounted = () => startConfetti(confetti, rec);

    const card = h('div', 'card scr-card end-card win-card');
    const tid = id('t');
    dialog(rec, tid);
    const head = h('div', 'win-head');
    const titles = h('div', 'win-titles');
    const title = h('h2', 'banner is-win', 'ANNUAL REVIEW');
    title.id = tid;
    add(titles, title, h('p', 'reason', d.reasonLine || 'Twelve months under the ceiling.'));
    if (d.grade) {
      const n = d.overBudgetMonths || 0;
      add(titles, h('p', 'reason mono', 'Over-budget months: ' + n + (n ? ' (grade S needs 0)' : ' (grade S needs 0, and you got there)')));
    }
    add(head, titles);
    if (d.grade) {
      const g = h('div', 'grade-stamp grade-' + d.grade, d.grade);
      g.setAttribute('role', 'img');
      g.setAttribute('aria-label', 'Grade ' + d.grade);
      if (rm()) g.classList.add('static');
      head.append(g);
    }
    const A = d.annual;
    const tiles = h('div', 'tiles tiles-5');
    add(tiles,
      statTile('Annual spend', A ? usd(A.spendUSD) : '—'),
      statTile('Savings', usd(A ? A.savingsUSD : (d.savingsUSD || 0))),
      statTile('WASTE share', (A ? A.wastePct : Math.round(d.wastePct || 0)) + '%'),
      statTile('Best month', A ? A.best.month + ' ' + usd(A.best.netUSD) : '—'),
      statTile('Worst month', A ? A.worst.month + ' ' + usd(A.worst.netUSD) : '—'));
    const chart = h('div', 'panel bars-panel');
    add(chart, h('h3', 'label', 'Net spend by month'), barChart(d));
    rec.cfo = cfoBlock();
    const right = h('div', 'panel');
    add(right, rec.cfo.el, lbPanel(rec, d));
    const cols = h('div', 'cols cols-win');   // same three columns as Game Over, so it fits one screen
    add(cols, chart, learnPanel(d), right);
    const actions = h('div', 'btn-row');
    add(actions,
      button('Play again', { primary: true, key: 'Enter', action: 'playAgain', autofocus: true }),
      button('Download report', { key: 'D', action: 'download' }),
      button('Share', { action: 'share' }),
      button('What would I save?', { action: 'calc' }),
      button('Title', { key: 'Q', action: 'title' }));
    add(card, head, tiles, cols, actions, footerSeed(d.seed));
    body.append(card);
  };

  CS.screens = { setChecklist, quizResult,
    show, hide, isOpen,
    invoice: { print: printInvoice },
    setCfoLine, initialsEntry, updateLeaderboard,
  };
})();
