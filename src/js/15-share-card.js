/* 15-share-card.js — CS.shareCard: the 1200×630 "Annual FinOps Report" PNG (SPEC §10), drawn on a canvas.
   Colors and fonts come only from CSS tokens (CS.util.cssVar). No glow, no external resources, text >= 12 px. */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  const W = 1200, H = 630, PAD = 56;
  const MIN_PX = 12;
  const CREDITS = 'Built with Claude · Opus orchestrated · Sonnet subagents · Sonnet narrates.';

  const tok = name => CS.util.cssVar(name);
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const tokPx = (name, dflt) => { const n = parseFloat(tok(name)); return n > 0 ? n : dflt; };

  // Every font string goes through here, so nothing can fall under 12 px.
  const F = (weight, size, family) => weight + ' ' + Math.max(MIN_PX, Math.round(size)) + 'px ' + family;

  function families() {
    return {
      display: tok('--font-display') || 'system-ui, sans-serif',
      ui: tok('--font-ui') || 'system-ui, sans-serif',
      mono: tok('--font-mono') || 'monospace',
    };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Multi-run text: parts = [{ t, c, w?, f? }] drawn left to right in one baseline.
  function partsWidth(ctx, parts, size, family) {
    let w = 0;
    for (const p of parts) { ctx.font = F(p.w || 400, size, p.f || family); w += ctx.measureText(p.t).width; }
    return w;
  }
  function fitParts(ctx, parts, family, start, maxW, min) {
    let s = start;
    while (s > min && partsWidth(ctx, parts, s, family) > maxW) s -= 1;
    return Math.max(MIN_PX, s);
  }
  function drawParts(ctx, parts, x, y, size, family, align) {
    const total = partsWidth(ctx, parts, size, family);
    let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    ctx.textAlign = 'left';
    for (const p of parts) {
      ctx.font = F(p.w || 400, size, p.f || family);
      ctx.fillStyle = p.c;
      ctx.fillText(p.t, cx, y);
      cx += ctx.measureText(p.t).width;
    }
  }
  // "Opus" in gold and "Sonnet" in blue, everything else in `base`.
  function brand(text, base, weight) {
    const out = [];
    const re = /(Opus|Sonnet)/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ t: text.slice(last, m.index), c: base, w: weight });
      out.push({ t: m[1], c: m[1] === 'Opus' ? tok('--opus') : tok('--sonnet'), w: weight });
      last = m.index + m[1].length;
    }
    if (last < text.length) out.push({ t: text.slice(last), c: base, w: weight });
    return out;
  }
  function ellipsize(ctx, text, maxW) {
    let s = String(text);
    if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s.trimEnd() + '…';
  }
  // Single run, shrunk until it fits maxW (never below `min`, never below 12 px).
  function fitSize(ctx, text, weight, family, start, maxW, min) {
    return fitParts(ctx, [{ t: String(text), c: '', w: weight }], family, start, maxW, min);
  }

  // 12 px uppercase label with +0.08em tracking where the canvas supports letterSpacing.
  function labelText(ctx, text, x, y, color, family, align) {
    ctx.font = F(600, 12, family);
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
    ctx.fillText(String(text).toUpperCase(), x, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  function panel(ctx, x, y, w, h, radius) {
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = tok('--bg-2');
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = tok('--hair');
    ctx.stroke();
  }

  // ---- data ----
  const fmtMoney = n => (isNum(n) ? CS.util.fmtUSD(n) : '—');
  const fmtInt = n => (isNum(n) ? Math.round(n).toLocaleString('en-US') : '—');
  const fmtPpt = n => (n >= 100 ? String(Math.round(n)) : n.toFixed(1));

  // annual spend / savings / waste / best / worst from stats.annual, else from what the run has (ledgers, totals), else null.
  function summarise(s) {
    const a = s.annual && typeof s.annual === 'object' ? s.annual : null;
    const L = (Array.isArray(s.ledgers) ? s.ledgers : []).filter(l => l && isNum(l.netUSD));
    let best = null, worst = null;
    for (const l of L) {
      if (!best || l.netUSD < best.netUSD) best = { month: l.month, netUSD: l.netUSD };
      if (!worst || l.netUSD > worst.netUSD) worst = { month: l.month, netUSD: l.netUSD };
    }
    const okMonth = m => m && isNum(m.netUSD) && m.month != null;
    return {
      months: L.length || (a ? 12 : 0),
      spend: a && isNum(a.spendUSD) ? a.spendUSD : (L.length ? L.reduce((t, l) => t + l.netUSD, 0) : null),
      savings: a && isNum(a.savingsUSD) ? a.savingsUSD : (isNum(s.savingsUSD) ? s.savingsUSD : null),
      waste: a && isNum(a.wastePct) ? a.wastePct : (isNum(s.wastePct) ? s.wastePct : null),
      best: a && okMonth(a.best) ? a.best : best,
      worst: a && okMonth(a.worst) ? a.worst : worst,
    };
  }

  function monthName(s) {
    if (typeof s.month === 'string' && s.month) return s.month;
    const st = CS.state && CS.state.current, m = st && CS.rules && CS.rules.monthDef(st, s.monthIndex);   // the same mode-aware definition as the HUD
    return m ? m.name : '—';
  }

  function gradeColor(g) {
    if (g === 'S' || g === 'A') return tok('--ok');
    if (g === 'B') return tok('--warn');
    if (g === 'C') return tok('--danger');
    return tok('--text-2');
  }

  // ---- drawing ----
  function drawBackdrop(ctx) {
    ctx.fillStyle = tok('--bg-0');
    ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 30) {
      ctx.strokeStyle = x % 150 === 0 ? tok('--grid-major') : tok('--grid');
      ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += 30) {
      ctx.strokeStyle = y % 150 === 0 ? tok('--grid-major') : tok('--grid');
      ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke();
    }
    // The over-budget hatch and the one red dashed line that matters.
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, 24); ctx.clip();
    ctx.strokeStyle = tok('--waste-stripe');
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 2;
    for (let x = -24; x < W + 24; x += 10) { ctx.beginPath(); ctx.moveTo(x, 24); ctx.lineTo(x + 24, 0); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = tok('--ceiling');
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 6]);
    ctx.beginPath(); ctx.moveTo(0, 25); ctx.lineTo(W, 25); ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawHeader(ctx, fam) {
    labelText(ctx, 'A FinOps game · FY ' + ((CS.CONFIG && CS.CONFIG.year) || ''), PAD, 66, tok('--text-2'), fam.ui);
    const title = [
      { t: 'COST SNAKE', c: tok('--text-1'), w: 700 },
      { t: ' — Annual FinOps Report', c: tok('--text-2'), w: 400 },
    ];
    const size = fitParts(ctx, title, fam.display, 44, 800, 24);
    drawParts(ctx, title, PAD, 112, size, fam.display, 'left');
    const account = CS.CONFIG && CS.CONFIG.account ? ' · ' + CS.CONFIG.account : '';
    const sub = brand('Learn to cut cloud and AI costs' + account, tok('--text-2'), 400);
    drawParts(ctx, sub, PAD, 146, fitParts(ctx, sub, fam.ui, 16, 800, 12), fam.ui, 'left');
  }

  // Rotated rubber stamp: the grade, or "Month reached: APR" when the run ended early.
  function drawStamp(ctx, fam, s) {
    const hasGrade = typeof s.grade === 'string' && s.grade.length > 0;
    const color = hasGrade ? gradeColor(s.grade)
      : (s.reason === 'BUDGET BREACHED' ? tok('--danger') : tok('--warn'));
    const bw = 176, bh = 152;
    ctx.save();
    ctx.translate(1040, 118);
    ctx.rotate(-8 * Math.PI / 180);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 8); ctx.stroke();
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, -bw / 2 + 8, -bh / 2 + 8, bw - 16, bh - 16, 4); ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    if (hasGrade) {
      ctx.font = F(700, 96, fam.display);
      ctx.fillText(s.grade, 0, 14);
      labelText(ctx, 'Annual grade', 0, 38, color, fam.ui, 'center');
      if (isNum(s.overBudgetMonths)) labelText(ctx, s.overBudgetMonths + ' over-budget month' + (s.overBudgetMonths === 1 ? '' : 's'), 0, 58, color, fam.ui, 'center');
    } else {
      ctx.font = F(400, 14, fam.ui);
      ctx.fillText('Month reached:', 0, -40);
      const mt = monthName(s);
      ctx.font = F(700, fitSize(ctx, mt, 700, fam.display, 60, bw - 36, 24), fam.display);
      ctx.fillText(mt, 0, 16);
      if (typeof s.reason === 'string' && s.reason) labelText(ctx, s.reason, 0, 52, color, fam.ui, 'center');
    }
    ctx.restore();
  }

  function drawTile(ctx, fam, x, y, w, h, o) {
    panel(ctx, x, y, w, h, tokPx('--r-card', 8));
    labelText(ctx, o.label, x + 16, y + 30, tok('--text-2'), fam.ui);
    const maxW = w - 32;
    const size = fitSize(ctx, o.value, 700, fam.mono, 34, maxW, 14);
    ctx.font = F(700, size, fam.mono);
    ctx.fillStyle = o.color;
    ctx.textAlign = 'left';
    ctx.fillText(o.value, x + 16, y + 72);
    if (o.sub) {
      ctx.font = F(400, 13, fam.ui);
      ctx.fillStyle = tok('--text-2');
      ctx.fillText(ellipsize(ctx, o.sub, maxW), x + 16, y + 96);
    }
  }

  function drawTiles(ctx, fam, s) {
    const d = summarise(s);
    const wasteColor = !isNum(d.waste) ? tok('--text-1') : d.waste < 20 ? tok('--ok') : d.waste < 35 ? tok('--warn') : tok('--danger');
    const net = m => (m ? fmtMoney(m.netUSD) + ' net' : '');
    const tiles = [
      { label: 'Annual spend', value: fmtMoney(d.spend), color: tok('--text-1'),
        sub: d.months ? d.months + ' Month' + (d.months === 1 ? '' : 's') + ' closed' : 'no Months closed' },
      { label: 'Savings', value: fmtMoney(d.savings), color: tok('--ok'),
        sub: isNum(s.points) ? fmtInt(s.points) + ' pts' : '' },
      { label: 'WASTE share', value: isNum(d.waste) ? Math.round(d.waste) + '%' : '—', color: wasteColor,
        sub: isNum(s.bodyLength) ? 'of ' + fmtInt(s.bodyLength) + ' segments' : '' },
      { label: 'Best month', value: d.best ? String(d.best.month) : '—', color: tok('--ok'), sub: net(d.best) },
      { label: 'Worst month', value: d.worst ? String(d.worst.month) : '—', color: tok('--danger'), sub: net(d.worst) },
    ];
    const gap = 12, y = 212, h = 110;
    const w = (W - 2 * PAD - gap * (tiles.length - 1)) / tiles.length;
    tiles.forEach((t, i) => drawTile(ctx, fam, PAD + i * (w + gap), y, w, h, t));
  }

  // "What I learned": the saving techniques used this run.
  function drawLessons(ctx, fam, s) {
    const x = PAD, y = 346, w = W - 2 * PAD, h = 192;
    panel(ctx, x, y, w, h, tokPx('--r-card', 8));
    const L = s.lessons && typeof s.lessons === 'object' ? s.lessons : { learned: [], total: 0, techniques: [] };
    labelText(ctx, 'What I learned about saving money' + (s.rank ? ' · career title: ' + s.rank.title : ''), x + 24, y + 32, tok('--text-2'), fam.ui);
    labelText(ctx, (L.learned ? L.learned.length : 0) + ' of ' + (L.total || 0) + ' lessons', x + w - 24, y + 32, tok('--text-2'), fam.ui, 'right');
    const list = (L.techniques || []).slice(0, 6);
    ctx.textAlign = 'left';
    if (!list.length) {
      ctx.font = F(400, 16, fam.ui); ctx.fillStyle = tok('--text-2');
      ctx.fillText('Collect green items to learn how companies save money.', x + 24, y + 80);
    }
    const colW = (w - 48) / 2;
    list.forEach((l, i) => {
      const cx = x + 24 + (i % 2) * colW, cy = y + 66 + Math.floor(i / 2) * 40;
      ctx.font = F(700, 16, fam.ui); ctx.fillStyle = tok('--ok');
      ctx.fillText('✓ ' + l.title, cx, cy);
      ctx.font = F(400, 13, fam.ui); ctx.fillStyle = tok('--text-2');
      ctx.fillText(ellipsize(ctx, l.lesson, colW - 16), cx, cy + 18);
    });
  }

  function drawFooter(ctx, fam, s) {
    ctx.strokeStyle = tok('--hair');
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(PAD, 562.5); ctx.lineTo(W - PAD, 562.5); ctx.stroke();
    const seed = s.seed === undefined || s.seed === null ? '—' : String(s.seed);
    ctx.font = F(400, 14, fam.mono);
    ctx.fillStyle = tok('--text-2');
    ctx.textAlign = 'left';
    ctx.fillText('seed ' + seed, PAD, 594);
    const credits = brand(CREDITS, tok('--text-2'), 400);
    drawParts(ctx, credits, W - PAD, 594, fitParts(ctx, credits, fam.ui, 14, 760, 12), fam.ui, 'right');
  }

  // ---- public API ----
  function render(stats) {
    const s = stats && typeof stats === 'object' ? stats : {};
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    const fam = families();
    ctx.textBaseline = 'alphabetic';
    drawBackdrop(ctx);
    drawHeader(ctx, fam);
    drawStamp(ctx, fam, s);
    drawTiles(ctx, fam, s);
    drawLessons(ctx, fam, s);
    drawFooter(ctx, fam, s);
    const q = CS.util.qr();                         // "scan to play" on the downloadable report
    if (q && window.Path2D) {
      const Q = 100, px = Q / q.n, x = 826, y = 44;     // between the title and the grade stamp
      ctx.save(); ctx.fillStyle = '#fff'; ctx.fillRect(x, y, Q, Q);
      ctx.translate(x, y); ctx.scale(px, px); ctx.fillStyle = '#000'; ctx.fill(new Path2D(q.d)); ctx.restore();
    }
    return canvas;
  }

  // toBlob → object URL → temporary <a download> click → revoke. Works from file:// (no network, no tainted canvas).
  function download(canvas, filename) {
    let name = typeof filename === 'string' && filename ? filename : 'cost-snake-report.png';
    if (!/\.[A-Za-z0-9]{2,4}$/.test(name)) name += '.png';

    const click = href => {
      const a = document.createElement('a');
      a.href = href;
      a.download = name;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };
    const viaDataUrl = () => {
      try { click(canvas.toDataURL('image/png')); } catch (err) { console.error('share card download failed', err); }
    };

    if (!canvas || typeof canvas.toBlob !== 'function') { viaDataUrl(); return; }
    canvas.toBlob(blob => {
      if (!blob) { viaDataUrl(); return; }
      const url = URL.createObjectURL(blob);
      try { click(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 4000); }
    }, 'image/png');
  }

  // Certificate for mastering every lesson in a track (Field Guide). Same 1200x630 canvas and palette as the report.
  function certificate(o) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    const fam = families();
    drawBackdrop(ctx);
    ctx.strokeStyle = tok('--ok') || '#2ecc71'; ctx.lineWidth = 4;
    roundRectPath(ctx, 24, 24, W - 48, H - 48, 18); ctx.stroke();
    labelText(ctx, 'Cost Snake · certificate', W / 2, 110, tok('--text-2'), fam.ui, 'center');
    ctx.textAlign = 'center'; ctx.fillStyle = tok('--text-1') || '#fff';
    ctx.font = F(800, 72, fam.display); ctx.fillText('FinOps Ready', W / 2, 210);
    ctx.font = F(500, 26, fam.ui); ctx.fillStyle = tok('--text-2') || '#ccc';
    ctx.fillText('Mastered all ' + o.n + ' ' + o.trackName + ' lessons: answered each one right on two separate runs.', W / 2, 270);
    ctx.font = F(600, 20, fam.ui); ctx.fillStyle = tok('--ok') || '#2ecc71';
    const lines = [], words = (o.levers || []).join(' · ').split(' ');
    let line = '';
    words.forEach(w => { if (ctx.measureText(line + ' ' + w).width > W - 220) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; });
    if (line) lines.push(line);
    lines.slice(0, 5).forEach((l, i) => ctx.fillText(l, W / 2, 330 + i * 32));
    ctx.font = F(500, 18, fam.mono); ctx.fillStyle = tok('--text-2') || '#ccc';
    ctx.fillText(o.date + ' · scan to play', W / 2, H - 56);
    ctx.textAlign = 'left';
    const q = CS.util.qr();
    if (q && window.Path2D) {
      const Q = 120, px = Q / q.n, x = (W - Q) / 2, y = H - 210;
      ctx.save(); ctx.fillStyle = '#fff'; ctx.fillRect(x, y, Q, Q);
      ctx.translate(x, y); ctx.scale(px, px); ctx.fillStyle = '#000'; ctx.fill(new Path2D(q.d)); ctx.restore();
    }
    return canvas;
  }

  CS.shareCard = { render, download, certificate };
})();
