// 地圖 → 3D 模型（純計算，不碰 WebGL）。一塊 16 × 16 格，看得到才做，開關門時重做那一塊
// 每個頂點 9 個數字：x、高度、y、貼圖 u、v、第幾張貼圖、紅、綠、藍
import { B, F, isStructure } from '../../src/sim/tiles.js';
import { hash2 } from '../../src/sim/rng.js';
import { SOLIDS, WALL_H, DOOR_H, TREE_H } from './fdata.js';
import { ROOF_TOP } from './fray.js';

export const CHUNK = 16;
export const STRIDE = 9;
export const TEX = { white: 0, grass: 1, dirt: 2, gravel: 3, wood: 4, concrete: 5, water: 6, rail: 7, plank: 8, asphalt: 9, wall: 10, woodwall: 11, roof: 12, bark: 13, leaves: 14, rock: 15, crate: 16, metal: 17, sandbag: 18, door: 19, tuft: 20, needles: 21, cloth: 22 };
export const TEX_COUNT = 23;
const FLOOR_TEX = [TEX.grass, TEX.dirt, TEX.gravel, TEX.wood, TEX.concrete, TEX.water, TEX.rail, TEX.plank, TEX.asphalt];

// 每個面的亮度：上面最亮，四面不一樣亮才看得出形狀
const LIGHT = { top: 1, bottom: 0.45, e: 0.86, w: 0.7, s: 0.8, n: 0.62 };
const INDOOR = 0.62;
const WHITE = [1, 1, 1];

export class Mesh {
  constructor() {
    this.v = [];
  }
  vert(p, u, v, tex, c, k) {
    this.v.push(p[0], p[1], p[2], u, v, tex, c[0] * k, c[1] * k, c[2] * k);
  }
  // 四邊形 a b c d（繞一圈），k：四個角的亮度
  quad(a, b, c, d, uv, tex, col, k) {
    const K = typeof k === 'number' ? [k, k, k, k] : k;
    const P = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) this.vert(P[i], uv[i][0], uv[i][1], tex, col, K[i]);
  }
  tri(a, b, c, uv, tex, col, k) {
    this.vert(a, uv[0][0], uv[0][1], tex, col, k);
    this.vert(b, uv[1][0], uv[1][1], tex, col, k);
    this.vert(c, uv[2][0], uv[2][1], tex, col, k);
  }
  // 直的面：從 (x0,y0) 到 (x1,y1)，高度 z0～z1。靠近地面暗一點
  side(x0, y0, x1, y1, z0, z1, tex, col, k) {
    const l = Math.hypot(x1 - x0, y1 - y0);
    const u0 = Math.abs(x1 - x0) > Math.abs(y1 - y0) ? x0 : y0;
    const lo = k * (0.72 + 0.28 * Math.min(1, z0));
    const hi = k * (0.72 + 0.28 * Math.min(1, z1));
    this.quad([x0, z0, y0], [x1, z0, y1], [x1, z1, y1], [x0, z1, y0], [[u0, -z0], [u0 + l, -z0], [u0 + l, -z1], [u0, -z1]], tex, col, [lo, lo, hi, hi]);
  }
  flat(x0, y0, x1, y1, z, tex, col, k) {
    this.quad([x0, z, y0], [x1, z, y0], [x1, z, y1], [x0, z, y1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], tex, col, k);
  }
  // 方塊。skip：不用畫的面（字串裡有 n s w e t b）
  box(x0, y0, x1, y1, z0, z1, tex, col = WHITE, k = 1, skip = '') {
    const has = (c) => !skip.includes(c);
    if (has('n')) this.side(x0, y0, x1, y0, z0, z1, tex, col, LIGHT.n * k);
    if (has('s')) this.side(x0, y1, x1, y1, z0, z1, tex, col, LIGHT.s * k);
    if (has('w')) this.side(x0, y0, x0, y1, z0, z1, tex, col, LIGHT.w * k);
    if (has('e')) this.side(x1, y0, x1, y1, z0, z1, tex, col, LIGHT.e * k);
    if (has('t')) this.flat(x0, y0, x1, y1, z1, tex, col, LIGHT.top * k);
    if (has('b') && z0 > 0) this.flat(x0, y0, x1, y1, z0, tex, col, LIGHT.bottom * k);
  }
  // 圓柱、圓錐（n 邊形）
  cone(x, y, r0, r1, z0, z1, n, tex, col, k = 1, turn = 0) {
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      const b = turn + ((i + 1) / n) * Math.PI * 2;
      const m = (a + b) / 2;
      const light = k * (0.76 + 0.12 * Math.cos(m) + 0.12 * Math.sin(m));
      const p = (t, r, z) => [x + Math.cos(t) * r, z, y + Math.sin(t) * r];
      const w0 = 2 * Math.PI * r0 / n;
      const h = z1 - z0;
      if (r1 < 0.02) this.tri(p(a, r0, z0), p(b, r0, z0), [x, z1, y], [[0, 0], [w0, 0], [w0 / 2, -h]], tex, col, light);
      else this.quad(p(a, r0, z0), p(b, r0, z0), p(b, r1, z1), p(a, r1, z1), [[i * w0, 0], [(i + 1) * w0, 0], [(i + 1) * w0, -h], [i * w0, -h]], tex, col, light);
    }
  }
  data() {
    return new Float32Array(this.v);
  }
}

// 只有整格、看不穿的方塊才能讓隔壁那一面不用畫
const FULL = new Set([B.WALL, B.WINDOW, B.LOCKED, B.CAVE, B.BARRIER, B.BARRIER_DMG]);
function covers(id, z0, z1) {
  return FULL.has(id) && SOLIDS[id].parts.some((p) => p[0] <= z0 && p[1] >= z1);
}

const FURNITURE = {
  [B.CRATE]: [TEX.crate, [1, 1, 1]], [B.CABINET]: [TEX.plank, [0.8, 0.62, 0.45]], [B.MEDBOX]: [TEX.metal, [1.35, 1.4, 1.4]], [B.GUNBOX]: [TEX.crate, [0.6, 0.72, 0.5]],
  [B.SAFE]: [TEX.metal, [0.6, 0.62, 0.68]], [B.GENERATOR]: [TEX.metal, [1.1, 0.9, 0.4]], [B.STASH]: [TEX.cloth, [0.6, 0.5, 0.35]], [B.RELOADER]: [TEX.plank, [0.8, 0.8, 0.8]],
};

export function buildChunk(w, cx, cy) {
  const { map, roof } = w;
  const m = new Mesh();
  const block = (x, y) => map.getBlock(x, y);
  const roofed = (x, y) => map.inBounds(x, y) && roof[y * map.w + x] === 1 && !isStructure(block(x, y));
  // 地面每個角的亮度：慢慢變化的明暗，樹旁邊暗一點
  const corner = (x, y) => {
    let k = 0.86 + 0.14 * hash2(x, y, 5);
    for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) if (map.inBounds(x + dx, y + dy) && block(x + dx, y + dy) === B.TREE) k *= 0.86;
    return k;
  };
  const x1 = Math.min(map.w, (cx + 1) * CHUNK);
  const y1 = Math.min(map.h, (cy + 1) * CHUNK);
  for (let y = cy * CHUNK; y < y1; y++) {
    for (let x = cx * CHUNK; x < x1; x++) {
      const id = block(x, y);
      const f = map.getFloor(x, y);
      const inside = roofed(x, y);
      if (id !== B.WALL && id !== B.CAVE) {
        const tex = FLOOR_TEX[f] ?? TEX.dirt;
        const col = id === B.DEEP ? [0.55, 0.62, 0.7] : WHITE;
        m.flat(x, y, x + 1, y + 1, 0, tex, col, inside ? INDOOR : [corner(x, y), corner(x + 1, y), corner(x + 1, y + 1), corner(x, y + 1)]);
        if (f === F.GRASS && id === B.NONE && hash2(x, y, 77) < 0.3) tuft(m, x, y);
      }
      if (roof[y * map.w + x]) roofTile(m, map, roof, x, y);
      if (id !== B.NONE) blockMesh(m, map, x, y, id, roofed);
    }
  }
  return m.data();
}

function tuft(m, x, y) {
  const px = x + 0.2 + hash2(x, y, 78) * 0.6;
  const py = y + 0.2 + hash2(x, y, 79) * 0.6;
  const a = hash2(x, y, 80) * Math.PI;
  const s = 0.3;
  const h = 0.12 + hash2(x, y, 81) * 0.16; // 比趴著的眼睛低，才不會擋住準星
  for (const b of [a, a + Math.PI / 2]) {
    const dx = Math.cos(b) * s;
    const dy = Math.sin(b) * s;
    m.quad([px - dx, 0, py - dy], [px + dx, 0, py + dy], [px + dx, h, py + dy], [px - dx, h, py - dy], [[0, 1], [1, 1], [1, 0], [0, 0]], TEX.tuft, WHITE, [0.7, 0.7, 1, 1]);
  }
}

function roofTile(m, map, roof, x, y) {
  const on = (a, b) => map.inBounds(a, b) && roof[b * map.w + a] === 1;
  m.flat(x, y, x + 1, y + 1, ROOF_TOP, TEX.roof, WHITE, 0.95);
  if (!isStructure(map.getBlock(x, y))) m.flat(x, y, x + 1, y + 1, WALL_H, TEX.plank, [0.8, 0.78, 0.75], INDOOR * 0.8); // 天花板
  const skip = (on(x, y - 1) ? 'n' : '') + (on(x, y + 1) ? 's' : '') + (on(x - 1, y) ? 'w' : '') + (on(x + 1, y) ? 'e' : '');
  m.box(x, y, x + 1, y + 1, WALL_H, ROOF_TOP, TEX.roof, WHITE, 0.8, `${skip}tb`);
}

// 這扇門（窗）是不是開在東西向的牆上
export function alongX(map, x, y) {
  return isStructure(map.getBlock(x - 1, y)) || isStructure(map.getBlock(x + 1, y)) ? !(isStructure(map.getBlock(x, y - 1)) && isStructure(map.getBlock(x, y + 1))) : false;
}

function blockMesh(m, map, x, y, id, roofed) {
  const at = (dx, dy) => map.getBlock(x + dx, y + dy);
  const h = (n) => hash2(x, y, n);
  // 整格的方塊：每一面照隔壁那一格在不在室內決定亮度
  const cube = (z0, z1, tex, col, top = true) => {
    for (const [dx, dy, c] of [[0, -1, 'n'], [0, 1, 's'], [-1, 0, 'w'], [1, 0, 'e']]) {
      if (covers(at(dx, dy), z0, z1)) continue;
      m.box(x, y, x + 1, y + 1, z0, z1, tex, col, roofed(x + dx, y + dy) ? INDOOR * 1.1 : 1, 'nsewtb'.replace(c, ''));
    }
    m.box(x, y, x + 1, y + 1, z0, z1, tex, col, 0.8, top ? 'nsew' : 'nsewt');
  };
  const wallTex = () => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (map.getFloor(x + dx, y + dy) === F.WOOD) return TEX.woodwall;
    return TEX.wall;
  };
  switch (id) {
    case B.WALL: return cube(0, WALL_H, wallTex(), WHITE);
    case B.CAVE: return cube(0, WALL_H, TEX.rock, [0.8, 0.8, 0.8]);
    case B.LOCKED: return cube(0, WALL_H, TEX.metal, [0.75, 0.55, 0.5]);
    case B.WINDOW: {
      const t = wallTex();
      cube(0, 1, t, WHITE);
      cube(2, WALL_H, t, WHITE);
      if (alongX(map, x, y)) {
        m.box(x + 0.47, y + 0.46, x + 0.53, y + 0.54, 1, 2, TEX.plank, WHITE, 0.8);
        m.box(x, y + 0.46, x + 1, y + 0.54, 1.47, 1.53, TEX.plank, WHITE, 0.8);
      } else {
        m.box(x + 0.46, y + 0.47, x + 0.54, y + 0.53, 1, 2, TEX.plank, WHITE, 0.8);
        m.box(x + 0.46, y, x + 0.54, y + 1, 1.47, 1.53, TEX.plank, WHITE, 0.8);
      }
      return;
    }
    case B.DOOR:
    case B.DOOR_OPEN: {
      cube(DOOR_H, WALL_H, wallTex(), WHITE);
      // 關著：門板在中間；開著：轉 90 度靠在門框旁邊
      if (alongX(map, x, y) === (id === B.DOOR)) m.box(x, id === B.DOOR ? y + 0.42 : y, x + 1, id === B.DOOR ? y + 0.58 : y + 0.1, 0, DOOR_H, TEX.door, WHITE, 0.9);
      else m.box(id === B.DOOR ? x + 0.42 : x, y, id === B.DOOR ? x + 0.58 : x + 0.1, y + 1, 0, DOOR_H, TEX.door, WHITE, 0.9);
      return;
    }
    case B.TREE: {
      const X = x + 0.5;
      const Y = y + 0.5;
      const big = 0.85 + h(31) * 0.4;
      const top = TREE_H * (1.05 + h(32) * 0.35);
      const turn = h(33) * 6;
      const g = 0.75 + h(34) * 0.4;
      m.cone(X, Y, 0.3, 0.2, 0, 4.5, 6, TEX.bark, WHITE, 0.95, turn);
      const lo = 2.3 + h(35) * 0.7;
      for (let i = 0; i < 3; i++) {
        const z = lo + ((top - lo) * i) / 3.4;
        const r = (1.7 - i * 0.42) * big;
        m.cone(X, Y, r, 0, z, z + (top - lo) * (i === 2 ? 0.45 : 0.5), 7, TEX.needles, [g, g, g], 0.8 + i * 0.1, turn + i);
      }
      return;
    }
    case B.BUSH: {
      const g = 0.8 + h(36) * 0.35;
      m.box(x + 0.06, y + 0.06, x + 0.94, y + 0.94, 0, 1.15 + h(37) * 0.15, TEX.leaves, [g, g, g], 1);
      for (const s of [0, 1]) m.quad([x - 0.05, 0, y + (s ? 1.05 : -0.05)], [x + 1.05, 0, y + (s ? -0.05 : 1.05)], [x + 1.05, 1.35, y + (s ? -0.05 : 1.05)], [x - 0.05, 1.35, y + (s ? 1.05 : -0.05)], [[0, 1], [1.4, 1], [1.4, 0], [0, 0]], TEX.leaves, [g, g, g], 0.8);
      return;
    }
    case B.ROCK: {
      const g = 0.8 + h(38) * 0.3;
      const turn = h(39) * 6;
      m.cone(x + 0.5, y + 0.5, 0.46, 0.4, 0, 0.7, 7, TEX.rock, [g, g, g], 1, turn);
      m.cone(x + 0.5, y + 0.5, 0.4, 0.22, 0.7, 1.15, 7, TEX.rock, [g, g, g], 1.15, turn);
      m.cone(x + 0.5, y + 0.5, 0.22, 0, 1.15, 1.18, 7, TEX.rock, [g, g, g], 1.3, turn);
      return;
    }
    case B.FENCE: {
      const post = TEX.plank;
      const X = x + 0.5;
      const Y = y + 0.5;
      const link = (b) => b === B.FENCE || b === B.WALL;
      m.box(X - 0.07, Y - 0.07, X + 0.07, Y + 0.07, 0, 1.2, post, [0.8, 0.75, 0.7], 1);
      const L = link(at(-1, 0));
      const R = link(at(1, 0));
      const U = link(at(0, -1));
      const D = link(at(0, 1));
      const lone = !L && !R && !U && !D;
      for (const z of [0.4, 0.85]) {
        if (L || R || lone) m.box(L || lone ? x : X, Y - 0.03, R || lone ? x + 1 : X, Y + 0.03, z, z + 0.13, post, WHITE, 0.95);
        if (U || D) m.box(X - 0.03, U ? y : Y, X + 0.03, D ? y + 1 : Y, z, z + 0.13, post, WHITE, 0.95);
      }
      return;
    }
    case B.BARRIER:
    case B.BARRIER_DMG: return cube(0, SOLIDS[id].parts[0][1], TEX.sandbag, WHITE);
    case B.WRECK: {
      const t = [0.75 + h(40) * 0.3, 0.55, 0.45];
      const same = (dx, dy) => at(dx, dy) === B.WRECK;
      const skip = (same(0, -1) ? 'n' : '') + (same(0, 1) ? 's' : '') + (same(-1, 0) ? 'w' : '') + (same(1, 0) ? 'e' : '');
      m.box(x, y, x + 1, y + 1, 0, 0.95, TEX.metal, t, 1, skip);
      m.box(x + (same(-1, 0) ? 0 : 0.12), y + (same(0, -1) ? 0 : 0.12), x + (same(1, 0) ? 1 : 0.88), y + (same(0, 1) ? 1 : 0.88), 0.95, 1.5, TEX.metal, [t[0] * 0.6, 0.38, 0.36], 1, skip);
      return;
    }
    case B.DEEP: return;
    default: {
      const s = SOLIDS[id];
      if (!s) return;
      const [tex, col] = FURNITURE[id] ?? [TEX.crate, WHITE];
      const g = id === B.STASH ? 0.25 : 0.04;
      m.box(x + g, y + g, x + 1 - g, y + 1 - g, 0, s.parts[0][1], tex, col, roofed(x, y) ? 0.75 : 1);
    }
  }
}

// 地圖邊界外面：一圈黑黑的樹林，走不過去
export function buildEdge(map) {
  const m = new Mesh();
  const c = [0.45, 0.5, 0.45];
  const e = 0;
  const H = 9;
  for (let i = 0; i < map.w; i += 8) {
    m.side(i, e, i + 8, e, 0, H, TEX.needles, c, 0.7);
    m.side(i, map.h - e, i + 8, map.h - e, 0, H, TEX.needles, c, 0.7);
    m.side(e, i, e, i + 8, 0, H, TEX.needles, c, 0.7);
    m.side(map.w - e, i, map.w - e, i + 8, 0, H, TEX.needles, c, 0.7);
  }
  return m.data();
}
