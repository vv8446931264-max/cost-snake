/* 01-config.js — CS.CONFIG: every number from SPEC.md, frozen. Tune here, nowhere else. */
(function () {
  'use strict';
  const deepFreeze = o => { Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); }); return Object.freeze(o); };
  const month = (name, full, tickMs, creep, maxItems, boss = null) =>
    ({ name, full, tickMs, creep, maxItems, pointsToAdvance: boss ? null : 1000, boss });
  // U+FE0E forces text (non-emoji) presentation for glyphs that browsers may draw as emoji.
  const TEXT = '︎';

  // The board size is chosen per run (CONFIG.grid holds the landscape default). Portrait phones get a tall,
  // narrow board with big cells instead of a shrunken landscape one. Locked for the whole run.
  CS.grid = { cols: 32, rows: 20, maxDropRows: 12, portrait: false };
  CS.isPortrait = () => innerHeight > innerWidth * 1.15 && innerWidth < 900;
  CS.chooseGrid = function () {
    const w = window.innerWidth, h = window.innerHeight;
    const portrait = CS.isPortrait();
    const pad = document.documentElement.dataset.steer === 'pad' ? 150 : 0;   // the on-screen arrow pad takes the bottom
    if (!portrait) return Object.assign(CS.grid, { cols: 32, rows: 20, maxDropRows: 12, portrait: false });
    const cols = 16, cell = Math.floor((w - 36 - 16) / cols);              // 36 px dollar labels + gutter
    const rows = Math.max(20, Math.min(34, Math.floor((h - 130 - pad) / cell)));  // room for the two-row HUD and labels
    return Object.assign(CS.grid, { cols, rows, maxDropRows: Math.round(rows * 0.6), portrait: true });
  };

  CS.CONFIG = deepFreeze({
    version: '1.0.0',
    year: 2026,
    account: 'ACME SOFTWARE · acct 4471',
    credits: 'Built with Claude: Opus orchestrated the build, Sonnet subagents wrote the modules, Claude narrates the CFO.',

    grid: { cols: 32, rows: 20, maxDropRows: 12, minCellPx: 24, maxDpr: 1.5,
            labelLeft: { large: 44, small: 36 }, labelBottom: { large: 28, small: 22 }, smallViewportMaxH: 899 },
    snake: { startLength: 4, startCol: 8, startRow: 12, startDir: 'right', startService: 'ec2', inputQueueDepth: 2 },
    forecast: { start: 20, ceilingEaseRowsPerSec: 2.5, easeMs: 220, warnAt: 75, panicAt: 90, creepStartMs: 10000,
                glowAmberAt: 40, glowRedAt: 75 },

    months: [
      month('JAN', 'January', 150, 0.25, 4), month('FEB', 'February', 142, 0.30, 4),
      month('MAR', 'March', 134, 0.35, 5), month('APR', 'April', 126, 0.40, 5),
      month('MAY', 'May', 119, 0.45, 5), month('JUN', 'June', 112, 0.45, 5, 'nat_beast'),
      month('JUL', 'July', 106, 0.50, 5), month('AUG', 'August', 100, 0.55, 6),
      month('SEP', 'September', 95, 0.60, 6), month('OCT', 'October', 90, 0.65, 6),
      month('NOV', 'November', 85, 0.70, 6), month('DEC', 'December', 82, 0.70, 6, 'snapshot_hydra'),
    ],
    monthBannerMs: 800,
    // Quick Play: a ~2-minute run for booths: Jan, Feb, then March brings the NAT Gateway Beast.
    quick: { lastMonth: 2, pointsToAdvance: 600, bossMonth: 2 },
    // Adaptive difficulty (assist -1..2): two early deaths in a row ease the next run, a strong run tightens it.
    assist: { min: -1, max: 2, tickPerLevel: 0.08, creepPerLevel: 0.2, redSharePerLevel: 0.25 },

    // Invoice line order is serviceOrder.
    services: {
      ec2:    { label: 'EC2',    glyph: '▰', token: '--svc-ec2',    unitUSD: 1400 },
      rds:    { label: 'RDS',    glyph: '◆', token: '--svc-rds',    unitUSD: 1100 },
      eks:    { label: 'EKS',    glyph: '⬢', token: '--svc-eks',    unitUSD: 900 },
      s3:     { label: 'S3',     glyph: '●', token: '--svc-s3',     unitUSD: 350 },
      lambda: { label: 'Lambda', glyph: '▲', token: '--svc-lambda', unitUSD: 200 },
      ai:     { label: 'AI API', glyph: '✦', token: '--svc-ai',     unitUSD: 1200 },
    },
    serviceOrder: ['ec2', 'rds', 'eks', 's3', 'lambda', 'ai'],

    // kind: 'green' (savings look) | 'red' (spend look). boss: only spawned in that boss month (excluded from max-items).
    // body.grow: one entry per segment added — a service id, '*' (uniform random), or a weight table.
    // body.waste: grown segments are WASTE. body.deleteWaste: delete N oldest WASTE segments instead of growing.
    // lifetimeMs: null = no expiry.
    items: {
      savings_plan:      { name: 'Savings Plan', glyph: '◆', kind: 'green', points: 50, forecast: -3, tokens: 10, lifetimeMs: 14000,
                           body: { grow: [{ ec2: 60, lambda: 40 }], waste: false } },
      rightsizing:       { name: 'Rightsizing Rec', glyph: '▲', kind: 'green', points: 100, forecast: -5, tokens: 15, lifetimeMs: 14000,
                           body: { grow: [{ ec2: 50, rds: 50 }], waste: false } },
      zombie_cleanup:    { name: 'Zombie Cleanup', glyph: '✕', kind: 'green', points: 150, forecast: -8, tokens: 20, lifetimeMs: 5000,
                           body: { deleteWaste: 3 } },
      tag_fix:           { name: 'Tag Fix', glyph: '#', kind: 'green', points: 40, forecast: -2, tokens: 10, lifetimeMs: 14000,
                           body: { grow: ['s3'], waste: false } },
      reserved_instance: { name: 'Reserved Instance', glyph: '⬢', kind: 'green', points: 120, forecast: -6, tokens: 15, lifetimeMs: 14000,
                           body: { grow: [{ rds: 60, ec2: 40 }], waste: false }, riLockMs: 1500, riRunwayCells: 10 },
      spot_instance:     { name: 'Spot Instances', glyph: '⚑', kind: 'green', points: 90, forecast: -4, tokens: 0, lifetimeMs: 6000,
                           body: { grow: [{ ec2: 70, eks: 30 }], waste: false } },
      aws_credits:       { name: 'AWS Credits', glyph: '★', kind: 'green', points: 300, forecast: -10, tokens: 0, lifetimeMs: 5000,
                           body: { grow: ['ec2'], waste: false }, rare: 0.04 },
      graviton:          { name: 'Graviton Migration', glyph: '◈', kind: 'green', points: 90, forecast: -4, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ec2'], waste: false } },
      gp3_upgrade:       { name: 'gp2 → gp3 Upgrade', glyph: '⇪', kind: 'green', points: 60, forecast: -3, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ec2'], waste: false } },
      s3_tiering:        { name: 'S3 Intelligent-Tiering', glyph: '≡', kind: 'green', points: 70, forecast: -3, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['s3'], waste: false } },
      prompt_caching:    { name: 'Prompt Caching', glyph: '⟲', kind: 'green', points: 110, forecast: -5, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai'], waste: false }, ai: true },
      batch_api:         { name: 'Batch API', glyph: '⧗', kind: 'green', points: 80, forecast: -4, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai'], waste: false }, ai: true },
      model_routing:     { name: 'Right-size the Model', glyph: '⇣', kind: 'green', points: 100, forecast: -5, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai'], waste: false }, ai: true },
      // Look-alike traps: drawn like a saving with a dashed amber outline. Teach WHEN a technique fits, not just its name.
      ri_spiky:          { name: 'RI for a Spiky Load', glyph: '⬢', kind: 'red', decoy: true, points: 0, forecast: 5, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ec2'], waste: true } },
      spot_db:           { name: 'Spot for a Prod Database', glyph: '⚑', kind: 'red', decoy: true, points: 0, forecast: 6, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['rds'], waste: true } },
      cache_dynamic:     { name: 'Caching a Changing Prompt', glyph: '⟲', kind: 'red', decoy: true, points: 0, forecast: 4, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai'], waste: true }, ai: true },
      untagged:          { name: 'Untagged Resource', glyph: '?', kind: 'red', points: 0, forecast: 3, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['*'], waste: true } },
      dev_env:           { name: 'Forgotten Dev Env', glyph: '☾', kind: 'red', points: 0, forecast: 6, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ec2', 'rds'], waste: true } },
      data_transfer:     { name: 'Data Transfer Spike', glyph: '≋', kind: 'red', points: 0, forecast: 10, tokens: 0, lifetimeMs: 12000,
                           body: { grow: ['eks', 'eks'], waste: true }, mover: { everyTicks: 2 } },
      gpu_cluster:       { name: 'Accidental GPU Cluster', glyph: '⚡' + TEXT, kind: 'red', points: 0, forecast: 15, tokens: 0, lifetimeMs: null,
                           body: { grow: ['ec2', 'ec2', 'ec2'], waste: true }, warnMs: 2000, anomalyBannerMs: 3000, big: true },
      response_cache:    { name: 'Response Caching', glyph: '⧉', kind: 'green', points: 90, forecast: -4, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai'], waste: false }, ai: true },
      output_cap:        { name: 'Output Token Cap', glyph: '⊟', kind: 'green', points: 80, forecast: -4, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai'], waste: false }, ai: true },
      idle_endpoint:     { name: 'Idle Inference Endpoint', glyph: '◌', kind: 'red', points: 0, forecast: 7, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai', 'ai'], waste: true }, ai: true },
      context_bloat:     { name: 'Bloated AI Context', glyph: '▦', kind: 'red', points: 0, forecast: 5, tokens: 0, lifetimeMs: 14000,
                           body: { grow: ['ai', 'ai'], waste: true }, ai: true },
      runaway_agent:     { name: 'Runaway AI Loop', glyph: '∞', kind: 'red', points: 0, forecast: 9, tokens: 0, lifetimeMs: 12000,
                           body: { grow: ['ai', 'ai', 'ai'], waste: true }, ai: true, mover: { everyTicks: 3 } },
      vpc_endpoint:      { name: 'VPC Endpoint', glyph: '⇄', kind: 'green', points: 80, forecast: -4, tokens: 10, lifetimeMs: 10000,
                           body: { grow: ['eks'], waste: false }, boss: 'nat_beast' },
      lifecycle_policy:  { name: 'Lifecycle Policy', glyph: '♻' + TEXT, kind: 'green', points: 60, forecast: -3, tokens: 10, lifetimeMs: 8000,
                           body: { deleteWaste: 2 }, boss: 'snapshot_hydra' },
      snapshot:          { name: 'Snapshot', glyph: '▤', kind: 'red', points: 0, forecast: 4, tokens: 0, lifetimeMs: 6000,
                           body: { grow: ['s3'], waste: true }, boss: 'snapshot_hydra' },
      data_charge:       { name: 'data charge', glyph: '·', kind: 'red', points: 0, forecast: 1, tokens: 0, lifetimeMs: 8000,
                           body: { grow: ['eks'], waste: true }, boss: 'nat_beast' },
    },

    spawn: {
      intervalMs: 1200, minGreens: 2, minDistFromHead: 3, rowsBelowCeiling: 2, calmStartMs: 8000, blinkMs: 3000,
      // untilMonth is an inclusive month index. Green weights SP/RS/TF/RI/ZC, red weights UT/DE/DT/GPU.
      bands: [
        { untilMonth: 2, redShare: 0.20,
          green: { savings_plan: 30, rightsizing: 25, tag_fix: 25, reserved_instance: 15, zombie_cleanup: 5, spot_instance: 12, graviton: 10, gp3_upgrade: 12, s3_tiering: 10, prompt_caching: 14, batch_api: 12, model_routing: 14, response_cache: 12, output_cap: 12 },
          red: { ri_spiky: 0, spot_db: 0, cache_dynamic: 0, untagged: 50, dev_env: 35, data_transfer: 15, gpu_cluster: 0, context_bloat: 25, runaway_agent: 0, idle_endpoint: 8 } },
        { untilMonth: 5, redShare: 0.35,
          green: { savings_plan: 30, rightsizing: 25, tag_fix: 20, reserved_instance: 20, zombie_cleanup: 5, spot_instance: 12, graviton: 10, gp3_upgrade: 12, s3_tiering: 10, prompt_caching: 14, batch_api: 12, model_routing: 14, response_cache: 12, output_cap: 12 },
          red: { ri_spiky: 6, spot_db: 5, cache_dynamic: 6, untagged: 40, dev_env: 30, data_transfer: 25, gpu_cluster: 5, context_bloat: 25, runaway_agent: 10, idle_endpoint: 15 } },
        { untilMonth: 8, redShare: 0.40,
          green: { savings_plan: 28, rightsizing: 25, tag_fix: 20, reserved_instance: 20, zombie_cleanup: 7, spot_instance: 12, graviton: 10, gp3_upgrade: 12, s3_tiering: 10, prompt_caching: 14, batch_api: 12, model_routing: 14, response_cache: 12, output_cap: 12 },
          red: { ri_spiky: 8, spot_db: 6, cache_dynamic: 8, untagged: 35, dev_env: 30, data_transfer: 25, gpu_cluster: 10, context_bloat: 25, runaway_agent: 10, idle_endpoint: 15 } },
        { untilMonth: 11, redShare: 0.45,
          green: { savings_plan: 25, rightsizing: 25, tag_fix: 20, reserved_instance: 22, zombie_cleanup: 8, spot_instance: 12, graviton: 10, gp3_upgrade: 12, s3_tiering: 10, prompt_caching: 14, batch_api: 12, model_routing: 14, response_cache: 12, output_cap: 12 },
          red: { ri_spiky: 10, spot_db: 8, cache_dynamic: 10, untagged: 30, dev_env: 30, data_transfer: 28, gpu_cluster: 12, context_bloat: 25, runaway_agent: 10, idle_endpoint: 15 } },
      ],
    },

    bosses: {
      nat_beast: { name: 'NAT Gateway Beast', size: 3, moveEveryTicks: 3, trailEveryTicks: 4, maxTrail: 30,
                   endpointsToWin: 5, respawnMs: 2000, rewardPts: 300, rewardTokens: 50, forecastDrop: 10,
                   minSpawnDistFromHead: 8, waypointRowsBelowCeiling: 3, pulseMs: 1200, pulseShrinkPerEndpoint: 0.15,
                   introMs: 1500, eatToastEveryMs: 5000, defeatParticles: 120, defeatHitStopMs: 120 },
      snapshot_hydra: { name: 'Snapshot Hydra', startCount: 3, splitInto: 2, cap: 24, surviveMs: 30000,
                        policyEveryMs: 5000, policyRadius: 4, perSnapshotPts: 20, maxSnapshotConversions: 3,
                        rewardPts: 500, rewardTokens: 50, forecastDrop: 10, introMs: 1500 },
    },

    economy: { usdPerPoint: 10, baselineUSD: 18000, budgetUSD: 75000,
               verdictTiers: [0.60, 0.85, 1.00, 1.20], tierNames: ['excellent', 'good', 'fair', 'bad', 'disaster'] },
    grades: { S: { maxWaste: 0.10, maxPeakForecast: 85 }, A: { maxWaste: 0.20 }, B: { maxWaste: 0.35 } },

    fx: { toastMs: 2400, maxToasts: 2, maxParticles: 400, reducedParticleScale: 0.2,
          shakeSmall: [4, 150], shakeBig: [8, 300], hitStopBig: 60, hitStopDeath: 300, hitStopBossIntro: 60,
          deathDesatPerSegMs: 30, deathDesatMaxMs: 600, countUpMs: 300, durMs: { d1: 80, d2: 160, d3: 240, d4: 400 }, monthHoldMs: 200,   // mirrors --dur-1..4 in 00-tokens.css
           receiptLineMs: 90, receiptPauseMs: 150,
          // board depth (SPEC 6.3): extrusion heights as fractions of a cell; light from the top left
          depth: { seg: 0.14, head: 0.22, item: 0.10, itemFloat: 0.06, bobPx: 2, bobMs: 1600, parallaxPx: 3,
                   sideDark: 0.35, wasteSideDark: 0.45, shadowAlpha: 0.35, cornerR: 0.3, majorEvery: 4 },
          // item silhouettes (SPEC 6.3): decoy outline march, rare-item highlight sweep, mover ghost trail
          items: { decoyMarchMs: 1200, sweepMs: 2400, ghosts: 3, ghostStepCell: 0.3, ghostAlpha: 0.34 },
          particles: { collect: 12, spike: 18, cleanup: 30, writeoff: 6, architect: 40, bossDefeat: 120, victory: 300 },
          ceilingWarnEveryMs: { warn: 1200, panic: 600 } },

    narrator: { endpoint: 'https://api.anthropic.com/v1/messages',
                models: { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' },
                labels: { sonnet: 'Sonnet 5.5', opus: 'Opus 5.5', offline: 'offline' },
                timeoutMs: 4000, testTimeoutMs: 6000, maxTokens: { sonnet: 160, opus: 400 },
                offlineDelayMs: 400, reuseSameEventMs: 10000 },

    leaderboard: { size: 5 },
    restartConfirmMs: 2000,
    demo: { seed: 20260301, greensOnlyUntilMs: 12000,
            script: [{ atMs: 12000, kind: 'untagged' }, { atMs: 25000, kind: 'data_transfer' },
                     { atMs: 40000, kind: 'gpu_cluster' }, { atMs: 50000, kind: 'zombie_cleanup' }] },
    features: { liveNarrator: true, shareCard: true, attractMode: true, ledgerLine: true, advisor: false, ambient: false },
  });
})();
