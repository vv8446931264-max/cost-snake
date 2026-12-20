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
  let tc = 0, tr = 0;                    // scratch: tweened cell position returned by the *Pos helpers
  let headCx = 0, headCy = 0, hasHead = false;
  let frameNo = 0, lastFrameAt = 0, tickMs = 150;
  let lineRowF = 0, lineInit = false, lineState = null;     // smoothed (presentation-only) ceiling row
  let chartTheme = -1, chartMonth = -1, chartState = null, chartLedgerLen = -1, trans = null, prevScreen = '';
  let hatchPat = null, patDpr = 0;
  let pressureGrad = null, pressureKey = -1;
  let animState = null;
  const itemAnim = new Map();
  let bossIntroT0 = 0, bossIntroRef = null, curA = null, lockT = 0, restK = 0;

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
    T.head = v('--head') || '#ffc478';
    T.svc = {};
    CONFIG.serviceOrder.forEach((id, idx) => {
      const s = U.svc(id);
      const rgb = parseColor(s.color);
      T.svc[id] = { idx, color: s.color, glyph: s.glyph, rgb, luma: 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] };
    });
    try { noGlow = !!(window.matchMedia && window.matchMedia('(prefers-contrast: more)').matches); } catch (e) { noGlow = false; }
    tokensReady = true;
    T._v = CS.util.themeVersion;
  }
  function svcEntry(id) { return T.svc[id] || T.svc[CONFIG.snake.startService]; }

  function computeFonts() {
    F.seg = Math.max(12, Math.round(cell * 0.46)) + 'px ' + T.mono;
    F.item = Math.max(12, Math.round(cell * 0.5)) + 'px ' + T.mono;
    F.label = '12px ' + T.mono;
    F.labelBold = '700 12px ' + T.mono;
    F.bannerBody = '16px ' + T.ui; F.banner40 = '700 40px ' + T.display;
    F.bannerPx = -1; F.bannerTitle = ''; F.bannerLS = '0px';
  }
  function bannerFont(px) {                      // cached per size: no new strings while a banner is up
    if (F.bannerPx !== px) { F.bannerPx = px; F.bannerTitle = '700 ' + px + 'px ' + T.display; F.bannerLS = (-0.02 * px) + 'px'; }
    return F.bannerTitle;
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

  /* ---------------- depth: background and cached sprites (SPEC 6.3) ----------------
     One light from the top left. Every piece keeps its top face exactly on its grid cell; its side faces and its
     shadow spill down and right. Sprites are built once per (cell size, dpr, palette) and the frame only blits them. */
  const DEPTH = FXC.depth;
  const CONN_U = 1, CONN_R = 2, CONN_D = 4, CONN_L = 8;
  const DIR_IDX = { up: 0, right: 1, down: 2, left: 3 };
  const DIR_LIST = ['up', 'right', 'down', 'left'];
  const BEVEL_DARK_1 = 'rgba(0,0,0,0.5)', BEVEL_DARK_2 = 'rgba(0,0,0,0.22)';
  const BEVEL_LIT_1 = 'rgba(255,255,255,0.10)', BEVEL_LIT_2 = 'rgba(255,255,255,0.04)';
  let sprCell = 0, sprDpr = 0, sprTheme = -1;
  let segH = 2, headH = 3, itemH = 2, itemLift = 1, cornerR = 4, dotPad = 3;
  let segShadow = [], segSide = [], segTop = [], headBase = [], headBody = [], itemSpr = {};
  let bgSpr = null, gridSpr = null, dotSpr = null;
  let segCap = 0, segX = null, segY = null, segM = null;

  function ensureSprites() {
    if (sprCell === cell && sprDpr === dpr && sprTheme === T._v) return;
    sprCell = cell; sprDpr = dpr; sprTheme = T._v;
    segH = Math.max(2, Math.round(cell * DEPTH.seg));
    headH = Math.max(3, Math.round(cell * DEPTH.head));
    itemH = Math.max(2, Math.round(cell * DEPTH.item));
    itemLift = Math.max(1, Math.round(cell * DEPTH.itemFloat));
    cornerR = Math.max(T.rSeg, Math.round(cell * DEPTH.cornerR));
    dotPad = DEPTH.parallaxPx;
    segShadow = []; segSide = []; segTop = []; headBase = []; headBody = []; itemSpr = {}; itemShadows = {}; chevronSpr = null;
    bgSpr = null; gridSpr = null; dotSpr = null;
  }

  // An offscreen canvas at device resolution whose origin sits at (ox, oy) relative to the cell's top-left corner.
  function makeSprite(ox, oy, w, h) {
    const c = document.createElement('canvas');
    const pw = Math.max(1, Math.ceil(w * dpr)), ph = Math.max(1, Math.ceil(h * dpr));
    c.width = pw; c.height = ph;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr);
    return { cv: c, g, ox, oy, w: pw / dpr, h: ph / dpr };
  }
  function blit(ctx, sp, x, y) { ctx.drawImage(sp.cv, x + sp.ox, y + sp.oy, sp.w, sp.h); }

  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 1]; }
  function darken(rgb, f) { return [rgb[0] * (1 - f), rgb[1] * (1 - f), rgb[2] * (1 - f), 1]; }
  function grey(rgb) { const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]; return [l, l, l, 1]; }
  function css(rgb) { return rgbaStr(rgb, rgb[3] == null ? 1 : rgb[3]); }
  const WHITE = [255, 255, 255, 1];

  // Rounded rectangle with a radius per corner (tl, tr, br, bl).
  function rr4(g, x, y, w, h, a, b, c, d) {
    g.moveTo(x + a, y);
    g.arcTo(x + w, y, x + w, y + h, b);
    g.arcTo(x + w, y + h, x, y + h, c);
    g.arcTo(x, y + h, x, y, d);
    g.arcTo(x, y, x + w, y, a);
    g.closePath();
  }
  // A piece's footprint in its cell. Connected sides run to the cell edge (plus ext) so neighbours share one face;
  // a corner is rounded only when neither of its sides is connected, i.e. on the outside of a turn.
  function cellShape(g, mask, ins, r, ext, dx, dy) {
    const x0 = (mask & CONN_L ? -ext : ins) + dx, y0 = (mask & CONN_U ? -ext : ins) + dy;
    const x1 = (mask & CONN_R ? cell + ext : cell - ins) + dx, y1 = (mask & CONN_D ? cell + ext : cell - ins) + dy;
    rr4(g, x0, y0, x1 - x0, y1 - y0,
      mask & (CONN_U | CONN_L) ? 0 : r, mask & (CONN_U | CONN_R) ? 0 : r,
      mask & (CONN_D | CONN_R) ? 0 : r, mask & (CONN_D | CONN_L) ? 0 : r);
  }
  // Side faces: the footprint stacked 1..h px down and right.
  function drawSides(g, mask, ins, r, h, color) {
    g.fillStyle = color;
    for (let k = 1; k <= h; k++) { g.beginPath(); cellShape(g, mask, ins, r, 1, k, k); g.fill(); }
  }
  // 1 px highlight along the lit (top and left) edges of the top face; none along connected sides, so no seams.
  function drawHighlight(g, mask, ins, r, color) {
    g.save();
    g.beginPath(); cellShape(g, mask, ins, r, 1, 0, 0); g.clip();
    g.beginPath(); cellShape(g, mask, ins, r, 1, 0, 0); cellShape(g, mask, ins, r, 3, 1, 1);
    g.fillStyle = color; g.fill('evenodd');
    g.restore();
  }

  /* ---- snake body: shadow, side and top sprites per connection mask ---- */
  function shadowSprite(mask) {
    let sp = segShadow[mask];
    if (sp) return sp;
    sp = makeSprite(-2, -2, cell + segH * 2 + 4, cell + segH * 2 + 4);
    const g = sp.g;
    g.beginPath(); cellShape(g, mask, 2, cornerR, 0, segH * 2, segH * 2);
    g.fillStyle = 'rgba(0,0,0,' + DEPTH.shadowAlpha + ')'; g.fill();
    sp.g = null;
    return (segShadow[mask] = sp);
  }
  function segKey(ent, waste, gr, mask) { return ((ent.idx * 2 + (waste ? 1 : 0)) * 2 + gr) * 16 + mask; }
  function sideSprite(ent, waste, gr, mask) {
    const key = segKey(ent, waste, gr, mask);
    let sp = segSide[key];
    if (sp) return sp;
    sp = makeSprite(-2, -2, cell + segH + 4, cell + segH + 4);
    let rgb = waste ? darken(T.dangerRGB, DEPTH.wasteSideDark) : darken(ent.rgb, DEPTH.sideDark);
    if (gr) rgb = grey(rgb);
    drawSides(sp.g, mask, 2, cornerR, segH, css(rgb));
    sp.g = null;
    return (segSide[key] = sp);
  }
  function topSprite(ent, waste, gr, mask) {
    const key = segKey(ent, waste, gr, mask);
    let sp = segTop[key];
    if (sp) return sp;
    sp = makeSprite(-2, -2, cell + 4, cell + 4);
    const g = sp.g;
    let rgb = waste ? mix(ent.rgb, parseColor(T.bg1), 0.45) : ent.rgb;   // WASTE: 55% colour, as before
    if (gr) rgb = grey(rgb);
    g.beginPath(); cellShape(g, mask, 2, cornerR, 1, 0, 0);
    g.fillStyle = css(rgb); g.fill();
    if (waste) {                                 // the existing 2 px hazard stripes every 6 px, on the top face
      g.save(); g.clip();
      g.strokeStyle = gr ? css(grey(parseColor(T.stripe))) : T.stripe; g.lineWidth = 2;
      g.beginPath();
      for (let k = -cell - 6; k < cell * 2 + 6; k += 6) { g.moveTo(k, cell + 2); g.lineTo(k + cell + 4, -2); }
      g.stroke();
      g.restore();
    }
    drawHighlight(g, mask, 2, cornerR, css(mix(rgb, WHITE, 0.38)));
    g.globalAlpha = 0.4;                         // service glyph at 40% opacity
    g.fillStyle = T.bg0; g.font = F.seg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(ent.glyph, cell / 2, cell / 2 + 1);
    sp.g = null;
    return (segTop[key] = sp);
  }

  /* ---- head: glow + shadow sprite per glow colour, body sprite per direction ---- */
  function glowIdx(forecast) {                   // sprite index of glowFor()'s colour
    const c = glowFor(forecast);
    return c === T.danger ? 3 : c === T.warn ? 2 : 1;
  }
  function headBaseSprite(gi) {
    let sp = headBase[gi];
    if (sp) return sp;
    sp = makeSprite(-6, -6, cell + headH * 2 + 12, cell + headH * 2 + 12);
    const g = sp.g;
    if (gi && !noGlow) {                          // soft halo in the glowFor() colour (no shadowBlur)
      g.fillStyle = gi === 3 ? T.danger : gi === 2 ? T.warn : T.ok;
      for (let k = 0; k < 3; k++) {
        const grow = 5 - k * 2;
        g.globalAlpha = 0.11;
        g.beginPath(); rr4(g, -grow, -grow, cell + grow * 2, cell + grow * 2, cornerR + grow, cornerR + grow, cornerR + grow, cornerR + grow); g.fill();
      }
      g.globalAlpha = 1;
    }
    g.beginPath(); cellShape(g, 0, 1, cornerR, 0, headH * 2, headH * 2);
    g.fillStyle = 'rgba(0,0,0,' + DEPTH.shadowAlpha + ')'; g.fill();
    sp.g = null;
    return (headBase[gi] = sp);
  }
  function headBodySprite(di, gr) {
    const key = di * 2 + gr;
    let sp = headBody[key];
    if (sp) return sp;
    sp = makeSprite(-2, -2, cell + headH + 4, cell + headH + 4);
    const g = sp.g, base = parseColor(T.head);
    const top = gr ? grey(base) : base;
    drawSides(g, 0, 1, cornerR, headH, css(darken(top, DEPTH.sideDark)));
    g.beginPath(); cellShape(g, 0, 1, cornerR, 1, 0, 0);
    g.fillStyle = css(top); g.fill();
    drawHighlight(g, 0, 1, cornerR, css(mix(top, WHITE, 0.45)));
    // the existing direction notch
    const dir = DIR_LIST[di], v = DIRS[dir];
    const cx = cell / 2, cy = cell / 2, half = (cell - 2) / 2, w = cell * 0.17;
    const tipX = cx + v[0] * (half - 2.5), tipY = cy + v[1] * (half - 2.5);
    const bX = cx + v[0] * half * 0.38, bY = cy + v[1] * half * 0.38;
    g.beginPath(); g.moveTo(tipX, tipY); g.lineTo(bX - v[1] * w, bY + v[0] * w); g.lineTo(bX + v[1] * w, bY - v[0] * w); g.closePath();
    g.globalAlpha = 0.75; g.fillStyle = T.bg0; g.fill();
    // two eye marks either side of the notch, pupils looking the way the head travels
    const er = Math.max(1.5, cell * 0.085);
    for (let s = -1; s <= 1; s += 2) {
      const ex = cx + v[0] * half * 0.12 - v[1] * half * 0.5 * s, ey = cy + v[1] * half * 0.12 + v[0] * half * 0.5 * s;
      g.globalAlpha = 0.9; g.fillStyle = T.bg0;
      g.beginPath(); g.arc(ex, ey, er, 0, TAU); g.fill();
      g.globalAlpha = 0.85; g.fillStyle = '#fff';
      g.beginPath(); g.arc(ex + v[0] * er * 0.4 - er * 0.15, ey + v[1] * er * 0.4 - er * 0.15, Math.max(0.7, er * 0.38), 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    sp.g = null;
    return (headBody[key] = sp);
  }

  /* ---- items: shape carries the meaning, colour confirms it (SPEC 6.3 silhouettes) ----
     diamond  saving (and decoy: the same chip, its tell is a dashed --warn outline drawn per frame)
     cut      tail cutter (deleteWaste): diamond with a scissor notch, brighter rim
     block    waste: square block, striped --danger top
     star     rare (aws_credits): --opus star, highlight sweep drawn per frame
     big      gpu_cluster: 2x2 block on its own cell (the hitbox stays one cell) */
  const IFX = FXC.items;
  const DASH_DECOY = [3, 3], SWEEP_RGBA = 'rgba(255,255,255,0.5)';
  let itemShadows = {};
  function itemShapeOf(def) {
    if (def.big) return 'big';
    if (def.rare) return 'star';
    if (def.kind === 'green' || def.decoy) return def.body && def.body.deleteWaste ? 'cut' : 'diamond';
    return 'block';
  }
  // Item footprint in cell coordinates, scaled by s about the cell centre and moved by (dx, dy).
  function itemPath(g, shape, s, dx, dy) {
    const c = cell / 2, ox = c + dx, oy = c + dy;
    if (shape === 'block') {
      const h = (c - 3) * s, r = T.rItem * s;
      rr4(g, ox - h, oy - h, h * 2, h * 2, r, r, r, r);
      return;
    }
    if (shape === 'big') {                       // four small blocks with a gap between them
      const h = (c - 1) * s, gap = Math.max(1, cell * 0.06) * s, q = h - gap / 2, r = Math.max(1, T.rItem * 0.6) * s;
      rr4(g, ox - h, oy - h, q, q, r, r, r, r); rr4(g, ox + gap / 2, oy - h, q, q, r, r, r, r);
      rr4(g, ox - h, oy + gap / 2, q, q, r, r, r, r); rr4(g, ox + gap / 2, oy + gap / 2, q, q, r, r, r, r);
      return;
    }
    if (shape === 'star') {
      const R = (c - 0.5) * s, ri = R * 0.5;
      g.moveTo(ox, oy - R);
      for (let k = 1; k < 10; k++) {
        const a = -Math.PI / 2 + k * Math.PI / 5, rad = k & 1 ? ri : R;
        g.lineTo(ox + Math.cos(a) * rad, oy + Math.sin(a) * rad);
      }
      g.closePath();
      return;
    }
    const R = (c - 1.5) * s;
    g.moveTo(ox, oy - R);
    if (shape === 'cut') {                       // V notch cut into the right corner, like open scissor blades
      const t = R * 0.42;
      g.lineTo(ox + R - t, oy - t); g.lineTo(ox + R - t * 1.55, oy); g.lineTo(ox + R - t, oy + t);
    } else g.lineTo(ox + R, oy);
    g.lineTo(ox, oy + R); g.lineTo(ox - R, oy);
    g.closePath();
  }
  // Soft (hovering) and tight (settled) shadows per shape; the frame cross-fades them as the hover height drops.
  function itemShadowSprite(shape, tight) {
    const key = shape + (tight ? '1' : '0');
    let sp = itemShadows[key];
    if (sp) return sp;
    sp = makeSprite(-4, -4, cell + 8, cell + 8);
    const g = sp.g;
    g.fillStyle = '#000';
    if (tight) { g.globalAlpha = 0.32; g.beginPath(); itemPath(g, shape, 0.97, 0, 0); g.fill(); }
    else for (let k = 0; k < 3; k++) { g.globalAlpha = 0.1; g.beginPath(); itemPath(g, shape, 1.04 - k * 0.1, 0, 0); g.fill(); }
    sp.g = null;
    return (itemShadows[key] = sp);
  }
  function buildItem(def, service, conv) {
    const shape = itemShapeOf(def);
    const sp = makeSprite(-4, -4, cell + itemH + 8, cell + itemH + 8), g = sp.g;
    const okRGB = parseColor(T.ok);
    const faceRGB = shape === 'star' ? parseColor(T.opus) : shape === 'block' || shape === 'big' || def.back ? T.dangerRGB : okRGB;
    const sideRGB = shape === 'block' || shape === 'big' ? darken(T.dangerRGB, DEPTH.wasteSideDark) : darken(faceRGB, DEPTH.sideDark);
    g.fillStyle = css(sideRGB);                  // side faces: the footprint stacked 1..h px down and right
    const hh = shape === 'big' ? Math.round(itemH * 1.5) : itemH;   // the cluster stands taller
    for (let k = 1; k <= hh; k++) { g.beginPath(); itemPath(g, shape, 1, k, k); g.fill(); }
    g.beginPath(); itemPath(g, shape, 1, 0, 0);
    g.fillStyle = css(faceRGB); g.fill();
    g.save(); g.clip();
    if (shape === 'block') {                     // hazard stripes on the top face
      g.strokeStyle = css(darken(T.dangerRGB, 0.5)); g.globalAlpha = 0.55; g.lineWidth = 2;
      g.beginPath();
      for (let k = -cell; k < cell * 2; k += 6) { g.moveTo(k, cell + 2); g.lineTo(k + cell + 4, -2); }
      g.stroke(); g.globalAlpha = 1;
    } else if (shape === 'cut') {                // brighter rim
      g.beginPath(); itemPath(g, shape, 1, 0, 0);
      g.strokeStyle = css(mix(okRGB, WHITE, 0.7)); g.lineWidth = 3; g.stroke();
    }
    // 1 px highlight along the lit top-left edges
    g.beginPath(); itemPath(g, shape, 1, 0, 0); itemPath(g, shape, 1, 1, 1);
    g.fillStyle = css(mix(faceRGB, WHITE, 0.5)); g.fill('evenodd');
    g.restore();
    if (shape !== 'star' && shape !== 'big') {   // the star and the 2x2 cluster are their own glyphs
      g.font = F.item; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = T.bg0;
      g.fillText(def.glyph, cell / 2 - (shape === 'cut' ? cell * 0.07 : 0), cell / 2 + 1);
    }
    if ((shape === 'diamond' || shape === 'cut') && service && def.body && def.body.grow) {   // service it grows: corner pip
      const ent = svcEntry(service), pr = Math.max(2, cell * 0.11);
      g.beginPath(); g.arc(cell - pr - 1.5, pr + 1.5, pr, 0, TAU);
      g.fillStyle = ent.color; g.fill();
      g.strokeStyle = T.bg0; g.lineWidth = 1; g.stroke();
    }
    if (conv) {                                  // thin gold outline for Architect conversions
      g.beginPath(); rr4(g, 1.5, 1.5, cell - 3, cell - 3, T.rItem + 1, T.rItem + 1, T.rItem + 1, T.rItem + 1);
      g.strokeStyle = T.opus; g.lineWidth = 1; g.stroke();
    }
    sp.g = null;
    return sp;
  }
  function itemSprite(item, def) {
    let byKind = itemSpr[item.kind];
    if (!byKind) byKind = itemSpr[item.kind] = {};
    const sk = item.service || '-';
    let pair = byKind[sk];
    if (!pair) pair = byKind[sk] = [null, null];
    const ci = item.convertedBy === 'opus' ? 1 : 0;
    return pair[ci] || (pair[ci] = buildItem(def, item.service, ci));
  }
  // GPU pre-spawn: a warning chevron band across the incoming block.
  let chevronSpr = null;
  function chevronSprite() {
    if (chevronSpr) return chevronSpr;
    const sp = makeSprite(0, 0, cell, cell), g = sp.g;
    const bh = Math.max(6, Math.round(cell * 0.34)), y0 = Math.round((cell - bh) / 2);
    g.beginPath(); itemPath(g, 'big', 1, 0, 0); g.clip();
    g.fillStyle = T.warn; g.fillRect(0, y0, cell, bh);
    g.fillStyle = T.bg0;
    const step = Math.max(5, bh * 0.9);
    for (let x = -step; x < cell + step; x += step) {
      g.beginPath();
      g.moveTo(x, y0); g.lineTo(x + step * 0.45, y0); g.lineTo(x + step * 0.9, y0 + bh / 2);
      g.lineTo(x + step * 0.45, y0 + bh); g.lineTo(x, y0 + bh); g.lineTo(x + step * 0.45, y0 + bh / 2);
      g.closePath(); g.fill();
    }
    sp.g = null;
    return (chevronSpr = sp);
  }

  /* ---- background: radial lift, two-weight grid, parallax dots ---- */
  function bgSprite() {
    if (bgSpr) return bgSpr;
    const sp = makeSprite(0, 0, boardW, boardH), g = sp.g;
    g.fillStyle = T.bg0; g.fillRect(0, 0, boardW, boardH);
    const cx = boardW / 2, cy = boardH / 2;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(cx, cy));
    grad.addColorStop(0, T.bg1); grad.addColorStop(0.5, T.bg1); grad.addColorStop(1, T.bg0);
    g.fillStyle = grad; g.fillRect(0, 0, boardW, boardH);
    sp.g = null;
    return (bgSpr = sp);
  }
  // Wider than the board by one major period, so the month scroll can glide it left and wrap seamlessly.
  function gridSprite() {
    if (gridSpr) return gridSpr;
    const every = DEPTH.majorEvery, w = boardW + every * cell;
    const sp = makeSprite(0, 0, w, boardH), g = sp.g;
    const gc = parseColor(T.grid);
    g.lineWidth = 1;
    for (let pass = 0; pass < 2; pass++) {       // minor lines at half the --grid alpha, then majors every 4 cells at --grid
      g.strokeStyle = pass ? T.grid : rgbaStr(gc, gc[3] / 2);
      g.beginPath();
      for (let k = 0; k <= ROWS; k++) {
        if ((k % every === 0) !== !!pass) continue;
        const y = Math.min(k * cell, boardH - 1) + 0.5;
        g.moveTo(0, y); g.lineTo(w, y);
      }
      for (let k = 0; k * cell <= w; k++) {
        if ((k % every === 0) !== !!pass) continue;
        const x = k * cell + 0.5;
        g.moveTo(x, 0); g.lineTo(x, boardH);
      }
      g.stroke();
    }
    sp.g = null;
    return (gridSpr = sp);
  }
  function dotSprite() {
    if (dotSpr) return dotSpr;
    const P = dotPad;
    const sp = makeSprite(0, 0, boardW + P * 2, boardH + P * 2), g = sp.g;
    g.fillStyle = T.text1; g.globalAlpha = 0.07;
    const rad = Math.max(0.6, cell * 0.035);
    g.beginPath();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const x = P + (c + 0.5) * cell, y = P + (r + 0.5) * cell;
      g.moveTo(x + rad, y); g.arc(x, y, rad, 0, TAU);
    }
    g.fill();
    sp.g = null;
    return (dotSpr = sp);
  }
  // Fainter dot layer between the grid lines; shifts at most parallaxPx opposite the head. Still under reduced motion.
  function drawDots() {
    const P = dotPad;
    let ox = 0, oy = 0;
    if (hasHead && !RM) {
      ox = -U.clamp((headCx - boardX - boardW / 2) / (boardW / 2), -1, 1) * P;
      oy = -U.clamp((headCy - boardH / 2) / (boardH / 2), -1, 1) * P;
    }
    // blitted 1:1 at whole device pixels, so the copy never resamples (cheap even on a software rasteriser)
    const sp = dotSprite();
    gctx.setTransform(1, 0, 0, 1, 0, 0);
    gctx.drawImage(sp.cv, Math.round((boardX - P + ox) * sx), Math.round((-P + oy) * sy));
    gctx.setTransform(sx, 0, 0, sy, 0, 0);
  }
  // The board edge as a 2 px inner bevel lit from the top left: the playfield reads as a recessed tray.
  function drawBevel() {
    const ctx = gctx, x = boardX, w = boardW, h = boardH;
    ctx.fillStyle = BEVEL_DARK_1; ctx.fillRect(x, 0, w, 1); ctx.fillRect(x, 1, 1, h - 1);
    ctx.fillStyle = BEVEL_DARK_2; ctx.fillRect(x + 1, 1, w - 2, 1); ctx.fillRect(x + 1, 2, 1, h - 3);
    ctx.fillStyle = BEVEL_LIT_1; ctx.fillRect(x + 1, h - 1, w - 1, 1); ctx.fillRect(x + w - 1, 1, 1, h - 2);
    ctx.fillStyle = BEVEL_LIT_2; ctx.fillRect(x + 2, h - 2, w - 3, 1); ctx.fillRect(x + w - 2, 2, 1, h - 4);
  }

  /* ---------------- geometry ---------------- */
  // Pass `out` to reuse an object (the per-frame callers do, so the render loop never allocates).
  function cellToPx(col, row, out) {
    const o = out || {};
    o.x = labelL + Math.round(col * cell); o.y = Math.round(row * cell); o.size = cell;
    return o;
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
    if (newDpr !== dpr || newDpr !== patDpr) { hatchPat = null; }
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
    laidOut = false; hatchPat = null; chartMonth = -1; trans = null; sprCell = 0;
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
    ensureSprites();
    chartTheme = T._v;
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
    blit(ctx, bgSprite(), bx, 0);                // base fill with the radial lift, cached

    const shown = trans ? trans.from + (idx - trans.from) * e : idx;   // fractional month position of the highlight

    ctx.save();
    ctx.beginPath(); ctx.rect(bx, 0, boardW, boardH); ctx.clip();

    // current month column tint
    ctx.fillStyle = T.grid;
    ctx.fillRect(bx + shown * bandW, 0, bandW, boardH);

    // cached grid (minor + major every 4 cells); glides one major period left during the month scroll
    blit(ctx, gridSprite(), bx - (trans ? Math.round(DEPTH.majorEvery * cell * e) : 0), 0);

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
    if (state !== chartState || chartTheme !== T._v || led !== chartLedgerLen || idx !== chartMonth || trans || (state.screen === 'START' && prevScreen !== 'START')) {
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
      a = { col: item.col, row: item.row, fc: item.prevCol != null ? item.prevCol : item.col, fr: item.prevRow != null ? item.prevRow : item.row, t0: now, b: now, seen: frameNo };
      itemAnim.set(item.id, a);
    } else if (a.col !== item.col || a.row !== item.row) {
      const k0 = itemTweenK(a, now);
      a.fc += (a.col - a.fc) * k0; a.fr += (a.row - a.fr) * k0;
      a.col = item.col; a.row = item.row; a.t0 = now;
    }
    a.seen = frameNo; curA = a;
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

    if (item.state === 'warning') {              // GPU pre-spawn: a ghost of the block under a chevron band, plus rings
      ctx.globalAlpha = 0.35; blit(ctx, itemSprite(item, def), px, py);
      ctx.globalAlpha = 0.9; blit(ctx, chevronSprite(), px, py);
      ctx.globalAlpha = 1;
      if (RM) { ring(cx, cy, cell * 0.55, T.danger, 2, 0.5 + 0.4 * (0.5 + 0.5 * Math.sin(now / 1000 * TAU))); return; }
      for (let k = 0; k < 2; k++) {
        const ph = ((now + k * 350) % 700) / 700;
        ring(cx, cy, cell * (0.2 + 0.5 * ph), T.danger, 2, 0.9 * (1 - ph));
      }
      return;
    }

    let vis = 1, drop = 0;
    if (item.state === 'blinking') vis = blinkOn(now) ? 1 : 0.25;
    // Spawn (SPEC 6.5): drops from 0.4 cell above with --ease-spring over --dur-3 while its shadow grows in;
    // reduced motion: a --dur-2 fade in place.
    const age = now - curA.b, D = FXC.durMs;
    if (age < D.d3) { if (RM) vis *= U.clamp(age / D.d2, 0, 1); else drop = (1 - CS.effects.spring(age / D.d3)) * 0.4 * cell; }

    if (item.kind === 'data_charge') {           // tiny red dot
      ctx.globalAlpha = 0.9 * vis; ctx.fillStyle = T.danger;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, cell * 0.14), 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }

    // Hovering piece: the top face stays on its cell, the soft shadow is detached by the hover height. In the last
    // blinkMs the hover height drops to zero and the soft shadow cross-fades to a tight contact shadow, so the piece
    // visibly settles before it disappears.
    const shape = itemShapeOf(def), spr = itemSprite(item, def);
    let lift = itemLift, bob = 0;
    if (item.state === 'blinking') lift *= U.clamp((item.lifeMs || 0) / CONFIG.spawn.blinkMs, 0, 1);
    else if (!RM) bob = DEPTH.bobPx * (0.5 - 0.5 * Math.cos((now + item.id * 397) / DEPTH.bobMs * TAU));
    lift *= 1 - restK; bob *= 1 - restK;          // pieces settle while play holds (month end, hit-stop, pause)
    const hover = lift / itemLift, grow = U.clamp(1 - drop / (0.4 * cell), 0, 1);
    const sh = (itemH + lift) * 2 + bob;
    if (hover > 0.01) { ctx.globalAlpha = vis * hover * grow; blit(ctx, itemShadowSprite(shape, false), px + sh, py + sh); }
    if (hover < 0.99) { ctx.globalAlpha = vis * (1 - hover) * grow; blit(ctx, itemShadowSprite(shape, true), px + sh, py + sh); }
    const y = py - bob - Math.round(drop);
    if (item.mover) {                            // movers leave three fading ghost copies behind them
      const step = -item.mover.dx * cell * IFX.ghostStepCell;
      for (let k = IFX.ghosts; k >= 1; k--) {
        ctx.globalAlpha = vis * IFX.ghostAlpha * (1 - (k - 1) / IFX.ghosts);
        blit(ctx, spr, px + Math.round(step * k), y);
      }
    }
    ctx.globalAlpha = vis;
    blit(ctx, spr, px, y);
    if (def.decoy) {                             // the decoy's tell: a dashed --warn outline that marches
      const s = (cell / 2 + 1) / (cell / 2 - 1.5);
      ctx.beginPath(); itemPath(ctx, 'diamond', s, px, y);
      ctx.strokeStyle = T.bg0; ctx.lineWidth = 4; ctx.stroke();
      ctx.setLineDash(DASH_DECOY);
      ctx.lineDashOffset = RM ? 0 : -((now % IFX.decoyMarchMs) / IFX.decoyMarchMs) * 6;
      ctx.strokeStyle = T.warn; ctx.lineWidth = 2; ctx.stroke();
      ctx.setLineDash(DASH_NONE); ctx.lineDashOffset = 0;
    } else if (shape === 'star' && !RM) {        // rotating highlight sweep across the star
      const a = (now % IFX.sweepMs) / IFX.sweepMs * TAU, ux = Math.cos(a) * cell, uy = Math.sin(a) * cell;
      ctx.save();
      ctx.beginPath(); itemPath(ctx, 'star', 1, px, y); ctx.clip();
      ctx.beginPath(); ctx.moveTo(cx - ux, cy - bob - uy); ctx.lineTo(cx + ux, cy - bob + uy);
      ctx.strokeStyle = SWEEP_RGBA; ctx.lineWidth = Math.max(2, cell * 0.16); ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }



  /* ---------------- ghosts: a collected item squashing into the head, a decoy flipping to its red back ---------------- */
  const BACK = { decoy: true, back: true, glyph: '\u2715' }, BACKI = { kind: '_back' };
  const ghosts = [];
  for (let i = 0; i < 6; i++) ghosts.push({ on: false, kind: '', service: null, convertedBy: null, col: 0, row: 0, t0: 0, flip: false });
  function ghost(item, flip) {
    let g = ghosts[0];
    for (let i = 0; i < ghosts.length; i++) if (!ghosts[i].on) { g = ghosts[i]; break; }
    g.on = true; g.kind = item.kind; g.service = item.service; g.convertedBy = item.convertedBy;
    g.col = item.col; g.row = item.row; g.t0 = performance.now(); g.flip = !!flip;
  }
  function drawGhosts(now) {
    const ctx = gctx, D = FXC.durMs;
    for (let i = 0; i < ghosts.length; i++) {
      const g = ghosts[i];
      if (!g.on) continue;
      const k = (now - g.t0) / (g.flip ? D.d3 : D.d1);
      if (k >= 1 || k < 0) { g.on = false; continue; }
      const px = boardX + g.col * cell, py = g.row * cell, cx = px + cell / 2, cy = py + cell / 2;
      ctx.save();
      ctx.translate(cx, cy);
      if (g.flip) ctx.scale(Math.max(0.05, Math.abs(Math.cos(k * Math.PI))), 1);   // edge-on at the half: front, then back
      else { ctx.globalAlpha = 1 - k; ctx.scale(1 + 0.3 * k, 1 - 0.7 * k); }       // squash into the head
      ctx.translate(-cx, -cy);
      blit(ctx, g.flip && k > 0.5 ? itemSprite(BACKI, BACK) : itemSprite(g, CONFIG.items[g.kind]), px, py);
      ctx.restore();
    }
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
  function connBit(a, b) {
    if (!a || !b) return 0;
    const dc = b.col - a.col, dr = b.row - a.row;
    if (dr === 0) return dc === 1 ? CONN_R : dc === -1 ? CONN_L : 0;
    if (dc === 0) return dr === 1 ? CONN_D : dr === -1 ? CONN_U : 0;
    return 0;
  }
  function maskOf(arr, i, n) {
    let m = 0;
    if (i > 0) m |= connBit(arr[i], arr[i - 1]);
    if (i < n - 1) m |= connBit(arr[i], arr[i + 1]);
    return m;
  }

  // One piece of body at (x, y): shadow, side faces and top face in one go (attract mode, where pieces float free).
  function blitPiece(x, y, ent, waste, mask) {
    blit(gctx, shadowSprite(mask), x, y);
    blit(gctx, sideSprite(ent, waste, 0, mask), x, y);
    blit(gctx, topSprite(ent, waste, 0, mask), x, y);
  }

  function glowFor(forecast) {
    if (forecast > CONFIG.forecast.glowRedAt) return T.danger;
    if (forecast >= CONFIG.forecast.glowAmberAt) return T.warn;
    return T.ok;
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
    if (n > segCap) { segCap = Math.max(64, n * 2); segX = new Float32Array(segCap); segY = new Float32Array(segCap); segM = new Uint8Array(segCap); }
    // Connection masks follow the cells the pieces are closer to: the previous tick's cells for the first half of a
    // tween, the current cells after, so a turn's rounded outer corner never opens a gap between neighbours.
    const pv = sn.prev, usePrev = e < 0.5 && pv && pv.length === n;
    for (let i = 0; i < n; i++) {
      segPos(sn, i, e);
      segX[i] = boardX + Math.round(tc * cell); segY[i] = Math.round(tr * cell);
      segM[i] = i === 0 ? 0 : maskOf(usePrev ? pv : segs, i, n);
    }
    // three passes, tail to head: shadows, then side faces, then top faces, so joints share one continuous face
    for (let i = n - 1; i >= 1; i--) blit(ctx, shadowSprite(segM[i]), segX[i], segY[i]);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 1; i--) {
        const s = segs[i], ent = svcEntry(s.service);
        const d = (death && t0 > 0) ? U.clamp((t0 - (n - 1 - i) * step) / DESAT_RAMP_MS, 0, 1) : 0;
        if (d < 1) blit(ctx, pass ? topSprite(ent, s.waste, 0, segM[i]) : sideSprite(ent, s.waste, 0, segM[i]), segX[i], segY[i]);
        if (d > 0) {                             // desaturation: cross-fade to the grey sprite (same as a colour lerp)
          ctx.globalAlpha = d;
          blit(ctx, pass ? topSprite(ent, s.waste, 1, segM[i]) : sideSprite(ent, s.waste, 1, segM[i]), segX[i], segY[i]);
          ctx.globalAlpha = 1;
        }
      }
    }
    // head: taller, its own piece, drawn last
    const d = (death && t0 > 0) ? U.clamp((t0 - (n - 1) * step) / DESAT_RAMP_MS, 0, 1) : 0;
    const di = DIR_IDX[sn.dir] != null ? DIR_IDX[sn.dir] : 1, L = sn.lock, v = DIRS[sn.dir] || DIRS.right;
    // Death: the head crumples 30% into the obstacle over fx.hitStopDeath (its front edge stays on the cell edge).
    const dk = death ? Math.min(1, death.elapsedMs / FXC.hitStopDeath) * 0.3 : 0, hx = segX[0] + cell / 2, hy = segY[0] + cell / 2;
    ctx.save();
    ctx.translate(hx + v[0] * dk * cell / 2, hy + v[1] * dk * cell / 2);
    ctx.scale(1 - dk * Math.abs(v[0]), 1 - dk * Math.abs(v[1]));
    ctx.translate(-hx, -hy);
    blit(ctx, headBaseSprite(d > 0.5 ? 0 : glowIdx(state.forecast.value)), segX[0], segY[0]);
    if (d < 1) blit(ctx, headBodySprite(di, 0), segX[0], segY[0]);
    if (d > 0) { ctx.globalAlpha = d; blit(ctx, headBodySprite(di, 1), segX[0], segY[0]); ctx.globalAlpha = 1; }
    ctx.restore();
    // Reservation lock: the lane ahead lights for the cells still committed (at most riRunwayCells) and the padlock
    // drops onto the head with --ease-spring over --dur-3 (reduced motion: a fade).
    if (L && L.active) {
      const k = Math.min(1, (performance.now() - (lockT = lockT || performance.now())) / FXC.durMs.d3);
      ctx.fillStyle = T.warn; ctx.globalAlpha = 0.16;
      for (let i = Math.min(CONFIG.items.reserved_instance.riRunwayCells, Math.ceil(L.remainingMs / tickMs)); i > 0; i--) ctx.fillRect(segX[0] + v[0] * i * cell, segY[0] + v[1] * i * cell, cell, cell);
      ctx.globalAlpha = RM ? k : 1;
      drawPadlock(headCx, headCy - (RM ? 0 : (1 - CS.effects.spring(k)) * cell));
      ctx.globalAlpha = 1;
    } else lockT = 0;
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
    ctx.font = F.banner40;
    const tw = ctx.measureText(title).width;
    if (tw > maxW) px = Math.max(12, Math.floor(40 * maxW / tw));
    const titleFont = bannerFont(px);
    ctx.font = F.bannerBody;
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
    if ('letterSpacing' in ctx) ctx.letterSpacing = F.bannerLS;
    ctx.font = titleFont; ctx.fillStyle = b.kind === 'boss' ? T.danger : T.text1;
    ctx.fillText(title, cx, y0 + padY + px / 2);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.font = F.bannerBody; ctx.fillStyle = T.text2;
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

    const gap = cell * 0.95;
    for (let j = ATTRACT.segments - 1; j >= 0; j--) {   // tail → head
      attractPos(Math.max(0, s - j * gap));
      const x = Math.round(ax - cell / 2), y = Math.round(ay - cell / 2);
      if (j === 0) { blit(ctx, headBaseSprite(0), x, y); blit(ctx, headBodySprite(1, 0), x, y); }
      else blitPiece(x, y, svcEntry(ATTRACT_SVC[j % ATTRACT_SVC.length]), j % 7 === 4, 0);
    }
    ctx.restore();
  }

  /* ---------------- frame ---------------- */
  function drawBoard(state, alpha, now, dtMs) {
    const ctx = gctx, fx = CS.effects;
    const sn = state.snake;
    updateCeilingVis(state, dtMs);
    restK += ((state.screen !== 'PLAY' || CS.effects.isHitStopped() ? 1 : 0) - restK) * Math.min(1, dtMs / 80);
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
    drawDots();                                  // before the shake: decoration, not a game piece
    if (shake && (shake.x || shake.y)) ctx.translate(shake.x, shake.y);

    drawOverBudget();
    drawPressure(state, now);

    const items = state.items || [];
    for (let i = 0; i < items.length; i++) if (items[i].kind !== 'data_charge') drawItem(items[i], now);
    drawBoss(state, alpha, now);
    for (let i = 0; i < items.length; i++) if (items[i].kind === 'data_charge') drawItem(items[i], now);
    if (itemAnim.size > items.length + 16) { for (const [id, a] of itemAnim) if (a.seen !== frameNo) itemAnim.delete(id); }

    drawSnake(state, alpha);
    drawGhosts(now);
    if (fx && fx.draw) fx.draw(ctx, true);
    drawCeilingLine(state, now);
    ctx.restore();
    drawBevel();

    if (fx && fx.drawFlashes) fx.drawFlashes(ctx);
    drawBanner(state);
  }

  function drawFrame(state, alpha) {
    if (!gctx || !state) return;
    if (!laidOut) { resize(); if (!laidOut) return; }
    if (Math.min(window.devicePixelRatio || 1, GRID.maxDpr) !== dpr) resize();
    ensureTokens();
    ensureSprites();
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

  CS.renderBoard = { init, resize, drawChart, drawFrame, cellToPx, ghost };
})();
