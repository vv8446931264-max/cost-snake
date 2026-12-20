// Zero-dependency build: src/ modules → dist/cost-snake.html. Run from the repo root: node build.js
const fs = require('fs'), path = require('path');
process.chdir(__dirname);
const read = p => fs.readFileSync(p, 'utf8');
const bundle = (dir, ext) => fs.readdirSync(dir).filter(f => f.endsWith(ext)).sort()
  .map(f => `/* ===== ${f} ===== */\n` + read(path.join(dir, f))).join('\n');
const shell = read('src/00-shell.html');
// ponytail: dropping whole-line comments and indentation keeps the bundle small; src/ keeps both. Not a minifier.
const BLOCK = /^[ \t]*\/\*[\s\S]*?\*\/[ \t]*\r?\n/gm, LINE = /^[ \t]*\/\/(?!\/).*\r?\n/gm;
const INDENT = /^[ \t]+/gm;   // leading indentation never changes how JS or CSS parses
const css = bundle('src/styles', '.css').replace(BLOCK, '').replace(INDENT, ''), js = bundle('src/js', '.js').replace(LINE, '').replace(BLOCK, '').replace(INDENT, '');
if (js.includes('</script>')) throw new Error('literal </script> found in JS; use <\\/script>');
// "Scan to play": the QR is encoded here at build time; only its modules ship, packed 1 bit each as base64 (~200 bytes; no QR library in the bundle).
const PUBLIC_URL = 'https://main.d3gos73hkkd4xi.amplifyapp.com/';   // the link presented; the GitHub Pages copy is a mirror
const qr = require('./tools/qr.js'), code = qr.encode(PUBLIC_URL);
const qrBits = Buffer.from(code.modules.flat().reduce((a, d, i) => { a[i >> 3] |= (d ? 1 : 0) << (7 - (i & 7)); return a; },
  new Uint8Array(Math.ceil(code.size ** 2 / 8)))).toString('base64');
const qrJs = `window.CS_QR = ${JSON.stringify({ url: PUBLIC_URL, size: code.size, bits: qrBits })};\n`;   // 1 bit per module
// also trailing "code; // note" comments, only when the note has no quote char (so never inside a string)
// A note may hold quotes when the code before it has balanced quotes (so the // is not inside a string).
const even = (str, q) => (str.split(q).length - 1) % 2 === 0;
const tidy = t => t.replace(/^(.*[;{},)])[ \t]+\/\/ .*$/gm, (m, code) => ['\'', '"', '`'].every(q => even(code, q)) ? code : m)
  .replace(/\{ \/\*[^*'"`]*\*\/ \}/g, '{}')   // empty catch blocks: "{ /* ignore */ }" -> "{}"
  .replace(/[ \t]+$/gm, '').replace(/\n{2,}/g, '\n')   // trailing spaces, blank lines
  // join a line ending in ; { or , to the next one (never after } or on a line holding //, so no ASI or comment change).
  // Safe only while no string spans lines: the bundle has no multi-line template literal, and the check below keeps it so.
  .replace(/^([^\n]*[;{,])\n/gm, (m, l) => l.includes('//') ? m : l);
if (js.split('\n').some(l => (l.split('`').length - 1) % 2)) throw new Error('multi-line template literal: the line join in tidy() is unsafe');
// CSS-only squeeze: outside quoted strings, drop whitespace around { } ; , and after ':' (never before ':' since
// "a :hover" differs from "a:hover", and never around + - so calc() keeps working).
function squeezeCss(src) {
  let out = '', q = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { out += c; if (c === q && src[i - 1] !== '\\') q = null; continue; }
    if (c === '"' || c === "'") { q = c; out += c; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }   // trailing comments (whole-line ones are gone already)
    if (/\s/.test(c)) {
      const prev = out[out.length - 1], next = src.slice(i).match(/\S/);
      if (!prev || '{};,:'.includes(prev) || (next && '{};,'.includes(next[0]))) continue;
      if (out[out.length - 1] !== ' ') out += ' ';
      continue;
    }
    if (c === '0' && src[i + 1] === '.' && !/[\d.\w]/.test(out[out.length - 1] || '')) continue;   // 0.5 -> .5
    out += c;
  }
  return out.replace(/;}/g, '}');
}
const out = shell.replace('<!-- @CSS -->', () => `<style>\n${squeezeCss(css)}\n</style>`)
                 .replace('<!-- @JS -->', () => `<script>\n${qrJs}${tidy(js)}\n</script>`);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/cost-snake.html', out);
if (fs.existsSync('deploy')) {                     // Cloud Run copy (see README "Hosting") + home-screen icons
  fs.writeFileSync('deploy/index.html', out);
  const icon = require('./tools/icon.js');
  [192, 512, 180].forEach(n => fs.writeFileSync(`deploy/icon-${n}.png`, icon.png(n)));
  fs.mkdirSync('docs', { recursive: true });      // GitHub Pages serves this folder
  ['index.html', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png'].forEach(f => fs.copyFileSync('deploy/' + f, 'docs/' + f));
}
const bytes = Buffer.byteLength(out);
console.log(`built dist/cost-snake.html (${bytes} bytes)`);
if (bytes >= 410000) console.error('WARNING: over the 410 KB budget');   // raised from 300 KB for learning + lesson films, then 410 KB for the receipt polish (gzip ~122 KB)
