/* 05-input.js — CS.input: one window keydown listener, a 2-deep direction queue, and action keys.
   It never decides what an action means; 18-main does, per screen (CONTRACTS §3). */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  const DIR_KEYS = new Map([
    ['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right'],
    ['w', 'up'], ['s', 'down'], ['a', 'left'], ['d', 'right'],
  ]);
  const ACTION_KEYS = new Map([
    [' ', 'confirm'], ['1', 'answer1'], ['2', 'answer2'], ['3', 'answer3'], ['p', 'pause'], ['Escape', 'back'], ['m', 'mute'], ['Enter', 'confirm'],
    ['r', 'restart'], ['s', 'settings'], ['h', 'help'], ['q', 'title'], ['d', 'download'], ['c', 'copySeed'],
  ]);
  const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

  let queue = [];
  let installed = false;
  const handlers = new Set();

  function depth() {
    const d = CS.CONFIG && CS.CONFIG.snake && CS.CONFIG.snake.inputQueueDepth;
    return d > 0 ? d : 2;
  }

  // A queued dir is usable when it is not the current heading and not a 180° reversal of it.
  function valid(dir, current) {
    return dir !== current && dir !== OPPOSITE[current];
  }

  function enqueue(dir) {
    if (queue.length && queue[queue.length - 1] === dir) return;   // consecutive duplicates collapse
    if (queue.length >= depth()) { queue[queue.length - 1] = dir; return; }   // full: newest replaces the last slot (RI unlock applies the latest)
    queue.push(dir);
  }

  // Normalised key: single characters are lower-cased; named keys ('ArrowUp', 'Enter', 'Escape') pass through.
  // On non-Latin layouts, and on an unshifted AZERTY digit row, fall back to the physical key (e.code).
  function keyOf(e) {
    const k = e.key;
    if (typeof k !== 'string' || !k) return '';
    if (k === 'Spacebar') return ' ';
    if (k === 'Esc') return 'Escape';
    if (k.length !== 1) return k;
    const lower = k.toLowerCase();
    if (/^[a-z0-9 ]$/.test(lower)) return lower;
    const code = typeof e.code === 'string' ? e.code : '';
    let m = /^Key([A-Z])$/.exec(code);
    if (m) return m[1].toLowerCase();
    m = /^Digit([0-9])$/.exec(code);
    if (m && !e.shiftKey) return m[1];
    return lower;
  }

  function isEditable(t) {
    if (!t || typeof t !== 'object') return false;
    const tag = typeof t.tagName === 'string' ? t.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (t.isContentEditable === true) return true;
    if (typeof t.getAttribute === 'function') {
      const ce = t.getAttribute('contenteditable');
      if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true;
    }
    return false;
  }

  // Enter/Space on a button (or a real link) is the browser's own click; leave it alone.
  function isClickable(t) {
    if (!t || typeof t !== 'object') return false;
    const tag = typeof t.tagName === 'string' ? t.tagName.toUpperCase() : '';
    if (tag === 'BUTTON') return true;
    if (tag === 'A' && typeof t.getAttribute === 'function') return t.getAttribute('href') != null;
    return false;
  }

  function dispatch(action, e) {
    for (const fn of Array.from(handlers)) fn(action, e);          // handler errors propagate to the crash screen
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;   // browser shortcuts keep working
    const key = keyOf(e);
    if (!key) return;
    const dir = DIR_KEYS.get(key);
    const action = ACTION_KEYS.get(key);
    const space = key === ' ';
    if (!dir && !action && !space) return;
    const target = e.target;
    if (isEditable(target)) return;
    if ((key === 'Enter' || space) && isClickable(target)) return;
    e.preventDefault();                                            // arrows, Space and game keys never scroll the page
    // WASD is movement AND action: S → down + 'settings', D → right + 'download'. Main ignores those actions in PLAY.
    if (dir) enqueue(dir);
    // Held keys repeat only for movement (the queue makes that harmless). Actions fire once per press, so holding
    // P, R, M or Enter cannot flicker pause, auto-confirm a restart, or skip screens.
    if (action && !e.repeat) dispatch(action, e);
  }

  CS.input = {
    init() {
      if (installed) return;
      installed = true;
      window.addEventListener('keydown', onKeyDown);
    },

    // Pops queued dirs until one is valid (≠ current, ≠ opposite of current); null when none is.
    popDirection(current) {
      while (queue.length) {
        const d = queue.shift();
        if (valid(d, current)) return d;
      }
      return null;
    },

    // Most recent valid queued dir; always clears the queue (RI unlock applies the latest intent).
    takeLatest(current) {
      let found = null;
      for (let i = queue.length - 1; i >= 0; i--) {
        if (valid(queue[i], current)) { found = queue[i]; break; }
      }
      queue.length = 0;
      return found;
    },

    // fn(action, keyboardEvent). Several handlers may subscribe; registering the same function twice is a no-op.
    onAction(fn) {
      if (typeof fn === 'function') handlers.add(fn);
    },

    // Touch swipes feed the same queue as the arrow keys.
    last() { return queue[queue.length - 1] || null; },   // newest queued turn (tap-to-steer turns relative to it)
    pushDir(dir) { if (dir === 'up' || dir === 'down' || dir === 'left' || dir === 'right') enqueue(dir); },
    clear() {
      queue.length = 0;
    },
  };
})();
