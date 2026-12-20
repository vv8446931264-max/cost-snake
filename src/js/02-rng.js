/* 02-rng.js — CS.rng: seedable mulberry32. Every random decision in the simulation goes through here,
   so one seed reproduces one run. (Particles may use Math.random; nothing else may.) */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  let a = 0;                                   // mulberry32 state, always a uint32

  function seed(n) {
    const v = Number(n);
    a = (Number.isFinite(v) ? Math.floor(v) : 0) >>> 0;
  }

  // [0, 1). Reference mulberry32.
  function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Integer in [lo, hi], both inclusive. Consumes exactly one draw.
  function int(lo, hi) {
    lo = Math.ceil(lo);
    hi = Math.floor(hi);
    if (hi < lo) { const t = lo; lo = hi; hi = t; }
    return lo + Math.floor(next() * (hi - lo + 1));
  }

  // Uniform element. An empty array yields undefined and consumes no draw.
  function pick(arr) {
    if (!arr || !arr.length) return undefined;
    return arr[Math.floor(next() * arr.length)];
  }

  // entries: [[value, weight], ...]. Weight <= 0 (or non-finite) is never picked; all-zero → the first entry's value.
  // A non-empty list always consumes exactly one draw, so the stream position never depends on the weights.
  function weighted(entries) {
    if (!entries || !entries.length) return undefined;
    let total = 0;
    for (let i = 0; i < entries.length; i++) {
      const w = entries[i][1];
      if (w > 0 && Number.isFinite(w)) total += w;
    }
    const r = next() * total;
    if (!(total > 0)) return entries[0][0];
    let acc = 0, last = entries[0][0];
    for (let i = 0; i < entries.length; i++) {
      const w = entries[i][1];
      if (!(w > 0 && Number.isFinite(w))) continue;
      acc += w;
      last = entries[i][0];
      if (r < acc) return last;
    }
    return last;                               // float rounding at the very top of the range
  }

  // ?seed=N (an integer) wins; else ?demo=1 → CONFIG.demo.seed; else a fresh seed. Seeds the generator and returns the seed.
  function seedFromURL() {
    let n = null, demo = false;
    try {
      const q = new URLSearchParams(window.location.search);
      const raw = q.get('seed');
      if (raw !== null && /^\s*-?\d+\s*$/.test(raw)) {
        const v = Number(raw);
        if (Number.isSafeInteger(v)) n = v === 0 ? 0 : v;
      }
      demo = q.get('demo') === '1';
    } catch (e) { /* no usable location: fall through to a fresh seed */ }
    if (n === null && demo) n = CS.CONFIG.demo.seed;
    if (n === null) n = Date.now() % 100000;
    seed(n);
    return n;
  }

  CS.rng = { seed, next, int, pick, weighted, seedFromURL };
})();
