/* S4 self-test: node test/s4/run.js
   Loads 00-namespace, 01-config, 06-persistence, 07-content and 16-narrator into fresh Node vm contexts
   with a mocked fetch / AbortController / localStorage / clock, and checks the S4 contract and SPEC 9-10. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src', 'js');
const FILES = ['00-namespace.js', '01-config.js', '06-persistence.js', '07-content.js', '16-narrator.js'];
const SECRET = 'sk-ant-api03-SECRET-KEY-do-not-leak-0123456789';

let passed = 0, failed = 0, section = '';
const notes = [];
function group(name) { section = name; console.log('\n# ' + name); }
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok   ' + msg); } else { failed++; console.log('  FAIL ' + section + ' :: ' + msg); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function eq(actual, expected, msg) {
  const good = same(actual, expected);
  ok(good, good ? msg : msg + '  (got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) + ')');
}
const flush = () => new Promise(r => setImmediate(r));

/* ---------------- environment ---------------- */
function makeEnv(opts = {}) {
  const env = { calls: [], controllers: [], consoleCalls: [], clock: { t: 5000000, timers: [], seq: 0 }, plan: null };
  const sb = {};
  sb.window = sb;
  sb.addEventListener = () => {};
  sb.console = {};
  ['log', 'info', 'warn', 'error', 'debug', 'trace'].forEach(k => { sb.console[k] = (...a) => env.consoleCalls.push([k, a]); });
  sb.__t = () => env.clock.t;

  if (opts.realTimers) {
    sb.setTimeout = setTimeout; sb.clearTimeout = clearTimeout;
  } else {
    sb.setTimeout = (fn, ms) => { const id = ++env.clock.seq; env.clock.timers.push({ id, at: env.clock.t + (ms || 0), fn }); return id; };
    sb.clearTimeout = id => { env.clock.timers = env.clock.timers.filter(x => x.id !== id); };
  }
  sb.AbortController = class extends AbortController { constructor() { super(); env.controllers.push(this); } };

  const mem = new Map();
  env.store = mem;
  const fakeLS = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: k => { mem.delete(k); },
  };
  if (opts.ls === 'throwGet') Object.defineProperty(sb, 'localStorage', { get() { throw new Error('SecurityError'); } });
  else if (opts.ls === 'throwSet') sb.localStorage = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
  else if (opts.ls === 'throwGetItem') sb.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  else if (opts.ls === 'none') { /* window.localStorage stays undefined */ }
  else sb.localStorage = fakeLS;

  if (opts.noFetch) sb.fetch = undefined;
  else {
    sb.fetch = function (url, init) {
      const call = { url, init, body: init && typeof init.body === 'string' ? JSON.parse(init.body) : null };
      env.calls.push(call);
      if (opts.fetchThrowsSync) throw new Error('sync boom');
      return env.plan(url, init, call);
    };
  }
  env.ctx = vm.createContext(sb);
  vm.runInContext('Date.now = function () { return window.__t(); };', env.ctx);
  for (const f of (opts.files || FILES)) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), env.ctx, { filename: f });
  env.sb = sb;
  env.CS = sb.CS;
  env.advance = async ms => {
    const target = env.clock.t + ms;
    await flush();
    for (;;) {
      env.clock.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = env.clock.timers[0];
      if (!next || next.at > target) break;
      env.clock.timers.shift();
      env.clock.t = next.at;
      next.fn();
      await flush();
    }
    env.clock.t = target;
    await flush();
  };
  return env;
}

/* settled-state probe: has this promise resolved yet? */
function track(p) { const s = { done: false, value: undefined, error: undefined }; p.then(v => { s.done = true; s.value = v; }, e => { s.done = true; s.error = e; }); return s; }

/* ---------------- fetch plans ---------------- */
const respond = (status, json) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(json) });
const good = text => respond(200, { stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const hang = init => new Promise((_, reject) => {
  const fail = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
  if (init.signal.aborted) fail(); else init.signal.addEventListener('abort', fail, { once: true });
});

const CTX = {
  event: 'month_end', month: 'APR', monthIndex: 3, savingsUSD: 12340, forecastPct: 58, peakForecastPct: 71,
  wastePct: 23, bodyLength: 19, reason: null,
  invoice: { netUSD: 40650, budgetUSD: 75000, ratio: 0.54, momPct: 6.2 },
  agents: { sonnet: { launches: 3, tokens: 90, savingsPts: 370 }, opus: { launches: 1, tokens: 100, savingsPts: 960 } },
  boss: null, grade: null,
};
const ctxOf = (event, extra) => Object.assign({}, CTX, { event }, extra || {});

/* ---------------- reference copies of SPEC text, typed independently of the source ---------------- */
const SPEC = fs.readFileSync(path.join(ROOT, 'SPEC.md'), 'utf8');
const SPEC_SYSTEM = (SPEC.match(/### 9\.3[^\n]*\n\n> (You are the CFO[^\n]*)\n/) || [])[1];

const REF = {
  breached: ["The ceiling didn't move. You did.", 'Forecast at {forecast}%. Finance has stopped calling it a forecast.', 'We budgeted for growth. We did not budget for this.', "I've seen bills like this. Usually right before a reorg.", "The cloud's elasticity goes both ways, apparently.", '{month}, and the budget line found you first.'],
  audit: ['Nothing gets past the auditors. Especially not your own tail.', "Tagged or untagged, it doesn't matter when you're in the wall.", 'The audit took one look and closed the laptop.', 'You saved {savings}. The wall saved itself.', 'A clean exit, if by clean you mean sudden.', 'Infra down, spend up, quarter over.'],
  good: ["Finance is mildly impressed. Don't let it go to your forecast.", "Under budget in {month}. I'll allow a modest celebration, no catering.", 'Waste at {waste}%. Somebody has been reading the dashboards.', "The first invoice I've enjoyed opening since 2019."],
  bad: ['{waste}% waste. We are paying rent on servers nobody lives in.', 'This invoice has more line items than our product has features.', "I don't need the breakdown. I can hear the bill from here.", "If untagged resources were revenue, we'd be public by now."],
  boss: ['The NAT Gateway Beast is down. Per-GB processing fees everywhere are in mourning.', 'Hydra contained. Lifecycle policies: the sequel nobody asked for and everyone needed.', 'You defeated a billing anomaly. Put it on your résumé, not on the invoice.'],
  victory: ['Twelve months, {savings} saved. Take the rest of the fiscal year off, metaphorically.', "Grade {grade}. I'm telling the board it was my idea.", "A whole year under the ceiling. I'd frame this invoice if framing weren't an expense.", 'You optimized the cloud. Now do the office snacks.'],
};
const fillRef = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => v[k]);

/* ======================================================================= */
async function main() {
  /* ---------- static source checks ---------- */
  group('static source checks');
  const srcs = {};
  for (const f of ['06-persistence.js', '07-content.js', '16-narrator.js']) srcs[f] = fs.readFileSync(path.join(SRC, f), 'utf8');
  for (const f of Object.keys(srcs)) {
    const s = srcs[f];
    ok(!/console\./.test(s), f + ': no console.* calls');
    ok(!s.includes('</script>'), f + ': no literal </script>');
    ok(!/TODO|FIXME|XXX/.test(s), f + ': no TODO/FIXME');
    ok(!/\bimport\s|\bexport\s|require\(/.test(s), f + ': no ES module syntax');
    ok(!/\?\?=|\|\|=|&&=|replaceAll|\.at\(|#\w+\s*[=;(]/.test(s), f + ': nothing newer than ES2020 (spot check)');
    ok(!/\b(sessionStorage|document\.cookie|XMLHttpRequest|WebSocket|sendBeacon|indexedDB)\b/.test(s), f + ': no other storage / network APIs');
  }
  ok(!/\bfetch\s*\(/.test(srcs['06-persistence.js']) && !/\bfetch\s*\(/.test(srcs['07-content.js']), 'fetch appears only in 16-narrator.js');
  ok(!/localStorage|sessionStorage|document\.|location|history\./.test(srcs['16-narrator.js']), 'narrator never touches storage, DOM or location');
  ok(!/https?:\/\//.test(srcs['16-narrator.js']), 'narrator has no URL literal (endpoint comes from CONFIG.narrator)');
  ok(!/claude-(sonnet|opus)-/.test(srcs['16-narrator.js']), 'narrator has no model-id literal (ids come from CONFIG.narrator)');
  ok(!/localStorage\.|window\.localStorage/.test(srcs['07-content.js']), 'content never touches storage');
  ok(SPEC_SYSTEM && SPEC_SYSTEM.length > 500, 'SPEC 9.3 persona prompt extracted for comparison');

  /* ---------- persistence ---------- */
  group('persistence: key/value');
  {
    const env = makeEnv();
    const P = env.CS.persist;
    ok(P.set('sound', false) === true, 'set("sound") returns true');
    eq(env.store.get('cs.v1.sound'), 'false', 'stored under cs.v1.sound as JSON');
    eq(P.get('sound', true), false, 'get round-trips false (not replaced by the fallback)');
    P.set('volume', 0.55); eq(P.get('volume', 1), 0.55, 'volume round-trip');
    P.set('motion', 'reduced'); eq(P.get('motion', 'system'), 'reduced', 'motion round-trip');
    P.set('seenHint', true); eq(P.get('seenHint', false), true, 'seenHint round-trip');
    P.set('leaderboard', [{ a: 1 }]); eq(P.get('leaderboard', []), [{ a: 1 }], 'leaderboard (object) round-trip');
    eq(Array.from(env.store.keys()).sort(), ['cs.v1.leaderboard', 'cs.v1.motion', 'cs.v1.seenHint', 'cs.v1.sound', 'cs.v1.volume'], 'storage holds exactly the five cs.v1.* keys');
    eq(P.get('missing', 'fb'), 'fb', 'unknown key returns the fallback');
    eq(P.set('apiKey', SECRET), false, 'set refuses "apiKey"');
    eq(P.set('narratorKey', SECRET), false, 'set refuses "narratorKey"');
    eq(P.set('cs.v1.sound', 1), false, 'set refuses an already-prefixed key');
    eq(P.set('__proto__', 1), false, 'set refuses __proto__');
    eq(P.set('toString', 1), false, 'set refuses toString');
    eq(P.get('apiKey', 'nope'), 'nope', 'get refuses a disallowed key (returns the fallback)');
    eq(P.set('sound', undefined), false, 'set refuses an unserializable value');
    const cyc = {}; cyc.self = cyc;
    eq(P.set('leaderboard', cyc), false, 'set refuses a circular value');
    eq(P.get('sound', 'x'), false, 'a refused write leaves the old value in place');
    env.store.set('cs.v1.volume', '{not json');
    // memory copy wins in this tab, so check corrupt data on a fresh load
    const env2 = makeEnv(); env2.store.set('cs.v1.volume', '{not json');
    eq(env2.CS.persist.get('volume', 0.8), 0.8, 'corrupt JSON in storage falls back');
    env2.store.set('cs.v1.sound', 'true');
    eq(env2.CS.persist.get('sound', false), true, 'a value written by an earlier page load is read back');
  }
  group('persistence: storage failures');
  for (const mode of ['throwGet', 'throwSet', 'throwGetItem', 'none']) {
    const env = makeEnv({ ls: mode });
    const P = env.CS.persist;
    let threw = false, setR, v;
    try { setR = P.set('volume', 0.3); v = P.get('volume', 1); P.get('sound', true); P.leaderboard.load(); P.leaderboard.submit({ initials: 'AAA', savings: 100 }); } catch (e) { threw = true; }
    ok(!threw, 'localStorage ' + mode + ': nothing throws');
    ok(setR === true && v === 0.3, 'localStorage ' + mode + ': in-memory fallback round-trips');
    if (mode !== 'throwGet' && mode !== 'none') eq(P.leaderboard.load().length, 1, 'localStorage ' + mode + ': leaderboard works in memory');
  }

  group('persistence: leaderboard');
  {
    const env = makeEnv();
    const L = env.CS.persist.leaderboard;
    eq(L.load(), [], 'empty board loads []');
    ok(L.qualifies(0) === false && L.qualifies(-5) === false && L.qualifies(NaN) === false && L.qualifies(null) === false && L.qualifies('x') === false, 'qualifies rejects 0, negatives, NaN, null, text');
    ok(L.qualifies(10) === true, 'any positive score qualifies while the board has room');
    const e = (i, s, extra) => Object.assign({ initials: i, savings: s, month: 'APR', grade: null, dateISO: '2026-01-01T00:00:00.000Z', seed: 7 }, extra || {});
    eq(L.submit(e('AAA', 5000)), 1, 'first entry ranks 1');
    eq(L.submit(e('BBB', 9000)), 1, 'higher score takes rank 1');
    eq(L.submit(e('CCC', 7000)), 2, 'middle score ranks 2');
    eq(L.submit(e('DDD', 7000)), 3, 'tie keeps the earlier entry ahead (ranks below CCC)');
    eq(L.submit(e('EEE', 1000)), 5, 'fifth entry ranks 5');
    eq(L.load().map(x => x.initials), ['BBB', 'CCC', 'DDD', 'AAA', 'EEE'], 'board order is desc by savings, ties by age');
    ok(L.qualifies(1000) === false, 'full board: equal to the lowest does not qualify (tie keeps earlier)');
    ok(L.qualifies(999) === false, 'full board: below the lowest does not qualify');
    ok(L.qualifies(1010) === true, 'full board: above the lowest qualifies');
    eq(L.submit(e('FFF', 1000)), null, 'tie with the lowest on a full board returns null');
    eq(L.submit(e('GGG', 500)), null, 'below the lowest on a full board returns null');
    eq(L.load().length, 5, 'board never exceeds 5');
    eq(L.submit(e('HHH', 6000)), 4, 'a mid score displaces the lowest');
    eq(L.load().map(x => x.initials), ['BBB', 'CCC', 'DDD', 'HHH', 'AAA'], 'EEE was pushed off the board');
    eq(L.submit(e('III', 9000)), 2, 'equal to the top score ranks 2 (earlier entry stays first)');
    eq(L.load().map(x => x.initials), ['BBB', 'III', 'CCC', 'DDD', 'HHH'], 'order after pushing AAA off');
    eq(L.submit(e('ZZZ', 0)), null, 'zero-savings submit is rejected');
    eq(L.submit(null), null, 'null entry is rejected');
    eq(L.submit({ initials: 'AB' }), null, 'entry without savings is rejected');
    const top = L.load();
    top[0].savings = 1; top.pop();
    eq(L.load()[0].savings, 9000, 'load() returns copies: mutating them does not change the board');
    // normalization
    const env2 = makeEnv(); const L2 = env2.CS.persist.leaderboard;
    L2.submit({ initials: 'a?c', savings: 1234.4, month: 'DEC', grade: 'Q', seed: 5 });
    const r = L2.load()[0];
    ok(r.initials === 'AC-' && r.savings === 1234 && r.grade === null && r.month === 'DEC' && r.seed === 5 && /^\d{4}-/.test(r.dateISO), 'entry normalized: initials upper-cased and padded to 3, savings rounded, bad grade -> null, dateISO filled');
    const r2 = L2.submit({ initials: 'toolong', savings: 2000, grade: 'S' });
    eq(r2, 1, 'second entry ranks 1'); eq(L2.load()[0].initials, 'TOO', 'initials cut to 3 characters'); eq(L2.load()[0].grade, 'S', 'valid grade kept');
    // corrupt stored data
    const env3 = makeEnv();
    env3.store.set('cs.v1.leaderboard', JSON.stringify([{ initials: 'OK1', savings: 50 }, { initials: 'BAD' }, null, 7, { savings: 'x' }, { initials: 'TOP', savings: 80 }]));
    eq(env3.CS.persist.leaderboard.load().map(x => x.initials), ['TOP', 'OK1'], 'corrupt entries are dropped, the rest sorted');
    env3.store.set('cs.v1.leaderboard', '"string"');
    const env4 = makeEnv(); env4.store.set('cs.v1.leaderboard', '"string"');
    eq(env4.CS.persist.leaderboard.load(), [], 'non-array stored value loads as []');
    const env5 = makeEnv();
    const many = []; for (let i = 0; i < 9; i++) many.push({ initials: 'A' + i, savings: 100 * (i + 1) });
    env5.store.set('cs.v1.leaderboard', JSON.stringify(many));
    eq(env5.CS.persist.leaderboard.load().length, 5, 'an oversized stored board is cut to 5');
    eq(env5.CS.persist.leaderboard.load()[0].savings, 900, 'oversized stored board keeps the best 5');
  }

  /* ---------- content ---------- */
  group('content: tips');
  {
    const env = makeEnv(); const C = env.CS.content; const items = Object.keys(env.CS.CONFIG.items);
    ok(items.includes('data_charge'), 'CONFIG.items includes data_charge (' + items.length + ' ids)');
    const tooLong = [];
    for (const id of items) {
      const first = C.tip(id);
      ok(typeof first === 'string' && first.length > 0, 'tip(' + id + ') is a non-empty string');
      const seen = [first];
      for (let i = 0; i < 12; i++) seen.push(C.tip(id));
      const n = new Set(seen).size;
      ok(n >= 1 && seen[n] === first && seen[0] === seen[n], 'tip(' + id + ') rotates through ' + n + ' tip(s) and wraps');
      new Set(seen).forEach(t => { if (t.length > 72) tooLong.push(id + ' (' + t.length + '): ' + t); });
    }
    const dc = new Set(Array.from({ length: 6 }, () => C.tip('data_charge')));
    ok(dc.size >= 2 && Array.from(dc).every(t => /NAT|endpoint/i.test(t)), 'data_charge has >=2 NAT / VPC endpoint tips');
    ok(C.tip('definitely_not_an_item').length > 0, 'unknown id still returns a non-empty string');
    ok(C.tip(undefined).length > 0 && C.tip(null).length > 0, 'undefined / null id do not throw');
    const sp = new Set(Array.from({ length: 6 }, () => C.tip('savings_plan')));
    eq(Array.from(sp).sort(), ['Commit to your steady baseline in $/hour; leave the spikes on-demand.', 'Compute Savings Plans cut up to 66% vs on-demand, any instance family.', "Compute Savings Plans follow usage across regions and families. RIs don't."].sort(), 'savings_plan tips match SPEC 10 exactly');
    if (tooLong.length) notes.push('tips over 72 chars (SPEC says max 72, text copied verbatim): ' + tooLong.join(' | '));
    console.log('  info tips over 72 chars: ' + tooLong.length + (tooLong.length ? '\n       ' + tooLong.join('\n       ') : ''));
  }

  group('content: verdict');
  {
    const env = makeEnv(); const C = env.CS.content;
    const names = env.CS.CONFIG.economy.tierNames;
    const cases = [[-1, 'excellent'], [0, 'excellent'], [0.5999, 'excellent'], [0.6, 'good'], [0.8499, 'good'], [0.85, 'fair'], [0.9999, 'fair'], [1, 'bad'], [1.1999, 'bad'], [1.2, 'disaster'], [9, 'disaster'], [Infinity, 'disaster'], [NaN, 'bad']];
    for (const [ratio, tier] of cases) {
      const v = C.verdict(ratio);
      ok(v.tier === tier && names.includes(v.tier) && typeof v.text === 'string' && v.text.length > 0, 'verdict(' + ratio + ') -> ' + v.tier + ' (want ' + tier + ')');
    }
    const REFV = { excellent: ['Finance is mildly impressed.', 'Approved without a meeting.'], good: ['Acceptable. Nobody will mention it, which is the goal.', 'Within budget. The CFO nodded once.'], fair: ['Reviewed. A follow-up meeting has been scheduled.', 'Within budget, barely. The forecast is watching.'], bad: ['Over budget. Please explain line 4.', 'Flagged by Finance. Reply-all incoming.'], disaster: ['Escalated. The board has questions.', 'Finance printed this one out. On purpose.'] };
    const e2 = makeEnv(); const C2 = e2.CS.content;
    const ratios = { excellent: 0.1, good: 0.7, fair: 0.9, bad: 1.1, disaster: 2 };
    for (const tier of names) {
      const t = [0, 1, 2, 3].map(() => C2.verdict(ratios[tier]).text);
      eq(t, [REFV[tier][0], REFV[tier][1], REFV[tier][0], REFV[tier][1]], 'verdict tier ' + tier + ' alternates its two SPEC lines');
    }
  }

  group('content: cfoLine pools and placeholders');
  {
    const fullCtx = { forecastPct: 91, monthIndex: 3, month: 'APR', savingsUSD: 12340, wastePct: 23, grade: 'A' };
    const vals = { forecast: '91', month: 'April', savings: '$12,340', waste: '23', grade: 'A' };
    const pools = [
      ['BUDGET BREACHED', Object.assign({ event: 'game_over', reason: 'BUDGET BREACHED' }, fullCtx), REF.breached],
      ['AUDIT FAILED', Object.assign({ event: 'game_over', reason: 'AUDIT FAILED' }, fullCtx), REF.audit],
      ['month_end good (ratio .84)', Object.assign({ event: 'month_end', reason: null, invoice: { ratio: 0.84 }, boss: null }, fullCtx), REF.good],
      ['month_end bad (ratio .85)', Object.assign({ event: 'month_end', reason: null, invoice: { ratio: 0.85 }, boss: null }, fullCtx), REF.bad],
      ['month_end bad (ratio 1.4)', Object.assign({ event: 'month_end', reason: null, invoice: { ratio: 1.4 }, boss: null }, fullCtx), REF.bad],
      ['month_end boss defeated (good ratio)', Object.assign({ event: 'month_end', reason: null, invoice: { ratio: 0.3 }, boss: { name: 'NAT Gateway Beast', defeated: true, seconds: 41 } }, fullCtx), REF.boss.filter(t => !/Hydra/.test(t))],
      ['month_end boss not defeated, ratio .3', Object.assign({ event: 'month_end', reason: null, invoice: { ratio: 0.3 }, boss: { name: 'NAT Gateway Beast', defeated: false, seconds: 41 } }, fullCtx), REF.good],
      ['victory', Object.assign({ event: 'victory', reason: null, invoice: { ratio: 0.5 }, boss: { name: 'Snapshot Hydra', defeated: true, seconds: 30 } }, fullCtx), REF.victory],
    ];
    for (const [name, ctx, ref] of pools) {
      const env = makeEnv(); const C = env.CS.content;
      const want = new Set(ref.map(t => fillRef(t, vals)));
      const got = new Set();
      let bad = null;
      // history of 5 means a pool with <= 5 lines cycles, so a handful of calls covers every line
      for (let i = 0; i < 400; i++) {
        const line = C.cfoLine(ctx);
        got.add(line);
        if (!want.has(line)) bad = line;
        if (/[{}]/.test(line) || line.length === 0) bad = bad || ('unfilled: ' + line);
      }
      ok(bad === null, name + ': every line is from the right pool with placeholders filled' + (bad ? ' (offender: ' + bad + ')' : ''));
      ok(got.size === want.size, name + ': all ' + want.size + ' lines reachable (saw ' + got.size + ')');
    }
    // specific substitutions
    const env = makeEnv(); const C = env.CS.content;
    const seen = new Set(); for (let i = 0; i < 100; i++) seen.add(C.cfoLine(pools[0][1]));
    ok(seen.has('Forecast at 91%. Finance has stopped calling it a forecast.') && seen.has('April, and the budget line found you first.'), '{forecast} = 91 and {month} = full name April (CONFIG.months[3].full)');
    const seenA = new Set(); for (let i = 0; i < 100; i++) seenA.add(C.cfoLine(pools[1][1]));
    ok(seenA.has('You saved $12,340. The wall saved itself.'), '{savings} uses CS.util.fmtUSD');
    const seenV = new Set(); for (let i = 0; i < 100; i++) seenV.add(C.cfoLine(pools[7][1]));
    ok(seenV.has('Grade A. I\'m telling the board it was my idea.') && seenV.has('Twelve months, $12,340 saved. Take the rest of the fiscal year off, metaphorically.'), '{grade} and {savings} filled on victory');
    const seenB = new Set(); for (let i = 0; i < 100; i++) seenB.add(C.cfoLine(pools[3][1]));
    ok(seenB.has('23% waste. We are paying rent on servers nobody lives in.'), '{waste} filled on the bad pool');
    // month name resolution
    const dec = Object.assign({}, pools[0][1], { monthIndex: 11, month: 'DEC' });
    const s1 = new Set(); for (let i = 0; i < 100; i++) s1.add(C.cfoLine(dec));
    ok(s1.has('December, and the budget line found you first.'), 'monthIndex 11 -> December');
    const abbrOnly = Object.assign({}, pools[0][1], { monthIndex: undefined, month: 'MAR' });
    const s2 = new Set(); for (let i = 0; i < 100; i++) s2.add(C.cfoLine(abbrOnly));
    ok(s2.has('March, and the budget line found you first.'), 'missing monthIndex falls back to the month abbreviation');
    // missing values: templates needing them are skipped, nothing is left unfilled
    const sparse = { event: 'game_over', reason: 'BUDGET BREACHED' };
    let leak = false; const s3 = new Set();
    for (let i = 0; i < 100; i++) { const l = C.cfoLine(sparse); s3.add(l); if (/[{}]/.test(l)) leak = true; }
    ok(!leak && s3.size === 4, 'no data: lines needing {forecast}/{month} are skipped, the other 4 breached lines are used');
    for (const bad of [undefined, null, 'x', 42, {}]) {
      const l = C.cfoLine(bad);
      ok(typeof l === 'string' && l.length > 0 && !/[{}]/.test(l), 'cfoLine(' + JSON.stringify(bad) + ') still returns a clean line');
    }
    // game_over without a known reason -> breached pool; month_end without invoice -> bad pool
    const env2 = makeEnv();
    const noReason = new Set(); for (let i = 0; i < 100; i++) noReason.add(env2.CS.content.cfoLine({ event: 'game_over', reason: null, forecastPct: 91, monthIndex: 3 }));
    ok(Array.from(noReason).every(l => REF.breached.map(t => fillRef(t, vals)).includes(l)), 'game_over with no reason uses the breached pool');
  }

  group('content: cfoLine avoids the last 5 lines');
  {
    const ctxB = { event: 'game_over', reason: 'BUDGET BREACHED', forecastPct: 91, monthIndex: 3 };
    const ctxA = { event: 'game_over', reason: 'AUDIT FAILED', savingsUSD: 5000 };
    // single 6-line pool: only one line is eligible each time, so no repeat within 5
    const env = makeEnv(); const C = env.CS.content;
    const seq = []; for (let i = 0; i < 60; i++) seq.push(C.cfoLine(ctxB));
    let viol = 0; for (let i = 0; i < seq.length; i++) for (let j = Math.max(0, i - 5); j < i; j++) if (seq[i] === seq[j]) viol++;
    ok(viol === 0, 'breached pool: no line repeats within the previous 5 shown');
    // across pools: alternate pools; a line must not repeat within 5 shown, ever (both pools have 6 lines, 12 distinct in total)
    const env2 = makeEnv(); const C2 = env2.CS.content;
    const seq2 = []; for (let i = 0; i < 80; i++) seq2.push(C2.cfoLine(i % 2 ? ctxA : ctxB));
    let viol2 = 0; for (let i = 0; i < seq2.length; i++) for (let j = Math.max(0, i - 5); j < i; j++) if (seq2[i] === seq2[j]) viol2++;
    ok(viol2 === 0, 'mixed pools: no line repeats within the previous 5 shown');
    // history is shared across pools: after 5 breached lines, an identical template from another pool would still be excluded
    // (pools here have no shared templates, so check the converse: history entries age out)
    const env3 = makeEnv(); const C3 = env3.CS.content;
    const boss = { event: 'month_end', invoice: { ratio: 0.3 }, boss: { name: 'x', defeated: true, seconds: 1 }, monthIndex: 5 };
    const b = [C3.cfoLine(boss), C3.cfoLine(boss), C3.cfoLine(boss)];
    ok(new Set(b).size === 3, 'boss pool (3 lines): first 3 calls are all different');
    const b4 = C3.cfoLine(boss);
    ok(b4 === b[0], 'boss pool exhausted: the 4th call reuses the line shown longest ago');
    const b5 = C3.cfoLine(boss);
    ok(b5 === b[1], '...then the next oldest');
  }

  group('content: lore, glossary, how-to');
  {
    const env = makeEnv(); const C = env.CS.content;
    const nat = C.lore('nat_beast'), hyd = C.lore('snapshot_hydra');
    eq(nat.title, 'JUNE — NAT GATEWAY BEAST', 'nat_beast title');
    eq(nat.line, 'Private subnets reach the internet and S3 through the NAT, and it charges per gigabyte.', 'nat_beast line');
    ok(nat.blurb.startsWith('Every byte your private subnets send to the internet passes through the NAT Gateway') && nat.blurb.endsWith('so the traffic never touches the NAT.'), 'nat_beast blurb is the SPEC 10 text');
    eq(hyd.title, 'DECEMBER — SNAPSHOT HYDRA', 'snapshot_hydra title');
    eq(hyd.line, 'Every snapshot you ignore makes two more.', 'snapshot_hydra line');
    ok(hyd.blurb.startsWith('EBS snapshots are incremental, so each one looks cheap.') && hyd.blurb.endsWith('expire what nobody restores.'), 'snapshot_hydra blurb is the SPEC 10 text');
    const bosses = env.CS.CONFIG.months.filter(m => m.boss).map(m => m.boss);
    for (const id of bosses) { const l = C.lore(id); ok(l.title && l.line && l.blurb, 'lore(' + id + ') has title, line and blurb'); }
    const unk = C.lore('nope'); ok(unk.title && unk.line && unk.blurb, 'lore(unknown) still returns non-empty fields');
    const mf = env.CS.CONFIG.months;
    ok(nat.title === mf[5].full.toUpperCase() + ' — ' + env.CS.CONFIG.bosses.nat_beast.name.toUpperCase() && hyd.title === mf[11].full.toUpperCase() + ' — ' + env.CS.CONFIG.bosses.snapshot_hydra.name.toUpperCase(), 'lore titles agree with CONFIG month + boss names');

    ok(Array.isArray(C.glossary) && C.glossary.length === 16, 'glossary has 16 entries');
    eq(C.glossary.map(g => g.term), ['FinOps', 'Spend Forecast', 'Budget Ceiling', 'Savings Plan', 'Reserved Instance', 'Rightsizing', 'Zombie resource', 'Cost allocation tag', 'NAT Gateway', 'Lifecycle policy', 'Spot Instance', 'Token', 'Prompt caching', 'Batch API', 'Rate vs Usage', 'Model routing'], 'glossary terms in order');
    ok(C.glossary.every(g => typeof g.term === 'string' && g.term && typeof g.def === 'string' && g.def.length > 10), 'every glossary entry has term + def');
    ok(Array.isArray(C.howTo) && C.howTo.length === 8 && C.howTo.every(h => h.glyph && h.text), 'howTo has 8 {glyph, text} lines (SPEC 5.8 six + look-alike traps + missions)');
    const emoji = /\p{Emoji_Presentation}|️/u;
    ok(C.howTo.every(h => !emoji.test(h.glyph + h.text)) && C.glossary.every(g => !emoji.test(g.def)), 'no emoji in how-to / glossary');
    ok(/arrow/i.test(C.howTo[0].text) && /green/i.test(C.howTo[1].text) && /red/i.test(C.howTo[2].text) && /ceiling/i.test(C.howTo[3].text) && /save|cost/i.test(C.howTo[4].text) && /trap/i.test(C.howTo[5].text) && /mission/i.test(C.howTo[6].text) && /twelve months/i.test(C.howTo[7].text), 'how-to lines cover the SPEC 5.8 points in order');
    ok(C.lessonIds.every(id => C.quizFor(id).length > 0), 'every lesson has a quiz question (mastery covers the whole Field Guide)');
    ok(C.lessonIds.concat(['data_charge']).every(id => { const l = C.lesson(id); return l && typeof l.short === 'string' && l.short.length <= 90 && l.lesson === l.short && (l.short.match(/[.!?](\s|$)/g) || []).length === 1; }), 'every lesson has a one-sentence short lesson of at most 90 chars, shown as the lesson');
    ok(C.quiz.every(q => Array.isArray(q.no) && q.no.length === q.options.length && q.no.every((t, i) => (i === q.answer) === (t === null))), 'every wrong option has a "why not" line, the right one has none');
    ok(['all', 'cloud', 'ai'].every(t => [0, 1, 2, 5, 11].every(m => { const x = C.mission(m, 7, t); return x && x.need > 0 && x.kinds.every(k => C.inTrack(k, t)); })), 'missions exist for every track and stay inside it');
    const all = JSON.stringify([C.glossary, C.howTo, nat, hyd]);
    ok(!/[\uD83C-\uD83E]/.test(all), 'no astral-plane emoji anywhere in the static copy');
  }

  /* ---------- narrator ---------- */
  group('narrator: no key');
  {
    const env = makeEnv(); const N = env.CS.narrator;
    ok(N.hasKey() === false && N.getModel() === 'sonnet' && N.lastSource() === 'offline', 'initial state: no key, sonnet, source offline');
    env.plan = () => { throw new Error('fetch must not be called'); };
    const p = track(N.narrate(CTX));
    await env.advance(399); ok(!p.done, 'still typing at 399 ms');
    await env.advance(1); ok(p.done && typeof p.value === 'string' && p.value.length > 0, 'resolves a canned line at 400 ms');
    ok(env.CS.CONFIG.narrator.offlineDelayMs === 400, 'delay comes from CONFIG.narrator.offlineDelayMs (400)');
    ok(REF.good.concat(REF.bad).map(t => fillRef(t, { month: 'April', waste: '23' })).includes(p.value), 'the line is from the matching offline pool');
    ok(N.lastSource() === 'offline' && env.calls.length === 0, 'lastSource offline, zero fetch calls');
    // reuse also applies without a key (same line, same 400 ms delay)
    await env.advance(3000);
    const p2 = track(N.narrate(CTX)); await env.advance(399); ok(!p2.done, 'reuse (no key) still waits the fake typing delay');
    await env.advance(1); ok(p2.done && p2.value === p.value, 'identical event within 10 s reuses the last line (no key)');
    await env.advance(8000);
    const p3 = track(N.narrate(CTX)); await env.advance(400); ok(p3.done && typeof p3.value === 'string', 'after 10 s a new line is produced');
    // setKey with blank values
    N.setKey('   '); ok(N.hasKey() === false, 'blank key is not a key');
    N.setKey(12345); ok(N.hasKey() === false, 'non-string key is not a key');
    N.setKey(null); N.setKey(undefined); ok(N.hasKey() === false, 'null / undefined key is not a key');
  }

  group('narrator: request shape (SPEC 9.2)');
  for (const m of ['sonnet', 'opus']) {
    const env = makeEnv(); const N = env.CS.narrator; const cfg = env.CS.CONFIG.narrator;
    N.setKey('  ' + SECRET + '\n'); ok(N.hasKey(), m + ': key set (trimmed)');
    N.setModel(m); ok(N.getModel() === m, m + ': setModel/getModel');
    env.plan = () => good(m === 'opus' ? '"Opus line here, with a number: 58%."' : '  Sonnet line here, 58%.\n');
    const p = track(N.narrate(CTX)); await env.advance(0);
    ok(p.done, m + ': resolved');
    eq(env.calls.length, 1, m + ': exactly one fetch');
    const c = env.calls[0];
    eq(c.url, 'https://api.anthropic.com/v1/messages', m + ': endpoint (from CONFIG)');
    eq(c.url, cfg.endpoint, m + ': url equals CONFIG.narrator.endpoint');
    eq(Object.keys(c.init).sort(), ['body', 'headers', 'method', 'signal'], m + ': fetch options are exactly method, signal, headers, body');
    eq(c.init.method, 'POST', m + ': POST');
    const H = { 'content-type': 'application/json', 'x-api-key': SECRET, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    if (m === 'opus') H['anthropic-beta'] = 'fast-mode-2026-02-01';   // Opus 5.5 fast mode
    eq(c.init.headers, H, m + ': headers as SPEC 9.2 (+ fast-mode beta on Opus)');
    eq(Object.keys(c.init.headers), Object.keys(H), m + ': header order as SPEC');
    ok(c.init.signal && typeof c.init.signal.aborted === 'boolean', m + ': AbortSignal passed');
    const expected = {
      model: m === 'opus' ? 'claude-opus-5-5' : 'claude-sonnet-5-5',
      max_tokens: m === 'opus' ? 400 : 160,
      system: SPEC_SYSTEM,
      messages: [{ role: 'user', content: JSON.stringify(CTX) }],
      output_config: { effort: 'low' },
    };
    if (m === 'sonnet') expected.thinking = { type: 'between_tools' };
    if (m === 'opus') expected.speed = 'fast';
    eq(c.init.body, JSON.stringify(expected), m + ': body string identical to SPEC 9.2 (key order included)');
    eq(Object.keys(c.body), m === 'sonnet' ? ['model', 'max_tokens', 'system', 'messages', 'output_config', 'thinking'] : ['model', 'max_tokens', 'system', 'messages', 'output_config', 'speed'], m + ': body has no extra parameters');
    ok(m === 'sonnet' ? 'thinking' in c.body : !('thinking' in c.body), m + ': thinking only for Sonnet');
    eq(p.value, m === 'opus' ? 'Opus line here, with a number: 58%.' : 'Sonnet line here, 58%.', m + ': tidy() applied (quotes, whitespace, first sentence)');
    ok(N.lastSource() === 'live', m + ': lastSource live');
    ok(c.body.system === SPEC_SYSTEM && SPEC_SYSTEM.startsWith('You are the CFO of a mid-size software company') && SPEC_SYSTEM.endsWith('you may nod to it by name.'), m + ': system prompt verbatim from SPEC 9.3');
    ok(cfg.timeoutMs === 4000 && cfg.maxTokens.sonnet === 160 && cfg.maxTokens.opus === 400, m + ': timeouts / max_tokens come from CONFIG.narrator');
  }
  {
    // Opus returns a thinking block before the text block
    const env = makeEnv(); const N = env.CS.narrator; N.setKey(SECRET); N.setModel('opus');
    env.plan = () => respond(200, { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: '   ' }, { type: 'text', text: 'Third block wins.' }] });
    const p = track(N.narrate(CTX)); await env.advance(0);
    eq(p.value, 'Third block wins.', 'first non-blank text block is used (thinking and blank blocks skipped)');
    // tidy edge cases
    const cases = [
      ['x'.repeat(200), 'x'.repeat(137) + '…'],
      ['First one. Second one.', 'First one.'],
      ['Wow! Really? Yes.', 'Wow!'],
      ['“Curly quoted.”', 'Curly quoted.'],
      ["'Single quoted'", 'Single quoted'],
      ['line one\n\nline   two', 'line one line two'],
      ['No terminal punctuation', 'No terminal punctuation'],
    ];
    for (const [raw, want] of cases) {
      const e = makeEnv(); e.CS.narrator.setKey(SECRET); e.plan = () => good(raw);
      const q = track(e.CS.narrator.narrate(CTX)); await e.advance(0);
      eq(q.value, want, 'tidy: ' + JSON.stringify(raw.slice(0, 30)));
    }
  }

  group('narrator: failure matrix (SPEC 9.6)');
  {
    const SPECIAL = "This key can't use that model — try the other one or edit CONFIG.narrator.models.";
    const httpCases = [
      [401, 'Invalid API key', 'Invalid API key'],
      [403, 'Key not permitted for this model', 'Key not permitted for this model'],
      [400, 'Request rejected — try the other model', SPECIAL],
      [404, 'Request rejected — try the other model', SPECIAL],
      [429, 'Rate limited — offline lines for now', 'Rate limited — offline lines for now'],
      [500, 'Claude is busy — offline lines', 'Claude is busy — offline lines'],
      [529, 'Claude is busy — offline lines', 'Claude is busy — offline lines'],
      [502, 'Claude is busy — offline lines', 'Claude is busy — offline lines'],
    ];
    const hostTypeError = () => Promise.reject(new TypeError('Failed to fetch'));
    const others = [
      ['network TypeError (host realm)', hostTypeError, 'Network blocked — check connection or extensions'],
      ['abort (AbortError)', () => Promise.reject(new DOMException('aborted', 'AbortError')), 'Timed out after 4 s'],
      ['refusal', () => respond(200, { stop_reason: 'refusal', content: [] }), ''],
      ['max_tokens', () => respond(200, { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Cut o' }] }), ''],
      ['no stop_reason', () => respond(200, { content: [{ type: 'text', text: 'Hi.' }] }), ''],
      ['empty content', () => respond(200, { stop_reason: 'end_turn', content: [] }), ''],
      ['blank text', () => respond(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: '   \n ' }] }), ''],
      ['missing content', () => respond(200, { stop_reason: 'end_turn' }), ''],
      ['null JSON body', () => respond(200, null), ''],
      ['content is a string', () => respond(200, { stop_reason: 'end_turn', content: 'oops' }), ''],
      ['null content blocks', () => respond(200, { stop_reason: 'end_turn', content: [null, 5] }), ''],
      ['quotes only (tidy empties it)', () => good('""'), null],
    ];
    const all = [];
    for (const [status, describe, testMsg] of httpCases) all.push(['HTTP ' + status, () => respond(status, { error: { message: 'bad ' + SECRET } }), describe, testMsg]);
    for (const [name, plan, describe] of others) all.push([name, plan, describe, describe === null ? null : (describe === '' ? undefined : describe)]);
    for (const [name, plan, describe, testMsg] of all) {
      for (const model of ['sonnet', 'opus']) {
        const env = makeEnv(); const N = env.CS.narrator;
        N.setKey(SECRET); N.setModel(model); env.plan = plan;
        const p = track(N.narrate(CTX)); await env.advance(0);
        ok(p.done && p.error === undefined && typeof p.value === 'string' && p.value.length > 0, model + ' / ' + name + ': narrate resolves a line, never rejects');
        ok(N.lastSource() === 'offline', model + ' / ' + name + ': lastSource offline');
        ok(!p.value.includes(SECRET), model + ' / ' + name + ': line does not contain the key');
        const pool = REF.good.concat(REF.bad).map(t => fillRef(t, { month: 'April', waste: '23' }));
        ok(pool.includes(p.value), model + ' / ' + name + ': the line is a canned month-end line');
        if (describe === null) continue;   // tidy-only case: the ping itself succeeds, so test() is not a failure here
        const t = await (async () => { const q = track(N.test()); await env.advance(0); return q.value; })();
        ok(t && t.ok === false && typeof t.message === 'string' && t.message.length > 0, model + ' / ' + name + ': test() -> {ok:false, message} message="' + (t && t.message) + '"');
        if (testMsg) eq(t.message, testMsg, model + ' / ' + name + ': test() message');
        ok(!t.message.includes(SECRET), model + ' / ' + name + ': test() message does not contain the key');
      }
      if (describe !== null) {
        const env = makeEnv();
        env.plan = plan;
        env.CS.narrator.setKey(SECRET);
        let err; try { await (async () => { const r = await env.sb.fetch('u', { signal: { aborted: false, addEventListener() {} } }); if (!r.ok) { const e = new Error('http ' + r.status); e.status = r.status; throw e; } const d = await r.json(); if (!d || typeof d !== 'object') throw new Error('empty'); if (d.stop_reason !== 'end_turn') throw new Error('stop:' + d.stop_reason); if (!(Array.isArray(d.content) ? d.content : []).find(b => b && b.type === 'text' && b.text && b.text.trim())) throw new Error('empty'); })(); } catch (e) { err = e; }
        eq(env.CS.narrator.describeError(err), describe, 'describeError(' + name + ')');
      }
    }
    // describeError on hand-built errors, incl. a context-realm TypeError
    const env = makeEnv(); const N = env.CS.narrator;
    const ctxTypeError = vm.runInContext('new TypeError("x")', env.ctx);
    eq(N.describeError(ctxTypeError), 'Network blocked — check connection or extensions', 'describeError: TypeError from the same realm');
    eq(N.describeError(Object.assign(new Error('http 401'), { status: 401 })), 'Invalid API key', 'describeError: 401');
    eq(N.describeError(new Error('stop:refusal')), '', 'describeError: stop: prefix is silent');
    eq(N.describeError(new Error('stop:max_tokens')), '', 'describeError: any stop: reason is silent');
    eq(N.describeError(new Error('empty')), '', 'describeError: empty is silent');
    eq(N.describeError(Object.assign(new Error('x'), { name: 'AbortError' })), 'Timed out after 4 s', 'describeError: AbortError by name');
    ok(typeof N.describeError(new SyntaxError('Unexpected token')) === 'string' && N.describeError(new SyntaxError('Unexpected token')).length > 0, 'describeError: malformed JSON gets generic text');
    ok(typeof N.describeError(undefined) === 'string' && typeof N.describeError(null) === 'string' && typeof N.describeError('str') === 'string', 'describeError tolerates undefined / null / strings');
    ok(!N.describeError(new Error('boom ' + SECRET)).includes(SECRET), 'describeError never echoes error text');
    // malformed JSON body and context-realm TypeError through narrate
    const env2 = makeEnv(); env2.CS.narrator.setKey(SECRET);
    env2.plan = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')) });
    const q = track(env2.CS.narrator.narrate(CTX)); await env2.advance(0);
    ok(q.done && q.value.length > 0 && env2.CS.narrator.lastSource() === 'offline', 'malformed JSON body: canned line');
    const env3 = makeEnv({ noFetch: true }); env3.CS.narrator.setKey(SECRET);
    const q3 = track(env3.CS.narrator.narrate(CTX)); await env3.advance(0);
    ok(q3.done && q3.error === undefined && q3.value.length > 0, 'fetch not available: still a canned line');
    const q3t = track(env3.CS.narrator.test()); await env3.advance(0);
    ok(q3t.done && q3t.value.ok === false && q3t.error === undefined, 'fetch not available: test() resolves ok:false');
    const env4 = makeEnv({ fetchThrowsSync: true }); env4.CS.narrator.setKey(SECRET);
    const q4 = track(env4.CS.narrator.narrate(CTX)); await env4.advance(0);
    ok(q4.done && q4.error === undefined && q4.value.length > 0, 'fetch throws synchronously: canned line');
    const q4t = track(env4.CS.narrator.test()); await env4.advance(0);
    ok(q4t.done && q4t.value.ok === false && q4t.error === undefined, 'fetch throws synchronously: test() resolves ok:false');
  }

  group('narrator: timeouts');
  {
    const env = makeEnv(); const N = env.CS.narrator;
    N.setKey(SECRET); env.plan = (u, init) => hang(init);
    const t0 = env.clock.t;
    const p = track(N.narrate(CTX));
    await env.advance(3999); ok(!p.done, 'live call still pending at 3999 ms');
    await env.advance(1);
    ok(p.done && typeof p.value === 'string' && p.value.length > 0 && env.clock.t - t0 === 4000, 'canned line at exactly 4000 ms (<= 4.5 s)');
    ok(env.controllers[0].signal.aborted, 'the request was aborted by the timeout');
    ok(N.lastSource() === 'offline', 'lastSource offline after timeout');
    const env2 = makeEnv(); const N2 = env2.CS.narrator;
    N2.setKey(SECRET); env2.plan = (u, init) => hang(init);
    const q = track(N2.test());
    await env2.advance(5999); ok(!q.done, 'test() still pending at 5999 ms');
    await env2.advance(1);
    ok(q.done && q.value.ok === false && q.value.message === 'Timed out after 4 s', 'test() times out at 6000 ms with the AbortError text: ' + (q.value && q.value.message));
    ok(env2.CS.CONFIG.narrator.testTimeoutMs === 6000, 'test timeout comes from CONFIG.narrator.testTimeoutMs');
    // a fast failure stays fast
    const env3 = makeEnv(); env3.CS.narrator.setKey(SECRET); env3.plan = () => respond(401, {});
    const t1 = env3.clock.t; const r = track(env3.CS.narrator.narrate(CTX)); await env3.advance(0);
    ok(r.done && env3.clock.t === t1, 'a 401 falls back immediately (no waiting for the timeout)');
    ok(env3.clock.timers.length === 0, 'no timers left running after a settled call');
  }

  group('narrator: reuse within 10 s');
  {
    const env = makeEnv(); const N = env.CS.narrator; N.setKey(SECRET);
    let n = 0; env.plan = () => good('Line number ' + (++n) + '.');
    const a = track(N.narrate(CTX)); await env.advance(0);
    eq(a.value, 'Line number 1.', 'first call goes to the API');
    await env.advance(9000);
    const b = track(N.narrate(CTX)); await flush();
    ok(b.done && b.value === 'Line number 1.' && env.calls.length === 1, 'same event at +9 s: reused, no new request, resolves immediately');
    ok(N.lastSource() === 'live', 'reused live line still reports live');
    const c = track(N.narrate(ctxOf('game_over', { reason: 'AUDIT FAILED' }))); await env.advance(0);
    ok(c.done && c.value === 'Line number 2.' && env.calls.length === 2, 'a different event type is not reused');
    await env.advance(900);   // +9.9 s after the first line
    const d = track(N.narrate(CTX)); await flush();
    ok(d.done && d.value === 'Line number 1.' && env.calls.length === 2, 'reuse window is measured from when the line was produced (+9.9 s: still reused)');
    await env.advance(200);   // +10.1 s
    const e2 = track(N.narrate(CTX)); await env.advance(0);
    ok(e2.done && e2.value === 'Line number 3.' && env.calls.length === 3, 'after 10 s the event calls the API again');
    // changing the model drops the cache
    N.setModel('opus');
    const f = track(N.narrate(CTX)); await env.advance(0);
    ok(f.done && f.value === 'Line number 4.' && env.calls.length === 4 && env.calls[3].body.model === 'claude-opus-5-5', 'switching model forces a fresh request');
    eq(env.CS.CONFIG.narrator.reuseSameEventMs, 10000, 'window comes from CONFIG.narrator.reuseSameEventMs');
  }

  group('narrator: one request in flight; a new call aborts the old one');
  {
    const env = makeEnv(); const N = env.CS.narrator; N.setKey(SECRET);
    let which = 0;
    env.plan = (u, init) => (++which === 1 ? hang(init) : good('Second call line.'));
    const a = track(N.narrate(ctxOf('month_end')));
    await env.advance(500); ok(!a.done, 'call A pending');
    const b = track(N.narrate(ctxOf('game_over', { reason: 'BUDGET BREACHED' })));
    await env.advance(0);
    ok(env.controllers[0].signal.aborted, 'call A\'s request was aborted when call B started');
    ok(a.done && a.error === undefined && typeof a.value === 'string' && a.value.length > 0, 'call A resolved (canned) instead of hanging or rejecting');
    ok(b.done && b.value === 'Second call line.', 'call B completed live');
    ok(!env.controllers[1].signal.aborted, 'call B\'s request was not aborted');
    ok(N.lastSource() === 'live', 'lastSource reflects call B, not the aborted call A');
    const c = track(N.narrate(ctxOf('month_end'))); await env.advance(0);
    ok(env.calls.length === 3 && c.done, 'the aborted call left nothing in the reuse cache (month_end calls the API again)');
    eq(env.clock.timers.length, 0, 'all timeouts cleared');
    // no-key variant: A is waiting out its fake typing delay
    const e2 = makeEnv(); const N2 = e2.CS.narrator;
    const x = track(N2.narrate(ctxOf('month_end'))); await e2.advance(100);
    const y = track(N2.narrate(ctxOf('game_over', { reason: 'AUDIT FAILED' })));
    await e2.advance(0);
    ok(x.done && typeof x.value === 'string', 'no key: a newer call releases the older one immediately');
    ok(!y.done, 'no key: the newer call still waits its own 400 ms');
    await e2.advance(400); ok(y.done && REF.audit.map(t => fillRef(t, { savings: '$12,340' })).includes(y.value), 'no key: the newer call resolves from the audit pool');
    // forgetKey aborts an in-flight request
    const e3 = makeEnv(); const N3 = e3.CS.narrator; N3.setKey(SECRET); e3.plan = (u, init) => hang(init);
    const z = track(N3.narrate(CTX)); await e3.advance(100);
    N3.forgetKey(); await e3.advance(0);
    ok(e3.controllers[0].signal.aborted && z.done && typeof z.value === 'string', 'forgetKey() aborts the in-flight request and releases the caller');
  }

  group('narrator: test()');
  {
    const env = makeEnv(); const N = env.CS.narrator;
    env.plan = () => { throw new Error('should not be called'); };
    let r = track(N.test()); await env.advance(0);
    eq(r.value, { ok: false, message: 'No key set' }, 'no key -> {ok:false, "No key set"}, no request');
    ok(env.calls.length === 0, 'no request without a key');
    N.setKey(SECRET);
    env.plan = () => good('OK');
    r = track(N.test()); await env.advance(0);
    eq(r.value, { ok: true, message: 'Connected' }, 'good key -> {ok:true, "Connected"}');
    const c = env.calls[0];
    ok(c.body.system === 'Reply with the single word OK.' && c.body.messages[0].content === 'ping' && c.body.model === 'claude-sonnet-5-5' && c.body.thinking && c.body.thinking.type === 'between_tools', 'ping request: sonnet body with the SPEC 9.2 test prompt');
    N.setModel('opus'); r = track(N.test()); await env.advance(0);
    const c2 = env.calls[1];
    ok(c2.body.model === 'claude-opus-5-5' && c2.body.max_tokens === 400 && !('thinking' in c2.body), 'model toggle switches the request body (opus: id, 400 tokens, no thinking)');
    eq(c2.init.headers['anthropic-dangerous-direct-browser-access'], 'true', 'test() sends the direct-browser-access header');
    N.setModel('banana'); eq(N.getModel(), 'sonnet', 'invalid model name falls back to sonnet');
    N.forgetKey(); ok(N.hasKey() === false, 'forgetKey clears the key');
    r = track(N.test()); await env.advance(0); eq(r.value.message, 'No key set', 'after forgetKey, test() reports No key set');
    const before = env.calls.length;
    const n = track(N.narrate(CTX)); await env.advance(400);
    ok(n.done && env.calls.length === before, 'after forgetKey, narrate makes no request');
    eq(Object.keys(N).sort(), ['ask', 'coach', 'describeError', 'forgetKey', 'getModel', 'hasKey', 'lastSource', 'narrate', 'setKey', 'setModel', 'test'], 'CS.narrator exposes exactly the contract surface (no key accessor)');
  }

  group('narrator: never rejects, bad input');
  {
    const env = makeEnv(); const N = env.CS.narrator;
    for (const bad of [undefined, null, 'x', 42, {}, [], { event: 'victory' }]) {
      const p = track(N.narrate(bad)); await env.advance(400);
      ok(p.done && p.error === undefined && typeof p.value === 'string' && p.value.length > 0, 'narrate(' + JSON.stringify(bad) + ') resolves a string');
    }
    const e2 = makeEnv({ files: ['00-namespace.js', '01-config.js', '16-narrator.js'] });
    const q = track(e2.CS.narrator.narrate(CTX)); await e2.advance(400);
    ok(q.done && q.error === undefined && typeof q.value === 'string' && q.value.length > 0, 'even without CS.content loaded, narrate resolves a line');
    const e3 = makeEnv(); e3.CS.content.cfoLine = () => { throw new Error('boom'); };
    const q3 = track(e3.CS.narrator.narrate(CTX)); await e3.advance(400);
    ok(q3.done && q3.error === undefined && q3.value.length > 0, 'a throwing cfoLine cannot make narrate reject');
  }

  group('secrets: the key goes in x-api-key only');
  {
    const env = makeEnv(); const N = env.CS.narrator;
    N.setKey(SECRET);
    const plans = [() => good('Fine line.'), () => respond(401, { error: SECRET }), () => Promise.reject(new TypeError('Failed to fetch ' + SECRET)), (u, i) => hang(i), () => respond(200, { stop_reason: 'refusal' })];
    const seen = [];
    for (const plan of plans) {
      env.plan = plan;
      const p = track(N.narrate(ctxOf('month_end', { monthIndex: seen.length }))); await env.advance(5000);
      seen.push(p.value);
      const t = track(N.test()); await env.advance(7000); seen.push(t.value.message);
      N.setModel(N.getModel() === 'sonnet' ? 'opus' : 'sonnet');   // clears reuse cache so every iteration hits the plan
    }
    N.setKey(SECRET);
    let leaks = [];
    env.calls.forEach((c, i) => {
      if (c.url.includes(SECRET)) leaks.push('url#' + i);
      if (c.init.body.includes(SECRET)) leaks.push('body#' + i);
      for (const [k, v] of Object.entries(c.init.headers)) if (k !== 'x-api-key' && String(v).includes(SECRET)) leaks.push('header ' + k + '#' + i);
      if (c.init.headers['x-api-key'] !== SECRET) leaks.push('x-api-key wrong #' + i);
    });
    ok(env.calls.length >= 6, 'exercised ' + env.calls.length + ' requests');
    ok(leaks.length === 0, 'key only in x-api-key; not in URL, body or other headers' + (leaks.length ? ' ' + leaks.join(',') : ''));
    ok(seen.every(s => typeof s === 'string' && !s.includes(SECRET)), 'no returned line or status message contains the key');
    ok(env.consoleCalls.length === 0, 'zero console output from any module (' + env.consoleCalls.length + ' calls)');
    eq(Array.from(env.store.keys()).filter(k => String(env.store.get(k)).includes(SECRET) || k.includes(SECRET)), [], 'nothing in localStorage contains the key');
    eq(Array.from(env.store.keys()), [], 'narrator wrote nothing to localStorage at all');
    const props = Object.getOwnPropertyNames(env.sb).filter(k => typeof env.sb[k] === 'string' && env.sb[k].includes(SECRET));
    eq(props, [], 'no global string property holds the key');
    ok(!JSON.stringify(env.CS, (k, v) => (typeof v === 'function' ? undefined : v)).includes(SECRET), 'CS namespace data does not hold the key');
    ok(!Object.getOwnPropertyNames(env.CS.narrator).some(k => /key$/i.test(k) && k !== 'setKey' && k !== 'hasKey' && k !== 'forgetKey'), 'no key-bearing property on CS.narrator');
    N.forgetKey(); ok(!N.hasKey(), 'forgetKey leaves no key');
  }

  group('integration with persistence: a full run writes only allowed keys');
  {
    const env = makeEnv(); const P = env.CS.persist;
    env.CS.narrator.setKey(SECRET);
    env.plan = () => good('Fine.');
    track(env.CS.narrator.narrate(CTX)); await env.advance(0);
    P.set('sound', true); P.set('volume', 0.5); P.set('motion', 'full'); P.set('seenHint', true);
    P.leaderboard.submit({ initials: 'ABC', savings: 1230, month: 'DEC', grade: 'A', seed: 1 });
    ok(Array.from(env.store.keys()).every(k => /^cs\.v1\.(leaderboard|sound|volume|motion|seenHint)$/.test(k)), 'localStorage holds only cs.v1.{leaderboard,sound,volume,motion,seenHint}');
    ok(!JSON.stringify(Array.from(env.store.entries())).includes(SECRET), 'and none of it contains the key');
  }

  /* ---------- real-time sanity run (real timers) ---------- */
  group('real-time timing (real timers)');
  {
    const env = makeEnv({ realTimers: true }); const N = env.CS.narrator;
    let t0 = Date.now(); const a = await N.narrate(ctxOf('game_over', { reason: 'BUDGET BREACHED', forecastPct: 91, monthIndex: 3 }));
    const dt = Date.now() - t0;
    ok(dt >= 380 && dt < 520 && a.length > 0, 'no key: canned line after ~400 ms (measured ' + dt + ' ms)');
    N.setKey(SECRET);
    env.plan = (u, init) => hang(init);
    t0 = Date.now(); const b = await N.narrate(ctxOf('victory', { grade: 'B' }));
    const dt2 = Date.now() - t0;
    ok(dt2 >= 3950 && dt2 <= 4500 && b.length > 0, 'unreachable API: canned line at ~4 s, within 4.5 s (measured ' + dt2 + ' ms)');
    env.plan = () => respond(401, {});
    t0 = Date.now(); const c = await N.narrate(ctxOf('month_end', { monthIndex: 5 }));
    const dt3 = Date.now() - t0;
    ok(dt3 < 300 && c.length > 0, 'bad key (401): canned line immediately (measured ' + dt3 + ' ms)');
  }

  console.log('\n' + (failed === 0 ? 'ALL PASS' : 'FAILURES') + ': ' + passed + ' passed, ' + failed + ' failed');
  if (notes.length) console.log('\nNOTES:\n- ' + notes.join('\n- '));
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(e => { console.error('HARNESS CRASH', e); process.exit(2); });
