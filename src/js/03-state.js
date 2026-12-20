/* 03-state.js — CS.state.create(seed): a fresh run state (schema in CONTRACTS.md §State). */
(function () {
  'use strict';
  CS.state = {
    current: null,
    create(seed) {
      const C = CS.CONFIG, S = C.snake;
      const segments = [];
      for (let i = 0; i < S.startLength; i++) segments.push({ col: S.startCol - i, row: Math.min(S.startRow, Math.floor(CS.grid.rows * 0.6)), service: S.startService, waste: false });
      const ceilingRow = Math.floor(C.forecast.start / 100 * CS.grid.maxDropRows);
      return {
        screen: 'BOOT',
        seed, demo: false, debug: false,
        time: { simMs: 0, acc: 0, monthMs: 0 },
        month: { index: 0, points: 0, bonus: 0, bonusBy: {}, picks: {}, met: {} },   // points = dollar points only; bonus = score-only points

        snake: {
          segments,
          prev: segments.map(s => ({ col: s.col, row: s.row })),
          dir: S.startDir,
          lock: { active: false, remainingMs: 0 },
          alive: true,
        },
        forecast: { value: C.forecast.start, peak: C.forecast.start },
        ceiling: { target: ceilingRow, current: ceilingRow, row: ceilingRow },
        items: [],
        points: 0,              // score: dollar points plus bonus points
        bonusPts: 0,            // quiz, streak, close-call, mission and boss points: score only, never dollars
        learned: {},            // lesson id -> times met (first meeting unlocks it)
        lastLesson: null,
        monthLearned: [],       // lesson ids first met this Month (invoice debrief)
        card: null,             // lesson card on screen: sim frozen until dismissed
        slowMoMs: 0,            // after a card closes the snake eases back to full speed
        streak: 0,              // greens in a row without a spike (points multiplier)
        bestStreak: 0,
        nearMiss: {},           // kind -> close calls (brushed past a red item without touching it)
        nearMissTotal: 0,
        monthSpikes: 0,
        cleanMonth: false,      // a month closed without a single spike
        achievements: {},       // id -> true once unlocked
        mode: 'full',           // 'full' (12 months) | 'quick' (3 months)
        assist: 0,              // adaptive difficulty level, set by main from recent results
        tutorial: null,         // guided first 30 s: { step, ms } while active
        quizAsked: {},          // lesson id -> times quizzed on an invoice
        quizRight: 0, quizTotal: 0,
        boss: null,
        banner: null,
        death: null,
        stats: {
          collected: {}, spikes: {}, writeOffs: 0,
          ledger: [], deathReason: null, bossResults: [],
        },
        settings: { sound: true, volume: 0.8, motion: 'system', narratorModel: 'sonnet', lessonCards: true, track: 'all', steer: 'swipe', haptics: true, speak: false },
        leaderboard: [],
        nextId: 1,
        spawn: { ms: 0, scriptIdx: 0 },
      };
    },
  };
})();
