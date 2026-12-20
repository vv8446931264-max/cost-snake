/* 06-persistence.js — CS.persist: namespaced localStorage with an in-memory fallback, plus the top-5 leaderboard. */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  const PREFIX = 'cs.v1.';
  // The only keys this game may ever write (SPEC 11.9). The API key is never among them.
  const ALLOWED = ['leaderboard', 'sound', 'volume', 'motion', 'seenHint', 'lessonCards', 'seenTutorial', 'music', 'cvd', 'track', 'steer', 'haptics', 'speak', 'review', 'runs', 'seen'];
  const GRADES = ['S', 'A', 'B', 'C'];
  // Serialized copy of everything written in this tab. It serves reads when localStorage is unavailable
  // (file:// quirks, private mode, data: URLs) and always holds the newest write.
  const memory = new Map();

  function store() {
    try { return window.localStorage || null; } catch (e) { return null; }
  }
  function isAllowed(key) { return typeof key === 'string' && ALLOWED.indexOf(key) !== -1; }
  function size() {
    const c = CS.CONFIG && CS.CONFIG.leaderboard;
    return (c && c.size) || 5;
  }

  /* ---------------- key/value ---------------- */
  function get(key, fallback) {
    if (!isAllowed(key)) return fallback;
    let raw = null;
    if (memory.has(key)) {
      raw = memory.get(key);
    } else {
      try { const s = store(); if (s) raw = s.getItem(PREFIX + key); } catch (e) { raw = null; }
    }
    if (raw === null || raw === undefined) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  // Returns true when the value was accepted (written to localStorage and/or the in-memory fallback),
  // false when the key is not allowed or the value cannot be serialized.
  function set(key, value) {
    if (!isAllowed(key)) return false;
    let raw;
    try { raw = JSON.stringify(value); } catch (e) { return false; }
    if (typeof raw !== 'string') return false;
    memory.set(key, raw);
    try { const s = store(); if (s) s.setItem(PREFIX + key, raw); } catch (e) { /* quota or blocked: the memory copy still serves this tab */ }
    return true;
  }

  /* ---------------- leaderboard ---------------- */
  function cleanInitials(v) {
    const s = String(v === null || v === undefined ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    return (s + '---').slice(0, 3);
  }

  // Normalizes an Entry (from storage or from a caller); returns null when it has no usable savings figure.
  function clean(e) {
    if (!e || typeof e !== 'object') return null;
    const savings = Number(e.savings);
    if (e.savings === null || e.savings === undefined || !Number.isFinite(savings)) return null;
    return {
      initials: cleanInitials(e.initials),
      savings: Math.round(savings),
      month: typeof e.month === 'string' ? e.month : '',
      grade: GRADES.indexOf(e.grade) !== -1 ? e.grade : null,
      dateISO: typeof e.dateISO === 'string' ? e.dateISO : '',
      seed: (typeof e.seed === 'number' && Number.isFinite(e.seed)) || typeof e.seed === 'string' ? e.seed : null,
    };
  }

  // Sorted descending by savings, at most 5. Array sort is stable, so ties keep stored (= earlier) order.
  function load() {
    const raw = get('leaderboard', []);
    const list = Array.isArray(raw) ? raw.map(clean).filter(Boolean) : [];
    list.sort((a, b) => b.savings - a.savings);
    return list.slice(0, size());
  }

  function qualifies(savings) {
    const s = Number(savings);
    if (savings === null || savings === undefined || !Number.isFinite(s) || s <= 0) return false;
    const list = load();
    return list.length < size() || s > list[list.length - 1].savings;
  }

  // Inserts the entry and returns its rank (1-5), or null when it does not make the board.
  // A new entry ranks below existing entries with equal savings (ties keep the earlier entry).
  function submit(entry) {
    const e = clean(entry);
    if (!e || e.savings <= 0) return null;
    if (!e.dateISO) { try { e.dateISO = new Date().toISOString(); } catch (err) { e.dateISO = ''; } }
    const list = load();
    let idx = list.findIndex(x => x.savings < e.savings);
    if (idx === -1) idx = list.length;
    if (idx >= size()) return null;
    list.splice(idx, 0, e);
    set('leaderboard', list.slice(0, size()));
    return idx + 1;
  }

  CS.persist = { get, set, leaderboard: { load, qualifies, submit } };
})();
