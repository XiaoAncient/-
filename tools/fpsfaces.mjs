// 第一人稱的加班回合：把原版的頭像（src/render/faces.js，小張的去背像素圖）拆成一格一格的顏色，寫成 demo/fps/ffaces.js，模型照著做出立體的頭。
// 用法：node tools/fpsfaces.mjs（faces.js 換了再跑一次）。不會用到原始照片
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { FACES } from '../src/render/faces.js';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// PNG（8 位元 RGBA 或 RGB、不交錯）→ { w, h, at(x, y) → [r, g, b, a] }
export function readPng(buf) {
  const parts = [];
  let w = 0;
  let h = 0;
  let n = 4;
  for (let i = 8; i < buf.length; ) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const d = buf.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0);
      h = d.readUInt32BE(4);
      if (d[8] !== 8 || (d[9] !== 6 && d[9] !== 2) || d[12]) throw new Error('看不懂的 PNG 格式');
      n = d[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') parts.push(d);
    i += len + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const px = new Uint8Array(w * h * n);
  const row = w * n;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x >= n ? px[y * row + x - n] : 0;
      const b = y ? px[(y - 1) * row + x] : 0;
      const c = x >= n && y ? px[(y - 1) * row + x - n] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const add = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  return { w, h, at: (x, y) => [0, 1, 2, 3].map((k) => (k < n ? px[y * row + x * n + k] : 255)) };
}

export function facesFile() {
  const out = {};
  for (const [id, f] of Object.entries(FACES)) {
    const url = f.ui ?? f.b ?? f.s;
    const { w, h, at } = readPng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    let s = '';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [r, g, b, a] = at(x, y);
      s += a < 110 ? '....' : [r, g, b].map((v) => Math.round(v / 17).toString(16)).join('') + ',';
    }
    out[id] = [w, h, s.replaceAll(',', '')];
  }
  return [
    '// 加班回合（彩蛋）的頭：一格一格的顏色（三個 16 進位數字，空的是 ...）。tools/fpsfaces.mjs 從 src/render/faces.js 產生，不要手動改',
    'export const PIXELS = {',
    ...Object.entries(out).map(([id, [w, h, s]]) => `  ${id}: [${w}, ${h}, '${s.replaceAll('....', '...')}'],`),
    '};',
    '',
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'tools', 'fpsfaces.mjs')) {
  fs.writeFileSync(path.join(ROOT, 'demo', 'fps', 'ffaces.js'), facesFile());
  console.log('寫好 demo/fps/ffaces.js');
}
