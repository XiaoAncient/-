// 貼圖：全部用程式畫（像素風，一張 32 × 32 點 = 1 公尺）。純計算，回傳 RGBA
import { hash2 } from '../../src/sim/rng.js';
import { TEX, TEX_COUNT } from './fgeo.js';

export const TEX_SIZE = 32;
const S = TEX_SIZE;

const mod = (a, n) => ((a % n) + n) % n;
const r = (x, y, s) => hash2(mod(x, S), mod(y, S), s);
// 會接起來的斑塊
const blot = (x, y, s, n) => {
  const g = S / n;
  const fx = x / n - Math.floor(x / n);
  const fy = y / n - Math.floor(y / n);
  const X = Math.floor(x / n);
  const Y = Math.floor(y / n);
  const v = (a, b) => hash2(mod(a, g), mod(b, g), s);
  const l = (a, b, t) => a + (b - a) * t * t * (3 - 2 * t);
  return l(l(v(X, Y), v(X + 1, Y), fx), l(v(X, Y + 1), v(X + 1, Y + 1), fx), fy);
};
const tone = (c, k) => [c[0] * k, c[1] * k, c[2] * k, 255];
const step = (v, n) => Math.floor(v * n) / n; // 分成幾階，才有像素圖的感覺
const noisy = (c, seed, n = 8, amp = 0.35) => (x, y) => tone(c, 1 - amp / 2 + amp * step(blot(x, y, seed, n) * 0.6 + r(x, y, seed + 1) * 0.4, 5));
const planks = (c, seed, w, vert) => (x, y) => {
  const a = vert ? x : y;
  const b = vert ? y : x;
  const k = Math.floor(a / w);
  if (a % w === 0 || mod(b + k * 13, S) === 0) return tone(c, 0.55);
  return tone(c, 0.82 + 0.16 * hash2(k, 0, seed) + 0.12 * step(hash2(k * 7 + (a % w), Math.floor(b / 5), seed + 1), 3));
};

const PAINT = {
  white: () => [255, 255, 255, 255],
  grass: noisy([74, 92, 52], 11, 8, 0.45),
  dirt: noisy([104, 84, 60], 21, 8, 0.4),
  gravel: noisy([122, 118, 108], 31, 4, 0.5),
  wood: planks([128, 94, 62], 41, 8, false),
  concrete: noisy([128, 128, 124], 51, 16, 0.16),
  water: noisy([58, 82, 88], 61, 8, 0.3),
  rail: (x, y) => (y % 16 < 6 ? planks([92, 72, 54], 71, 6, false)(x, y) : noisy([108, 104, 98], 72, 4, 0.5)(x, y)),
  plank: planks([122, 96, 68], 81, 8, true),
  asphalt: noisy([70, 72, 74], 91, 4, 0.25),
  wall: (x, y) => (y % 16 === 0 || (x + (Math.floor(y / 16) % 2) * 16) % 32 === 0 ? tone([150, 146, 134], 0.72) : noisy([156, 152, 140], 101, 16, 0.18)(x, y)),
  woodwall: planks([112, 84, 60], 111, 8, false),
  roof: (x, y) => (x % 8 === 0 ? tone([84, 74, 72], 0.6) : noisy([92, 80, 78], 121, 8, 0.25)(x, y)),
  bark: (x, y) => tone([86, 66, 48], 0.65 + 0.45 * step(hash2(x >> 1, y >> 3, 131), 4)),
  leaves: (x, y) => (r(x >> 1, y >> 1, 141) < 0.2 ? [0, 0, 0, 0] : tone([70, 100, 50], 0.6 + 0.6 * step(r(x >> 1, y >> 1, 142), 4))),
  needles: (x, y) => tone([48, 74, 50], 0.62 + 0.55 * step(hash2(x >> 1, y >> 2, 151) * 0.7 + blot(x, y, 152, 8) * 0.3, 5)),
  rock: noisy([124, 124, 120], 161, 8, 0.45),
  crate: (x, y) => (x < 3 || y < 3 || x > 28 || y > 28 || Math.abs(x - y) < 2 ? tone([140, 106, 66], 0.95) : planks([120, 90, 56], 171, 7, false)(x, y)),
  metal: (x, y) => (x % 16 === 0 || y % 16 === 0 ? tone([120, 122, 126], 0.65) : noisy([124, 126, 130], 181, 16, 0.22)(x, y)),
  sandbag: (x, y) => {
    const row = Math.floor(y / 8);
    const u = mod(x + row * 8, 16);
    return y % 8 === 0 || u === 0 ? tone([140, 122, 86], 0.5) : tone([150, 132, 94], 0.85 + 0.2 * r(x, y, 191) - (y % 8 > 5 ? 0.15 : 0));
  },
  door: (x, y) => (x < 2 || x > 29 || y % 16 < 2 ? tone([96, 66, 44], 0.75) : planks([116, 80, 52], 201, 6, true)(x, y)),
  tuft: (x, y) => {
    const blade = Math.floor(x / 3);
    const top = 6 + hash2(blade, 0, 211) * 20;
    return x % 3 === 2 || y < top ? [74, 92, 52, 0] : tone([92, 116, 62], 0.7 + 0.35 * (1 - y / S) + 0.15 * hash2(blade, 1, 212));
  },
  cloth: noisy([190, 190, 190], 221, 4, 0.25),
};

export function paintAll() {
  const out = new Uint8Array(S * S * 4 * TEX_COUNT);
  for (const [name, layer] of Object.entries(TEX)) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const c = PAINT[name](x, y);
        const i = (layer * S * S + y * S + x) * 4;
        for (let k = 0; k < 4; k++) out[i + k] = Math.max(0, Math.min(255, Math.round(c[k])));
      }
    }
  }
  return out;
}
