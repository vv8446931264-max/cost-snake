/* S5 self-test (Node, no dependencies): node test/s5/selftest.js
   Loads the real source files into a vm sandbox that stubs just enough of window/document, then checks
   CS.rng (determinism, weighted distribution), CS.input (queue semantics via synthetic keydown events),
   CS.shareCard (canvas stub: size, text >= 12 px, required copy, download sequence) and CS.debug (overlay + hotkeys). */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src', 'js');
const TOKENS = fs.readFileSync(path.join(ROOT, 'src', 'styles', '00-tokens.css'), 'utf8');

const tokenMap = new Map();
for (const m of TOKENS.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) if (!tokenMap.has(m[1])) tokenMap.set(m[1], m[2].trim());

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; return; }
  failed++;
  console.log('FAIL  ' + name + (detail !== undefined ? '  -> ' + detail : ''));
}
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));

// ---------- sandbox ----------
function makeEnv(opts) {
  opts = opts || {};
  const listeners = {};
  const rafQueue = [];
  const timers = [];
  const appended = [];
  const clicks = [];
  const ctxLog = { texts: [], fonts: [] };
  const urls = { created: [], revoked: [] };

  function makeCtx() {
    const ctx = {
      _font: '10px sans-serif', fillStyle: '', strokeStyle: '', textAlign: 'left', textBaseline: 'alphabetic',
      measureText(t) { const m = /(\d+(?:\.\d+)?)px/.exec(this._font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; },
      fillText(t) { ctxLog.texts.push({ t: String(t), font: this._font }); },
    };
    Object.defineProperty(ctx, 'font', { get() { return this._font; }, set(v) { this._font = v; ctxLog.fonts.push(v); } });
    for (const n of ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'arcTo', 'closePath', 'fill', 'stroke', 'fillRect',
      'strokeRect', 'clip', 'rect', 'translate', 'rotate', 'setLineDash', 'scale']) ctx[n] = () => {};
    return ctx;
  }

  function makeElement(tag) {
    const el = {
      tagName: tag.toUpperCase(), style: { cssText: '' }, attrs: {}, textContent: '', children: [],
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      appendChild(c) { this.children.push(c); return c; }, removeChild() {},
      click() { clicks.push({ href: this.href, download: this.download }); },
    };
    if (tag === 'canvas') {
      el.width = 0; el.height = 0;
      el._ctx = makeCtx();
      el.getContext = () => el._ctx;
      el.toBlob = (cb, type) => { urls.blobType = type; cb({ size: 1, type }); };
    }
    return el;
  }

  const sb = {
    URLSearchParams, Date, console, performance,
    location: { search: opts.search || '' },
    getComputedStyle: () => ({ getPropertyValue: n => tokenMap.get(n) || '' }),
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: fn => { rafQueue.push(fn); return rafQueue.length; },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    URL: { createObjectURL: b => { urls.created.push(b); return 'blob:stub/' + urls.created.length; }, revokeObjectURL: u => urls.revoked.push(u) },
    document: {
      documentElement: {}, readyState: 'complete',
      body: { appendChild(el) { appended.push(el); return el; }, removeChild() {} },
      createElement: makeElement,
    },
  };
  sb.window = sb;
  sb.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  sb.removeEventListener = () => {};
  vm.createContext(sb);
  const files = ['00-namespace.js', '01-config.js', '03-state.js', '02-rng.js', '05-input.js', '15-share-card.js', '17-debug.js'];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sb, { filename: f });

  const env = { sb, CS: sb.CS, listeners, rafQueue, timers, appended, clicks, ctxLog, urls };
  env.fire = (type, ev) => { for (const fn of (listeners[type] || []).slice()) fn(ev); };
  return env;
}

// ---------- RNG ----------
(function testRng() {
  const { CS } = makeEnv();
  const R = CS.rng;

  // independent reference mulberry32
  function ref(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const r1 = ref(12345);
  R.seed(12345);
  let match = true;
  for (let i = 0; i < 2000; i++) if (R.next() !== r1()) { match = false; break; }
  check('rng: matches reference mulberry32 for 2000 draws', match);

  const seq = n => { const out = []; for (let i = 0; i < n; i++) out.push(R.next()); return out; };
  R.seed(777); const a = seq(500);
  R.seed(777); const b = seq(500);
  R.seed(778); const c = seq(500);
  eq('rng: same seed gives the same sequence', a, b);
  check('rng: different seed gives a different sequence', JSON.stringify(a) !== JSON.stringify(c));
  check('rng: next() stays in [0,1)', a.every(v => v >= 0 && v < 1));

  R.seed(20260301);
  const first = R.next();
  R.seed(20260301);
  eq('rng: re-seeding restarts the stream', R.next(), first);

  R.seed(-5); const neg1 = R.next(); R.seed(-5); eq('rng: negative seeds are deterministic', R.next(), neg1);
  R.seed(NaN); const nan1 = R.next(); R.seed(0); eq('rng: NaN seed behaves as 0', nan1, R.next());

  // int
  R.seed(1);
  const seen = new Set(); let inRange = true;
  for (let i = 0; i < 20000; i++) { const v = R.int(3, 6); seen.add(v); if (v < 3 || v > 6 || !Number.isInteger(v)) inRange = false; }
  check('rng.int: always within [lo,hi] and integer', inRange);
  eq('rng.int: both ends inclusive and every value reachable', [...seen].sort(), [3, 4, 5, 6]);
  eq('rng.int(5,5) is 5', R.int(5, 5), 5);
  const sw = new Set(); for (let i = 0; i < 500; i++) sw.add(R.int(6, 3));
  eq('rng.int: reversed bounds are tolerated', [...sw].sort(), [3, 4, 5, 6]);
  R.seed(9); const i1 = [R.int(0, 99), R.int(0, 99), R.int(0, 99)];
  R.seed(9); eq('rng.int: deterministic', [R.int(0, 99), R.int(0, 99), R.int(0, 99)], i1);

  // pick
  R.seed(3);
  const pool = ['a', 'b', 'c', 'd']; const picked = new Set();
  for (let i = 0; i < 2000; i++) picked.add(R.pick(pool));
  eq('rng.pick: every element reachable', [...picked].sort(), pool);
  check('rng.pick: empty array → undefined', R.pick([]) === undefined);
  R.seed(3); const p1 = R.pick(pool); R.seed(3); eq('rng.pick: deterministic', R.pick(pool), p1);

  // weighted
  R.seed(2026);
  const N = 40000; const cnt = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < N; i++) cnt[R.weighted([['a', 70], ['b', 30], ['c', 0]])]++;
  eq('rng.weighted: weight 0 is never picked', cnt.c, 0);
  check('rng.weighted: 70/30 split within 1.5 points', Math.abs(cnt.a / N - 0.7) < 0.015 && Math.abs(cnt.b / N - 0.3) < 0.015, JSON.stringify(cnt));
  const cnt2 = { x: 0, y: 0 };
  for (let i = 0; i < N; i++) cnt2[R.weighted([['x', 1], ['y', 3]])]++;
  check('rng.weighted: weights need not sum to 1 (1:3 → 25/75)', Math.abs(cnt2.x / N - 0.25) < 0.015, JSON.stringify(cnt2));
  const lead = { z: 0, a: 0 };
  for (let i = 0; i < 5000; i++) lead[R.weighted([['z', 0], ['a', 1]])]++;
  eq('rng.weighted: leading zero-weight entry is never picked', lead.z, 0);
  eq('rng.weighted: all-zero → first entry', R.weighted([['first', 0], ['second', 0]]), 'first');
  eq('rng.weighted: single entry', R.weighted([['only', 5]]), 'only');
  eq('rng.weighted: negative weights count as zero', R.weighted([['n', -4], ['p', 2]]), 'p');
  check('rng.weighted: empty list → undefined', R.weighted([]) === undefined);
  const big = { k1: 0, k2: 0, k3: 0, k4: 0 };
  for (let i = 0; i < N; i++) big[R.weighted([['k1', 30], ['k2', 25], ['k3', 25], ['k4', 20]])]++;
  check('rng.weighted: CONFIG-style 30/25/25/20 table', Math.abs(big.k1 / N - 0.30) < 0.015 && Math.abs(big.k2 / N - 0.25) < 0.015 && Math.abs(big.k4 / N - 0.20) < 0.015, JSON.stringify(big));
  R.seed(5); const w1 = [R.weighted([['a', 1], ['b', 1]]), R.weighted([['a', 1], ['b', 1]])];
  R.seed(5); eq('rng.weighted: deterministic', [R.weighted([['a', 1], ['b', 1]]), R.weighted([['a', 1], ['b', 1]])], w1);
  // stream position must not depend on weights
  R.seed(11); R.weighted([['a', 0], ['b', 0]]); const afterZero = R.next();
  R.seed(11); R.weighted([['a', 1], ['b', 1]]); eq('rng.weighted: always consumes exactly one draw', R.next(), afterZero);

  // seedFromURL
  const url = (search) => { const e = makeEnv({ search }); const n = e.CS.rng.seedFromURL(); return { n, e }; };
  let u = url('?seed=123');
  eq('seedFromURL: ?seed=123 returns 123', u.n, 123);
  const ref123 = ref(123);
  eq('seedFromURL: seeds the generator', u.e.CS.rng.next(), ref123());
  eq('seedFromURL: ?demo=1 → CONFIG.demo.seed', url('?demo=1').n, 20260301);
  eq('seedFromURL: explicit seed beats demo', url('?seed=7&demo=1').n, 7);
  eq('seedFromURL: ?seed=0 is a real seed', url('?seed=0').n, 0);
  u = url('?seed=abc&demo=1');
  eq('seedFromURL: junk seed falls back to demo', u.n, 20260301);
  u = url('?seed=12.5');
  check('seedFromURL: non-integer seed ignored → fresh integer seed', Number.isInteger(u.n) && u.n >= 0 && u.n < 100000, String(u.n));
  u = url('');
  check('seedFromURL: no params → fresh seed in [0,100000)', Number.isInteger(u.n) && u.n >= 0 && u.n < 100000, String(u.n));
  eq('seedFromURL: ?demo=2 is not demo', url('?demo=2&seed=9').n, 9);
})();

// ---------- input ----------
(function testInput() {
  const env = makeEnv();
  const { CS } = env;
  const I = CS.input;
  I.init(); I.init();
  eq('input.init: exactly one keydown listener even if called twice', (env.listeners.keydown || []).length, 1);

  const actions = [];
  I.onAction((a, e) => actions.push(a));

  function press(key, o) {
    o = o || {};
    const ev = {
      key, code: o.code, repeat: !!o.repeat, ctrlKey: !!o.ctrl, metaKey: !!o.meta, altKey: !!o.alt, shiftKey: !!o.shift,
      isComposing: !!o.composing, target: o.target || { tagName: 'BODY' }, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    };
    env.fire('keydown', ev);
    return ev;
  }
  const drain = () => { const a = actions.slice(); actions.length = 0; return a; };
  const reset = () => { I.clear(); drain(); };

  // --- queue semantics ---
  reset();
  press('ArrowUp');
  eq('input: ArrowUp queues up', I.popDirection('right'), 'up');
  eq('input: queue empty after pop', I.popDirection('right'), null);

  reset();
  press('ArrowLeft');
  eq('input: reversal (left while heading right) is rejected', I.popDirection('right'), null);
  reset();
  press('ArrowRight');
  eq('input: duplicate of the current heading is ignored', I.popDirection('right'), null);

  reset();
  press('ArrowUp'); press('ArrowLeft'); press('ArrowDown');
  eq('input: queue holds 2; the 3rd input is dropped (1st pop)', I.popDirection('right'), 'up');
  eq('input: queue holds 2; the 3rd input replaces the 2nd slot (2nd pop)', I.popDirection('left'), 'down');
  eq('input: queue holds 2; the 3rd input replaces the 2nd slot (nothing left)', I.popDirection('down'), null);

  reset();
  press('ArrowUp'); press('ArrowUp'); press('ArrowLeft');
  eq('input: consecutive duplicates collapse (1st)', I.popDirection('right'), 'up');
  eq('input: consecutive duplicates collapse, so the 2nd distinct key still fits', I.popDirection('up'), 'left');

  reset();
  press('ArrowUp'); press('ArrowDown');
  eq('input: pop skips an invalid entry — [up, down] while heading right → up', I.popDirection('right'), 'up');
  eq('input: …then down is a reversal of up → null (consumed)', I.popDirection('up'), null);

  reset();
  press('ArrowLeft'); press('ArrowUp');
  eq('input: pops until valid — [left, up] heading right → up', I.popDirection('right'), 'up');

  reset();
  press('ArrowUp'); press('ArrowRight');
  eq('input: popDirection(current) rejects only current + opposite — [up, right] heading up → right', I.popDirection('up'), 'right');

  // takeLatest
  reset();
  press('ArrowUp'); press('ArrowLeft');
  eq('input.takeLatest: latest valid (left is a reversal of right, so up)', I.takeLatest('right'), 'up');
  eq('input.takeLatest: clears the queue', I.popDirection('down'), null);
  reset();
  press('ArrowUp'); press('ArrowRight');
  eq('input.takeLatest: most recent valid wins', I.takeLatest('down'), 'right');
  reset();
  press('ArrowLeft');
  eq('input.takeLatest: none valid → null', I.takeLatest('right'), null);
  eq('input.takeLatest: …and the queue is still cleared', I.popDirection('up'), null);
  reset();
  eq('input.takeLatest: empty queue → null', I.takeLatest('up'), null);

  // clear
  press('ArrowUp'); press('ArrowLeft'); I.clear();
  eq('input.clear: empties the queue', I.popDirection('down'), null);

  // WASD, case-insensitive
  reset();
  press('w'); press('A');
  eq('input: w → up', I.popDirection('right'), 'up');
  eq('input: A (shifted/caps) → left', I.popDirection('up'), 'left');
  drain();
  press('S'); eq('input: S → down', I.popDirection('right'), 'down');
  press('d'); eq('input: d → right', I.popDirection('down'), 'right');
  reset();

  // S and D are movement AND actions
  press('s');
  eq('input: s emits action settings', drain(), ['settings']);
  eq('input: s also queued down', I.popDirection('right'), 'down');
  press('D');
  eq('input: D emits action download', drain(), ['download']);
  eq('input: D also queued right', I.popDirection('up'), 'right');
  press('w');
  eq('input: w emits no action', drain(), []);
  press('ArrowUp');
  eq('input: arrows emit no action', drain(), []);
  reset();

  // action map
  const map = [['p', 'pause'], ['P', 'pause'], ['Escape', 'back'], ['m', 'mute'], ['M', 'mute'],
    ['Enter', 'confirm'], ['r', 'restart'], ['R', 'restart'], ['h', 'help'], ['H', 'help'], ['q', 'title'], ['Q', 'title'],
    ['c', 'copySeed'], ['C', 'copySeed']];
  for (const [k, a] of map) { press(k); eq('input: ' + JSON.stringify(k) + ' → ' + a, drain(), [a]); }
  reset();

  // handler receives the event
  let gotEvent = null; I.onAction((a, e) => { gotEvent = e; });
  const evp = press('p');
  check('input: handler receives (action, event)', gotEvent === evp);
  drain();

  // preventDefault
  for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'p', 'Escape', 'm', 'Enter', 'r', 's', 'h', 'q', 'd', 'c', 'w', 'a']) {
    check('input: preventDefault on ' + JSON.stringify(k), press(k).defaultPrevented === true);
  }
  reset();
  eq('input: Space confirms (dismisses lesson cards)', (press(' '), drain()), ['confirm']);
  reset();
  for (const k of ['x', 'F5', 'Tab', 'Shift', 'Backspace', 'z', '[', ']', 'F12']) {
    const ev = press(k);
    check('input: unmapped key ' + JSON.stringify(k) + ' is left alone', ev.defaultPrevented === false && drain().length === 0);
  }

  // key repeat
  reset();
  press('1', { repeat: true }); press('2', { repeat: true });
  eq('input: repeat is ignored for 1 and 2', drain(), []);
  reset();
  press('p', { repeat: true }); press('r', { repeat: true }); press('Enter', { repeat: true });
  eq('input: repeat does not re-fire p / r / Enter either', drain(), []);
  press('ArrowUp', { repeat: true });
  eq('input: repeat is allowed for arrows', I.popDirection('right'), 'up');
  press('s', { repeat: true });
  eq('input: repeated s still moves…', I.popDirection('right'), 'down');
  eq('input: …but does not re-fire settings', drain(), []);
  reset();

  // modifier combos
  for (const [label, o] of [['ctrl', { ctrl: true }], ['meta', { meta: true }], ['alt', { alt: true }]]) {
    for (const k of ['p', 'r', 's', '1', 'ArrowUp', 'Enter', ' ']) {
      const ev = press(k, o);
      check('input: ' + label + '+' + JSON.stringify(k) + ' is ignored (no action, no queue, no preventDefault)',
        ev.defaultPrevented === false && drain().length === 0 && I.popDirection('x') === null);
    }
  }
  press('P', { shift: true });
  eq('input: Shift alone does not block letters', drain(), ['pause']);
  reset();
  press('p', { composing: true });
  eq('input: IME composition is ignored', drain(), []);

  // editable targets
  for (const t of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true },
    { tagName: 'DIV', attrs: { contenteditable: 'true' }, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; } },
    { tagName: 'DIV', attrs: { contenteditable: '' }, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; } }]) {
    for (const k of ['p', 'ArrowUp', 's', 'Enter', ' ', '1']) {
      const ev = press(k, { target: t });
      check('input: ignores ' + k + ' in ' + t.tagName + (t.isContentEditable || t.attrs ? ' (contenteditable)' : ''),
        ev.defaultPrevented === false && drain().length === 0 && I.popDirection('x') === null);
    }
  }
  const notEditable = { tagName: 'DIV', attrs: { contenteditable: 'false' }, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; } };
  press('p', { target: notEditable });
  eq('input: contenteditable="false" is not editable', drain(), ['pause']);
  reset();

  // Enter / Space on buttons
  const btn = { tagName: 'BUTTON' };
  let ev = press('Enter', { target: btn });
  check('input: Enter on a <button> is left to the native click', ev.defaultPrevented === false && drain().length === 0);
  ev = press(' ', { target: btn });
  check('input: Space on a <button> is left to the native click', ev.defaultPrevented === false && drain().length === 0);
  ev = press('p', { target: btn });
  eq('input: other keys still work with a button focused', drain(), ['pause']);
  press('ArrowUp', { target: btn });
  eq('input: arrows still queue with a button focused', I.popDirection('right'), 'up');
  ev = press('Enter', { target: { tagName: 'A', getAttribute: k => (k === 'href' ? '#' : null) } });
  check('input: Enter on a link is left to the native click', ev.defaultPrevented === false && drain().length === 0);
  ev = press('Enter', { target: { tagName: 'DIV' } });
  check('input: Enter elsewhere → confirm + preventDefault', ev.defaultPrevented === true && drain().join() === 'confirm');
  ev = press(' ', { target: { tagName: 'DIV' } });
  check('input: Space elsewhere → confirm + preventDefault', ev.defaultPrevented === true && drain().join() === 'confirm');
  reset();

  // layouts
  press('&', { code: 'Digit1' });
  eq('input: AZERTY unshifted digit row falls back to e.code → answer1', drain(), ['answer1']);
  press('!', { code: 'Digit1', shift: true });
  eq('input: Shift+1 on QWERTY (e.key "!") is not a game key', drain(), []);
  press('ы', { code: 'KeyS' });
  eq('input: Cyrillic layout falls back to e.code (KeyS → settings)', drain(), ['settings']);
  eq('input: …and S still moves down', I.popDirection('right'), 'down');
  reset();

  // multiple handlers / dedupe
  const calls = [];
  const h1 = a => calls.push('h1:' + a);
  I.onAction(h1); I.onAction(h1);
  press('m');
  eq('input.onAction: several handlers allowed, the same fn twice is a no-op', calls, ['h1:mute']);
  I.onAction(null);
  press('m');
  check('input.onAction: non-function ignored', true);
  reset();

  // depth follows CONFIG
  check('input: queue depth comes from CONFIG.snake.inputQueueDepth (2)', CS.CONFIG.snake.inputQueueDepth === 2);
})();

// ---------- share card ----------
(function testShareCard() {
  const env = makeEnv();
  const { CS } = env;

  const ledgers = ['JAN', 'FEB', 'MAR', 'APR'].map((m, i) => ({ month: m, monthIndex: i, netUSD: [41200, 33800, 52800, 47000][i], budgetUSD: 75000 }));
  const victory = {
    victory: true, seed: 48213, reason: null, reasonLine: '', points: 24310, savingsUSD: 243100, monthIndex: 11, month: 'DEC', monthsCompleted: 12,
    forecast: 41, peakForecast: 78, wastePct: 14, bodyLength: 57, donut: [],
    agents: { sonnet: { launches: 9, tokensSpent: 270, savingsPts: 1110, savingsUSD: 11100, pointsPerToken: 1110 / 270 },
      opus: { launches: 4, tokensSpent: 400, savingsPts: 3840, savingsUSD: 38400, pointsPerToken: 9.6 } },
    efficiencySentence: 'Opus cost 3.3× more Tokens per launch and returned 2.3× the Savings per Token.',
    grade: 'A', ledgers, annual: { spendUSD: 498640, savingsUSD: 243100, wastePct: 14, best: { month: 'FEB', netUSD: 31200 }, worst: { month: 'AUG', netUSD: 52800 } },
    leaderboard: [], qualifies: true,
  };
  const gameOver = Object.assign({}, victory, { victory: false, grade: null, annual: null, reason: 'BUDGET BREACHED', month: 'APR', monthIndex: 3,
    agents: { sonnet: victory.agents.sonnet, opus: { launches: 0, tokensSpent: 0, savingsPts: 0, savingsUSD: 0, pointsPerToken: null } } });
  const bare = { agents: { sonnet: { launches: 0, tokensSpent: 0, savingsPts: 0, savingsUSD: 0, pointsPerToken: null }, opus: { launches: 0, tokensSpent: 0, savingsPts: 0, savingsUSD: 0, pointsPerToken: null } },
    grade: null, annual: null, ledgers: [], month: 'JAN', seed: 1 };

  function run(stats) {
    env.ctxLog.texts.length = 0;
    const canvas = CS.shareCard.render(stats);
    return { canvas, texts: env.ctxLog.texts.map(x => x.t), raw: env.ctxLog.texts.slice(), fonts: env.ctxLog.fonts.slice() };
  }
  const px = f => +/(\d+(?:\.\d+)?)px/.exec(f)[1];

  let r = run(victory);
  eq('shareCard: canvas is 1200 wide', r.canvas.width, 1200);
  eq('shareCard: canvas is 630 high', r.canvas.height, 630);
  const all = r.texts.join('\n');
  for (const needle of ['COST SNAKE', 'Annual FinOps Report', 'WHAT I LEARNED', 'ANNUAL SPEND', 'SAVINGS', 'WASTE SHARE', 'BEST MONTH', 'WORST MONTH',
    '$498,640', '$243,100', '14%', 'FEB', 'AUG', 'seed 48213', 'A', 'Built with', 'narrates.']) {
    check('shareCard(victory): draws ' + JSON.stringify(needle), all.indexOf(needle) !== -1);
  }
  check('shareCard: every font is >= 12 px', r.fonts.every(f => px(f) >= 12), r.fonts.filter(f => px(f) < 12).join(' | '));
  check('shareCard: fonts come from the token stacks', r.raw.every(t => /Cascadia|Segoe|system-ui|monospace|sans-serif/.test(t.font)));
  check('shareCard(victory): no "Month reached" caption', all.indexOf('Month reached') === -1);
  const credits = r.texts.filter(t => /Built with Claude|Opus|Sonnet|orchestrated|subagents|narrates|·/.test(t)).join('');
  check('shareCard: footer copy is complete', credits.indexOf('Built with Claude · Opus orchestrated · Sonnet subagents · Sonnet narrates.') !== -1, credits);

  r = run(gameOver);
  const g = r.texts.join('\n');
  check('shareCard(game over): "Month reached:" stamp and APR', g.indexOf('Month reached:') !== -1 && r.texts.includes('APR'));
  check('shareCard(game over): reason shown', g.indexOf('BUDGET BREACHED') !== -1);
  check('shareCard(game over): spend derived from ledgers ($174,800)', g.indexOf('$174,800') !== -1, g);
  check('shareCard(game over): best/worst derived from ledgers (FEB / MAR)', r.texts.includes('FEB') && r.texts.includes('MAR'));
  check('shareCard(game over): savings falls back to stats.savingsUSD', g.indexOf('$243,100') !== -1);
  check('shareCard(game over): fonts >= 12 px', r.fonts.every(f => px(f) >= 12));

  r = run(bare);
  const b = r.texts.join('\n');
  check('shareCard(bare): renders without throwing, dashes for unknowns', r.texts.filter(t => t === '—').length >= 5, String(r.texts.filter(t => t === '—').length));
  check('shareCard(bare): fonts >= 12 px', r.fonts.every(f => px(f) >= 12));
  for (const odd of [undefined, null, {}, { agents: null, annual: 5, ledgers: 'x' }, { grade: 'S', agents: { sonnet: null } }]) {
    let threw = null;
    try { CS.shareCard.render(odd); } catch (e) { threw = e; }
    check('shareCard: render(' + JSON.stringify(odd) + ') does not throw', threw === null, threw && threw.message);
  }
  for (const grade of ['S', 'A', 'B', 'C']) { r = run(Object.assign({}, victory, { grade })); check('shareCard: grade ' + grade + ' stamp drawn', r.texts.includes(grade)); }

  // download
  const canvas = CS.shareCard.render(victory);
  env.clicks.length = 0;
  CS.shareCard.download(canvas, 'cost-snake-report-48213.png');
  eq('download: toBlob asked for image/png', env.urls.blobType, 'image/png');
  eq('download: one object URL created from the blob', env.urls.created.length, 1);
  eq('download: <a download> clicked once with the file name', env.clicks.map(c => c.download), ['cost-snake-report-48213.png']);
  eq('download: href is the object URL', env.clicks[0].href, 'blob:stub/1');
  eq('download: not revoked before the click is processed', env.urls.revoked.length, 0);
  env.timers.forEach(t => t.fn());
  eq('download: object URL revoked afterwards', env.urls.revoked, ['blob:stub/1']);
  CS.shareCard.download(canvas, 'noext');
  eq('download: missing extension gets .png', env.clicks[1].download, 'noext.png');
  CS.shareCard.download(canvas);
  eq('download: default file name', env.clicks[2].download, 'cost-snake-report.png');
  // toBlob returning null falls back to a data URL
  const c2 = CS.shareCard.render(victory); c2.toBlob = cb => cb(null); c2.toDataURL = () => 'data:image/png;base64,AAAA';
  CS.shareCard.download(c2, 'x.png');
  eq('download: null blob falls back to a data URL', env.clicks[3].href, 'data:image/png;base64,AAAA');
})();

// ---------- debug ----------
(function testDebug() {
  // disabled
  let env = makeEnv({ search: '' });
  env.CS.main = { debug: { nextMonth() { throw new Error('should not run'); } } };
  env.CS.state.current = env.CS.state.create(5);
  env.CS.debug.init(env.CS.state.current);
  eq('debug (off): no overlay element', env.appended.length, 0);
  eq('debug (off): no keydown listener', (env.listeners.keydown || []).length, 0);
  eq('debug (off): no rAF loop', env.rafQueue.length, 0);
  env = makeEnv({ search: '?debug=0' });
  env.CS.debug.init({});
  eq('debug (?debug=0): still off', env.appended.length, 0);

  // enabled
  env = makeEnv({ search: '?debug=1' });
  const { CS } = env;
  const calls = [];
  CS.main = { debug: {} };
  for (const n of ['nextMonth', 'prevMonth', 'startBoss', 'addForecast', 'spawn', 'kill']) CS.main.debug[n] = (...a) => calls.push([n].concat(a));
  CS.state.current = CS.state.create(48213);
  CS.state.current.screen = 'PLAY';
  CS.debug.init(CS.state.current);
  CS.debug.init(CS.state.current);
  eq('debug: one overlay element even if init is called twice', env.appended.length, 1);
  eq('debug: one keydown listener', (env.listeners.keydown || []).length, 1);
  const el = env.appended[0];
  check('debug: overlay is fixed, top-left, pointer-events none, above the HUD (z >= 3)',
    /position:fixed/.test(el.style.cssText) && /top:/.test(el.style.cssText) && /left:/.test(el.style.cssText) &&
    /pointer-events:none/.test(el.style.cssText) && +/z-index:(\d+)/.exec(el.style.cssText)[1] > 2);
  check('debug: overlay uses the mono token and no hex colors', /var\(--font-mono\)/.test(el.style.cssText) && !/#[0-9a-f]{3,6}/i.test(el.style.cssText));
  check('debug: overlay text shows tick / forecast / ceiling / items / seed',
    /tick 150 ms/.test(el.textContent) && /forecast 20\.0%/.test(el.textContent) && /ceiling row 2/.test(el.textContent) &&
    /items 0/.test(el.textContent) && /seed 48213/.test(el.textContent), el.textContent);

  // step the rAF loop: 60 fps over a second
  let t = 1000;
  for (let i = 0; i < 90; i++) { const q = env.rafQueue.splice(0); t += 1000 / 60; q.forEach(fn => fn(t)); }
  check('debug: fps measured from its own rAF loop (~60)', /fps (5\d|6\d)\b/.test(el.textContent), el.textContent);

  // main replaces the state object on a new run: the overlay must follow CS.state.current
  const next = CS.state.create(777);
  next.month.index = 3; next.forecast.value = 58.04; next.items.push({}, {}, {}, {}, {}); next.ceiling.row = 6; next.ceiling.current = 5.5; next.ceiling.target = 7;
  CS.state.current = next;
  env.rafQueue.splice(0).forEach(fn => fn(t += 16));
  check('debug: reads CS.state.current every frame (new state object)', /seed 777/.test(el.textContent) && /tick 126 ms/.test(el.textContent) &&
    /forecast 58\.0%/.test(el.textContent) && /ceiling row 6/.test(el.textContent) && /items 5/.test(el.textContent), el.textContent);
  eq('debug: rAF keeps rescheduling', env.rafQueue.length, 1);

  // hotkeys
  const key = (k, o) => { o = o || {}; env.fire('keydown', { key: k, repeat: !!o.repeat, shiftKey: !!o.shift, ctrlKey: !!o.ctrl, metaKey: !!o.meta, altKey: !!o.alt, target: o.target || { tagName: 'BODY' } }); };
  const take = () => calls.splice(0);
  key(']'); eq('debug: ] → nextMonth()', take(), [['nextMonth', undefined]]);
  key('['); eq('debug: [ → prevMonth()', take(), [['prevMonth', undefined]]);
  key('b'); eq('debug: b → startBoss()', take(), [['startBoss', undefined]]);
  key('B'); eq('debug: B → startBoss()', take(), [['startBoss', undefined]]);
  key('f'); eq('debug: f → addForecast(10)', take(), [['addForecast', 10]]);
  key('F', { shift: true }); eq('debug: Shift+F → addForecast(-10)', take(), [['addForecast', -10]]);
  key('g'); eq("debug: g → spawn('gpu_cluster')", take(), [['spawn', 'gpu_cluster']]);
  key('k'); eq('debug: k → kill()', take(), [['kill', undefined]]);
  key('x'); key('p'); key('1');
  eq('debug: unrelated keys do nothing', take(), []);
  key('t', { target: { tagName: 'INPUT' } }); key('f', { target: { tagName: 'TEXTAREA' } }); key('k', { target: { tagName: 'DIV', isContentEditable: true } });
  eq('debug: ignores editable targets', take(), []);
  key('f', { ctrl: true }); key('k', { meta: true }); key('t', { alt: true });
  eq('debug: ignores Ctrl/Meta/Alt combos (browser shortcuts)', take(), []);
  key('t', { repeat: true });
  eq('debug: ignores key repeat', take(), []);

  // guard: CS.main / CS.main.debug missing
  CS.main = undefined;
  let threw = null; try { key(']'); key('k'); } catch (e) { threw = e; }
  check('debug: no CS.main → hotkeys are silently ignored', threw === null);
  CS.main = {};
  threw = null; try { key(']'); } catch (e) { threw = e; }
  check('debug: no CS.main.debug → hotkeys are silently ignored', threw === null);
})();

console.log((failed ? 'FAILED' : 'OK') + ': ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
