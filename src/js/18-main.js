/* 18-main.js — boot, the screen state machine, the frame loop, bus wiring, settings, debug hooks. */
(function () {
  'use strict';
  const C = CS.CONFIG;
  const $ = id => document.getElementById(id);
  const OVERLAY = { START: 'start', PAUSE: 'pause', INVOICE: 'invoice', GAMEOVER: 'gameover', VICTORY: 'victory' };
  const color = token => CS.util.cssVar(token);

  let last = 0;
  let screenToken = 0;          // bumps on every screen change; async narrator replies check it
  let lastRunStats = null;
  let restartArmedAt = -1e9;
  let lastCeilingWarn = 0;
  let audioReady = false;
  let fixedSeed = null;         // ?seed= or ?demo=1 keep the seed across "Play again"
  let bootSeed = null;          // the seed shown on Start is the first run's seed
  let runMode = 'full';         // 'full' | 'quick' (kept for "Play again")
  // adaptive difficulty carried across runs in this session; touch starts one step gentler (swipes land later than keys)
  let assist = window.matchMedia && matchMedia('(pointer: coarse)').matches ? 1 : 0;
  let earlyDeaths = 0;
  let check = null;             // before/after knowledge check: { phase, i, pre: [bool], post: [bool] }
  let preScore = null;

  /* ------------------------------- helpers ------------------------------- */
  const S = () => CS.state.current;
  const tickMs = s => CS.rules.tickMsOf(s);

  function overlayOpen() {
    return CS.screens.isOpen('settings') || CS.screens.isOpen('howto') || CS.screens.isOpen('check') || CS.screens.isOpen('calc');
  }

  /* ---- learning memory across visits: Leitner boxes per question (spaced review) + lessons ever met ---- */
  // ponytail: the clock is runs, not days, so a booth visitor can master lessons in one sitting. Intervals 0/1/2/4 runs.
  const GAP = [0, 1, 2, 4];
  const memo = () => CS.persist.get('review', {}) || {};
  const runNo = () => CS.persist.get('runs', 0) || 0;
  const seenEver = () => CS.persist.get('seen', {}) || {};
  function remember(q, right) {
    const r = memo(), i = CS.content.quiz.indexOf(q), e = r[i] || { b: 0, d: 0 };
    if (!right) { e.b = 0; e.d = runNo(); }                                   // wrong: due again right away
    else if (e.d <= runNo()) { e.b = Math.min(3, e.b + 1); e.d = runNo() + GAP[e.b]; }   // right when due: climb a box
    r[i] = e;
    CS.persist.set('review', r);
  }
  function dueReviews(track) {
    const r = memo(), n = runNo();
    return CS.content.quiz.filter((q, i) => r[i] && r[i].d <= n && r[i].b < 3 && CS.content.inTrack(q.lesson, track));
  }
  // 0 not met · 1 seen · 2 answered right once · 3 mastered (right again on a later run)
  function mastery(id) {
    const r = memo();
    let b = -1;
    CS.content.quiz.forEach((q, i) => { if (q.lesson === id && r[i]) b = Math.max(b, r[i].b); });
    return b >= 2 ? 3 : b >= 1 ? 2 : (seenEver()[id] || (S().learned || {})[id]) ? 1 : 0;
  }
  function certificate() {
    const track = S().settings.track;
    const all = CS.content.lessonIds.filter(id => CS.content.inTrack(id, track));
    if (!all.every(id => mastery(id) === 3)) return;
    const canvas = CS.shareCard.certificate({
      n: all.length, trackName: track === 'ai' ? 'AI cost' : track === 'cloud' ? 'cloud (AWS)' : 'cloud and AI',
      levers: all.map(id => CS.content.lesson(id)).filter(l => l && l.good).map(l => l.title), date: new Date().toDateString(),
    });
    const name = 'cost-snake-finops-ready.png';
    if (navigator.share && navigator.canShare && canvas.toBlob) {
      canvas.toBlob(b => {
        const f = b && new File([b], name, { type: 'image/png' });
        if (f && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: 'FinOps Ready' }).catch(() => {});
        else CS.shareCard.download(canvas, name);
      }, 'image/png');
    } else CS.shareCard.download(canvas, name);
  }
  function missionFor(s, m) {
    const def = CS.rules.monthDef(s, m);
    return def && def.boss ? null : CS.content.mission(m, s.seed, s.settings.track);
  }
  function announceMission(s) {
    if (s.mission) CS.toast.show('Mission: ' + s.mission.title + ' (' + s.mission.need + ' items)', { kind: 'info', glyph: '◎' });
  }

  function wasteShare(s) {
    const segs = s.snake.segments;
    return segs.length ? segs.filter(x => x.waste).length / segs.length : 0;
  }

  function serviceBreakdown(s) {
    const segs = s.snake.segments, n = segs.length || 1;
    return C.serviceOrder.map(id => {
      const count = segs.filter(x => x.service === id).length;
      return { service: id, label: C.services[id].label, glyph: C.services[id].glyph, count, pct: Math.round(count / n * 100) };
    });
  }

  function legendData(s) {
    const w = Math.round(wasteShare(s) * 100);
    return { length: s.snake.segments.length, optimizedPct: 100 - w, wastePct: w, services: serviceBreakdown(s) };
  }

  // What the player learned this run: every saving technique used and every cost trap met.
  function lessonsOf(s) {
    const learned = CS.content.lessonIds.filter(id => s.learned[id]).map(id => Object.assign(CS.content.lesson(id), { count: s.learned[id] }));
    return {
      learned, total: CS.content.lessonIds.length,
      techniques: learned.filter(l => l.good), traps: learned.filter(l => !l.good),
      aiCount: learned.filter(l => l.topic === 'ai').length,
    };
  }

  // "What-if" line: the lesson applied to THIS bill (stated assumptions, typical rather than maximum discounts).
  function whatIf(ledger) {
    const usd = id => (ledger.lines.find(l => l.service === id) || { usd: 0 }).usd;
    const options = [
      { usd: Math.round(usd('ec2') * 0.3), text: 'Savings Plan, EC2 -30%' },
      { usd: Math.round(usd('eks') * 0.6), text: 'EKS batch on Spot -60%' },
      { usd: Math.round(usd('ai') * 0.5), text: 'AI via Batch API -50%' },
      { usd: Math.round(usd('rds') * 0.35), text: 'RDS Reserved -35%' },
      { usd: ledger.wasteUSD, text: 'Delete all WASTE' },
    ].sort((a, b) => b.usd - a.usd);
    const best = options[0];
    return best.usd > 0 ? best : null;
  }

  // Death screen: what to do differently in the game AND in real life.
  function deathTip(s) {
    const detail = (s.death && s.death.detail) || '';
    const reason = s.stats.deathReason;
    let game;
    if (/NAT/.test(detail)) game = 'Keep two cells away from the NAT Gateway Beast; grab the VPC Endpoints it cannot eat.';
    else if (reason === 'BUDGET BREACHED') game = 'When the forecast passes 60%, chase green items: each one lifts the ceiling.';
    else if (/wall/.test(detail)) game = 'Turn early near walls, and watch out after a Reserved Instance locks your steering.';
    else game = 'A long bill needs room: grab Zombie Cleanups to delete WASTE and shorten the snake.';
    const spikes = Object.entries(s.stats.spikes).sort((a, b) => b[1] - a[1]);
    const top = spikes.length ? CS.content.lesson(spikes[0][0]) : null;
    return { game, trap: top ? top.title : null, times: spikes.length ? spikes[0][1] : 0, real: top ? CS.content.todo(top.id) : null };
  }

  // Monday-morning checklist: traps hit (most first), then techniques never used, then ones used. Max 5.
  function checklist(s) {
    const spikes = Object.entries(s.stats.spikes).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const goods = CS.content.lessonIds.filter(id => { const l = CS.content.lesson(id); return l && l.good && id !== 'aws_credits' && CS.content.inTrack(id, s.settings.track); });
    const missed = goods.filter(id => !s.learned[id]), used = goods.filter(id => s.learned[id]);
    const ids = [];
    for (const id of spikes.concat(missed, used)) if (ids.indexOf(id) === -1 && CS.content.todo(id)) ids.push(id);
    return ids.slice(0, 5).map(id => ({ action: CS.content.todo(id), why: CS.content.lesson(id).headline }));
  }

  const gradeFor = CS.rules.gradeFor, overBudgetMonths = CS.rules.overBudgetMonths;

  function buildRunStats(victory) {
    const s = S();
    const ledgers = s.stats.ledger.slice();
    const savingsUSD = CS.rules.savingsUSD(s);
    let annual = null;
    if (victory && ledgers.length) {
      const best = ledgers.reduce((a, b) => (b.netUSD < a.netUSD ? b : a));
      const worst = ledgers.reduce((a, b) => (b.netUSD > a.netUSD ? b : a));
      annual = { spendUSD: ledgers.reduce((t, l) => t + l.netUSD, 0), savingsUSD, wastePct: Math.round(wasteShare(s) * 100),
                 best: { month: best.month, netUSD: best.netUSD }, worst: { month: worst.month, netUSD: worst.netUSD } };
    }
    return {
      victory, seed: s.seed,
      reason: victory ? null : s.stats.deathReason,
      reasonLine: victory ? (s.mode === 'quick' ? 'Quick Play cleared: one quarter under the ceiling.' : 'Twelve months under the ceiling.') : (s.death ? s.death.detail : ''),
      points: s.points, savingsUSD, monthIndex: s.month.index, month: CS.rules.monthDef(s, s.month.index).name,
      goalLine: CS.rules.goalOf(s).line, overBudgetMonths: overBudgetMonths(s),
      monthsCompleted: ledgers.length,
      forecast: Math.round(s.forecast.value), peakForecast: Math.round(s.forecast.peak),
      wastePct: Math.round(wasteShare(s) * 100), bodyLength: s.snake.segments.length,
      donut: serviceBreakdown(s),
      lessons: lessonsOf(s), fact: CS.content.fact(s.settings.track), track: s.settings.track,
      rank: CS.content.rank(savingsUSD), bestStreak: s.bestStreak, closeCalls: s.nearMissTotal,
      achievements: CS.content.achievements.filter(a => s.achievements[a.id]).map(a => ({ id: a.id, name: a.name, desc: a.desc })),
      achievementsTotal: CS.content.achievements.length,
      grade: victory ? gradeFor(s) : null,
      mode: s.mode, deathTip: victory ? null : deathTip(s), checklist: checklist(s),
      quiz: { right: s.quizRight, total: s.quizTotal },
      ledgers, annual,
      leaderboard: CS.persist.leaderboard.load(), qualifies: CS.persist.leaderboard.qualifies(savingsUSD),
    };
  }

  function narratorContext(event, ledger, grade) {
    const s = S(), m = CS.rules.monthDef(s, s.month.index);
    let boss = null;
    const bossId = m.boss;
    if (bossId) {
      const res = s.stats.bossResults.find(r => r.id === bossId);
      if (res) boss = { name: C.bosses[bossId].name, defeated: true, seconds: res.seconds };
      else if (s.boss) boss = { name: C.bosses[bossId].name, defeated: false, seconds: Math.round(s.boss.timerMs / 1000) };
    }
    return {
      event, month: m.name, monthIndex: s.month.index,
      savingsUSD: CS.rules.savingsUSD(s),
      forecastPct: Math.round(s.forecast.value), peakForecastPct: Math.round(s.forecast.peak),
      wastePct: Math.round(wasteShare(s) * 100), bodyLength: s.snake.segments.length,
      reason: event === 'game_over' ? s.stats.deathReason : null,
      invoice: ledger ? { netUSD: ledger.netUSD, budgetUSD: ledger.budgetUSD, ratio: ledger.ratio, momPct: ledger.momPct } : null,
      lessonsLearned: lessonsOf(s).learned.map(l => l.title),
      boss, grade: grade || null,
    };
  }

  function narrate(event, ledger, grade) {
    const token = screenToken;
    CS.narrator.narrate(narratorContext(event, ledger, grade)).then(text => {
      if (token !== screenToken) return;                   // the player already moved on
      const live = CS.narrator.lastSource && CS.narrator.lastSource() === 'live';
      const label = live ? C.narrator.labels[CS.narrator.getModel()] : C.narrator.labels.offline;
      CS.screens.setCfoLine(text, label);
    });
  }

  /* --------------------------- screen machine --------------------------- */
  // Phones: keep the screen awake while playing or reading the bill (Screen Wake Lock; no-op where unsupported).
  let wake = null;
  function keepAwake(on) {
    if (on && !wake && navigator.wakeLock) {
      wake = navigator.wakeLock.request('screen').then(w => { w.addEventListener('release', () => { wake = null; }); return w; }, () => { wake = null; });
    } else if (!on && wake) { const w = wake; wake = null; w.then(x => x && x.release()).catch(() => {}); }
  }
  const buzz = p => { if (S().settings.haptics !== false && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* not allowed yet */ } };
  const touchUI = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

  function setScreen(name, data) {
    const s = S(), prev = s.screen;
    keepAwake(name === 'PLAY' || name === 'INVOICE');
    CS.audio.music(name === 'PLAY' && s.settings.music);
    if (name !== 'PLAY') CS.screens.hide('coach');
    if (name !== 'PLAY') CS.screens.hide('spotlight');
    if (OVERLAY[prev] && prev !== name) CS.screens.hide(OVERLAY[prev]);
    s.screen = name;
    screenToken++;
    if (OVERLAY[name]) CS.screens.show(OVERLAY[name], data);
  }

  function toStart() {
    saveInitials();
    const s = S();
    setScreen('START', { seed: s.seed, version: C.version, firstVisit: !CS.persist.get('seenHint', false), due: dueReviews(s.settings.track).length });
    CS.renderBoard.drawChart(s);
  }

  function freshSeed() {
    const n = fixedSeed != null ? fixedSeed : bootSeed != null ? bootSeed : Math.floor(Math.random() * 100000);
    bootSeed = null;
    CS.rng.seed(n);
    return n;
  }

  function newRun(seed, mode) {
    if (mode) runMode = mode;
    const old = S();
    const gridBefore = CS.grid.cols + 'x' + CS.grid.rows;
    CS.chooseGrid();                                  // portrait phone -> tall board, locked for this run
    if (CS.grid.cols + 'x' + CS.grid.rows !== gridBefore) CS.renderBoard.resize();
    const s = CS.state.create(seed != null ? (CS.rng.seed(seed), seed) : freshSeed());
    s.demo = old.demo; s.debug = old.debug;
    s.settings = old.settings;
    s.screen = old.screen;               // so setScreen hides the overlay we are leaving
    s.mode = runMode;
    s.assist = assist;
    if (!CS.persist.get('seenTutorial', false)) s.tutorial = { step: -1, ms: 0 };
    CS.persist.set('runs', runNo() + 1);
    askedRun = new Set();
    s.mission = missionFor(s, 0);
    saveInitials();
    if (CS.effects.reset) CS.effects.reset();
    CS.state.current = s;
    s.waiting = true;                    // the clock starts on the player's first direction (see frame)
    lastRunStats = null;
    if (CS.input) CS.input.clear();
    setScreen('PLAY');
    CS.renderBoard.drawChart(s);
    if (assist > (touchUI ? 1 : 0)) CS.toast.show('Assist on: this run is a little gentler', { kind: 'info' });
    if (s.settings.track !== 'all') CS.toast.show(s.settings.track === 'ai' ? 'Track: AI cost savings' : 'Track: Cloud (AWS) savings', { kind: 'info' });
    if (s.mode === 'quick') CS.toast.show('Quick Play: 3 months, NAT Gateway Beast in March', { kind: 'info' });
    announceMission(s);
  }

  function pause() {
    const s = S();
    if (s.screen !== 'PLAY' || !s.snake.alive) return;
    setScreen('PAUSE', legendData(s));
  }

  function resume() {
    if (S().screen === 'PAUSE') { CS.input.clear(); setScreen('PLAY'); }
  }

  function confirmRestart() {
    const now = performance.now();
    if (now - restartArmedAt <= C.restartConfirmMs) { restartArmedAt = -1e9; newRun(); return; }
    restartArmedAt = now;
    CS.toast.show('Press R again to restart', { kind: 'info' });
  }

  function openInvoice(ledger) {
    ledger.fact = CS.content.fact(S().settings.track);
    ledger.lessons = lessonsOf(S());
    ledger.monthLessons = S().monthLearned.map(id => CS.content.lesson(id)).filter(Boolean);
    ledger.whatIf = whatIf(ledger);
    ledger.wasteHours = Math.round(ledger.wasteUSD / 100);      // humor: WASTE in engineer-hours at $100/h
    ledger.mission = S().mission ? Object.assign({}, S().mission) : null;
    ledger.quiz = pickQuiz(S());
    setScreen('INVOICE', ledger);
    CS.screens.invoice.print(ledger, () => {});
    narrate('month_end', ledger);
  }

  // Retrieval practice: one question per invoice, preferring lessons met earlier and asked least (spaced repetition).
  // Options are shuffled each time a question is shown, so the right answer is not always the same slot. Own seeded
  // stream (run seed + counter): drawing from CS.rng would shift the spawn sequence of a seeded or daily run.
  let shuffleN = 0, quizView = null, checkView = null;
  function shuffled(q) {
    let a = (S().seed + ++shuffleN * 0x9e3779b9) >>> 0;
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const order = q.options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return { options: order.map(i => q.options[i]), answer: order.indexOf(q.answer), no: q.no ? order.map(i => q.no[i]) : null };
  }
  let quizNow = null, askedRun = new Set();
  function pickQuiz(s) {
    // First choice: a question about something the player picked up or avoided in the month that just ended.
    const fits = CS.content.quizForMonth(s.month.met, s.settings.track, askedRun);
    if (fits.length) {
      const least = Math.min.apply(null, fits.map(q => s.quizAsked[q.lesson] || 0));
      const tied = fits.filter(q => (s.quizAsked[q.lesson] || 0) === least);
      quizNow = tied[Math.floor(Math.random() * tied.length)];
      askedRun.add(quizNow);
      quizView = shuffled(quizNow);
      return { q: quizNow.q, options: quizView.options };
    }
    // Otherwise fall back to spaced review. Due reviews from earlier runs come first (lowest box first), then the usual pick.
    const due = dueReviews(s.settings.track).filter(q => !askedRun.has(q));
    if (due.length) {
      const r = memo();
      due.sort((a, b) => r[CS.content.quiz.indexOf(a)].b - r[CS.content.quiz.indexOf(b)].b);
      quizNow = due[0];
      askedRun.add(quizNow);
      quizView = shuffled(quizNow);
      return { q: quizNow.q, options: quizView.options, review: true };
    }
    const bank = CS.content.quiz.filter(q => CS.content.inTrack(q.lesson, s.settings.track));
    const seen = bank.filter(q => s.learned[q.lesson]);
    const pool = (seen.length ? seen : bank).slice().sort((a, b) =>
      ((s.quizAsked[a.lesson] || 0) - (s.quizAsked[b.lesson] || 0)) ||
      ((s.monthLearned.indexOf(a.lesson) !== -1) - (s.monthLearned.indexOf(b.lesson) !== -1)));
    const minAsked = s.quizAsked[pool[0].lesson] || 0;
    const tied = pool.filter(q => (s.quizAsked[q.lesson] || 0) === minAsked);
    quizNow = tied[Math.floor(Math.random() * tied.length)];
    askedRun.add(quizNow);
    quizView = shuffled(quizNow);
    return { q: quizNow.q, options: quizView.options };
  }

  function answerQuiz(choice) {
    const s = S();
    if (s.screen !== 'INVOICE' || !quizNow) return;
    const q = quizNow;
    quizNow = null;
    const v = quizView, right = choice === v.answer;
    remember(q, right);
    s.quizAsked[q.lesson] = (s.quizAsked[q.lesson] || 0) + 1;
    s.quizTotal++;
    if (right) { s.quizRight++; CS.rules.addPoints(s, 20, { bonus: 'quiz' }); s.streak += 2; CS.audio.play('collect', { pitch: 1.6 }); }
    else CS.audio.play('denied');
    CS.screens.quizResult({ right, choice, answer: v.answer, why: q.why, no: !right && v.no ? v.no[choice] : null, bonus: right ? '+20 points and +2 streak' : '' });
  }

  function continueFromInvoice() {
    const s = S();
    if (s.screen !== 'INVOICE') return;
    if (s.month.index >= CS.rules.lastMonth(s)) return victory();
    CS.rules.startMonth(s, s.month.index + 1);
    s.mission = missionFor(s, s.month.index);
    CS.input.clear();
    setScreen('PLAY');
    announceMission(s);
    CS.renderBoard.drawChart(s);
  }

  let pendingInitials = null;   // a qualifying score is saved even if the player leaves without pressing Enter
  function saveInitials(initials) {
    if (!pendingInitials) return null;
    const stats = pendingInitials;
    pendingInitials = null;
    return CS.persist.leaderboard.submit({
      initials: String(initials || 'YOU').toUpperCase().slice(0, 3), savings: stats.savingsUSD, month: stats.month,
      grade: stats.grade, dateISO: new Date().toISOString(), seed: stats.seed,
    });
  }

  function endScreen(victoryRun) {
    const st = S();
    // Adaptive difficulty: two early deaths in a row ease the next run; a strong run tightens it again.
    if (!victoryRun && st.month.index <= 1) { if (++earlyDeaths >= 2) { assist = Math.min(C.assist.max, assist + 1); earlyDeaths = 0; } }
    else { earlyDeaths = 0; if (victoryRun || st.month.index >= 4) assist = Math.max(C.assist.min, assist - 1); }
    const stats = lastRunStats = buildRunStats(victoryRun);
    setScreen(victoryRun ? 'VICTORY' : 'GAMEOVER', stats);
    if (victoryRun) CS.bus.emit('victory', {});
    narrate(victoryRun ? 'victory' : 'game_over', null, stats.grade);
    askCoach(stats);
    if (preScore != null) setTimeout(() => startCheck('post'), 900);
    if (stats.qualifies) {
      pendingInitials = stats;
      CS.screens.initialsEntry(initials => {
        const rank = saveInitials(initials);
        CS.screens.updateLeaderboard(CS.persist.leaderboard.load(), rank);
      });
    }
  }
  // Claude Opus 5.5 coach (structured output, fast mode): replaces the offline checklist if it answers in time.
  function askCoach(stats) {
    if (!CS.narrator.hasKey()) return;
    const token = screenToken, s = S();
    CS.screens.setChecklist(null, 'Claude Opus 5.5 is writing your checklist…');
    CS.narrator.coach({
      reason: stats.reason, monthReached: stats.month, savingsUSD: stats.savingsUSD, wastePct: stats.wastePct,
      trapsHit: s.stats.spikes, techniquesUsed: s.stats.collected, quiz: stats.quiz,
      missedTechniques: CS.content.lessonIds.filter(id => !s.learned[id]),
    }).then(items => {
      if (token !== screenToken) return;
      if (items) CS.screens.setChecklist(items, 'Personalized by Claude Opus 5.5 (fast mode, structured output)');
      else CS.screens.setChecklist(null, 'Offline checklist (Claude did not answer in time)');
    });
  }

  // Before/after knowledge check: 3 questions before a run (no answers shown), the same 3 after it.
  function startCheck(phase) {
    if (phase === 'pre') check = { phase, i: 0, pre: [], post: [] };
    else { if (!check || preScore == null) return; check.phase = 'post'; check.i = 0; check.post = []; }
    showCheck();
  }
  function showCheck() {
    const q = CS.content.checkSet[check.i];
    checkView = shuffled(q);
    CS.screens.show('check', { phase: check.phase, i: check.i, n: CS.content.checkSet.length, q: q.q, options: checkView.options });
  }
  function answerCheck(choice) {
    if (!check) return;
    const q = CS.content.checkSet[check.i];
    check[check.phase].push(choice === checkView.answer);
    remember(q, choice === checkView.answer);
    check.i++;
    CS.screens.hide('check');
    if (check.i < CS.content.checkSet.length) return showCheck();
    if (check.phase === 'pre') {
      preScore = check.pre.filter(Boolean).length;
      runMode = runMode || 'full';
      return newRun(undefined, runMode);
    }
    const post = check.post.filter(Boolean).length;
    CS.screens.show('check', {
      phase: 'result', pre: preScore, post, n: CS.content.checkSet.length,
      review: CS.content.checkSet.map((x, k) => ({ q: x.q, answer: x.options[x.answer], why: x.why, before: check.pre[k], after: check.post[k] })),
    });
    preScore = null;
  }

  const victory = () => endScreen(true);
  const gameOver = () => endScreen(false);

  function downloadReport() {
    if (!C.features.shareCard || !lastRunStats) return;
    CS.shareCard.download(CS.shareCard.render(lastRunStats), `cost-snake-report-${lastRunStats.seed}.png`);
  }

  // Native share sheet (with the report PNG where the browser allows files), else copy a brag line + link.
  function shareRun() {
    const st = lastRunStats, url = (window.CS_QR && window.CS_QR.url) || location.href;
    const n = st && st.lessons ? st.lessons.learned.length : 0, total = st && st.lessons ? st.lessons.total : 0;
    const text = st ? 'I saved ' + CS.util.fmtUSD(st.savingsUSD) + ' and learned ' + n + '/' + total +
      ' cloud & AI cost lessons in COST SNAKE' + (st.rank ? ' (' + st.rank.title + ')' : '') + '. Can you beat it?' : 'Play COST SNAKE';
    const copy = () => {
      try { navigator.clipboard.writeText(text + ' ' + url).then(() => CS.toast.show('Link copied: paste it anywhere', { kind: 'info' }),
        () => CS.toast.show(url, { kind: 'info' })); } catch (e) { CS.toast.show(url, { kind: 'info' }); }
    };
    if (!navigator.share) return copy();
    const canvas = st && C.features.shareCard ? CS.shareCard.render(st) : null;
    const go = file => {
      const data = { title: 'COST SNAKE', text, url };
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) data.files = [file];
      navigator.share(data).catch(() => {});        // the user closing the sheet is not an error
    };
    if (canvas && canvas.toBlob) canvas.toBlob(b => go(b ? new File([b], 'cost-snake-report.png', { type: 'image/png' }) : null), 'image/png');
    else go(null);
  }

  function copySeed() {
    const seed = String(S().seed);
    const ok = () => CS.toast.show(`Seed ${seed} copied`, { kind: 'info' });
    const fail = () => CS.toast.show(`Copy blocked. Seed ${seed}`, { kind: 'info' });
    try { navigator.clipboard.writeText(seed).then(ok, fail); } catch (e) { fail(); }
  }

  function openSettings() {
    if (S().screen === 'PLAY') pause();
    CS.screens.show('settings');
  }

  /* -------------------------------- input ------------------------------- */
  function toggleMute() {
    const on = !S().settings.sound;
    setSetting('sound', on);
    CS.toast.show(on ? 'Sound on' : 'Sound off', { kind: 'info' });
  }

  function onAction(action) {
    const s = S();
    if (action === 'mute') return toggleMute();
    if (overlayOpen() || s.screen === 'CRASH') return;     // overlays handle their own keys
    switch (s.screen) {
      case 'START':
        if (action === 'confirm') newRun(undefined, 'full');
        else if (action === 'help') CS.screens.show('howto');
        else if (action === 'settings') openSettings();
        break;
      case 'PLAY':
        if (!s.snake.alive) return;
        if (action === 'pause' || action === 'back') pause();
        break;
      case 'PAUSE':
        if (action === 'confirm' || action === 'pause' || action === 'back') resume();
        else if (action === 'restart') confirmRestart();
        else if (action === 'settings') openSettings();
        else if (action === 'help') CS.screens.show('howto');
        else if (action === 'title') toStart();
        break;
      case 'INVOICE':
        if (action === 'confirm') continueFromInvoice();
        else if (/^answer[123]$/.test(action)) answerQuiz(Number(action.slice(6)) - 1);
        break;
      case 'GAMEOVER':
      case 'VICTORY':
        if (action === 'confirm' || action === 'restart') newRun();
        else if (action === 'title') toStart();
        else if (action === 'download') downloadReport();
        else if (action === 'copySeed') copySeed();
        else if (action === 'settings') openSettings();
        break;
    }
  }

  function onUiAction(ev) {
    const action = ev.action;
    const s = S();
    switch (action) {
      case 'start': newRun(undefined, 'full'); break;
      case 'quick': newRun(undefined, 'quick'); break;
      case 'playAgain': newRun(); break;
      case 'check': startCheck('pre'); break;
      case 'daily': {                                  // same 2-minute board for everyone today
        const d = new Date();
        newRun(d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(), 'quick');
        CS.toast.show('Daily challenge: same board for everyone today', { kind: 'info' });
        break;
      }
      case 'share': shareRun(); break;
      case 'quiz': answerQuiz(ev.choice); break;
      case 'checkAnswer': answerCheck(ev.choice); break;
      case 'checkDone': CS.screens.hide('check'); break;
      case 'resume': resume(); break;
      case 'pause': pause(); break;
      case 'restart': if (s.screen === 'PAUSE') confirmRestart(); else newRun(); break;
      case 'title': toStart(); break;
      case 'continue': continueFromInvoice(); break;
      case 'download': downloadReport(); break;
      case 'copySeed': copySeed(); break;
      case 'settings': openSettings(); break;
      case 'howto': CS.screens.show('howto'); break;
      case 'calc': CS.screens.show('calc'); break;
      case 'certificate': certificate(); break;
    }
  }

  /* ------------------------------ settings ------------------------------ */
  function applyAudioSettings() {
    const st = S().settings;
    CS.audio.setMuted(!st.sound);
    CS.audio.setVolume(st.volume);
  }

  function setSetting(key, value) {
    const st = S().settings;
    if (!(key in st)) return;
    st[key] = value;
    if (['sound', 'volume', 'motion', 'lessonCards', 'music', 'cvd', 'track', 'steer', 'haptics', 'speak'].indexOf(key) !== -1) CS.persist.set(key, value);
    if (key === 'steer') applySteer();
    if (key === 'music') CS.audio.music(value && S().screen === 'PLAY');
    if (key === 'cvd') applyPalette();
    if (key === 'sound' || key === 'volume') applyAudioSettings();
    if (key === 'narratorModel') CS.narrator.setModel(value);
  }

  function applySteer() { document.documentElement.dataset.steer = S().settings.steer; CS.renderBoard.resize(); }

  // Colorblind-safe palette (blue savings / vermillion spend) for the ~8% of men who can't separate red from green.
  function applyPalette() {
    document.documentElement.dataset.cvd = S().settings.cvd ? '1' : '0';
    CS.util.retheme();
    CS.renderBoard.resize();
  }

  function loadSettings(s) {
    s.settings.sound = CS.persist.get('sound', true) !== false;
    s.settings.volume = CS.util.clamp(Number(CS.persist.get('volume', 0.8)) || 0, 0, 1);
    const motion = CS.persist.get('motion', 'system');
    s.settings.motion = ['system', 'reduced', 'full'].includes(motion) ? motion : 'system';
    s.settings.lessonCards = CS.persist.get('lessonCards', true) !== false;
    s.settings.music = CS.persist.get('music', true) !== false;
    s.settings.cvd = CS.persist.get('cvd', false) === true;
    const track = CS.persist.get('track', 'all');
    s.settings.track = ['all', 'cloud', 'ai'].indexOf(track) !== -1 ? track : 'all';
    const steer = CS.persist.get('steer', 'swipe');
    s.settings.steer = ['swipe', 'tap', 'pad'].indexOf(steer) !== -1 ? steer : 'swipe';
    s.settings.haptics = CS.persist.get('haptics', true) !== false;
    s.settings.speak = CS.persist.get('speak', false) === true;
    document.documentElement.dataset.steer = s.settings.steer;
    CS.narrator.setModel(s.settings.narratorModel);
  }

  /* ----------------------------- bus wiring ----------------------------- */
  function wireBus() {
    const on = CS.bus.on;
    const P = C.fx.particles;
    // ponytail: no tip toast for NAT trail data charges — they come in bursts and would flood the toast queue.
    // First meeting gets the full lesson card; toasts are the short reminder on repeat pickups.
    const firstMeeting = item => S().settings.lessonCards && S().learned[item.kind] === 1;
    const tip = item => item.kind !== 'data_charge' && !firstMeeting(item) &&
      CS.toast.show((C.items[item.kind].kind === 'red' && CS.content.quip(item.kind)) || CS.content.tip(item.kind), { kind: C.items[item.kind].kind === 'green' ? 'ok' : 'danger', glyph: C.items[item.kind].glyph });

    on('item:collect', ({ item, points }) => {
      const d = C.items[item.kind];
      const svcColor = CS.util.svc(item.service).color;
      if (d.body.deleteWaste) {
        if (freed) freed = false; else CS.audio.play('cleanup');
        CS.effects.burst(item.col, item.row, color('--ok'), P.cleanup);
      }
      else if (item.kind === 'vpc_endpoint') { CS.audio.play('bossHit'); CS.effects.burst(item.col, item.row, svcColor, P.collect); }
      else { CS.audio.play('saveEat'); CS.effects.burst(item.col, item.row, color('--ok'), P.collect); }
      // Motion table: the chip squashes into the head; the signed amount rises from the bite and flies to the counter.
      CS.renderBoard.ghost(item);
      const usd = points * C.economy.usdPerPoint, amt = document.createElement('b');
      if (usd > 0) {
        amt.className = 'fly-amt'; amt.textContent = '+' + CS.util.fmtUSD(usd);
        CS.hud.hold(C.fx.durMs.d4);
        CS.effects.fly(item.col, item.row, amt, CS.hud.el('savings'), 0, 0);
      }
      buzz(12);
      const ms = S().mission;
      if (ms && !ms.done && ms.kinds.indexOf(item.kind) !== -1 && ++ms.got >= ms.need) {
        ms.done = true;
        CS.rules.addPoints(S(), 50, { bonus: 'mission' });
        CS.audio.play('collect', { pitch: 1.8 });
        CS.toast.show('Mission complete: ' + ms.title + '. ' + ms.teach, { kind: 'ok', glyph: '◎' });
      }
      tip(item);
    });
    on('item:spike', ({ item }) => {
      const big = !!C.items[item.kind].big, dec = C.items[item.kind].decoy;
      CS.audio.play(dec ? 'decoyWrong' : big ? 'bigSpike' : 'spike');
      // Decoy: the chip flips to its red back, and the toast says why it was not a saving.
      if (dec) { CS.renderBoard.ghost(item, 1); CS.toast.show('Not a saving: ' + CS.content.tip(item.kind), { kind: 'danger', glyph: '\u2715' }); }
      CS.effects.burst(item.col, item.row, color('--danger'), P.spike);
      CS.effects.flash('red');
      buzz(big ? [60, 40, 60] : 40);
      if (big) { CS.effects.hitStop(C.fx.hitStopBig); CS.effects.shake(...C.fx.shakeBig); }
      else CS.effects.shake(...C.fx.shakeSmall);
      CS.hud.pulse();
      if (!dec) tip(item);
    });
    // Motion table (SPEC 6.5): a soft tick per spawn, pitched by kind (trail dots excepted: they come in bursts).
    on('item:spawn', ({ item }) => { const d = C.items[item.kind]; if (item.kind !== 'data_charge') CS.audio.play('spawn', { pitch: d.rare ? 1.5 : d.kind === 'green' || d.decoy ? 1 : 0.75 }); });
    on('snake:grow', ({ segments }) => { if (segments[0].waste) growQ.push(...segments); });
    on('item:writeoff', ({ item }) => {
      CS.effects.burst(item.col, item.row, color('--text-3'), P.writeoff);
      CS.effects.text(item.col, item.row, 'written off', color('--text-2'));
    });
    on('item:purge', ({ item }) => CS.effects.burst(item.col, item.row, color('--ok'), 8));
    on('item:eaten', ({ item, announce }) => {
      CS.effects.burst(item.col, item.row, color('--danger'), 6);
      if (announce) CS.toast.show('Charges ate your savings', { kind: 'danger', glyph: '·' });
    });
    let freed = false;       // set when tail tiles were really removed, so the rising chime replaces the plain cleanup sound
    // Tail cut: each freed WASTE segment lifts, tips and flies to the savings tape (60 ms stagger), where it prints
    // one line; the cell it left keeps an outline for --dur-4. The lift music layer plays for 2 bars.
    on('snake:trim', ({ cells }) => {
      const px = CS.renderBoard.cellToPx(0, 0).size + 'px';
      cells.forEach((c, i) => {
        CS.effects.outline(c.col, c.row, color('--ok'));
        const n = document.createElement('i');
        n.className = 'fly-seg'; n.style.backgroundColor = CS.util.svc(c.service).color; n.style.width = n.style.height = px;
        CS.effects.fly(c.col, c.row, n, CS.hud.el('savings'), i * 60, 25, () => CS.hud.tape('WASTE deleted \u00b7 ' + C.services[c.service].label));
      });
      freed = true; CS.audio.play('tailCut'); CS.audio.lift();
    });
    on('anomaly', () => CS.hud.banner('Cost anomaly detected', C.items.gpu_cluster.anomalyBannerMs));

    const headCell = () => S().snake.segments[0];
    const DODGE = ['Phew!', 'Close call!', 'Not on my invoice!', 'Dodged it!', 'Nice swerve!'];
    let dodgeN = 0;
    on('streak:tier', ({ tier }) => {
      const h = headCell();
      CS.effects.text(h.col, h.row - 1, tier.name + '  ×' + tier.mult, color('--ok'));
      CS.effects.burst(h.col, h.row, color('--ok'), 10);
      CS.audio.play('collect', { pitch: 1.2 + tier.mult / 4 });
    });
    on('streak:broken', ({ was }) => {
      const h = headCell();
      CS.effects.text(h.col, h.row - 1, 'Streak of ' + was + ' broken', color('--danger'));
    });
    on('near:miss', ({ item }) => {
      CS.effects.text(item.col, item.row, DODGE[dodgeN++ % DODGE.length] + ' +$100', color('--warn'));
      CS.audio.play('nearMiss');
    });
    // Achievements: checked after anything that can unlock one.
    function checkAchievements() {
      const s = S();
      if (s.screen !== 'PLAY' && s.screen !== 'INVOICE') return;
      const run = { collected: s.stats.collected, nearMiss: s.nearMiss, nearMissTotal: s.nearMissTotal, bestStreak: s.bestStreak,
                    learned: s.learned, cleanMonth: s.cleanMonth, bossWins: s.stats.bossResults.map(b => b.id) };
      for (const a of CS.content.achievements) {
        if (s.achievements[a.id] || !a.test(run)) continue;
        s.achievements[a.id] = true;
        CS.toast.show('Achievement: ' + a.name + ' · ' + a.desc, { kind: 'ok', glyph: '★' });
        CS.audio.play('bossHit');
      }
    }
    ['item:collect', 'near:miss', 'streak:tier', 'boss:defeat', 'month:end', 'lesson:new'].forEach(e => on(e, checkAchievements));

    on('lesson:new', ({ id }) => {
      const s = S();
      const seen = seenEver();
      if (!seen[id]) { seen[id] = 1; CS.persist.set('seen', seen); }
      const ll = CS.content.lesson(id);
      if (s.settings.speak && ll) CS.util.say(ll.headline + '. ' + ll.how);
      if (s.settings.lessonCards && s.screen === 'PLAY' && s.snake.alive) spotlight(id);
      const l = CS.content.lesson(id);
      // The red HUD pill is for traps; new techniques already show as a green ✓ in the HUD lesson readout.
      if (l && !l.good) CS.hud.banner('Cost trap: ' + l.title, 2500);
    });
    on('ri:lock', () => CS.audio.play('latch'));
    on('ri:unlock', () => CS.audio.play('riUnlock'));
    on('ri:skipped', () => CS.toast.show('RI skipped: no runway.', { kind: 'info', glyph: '⬢' }));

    // Month clears: the board holds (fx.monthHoldMs) while the pieces settle and the cadence plays, then the invoice.
    on('month:end', ({ ledger }) => { CS.audio.play('monthCadence'); CS.effects.hitStop(C.fx.monthHoldMs); held = ledger; });
    on('boss:spawn', () => {
      CS.audio.play('bossSpawn');
      CS.effects.hitStop(C.fx.hitStopBossIntro);
      CS.effects.shake(...C.fx.shakeBig);
    });
    on('boss:progress', ({ boss }) => CS.toast.show(`Endpoints ${boss.count}/${boss.toWin}`, { kind: 'ok', glyph: '⇄' }));
    on('boss:defeat', ({ boss }) => {
      CS.audio.play('bossDefeat');
      CS.effects.hitStop(C.bosses.nat_beast.defeatHitStopMs);
      const cx = boss.id === 'nat_beast' ? boss.col + 1 : CS.grid.cols / 2, cy = boss.id === 'nat_beast' ? boss.row + 1 : CS.grid.rows / 2;
      CS.effects.burst(cx, cy, color('--ok'), P.bossDefeat);
      CS.toast.show(boss.id === 'nat_beast' ? 'VPC endpoints keep traffic off the NAT Gateway.' : 'Hydra contained. Lifecycle policies win.',
                    { kind: 'ok', glyph: boss.id === 'nat_beast' ? '⇄' : '♻︎' });
    });
    on('death', () => {
      buzz([80, 50, 160]);
      // Death: music cuts, one low hit, the fatal cell stays outlined, and the cause is named in one line.
      CS.audio.cutMusic(); CS.audio.play('deathHit');
      const s = S(), h = s.snake.segments[0], d = DV[s.snake.dir], f = CS.entities.inBoss(s.boss, h.col, h.row);
      CS.effects.threat(f ? h.col : h.col + d[0], f ? h.row : h.row + d[1], 2);
      CS.hud.banner(s.death.detail, deathTotalMs(s));
      CS.effects.hitStop(C.fx.hitStopDeath);
      CS.effects.flash('red');
      CS.effects.shake(...C.fx.shakeBig);
    });
    on('victory', () => CS.audio.play('victory'));
    on('ui:action', onUiAction);
    on('ui:click', () => CS.audio.play('uiClick'));
    on('ui:toggle', () => CS.audio.play('uiToggle'));
  }

  /* ------------------------------ spotlight ------------------------------ */
  // "Play in motion, learn at rest": a first discovery never blocks. Time dips into bullet-time, a big
  // 3-5 word headline appears for a glance, then fades by itself. The full lesson waits for the month-end
  // invoice, the Field Guide and the end screen, where the player is not steering.
  const SLOWMO_MS = 1000;            // bullet-time: 60% speed easing back to 100%
  const SPOT_MS = 2600;
  let spotTimer = 0;

  function spotlight(id) {
    const l = CS.content.lesson(id);
    if (!l) return;
    const s = S();
    CS.screens.show('spotlight', Object.assign({ index: Object.keys(s.learned).length, total: CS.content.lessonIds.length }, l));
    s.slowMoMs = SLOWMO_MS;
    clearTimeout(spotTimer);
    spotTimer = setTimeout(() => CS.screens.hide('spotlight'), SPOT_MS);
  }

  /* ------------------------------ guided start ------------------------------ */
  // First run only: learn by doing in ~25 s. Grab a green, dodge a red, watch the ceiling drop, go.
  function coach(text, col, row) { CS.screens.show('coach', { text, col, row }); }
  function placeAhead(s, kind, ahead, side) {
    const h = s.snake.segments[0];
    const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[s.snake.dir];
    const col = CS.util.clamp(h.col + d[0] * ahead - d[1] * side, 1, CS.grid.cols - 2);
    const row = CS.util.clamp(h.row + d[1] * ahead + d[0] * side, s.ceiling.row + 2, CS.grid.rows - 2);
    return CS.entities.spawnItem(s, kind, { at: { col, row } });
  }
  function tutorial(s, dt) {
    const t = s.tutorial;
    t.ms += dt;
    if (t.step === -1) {
      t.item = placeAhead(s, 'tag_fix', 5, 0);
      if (t.item) coach('Green = savings. Drive into it!', t.item.col, t.item.row);
      t.step = 0; t.ms = 0;
    } else if (t.step === 0 && (s.learned.tag_fix || t.ms > 9000)) {
      t.item = placeAhead(s, 'untagged', 5, 2);
      if (t.item) coach('Red = cost trap. Steer around it!', t.item.col, t.item.row);
      t.step = 1; t.ms = 0;
    } else if (t.step === 1 && (t.item && (s.items.indexOf(t.item) === -1 || t.item.dodged) || t.ms > 7000)) {
      CS.rules.setForecast(s, s.forecast.value + 12);
      coach('Overspend and the Budget Ceiling drops. Touch it = BUDGET BREACHED', CS.grid.cols / 2, Math.max(1, s.ceiling.row + 1));
      t.step = 2; t.ms = 0;
    } else if (t.step === 2 && t.ms > 4500) {
      coach('You are ready. Save $10,000 to close January!', CS.grid.cols / 2, 6);
      t.step = 3; t.ms = 0;
    } else if (t.step === 3 && t.ms > 3000) {
      CS.screens.hide('coach');
      s.tutorial = null;
      CS.persist.set('seenTutorial', true);
    }
  }

  /* ------------------------------ the loop ------------------------------ */
  function deathTotalMs(s) {
    if (CS.util.reducedMotion()) return C.fx.hitStopDeath;
    return C.fx.hitStopDeath + Math.min(C.fx.deathDesatMaxMs, C.fx.deathDesatPerSegMs * s.snake.segments.length);
  }

  // One cue, in the hatched strip above the ceiling (outside the snake's lane), until the first direction.
  let cueOn = false;
  const DV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  // Would the head die entering (c, r) k moves from now? Presentation only: reads the state, never writes it.
  function blocked(s, c, r, k) {
    const sg = s.snake.segments, b = s.boss;
    if (c < 0 || r < 0 || c >= CS.grid.cols || r >= CS.grid.rows || r <= s.ceiling.row || b && !b.defeated && b.phase === 'active' && CS.entities.inBoss(b, c, r)) return true;
    for (let i = 0; i < sg.length - k; i++) if (sg[i].col === c && sg[i].row === r) return true;
    return false;
  }
  let held = null, nearAt = -1e9, dangerAt = 0, tension = 0;
  // Waste eaten: each new WASTE segment bumps (an outline) and thuds as it pushes out of the tail, one per tick.
  const growQ = [];
  function emerge(segs) {
    for (let i = growQ.length; i--;) {
      const g = growQ[i], j = segs.indexOf(g);
      if (j > 0 && g.col === segs[j - 1].col && g.row === segs[j - 1].row) continue;   // still stacked under the tail
      growQ.splice(i, 1);
      if (j > 0) { CS.effects.outline(g.col, g.row, color('--danger')); CS.audio.play('wasteEat'); }
    }
  }
  function startCue(on) {
    let el = $('start-cue');
    if (!el) { el = document.createElement('div'); el.id = 'start-cue'; el.setAttribute('role', 'status'); $('frame').append(el); }
    el.textContent = touchUI ? 'Swipe or tap to start' : 'Press a direction to start';
    el.hidden = !on;
  }
  function frame(now) {
    const dt = Math.min(now - last, 250);
    last = now;
    const s = S();
    const wantCue = s.screen === 'PLAY' && !!s.waiting && !s.death;
    if (wantCue !== cueOn) { cueOn = wantCue; startCue(wantCue); }
    if (s.screen === 'PLAY') {
      if (s.death) {
        s.death.elapsedMs += dt;
        if (s.death.elapsedMs >= deathTotalMs(s)) gameOver();
      } else if (s.banner) {
        s.banner.remainingMs -= dt;
        if (s.banner.remainingMs <= 0) {
          if (s.banner.kind === 'boss' && s.boss) s.boss.phase = 'active';
          s.banner = null;
          CS.input.clear();            // input is ignored during banners
        }
      } else if (s.waiting) {
        if (CS.input.last()) { s.waiting = false; s.time.acc = tickMs(s); }   // first direction: start, and step at once
      } else if (!CS.effects.isHitStopped()) {
        let sdt = dt;
        if (s.slowMoMs > 0) { sdt = dt * (0.6 + 0.4 * (1 - s.slowMoMs / SLOWMO_MS)); s.slowMoMs = Math.max(0, s.slowMoMs - dt); }
        s.time.simMs += sdt;
        s.time.acc += sdt;
        CS.rules.step(s, sdt);
        if (s.tutorial) tutorial(s, sdt);
        let n = 0;
        while (!held && s.time.acc >= tickMs(s) && n++ < 4 && s.screen === 'PLAY' && s.snake.alive) {
          const pd = s.snake.dir, pc = s.snake.segments[0].col, pr = s.snake.segments[0].row;
          CS.rules.tick(s);
          // Near miss: the head turned away from a cell that would have killed it. A thin --head streak marks that cell.
          if (s.snake.alive && s.snake.dir !== pd && blocked(s, pc + DV[pd][0], pr + DV[pd][1], 1)) {
            CS.effects.outline(pc + DV[pd][0], pr + DV[pd][1], color('--head'), DV[pd][0] ? 'h' : 'v');
            CS.audio.play('nearMiss'); nearAt = now;
          }
          s.time.acc -= tickMs(s);
        }
        if (s.time.acc > tickMs(s)) s.time.acc = tickMs(s);
      }
      if (growQ.length) emerge(s.snake.segments);
      CS.audio.setIntensity(s.forecast.value / 100);
      // ceiling warning, rate-limited (SPEC 7)
      const f = s.forecast.value;
      if (s.snake.alive && !s.banner && f > C.forecast.warnAt) {
        const every = f > C.forecast.panicAt ? C.fx.ceilingWarnEveryMs.panic : C.fx.ceilingWarnEveryMs.warn;
        if (now - lastCeilingWarn >= every) { lastCeilingWarn = now; CS.audio.play('ceilingWarn'); }
      }
    }
    if (held && !CS.effects.isHitStopped()) { const l = held; held = null; openInvoice(l); }
    // Danger ahead: the first cell within 3 moves on the current heading that would kill the head pulses in --danger,
    // a low pulse repeats until it clears, and (with recent near misses) it drives the music's tension layer.
    let th = 0;
    if (s.screen === 'PLAY' && s.snake.alive && !s.waiting && !s.banner) {
      const h = s.snake.segments[0], d = DV[s.snake.dir];
      for (let k = 1; k < 4 && !th; k++) if (blocked(s, h.col + d[0] * k, h.row + d[1] * k, k)) { th = k; CS.effects.threat(h.col + d[0] * k, h.row + d[1] * k, 1); }
    }
    if (!th && !s.death) CS.effects.threat(0, 0, 0);
    if (th && now - dangerAt > 520) { dangerAt = now; CS.audio.play('danger'); }
    const tn = s.screen !== 'PLAY' ? 0 : Math.max(th ? 1.3 - th * 0.3 : 0, now - nearAt < 1500 ? 0.6 : 0);
    if (tn !== tension) CS.audio.setTension(tension = tn);
    CS.effects.update(dt);
    // ponytail: the Start screen has its own animated backdrop, so the board is not drawn behind it (saves the GPU).
    if (s.screen !== 'START') CS.renderBoard.drawFrame(s, Math.min(1, s.time.acc / tickMs(s)));
    if (s.screen !== 'BOOT' && s.screen !== 'CRASH') CS.hud.update(s);
    requestAnimationFrame(frame);
  }

  /* -------------------------------- boot -------------------------------- */
  function boot() {
    const params = new URLSearchParams(location.search);
    const seed = bootSeed = CS.rng.seedFromURL();
    if (params.get('seed') != null || params.get('demo') === '1') fixedSeed = seed;
    CS.chooseGrid();
    const s = CS.state.current = CS.state.create(seed);
    s.demo = params.get('demo') === '1';
    s.debug = params.get('debug') === '1';
    loadSettings(s);

    CS.renderBoard.init($('chart'), $('game'), $('frame'));
    CS.hud.init($('hud'));
    CS.input.init();
    CS.input.onAction(onAction);
    wireBus();
    applyAudioSettings();

    const unlockAudio = () => {
      CS.audio.init();
      if (!audioReady) { audioReady = true; applyAudioSettings(); }
    };
    window.addEventListener('keydown', unlockAudio, true);
    // Input latency: if a turn arrives in the second half of a step, take the step now (max ~half a tick early).
    window.addEventListener('keydown', e => {
      const st = S();
      if (st.screen !== 'PLAY' || st.banner || !/^Arrow|^[wasdWASD]$/.test(e.key)) return;
      if (st.time.acc >= tickMs(st) * 0.5) st.time.acc = tickMs(st);
    });
    window.addEventListener('pointerdown', unlockAudio, true);
    window.addEventListener('resize', () => {
      CS.renderBoard.resize();
      // Rotated mid-run: the board shape is locked per run, so pause and say what to do.
      if (touchUI && S().screen === 'PLAY' && CS.grid.portrait !== CS.isPortrait()) {
        pause();
        CS.toast.show('Rotated: turn back to keep playing, or Restart for a board that fits', { kind: 'info' });
      }
    });
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { pause(); CS.audio.suspend(); } else CS.audio.resume();
    });

    // Installable app when served over https (Cloud Run): manifest, icon and offline cache. Skipped on file://.
    if (location.protocol === 'https:' && 'serviceWorker' in navigator) {
      [['manifest', 'manifest.webmanifest'], ['apple-touch-icon', 'icon-180.png']].forEach(([rel, href]) => {
        const l = document.createElement('link'); l.rel = rel; l.href = href; document.head.append(l);
      });
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    if (s.debug) CS.debug.init(s);
    toStart();
    applyPalette();
    // Touch steering (Settings > Touch steering): swipe anywhere on screen, tap the left/right half to turn,
    // or an on-screen arrow pad under the board. Buttons keep working; nothing scrolls or zooms during play.
    let t0 = null;
    const ORDER = ['up', 'right', 'down', 'left'];
    const playing = () => S().screen === 'PLAY';
    const turn = d => {
      CS.input.pushDir(d);
      const st = S();
      if (!st.banner && st.time.acc >= tickMs(st) * 0.5) st.time.acc = tickMs(st);   // same latency trim as keys
    };
    window.addEventListener('touchstart', e => {
      CS.audio.init();
      const t = e.touches[0];
      t0 = playing() && !e.target.closest('button, a, input, select, textarea') ? { x: t.clientX, y: t.clientY, moved: false } : null;
    }, { passive: true });
    window.addEventListener('touchmove', e => {
      if (!t0) return;
      e.preventDefault();
      if (S().settings.steer !== 'swipe') return;
      const t = e.touches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
      t0 = { x: t.clientX, y: t.clientY, moved: true };
    }, { passive: false });
    window.addEventListener('touchend', () => {
      if (t0 && !t0.moved && playing() && S().settings.steer === 'tap') {
        const i = ORDER.indexOf(CS.input.last() || S().snake.dir);
        turn(ORDER[(i + (t0.x < innerWidth / 2 ? 3 : 1)) % 4]);    // left half = turn left, right half = turn right
      }
      t0 = null;
    }, { passive: true });
    const pad = document.createElement('div');
    pad.id = 'pad';
    ORDER.forEach(d => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'pad-' + d; btn.setAttribute('aria-label', 'Turn ' + d);
      btn.textContent = { up: '\u25B2', right: '\u25B6', down: '\u25BC', left: '\u25C0' }[d];
      btn.addEventListener('pointerdown', e => { e.preventDefault(); if (playing()) turn(d); });
      pad.append(btn);
    });
    $('app').append(pad);
    requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); });
  }

  /* ------------------------------ debug API ----------------------------- */
  const debug = {
    nextMonth() {
      const s = S();
      if (s.screen === 'INVOICE') return continueFromInvoice();
      if (s.screen !== 'PLAY' || !s.snake.alive) return;
      s.banner = null;
      if (s.boss) {
        for (const item of s.items.slice()) if (C.items[item.kind].boss) CS.entities.removeItem(s, item);
        s.boss = null;
      }
      CS.rules.endMonth(s);
    },
    prevMonth() {
      const s = S();
      if (s.screen !== 'PLAY' || !s.snake.alive) return;
      CS.rules.startMonth(s, Math.max(0, s.month.index - 1));
      CS.renderBoard.drawChart(s);
    },
    startBoss() {
      const s = S();
      if (s.screen !== 'PLAY' || !s.snake.alive || s.boss) return;
      CS.entities.boss.start(s, CS.rules.monthDef(s, s.month.index).boss || 'nat_beast');
    },
    addForecast(d) { if (S().screen === 'PLAY') CS.rules.setForecast(S(), S().forecast.value + d); },
    spawn(kind) { if (S().screen === 'PLAY') CS.entities.spawnItem(S(), kind); },
    kill() { const s = S(); if (s.screen === 'PLAY') CS.rules.die(s, 'AUDIT FAILED', 'Killed from the debug console.'); },
  };

  CS.main = { boot, setScreen, newRun, setSetting, debug, frame, mastery };
  CS.main.boot();
})();
