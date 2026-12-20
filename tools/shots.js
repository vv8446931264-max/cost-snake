/* tools/shots.js - screenshot harness for Cost Snake (Node built-ins only; needs Node 22+ for global WebSocket).

   Usage:
     node tools/shots.js <outDir> [--file dist/cost-snake.html] [--viewports 1366x768,390x844] [--shots title,midplay,boss,invoice,results] [--scale 1]

   Writes <outDir>/<WxH>-<shot>.png for each viewport and shot:
     title    Start screen, entrance animations finished
     midplay  Quick run, tutorial off, one saving + one waste + one decoy beside the head, ~120 frames played
     boss     Quick run, CS.rules.startMonth(state, 2) (NAT Gateway Beast), frames until the boss banner has passed
     invoice  CS.rules.endMonth, then frames (the month-end invoice)
     results  CS.rules.die, then frames until the GAMEOVER screen

   Known viewports (any WxH works): 360x640, 390x844, 768x1024, 1366x768, 1920x1080.
   Widths <= 480 use mobile emulation with touch (coarse pointer, mobile UA).

   How it works: launches a private headless Edge (--headless=new, random free debugging port, unique temp
   --user-data-dir) and speaks the Chrome DevTools Protocol over a WebSocket. requestAnimationFrame is replaced
   before the page loads, and the game loop is driven by hand with CS.main.frame(t) on a fake clock (16.67 ms per
   frame), so shots never depend on real time or on throttled animation. At the end, only the Edge processes whose
   command line contains this run's unique user-data-dir are killed; any other Edge is left alone.
   Nothing is written to the repo except the PNGs in <outDir>. The game is loaded from file:// (no server). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ALL_SHOTS = ['title', 'midplay', 'boss', 'invoice', 'results'];
const FRAME_MS = 1000 / 60;

function parseArgs(argv) {
  const a = { file: 'dist/cost-snake.html', viewports: '1366x768,390x844', shots: ALL_SHOTS.join(','), scale: 1, out: null };
  const rest = argv.slice(2);
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (t === '--file') a.file = rest[++i];
    else if (t === '--viewports') a.viewports = rest[++i];
    else if (t === '--shots') a.shots = rest[++i];
    else if (t === '--scale') a.scale = Number(rest[++i]);
    else if (t.startsWith('--')) throw new Error('unknown option ' + t);
    else a.out = t;
  }
  if (!a.out) throw new Error('usage: node tools/shots.js <outDir> [--file dist/cost-snake.html] [--viewports 1366x768,390x844]');
  return a;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => resolve(b)); }).on('error', reject);
  });
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const cdp = {
      send(method, params) {
        return new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej, method }); ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
      },
      close() { try { ws.close(); } catch (e) { /* already closed */ } },
    };
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        if (m.error) p.rej(new Error(p.method + ': ' + m.error.message)); else p.res(m.result);
      }
    };
    ws.onopen = () => resolve(cdp);
    ws.onerror = e => reject(new Error('websocket error'));
  });
}

// Runs in the page, before any game script. Collects rAF callbacks so the script can run them on a fake clock.
const PRELOAD = `
(() => {
  let q = [];
  window.__fake = 0;
  window.requestAnimationFrame = cb => { q.push(cb); return q.length; };
  window.cancelAnimationFrame = () => {};
  window.__step = n => {
    for (let i = 0; i < n; i++) {
      window.__fake += ${FRAME_MS};
      const run = q; q = [];
      for (const cb of run) cb(window.__fake);
    }
    return window.__fake;
  };
  window.__finishAnims = () => { for (const a of document.getAnimations()) { try { a.finish(); } catch (e) { /* infinite */ } } };
})();`;

// Page-side recipes. Each returns after leaving the page in the state to capture.
const RECIPES = {
  title: `(async () => {
    __step(30); __finishAnims(); __step(6); __finishAnims(); __step(2);
    return CS.state.current.screen;
  })()`,

  midplay: `(async () => {
    CS.main.newRun(7, 'quick');
    const s = CS.state.current;
    s.tutorial = null;
    __step(6);
    __finishAnims();
    const head = s.snake.segments[0], d = s.snake.dir;
    const dv = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] }[d] || [1, 0];
    const at = (ahead, side) => ({ col: head.col + dv[0] * ahead - dv[1] * side, row: head.row + dv[1] * ahead + dv[0] * side });
    CS.input.pushDir(d);
    __step(2);
    // tiny autopilot: stay clear of the walls and the ceiling zone so the run is still alive at the shot
    const G = CS.grid, V = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] };
    const top = Math.max(1, s.ceiling.row + 2);
    const inb = (x, y, m) => x >= m && x < G.cols - m && y >= top + m - 1 && y < G.rows - m;
    let cur = d, saving, waste, decoy;
    for (let f = 0; f < 120; f++) {
      const h = s.snake.segments[0];
      if (f === 100) {   // the three items go in for the last 20 frames, beside the head and not on its path
        const v = V[cur];
        const put = (ahead, side) => ({ col: h.col + v[0] * ahead - v[1] * side, row: h.row + v[1] * ahead + v[0] * side });
        const place = (kind, ahead, side) => { for (let k = ahead; k >= 2; k--) for (const sd of [side, -side]) { const c = put(k, sd); if (inb(c.col, c.row, 1) && !s.items.some(i => i.col === c.col && i.row === c.row)) return CS.entities.spawnItem(s, kind, { at: c }); } return null; };
        saving = place('savings_plan', 6, 2); waste = place('untagged', 5, -3); decoy = place('ri_spiky', 8, -2);
      }
      const v = V[cur];
      if (!inb(h.col + v[0] * 4, h.row + v[1] * 4, 1)) {
        const opts = (v[0] ? ['up', 'down'] : ['left', 'right']).filter(o => inb(h.col + V[o][0] * 6, h.row + V[o][1] * 6, 1));
        if (opts.length) { cur = opts[0]; CS.input.pushDir(cur); }
      }
      __step(1);
    }
    __finishAnims();
    return CS.state.current.screen + ' items=' + CS.state.current.items.length + ' saving/waste/decoy still there=' + [saving, waste, decoy].map(i => !!i && s.items.indexOf(i) >= 0).join('/') + ' len=' + CS.state.current.snake.segments.length;
  })()`,

  boss: `(async () => {
    CS.main.newRun(7, 'quick');
    const s = CS.state.current;
    s.tutorial = null;
    __step(4);
    CS.input.pushDir(s.snake.dir);
    __step(4);
    CS.rules.startMonth(s, 2);
    let n = 0;
    while (s.banner && n++ < 240) __step(1);
    __step(40);
    __finishAnims();
    return s.screen + ' boss=' + (s.boss ? s.boss.phase : 'none') + ' frames=' + n;
  })()`,

  invoice: `(async () => {
    CS.main.newRun(7, 'quick');
    const s = CS.state.current;
    s.tutorial = null;
    __step(4);
    CS.input.pushDir(s.snake.dir);
    __step(60);
    CS.rules.endMonth(s);
    __step(30);
    __finishAnims();
    __step(4);
    return CS.state.current.screen;
  })()`,

  results: `(async () => {
    CS.main.newRun(7, 'quick');
    const s = CS.state.current;
    s.tutorial = null;
    __step(4);
    CS.input.pushDir(s.snake.dir);
    __step(60);
    CS.rules.die(s, 'AUDIT FAILED', 'Forecast passed the ceiling.');
    let n = 0;
    while (CS.state.current.screen !== 'GAMEOVER' && n++ < 600) __step(1);
    __step(30);
    __finishAnims();
    __step(4);
    return CS.state.current.screen + ' frames=' + n;
  })()`,
};

function killOwnEdge(profileDir, rootPid) {
  // Only processes whose command line carries our unique user-data-dir. Never touches the user's own Edge.
  const marker = profileDir.replace(/'/g, "''");
  const ps = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${marker}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`;
  try { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'pipe' }); } catch (e) { /* nothing left */ }
}

async function main() {
  const args = parseArgs(process.argv);
  const outDir = path.resolve(args.out);
  const gameFile = path.resolve(args.file);
  if (!fs.existsSync(gameFile)) throw new Error('missing ' + gameFile + ' (run node build.js first)');
  if (!fs.existsSync(EDGE)) throw new Error('Edge not found at ' + EDGE);
  fs.mkdirSync(outDir, { recursive: true });
  const viewports = args.viewports.split(',').map(v => { const m = /^(\d+)x(\d+)$/.exec(v.trim()); if (!m) throw new Error('bad viewport ' + v); return { w: +m[1], h: +m[2], name: v.trim() }; });
  const shots = args.shots.split(',').map(s => s.trim()).filter(Boolean);
  for (const s of shots) if (!RECIPES[s]) throw new Error('unknown shot ' + s);

  const profile = path.join(os.tmpdir(), 'cost-snake-shots-' + crypto.randomBytes(6).toString('hex'));
  fs.mkdirSync(profile, { recursive: true });
  const child = spawn(EDGE, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu',
    '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank',
  ], { stdio: 'ignore', detached: false });
  child.on('error', e => { console.error('could not start Edge: ' + e.message); });

  let cdp = null, failed = 0;
  try {
    // --remote-debugging-port=0 picks a free port and writes it to <profile>/DevToolsActivePort.
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(150);
      try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]); } catch (e) { /* not yet */ }
    }
    if (!port) throw new Error('Edge did not report a debugging port');
    let target = null;
    for (let i = 0; i < 50 && !target; i++) {
      try { target = JSON.parse(await httpGet('http://127.0.0.1:' + port + '/json/list')).find(t => t.type === 'page'); } catch (e) { /* not yet */ }
      if (!target) await sleep(150);
    }
    if (!target) throw new Error('no page target');
    cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELOAD });

    const url = 'file:///' + gameFile.replace(/\\/g, '/');
    for (const vp of viewports) {
      const mobile = vp.w <= 480;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: args.scale, mobile });
      await cdp.send('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
      await cdp.send('Emulation.setEmitTouchEventsForMouse', mobile ? { enabled: true, configuration: 'mobile' } : { enabled: false });
      for (const shot of shots) {
        // fresh page and fresh storage per shot, so no shot depends on another
        await cdp.send('Page.navigate', { url: 'about:blank' });
        await sleep(100);
        await cdp.send('Page.navigate', { url });
        let ready = false;
        for (let i = 0; i < 100 && !ready; i++) {
          await sleep(100);
          const r = await cdp.send('Runtime.evaluate', { expression: 'typeof CS !== "undefined" && !!CS.main && !!CS.state && !!CS.state.current && typeof __step === "function"', returnByValue: true });
          ready = r.result.value === true;
        }
        if (!ready) { console.error('FAIL ' + vp.name + '-' + shot + ': game did not boot'); failed++; continue; }
        const r = await cdp.send('Runtime.evaluate', { expression: RECIPES[shot], awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) { console.error('FAIL ' + vp.name + '-' + shot + ': ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); failed++; continue; }
        await sleep(120);
        const png = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const file = path.join(outDir, vp.name + '-' + shot + '.png');
        fs.writeFileSync(file, Buffer.from(png.data, 'base64'));
        console.log('ok ' + vp.name + '-' + shot + '  (' + r.result.value + ')  ' + Math.round(fs.statSync(file).size / 1024) + ' KB');
      }
    }
  } finally {
    if (cdp) cdp.close();
    killOwnEdge(profile, child.pid);
    await sleep(500);
    for (let i = 0; i < 5; i++) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch (e) { await sleep(500); } }
  }
  if (failed) process.exitCode = 1;
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
