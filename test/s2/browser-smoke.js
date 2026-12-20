/* test/s2/browser-smoke.js — optional real-engine check (scratch, not part of the game).
 * Run:  node test/s2/browser-smoke.js   -> writes test/s2/browser-smoke.html, then open that file in Chrome/Edge.
 * The page re-evaluates src/js/04-audio.js once per sound with AudioContext swapped for an OfflineAudioContext, renders
 * 4 s, and shows peak / RMS / any console.error per sound in a table (also in window.__results as JSON).
 * It proves every recipe builds on a real Web Audio engine and renders non-silent, finite, non-clipping audio. */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/<\/script>/g, '<\\/script>');
const config = read('src/js/01-config.js');
const audio = read('src/js/04-audio.js');

const html = `<!doctype html><meta charset="utf-8"><title>S2 audio smoke</title>
<body style="font:14px monospace;background:#111;color:#ddd"><pre id="out">running...</pre>
<script>
const CONFIG_SRC = ${JSON.stringify(config)};
const AUDIO_SRC = ${JSON.stringify(audio)};
const NAMES = ['collect','spike','bigSpike','cleanup','riLock','riUnlock','sonnetLaunch','opusDeploy','opusActivate','agentExpire','denied','ceilingWarn','breach','audit','monthEnd','printTick','cashRegister','bossSpawn','bossHit','bossDefeat','victory','uiClick','uiToggle'];
(async () => {
  const results = [];
  const RealAC = window.AudioContext;
  window.CS = {};
  (0, eval)(CONFIG_SRC);
  for (const name of NAMES) {
    const errors = [];
    const origErr = console.error;
    console.error = (...a) => { errors.push(a.map(String).join(' ')); };
    let off = null;
    window.AudioContext = function () { off = new OfflineAudioContext(1, 48000 * 4, 48000); Object.defineProperty(off, 'currentTime', { get: () => 0.5 }); return off; };   // schedule at 0.5 s: a fresh compressor attenuates the first ~100 ms of an offline render
    delete window.CS.audio;
    (0, eval)(AUDIO_SRC);
    window.CS.audio.init();
    window.CS.audio.play(name);
    const buf = await off.startRendering();
    console.error = origErr;
    const d = buf.getChannelData(0);
    let peak = 0, sum = 0, nan = 0, last = 0;
    for (let i = 24000; i < d.length; i++) {
      const x = d[i];
      if (!isFinite(x)) { nan++; continue; }
      const a = Math.abs(x);
      if (a > peak) peak = a;
      if (a > 0.0005 && i >= 24000) last = i - 24000;
      sum += x * x;
    }
    results.push({ name, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / (d.length - 24000)).toFixed(4), audibleMs: Math.round(last / 48), nan, errors });
  }
  window.AudioContext = RealAC;
  window.__results = results;
  document.getElementById('out').textContent = JSON.stringify(results, null, 1).replace(/\\n\\s+/g, ' ').replace(/\\},/g, '},\\n');
})().catch(e => { document.getElementById('out').textContent = 'FAILED ' + (e && e.stack || e); });
</script>`;
fs.writeFileSync(path.join(__dirname, 'browser-smoke.html'), html);
console.log('wrote test/s2/browser-smoke.html');
