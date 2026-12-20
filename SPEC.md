# COST SNAKE: Opus vs Sonnet Edition — Build Prompt v2

> Part 1 is the specification. Part 2 is how Opus runs the build with Sonnet subagents. The Appendix is the canonical table of names and numbers; when any two sentences in this document disagree, the Appendix wins. Where this file and `CONTRACTS.md` disagree on an interface, `CONTRACTS.md` wins.

How to read this document:
- **MUST** = ships or the game is not done. **SHOULD** = build unless Phase 3 is overrunning. **COULD** = only if everything else is finished and verified.
- Numbers are decisions, not suggestions. Put every one of them in `CONFIG` so they can be tuned without hunting through code.
- Canonical names (use exactly, including capitalization): **Spend Forecast**, **Budget Ceiling**, **Savings**, **Tokens**, **Sonnet Agent**, **Opus Agent**, **Month**, **Invoice**, **AUDIT FAILED**, **BUDGET BREACHED**, **OPTIMIZED** segment, **WASTE** segment.

---

# PART 1 — THE SPECIFICATION

## 0. Mission

Build **COST SNAKE: Opus vs Sonnet Edition**: a single-file HTML game, a FinOps twist on Snake, made for a two-minute live demo at a Claude Build Day themed around Claude Opus and Claude Sonnet. The board is a cloud cost chart. The snake is the company's cloud footprint. Overspending makes the Budget Ceiling physically descend and shrink the world. The player spends Tokens to launch Sonnet Agents (cheap, fast, frequent) and Opus Agents (expensive, slow to deploy, powerful) and sees, at the end, which model gave better return on Tokens. Between months the game prints an AWS-style Invoice on a thermal receipt and a Claude-powered CFO delivers one dry sentence about it.

**One-sentence pitch:** Snake, but the snake is your cloud bill, overspending literally shrinks your world, and you hire Opus and Sonnet agents to fight the invoice.

**Done means:** `dist/cost-snake.html` opens by double-click from `file://`, every MUST item in Section 12 passes the checklist in Section 13 with zero console errors, the README exists, and your final message lists exactly what was skipped.

## 1. Non-negotiables

- One self-contained HTML file: inline CSS and JS, no external libraries, no web fonts, no images, no network requests of any kind unless the player has entered an API key and a narrator event fires.
- Runs from `file://` in current Chrome, Edge, and Firefox. Desktop first; 1366×768 is the minimum fully supported viewport; 1920×1080 is the demo viewport.
- 60 fps on a 2019 laptop at 1080p. Fixed-timestep simulation, `requestAnimationFrame` rendering, segment positions tweened between ticks.
- Fully playable offline with the keyboard only. Mouse is optional everywhere.
- The API key lives in a closure variable for the life of the tab and nowhere else. Never `localStorage`, never the URL, never `console.log`.
- The game never shows a blank page. Every uncaught error routes to the crash screen.
- Build pipeline: `src/` modules → `node build.js` → `dist/cost-snake.html`. Subagents own separate files; the single file is assembled, never hand-merged.
- No feature not in this document unless it is required to make a specified feature work.

## 2. Design pillars and signature moments

1. **The budget is a wall you can see.** The Spend Forecast is not a number in a corner; it is the height of a red ceiling pressing into the play area. Every decision is legible in one glance at the board.
2. **The snake is the bill.** Every segment is a resource with a service and a quality (OPTIMIZED or WASTE). The month-end Invoice is computed from the body, so the receipt is a literal readout of what the player grew.
3. **Agents are a model choice.** Sonnet is cheap and instant; Opus takes a second to think and changes the board. Both are shown on screen as orbiting satellites, both are measured, and the end screen says which paid off.
4. **Finance has a voice.** The Invoice prints like a receipt, the cash drawer slams, and the CFO says one sentence. This is the moment people remember and screenshot.

**Signature moment (protect this above all polish elsewhere):** the **thermal-receipt Invoice**. A pale paper strip slides up out of a slot at the bottom of the board, prints one line every 90 ms with a tick sound, ends with a rotating rubber stamp (PAID or OVER BUDGET), the cash-register sound fires, and the CFO speech bubble appears beside it.

**Second orchestrated moment:** the Start screen attract mode, where a faint snake draws a rising cost line across twelve month columns on the background canvas, looping every 12 s.

## 3. Player experience walkthrough

**First 60 seconds.** The Start screen shows the title, the tagline "Every resource has a price," a strip of key caps (← ↑ → ↓ move · 1 Sonnet Agent · 2 Opus Agent · P pause), and a Start button. Enter starts. The board fades in: a dark chart with faint cyan grid lines, month labels Jan–Dec along the bottom with JAN highlighted, and a red dashed Budget Ceiling two rows below the top with a hatched over-budget zone above it. The snake is 4 segments long and moving right at a calm 150 ms per cell. For the first 8 seconds only green items spawn: a Savings Plan, a Tag Fix. Collecting one adds a solid segment in the service's color, pops 12 particles, plays a soft blip, and shows a toast with a FinOps tip. The Spend Forecast meter in the HUD ticks down 3%, and the ceiling eases up a fraction. Tokens climb to 30 after three greens; the `[1] Sonnet Agent` chip starts pulsing and a one-time toast says "Press 1 to launch a Sonnet Agent." At ~12 s the first red item appears, an Untagged Resource with a `?` glyph. The player clips it: a low buzz, a 4 px shake, a hazard-striped WASTE segment joins the body, and the Forecast jumps 3%. The ceiling slides down one row. The world got smaller and the player felt it.

**A mid-game minute (April).** The snake is ~18 segments, a visible mix of solid and striped. The tick is 126 ms. Five items are on the board, two of them red. A Data Transfer Spike drifts horizontally. The Forecast is at 58% and the head glow has turned amber. The player presses 1: a blue satellite chirps into orbit around the head and starts zipping to nearby greens (Tagger). Tokens reach 100; the player presses 2: a gold dotted ring fills clockwise for one second with a "thinking…" label, then an arpeggio rises and every red item on the board flips to green (Architect). The Forecast falls, the ceiling lifts, the player breathes. A GPU Cluster warning ring pulses for 2 s where it will spawn, the HUD shows "Cost anomaly detected," and the player steers away.

**The June boss.** A banner freezes the game for 1.5 s: "JUNE — NAT GATEWAY BEAST. Every byte through the NAT costs." A 3×3 red mass pulses onto the board and lumbers toward waypoints, dropping tiny data-charge cells behind it and eating any green item it crosses. Touching it is death. A VPC Endpoint item spawns; the HUD bar reads "Endpoints 0/5." The player collects five over roughly 40 s while threading between charges; on the fifth the Beast bursts into green particles, the toast reads "VPC endpoints keep traffic off the NAT Gateway," and the month ends.

**A month-end.** The board dims. A receipt slides up from the bottom edge. Lines print one by one with ticks: account alias, billing period, EC2, RDS, EKS, S3, Lambda, a Waste line in red, Savings captured in green, Net, Budget, and a verdict: "Finance is mildly impressed." A stamp slams on. The cash register rings. A small CFO avatar's speech bubble shows a typing indicator, then one sentence from Claude ("Under budget in April. I'll allow a modest celebration, no catering."). Enter continues; the chart background scrolls one month column left.

**A death.** The player, locked by a Reserved Instance for 1.5 s, slides into the ceiling. Hit-stop for 300 ms. The ceiling flashes. Segments desaturate from tail to head. "BUDGET BREACHED" rises in red with the reason: "Forecast 91%. The ceiling found you." Stats, a donut of the body by service, and the Agent Efficiency panel appear: Sonnet 3 launches · 90 Tokens · 4.1 pts per Token; Opus 1 launch · 100 Tokens · 9.6 pts per Token. The CFO says something unkind but fair. Enter plays again with a new seed.

**The victory.** December's Snapshot Hydra survives 30 s of splitting snapshots and lifecycle policies, the final receipt prints, then confetti in service colors falls, "ANNUAL REVIEW" appears with a rotated grade stamp (S/A/B/C), twelve small bars show each month's net spend against the budget line, the leaderboard takes three initials, and a Download report button saves a 1200×630 PNG.

## 4. Core systems

### 4.1 Grid, time, and units

| Parameter | Value |
|---|---|
| Grid | 32 columns × 20 rows, square cells |
| Board aspect | 16:10, letterboxed inside the viewport under the HUD |
| Cell size | `floor(min(availableWidth / 32, availableHeight / 20))`, minimum 24 px; at 1366×768 ≈ 34 px, at 1920×1080 ≈ 50 px |
| Simulation | fixed timestep; tick length per Month from the table in 4.7 |
| Rendering | every animation frame; segment positions interpolated by `accumulator / tickMs` |
| Points | 1 point = $10 of Savings. HUD shows Savings in dollars (`$12,340`), end screens show both |
| Starting snake | 4 segments (all OPTIMIZED, EC2), heading right, head at column 8, row 12 |
| Starting Spend Forecast | 20% |
| Starting Tokens | 0 |

### 4.2 The snake and body semantics

- Every item the head touches is consumed. Green items append one **OPTIMIZED** segment (solid fill in the service color, service glyph at 40% opacity). Red items append **WASTE** segments (service color at 55% plus a diagonal red hazard stripe) and raise the Spend Forecast.
- Cleanup items (**Zombie Cleanup**, **Lifecycle Policy**) delete the oldest WASTE segments instead of growing the snake; the snake visibly shortens from the tail with a small puff per deleted segment.
- Each segment stores `{ service, waste }`. The month-end Invoice and the end-screen donut are computed from the segment list. Nothing else tracks "spend by service."
- Head glow color follows the Forecast: green below 40%, amber 40–75%, red above 75%.
- Movement: the snake advances one cell per tick. Direction changes come from a 2-deep input queue; a direction opposite to the current heading is rejected (no 180° turns), and duplicate consecutive inputs collapse.
- Colliding with a wall or any body segment = **AUDIT FAILED**. Moving the head into a cell at or above the Budget Ceiling row = **BUDGET BREACHED**.

### 4.3 Spend Forecast and Budget Ceiling

- `forecast` is a float clamped to `[0, 100]`.
- **Passive creep** (cloud spend drifts up if you do nothing): per-Month rate from the table in 4.7, applied continuously in PLAY only, starting 10 s into January.
- **Item deltas** apply instantly on contact (table in 4.4). **Opus Optimizer** subtracts 10 instantly. **Boss defeat** subtracts 10.
- **Ceiling mapping:** `ceilingRowTarget = floor(forecast / 100 * 12)`. Row 0 is the top. Cells in rows `<= ceilingRow` are over budget. At 0% the ceiling is at row 0 (19 playable rows); at 100% it is at row 12 (7 playable rows). At the starting 20% it is at row 2.
- **Easing:** `ceiling.current` (float) approaches the target at a maximum of 2.5 rows per second with an exponential approach (`current += (target - current) * min(1, dt / 220)` then clamp the per-frame change to 2.5 × dt). The displayed line and the logical breach row are both `floor(ceiling.current + 0.001)`.
- **Fairness rule:** the ceiling never descends into the head's current row. If the target would put the ceiling at or below the head's row, `current` stops at `head.row - 1` until the head moves down. The ceiling never kills by itself; the player dies by moving into it.
- **Write-offs:** any item or boss trail charge whose row becomes `<= ceilingRow` is removed with a small gray puff and the label "written off" (no score effect). Bosses clamp their movement to rows below `ceilingRow + 1`.
- Above 75%, the ceiling's dashes march (animated dash offset) and the ceiling warning sound engages (rate-limited, Section 7).

### 4.4 Items

Max items on board: Jan–Mar 4, Apr–Sep 5, Oct–Dec 6 (boss items and snapshots are not counted). A spawn check runs every 1.2 s; if fewer than 2 green items are on the board the next spawn is green. Spawn cells must be free, at least 3 cells (Chebyshev) from the head, and at row `>= ceilingRow + 2`. Standard lifetime is 14 s with a blink during the last 3 s.

| Id | Name | Glyph | Points | Forecast | Tokens | Body effect | Lifetime / motion |
|---|---|---|---|---|---|---|---|
| `savings_plan` | Savings Plan | ◆ | +50 | −3 | +10 | +1 OPTIMIZED (EC2 60% / Lambda 40%) | 14 s |
| `rightsizing` | Rightsizing Rec | ▲ | +100 | −5 | +15 | +1 OPTIMIZED (EC2 50% / RDS 50%) | 14 s |
| `zombie_cleanup` | Zombie Cleanup | ✕ | +150 | −8 | +20 | deletes the 3 oldest WASTE segments; no growth | 5 s, rare |
| `tag_fix` | Tag Fix | # | +40 | −2 | +10 | +1 OPTIMIZED (S3) | 14 s |
| `reserved_instance` | Reserved Instance | ⬢ | +120 | −6 | +15 | +1 OPTIMIZED (RDS 60% / EC2 40%); **RI commit**: no turning for 1.5 s | 14 s |
| `untagged` | Untagged Resource | ? | 0 | +3 | 0 | +1 WASTE (random service) | 14 s |
| `dev_env` | Forgotten Dev Env | ☾ | 0 | +6 | 0 | +2 WASTE (EC2, RDS) | 14 s |
| `data_transfer` | Data Transfer Spike | ≋ | 0 | +10 | 0 | +2 WASTE (EKS, EKS) | 12 s; moves 1 cell horizontally every 2 ticks, reverses at walls and at the ceiling zone |
| `gpu_cluster` | Accidental GPU Cluster | ⚡ | 0 | +15 | 0 | +3 WASTE (EC2 ×3) | no expiry; 2 s pulsing warning ring at the spawn cell before it appears; HUD banner "Cost anomaly detected" for 3 s |
| `vpc_endpoint` | VPC Endpoint (June only) | ⇄ | +80 | −4 | +10 | +1 OPTIMIZED (EKS); counts toward Beast defeat | 10 s; one at a time |
| `lifecycle_policy` | Lifecycle Policy (December only) | ♻ | +60 | −3 | +10 | deletes 2 oldest WASTE; deletes all snapshots within radius 4 (+20 each) | 8 s; one at a time |
| `snapshot` | Snapshot (December only) | ▤ | 0 | +4 | 0 | +1 WASTE (S3); consumed on contact | 6 s, then splits into 2 |

**Spawn weights by Month band** (green pool, then red pool; the red share decides which pool is used):

| Band | Red share | Green weights SP / RS / TF / RI / ZC | Red weights UT / DE / DT / GPU |
|---|---|---|---|
| Jan–Mar | 20% (0% during the first 8 s of January) | 30 / 25 / 25 / 15 / 5 | 50 / 35 / 15 / 0 |
| Apr–Jun | 35% | 30 / 25 / 20 / 20 / 5 | 40 / 30 / 25 / 5 |
| Jul–Sep | 40% | 28 / 25 / 20 / 20 / 7 | 35 / 30 / 25 / 10 |
| Oct–Dec | 45% | 25 / 25 / 20 / 22 / 8 | 30 / 30 / 28 / 12 |

**RI commit ruling:** the 1.5 s lock is applied only if at least 10 free cells lie straight ahead of the head at pickup; otherwise the lock is skipped and the toast reads "RI skipped: no runway." While locked, direction inputs are queued and the most recent one is applied on unlock. A lock icon sits beside the head and the HUD Month chip shows "Committed 1.5s" counting down.

**Tips:** every collected item shows a toast with a rotating one-line tip from the content pack (Section 10). Red items show a tip too; it is the lesson, not a scolding.

### 4.5 Tokens

- Earned only from green items (column above) and boss defeats (+50). Never spent automatically.
- Key chips in the HUD show cost and the next ability. States: disabled (not affordable, 50% opacity), affordable (full), first-time-affordable (pulsing for 4 s once per run, with the one-time toast).
- Pressing 1 or 2 without enough Tokens: the chip shakes 4 px for 200 ms, a short "denied" sound plays, toast: "Need 30 Tokens — collect savings" (or 100).

### 4.6 Sonnet Agents and Opus Agents

| | Sonnet Agent | Opus Agent |
|---|---|---|
| Key | 1 | 2 |
| Cost | 30 Tokens | 100 Tokens |
| Deploy | instant; quick chirp | 1.0 s "thinking…" with a gold dotted ring filling clockwise; then a rising arpeggio |
| Duration | 6 s | 10 s (after deploy) |
| Visual | small blue satellite orbiting the head at 1.2 cells radius, 2 px trail | larger gold satellite with a thin ring, orbiting at 1.6 cells |
| Abilities (deterministic cycle per run) | Tagger → Scout → Tagger… | Architect → Optimizer → Auto-Remediation → Architect… |
| HUD | chip with countdown ring, ability name, model color | same, in gold |

Max 3 Agents active (any mix). A 1 s per-key cooldown prevents double launches. The HUD key chip shows the **next** ability so the player can plan ("next: Architect").

Abilities, exactly:
- **Tagger (Sonnet):** every 0.5 s, auto-collects one green item within Chebyshev radius 3 of the head (a blue zip line from satellite to item; the item's full effect applies, including body growth). Credit: the item's points.
- **Scout (Sonnet):** all red items get a pulsing warning ring; a thin dotted beacon line runs from the head to the nearest green item. Credit: 50% of the points of green items collected while active.
- **Architect (Opus):** on activation converts every red item on the board into its green counterpart (Untagged → Tag Fix, Forgotten Dev Env → Rightsizing Rec, Data Transfer Spike → Savings Plan, Accidental GPU Cluster → Zombie Cleanup, Snapshot → Lifecycle Policy, at most 3 snapshot conversions), with a gold sweep from left to right over 400 ms; for its 10 s every new spawn is green. Credit: points of converted items when collected.
- **Optimizer (Opus):** Forecast −10 instantly (the ceiling rises) and all points ×2 for 10 s (HUD shows "×2"). Credit: the bonus half of doubled points, plus 200 points for the Forecast drop.
- **Auto-Remediation (Opus):** red items touched by the head are removed with a shield spark, no penalty, no body growth. Credit per bounce: `forecastDelta × 20` points ("avoided cost": a bounced GPU Cluster credits 300).

**Agent Efficiency** (end screens): per model, `launches`, `tokensSpent`, `savingsGenerated` (the credits above, in points, shown as dollars too), and `pointsPerToken = savingsGenerated / tokensSpent`. Draw both as horizontal bars on the same scale. When no launches, show "—" and the line "No Sonnet Agents launched." A ribbon under the panel states the comparison in one sentence: "Opus cost 3.3× more Tokens per launch and returned 2.3× the Savings per Token." (compute both factors; if Sonnet wins, say so honestly).

### 4.7 Progression

Non-boss Months end at 1000 points earned within that Month (a thin progress bar under the Month label). Boss Months end only when the boss is defeated. Points, Forecast, body, and Tokens carry across Months.

| Month | Tick ms | Creep %/s | Max items | Notes |
|---|---|---|---|---|
| Jan | 150 | 0.25 (from t = 10 s) | 4 | greens only for the first 8 s |
| Feb | 142 | 0.30 | 4 | |
| Mar | 134 | 0.35 | 5 | |
| Apr | 126 | 0.40 | 5 | |
| May | 119 | 0.45 | 5 | |
| Jun | 112 | 0.45 | 5 | **NAT Gateway Beast** |
| Jul | 106 | 0.50 | 5 | |
| Aug | 100 | 0.55 | 6 | |
| Sep | 95 | 0.60 | 6 | |
| Oct | 90 | 0.65 | 6 | |
| Nov | 85 | 0.70 | 6 | |
| Dec | 82 | 0.70 | 6 | **Snapshot Hydra**, then Victory |

Month transition: freeze → Invoice (Section 5.5) → Enter → "MONTH" banner for 800 ms → PLAY. Items on the board persist through the transition; their lifetimes are frozen.

Target feel: a competent first-time player survives into April or May; a full run takes 8–10 minutes.

### 4.8 Bosses

**June — The NAT Gateway Beast**
- Intro banner for 1.5 s (game frozen, input ignored): "JUNE — NAT GATEWAY BEAST" and the lore line "Private subnets reach the internet and S3 through the NAT, and it charges per gigabyte."
- Body: 3×3 cells, red, pulsing at 1.2 s, a small direction arrow in its center. Spawns at least 8 cells from the head.
- Movement: one cell every 3 ticks toward a random waypoint chosen anywhere at row `>= ceilingRow + 3`; picks a new waypoint on arrival. Never leaves the grid.
- Trail: every 4 ticks drops a 1-cell **data charge** behind it (tiny red dot; contact: Forecast +1, +1 WASTE (EKS); lifetime 8 s; max 30 on board).
- It destroys any green item it covers ("charges ate your savings" toast, once per 5 s).
- Head contact with any Beast cell = **AUDIT FAILED** with the reason "Consumed by NAT Gateway charges."
- Defeat: collect 5 **VPC Endpoint** items (one on the board at a time; the next spawns 2 s after a collect or expiry). HUD boss bar: "NAT GATEWAY BEAST — Endpoints 2/5." Each collect shrinks the Beast's pulse amplitude. On the fifth: 120 green particles, hit-stop 120 ms, +300 points, +50 Tokens, Forecast −10, toast "VPC endpoints keep traffic off the NAT Gateway." All data charges vanish. June ends.

**December — The Snapshot Hydra**
- Intro banner: "DECEMBER — SNAPSHOT HYDRA" and "Every snapshot you ignore makes two more."
- Start with 3 **Snapshot** items. A snapshot that expires uncollected after 6 s splits into 2 new snapshots in adjacent free cells (6 s each). Hard cap 24 snapshots; at the cap, expired snapshots simply respawn once instead of splitting.
- Contact with a snapshot consumes it: Forecast +4, +1 WASTE (S3). Eating snapshots is a legitimate, costly strategy.
- **Lifecycle Policy** items spawn one at a time every 5 s (8 s lifetime). Collecting one deletes every snapshot within Chebyshev radius 4 (+20 points each, green puffs), gives +60 points, Forecast −3, and deletes 2 WASTE segments.
- HUD boss bar: "SNAPSHOT HYDRA — 00:21 — Snapshots 9." Survive 30 s. On success: all snapshots vanish, +500 points, +50 Tokens, the final Invoice prints, then Victory.

### 4.9 Scoring, grades, leaderboard

- Score = Savings (points × $10). HUD shows dollars with a 300 ms count-up on change.
- Dollar points (what a pickup is worth) pay $10 each on the bill and fill the month goal. Bonus points (quiz, streak multiplier, close calls, missions, boss rewards) raise the score only and are never added to a dollar total; the receipt shows them as "bonus points".
- The receipt reconciles: every dollar row is something the player saw, usage a pickup adds prints beside the saving it came with, and NET equals baseline plus the sum of the rows.
- One goal readout, from the same mode-aware month definition everywhere: "JAN  $400 / $6,000", or "MAR  endpoints 2/5" in a boss month.
- Grade on Victory only: **S** = final WASTE share < 10%, peak Forecast < 85% and **zero over-budget months**; **A** = WASTE < 20%; **B** = WASTE < 35%; **C** = otherwise. Game Over shows "Month reached" instead of a grade. The results screen and the share card both show the count of over-budget months.
- Leaderboard: top 5 by Savings, stored locally. Entry = `{ initials (3 chars), savings, month, grade | null, dateISO, seed }`. Qualifying runs get a three-letter arcade entry on the end screen (arrow keys or typing; Enter confirms). Ties keep the earlier entry.

### 4.10 Edge-case rulings

- Input queue depth 2; reversal rejected; duplicate of the current heading ignored.
- Key repeat from holding a key is ignored for 1 and 2 (`event.repeat`), allowed for arrows (harmless because of the queue).
- Pause on `visibilitychange` (hidden) and on window `blur` when in PLAY. Resume requires a key press.
- No timers advance in PAUSE, INVOICE, SETTINGS, the boss intro, or hit-stop. Agent durations, item lifetimes, boss timers, creep, and the ceiling ease are all driven by the simulation clock, never by wall-clock time. The only wall-clock timer in the game is the narrator's fetch timeout.
- Items never spawn during a transition or while the Invoice is open.
- Month rollover never happens mid-boss; boss Months ignore the points threshold.
- Forecast at 100%: clamp; creep still runs (no effect); the ceiling holds at row 12 and the player survives by collecting greens.
- The accumulator is clamped to 250 ms per frame so returning from a background tab never produces a burst of ticks.
- Tagger never collects boss items (VPC Endpoint, Lifecycle Policy); the player must earn those.
- Architect converts at most 3 snapshots per activation in December.
- Resizing mid-game recomputes the cell size and letterbox, redraws the chart layer, and continues without resetting state.
- Death and Month-end in the same tick: death wins.

## 5. Screens and UI

Global rules: every screen is reachable and operable with the keyboard; Enter activates the primary action; Escape goes back or pauses; focus is visibly indicated; the first focusable element receives focus when a screen opens; focus returns to the previously focused element when an overlay closes.

### 5.1 Start

```
┌────────────────────────────────────────────────────────────────────────┐
│ (background canvas: attract-mode snake drawing a rising cost line)     │
│                                                                        │
│   A FINOPS GAME                                                        │
│   COST SNAKE                                                           │
│   Opus vs Sonnet Edition                                               │
│   Every resource has a price.                                          │
│                                                                        │
│   [← ↑ → ↓] move   [1] Sonnet Agent   [2] Opus Agent   [P] pause       │
│                                                                        │
│   ▶ Start (Enter)      How to play (H)      Settings (S)               │
│                                                                        │
│ v1.0 · seed 48213 · Built with Claude: Opus orchestrated the build,    │
│ Sonnet subagents wrote the modules, Sonnet narrates the CFO.           │
└────────────────────────────────────────────────────────────────────────┘
```

- Hero is left-aligned at 12% viewport width, vertically centered. Eyebrow 12 px uppercase; title 64 px display weight 700, tight tracking; subtitle 20 px with "Opus" in gold and "Sonnet" in blue; tagline 16 px secondary text.
- Attract mode: the background canvas draws a 20-segment snake tracing a rising, slightly jittery line across 12 month columns over 12 s, alpha 0.35, then fades and restarts. Disabled under reduced motion (a static drawn line instead).
- First visit shows a dismissible one-line hint under the buttons: "Collect green savings, avoid red spend, and keep the ceiling up."
- "How to play" opens a panel (5.8). Settings opens 5.4.

### 5.2 Game (HUD + board)

```
┌─ HUD 60px ─────────────────────────────────────────────────────────────┐
│ SAVINGS $12,340 │ MONTH APR ▮▮▮▮▯▯ $6,400 / $10,000 │ SPEND FORECAST ▮▮▮▮▮▮▯▯ 58% │
│ TOKENS 45 │ [1] Sonnet Agent 30 · next Tagger │ [2] Opus Agent 100 · next Architect │ ◔ ◔ │ ♪ ⚙ │
├─ boss bar 28px (boss months only) ─────────────────────────────────────┤
│ NAT GATEWAY BEAST — Endpoints 2/5                                       │
├─ board (letterboxed 16:10) ────────────────────────────────────────────┤
│ $100k ┆ ░░░░░░░░░░░ over-budget hatch ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │
│       ┆ - - - - - - - - - Budget Ceiling (red dashed, glow) - - - - - - │
│  $75k ┆                                                                 │
│       ┆        ◆            ■■■■■■▶        ?                            │
│  $50k ┆                               ⚡                                 │
│       ┆   ▲                                                             │
│  $25k ┆                                              ≋                  │
│    $0 ┆ JAN  FEB  MAR [APR] MAY  JUN  JUL  AUG  SEP  OCT  NOV  DEC      │
└────────────────────────────────────────────────────────────────────────┘
                     ┌ toast: "Rightsize first, then commit." ┐
```

- HUD is a top bar, 60 px at 1080p (56 px at 768p), on `--bg-2`, hairline bottom border. Left group: Savings, Month with a 6-step progress bar. Center: Spend Forecast meter, 240 px wide, with a tick marker at the current ceiling height mapped to the meter and a 3-stop color ramp (green ≤40, amber ≤75, red). Right group: Tokens, the two key chips, up to three Agent chips with countdown rings, mute and settings icons (keyboard M and S; icons are buttons with `aria-label`).
- Numbers use the mono stack with tabular numerals and count-up animations of 300 ms.
- The board frame carries decorative y-axis dollar labels on the left and month labels along the bottom; the current month label is highlighted; past months show a faint cost line drawn from the ledger (SHOULD).
- The over-budget zone above the ceiling is a 45° repeating hatch (`rgba(255,59,92,0.10)`, 8 px period) over a 35% darker background; the line itself is 2 px dashed (10/6) in `--ceiling` with a 12 px glow. When the ceiling is descending, a 1-cell red gradient "pressure" band appears beneath it.
- Toasts: bottom center, 24 px above the board's bottom edge, max 2 stacked, 2.4 s each, queue beyond that, 14 px text, glyph of the item at the left, green/red left border by kind, `aria-live="polite"`.
- Boss bar appears under the HUD in boss months with the boss name, a progress or timer, and a thin bar.

### 5.3 Pause overlay

Opens on P or Escape and on blur. Dims the board (60%). Card centered: "Paused" (28 px), the **Legend**: body length, OPTIMIZED vs WASTE share, and a stacked bar by service with percentages and glyphs; the controls strip; buttons Resume (Enter), Restart (R, confirms with a second press within 2 s), Settings (S), Quit to title (Q). No timers run.

### 5.4 Settings overlay

Reachable from Start, Pause, and the end screens. Sections:
- **Sound:** On/Off toggle (M), volume slider 0–100 (persisted).
- **Motion:** System / Reduced / Full (defaults to the `prefers-reduced-motion` media query; persisted).
- **CFO narrator (Claude):** masked key field with a Show toggle and paste support; **Test connection** button; **Model** segmented control: `Sonnet — fast and cheap` (default) / `Opus — premium roast`; **Forget key** button; status line (Not set / Connected / error text from Section 9.6). Privacy note in 13 px secondary text: "Your key stays in this tab's memory and is sent only to api.anthropic.com. It is never saved. Use a key with a small spend limit." Below: "Offline lines are used whenever Claude can't answer within 4 seconds."
- Close (Escape) returns focus to the opener.

### 5.5 Invoice (the signature)

```
                 ┌────────────────────────────┐
                 │  ACME SOFTWARE · acct 4471  │
                 │  BILLING PERIOD  APR 2026   │
                 │  ─────────────────────────  │
                 │  EC2        14 units  19,600│
                 │  RDS         6 units   6,600│
                 │  EKS         4 units   3,600│
                 │  S3          7 units   2,450│
                 │  LAMBDA      3 units     600│
                 │  PLATFORM BASELINE    18,000│
                 │  ─────────────────────────  │
                 │  WASTE (9 units)       9,400│  ← red
                 │  SAVINGS CAPTURED    −10,200│  ← green
                 │  NET                  40,650│
                 │  BUDGET               75,000│
                 │  vs MAR               +6.2% │
                 │  ─────────────────────────  │
                 │  Finance is mildly impressed│
                 │          [ PAID ]  (stamp)  │
                 │  ╲╱╲╱╲╱╲╱╲╱╲╱╲╱╲╱╲╱╲╱╲╱╲╱  │
                 └────────────────────────────┘
          ┌ CFO ┐  "Under budget in April. I'll allow a modest
          │ ◯   │   celebration, no catering."
```

- Paper: 420 px wide (380 at 768p), background `#f3efe4`, text `#1b1b1b`, mono 14 px, 1 px dotted separators, faint procedural grain and a perforation row, top edge torn with a CSS `clip-path` of uneven teeth (fixed hash, no random draws), tilted 1.5° and drop-shadowed. It feeds out of a slot at the board's bottom edge one line at a time: every 90 ms (`fx.receiptLineMs`) the paper advances by that line's height and prints it with a print tick sound; NET waits an extra 150 ms (`fx.receiptPauseMs`) and prints at 28 px. Lines print at slightly uneven darkness. The verdict prints last; the paper settles to 0.5° (ease-spring) and the stamp (PAID in green or OVER BUDGET in red, rotated −6°, with a faint ink bleed, scale from 1.4 to 1 over 240 ms, ease-spring) slams on; the cash-register sound fires. The CFO avatar (a 40 px circle with a tie glyph) and speech bubble appear to the left; the bubble shows a typing indicator until the narrator resolves (Section 9).
- Ledger math: unit costs per segment per Month: EC2 $1,400, RDS $1,100, EKS $900, S3 $350, Lambda $200. WASTE segments bill at the same unit cost and are also summed into the WASTE line. Platform baseline $18,000. Savings captured = points earned this Month × $10. Net = services + baseline − savings. Budget $75,000 flat. MoM delta = net vs last Month's net.
- Verdict tiers by `ratio = net / budget`: < 0.60 excellent, < 0.85 good, < 1.00 fair, < 1.20 bad, else disaster. Lines in Section 10.
- Enter (or the Continue button) closes it. Under reduced motion the receipt appears fully printed with a 200 ms fade and the stamp appears without scaling.

### 5.6 Game Over

Card 640 px wide. Banner: **BUDGET BREACHED** in `--danger` or **AUDIT FAILED** in `--warn`, 40 px. Reason line (13 px secondary): "Forecast 91%. The ceiling found you." / "Hit the wall at 9.4 cells per second." / "Ran into your own EC2 fleet." / "Consumed by NAT Gateway charges." Stats grid (4 tiles): Savings, Month reached, Peak Forecast, WASTE share. Donut (160 px) of the body by service with a center label of total segments and a legend with glyphs. Agent Efficiency panel (4.6). CFO bubble. If top-5: initials entry. Buttons: Play again (Enter), Download report (D, SHOULD), Settings (S), Title (Q). Seed shown in the footer in mono ("seed 48213 · press C to copy").

### 5.7 Victory

Confetti in service colors (reduced motion: a static spray). Title "ANNUAL REVIEW" with the grade stamp (S/A/B/C, 96 px, rotated −8°, stamp-in 200 ms). Twelve bars (one per Month) of net spend against a budget line. Totals: annual spend, Savings, WASTE share, best and worst Month. Agent Efficiency panel. Leaderboard with initials entry. Buttons: Download report (D), Play again (Enter), Title (Q).

### 5.8 How to play panel

Six lines, each with a glyph: move with arrows; green items are savings, collect them; red items are spend, avoid them; the ceiling follows your Spend Forecast; press 1 for a Sonnet Agent (cheap, fast), 2 for an Opus Agent (expensive, powerful); survive twelve months. A "Glossary" toggle reveals the 10 terms from Section 10.

### 5.9 Small-screen notice and crash screen

- Under 1024 px wide or 600 px tall: a centered notice "Best on a desktop screen 1366 px or wider" with a "Play anyway" link.
- Crash screen (from `window.onerror` / `unhandledrejection`): "Something broke (not your budget)." with the error message in mono and a Reload button. Never a blank page.

## 6. Visual design system

The look is a finance terminal, not a neon arcade: quiet dark surfaces, hairlines, one red line that matters, service colors that read as data. Spend boldness on the receipt and nowhere else.

### 6.1 Tokens (declared in `:root` in `src/styles/00-tokens.css`; canvas code reads them via `CS.util.cssVar`)

| Token | Value | Use |
|---|---|---|
| `--bg-0` | `#0a0a1a` | page |
| `--bg-1` | `#0f1024` | board |
| `--bg-2` | `#15172e` | HUD, cards |
| `--bg-3` | `#1c1f3a` | chips, inputs |
| `--hair` | `rgba(255,255,255,0.08)` | borders |
| `--grid` | `rgba(78,201,255,0.07)` | minor grid |
| `--grid-major` | `rgba(78,201,255,0.14)` | month columns |
| `--text-1` | `#e8ecf8` | primary |
| `--text-2` | `#9aa3c2` | secondary |
| `--text-3` | `#5d6585` | labels |
| `--ok` | `#35e07a` | savings, success |
| `--warn` | `#ffb020` | amber states |
| `--danger` / `--ceiling` | `#ff3b5c` | spend, ceiling, breach |
| `--sonnet` | `#4fa3ff` | Sonnet Agent, focus ring |
| `--opus` | `#f5c451` | Opus Agent |
| `--svc-ec2` | `#ff9f43` | glyph ▰ |
| `--svc-s3` | `#3ddc84` | glyph ● |
| `--svc-rds` | `#4f8cff` | glyph ◆ |
| `--svc-lambda` | `#b57bff` | glyph ▲ |
| `--svc-eks` | `#2dd4bf` | glyph ⬢ |
| `--paper` / `--ink` | `#f3efe4` / `#1b1b1b` | receipt |
| `--head` | `#ffc478` | snake head |
| `--paper-shade` / `--paper-edge` / `--ink-2` | `#e4dece` / `#cfc8b4` / `#5a564c` | receipt paper shading, secondary ink |
| `--fs-12 .. --fs-64` | 12 / 14 / 16 / 20 / 28 / 40 / 64 px | type scale; line heights `--lh-display` 1.2, `--lh-body` 1.45 |
| `--dur-1 .. --dur-4` | 80 / 160 / 240 / 400 ms | durations, mirrored in `CONFIG.fx.durMs` |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | things that land (stamps) |
| `--elev-1 .. --elev-3` | three box-shadows | one light from the top left, so every shadow is cast down and right |
| radii | 2 px segments, 4 px chips, 8 px cards, 12 px receipt corners | |
| spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48 | |
| glow | ceiling 12 px, head 10 px, satellites 8 px, title 16 px. Nothing else glows. | |
| z-layers | 0 chart canvas · 1 game canvas · 2 HUD · 3 toasts · 4 overlays · 5 settings · 6 crash | |

Service identity is never color alone: segments carry the glyph at 40% opacity, items carry the glyph at full opacity, legends and donuts show the glyph beside the name.

### 6.2 Typography (system stacks only)

- Display: `"Segoe UI Variable Display", "SF Pro Display", "Helvetica Neue", Inter, system-ui, sans-serif`, weight 700, letter-spacing −0.02em.
- Body/UI: `system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`.
- Numeric and receipt: `"Cascadia Mono", "SF Mono", "JetBrains Mono", Consolas, "Liberation Mono", Menlo, monospace`, `font-variant-numeric: tabular-nums`.
- Scale (px): 12 labels (uppercase, +0.08em) and captions, 14 body, 16 emphasis, 20 subtitle, 28 panel titles, 40 banners, 64 title and grade stamp. Nothing outside the scale.
- Minimum text size anywhere: 12 px. HUD text contrast ≥ 4.5:1 against `--bg-2`.

### 6.3 Drawing rules

- Depth (`CONFIG.fx.depth`): one light from the top left. Every piece keeps its top face on its grid cell; side faces (bottom and right, the face color darkened 35%) and a contact shadow `rgba(0,0,0,0.35)` offset by the height spill down and right. Heights as a fraction of the cell: body 0.14, head 0.22, item 0.10 floating 0.06 above the board. All pieces are cached sprites (offscreen canvases keyed by kind, service, state and cell size, rebuilt on resize and palette change); the frame only blits them. No `shadowBlur` on the board.
- Board background: `--bg-0` with a radial lift to `--bg-1` behind the center; minor grid at half the `--grid` alpha, major lines every 4 cells at `--grid` (cached, glide one major period during the month scroll); a 2 px inner bevel lit top left; a faint dot layer at cell centers that shifts at most 3 px opposite the head (still under reduced motion).
- Segments: adjacent segments share one continuous top face; corners are rounded (0.3 cell) only on the outside of a turn; 1 px top-left highlight; service glyph at 40%. WASTE segments: 55% color plus a 2 px diagonal stripe in `rgba(255,59,92,0.55)` every 6 px on the top face, side faces in `--danger` darkened 45%. Death desaturation cross-fades each piece to its grey sprite.
- Head: `--head` top face, a direction notch and two eye marks facing the direction of travel, a soft halo in the `glowFor()` color.
- Items: shape carries the meaning, color confirms it, each recognizable at 24 px in the default and colorblind palettes and in grayscale. Savings: a diamond chip with an `--ok` face and a dark centered glyph; the service it grows shows only as a small corner pip. Decoys: the same chip plus a dashed `--warn` outline (on a dark backing stroke) that marches on a 1.2 s cycle (`CONFIG.fx.items.decoyMarchMs`, static under reduced motion). Tail cutters (`deleteWaste`): the diamond with a scissor notch cut into its right corner and a brighter rim. Waste: a square block inset 3 px with a `--danger` face, dark diagonal stripes and a dark glyph. Movers (`mover`): the waste block with 3 fading ghost copies behind it (0.3 cell apart, alpha from 0.34). Big (`gpu_cluster`): a 2x2 cluster of small blocks, 1.5x the item height, drawn inside its one hitbox cell; during `warnMs` a 35% ghost of it under a `--warn` chevron band, with the pulsing rings. Rare (`aws_credits`): an `--opus` star with a highlight that rotates once per 2.4 s (`sweepMs`). All hover with a detached soft shadow and a 2 px bob on a 1.6 s cycle (none under reduced motion); in the last 3 s of life the hover height drops to zero and the soft shadow cross-fades to a tight contact shadow while the item blinks at 4 Hz.
- Satellites orbit at 0.9 rev/s (Sonnet) and 0.6 rev/s (Opus) with a 2 px trail of 6 ghost positions.
- Draw order per frame: over-budget hatch → pressure band → items → boss → trail charges → snake tail-to-head → satellites → particles → ceiling line → flashes.
- Device pixel ratio capped at 2; canvases sized in device pixels, styled in CSS pixels; integer cell origins to keep edges crisp.

### 6.4 Motion

| Moment | Spec | Reduced motion |
|---|---|---|
| Screen enter / exit | 400 ms translateY 16→0 + fade, ease-out-quint / 160 ms fade ease-in-quad | 160 ms fade |
| Micro (chips, toggles) | 120 ms | same |
| Toast | in 200 ms from 8 px below, out 200 ms | fade only |
| Count-up numbers | 300 ms | instant |
| Ceiling | eased per 4.3 | same (it is gameplay) |
| Month transition | board dim 200 ms → Invoice → chart scrolls one column left 600 ms ease-in-out | no scroll |
| Boss intro | banner 1.5 s with a 60 ms hit-stop | same without shake |
| Red item hit | shake 4 px / 150 ms, red vignette 120 ms | vignette only |
| GPU Cluster / boss contact | hit-stop 60 ms, shake 8 px / 300 ms | vignette only |
| Death | hit-stop 300 ms → desaturate tail-to-head at 30 ms per segment, max 600 ms → Game Over card rises 400 ms | 300 ms fade |
| Boss defeat | hit-stop 120 ms, 120 particles | 20 particles |
| Victory | confetti 3 s, grade stamp 200 ms | static spray |

Particle budgets: green collect 12, red hit 18, cleanup 30, write-off 6, Architect sweep 40, boss defeat 120, victory 300 over 3 s; pooled; never more than 400 alive; under reduced motion all counts × 0.2 and no shake.

Motion table (presentation only: never moves a collision cell, never reads `CS.rng`, never feeds the rules). Durations are `CONFIG.fx.durMs` (= `--dur-1..4`); nothing during play runs past `--dur-4`. Code comments cite this table as "SPEC 6.5" / "motion table".

| Event | Board | HUD | Sound (`CS.audio.play`) | Reduced motion |
|---|---|---|---|---|
| Item spawns | drops from 0.4 cell above, ease-out-back (≈ `--ease-spring`) over `--dur-3`, shadow grows in | none | `spawn` (pitch 1 saving or decoy, 0.75 trap, 1.5 rare; none for NAT trail dots) | `--dur-2` fade in place |
| Saving eaten | chip squashes into the head over `--dur-1`, 12 particles | the signed amount lifts from the bite and flies to Savings (`--dur-4`); the counter holds until it lands, then counts up | `saveEat` | amount fades in at the counter over `--dur-2` |
| Waste eaten | each new WASTE segment gets a `--danger` outline as it pushes out of the tail, one per tick | forecast meter (its % on phones) pulses once in `--danger` | `wasteEat` per segment | same |
| Tail cut | freed segments lift 0.3 cell, tip 25°, curve to Savings in a 60 ms stagger; each freed cell keeps a `--ok` outline for `--dur-4` | each landing prints one line on a paper tape under Savings ("WASTE deleted · EC2"), tape hides 1.6 s after the last line | `tailCut`, then `lift()` (2 bars) | `--dur-2` fade at the counter; no tape feed slide |
| Near miss (turned away from a cell that would have killed the head) | thin `--head` streak (dark-edged) through the avoided cell; a wall becomes a bar along that edge | none | `nearMiss`; tension 0.6 for 1.5 s | same |
| Danger ahead (blocked cell within 3 moves on the heading) | that cell gets a `--danger` outline pulsing at ~2.5 Hz (a wall: an edge bar) | none | `danger` every 520 ms while it lasts; `setTension(1 / 0.7 / 0.4)` for 1 / 2 / 3 moves | steady outline |
| Reservation lock | padlock drops onto the head (`--dur-3`); the lane ahead is lit `--warn` for the committed cells (at most `riRunwayCells`) | "Committed n.ns" chip | `latch` | padlock fades in |
| Decoy eaten | chip flips edge-on to a red back over `--dur-3` | toast "Not a saving: …" with the item's tip | `decoyWrong` | same |
| Month clears | board holds `fx.monthHoldMs` (200 ms) as a hit-stop; hovering pieces settle (also during any hit-stop or pause) | invoice opens after the hold | `monthCadence` | same |
| Death | head crumples 30% into the obstacle over `fx.hitStopDeath`; existing hit-stop, shake and desaturation; the fatal cell keeps a `--danger` outline | cause (`death.detail`) in the banner pill for the whole death sequence | `cutMusic()` + `deathHit` | same, no shake |

### 6.5 Anti-slop rules

No gradient text. No glow outside the four allowed places. No more than the three accent hues (Sonnet blue, Opus gold, danger red) plus the service palette. No decorative numbering. No emoji in the UI (glyphs are drawn text in the mono face). Consistent radii per element class. Buttons say what they do: "Start," "Resume," "Play again," "Download report," "Test connection," "Forget key." The same action keeps the same name on every screen.

## 7. Audio

Web Audio only, synthesized at runtime, no files. API: `CS.audio.init()` (called on the first keydown or pointerdown; creates the context, a master `GainNode`, and a `DynamicsCompressorNode` before the destination), `CS.audio.play(name, { pitch = 1, gain = 1 })`, `setMuted(bool)`, `isMuted()`, `setVolume(0..1)`, `suspend()`/`resume()` on visibility change. Same-name sounds are rate-limited to one per 60 ms; max 12 simultaneous voices; UI sounds at 0.4 of gameplay gain. Mute and volume persist.

| Name | Priority | Recipe |
|---|---|---|
| `collect` | MUST | triangle, 660→990 Hz over 60 ms, A 5 / D 90 ms, gain 0.35; pitch × (1 + points/1000) |
| `spike` | MUST | sawtooth 110 Hz + square 55 Hz, lowpass 600 Hz, A 5 / D 180 ms, gain 0.4 |
| `bigSpike` | MUST | `spike` plus a 120 ms white-noise burst through a 300 Hz lowpass, gain 0.5 |
| `cleanup` | MUST | three descending sine blips 880/660/440 Hz, 50 ms each, 40 ms apart, then a 80 ms noise "swoosh" |
| `riLock` / `riUnlock` | MUST | square 220 Hz 40 ms click / sine 440 Hz 60 ms |
| `sonnetLaunch` | MUST | sine 1200→1800 Hz over 80 ms, gain 0.3 |
| `opusDeploy` | MUST | four sine ticks 880 Hz, 20 ms each at 0/250/500/750 ms (the "thinking") |
| `opusActivate` | MUST | arpeggio C5-E5-G5-C6 (523/659/784/1047 Hz), triangle, 70 ms each, slight reverb via a 120 ms feedback delay at 0.25 |
| `agentExpire` | SHOULD | sine 880→440 Hz over 120 ms, gain 0.2 |
| `denied` | MUST | square 160 Hz 80 ms, gain 0.25 |
| `ceilingWarn` | MUST | sine 90 Hz with a 10 Hz tremolo, 120 ms, gain 0.15; plays at most once per 1.2 s above 75% Forecast, once per 0.6 s above 90% |
| `breach` | MUST | sawtooth 220→55 Hz over 500 ms through a lowpass sweeping 2000→200 Hz, gain 0.5 |
| `audit` | MUST | two square hits 110 Hz, 90 ms each, 120 ms apart, gain 0.5 |
| `monthEnd` | MUST | sine 523 then 784 Hz, 90 ms each |
| `printTick` | MUST | 8 ms noise burst through a 3000 Hz bandpass, gain 0.12 |
| `cashRegister` | MUST | drawer: 60 ms noise burst lowpass 800 Hz; bell: sine 2093 Hz + 2637 Hz, A 2 / D 500 ms, gain 0.4, 70 ms after the drawer |
| `bossSpawn` | MUST | sawtooth 55 Hz, lowpass 250 Hz, 800 ms swell, gain 0.4 |
| `bossHit` | SHOULD | square 330 Hz 50 ms + `collect` at pitch 0.8 |
| `bossDefeat` | MUST | `opusActivate` at pitch 1.5 plus a 300 ms noise sweep |
| `victory` | MUST | 1.8 s fanfare: triangle chords C-E-G then D-F#-A then G-B-D-G, 400 ms each, master gain 0.5 |
| `uiClick` / `uiToggle` | SHOULD | sine 1000 Hz 20 ms / 1200 Hz 30 ms, gain 0.15 |
| ambient layer | COULD | a quiet two-oscillator pad whose lowpass cutoff rises with Forecast; off switch in Settings |

Commercial pass (brief section 7): every event sound and the music sit in A natural minor (home note A). Event sounds, each under 250 ms except `monthCadence`: `spawn` (soft tick, `{pitch}` snapped to the scale), `saveEat` (E5→A5, ducks the music bass 100 ms first), `wasteEat` (A2→E2 thud), `tailCut` (the `freed` C5-E5-G5 figure, then a paper click), `nearMiss` (breath whoosh), `danger` (F2→E2 pulse, one shot), `latch` (two clicks), `decoyWrong` (B4→F4), `monthCadence` (F-G-Am, about 1.1 s), `deathHit` (one low hit). Music layers: base (always), tension (`setTension(0..1)`, or the Forecast above `warnAt`), lift (`lift()`, 2 bars). `duck(ms)` dips the bass; `cutMusic()` silences all music in 40 ms. Master chain: master gain → glue compressor → limiter (threshold -6 dB, knee 0, ratio 20, attack 1 ms) → destination.

No sound plays before the first user gesture. Audio does not depend on reduced motion.

## 8. Accessibility and input

- Key map: Arrows and WASD move; 1 Sonnet Agent; 2 Opus Agent; P or Escape pause; M mute; H how to play; S settings (not during PLAY); Enter confirm or continue; R restart (end screens and pause); Q to title; D download report; C copy seed. Game keys call `preventDefault` so the page never scrolls.
- Focus ring: 2 px `--sonnet` outline with 2 px offset on every focusable element; never removed.
- Tab order follows visual order; overlays trap focus; Escape closes the topmost overlay; focus returns to the opener.
- All icon buttons have `aria-label`; the toast container is `aria-live="polite"`; the HUD values are plain DOM text so screen readers can read them on demand.
- `prefers-reduced-motion: reduce` sets the Motion default to Reduced (Section 6.4); `prefers-contrast: more` doubles hairline opacity and removes glows.
- No information is conveyed by color alone: glyphs for services, hatch for the over-budget zone, text for all states.
- Pause on blur; no autoplaying audio; nothing flashes faster than 3 Hz.
- Gamepad and touch are out of scope.

## 9. The Claude CFO narrator

### 9.1 Behavior

- Triggers: Invoice (month-end), Game Over, Victory. Never per item. One request in flight at a time; a new trigger while one is pending cancels the old one. Identical event types within 10 s reuse the last line.
- Flow: the speech bubble shows a typing indicator immediately. If the API returns a valid sentence within 4 s, show it with a 120 ms fade. Otherwise show a canned line from the pool for that context. The game never waits for the network: Enter always works.
- With no key set, the canned line appears after a 400 ms fake typing delay (so the UX is identical).
- Default model `claude-sonnet-5-5` ("fast and cheap"); toggle to `claude-opus-5-5` ("premium roast"). The model name is shown in small text under the bubble ("Sonnet 5.5" / "Opus 5.5" / "offline").

### 9.2 Request (use exactly this; do not use an SDK)

```js
// src/js/16-narrator.js — the only network code in the game
const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const MODELS = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };
let apiKey = null;            // closure only; never persisted, never logged
let model = 'sonnet';

async function callClaude(system, userText, signal) {
  const id = MODELS[model];
  const isOpus = model === 'opus';
  const body = {
    model: id,
    max_tokens: isOpus ? 400 : 160,       // thinking tokens count toward max_tokens; never go tiny
    system,
    messages: [{ role: 'user', content: userText }],
    output_config: { effort: 'low' },
  };
  if (!isOpus) body.thinking = { type: 'between_tools' };   // Sonnet 5.5: thinking off (no tools => no thinking)
  // Opus 5.5 cannot disable thinking; effort low + larger max_tokens keeps it fast.
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',   // required for browser CORS; without it the API returns 401
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) { const err = new Error('http ' + res.status); err.status = res.status; throw err; }
  const data = await res.json();
  if (data.stop_reason !== 'end_turn') throw new Error('stop:' + data.stop_reason);   // includes "refusal"
  const block = (data.content || []).find(b => b.type === 'text' && b.text && b.text.trim());
  if (!block) throw new Error('empty');
  return block.text;
}

function tidy(text) {
  let s = text.replace(/\s+/g, ' ').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  if (m) s = m[0];
  return s.length > 140 ? s.slice(0, 137).trimEnd() + '…' : s;
}

CS.narrator = {
  setKey(k) { apiKey = (k || '').trim() || null; },
  hasKey() { return !!apiKey; },
  forgetKey() { apiKey = null; },
  setModel(m) { model = m === 'opus' ? 'opus' : 'sonnet'; },
  getModel() { return model; },
  async test() {                       // returns { ok, message }; never throws
    if (!apiKey) return { ok: false, message: 'No key set' };
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
    try { await callClaude('Reply with the single word OK.', 'ping', ctrl.signal); return { ok: true, message: 'Connected' }; }
    catch (e) { return { ok: false, message: CS.narrator.describeError(e) }; }
    finally { clearTimeout(t); }
  },
  async narrate(context) {             // always resolves with a string within ~4.5 s
    const fallback = () => CS.content.cfoLine(context);
    if (!apiKey) { await CS.util.sleep(400); return fallback(); }
    if (CS.narrator._inflight) CS.narrator._inflight.abort();
    const ctrl = new AbortController(); CS.narrator._inflight = ctrl;
    const t = setTimeout(() => ctrl.abort(), 4000);
    try { return tidy(await callClaude(CFO_SYSTEM, JSON.stringify(context), ctrl.signal)); }
    catch (e) { CS.narrator.lastError = CS.narrator.describeError(e); return fallback(); }
    finally { clearTimeout(t); if (CS.narrator._inflight === ctrl) CS.narrator._inflight = null; }
  },
  describeError(e) { /* table in 9.6 */ },
};
```

### 9.3 Persona system prompt (`CFO_SYSTEM`, verbatim)

> You are the CFO of a mid-size software company reacting to the cloud bill inside a FinOps video game called Cost Snake. You receive the run's numbers as JSON. Reply with exactly one sentence of at most 140 characters: dry, witty, never cruel, and it must reference at least one specific number or event from the data (a dollar amount, a percentage, a month, a boss, a lesson learned). No emojis, no hashtags, no quotation marks, no preamble, no second sentence. Vary your openings; never start with "Well", "Ah", or "Congratulations". If the player did well, be grudgingly impressed. If they breached the budget, be theatrically weary. If they learned a saving technique, you may nod to it by name.

### 9.4 Context payload (the user message)

```json
{ "event": "month_end | game_over | victory",
  "month": "APR", "monthIndex": 4,
  "savingsUSD": 12340, "forecastPct": 58, "peakForecastPct": 71,
  "wastePct": 23, "bodyLength": 19,
  "reason": null | "BUDGET BREACHED" | "AUDIT FAILED",
  "invoice": { "netUSD": 40650, "budgetUSD": 75000, "ratio": 0.54, "momPct": 6.2 } | null,
  "agents": { "sonnet": { "launches": 3, "tokens": 90, "savingsPts": 370 },
              "opus":   { "launches": 1, "tokens": 100, "savingsPts": 960 } },
  "boss": null | { "name": "NAT Gateway Beast", "defeated": true, "seconds": 41 },
  "grade": null | "A" }
```

### 9.5 Settings UX

Masked input (`type="password"` with a Show toggle), paste works, Test connection sends the ping and writes the status line, the Model control switches `setModel`, Forget key clears the closure and the field. The key is never written to `localStorage`, the URL, or the console. If the test fails with 400 or 404, the status says "This key can't use that model — try the other one or edit CONFIG.narrator.models."

### 9.6 Failure table

| Condition | Settings status text | In-game behavior |
|---|---|---|
| 401 | Invalid API key | canned line |
| 403 | Key not permitted for this model | canned line |
| 400 / 404 | Request rejected — try the other model | canned line |
| 429 | Rate limited — offline lines for now | canned line |
| 500 / 529 | Claude is busy — offline lines | canned line |
| `TypeError` (network, CORS, offline) | Network blocked — check connection or extensions | canned line |
| `AbortError` | Timed out after 4 s | canned line |
| `stop:refusal` or any non-`end_turn` | (silent) | canned line |
| empty text | (silent) | canned line |

### 9.7 Offline CFO pool

Placeholders `{forecast}`, `{month}`, `{savings}`, `{waste}`, `{grade}` are filled by `CS.content`. Selection avoids the last 5 lines shown.

BUDGET BREACHED: "The ceiling didn't move. You did." · "Forecast at {forecast}%. Finance has stopped calling it a forecast." · "We budgeted for growth. We did not budget for this." · "I've seen bills like this. Usually right before a reorg." · "The cloud's elasticity goes both ways, apparently." · "{month}, and the budget line found you first."

AUDIT FAILED: "Nothing gets past the auditors. Especially not your own tail." · "Tagged or untagged, it doesn't matter when you're in the wall." · "The audit took one look and closed the laptop." · "You saved {savings}. The wall saved itself." · "A clean exit, if by clean you mean sudden." · "Infra down, spend up, quarter over."

Month-end good: "Finance is mildly impressed. Don't let it go to your forecast." · "Under budget in {month}. I'll allow a modest celebration, no catering." · "Waste at {waste}%. Somebody has been reading the dashboards." · "The first invoice I've enjoyed opening since 2019."

Month-end bad: "{waste}% waste. We are paying rent on servers nobody lives in." · "This invoice has more line items than our product has features." · "I don't need the breakdown. I can hear the bill from here." · "If untagged resources were revenue, we'd be public by now."

Boss defeated: "The NAT Gateway Beast is down. Per-GB processing fees everywhere are in mourning." · "Hydra contained. Lifecycle policies: the sequel nobody asked for and everyone needed." · "You defeated a billing anomaly. Put it on your résumé, not on the invoice."

Victory: "Twelve months, {savings} saved. Take the rest of the fiscal year off, metaphorically." · "Grade {grade}. I'm telling the board it was my idea." · "A whole year under the ceiling. I'd frame this invoice if framing weren't an expense." · "You optimized the cloud. Now do the office snacks."

### 9.8 COULD: Claude Advisor

On the Invoice, a second line under the CFO bubble: one actionable tip for next month, same call with the system prompt "You are a FinOps advisor. Given this month's ledger JSON, give one specific, actionable recommendation in one sentence under 120 characters. No preamble." Shares the in-flight guard; only fires if the CFO call succeeded.

## 10. Content pack

**Tips** (rotate per item; max 72 characters):
- Savings Plan: "Compute Savings Plans cut up to 66% vs on-demand, any instance family." · "Commit to your steady baseline in $/hour; leave the spikes on-demand." · "Compute Savings Plans follow usage across regions and families. RIs don't."
- Rightsizing Rec: "A 10% CPU average is a resize request, not a success story." · "Check memory, not just CPU, before you shrink the instance." · "Rightsize first, then commit. Never reserve an oversized box."
- Zombie Cleanup: "Unattached EBS volumes bill every hour of every month. Delete them." · "Idle load balancers, old Elastic IPs, orphan snapshots: all still billing." · "A zombie resource is spend with no owner. Ownerless means deletable."
- Tag Fix: "Untagged spend can't be allocated, so it can't be defended either." · "Tag by team, env, and service, and enforce it with policy, not a wiki." · "Cost allocation tags must be activated in Billing before they appear."
- Reserved Instance: "RIs lock a family and region for 1 to 3 years. Choose well." · "Convertible RIs trade discount for flexibility. Standard RIs don't bend." · "Buy RIs for the floor of your usage, never for the peak."
- Untagged Resource: "Every untagged resource is a cost nobody admits to in the review." · "Tag coverage below 80% means your showback report is fiction." · "Untagged today, unexplained next quarter."
- Forgotten Dev Env: "Dev environments don't sleep unless you schedule them to." · "Auto-stop non-prod nights and weekends: about 70% of the hours are idle." · "Every dev stack needs an expiry date, not just an owner."
- Data Transfer Spike: "Cross-AZ traffic bills both ways. Keep chatty services in one AZ." · "Egress to the internet is the most expensive byte you own." · "Put a CDN in front of anything that repeats."
- Accidental GPU Cluster: "One 8-GPU instance can cost more per day than an engineer." · "GPU jobs need a budget alert and a hard stop, in that order." · "Spot or scheduled, never idle: GPUs are spend with a heartbeat."
- VPC Endpoint: "NAT Gateways charge per GB processed. Gateway endpoints to S3 are free." · "Route S3 and DynamoDB through gateway endpoints, not the NAT."
- Lifecycle Policy: "Snapshots are incremental, but a thousand of them is still a bill." · "Data Lifecycle Manager can expire snapshots while you sleep."
- Snapshot: "Nobody deletes snapshots. Automation has to."

**Verdicts** by tier: excellent "Finance is mildly impressed." / "Approved without a meeting."; good "Acceptable. Nobody will mention it, which is the goal." / "Within budget. The CFO nodded once."; fair "Reviewed. A follow-up meeting has been scheduled." / "Within budget, barely. The forecast is watching."; bad "Over budget. Please explain line 4." / "Flagged by Finance. Reply-all incoming."; disaster "Escalated. The board has questions." / "Finance printed this one out. On purpose."

**Boss lore:** NAT Gateway Beast — "Every byte your private subnets send to the internet passes through the NAT Gateway, and it charges per gigabyte processed on top of the hourly fee. It grows quietly until one service starts talking to S3 through it. Teams defeat it with VPC endpoints, so the traffic never touches the NAT." Snapshot Hydra — "EBS snapshots are incremental, so each one looks cheap. Nobody deletes them, automation creates more, and by December the account holds thousands. Lifecycle policies cut the heads off: expire what nobody restores."

**Glossary:** FinOps — the practice of making cloud spend a shared, measured responsibility. Spend Forecast — projected spend for the period versus budget. Budget Ceiling — the amount Finance agreed to; above it, you explain yourself. Savings Plan — a $/hour commitment that discounts compute flexibly. Reserved Instance — a 1–3 year commitment to a specific instance family and region. Rightsizing — matching an instance to what the workload uses. Zombie resource — something still billing that nobody uses. Cost allocation tag — metadata that lets spend be attributed to an owner. NAT Gateway — managed outbound internet access that bills per GB processed. Lifecycle policy — a rule that expires or tiers data automatically.

**Share card copy** (1200×630 PNG): title "COST SNAKE — Annual FinOps Report", grade stamp, Annual spend, Savings, WASTE share, Best month, Worst month, two efficiency bars labeled "Sonnet Agents" and "Opus Agents" with pts per Token, the seed, and the footer "Built with Claude · Opus orchestrated · Sonnet subagents · Sonnet narrates."

**Credits line** (Start footer, README, share card): "Built with Claude: Opus orchestrated the build, Sonnet subagents wrote the modules, Sonnet narrates the CFO."

## 11. Architecture

### 11.1 Runtime

```
 keyboard ──► CS.input (2-deep queue, reversal rejection, action keys)
                  │
 rAF ──► CS.main.frame(now)
           ├─ if PLAY and not hitStop:
           │     CS.rules.step(state, dt)        continuous: creep, ceiling ease, agent/boss/item timers
           │     while (acc >= tickMs) CS.rules.tick(state)   grid step, collisions, spawns, month rollover
           │     alpha = acc / tickMs
           ├─ CS.effects.update(dt)
           ├─ CS.renderBoard.drawFrame(state, alpha)   chart canvas (static per month) + game canvas
           └─ CS.hud.update(state)                     DOM
                  ▲
   STATE ──emit──► CS.bus ──► audio.play · effects.burst/shake/hitStop · toast.show · hud.pulse · narrator.narrate · persist
                  │
   screens (DOM overlays) ◄── state machine in CS.main (BOOT → START → PLAY ⇄ PAUSE → INVOICE → PLAY … → GAMEOVER | VICTORY; SETTINGS overlays any)
```

### 11.2 Build pipeline and file ownership

```
src/00-shell.html + src/styles/*.css + src/js/*.js  ──node build.js──►  dist/cost-snake.html
```

Files load in name order; numeric prefixes are the dependency order. Each JS file is an IIFE that attaches one object to `window.CS`. No ES modules (they do not load from `file://` reliably).

### 11.3 Module contracts — see `CONTRACTS.md` (authoritative).

### 11.6 Game loop (18-main.js)

```js
let last = performance.now();
function frame(now) {
  const dt = Math.min(now - last, 250); last = now;
  const s = CS.state.current;
  if (s.screen === 'PLAY' && !CS.effects.isHitStopped()) {
    s.time.simMs += dt; s.time.acc += dt;
    CS.rules.step(s, dt);
    const tickMs = CS.CONFIG.months[s.month.index].tickMs;
    let n = 0;
    while (s.time.acc >= tickMs && n++ < 4 && s.screen === 'PLAY') { CS.rules.tick(s); s.time.acc -= tickMs; }
  }
  CS.effects.update(dt);
  CS.renderBoard.drawFrame(s, Math.min(1, s.time.acc / CS.CONFIG.months[s.month.index].tickMs));
  CS.hud.update(s);
  requestAnimationFrame(frame);
}
```

Segment tweening: each segment draws at `lerp(prev, current, easeOutQuad(alpha))`; `prev` is copied at the start of each tick.

### 11.7 Rendering

Two canvases inside a frame element that is sized by `resize()`: the chart canvas is redrawn only on month change and resize; the game canvas every frame. HUD and all screens are DOM. Letterbox math: `cell = floor(min(W / 32, H / 20))`, board `32×cell` by `20×cell`, centered; the frame adds 44 px on the left for dollar labels and 28 px below for month labels at 1080p (36/22 at 768p). The board background (radial lift and grid) is cached on an offscreen canvas and rebuilt only on resize or palette change. Board pieces are cached sprites; the board uses no `shadowBlur`.

### 11.9 RNG, persistence, robustness, debug

- RNG: mulberry32 seeded from `?seed=` or a fresh seed; every random decision in the simulation goes through `CS.rng` so a seed reproduces a run. Visual-only randomness (particles) may use `Math.random`.
- Persistence keys: `cs.v1.leaderboard`, `cs.v1.sound`, `cs.v1.volume`, `cs.v1.motion`, `cs.v1.seenHint`. Nothing else. Every access in `try/catch` (private mode and `file://` quirks).
- Robustness: `window.onerror` and `unhandledrejection` → crash screen; `AudioContext` creation in `try/catch` (game runs silent if it fails); canvas sizes of 0 are skipped; `visibilitychange` pauses and suspends audio.
- `?debug=1`: overlay with fps, tick ms, forecast, ceiling row, item count, seed; hotkeys `]`/`[` next/previous Month (runs the Invoice), `B` start this Month's boss, `T` +100 Tokens, `F`/`Shift+F` Forecast ±10, `G` spawn a GPU Cluster, `K` kill (test the death flow).
- `?demo=1`: seed 20260301 plus a spawn script: greens only until 12 s, Untagged at 12 s, Data Transfer Spike at 25 s, GPU Cluster warning at 40 s, Zombie Cleanup at 50 s; everything else normal. Combine with `?debug=1` to jump to June live.

### 11.10 Budgets

60 fps at 1080p on a 2019 laptop; no allocations in `tick()` beyond item/segment creation; particle pool; `dist/cost-snake.html` under 300 KB; zero console errors and warnings; first paint under 300 ms from `file://`.

## 12. Priorities and cut order

| Priority | Features |
|---|---|
| **MUST** | build pipeline; grid, snake with tagged segments and tweening; Spend Forecast with creep and the eased Budget Ceiling with the fairness rule; all 12 items; spawn rules; Tokens; both Agents with all five abilities, cycling, HUD chips, satellites; Agent Efficiency; 12 Months with the speed table; both bosses; Invoice receipt with print animation, stamp, and ledger math; Start, Game HUD, Pause with Legend, Settings, Game Over, Victory, How to play, small-screen, crash screens; toasts with tips; particles, shake, hit-stop; the MUST sounds; leaderboard with initials; CFO narrator with the live call and the offline pool; keyboard accessibility, focus, reduced motion; debug and demo modes; README |
| **SHOULD** | share card PNG; attract mode; ledger cost line on the chart; SHOULD sounds; Scout beacon line; model label under the bubble; copy seed; `prefers-contrast` handling; first-visit hint |
| **COULD** | Claude Advisor; ambient audio layer; combo pitch rise; replay link with seed; high-contrast theme toggle |

Cut order when time runs short: all COULD → share card → ledger line → attract mode → SHOULD sounds → Scout beacon. Never cut: the receipt animation, the ceiling fairness rule, the offline narrator pool, keyboard access, the crash screen.

## 13. Acceptance checklist (run every item before you say "done")

1. `node build.js` succeeds; `dist/cost-snake.html` is under 300 KB; opening it from `file://` shows the Start screen in under a second with no console errors or warnings.
2. With no key set and the network disconnected, a full game is playable to Victory via `?debug=1` month jumps; the DevTools Network tab shows zero requests.
3. Start → Enter → PLAY; arrows and WASD move; a 180° reversal is ignored; two quick inputs both apply in order.
4. Collecting each green item adds a segment with the right color and glyph; each red item adds striped WASTE segments; Zombie Cleanup shortens the snake.
5. The Forecast rises with creep and reds, falls with greens; the ceiling eases and never enters the head's row; moving into it shows BUDGET BREACHED; walls and self show AUDIT FAILED.
6. Items above the ceiling are written off; nothing spawns within 2 rows of it.
7. Keys 1 and 2: denied with a shake and toast when unaffordable; Sonnet instant, Opus deploys over 1 s; abilities cycle in the specified order; max 3 active; countdown rings match durations; durations freeze in Pause.
8. Each ability behaves as specified (Tagger radius and cadence; Scout rings and beacon; Architect conversion map and green spawns; Optimizer ×2 and −10; Auto-Remediation bounce credit).
9. 1000 points ends a non-boss Month; the Invoice prints with correct ledger math (sum the lines by hand once), the stamp, and the cash-register sound; Enter continues; speed increases.
10. June: the Beast spawns, roams, drops charges, eats greens, kills on contact; five VPC Endpoints defeat it and end the Month. December: snapshots split, cap at 24, Lifecycle Policies clear radius 4, 30 s survival leads to the final Invoice and Victory.
11. Game Over and Victory show stats, the donut, Agent Efficiency with an honest comparison sentence, the CFO line, leaderboard entry when qualifying, and Play again starts a fresh seed.
12. Settings: key entry masked, Test connection reports correctly for a bad key, model toggle switches the request body, Forget key clears it; reload the page and confirm the key is gone and `localStorage` holds only the `cs.v1.*` keys listed.
13. With a valid key: a one-sentence CFO line arrives on the Invoice within 4 s; with the network throttled to offline, the canned line appears at 4 s and Enter still works immediately.
14. Pause on P, Escape, tab switch, and window blur; no timers advance while paused; resume works.
15. Tab through every screen: focus ring visible, order sensible, Escape closes overlays, focus returns to the opener; all icon buttons have labels.
16. Toggle the OS reduced-motion setting (or the Motion setting): no shake, receipt appears instantly, particles reduced, game still playable.
17. Resize the window during PLAY: the board re-letterboxes, nothing resets, no blur at DPR 2.
18. Mute with M; volume persists across reloads; no sound before the first key press.
19. `?seed=123` twice produces the same item sequence; `?demo=1` matches the spawn script.
20. Trigger a deliberate error in the console (`CS.bus.emit('boom')` with a throwing subscriber or `K` in debug): the crash screen appears, Reload works.

## 14. Delivery format

Deliver the repository with `dist/cost-snake.html` built, plus `README.md` containing: the one-line pitch; how to play (controls, the ceiling, Agents); how to run (double-click the file; `node build.js` to rebuild); how to enable the CFO narrator (key, model toggle, the privacy note, the CORS header explanation); how the build was orchestrated (Opus phases, the five Sonnet subagents and their files, the reviewer pass); URL flags (`seed`, `debug`, `demo`); the credits line; a "Why Opus and Sonnet" paragraph; and a "Skipped or known issues" section.

---

# PART 2 — GUARDRAILS (apply to the orchestrator and every subagent)

1. No placeholders, no TODO or FIXME, no "implement later." Every declared function works.
2. No external resources: no CDN, no web fonts, no images, no fetch except the narrator call when a key is set.
3. The API key lives only in a closure variable. Never persist, log, or put it in a URL.
4. Contracts win. Fix code to match the contract; never change another module's interface.
5. One owner per file. Never edit a file you do not own.
6. Never write the literal `</script>` in JavaScript; write `<\/script>`.
7. Every color comes from a CSS token; no hex literals in JS except via `CS.util.cssVar`.
8. Nothing in the simulation advances on wall-clock time; all timers use the simulation clock and freeze in PAUSE, INVOICE, SETTINGS, boss intros, and hit-stop.
9. If a COULD feature is not started when Phase 3 begins, skip it and list it.
10. Build and open the file after every integration step.
11. The game never shows a blank page; every uncaught error routes to the crash screen.
12. Do not invent features. If it is not in this document and not needed to make a specified feature work, do not build it.
13. Keep the deliverable under 300 KB with zero console errors and warnings.

---

# APPENDIX — Canonical names and values

Names: Spend Forecast · Budget Ceiling · Savings · Tokens · Sonnet Agent · Opus Agent · Month · Invoice · AUDIT FAILED · BUDGET BREACHED · OPTIMIZED segment · WASTE segment · Tagger · Scout · Architect · Optimizer · Auto-Remediation · NAT Gateway Beast · Snapshot Hydra · VPC Endpoint · Lifecycle Policy · Snapshot · data charge · written off · Agent Efficiency · Annual Review · Annual FinOps Report.

Values: grid 32×20 · max ceiling drop 12 rows · ceiling ease 2.5 rows/s · starting Forecast 20% · starting Tokens 0 · 1 point = $10 · 1000 points per non-boss Month · tick ms Jan→Dec 150/142/134/126/119/112/106/100/95/90/85/82 · creep %/s 0.25/0.30/0.35/0.40/0.45/0.45/0.50/0.55/0.60/0.65/0.70/0.70 · max items 4/4/5/5/5/5/5/6/6/6/6/6 · Sonnet 30 Tokens, 0 s deploy, 6 s · Opus 100 Tokens, 1 s deploy, 10 s · max 3 Agents · Tagger radius 3 every 0.5 s · Optimizer −10 Forecast and ×2 for 10 s · Auto-Remediation credit 20 pts per Forecast point avoided · Beast 3×3, moves every 3 ticks, trail every 4 ticks, 5 endpoints, reward 300 pts + 50 Tokens − 10 Forecast · Hydra 3 start, 6 s split ×2, cap 24, survive 30 s, policy every 5 s radius 4, reward 500 pts + 50 Tokens · unit costs EC2 1400 / RDS 1100 / EKS 900 / S3 350 / Lambda 200 · baseline $18,000 · budget $75,000 · verdict tiers 0.60 / 0.85 / 1.00 / 1.20 · grades S <10% waste and peak Forecast <85, A <20%, B <35%, C otherwise · narrator timeout 4 s · models claude-sonnet-5-5 (default) and claude-opus-5-5 · file size < 300 KB.
