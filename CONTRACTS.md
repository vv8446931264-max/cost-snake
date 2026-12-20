# COST SNAKE: module contracts (authoritative)

`SPEC.md` is the product spec. This file is the code contract. When they disagree on an interface, **this file wins**. Lines marked **(+)** extend SPEC §11.3. Each one exists because a specified feature needs it.

## 0. Ground rules for every module
- Plain ES2020 in an IIFE that attaches **one** object to `window.CS` (e.g. `CS.audio = {...}`). No ES modules, no libraries, no network (except `16-narrator.js`), and no literal `</script>` (write `<\/script>`).
- Files load in name order. At load time you may use only `CS.CONFIG`, `CS.util` and `CS.bus` (00–01). Call other modules only at runtime, inside functions.
- Colors come from CSS tokens. In JS use `CS.util.cssVar('--token')` or `CS.util.svc(id).color`, never hex literals.
- `CS.state.current` is the live state. Only `08-entities.js`, `09-rules.js` and `18-main.js` (Opus) **write** state. Every other module only reads it.
- Simulation time is driven only by `18-main.js`. Presentation-only animations (particles, screen transitions, receipt printing, typing dots) may use wall-clock `dt` or CSS.
- Reduced motion: call `CS.util.reducedMotion()` at the moment you animate. It respects the Settings override.
- No `console.log`. Use `console.error` only for genuine errors.
- **One owner per file.** Never edit a file you do not own.

## 1. Files and owners
| File | Owner |
|---|---|
| `build.js`, `src/00-shell.html`, `styles/00-tokens.css`, `js/00-namespace.js`, `js/01-config.js`, `js/03-state.js`, `js/08-entities.js`, `js/09-rules.js`, `js/18-main.js` | Opus (orchestrator) |
| `js/10-render-board.js`, `js/11-effects.js` | S1 Board & effects |
| `js/04-audio.js` | S2 Audio |
| `styles/10-base.css`, `styles/20-hud.css`, `styles/30-screens.css`, `styles/40-receipt.css`, `js/12-hud.js`, `js/13-toast.js`, `js/14-screens.js` | S3 Screens, HUD, toasts, CSS |
| `js/06-persistence.js`, `js/07-content.js`, `js/16-narrator.js` | S4 Narrator, persistence, content |
| `js/02-rng.js`, `js/05-input.js`, `js/15-share-card.js`, `js/17-debug.js` | S5 Utilities |

## 2. DOM layout (from `src/00-shell.html`; S3 styles it in `10-base.css`)
```
body
  #app                  fixed inset 0, flex column, background var(--bg-0)
    header#hud          height var(--hud-h) (60px, or 56px when viewport height < 900px); S3 fills it
    #bossbar            height var(--bossbar-h) = 28px, ALWAYS reserves its space; S3 shows content only in boss months
    main#stage          flex 1, position relative, overflow hidden — the area the board is letterboxed into
      #frame            position absolute; left/top/width/height set in CSS px by CS.renderBoard.resize()
        canvas#chart    absolute, inset 0, z 0 — axes, labels, grid, month columns (redrawn only on month change / resize)
        canvas#game     absolute, inset 0, z 1 — everything that moves (redrawn every frame)
        #toasts         absolute; bottom-centre of the BOARD area, 24px above the board's bottom edge; z 3; pointer-events none
  #screens              fixed inset 0, z 4, pointer-events none; each open overlay sets pointer-events auto on itself
```
**Frame geometry** (`resize()`): `labelL` = 44 / `labelB` = 28 when `innerHeight >= 900`, else 36 / 22 (CONFIG.grid). `cell = max(minCellPx, floor(min((stageW - labelL - 16) / 32, (stageH - labelB - 16) / 20)))`. The board is `32·cell × 20·cell`. The frame is `(labelL + 32·cell) × (20·cell + labelB)`, centred in `#stage`. Inside the frame, the board origin is `(labelL, 0)`. Dollar labels sit left of the board and month labels below it, both on `#chart`. Canvas backing size = CSS size × `min(devicePixelRatio, 2)`.

## 3. Module APIs
```js
// 00-namespace.js  (Opus — done)
CS.bus.on(event, fn): () => void        // returns unsubscribe
CS.bus.off(event, fn): void
CS.bus.emit(event, payload?): void      // subscriber errors propagate (→ crash screen)
CS.util.clamp(v, lo, hi); CS.util.lerp(a, b, t); CS.util.easeOutQuad(t)
CS.util.sleep(ms): Promise<void>; CS.util.fmtUSD(n): string        // "$12,340"; negatives "−$1,200"
CS.util.cssVar(name): string                                        // cached
CS.util.svc(id): { id, label, glyph, color }                        (+)
CS.util.cheb(a, b): number   // Chebyshev distance between {col,row}  (+)
CS.util.reducedMotion(): boolean                                    (+)
CS.crash(err): void          // routes to CS.screens.show('crash') or a DOM fallback (+)

// 01-config.js / 03-state.js  (Opus — done)
CS.CONFIG                    // frozen; see src/js/01-config.js
CS.state.create(seed): State; CS.state.current: State

// 02-rng.js  (S5)
CS.rng.seed(n: number): void
CS.rng.next(): number                   // [0,1), mulberry32
CS.rng.int(lo, hi): number              // inclusive
CS.rng.pick(arr): any
CS.rng.weighted(entries: Array<[value, weight]>): any     // weight 0 never picked; all-zero → first entry
CS.rng.seedFromURL(): number            // ?seed=N (integer) or a fresh seed from Date.now() % 100000; also calls seed(n); returns n

// 04-audio.js  (S2)
CS.audio.init(): void                   // idempotent; first keydown/pointerdown (called by main)
CS.audio.play(name, opts?: { pitch?: number, gain?: number }): void   // never throws; silent before init
CS.audio.setMuted(b); CS.audio.isMuted(); CS.audio.setVolume(v /*0..1*/)
CS.audio.suspend(); CS.audio.resume()
CS.audio.selfTest(): void               // plays every named sound 300 ms apart (requires init)
// names: collect spike bigSpike cleanup riLock riUnlock sonnetLaunch opusDeploy opusActivate agentExpire denied
//        ceilingWarn breach audit monthEnd printTick cashRegister bossSpawn bossHit bossDefeat victory uiClick uiToggle

// 05-input.js  (S5)
CS.input.init(): void                   // one window keydown listener
CS.input.popDirection(current: Dir): Dir | null   // pops queued dirs until one is valid (≠ current, ≠ opposite); null if none
CS.input.takeLatest(current: Dir): Dir | null     // (+) RI unlock: most recent valid queued dir; clears the queue
CS.input.onAction(fn: (action, e: KeyboardEvent) => void): void
CS.input.clear(): void
// Dir = 'up'|'down'|'left'|'right'. Arrows + WASD queue directions (depth 2; consecutive duplicates collapse; full queue drops new input).
// Actions: '1'→'sonnet' '2'→'opus' (ignored when e.repeat), P→'pause', Escape→'back', M→'mute', Enter→'confirm',
// R→'restart', S→'settings', H→'help', Q→'title', D→'download', C→'copySeed'. Letters are case-insensitive.
// The input module IGNORES keydowns whose target is an input/textarea/select/contenteditable, and Enter/Space whose target
// is a <button> (the native click handles those). Arrows, Space, and game keys call preventDefault.
// It does NOT decide what an action means; 18-main does, per screen. While a WASD letter is used for movement,
// S does not also fire 'settings' during PLAY: main ignores 'settings' in PLAY.

// 06-persistence.js  (S4) — every access in try/catch; keys prefixed 'cs.v1.'; only these keys:
//   cs.v1.leaderboard, cs.v1.sound, cs.v1.volume, cs.v1.motion, cs.v1.seenHint
CS.persist.get(key, fallback): any; CS.persist.set(key, value): boolean    // key WITHOUT prefix, e.g. 'sound'
CS.persist.leaderboard.load(): Entry[]                // sorted desc by savings, max 5
CS.persist.leaderboard.qualifies(savings): boolean
CS.persist.leaderboard.submit(entry: Entry): number | null   // rank 1-5 or null; ties keep the earlier entry

// 07-content.js  (S4)
CS.content.tip(itemId): string                       // rotates per item; every item id in CONFIG.items has tips
CS.content.verdict(ratio): { tier, text }            // tiers from CONFIG.economy; alternates the two lines per tier
CS.content.cfoLine(context: NarratorContext): string // offline pool §9.7, placeholders filled, avoids the last 5 lines shown
CS.content.lore(bossId): { title, line, blurb }      // title e.g. 'JUNE — NAT GATEWAY BEAST'
CS.content.glossary: Array<{ term, def }>
CS.content.howTo: Array<{ glyph, text }>             // (+) the six How-to-play lines (SPEC 5.8)

// 08-entities.js / 09-rules.js  (Opus)
CS.entities.spawnItem(state, kindOrNull): Item | null
CS.entities.updateItems(state, dtMs); CS.entities.launchAgent(state, model): { ok, reason? }
CS.entities.updateAgents(state, dtMs); CS.entities.boss.start(state, id); .update(state, dtMs); .onTick(state)
CS.rules.step(state, dtMs); CS.rules.tick(state); CS.rules.ledgerForMonth(state): Ledger

// 10-render-board.js  (S1)
CS.renderBoard.init(chartCanvas, gameCanvas, frameEl): void
CS.renderBoard.resize(): void                 // letterbox (§2), DPR, redraws chart; safe to call any time
CS.renderBoard.drawChart(state): void         // axes, $ labels, month labels (current highlighted), grid, ledger cost line (SHOULD)
CS.renderBoard.drawFrame(state, alpha): void  // everything else; alpha = tick progress 0..1; also draws CS.effects
CS.renderBoard.cellToPx(col, row): { x, y, size }   // CSS px relative to #frame (top-left of the cell)
CS.renderBoard.selfTest(): void               // draws a fixture state

// 11-effects.js  (S1) — col/row are cell coords; effects CENTRE on cell (col,row); fractional values allowed
CS.effects.burst(col, row, color, n): void    // n is the nominal count; scaled ×0.2 under reduced motion; pool max 400
CS.effects.shake(px, ms): void                // no-op under reduced motion
CS.effects.hitStop(ms): void; CS.effects.isHitStopped(): boolean
CS.effects.flash(kind: 'red'|'white'|'green'): void        // 'red' = edge vignette 120 ms
CS.effects.zip(fromCol, fromRow, toCol, toRow, color): void   // (+) Tagger zip line, ~250 ms
CS.effects.text(col, row, text, color): void               // (+) small floating label ("written off"), ~700 ms
CS.effects.sweep(color, ms): void                          // (+) Architect left→right board sweep
CS.effects.update(dtMs): void; CS.effects.draw(ctx): void  // draw() is called by renderBoard.drawFrame in draw order
CS.effects.getShakeOffset(): { x, y }

// 12-hud.js / 13-toast.js  (S3)
CS.hud.init(root: HTMLElement): void          // root = #hud; also owns #bossbar
CS.hud.update(state): void                    // every frame; write the DOM only when a displayed value changes
CS.hud.pulseKey(n: 1|2): void                 // first-time-affordable pulse, 4 s
CS.hud.shakeKey(n: 1|2): void                 // (+) denied: 4 px, 200 ms
CS.hud.banner(text, ms): void                 // e.g. "Cost anomaly detected" for 3 s
CS.toast.show(text, opts?: { kind?: 'ok'|'danger'|'info', glyph?: string, ms?: number }): void   // max 2 visible, queue the rest

// 14-screens.js  (S3)
CS.screens.show(name, data?): void   // 'start'|'pause'|'settings'|'invoice'|'gameover'|'victory'|'howto'|'smallscreen'|'crash'
CS.screens.hide(name): void; CS.screens.isOpen(name): boolean
CS.screens.invoice.print(ledger, onDone): void       // animates the already-shown receipt; onDone after the stamp
CS.screens.setCfoLine(text, modelLabel): void        // fills the CFO bubble on the open invoice/gameover/victory screen
CS.screens.initialsEntry(onDone: (initials) => void): void   // shows the 3-letter entry on the open end screen
CS.screens.updateLeaderboard(entries: Entry[], highlightRank: number|null): void   (+)

// 15-share-card.js  (S5)
CS.shareCard.render(stats: RunStats): HTMLCanvasElement     // 1200×630
CS.shareCard.download(canvas, filename): void               // toBlob → object URL → <a download> → revoke

// 16-narrator.js  (S4) — SPEC §9.2, verbatim request shape
CS.narrator.setKey(k); hasKey(); forgetKey(); setModel('sonnet'|'opus'); getModel(); test(): Promise<{ok, message}>
CS.narrator.narrate(context: NarratorContext): Promise<string>   // never rejects
CS.narrator.describeError(e): string; CS.narrator.lastSource(): 'live'|'offline'   (+) whether the last narrate() line came from Claude

// 17-debug.js  (S5) — active only with ?debug=1
CS.debug.init(state): void      // fps/tick/forecast/ceiling/items/seed overlay + hotkeys → CS.main.debug.*

// 18-main.js  (Opus)
CS.main.boot(); CS.main.setScreen(name); CS.main.newRun(seed?)
CS.main.setSetting(key: 'sound'|'volume'|'motion'|'narratorModel', value): void   (+) applies, persists, updates state.settings
CS.main.debug: { nextMonth(), prevMonth(), startBoss(), addTokens(n), addForecast(d), spawn(kind), kill() }   (+)
```

## 4. Screen data shapes (S3 renders these; main builds them)
```js
show('start',    { seed, version, firstVisit: boolean })
show('pause',    LegendData)
show('settings') / show('howto') / show('smallscreen')
show('invoice',  Ledger)          // then main calls CS.screens.invoice.print(ledger, onDone)
show('gameover', RunStats) / show('victory', RunStats)   // CFO bubble shows a typing indicator until setCfoLine()
show('crash',    { message })

LegendData = { length, optimizedPct, wastePct, services: [{ service, label, glyph, count, pct }] }

Ledger = {
  month: 'APR', monthIndex: 3, monthFull: 'April', year: 2026, account: 'ACME SOFTWARE · acct 4471',
  lines: [{ service, label, glyph, units, usd }],        // CONFIG.serviceOrder; units = segments of that service (waste included)
  baselineUSD, wasteUnits, wasteUSD, savingsUSD, netUSD, budgetUSD, ratio, momPct /* null in the first month */,
  prevMonth: 'MAR' | null, verdict: { tier, text }, stamp: 'PAID' | 'OVER BUDGET'   // PAID when netUSD <= budgetUSD
}

RunStats = {
  victory: boolean, seed, reason: null | 'BUDGET BREACHED' | 'AUDIT FAILED', reasonLine: string,
  points, savingsUSD, monthIndex, month: 'APR', monthsCompleted,
  forecast, peakForecast, wastePct /* 0-100 int */, bodyLength,
  donut: [{ service, label, glyph, count, pct }],        // all 5 services in serviceOrder
  agents: { sonnet: AgentEff, opus: AgentEff },          // AgentEff = { launches, tokensSpent, savingsPts, savingsUSD, pointsPerToken: number|null }
  efficiencySentence: string,                            // e.g. "Opus cost 3.3× more Tokens per launch and returned 2.3× the Savings per Token."
  grade: null | 'S' | 'A' | 'B' | 'C',
  ledgers: Ledger[],                                     // every closed month (Victory: 12 bars of netUSD vs budgetUSD)
  annual: null | { spendUSD, savingsUSD, wastePct, best: { month, netUSD }, worst: { month, netUSD } },
  leaderboard: Entry[], qualifies: boolean,
}
Entry = { initials /* 3 chars */, savings /* USD */, month: 'APR', grade: null|'S'|'A'|'B'|'C', dateISO, seed }

NarratorContext = { event: 'month_end'|'game_over'|'victory', month, monthIndex, savingsUSD, forecastPct, peakForecastPct,
  wastePct, bodyLength, reason, invoice: null | { netUSD, budgetUSD, ratio, momPct },
  agents: { sonnet: { launches, tokens, savingsPts }, opus: { launches, tokens, savingsPts } },
  boss: null | { name, defeated, seconds }, grade }
```
**UI → main:** every button that triggers a game action emits `CS.bus.emit('ui:action', { action })`, where action is one of
`'start' 'resume' 'restart' 'title' 'continue' 'playAgain' 'download' 'copySeed' 'settings' 'howto'`.
The Restart button emits `'restart'` on every click; main shows the "press again within 2 s" confirmation.
Settings controls call `CS.main.setSetting(...)` and `CS.narrator.*` directly. Closing an overlay (Escape, Close button) is the screens module's job. On close it returns focus to the opener.

## 5. State (read-only outside 08/09/18)
```js
State = {
  screen: 'BOOT'|'START'|'PLAY'|'PAUSE'|'INVOICE'|'GAMEOVER'|'VICTORY'|'CRASH',
  seed, demo: boolean, debug: boolean,
  time: { simMs, acc, monthMs },            // simulation clock (ms); monthMs = sim ms elapsed in this Month
  month: { index /*0-11*/, points /*earned this Month*/ },
  snake: {
    segments: [{ col, row, service, waste }],   // [0] = head. service ∈ CONFIG.serviceOrder
    prev: [{ col, row }],                       // positions at the start of the last tick, same length as segments
    dir: 'up'|'down'|'left'|'right',
    lock: { active, remainingMs },              // Reserved Instance commit
    alive: boolean,
  },
  forecast: { value /*0-100*/, peak },
  ceiling: { target, current /*float*/, row /*int; rows <= row are over budget*/ },
  items: [{
    id, kind /*CONFIG.items key*/, col, row, prevCol, prevRow,   // prev* = position before its last move (movers tween)
    service,                       // display service (first grown segment); for deleteWaste items the dominant body service
    grow: [serviceId],             // pre-rolled services of the segments this item adds
    lifeMs /*remaining; null = no expiry*/, bornMs /*simMs*/,
    state: 'warning'|'live'|'blinking',   // warning = GPU pre-spawn ring (not collidable); blinking = last 3 s
    warnMs /*remaining warning*/, mover: null | { dx: -1|1, everyTicks, ticks },
    convertedBy: null | 'opus',
  }],
  agents: [{ id, model: 'sonnet'|'opus', ability: 'tagger'|'scout'|'architect'|'optimizer'|'remediation',
             phase: 'deploying'|'active', deployMs /*remaining*/, deployTotalMs, remainingMs, durationMs,
             tokens, credit /*pts*/, orbit /*radians, advanced on the sim clock*/, tagMs }],
  agentCycle: { sonnet: n, opus: n },       // next ability = CONFIG.agents[model].cycle[n % cycle.length]
  keyCooldown: { sonnet: ms, opus: ms },
  firstAffordableShown: { sonnet: boolean, opus: boolean },
  tokens, points /*total*/, multiplier /*1 or 2 (Optimizer)*/,
  boss: null
    | { id: 'nat_beast', phase: 'intro'|'active', defeated, col, row /*top-left of the 3×3*/, prevCol, prevRow,
        ticksSinceMove, dir: { dx, dy }, waypoint: { col, row }, hp /*endpoints still needed*/, count /*endpoints collected*/,
        toWin: 5, pulse /*amplitude 1 → shrinks per endpoint*/, timerMs, respawnMs }
    | { id: 'snapshot_hydra', phase: 'intro'|'active', defeated, timerMs /*survived ms*/, surviveMs: 30000,
        count /*snapshots on board*/, policyMs },
  banner: null | { kind: 'boss'|'month', title, line, remainingMs, totalMs },   // drawn by renderBoard; sim frozen while set
  death: null | { reason, detail, elapsedMs },  // set at death; renderBoard desaturates tail→head (SPEC 6.4)
  stats: { collected: { [kind]: n }, spikes: { [kind]: n }, writeOffs,
           byAgent: { sonnet: { launches, tokens, savingsPts }, opus: {...} },
           ledger: Ledger[], deathReason, bossResults: [{ id, defeated, seconds }] },
  settings: { sound, volume /*0-1*/, motion: 'system'|'reduced'|'full', narratorModel: 'sonnet'|'opus' },
  leaderboard: Entry[],
}
```
Derived values for renderers: the Beast occupies `col..col+2 × row..row+2`. Its tween alpha is `min(1, (ticksSinceMove + alpha) / moveEveryTicks)` between `prevCol/prevRow` and `col/row`. Scout is active when any agent has `ability==='scout' && phase==='active'`. The ceiling is descending when `ceiling.target > ceiling.current + 0.01`.

## 6. Event bus (emitted by 08/09/18; main wires audio/effects/toast/hud to them)
```
item:spawn {item}                item:collect {item, points, byAgent: null|'sonnet'|'opus'}
item:spike {item, delta}         item:bounce {item, credit}          item:expire {item}
item:writeoff {item}             item:convert {from, item}           item:eaten {item, announce} (+ beast ate a green)
item:purge {item}  (+ snapshot deleted by a Lifecycle Policy)
snake:trim {cells: [{col,row,service}]}  (+)                         snake:grow {segments}    (+)
agent:launch {agent}  agent:activate {agent}  agent:expire {agent}  agent:denied {model, reason: 'tokens'|'max'|'cooldown', need}
tokens:affordable {model}  (+ first time per run)                    tokens:change {value, delta}
ri:lock {ms}  ri:unlock {}  ri:skipped {}                             anomaly {item}           (+ GPU warning starts)
forecast:change {value, delta}   ceiling:move {row, prevRow}
month:end {ledger}   month:start {index}   boss:spawn {boss}   boss:progress {boss}   boss:defeat {boss}
death {reason, detail}   victory {}   ui:click {}   ui:toggle {}   ui:action {action}
```
