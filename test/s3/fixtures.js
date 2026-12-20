/* Fixtures + stubs for the S3 harness. Exposes window.H (helpers) and window.FX (data). */
(function () {
  'use strict';
  const CS = window.CS;
  const C = CS.CONFIG;
  CS.state.current = CS.state.create(48213);
  window.__events = [];
  window.__audio = [];
  window.__settings = [];
  ['ui:click', 'ui:toggle', 'ui:action'].forEach(ev => CS.bus.on(ev, p => window.__events.push(ev + (p ? ':' + p.action : ''))));

  CS.audio = { play: n => window.__audio.push(n) };
  CS.main = { setSetting(k, v) { window.__settings.push([k, v]); CS.state.current.settings[k] = v; } };
  let key = null;
  CS.narrator = {
    setKey(k) { key = (k || '').trim() || null; }, hasKey: () => !!key, forgetKey() { key = null; },
    setModel() {}, getModel: () => 'sonnet',
    test: () => new Promise(r => setTimeout(() => r(window.__testOk === false ? { ok: false, message: 'Invalid API key' } : { ok: true, message: 'Connected' }), 120)),
  };

  // Place #frame like renderBoard would (letterboxed, centred in #stage).
  function placeFrame() {
    const st = document.getElementById('stage'), f = document.getElementById('frame');
    const w = Math.min(st.clientWidth - 16, 1100), hgt = Math.min(st.clientHeight - 16, 700);
    f.style.left = Math.round((st.clientWidth - w) / 2) + 'px'; f.style.top = Math.round((st.clientHeight - hgt) / 2) + 'px';
    f.style.width = w + 'px'; f.style.height = hgt + 'px';
  }
  window.addEventListener('resize', placeFrame);

  const order = C.serviceOrder;
  function ledger(i, net) {
    const units = [14, 6, 4, 7, 3];
    const lines = order.map((s, k) => ({ service: s, label: C.services[s].label, glyph: C.services[s].glyph, units: units[k], usd: units[k] * C.services[s].unitUSD }));
    const budget = 75000;
    return {
      month: C.months[i].name, monthIndex: i, monthFull: C.months[i].full, year: 2026, account: C.account, lines,
      baselineUSD: 18000, wasteUnits: 9, wasteUSD: 9400, savingsUSD: 10200, netUSD: net, budgetUSD: budget, ratio: net / budget,
      momPct: i === 0 ? null : 6.2, prevMonth: i === 0 ? null : C.months[i - 1].name,
      verdict: net > budget ? { tier: 'bad', text: 'Over budget. Please explain line 4.' } : { tier: 'fair', text: 'Within budget, barely. The forecast is watching.' },
      stamp: net <= budget ? 'PAID' : 'OVER BUDGET',
    };
  }
  const donut = order.map((s, k) => { const c = [8, 4, 3, 2, 1][k]; return { service: s, label: C.services[s].label, glyph: C.services[s].glyph, count: c, pct: Math.round(c / 18 * 100) }; });
  const lb = [
    { initials: 'ACE', savings: 52000, month: 'DEC', grade: 'A', dateISO: '', seed: 1 },
    { initials: 'BOB', savings: 31000, month: 'OCT', grade: null, dateISO: '', seed: 2 },
    { initials: 'CYD', savings: 12400, month: 'APR', grade: null, dateISO: '', seed: 3 },
  ];
  const eff = { sonnet: { launches: 3, tokensSpent: 90, savingsPts: 370, savingsUSD: 3700, pointsPerToken: 4.1 },
                opus: { launches: 1, tokensSpent: 100, savingsPts: 960, savingsUSD: 9600, pointsPerToken: 9.6 } };
  const ledgers12 = C.months.map((m, i) => ledger(i, [41000, 52000, 60500, 40650, 70000, 77000, 66000, 58000, 80000, 62000, 55000, 49000][i]));
  window.FX = {
    ledger: ledger(3, 40650), ledgerOver: ledger(4, 82000), ledgerFirst: ledger(0, 41000),
    legend: { length: 18, optimizedPct: 78, wastePct: 22, services: donut },
    gameover: { victory: false, seed: 48213, reason: 'BUDGET BREACHED', reasonLine: 'Forecast 91%. The ceiling found you.', points: 1234, savingsUSD: 12340,
      monthIndex: 3, month: 'APR', monthsCompleted: 3, forecast: 91, peakForecast: 91, wastePct: 22, bodyLength: 18, donut, agents: eff,
      efficiencySentence: 'Opus cost 3.3× more Tokens per launch and returned 2.3× the Savings per Token.', grade: null, ledgers: ledgers12.slice(0, 3), annual: null,
      leaderboard: lb, qualifies: true },
    victory: { victory: true, seed: 48213, reason: null, reasonLine: 'Twelve months under the ceiling.', points: 5200, savingsUSD: 52000, monthIndex: 11, month: 'DEC',
      monthsCompleted: 12, forecast: 40, peakForecast: 70, wastePct: 8, bodyLength: 40, donut, agents: eff,
      efficiencySentence: 'Opus cost 3.3× more Tokens per launch and returned 2.3× the Savings per Token.', grade: 'S', ledgers: ledgers12,
      annual: { spendUSD: 712150, savingsUSD: 52000, wastePct: 8, best: { month: 'APR', netUSD: 40650 }, worst: { month: 'SEP', netUSD: 80000 } },
      leaderboard: lb, qualifies: true },
  };
  FX.audit = Object.assign({}, FX.gameover, { reason: 'AUDIT FAILED', reasonLine: 'Consumed by NAT Gateway charges.', agents: { sonnet: { launches: 0, tokensSpent: 0, savingsPts: 0, savingsUSD: 0, pointsPerToken: null }, opus: eff.opus } });

  window.H = {
    placeFrame,
    open(name, data) {
      const d = data !== undefined ? data : ({ start: { seed: 48213, version: C.version, firstVisit: true }, pause: FX.legend, invoice: FX.ledger,
        gameover: FX.gameover, victory: FX.victory, crash: { message: 'TypeError: x is undefined\n  at foo (bar.js:1:2)' } })[name];
      CS.screens.show(name, d);
    },
  };
  placeFrame();
})();
// Scene mode for headless screenshots: harness.html#invoice | #gameover | #victory | #settings | #howto | #pause | #start | #crash | #small
// Append ,rm for reduced motion and ,initials for the initials entry.
(function () {
  const parts = location.hash.replace('#', '').split(',').filter(Boolean);
  if (!parts.length) return;
  const CS = window.CS, name = parts[0];
  if (parts.includes('rm')) CS.state.current.settings.motion = 'reduced';
  const go = () => {
    if (name === 'small') CS.screens.show('smallscreen');
    else if (name === 'settings') { H.open('start'); CS.screens.show('settings'); }
    else if (name === 'howto') { H.open('start'); CS.screens.show('howto'); if (parts.includes('gloss')) document.querySelector('[aria-controls]').click(); }
    else if (name === 'audit') CS.screens.show('gameover', FX.audit);
    else H.open(name);
    if (name === 'invoice') CS.screens.invoice.print(FX.ledger, () => { window.__printed = true; });
    if (['gameover', 'victory', 'audit'].includes(name)) {
      CS.screens.setCfoLine('Forecast at 91%. Finance has stopped calling it a forecast.', 'offline');
      if (parts.includes('initials')) CS.screens.initialsEntry(v => { window.__initials = v; });
    }
  };
  go();
})();
