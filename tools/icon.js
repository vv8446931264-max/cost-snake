// Build-time app icon (PNG) for "Add to Home Screen": a snake on the dark board, drawn on a 16x16 grid and
// scaled up. Zero dependencies: raw RGBA rows + zlib (Node stdlib) + a hand-written CRC32.
'use strict';
const zlib = require('zlib');

const BG = [10, 10, 26], GRID = [24, 26, 48], BODY = [255, 159, 67], HEAD = [255, 196, 120], ITEM = [46, 204, 113];
// S-shaped snake (head last) and one green saving item, in 16x16 cells
const SNAKE = [[3, 4], [4, 4], [5, 4], [6, 4], [7, 4], [8, 4], [9, 4], [10, 4], [11, 4], [12, 4], [12, 5], [12, 6], [12, 7],
  [11, 7], [10, 7], [9, 7], [8, 7], [7, 7], [6, 7], [5, 7], [4, 7], [3, 7], [3, 8], [3, 9], [3, 10], [4, 10], [5, 10], [6, 10], [7, 10], [8, 10]];
const FOOD = [11, 10];

function crc32(buf) {
  let c, crc = 0xFFFFFFFF;
  for (const b of buf) { c = (crc ^ b) & 0xFF; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size) {
  const cell = size / 16, raw = Buffer.alloc(size * (size * 3 + 1));
  const colorAt = (x, y) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), fx = x / cell - cx, fy = y / cell - cy;
    const inset = fx > 0.08 && fx < 0.92 && fy > 0.08 && fy < 0.92;   // gap between segments
    const i = SNAKE.findIndex(([a, b]) => a === cx && b === cy);
    if (i >= 0 && inset) return i === SNAKE.length - 1 ? HEAD : BODY;
    if (cx === FOOD[0] && cy === FOOD[1] && fx > 0.18 && fx < 0.82 && fy > 0.18 && fy < 0.82) return ITEM;
    return (fx < 0.03 || fy < 0.03) ? GRID : BG;
  };
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);   // filter byte 0, then RGB
    for (let x = 0; x < size; x++) colorAt(x, y).forEach((v, k) => { raw[row + 1 + x * 3 + k] = v; });
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;   // 8-bit RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = { png };

if (require.main === module) {   // self-check: valid signature and the CRC of "IEND" matches the PNG spec value
  const p = png(32);
  console.assert(p.slice(1, 4).toString() === 'PNG', 'signature');
  console.assert(crc32(Buffer.from('IEND')) === 0xAE426082, 'crc32');
  console.log('icon ok', p.length, 'bytes');
}
