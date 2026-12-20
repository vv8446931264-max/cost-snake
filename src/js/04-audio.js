/* 04-audio.js — CS.audio: every sound is synthesized at runtime with Web Audio (SPEC §7). No files, no network.
 *
 *   CS.audio.init()                       create AudioContext + master GainNode + DynamicsCompressor; idempotent;
 *                                         main calls it on the first keydown / pointerdown (no sound before that)
 *   CS.audio.play(name, {pitch, gain})    never throws; silent before init, while muted, while suspended, or for unknown names
 *   CS.audio.setMuted(b) / isMuted()      mute works before init too (applied when init runs); nothing is persisted here
 *   CS.audio.setVolume(v)                 0..1, ramped onto the master gain
 *   CS.audio.suspend() / resume()         visibility change
 *   CS.audio.selfTest()                   plays every name 300 ms apart, table order (needs init)
 *   CS.audio.names                        frozen list of the sound names
 *
 * Signal chain: voice (one play() call) -> voice out GainNode (gain opt, x0.4 for UI) -> master -> compressor -> destination.
 * Voices clean up after themselves: every source is stopped on schedule and, once the last one has ended,
 * every node of the voice is disconnected. Exponential ramps always target FLOOR (>0), never 0.
 *
 * Extras beyond the contract (all optional, ignorable by main):
 *   play('ceilingWarn', { forecast })  enforces the SPEC cadence itself (1.2 s above 75%, 0.6 s above 90%); without it a
 *                                      500 ms floor applies so the warning can never be spammed
 *   CS.audio._stats()                  { voices, state, muted, volume } for tests / debug
 */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  const NAMES = Object.freeze([
    'collect', 'spike', 'bigSpike', 'cleanup', 'riLock', 'riUnlock', 'opusActivate',
    'denied', 'ceilingWarn', 'breach', 'audit', 'monthEnd', 'printTick', 'cashRegister',
    'bossSpawn', 'bossHit', 'bossDefeat', 'victory', 'uiClick', 'uiToggle',
  ]);

  const FLOOR = 0.0001;         // exponential ramps decay to this, never to 0
  const MAX_VOICES = 12;
  const MIN_GAP_MS = 60;        // same-name rate limit
  const UI_GAIN = 0.4;          // UI sounds play at 0.4 of gameplay gain
  const LEAD = 0.005;           // seconds between "now" and the first scheduled sample
  const DEFAULT_VOLUME = 0.8;   // matches CS.state default settings.volume
  const NOISE_SECONDS = 1;      // shared white-noise buffer, created once per context
  const SELFTEST_GAP_MS = 300;

  let ctx = null, master = null, noiseBuf = null;
  let failed = false;           // Web Audio unavailable: stay silent, do not retry on every keypress
  let muted = false;
  let volume = DEFAULT_VOLUME;
  let userSuspended = false;    // true between suspend() and resume()
  let testTimers = [];
  const active = new Set();     // live voices
  const lastPlayed = Object.create(null);   // name -> wall-clock ms of the last accepted play
  const reported = Object.create(null);     // names whose recipe error was already logged

  const num = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const hz = f => clamp(f, 20, 18000);
  const noop = () => {};
  const nowMs = () => (typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
    ? performance.now() : Date.now());

  /* ---------------------------------------------------------------- context lifecycle */

  function build() {
    let c = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      c = new AC();
      const m = c.createGain();
      m.gain.value = muted ? 0 : volume;                 // mute / volume set before init take effect here
      const comp = c.createDynamicsCompressor();         // glues overlapping sounds, tames peaks
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      m.connect(comp);
      comp.connect(c.destination);
      const len = Math.max(1, Math.floor(c.sampleRate * NOISE_SECONDS));
      const buf = c.createBuffer(1, len, c.sampleRate);  // one shared noise buffer, reused by every burst
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      ctx = c; master = m; noiseBuf = buf;
      return true;
    } catch (e) {
      try { if (c && typeof c.close === 'function') c.close().catch(noop); } catch (e2) { /* ignore */ }
      ctx = null; master = null; noiseBuf = null;
      return false;
    }
  }

  // Ask a suspended (autoplay-blocked) context to run. Browsers only allow this inside a gesture; failures are fine.
  function wake() {
    try {
      if (!ctx || userSuspended) return;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(noop);
      }
    } catch (e) { /* audio is optional */ }
  }

  function applyMaster() {
    if (!ctx || !master) return;
    const target = muted ? 0 : volume;
    const g = master.gain;
    try {
      const t = ctx.currentTime;
      g.cancelScheduledValues(t);
      if (typeof g.setTargetAtTime === 'function') g.setTargetAtTime(target, t, 0.02);   // ~60 ms smooth ramp
      else g.value = target;
    } catch (e) {
      try { g.value = target; } catch (e2) { /* ignore */ }
    }
  }

  /* ---------------------------------------------------------------- voice bookkeeping */

  function newVoice(gain, pitch) {
    const out = ctx.createGain();
    out.gain.value = gain;
    out.connect(master);
    const v = { out, nodes: [out], sources: [], pending: 0, endAt: ctx.currentTime, pitch, done: false };
    active.add(v);
    return v;
  }

  // Disconnect every node of the voice and forget it.
  function finish(v) {
    if (v.done) return;
    v.done = true;
    active.delete(v);
    for (const n of v.nodes) { try { n.disconnect(); } catch (e) { /* already gone */ } }
    v.nodes.length = 0;
    v.sources.length = 0;
  }

  // A recipe threw half way: stop what was scheduled and release the nodes.
  function abort(v) {
    for (const s of v.sources) { try { s.onended = null; s.stop(); } catch (e) { /* not started */ } }
    finish(v);
  }

  // Count a source towards the voice; the voice is released when its last source ends.
  function track(v, src, endTime) {
    v.pending++;
    if (endTime > v.endAt) v.endAt = endTime;
    v.sources.push(src);
    src.onended = () => { v.pending--; if (v.pending <= 0) finish(v); };
  }

  // Safety net for a voice whose `ended` event never arrived.
  function pruneStale() {
    const t = ctx.currentTime;
    for (const v of Array.from(active)) if (t > v.endAt + 1) finish(v);
  }

  /* ---------------------------------------------------------------- synth building blocks */

  // A, hold, D envelope: linear attack to peak, optional flat hold, exponential decay to FLOOR (never 0).
  function envelope(param, t, a, hold, d, peak) {
    const pk = Math.max(peak, FLOOR * 2);
    param.setValueAtTime(FLOOR, t);
    param.linearRampToValueAtTime(pk, t + a);
    if (hold > 0) param.setValueAtTime(pk, t + a + hold);
    param.exponentialRampToValueAtTime(FLOOR, t + a + hold + d);
  }

  function gainNode(v, value, dest) {
    const g = ctx.createGain();
    g.gain.value = value;
    if (dest) g.connect(dest);
    v.nodes.push(g);
    return g;
  }

  /* One oscillator through its own envelope (and optional lowpass / tremolo).
   *   type, f (Hz at start), to (Hz at end of sweep), sweep (s, default = whole length), t (start time)
   *   a (attack s, default 4 ms), hold (s), d (decay s), peak (gain)
   *   lp / lpTo (lowpass Hz, optionally swept to lpTo over the length), q
   *   trem (Hz of a 0..1 amplitude LFO; the LFO frequency is a modulator, so it is not pitch-scaled)
   *   bus (destination node, default the voice output), send (extra destination, e.g. a delay)
   * Oscillator frequencies are multiplied by the voice pitch. */
  function tone(v, o) {
    const a = o.a === undefined ? 0.004 : o.a;
    const hold = o.hold || 0;
    const dur = a + hold + o.d;
    const end = o.t + dur + 0.02;
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(hz(o.f * v.pitch), o.t);
    if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(hz(o.to * v.pitch), o.t + (o.sweep || dur));
    const g = ctx.createGain();
    envelope(g.gain, o.t, a, hold, o.d, o.peak);
    v.nodes.push(osc, g);
    let head = osc;
    if (o.trem) {
      const tg = ctx.createGain();
      tg.gain.value = 0.5;                                // 0.5 +/- 0.5 -> amplitude swings 0..1
      const depth = ctx.createGain();
      depth.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(o.trem, o.t);
      lfo.connect(depth);
      depth.connect(tg.gain);
      head.connect(tg);
      head = tg;
      v.nodes.push(tg, depth, lfo);
      lfo.start(o.t);
      lfo.stop(end);
      track(v, lfo, end);
    }
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(o.lp, o.t);
      if (o.lpTo) f.frequency.exponentialRampToValueAtTime(o.lpTo, o.t + dur);
      if (o.q) f.Q.value = o.q;
      head.connect(f);
      head = f;
      v.nodes.push(f);
    }
    head.connect(g);
    g.connect(o.bus || v.out);
    if (o.send) g.connect(o.send);
    osc.start(o.t);
    osc.stop(end);
    track(v, osc, end);
  }

  /* One filtered white-noise burst from the shared buffer.
   *   type ('lowpass'|'bandpass'|'highpass'), f (Hz), to (swept Hz), q, t, a, hold, d, peak, bus */
  function noise(v, o) {
    const a = o.a === undefined ? 0.002 : o.a;
    const hold = o.hold || 0;
    const dur = a + hold + o.d;
    const end = o.t + dur + 0.02;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.setValueAtTime(o.f, o.t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, o.t + dur);
    if (o.q) f.Q.value = o.q;
    const g = ctx.createGain();
    envelope(g.gain, o.t, a, hold, o.d, o.peak);
    src.connect(f);
    f.connect(g);
    g.connect(o.bus || v.out);
    v.nodes.push(src, f, g);
    const offset = Math.random() * Math.max(0, noiseBuf.duration - dur - 0.1);
    src.start(o.t, offset, dur + 0.02);
    src.stop(end);
    track(v, src, end);
  }

  // A silent source whose only job is to keep the voice alive (and its nodes connected) until `until`,
  // e.g. for a feedback-delay tail that has no source of its own.
  function keepAlive(v, t, until) {
    const o = ctx.createOscillator();
    const z = gainNode(v, 0, v.out);
    o.connect(z);
    v.nodes.push(o);
    o.start(t);
    o.stop(until);
    track(v, o, until);
  }

  /* ---------------------------------------------------------------- shared recipe parts */

  // collect: triangle 660 -> 990 Hz over 60 ms, A 5 / D 90 ms, gain 0.35. pm = extra pitch multiplier.
  function collectTone(v, t, pm) {
    tone(v, { type: 'triangle', f: 660 * pm, to: 990 * pm, sweep: 0.06, t, a: 0.005, d: 0.09, peak: 0.35 });
  }

  // spike: sawtooth 110 Hz + square 55 Hz, lowpass 600 Hz, A 5 / D 180 ms, total gain 0.4.
  function spikeBody(v, t) {
    tone(v, { type: 'sawtooth', f: 110, t, a: 0.005, d: 0.18, peak: 0.24, lp: 600 });
    tone(v, { type: 'square', f: 55, t, a: 0.005, d: 0.18, peak: 0.16, lp: 600 });
  }

  // opusActivate: triangle arpeggio C5-E5-G5-C6, 70 ms per note, through a 120 ms feedback delay (feedback 0.25, wet 0.25).
  function opusArpeggio(v, t, pm) {
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.12;
    v.nodes.push(delay);
    const send = gainNode(v, 1, delay);
    const feedback = gainNode(v, 0.25, delay);
    delay.connect(feedback);
    const wet = gainNode(v, 0.25, v.out);
    delay.connect(wet);
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => {
      tone(v, { type: 'triangle', f: f * pm, t: t + i * 0.07, a: 0.004, d: 0.066, peak: 0.3, send });
    });
    keepAlive(v, t, t + notes.length * 0.07 + 0.8);       // room for the echo tail
  }

  /* ---------------------------------------------------------------- the sound bank (SPEC §7) */
  // Each recipe is build(v, t): v = voice, t = start time. `ui` sounds are scaled by UI_GAIN.

  const RECIPES = Object.create(null);

  RECIPES.collect = { build(v, t) { collectTone(v, t, 1); } };

  RECIPES.spike = { build(v, t) { spikeBody(v, t); } };

  RECIPES.bigSpike = {
    build(v, t) {
      spikeBody(v, t);
      noise(v, { type: 'lowpass', f: 300, t, a: 0.003, d: 0.117, peak: 0.5 });          // 120 ms rumble
    },
  };

  RECIPES.cleanup = {
    build(v, t) {
      [880, 660, 440].forEach((f, i) => {                                                // 50 ms blips, 40 ms apart
        tone(v, { type: 'sine', f, t: t + i * 0.09, a: 0.003, d: 0.047, peak: 0.3 });
      });
      noise(v, { type: 'bandpass', f: 600, to: 3000, q: 1, t: t + 0.27, a: 0.01, d: 0.07, peak: 0.25 });   // 80 ms swoosh
    },
  };

  RECIPES.riLock = {
    build(v, t) { tone(v, { type: 'square', f: 220, t, a: 0.002, d: 0.038, peak: 0.25, lp: 2000 }); },
  };

  RECIPES.riUnlock = {
    build(v, t) { tone(v, { type: 'sine', f: 440, t, a: 0.003, d: 0.057, peak: 0.25 }); },
  };

  RECIPES.opusActivate = { build(v, t) { opusArpeggio(v, t, 1); } };

  // Waste freed from the tail: three rising notes (C5 E5 G5).
  RECIPES.freed = { build(v, t) { [523.25, 659.25, 783.99].forEach((f, i) => tone(v, { type: 'sine', f, t: t + i * 0.07, a: 0.003, d: 0.09, peak: 0.24 })); } };

  // Film sounds for the lesson trailers: air whoosh, rising swell, sub impact, soft UI tick.
  RECIPES.whoosh = {
    build(v, t) {
      noise(v, { type: 'bandpass', f: 280, to: 3200, q: 0.9, t, a: 0.14, d: 0.22, peak: 0.32 });
      tone(v, { type: 'sine', f: 140, to: 70, t, a: 0.05, d: 0.25, peak: 0.12 });
    },
  };
  RECIPES.swell = {
    build(v, t) {
      noise(v, { type: 'bandpass', f: 200, to: 2600, q: 1.2, t, a: 1.1, d: 0.12, peak: 0.16 });
      tone(v, { type: 'sine', f: 220, to: 440, t, a: 1.0, d: 0.2, peak: 0.05 });
    },
  };
  RECIPES.boom = {
    build(v, t) {
      tone(v, { type: 'sine', f: 95, to: 36, t, a: 0.003, d: 0.7, peak: 0.55 });
      noise(v, { type: 'lowpass', f: 420, t, a: 0.002, d: 0.28, peak: 0.28 });
    },
  };
  RECIPES.tick = { build(v, t) { tone(v, { type: 'sine', f: 2100, t, a: 0.002, d: 0.025, peak: 0.07 }); } };

  RECIPES.denied = {
    build(v, t) { tone(v, { type: 'square', f: 160, t, a: 0.003, d: 0.077, peak: 0.25, lp: 1800 }); },
  };

  RECIPES.ceilingWarn = {
    build(v, t) { tone(v, { type: 'sine', f: 90, t, a: 0.01, d: 0.11, peak: 0.15, trem: 10 }); },
  };

  RECIPES.breach = {
    build(v, t) {                                                                        // 500 ms: saw falls 220 -> 55 Hz, lowpass closes 2000 -> 200 Hz
      tone(v, { type: 'sawtooth', f: 220, to: 55, sweep: 0.5, t, a: 0.005, hold: 0.2, d: 0.295, peak: 0.5, lp: 2000, lpTo: 200, q: 1 });
    },
  };

  RECIPES.audit = {
    build(v, t) {
      for (let i = 0; i < 2; i++) tone(v, { type: 'square', f: 110, t: t + i * 0.12, a: 0.003, d: 0.087, peak: 0.5, lp: 900 });
    },
  };

  RECIPES.monthEnd = {
    build(v, t) {
      tone(v, { type: 'sine', f: 523, t, a: 0.004, d: 0.086, peak: 0.3 });
      tone(v, { type: 'sine', f: 784, t: t + 0.09, a: 0.004, d: 0.086, peak: 0.3 });
    },
  };

  RECIPES.printTick = {
    build(v, t) { noise(v, { type: 'bandpass', f: 3000, q: 1.5, t, a: 0.001, d: 0.007, peak: 0.12 }); },
  };

  RECIPES.cashRegister = {
    build(v, t) {
      noise(v, { type: 'lowpass', f: 800, t, a: 0.004, d: 0.056, peak: 0.3 });           // drawer, 60 ms
      const b = t + 0.07;                                                                 // bell, 70 ms after the drawer
      tone(v, { type: 'sine', f: 2093, t: b, a: 0.002, d: 0.5, peak: 0.2 });
      tone(v, { type: 'sine', f: 2637, t: b, a: 0.002, d: 0.5, peak: 0.2 });
    },
  };

  RECIPES.bossSpawn = {
    build(v, t) {                                                                        // 800 ms swell, then a short release
      tone(v, { type: 'sawtooth', f: 55, t, a: 0.65, d: 0.15, peak: 0.4, lp: 250 });
    },
  };

  RECIPES.bossHit = {
    build(v, t) {
      tone(v, { type: 'square', f: 330, t, a: 0.002, d: 0.048, peak: 0.25, lp: 2500 });
      collectTone(v, t, 0.8);
    },
  };

  RECIPES.bossDefeat = {
    build(v, t) {
      opusArpeggio(v, t, 1.5);
      noise(v, { type: 'bandpass', f: 300, to: 4000, q: 1.2, t, a: 0.02, d: 0.28, peak: 0.3 });      // 300 ms sweep
    },
  };

  RECIPES.victory = {
    build(v, t) {                                                                        // 1.8 s fanfare, bus gain 0.5
      const bus = gainNode(v, 0.5, v.out);
      const chords = [
        { at: 0.0, hold: 0.25, d: 0.14, notes: [523, 659, 784] },                         // C  E  G   (400 ms)
        { at: 0.4, hold: 0.25, d: 0.14, notes: [587, 740, 880] },                         // D  F# A   (400 ms)
        { at: 0.8, hold: 0.3, d: 0.69, notes: [784, 988, 1175, 1568] },                   // G  B  D  G (rings to 1.8 s)
      ];
      for (const c of chords) {
        for (const f of c.notes) tone(v, { type: 'triangle', f, t: t + c.at, a: 0.01, hold: c.hold, d: c.d, peak: 0.25, bus });
      }
    },
  };

  RECIPES.uiClick = {
    ui: true,
    build(v, t) { tone(v, { type: 'sine', f: 1000, t, a: 0.002, d: 0.018, peak: 0.15 }); },
  };

  RECIPES.uiToggle = {
    ui: true,
    build(v, t) { tone(v, { type: 'sine', f: 1200, t, a: 0.002, d: 0.028, peak: 0.15 }); },
  };

  /* ---------------------------------------------------------------- rate limiting */

  // Minimum wall-clock gap between two accepted plays of the same name.
  function gapFor(name, opts) {
    if (name !== 'ceilingWarn') return MIN_GAP_MS;
    // SPEC §7: at most once per 1.2 s above 75% Forecast, once per 0.6 s above 90%. Allow 10% jitter.
    const cfg = (CS.CONFIG && CS.CONFIG.fx && CS.CONFIG.fx.ceilingWarnEveryMs) || {};
    const panicAt = (CS.CONFIG && CS.CONFIG.forecast && CS.CONFIG.forecast.panicAt) || 90;
    const warnGap = num(cfg.warn, 1200), panicGap = num(cfg.panic, 600);
    const f = opts && typeof opts === 'object' ? opts.forecast : undefined;
    if (typeof f === 'number' && isFinite(f)) return Math.round((f >= panicAt ? panicGap : warnGap) * 0.9);
    return Math.round(panicGap * 0.9 * 0.93);              // 500 ms floor when the caller does not say the Forecast
  }

  /* ---------------------------------------------------------------- public API */

  const audio = {
    names: NAMES,

    init() {
      try {
        if (!ctx && !failed && !build()) failed = true;     // creation failed: the game runs silent
        wake();
      } catch (e) { failed = true; }
    },

    play(name, opts) {
      let v = null;
      try {
        if (!ctx || muted || userSuspended || typeof name !== 'string') return;
        const recipe = RECIPES[name];
        if (!recipe) return;
        wake();
        const o = opts && typeof opts === 'object' ? opts : {};
        const pitch = clamp(num(o.pitch, 1) > 0 ? num(o.pitch, 1) : 1, 0.25, 4);
        const gain = clamp(num(o.gain, 1), 0, 2);
        if (gain <= 0) return;
        const now = nowMs();
        const last = lastPlayed[name];
        if (last !== undefined && now >= last && now - last < gapFor(name, o)) return;   // rate limit
        pruneStale();
        if (active.size >= MAX_VOICES) return;                                           // voice cap: drop the new one
        lastPlayed[name] = now;
        v = newVoice(gain * (recipe.ui ? UI_GAIN : 1), pitch);
        recipe.build(v, ctx.currentTime + LEAD);
      } catch (e) {
        if (v) abort(v);
        if (!reported[name]) { reported[name] = true; console.error('CS.audio: sound "' + name + '" failed', e); }
      }
    },

    setMuted(b) {
      muted = !!b;
      applyMaster();
    },

    isMuted() { return muted; },

    setVolume(x) {
      if (typeof x !== 'number' || !isFinite(x)) return;
      volume = clamp(x, 0, 1);
      applyMaster();
    },

    suspend() {
      try {
        if (!ctx) return;
        userSuspended = true;
        if (ctx.state === 'running') {
          const p = ctx.suspend();
          if (p && typeof p.catch === 'function') p.catch(noop);
        }
      } catch (e) { /* audio is optional */ }
    },

    resume() {
      try {
        userSuspended = false;
        wake();
      } catch (e) { /* audio is optional */ }
    },

    // Plays every named sound 300 ms apart, in table order. Needs init(); a no-op otherwise.
    selfTest() {
      try {
        if (!ctx) return;
        for (const t of testTimers) clearTimeout(t);
        testTimers = [];
        NAMES.forEach((name, i) => {
          if (i === 0) { audio.play(name); return; }
          testTimers.push(setTimeout(() => { audio.play(name); }, i * SELFTEST_GAP_MS));
        });
      } catch (e) { /* audio is optional */ }
    },

    _stats() { return { voices: active.size, state: ctx ? ctx.state : 'none', muted, volume }; },
  };

  /* ---------------------------------------------------------------- adaptive music */
  // A quiet two-voice loop that tightens as the Spend Forecast rises: tempo 92 -> 136 bpm, the lowpass opens, and
  // above 75% a second, dissonant voice joins. Presentation only (wall clock); silent when muted or suspended.
  const music = { on: false, timer: 0, step: 0, next: 0, intensity: 0, bus: null, filter: null };
  const M_BASS = [45, 45, 52, 45, 48, 48, 43, 43];          // MIDI notes, A minor-ish
  const M_LEAD = [69, 72, 76, 72, 74, 72, 71, 67];
  const midi = n => 440 * Math.pow(2, (n - 69) / 12);

  function musicBus() {
    if (music.bus || !ctx) return music.bus;
    music.filter = ctx.createBiquadFilter();
    music.filter.type = 'lowpass';
    music.bus = ctx.createGain();
    music.bus.gain.value = 0.11;
    music.filter.connect(music.bus);
    music.bus.connect(master);
    return music.bus;
  }

  function note(freq, t, dur, type, gain) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = hz(freq);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(music.filter);
    o.start(t); o.stop(t + dur + 0.02);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (e) { /* gone */ } };
  }

  function scheduleMusic() {
    try {
      if (!music.on || !ctx || !musicBus() || muted || userSuspended || ctx.state !== 'running') return;
      const k = music.intensity;
      const stepDur = 60 / (92 + 44 * k) / 2;                // eighth notes
      music.filter.frequency.setTargetAtTime(500 + 2600 * k, ctx.currentTime, 0.3);
      if (music.next < ctx.currentTime) music.next = ctx.currentTime + 0.05;
      while (music.next < ctx.currentTime + 0.25) {
        const i = music.step % 8, t = music.next;
        note(midi(M_BASS[i]), t, stepDur * 0.9, 'triangle', 0.5);
        if (i % 2 === 0) note(midi(M_LEAD[(music.step >> 1) % 8]), t, stepDur * 1.6, 'sine', 0.18 + 0.12 * k);
        if (k > 0.75 && i % 4 === 2) note(midi(M_LEAD[i] + 1), t, stepDur, 'square', 0.06);   // tension voice
        music.step++;
        music.next += stepDur;
      }
    } catch (e) { /* audio is optional */ }
  }

  audio.music = function (on) {
    music.on = !!on;
    clearInterval(music.timer);
    music.timer = 0;
    if (music.on) music.timer = setInterval(scheduleMusic, 100);
  };
  audio.setIntensity = function (x) { music.intensity = clamp(num(x, 0), 0, 1); };

  CS.audio = audio;
})();
