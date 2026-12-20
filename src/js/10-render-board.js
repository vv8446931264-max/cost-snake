/* 10-render-board.js — CS.renderBoard: letterboxed frame, static chart layer (#chart) and per-frame game layer (#game).
   Everything is drawn in CSS-pixel frame coordinates (board origin = (labelL, 0)); a canvas transform maps them to device pixels.
   Colours come only from CSS tokens (CS.util.cssVar / CS.util.svc). */
(function () {
  'use strict';
  const CS = window.CS;
  const CONFIG = CS.CONFIG;
  const U = CS.util;
  const GRID = CONFIG.grid;
  let COLS = GRID.cols, ROWS = GRID.rows;       // refreshed from CS.grid in resize()
  const FXC = CONFIG.fx;
  const MONTHS = CONFIG.months;
  const TAU = Math.PI * 2;
  const SCROLL_MS = 600;                 // chart "scroll one column left" on a new Month
  const EDGE = 16;                       // overdraw past the board edge so a shake never exposes a gap
  const AXIS_MAX_USD = Math.round(CONFIG.economy.budgetUSD * 4 / 3);   // budget sits at 75% of the axis → $100k
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const ATTRACT = { traceMs: 12000, fadeMs: 800, fadeInMs: 400, segments: 20, alpha: 0.35, points: 37 };
  const DESAT_RAMP_MS = 90;              // each segment fades to grey over this long once its turn comes
  const DASH_CEIL = [10, 6], DASH_NONE = [], DASH_DOT = [1, 5];

  /* ---------------- module state ---------------- */
  let chartCv = null, gameCv = null, frameEl = null, stageEl = null, cctx = null, gctx = null;
  let bound = false, resizeQueued = false, laidOut = false;
  let dpr = 1, sx = 1, sy = 1;
  let cell = GRID.minCellPx, labelL = GRID.labelLeft.large, labelB = GRID.labelBottom.large;
  let boardX = labelL, boardW = COLS * cell, boardH = ROWS * cell, frameW = labelL + boardW, frameH = boardH + labelB;
  let RM = false;                        // reduced motion, sampled once per frame
  let baseAlpha = 1;                     // multiplier used by attract mode
  let tc = 0, tr = 0;                    // scratch: tweened cell position returned by the *Pos helpers
  let headCx = 0, headCy = 0, hasHead = false;
  let frameNo = 0, lastFrameAt = 0, tickMs = 150;
  let lineRowF = 0, lineInit = false, lineState = null;     // smoothed (presentation-only) ceiling row
  let chartMonth = -1, chartState = null, chartLedgerLen = -1, trans = null, prevScreen = '';
  let hatchPat = null, stripePat = null, patDpr = 0;
  let pressureGrad = null, pressureKey = -1;
  let animState = null;
  const itemAnim = new Map();
  let bossIntroT0 = 0, bossIntroRef = null;

  /* ---------------- tokens ---------------- */
  const T = {};
  const F = {};
  let tokensReady = false;
  let noGlow = false;

  // '#rgb' | '#rrggbb' | '#rrggbbaa' | 'rgb(a)(...)' → [r, g, b, a]
  function parseColor(str) {
    const out = [128, 128, 128, 1];
    if (!str) return out;
    const s = String(str).trim();
    if (s.charAt(0) === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = h.split('').map(ch => ch + ch).join('');
      if (h.length >= 6) {
        out[0] = parseInt(h.slice(0, 2), 16); out[1] = parseInt(h.slice(2, 4), 16); out[2] = parseInt(h.slice(4, 6), 16);
        if (h.length === 8) out[3] = parseInt(h.slice(6, 8), 16) / 255;
      }
      return out;
    }
    const m = s.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?/i);
    if (m) { out[0] = +m[1]; out[1] = +m[2]; out[2] = +m[3]; if (m[4] != null) out[3] = m[5] ? +m[4] / 100 : +m[4]; }
    return out;
  }
  function rgbaStr(rgb, a) { return 'rgba(' + Math.round(rgb[0]) + ',' + Math.round(rgb[1]) + ',' + Math.round(rgb[2]) + ',' + a + ')'; }

  function ensureTokens() {
    if (tokensReady && T._v === CS.util.themeVersion) return;   // re-read after a palette change (colorblind mode)
    const v = U.cssVar;
    T.bg0 = v('--bg-0'); T.bg1 = v('--bg-1'); T.bg3 = v('--bg-3');
    T.hair = v('--hair'); T.grid = v('--grid'); T.gridMajor = v('--grid-major');
    T.text1 = v('--text-1'); T.text2 = v('--text-2'); T.text3 = v('--text-3');
    T.ok = v('--ok'); T.warn = v('--warn'); T.danger = v('--danger'); T.ceiling = v('--ceiling');
    T.sonnet = v('--sonnet'); T.opus = v('--opus');
    T.hatch = v('--hatch'); T.stripe = v('--waste-stripe');
    T.mono = v('--font-mono'); T.display = v('--font-display'); T.ui = v('--font-ui');
    T.rSeg = parseFloat(v('--r-seg')) || 2;
    T.rItem = parseFloat(v('--r-chip')) || 4;
    T.dangerRGB = parseColor(T.danger);
    T.svc = {};
    for (const id of CONFIG.serviceOrder) {
      const s = U.svc(id);
      const rgb = parseColor(s.color);
      T.svc[id] = { color: s.color, glyph: s.glyph, rgb, luma: 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] };
    }
    try { noGlow = !!(window.matchMedia && window.matchMedia('(prefers-contrast: more)').matches); } catch (e) { noGlow = false; }
    tokensReady = true;
    T._v = CS.util.themeVersion;
  }
  function svcEntry(id) { return T.svc[id] || T.svc[CONFIG.snake.startService]; }
  function desat(ent, d) {   // d: 0 = full colour, 1 = grey
    const r = ent.rgb, l = ent.luma;
    return 'rgb(' + Math.round(r[0] + (l - r[0]) * d) + ',' + Math.round(r[1] + (l - r[1]) * d) + ',' + Math.round(r[2] + (l - r[2]) * d) + ')';
  }

  function computeFonts() {
    F.seg = Math.max(12, Math.round(cell * 0.46)) + 'px ' + T.mono;
    F.item = Math.max(12, Math.round(cell * 0.5)) + 'px ' + T.mono;
    F.label = '12px ' + T.mono;
    F.labelBold = '700 12px ' + T.mono;
  }

  /* ---------------- small drawing helpers ---------------- */
  function rr(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  // 45° stripe tile (hatch / waste stripe), rendered at device resolution and mapped back to CSS px.
  function makeDiagPattern(size, color, lineW) {
    const hi = typeof DOMMatrix === 'function' && typeof CanvasPattern !== 'undefined' && CanvasPattern.prototype.setTransform;
    const px = hi ? Math.max(1, Math.round(size * dpr)) : size;
    const c = document.createElement('canvas');
    c.width = c.height = px;
    const g = c.getContext('2d');
    g.scale(px / size, px / size);
    g.strokeStyle = color; g.lineWidth = lineW;
    g.beginPath();
    g.moveTo(-size / 2, size / 2); g.lineTo(size / 2, -size / 2);
    g.moveTo(0, size); g.lineTo(size, 0);
    g.moveTo(size / 2, size * 1.5); g.lineTo(size * 1.5, size / 2);
    g.stroke();
    const pat = gctx.createPattern(c, 'repeat');
    if (hi && pat) { try { pat.setTransform(new DOMMatrix([size / px, 0, 0, size / px, 0, 0])); } catch (e) { /* tile stays device-sized */ } }
    return pat;
  }
  function hatchPattern() { if (!hatchPat) hatchPat = makeDiagPattern(8, T.hatch, 1.5); return hatchPat; }
  function stripePattern() { if (!stripePat) stripePat = makeDiagPattern(6, T.stripe, 2); return stripePat; }

  /* ---------------- geometry ---------------- */
  function cellToPx(col, row) {
    return { x: labelL + Math.round(col * cell), y: Math.round(row * cell), size: cell };
  }

  function sizeCanvas(cv, ctx, pxW, pxH) {
    if (cv.width !== pxW || cv.height !== pxH) { cv.width = pxW; cv.height = pxH; }
    cv.style.width = frameW + 'px';
    cv.style.height = frameH + 'px';
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
  }

  function resize() {
    if (!frameEl || !chartCv || !gameCv) return;
    const stage = stageEl || frameEl.parentElement;
    const sw = stage ? stage.clientWidth : 0, sh = stage ? stage.clientHeight : 0;
    if (!sw || !sh) return;
    ensureTokens();
    const big = window.innerHeight >= GRID.smallViewportMaxH + 1;
    labelL = big ? GRID.labelLeft.large : GRID.labelLeft.small;
    labelB = big ? GRID.labelBottom.large : GRID.labelBottom.small;
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const minCell = touch || innerWidth < 760 || innerHeight < 500 ? 9 : GRID.minCellPx;   // phones: never overflow
    COLS = CS.grid.cols; ROWS = CS.grid.rows;
    cell = Math.max(minCell, Math.floor(Math.min((sw - labelL - 16) / COLS, (sh - labelB - 16) / ROWS)));
    boardX = labelL; boardW = COLS * cell; boardH = ROWS * cell;
    frameW = labelL + boardW; frameH = boardH + labelB;
    frameEl.style.left = Math.round((sw - frameW) / 2) + 'px';
    frameEl.style.top = Math.round((sh - frameH) / 2) + 'px';
    frameEl.style.width = frameW + 'px';
    frameEl.style.height = frameH + 'px';

    const newDpr = Math.min(window.devicePixelRatio || 1, GRID.maxDpr);
    if (newDpr !== dpr || newDpr !== patDpr) { hatchPat = null; stripePat = null; }
    dpr = newDpr; patDpr = newDpr;
    const pxW = Math.max(1, Math.round(frameW * dpr)), pxH = Math.max(1, Math.round(frameH * dpr));
    sx = pxW / frameW; sy = pxH / frameH;
    sizeCanvas(chartCv, cctx, pxW, pxH);
    sizeCanvas(gameCv, gctx, pxW, pxH);
    computeFonts();
    pressureGrad = null; pressureKey = -1;
    att.key = -1;
    laidOut = true;
    drawChart(CS.state ? CS.state.current : null);
  }

  function scheduleResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; resize(); });
  }

  function init(chartCanvas, gameCanvas, frame) {
    chartCv = chartCanvas; gameCv = gameCanvas; frameEl = frame;
    stageEl = frame ? frame.parentElement : null;
    cctx = chartCv.getContext('2d');
    gctx = gameCv.getContext('2d');
    laidOut = false; hatchPat = null; stripePat = null; chartMonth = -1; trans = null;
    if (!bound) {
      bound = true;
      window.addEventListener('resize', scheduleResize);
      if (typeof ResizeObserver === 'function' && stageEl) new ResizeObserver(scheduleResize).observe(stageEl);
    }
    resize();
  }

  /* ---------------- chart layer ---------------- */
  function usdLabel(v, dollar) { return v === 0 ? (dollar ? '$0' : '0') : (dollar ? '$' : '') + (v / 1000) + 'k'; }

  function drawChart(state) {
    if (!cctx || !laidOut) return;
    ensureTokens();
    const ctx = cctx;
    const idx = state && state.month ? state.month.index : 0;
    const now = performance.now();
    if (idx !== chartMonth) {
      trans = (chartMonth >= 0 && idx > chartMonth && !U.reducedMotion()) ? { from: chartMonth, t0: now } : null;
      chartMonth = idx;
    }
    let e = 1;
    if (trans) {
      const p = (now - trans.t0) / SCROLL_MS;
      if (p >= 1) trans = null; else e = easeInOut(p < 0 ? 0 : p);
    }
    const ledger = state && state.stats && state.stats.ledger ? state.stats.ledger : null;
    chartState = state; chartLedgerLen = ledger ? ledger.length : 0;

    const bx = boardX, bandW = boardW / 12;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.clearRect(0, 0, frameW, frameH);
    ctx.fillStyle = T.bg1;
    ctx.fillRect(bx, 0, boardW, boardH);

    const shown = trans ? trans.from + (idx - trans.from) * e : idx;   // fractional month position of the highlight

    ctx.save();
    ctx.beginPath(); ctx.rect(bx, 0, boardW, boardH); ctx.clip();

    // current month column tint
    ctx.fillStyle = T.grid;
    ctx.fillRect(bx + shown * bandW, 0, bandW, boardH);

    // minor grid: horizontal lines are static, vertical lines glide three cells left during the month scroll
    ctx.lineWidth = 1;
    ctx.strokeStyle = T.grid;
    ctx.beginPath();
    for (let k = 0; k <= ROWS; k++) {
      const y = Math.min(k * cell, boardH - 1) + 0.5;
      ctx.moveTo(bx, y); ctx.lineTo(bx + boardW, y);
    }
    const shiftMinor = trans ? 3 * cell * e : 0;
    for (let k = 0; k <= COLS + 3; k++) {
      const x = bx + k * cell - shiftMinor;
      if (x < bx - 0.5 || x > bx + boardW + 0.5) continue;
      const xr = Math.min(Math.round(x), bx + boardW - 1) + 0.5;
      ctx.moveTo(xr, 0); ctx.lineTo(xr, boardH);
    }
    ctx.stroke();

    // month column boundaries (12 equal bands), gliding one band left during the scroll
    ctx.strokeStyle = T.gridMajor;
    ctx.beginPath();
    const shiftMajor = trans ? bandW * e : 0;
    for (let i = 0; i <= 13; i++) {
      const x = bx + i * bandW - shiftMajor;
      if (x <= bx + 1 || x >= bx + boardW - 1) continue;
      const xr = Math.round(x) + 0.5;
      ctx.moveTo(xr, 0); ctx.lineTo(xr, boardH);
    }
    ctx.stroke();

    // faint cost line through the closed Months (ledger netUSD against the $0..$100k axis)
    if (CONFIG.features.ledgerLine && ledger && ledger.length) {
      ctx.strokeStyle = T.text3; ctx.fillStyle = T.text3;
      ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      let px0 = 0, py0 = 0;
      const dots = [];
      for (let i = 0; i < ledger.length; i++) {
        const L = ledger[i];
        const m = L && L.monthIndex != null ? L.monthIndex : i;
        let x = bx + (m + 0.5) * bandW;
        const y = boardH * (1 - U.clamp((L && L.netUSD) || 0, 0, AXIS_MAX_USD) / AXIS_MAX_USD);
        let yy = y;
        if (i === ledger.length - 1 && trans && m === trans.from && i > 0) {   // newest segment draws in with the scroll
          x = px0 + (x - px0) * e; yy = py0 + (y - py0) * e;
        }
        if (i === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        dots.push(x, yy);
        px0 = bx + (m + 0.5) * bandW; py0 = y;
      }
      ctx.stroke();
      for (let i = 0; i < dots.length; i += 2) { ctx.beginPath(); ctx.arc(dots[i], dots[i + 1], 3, 0, TAU); ctx.fill(); }
    }
    ctx.restore();

    // board outline
    ctx.strokeStyle = T.gridMajor; ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, 0.5, boardW - 1, boardH - 1);

    // y-axis dollar labels ($0 bottom → $100k top)
    ctx.font = F.label; ctx.fillStyle = T.text3; ctx.textAlign = 'right';
    const fit = labelL - 6;
    let dollar = true;
    if (ctx.measureText(usdLabel(AXIS_MAX_USD, true)).width > fit) dollar = false;   // narrow margin: drop the "$"
    for (let k = 0; k <= 4; k++) {
      const v = AXIS_MAX_USD * k / 4;
      const y = boardH * (1 - k / 4);
      ctx.textBaseline = k === 0 ? 'bottom' : (k === 4 ? 'top' : 'middle');
      ctx.fillText(usdLabel(v, dollar), bx - 6, k === 0 ? y - 1 : (k === 4 ? y + 1 : y));
    }

    // month labels JAN…DEC; the current month sits in a pill that slides with the scroll
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const ly = boardH + labelB / 2 + 1;
    const pillH = Math.min(18, labelB - 4);
    const pillW = ctx.measureText('MMM').width + 14;
    ctx.fillStyle = T.bg3;
    rr(ctx, bx + (shown + 0.5) * bandW - pillW / 2, boardH + (labelB - pillH) / 2, pillW, pillH, T.rItem);
    ctx.fill();
    ctx.font = F.label; ctx.fillStyle = T.text3;
    for (let i = 0; i < 12; i++) ctx.fillText(MONTHS[i].name, bx + (i + 0.5) * bandW, ly);
    ctx.font = F.labelBold; ctx.fillStyle = T.text1;
    if (trans) {
      ctx.globalAlpha = 1 - e; ctx.fillText(MONTHS[trans.from].name, bx + (trans.from + 0.5) * bandW, ly);
      ctx.globalAlpha = e; ctx.fillText(MONTHS[Math.min(11, idx)].name, bx + (idx + 0.5) * bandW, ly);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillText(MONTHS[Math.max(0, Math.min(11, idx))].name, bx + (idx + 0.5) * bandW, ly);
    }
  }

  // Keeps #chart in step with the state: month scroll frames, new Month, new ledger line, new run, entering START.
  function syncChart(state) {
    const led = state.stats && state.stats.ledger ? state.stats.ledger.length : 0;
    const idx = state.month ? state.month.index : 0;
    if (state !== chartState || led !== chartLedgerLen || idx !== chartMonth || trans || (state.screen === 'START' && prevScreen !== 'START')) {
      drawChart(state);
    }
    prevScreen = state.screen;
  }

  /* ---------------- tween helpers ---------------- */
  function segPos(sn, i, e) {
    const s = sn.segments[i], p = sn.prev ? sn.prev[i] : null;
    if (p && Math.abs(p.col - s.col) <= 2 && Math.abs(p.row - s.row) <= 2) {
      tc = p.col + (s.col - p.col) * e; tr = p.row + (s.row - p.row) * e;
    } else { tc = s.col; tr = s.row; }
  }

  function itemTweenK(a, now) { return U.clamp((now - a.t0) / tickMs, 0, 1); }
  // Items tween over one tick from where they were drawn; a move is detected by a changed col/row, so a mover that
  // only steps every N ticks never re-tweens on the ticks in between.
  function itemPos(item, now) {
    let a = itemAnim.get(item.id);
    if (!a) {
      a = { col: item.col, row: item.row, fc: item.prevCol != null ? item.prevCol : item.col, fr: item.prevRow != null ? item.prevRow : item.row, t0: now, seen: frameNo };
      itemAnim.set(item.id, a);
    } else if (a.col !== item.col || a.row !== item.row) {
      const k0 = itemTweenK(a, now);
      a.fc += (a.col - a.fc) * k0; a.fr += (a.row - a.fr) * k0;
      a.col = item.col; a.row = item.row; a.t0 = now;
    }
    a.seen = frameNo;
    const k = itemTweenK(a, now);
    tc = a.fc + (a.col - a.fc) * k; tr = a.fr + (a.row - a.fr) * k;
  }

  /* ---------------- over-budget zone, pressure band, ceiling line ---------------- */
  function updateCeilingVis(state, dtMs) {
    const target = state.ceiling.row;
    if (!lineInit || lineState !== state || RM || Math.abs(target - lineRowF) < 0.02) { lineRowF = target; lineInit = true; lineState = state; return; }
    lineRowF += (target - lineRowF) * (1 - Math.exp(-dtMs / 70));
  }
  function ceilingY() { return Math.round((lineRowF + 1) * cell); }

  function drawOverBudget() {
    const ctx = gctx, y = ceilingY();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = T.bg0;
    ctx.fillRect(boardX - EDGE, -EDGE, boardW + EDGE * 2, y + EDGE);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(boardX, 0);                    // anchors the hatch to the board origin
    ctx.fillStyle = hatchPattern();
    ctx.fillRect(-EDGE, -EDGE, boardW + EDGE * 2, y + EDGE);
    ctx.restore();
  }

  function drawPressure(state, now) {
    const c = state.ceiling;
    if (!(c.target > c.current + 0.01)) return;
    const ctx = gctx, y = ceilingY();
    if (!pressureGrad || pressureKey !== y) {
      pressureGrad = ctx.createLinearGradient(0, y, 0, y + cell);
      pressureGrad.addColorStop(0, rgbaStr(T.dangerRGB, 0.5));
      pressureGrad.addColorStop(1, rgbaStr(T.dangerRGB, 0));
      pressureKey = y;
    }
    ctx.globalAlpha = RM ? 0.8 : 0.7 + 0.3 * Math.sin(now / 1000 * TAU * 1.5);
    ctx.fillStyle = pressureGrad;
    ctx.fillRect(boardX - EDGE, y, boardW + EDGE * 2, cell);
    ctx.globalAlpha = 1;
  }

  function drawCeilingLine(state, now) {
    const ctx = gctx, y = ceilingY();
    ctx.save();
    ctx.strokeStyle = T.ceiling; ctx.lineWidth = 2;
    ctx.setLineDash(DASH_CEIL);
    ctx.lineDashOffset = state.forecast.value > CONFIG.forecast.warnAt ? -((now / 1000 * 30) % 16) : 0;   // dashes march above 75%
    if (!noGlow) {                               // perf: fake glow with two soft strokes (no shadowBlur)
      ctx.setLineDash(DASH_NONE);
      ctx.globalAlpha = 0.12; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(boardX, y); ctx.lineTo(boardX + boardW, y); ctx.stroke();
      ctx.globalAlpha = 0.22; ctx.lineWidth = 5; ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.setLineDash(DASH_CEIL);
    }
    ctx.beginPath(); ctx.moveTo(boardX - EDGE, y); ctx.lineTo(boardX + boardW + EDGE, y); ctx.stroke();
    ctx.restore();
  }

  /* ---------------- items ---------------- */
  function blinkOn(now) {
    const hz = RM ? 2 : 4;                       // under reduced motion stay below 3 Hz (SPEC 8)
    return Math.floor(now / (500 / hz)) % 2 === 0;
  }

  function ring(cx, cy, r, color, width, alpha) {
    const ctx = gctx;
    ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawItem(item, now) {
    const def = CONFIG.items[item.kind];
    if (!def) return;
    const ctx = gctx;
    itemPos(item, now);
    const px = boardX + Math.round(tc * cell), py = Math.round(tr * cell);
    const cx = px + cell / 2, cy = py + cell / 2;

    if (item.state === 'warning') {              // GPU pre-spawn: ring only, no body
      if (RM) { ring(cx, cy, cell * 0.55, T.danger, 2, 0.5 + 0.4 * (0.5 + 0.5 * Math.sin(now / 1000 * TAU))); return; }
      for (let k = 0; k < 2; k++) {
        const ph = ((now + k * 350) % 700) / 700;
        ring(cx, cy, cell * (0.2 + 0.5 * ph), T.danger, 2, 0.9 * (1 - ph));
      }
      ring(cx, cy, cell * 0.14, T.danger, 2, 0.9);
      return;
    }

    let vis = 1;
    if (item.state === 'blinking') vis = blinkOn(now) ? 1 : 0.25;

    if (item.kind === 'data_charge') {           // tiny red dot
      ctx.globalAlpha = 0.9 * vis; ctx.fillStyle = T.danger;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, cell * 0.14), 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }

    const green = def.kind === 'green' || def.decoy;
    const inset = 3;
    const half = (cell - inset * 2) / 2;
    ctx.save();
    ctx.translate(cx, cy);
    if (green && !RM) { const s = 1 + 0.04 * Math.sin(now / 1200 * TAU); ctx.scale(s, s); }   // breathing 0.96–1.04 over 1.2 s
    if (green) {
      const ent = svcEntry(item.service);
      ctx.globalAlpha = vis;
      rr(ctx, -half, -half, half * 2, half * 2, T.rItem);
      ctx.fillStyle = T.bg3; ctx.fill();
      rr(ctx, -half + 1, -half + 1, half * 2 - 2, half * 2 - 2, Math.max(0, T.rItem - 1));
      if (def.decoy) ctx.setLineDash([3, 2]);
      ctx.strokeStyle = def.decoy ? T.warn : ent.color; ctx.lineWidth = 2; ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = def.decoy ? T.warn : ent.color;
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(now / 1000 * TAU);                        // 1 s opacity pulse
      ctx.globalAlpha = 0.85 * (RM ? 0.9 : 0.72 + 0.28 * pulse) * vis;
      rr(ctx, -half, -half, half * 2, half * 2, T.rItem);
      ctx.fillStyle = T.danger; ctx.fill();
      ctx.globalAlpha = vis;
      ctx.fillStyle = T.bg0;
    }
    ctx.font = F.item; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(def.glyph, 0, 1);
    if (item.convertedBy === 'opus') {           // thin gold outline for Architect conversions
      ctx.globalAlpha = vis;
      rr(ctx, -half - 1.5, -half - 1.5, half * 2 + 3, half * 2 + 3, T.rItem + 1);
      ctx.strokeStyle = T.opus; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }



  /* ---------------- Nat Gateway Beast ---------------- */
  function drawBoss(state, alpha, now) {
    const b = state.boss;
    if (!b || b.id !== 'nat_beast' || b.defeated) return;
    const def = CONFIG.bosses.nat_beast, ctx = gctx;
    const t = U.clamp(((b.ticksSinceMove || 0) + alpha) / def.moveEveryTicks, 0, 1);
    const pc = b.prevCol != null ? b.prevCol : b.col, pr = b.prevRow != null ? b.prevRow : b.row;
    const col = pc + (b.col - pc) * t, row = pr + (b.row - pr) * t;
    const x = boardX + Math.round(col * cell), y = Math.round(row * cell), size = def.size * cell;

    let fade = 1;                                // fades in during the intro
    if (b.phase === 'intro') {
      const bn = state.banner;
      if (bn && bn.kind === 'boss' && bn.totalMs > 0) fade = U.clamp(1 - bn.remainingMs / bn.totalMs, 0, 1);
      else {
        if (bossIntroRef !== b) { bossIntroRef = b; bossIntroT0 = now; }
        fade = U.clamp((now - bossIntroT0) / 500, 0, 1);
      }
    }
    const amp = b.pulse != null ? b.pulse : 1;
    const ph = Math.sin((now % def.pulseMs) / def.pulseMs * TAU);
    const grow = RM ? 0 : 0.05 * amp * ph;
    const inset = 3 - grow * size / 2;
    const bx = x + inset, by = y + inset, bs = size - inset * 2;

    ctx.globalAlpha = fade * (0.8 + 0.12 * amp * ph);
    rr(ctx, bx, by, bs, bs, T.rItem);
    ctx.fillStyle = T.danger; ctx.fill();
    ctx.globalAlpha = fade * 0.28;               // darker core so it reads as a mass
    const core = cell * 0.5;
    rr(ctx, bx + core, by + core, bs - core * 2, bs - core * 2, T.rItem);
    ctx.fillStyle = T.bg0; ctx.fill();
    ctx.globalAlpha = fade * 0.5;
    rr(ctx, bx + 0.5, by + 0.5, bs - 1, bs - 1, T.rItem);
    ctx.strokeStyle = T.text1; ctx.lineWidth = 1; ctx.stroke();

    // direction arrow in the centre
    const dx = b.dir ? b.dir.dx : 1, dy = b.dir ? b.dir.dy : 0;
    const ang = Math.atan2(dy || 0, dx || (dy ? 0 : 1));
    const ac = bx + bs / 2, ar = by + bs / 2, as = cell * 0.42;
    ctx.save();
    ctx.translate(ac, ar); ctx.rotate(ang);
    ctx.globalAlpha = fade * 0.9;
    ctx.beginPath(); ctx.moveTo(as, 0); ctx.lineTo(-as * 0.6, as * 0.7); ctx.lineTo(-as * 0.25, 0); ctx.lineTo(-as * 0.6, -as * 0.7); ctx.closePath();
    ctx.fillStyle = T.bg0; ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* ---------------- snake ---------------- */
  function drawSegment(x, y, serviceId, waste, isHead, d, glowColor) {
    const ctx = gctx, ent = svcEntry(serviceId);
    const inset = isHead ? 1 : 2, size = cell - inset * 2;
    if (glowColor && !noGlow) {                  // perf: halo instead of shadowBlur
      rr(ctx, x - 3, y - 3, cell + 6, cell + 6, T.rSeg + 4);
      ctx.globalAlpha = baseAlpha * 0.28; ctx.fillStyle = glowColor; ctx.fill();
    }
    rr(ctx, x + inset, y + inset, size, size, T.rSeg);
    ctx.fillStyle = d > 0 ? desat(ent, d) : ent.color;
    ctx.globalAlpha = baseAlpha * (waste ? 0.55 : 1);
    ctx.fill();
    if (isHead) { ctx.globalAlpha = baseAlpha * 0.22; ctx.fillStyle = T.text1; ctx.fill(); }   // brighter head
    if (waste) {                                 // 2 px hazard stripes every 6 px
      ctx.save();
      ctx.translate(x + inset, y + inset);
      rr(ctx, 0, 0, size, size, T.rSeg);
      ctx.globalAlpha = baseAlpha; ctx.fillStyle = stripePattern(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = baseAlpha * 0.4;           // service glyph at 40% opacity
    ctx.fillStyle = T.bg0;
    ctx.fillText(ent.glyph, x + cell / 2, y + cell / 2 + 1);
    ctx.globalAlpha = 1;
  }

  function glowFor(forecast) {
    if (forecast > CONFIG.forecast.glowRedAt) return T.danger;
    if (forecast >= CONFIG.forecast.glowAmberAt) return T.warn;
    return T.ok;
  }

  function drawNotch(cx, cy, dir) {
    const ctx = gctx, v = DIRS[dir] || DIRS.right;
    const half = (cell - 2) / 2, w = cell * 0.17;
    const tipX = cx + v[0] * (half - 2.5), tipY = cy + v[1] * (half - 2.5);
    const bX = cx + v[0] * half * 0.38, bY = cy + v[1] * half * 0.38;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(bX - v[1] * w, bY + v[0] * w);
    ctx.lineTo(bX + v[1] * w, bY - v[0] * w);
    ctx.closePath();
    ctx.globalAlpha = 0.75; ctx.fillStyle = T.bg0; ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawPadlock(cx, cy) {
    const ctx = gctx, s = Math.max(12, Math.round(cell * 0.4));
    const x = U.clamp(cx + cell * 0.62, boardX + s, boardX + boardW - s), y = U.clamp(cy - cell * 0.62, s * 1.2, boardH - s);
    const bw = s, bh = s * 0.72, r = s * 0.28;
    ctx.save();
    ctx.lineWidth = 2; ctx.strokeStyle = T.warn; ctx.fillStyle = T.warn;
    ctx.beginPath(); ctx.arc(x, y - bh / 2, r, Math.PI, 0); ctx.lineTo(x + r, y - bh / 2 + 1); ctx.moveTo(x - r, y - bh / 2); ctx.lineTo(x - r, y - bh / 2 + 1); ctx.stroke();
    rr(ctx, x - bw / 2, y - bh / 2, bw, bh, 2); ctx.fill();
    ctx.fillStyle = T.bg0;
    ctx.beginPath(); ctx.arc(x, y - 1, Math.max(1.5, s * 0.11), 0, TAU); ctx.fill();
    ctx.fillRect(x - 0.75, y - 1, 1.5, bh * 0.28);
    ctx.restore();
  }

  function drawSnake(state, alpha) {
    const sn = state.snake, segs = sn.segments, n = segs.length;
    if (!n) return;
    const ctx = gctx;
    const e = U.clamp(alpha, 0, 1);
    const death = state.death;
    let step = 0, t0 = 0;
    if (death) { step = Math.min(FXC.deathDesatPerSegMs, FXC.deathDesatMaxMs / n); t0 = death.elapsedMs - FXC.hitStopDeath; }
    ctx.font = F.seg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    baseAlpha = 1;
    for (let i = n - 1; i >= 0; i--) {           // tail → head
      const s = segs[i];
      segPos(sn, i, e);
      const x = boardX + Math.round(tc * cell), y = Math.round(tr * cell);
      const d = (death && t0 > 0) ? U.clamp((t0 - (n - 1 - i) * step) / DESAT_RAMP_MS, 0, 1) : 0;
      if (i === 0) {
        drawSegment(x, y, s.service, s.waste, true, d, d > 0.5 ? null : glowFor(state.forecast.value));
        drawNotch(x + cell / 2, y + cell / 2, sn.dir);
      } else {
        drawSegment(x, y, s.service, s.waste, false, d, null);
      }
    }
    if (sn.lock && sn.lock.active) drawPadlock(headCx, headCy);
  }

  /* ---------------- satellites and ability visuals ---------------- */
  function dot(x, y, r) { gctx.beginPath(); gctx.arc(x, y, r, 0, TAU); gctx.fill(); }

  /* ---------------- banner ---------------- */
  const wrapCache = { text: null, width: 0, font: '', lines: [] };
  function wrapLines(text, maxW) {
    const ctx = gctx;
    if (wrapCache.text === text && wrapCache.width === maxW && wrapCache.font === ctx.font) return wrapCache.lines;
    const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const t = cur ? cur + ' ' + words[i] : words[i];
      if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = words[i]; } else cur = t;
    }
    if (cur) lines.push(cur);
    wrapCache.text = text; wrapCache.width = maxW; wrapCache.font = ctx.font; wrapCache.lines = lines;
    return lines;
  }

  function drawBanner(state) {
    const b = state.banner;
    if (!b) return;
    const ctx = gctx;
    const total = b.totalMs > 0 ? b.totalMs : 1;
    const p = U.clamp(1 - b.remainingMs / total, 0, 1);
    const edge = U.clamp(200 / total, 0.12, 0.25);
    const a = Math.max(0, Math.min(1, p / edge, (1 - p) / edge));
    if (a <= 0) return;

    const cx = boardX + boardW / 2, cy = boardH / 2;
    const title = String(b.title || ''), maxW = boardW * 0.9;
    let px = 40;
    ctx.font = '700 40px ' + T.display;
    const tw = ctx.measureText(title).width;
    if (tw > maxW) px = Math.max(12, Math.floor(40 * maxW / tw));
    const titleFont = '700 ' + px + 'px ' + T.display;
    ctx.font = '16px ' + T.ui;
    const lines = wrapLines(b.line, boardW * 0.7);
    const lineH = 24, padY = 28;
    const bandH = padY * 2 + px + (lines.length ? 12 + lines.length * lineH : 0);
    const y0 = Math.round(cy - bandH / 2);

    ctx.save();
    ctx.globalAlpha = 0.78 * a; ctx.fillStyle = T.bg0;
    ctx.fillRect(boardX, y0, boardW, bandH);
    ctx.globalAlpha = a * (b.kind === 'boss' ? 0.7 : 1);
    ctx.fillStyle = b.kind === 'boss' ? T.danger : T.hair;
    ctx.fillRect(boardX, y0, boardW, 1);
    ctx.fillRect(boardX, y0 + bandH - 1, boardW, 1);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = (-0.02 * px) + 'px';
    ctx.font = titleFont; ctx.fillStyle = b.kind === 'boss' ? T.danger : T.text1;
    ctx.fillText(title, cx, y0 + padY + px / 2);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.font = '16px ' + T.ui; ctx.fillStyle = T.text2;
    for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], cx, y0 + padY + px + 12 + lineH * i + lineH / 2);
    ctx.restore();
  }

  /* ---------------- attract mode (START) ---------------- */
  const N = ATTRACT.points;
  const att = { start: 0, cycle: -1, jit: new Float32Array(N), px: new Float32Array(N), py: new Float32Array(N), cum: new Float32Array(N), total: 0, key: -1 };
  let ax = 0, ay = 0;
  const ATTRACT_SVC = ['ec2', 'ec2', 'rds', 'eks', 's3', 'lambda', 'rds'];

  function attractBuild() {
    for (let k = 0; k < N; k++) {
      const u = k / (N - 1);
      const base = 0.84 - 0.62 * Math.pow(u, 1.12);
      const y = U.clamp(base + att.jit[k] * 0.1 + ((k % 6 === 5) ? 0.025 : 0), 0.06, 0.94);
      att.px[k] = boardX + boardW * (0.03 + 0.94 * u);
      att.py[k] = boardH * y;
      att.cum[k] = k === 0 ? 0 : att.cum[k - 1] + Math.hypot(att.px[k] - att.px[k - 1], att.py[k] - att.py[k - 1]);
    }
    att.total = att.cum[N - 1];
    att.key = boardW * 10000 + boardH;
  }
  function attractPos(s) {                       // point at arc length s → ax, ay
    if (s <= 0) { ax = att.px[0]; ay = att.py[0]; return; }
    if (s >= att.total) { ax = att.px[N - 1]; ay = att.py[N - 1]; return; }
    let k = 1;
    while (k < N - 1 && att.cum[k] < s) k++;
    const seg = att.cum[k] - att.cum[k - 1], t = seg > 0 ? (s - att.cum[k - 1]) / seg : 0;
    ax = att.px[k - 1] + (att.px[k] - att.px[k - 1]) * t;
    ay = att.py[k - 1] + (att.py[k] - att.py[k - 1]) * t;
  }

  function drawAttract(now) {
    if (!CONFIG.features.attractMode) return;
    const ctx = gctx, period = ATTRACT.traceMs + ATTRACT.fadeMs;
    if (!att.start) att.start = now;
    const el = Math.max(0, now - att.start);
    const cyc = RM ? 0 : Math.floor(el / period);
    if (cyc !== att.cycle) { att.cycle = cyc; for (let k = 0; k < N; k++) att.jit[k] = Math.random() - 0.5; att.key = -1; }
    if (att.key !== boardW * 10000 + boardH) attractBuild();
    let s, a;
    if (RM) { s = att.total; a = ATTRACT.alpha; }                      // static line
    else {
      const ph = el - cyc * period;
      if (ph < ATTRACT.traceMs) { s = att.total * ph / ATTRACT.traceMs; a = ATTRACT.alpha * Math.min(1, ph / ATTRACT.fadeInMs); }
      else { s = att.total; a = ATTRACT.alpha * (1 - (ph - ATTRACT.traceMs) / ATTRACT.fadeMs); }
    }
    if (a <= 0.002) return;

    ctx.save();
    ctx.beginPath(); ctx.rect(boardX, 0, boardW, boardH); ctx.clip();
    ctx.globalAlpha = a; ctx.strokeStyle = T.text2; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(att.px[0], att.py[0]);
    for (let k = 1; k < N && att.cum[k] <= s; k++) ctx.lineTo(att.px[k], att.py[k]);
    attractPos(s); ctx.lineTo(ax, ay);
    ctx.stroke();

    ctx.font = F.seg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    baseAlpha = a;
    const gap = cell * 0.95;
    for (let j = ATTRACT.segments - 1; j >= 0; j--) {   // tail → head
      attractPos(Math.max(0, s - j * gap));
      drawSegment(Math.round(ax - cell / 2), Math.round(ay - cell / 2), ATTRACT_SVC[j % ATTRACT_SVC.length], j % 7 === 4, j === 0, 0, null);
    }
    baseAlpha = 1;
    ctx.restore();
  }

  /* ---------------- frame ---------------- */
  function drawBoard(state, alpha, now, dtMs) {
    const ctx = gctx, fx = CS.effects;
    const sn = state.snake;
    updateCeilingVis(state, dtMs);
    tickMs = CS.rules && state.month ? CS.rules.tickMsOf(state) : MONTHS[0].tickMs;

    // head's tweened centre (satellites, padlock, beacon orbit around it)
    hasHead = !!(sn && sn.segments.length);
    if (hasHead) {
      segPos(sn, 0, U.clamp(alpha, 0, 1));
      headCx = boardX + Math.round(tc * cell) + cell / 2;
      headCy = Math.round(tr * cell) + cell / 2;
    }

    const shake = fx && fx.getShakeOffset ? fx.getShakeOffset() : null;
    ctx.save();
    ctx.beginPath(); ctx.rect(boardX, 0, boardW, boardH); ctx.clip();
    if (shake && (shake.x || shake.y)) ctx.translate(shake.x, shake.y);

    drawOverBudget();
    drawPressure(state, now);

    const items = state.items || [];
    ctx.font = F.item; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < items.length; i++) if (items[i].kind !== 'data_charge') drawItem(items[i], now);
    drawBoss(state, alpha, now);
    for (let i = 0; i < items.length; i++) if (items[i].kind === 'data_charge') drawItem(items[i], now);
    if (itemAnim.size > items.length + 16) { for (const [id, a] of itemAnim) if (a.seen !== frameNo) itemAnim.delete(id); }

    drawSnake(state, alpha);
    if (fx && fx.draw) fx.draw(ctx, true);
    drawCeilingLine(state, now);
    ctx.restore();

    if (fx && fx.drawFlashes) fx.drawFlashes(ctx);
    drawBanner(state);
  }

  function drawFrame(state, alpha) {
    if (!gctx || !state) return;
    if (!laidOut) { resize(); if (!laidOut) return; }
    if (Math.min(window.devicePixelRatio || 1, GRID.maxDpr) !== dpr) resize();
    ensureTokens();
    const now = performance.now();
    const dt = lastFrameAt ? Math.min(100, now - lastFrameAt) : 16;
    lastFrameAt = now;
    frameNo++;
    RM = U.reducedMotion();
    if (state !== animState) { animState = state; itemAnim.clear(); bossIntroRef = null; }

    syncChart(state);

    gctx.setTransform(1, 0, 0, 1, 0, 0);
    gctx.clearRect(0, 0, gameCv.width, gameCv.height);
    gctx.setTransform(sx, 0, 0, sy, 0, 0);

    const scr = state.screen;
    if (scr === 'START') {
      drawAttract(now);
    } else if (scr === 'PLAY' || scr === 'PAUSE' || scr === 'INVOICE' || scr === 'GAMEOVER' || scr === 'VICTORY') {
      att.start = 0;                              // attract restarts from the top next time
      drawBoard(state, alpha == null ? 1 : alpha, now, dt);
    } else {
      att.start = 0;                              // BOOT / CRASH: nothing
    }
  }

  CS.renderBoard = { init, resize, drawChart, drawFrame, cellToPx };
})();
