// 火車模式的畫面（0.76）：整張地圖（車站、鐵軌、火車、田）先畫成一張大圖，地圖的格子只管碰撞。
// 畫法來自美術實驗室（tools/artlab/，截圖在 tools/artlab/shots/）：色階（暗的偏冷、亮的偏暖）、光從左上方來、
// 投影、牆腳的陰影、木紋、鉚釘、鏽。窗戶的木板會變（殭屍拆、玩家釘），另外畫在上面（boards）。
// 座標：車站、田用地圖的像素；火車用實驗室的座標（車頭朝右，生活車廂從 x = -32 開始），畫的時候整個平移 TRAIN_DX、TRAIN_DY
import { locoId, locoOf } from '../data/trainmeta.js';
import { hash2 } from '../sim/rng.js';
import { TOP, TRACK_Y, TRAIN_PROPS, TRAIN_WINDOWS, STATION, FIELD, CARS, LEVER, TRADE, LAY0, layOf, fieldOf, xcarProps, XCAR, REWARD_CAR, FLATX } from '../data/train.js';

const T16 = 16;
const OUT = '#0c0c0e';
const TRAIN_DX = CARS.living.x0 * T16 + 32; // 實驗室的生活車廂從 x = -32 開始
const TRAIN_DY = TOP * T16 - 128; // 實驗室的車廂上緣在 y = 128

// 像素緩衝：ox、oy 是原點的平移（畫火車的時候用實驗室的座標）
class Buf {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.d = new Uint8ClampedArray(w * h * 4);
    this.ox = 0;
    this.oy = 0;
  }
  set(x, y, c) {
    x = Math.floor(x) + this.ox;
    y = Math.floor(y) + this.oy;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const v = rgb(c);
    const i = (y * this.w + x) * 4;
    this.d[i] = v[0];
    this.d[i + 1] = v[1];
    this.d[i + 2] = v[2];
    this.d[i + 3] = 255;
  }
  blend(x, y, c, a) {
    x = Math.floor(x) + this.ox;
    y = Math.floor(y) + this.oy;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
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
}

// ---------- 從美術實驗室搬過來的畫法（tools/artlab/art.js） ----------
const cache = new Map();
function rgb(c) {
  let v = cache.get(c);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    v = [n >> 16, (n >> 8) & 255, n & 255];
    cache.set(c, v);
  }
  return v;
}

function mix(a, b, t) {
  const A = rgb(a);
  const B = rgb(b);
  return '#' + [0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0')).join('');
}

const COOL = '#161a30';

const WARM = '#f6e6b4';

// 由暗到亮的色階：暗的偏冷（藍紫）、亮的偏暖（黃）
function ramp(base, n = 5, dark = 0.62, light = 0.4) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const k = (i - (n - 1) / 2) / ((n - 1) / 2);
    out.push(k < 0 ? mix(base, COOL, -k * dark) : mix(base, WARM, k * light));
  }
  return out;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const LX = -0.48;

const LY = -0.58;

const LZ = 0.66; // 光從左上方來

function vnoise(x, y, s) {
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

const fbm = (x, y, s) => vnoise(x, y, s) * 0.6 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.1;

// ---------- 材質 ----------
const GRASS = ['#1b2316', '#212a1a', '#262f1e', '#2d3826', '#34402b', '#3c4930', '#465538'];

const DIRT = ['#2a2219', '#332a1f', '#3c3125', '#463a2c', '#524434'];

const BALLAST = ['#22201d', '#2b2925', '#35322d', '#3f3c36', '#4a4640', '#57524b', '#666058'];

const WOOD = ramp('#4a3624', 6);

const PLANK = ramp('#5e4430', 6, 0.6, 0.32);

const OX = ramp('#5c2f25', 6); // 生活車廂：暗紅色的鐵皮

const STEEL = ramp('#4b4f53', 6);

const GREEN = ramp('#22402f', 7, 0.7, 0.32);

const BLACK = ramp('#2a2c30', 6);

const BRASS = ramp('#9a7434', 5);

const BURLAP = ramp('#6a5f48', 5);

const OLIVE = ramp('#4a5230', 5);

const CONC = ramp('#4a4b47', 7);

const ROOF = ramp('#353b44', 6);

const GLASS = ['#121c22', '#1f2e38', '#2f4a56', '#6a8a94'];

const COAL = ['#060607', '#0c0d0f', '#141518', '#1c1e22', '#282b31', '#454a52'];

const BLOOD = ['#2a0a0a', '#4a1212', '#6a1c18'];

// ---------- 地面 ----------
function grass(b, x0, y0, x1, y1) {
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

function ballast(b, x0, y0, x1, y1) {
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
function track(b, x0, x1, cy, ties = true, rails = true) {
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
function roof(b, x0, y0, x1, y1) {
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

function crate(b, x, y, w, h, rm = PLANK) {
  b.rectA(x + 2, y + 3, w, h, '#000000', 0.4);
  b.rect(x, y, w, h, OUT);
  b.bevel(x + 1, y + 1, w - 2, h - 2, rm, 3);
  for (let j = y + 3; j < y + h - 2; j += 3) for (let i = x + 2; i < x + w - 2; i++) b.set(i, j, rm[1]);
  b.bar(x + 2, y + h - 3, x + w - 3, y + 2, 2, rm);
  b.set(x + 2, y + 2, '#9a9a96');
  b.set(x + w - 3, y + h - 3, '#9a9a96');
}

function barrel(b, cx, cy, r, rm) {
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

function lampPost(b, x, y) {
  b.rectA(x + 1, y + 1, 9, 2, '#000000', 0.4);
  b.rect(x - 1, y - 1, 3, 3, OUT);
  b.set(x, y, STEEL[2]);
  b.bar(x, y, x + 7, y - 6, 2, BLACK);
  b.shade(x + 8, y - 7, 3.4, 3.4, [OUT]);
  b.shade(x + 8, y - 7, 2.6, 2.6, ['#a89a6a', '#d8c890', '#f4e8b8', '#fff6d8']);
}

function bench(b, x, y, w) {
  b.rectA(x + 2, y + 3, w, 9, '#000000', 0.35);
  b.rect(x + 2, y - 1, 2, 11, OUT);
  b.rect(x + w - 4, y - 1, 2, 11, OUT);
  for (let s = 0; s < 3; s++) {
    b.rect(x - 1, y + s * 3 - 1, w + 2, 4, OUT);
  }
  for (let s = 0; s < 3; s++) b.bevel(x, y + s * 3, w, 2, PLANK, 3);
}

function sign(b, x, y, w, h) {
  b.rectA(x + 3, y + 4, w, h, '#000000', 0.4);
  b.rect(x - 1, y - 1, w + 2, h + 2, OUT);
  b.bevel(x, y, w, h, ramp('#2a4a72', 5), 2);
  b.rect(x + 1, y + h - 2, w - 2, 1, '#e8e4d8');
}

function waterTower(b, cx, cy, r) {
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
function sideWall(b, x0, x1, y, rm, wins = []) {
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

function windowAt(b, x, y, w, kind, rm) {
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
function endWall(b, x, y0, y1, rm, door = null) {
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

function diamondPlate(b, x, y, w, h) {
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
function woodFloor(b, x0, y0, x1, y1, rm, seed) {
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
function aoBelow(b, x0, x1, y, n = 5, a = 0.5) {
  for (let i = 0; i < n; i++) for (let x = x0; x < x1; x++) b.blend(x, y + i, '#05060a', a * (1 - i / n));
}

function bed(b, x, y, w, h) {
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

function workbench(b, x, y, w, h) {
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

function stove(b, cx, cy) {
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

function rug(b, x, y, w, h) {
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

function sandbagRow(b, x0, x1, y) {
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

function steelShields(b, x0, x1, y) {
  for (let x = x0; x < x1; x += 21) {
    const w = Math.min(20, x1 - x);
    b.rect(x, y, w, 14, OUT);
    b.bevel(x + 1, y + 1, w - 2, 12, STEEL, 2);
    b.rect(x + 7, y + 6, 6, 2, OUT);
    for (const [i, j] of [[2, 2], [w - 3, 2], [2, 11], [w - 3, 11]]) b.set(x + i, y + j, STEEL[5]);
    for (let k = 0; k < 6; k++) if (hash2(x, k, 93) < 0.6) b.set(x + 2 + Math.floor(hash2(x, k, 94) * (w - 4)), y + 3 + Math.floor(hash2(x, k, 95) * 8), '#6a3a22');
  }
}

function coalPile(b, x0, y0, x1, y1) {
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

function buffer(b, cx, cy) {
  b.shade(cx, cy, 3.6, 3.6, [OUT]);
  b.shade(cx, cy, 3, 3, STEEL);
}

// ---------- 火車 ----------
const CY = 176; // 鐵軌中線

const TY = CY - 48; // 車廂上緣（車廂 6 格寬）

// 1.1.0 六種車頭的顏色（樣子不一樣，佔的格子都一樣）：body 車身、beam 前面的樑、slat 排障器的兩種顏色
const LOCO_ART = {
  steam: { body: GREEN, beam: ramp('#8a2a22', 5), slat: ['#7a2620', '#b03c30'] },
  light: { body: ramp('#2c6464', 7, 0.7, 0.34), beam: ramp('#9a6a2a', 5), slat: ['#7a5420', '#b8862e'] },
  armored: { body: ramp('#434b38', 7, 0.7, 0.3), beam: ramp('#3a3e34', 5), slat: ['#2e3228', '#555b4a'] },
  diesel: { body: ramp('#2c4462', 7, 0.7, 0.32), beam: ramp('#2a2c30', 5), slat: ['#1a1a1a', '#d8b02a'] },
  crane: { body: ramp('#b4642a', 7, 0.66, 0.3), beam: ramp('#2a2c30', 5), slat: ['#1a1a1a', '#d8b02a'] },
  plow: { body: ramp('#2e3034', 7, 0.7, 0.3), beam: ramp('#8a3a22', 5), slat: ['#6a2a1a', '#a8462a'] },
};
const RUST = ramp('#8a4426', 6, 0.62, 0.34);
const SEA = ramp('#1e4650', 6, 0.6, 0.32); // 1.31.0 海
const FUEL_TANK = ramp('#30343a', 6, 0.66, 0.36);

function tender(b, id = 'steam') {
  const P = LOCO_ART[id] ?? LOCO_ART.steam;
  const x0 = 400;
  const x1 = 480;
  const y0 = TY + 4;
  const y1 = TY + 92;
  b.rect(x0, y0, x1 - x0, y1 - y0, OUT);
  b.bevel(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2, P.body, 3);
  if (id === 'diesel') {
    // 1.1.0 柴油車頭：油槽（兩邊各一條圓筒，中間是走道）、加油口
    for (const [ya, yb] of [[y0 + 4, CY - 17], [CY + 17, y1 - 4]]) {
      b.rect(x0 + 3, ya - 1, x1 - x0 - 6, yb - ya + 2, OUT);
      cylinderBand(b, x0 + 4, x1 - 4, ya, yb, FUEL_TANK);
      for (const fx of [x0 + 14, x1 - 16]) {
        const fy = Math.round((ya + yb) / 2);
        b.shade(fx, fy, 3.4, 3.4, [OUT]);
        b.shade(fx, fy, 2.8, 2.8, STEEL);
      }
      for (const sx of [x0 + 27, x0 + 53]) b.rect(sx, ya, 1, yb - ya, FUEL_TANK[0]); // 油槽的環
    }
  } else {
    coalPile(b, x0 + 4, y0 + 4, 452, y1 - 4);
    aoBelow(b, x0 + 4, 452, y0 + 4, 3, 0.5);
    // 水箱的蓋子
    for (let y = y0 + 4; y < y1 - 4; y++) {
      for (let x = 452; x < x1 - 4; x++) {
        let k = 3;
        if ((y - y0) % 12 === 0) k = 1;
        else if ((y - y0) % 12 === 1) k = 4;
        if (fbm(x / 7, y / 7, 111) > 0.68) k--;
        b.set(x, y, P.body[k]);
      }
    }
    b.rect(452, y0 + 4, 1, y1 - y0 - 8, OUT);
    b.shade(465, CY, 8.6, 8.6, [OUT]);
    b.shade(465, CY, 8, 8, P.body, 0.05);
    for (let a = 0; a < 40; a++) {
      const t = (a / 40) * Math.PI * 2;
      b.set(465 + Math.cos(t) * 6, CY + Math.sin(t) * 6, P.body[1]);
    }
    b.bar(462, CY - 1, 469, CY - 1, 2, BRASS);
  }
  if (id === 'armored') for (const y of [y0 + 2, y1 - 3]) for (let x = x0 + 4; x < x1 - 3; x += 6) b.set(x, y, STEEL[5]); // 鉚釘
  // 0.96 中間的鐵板走道（從平車走到駕駛室）：兩邊一條暗的邊、低低的欄杆
  b.rect(x0 + 1, CY - 17, x1 - x0 - 2, 34, OUT);
  diamondPlate(b, x0 + 2, CY - 16, x1 - x0 - 4, 32);
  for (let x = x0 + 2; x < x1 - 2; x++) {
    b.set(x, CY - 16, STEEL[4]);
    b.set(x, CY + 15, STEEL[0]);
    if ((x - x0) % 6 === 0) {
      b.set(x, CY - 17, STEEL[3]);
      b.set(x, CY + 16, STEEL[1]);
    }
  }
}

function cylinderBand(b, x0, x1, y0, y1, rm) {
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

// 圓筒上的一圈（黃銅的箍）：照圓筒的打光
function boilerBand(b, bx, r, rm) {
  for (let y = CY - r; y < CY + r; y++) {
    const n = ((y + 0.5 - (CY - r)) / (2 * r) - 0.5) * 2;
    const l = n * LY + Math.sqrt(Math.max(0, 1 - n * n)) * LZ;
    const t = clamp((l + 0.3) / 1.25, 0, 0.999);
    b.set(bx, y, rm[Math.floor(t * 5)]);
    b.set(bx + 1, y, rm[Math.max(0, Math.floor(t * 5) - 1)]);
  }
}

// 蒸汽的鍋爐（舊蒸汽、工程、破障；輕便的細一點）：汽缸、鍋爐、汽包、砂箱、煙囪、汽笛、煙箱
function steamBoiler(b, P, id) {
  const r = id === 'light' ? 19 : 24;
  for (const y of [TY + 6, TY + 82]) {
    b.rect(594, y, 22, 9, OUT);
    cylinderBand(b, 595, 615, y + 1, y + 8, STEEL);
  }
  b.rect(538, CY - r - 1, 76, 2 * r + 2, OUT);
  cylinderBand(b, 538, 613, CY - r, CY + r, P.body);
  for (const bx of id === 'light' ? [556, 590] : [552, 574, 596]) boilerBand(b, bx, r, BRASS);
  b.shade(564, CY, 7.6, 7.6, [OUT]);
  b.shade(564, CY, 7, 7, BRASS); // 汽包（黃銅）
  b.shade(585, CY, 6.2, 6.2, [OUT]);
  b.shade(585, CY, 5.6, 5.6, P.body); // 砂箱
  if (id === 'light') {
    // 1.1.0 輕便車頭：大大的漏斗形煙囪（黃銅的邊）
    b.shade(604, CY, 9.2, 9.2, [OUT]);
    b.shade(604, CY, 8.6, 8.6, BRASS);
    b.shade(604, CY, 7, 7, BLACK);
    b.shade(604, CY, 3.6, 3.6, ['#030304']);
  } else {
    b.shade(604, CY, 6.6, 6.6, [OUT]);
    b.shade(604, CY, 6, 6, BLACK);
    b.shade(604, CY, 3.2, 3.2, ['#030304']);
    b.set(601, CY - 4, BLACK[5]);
    b.set(602, CY - 5, BLACK[5]);
  }
  b.shade(545, CY - 6, 1.6, 1.6, BRASS); // 汽笛
  // 煙箱（前面）
  b.rect(613, CY - r + 1, 9, 2 * r - 2, OUT);
  cylinderBand(b, 614, 621, CY - r + 2, CY + r - 2, BLACK);
}

// 1.1.0 裝甲車頭：鍋爐整個用鋼板包起來（斜的兩面、中間一條稜線），鉚釘、方形的煙囪蓋
function armoredBoiler(b, P) {
  const A = P.body;
  for (const y of [TY + 5, TY + 82]) {
    b.rect(592, y, 24, 10, OUT);
    b.bevel(593, y + 1, 22, 8, A, 2);
  }
  b.rect(536, CY - 28, 86, 56, OUT);
  for (let y = CY - 27; y < CY + 27; y++) {
    for (let x = 537; x < 621; x++) {
      let k = y < CY - 1 ? 4 : y > CY ? 2 : 5; // 上面朝光、下面背光、中間的稜線
      if (y === CY - 27 || x === 537) k = 5;
      if (y === CY + 26 || x === 620) k = 1;
      if ((x - 537) % 21 === 0) k = 1; // 鋼板的接縫
      if (fbm(x / 6, y / 6, 77) > 0.72) k = Math.max(0, k - 1); // 斑駁
      b.set(x, y, A[k]);
    }
  }
  for (let x = 540; x < 619; x += 5) {
    b.set(x, CY - 25, STEEL[5]);
    b.set(x, CY + 24, STEEL[4]);
  }
  for (let s = 558; s < 621; s += 21) for (let y = CY - 23; y < CY + 23; y += 5) b.set(s + 2, y, y < CY ? STEEL[5] : STEEL[3]);
  // 方形的煙囪蓋（一條一條的縫）
  b.rect(598, CY - 7, 14, 14, OUT);
  b.bevel(599, CY - 6, 12, 12, STEEL, 2);
  for (let i = 0; i < 3; i++) b.rect(601, CY - 4 + i * 3, 8, 1, '#030304');
  b.shade(545, CY - 6, 1.6, 1.6, BRASS); // 汽笛
}

// 1.1.0 柴油車頭：長方形的引擎室（鋼板接縫）、兩個散熱風扇、前面的散熱片、小小的排氣管（不冒煙）、黃黑的警示條紋
function dieselHood(b, P) {
  const D = P.body;
  for (const y of [TY + 6, TY + 82]) {
    b.rect(594, y, 22, 9, OUT);
    b.bevel(595, y + 1, 20, 7, BLACK, 2); // 轉向架
  }
  b.rect(538, CY - 24, 82, 48, OUT);
  b.bevel(539, CY - 23, 80, 46, D, 3);
  for (let y = CY - 22; y < CY + 22; y++) if (y === CY) for (let x = 540; x < 618; x++) b.set(x, y, D[4]); // 屋頂中間的稜
  for (const sx of [556, 574, 592]) b.rect(sx, CY - 23, 1, 46, D[1]);
  for (const fx of [565, 583]) {
    b.shade(fx, CY, 9.2, 9.2, [OUT]);
    b.shade(fx, CY, 8.4, 8.4, BLACK);
    for (let a = 0; a < 5; a++) {
      const t = (a / 5) * Math.PI * 2 + 0.3;
      b.bar(fx, CY, fx + Math.cos(t) * 7, CY + Math.sin(t) * 7, 2, STEEL);
    }
    b.shade(fx, CY, 2.2, 2.2, STEEL);
  }
  for (let y = CY - 20; y < CY + 20; y += 3) b.rect(598, y, 16, 1, D[0]); // 散熱片
  for (const ey of [CY - 13, CY + 13]) {
    b.shade(548, ey, 3.4, 3.4, [OUT]);
    b.shade(548, ey, 2.8, 2.8, BLACK);
    b.set(548, ey, '#030304');
  }
  for (let y = CY - 23; y < CY + 23; y++) for (let x = 615; x < 619; x++) b.set(x, y, Math.floor((x + y) / 3) % 2 ? '#d8b02a' : '#1a1a1a');
}

// 1.1.0 工程車頭：北邊走道上的吊臂（桁架、黃黑條紋的尖端、垂下來的吊鉤）、底座
function craneBoom(b) {
  const Y = CY - 31;
  const x0 = 542;
  const x1 = 630;
  b.rect(x0, Y - 5, x1 - x0, 11, OUT);
  for (let x = x0 + 1; x < x1 - 1; x++) {
    for (let y = Y - 4; y <= Y + 4; y++) b.set(x, y, '#0c0c0e');
    b.set(x, Y - 4, YEL[5]);
    b.set(x, Y - 3, YEL[3]);
    b.set(x, Y + 3, YEL[2]);
    b.set(x, Y + 4, YEL[1]);
    const k = (x - x0) % 8;
    b.set(x, Y - 3 + Math.round((k * 6) / 8), YEL[3]);
    if (x1 - x < 10) for (let y = Y - 4; y <= Y + 4; y++) b.set(x, y, Math.floor((x + y) / 2) % 2 ? '#d8b02a' : '#1a1a1a');
  }
  b.shade(x0 + 2, Y, 6.6, 6.6, [OUT]);
  b.shade(x0 + 2, Y, 6, 6, BLACK);
  b.shade(x0 + 2, Y, 2.4, 2.4, STEEL);
  b.bar(x1 - 4, Y + 4, x1 - 4, Y + 11, 1, STEEL);
  b.shade(x1 - 4, Y + 13, 2.4, 2.4, STEEL);
}

// 1.1.0 破障車頭：前面一把很大的犁（生鏽的鋼板、中間的稜、鉚釘），取代排障器、緩衝器
function plowArt(b) {
  for (let x = 624; x < 641; x++) {
    const half = 45 * (1 - (x - 624) / 18);
    for (let y = Math.floor(CY - half); y <= CY + half; y++) {
      const edge = y <= CY - half + 1 || y >= CY + half - 1 || x === 624;
      let k = y < CY ? 4 : 2;
      if (Math.abs(y - CY) <= 1) k = 5;
      if (fbm(x / 4, y / 5, 313) > 0.7) k--;
      b.set(x, y, edge ? OUT : RUST[k]);
    }
  }
  for (let x = 626; x < 638; x += 3) {
    const half = 45 * (1 - (x - 624) / 18) - 3;
    b.set(x, Math.round(CY - half), STEEL[5]);
    b.set(x, Math.round(CY + half), STEEL[3]);
  }
}

function locomotive(b, id = 'steam') {
  const P = LOCO_ART[id] ?? LOCO_ART.steam;
  const BODY = P.body;
  // 駕駛室
  const cx0 = 488;
  const cx1 = 538;
  b.rect(cx0, TY + 8, cx1 - cx0, 80, OUT);
  diamondPlate(b, cx0 + 4, TY + 12, 40, 72);
  for (const [x, y, w, h] of [[cx0 + 1, TY + 9, cx1 - cx0 - 2, 4], [cx0 + 1, TY + 83, cx1 - cx0 - 2, 4]]) b.bevel(x, y, w, h, BODY, 3);
  b.bevel(cx0 + 1, TY + 9, 4, 22, BODY, 3);
  b.bevel(cx0 + 1, TY + 65, 4, 22, BODY, 3);
  if (id === 'armored') for (const y of [TY + 10, TY + 85]) for (let x = cx0 + 3; x < cx1 - 3; x += 5) b.set(x, y, STEEL[5]); // 鉚釘
  aoBelow(b, cx0 + 5, cx1 - 6, TY + 13, 4, 0.5);
  // 0.96 上下兩邊原本有鐵門（殭屍拆得開）；1.12.0 拿掉了：駕駛室只能從煤水車的走道進去（牆照樣是完整的）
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
  if (id !== 'diesel') {
    b.bar(498, CY + 26, 512, CY + 18, 2, WOOD); // 鏟子
    b.rect(511, CY + 15, 5, 5, STEEL[2]);
    for (let i = 0; i < 6; i++) b.shade(495 + i * 3, CY + 30 + (i % 2), 1.4, 1.2, COAL);
  }
  // 走道（鍋爐兩邊）
  for (const y of [TY + 14, TY + 72]) {
    b.rect(538, y - 1, 80, 12, OUT);
    diamondPlate(b, 538, y, 78, 10);
    for (let x = 540; x < 616; x += 9) {
      const ry = y === TY + 14 ? y + 1 : y + 8;
      b.set(x, ry, STEEL[5]);
    }
  }
  if (id === 'diesel') dieselHood(b, P);
  else if (id === 'armored') armoredBoiler(b, P);
  else steamBoiler(b, P, id);
  // 前面的樑、緩衝器、大燈、排障器（1.1.0 破障車頭：大犁）
  b.rect(621, TY + 6, 7, 84, OUT);
  b.bevel(622, TY + 7, 5, 82, P.beam, 2);
  if (id === 'diesel') for (let y = TY + 7; y < TY + 89; y++) for (let x = 622; x < 627; x++) if (Math.floor((x + y) / 3) % 2) b.set(x, y, '#d8b02a');
  if (id !== 'plow') {
    buffer(b, 629, TY + 16);
    buffer(b, 629, TY + 80);
  }
  b.rect(614, CY - 4, 8, 8, OUT);
  b.bevel(615, CY - 3, 6, 6, BLACK, 2);
  b.shade(620, CY, 2.2, 2.2, ['#d8c890', '#fff4c8', '#ffffff']);
  if (id === 'plow') plowArt(b);
  else {
    for (let x = 628; x < 640; x++) {
      const half = 34 * (1 - (x - 628) / 15);
      for (let y = Math.floor(CY - half); y <= CY + half; y++) {
        const edge = y <= CY - half + 1 || y >= CY + half - 1;
        const slat = Math.floor((Math.abs(y - CY) + (x - 628) * 1.5) / 3) % 2;
        b.set(x, y, edge ? OUT : slat ? P.slat[0] : P.slat[1]);
      }
    }
  }
  if (id === 'crane') craneBoom(b);
}

function blood(b, cx, cy, r, seed) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r * 1.4); x <= cx + r * 1.4; x++) {
      const d = Math.hypot((x - cx) / 1.4, y - cy) / r + (fbm(x / 3, y / 3, seed) - 0.5) * 0.9;
      if (d < 1) b.blend(x, y, BLOOD[d < 0.5 ? 0 : 1], 0.8);
    }
  }
}

function deadTree(b, cx, cy) {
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

function puddle(b, cx, cy, rx, ry) {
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


// ---------- 車站、田（地圖的像素座標） ----------

// 月台：水泥板、黃色導盲磚、月台邊、月台側面的陰影（y1 是月台最下面）
function platformMap(b, x0, x1, y0, y1) {
  const c1 = y1 - 24;
  for (let y = y0; y < c1; y++) {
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
      b.set(x, c1 + j, dot ? '#d8b448' : j === 0 ? '#8a6c22' : j === 7 ? '#7a5e1c' : '#b8942e');
    }
    const curb = [CONC[6], CONC[5], CONC[5], CONC[4], CONC[4], CONC[4], CONC[3], CONC[1]];
    for (let j = 0; j < 8; j++) b.set(x, c1 + 8 + j, x % 48 === 0 && j > 0 ? CONC[1] : curb[j]);
    for (let j = 0; j < 8; j++) b.set(x, c1 + 16 + j, mix('#141514', CONC[1], j / 10));
  }
  // 月台的尾巴：斜坡
  for (let y = y0; y < y1; y++) {
    for (let x = x1; x < x1 + 14; x++) {
      if (x - x1 > ((y - y0) / (y1 - y0)) * 12 + 2) continue;
      b.set(x, y, CONC[clamp(2 - Math.floor((x - x1) / 5) + (hash2(x, y, 69) < 0.2 ? 1 : 0), 0, 6)]);
    }
  }
}

// 籬笆（一格一格；缺口不畫）：兩條橫木＋格子邊上的柱子
function fenceRow(b, row, gaps, w) {
  const y = row * T16 + 5;
  for (let tx = 0; tx < w; tx++) {
    if (gaps.includes(tx)) continue;
    const x = tx * T16;
    for (const ry of [y + 1, y + 4]) {
      b.rect(x, ry - 1, 16, 3, OUT);
      for (let k = 0; k < 16; k++) {
        b.set(x + k, ry, PLANK[hash2(x + k, ry, 115) < 0.2 ? 2 : 3]);
        b.blend(x + k + 1, ry + 2, '#000000', 0.3);
      }
    }
  }
  for (let tx = 0; tx <= w; tx++) {
    const has = (k) => k >= 0 && k < w && !gaps.includes(k);
    if (!has(tx) && !has(tx - 1)) continue;
    const x = tx * T16 - 3;
    b.rectA(x + 1, y + 2, 6, 6, '#000000', 0.35);
    b.rect(x - 1, y - 1, 7, 8, OUT);
    b.bevel(x, y, 5, 6, WOOD, 3);
  }
}

function stationLayer(b, W, H, field = true, lay = LAY0) {
  grass(b, 0, 0, W, H);
  const cy = TRACK_Y * T16;
  const P = STATION.platform;
  ballast(b, 0, (P.y1 + 1) * T16 - 4, W, cy + 62);
  track(b, -4, W, cy);
  const R = STATION.roof;
  roof(b, R.x0 * T16, R.y0 * T16, (R.x1 + 1) * T16, (R.y1 + 1) * T16);
  platformMap(b, P.x0 * T16, (P.x1 + 1) * T16, P.y0 * T16, (P.y1 + 1) * T16);
  // 屋頂投在月台上的影子
  for (let y = 0; y < 7; y++) for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x++) b.blend(x + 3, (R.y1 + 1) * T16 + y, '#000000', 0.4 * (1 - y / 7));
  const Tw = STATION.tower;
  waterTower(b, Tw.x * T16 + 8, Tw.y * T16 + 8, (Tw.r + 0.3) * T16);
  for (const l of STATION.lamps) lampPost(b, l.x * T16 + 8, l.y * T16 + 11);
  for (const s of STATION.benches) bench(b, s.x * T16 + 2, s.y * T16 + 4, s.w * T16 - 4);
  const S = STATION.sign;
  sign(b, S.x * T16, S.y * T16 + 1, S.w * T16, 14);
  STATION.crates.forEach((c, i) => crate(b, c.x * T16 + 1, c.y * T16 + 1, 14, 14, i === 1 ? OLIVE : PLANK));
  // 月台上的血、紙屑、行李箱
  blood(b, 26 * T16, 12 * T16, 5, 121);
  for (let i = 0; i < 6; i++) b.rect((4 + i * 7) * T16 + 3, (8 + (i % 3) * 3) * T16 + 5, 5, 3, i % 2 ? '#c8c0a8' : '#d8d0b8');
  b.rect(27 * T16 + 2, 8 * T16 + 4, 12, 8, OUT);
  b.bevel(27 * T16 + 3, 8 * T16 + 5, 10, 6, ramp('#6a4a2a', 5), 2);
  // 田：籬笆、枯樹、水窪、血跡
  if (field) {
    const F = fieldOf(lay); // 0.98 加掛了車廂：車頭那一邊的跟著往右移
    fenceRow(b, FIELD.fenceY, F.gaps, Math.ceil(W / T16));
    for (const t of F.trees) deadTree(b, t.x * T16 + 8, t.y * T16 + 8);
  }
  puddle(b, 26 * T16, 30 * T16, 16, 7);
  puddle(b, 46 * T16, 39 * T16, 12, 5);
  for (let i = 0; i < 6; i++) blood(b, (6 + i * 9) * T16, (28 + (i % 3) * 4) * T16, 4 + (i % 3) * 2, 140 + i);
}

// ---------- 0.79 搜刮站：田裡的小屋、箱子 ----------
const SHED = ramp('#4e3a28', 6, 0.62, 0.34);
function cabinetArt(b, x, y) {
  b.rectA(x + 2, y + 3, 14, 14, '#000000', 0.4);
  b.rect(x, y, 14, 14, OUT);
  b.bevel(x + 1, y + 1, 12, 12, STEEL, 2);
  b.rect(x + 6, y + 2, 1, 10, STEEL[0]);
  b.set(x + 5, y + 7, STEEL[5]);
  b.set(x + 8, y + 7, STEEL[5]);
}
function medboxArt(b, x, y) {
  b.rectA(x + 2, y + 3, 14, 12, '#000000', 0.4);
  b.rect(x, y + 1, 14, 12, OUT);
  b.bevel(x + 1, y + 2, 12, 10, ramp('#c8c4b4', 5), 3);
  b.rect(x + 6, y + 4, 2, 6, '#b8322a');
  b.rect(x + 4, y + 6, 6, 2, '#b8322a');
}
// 0.86 搜刮站的房子、地面、箱子（照 mapgen_loot.js 的 lootMap 畫）
const WALL_MAT = {
  wood: { wall: SHED, floor: PLANK },
  brick: { wall: ramp('#6a3a2c', 6, 0.6, 0.3), floor: ramp('#5a4a3a', 6, 0.6, 0.3) },
  concrete: { wall: ramp('#5c5e60', 6, 0.6, 0.32), floor: CONC },
  steel: { wall: STEEL, floor: ramp('#3e4246', 6, 0.6, 0.3) },
  rust: { wall: ramp('#7a4028', 6, 0.62, 0.34), floor: ramp('#3a3230', 6, 0.6, 0.3) }, // 1.29.0 殘骸：生鏽的車廂鐵皮
};
const CONTAINER_COLORS = ['#8a3a2a', '#2e4a6a', '#3e5a34', '#8a6a2a', '#26282c']; // 0.92 最後一個：機車頭（調車場）
const YARD = { concrete: CONC, asphalt: ramp('#2c2e30', 6, 0.6, 0.25), coal: COAL, dirt: DIRT };

function gunboxArt(b, x, y) {
  b.rectA(x + 2, y + 3, 14, 12, '#000000', 0.4);
  b.rect(x, y + 1, 14, 12, OUT);
  b.bevel(x + 1, y + 2, 12, 10, OLIVE, 2);
  b.rect(x + 3, y + 5, 8, 1, OLIVE[4]);
  b.rect(x + 3, y + 8, 8, 1, OLIVE[0]);
  b.set(x + 6, y + 6, '#e8e0c8');
  b.set(x + 7, y + 6, '#e8e0c8');
}
function toolboxArt(b, x, y) {
  b.rectA(x + 2, y + 4, 14, 10, '#000000', 0.4);
  b.rect(x, y + 3, 14, 10, OUT);
  b.bevel(x + 1, y + 4, 12, 8, ramp('#a8322a', 5), 2);
  b.rect(x + 4, y + 1, 6, 3, OUT);
  b.rect(x + 5, y + 2, 4, 1, STEEL[3]);
  b.rect(x + 1, y + 7, 12, 1, ramp('#a8322a', 5)[0]);
}
// 0.87 搜刮站的擺設（照 mapgen_loot.js 的 props 畫）：每一種一個函式，x、y 是像素，w、h 是格子
const RED = ramp('#8a3226', 5);
const YEL = ramp('#c8a030', 6, 0.6, 0.3);
const ORANGE = ramp('#c8642a', 5);
const BLUE = ramp('#2e4a6a', 5);
const WHITE = ramp('#c8c4b4', 5);
const BED_SHEET = ramp('#6a7a8a', 5);
const HAY = ramp('#b8963a', 5, 0.6, 0.3);
const STONE = ramp('#6a6a64', 6);
const shadow = (b, x, y, w, h) => b.rectA(x + 3, y + 4, w, h, '#000000', 0.35);
const box3 = (b, x, y, w, h, rm, k = 2) => {
  b.rect(x, y, w, h, OUT);
  b.bevel(x + 1, y + 1, w - 2, h - 2, rm, k);
};

const PROP_ART = {
  // 廚房的流理台：木頭的櫃子、上面淺色的檯面、一個水槽
  counter(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    box3(b, x, y, w * 16, h * 16, PLANK, 2);
    b.rect(x + 2, y + 2, w * 16 - 4, 4, WHITE[3]);
    b.rect(x + 6, y + 4, 8, h * 16 - 8, STEEL[1]);
    b.rect(x + 7, y + 5, 6, h * 16 - 10, STEEL[3]);
  },
  stove(b, x, y) {
    shadow(b, x, y, 16, 16);
    box3(b, x, y, 16, 16, BLACK, 2);
    b.shade(x + 5, y + 5, 2.4, 2.4, [BLACK[0], BLACK[4]]);
    b.shade(x + 11, y + 11, 2.4, 2.4, [BLACK[0], BLACK[4]]);
    b.rect(x + 11, y + 3, 3, 2, '#c84a2a');
  },
  table(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    box3(b, x + 1, y + 1, w * 16 - 2, h * 16 - 2, WOOD, 3);
    for (let k = 4; k < h * 16 - 4; k += 4) b.rect(x + 2, y + k, w * 16 - 4, 1, WOOD[2]);
    b.rect(x + w * 8 - 2, y + h * 8 - 2, 4, 4, WHITE[2]); // 碗
  },
  bed(b, x, y, w, h, dir) {
    const W = w * 16;
    const H = h * 16;
    shadow(b, x, y, W, H);
    box3(b, x, y, W, H, WOOD, 2);
    b.rect(x + 2, y + 2, W - 4, H - 4, WHITE[3]);
    if (dir === 0) {
      b.rect(x + 3, y + 3, 7, H - 6, WHITE[4]); // 枕頭
      b.rect(x + 12, y + 2, W - 14, H - 4, BED_SHEET[2]); // 被子
    } else {
      b.rect(x + 3, y + 3, W - 6, 7, WHITE[4]);
      b.rect(x + 2, y + 12, W - 4, H - 14, BED_SHEET[2]);
    }
  },
  wardrobe(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    box3(b, x, y, w * 16, h * 16, PLANK, 2);
    if (w > h) b.rect(x + w * 8, y + 2, 1, h * 16 - 4, PLANK[0]);
    else b.rect(x + 2, y + h * 8, w * 16 - 4, 1, PLANK[0]);
    b.set(x + w * 8 - 2, y + h * 8 - 1, BRASS[4]);
    b.set(x + w * 8 + 2, y + h * 8 - 1, BRASS[4]);
  },
  // 雜貨店的貨架：木頭架子，上面一格一格的貨（罐頭、紙箱）
  shelf(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    box3(b, x, y, w * 16, h * 16, WOOD, 1);
    const cols = ['#b8322a', '#d8c070', '#4a7aaa', '#6a9a4a', '#e8e0c8', '#a87a3a'];
    for (let i = 2; i < w * 16 - 4; i += 4) b.rect(x + i, y + 3, 3, h * 16 - 6, cols[Math.floor(hash2(x + i, y, 361) * cols.length)]);
  },
  well(b, x, y) {
    b.shade(x + 18, y + 19, 15, 15, ['#000000']);
    b.shade(x + 16, y + 16, 15.5, 15.5, [OUT]);
    b.shade(x + 16, y + 16, 15, 15, STONE);
    b.shade(x + 16, y + 16, 9, 9, [OUT]);
    b.shade(x + 16, y + 16, 8, 8, ['#0a141a', '#12202a']);
    b.bar(x + 2, y + 16, x + 30, y + 16, 2, WOOD); // 架子
  },
  hay(b, x, y) {
    shadow(b, x, y, 16, 14);
    box3(b, x, y + 1, 16, 14, HAY, 2);
    for (let k = 3; k < 14; k += 3) b.rect(x + 2, y + 1 + k, 12, 1, HAY[1]);
  },
  cart(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    for (const wx of [x + 6, x + w * 16 - 6]) for (const wy of [y + 2, y + h * 16 - 2]) b.shade(wx, wy, 3.5, 3.5, [OUT, WOOD[1]]);
    box3(b, x + 2, y + 3, w * 16 - 4, h * 16 - 6, PLANK, 2);
    b.bar(x + w * 16 - 2, y + h * 8, x + w * 16 + 8, y + h * 8, 2, WOOD);
  },
  // 工廠：輸送帶（鐵框、一條一條的滾輪）
  conveyor(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    shadow(b, x, y, W, H);
    box3(b, x, y + 2, W, H - 4, STEEL, 1);
    b.rect(x + 2, y + 4, W - 4, H - 8, '#26282a');
    for (let i = 3; i < W - 3; i += 4) b.rect(x + i, y + 4, 1, H - 8, '#3a3c3e');
  },
  machine(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    shadow(b, x, y, W, H);
    box3(b, x, y, W, H, GREEN, 2);
    b.rect(x + 4, y + 4, W - 8, 8, OUT);
    b.rect(x + 5, y + 5, W - 10, 6, '#3a5a4a');
    b.set(x + 6, y + 7, '#7af098');
    b.set(x + 9, y + 7, '#ffd060');
    b.shade(x + W / 2, y + H - 9, 4, 4, [OUT, STEEL[2]]);
  },
  workbench(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    box3(b, x, y, w * 16, h * 16, WOOD, 3);
    b.rect(x + 3, y + 4, 5, 6, STEEL[1]); // 虎鉗
    b.bar(x + 12, y + 6, x + w * 16 - 4, y + 9, 1.5, STEEL); // 扳手
  },
  drum(b, x, y, w, h, dir) {
    b.shade(x + 9, y + 10, 6, 6, ['#000000']);
    b.shade(x + 8, y + 8, 6.6, 6.6, [OUT]);
    b.shade(x + 8, y + 8, 6, 6, (x + y) % 3 === 0 ? BLUE : RED);
    b.shade(x + 8, y + 8, 3, 3, [OUT]);
  },
  // 棧板貨架：橘色的柱子、上面一層一層的紙箱
  rack(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    shadow(b, x, y, W, H);
    b.rect(x, y, W, H, OUT);
    b.rect(x + 1, y + 1, W - 2, H - 2, '#2a2a2a');
    for (let k = 1; k < h; k++) b.rect(x + 1, y + k * 16, W - 2, 1, ORANGE[3]);
    for (let k = 0; k < h; k++) if (hash2(x, y + k, 371) < 0.75) b.bevel(x + 3, y + k * 16 + 3, W - 6, 10, ramp('#9a7a4a', 5), 2);
    b.rect(x, y, 2, H, ORANGE[2]);
    b.rect(x + W - 2, y, 2, H, ORANGE[2]);
  },
  desk(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    box3(b, x, y, w * 16, h * 16, PLANK, 3);
    b.rect(x + 4, y + 4, 8, 6, WHITE[4]); // 紙
    b.rect(x + w * 16 - 9, y + 3, 5, 5, OUT); // 檯燈
    b.set(x + w * 16 - 7, y + 5, '#ffd060');
  },
  // 貨車（從上面看）：車頭（駕駛座）、後面的貨箱
  truck(b, x, y, w, h, dir) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 4, y + 6, W, H, '#000000', 0.45);
    const cab = 24;
    box3(b, x, y + 4, cab, H - 8, (dir ?? 0) % 2 ? BLUE : RED, 2);
    b.rect(x + 3, y + 8, 6, H - 16, '#22343e'); // 擋風玻璃
    box3(b, x + cab, y, W - cab, H, WHITE, 2);
    for (let i = x + cab + 6; i < x + W - 4; i += 8) b.rect(i, y + 2, 1, H - 4, WHITE[1]);
  },
  pallet(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    for (let k = 0; k < h * 16 - 2; k += 5) b.bevel(x + 1, y + 1 + k, w * 16 - 2, 4, PLANK, 2);
  },
  // 1.31.0 海港：漁船、渡輪、貨輪、造船廠蓋到一半的船殼（都停在水上）
  boat(b, x, y, w, h, dir) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 4, y + 6, W, H, '#000000', 0.35);
    const hull = [BLUE, RED, OLIVE][(dir ?? 0) % 3];
    b.shade(x + W / 2, y + H / 2, W / 2 - 1, H / 2 - 2, hull, 0.1, 0.9, x); // 船身（兩頭尖）
    b.shade(x + W / 2, y + H / 2, W / 2 - 5, H / 2 - 6, PLANK, 0.1, 0.9, y); // 甲板
    box3(b, x + W * 0.55, y + H / 2 - 8, 22, 16, WHITE, 2); // 駕駛艙
    b.rect(x + W * 0.55 + 4, y + H / 2 - 5, 14, 4, '#1e2a32');
    b.bar(x + 10, y + H / 2, x + W * 0.5, y + H / 2, 1, STEEL); // 漁網的桿子
  },
  ferry(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 6, y + 8, W, H, '#000000', 0.4);
    box3(b, x, y, W, H, WHITE, 2);
    b.rect(x, y + H - 8, W, 4, BLUE[2]); // 吃水線
    box3(b, x + W * 0.2, y + 8, W * 0.55, H - 22, WHITE, 2); // 客艙
    for (let i = x + W * 0.2 + 8; i < x + W * 0.75 - 8; i += 14) b.rect(i, y + 14, 8, 6, '#1e2a32');
    b.rect(x + W * 0.8, y + 10, 10, 18, RED[2]); // 煙囪
  },
  freighter(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 8, y + 10, W, H, '#000000', 0.45);
    box3(b, x, y, W, H, ramp('#5a2a26', 6), 2); // 紅色的船身
    b.rect(x + 4, y + 4, W - 8, H - 8, STEEL[1]); // 甲板
    for (let i = 0; i < 6; i++) { // 甲板上的貨櫃
      const cx = x + 10 + i * ((W - 70) / 6);
      box3(b, cx, y + 10, (W - 80) / 6, H - 20, ramp(CONTAINER_COLORS[i % 4], 6, 0.6, 0.3), 2);
    }
    box3(b, x + W - 52, y + 6, 40, H - 12, WHITE, 2); // 船橋
    b.rect(x + W - 46, y + 12, 28, 6, '#1e2a32');
  },
  hull(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 6, y + 8, W, H, '#000000', 0.45);
    b.shade(x + W / 2, y + H / 2, W / 2 - 1, H / 2 - 1, RUST, 0.1, 0.9, x); // 蓋到一半的船殼（鏽）
    b.shade(x + W / 2, y + H / 2, W / 2 - 8, H / 2 - 8, STEEL, 0.1, 0.9, y);
    for (let i = x + 14; i < x + W - 14; i += 12) b.rect(i, y + 6, 2, H - 12, RUST[1]); // 一根一根的肋骨
    for (const k of [0.25, 0.5, 0.75]) b.bar(x + W * k, y - 4, x + W * k, y + H + 4, 2, YEL); // 鷹架
  },
  // 1.30.0 市區：路邊停的車（dir：顏色）、公車、市場的攤位（條紋的遮陽布）
  car(b, x, y, w, h, dir) {
    const W = w * 16;
    const H = h * 16;
    const C = [RED, BLUE, WHITE, YEL, BLACK][(dir ?? 0) % 5];
    b.rectA(x + 4, y + 5, W, H, '#000000', 0.45);
    box3(b, x + 2, y + 3, W - 4, H - 6, C, 2);
    b.rect(x + W * 0.3, y + 6, W * 0.4, H - 12, '#1e2a32'); // 車窗
    b.rect(x + W * 0.3 + 2, y + 8, W * 0.4 - 4, H - 16, C[3]); // 車頂
    for (const wx of [x + 7, x + W - 9]) {
      b.rect(wx, y + 1, 4, 3, OUT);
      b.rect(wx, y + H - 4, 4, 3, OUT);
    }
  },
  bus(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 5, y + 6, W, H, '#000000', 0.45);
    box3(b, x, y + 2, W, H - 4, ramp('#3e6a4a', 5), 2);
    for (let i = x + 8; i < x + W - 10; i += 12) b.rect(i, y + 5, 9, H - 10, '#1e2a32');
    b.rect(x + W - 8, y + 6, 5, H - 12, WHITE[3]);
  },
  stall(b, x, y, w, h, dir) {
    const W = w * 16;
    const H = h * 16;
    shadow(b, x, y, W, H);
    box3(b, x + 2, y + H / 2, W - 4, H / 2 - 2, PLANK, 2); // 攤子的檯面
    const C = [RED, BLUE, ORANGE, OLIVE][(dir ?? 0) % 4];
    for (let i = 0; i < W - 2; i += 6) b.rect(x + 1 + i, y + 1, 3, H / 2 - 2, C[2]); // 條紋的遮陽布
    for (let i = 3; i < W - 2; i += 6) b.rect(x + 1 + i, y + 1, 3, H / 2 - 2, WHITE[3]);
    for (let k = 0; k < 4; k++) b.shade(x + 6 + k * (W - 12) / 3, y + H * 0.7, 2, 2, k % 2 ? ORANGE : OLIVE); // 菜、水果
  },
  // 1.29.0 殘骸：翻倒的車頭（側躺：鍋爐的圓筒、駕駛室、輪子朝外）
  locowreck(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 6, y + 8, W, H, '#000000', 0.5);
    box3(b, x, y + 6, W - 20, H - 12, BLACK, 2); // 鍋爐
    for (let i = x + 10; i < x + W - 28; i += 14) b.rect(i, y + 8, 2, H - 16, BLACK[3]);
    box3(b, x + W - 24, y, 24, H, ramp('#3a4a34', 6), 2); // 駕駛室
    b.rect(x + W - 18, y + 6, 10, 8, '#1a2228');
    for (let i = x + 8; i < x + W - 26; i += 18) {
      b.shade(i + 6, y + H - 4, 6, 6, STEEL); // 輪子
      b.shade(i + 6, y + H - 4, 2, 2, [OUT]);
    }
    b.shade(x + 14, y + 4, 5, 3, RUST); // 鏽
  },
  // 1.29.0 殘骸：掉出來的轉向架（兩個輪子、一根軸）
  bogie(b, x, y, w, h) {
    const W = w * 16;
    b.rectA(x + 3, y + 5, W, h * 16, '#000000', 0.45);
    b.rect(x + 4, y + 6, W - 8, 4, STEEL[1]);
    b.shade(x + 7, y + 8, 6, 6, BLACK);
    b.shade(x + W - 7, y + 8, 6, 6, BLACK);
    b.shade(x + 7, y + 8, 2, 2, STEEL);
    b.shade(x + W - 7, y + 8, 2, 2, STEEL);
  },
  scrap(b, x, y, w, h) {
    b.shade(x + w * 8 + 3, y + h * 8 + 4, w * 8, h * 8, ['#000000'], 0, 0.6, x);
    b.shade(x + w * 8, y + h * 8, w * 8, h * 8, ramp('#5a4a40', 5), 0, 0.7, y);
    for (let i = 0; i < 14; i++) {
      const ax = x + 4 + hash2(i, x, 381) * (w * 16 - 8);
      const ay = y + 4 + hash2(i, y, 383) * (h * 16 - 8);
      b.bar(ax, ay, ax + (hash2(i, 1, 385) - 0.5) * 12, ay + (hash2(i, 2, 385) - 0.5) * 10, 1.6, i % 3 ? STEEL : ramp('#8a4a2a', 5));
    }
  },
  forklift(b, x, y) {
    shadow(b, x, y, 28, 28);
    box3(b, x + 2, y + 4, 20, 24, YEL, 2);
    b.rect(x + 6, y + 8, 12, 8, '#26282a');
    b.rect(x + 22, y + 8, 8, 2, STEEL[3]);
    b.rect(x + 22, y + 18, 8, 2, STEEL[3]);
  },
  // 煤場：運煤車（裝滿煤的鐵車廂）、裝煤塔
  hopper(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 4, y + 6, W, H, '#000000', 0.45);
    box3(b, x, y, W, H, BLACK, 2);
    for (let i = 0; i < W - 8; i++) for (let j = 0; j < H - 8; j++) b.set(x + 4 + i, y + 4 + j, COAL[clamp(Math.floor(fbm((x + i) / 5, (y + j) / 5, 391) * 6), 0, 5)]);
    for (const k of [W / 3, (W * 2) / 3]) b.rect(x + k, y + 2, 2, H - 4, BLACK[1]);
  },
  tower(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 8, y + 10, W, H, '#000000', 0.5);
    box3(b, x, y, W, H, ramp('#5a4a3a', 6), 2);
    b.bar(x + 2, y + 2, x + W - 2, y + H - 2, 2, STEEL);
    b.bar(x + W - 2, y + 2, x + 2, y + H - 2, 2, STEEL);
    b.rect(x + W / 2 - 5, y + H / 2 - 5, 10, 10, OUT);
    b.rect(x + W / 2 - 4, y + H / 2 - 4, 8, 8, COAL[2]);
  },
  locker(b, x, y) {
    shadow(b, x, y, 14, 16);
    box3(b, x + 1, y, 14, 16, STEEL, 2);
    for (let k = 3; k < 9; k += 2) b.rect(x + 4, y + k, 8, 1, STEEL[1]);
  },
  // 倉庫區：警衛亭（從上面看是屋頂）、貨櫃（浪板的頂）
  booth(b, x, y, w, h) {
    b.rectA(x + 5, y + 7, w * 16, h * 16, '#000000', 0.5);
    box3(b, x, y, w * 16, h * 16, WHITE, 3);
    b.rect(x + 4, y + 4, w * 16 - 8, 3, '#22343e');
    b.rect(x + 3, y + h * 16 - 6, w * 16 - 6, 2, RED[2]);
  },
  // 0.92 貯木站的原木堆（橫放的一根根原木，看得到截面的年輪）、候車的長椅
  logs(b, x, y, w, h) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 4, y + 6, W, H, '#000000', 0.5);
    const bark = ramp('#5a4028', 6);
    for (let k = 0; k * 5 < H - 2; k++) {
      const ly = y + 1 + k * 5;
      box3(b, x + (k % 2) * 3, ly, W - 3, 5, bark, 1);
      b.shade(x + (k % 2) * 3 + 3, ly + 2.5, 2.4, 2.4, ramp('#b08a58', 4));
      b.set(x + (k % 2) * 3 + 3, ly + 2, '#6a4a2a');
    }
  },
  bench(b, x, y, w, h) {
    shadow(b, x, y, w * 16, h * 16);
    if (h > w) {
      // 直放的（0.92 審查）
      box3(b, x + 4, y + 1, 7, h * 16 - 2, PLANK, 1);
      for (let i = y + 4; i < y + h * 16 - 3; i += 4) b.rect(x + 5, i, 5, 1, PLANK[1]);
      return;
    }
    box3(b, x + 1, y + 4, w * 16 - 2, 7, PLANK, 1);
    for (let i = x + 4; i < x + w * 16 - 3; i += 4) b.rect(i, y + 5, 1, 5, PLANK[1]);
  },
  ship(b, x, y, w, h, color) {
    const W = w * 16;
    const H = h * 16;
    b.rectA(x + 5, y + 7, W, H, '#000000', 0.5);
    const rm = ramp(CONTAINER_COLORS[color ?? 0], 6, 0.6, 0.3);
    box3(b, x, y, W, H, rm, 3);
    for (let i = 4; i < W - 3; i += 4) b.rect(x + i, y + 2, 1, H - 4, rm[1]);
    b.rect(x + 2, y + 2, 3, H - 4, rm[5]);
    // 1.40.0 貨櫃編號（白色的字：四個英文字母＋六個數字，照位置）
    if (W >= 64 && NUMBERS) {
      const pre = ['MSKU', 'TGHU', 'CMAU', 'HLXU', 'OOLU', 'TCKU'][Math.floor(hash2(x, y, 381) * 6)];
      const num = String(100000 + Math.floor(hash2(y, x, 383) * 899999));
      pixText(b, x + 7, y + 5, `${pre} ${num}`, '#e8e4d8', 0.85);
    }
  },
  // 1.40.0 廢車：燒過、生鏽（dir 0～3 顏色，+4 直的）
  wreckcar(b, x, y, w, h, dir) {
    const W = w * 16;
    const H = h * 16;
    const vert = (dir ?? 0) >= 4;
    b.rectA(x + 4, y + 5, W, H, '#000000', 0.4);
    const C = ramp(['#4a3a30', '#3a3430', '#5a4030', '#2e2a28'][(dir ?? 0) % 4], 6, 0.6, 0.3);
    if (vert) box3(b, x + 3, y + 2, W - 6, H - 4, C, 2);
    else box3(b, x + 2, y + 3, W - 4, H - 6, C, 2);
    // 燒黑、鏽斑、碎掉的窗戶
    for (let k = 0; k < 6; k++) b.shade(x + 4 + hash2(k, x, 385) * (W - 8), y + 4 + hash2(k, y, 387) * (H - 8), 2 + hash2(k, 3, 389) * 3, 2, k % 2 ? RUST : ['#141210', '#1e1a18']);
    if (vert) b.rect(x + 6, y + H * 0.3, W - 12, H * 0.4, '#0e0c0c');
    else b.rect(x + W * 0.3, y + 6, W * 0.4, H - 12, '#0e0c0c');
    for (let k = 0; k < 5; k++) b.set(x + W * 0.3 + hash2(k, 1, 391) * W * 0.4, y + 6 + hash2(k, 2, 393) * (H - 12), '#8aa0a8'); // 玻璃碎片
    // 掉了一個輪子
    if (vert) for (const wy of [y + 7, y + H - 9]) b.rect(x + 1, wy, 3, 4, OUT);
    else for (const wx of [x + 7, x + W - 9]) b.rect(wx, y + 1, 4, 3, OUT);
  },
  // 1.40.0 電線桿：木頭的柱子（從上面看）、橫擔、白色的礙子
  pole(b, x, y) {
    b.rectA(x + 9, y + 9, 6, 6, '#000000', 0.45);
    b.shade(x + 8, y + 8, 3.2, 3.2, WOOD);
    b.rect(x + 1, y + 7, 14, 2, WOOD[1]);
    b.rect(x + 1, y + 7, 14, 1, WOOD[3]);
    for (const k of [2, 13]) {
      b.set(x + k, y + 6, '#e8e8e0');
      b.set(x + k, y + 9, '#9a9a90');
    }
  },
};

// ---------- 1.40.0 後兩段的細節 ----------
let NUMBERS = false; // 這一張地圖的貨櫃要不要畫編號（後兩段）
// 3×5 的小字（貨櫃編號）
const GLYPH = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111',
  6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111', A: '010101111101101', C: '111100100100111',
  G: '111100101101111', H: '101101111101101', K: '101110100110101', L: '100100100100111', M: '101111111101101', O: '111101101101111',
  S: '111100111001111', T: '111010010010010', U: '101101101101111', X: '101101010101101',
};
function pixText(b, x, y, text, c, a) {
  let cx = x;
  for (const ch of text) {
    const g = GLYPH[ch];
    if (g) for (let i = 0; i < 15; i++) if (g[i] === '1') b.blend(cx + (i % 3), y + Math.floor(i / 3), c, a);
    cx += 4;
  }
}
// 柏油路的標線：兩邊的白線（虛線）、兩頭的斑馬線（夠長的路）
function roadMarks(b, R, vert) {
  const W = '#c8c8c0';
  const x0 = R.x0 * T16;
  const y0 = R.y0 * T16;
  const x1 = (R.x1 + 1) * T16;
  const y1 = (R.y1 + 1) * T16;
  if (vert) {
    for (let y = y0; y < y1; y++) if (y % 12 < 9) for (const x of [x0 + 2, x1 - 3]) b.blend(x, y, W, 0.55);
  } else {
    for (let x = x0; x < x1; x++) if (x % 12 < 9) for (const y of [y0 + 2, y1 - 3]) b.blend(x, y, W, 0.55);
  }
  const len = vert ? R.y1 - R.y0 : R.x1 - R.x0;
  if (len < 10) return;
  for (const end of [0, 1]) {
    if (vert) {
      const zy = end ? y1 - 22 : y0 + 6;
      for (let x = x0 + 5; x < x1 - 5; x++) if ((x - x0) % 6 < 3) for (let y = zy; y < zy + 14; y++) b.blend(x, y, W, 0.6);
    } else {
      const zx = end ? x1 - 22 : x0 + 6;
      for (let y = y0 + 5; y < y1 - 5; y++) if ((y - y0) % 6 < 3) for (let x = zx; x < zx + 14; x++) b.blend(x, y, W, 0.6);
    }
  }
}
// 只畫、不擋路的細節（mapgen_loot.js 的 L.decor）
function decorArt(b, list) {
  const wires = [];
  for (const d of list) {
    const [k, x, y] = d;
    const px = Math.round(x * T16);
    const py = Math.round(y * T16);
    if (k === 'manhole') {
      // 人孔蓋：圓的鐵蓋、格子紋
      for (let yy = -6; yy <= 6; yy++) {
        for (let xx = -6; xx <= 6; xx++) {
          const r = Math.hypot(xx, yy);
          if (r > 6.2) continue;
          b.set(px + xx, py + yy, r > 5.2 ? '#1a1c1e' : (xx + yy) % 3 === 0 ? '#4a4e52' : '#3a3e42');
        }
      }
      b.set(px - 2, py - 3, '#6a6e72');
    } else if (k === 'trash') {
      const v = d[3] ?? 0;
      if (v < 2) {
        // 黑色的垃圾袋（打了結）
        b.shade(px + 1, py + 2, 4, 3.4, ['#050506'], 0, 0.3, px);
        b.shade(px, py, 3.6, 3.2, ramp(v ? '#2a2c30' : '#3a3a2a', 5), 0, 0.4, py);
        b.set(px, py - 3, '#5a5a50');
      } else {
        // 散掉的紙、罐子
        for (let i = 0; i < 6; i++) b.set(px + Math.round((hash2(i, px, 395) - 0.5) * 10), py + Math.round((hash2(i, py, 397) - 0.5) * 8), i % 3 ? '#c8c0a8' : '#a83a2a');
      }
    } else if (k === 'oil') {
      // 油漬：一灘深色的（邊緣淡一點、有一點彩虹的反光）
      const r = (d[3] ?? 1) * 6;
      for (let yy = -r; yy <= r; yy++) {
        for (let xx = -r * 1.4; xx <= r * 1.4; xx++) {
          const dd = Math.hypot(xx / 1.4, yy) / r + (hash2(px + xx, py + yy, 399) - 0.5) * 0.25;
          if (dd > 1) continue;
          b.blend(px + xx, py + yy, '#0a0a0c', 0.55 * (1 - dd * 0.6));
        }
      }
      b.blend(px - 2, py - 1, '#5a4a8a', 0.35);
      b.blend(px + 1, py - 1, '#3a7a6a', 0.35);
    } else if (k === 'bollard') {
      // 繫船柱：短短的鐵柱（香菇頭）、一圈繩子
      b.rectA(px - 1, py + 1, 6, 4, '#000000', 0.4);
      b.shade(px, py, 3, 3, ramp('#3a3e44', 5));
      b.set(px - 1, py - 1, '#8a9098');
      if (hash2(px, py, 401) < 0.4) for (let i = 2; i < 7; i++) b.set(px + i, py + 1 + (i % 2), '#a89068');
    } else if (k === 'sign') {
      // 招牌：牆上一塊有顏色的板子（白字）
      const [, sx, sy, w, c, side] = d;
      const C = ramp(['#a83a2a', '#2e5a8a', '#3a7a4a', '#c8902a', '#6a3a7a', '#2a2e34'][(c ?? 0) % 6], 5);
      const X = sx * T16 + 2;
      const Y = sy * T16 + (side > 0 ? 5 : 1); // 貼著牆的那一邊
      box3(b, X, Y, w * T16 - 4, 10, C, 2);
      for (let i = X + 4; i < X + w * T16 - 8; i += 5) b.rect(i, Y + 3, 3, 4, '#f0ece0');
    } else if (k === 'wire') wires.push(d);
  }
  // 電線：兩根電線桿之間，垂下來一點（最後畫：在上面）
  for (const [, ax, ay, bx, by] of wires) {
    const x0 = ax * T16;
    const y0 = ay * T16;
    const x1 = bx * T16;
    const y1 = by * T16;
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (const off of [-4, 4]) {
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const sag = Math.sin(t * Math.PI) * 5;
        const vx = y1 - y0 === 0 ? 0 : off;
        const vy = y1 - y0 === 0 ? off : 0;
        b.set(Math.round(x0 + (x1 - x0) * t + vx), Math.round(y0 + (y1 - y0) * t + vy + sag), '#141414');
        b.blend(Math.round(x0 + (x1 - x0) * t + vx + 3), Math.round(y0 + (y1 - y0) * t + vy + sag + 4), '#000000', 0.15); // 影子
      }
    }
  }
}

function fenceArt(b, map, F) {
  for (let ty = F.y0; ty <= F.y1; ty++) {
    for (let tx = F.x0; tx <= F.x1; tx++) {
      if (tx !== F.x0 && tx !== F.x1 && ty !== F.y0 && ty !== F.y1) continue;
      if (map.getBlock(tx, ty) !== 8) continue; // B.FENCE
      const x = tx * T16;
      const y = ty * T16;
      const horiz = ty === F.y0 || ty === F.y1;
      if (F.mat === 'low') {
        // 1.42.0 矮牆（爬得上去）：一段低低的磚牆、上面一排水泥壓頂
        const lh = F.y0 === F.y1; // 一整段是橫的還是直的（兩頭那一格也照這個）
        const bx = lh ? x : x + 4;
        const by = lh ? y + 4 : y;
        const bw = lh ? 16 : 8;
        const bh = lh ? 8 : 16;
        b.rectA(bx + 2, by + 3, bw, bh, '#000000', 0.35);
        b.rect(bx, by, bw, bh, '#6a3a2a');
        for (let j = 0; j < bh; j += 4) for (let i = (j / 4) % 2 ? 2 : 0; i < bw; i += 5) b.set(bx + i, by + j, '#3a2016');
        b.rect(bx, by, bw, 1, '#b8b0a0');
        continue;
      }
      if (F.mat === 'chain') {
        // 鐵網：灰色的柱子、斜斜的網
        if (horiz) {
          for (let i = 0; i < 16; i++) {
            b.set(x + i, y + 7 + ((i % 4 < 2) ? 0 : 1), '#7a7e82');
            b.blend(x + i, y + 10, '#000000', 0.3);
          }
          if (tx % 3 === 0) b.rect(x + 7, y + 4, 2, 7, STEEL[4]);
        } else {
          for (let j = 0; j < 16; j++) b.set(x + 7 + ((j % 4 < 2) ? 0 : 1), y + j, '#7a7e82');
          if (ty % 3 === 0) b.rect(x + 6, y + 6, 4, 3, STEEL[4]);
        }
      } else if (horiz) {
        for (let i = 0; i < 16; i += 4) {
          b.rect(x + i, y + 4, 3, 9, OUT);
          b.rect(x + i + 1, y + 5, 1, 7, PLANK[3]);
        }
        b.rect(x, y + 7, 16, 2, PLANK[1]);
      } else {
        for (let j = 0; j < 16; j += 4) {
          b.rect(x + 4, y + j, 9, 3, OUT);
          b.rect(x + 5, y + j + 1, 7, 1, PLANK[3]);
        }
        b.rect(x + 7, y, 2, 16, PLANK[1]);
      }
    }
  }
}

function lootLayer(b, L, map) {
  if (!L) return;
  // 大片的地面：雜訊每 4 像素算一次（比較快：搜刮站的地圖很大）
  const fill = (x0, y0, x1, y1, rm, s) => {
    for (let y = y0 * T16; y < (y1 + 1) * T16; y++) {
      let n = 0;
      for (let x = x0 * T16; x < (x1 + 1) * T16; x++) {
        if ((x & 3) === 0 || x === x0 * T16) n = fbm(x / 20, (y & ~3) / 20, s);
        const v = 2.4 + (n - 0.5) * 1.6 + (hash2(x, y, s + 2) - 0.5) * 0.8;
        b.set(x, y, rm[clamp(Math.round(v), 0, rm.length - 1)]);
      }
    }
  };
  for (const Y of L.yards) fill(Y.x0, Y.y0, Y.x1, Y.y1, YARD[Y.mat] ?? CONC, 351);
  // 1.31.0 海：深藍綠色的水、一道一道的浪；靠岸的那一排有白色的浪花，岸邊一條水泥的碼頭邊
  for (const Sx of L.sea ?? []) {
    fill(Sx.x0, Sx.y0, Sx.x1, Sx.y1, SEA, 361);
    for (let y = Sx.y0 * T16 + 6; y < (Sx.y1 + 1) * T16; y += 7) {
      for (let x = Sx.x0 * T16; x < (Sx.x1 + 1) * T16; x++) if (Math.sin(x * 0.35 + y * 0.9) > 0.82) b.set(x, y + Math.round(Math.sin(x * 0.12 + y) * 1.5), SEA[4]);
    }
    // 1.40.0 水面反光：短短的亮線、幾個太陽的光點（離岸越遠越少）
    for (let k = 0; k < (Sx.x1 - Sx.x0 + 1) * (Sx.y1 - Sx.y0 + 1) * 1.2; k++) {
      const gx = Sx.x0 * T16 + Math.floor(hash2(k, Sx.y0, 371) * (Sx.x1 - Sx.x0 + 1) * T16);
      const gy = Sx.y0 * T16 + 4 + Math.floor(hash2(k, Sx.x0, 373) * ((Sx.y1 - Sx.y0 + 1) * T16 - 6));
      const len = 2 + Math.floor(hash2(k, 7, 375) * 5);
      for (let i = 0; i < len; i++) b.blend(gx + i, gy, '#a8dcd8', 0.45 - (i / len) * 0.3);
      if (hash2(k, 9, 377) < 0.08) {
        b.blend(gx + 1, gy - 1, '#f0fff8', 0.7);
        b.blend(gx + 1, gy, '#f0fff8', 0.9);
      }
    }
    for (let x = Sx.x0 * T16; x < (Sx.x1 + 1) * T16; x++) {
      if (hash2(x, Sx.y0, 363) < 0.5) b.set(x, Sx.y0 * T16 + 1, '#b8c8c8');
      b.set(x, Sx.y0 * T16 - 1, CONC[5]);
      b.set(x, Sx.y0 * T16 - 2, CONC[4]);
    }
  }
  // 路：泥土路（兩條車轍）、柏油路（中間的虛線）、地磅（鐵板）
  for (const R of L.roads) {
    if (R.mat === 'pier') {
      // 1.31.0 碼頭：木棧道（一條一條的木板、兩邊的柱子）
      for (let y = R.y0 * T16; y < (R.y1 + 1) * T16; y++) for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x++) b.set(x, y, (y % 5 === 0 ? PLANK[1] : PLANK[3 + ((x >> 3) & 1)]));
      for (let y = R.y0 * T16 + 4; y < (R.y1 + 1) * T16; y += 12) for (const x of [R.x0 * T16, (R.x1 + 1) * T16 - 3]) b.rect(x, y, 3, 3, WOOD[0]);
      continue;
    }
    if (R.mat === 'scale') {
      for (let y = R.y0 * T16 + 2; y < (R.y1 + 1) * T16 - 2; y++) for (let x = R.x0 * T16 + 2; x < (R.x1 + 1) * T16 - 2; x++) b.set(x, y, (x + y) % 6 === 0 ? STEEL[4] : STEEL[2]);
      continue;
    }
    fill(R.x0, R.y0, R.x1, R.y1, R.mat === 'dirt' ? DIRT : ramp('#2c2e30', 6, 0.6, 0.25), R.mat === 'dirt' ? 357 : 359);
    const vert = R.y1 - R.y0 > R.x1 - R.x0;
    if (R.mat === 'dirt') {
      // 車轍
      if (vert) for (let y = R.y0 * T16; y < (R.y1 + 1) * T16; y++) for (const k of [0.3, 0.7]) b.blend(R.x0 * T16 + (R.x1 - R.x0 + 1) * T16 * k, y, '#1a140e', 0.5);
      else for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x++) for (const k of [0.3, 0.7]) b.blend(x, R.y0 * T16 + (R.y1 - R.y0 + 1) * T16 * k, '#1a140e', 0.5);
    } else if (vert) {
      const cx = ((R.x0 + R.x1 + 1) / 2) * T16;
      for (let y = R.y0 * T16; y < (R.y1 + 1) * T16; y++) if (y % 16 < 8) b.set(cx, y, '#c8b048');
    } else {
      const cy = ((R.y0 + R.y1 + 1) / 2) * T16;
      for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x++) if (x % 16 < 8) b.set(x, cy, '#c8b048');
    }
    if (R.mat === 'asphalt' && (L.dress ?? 1) >= 2) roadMarks(b, R, vert); // 1.40.0 市區的標線（1.42.1 審查：只有後兩段）
  }
  // 菜園：一行一行的土、綠色的苗
  for (const G of L.gardens) {
    for (let y = G.y0 * T16; y < (G.y1 + 1) * T16; y++) {
      for (let x = G.x0 * T16; x < (G.x1 + 1) * T16; x++) {
        const k = (G.rows === 'h' ? y : x) % 8;
        b.set(x, y, k < 4 ? DIRT[1] : DIRT[3]);
        if (k === 1 && hash2(x, y, 401) < 0.35) b.set(x, y, GRASS[5]);
      }
    }
  }
  // 側線鐵軌：碎石、枕木、兩條鋼軌
  for (const R of L.rails) {
    const cy = R.y * T16 + 16;
    for (let y = cy - 18; y < cy + 18; y++) for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x++) b.set(x, y, BALLAST[clamp(Math.round(2.5 + (hash2(x, y, 405) - 0.5) * 2.5), 0, 6)]);
    for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x += 9) b.bevel(x, cy - 13, 4, 26, WOOD, 2);
    for (const ry of [cy - 9, cy + 7]) {
      for (let x = R.x0 * T16; x < (R.x1 + 1) * T16; x++) {
        b.set(x, ry, '#a3aab2');
        b.set(x, ry + 1, '#626870');
        b.blend(x, ry + 2, '#000000', 0.4);
      }
    }
  }
  // 大煤堆
  for (const P of L.piles) {
    const cx = ((P.x0 + P.x1 + 1) / 2) * T16;
    const cy = ((P.y0 + P.y1 + 1) / 2) * T16;
    const rx = ((P.x1 - P.x0 + 1) / 2) * T16;
    const ry = ((P.y1 - P.y0 + 1) / 2) * T16;
    b.shade(cx + 5, cy + 7, rx, ry, ['#05060a'], 0, 0.4, P.x0);
    b.shade(cx, cy, rx, ry, COAL, 0.08, 0.5, P.y0);
    for (let i = 0; i < rx * ry * 0.02; i++) b.set(cx + (hash2(i, P.x0, 411) - 0.5) * rx * 1.6, cy + (hash2(i, P.y0, 413) - 0.5) * ry * 1.6, COAL[5]);
  }
  // 房子：地板、牆（照地圖上的牆格子畫：隔牆也畫得到）
  for (const S of L.buildings) {
    const M = S.mat === 'container' ? { wall: ramp(CONTAINER_COLORS[S.color ?? 0], 6, 0.6, 0.3), floor: WALL_MAT.steel.floor } : WALL_MAT[S.mat] ?? WALL_MAT.wood;
    const x0 = S.x0 * T16;
    const y0 = S.y0 * T16;
    const x1 = (S.x1 + 1) * T16;
    const y1 = (S.y1 + 1) * T16;
    b.rectA(x0 + 5, y0 + 6, x1 - x0, y1 - y0, '#000000', 0.35);
    woodFloor(b, x0, y0, x1, y1, M.floor, S.x0 * 7 + S.y0);
    for (let ty = S.y0; ty <= S.y1; ty++) {
      for (let tx = S.x0; tx <= S.x1; tx++) {
        if (map.getBlock(tx, ty) !== 1) continue; // B.WALL
        if (S.mat === 'rust') {
          // 1.29.0 殘骸的車廂：一整片生鏽的鐵皮（不是一塊一塊的），一排鉚釘、幾塊鏽斑
          b.rect(tx * T16, ty * T16, T16, T16, M.wall[2]);
          b.rect(tx * T16, ty * T16 + 7, T16, 1, M.wall[1]);
          for (let k = 2; k < 16; k += 5) b.set(tx * T16 + k, ty * T16 + 3, M.wall[4]);
          if (hash2(tx, ty, 341) < 0.4) b.shade(tx * T16 + 8, ty * T16 + 10, 4, 3, RUST);
          continue;
        }
        b.rect(tx * T16, ty * T16, T16, T16, OUT);
        b.bevel(tx * T16 + 1, ty * T16 + 1, T16 - 2, T16 - 2, M.wall, 2 + (hash2(tx, ty, 331) < 0.3 ? 1 : 0));
        if (S.mat === 'container') for (let k = 3; k < 14; k += 3) b.rect(tx * T16 + k, ty * T16 + 2, 1, 12, M.wall[1]);
        else if (S.mat === 'brick') for (let k = 4; k < 16; k += 5) b.rect(tx * T16 + 1, ty * T16 + k, 14, 1, M.wall[0]);
        else for (let k = 0; k < 3; k++) b.set(tx * T16 + 3 + hash2(tx, k, 333) * 10, ty * T16 + 3 + hash2(ty, k, 335) * 10, M.wall[0]);
      }
    }
    if (S.mat === 'rust') {
      // 1.29.0 殘骸的車廂：外框一圈深色的邊
      b.rect(x0, y0, x1 - x0, 1, OUT);
      b.rect(x0, y1 - 1, x1 - x0, 1, OUT);
      b.rect(x0, y0, 1, y1 - y0, OUT);
      b.rect(x1 - 1, y0, 1, y1 - y0, OUT);
    }
  }
  for (const F of L.fences) fenceArt(b, map, F);
  NUMBERS = (L.dress ?? 1) >= 2; // 1.42.1 審查：貨櫃編號只有後兩段
  for (const [kind, x, y, w, h, dir] of L.props) PROP_ART[kind]?.(b, x * T16, y * T16, w, h, dir);
  for (const [x, y, kind] of L.boxes) {
    if (STATION.crates.some((c) => c.x === x && c.y === y)) continue; // 本來就畫了
    const px = x * T16 + 1;
    const py = y * T16 + 1;
    if (kind === 'coalpile') {
      b.shade(px + 7, py + 8, 7, 6, [OUT]);
      b.shade(px + 7, py + 7, 6.4, 5.6, ramp('#6a5a40', 5)); // 麻布袋（裝滿煤）
      b.rect(px + 5, py + 2, 4, 2, ramp('#6a5a40', 5)[1]);
    } else if (kind === 'cabinet') cabinetArt(b, px, py);
    else if (kind === 'medbox') medboxArt(b, px, py);
    else if (kind === 'gunbox') gunboxArt(b, px, py);
    else if (kind === 'toolbox') toolboxArt(b, px, py);
    else if (kind === 'cargo') crate(b, px, py, 14, 14, ramp('#3a5a6a', 5)); // 1.29.0 殘骸的貨物箱：藍灰色的鐵箱
    else crate(b, px, py, 14, 14, hash2(x, y, 337) < 0.5 ? PLANK : OLIVE);
  }
  decorArt(b, L.decor ?? []); // 1.40.0 後兩段的細節（人孔蓋、垃圾、油漬、繫船柱、招牌、電線）
  // 門式吊車：兩邊的軌道、上面黃色的橫樑（蓋在貨櫃上面）
  if (L.crane) {
    // 橫跨一整區貨櫃：上下走道上的兩條軌道（橫的），兩隻腳在軌道上，中間直的大樑跨過貨櫃
    const C = L.crane;
    const X = C.x * T16 + 8;
    for (const ry of [C.y0 * T16 + 8, C.y1 * T16 + 8]) {
      for (let x = C.x0 * T16; x < (C.x1 + 1) * T16; x++) {
        b.set(x, ry - 3, '#8a8f96');
        b.set(x, ry + 3, '#8a8f96');
        b.blend(x, ry + 4, '#000000', 0.4);
      }
    }
    b.rectA(X - 2, C.y0 * T16 + 12, 14, (C.y1 - C.y0) * T16, '#000000', 0.4);
    b.rect(X - 6, C.y0 * T16 + 2, 12, (C.y1 - C.y0) * T16 + 12, OUT);
    b.bevel(X - 5, C.y0 * T16 + 3, 10, (C.y1 - C.y0) * T16 + 10, YEL, 3);
    for (let y = C.y0 * T16 + 6; y < C.y1 * T16 + 8; y += 7) b.bar(X - 4, y, X + 3, y + 5, 1, YEL);
    for (const ly of [C.y0 * T16, C.y1 * T16]) box3(b, X - 12, ly - 1, 24, 18, YEL, 2);
    b.rect(X - 4, ((C.y0 + C.y1) / 2) * T16, 8, 10, OUT); // 吊具
    b.rect(X - 3, ((C.y0 + C.y1) / 2) * T16 + 1, 6, 8, STEEL[2]);
  }
}

// 0.81 商人的攤車：紅白條紋的棚子、木頭車身、輪子、一箱一箱的貨
// 1.8.0 獎勵關卡：被丟下的舊貨車廂（歪的、木板、生鏽的鐵框、拉門開一半、旁邊一個脫落的輪子）
function rewardCar(b) {
  const C = REWARD_CAR;
  const x0 = C.x * T16;
  const y0 = C.y * T16;
  const w = C.w * T16;
  const h = C.h * T16;
  b.rectA(x0 + 5, y0 + 7, w, h, '#000000', 0.4); // 影子
  b.rect(x0, y0, w, h, OUT);
  // 屋頂（從上面看：木板一條一條，有一塊破洞）
  for (let y = y0 + 1; y < y0 + h - 1; y++) {
    for (let x = x0 + 1; x < x0 + w - 1; x++) {
      let k = 3;
      if ((x - x0) % 12 === 0) k = 1;
      else if ((x - x0) % 12 === 1) k = 4;
      if (fbm(x / 6, y / 6, 517) > 0.66) k--;
      b.set(x, y, PLANK[Math.max(0, k)]);
    }
  }
  b.rect(x0 + w - 26, y0 + 12, 12, 9, '#0c0a08'); // 破洞
  // 生鏽的鐵框、鉚釘
  for (const y of [y0 + 1, y0 + h - 3]) b.rect(x0 + 1, y, w - 2, 2, RUST[2]);
  for (const x of [x0 + 1, x0 + w - 3]) b.rect(x, y0 + 1, 2, h - 2, RUST[1]);
  for (let x = x0 + 4; x < x0 + w - 3; x += 8) {
    b.set(x, y0 + 1, RUST[5]);
    b.set(x, y0 + h - 2, RUST[4]);
  }
  // 拉門（下面那一邊，開了一半：黑黑的門縫）
  b.rect(x0 + 34, y0 + h - 4, 22, 4, OUT);
  b.rect(x0 + 36, y0 + h - 3, 10, 2, '#0c0a08');
  b.bevel(x0 + 46, y0 + h - 3, 10, 3, RUST, 2);
  // 脫落的輪子（在旁邊的草裡）
  b.shade(x0 + w + 8, y0 + h - 6, 5.6, 5.6, [OUT]);
  b.shade(x0 + w + 8, y0 + h - 6, 4.8, 4.8, STEEL);
  b.shade(x0 + w + 8, y0 + h - 6, 1.6, 1.6, [OUT]);
}

function tradeCart(b) {
  const C = TRADE.cart;
  const x0 = C.x * T16;
  const y0 = C.y * T16;
  const w = C.w * T16;
  const h = C.h * T16;
  b.rectA(x0 + 4, y0 + 6, w, h, '#000000', 0.4);
  // 輪子
  for (const wx of [x0 + 8, x0 + w - 8]) {
    b.shade(wx, y0 + h - 2, 5.4, 5.4, [OUT]);
    b.shade(wx, y0 + h - 2, 4.6, 4.6, WOOD);
    b.shade(wx, y0 + h - 2, 1.4, 1.4, [OUT]);
  }
  b.rect(x0 + 1, y0 + 9, w - 2, h - 12, OUT);
  b.bevel(x0 + 2, y0 + 10, w - 4, h - 14, PLANK, 3);
  // 貨：木箱、麻布袋
  crate(b, x0 + 6, y0 + 4, 10, 9, PLANK);
  crate(b, x0 + 20, y0 + 5, 9, 8, OLIVE);
  b.shade(x0 + 38, y0 + 8, 6, 5, BURLAP);
  b.shade(x0 + 50, y0 + 9, 5, 4, BURLAP);
  // 棚子（紅白條紋，前面一點點垂下來）
  for (let x = x0 - 2; x < x0 + w + 2; x++) {
    const red = Math.floor((x - x0) / 6) % 2 === 0;
    for (let y = y0 - 6; y < y0 + 2; y++) b.set(x, y, red ? (y < y0 - 3 ? '#b8322a' : '#8a2420') : (y < y0 - 3 ? '#e8e0c8' : '#b8b0a0'));
    b.set(x, y0 - 7, OUT);
    b.set(x, y0 + 2, OUT);
  }
  // 招牌
  b.rect(x0 + w / 2 - 9, y0 + h - 9, 18, 7, OUT);
  b.rect(x0 + w / 2 - 8, y0 + h - 8, 16, 5, '#c8a050');
}

// 生活車廂的門（搜刮站才有，會開關：另外畫在上面）
function doorSprite(open) {
  const b = new Buf(16, 16);
  b.rect(0, 0, 16, 16, OUT);
  if (open) {
    b.rect(2, 1, 12, 14, '#141210');
    b.rect(2, 1, 2, 14, PLANK[1]);
  } else {
    b.bevel(2, 1, 12, 14, PLANK, 3);
    for (const x of [6, 10]) b.rect(x, 2, 1, 12, PLANK[1]);
    b.set(11, 8, BRASS[4]);
    b.set(11, 9, BRASS[2]);
  }
  return toCanvas(b);
}

// ---------- 火車（實驗室的座標：車廂上緣 TY = 128、鐵軌中線 CY = 176） ----------

// 地圖的格子 → 實驗室的座標
const lx = (tx) => tx * T16 - TRAIN_DX;
const ly = (ty) => ty * T16 - TRAIN_DY;

// 直的牆上的窗戶（生活車廂的車尾）：窗框、破掉的玻璃
function vWindow(b, x, y, h, rm) {
  for (let j = 0; j < h; j++) {
    for (let c = 3; c <= 12; c++) {
      const edge = c === 3 || c === 12 || j === 0 || j === h - 1;
      let col;
      if (edge) col = c === 3 || j === 0 ? rm[0] : rm[4];
      else col = c > 10 || j < 3 || hash2(x + c, y + j, 85) < 0.12 ? GLASS[2] : GLASS[0];
      b.set(x + c, y + j, col);
    }
  }
}

function livingWagon(b) {
  const L = CARS.living;
  const x0 = lx(L.x0);
  const x1 = lx(L.x1 + 1);
  woodFloor(b, x0 + 16, TY + 16, x1 - 16, TY + 80, PLANK, 101);
  aoBelow(b, x0 + 16, x1 - 16, TY + 16, 6, 0.55);
  for (let i = 0; i < 4; i++) for (let y = TY + 16; y < TY + 80; y++) b.blend(x0 + 16 + i, y, '#05060a', 0.4 * (1 - i / 4));
  rug(b, lx(15) + 4, CY - 12, 40, 24);
  for (const p of TRAIN_PROPS) {
    const x = lx(p.x);
    const y = ly(p.y);
    if (p.kind === 'bed') bed(b, x + 1, y + 1, p.w * T16 - 2, p.h * T16 - 2);
    else if (p.kind === 'stove') {
      stove(b, x + 8, y + 8);
    } else if (p.kind === 'crates') {
      crate(b, x + 1, y + 1, 15, 14);
      crate(b, x + 16, y + 2, 15, 13, ramp('#56603a', 6, 0.6, 0.3));
    } else if (p.kind === 'bench') {
      // 小工作台：桌面、虎鉗、工具箱
      b.rectA(x + 3, y + 4, p.w * T16 - 2, 12, '#000000', 0.4);
      b.rect(x, y + 1, p.w * T16, 14, OUT);
      b.bevel(x + 1, y + 2, p.w * T16 - 2, 12, ramp('#7a5a3a', 6, 0.6, 0.3), 3);
      b.rect(x + 3, y + 4, 6, 5, OUT);
      b.bevel(x + 4, y + 5, 4, 3, STEEL, 3);
      b.bar(x + 12, y + 6, x + 19, y + 10, 2, WOOD);
      b.rect(x + 22, y + 4, 8, 7, OUT);
      b.bevel(x + 23, y + 5, 6, 5, ramp('#8a2a22', 5), 2);
    } else if (p.kind === 'barrel') barrel(b, x + 8, y + 8, 6, ramp('#3a5468', 5));
  }
  b.shade(lx(17), CY, 2.2, 2.2, BRASS); // 吊燈（從上面看）
  b.set(lx(17), CY, '#fff0b0');
  const wins = (side) => TRAIN_WINDOWS.filter((w) => w.car === 'living' && w.side === side).map((w) => ({ x: lx(w.x) - x0, w: 32, kind: 'broken' }));
  sideWall(b, x0, x1, TY, OX, wins('n'));
  sideWall(b, x0, x1, TY + 80, OX, wins('s'));
  endWall(b, x0, TY, TY + 96, OX);
  for (const w of TRAIN_WINDOWS.filter((q) => q.car === 'living' && q.side === 'w')) vWindow(b, lx(w.x), ly(w.y), 32, OX);
  endWall(b, x1 - 16, TY, TY + 96, OX, [CY - 16, CY + 16]);
}

// 車廂之間的走道（鐵板）、緩衝器
function gangwayArt(b, x0, x1, walk) {
  buffer(b, x0 + 2, TY + 12);
  buffer(b, x1 - 3, TY + 12);
  buffer(b, x0 + 2, TY + 84);
  buffer(b, x1 - 3, TY + 84);
  if (!walk) return;
  b.rect(x0 - 1, CY - 17, x1 - x0 + 2, 34, OUT);
  diamondPlate(b, x0, CY - 16, x1 - x0, 32);
  for (let x = x0; x < x1; x++) {
    b.set(x, CY - 16, STEEL[4]);
    b.set(x, CY + 15, STEEL[0]);
  }
}

function flatcarArt(b) {
  const Fl = CARS.flat;
  const x0 = lx(Fl.x0);
  const x1 = lx(Fl.x1 + 1);
  b.rect(x0, TY, x1 - x0, 96, OUT);
  const DECK = ramp('#504739', 6, 0.6, 0.3);
  for (let y = TY + 2; y < TY + 94; y++) {
    const row = Math.floor((y - TY - 2) / 5);
    const ry = (y - TY - 2) % 5;
    for (let x = x0 + 2; x < x1 - 2; x++) {
      let k = 2 + (hash2(row, 7, 103) < 0.3 ? 1 : 0);
      if (ry === 4) k = 0;
      else if (ry === 0) k++;
      if (vnoise(x / 8 + row * 9, y, 105) > 0.75) k--;
      if (fbm(x / 12, y / 12, 107) > 0.7) k -= 1.5; // 油漬
      b.set(x, y, DECK[clamp(Math.round(k), 0, 5)]);
    }
  }
  for (let x = x0 + 1; x < x1 - 1; x++) {
    b.set(x, TY + 1, STEEL[4]);
    b.set(x, TY + 94, STEEL[0]);
  }
  // 上面沙包、下面鋼板（缺口：殭屍爬上來的地方，木板另外畫）
  const gap = (side) => TRAIN_WINDOWS.find((w) => w.car === 'flat' && w.side === side);
  const gn = gap('n');
  const gs = gap('s');
  sandbagRow(b, x0 + 3, lx(gn.x), TY + 2);
  sandbagRow(b, lx(gn.x + 2), x1 - 3, TY + 2);
  for (const x of [lx(gn.x) - 1, lx(gn.x + 2)]) {
    b.rect(x - 1, TY + 1, 3, 15, OUT);
    b.set(x, TY + 3, STEEL[4]);
  }
  aoBelow(b, x0 + 2, x1 - 2, TY + 16, 5, 0.45);
  steelShields(b, x0 + 3, lx(gs.x), TY + 80);
  steelShields(b, lx(gs.x + 2), x1 - 3, TY + 80);
  // 兩頭的欄杆（左邊中間是走道）
  for (const [x, open] of [[x0 + 1, true], [x1 - 3, false]]) {
    for (let y = TY + 16; y < TY + 80; y++) {
      if (open && y >= CY - 16 && y < CY + 16) continue;
      b.set(x, y, STEEL[3]);
      b.set(x + 1, y, STEEL[1]);
      if ((y - TY) % 8 === 0) {
        b.rect(x - 1, y - 1, 4, 3, OUT);
        b.set(x, y, STEEL[5]);
      }
    }
  }
  turretMount(b, (x0 + x1) / 2, CY); // 砲塔座（之後蓋砲塔的地方）
}

// 砲塔座（平車、0.99 裝甲車廂）
function turretMount(b, mx, cy) {
  b.shade(mx + 2, cy + 3, 10, 10, ['#05060a']);
  b.shade(mx, cy, 10.6, 10.6, [OUT]);
  b.shade(mx, cy, 10, 10, STEEL);
  b.shade(mx, cy, 5, 5, [OUT]);
  b.shade(mx, cy, 4.4, 4.4, ramp('#2a2c30', 4));
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2 + 0.2;
    b.set(mx + Math.cos(t) * 8, cy + Math.sin(t) * 8, STEEL[0]);
    b.set(mx + Math.cos(t) * 8 - 1, cy + Math.sin(t) * 8 - 1, STEEL[5]);
  }
}

function trainShadowArt(b, lay = LAY0) {
  const L = CARS.living;
  const s = lay.fx * T16; // 0.98 煤水車、車頭往前移
  const boxes = [
    [lx(L.x0), TY, (L.x1 - L.x0 + 1) * T16, 96],
    [lx(CARS.flat.x0), TY, (CARS.flat.x1 - CARS.flat.x0 + 1) * T16, 96],
    ...lay.cars.map((c) => [lx(c.x0), TY, (c.x1 - c.x0 + 1) * T16, 96]),
    [400 + s, TY + 4, 80, 88], [488 + s, TY + 8, 50, 80], [538 + s, TY + 12, 90, 72],
  ];
  for (const [x, y, w, h] of boxes) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) b.blend(x + 5 + i, y + 6 + j, '#05060a', 0.42);
}

// 0.78 平車前面的拉桿（換檔）：黃銅的桿子、紅色的握把，鋼索拉到車頭
function leverArt(b) {
  const x = lx(LEVER.x);
  const y = ly(LEVER.y);
  const right = lx(CARS.flat.x1 + 1) - 3;
  for (let k = x + 12; k < right; k++) {
    b.set(k, y + 9, '#1a1b1e');
    b.set(k, y + 10, hash2(k, 3, 211) < 0.3 ? '#8a8f96' : '#5c6168');
  }
  b.rectA(x + 4, y + 7, 12, 8, '#000000', 0.4);
  b.rect(x + 1, y + 5, 12, 9, OUT);
  b.bevel(x + 2, y + 6, 10, 7, STEEL, 2);
  for (const [rx, ry] of [[x + 3, y + 7], [x + 10, y + 7], [x + 3, y + 11], [x + 10, y + 11]]) b.set(rx, ry, STEEL[5]);
  b.bar(x + 7, y + 9, x + 3, y - 1, 2.4, BRASS);
  b.shade(x + 3, y - 1, 2.8, 2.8, [OUT]);
  b.shade(x + 3, y - 1, 2.2, 2.2, ramp('#a8322a', 4));
}

// ---------- 0.98 加掛的車廂 ----------
const BOXCAR = ramp('#4a3a2c', 6, 0.62, 0.3); // 倉庫車廂：舊木頭貨車廂的外板
const LOCKER = ramp('#46545e', 6); // 置物櫃：藍灰色的鐵櫃
const SHELF = ramp('#6a4a2e', 6, 0.6, 0.3);
const MEDW = ramp('#56645e', 6, 0.62, 0.3); // 0.99 醫療車廂：漆成灰綠色的鐵皮
const LOOKW = ramp('#4c4830', 6, 0.62, 0.3); // 0.99 瞭望車廂：橄欖色的木板
const ARMORW = ramp('#3c4044', 6); // 0.99 裝甲車廂：鉚了鋼板
const XWALL = { store: BOXCAR, med: MEDW, look: LOOKW, armor: ARMORW };

// 0.99 醫療床：鐵架、白床單、淡藍的毯子
function medBedArt(b, x, y, w) {
  const W = w * T16;
  b.rectA(x + 3, y + 4, W - 2, 12, '#000000', 0.4);
  b.rect(x, y + 1, W, 14, OUT);
  b.bevel(x + 1, y + 2, W - 2, 12, STEEL, 2);
  b.bevel(x + 2, y + 3, W - 4, 10, ramp('#c4c4bc', 5), 2);
  b.shade(x + 7, y + 8, 3.4, 3.6, ramp('#e4e4dc', 4)); // 枕頭
  const BL = ramp('#5a7a92', 5);
  for (let j = y + 4; j < y + 12; j++) for (let i = x + 13; i < x + W - 3; i++) b.set(i, j, BL[j === y + 4 ? 4 : j === y + 11 ? 1 : (i + j) % 7 === 0 ? 2 : 3]);
}
// 0.99 藥櫃：白色的櫃子、紅十字
function medCabArt(b, x, y) {
  b.rectA(x + 3, y + 4, 14, 12, '#000000', 0.4);
  b.rect(x, y, 16, 15, OUT);
  b.bevel(x + 1, y + 1, 14, 13, ramp('#b4b4ac', 5), 2);
  b.rect(x + 7, y + 3, 2, 8, '#b83a30');
  b.rect(x + 4, y + 6, 8, 2, '#b83a30');
}
// 0.99 上瞭望台的梯子（車頂開的口）
function ladderArt(b, x, y) {
  b.rect(x + 1, y, 14, 15, OUT);
  b.bevel(x + 2, y + 1, 12, 13, STEEL, 2);
  b.rect(x + 3, y + 2, 10, 11, '#0a0b0d');
  for (const rx of [x + 4, x + 11]) for (let k = y + 2; k < y + 13; k++) b.set(rx, k, WOOD[3]);
  for (let k = y + 3; k < y + 13; k += 3) for (let i = x + 4; i <= x + 11; i++) b.set(i, k, WOOD[4]);
}
// 0.99 地圖桌：攤開的地形圖、紅筆畫的路線
function mapTableArt(b, x, y, w) {
  const W = w * T16;
  b.rectA(x + 3, y + 4, W - 2, 12, '#000000', 0.4);
  b.rect(x, y + 1, W, 14, OUT);
  b.bevel(x + 1, y + 2, W - 2, 12, SHELF, 3);
  b.rect(x + 4, y + 4, W - 8, 8, '#c8b890');
  for (let i = x + 5; i < x + W - 5; i++) b.set(i, y + 8 + Math.round(Math.sin(i / 3) * 1.5), '#8a2a1e');
  b.set(x + 9, y + 6, '#3a2a1a');
  b.set(x + W - 9, y + 9, '#3a2a1a');
}
// 0.99 彈藥箱：橄欖綠、黃色的字
function ammoArt(b, x, y, w) {
  crate(b, x + 1, y + 1, w * T16 - 2, 14, OLIVE);
  for (let i = 0; i < w; i++) b.rect(x + 5 + i * T16, y + 6, 5, 2, '#c8a030');
}

// 置物櫃（一格一個櫃子：通風孔、門縫、把手）
function lockerArt(b, x, y, w) {
  b.rectA(x + 3, y + 4, w * T16 - 2, 12, '#000000', 0.4);
  for (let i = 0; i < w; i++) {
    const cx = x + i * T16;
    b.rect(cx, y, 16, 15, OUT);
    b.bevel(cx + 1, y + 1, 14, 13, LOCKER, 2);
    for (const vy of [y + 3, y + 5]) for (let k = cx + 4; k < cx + 12; k++) b.set(k, vy, LOCKER[0]);
    for (let k = y + 8; k < y + 13; k++) b.set(cx + 8, k, LOCKER[1]);
    b.set(cx + 11, y + 10, BRASS[4]);
    b.set(cx + 11, y + 11, BRASS[1]);
    if (hash2(cx, y, 143) < 0.4) b.set(cx + 3, y + 12, '#7a3a22'); // 鏽
  }
}

// 貨架：上面擺著小箱子、罐頭、一捆布
function shelfArt(b, x, y, w) {
  b.rectA(x + 3, y + 4, w * T16 - 2, 12, '#000000', 0.4);
  b.rect(x, y + 1, w * T16, 14, OUT);
  b.bevel(x + 1, y + 2, w * T16 - 2, 12, SHELF, 3);
  for (let i = 0; i < w * 2; i++) {
    const bx = x + 2 + i * 8;
    const k = hash2(i, x, 141);
    if (k < 0.4) {
      b.rect(bx, y + 4, 7, 8, OUT);
      b.bevel(bx + 1, y + 5, 5, 6, PLANK, 2);
    } else if (k < 0.7) {
      b.shade(bx + 3.5, y + 8, 3, 3, [OUT]);
      b.shade(bx + 3.5, y + 8, 2.4, 2.4, STEEL);
    } else {
      b.rect(bx, y + 5, 7, 6, OUT);
      b.bevel(bx + 1, y + 6, 5, 4, OLIVE, 2);
    }
  }
}

// 1.33.0 工作車廂的工作台（跟生活車廂的長桌一樣：桌面、虎鉗、工具箱）
function workBenchArt(b, x, y, w) {
  b.rectA(x + 3, y + 4, w * T16 - 2, 12, '#000000', 0.4);
  b.rect(x, y + 1, w * T16, 14, OUT);
  b.bevel(x + 1, y + 2, w * T16 - 2, 12, ramp('#7a5a3a', 6, 0.6, 0.3), 3);
  b.rect(x + 3, y + 4, 6, 5, OUT);
  b.bevel(x + 4, y + 5, 4, 3, STEEL, 3);
  b.bar(x + 12, y + 6, x + 19, y + 10, 2, WOOD);
  b.rect(x + 22, y + 4, 8, 7, OUT);
  b.bevel(x + 23, y + 5, 6, 5, ramp('#8a2a22', 5), 2);
}
// 1.33.0 油罐：橫放的大油罐（深灰、兩道箍）
function tankArt(b, x, y, w) {
  const W = w * T16;
  b.rectA(x + 3, y + 4, W - 2, 12, '#000000', 0.4);
  b.rect(x, y + 1, W, 14, OUT);
  b.bevel(x + 1, y + 2, W - 2, 12, ramp('#4a5058', 6, 0.7, 0.35), 4);
  for (const k of [0.25, 0.75]) b.rect(x + Math.round(W * k), y + 2, 2, 12, '#2a2e34');
  b.rect(x + Math.round(W / 2) - 2, y + 3, 4, 3, '#c89030'); // 黃色的蓋子
}
// 1.33.0 發電機：綠色的機身、散熱片、紅色的燈
function genArt(b, x, y, w) {
  const W = w * T16;
  b.rectA(x + 3, y + 4, W - 2, 12, '#000000', 0.4);
  b.rect(x, y + 1, W, 14, OUT);
  b.bevel(x + 1, y + 2, W - 2, 12, ramp('#4e6a3e', 6, 0.7, 0.35), 3);
  for (let k = x + 4; k < x + W - 6; k += 3) b.rect(k, y + 4, 1, 8, '#2e3e24');
  b.set(x + W - 4, y + 4, '#ff5040');
  b.set(x + W - 4, y + 7, '#60e060');
}
// 1.33.0 配電箱
function fuseboxArt(b, x, y) {
  b.rect(x + 3, y + 2, 10, 12, OUT);
  b.bevel(x + 4, y + 3, 8, 10, ramp('#8a8e94', 5, 0.7, 0.3), 2);
  b.rect(x + 6, y + 5, 4, 1, '#2a2a2a');
  b.rect(x + 6, y + 8, 4, 1, '#2a2a2a');
  b.set(x + 10, y + 11, '#ffd23a');
}

function xcarArt(b, c) {
  const x0 = lx(c.x0);
  const x1 = lx(c.x1 + 1);
  if (c.type === 'armor') diamondPlate(b, x0 + 16, TY + 16, x1 - x0 - 32, 64); // 0.99 裝甲車廂：鐵板地
  else woodFloor(b, x0 + 16, TY + 16, x1 - 16, TY + 80, PLANK, 131 + c.x0);
  aoBelow(b, x0 + 16, x1 - 16, TY + 16, 6, 0.55);
  for (let i = 0; i < 4; i++) for (let y = TY + 16; y < TY + 80; y++) b.blend(x0 + 16 + i, y, '#05060a', 0.4 * (1 - i / 4));
  for (const p of xcarProps(c)) {
    const x = lx(p.x);
    const y = ly(p.y);
    if (p.kind === 'locker') lockerArt(b, x, y, p.w);
    else if (p.kind === 'shelf') shelfArt(b, x, y, p.w);
    else if (p.kind === 'crate') crate(b, x + 1, y + 1, 14, 14, OLIVE);
    else if (p.kind === 'medbed') medBedArt(b, x, y, p.w);
    else if (p.kind === 'medcab') medCabArt(b, x, y);
    else if (p.kind === 'ladder') ladderArt(b, x, y);
    else if (p.kind === 'maptable') mapTableArt(b, x, y, p.w);
    else if (p.kind === 'ammo') ammoArt(b, x, y, p.w);
    else if (p.kind === 'bench') workBenchArt(b, x, y, p.w); // 1.33.0 工作車廂
    else if (p.kind === 'tank') tankArt(b, x, y, p.w); // 1.33.0 油罐車廂
    else if (p.kind === 'barrel') barrel(b, x + 8, y + 8, 6, ramp('#3a3e44', 5));
    else if (p.kind === 'gen') genArt(b, x, y, p.w); // 1.33.0 發電車廂
    else if (p.kind === 'fusebox') fuseboxArt(b, x, y);
  }
  if (c.type === 'armor') turretMount(b, lx(c.x0 + 6) + 8, CY); // 0.99 車廂中間的砲塔座
  else {
    b.shade((x0 + x1) / 2, CY, 2.2, 2.2, BRASS); // 吊燈
    b.set(Math.round((x0 + x1) / 2), CY, '#fff0b0');
  }
  const RM = XWALL[c.type] ?? BOXCAR;
  const wins = (side) => XCAR.win.filter((q) => q.side === side).map((q) => ({ x: q.dx * T16, w: 32, kind: 'broken' }));
  sideWall(b, x0, x1, TY, RM, wins('n'));
  sideWall(b, x0, x1, TY + 80, RM, wins('s'));
  endWall(b, x0, TY, TY + 96, RM, [CY - 16, CY + 16]);
  endWall(b, x1 - 16, TY, TY + 96, RM, [CY - 16, CY + 16]);
  if (c.type === 'med') for (const y of [TY + 5, TY + 85]) { // 0.99 醫療車廂：外牆上的紅十字
    const cx = lx(c.x0 + 10) + 8;
    b.rect(cx - 1, y, 3, 7, '#c8443a');
    b.rect(cx - 3, y + 2, 7, 3, '#c8443a');
  }
  if (c.type === 'armor') for (const y of [TY + 7, TY + 88]) for (let x = x0 + 6; x < x1 - 4; x += 8) b.set(x, y, STEEL[5]); // 0.99 鉚釘
  if (c.type === 'oil') for (const y of [TY + 5, TY + 86]) { // 1.33.0 油罐車廂：外牆上一條黑黃的警告條
    for (let x = lx(c.x0 + 7); x < lx(c.x0 + 10); x++) b.rect(x, y, 1, 5, Math.floor((x - y) / 3) % 2 ? '#1a1610' : '#e0b020');
  }
  if (c.type === 'power') for (const y of [TY + 4, TY + 84]) { // 1.33.0 發電車廂：外牆上黃色的閃電
    const cx = lx(c.x0 + 8) + 8;
    for (const [dx, dy] of [[1, 0], [0, 1], [0, 2], [-1, 3], [0, 3], [1, 3], [0, 4], [-1, 5], [-1, 6]]) b.set(cx + dx, y + dy, '#ffd23a');
  }
  if (c.type === 'ammo') for (const y of [TY + 4, TY + 84]) { // 1.32.0 彈藥車廂：外牆上的危險標誌（橘色菱形、黑色的驚嘆號）
    const cx = lx(c.x0 + 8) + 8;
    for (let d = 0; d <= 4; d++) b.rect(cx - d, y + d, d * 2 + 1, 1, '#e8902a');
    for (let d = 3; d >= 0; d--) b.rect(cx - d, y + 8 - d, d * 2 + 1, 1, '#e8902a');
    b.rect(cx, y + 2, 1, 3, '#1a1410');
    b.set(cx, y + 6, '#1a1410');
  }
}

// lay：這一趟的火車（0.98 加掛的車廂接在平車前面，煤水車、車頭往前移）；loco：1.1.0 哪一種車頭
function trainLayer(b, lay = LAY0, loco = 'steam') {
  trainShadowArt(b, lay);
  livingWagon(b);
  gangwayArt(b, lx(CARS.gapA.x), lx(CARS.gapA.x + 1), true);
  flatcarArt(b);
  if (lay.flatX) for (const s of FLATX.spots) turretMount(b, lx(Math.floor(s.x)) + 8, CY); // 1.34.0 平車擴充
  leverArt(b);
  gangwayArt(b, lx(CARS.gapB.x), lx(CARS.gapB.x + 1), true); // 0.96 走得過去
  for (const c of lay.cars) {
    xcarArt(b, c);
    gangwayArt(b, lx(c.gap), lx(c.gap + 1), true);
  }
  const ox = b.ox;
  b.ox = ox + lay.fx * T16;
  tender(b, loco);
  gangwayArt(b, lx(CARS.gapC.x), lx(CARS.gapC.x + 1), true); // 0.96 煤水車 → 駕駛室
  locomotive(b, loco);
  b.ox = ox;
}

// 窗戶的木板（0～6 片）：h 是橫的牆上（直的木板）、v 是直的牆上（橫的木板）
function boardSprite(n, vertical, steel = false) {
  const b = new Buf(16, 16);
  const k = Math.min(n, 5);
  const PL = steel ? STEEL : PLANK; // 0.96 駕駛室的鐵門：鐵板
  for (let i = 0; i < k; i++) {
    const o = 1 + i * 3;
    for (let a = 0; a < 3; a++) {
      for (let s = 0; s < 15; s++) {
        const c = a === 0 ? PL[4] : a === 1 ? PL[3] : PL[1];
        const col = s === 0 || s === 14 ? PL[0] : hash2(i, s, 171) < 0.12 ? PL[2] : c;
        if (vertical) b.set(s, o + a, col);
        else b.set(o + a, s, col);
      }
    }
    const nail = '#a8a8a2';
    if (vertical) {
      b.set(2, o + 1, nail);
      b.set(12, o + 1, nail);
    } else {
      b.set(o + 1, 2, nail);
      b.set(o + 1, 12, nail);
    }
  }
  if (n >= 6) {
    if (vertical) b.bar(2, 1, 13, 14, 2.6, PL);
    else b.bar(1, 13, 14, 2, 2.6, PL);
  }
  return toCanvas(b);
}
const boardSet = (steel = false) => ({ h: Array.from({ length: 7 }, (_, n) => boardSprite(n, false, steel)), v: Array.from({ length: 7 }, (_, n) => boardSprite(n, true, steel)) });

function toCanvas(b) {
  const cv = document.createElement('canvas');
  cv.width = b.w;
  cv.height = b.h;
  const g = cv.getContext('2d');
  const img = g.createImageData(b.w, b.h);
  img.data.set(b.d);
  g.putImageData(img, 0, 0);
  return cv;
}

// ---------- 0.78 開車：往後捲的地面（可以無縫重複的一條，寬 GW；三種檔位糊的程度不一樣） ----------
const GW = 1023; // 枕木 11 像素一根：93 根剛好接起來

// 電線桿（上面的路邊）
function pole(b, x, y) {
  b.rectA(x + 3, y + 4, 4, 4, '#000000', 0.4);
  b.bar(x - 9, y, x + 9, y, 2, WOOD);
  b.shade(x, y, 2.6, 2.6, [OUT]);
  b.shade(x, y, 2, 2, WOOD);
}

function bushArt(b, cx, cy, r, seed) {
  const L = ramp('#243424', 6, 0.7, 0.3);
  b.shade(cx + 5, cy + 6, r, r * 0.9, ['#0c100b'], 0, 0.5, seed);
  for (let i = 0; i < 7; i++) {
    const a = hash2(i, seed, 3) * Math.PI * 2;
    const d = r * 0.5 * hash2(i, seed, 4);
    b.shade(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 0.6, r * 0.58, L, 0, 0.6, seed + i);
  }
}

// 水平方向的模糊（頭尾接起來）：行進方向的東西糊成一條一條
function blurX(src, r) {
  const out = new Buf(src.w, src.h);
  const w = src.w;
  const n = r * 2 + 1;
  for (let y = 0; y < src.h; y++) {
    const row = y * w * 4;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src.d[row + (((k % w) + w) % w) * 4 + c];
      for (let x = 0; x < w; x++) {
        out.d[row + x * 4 + c] = sum / n;
        sum += src.d[row + ((x + r + 1) % w) * 4 + c] - src.d[row + (((x - r) % w) + w) % w * 4 + c];
      }
    }
    for (let x = 0; x < w; x++) out.d[row + x * 4 + 3] = 255;
  }
  return out;
}

let groundCache = null;
// 開車的地面先畫好（第一次大約要零點幾秒：在站上閒的時候畫，換到開車的時候就不會卡一下）
export function prewarmDriveGround(H) {
  if (!groundCache) driveGround(H);
}
function driveGround(H) {
  if (groundCache && groundCache.h === H) return groundCache.list;
  const P = 120;
  const raw = new Buf(GW + P, H);
  const cy = TRACK_Y * T16;
  grass(raw, 0, 0, GW + P, H);
  ballast(raw, 0, (TOP - 1) * T16 - 4, GW + P, cy + 62);
  // 路邊：草叢、樹（畫兩次：x 和 x + GW，頭尾接得起來）
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(hash2(i, 1, 301) * GW);
    const top = hash2(i, 2, 301) < 0.5;
    const y = top ? 10 + hash2(i, 3, 301) * ((TOP - 4) * T16 - 20) : (TOP + 9) * T16 + hash2(i, 3, 301) * ((H - (TOP + 9) * T16) - 20);
    const r = hash2(i, 4, 301) < 0.25 ? 14 + hash2(i, 5, 301) * 8 : 5 + hash2(i, 5, 301) * 4;
    for (const dx of [0, GW]) bushArt(raw, x + dx, y, r, 400 + i);
  }
  for (let i = 0; i < 4; i++) for (const dx of [0, GW]) puddle(raw, Math.floor(hash2(i, 6, 301) * GW) + dx, (TOP + 12) * T16 + hash2(i, 7, 301) * 140, 10 + hash2(i, 8, 301) * 8, 4 + hash2(i, 9, 301) * 3);
  // 頭尾接起來：最前面 P 像素慢慢換成最後面的
  const base = new Buf(GW, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < GW; x++) {
      const i = (y * base.w + x) * 4;
      const a = (y * raw.w + x) * 4;
      if (x >= P) {
        for (let c = 0; c < 4; c++) base.d[i + c] = raw.d[a + c];
        continue;
      }
      const t = x / P;
      const b2 = (y * raw.w + x + GW) * 4;
      for (let c = 0; c < 3; c++) base.d[i + c] = raw.d[b2 + c] + (raw.d[a + c] - raw.d[b2 + c]) * t;
      base.d[i + 3] = 255;
    }
  }
  track(base, 0, GW, cy, true, false);
  for (let i = 0; i < 6; i++) pole(base, Math.round((i * GW) / 6) + 30, (TOP - 3) * T16);
  // 三種檔位（慢／中／快）糊的程度；鋼軌、電線跟行進方向平行，不會糊
  const list = [2, 6, 12].map((r) => {
    const v = blurX(base, r);
    track(v, 0, GW, cy, false, true);
    const wy = (TOP - 3) * T16;
    for (let x = 0; x < GW; x++) {
      for (const [dy, c] of [[-8, '#1c1d20'], [8, '#1c1d20']]) {
        const sag = Math.sin(((((x - 30) % (GW / 6)) + GW / 6) % (GW / 6) / (GW / 6)) * Math.PI) * 5;
        v.set(x, wy + dy + sag, c);
        v.blend(x + 2, wy + dy + sag + 4, '#000000', 0.25);
      }
    }
    return toCanvas(v);
  });
  groundCache = { h: H, list };
  return list;
}

// 整張地圖的圖（renderer.js 的 setWorld 叫一次）：{ canvas, boards: { h: [0～6 片], v: [...] } }
//   0.78 開車的時候：canvas 只有火車（外面透明），ground 是往後捲的地面（三種檔位）
export function buildTrainArt(world) {
  const W = world.map.w * T16;
  const H = world.map.h * T16;
  const b = new Buf(W, H);
  const driving = Boolean(world.zm?.train?.drive);
  const lay = layOf(world); // 0.98 加掛的車廂
  const loco = locoId(world.zm?.train?.run?.loco); // 1.1.0 車頭
  const chimney = locoOf(world.zm?.train?.run).smoke === false ? null : { x: CHIMNEY.x + lay.fx * T16, y: CHIMNEY.y }; // 柴油車頭沒有煙囪
  if (driving) {
    b.ox = TRAIN_DX;
    b.oy = TRAIN_DY;
    trainLayer(b, lay, loco);
    return {
      canvas: toCanvas(b),
      ground: driveGround(H),
      boards: { ...boardSet(), steel: boardSet(true) },
      chimney,
    };
  }
  stationLayer(b, W, H, !world.zm?.train?.lootMap, lay); // 0.86 搜刮站沒有田裡的籬笆（0.92 車站也沒有）
  if (world.zm?.train?.lootMap) lootLayer(b, world.zm.train.lootMap, world.map); // 0.79 搜刮站（0.86 四種、比較大；0.87 照真實的樣子；0.92 車站）
  if (world.zm?.train?.shop) tradeCart(b); // 0.81 商人
  if (world.zm?.train?.rwd) rewardCar(b); // 1.8.0 獎勵關卡：被丟下的車廂
  b.ox = TRAIN_DX;
  b.oy = TRAIN_DY;
  trainLayer(b, lay, loco);
  b.ox = 0;
  b.oy = 0;
  const canvas = toCanvas(b);
  const g = canvas.getContext('2d');
  const S = STATION.sign;
  g.font = "11px 'Cubic 11'";
  g.textBaseline = 'top';
  g.fillStyle = '#e8e4d8';
  const name = world.zm?.train?.station?.name ?? STATION.name; // 0.77：這一站的站名
  const tw = g.measureText(name).width;
  g.fillText(name, Math.round(S.x * T16 + (S.w * T16 - tw) / 2), S.y * T16 + 2);
  return {
    canvas,
    boards: { ...boardSet(), steel: boardSet(true) }, // 0.96 steel：駕駛室的鐵門
    door: { closed: doorSprite(false), open: doorSprite(true) }, // 0.79 搜刮站的車門
    chimney,
  };
}

// 0.78 煙囪在地圖上的位置（像素；開車的時候冒煙，renderer.js）
export const CHIMNEY = { x: TRAIN_DX + 604, y: TRAIN_DY + CY };

// ---------- 1.31.4 尖刺護欄（使用者：做得更細緻；renderer.js 的 drawSpikes） ----------
//   釘在車廂外牆上的一根橫木，四根削尖的木樁（尖端包鐵、左右交叉斜出去），中間繞一圈刺鐵絲；投影、外框
//   dx、dy：往外的方向。wear：0 新的、1 刺過幾隻（尖上有血）、2 斷了一根（剩不到一半，可以換新的）、3 斷兩根、鐵絲斷了
//   回傳 { cv, ax, ay }：(ax, ay) 是牆外緣（窗戶那一格往外半格）的中點在圖上的位置
const SPIKE_TIP = ramp('#8a9298', 5, 0.62, 0.5);
const STAKE = ramp('#7a5a3a', 5, 0.62, 0.34);
const GORE = ['#5a1210', '#8a1c16', '#a8281c']; // 刺尖上的血（比地上的血鮮一點）
export function spikeSprite(dx, dy, wear) {
  const tx = -dy; // 沿著牆
  const ty = dx;
  const xs = [];
  const ys = [];
  for (const u of [-2, 18]) for (const v of [-1, 15]) {
    xs.push(tx * (u - 8) + dx * v);
    ys.push(ty * (u - 8) + dy * v);
  }
  const minX = Math.floor(Math.min(...xs));
  const minY = Math.floor(Math.min(...ys));
  const b = new Buf(Math.ceil(Math.max(...xs)) - minX + 1, Math.ceil(Math.max(...ys)) - minY + 1);
  const ax = -minX;
  const ay = -minY;
  // (u 沿著牆 0～16, v 往外) → 圖上的位置
  const P = (u, v) => [ax + tx * (u - 8) + dx * v, ay + ty * (u - 8) + dy * v];
  const bar = (u0, v0, u1, v1, wd, rm) => b.bar(...P(u0, v0), ...P(u1, v1), wd, rm);
  const dot = (u, v, c) => b.set(...P(u, v), c);
  const stain = (u, v, a) => b.blend(...P(u, v), BLOOD[1 + (Math.round(u * 7 + v * 3) & 1)], a);
  const gore = (u, v, k) => b.set(...P(u, v), GORE[k]);
  // 地上的血（磨損越多越大片）
  if (wear >= 2) for (let u = 1; u < 15; u += 0.5) for (let v = 8; v < 14; v += 0.5) {
    const d = Math.hypot((u - 8) / 7, (v - 11) / 3) + (hash2(Math.round(u * 2), Math.round(v * 2), 31) - 0.5) * 0.6;
    if (d < (wear >= 3 ? 0.95 : 0.6)) stain(u, v, 0.55);
  }
  // 橫木、鐵片、螺栓
  bar(-1, 1.8, 17, 1.8, 3.1, WOOD);
  for (const u of [0.5, 15.5]) {
    bar(u - 0.9, 0.2, u - 0.9, 3.4, 1.2, STEEL);
    dot(u - 0.9, 1.6, STEEL[4]);
  }
  // 木樁：左右交叉斜出去，尖端包鐵（斷了的：剩半截、木頭碎片）
  const broken = wear >= 3 ? [0, 2] : wear >= 2 ? [2] : [];
  const bloody = wear >= 2 ? [0, 1, 2, 3] : wear >= 1 ? [1, 3] : [];
  [2, 6, 10, 14].forEach((u, i) => {
    const lean = i % 2 ? 2.3 : -2.3; // 中間兩根交叉成 X，兩邊的往外撇
    if (broken.includes(i)) {
      bar(u, 2, u + lean * 0.3, 5.6, 2.2, STAKE);
      dot(u + lean * 0.3 - 0.6, 5.9, STAKE[4]);
      dot(u + lean * 0.3 + 0.6, 6.4, STAKE[3]);
      dot(u + lean * 1.6, 12.2, SPIKE_TIP[1]); // 斷掉的尖頭掉在地上
      dot(u + lean * 1.9, 11.6, SPIKE_TIP[2]);
      return;
    }
    bar(u, 2, u + lean * 0.5, 8.2, 2.2, STAKE);
    bar(u + lean * 0.5, 8.0, u + lean * 0.75, 10.6, 2.0, SPIKE_TIP);
    bar(u + lean * 0.75, 10.4, u + lean, 13.6, 1.1, SPIKE_TIP);
    dot(u + lean, 13.6, SPIKE_TIP[4]);
    dot(u + lean * 0.9, 12.4, SPIKE_TIP[4]);
    bar(u - 0.9, 3.3, u + 0.9, 3.3, 0.9, BURLAP); // 綁在橫木上的繩子
    if (bloody.includes(i)) {
      gore(u + lean, 13.6, 2);
      gore(u + lean * 0.9, 12.4, 1);
      gore(u + lean * 0.8, 11.2, wear >= 2 ? 1 : 0);
      if (wear >= 2) gore(u + lean * 0.65, 9.6, 0);
      if (wear >= 2) stain(u + lean * 1.1, 14.4, 0.8);
    }
  });
  // 刺鐵絲：微微下垂，每四格一個刺（斷了的：中間一段沒有，兩頭捲起來）
  for (let u = -1; u <= 17; u += 0.5) {
    if (wear >= 3 && u > 7 && u < 10.5) continue;
    dot(u, 6.6 + Math.sin(u * 0.8) * 0.55, STEEL[1]);
  }
  for (let u = 0.5; u < 17; u += 4) {
    if (wear >= 3 && u > 7 && u < 10.5) continue;
    const v = 6.6 + Math.sin(u * 0.8) * 0.55;
    dot(u - 0.7, v - 0.8, STEEL[3]);
    dot(u + 0.7, v + 0.8, STEEL[3]);
    dot(u + 0.7, v - 0.8, STEEL[2]);
    dot(u - 0.7, v + 0.8, STEEL[2]);
  }
  if (wear >= 3) {
    dot(7.2, 7.6, STEEL[1]);
    dot(10.4, 7.8, STEEL[1]);
  }
  if (wear >= 2) for (const u of [3.5, 11.5]) stain(u, 6.8, 0.7);
  // 外框（半透明）、往右下的投影
  const solid = new Uint8Array(b.w * b.h);
  for (let i = 0; i < b.w * b.h; i++) solid[i] = b.d[i * 4 + 3] === 255 ? 1 : 0; // 地上半透明的血不算
  const on = (x, y) => x >= 0 && y >= 0 && x < b.w && y < b.h && solid[y * b.w + x] === 1;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    if (on(x, y)) continue;
    if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) b.blend(x, y, OUT, 0.55);
    else if (on(x - 1, y - 2) || on(x - 1, y - 1)) b.blend(x, y, '#000000', 0.3);
  }
  return { cv: toCanvas(b), ax, ay };
}

// 路線圖（render/routemap.js）共用的畫法
export { Buf, ramp, mix, bayer, clamp, fbm, vnoise, toCanvas, OUT, STEEL };
