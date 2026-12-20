/* 09-rules.js — the simulation: continuous step(), grid tick(), collisions, collection, ledger, month flow. */
(function () {
  'use strict';
  const C = CS.CONFIG;
  const emit = (e, p) => CS.bus.emit(e, p);
  const def = kind => C.items[kind];
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const playing = s => s.screen === 'PLAY' && s.snake.alive;

  /* ------------------------- months, mode, assist ------------------------ */
  function monthDef(state, i) {
    const m = C.months[i];
    if (state.mode !== 'quick') return m;
    const Q = C.quick;
    return Object.assign({}, m, { boss: i === Q.bossMonth ? 'nat_beast' : null, pointsToAdvance: i === Q.bossMonth ? null : Q.pointsToAdvance });
  }
  const lastMonth = state => (state.mode === 'quick' ? C.quick.lastMonth : C.months.length - 1);
  const assistOf = state => CS.util.clamp(state.assist || 0, C.assist.min, C.assist.max);
  const tickMsOf = state => Math.round(C.months[state.month.index].tickMs * (1 + C.assist.tickPerLevel * assistOf(state)));

  /* ----------------------------- primitives ---------------------------- */
  function setForecast(state, value) {
    const prev = state.forecast.value;
    const v = CS.util.clamp(value, 0, 100);
    state.forecast.value = v;
    if (v > state.forecast.peak) state.forecast.peak = v;
    if (v !== prev) emit('forecast:change', { value: v, delta: v - prev });
  }

  function addPoints(state, pts) {
    state.points += pts;
    state.month.points += pts;
  }

  // Every item met is a lesson; the first encounter unlocks it in the Field Guide.
  function learn(state, kind) {
    const id = kind === 'data_charge' ? 'vpc_endpoint' : kind;
    state.lastLesson = id;
    if (state.learned[id]) { state.learned[id]++; return; }
    state.learned[id] = 1;
    state.monthLearned.push(id);
    emit('lesson:new', { id });
  }

  function die(state, reason, detail) {
    if (!state.snake.alive) return;
    state.snake.alive = false;
    state.death = { reason, detail, elapsedMs: 0 };
    state.stats.deathReason = reason;
    emit('death', { reason, detail });
  }

  // Append segments at the tail cell; they unstack one per tick as the body moves.
  function grow(state, services, waste) {
    const segs = state.snake.segments, tail = segs[segs.length - 1];
    const added = [];
    for (const service of services) {
      const seg = { col: tail.col, row: tail.row, service, waste };
      segs.push(seg);
      state.snake.prev.push({ col: tail.col, row: tail.row });
      added.push(seg);
    }
    if (added.length) emit('snake:grow', { segments: added });
  }

  // Delete the N oldest WASTE segments; positions stay put so the snake shortens from the tail.
  function deleteWaste(state, n) {
    const segs = state.snake.segments;
    const cells = [];
    for (let k = 0; k < n; k++) {
      const i = segs.findIndex((s, idx) => idx > 0 && s.waste);
      if (i < 0) break;
      const pos = segs.map(s => ({ col: s.col, row: s.row }));
      const [removed] = segs.splice(i, 1);
      for (let j = 0; j < segs.length; j++) { segs[j].col = pos[j].col; segs[j].row = pos[j].row; }
      const gone = pos[pos.length - 1];
      cells.push({ col: gone.col, row: gone.row, service: removed.service });
    }
    state.snake.prev.length = segs.length;
    if (cells.length) emit('snake:trim', { cells });
    return cells.length;
  }

  function runwayClear(state, n) {
    const head = state.snake.segments[0], [dx, dy] = DIRS[state.snake.dir];
    for (let k = 1; k <= n; k++) {
      const c = head.col + dx * k, r = head.row + dy * k;
      if (c < 0 || r < 0 || c >= CS.grid.cols || r >= CS.grid.rows || r <= state.ceiling.row) return false;
      if (CS.entities.inBoss(state.boss, c, r)) return false;
      if (state.snake.segments.some(s => s.col === c && s.row === r)) return false;
    }
    return true;
  }

  /* ----------------------------- collection ---------------------------- */
  // A green item is collected by the head.
  function collectItem(state, item) {
    const d = def(item.kind);
    CS.entities.removeItem(state, item);
    state.streak++;
    if (state.streak > state.bestStreak) state.bestStreak = state.streak;
    const tier = CS.content.streakTier(state.streak);
    if (tier && tier.at === state.streak) emit('streak:tier', { tier, streak: state.streak });
    const pts = Math.round(d.points * (tier ? tier.mult : 1));
    addPoints(state, pts);
    learn(state, item.kind);
    setForecast(state, state.forecast.value + d.forecast);
    state.stats.collected[item.kind] = (state.stats.collected[item.kind] || 0) + 1;

    if (d.body.deleteWaste) deleteWaste(state, d.body.deleteWaste);
    if (item.grow.length) grow(state, item.grow, false);

    if (d.riLockMs) {
      // SPEC asks for 10 free cells; at later Month speeds the lock covers more cells than that, so also require
      // the full distance travelled while locked (otherwise the "no runway" rule still locks you into a wall).
      const runway = Math.max(d.riRunwayCells, Math.ceil(d.riLockMs / tickMsOf(state)));
      if (runwayClear(state, runway)) {
        state.snake.lock.active = true;
        state.snake.lock.remainingMs = d.riLockMs;
        emit('ri:lock', { ms: d.riLockMs });
      } else emit('ri:skipped', {});
    }
    emit('item:collect', { item, points: pts });
    if (item.kind === 'vpc_endpoint') CS.entities.boss.endpointCollected(state);
    if (item.kind === 'lifecycle_policy') CS.entities.boss.purgeSnapshots(state, item);
  }

  // The head touched a red item.
  function hitRed(state, item) {
    const d = def(item.kind);
    CS.entities.removeItem(state, item);
    learn(state, item.kind);
    if (state.streak >= 3) emit('streak:broken', { was: state.streak });
    state.streak = 0;
    state.monthSpikes++;
    setForecast(state, state.forecast.value + d.forecast);
    state.stats.spikes[item.kind] = (state.stats.spikes[item.kind] || 0) + 1;
    grow(state, item.grow, true);
    emit('item:spike', { item, delta: d.forecast });
  }

  function contactAtHead(state) {
    const head = state.snake.segments[0];
    for (const item of state.items.slice()) {
      if (item.col !== head.col || item.row !== head.row || item.state === 'warning') continue;
      if (def(item.kind).kind === 'green') collectItem(state, item);
      else hitRed(state, item);
      if (!playing(state)) return;
    }
  }

  // Near-miss reward (skill-based, never random): brushing past a red item pays a small bonus.
  function nearMisses(state) {
    const head = state.snake.segments[0];
    for (const item of state.items) {
      if (def(item.kind).kind !== 'red' || item.state === 'warning' || item.kind === 'data_charge') continue;
      const d = CS.util.cheb(item, head);
      if (item.adj && d >= 2 && !item.dodged) {
        item.dodged = true;
        state.nearMiss[item.kind] = (state.nearMiss[item.kind] || 0) + 1;
        state.nearMissTotal++;
        addPoints(state, 10);
        emit('near:miss', { item });
      }
      item.adj = d === 1;
    }
  }

  function headInBeast(state) {
    const head = state.snake.segments[0];
    return CS.entities.inBoss(state.boss, head.col, head.row) && !state.boss.defeated && state.boss.phase === 'active';
  }

  /* -------------------------------- step ------------------------------- */
  function easeCeiling(state, dtMs) {
    const F = C.forecast, ceil = state.ceiling;
    ceil.target = Math.floor(state.forecast.value / 100 * CS.grid.maxDropRows);
    let next = ceil.current + (ceil.target - ceil.current) * Math.min(1, dtMs / F.easeMs);
    const maxStep = F.ceilingEaseRowsPerSec * dtMs / 1000;
    next = CS.util.clamp(next, ceil.current - maxStep, ceil.current + maxStep);
    // Fairness rule: the ceiling never descends into the head's row.
    next = Math.max(0, Math.min(next, state.snake.segments[0].row - 1));
    ceil.current = next;
    const row = Math.floor(next + 0.001);
    if (row !== ceil.row) { const prevRow = ceil.row; ceil.row = row; emit('ceiling:move', { row, prevRow }); }
  }

  function spawnTick(state) {
    if (state.demo) {
      const script = C.demo.script;
      while (state.spawn.scriptIdx < script.length && state.time.simMs >= script[state.spawn.scriptIdx].atMs) {
        CS.entities.spawnItem(state, script[state.spawn.scriptIdx++].kind);
      }
    }
    while (state.spawn.ms >= C.spawn.intervalMs) {
      state.spawn.ms -= C.spawn.intervalMs;
      const regular = state.items.filter(i => !def(i.kind).boss).length;
      if (state.tutorial) continue;                      // the guided start places its own items
      if (regular < C.months[state.month.index].maxItems) CS.entities.spawnItem(state, null);
    }
  }

  function step(state, dtMs) {
    if (!playing(state)) return;
    state.time.monthMs += dtMs;
    if (state.time.simMs >= C.forecast.creepStartMs) {
      const creep = C.months[state.month.index].creep * (1 - C.assist.creepPerLevel * assistOf(state));
      if (!state.tutorial) setForecast(state, state.forecast.value + creep * dtMs / 1000);
    }
    easeCeiling(state, dtMs);

    const lock = state.snake.lock;
    if (lock.active) {
      lock.remainingMs -= dtMs;
      if (lock.remainingMs <= 0) {
        lock.active = false;
        lock.remainingMs = 0;
        const d = CS.input && CS.input.takeLatest(state.snake.dir);
        if (d && d !== OPPOSITE[state.snake.dir]) state.snake.dir = d;
        emit('ri:unlock', {});
      }
    }
    CS.entities.updateItems(state, dtMs);
    if (!playing(state)) return;
    CS.entities.boss.update(state, dtMs);
    if (!playing(state)) return;
  }

  /* -------------------------------- tick ------------------------------- */
  function tick(state) {
    if (!playing(state)) return;
    const snake = state.snake, segs = snake.segments, prev = snake.prev;
    prev.length = segs.length;
    for (let i = 0; i < segs.length; i++) {
      if (!prev[i]) prev[i] = { col: 0, row: 0 };
      prev[i].col = segs[i].col; prev[i].row = segs[i].row;
    }
    if (!snake.lock.active && CS.input) {
      const d = CS.input.popDirection(snake.dir);
      if (d && d !== OPPOSITE[snake.dir]) snake.dir = d;
    }

    const [dx, dy] = DIRS[snake.dir], head = segs[0];
    const nc = head.col + dx, nr = head.row + dy;
    const tickMs = tickMsOf(state);
    if (nc < 0 || nr < 0 || nc >= CS.grid.cols || nr >= CS.grid.rows) {
      return die(state, 'AUDIT FAILED', `Hit the wall at ${(1000 / tickMs).toFixed(1)} cells per second.`);
    }
    if (nr <= state.ceiling.row) {
      return die(state, 'BUDGET BREACHED', `Forecast ${Math.round(state.forecast.value)}%. The ceiling found you.`);
    }
    for (let i = 0; i < segs.length - 1; i++) {            // the tail cell frees up as we move
      if (segs[i].col === nc && segs[i].row === nr) {
        return die(state, 'AUDIT FAILED', `Ran into your own ${C.services[segs[i].service].label} fleet.`);
      }
    }
    for (let i = segs.length - 1; i > 0; i--) { segs[i].col = segs[i - 1].col; segs[i].row = segs[i - 1].row; }
    head.col = nc; head.row = nr;

    if (headInBeast(state)) return die(state, 'AUDIT FAILED', 'Consumed by NAT Gateway charges.');
    contactAtHead(state);
    if (!playing(state)) return;
    CS.entities.onTickItems(state);
    CS.entities.boss.onTick(state);
    if (headInBeast(state)) return die(state, 'AUDIT FAILED', 'Consumed by NAT Gateway charges.');
    contactAtHead(state);                                   // a drifting spike moved into the head
    if (!playing(state)) return;
    nearMisses(state);
    state.spawn.ms += tickMs;                               // tick-counted, so a seed reproduces spawns
    spawnTick(state);
    checkMonthEnd(state);
  }

  /* ---------------------------- month flow ----------------------------- */
  function requestMonthEnd(state) { state._monthEndPending = true; }

  function checkMonthEnd(state) {
    if (!playing(state)) return;
    const m = monthDef(state, state.month.index);
    const midBoss = state.boss && !state.boss.defeated;   // month rollover never happens mid-boss
    if (state._monthEndPending || (!midBoss && m.pointsToAdvance && state.month.points >= m.pointsToAdvance)) endMonth(state);
  }

  function endMonth(state) {
    state._monthEndPending = false;
    if (state.monthSpikes === 0) state.cleanMonth = true;
    const ledger = ledgerForMonth(state);
    state.stats.ledger.push(ledger);
    emit('month:end', { ledger });
  }

  function startMonth(state, index) {
    state.month.index = index;
    state.month.points = 0;
    state.time.monthMs = 0;
    state.time.acc = 0;
    state.snake.prev.forEach((p, i) => { p.col = state.snake.segments[i].col; p.row = state.snake.segments[i].row; });
    state._monthEndPending = false;
    state.monthLearned = [];
    state.monthSpikes = 0;
    if (state.boss) {                                     // leaving a boss month (or a debug jump): clean up
      for (const item of state.items.slice()) if (def(item.kind).boss) CS.entities.removeItem(state, item);
      state.boss = null;
    }
    const m = monthDef(state, index);
    state.banner = { kind: 'month', title: m.full.toUpperCase(), line: m.boss ? '' : 'New billing period',
                     remainingMs: C.monthBannerMs, totalMs: C.monthBannerMs };
    if (m.boss) CS.entities.boss.start(state, m.boss);   // the boss intro banner replaces the month banner
    emit('month:start', { index });
  }

  function ledgerForMonth(state) {
    const E = C.economy, m = C.months[state.month.index];
    const units = {}, wasteUnitsBy = {};
    for (const s of state.snake.segments) {
      units[s.service] = (units[s.service] || 0) + 1;
      if (s.waste) wasteUnitsBy[s.service] = (wasteUnitsBy[s.service] || 0) + 1;
    }
    const lines = C.serviceOrder.map(id => {
      const svc = C.services[id], u = units[id] || 0;
      return { service: id, label: svc.label.toUpperCase(), glyph: svc.glyph, units: u, usd: u * svc.unitUSD };
    });
    let wasteUnits = 0, wasteUSD = 0;
    for (const id of C.serviceOrder) { const u = wasteUnitsBy[id] || 0; wasteUnits += u; wasteUSD += u * C.services[id].unitUSD; }
    const servicesUSD = lines.reduce((t, l) => t + l.usd, 0);
    const savingsUSD = state.month.points * E.usdPerPoint;
    const netUSD = servicesUSD + E.baselineUSD - savingsUSD;
    const prev = state.stats.ledger[state.stats.ledger.length - 1];
    return {
      month: m.name, monthIndex: state.month.index, monthFull: m.full, year: C.year, account: C.account,
      lines, baselineUSD: E.baselineUSD, wasteUnits, wasteUSD, savingsUSD, netUSD, budgetUSD: E.budgetUSD,
      ratio: Math.round(netUSD / E.budgetUSD * 1000) / 1000,
      momPct: prev && prev.netUSD ? Math.round((netUSD - prev.netUSD) / Math.abs(prev.netUSD) * 1000) / 10 : null,
      prevMonth: prev ? prev.month : null,
      verdict: CS.content.verdict(netUSD / E.budgetUSD),
      stamp: netUSD <= E.budgetUSD ? 'PAID' : 'OVER BUDGET',
    };
  }

  CS.rules = {
    step, tick, ledgerForMonth, monthDef, lastMonth, tickMsOf, assistOf,
    collectItem, setForecast, addPoints, die, startMonth, endMonth, requestMonthEnd, deleteWaste,
  };
})();
