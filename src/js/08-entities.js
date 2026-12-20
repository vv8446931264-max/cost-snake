/* 08-entities.js — items and bosses: spawning, timers, motion. Writes state; emits on CS.bus. */
(function () {
  'use strict';
  const C = CS.CONFIG;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const emit = (e, p) => CS.bus.emit(e, p);
  const def = kind => C.items[kind];
  const isBossItem = item => !!def(item.kind).boss;
  const live = item => item.state !== 'warning';

  /* ------------------------------ helpers ------------------------------ */
  function rollService(spec, state) {
    if (spec === '*') return CS.rng.pick(C.serviceOrder);
    if (typeof spec === 'string') return spec;
    return CS.rng.weighted(Object.entries(spec));
  }

  // Most common service among WASTE segments (display colour for cleanup items).
  function dominantWaste(state) {
    const counts = {};
    for (const s of state.snake.segments) if (s.waste) counts[s.service] = (counts[s.service] || 0) + 1;
    let best = 'ec2', n = 0;
    for (const id of C.serviceOrder) if ((counts[id] || 0) > n) { n = counts[id]; best = id; }
    return best;
  }

  function bossCells(boss) {
    if (!boss || boss.id !== 'nat_beast') return [];
    const out = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ col: boss.col + c, row: boss.row + r });
    return out;
  }
  const inBoss = (boss, col, row) => !!boss && boss.id === 'nat_beast' &&
    col >= boss.col && col < boss.col + 3 && row >= boss.row && row < boss.row + 3;

  function occupancy(state) {
    const set = new Set();
    for (const s of state.snake.segments) set.add(s.col + ',' + s.row);
    for (const it of state.items) set.add(it.col + ',' + it.row);
    for (const c of bossCells(state.boss)) set.add(c.col + ',' + c.row);
    return set;
  }

  // Every cell an item may spawn in (free, ≥3 Chebyshev from the head, ≥2 rows under the ceiling), picked via CS.rng.
  function spawnCell(state) {
    const occ = occupancy(state), head = state.snake.segments[0];
    const minRow = state.ceiling.row + C.spawn.rowsBelowCeiling;
    const cells = [];
    for (let row = Math.max(0, minRow); row < CS.grid.rows; row++) {
      for (let col = 0; col < CS.grid.cols; col++) {
        if (occ.has(col + ',' + row)) continue;
        if (Math.max(Math.abs(col - head.col), Math.abs(row - head.row)) < C.spawn.minDistFromHead) continue;
        cells.push({ col, row });
      }
    }
    return cells.length ? CS.rng.pick(cells) : null;
  }

  // Free cell next to (col,row) for snapshot splits; widens the search ring if needed.
  function adjacentFree(state, col, row, occ) {
    const head = state.snake.segments[0];
    for (let radius = 1; radius <= 3; radius++) {
      const cells = [];
      for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue;
        const c = col + dc, r = row + dr;
        if (c < 0 || r < 0 || c >= CS.grid.cols || r >= CS.grid.rows || r <= state.ceiling.row + 1) continue;
        if (occ.has(c + ',' + r) || Math.max(Math.abs(c - head.col), Math.abs(r - head.row)) < 2) continue;
        cells.push({ col: c, row: r });
      }
      if (cells.length) return CS.rng.pick(cells);
    }
    return null;
  }

  /* ------------------------------- items ------------------------------- */
  function chooseKind(state) {
    const m = state.month.index;
    // Variable reward, earned by playing: a rare golden AWS Credits drop (never in the calm opening).
    if (state.time.simMs > C.spawn.calmStartMs && CS.rng.next() < C.items.aws_credits.rare) return 'aws_credits';
    const band = C.spawn.bands.find(b => m <= b.untilMonth);
    const greens = state.items.filter(i => def(i.kind).kind === 'green' && !isBossItem(i)).length;
    let red = CS.rng.next() < band.redShare * (1 - C.assist.redSharePerLevel * CS.rules.assistOf(state));
    if (greens < C.spawn.minGreens) red = false;
    if (m === 0 && state.time.monthMs < C.spawn.calmStartMs) red = false;
    if (state.demo && state.time.simMs < C.demo.greensOnlyUntilMs) red = false;
    const track = state.settings && state.settings.track;
    const ms = state.mission;
    if (!red && ms && !ms.done && CS.rng.next() < 0.3) {          // this month's mission items show up often enough to finish it
      const k = ms.kinds.filter(id => CS.content.inTrack(id, track));
      if (k.length) return k[Math.floor(CS.rng.next() * k.length)];
    }
    const pool = Object.entries(red ? band.red : band.green);
    const mine = pool.filter(([k, w]) => w > 0 && CS.content.inTrack(k, track));   // learning track filter
    return CS.rng.weighted(mine.length ? mine : pool);
  }

  function makeItem(state, kind, cell) {
    const d = def(kind);
    const grow = d.body.grow ? d.body.grow.map(spec => rollService(spec, state)) : [];
    const item = {
      id: state.nextId++, kind, col: cell.col, row: cell.row, prevCol: cell.col, prevRow: cell.row,
      service: grow[0] || dominantWaste(state), grow,
      lifeMs: d.lifetimeMs, bornMs: state.time.simMs,
      state: d.warnMs ? 'warning' : 'live', warnMs: d.warnMs || 0,
      mover: d.mover ? { dx: CS.rng.next() < 0.5 ? -1 : 1, everyTicks: d.mover.everyTicks, ticks: 0 } : null,
      convertedBy: null,
    };
    return item;
  }

  // opts.at = forced cell (boss trail / snapshot splits). Returns the item or null when no cell is free.
  function spawnItem(state, kindOrNull, opts = {}) {
    const kind = kindOrNull || chooseKind(state);
    if (!C.items[kind]) return null;
    const cell = opts.at || spawnCell(state);
    if (!cell) return null;
    const item = makeItem(state, kind, cell);
    state.items.push(item);
    emit('item:spawn', { item });
    if (kind === 'gpu_cluster') emit('anomaly', { item });
    return item;
  }

  function removeItem(state, item) {
    const i = state.items.indexOf(item);
    if (i >= 0) state.items.splice(i, 1);
  }

  function snapshotCount(state) {
    let n = 0;
    for (const it of state.items) if (it.kind === 'snapshot') n++;
    return n;
  }

  // Expired snapshot → splits into 2 adjacent snapshots (respawns once at the cap).
  function splitSnapshot(state, item) {
    const H = C.bosses.snapshot_hydra;
    const room = H.cap - snapshotCount(state);
    const n = room >= H.splitInto ? H.splitInto : Math.max(0, room);
    const occ = occupancy(state);
    for (let k = 0; k < n; k++) {
      const cell = adjacentFree(state, item.col, item.row, occ);
      if (!cell) break;
      occ.add(cell.col + ',' + cell.row);
      spawnItem(state, 'snapshot', { at: cell });
    }
  }

  function updateItems(state, dtMs) {
    for (const item of state.items.slice()) {
      if (item.row <= state.ceiling.row) {                         // the ceiling overran it
        removeItem(state, item);
        state.stats.writeOffs++;
        emit('item:writeoff', { item });
        continue;
      }
      if (item.state === 'warning') {
        item.warnMs -= dtMs;
        if (item.warnMs <= 0) { item.warnMs = 0; item.state = 'live'; }
        continue;
      }
      if (item.lifeMs == null) continue;
      item.lifeMs -= dtMs;
      if (item.lifeMs <= C.spawn.blinkMs) item.state = 'blinking';
      if (item.lifeMs <= 0) {
        removeItem(state, item);
        emit('item:expire', { item });
        if (item.kind === 'snapshot' && state.boss && state.boss.id === 'snapshot_hydra') splitSnapshot(state, item);
        if (item.kind === 'vpc_endpoint' && state.boss && state.boss.id === 'nat_beast') state.boss.respawnMs = C.bosses.nat_beast.respawnMs;
      }
    }
    if (state.boss && state.boss.id === 'snapshot_hydra') state.boss.count = snapshotCount(state);
  }

  // Tick-based item motion (Data Transfer Spike): 1 cell horizontally every N ticks, reversing at walls/obstacles.
  function onTickItems(state) {
    const head = state.snake.segments[0];
    for (const item of state.items) {
      item.prevCol = item.col; item.prevRow = item.row;
      if (!item.mover || !live(item)) continue;
      if (++item.mover.ticks < item.mover.everyTicks) continue;
      item.mover.ticks = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        const nc = item.col + item.mover.dx;
        const blocked = nc < 0 || nc >= CS.grid.cols || inBoss(state.boss, nc, item.row) ||
          state.items.some(o => o !== item && o.col === nc && o.row === item.row) ||
          state.snake.segments.some((s, i) => i > 0 && s.col === nc && s.row === item.row);
        if (!blocked) { item.col = nc; break; }
        item.mover.dx = -item.mover.dx;
      }
    }
    return head;
  }

  /* ------------------------------- bosses ------------------------------ */
  function pickWaypoint(state) {
    const minRow = state.ceiling.row + C.bosses.nat_beast.waypointRowsBelowCeiling;
    const row = CS.rng.int(Math.min(minRow, CS.grid.rows - 3), CS.grid.rows - 3);
    return { col: CS.rng.int(0, CS.grid.cols - 3), row };
  }

  function startBoss(state, id) {
    const lore = CS.content.lore(id);
    if (id === 'nat_beast') {
      const B = C.bosses.nat_beast, head = state.snake.segments[0];
      const occ = new Set(state.snake.segments.map(s => s.col + ',' + s.row));
      const minRow = state.ceiling.row + 2;
      let options = [];
      for (let dist = B.minSpawnDistFromHead; dist >= 3 && !options.length; dist -= 2) {
        for (let row = Math.max(0, minRow); row <= CS.grid.rows - 3; row++) for (let col = 0; col <= CS.grid.cols - 3; col++) {
          if (Math.max(Math.abs(col + 1 - head.col), Math.abs(row + 1 - head.row)) < dist) continue;
          let free = true;
          for (let r = 0; r < 3 && free; r++) for (let c = 0; c < 3; c++) if (occ.has((col + c) + ',' + (row + r))) { free = false; break; }
          if (free) options.push({ col, row });
        }
      }
      const at = options.length ? CS.rng.pick(options) : { col: 0, row: CS.grid.rows - 3 };
      state.boss = {
        id, phase: 'intro', defeated: false, col: at.col, row: at.row, prevCol: at.col, prevRow: at.row,
        ticksSinceMove: 0, dir: { dx: 0, dy: 0 }, waypoint: pickWaypoint(state), hp: B.endpointsToWin, count: 0,
        toWin: B.endpointsToWin, pulse: 1, timerMs: 0, respawnMs: 0, trailTicks: 0, eatToastMs: 0,
      };
      // the Beast arrives on top of nothing: clear anything under it
      for (const item of state.items.slice()) if (inBoss(state.boss, item.col, item.row)) removeItem(state, item);
      state.banner = { kind: 'boss', title: lore.title, line: lore.line, remainingMs: B.introMs, totalMs: B.introMs };
    } else {
      const H = C.bosses.snapshot_hydra;
      state.boss = { id, phase: 'intro', defeated: false, timerMs: 0, surviveMs: H.surviveMs, count: 0, policyMs: 0 };
      for (let i = 0; i < H.startCount; i++) spawnItem(state, 'snapshot');
      state.boss.count = snapshotCount(state);
      state.banner = { kind: 'boss', title: lore.title, line: lore.line, remainingMs: H.introMs, totalMs: H.introMs };
    }
    emit('boss:spawn', { boss: state.boss });
  }

  function updateBoss(state, dtMs) {
    const boss = state.boss;
    if (!boss || boss.phase !== 'active' || boss.defeated) return;
    boss.timerMs += dtMs;
    if (boss.id === 'nat_beast') {
      boss.eatToastMs = Math.max(0, boss.eatToastMs - dtMs);
      if (!state.items.some(i => i.kind === 'vpc_endpoint')) {
        boss.respawnMs -= dtMs;
        if (boss.respawnMs <= 0) { spawnItem(state, 'vpc_endpoint'); boss.respawnMs = C.bosses.nat_beast.respawnMs; }
      }
    } else {
      const H = C.bosses.snapshot_hydra;
      boss.policyMs += dtMs;
      if (boss.policyMs >= H.policyEveryMs && !state.items.some(i => i.kind === 'lifecycle_policy')) {
        if (spawnItem(state, 'lifecycle_policy')) boss.policyMs = 0;
      }
      boss.count = snapshotCount(state);
      if (boss.timerMs >= boss.surviveMs) defeatBoss(state);
    }
  }

  // Per tick: the NAT Gateway Beast lumbers toward a waypoint, drops data charges, eats savings.
  function onTickBoss(state) {
    const boss = state.boss;
    if (!boss || boss.id !== 'nat_beast' || boss.phase !== 'active' || boss.defeated) return;
    const B = C.bosses.nat_beast;
    const minRow = Math.min(CS.grid.rows - 3, state.ceiling.row + 2);
    boss.ticksSinceMove++;
    boss.trailTicks++;
    if (boss.ticksSinceMove >= B.moveEveryTicks) {
      boss.ticksSinceMove = 0;
      boss.prevCol = boss.col; boss.prevRow = boss.row;
      if (boss.waypoint.row < minRow) boss.waypoint.row = minRow;
      const dc = boss.waypoint.col - boss.col, dr = boss.waypoint.row - boss.row;
      if (dc === 0 && dr === 0) boss.waypoint = pickWaypoint(state);
      else {
        const horiz = Math.abs(dc) >= Math.abs(dr);
        boss.dir = horiz ? { dx: Math.sign(dc), dy: 0 } : { dx: 0, dy: Math.sign(dr) };
        boss.col = CS.util.clamp(boss.col + boss.dir.dx, 0, CS.grid.cols - 3);
        boss.row = CS.util.clamp(boss.row + boss.dir.dy, minRow, CS.grid.rows - 3);
      }
      // it eats any savings it covers (never the VPC Endpoint the player needs)
      for (const item of state.items.slice()) {
        if (!inBoss(boss, item.col, item.row)) continue;
        if (def(item.kind).kind === 'green' && item.kind !== 'vpc_endpoint' && live(item)) {
          removeItem(state, item);
          const announce = boss.eatToastMs <= 0;
          if (announce) boss.eatToastMs = B.eatToastEveryMs;
          emit('item:eaten', { item, announce });
        }
      }
    }
    if (boss.row < minRow) boss.row = minRow;          // the ceiling pushes it down
    if (boss.trailTicks >= B.trailEveryTicks) {
      boss.trailTicks = 0;
      const d = boss.dir, c = boss.col + 1 - d.dx * 2, r = boss.row + 1 - d.dy * 2;
      const charges = state.items.filter(i => i.kind === 'data_charge').length;
      if ((d.dx || d.dy) && charges < B.maxTrail && c >= 0 && r >= 0 && c < CS.grid.cols && r < CS.grid.rows &&
          r > state.ceiling.row && !occupancy(state).has(c + ',' + r)) {
        spawnItem(state, 'data_charge', { at: { col: c, row: r } });
      }
    }
  }

  function defeatBoss(state) {
    const boss = state.boss;
    if (!boss || boss.defeated) return;
    const B = C.bosses[boss.id];
    boss.defeated = true;
    for (const item of state.items.slice()) {
      if (item.kind === 'data_charge' || item.kind === 'snapshot' || item.kind === 'vpc_endpoint' || item.kind === 'lifecycle_policy') removeItem(state, item);
    }
    CS.rules.addPoints(state, B.rewardPts, { bonus: 'boss' });
    CS.rules.setForecast(state, state.forecast.value - B.forecastDrop);
    state.stats.bossResults.push({ id: boss.id, defeated: true, seconds: Math.round(boss.timerMs / 1000) });
    emit('boss:defeat', { boss });
    CS.rules.requestMonthEnd(state);
  }

  // Called by rules when a VPC Endpoint is collected.
  function endpointCollected(state) {
    const boss = state.boss;
    if (!boss || boss.id !== 'nat_beast' || boss.defeated) return;
    boss.count++;
    boss.hp = Math.max(0, boss.toWin - boss.count);
    boss.pulse = Math.max(0.25, boss.pulse - C.bosses.nat_beast.pulseShrinkPerEndpoint);
    boss.respawnMs = C.bosses.nat_beast.respawnMs;
    emit('boss:progress', { boss });
    if (boss.hp <= 0) defeatBoss(state);
  }

  // Called by rules when a Lifecycle Policy is collected: purge snapshots within radius.
  function purgeSnapshots(state, item) {
    const H = C.bosses.snapshot_hydra;
    let n = 0;
    for (const s of state.items.slice()) {
      if (s.kind !== 'snapshot' || CS.util.cheb(s, item) > H.policyRadius) continue;
      removeItem(state, s);
      emit('item:purge', { item: s });
      n++;
    }
    if (n) { CS.rules.addPoints(state, n * H.perSnapshotPts, { src: 'snapshot_purge' }); CS.rules.pickOf(state, 'snapshot_purge').n += n; }
    if (state.boss && state.boss.id === 'snapshot_hydra') state.boss.count = snapshotCount(state);
    return n;
  }

  CS.entities = {
    spawnItem, updateItems, onTickItems, removeItem,
    inBoss, bossCells, spawnCell,
    boss: { start: startBoss, update: updateBoss, onTick: onTickBoss, defeat: defeatBoss, endpointCollected, purgeSnapshots },
    DIRS,
  };
})();
