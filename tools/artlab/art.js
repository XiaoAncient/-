// 火車模式的美術實驗（還沒進遊戲）：共用的畫法（材質、車廂、燈光）。各個畫面在 train.js、drive.js、routemap.js。
// 內部解析度和遊戲一樣（640×360、一格 16 像素），再整數倍放大。和現在的畫法比多了：
// 色階（暗的偏冷、亮的偏暖）、光從左上方來的立體感、投影、牆腳的陰影、木紋、鉚釘、鏽、傍晚的燈光、煙。
import { hash2 } from '/src/sim/rng.js';
import { WEAPON_ART } from '/src/render/sprites.js';

export const W = 640;
export const H = 360;
export const OUT = '#0c0c0e';

// ---------- 顏色 ----------
export const cache = new Map();
export function rgb(c) {
  let v = cache.get(c);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    v = [n >> 16, (n >> 8) & 255, n & 255];
    cache.set(c, v);
  }
  return v;
}
export function mix(a, b, t) {
  const A = rgb(a);
  const B = rgb(b);
  return '#' + [0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0')).join('');
}
export const COOL = '#161a30';
export const WARM = '#f6e6b4';
// 由暗到亮的色階：暗的偏冷（藍紫）、亮的偏暖（黃）
export function ramp(base, n = 5, dark = 0.62, light = 0.4) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const k = (i - (n - 1) / 2) / ((n - 1) / 2);
    out.push(k < 0 ? mix(base, COOL, -k * dark) : mix(base, WARM, k * light));
  }
  return out;
}
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const LX = -0.48;
export const LY = -0.58;
export const LZ = 0.66; // 光從左上方來

export function vnoise(x, y, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s);
  const b = hash2(xi + 1, yi, s);
  const c = hash2(xi, yi + 1, s);
  const d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
export const fbm = (x, y, s) => vnoise(x, y, s) * 0.6 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.1;

export class Buf {
  constructor(w, h, data) {
    this.w = w;
    this.h = h;
    this.d = data ?? new Uint8ClampedArray(w * h * 4);
  }
  in(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  set(x, y, c) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.in(x, y)) return;
    const v = rgb(c);
    const i = (y * this.w + x) * 4;
    this.d[i] = v[0];
    this.d[i + 1] = v[1];
    this.d[i + 2] = v[2];
    this.d[i + 3] = 255;
  }
  blend(x, y, c, a) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.in(x, y) || a <= 0) return;
    const v = rgb(c);
    const i = (y * this.w + x) * 4;
    const d = this.d;
    if (d[i + 3] === 0) {
      d[i] = v[0];
      d[i + 1] = v[1];
      d[i + 2] = v[2];
      d[i + 3] = Math.round(a * 255);
      return;
    }
    d[i] = d[i] + (v[0] - d[i]) * a;
    d[i + 1] = d[i + 1] + (v[1] - d[i + 1]) * a;
    d[i + 2] = d[i + 2] + (v[2] - d[i + 2]) * a;
  }
  has(x, y) {
    return this.in(x, y) && this.d[(y * this.w + x) * 4 + 3] > 0;
  }
  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  rectA(x, y, w, h, c, a) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.blend(x + i, y + j, c, a);
  }
  // 平面的方塊：上、左亮一階，下、右暗一階
  bevel(x, y, w, h, rm, mid = 2) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        let k = mid;
        if (j === 0 || i === 0) k = mid + 1;
        if (j === h - 1 || i === w - 1) k = mid - 1;
        this.set(x + i, y + j, rm[clamp(k, 0, rm.length - 1)]);
      }
    }
  }
  // 球面打光的橢圓（lump：邊緣毛毛的）
  shade(cx, cy, rx, ry, rm, bias = 0, lump = 0, seed = 0) {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        let dd = nx * nx + ny * ny;
        if (lump) dd += (hash2(x, y, seed) - 0.5) * lump;
        if (dd > 1) continue;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const l = nx * LX + ny * LY + nz * LZ;
        const t = clamp((l + 0.35) / 1.35 + bias + (bayer(x, y) - 0.5) * 0.2, 0, 0.999);
        this.set(x, y, rm[Math.floor(t * rm.length)]);
      }
    }
  }
  // 有粗細的線段：朝光的那一邊亮
  bar(x0, y0, x1, y1, wd, rm) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = Math.hypot(dx, dy) || 1;
    const ux = dx / L;
    const uy = dy / L;
    const nx = -uy;
    const ny = ux;
    const sign = nx * LX + ny * LY >= 0 ? 1 : -1;
    const r = wd / 2 + 1;
    for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.ceil(Math.max(y0, y1) + r); y++) {
      for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.ceil(Math.max(x0, x1) + r); x++) {
        const px = x + 0.5 - x0;
        const py = y + 0.5 - y0;
        const t = px * ux + py * uy;
        if (t < 0 || t > L) continue;
        const s = px * nx + py * ny;
        if (Math.abs(s) > wd / 2) continue;
        const k = (s / (wd / 2)) * sign;
        this.set(x, y, rm[clamp(Math.round((rm.length - 1) * (0.5 + k * 0.5) + (bayer(x, y) - 0.5) * 0.6), 0, rm.length - 1)]);
      }
    }
  }
  // 自動描邊：透明像素貼著有顏色的像素就塗上外框色
  outline(c) {
    const src = this.d.slice();
    const at = (x, y) => this.in(x, y) && src[(y * this.w + x) * 4 + 3] > 0;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (at(x, y)) continue;
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) this.set(x, y, c);
      }
    }
  }
  toCanvas() {
    const cv = document.createElement('canvas');
    cv.width = this.w;
    cv.height = this.h;
    const g = cv.getContext('2d');
    const img = g.createImageData(this.w, this.h);
    img.data.set(this.d);
    g.putImageData(img, 0, 0);
    return cv;
  }
}

// ---------- 材質 ----------
export const GRASS = ['#1b2316', '#212a1a', '#262f1e', '#2d3826', '#34402b', '#3c4930', '#465538'];
export const DIRT = ['#2a2219', '#332a1f', '#3c3125', '#463a2c', '#524434'];
export const BALLAST = ['#22201d', '#2b2925', '#35322d', '#3f3c36', '#4a4640', '#57524b', '#666058'];
export const WOOD = ramp('#4a3624', 6);
export const PLANK = ramp('#5e4430', 6, 0.6, 0.32);
export const OX = ramp('#5c2f25', 6); // 生活車廂：暗紅色的鐵皮
export const STEEL = ramp('#4b4f53', 6);
export const GREEN = ramp('#22402f', 7, 0.7, 0.32);
export const BLACK = ramp('#2a2c30', 6);
export const BRASS = ramp('#9a7434', 5);
export const BURLAP = ramp('#6a5f48', 5);
export const OLIVE = ramp('#4a5230', 5);
export const CONC = ramp('#4a4b47', 7);
export const ROOF = ramp('#353b44', 6);
export const GLASS = ['#121c22', '#1f2e38', '#2f4a56', '#6a8a94'];
export const COAL = ['#060607', '#0c0d0f', '#141518', '#1c1e22', '#282b31', '#454a52'];
export const SMOKE = ['#4a4c50', '#5e6166', '#75797e', '#8e9296', '#a8abae'];
export const BLOOD = ['#2a0a0a', '#4a1212', '#6a1c18'];

// ---------- 地面 ----------
export function grass(b, x0, y0, x1, y1) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const dn = fbm(x / 40, y / 40, 77);
      if (dn > 0.7 || (dn > 0.67 && bayer(x, y) < (dn - 0.67) / 0.03)) {
        const v = 2 + (fbm(x / 9, y / 9, 79) - 0.5) * 3 + (hash2(x, y, 9) - 0.5) * 1.2;
        b.set(x, y, DIRT[clamp(Math.round(v), 0, 4)]);
        continue;
      }
      const n = fbm(x / 26, y / 26, 5);
      const v = 0.6 + n * 4.2 + (hash2(x, y, 9) - 0.5) * 1.3 + (bayer(x, y) - 0.5) * 0.9;
      b.set(x, y, GRASS[clamp(Math.round(v), 0, 6)]);
    }
  }
  const area = (x1 - x0) * (y1 - y0);
  for (let i = 0; i < area / 55; i++) {
    const x = x0 + Math.floor(hash2(i, 1, 31) * (x1 - x0));
    const y = y0 + 2 + Math.floor(hash2(i, 2, 31) * (y1 - y0 - 2));
    if (fbm(x / 40, y / 40, 77) > 0.67) continue;
    b.set(x, y, GRASS[0]);
    b.set(x + 1, y, GRASS[1]);
    b.set(x - 1, y - 1, GRASS[5]);
    b.set(x, y - 2, GRASS[6]);
    b.set(x + 1, y - 1, GRASS[5]);
    if (hash2(i, 3, 31) < 0.3) b.set(x + 2, y - 2, GRASS[6]);
  }
  for (let i = 0; i < area / 1400; i++) {
    const x = x0 + Math.floor(hash2(i, 4, 33) * (x1 - x0));
    const y = y0 + Math.floor(hash2(i, 5, 33) * (y1 - y0));
    const c = hash2(i, 6, 33) < 0.5 ? '#c8c0a0' : '#c0a04a';
    b.set(x, y, c);
    b.set(x + 1, y + 1, GRASS[1]);
  }
}

export function ballast(b, x0, y0, x1, y1) {
  for (let y = y0; y < y1; y++) {
    const dy = Math.min(y - y0, y1 - 1 - y);
    for (let x = x0; x < x1; x++) {
      if (dy < 3 && bayer(x, y) < (3 - dy) / 3.5) continue; // 邊緣和草地混在一起
      let v = 2.4 + (fbm(x / 14, y / 14, 13) - 0.5) * 2 + (hash2(x, y, 17) - 0.5) * 1.6;
      if (dy < 7) v -= (7 - dy) * 0.25;
      b.set(x, y, BALLAST[clamp(Math.round(v), 0, 6)]);
    }
  }
  const area = (x1 - x0) * (y1 - y0);
  for (let i = 0; i < area / 7; i++) {
    const x = x0 + Math.floor(hash2(i, 1, 19) * (x1 - x0));
    const y = y0 + 3 + Math.floor(hash2(i, 2, 19) * (y1 - y0 - 6));
    const s = hash2(i, 3, 19) < 0.5 ? 2 : 3;
    const tone = 3 + Math.floor(hash2(i, 4, 19) * 3);
    b.rect(x, y, s, 2, BALLAST[tone]);
    b.set(x, y, BALLAST[Math.min(6, tone + 1)]);
    b.set(x + s - 1, y + 1, BALLAST[tone - 2]);
  }
}

// ties：枕木（行駛中先畫枕木、糊掉，再畫不會糊的鋼軌）
export function track(b, x0, x1, cy, ties = true, rails = true) {
  const half = 40;
  for (let sx = x0; ties && sx < x1; sx += 11) {
    const tone = hash2(sx, 0, 41) < 0.4 ? 1 : 2;
    for (let y = cy - half; y < cy + half; y++) {
      for (let i = 0; i < 4; i++) {
        let k = tone;
        if (i === 0) k++;
        if (i === 3) k--;
        const g = vnoise(i * 3 + sx, y / 5, 43);
        if (g > 0.72) k--;
        else if (g < 0.2) k++;
        if (y === cy - half || y === cy + half - 1) k = 0;
        b.set(sx + i, y, WOOD[clamp(k, 0, 5)]);
      }
      b.blend(sx + 4, y + 1, '#000000', 0.4);
    }
    if (hash2(sx, 1, 41) < 0.45) {
      const yy = cy - half + 4 + Math.floor(hash2(sx, 2, 41) * 50);
      for (let k = 0; k < 7; k++) b.set(sx + 1 + (k >> 2), yy + k, WOOD[0]);
    }
  }
  for (const ry of rails ? [cy - 27, cy + 25] : []) {
    for (let sx = x0; ties && sx < x1; sx += 11) {
      b.rect(sx - 1, ry - 1, 6, 5, '#34363a');
      b.set(sx, ry - 1, '#6a6d72');
      b.set(sx + 3, ry + 3, '#6a6d72');
    }
    for (let x = x0; x < x1; x++) {
      b.set(x, ry, hash2(x, ry, 45) < 0.1 ? '#c2c8ce' : '#a3aab2');
      b.set(x, ry + 1, '#626870');
      b.set(x, ry + 2, '#33373c');
      b.blend(x, ry + 3, '#000000', 0.45);
    }
  }
}

// ---------- 車站 ----------
export function roof(b, x0, y0, x1, y1) {
  for (let y = y0; y < y1 - 4; y++) {
    const r = Math.floor((y - y0) / 6);
    const ry = (y - y0) % 6;
    for (let x = x0; x < x1; x++) {
      const ox = x - x0 + (r & 1) * 5;
      const tx = Math.floor(ox / 10);
      const rx = ox % 10;
      let k = 3 + (hash2(tx, r, 71) - 0.5) * 1.5;
      if (ry === 0) k += 1.2;
      if (ry >= 4) k -= 1.2;
      if (rx === 0) k -= 1.5;
      k += (hash2(x, y, 73) - 0.5) * 0.6;
      if (fbm(x / 14, y / 14, 75) > 0.7) {
        b.set(x, y, mix(ROOF[clamp(Math.round(k), 0, 5)], '#3e4a2a', 0.45)); // 青苔
        continue;
      }
      b.set(x, y, ROOF[clamp(Math.round(k), 0, 5)]);
    }
  }
  for (let x = x0; x < x1; x++) {
    b.set(x, y1 - 4, '#1a1c1f');
    b.set(x, y1 - 3, '#5a6068');
    b.set(x, y1 - 2, '#3a3f45');
    b.set(x, y1 - 1, OUT);
    for (let i = 0; i < 7; i++) b.blend(x + 3, y1 + i, '#000000', 0.42 * (1 - i / 7));
  }
}

export function platform(b, x0, x1, y0) {
  // 水泥板（y0～y0+56）、黃色導盲磚（+56～+63）、月台邊（+64～+71）、月台側面的陰影（+72～+79）
  for (let y = y0; y < y0 + 56; y++) {
    for (let x = x0; x < x1; x++) {
      const sx = Math.floor((x - x0) / 40);
      const sy = Math.floor((y - y0) / 24);
      let k = 3 + (hash2(sx, sy, 61) - 0.5) * 1.2 + (fbm(x / 10, y / 10, 63) - 0.5) * 1.8 + (hash2(x, y, 65) - 0.5) * 0.9 + (bayer(x, y) - 0.5) * 0.6;
      if (fbm(x / 18, y / 18, 67) > 0.66) k -= 1.3;
      const mx = (x - x0) % 40;
      const my = (y - y0) % 24;
      if (mx === 0 || my === 0) k = 1;
      else if (mx === 1 || my === 1) k += 0.8;
      b.set(x, y, CONC[clamp(Math.round(k), 0, 6)]);
    }
  }
  for (let x = x0; x < x1; x++) {
    for (let j = 0; j < 8; j++) {
      const dot = (x % 4 === 1 || x % 4 === 2) && (j === 2 || j === 5);
      b.set(x, y0 + 56 + j, dot ? '#d8b448' : j === 0 ? '#8a6c22' : j === 7 ? '#7a5e1c' : '#b8942e');
    }
    const curb = [CONC[6], CONC[5], CONC[5], CONC[4], CONC[4], CONC[4], CONC[3], CONC[1]];
    for (let j = 0; j < 8; j++) b.set(x, y0 + 64 + j, (x % 48 === 0 && j > 0) ? CONC[1] : curb[j]);
    for (let j = 0; j < 8; j++) b.set(x, y0 + 72 + j, mix('#141514', CONC[1], j / 10));
  }
  // 月台的尾巴：斜坡
  for (let y = y0; y < y0 + 80; y++) {
    for (let x = x1; x < x1 + 12; x++) {
      if ((x - x1) > (y - y0) * 0.6 + 3) continue;
      b.set(x, y, CONC[clamp(2 - Math.floor((x - x1) / 5) + (hash2(x, y, 69) < 0.2 ? 1 : 0), 0, 6)]);
    }
  }
}

export function crate(b, x, y, w, h, rm = PLANK) {
  b.rectA(x + 2, y + 3, w, h, '#000000', 0.4);
  b.rect(x, y, w, h, OUT);
  b.bevel(x + 1, y + 1, w - 2, h - 2, rm, 3);
  for (let j = y + 3; j < y + h - 2; j += 3) for (let i = x + 2; i < x + w - 2; i++) b.set(i, j, rm[1]);
  b.bar(x + 2, y + h - 3, x + w - 3, y + 2, 2, rm);
  b.set(x + 2, y + 2, '#9a9a96');
  b.set(x + w - 3, y + h - 3, '#9a9a96');
}

export function barrel(b, cx, cy, r, rm) {
  for (let i = 0; i < 4; i++) b.shade(cx + 2 + i * 0, cy + 3, r, r, ['#000000'], 0); // 先畫投影的位置
  b.shade(cx + 2, cy + 3, r, r, [mix(BALLAST[1], '#000000', 0.5)]);
  b.shade(cx, cy, r + 0.6, r + 0.6, [OUT]);
  b.shade(cx, cy, r, r, rm);
  for (let a = 0; a < 40; a++) {
    const t = (a / 40) * Math.PI * 2;
    b.set(cx + Math.cos(t) * (r - 1.2), cy + Math.sin(t) * (r - 1.2), rm[1]);
    b.set(cx + Math.cos(t) * (r * 0.55), cy + Math.sin(t) * (r * 0.55), rm[1]);
  }
  b.set(cx + r * 0.3, cy - r * 0.3, OUT);
}

export function bush(b, cx, cy, r, seed) {
  const L = ramp('#34452a', 6, 0.7, 0.35);
  b.shade(cx + 3, cy + 4, r, r * 0.9, ['#0e120c'], 0, 0.5, seed);
  for (let i = 0; i < 6; i++) {
    const a = hash2(i, seed, 3) * Math.PI * 2;
    const d = r * 0.45 * hash2(i, seed, 4);
    b.shade(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 0.62, r * 0.6, L, 0, 0.6, seed + i);
  }
  for (let i = 0; i < r * 3; i++) {
    const x = cx + (hash2(i, seed, 5) - 0.5) * r * 1.4;
    const y = cy + (hash2(i, seed, 6) - 0.5) * r * 1.4;
    if (x < cx && y < cy) b.set(x, y, L[5]);
  }
}

export function lampPost(b, x, y) {
  b.rectA(x + 1, y + 1, 9, 2, '#000000', 0.4);
  b.rect(x - 1, y - 1, 3, 3, OUT);
  b.set(x, y, STEEL[2]);
  b.bar(x, y, x + 7, y - 6, 2, BLACK);
  b.shade(x + 8, y - 7, 3.4, 3.4, [OUT]);
  b.shade(x + 8, y - 7, 2.6, 2.6, ['#a89a6a', '#d8c890', '#f4e8b8', '#fff6d8']);
}

export function bench(b, x, y, w) {
  b.rectA(x + 2, y + 3, w, 9, '#000000', 0.35);
  b.rect(x + 2, y - 1, 2, 11, OUT);
  b.rect(x + w - 4, y - 1, 2, 11, OUT);
  for (let s = 0; s < 3; s++) {
    b.rect(x - 1, y + s * 3 - 1, w + 2, 4, OUT);
  }
  for (let s = 0; s < 3; s++) b.bevel(x, y + s * 3, w, 2, PLANK, 3);
}

export function sign(b, x, y, w, h) {
  b.rectA(x + 3, y + 4, w, h, '#000000', 0.4);
  b.rect(x - 1, y - 1, w + 2, h + 2, OUT);
  b.bevel(x, y, w, h, ramp('#2a4a72', 5), 2);
  b.rect(x + 1, y + h - 2, w - 2, 1, '#e8e4d8');
}

export function waterTower(b, cx, cy, r) {
  b.shade(cx + 6, cy + 8, r, r, ['#000000'].map((c) => mix(c, GRASS[1], 0.35)));
  b.shade(cx, cy, r + 1, r + 1, [OUT]);
  const n = 28;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy) / r;
      if (d > 1) continue;
      // 圓錐形的屋頂：法線往外斜
      const nx = (dx / (d * r || 1)) * 0.7;
      const ny = (dy / (d * r || 1)) * 0.7;
      const l = nx * LX + ny * LY + 0.72 * LZ;
      let k = (l + 0.2) * 3.4 + (bayer(x, y) - 0.5) * 0.7;
      const a = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
      const f = (a * n) % 1;
      if (f < 0.1 && d > 0.15) k -= 1.2;
      if (d > 0.9) k -= 1;
      b.set(x, y, WOOD[clamp(Math.round(k), 0, 5)]);
    }
  }
  b.shade(cx, cy, 3.4, 3.4, BLACK);
  // 出水管（收起來的）
  b.bar(cx - 4, cy + r - 2, cx - 12, cy + r + 34, 4, STEEL);
  b.shade(cx - 12, cy + r + 35, 2.4, 2.4, BLACK);
}

// ---------- 車廂 ----------
// 橫的牆（車廂的上下兩邊）：一格厚，鐵皮、接縫、鉚釘、鏽；wins：窗戶
export function sideWall(b, x0, x1, y, rm, wins = []) {
  for (let x = x0; x < x1; x++) {
    const px = x - x0;
    for (let r = 0; r < 16; r++) {
      if (r === 0 || r === 15) {
        b.set(x, y + r, OUT);
        continue;
      }
      let k = r === 1 ? 5 : r === 2 ? 4 : r >= 13 ? 1 : r === 12 ? 2 : 3;
      const seam = ((px % 24) + 24) % 24;
      if (r > 2 && r < 13) {
        if (seam === 0) k = 1;
        else if (seam === 1) k = 4;
        if ((r === 4 || r === 11) && (seam === 4 || seam === 21)) {
          b.set(x, y + r, rm[5]);
          continue;
        }
        if ((r === 5 || r === 12) && (seam === 4 || seam === 21)) k = 1;
        if (fbm(x / 6, (y + r) / 6, 81) > 0.66) k -= 1;
        if (hash2(x, y + r, 83) < 0.05) k -= 1;
      }
      b.set(x, y + r, rm[clamp(k, 0, 5)]);
    }
  }
  for (const w of wins) windowAt(b, x0 + w.x, y, w.w, w.kind, rm);
}

export function windowAt(b, x, y, w, kind, rm) {
  for (let i = 0; i < w; i++) {
    for (let r = 3; r <= 12; r++) {
      const edge = i === 0 || i === w - 1 || r === 3 || r === 12;
      if (edge) {
        b.set(x + i, y + r, r === 3 || i === 0 ? rm[0] : rm[4]); // 凹進去：上、左暗，下、右亮
        continue;
      }
      let c;
      if (kind === 'glass') {
        const diag = (i + r) % 11;
        c = diag === 0 || diag === 1 ? GLASS[3] : r < 6 ? GLASS[1] : GLASS[2];
      } else if (kind === 'broken') {
        c = i < 3 || r > 10 || hash2(x + i, r, 85) < 0.12 ? GLASS[2] : GLASS[0];
        if (hash2(x + i, r, 86) < 0.06) c = GLASS[3];
      } else if (kind === 'shutter') {
        c = r % 2 === 0 ? STEEL[4] : STEEL[1];
      } else c = GLASS[0];
      b.set(x + i, y + r, c);
    }
  }
  if (kind === 'boards') {
    // 釘上去的木板（直的，跨過窗戶）＋一片斜的
    const n = Math.max(2, Math.floor(w / 7));
    for (let p = 0; p < n; p++) {
      const bx = x + 2 + Math.floor((p * (w - 6)) / (n - 1));
      b.rect(bx - 1, y + 1, 6, 14, OUT);
      b.bevel(bx, y + 2, 4, 12, PLANK, 3);
      b.set(bx + 1, y + 3, '#a8a8a2');
      b.set(bx + 1, y + 12, '#a8a8a2');
    }
    b.bar(x + 1, y + 11, x + w - 2, y + 5, 3, PLANK);
  }
}

// 直的牆（車廂的頭尾）：door = [y0, y1] 門口
export function endWall(b, x, y0, y1, rm, door = null) {
  for (let y = y0; y < y1; y++) {
    if (door && y >= door[0] && y < door[1]) continue;
    for (let c = 0; c < 16; c++) {
      if (c === 0 || c === 15 || y === y0 || y === y1 - 1) {
        b.set(x + c, y, OUT);
        continue;
      }
      let k = c === 1 ? 5 : c === 2 ? 4 : c >= 13 ? 1 : c === 12 ? 2 : 3;
      if (fbm((x + c) / 6, y / 6, 87) > 0.68) k -= 1;
      if ((c === 4 || c === 11) && (y - y0) % 10 === 5) k = 5;
      b.set(x + c, y, rm[clamp(k, 0, 5)]);
    }
  }
  if (door) {
    for (let c = 0; c < 16; c++) {
      b.set(x + c, door[0] - 1, OUT);
      b.set(x + c, door[1], OUT);
    }
    diamondPlate(b, x, door[0], 16, door[1] - door[0]);
    // 滑門收在牆裡面，露出一截
    b.rect(x + 5, door[0] - 3, 6, 4, OUT);
    b.bevel(x + 6, door[0] - 2, 4, 3, rm, 2);
  }
}

export function diamondPlate(b, x, y, w, h) {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const X = x + i;
      const Y = y + j;
      let c = STEEL[2];
      if ((X + Y * 2) % 6 === 0 && Y % 3 === 0) c = STEEL[5];
      else if ((X + Y * 2) % 6 === 1 && Y % 3 === 0) c = STEEL[0];
      else if (hash2(X, Y, 89) < 0.08) c = STEEL[1];
      b.set(X, Y, c);
    }
  }
}

// 木地板（直的木板：沿著車廂）
export function woodFloor(b, x0, y0, x1, y1, rm, seed) {
  const mid = (y0 + y1) / 2;
  for (let y = y0; y < y1; y++) {
    const row = Math.floor((y - y0) / 4);
    const ry = (y - y0) % 4;
    const rowTone = 2 + (hash2(row, 0, seed) < 0.35 ? 1 : 0) - (hash2(row, 1, seed) < 0.2 ? 1 : 0);
    for (let x = x0; x < x1; x++) {
      const ox = x + row * 17;
      const seg = Math.floor(ox / 46);
      let k = rowTone + (hash2(seg, row, seed + 1) < 0.3 ? -1 : 0);
      if (ry === 3) k = 0;
      else if (ox % 46 === 0) k = 0;
      else {
        if (ry === 0) k += 1;
        const g = vnoise(x / 7 + row * 13, y * 0.9, seed + 2);
        if (g > 0.74) k -= 1;
        else if (g < 0.16) k += 1;
        if (Math.abs(y - mid) < 9 && hash2(x, y, seed + 3) < 0.25) k += 1; // 中間被踩得比較亮
        if (ox % 46 === 1 && ry === 1) {
          b.set(x, y, '#8a8a86');
          continue;
        }
      }
      b.set(x, y, rm[clamp(k, 0, 5)]);
    }
  }
}

// 牆腳的陰影（光從左上方來：上面的牆、左邊的牆投在地板上）
export function aoBelow(b, x0, x1, y, n = 5, a = 0.5) {
  for (let i = 0; i < n; i++) for (let x = x0; x < x1; x++) b.blend(x, y + i, '#05060a', a * (1 - i / n));
}
export function aoRight(b, x, y0, y1, n = 4, a = 0.4) {
  for (let i = 0; i < n; i++) for (let y = y0; y < y1; y++) b.blend(x + i, y, '#05060a', a * (1 - i / n));
}

export function bed(b, x, y, w, h) {
  b.rectA(x + 2, y + 2, w, h, '#000000', 0.35);
  b.rect(x - 1, y - 1, w + 2, h + 2, OUT);
  b.bevel(x, y, w, h, WOOD, 2);
  b.bevel(x + 1, y + 1, w - 2, h - 2, ramp('#4a5560', 5), 2); // 床墊
  b.shade(x + 5, y + h / 2, 3.2, h / 2 - 2, ramp('#c8c4b4', 5)); // 枕頭
  const BL = ramp('#7a2e28', 6);
  for (let j = 1; j < h - 1; j++) {
    for (let i = 10; i < w - 1; i++) {
      let k = 3;
      if (j === 1) k = 4;
      if (j === h - 2) k = 1;
      if ((i + j * 2) % 9 === 0) k -= 1; // 皺褶
      if (i % 8 === 4 || j === Math.floor(h / 2)) k = Math.max(0, k - 1); // 格子花紋
      b.set(x + i, y + j, BL[clamp(k, 0, 5)]);
    }
  }
}

export function workbench(b, x, y, w, h) {
  b.rectA(x + 2, y + 3, w, h, '#000000', 0.4);
  b.rect(x - 1, y - 1, w + 2, h + 2, OUT);
  b.bevel(x, y, w, h, ramp('#7a5a3a', 6, 0.6, 0.3), 3);
  for (let i = x + 2; i < x + w - 2; i += 9) for (let j = y + 1; j < y + h - 1; j++) b.set(i, j, WOOD[1]);
  // 虎鉗
  b.rect(x + 3, y + 2, 7, 6, OUT);
  b.bevel(x + 4, y + 3, 5, 4, STEEL, 3);
  b.set(x + 6, y + 1, STEEL[4]);
  // 槌子、扳手、釘子
  b.bar(x + 14, y + 4, x + 22, y + 9, 2, WOOD);
  b.rect(x + 21, y + 7, 3, 4, STEEL[1]);
  b.set(x + 21, y + 7, STEEL[4]);
  b.bar(x + 27, y + 3, x + 34, y + 4, 2, STEEL);
  for (let i = 0; i < 5; i++) b.set(x + 38 + (i % 3) * 2, y + 3 + i, '#9a9a96');
  // 工具箱
  b.rect(x + w - 12, y + 2, 10, 8, OUT);
  b.bevel(x + w - 11, y + 3, 8, 6, ramp('#8a2a22', 5), 2);
  b.rect(x + w - 9, y + 4, 4, 1, STEEL[4]);
}

export function stove(b, cx, cy) {
  b.shade(cx + 2, cy + 3, 7, 7, ['#05060a']);
  b.shade(cx, cy, 7.6, 7.6, [OUT]);
  b.shade(cx, cy, 7, 7, BLACK);
  for (let a = 0; a < 36; a++) {
    const t = (a / 36) * Math.PI * 2;
    b.set(cx + Math.cos(t) * 4.6, cy + Math.sin(t) * 4.6, BLACK[0]);
  }
  b.shade(cx + 3, cy - 3, 2.4, 2.4, STEEL); // 煙囪
  b.set(cx + 3, cy - 3, OUT);
  for (const [i, c] of [[-3, '#ff8a30'], [-2, '#ffc060'], [-1, '#ff8a30'], [0, '#ffc060'], [1, '#ff8a30']]) b.set(cx + i, cy + 5, c);
}

export function rug(b, x, y, w, h) {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let c = '#6e3424';
      const bi = i < 2 || i >= w - 2 || j < 2 || j >= h - 2;
      if (bi) c = '#3e2018';
      else if ((Math.abs(i - w / 2) + Math.abs(j - h / 2)) % 6 < 1) c = '#a8743a';
      else if ((i + j) % 4 === 0) c = '#5a2a1e';
      if (hash2(x + i, y + j, 91) < 0.06) c = mix(c, '#000000', 0.3);
      b.set(x + i, y + j, c);
    }
  }
  for (let j = 0; j < h; j += 2) {
    b.set(x - 1, y + j, '#c8b890');
    b.set(x + w, y + j, '#c8b890');
  }
}

export function sandbagRow(b, x0, x1, y) {
  b.rect(x0, y, x1 - x0, 14, BURLAP[0]);
  for (let row = 0; row < 2; row++) {
    for (let x = x0 + 6 + row * 6; x < x1 - 4; x += 12) {
      b.shade(x, y + 4 + row * 6, 6.8, 3.8, [OUT]);
      b.shade(x, y + 4 + row * 6, 6.2, 3.3, BURLAP, 0, 0.15, x);
      b.set(x - 6, y + 4 + row * 6, BURLAP[0]);
      b.set(x + 5, y + 4 + row * 6, BURLAP[0]);
    }
  }
}

export function steelShields(b, x0, x1, y) {
  for (let x = x0; x < x1; x += 21) {
    const w = Math.min(20, x1 - x);
    b.rect(x, y, w, 14, OUT);
    b.bevel(x + 1, y + 1, w - 2, 12, STEEL, 2);
    b.rect(x + 7, y + 6, 6, 2, OUT);
    for (const [i, j] of [[2, 2], [w - 3, 2], [2, 11], [w - 3, 11]]) b.set(x + i, y + j, STEEL[5]);
    for (let k = 0; k < 6; k++) if (hash2(x, k, 93) < 0.6) b.set(x + 2 + Math.floor(hash2(x, k, 94) * (w - 4)), y + 3 + Math.floor(hash2(x, k, 95) * 8), '#6a3a22');
  }
}

export function turret(b, cx, cy, a) {
  b.shade(cx + 3, cy + 4, 11, 11, ['#05060a']);
  b.shade(cx, cy, 11.6, 11.6, [OUT]);
  b.shade(cx, cy, 11, 11, STEEL);
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2 + 0.2;
    b.set(cx + Math.cos(t) * 9, cy + Math.sin(t) * 9, STEEL[0]);
    b.set(cx + Math.cos(t) * 9 - 1, cy + Math.sin(t) * 9 - 1, STEEL[5]);
  }
  b.shade(cx, cy, 6.6, 6.6, [OUT]);
  b.shade(cx, cy, 6, 6, BLACK);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // 子彈箱、彈鏈
  const bx = cx - 14;
  const by = cy + 8;
  b.rect(bx - 1, by - 1, 11, 9, OUT);
  b.bevel(bx, by, 9, 7, OLIVE, 2);
  b.rect(bx + 2, by + 2, 5, 1, '#c8b048');
  for (let i = 0; i < 6; i++) b.set(bx + 9 + i, by + 2 - i, i % 2 ? '#c8a040' : '#8a6a28');
  // 槍身、槍管、防盾
  b.bar(cx - ca * 6, cy - sa * 6, cx + ca * 9, cy + sa * 9, 6, BLACK);
  b.bar(cx + ca * 8, cy + sa * 8, cx + ca * 24, cy + sa * 24, 2.4, BLACK);
  b.set(cx + ca * 24, cy + sa * 24, '#9aa0a8');
  const px = cx + ca * 9;
  const py = cy + sa * 9;
  b.bar(px + sa * 10, py - ca * 10, px - sa * 10, py + ca * 10, 3.2, STEEL);
}

export function searchlight(b, cx, cy, a) {
  b.rect(cx - 6, cy - 5, 12, 10, OUT);
  b.bevel(cx - 5, cy - 4, 10, 8, STEEL, 2);
  b.shade(cx, cy, 6.4, 6.4, [OUT]);
  b.shade(cx, cy, 5.8, 5.8, BLACK);
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  for (let y = cy - 6; y <= cy + 6; y++) {
    for (let x = cx - 6; x <= cx + 6; x++) {
      const ox = x + 0.5 - cx;
      const oy = y + 0.5 - cy;
      const d = Math.hypot(ox, oy);
      if (d > 5) continue;
      const f = ox * dx + oy * dy;
      if (f > 1.2) b.set(x, y, d > 4 ? '#a8b0a0' : '#f6f4dc');
    }
  }
}

export function coalPile(b, x0, y0, x1, y1) {
  b.rect(x0, y0, x1 - x0, y1 - y0, COAL[0]);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const R = Math.hypot(x1 - x0, y1 - y0) / 2;
  for (let i = 0; i < ((x1 - x0) * (y1 - y0)) / 11; i++) {
    const x = x0 + 1 + hash2(i, 1, 97) * (x1 - x0 - 2);
    const y = y0 + 1 + hash2(i, 2, 97) * (y1 - y0 - 2);
    const r = 1.8 + hash2(i, 3, 97) * 2.4;
    const bias = 0.12 * (1 - Math.hypot(x - cx, y - cy) / R) - 0.12;
    b.shade(x, y, r, r * 0.85, COAL, bias, 0.4, i);
  }
}

export function buffer(b, cx, cy) {
  b.shade(cx, cy, 3.6, 3.6, [OUT]);
  b.shade(cx, cy, 3, 3, STEEL);
}

// ---------- 火車 ----------
export const CY = 176; // 鐵軌中線
export const TY = CY - 48; // 車廂上緣（車廂 6 格寬）

export function trainShadow(b) {
  for (const [x, y, w, h] of [[-32, TY, 224, 96], [208, TY, 176, 96], [400, TY + 4, 80, 88], [488, TY + 8, 50, 80], [538, TY + 12, 90, 72]]) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) b.blend(x + 5 + i, y + 6 + j, '#05060a', 0.42);
  }
}

export function wagonLiving(b) {
  const x0 = -32;
  const x1 = 192;
  woodFloor(b, x0, TY + 16, x1 - 16, TY + 80, PLANK, 101);
  aoBelow(b, x0, x1 - 16, TY + 16, 6, 0.55);
  rug(b, 52, CY - 12, 40, 24);
  bed(b, -4, TY + 18, 44, 14);
  bed(b, -4, TY + 64, 44, 14);
  workbench(b, 56, TY + 66, 58, 12);
  stove(b, 112, TY + 27);
  b.shade(124, TY + 27, 3.5, 3, ramp('#2a2a2c', 4)); // 煤桶
  for (let i = 0; i < 5; i++) b.shade(123 + (i % 3), TY + 26 + (i >> 1), 1.2, 1.2, COAL);
  crate(b, 140, TY + 20, 16, 13);
  crate(b, 156, TY + 22, 14, 12);
  crate(b, 142, TY + 34, 13, 11, ramp('#56603a', 6, 0.6, 0.3));
  barrel(b, 160, TY + 70, 6, ramp('#3a5468', 5));
  b.shade(96, CY, 2.2, 2.2, BRASS); // 吊燈（從上面看）
  b.set(96, CY, '#fff0b0');
  sideWall(b, x0, x1, TY, OX, [{ x: 16, w: 24, kind: 'glass' }, { x: 84, w: 24, kind: 'boards' }, { x: 150, w: 20, kind: 'shutter' }]);
  sideWall(b, x0, x1, TY + 80, OX, [{ x: 16, w: 24, kind: 'boards' }, { x: 84, w: 24, kind: 'broken' }, { x: 150, w: 20, kind: 'glass' }]);
  endWall(b, x1 - 16, TY, TY + 96, OX, [CY - 14, CY + 14]);
  aoRight(b, x1 - 16 - 4, TY + 16, TY + 80, 0, 0);
}

export function gangway(b, x0, x1) {
  buffer(b, x0 + 2, TY + 12);
  buffer(b, x1 - 3, TY + 12);
  buffer(b, x0 + 2, TY + 84);
  buffer(b, x1 - 3, TY + 84);
  b.rect(x0 - 1, CY - 15, x1 - x0 + 2, 30, OUT);
  diamondPlate(b, x0, CY - 14, x1 - x0, 28);
  for (let x = x0; x < x1; x++) {
    b.set(x, CY - 14, STEEL[4]);
    b.set(x, CY + 13, STEEL[0]);
  }
}

export function flatcar(b, turretA = 0.62) {
  const x0 = 208;
  const x1 = 384;
  b.rect(x0, TY, x1 - x0, 96, OUT);
  const DECK = ramp('#504739', 6, 0.6, 0.3);
  for (let y = TY + 2; y < TY + 94; y++) {
    const row = Math.floor((y - TY - 2) / 5);
    const ry = (y - TY - 2) % 5;
    for (let x = x0 + 2; x < x1 - 2; x++) {
      let k = 2 + (hash2(row, 7, 103) < 0.3 ? 1 : 0);
      if (ry === 4) k = 0;
      else if (ry === 0) k++;
      const g = vnoise(x / 8 + row * 9, y, 105);
      if (g > 0.75) k--;
      if (fbm(x / 12, y / 12, 107) > 0.7) k -= 1.5; // 油漬
      b.set(x, y, DECK[clamp(Math.round(k), 0, 5)]);
    }
  }
  for (let x = x0 + 1; x < x1 - 1; x++) {
    b.set(x, TY + 1, STEEL[4]);
    b.set(x, TY + 94, STEEL[0]);
  }
  for (let y = TY + 1; y < TY + 95; y++) {
    b.set(x0 + 1, y, STEEL[4]);
    b.set(x1 - 2, y, STEEL[0]);
  }
  sandbagRow(b, x0 + 3, x1 - 3, TY + 2);
  aoBelow(b, x0 + 2, x1 - 2, TY + 16, 5, 0.45);
  steelShields(b, x0 + 3, x1 - 3, TY + 80);
  // 兩頭的欄杆（中間留門口）
  for (const x of [x0 + 2, x1 - 4]) {
    for (let y = TY + 18; y < TY + 78; y++) {
      if (y > CY - 15 && y < CY + 15) continue;
      b.set(x, y, STEEL[3]);
      b.set(x + 1, y, STEEL[1]);
      if ((y - TY) % 8 === 0) {
        b.rect(x - 1, y - 1, 4, 3, OUT);
        b.set(x, y, STEEL[5]);
      }
    }
  }
  crate(b, 226, CY + 6, 14, 10, OLIVE);
  crate(b, 228, CY + 17, 12, 9, OLIVE);
  for (let i = 0; i < 14; i++) b.set(268 + hash2(i, 1, 109) * 40, CY + 4 + hash2(i, 2, 109) * 26, i % 2 ? '#c8a040' : '#8a6a28'); // 彈殼
  turret(b, 300, CY, turretA);
  // 汽油桶（紅）
  b.rect(352, CY + 14, 10, 12, OUT);
  b.bevel(353, CY + 15, 8, 10, ramp('#8a2a22', 5), 2);
  b.rect(355, CY + 15, 2, 2, BLACK[1]);
  searchlight(b, 366, TY + 26, 0.95);
}

export function tender(b) {
  const x0 = 400;
  const x1 = 480;
  const y0 = TY + 4;
  const y1 = TY + 92;
  b.rect(x0, y0, x1 - x0, y1 - y0, OUT);
  b.bevel(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2, GREEN, 3);
  coalPile(b, x0 + 4, y0 + 4, 452, y1 - 4);
  aoBelow(b, x0 + 4, 452, y0 + 4, 3, 0.5);
  // 水箱的蓋子
  for (let y = y0 + 4; y < y1 - 4; y++) {
    for (let x = 452; x < x1 - 4; x++) {
      let k = 3;
      if ((y - y0) % 12 === 0) k = 1;
      else if ((y - y0) % 12 === 1) k = 4;
      if (fbm(x / 7, y / 7, 111) > 0.68) k--;
      b.set(x, y, GREEN[k]);
    }
  }
  b.rect(452, y0 + 4, 1, y1 - y0 - 8, OUT);
  b.shade(465, CY, 8.6, 8.6, [OUT]);
  b.shade(465, CY, 8, 8, GREEN, 0.05);
  for (let a = 0; a < 40; a++) {
    const t = (a / 40) * Math.PI * 2;
    b.set(465 + Math.cos(t) * 6, CY + Math.sin(t) * 6, GREEN[1]);
  }
  b.bar(462, CY - 1, 469, CY - 1, 2, BRASS);
}

export function cylinderBand(b, x0, x1, y0, y1, rm) {
  const h = y1 - y0;
  for (let y = y0; y < y1; y++) {
    const n = ((y + 0.5 - y0) / h - 0.5) * 2;
    const nz = Math.sqrt(Math.max(0, 1 - n * n));
    const l = n * LY + nz * LZ;
    for (let x = x0; x < x1; x++) {
      const t = clamp((l + 0.3) / 1.25 + (bayer(x, y) - 0.5) * 0.16, 0, 0.999);
      b.set(x, y, rm[Math.floor(t * rm.length)]);
    }
  }
}

export function locomotive(b) {
  // 駕駛室
  const cx0 = 488;
  const cx1 = 538;
  b.rect(cx0, TY + 8, cx1 - cx0, 80, OUT);
  diamondPlate(b, cx0 + 4, TY + 12, 40, 72);
  for (const [x, y, w, h] of [[cx0 + 1, TY + 9, cx1 - cx0 - 2, 4], [cx0 + 1, TY + 83, cx1 - cx0 - 2, 4]]) b.bevel(x, y, w, h, GREEN, 3);
  b.bevel(cx0 + 1, TY + 9, 4, 22, GREEN, 3);
  b.bevel(cx0 + 1, TY + 65, 4, 22, GREEN, 3);
  aoBelow(b, cx0 + 5, cx1 - 6, TY + 13, 4, 0.5);
  // 鍋爐的背面（火室門、壓力錶、汽門桿）
  b.rect(530, TY + 18, 9, 60, OUT);
  b.bevel(531, TY + 19, 7, 58, BLACK, 2);
  b.rect(531, CY - 9, 6, 18, OUT);
  b.rect(532, CY - 8, 4, 16, '#1a0e08');
  for (const y of [CY - 5, CY - 1, CY + 3]) {
    b.set(532, y, '#ff8a30');
    b.set(533, y, '#ffc060');
    b.set(534, y, '#ffe6a0');
    b.set(535, y, '#ff8a30');
  }
  for (const gy of [TY + 26, TY + 68]) {
    b.shade(526, gy, 3.2, 3.2, [OUT]);
    b.shade(526, gy, 2.6, 2.6, ['#a8a490', '#d8d4c4', '#eeeadc']);
    b.set(526, gy, OUT);
    b.set(527, gy - 1, '#8a1a1a');
  }
  b.bar(528, CY - 12, 519, CY - 18, 2, BRASS);
  b.rect(494, TY + 16, 8, 7, OUT);
  b.bevel(495, TY + 17, 6, 5, ramp('#5a3a24', 5), 2); // 座位
  b.bar(498, CY + 26, 512, CY + 18, 2, WOOD); // 鏟子
  b.rect(511, CY + 15, 5, 5, STEEL[2]);
  for (let i = 0; i < 6; i++) b.shade(495 + i * 3, CY + 30 + (i % 2), 1.4, 1.2, COAL);
  // 走道（鍋爐兩邊）
  for (const y of [TY + 14, TY + 72]) {
    b.rect(538, y - 1, 80, 12, OUT);
    diamondPlate(b, 538, y, 78, 10);
    for (let x = 540; x < 616; x += 9) {
      const ry = y === TY + 14 ? y + 1 : y + 8;
      b.set(x, ry, STEEL[5]);
    }
  }
  // 汽缸（前面兩邊凸出來）
  for (const y of [TY + 6, TY + 82]) {
    b.rect(594, y, 22, 9, OUT);
    cylinderBand(b, 595, 615, y + 1, y + 8, STEEL);
  }
  // 鍋爐
  b.rect(538, CY - 25, 76, 50, OUT);
  cylinderBand(b, 538, 613, CY - 24, CY + 24, GREEN);
  for (const bx of [552, 574, 596]) {
    for (let y = CY - 24; y < CY + 24; y++) {
      const n = ((y + 0.5 - (CY - 24)) / 48 - 0.5) * 2;
      const l = n * LY + Math.sqrt(Math.max(0, 1 - n * n)) * LZ;
      const t = clamp((l + 0.3) / 1.25, 0, 0.999);
      b.set(bx, y, BRASS[Math.floor(t * 5)]);
      b.set(bx + 1, y, BRASS[Math.max(0, Math.floor(t * 5) - 1)]);
    }
  }
  b.shade(564, CY, 7.6, 7.6, [OUT]);
  b.shade(564, CY, 7, 7, BRASS); // 汽包（黃銅）
  b.shade(585, CY, 6.2, 6.2, [OUT]);
  b.shade(585, CY, 5.6, 5.6, GREEN); // 砂箱
  // 煙囪
  b.shade(604, CY, 6.6, 6.6, [OUT]);
  b.shade(604, CY, 6, 6, BLACK);
  b.shade(604, CY, 3.2, 3.2, ['#030304']);
  b.set(601, CY - 4, BLACK[5]);
  b.set(602, CY - 5, BLACK[5]);
  b.shade(545, CY - 6, 1.6, 1.6, BRASS); // 汽笛
  // 煙箱（前面）
  b.rect(613, CY - 23, 9, 46, OUT);
  cylinderBand(b, 614, 621, CY - 22, CY + 22, BLACK);
  // 前面的樑（紅）、緩衝器、大燈、排障器
  b.rect(621, TY + 6, 7, 84, OUT);
  b.bevel(622, TY + 7, 5, 82, ramp('#8a2a22', 5), 2);
  buffer(b, 629, TY + 16);
  buffer(b, 629, TY + 80);
  b.rect(614, CY - 4, 8, 8, OUT);
  b.bevel(615, CY - 3, 6, 6, BLACK, 2);
  b.shade(620, CY, 2.2, 2.2, ['#d8c890', '#fff4c8', '#ffffff']);
  for (let x = 628; x < 640; x++) {
    const half = 34 * (1 - (x - 628) / 15);
    for (let y = Math.floor(CY - half); y <= CY + half; y++) {
      const edge = y <= CY - half + 1 || y >= CY + half - 1;
      const slat = Math.floor((Math.abs(y - CY) + (x - 628) * 1.5) / 3) % 2;
      b.set(x, y, edge ? OUT : slat ? '#7a2620' : '#b03c30');
    }
  }
}

export function smoke(b, x0, y0) {
  for (let i = 0; i < 9; i++) {
    const x = x0 - i * 12 - i * i * 0.9;
    const y = y0 - 4 - i * 7 - i * i * 0.7;
    const r = 4 + i * 1.9;
    const al = 0.8 - i * 0.075;
    for (let yy = Math.floor(y - r); yy <= y + r; yy++) {
      for (let xx = Math.floor(x - r); xx <= x + r; xx++) {
        const nx = (xx + 0.5 - x) / r;
        const ny = (yy + 0.5 - y) / r;
        const dd = nx * nx + ny * ny + (hash2(xx, yy, 113 + i) - 0.5) * 0.35;
        if (dd > 1) continue;
        const a = Math.floor(al * (1 - dd * dd) * 4) / 4; // 一層一層的透明度（不用網點）
        if (a <= 0) continue;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const l = nx * LX + ny * LY + nz * LZ;
        const t = clamp((l + 0.35) / 1.35 + (bayer(xx, yy) - 0.5) * 0.25, 0, 0.999);
        b.blend(xx, yy, SMOKE[Math.floor(t * SMOKE.length)], a * 0.85);
      }
    }
  }
}

export function blood(b, cx, cy, r, seed) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r * 1.4); x <= cx + r * 1.4; x++) {
      const d = Math.hypot((x - cx) / 1.4, y - cy) / r + (fbm(x / 3, y / 3, seed) - 0.5) * 0.9;
      if (d < 1) b.blend(x, y, BLOOD[d < 0.5 ? 0 : 1], 0.8);
    }
  }
}

export function fence(b, y) {
  for (let i = 0; i < 26; i++) {
    const x = 6 + i * 26;
    const broken = i === 4 || i === 9 || i === 16;
    if (!broken) {
      for (const ry of [y + 1, y + 4]) {
        b.rect(x, ry - 1, 26, 3, OUT);
        for (let k = 0; k < 26; k++) {
          b.set(x + k, ry, PLANK[hash2(x + k, ry, 115) < 0.2 ? 2 : 3]);
          b.blend(x + k + 1, ry + 2, '#000000', 0.3);
        }
      }
    } else if (i === 9) b.bar(x + 4, y + 10, x + 24, y + 16, 2.4, PLANK); // 倒在地上的木板
  }
  for (let i = 0; i <= 26; i++) {
    const x = 6 + i * 26;
    if (i === 17) continue;
    b.rectA(x + 1, y + 2, 6, 6, '#000000', 0.35);
    b.rect(x - 1, y - 1, 7, 8, OUT);
    b.bevel(x, y, 5, 6, WOOD, 3);
  }
}

export function deadTree(b, cx, cy) {
  for (let i = 0; i < 7; i++) {
    const a = hash2(i, 1, 117) * Math.PI * 2;
    const L = 10 + hash2(i, 2, 117) * 14;
    b.bar(cx + 2, cy + 3, cx + 2 + Math.cos(a) * L, cy + 3 + Math.sin(a) * L, 2, ['#0e0f0c', '#0e0f0c']);
  }
  for (let i = 0; i < 7; i++) {
    const a = hash2(i, 1, 117) * Math.PI * 2;
    const L = 10 + hash2(i, 2, 117) * 14;
    const ex = cx + Math.cos(a) * L;
    const ey = cy + Math.sin(a) * L;
    b.bar(cx, cy, ex, ey, 2, WOOD);
    b.bar(ex, ey, ex + Math.cos(a + 0.7) * 5, ey + Math.sin(a + 0.7) * 5, 1.2, WOOD);
  }
  b.shade(cx, cy, 4.4, 4.4, [OUT]);
  b.shade(cx, cy, 3.8, 3.8, WOOD);
}

export function puddle(b, cx, cy, rx, ry) {
  for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y++) {
    for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x++) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry) + (fbm(x / 4, y / 4, 119) - 0.5) * 0.4;
      if (d > 1) continue;
      let c = d > 0.86 ? '#1c2420' : '#22303a';
      if ((x - y) % 9 === 0 && d < 0.7) c = '#4a6470';
      b.set(x, y, c);
    }
  }
}

// ---------- 燈光 ----------
export const STATION_LIGHTS = [
    { x: 96, y: CY, r: 52, c: '#ffb35c', k: 0.95 },
    { x: 112, y: TY + 29, r: 26, c: '#ff7a2a', k: 0.9 },
    { x: 534, y: CY, r: 30, c: '#ff8a30', k: 1.1 },
    { x: 98, y: 81, r: 58, c: '#ffd890', k: 0.9 },
    { x: 308, y: 81, r: 58, c: '#ffd890', k: 0.9 },
    { x: 366, y: TY + 26, r: 190, c: '#e8f0ff', k: 1.0, a: 0.95, w: 0.26 },
    { x: 621, y: CY, r: 120, c: '#fff0c8', k: 0.9, a: 0, w: 0.3 },
];
// 燈：{ x, y, r, c, k, a（有方向的：角度）, w（半個張角）, day（白天還剩幾成，預設 0.22；槍口火光白天也很亮） }
export function lighting(b, time, L = STATION_LIGHTS) {
  // 時段：環境光（越小越暗）；燈在白天只剩兩成（槍口火光可以自己設 day），陰天一半
  const AMB = { day: [1, 1, 1], dusk: [0.56, 0.55, 0.7], night: [0.21, 0.22, 0.33], storm: [0.72, 0.75, 0.84], tunnel: [0.2, 0.2, 0.26] };
  const amb = AMB[time] ?? AMB.day;
  const dusk = time !== 'day';
  const dim = time === 'storm' ? 0.5 : 1;
  const lc = L.map((l) => rgb(l.c).map((v) => v / 255));
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      let r = amb[0];
      let g = amb[1];
      let bl = amb[2];
      for (let i = 0; i < L.length; i++) {
        const l = L[i];
        const dx = x + 0.5 - l.x;
        const dy = y + 0.5 - l.y;
        const d = Math.hypot(dx, dy);
        if (d >= l.r) continue;
        let f = 1 - d / l.r;
        if (l.a !== undefined) {
          if (d < 4) continue;
          let da = Math.atan2(dy, dx) - l.a;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          if (Math.abs(da) > l.w) continue;
          f *= 1 - (Math.abs(da) / l.w) ** 2;
        }
        f = Math.floor(f * 4 + bayer(x, y) * 0.999) / 4; // 一圈一圈的（像素風的光）
        const k = f * l.k * (dusk ? Math.max(dim, l.day ?? 0) : l.day ?? 0.22);
        r += lc[i][0] * k;
        g += lc[i][1] * k;
        bl += lc[i][2] * k;
      }
      const vx = (x - W / 2) / (W / 2);
      const vy = (y - H / 2) / (H / 2);
      const v = 1 - 0.22 * (vx * vx + vy * vy);
      const j = (y * b.w + x) * 4;
      b.d[j] *= r * v;
      b.d[j + 1] *= g * v;
      b.d[j + 2] *= bl * v;
    }
  }
}

// ---------- 精細版的角色（和現在的一樣大：25×20，面向右，中心在 (10,10)） ----------
export function refinedSoldier(body, pack = '#3b3427', hair = '#2a2119', skin = '#a8836a') {
  const b = new Buf(25, 20);
  const B = ramp(body, 5, 0.55, 0.2);
  const P = ramp(pack, 4, 0.5, 0.18);
  const Hh = ramp(hair, 4, 0.5, 0.2);
  const S = ramp(skin, 4, 0.5, 0.18);
  b.bevel(4, 6, 5, 8, P, 2); // 背包
  b.rect(5, 9, 3, 1, P[0]);
  b.set(6, 11, '#9a8a58');
  b.shade(10, 10, 3.4, 5.6, B);
  for (const y of [7, 13]) for (let x = 8; x <= 11; x++) b.set(x, y, P[1]); // 背帶
  b.set(12, 8, B[0]);
  b.set(12, 9, B[1]);
  b.set(12, 11, B[0]);
  b.set(12, 12, B[1]);
  for (const [x, y] of [[12, 6], [13, 7], [14, 8], [15, 9], [16, 10]]) b.set(x, y, B[3]);
  for (const [x, y] of [[13, 6], [12, 13], [13, 12], [14, 12]]) b.set(x, y, B[1]);
  const gun = WEAPON_ART.rifle;
  const gunAt = new Set(gun.px.map(([x, y]) => `${x},${y}`));
  for (const [x, y, c] of gun.px) b.set(x, y, gunAt.has(`${x},${y - 1}`) ? c : mix(c, '#8a90a0', 0.35));
  for (const [x, y] of gun.hands) {
    b.set(x, y, S[2]);
    b.set(x, y + 1, S[0]);
  }
  b.shade(10.6, 10, 2.6, 2.6, Hh);
  b.set(9, 8, Hh[3]);
  b.outline(OUT);
  return b.toCanvas();
}

export function refinedZombie(body, skin, hair) {
  const b = new Buf(25, 20);
  const C = ramp(body, 5, 0.55, 0.2);
  const S = ramp(skin, 5, 0.55, 0.18);
  const Hh = ramp(hair, 4, 0.5, 0.2);
  b.shade(10, 10, 3.3, 5.5, C, 0, 0.3, 7);
  for (const [x, y] of [[8, 6], [9, 14], [7, 11], [11, 7]]) {
    b.set(x, y, S[2]);
    b.set(x + 1, y, S[1]);
  }
  for (const [x, y, k] of [[11, 12, 1], [12, 11, 2], [11, 13, 0], [9, 12, 1]]) b.set(x, y, BLOOD[k]);
  b.bar(11, 6.5, 17, 6.5, 2, C);
  b.bar(11, 13.5, 16.5, 14.5, 2, C);
  b.bar(15, 6.5, 19, 6.5, 2, S);
  b.bar(15, 14.5, 19, 14.5, 2, S);
  for (const [x, y] of [[19, 5], [20, 6], [20, 7], [19, 15], [20, 14], [20, 16]]) b.set(x, y, S[1]);
  b.shade(10.5, 10, 2.5, 2.5, S);
  b.set(12, 9, '#1a0c0a');
  b.set(12, 11, '#1a0c0a');
  b.set(13, 10, '#3a0e0c');
  for (const [x, y] of [[9, 9], [8, 10], [9, 11]]) b.set(x, y, Hh[1]);
  b.set(9, 8, S[4]);
  b.outline(OUT);
  return b.toCanvas();
}


// ---------- 特效、介面（從 drive.js 搬來，大家共用） ----------

// 沿著 x 方向糊掉，再把顏色收回原本的色盤（保持像素風，不會變成平滑的漸層）
export function motionBlur(b, y0, y1, len, pal) {
  const P = pal.map(rgb);
  const w = b.w;
  for (let y = y0; y < y1; y++) {
    const row = new Float32Array(w * 3);
    let sr = 0;
    let sg = 0;
    let sb = 0;
    const at = (x) => (y * w + clamp(x, 0, w - 1)) * 4;
    for (let x = -len; x < len; x++) {
      const i = at(x);
      sr += b.d[i];
      sg += b.d[i + 1];
      sb += b.d[i + 2];
    }
    for (let x = 0; x < w; x++) {
      const add = at(x + len);
      const sub = at(x - len);
      sr += b.d[add] - b.d[sub];
      sg += b.d[add + 1] - b.d[sub + 1];
      sb += b.d[add + 2] - b.d[sub + 2];
      row[x * 3] = sr / (len * 2);
      row[x * 3 + 1] = sg / (len * 2);
      row[x * 3 + 2] = sb / (len * 2);
    }
    for (let x = 0; x < w; x++) {
      const dz = (bayer(x, y) - 0.5) * 10 + (hash2(Math.floor(x / 9), y, 211) - 0.5) * 14; // 一條一條的
      const r = row[x * 3] + dz;
      const g = row[x * 3 + 1] + dz;
      const bl = row[x * 3 + 2] + dz;
      let best = 0;
      let bd = 1e9;
      for (let k = 0; k < P.length; k++) {
        const d = (P[k][0] - r) ** 2 + (P[k][1] - g) ** 2 + (P[k][2] - bl) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      const i = (y * w + x) * 4;
      b.d[i] = P[best][0];
      b.d[i + 1] = P[best][1];
      b.d[i + 2] = P[best][2];
    }
  }
}

// 跑步揚起來的灰（往後飄）
export function dust(b, x, y, n, seed) {
  for (let i = 0; i < n; i++) {
    const px = x - i * 6 - hash2(i, seed, 1) * 3;
    const py = y + (hash2(i, seed, 2) - 0.5) * 4;
    const r = 1.5 + i * 0.7;
    for (let yy = Math.floor(py - r); yy <= py + r; yy++) {
      for (let xx = Math.floor(px - r * 1.4); xx <= px + r * 1.4; xx++) {
        const d = Math.hypot((xx - px) / 1.4, yy - py) / r;
        if (d > 1) continue;
        b.blend(xx, yy, d < 0.5 ? '#8a7a5e' : '#6a5e48', (0.55 - i * 0.08) * (1 - d * 0.5));
      }
    }
  }
}

// 速度線：跑得很快的東西後面幾條淡淡的線
export function speedLines(b, x, y, n, len, seed) {
  for (let i = 0; i < n; i++) {
    const yy = Math.round(y + (hash2(i, seed, 5) - 0.5) * 12);
    const x0 = Math.round(x - 6 - hash2(i, seed, 6) * 6);
    const L = len * (0.5 + hash2(i, seed, 7) * 0.5);
    for (let k = 0; k < L; k++) b.blend(x0 - k, yy, '#d8d8c8', 0.45 * (1 - k / L));
  }
}

export function muzzle(b, x, y, a, s = 1) {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  for (let k = 0; k < 7 * s; k++) {
    const w = (1 - k / (7 * s)) * 2.4 * s;
    for (let j = -w; j <= w; j += 0.5) {
      const px = x + ca * k - sa * j;
      const py = y + sa * k + ca * j;
      b.set(px, py, Math.abs(j) < w * 0.4 ? '#fffbe8' : k < 3 ? '#ffe08a' : '#ff9a3a');
    }
  }
  for (const d of [-0.8, 0.8]) {
    for (let k = 1; k < 4 * s; k++) b.set(x + Math.cos(a + d) * k, y + Math.sin(a + d) * k, '#ffc060');
  }
}

export function tracer(b, x0, y0, x1, y1, c = '#ffe08a') {
  const L = Math.hypot(x1 - x0, y1 - y0);
  for (let t = 0; t < L; t += 0.5) {
    const f = t / L;
    const x = x0 + ((x1 - x0) * t) / L;
    const y = y0 + ((y1 - y0) * t) / L;
    b.blend(x, y, f > 0.7 ? '#fff6d0' : c, 0.25 + f * 0.75);
  }
}

export function splat(b, x, y, a, seed) {
  for (let i = 0; i < 14; i++) {
    const d = hash2(i, seed, 1) * 7;
    const aa = a + (hash2(i, seed, 2) - 0.5) * 1.4;
    b.set(x + Math.cos(aa) * d, y + Math.sin(aa) * d, BLOOD[i % 3]);
  }
}

export function trail(b, x, y, len) {
  for (let k = 0; k < len; k++) {
    for (let j = -1; j <= 1; j++) if (hash2(k, j, 217) < 0.7 - k / len / 2) b.blend(x - k, y + j, BLOOD[1], 0.75);
  }
}

// 煙被風吹成往後拉長的一條
export function smokeTrail(b, x0, y0) {
  for (let i = 0; i < 16; i++) {
    const x = x0 - i * 22 - i * i * 0.6;
    const y = y0 - 4 - i * 4.2 - i * i * 0.12 + Math.sin(i * 1.3) * 2;
    const rx = 6 + i * 2.6;
    const ry = 4.5 + i * 1.5;
    const al = 1 - i * 0.05;
    for (let yy = Math.floor(y - ry); yy <= y + ry; yy++) {
      for (let xx = Math.floor(x - rx); xx <= x + rx; xx++) {
        const nx = (xx + 0.5 - x) / rx;
        const ny = (yy + 0.5 - y) / ry;
        const dd = nx * nx + ny * ny + (hash2(xx, yy, 219 + i) - 0.5) * 0.35;
        if (dd > 1) continue;
        const a = Math.floor(al * (1 - dd * dd) * 4) / 4;
        if (a <= 0) continue;
        const l = -nx * 0.3 - ny * 0.8 + 0.3;
        const t = clamp(l * 0.6 + 0.4 + (bayer(xx, yy) - 0.5) * 0.25, 0, 0.999);
        b.blend(xx, yy, SMOKE[Math.min(SMOKE.length - 1, Math.floor(t * SMOKE.length) + 1)], Math.min(0.92, a * 1.05));
      }
    }
  }
}

// ---------- 介面 ----------
export function panel(g, x, y, w, h) {
  g.fillStyle = 'rgba(12,12,14,0.78)';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#4a4436';
  g.fillRect(x, y, w, 1);
  g.fillRect(x, y + h - 1, w, 1);
  g.fillRect(x, y, 1, h);
  g.fillRect(x + w - 1, y, 1, h);
}

// ---------- 場景共用 ----------
// 整列火車（車廂、車頭）：畫在 b 上（透明的 Buf 也可以，之後用 composite 貼到別的位置）
export function trainParts(b, turretA = 0.62) {
  trainShadow(b);
  wagonLiving(b);
  gangway(b, 192, 208);
  flatcar(b, turretA);
  gangway(b, 384, 400);
  tender(b);
  b.rect(480, CY - 13, 9, 26, OUT);
  diamondPlate(b, 480, CY - 12, 9, 24);
  locomotive(b);
}

// 停在林場站的火車（月台、屋頂、水塔、草地、籬笆）
export function stationBase(b, turretA = 0.62) {
  grass(b, 0, 0, W, H);
  ballast(b, 0, CY - 58, W, CY + 62);
  track(b, -4, W, CY);
  roof(b, 0, 0, 404, 40);
  platform(b, 0, 420, 40);
  for (let y = 40; y < 47; y++) for (let x = 0; x < 404; x++) b.blend(x + 3, y, '#000000', 0.4 * (1 - (y - 40) / 7));
  waterTower(b, 478, 26, 24);
  lampPost(b, 90, 88);
  lampPost(b, 300, 88);
  bench(b, 150, 60, 40);
  sign(b, 216, 49, 68, 14);
  crate(b, 352, 56, 18, 15);
  crate(b, 372, 60, 15, 13, OLIVE);
  crate(b, 356, 72, 14, 12);
  b.shade(392, 82, 6, 4, [OUT]);
  b.shade(392, 82, 5.4, 3.4, BURLAP);
  b.rect(118, 70, 12, 8, OUT);
  b.bevel(119, 71, 10, 6, ramp('#6a4a2a', 5), 2); // 行李箱
  b.rect(122, 69, 4, 1, BLACK[1]);
  blood(b, 252, 88, 5, 121);
  for (let i = 0; i < 4; i++) b.rect(40 + i * 61, 52 + (i % 2) * 20, 5, 3, i % 2 ? '#c8c0a8' : '#d8d0b8'); // 紙屑
  bush(b, 30, 260, 12, 1);
  bush(b, 610, 252, 14, 2);
  bush(b, 470, 344, 11, 3);
  bush(b, 560, 30, 13, 4);
  puddle(b, 388, 286, 16, 7);
  fence(b, 312);
  deadTree(b, 612, 330);
  blood(b, 300, 256, 7, 123);
  trainParts(b, turretA);
}

// 把 src（有透明）疊到 dst 上，位移 (dx, dy)
export function composite(dst, src, dx = 0, dy = 0) {
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const i = (y * src.w + x) * 4;
      const a = src.d[i + 3];
      if (!a) continue;
      const X = x + dx;
      const Y = y + dy;
      if (!dst.in(X, Y)) continue;
      const j = (Y * dst.w + X) * 4;
      const t = a / 255;
      dst.d[j] = dst.d[j] + (src.d[i] - dst.d[j]) * t;
      dst.d[j + 1] = dst.d[j + 1] + (src.d[i + 1] - dst.d[j + 1]) * t;
      dst.d[j + 2] = dst.d[j + 2] + (src.d[i + 2] - dst.d[j + 2]) * t;
      dst.d[j + 3] = 255;
    }
  }
}

// Buf → 畫布（之後在畫布上畫角色、字）
export function canvasOf(b) {
  const cv = document.createElement('canvas');
  cv.width = b.w;
  cv.height = b.h;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  const img = g.createImageData(b.w, b.h);
  img.data.set(b.d);
  g.putImageData(img, 0, 0);
  return [cv, g];
}
export const grab = (g) => new Buf(g.canvas.width, g.canvas.height, g.getImageData(0, 0, g.canvas.width, g.canvas.height).data);
export function putBack(g, b) {
  const img = g.createImageData(b.w, b.h);
  img.data.set(b.d);
  g.putImageData(img, 0, 0);
}

// 畫角色：中心 (x, y)、角度 a、放大 s；影子
export function spritePen(g, sprites) {
  const put = (spr, x, y, a = 0, s = 1) => {
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.rotate(a);
    g.scale(s, s);
    g.drawImage(spr, -spr.width * 0.4, -spr.height / 2);
    g.restore();
  };
  const shadow = (x, y, s = 1, al = 1) => {
    g.globalAlpha = al;
    g.drawImage(sprites.charShadow, Math.round(x - 7 * s + 2), Math.round(y - 5 * s + 3), 14 * s, 10 * s);
    g.globalAlpha = 1;
  };
  return { put, shadow, both: (spr, x, y, a = 0, s = 1) => (shadow(x, y, s), put(spr, x, y, a, s)) };
}

export function text(g, s, x, y, c = '#e8e0c8') {
  g.fillStyle = c;
  g.fillText(s, x, y);
}
