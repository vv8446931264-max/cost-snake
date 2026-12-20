/* Assembles test/s3/harness.html: shell + all src styles + 00,01,03,06,07 + 12,13,14 + fixtures.js.
   node test/s3/build.js   then open test/s3/harness.html (file://) and drive it from the console: H.open('invoice') etc. */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const styles = fs.readdirSync(path.join(ROOT, 'src', 'styles')).filter(f => f.endsWith('.css')).sort();
const css = '<style>\n' + styles.map(f => read('src', 'styles', f)).join('\n') + '\n#frame{background:#0f1024}\n</style>';
const mods = ['00-namespace', '01-config', '03-state', '06-persistence', '07-content', '12-hud', '13-toast', '14-screens'];
const wrap = (name, src) => '<script>\n/* ' + name + ' */\n' + src.replace(/<\/script/gi, '<\/script') + '\n</script>';
const js = mods.map(n => wrap(n + '.js', read('src', 'js', n + '.js'))).join('\n') + '\n' + wrap('fixtures.js', fs.readFileSync(path.join(__dirname, 'fixtures.js'), 'utf8'));
const html = read('src', '00-shell.html').replace('<!-- @CSS -->', () => css).replace('<!-- @JS -->', () => js);
fs.writeFileSync(path.join(__dirname, 'harness.html'), html);
console.log('wrote test/s3/harness.html (' + html.length + ' bytes)');
