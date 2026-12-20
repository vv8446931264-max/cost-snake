/* test/s2/run.js — Node harness for src/js/04-audio.js (S2 Audio).
 * Run from the repo root:  node test/s2/run.js      (exit code 0 = all assertions passed)
 * Loads 01-config.js + 04-audio.js into a fresh vm context per scenario with a mock Web Audio implementation that
 * records every node, AudioParam event and connection, and flags any invalid automation (exponential ramps to or from
 * a value <= 0, non-finite values or times). */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const AUDIO_SRC = path.join(ROOT, 'src', 'js', '04-audio.js');
const CONFIG_SRC = path.join(ROOT, 'src', 'js', '01-config.js');
const audioCode = fs.readFileSync(AUDIO_SRC, 'utf8');
const configCode = fs.readFileSync(CONFIG_SRC, 'utf8');

const NAMES = ['collect', 'spike', 'bigSpike', 'cleanup', 'riLock', 'riUnlock', 'opusActivate',
  'denied', 'ceilingWarn', 'breach', 'audit', 'monthEnd', 'printTick', 'cashRegister', 'bossSpawn',
  'bossHit', 'bossDefeat', 'victory', 'uiClick', 'uiToggle'];

let passed = 0;
function test(label, fn) {
  try { fn(); passed++; console.log('  ok   ' + label); }
  catch (e) { console.log('  FAIL ' + label + '\n       ' + (e && e.stack || e)); process.exitCode = 1; }
}

/* ------------------------------------------------------------------ mock Web Audio */

function makeWorld(mode = 'standard') {
  const world = {
    violations: [],          // invalid automation
    contexts: [],            // every constructed AudioContext
    clock: { ms: 10000 },    // fake wall clock for performance.now()
    timers: [],              // fake setTimeout queue
    intervals: [],           // fake setInterval list (the music scheduler)
    consoleCalls: [],        // any console.* output
  };
  const bad = msg => world.violations.push(msg);
  const finite = (x, what) => { if (typeof x !== 'number' || !isFinite(x)) bad(what + ' not finite: ' + x); };

  class Param {
    constructor(node, name, def) { this.node = node; this.name = name; this._v = def; this.events = []; }
    get value() { return this._v; }
    set value(x) { finite(x, this.name + '.value'); this._v = x; this.events.push({ type: 'value', value: x, time: 0 }); }
    _last() { return this.events.length ? this.events[this.events.length - 1].value : this._v; }
    setValueAtTime(v, t) { finite(v, this.name); finite(t, this.name + ' time'); this.events.push({ type: 'set', value: v, time: t }); return this; }
    linearRampToValueAtTime(v, t) { finite(v, this.name); finite(t, this.name + ' time'); this.events.push({ type: 'lin', value: v, time: t }); return this; }
    exponentialRampToValueAtTime(v, t) {
      finite(v, this.name); finite(t, this.name + ' time');
      if (!(v > 0)) bad('exponentialRamp target <= 0 on ' + this.name + ': ' + v);
      if (!(this._last() > 0)) bad('exponentialRamp from value <= 0 on ' + this.name + ': ' + this._last());
      this.events.push({ type: 'exp', value: v, time: t });
      return this;
    }
    setTargetAtTime(v, t, tc) { finite(v, this.name); finite(t, this.name + ' time'); if (!(tc > 0)) bad('setTarget tc <= 0'); this.events.push({ type: 'target', value: v, time: t, tc }); return this; }
    cancelScheduledValues(t) { this.events = this.events.filter(e => e.time < t); return this; }
  }

  let nodeCount = 0;
  class Node {
    constructor(ctx, kind) { this.ctx = ctx; this.kind = kind; this.id = ++nodeCount; this.outputs = []; this.disconnected = false; ctx.nodes.push(this); }
    connect(dest) { this.outputs.push(dest); return dest; }
    disconnect() { this.disconnected = true; this.outputs = []; }
  }
  class GainNode extends Node { constructor(c) { super(c, 'gain'); this.gain = new Param(this, 'gain', 1); } }
  class DelayNode extends Node { constructor(c) { super(c, 'delay'); this.delayTime = new Param(this, 'delayTime', 0); } }
  class FilterNode extends Node {
    constructor(c) { super(c, 'biquad'); this.type = 'lowpass'; this.frequency = new Param(this, 'filter.frequency', 350); this.Q = new Param(this, 'filter.Q', 1); this.detune = new Param(this, 'detune', 0); this.gain = new Param(this, 'filter.gain', 0); }
  }
  class CompressorNode extends Node {
    constructor(c) { super(c, 'compressor'); this.threshold = new Param(this, 'threshold', -24); this.knee = new Param(this, 'knee', 30); this.ratio = new Param(this, 'ratio', 12); this.attack = new Param(this, 'attack', 0.003); this.release = new Param(this, 'release', 0.25); }
  }
  class Source extends Node {
    constructor(c, kind) { super(c, kind); this.started = false; this.startTime = null; this.stopTime = null; this.onended = null; this.endedFired = false; }
    start(t) { if (this.started) bad(this.kind + ' started twice'); finite(t, 'start time'); this.started = true; this.startTime = t; this.startArgs = Array.from(arguments); }
    stop(t) { if (!this.started) throw new Error('InvalidStateError: stop before start'); this.stopTime = t === undefined ? this.ctx.currentTime : t; }
  }
  class OscNode extends Source {
    constructor(c) { super(c, 'oscillator'); this.type = 'sine'; this.frequency = new Param(this, 'osc.frequency', 440); this.detune = new Param(this, 'detune', 0); }
  }
  class BufferSourceNode extends Source {
    constructor(c) { super(c, 'bufferSource'); this.buffer = null; this.loop = false; }
  }

  class MockAudioContext {
    constructor() {
      if (mode === 'throws') throw new Error('NotSupportedError');
      this.nodes = [];
      this.sources = [];
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.state = 'suspended';
      this.destination = new Node(this, 'destination');
      this.buffers = 0;
      this.resumeCalls = 0;
      this.suspendCalls = 0;
      world.contexts.push(this);
    }
    _src(n) { this.sources.push(n); return n; }
    createGain() { return new GainNode(this); }
    createDelay() { return new DelayNode(this); }
    createBiquadFilter() { return new FilterNode(this); }
    createDynamicsCompressor() { return new CompressorNode(this); }
    createOscillator() { return this._src(new OscNode(this)); }
    createBufferSource() { return this._src(new BufferSourceNode(this)); }
    createBuffer(ch, len, rate) {
      this.buffers++;
      const data = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: rate, duration: len / rate, getChannelData: () => data };
    }
    resume() { this.resumeCalls++; this.state = 'running'; return Promise.resolve(); }
    suspend() { this.suspendCalls++; this.state = 'suspended'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    // test helper: move the audio clock (and the wall clock) forward and fire `ended` for finished sources
    advance(sec) {
      this.currentTime += sec;
      world.clock.ms += sec * 1000;
      for (const s of this.sources) {
        if (s.started && s.stopTime !== null && s.stopTime <= this.currentTime && !s.endedFired) {
          s.endedFired = true;
          if (typeof s.onended === 'function') s.onended({});
        }
      }
    }
  }

  const sandbox = {
    console: {
      log: (...a) => world.consoleCalls.push(['log', a]),
      warn: (...a) => world.consoleCalls.push(['warn', a]),
      info: (...a) => world.consoleCalls.push(['info', a]),
      debug: (...a) => world.consoleCalls.push(['debug', a]),
      error: (...a) => world.consoleCalls.push(['error', a]),
    },
    performance: { now: () => world.clock.ms },
    setTimeout: (fn, delay) => { world.timers.push({ fn, delay }); return world.timers.length; },
    setInterval: (fn, delay) => { world.intervals.push({ fn, delay }); return 1000 + world.intervals.length; },
    clearInterval: id => { const t = world.intervals[id - 1001]; if (t) t.cancelled = true; },
    clearTimeout: id => { const t = world.timers[id - 1]; if (t) t.cancelled = true; },
    Math, Date, Object, Array, Set, Map, Number, Float32Array, Promise, Error, isFinite,
  };
  sandbox.window = sandbox;
  sandbox.CS = {};
  if (mode === 'standard' || mode === 'throws') sandbox.AudioContext = MockAudioContext;
  if (mode === 'webkit') sandbox.webkitAudioContext = MockAudioContext;
  vm.createContext(sandbox);
  vm.runInContext(configCode, sandbox, { filename: CONFIG_SRC });
  vm.runInContext(audioCode, sandbox, { filename: AUDIO_SRC });
  world.sandbox = sandbox;
  world.audio = sandbox.CS.audio;
  world.ctx = () => world.contexts[0];
  world.nodeCount = () => (world.contexts[0] ? world.contexts[0].nodes.length : 0);
  world.runTimers = () => {
    // fire the fake timers in delay order, moving both clocks so rate limits see 300 ms between sounds
    const list = world.timers.filter(t => !t.cancelled).sort((a, b) => a.delay - b.delay);
    let prev = 0;
    for (const t of list) { world.ctx().advance((t.delay - prev) / 1000); prev = t.delay; t.fn(); }
  };
  return world;
}

// Baseline nodes created by init() itself (master, compressor, destination)
function ready(mode) {
  const w = makeWorld(mode || 'standard');
  w.audio.init();
  return w;
}

/* ------------------------------------------------------------------ static checks */

console.log('static');
test('node --check passes', () => {
  const r = spawnSync(process.execPath, ['--check', AUDIO_SRC], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
});
test('no literal </script>, no console.log, no hex colour literals, no ES module syntax', () => {
  assert.ok(!audioCode.includes('</script>'));
  assert.ok(!/console\.log/.test(audioCode));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(audioCode));
  assert.ok(!/^\s*(import|export)\s/m.test(audioCode));
  assert.ok(!/TODO|FIXME/.test(audioCode));
});

/* ------------------------------------------------------------------ scenarios */

console.log('before init');
test('play / selfTest / settings before init create no context and no nodes', () => {
  const w = makeWorld();
  for (const n of NAMES) w.audio.play(n);
  w.audio.play('collect', { pitch: 2, gain: 1 });
  w.audio.selfTest();
  w.audio.setMuted(false); w.audio.setVolume(0.5); w.audio.suspend(); w.audio.resume();
  assert.strictEqual(w.contexts.length, 0, 'AudioContext constructed before init');
  assert.strictEqual(w.nodeCount(), 0);
  assert.strictEqual(w.timers.length, 0, 'selfTest scheduled timers before init');
  assert.strictEqual(w.consoleCalls.length, 0);
});

console.log('init');
test('init creates one context, master gain -> compressor -> limiter -> destination, resumes it; idempotent', () => {
  const w = makeWorld();
  w.audio.init(); w.audio.init(); w.audio.init();
  assert.strictEqual(w.contexts.length, 1);
  const c = w.ctx();
  const master = c.nodes.find(n => n.kind === 'gain');
  const comp = c.nodes.find(n => n.kind === 'compressor');
  assert.ok(master && comp);
  assert.ok(master.outputs.includes(comp), 'master -> compressor');
  const lim = c.nodes.filter(n => n.kind === 'compressor')[1];       // brief section 7: limiter on the master bus
  assert.ok(lim && comp.outputs.includes(lim), 'compressor -> limiter');
  assert.ok(lim.outputs.includes(c.destination), 'limiter -> destination');
  assert.strictEqual(c.state, 'running', 'suspended context was resumed');
  assert.strictEqual(c.buffers, 1, 'noise buffer created exactly once');
  assert.strictEqual(master.gain.value, 0.8, 'default volume');
});
test('webkitAudioContext fallback is used when AudioContext is missing', () => {
  const w = ready('webkit');
  assert.strictEqual(w.contexts.length, 1);
  w.audio.play('collect');
  assert.ok(w.ctx().sources.length > 0);
});

console.log('every sound');
test('every name schedules without throwing, with valid automation, and cleans up completely', () => {
  const w = ready();
  const c = w.ctx();
  const baseline = c.nodes.length;
  for (const name of NAMES) {
    const before = c.nodes.length, srcBefore = c.sources.length;
    w.audio.play(name);
    assert.ok(c.nodes.length > before, name + ' created no nodes');
    const mine = c.sources.slice(srcBefore);
    assert.ok(mine.length >= 1, name + ' created no sources');
    for (const s of mine) {
      assert.ok(s.started, name + ': source never started');
      assert.ok(s.stopTime !== null, name + ': source never stopped');
      assert.ok(s.stopTime >= s.startTime, name + ': stop before start');
      assert.ok(s.stopTime - c.currentTime < 3, name + ': source runs > 3 s');
    }
    assert.strictEqual(w.audio._stats().voices, 1, name + ' voice count');
    c.advance(5);                                         // let everything end
    assert.strictEqual(w.audio._stats().voices, 0, name + ' voice not released');
    const leaked = c.nodes.slice(before).filter(n => !n.disconnected);
    assert.strictEqual(leaked.length, 0, name + ' leaked ' + leaked.map(n => n.kind).join(','));
  }
  assert.deepStrictEqual(w.violations, [], 'automation violations: ' + w.violations.slice(0, 5).join(' | '));
  assert.strictEqual(w.consoleCalls.length, 0, 'console output: ' + JSON.stringify(w.consoleCalls));
  assert.ok(c.nodes.length > baseline);
});
test('exponential ramps never target or start from 0 (also with extreme pitch / gain options)', () => {
  const w = ready();
  const c = w.ctx();
  const opts = [{}, { pitch: 0.01 }, { pitch: 100 }, { pitch: 2, gain: 5 }, { gain: 0.0001 }, { pitch: NaN, gain: NaN }, { pitch: -3, gain: -1 }, null, 'x', 7];
  for (const o of opts) for (const name of NAMES) { w.audio.play(name, o); c.advance(5); }
  assert.deepStrictEqual(w.violations, []);
  let expRamps = 0;
  for (const n of c.nodes) for (const key of Object.keys(n)) {
    const p = n[key];
    if (p && p.events) for (const e of p.events) { if (e.type === 'exp') { expRamps++; assert.ok(e.value > 0, 'exp ramp to ' + e.value); } }
  }
  assert.ok(expRamps > 100, 'expected many exponential ramps, saw ' + expRamps);
  assert.strictEqual(w.consoleCalls.length, 0);
});
test('every oscillator frequency stays inside 20..18000 Hz', () => {
  const w = ready();
  const c = w.ctx();
  for (const p of [0.01, 1, 100]) for (const name of NAMES) { w.audio.play(name, { pitch: p }); c.advance(5); }
  for (const s of c.sources) if (s.kind === 'oscillator' && s.frequency.events.length && s.frequency.events[0].value !== 10 /* skip the silent keep-alive (no events) and the tremolo LFO (a modulator) */) for (const e of s.frequency.events) {
    assert.ok(e.value >= 20 && e.value <= 18000, 'frequency ' + e.value);
  }
});
test('sound content matches SPEC §7 (spot checks)', () => {
  const w = ready();
  const c = w.ctx();
  const run = (name, opts) => { const i = c.sources.length; w.audio.play(name, opts); const s = c.sources.slice(i); c.advance(5); return s; };
  const osc = list => list.filter(s => s.kind === 'oscillator');
  let s = run('collect');
  assert.strictEqual(s.length, 1);
  assert.deepStrictEqual(s[0].frequency.events.map(e => e.value), [660, 990]);
  assert.strictEqual(s[0].type, 'triangle');
  s = run('collect', { pitch: 2 });
  assert.deepStrictEqual(s[0].frequency.events.map(e => e.value), [1320, 1980], 'pitch multiplies oscillator frequencies');
  s = run('spike');
  assert.deepStrictEqual(osc(s).map(x => x.type).sort(), ['sawtooth', 'square']);
  s = run('bigSpike');
  assert.strictEqual(s.filter(x => x.kind === 'bufferSource').length, 1, 'bigSpike has a noise burst');
  assert.ok(Math.abs(s.find(x => x.kind === 'bufferSource').stopTime - s.find(x => x.kind === 'bufferSource').startTime - 0.14) < 0.001);
  s = run('cleanup');
  assert.deepStrictEqual(osc(s).map(x => x.frequency.events[0].value), [880, 660, 440]);
  assert.strictEqual(s.filter(x => x.kind === 'bufferSource').length, 1);
  s = run('opusActivate');
  assert.deepStrictEqual(osc(s).filter(x => x.type === 'triangle').map(x => x.frequency.events[0].value), [523, 659, 784, 1047]);
  const delays = c.nodes.filter(n => n.kind === 'delay');
  assert.ok(delays[delays.length - 1].delayTime.value === 0.12, '120 ms delay');
  s = run('bossDefeat');
  assert.deepStrictEqual(osc(s).filter(x => x.type === 'triangle').map(x => x.frequency.events[0].value), [523 * 1.5, 659 * 1.5, 784 * 1.5, 1047 * 1.5]);
  assert.strictEqual(s.filter(x => x.kind === 'bufferSource').length, 1, 'bossDefeat noise sweep');
  s = run('victory');
  const tri = osc(s);
  assert.strictEqual(tri.length, 10, '3 + 3 + 4 chord notes');
  const last = Math.max(...tri.map(x => x.stopTime)) - Math.min(...tri.map(x => x.startTime));
  assert.ok(Math.abs(last - 1.82) < 0.01, 'victory length ' + last);
  s = run('audit');
  assert.deepStrictEqual(osc(s).map(x => Math.round((x.startTime - osc(s)[0].startTime) * 1000)), [0, 120]);
  s = run('monthEnd');
  assert.deepStrictEqual(osc(s).map(x => x.frequency.events[0].value), [523, 784]);
  s = run('cashRegister');
  assert.deepStrictEqual(osc(s).map(x => x.frequency.events[0].value).sort((a, b) => a - b), [2093, 2637]);
  const drawer = s.find(x => x.kind === 'bufferSource');
  assert.ok(Math.abs(osc(s)[0].startTime - drawer.startTime - 0.07) < 1e-9, 'bell 70 ms after the drawer');
  s = run('ceilingWarn');
  assert.strictEqual(s.length, 2, 'tone + tremolo LFO');
  assert.ok(s.some(x => x.frequency.events[0].value === 10), '10 Hz tremolo');
  s = run('breach');
  assert.deepStrictEqual(s[0].frequency.events.map(x => x.value), [220, 55]);
  assert.strictEqual(s[0].type, 'sawtooth');
  s = run('bossSpawn');
  assert.strictEqual(s[0].frequency.events[0].value, 55);
  s = run('bossHit');
  assert.ok(osc(s).some(x => x.type === 'square' && x.frequency.events[0].value === 330));
  assert.ok(osc(s).some(x => x.type === 'triangle' && x.frequency.events[0].value === 660 * 0.8), 'collect at pitch 0.8');
  assert.deepStrictEqual(w.violations, []);
});
test('UI sounds are scaled to 0.4 of gameplay gain; gain option multiplies', () => {
  const w = ready();
  const c = w.ctx();
  const mark = c.nodes.length;
  w.audio.play('uiClick');
  const voiceOut = c.nodes[mark];                         // newVoice() creates the output gain first
  assert.strictEqual(voiceOut.gain.value, 0.4);
  c.advance(5);
  const m2 = c.nodes.length;
  w.audio.play('collect');
  assert.strictEqual(c.nodes[m2].gain.value, 1);
  c.advance(5);
  const m3 = c.nodes.length;
  w.audio.play('uiToggle', { gain: 0.5 });
  assert.ok(Math.abs(c.nodes[m3].gain.value - 0.2) < 1e-12);
});

console.log('limits');
test('same-name rate limit: one per 60 ms', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.play('collect');
  const n1 = c.sources.length;
  w.audio.play('collect'); w.audio.play('collect');
  assert.strictEqual(c.sources.length, n1, 'burst within 60 ms was not dropped');
  w.clock.ms += 59;
  w.audio.play('collect');
  assert.strictEqual(c.sources.length, n1, 'dropped at 59 ms');
  w.clock.ms += 2;                                        // 61 ms since the accepted one
  w.audio.play('collect');
  assert.strictEqual(c.sources.length, n1 + 1, 'accepted at 61 ms');
  w.audio.play('spike');                                  // other names are independent
  assert.ok(c.sources.length > n1 + 1);
});
test('max 12 simultaneous voices; new ones dropped, accepted again once voices end', () => {
  const w = ready();
  const c = w.ctx();
  const longNames = NAMES.filter(n => n !== 'ceilingWarn');
  for (const n of longNames) w.audio.play(n);             // 22 distinct names, none has ended yet
  assert.strictEqual(w.audio._stats().voices, 12);
  const srcCount = c.sources.length;
  w.audio.play('collect', { pitch: 1.1 });                // same name already limited; use a fresh wall time too
  w.clock.ms += 1000;
  w.audio.play('uiToggle');
  w.audio.play('ceilingWarn');
  assert.strictEqual(c.sources.length, srcCount, 'voice beyond the cap was created');
  assert.strictEqual(w.audio._stats().voices, 12);
  c.advance(5);
  assert.strictEqual(w.audio._stats().voices, 0);
  w.audio.play('ceilingWarn');
  assert.strictEqual(w.audio._stats().voices, 1);
});
test('voice whose ended event never arrives is pruned (no permanent cap lock-up)', () => {
  const w = ready();
  const c = w.ctx();
  for (const n of NAMES.slice(0, 12)) w.audio.play(n);
  assert.strictEqual(w.audio._stats().voices, 12);
  // move time forward WITHOUT firing ended events
  c.currentTime += 20; w.clock.ms += 20000;
  w.audio.play('uiClick');
  assert.strictEqual(w.audio._stats().voices, 1);
});
test('ceilingWarn cadence: 500 ms floor, 1.2 s above 75%, 0.6 s above 90% when the forecast is passed', () => {
  const w = ready();
  const c = w.ctx();
  const count = () => c.sources.length;
  w.audio.play('ceilingWarn'); const a = count();
  w.clock.ms += 300; w.audio.play('ceilingWarn');
  assert.strictEqual(count(), a, '300 ms later must be dropped');
  w.clock.ms += 300; w.audio.play('ceilingWarn');
  assert.ok(count() > a, '600 ms later must pass');
  c.advance(5);
  const w2 = ready();
  const c2 = w2.ctx();
  w2.audio.play('ceilingWarn', { forecast: 80 }); const b = c2.sources.length;
  w2.clock.ms += 700; w2.audio.play('ceilingWarn', { forecast: 80 });
  assert.strictEqual(c2.sources.length, b, 'above 75%: 700 ms is too soon');
  w2.clock.ms += 500; w2.audio.play('ceilingWarn', { forecast: 80 });
  assert.ok(c2.sources.length > b, 'above 75%: 1.2 s passes');
  const b2 = c2.sources.length;
  w2.clock.ms += 600; w2.audio.play('ceilingWarn', { forecast: 95 });
  assert.ok(c2.sources.length > b2, 'above 90%: 0.6 s passes');
});

console.log('mute / volume / suspend');
test('muted state silences play(); unmuting restores it', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.setMuted(true);
  assert.strictEqual(w.audio.isMuted(), true);
  const n0 = c.nodes.length;
  for (const n of NAMES) w.audio.play(n);
  assert.strictEqual(c.nodes.length, n0, 'nodes created while muted');
  const master = c.nodes.find(n => n.kind === 'gain');
  const last = master.gain.events[master.gain.events.length - 1];
  assert.strictEqual(last.value, 0, 'master ramps to 0');
  w.audio.setMuted(false);
  assert.strictEqual(w.audio.isMuted(), false);
  const last2 = master.gain.events[master.gain.events.length - 1];
  assert.strictEqual(last2.value, 0.8, 'master ramps back to volume');
  w.clock.ms += 1000;
  w.audio.play('collect');
  assert.ok(c.nodes.length > n0);
});
test('muting before init takes effect once init runs', () => {
  const w = makeWorld();
  w.audio.setMuted(true);
  assert.strictEqual(w.audio.isMuted(), true);
  w.audio.init();
  const c = w.ctx();
  const master = c.nodes.find(n => n.kind === 'gain');
  assert.strictEqual(master.gain.value, 0);
  const n0 = c.nodes.length;
  w.audio.play('collect'); w.audio.play('victory');
  assert.strictEqual(c.nodes.length, n0);
  w.audio.setMuted(false);
  assert.ok(master.gain.events.some(e => e.type === 'target' && e.value === 0.8));
});
test('setVolume clamps, ignores junk, is applied to the master gain with a ramp, and works before init', () => {
  const w = makeWorld();
  w.audio.setVolume(0.25);
  w.audio.init();
  const c = w.ctx();
  const master = c.nodes.find(n => n.kind === 'gain');
  assert.strictEqual(master.gain.value, 0.25, 'pre-init volume applied at init');
  w.audio.setVolume(0.6);
  let e = master.gain.events[master.gain.events.length - 1];
  assert.deepStrictEqual([e.type, e.value], ['target', 0.6]);
  assert.ok(e.tc > 0 && e.tc < 0.1, 'short ramp');
  w.audio.setVolume(5);  e = master.gain.events[master.gain.events.length - 1]; assert.strictEqual(e.value, 1);
  w.audio.setVolume(-5); e = master.gain.events[master.gain.events.length - 1]; assert.strictEqual(e.value, 0);
  w.audio.setVolume(0.4);
  const count = master.gain.events.length;
  w.audio.setVolume(NaN); w.audio.setVolume('loud'); w.audio.setVolume(undefined);
  assert.strictEqual(master.gain.events.length, count, 'junk ignored');
  assert.strictEqual(w.audio._stats().volume, 0.4);
});
test('suspend() suspends the context and silences play(); resume() restores', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.suspend();
  assert.strictEqual(c.state, 'suspended');
  const n0 = c.nodes.length;
  w.audio.play('collect');
  assert.strictEqual(c.nodes.length, n0, 'nothing scheduled while suspended');
  w.audio.init();                                           // a stray gesture must not undo a deliberate suspend
  assert.strictEqual(c.state, 'suspended');
  w.audio.resume();
  assert.strictEqual(c.state, 'running');
  w.audio.play('collect');
  assert.ok(c.nodes.length > n0);
});

console.log('selfTest');
test('selfTest plays every name 300 ms apart in table order, and is silent when muted', () => {
  const w = ready();
  const c = w.ctx();
  const order = [];
  const real = w.audio.play;
  w.audio.play = function (name, o) { order.push(name); return real.call(w.audio, name, o); };
  const before = c.nodes.length;
  w.audio.selfTest();
  assert.strictEqual(order.length, 1, 'first sound plays immediately');
  const delays = w.timers.map(t => t.delay);
  assert.deepStrictEqual(delays, NAMES.slice(1).map((_, i) => (i + 1) * 300));
  w.runTimers();
  assert.deepStrictEqual(order, NAMES);
  assert.ok(c.nodes.length > before);
  assert.ok(w.audio._stats().voices <= 12);
  assert.deepStrictEqual(w.violations, []);
  assert.strictEqual(w.consoleCalls.length, 0);
  // muted: the sequence runs but nothing sounds
  const w2 = ready();
  w2.audio.setMuted(true);
  const n0 = w2.ctx().nodes.length;
  w2.audio.selfTest(); w2.runTimers();
  assert.strictEqual(w2.ctx().nodes.length, n0);
});
test('calling selfTest twice does not double-schedule', () => {
  const w = ready();
  w.audio.selfTest(); w.audio.selfTest();
  assert.strictEqual(w.timers.filter(t => !t.cancelled).length, NAMES.length - 1);
});

console.log('robustness');
test('unknown / malformed names and options never throw and make no sound', () => {
  const w = ready();
  const c = w.ctx();
  const n0 = c.nodes.length;
  for (const bad of ['', 'nope', 'constructor', '__proto__', 'toString', 'hasOwnProperty', undefined, null, 0, 42, {}, [], () => 1, Symbol('x')]) {
    w.audio.play(bad); w.audio.play(bad, { pitch: 2 }); w.audio.play(bad, null);
  }
  assert.strictEqual(c.nodes.length, n0);
  assert.strictEqual(w.consoleCalls.length, 0);
});
test('missing AudioContext: everything is a safe no-op', () => {
  const w = makeWorld('none');
  assert.doesNotThrow(() => {
    w.audio.init(); w.audio.init();
    for (const n of NAMES) w.audio.play(n, { pitch: 2, gain: 0.5 });
    w.audio.setMuted(true); w.audio.setMuted(false); w.audio.setVolume(0.3);
    w.audio.suspend(); w.audio.resume(); w.audio.selfTest();
  });
  assert.strictEqual(w.contexts.length, 0);
  assert.strictEqual(w.timers.length, 0);
  assert.strictEqual(w.audio.isMuted(), false);
  assert.strictEqual(w.consoleCalls.length, 0);
});
test('AudioContext constructor that throws: runs silent, does not retry on every gesture', () => {
  const w = makeWorld('throws');
  assert.doesNotThrow(() => {
    w.audio.init(); w.audio.init();
    for (const n of NAMES) w.audio.play(n);
    w.audio.selfTest(); w.audio.suspend(); w.audio.resume(); w.audio.setVolume(1); w.audio.setMuted(true);
  });
  assert.strictEqual(w.contexts.length, 0);
  assert.strictEqual(w.audio._stats().state, 'none');
  assert.strictEqual(w.consoleCalls.length, 0);
});
test('a recipe that blows up half way is aborted, released, and reported once via console.error', () => {
  const w = ready();
  const c = w.ctx();
  const realOsc = c.createOscillator.bind(c);
  let made = 0;
  c.createOscillator = () => { if (++made === 2) throw new Error('boom'); return realOsc(); };
  assert.doesNotThrow(() => { w.audio.play('cleanup'); w.clock.ms += 500; w.audio.play('cleanup'); });
  c.advance(5);
  assert.strictEqual(w.audio._stats().voices, 0);
  const errs = w.consoleCalls.filter(x => x[0] === 'error');
  assert.strictEqual(errs.length, 1, 'reported once, not on every call');
  assert.strictEqual(w.consoleCalls.length, errs.length, 'only console.error is ever used');
});
test('context in "suspended" (autoplay blocked) state gets resume() attempts on play, and rejection is swallowed', () => {
  const w = ready();
  const c = w.ctx();
  c.state = 'suspended';
  c.resume = () => { c.resumeCalls++; return Promise.reject(new Error('NotAllowedError')); };
  const before = c.resumeCalls;
  assert.doesNotThrow(() => w.audio.play('collect'));
  assert.ok(c.resumeCalls > before);
  process.on('unhandledRejection', () => { /* would fail the run if our catch were missing */ });
});

/* ------------------------------------------------------------------ brief section 7: event sounds, music layers, limiter */

const EVENTS = ['spawn', 'saveEat', 'wasteEat', 'tailCut', 'nearMiss', 'danger', 'latch', 'decoyWrong', 'monthCadence', 'deathHit'];
// A natural minor pitch classes (A B C D E F G), the key of the music loop
const IN_A_MINOR = f => [9, 11, 0, 2, 4, 5, 7].includes(((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12);
const span = list => Math.max(...list.map(s => s.stopTime)) - Math.min(...list.map(s => s.startTime));
function tickMusic(w) { const iv = w.intervals.filter(t => !t.cancelled); if (iv.length) iv[iv.length - 1].fn(); }
// The music graph is built in one go: lowpass, bus (-> master), bass, tension bus, lift bus.
function musicNodes(c) {
  const master = c.nodes.find(n => n.kind === 'gain');
  const filter = c.nodes.find(n => n.kind === 'biquad' && n.outputs.length && n.outputs[0].outputs.includes(master));
  const i = c.nodes.indexOf(filter);
  return { master, filter, bus: c.nodes[i + 1], bass: c.nodes[i + 2], tension: c.nodes[i + 3], lift: c.nodes[i + 4] };
}

console.log('section 7 event sounds');
test('every event recipe exists, schedules cleanly, and lasts under 250 ms (monthCadence excepted)', () => {
  const w = ready();
  const c = w.ctx();
  assert.deepStrictEqual(Array.from(w.audio.eventNames), EVENTS);
  for (const name of EVENTS) {
    const i = c.sources.length, n0 = c.nodes.length;
    w.audio.play(name);
    const mine = c.sources.slice(i);
    assert.ok(mine.length >= 1, name + ' made no sound');
    const len = span(mine);
    if (name === 'monthCadence') assert.ok(len > 0.25 && len < 1.5, 'monthCadence length ' + len);
    else assert.ok(len < 0.25, name + ' lasts ' + Math.round(len * 1000) + ' ms');
    c.advance(5);
    assert.strictEqual(w.audio._stats().voices, 0, name + ' voice not released');
    assert.strictEqual(c.nodes.slice(n0).filter(n => !n.disconnected).length, 0, name + ' leaked nodes');
  }
  assert.deepStrictEqual(w.violations, []);
  assert.strictEqual(w.consoleCalls.length, 0);
});
test('event sounds and the music loop are tuned to A natural minor; spawn honours {pitch} and stays in key', () => {
  const w = ready();
  const c = w.ctx();
  for (const name of EVENTS) {
    for (const p of name === 'spawn' ? [0.5, 0.8, 1, 1.13, 1.37, 2] : [1]) {
      const i = c.sources.length;
      w.clock.ms += 100;
      w.audio.play(name, { pitch: p });
      for (const s of c.sources.slice(i)) {
        if (s.kind !== 'oscillator' || !s.frequency.events.length) continue;
        const f = s.frequency.events[0].value;
        assert.ok(IN_A_MINOR(f), name + ' (pitch ' + p + ') plays ' + f.toFixed(2) + ' Hz, outside A minor');
      }
      c.advance(5);
    }
  }
  const spawnF = p => { const i = c.sources.length; w.clock.ms += 100; w.audio.play('spawn', { pitch: p }); const f = c.sources[i].frequency.events[0].value; c.advance(5); return f; };
  assert.ok(Math.abs(spawnF(1) - 880) < 0.01, 'spawn is A5 at pitch 1');
  assert.ok(spawnF(1.5) > spawnF(1) && spawnF(0.6) < spawnF(1), 'spawn follows {pitch}');
  // the cadence ends on the home chord with A in the bass
  let i = c.sources.length; w.audio.play('monthCadence');
  const cad = c.sources.slice(i), lastStart = Math.max(...cad.map(s => s.startTime));
  assert.ok(cad.filter(s => s.startTime === lastStart).some(s => s.frequency.events[0].value === 110), 'cadence resolves to A');
  c.advance(5);
  // the music loop with tension and lift on: every note in the scale
  w.audio.music(true); w.audio.setTension(1); w.audio.lift();
  i = c.sources.length;
  for (let k = 0; k < 30; k++) { tickMusic(w); c.advance(0.1); }
  const notes = c.sources.slice(i).filter(s => s.kind === 'oscillator');
  assert.ok(notes.length > 20, 'music scheduled notes: ' + notes.length);
  for (const s of notes) assert.ok(IN_A_MINOR(s.frequency.value), 'music note ' + s.frequency.value + ' outside A minor');
  w.audio.music(false);
});
test('tailCut reuses the freed figure (C5 E5 G5) and adds a paper click; freed itself is unchanged', () => {
  const w = ready();
  const c = w.ctx();
  let i = c.sources.length; w.audio.play('freed');
  let s = c.sources.slice(i);
  assert.deepStrictEqual(s.map(x => x.frequency.events[0].value), [523.25, 659.25, 783.99]);
  assert.deepStrictEqual(s.map(x => Math.round((x.startTime - s[0].startTime) * 1000)), [0, 70, 140]);
  c.advance(5);
  i = c.sources.length; w.audio.play('tailCut');
  s = c.sources.slice(i);
  assert.deepStrictEqual(s.filter(x => x.kind === 'oscillator').map(x => x.frequency.events[0].value), [523.25, 659.25, 783.99]);
  const click = s.filter(x => x.kind === 'bufferSource');
  assert.ok(click.length >= 1 && click[0].startTime > Math.max(...s.filter(x => x.kind === 'oscillator').map(x => x.startTime)), 'click after the notes');
});

console.log('section 7 music and mix');
test('limiter: last stage before the destination, hard knee, ratio >= 20, fast attack', () => {
  const w = ready();
  const c = w.ctx();
  const lim = c.nodes.find(n => n.kind === 'compressor' && n.outputs.includes(c.destination));
  assert.ok(lim, 'a compressor feeds the destination');
  assert.strictEqual(c.destination && c.nodes.filter(n => n.outputs.includes(c.destination)).length, 1, 'only the limiter feeds the destination');
  assert.strictEqual(lim.knee.value, 0);
  assert.ok(lim.ratio.value >= 20, 'ratio ' + lim.ratio.value);
  assert.ok(lim.attack.value <= 0.002, 'attack ' + lim.attack.value);
  assert.ok(lim.threshold.value <= -3 && lim.threshold.value >= -12, 'threshold ' + lim.threshold.value);
  // every voice and the music bus reach the destination only through the limiter
  w.audio.play('saveEat'); w.audio.music(true); tickMusic(w);
  const reaches = (n, seen = new Set()) => { if (n === lim) return true; if (seen.has(n)) return false; seen.add(n); return n.outputs.length > 0 && n.outputs.every(o => o !== c.destination && reaches(o, seen)); };
  for (const n of c.nodes) if (n.kind !== 'destination' && n !== lim && n.outputs.length) assert.ok(reaches(n), n.kind + ' bypasses the limiter');
  w.audio.music(false);
});
test('peak with 1 vs 10 simultaneous sounds (static model of the real chain; the fake context renders no samples)', () => {
  // Input peak = coherent sum of each voice's envelope peaks x voice gain x master volume (an upper bound).
  // Output = glue compressor then limiter, both as hard-knee static curves with the parameters init() set.
  const w = ready();
  const c = w.ctx();
  const [glue, lim] = c.nodes.filter(n => n.kind === 'compressor');
  // Hard-knee static curve plus the automatic make-up gain browsers add (WebKit/Chromium compressor kernel:
  // make-up = (1 / gain at 0 dBFS input) ^ 0.6).
  const raw = (db, node) => (db <= node.threshold.value ? db : node.threshold.value + (db - node.threshold.value) / node.ratio.value);
  const curve = (db, node) => raw(db, node) - 0.6 * raw(0, node);
  const db = x => 20 * Math.log10(x);
  const master = c.nodes.find(n => n.kind === 'gain');
  const peakOf = names => {
    const n0 = c.nodes.length;
    for (const nm of names) { w.clock.ms += 100; w.audio.play(nm); }
    const mine = c.nodes.slice(n0);
    const outs = mine.filter(n => n.kind === 'gain' && n.outputs.includes(master));          // one per voice
    const voiceOf = n => { let x = n; for (let k = 0; k < 6 && x; k++) { if (outs.includes(x)) return x; x = x.outputs[0]; } return null; };
    let total = 0;
    for (const g of mine) {
      if (g.kind !== 'gain') continue;
      const lin = g.gain.events.filter(e => e.type === 'lin').map(e => e.value);
      const v = lin.length && voiceOf(g);
      if (v) total += Math.max(...lin) * v.gain.value * (g.outputs[0] !== v && g.outputs[0].kind === 'gain' ? g.outputs[0].gain.value : 1);
    }
    c.advance(5);
    return curve(curve(db(total * 0.8), glue), lim);
  };
  const one = peakOf(['deathHit']);
  const ten = peakOf(EVENTS.filter(n => n !== 'monthCadence').concat(['bigSpike']));
  const ceiling = curve(0, lim);                           // what a 0 dBFS input to the limiter comes out at
  console.log('       model peak: 1 sound ' + one.toFixed(2) + ' dBFS, 10 sounds ' + ten.toFixed(2) + ' dBFS, ceiling ' + ceiling.toFixed(2) + ' dBFS');
  assert.ok(Math.abs(ten - one) < 1, '1 vs 10 sounds differ by ' + (ten - one).toFixed(2) + ' dB');
  assert.ok(ten < -1 && one < -1, 'peak stays under -1 dBFS (no clipping)');
});
test('setTension / lift / duck / cutMusic exist and never throw, before init, without music, and with junk input', () => {
  const calls = w => {
    for (const x of [0, 0.5, 1, -1, 7, NaN, 'x', null, undefined]) { w.audio.setTension(x); w.audio.duck(x); }
    w.audio.lift(); w.audio.lift(); w.audio.cutMusic(); w.audio.cutMusic();
  };
  for (const fn of ['setTension', 'lift', 'duck', 'cutMusic']) assert.strictEqual(typeof makeWorld().audio[fn], 'function', fn);
  const pre = makeWorld();
  assert.doesNotThrow(() => calls(pre));
  assert.strictEqual(pre.contexts.length, 0, 'no context before init');
  assert.doesNotThrow(() => calls(makeWorld('none')));
  const w = ready();
  assert.doesNotThrow(() => calls(w));
  w.audio.music(true); tickMusic(w);
  assert.doesNotThrow(() => calls(w));
  assert.deepStrictEqual(w.violations, []);
  assert.strictEqual(w.consoleCalls.length, 0);
});
test('setTension fades the tension layer in and out; the Forecast above warnAt also raises it', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.music(true); tickMusic(w);
  const bus = musicNodes(c).tension;
  assert.ok(bus && bus.gain.value === 0 && bus.outputs.includes(musicNodes(c).filter), 'tension bus starts silent');
  w.audio.setTension(1);
  let e = bus.gain.events[bus.gain.events.length - 1];
  assert.deepStrictEqual([e.type, e.value], ['target', 1]);
  assert.ok(e.tc >= 0.1, 'fades, does not jump');
  w.audio.setTension(0);
  e = bus.gain.events[bus.gain.events.length - 1];
  assert.deepStrictEqual([e.type, e.value], ['target', 0]);
  w.audio.setIntensity(0.5);
  assert.strictEqual(w.audio._musicStats().tension, 0, 'forecast 50%: no tension');
  w.audio.setIntensity(0.9);
  assert.strictEqual(w.audio._musicStats().tension, 1, 'forecast at panicAt: full tension');
  w.audio.music(false);
});
test('lift plays the lift layer for exactly 2 bars (16 eighth notes)', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.music(true); tickMusic(w);
  const liftBus = musicNodes(c).lift;
  assert.ok(liftBus.outputs.includes(musicNodes(c).bus), 'lift bus feeds the music bus directly (no lowpass)');
  w.audio.lift();
  const liftNotes = new Set();
  for (let k = 0; k < 80; k++) {                          // count before the notes end (ended notes disconnect)
    tickMusic(w);
    for (const n of c.nodes) if (n.kind === 'gain' && n.outputs.includes(liftBus)) liftNotes.add(n);
    c.advance(0.1);
  }
  assert.strictEqual(liftNotes.size, 16, 'lift notes: ' + liftNotes.size);
  assert.strictEqual(w.audio._musicStats().lift, 0);
  w.audio.music(false);
});
test('duck dips the bass for 100 ms and brings it back; saveEat ducks before its rising figure', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.music(true); tickMusic(w);
  const bass = musicNodes(c).bass;
  assert.ok(bass.outputs.includes(musicNodes(c).filter), 'bass gain');
  w.audio.duck(100);
  let ev = bass.gain.events.filter(e => e.type === 'target');
  assert.ok(ev.length === 2 && ev[0].value < 0.5 && ev[0].time === c.currentTime, 'ducks now');
  assert.ok(Math.abs(ev[1].time - ev[0].time - 0.1) < 1e-9 && ev[1].value === 1, 'back after 100 ms');
  c.advance(1);
  const i = c.sources.length;
  w.audio.play('saveEat');
  ev = bass.gain.events.filter(e => e.type === 'target');
  const duckAt = ev[ev.length - 2].time;
  const notes = c.sources.slice(i);
  assert.ok(Math.min(...notes.map(s => s.startTime)) > duckAt, 'figure starts after the duck');
  assert.ok(notes.length === 2 && notes[1].frequency.events[0].value > notes[0].frequency.events[0].value, 'rising two-note figure');
  w.audio.music(false);
});
test('cutMusic silences every music layer inside 50 ms and stops the loop; music(true) brings it back', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.music(true); w.audio.setTension(1); w.audio.lift(); tickMusic(w);
  const bus = musicNodes(c).bus;
  w.audio.cutMusic();
  const ramp = bus.gain.events.find(e => e.type === 'lin');
  assert.ok(ramp && ramp.value === 0 && ramp.time - c.currentTime <= 0.05, 'linear ramp to 0 inside 50 ms');
  assert.ok(!bus.gain.events.some(e => e.time > ramp.time), 'nothing scheduled after the cut');
  assert.strictEqual(w.audio._musicStats().on, false);
  const n0 = c.sources.length;
  for (const iv of w.intervals) iv.fn();                 // even a stale scheduler tick schedules nothing
  assert.strictEqual(c.sources.length, n0, 'no notes after the cut');
  w.audio.music(true);
  const back = bus.gain.events[bus.gain.events.length - 1];
  assert.ok(back.type === 'target' && back.value > 0, 'music(true) restores the bus');
  w.audio.music(false);
});
test('mute still silences everything: event sounds, music layers, duck / lift / tension', () => {
  const w = ready();
  const c = w.ctx();
  w.audio.music(true); tickMusic(w);
  w.audio.setMuted(true);
  const n0 = c.nodes.length;
  for (const n of EVENTS.concat(NAMES)) w.audio.play(n);
  w.audio.setTension(1); w.audio.lift();
  for (let k = 0; k < 10; k++) { tickMusic(w); c.advance(0.1); }
  assert.strictEqual(c.nodes.length, n0, 'nodes created while muted');
  const master = c.nodes.find(n => n.kind === 'gain');
  assert.strictEqual(master.gain.events[master.gain.events.length - 1].value, 0, 'master at 0 (covers music already scheduled)');
  w.audio.music(false);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', with FAILURES' : ', 0 failed'));
