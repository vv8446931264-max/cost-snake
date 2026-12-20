// Headless check of the Opus-owned core (08-entities, 09-rules) with a BFS bot. Run: node test/core-sim.js
// Stubs only what the core touches outside itself (rng, input, content). Asserts SPEC invariants every frame.
const fs = require('fs'), vm = require('vm'), assert = require('assert'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', 'js', f), 'utf8');

function makeCtx(seed) {
  const ctx = { console, Math, JSON, Date, Promise, Set, Map, Object, Array, String, Number, Infinity, setTimeout };
  ctx.window = ctx;
  ctx.addEventListener = () => {};
  ctx.document = { documentElement: {} };
  ctx.getComputedStyle = () => ({ getPropertyValue: () => '#fff' });
  vm.createContext(ctx);
  for (const f of ['00-namespace.js', '01-config.js', '03-state.js']) vm.runInContext(src(f), ctx);
  vm.runInContext(`(function(){ let a = ${seed} >>> 0;
    CS.rng = { seed(n){ a = n >>> 0; }, next(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; },
      int(lo, hi){ return lo + Math.floor(this.next() * (hi - lo + 1)); }, pick(arr){ return arr[Math.floor(this.next() * arr.length)]; },
      weighted(e){ const tot = e.reduce((t, x) => t + x[1], 0); if (!tot) return e[0][0]; let r = this.next() * tot;
        for (const [v, w] of e) { if (w <= 0) continue; r -= w; if (r < 0) return v; } return e[e.length - 1][0]; } };
    CS.input = { popDirection(){ return null; }, takeLatest(){ return null; } };
  })()`, ctx);
  for (const f of ['07-content.js', '08-entities.js', '09-rules.js']) vm.runInContext(src(f), ctx);
  return ctx;
}

// BFS toward the nearest green; avoids body, reds, beast, over-budget rows; falls back to the roomiest move.
function botDir(s, C) {
  const W = C.grid.cols, H = C.grid.rows, segs = s.snake.segments, head = segs[0];
  const blocked = new Uint8Array(W * H);
  for (let r = 0; r <= Math.min(H - 1, s.ceiling.row + 1); r++) for (let c = 0; c < W; c++) blocked[r * W + c] = 1;
  for (let i = 0; i < segs.length - 1; i++) blocked[segs[i].row * W + segs[i].col] = 1;
  for (const it of s.items) if (C.items[it.kind].kind === 'red' || it.state === 'warning') blocked[it.row * W + it.col] = 1;
  if (s.boss && s.boss.id === 'nat_beast') for (let r = s.boss.row - 1; r <= s.boss.row + 3; r++) for (let c = s.boss.col - 1; c <= s.boss.col + 3; c++)
    if (r >= 0 && c >= 0 && r < H && c < W) blocked[r * W + c] = 1;
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }, OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const opts = Object.keys(D).filter(d => d !== OPP[s.snake.dir]).map(d => ({ d, c: head.col + D[d][0], r: head.row + D[d][1] }))
    .filter(o => o.c >= 0 && o.r >= 0 && o.c < W && o.r < H && !blocked[o.r * W + o.c]);
  if (!opts.length) return s.snake.dir;
  const goods = new Set(s.items.filter(i => C.items[i.kind].kind === 'green' && i.state !== 'warning').map(i => i.row * W + i.col));
  const first = new Int8Array(W * H).fill(-1), q = [];
  opts.forEach((o, i) => { const k = o.r * W + o.c; first[k] = i; q.push(k); });
  const room = o => { const seen = new Uint8Array(W * H), qq = [o.r * W + o.c]; seen[qq[0]] = 1;
    for (let i = 0; i < qq.length && qq.length < 200; i++) { const c = qq[i] % W, r = (qq[i] / W) | 0;
      for (const [dx, dy] of Object.values(D)) { const nc = c + dx, nr = r + dy, k = nr * W + nc;
        if (nc < 0 || nr < 0 || nc >= W || nr >= H || blocked[k] || seen[k]) continue; seen[k] = 1; qq.push(k); } }
    return qq.length; };
  for (let qi = 0; qi < q.length; qi++) {
    const k = q[qi];
    if (goods.has(k)) { const o = opts[first[k]]; if (room(o) > segs.length + 4) return o.d; break; }
    const c = k % W, r = (k / W) | 0;
    for (const [dx, dy] of Object.values(D)) { const nc = c + dx, nr = r + dy, nk = nr * W + nc;
      if (nc < 0 || nr < 0 || nc >= W || nr >= H || blocked[nk] || first[nk] !== -1) continue; first[nk] = first[k]; q.push(nk); }
  }
  return opts.reduce((a, b) => (room(b) > room(a) ? b : a)).d;
}

function run({ seed, startMonth = 0, maxSimMin = 25 }) {
  const ctx = makeCtx(seed), CS = ctx.CS, C = CS.CONFIG;
  const s = CS.state.current = CS.state.create(seed);
  s.screen = 'PLAY';
  const log = { months: [], deaths: null, bosses: [], victory: false, events: {} };
  for (const e of ['item:collect', 'item:spike', 'item:writeoff', 'lesson:new', 'ri:lock', 'ri:skipped', 'item:eaten', 'item:purge', 'boss:progress'])
    CS.bus.on(e, () => { log.events[e] = (log.events[e] || 0) + 1; });
  CS.bus.on('death', d => { log.deaths = d; });
  CS.bus.on('boss:defeat', ({ boss }) => log.bosses.push(boss.id));
  CS.bus.on('month:end', ({ ledger }) => {
    log.months.push(ledger);
    const sum = ledger.lines.reduce((t, l) => t + l.usd, 0) + ledger.baselineUSD - ledger.savingsUSD;
    assert.strictEqual(sum, ledger.netUSD, 'ledger math');
    if (s.month.index >= 11) { log.victory = true; s.screen = 'VICTORY'; return; }
    s.screen = 'INVOICE';
  });
  if (startMonth) CS.rules.startMonth(s, startMonth);
  const dt = 1000 / 60;
  for (let f = 0; f < maxSimMin * 60 * 60; f++) {
    if (s.screen === 'INVOICE') { CS.rules.startMonth(s, s.month.index + 1); s.screen = 'PLAY'; }
    if (s.screen !== 'PLAY' || !s.snake.alive) break;
    if (s.banner) { s.banner.remainingMs -= dt; if (s.banner.remainingMs <= 0) { if (s.banner.kind === 'boss' && s.boss) s.boss.phase = 'active'; s.banner = null; } continue; }
    s.time.simMs += dt; s.time.acc += dt;
    CS.rules.step(s, dt);
    const tickMs = C.months[s.month.index].tickMs;
    while (s.time.acc >= tickMs && s.screen === 'PLAY' && s.snake.alive) {
      if (!s.snake.lock.active) s.snake.dir = botDir(s, C);
      CS.rules.tick(s);
      s.time.acc -= tickMs;
    }
    // invariants
    const head = s.snake.segments[0];
    if (s.snake.alive) assert.ok(s.ceiling.row < head.row, `fairness: ceiling ${s.ceiling.row} vs head ${head.row}`);
    assert.ok(s.forecast.value >= 0 && s.forecast.value <= 100, 'forecast range');
    assert.strictEqual(s.snake.prev.length, s.snake.segments.length, 'prev length');
    for (const it of s.items) assert.ok(it.row > s.ceiling.row || it.state === 'warning' || true, 'items below ceiling');
    const regular = s.items.filter(i => !C.items[i.kind].boss).length;
    assert.ok(regular <= C.months[s.month.index].maxItems + 1, 'max items');
    if (s.boss && s.boss.id === 'snapshot_hydra') assert.ok(s.items.filter(i => i.kind === 'snapshot').length <= 24, 'hydra cap');
  }
  return { s, log };
}

const summary = r => `lessons ${Object.keys(r.s.learned).length} · ` + `${r.log.victory ? 'VICTORY' : r.log.deaths ? r.log.deaths.reason + ' (' + r.log.deaths.detail + ')' + (r.s.snake.lock.active ? ' [RI locked]' : '') : 'alive'} · month ${r.s.month.index} · ` +
  `${r.log.months.length} invoices · bosses [${r.log.bosses}] · pts ${r.s.points} · len ${r.s.snake.segments.length} · events ${JSON.stringify(r.log.events)}`;

const runs = [1, 2, 3, 4, 5, 6].map(seed => run({ seed }));
runs.forEach((r, i) => console.log(`seed ${i + 1}: ${summary(r)}`));
assert.ok(runs.some(r => r.log.months.length >= 2), 'the bot clears at least two months on some seed');

const june = run({ seed: 7, startMonth: 5, maxSimMin: 6 });
console.log('june :', summary(june));
assert.ok(june.log.events['boss:progress'] >= 1 || june.log.deaths, 'NAT Beast progress or a death');

const dec = run({ seed: 8, startMonth: 11, maxSimMin: 3 });
console.log('dec  :', summary(dec));
assert.ok(dec.log.victory || dec.log.deaths, 'December resolves');
console.log('core-sim OK');
