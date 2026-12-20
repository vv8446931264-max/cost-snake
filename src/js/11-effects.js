/* 11-effects.js — CS.effects: pooled particles, screen shake, hit-stop, flashes, floating labels.
   Presentation only: runs on wall-clock dt (CONTRACTS §0). Positions are stored in cell units; draw() converts them
   with CS.renderBoard.cellToPx, inside the board transform that renderBoard.drawFrame sets up. */
(function () {
  'use strict';
  const CS = window.CS;
  const CONFIG = CS.CONFIG;
  const U = CS.util;
  const FXC = CONFIG.fx;
  const MAX = FXC.maxParticles;
  const TAU = Math.PI * 2;

  /* ---------------- helpers ---------------- */
  // Accept a CSS colour or a token name ('--ok').
  function resolveColor(c) {
    if (typeof c !== 'string' || !c) return U.cssVar('--text-1');
    return c.charCodeAt(0) === 45 && c.charCodeAt(1) === 45 ? U.cssVar(c) : c;
  }
  // '#rrggbb' | '#rgb' | 'rgb(a)(...)' → [r, g, b]
  function parseRGB(str) {
    const out = [128, 128, 128];
    if (!str) return out;
    const s = String(str).trim();
    if (s.charAt(0) === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = h.split('').map(ch => ch + ch).join('');
      if (h.length >= 6) { out[0] = parseInt(h.slice(0, 2), 16); out[1] = parseInt(h.slice(2, 4), 16); out[2] = parseInt(h.slice(4, 6), 16); }
      return out;
    }
    const m = s.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (m) { out[0] = +m[1]; out[1] = +m[2]; out[2] = +m[3]; }
    return out;
  }
  function rgba(rgb, a) { return 'rgba(' + (rgb[0] | 0) + ',' + (rgb[1] | 0) + ',' + (rgb[2] | 0) + ',' + a + ')'; }
  const clamp = U.clamp;
  // --ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1): x(u) solved by Newton steps, then y(u). Overshoots ~10%.
  const bz = (u, a, b) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
  function spring(t) {
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 5; i++) u -= (bz(u, 0.34, 0.64) - t) / (3 * (1 - u) * (1 - u) * 0.34 + 1.8 * (1 - u) * u + 1.08 * u * u || 1);
    return bz(u, 1.56, 1);
  }

  /* ---------------- particle pool (struct of arrays, no per-frame allocation) ---------------- */
  const pX = new Float32Array(MAX), pY = new Float32Array(MAX);
  const pVX = new Float32Array(MAX), pVY = new Float32Array(MAX);
  const pLife = new Float32Array(MAX), pMaxLife = new Float32Array(MAX);
  const pSize = new Float32Array(MAX), pGrav = new Float32Array(MAX);
  const pCol = new Array(MAX).fill('');
  let cursor = 0;
  let alive = 0;

  function allocParticle() {
    for (let k = 0; k < MAX; k++) {
      const i = (cursor + k) % MAX;
      if (pLife[i] <= 0) { cursor = (i + 1) % MAX; return i; }
    }
    const i = cursor; cursor = (cursor + 1) % MAX;   // pool full: recycle the slot at the cursor
    return i;
  }

  // opts (optional, additive): { speed (cells/s), life (ms), gravity (cells/s²), angle (rad), arc (rad), size (px) }
  function burst(col, row, color, n, opts) {
    n = Math.round(Number(n) || 0);
    if (n <= 0) return;
    if (U.reducedMotion()) n = Math.max(1, Math.round(n * FXC.reducedParticleScale));
    if (n > MAX) n = MAX;
    const c = resolveColor(color);
    const o = opts || {};
    const speed = o.speed > 0 ? o.speed : 7;
    const lifeBase = o.life > 0 ? o.life : 520;
    const grav = o.gravity || 0;
    const full = o.arc == null || o.arc >= TAU;
    const ang0 = o.angle || 0;
    const arc = full ? TAU : o.arc;
    const sizeBase = o.size > 0 ? o.size : 2.5;
    const cx = Number(col) + 0.5, cy = Number(row) + 0.5;
    for (let k = 0; k < n; k++) {
      const i = allocParticle();
      const a = full ? Math.random() * TAU : ang0 + (Math.random() - 0.5) * arc;
      const sp = speed * (0.3 + 0.7 * Math.random());
      pX[i] = cx + (Math.random() - 0.5) * 0.3;
      pY[i] = cy + (Math.random() - 0.5) * 0.3;
      pVX[i] = Math.cos(a) * sp;
      pVY[i] = Math.sin(a) * sp;
      pGrav[i] = grav;
      pLife[i] = pMaxLife[i] = lifeBase * (0.6 + 0.8 * Math.random());
      pSize[i] = sizeBase * (0.7 + 0.9 * Math.random());
      pCol[i] = c;
    }
  }

  /* ---------------- shake / hit-stop ---------------- */
  let shakeAmp = 0, shakeLeft = 0, shakeTotal = 1;
  const shakeOut = { x: 0, y: 0 };
  let hitLeft = 0;

  function shake(px, ms) {
    if (U.reducedMotion()) return;
    px = Number(px) || 0; ms = Number(ms) || 0;
    if (px <= 0 || ms <= 0) return;
    const cur = shakeLeft > 0 ? shakeAmp * (shakeLeft / shakeTotal) : 0;
    if (px >= cur) { shakeAmp = px; shakeLeft = shakeTotal = ms; }
  }
  function hitStop(ms) { ms = Number(ms) || 0; if (ms > hitLeft) hitLeft = ms; }
  function isHitStopped() { return hitLeft > 0; }
  function getShakeOffset() { return shakeOut; }

  /* ---------------- flashes ---------------- */
  const FLASH_MAX = 6;
  const flashes = [];
  for (let i = 0; i < FLASH_MAX; i++) flashes.push({ on: false, kind: 'red', age: 0, dur: 120, peak: 0.5 });
  const FLASH_DEF = {
    red:   { dur: 120, peak: 0.55, token: '--danger', edge: true },
    green: { dur: 180, peak: 0.40, token: '--ok', edge: true },
    white: { dur: 100, peak: 0.28, token: '--text-1', edge: false },
  };
  function flash(kind) {
    const def = FLASH_DEF[kind];
    if (!def) return;
    if (kind === 'white' && U.reducedMotion()) return;   // reduced motion: vignettes only
    let slot = null;
    for (let i = 0; i < FLASH_MAX; i++) { if (!flashes[i].on) { slot = flashes[i]; break; } }
    if (!slot) slot = flashes[0];
    slot.on = true; slot.kind = kind; slot.age = 0; slot.dur = def.dur;
    slot.peak = def.peak * (U.reducedMotion() ? 0.6 : 1);
  }

  /* ---------------- floating labels ---------------- */
  const TEXT_MAX = 16, TEXT_MS = 700;
  const texts = [];
  for (let i = 0; i < TEXT_MAX; i++) texts.push({ on: false, x: 0, y: 0, text: '', color: '', age: 0 });
  function text(col, row, label, color) {
    let slot = null, oldest = texts[0];
    for (let i = 0; i < TEXT_MAX; i++) {
      const t = texts[i];
      if (!t.on) { slot = t; break; }
      if (t.age > oldest.age) oldest = t;
    }
    if (!slot) slot = oldest;
    slot.on = true; slot.age = 0;
    slot.x = Number(col) + 0.5; slot.y = Number(row) + 0.5;
    slot.text = String(label == null ? '' : label);
    slot.color = resolveColor(color);
  }

  /* ---------------- outlines on freed tiles (visual only: never touches the collision grid) ---------------- */
  const OUT_MAX = 8, OUT_MS = FXC.durMs.d4;
  const outs = [];
  for (let i = 0; i < OUT_MAX; i++) outs.push({ on: false, col: 0, row: 0, color: '', age: 0, d: 0 });
  // d (optional): 'h' or 'v' draws a thin streak through the cell instead (near miss)
  function outline(col, row, color, d) {
    const o = outs.find(x => !x.on) || outs[0];
    o.on = true; o.age = 0; o.col = Number(col); o.row = Number(row); o.color = resolveColor(color); o.d = d;
  }

  /* ---------------- update ---------------- */
  function update(dtMs) {
    let dt = Number(dtMs);
    if (!(dt > 0)) dt = 0;
    if (dt > 250) dt = 250;
    const ds = dt / 1000;

    clock += dt;
    if (hitLeft > 0) hitLeft = Math.max(0, hitLeft - dt);

    if (shakeLeft > 0) {
      shakeLeft = Math.max(0, shakeLeft - dt);
      const k = shakeLeft / shakeTotal, a = shakeAmp * k * k;
      shakeOut.x = Math.round((Math.random() * 2 - 1) * a);
      shakeOut.y = Math.round((Math.random() * 2 - 1) * a);
    } else if (shakeOut.x !== 0 || shakeOut.y !== 0) {
      shakeOut.x = 0; shakeOut.y = 0;
    }

    if (alive > 0) {
      const drag = Math.exp(-2.6 * ds);
      let n = 0;
      for (let i = 0; i < MAX; i++) {
        if (pLife[i] <= 0) continue;
        pLife[i] -= dt;
        if (pLife[i] <= 0) continue;
        pVX[i] *= drag;
        pVY[i] = pVY[i] * drag + pGrav[i] * ds;
        pX[i] += pVX[i] * ds;
        pY[i] += pVY[i] * ds;
        n++;
      }
      alive = n;
    }

    for (let i = 0; i < FLASH_MAX; i++) { const f = flashes[i]; if (f.on) { f.age += dt; if (f.age >= f.dur) f.on = false; } }
    for (let i = 0; i < TEXT_MAX; i++) { const t = texts[i]; if (t.on) { t.age += dt; if (t.age >= TEXT_MS) t.on = false; } }
    for (let i = 0; i < OUT_MAX; i++) { const o = outs[i]; if (o.on) { o.age += dt; if (o.age >= OUT_MS) o.on = false; } }
  }

  // Counted after burst() too, so draw() before the first update() still shows the particles.
  function recount() { let n = 0; for (let i = 0; i < MAX; i++) if (pLife[i] > 0) n++; alive = n; }

  /* ---------------- draw ---------------- */
  let monoFont = '';
  function textFont() { if (!monoFont) monoFont = '13px ' + U.cssVar('--font-mono'); return monoFont; }

  function drawParticles(ctx, x0, y0, sz) {
    let last = null;
    for (let i = 0; i < MAX; i++) {
      const life = pLife[i];
      if (life <= 0) continue;
      const t = life / pMaxLife[i];
      const s = pSize[i] * (0.45 + 0.55 * t);
      if (pCol[i] !== last) { ctx.fillStyle = pCol[i]; last = pCol[i]; }
      ctx.globalAlpha = t > 0.4 ? 1 : t / 0.4;
      ctx.fillRect(x0 + pX[i] * sz - s / 2, y0 + pY[i] * sz - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function drawTexts(ctx, x0, y0, sz) {
    let any = false;
    for (let i = 0; i < TEXT_MAX; i++) if (texts[i].on) { any = true; break; }
    if (!any) return;
    ctx.font = textFont(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.lineJoin = 'round';
    const outline = U.cssVar('--bg-0');
    for (let i = 0; i < TEXT_MAX; i++) {
      const t = texts[i];
      if (!t.on) continue;
      const p = clamp(t.age / TEXT_MS, 0, 1);
      const rise = (1 - (1 - p) * (1 - p)) * 0.9;     // ease-out, 0.9 cell
      const x = Math.round(x0 + t.x * sz), y = Math.round(y0 + (t.y - rise) * sz);
      ctx.globalAlpha = 1 - p * p;
      ctx.strokeStyle = outline; ctx.strokeText(t.text, x, y);
      ctx.fillStyle = t.color; ctx.fillText(t.text, x, y);
    }
    ctx.globalAlpha = 1; ctx.lineJoin = 'miter';
  }

  // Edge vignettes: four cached linear gradients per kind, rebuilt only when the board rect changes.
  const vig = {};
  function vignette(ctx, kind, token, x, y, w, h) {
    const key = ((x * 131 + y) * 131 + w) * 131 + h;
    let v = vig[kind];
    if (!v || v.key !== key) {
      const rgb = parseRGB(U.cssVar(token));
      const d = Math.round(0.16 * Math.min(w, h));
      const on = rgba(rgb, 1), off = rgba(rgb, 0);
      const mk = (x0, y0, x1, y1) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, on); g.addColorStop(1, off); return g; };
      v = vig[kind] = { key, d, top: mk(0, y, 0, y + d), bottom: mk(0, y + h, 0, y + h - d), left: mk(x, 0, x + d, 0), right: mk(x + w, 0, x + w - d, 0) };
    }
    const d = v.d;
    ctx.fillStyle = v.top; ctx.fillRect(x, y, w, d);
    ctx.fillStyle = v.bottom; ctx.fillRect(x, y + h - d, w, d);
    ctx.fillStyle = v.left; ctx.fillRect(x, y, d, h);
    ctx.fillStyle = v.right; ctx.fillRect(x + w - d, y, d, h);
  }

  // A cell mark: a streak ('h' / 'v', dark-edged so it reads on any piece) or an outline ('o'). A cell beyond the
  // board edge (a wall) becomes a bar along that edge instead.
  function mark(ctx, col, row, x0, y0, sz, d, color) {
    const C = CS.grid.cols, R = CS.grid.rows, c = clamp(col, 0, C - 1), r = clamp(row, 0, R - 1), x = x0 + c * sz, y = y0 + r * sz;
    ctx.fillStyle = color;
    if (c !== col || r !== row) return ctx.fillRect(col >= C ? x + sz - 4 : x, row >= R ? y + sz - 4 : y, c !== col ? 4 : sz, r !== row ? 4 : sz);
    if (d === 'o') return ctx.strokeRect(x + 1, y + 1, sz - 2, sz - 2);
    for (let k = 2; k > 0; k--) {
      if (k > 1) ctx.fillStyle = U.cssVar('--bg-0'); else ctx.fillStyle = color;
      ctx.fillRect(x + (d === 'v' ? sz / 2 - k : 0), y + (d === 'h' ? sz / 2 - k : 0), d === 'v' ? 2 * k : sz, d === 'h' ? 2 * k : sz);
    }
  }
  // Danger ahead (on = 1, pulsing) or the fatal cell (on = 2, steady until reset): one --danger cell outline.
  let thC = 0, thR = 0, thOn = 0, clock = 0;
  function threat(c, r, on) { thC = c; thR = r; thOn = on; }
  const origin = { x: 0, y: 0, size: 0 };        // reused board origin: draw() runs every frame and must not allocate
  function drawFlashes(ctx) {
    let any = false;
    for (let i = 0; i < FLASH_MAX; i++) if (flashes[i].on) { any = true; break; }
    if (!any) return;
    const o = CS.renderBoard.cellToPx(0, 0, origin);
    const x = o.x, y = o.y, w = CS.grid.cols * o.size, h = CS.grid.rows * o.size;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    for (let i = 0; i < FLASH_MAX; i++) {
      const f = flashes[i];
      if (!f.on) continue;
      const def = FLASH_DEF[f.kind];
      const fade = 1 - clamp(f.age / f.dur, 0, 1);
      ctx.globalAlpha = f.peak * fade;
      if (def.edge) vignette(ctx, f.kind, def.token, x, y, w, h);
      else { ctx.fillStyle = U.cssVar(def.token); ctx.fillRect(x, y, w, h); }
    }
    ctx.restore();
  }

  // Draws sweeps, particles, zip lines and floating labels. Flashes are drawn too unless skipFlashes is true
  // (renderBoard passes true and calls drawFlashes itself after the ceiling line, per SPEC 6.3 draw order).
  function draw(ctx, skipFlashes) {
    if (!ctx) return;
    const o = CS.renderBoard.cellToPx(0, 0, origin);
    const x0 = o.x, y0 = o.y, sz = o.size;
    if (alive > 0) drawParticles(ctx, x0, y0, sz);
    drawTexts(ctx, x0, y0, sz);
    for (let i = 0; i < OUT_MAX; i++) {
      const o = outs[i];
      if (!o.on) continue;
      const p = clamp(o.age / OUT_MS, 0, 1), pad = 1.5 - 3 * p;     // the outline eases outward as it fades
      ctx.globalAlpha = 1 - p; ctx.strokeStyle = o.color; ctx.lineWidth = 2;
      if (o.d) mark(ctx, o.col, o.row, x0, y0, sz, o.d, o.color);
      else ctx.strokeRect(x0 + o.col * sz + pad, y0 + o.row * sz + pad, sz - 2 * pad, sz - 2 * pad);
    }
    if (thOn) {
      ctx.globalAlpha = thOn > 1 || U.reducedMotion() ? 1 : 0.6 + 0.4 * Math.sin(clock / 64);
      ctx.lineWidth = 2; ctx.strokeStyle = resolveColor('--danger');
      mark(ctx, thC, thR, x0, y0, sz, 'o', ctx.strokeStyle);
    }
    ctx.globalAlpha = 1;
    if (!skipFlashes) drawFlashes(ctx);
  }

  // A DOM token flies from a board cell to a HUD element (Web Animations): it lifts 30% of a cell and tips by `tip`
  // degrees, then curves to the target, within --dur-4. Reduced motion: a --dur-2 fade at the destination. done() on landing.
  const at = {};
  function fly(col, row, node, to, delay, tip, done) {
    const cv = document.getElementById('game'), rm = U.reducedMotion();
    node.className += ' fly';
    document.body.append(node);
    const r = cv.getBoundingClientRect(), o = CS.renderBoard.cellToPx(col, row, at), t = to.getBoundingClientRect(), w = node.offsetWidth / 2;
    const x0 = r.left + o.x + o.size / 2 - w, y0 = r.top + o.y, x1 = t.left + t.width / 2 - w, y1 = t.top;
    const T = (x, y, a, s, op) => ({ transform: 'translate(' + x + 'px,' + y + 'px) rotate(' + a + 'deg) scale(' + s + ')', opacity: op });
    const kf = rm ? [T(x1, y1, 0, 1, 0), T(x1, y1, 0, 1, 1), T(x1, y1, 0, 1, 0)]
      : [T(x0, y0, 0, 1, 1), T(x0, y0 - 0.3 * o.size, tip, 1, 1), T(x0 + (x1 - x0) * 0.25, y0 + (y1 - y0) * 0.6, tip * 2, 0.8, 1), T(x1, y1, tip * 3, 0.6, 0.5)];
    node.animate(kf, { duration: rm ? FXC.durMs.d2 : FXC.durMs.d4, delay, easing: 'ease-in-out', fill: 'backwards' })
      .onfinish = () => { node.remove(); if (done) done(); };
  }

  // Clears every running effect (new run, tests).
  function reset() {
    pLife.fill(0); alive = 0; cursor = 0;
    shakeLeft = 0; shakeOut.x = 0; shakeOut.y = 0; hitLeft = 0;
    for (let i = 0; i < FLASH_MAX; i++) flashes[i].on = false;
    for (let i = 0; i < TEXT_MAX; i++) texts[i].on = false;
    for (let i = 0; i < OUT_MAX; i++) outs[i].on = false;
    thOn = 0;
  }

  // burst() raises the live count immediately so the first draw() sees the new particles.
  const burstPublic = function (col, row, color, n, opts) { burst(col, row, color, n, opts); recount(); };

  CS.effects = {
    burst: burstPublic,
    shake,
    hitStop,
    isHitStopped,
    flash,
    text,
    outline,
    update,
    draw,
    drawFlashes,
    getShakeOffset,
    reset,
    spring,
    fly,
    threat,
  };
})();
