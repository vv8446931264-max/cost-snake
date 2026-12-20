/* Assembles test/s5/harness.html: inlines src/styles/00-tokens.css and src/js/{00,01,02,03,05,15,17} into harness.template.html.
   node test/s5/build-harness.js */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const modules = ['00-namespace', '01-config', '02-rng', '03-state', '05-input', '15-share-card', '17-debug'];
const css = '<style>\n' + read('src', 'styles', '00-tokens.css') + '\n</style>';
const js = modules.map(n => '<script>\n/* ' + n + '.js */\n' + read('src', 'js', n + '.js').replace(/<\/script/gi, '<\\/script') + '\n</script>').join('\n');

// Function replacers: the sources contain "$'" and "$&", which String.replace would otherwise expand.
const html = fs.readFileSync(path.join(__dirname, 'harness.template.html'), 'utf8')
  .replace('<!-- @CSS -->', () => css)
  .replace('<!-- @JS -->', () => js);

fs.writeFileSync(path.join(__dirname, 'harness.html'), html);
console.log('wrote test/s5/harness.html (' + html.length + ' bytes)');
