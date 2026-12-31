// 市區才有的東西：大樓的外牆、室內的家具、樓梯、大門、人孔、電閘、貨櫃、圍牆外面的城市、船、直升機
// 地圖分兩塊（src/sim/mapgen_city.js）：x 小於 MAIN_W 是街上（大樓的 1 樓也搬過來了，fstack.js），右邊那一塊是 2 樓以上、捷運、下水道，每一層各自一塊
import { B, F, isStructure } from '../../src/sim/tiles.js';
import { hash2 } from '../../src/sim/rng.js';
import { MAIN_W } from '../../src/sim/mapgen_city.js';
import { zoneOf } from '../../src/sim/zones.js';
import { paneAt, wellAt } from './fstack.js';
import { extractDefs, extractStatus, raidElapsed } from '../../src/sim/raid.js';
import { DOOR_H, SEWER_H, STACKS, VISIT, WALL_H } from './fdata.js';
import { flatRing } from './fshape.js';
import { facing as facingOf, joint } from './fmodel.js';

export { MAIN_W };
const inside = (b, x, y) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

// ---------- 哪裡是什麼 ----------

// 大樓從外面看長什麼樣子（一層樓幾公尺在 fdata.js 的 STACKS）。n 幾層（和裡面走得到的層數一樣）；wall 牆、trim 樓層之間的橫條、glass 窗戶佔多寬、bars 鐵窗
export const TOWERS = {
  tower: { n: 3, wall: ['concrete', [0.72, 0.78, 0.86]], trim: [0.5, 0.56, 0.64], glass: 0.94, tall: 0.78 },
  hospital: { n: 2, wall: ['plaster', [1.08, 1.08, 1.04]], trim: [0.42, 0.82, 0.68], glass: 0.7, tall: 0.45, cross: true },
  mall: { n: 2, wall: ['plaster', [1.05, 0.92, 0.78]], trim: [1.25, 0.34, 0.26], glass: 0.86, tall: 0.42, every: 2 },
  teaching: { n: 2, wall: ['stone', [1.2, 0.72, 0.56]], trim: [1.1, 1.02, 0.88], glass: 0.62, tall: 0.5 },
  police: { n: 2, wall: ['concrete', [0.98, 0.98, 0.98]], trim: [0.3, 0.44, 0.9], glass: 0.6, tall: 0.42 },
  psych: { n: 2, wall: ['plaster', [0.72, 0.78, 0.66]], trim: [0.5, 0.52, 0.44], glass: 0.5, tall: 0.5, every: 2, bars: true },
};
for (const [k, T] of Object.entries(TOWERS)) T.floor = STACKS[k].floor;
export const PARAPET = 1.1; // 屋頂的矮牆
export const towerTop = (name) => (TOWERS[name] ? TOWERS[name].floor * TOWERS[name].n : 0);

// 室內的樣子（fgeo.js 的 STYLE）。看 zones 的 building；街上的店看 buildings 的 name
export const ROOMS = { tower: 20, hospital: 21, mall: 22, teaching: 23, police: 24, psych: 25, subway: 26, sewer: 27 };
export const SHOPS = {
  apartment: 10, store: 11, restaurant: 12, gunshop: 13, office: 14, bank: 15, jewelry: 15, library: 16, canteen: 16, gasshop: 11, station_city: 14, warehouse: 8, checkpoint: 5,
};
// COUNTER 是什麼家具：desk 桌子、counter 櫃台、case 玻璃櫃、shelf 架子、bed 病床、bench 長椅、gate 閘門、hvac 冷氣的室外機、table 餐桌
const FURNITURE = {
  tower: 'desk', teaching: 'desk', police: 'desk', office: 'desk', psych: 'counter', hospital: 'counter', mall: 'case', jewelry: 'case', gunshop: 'counter', bank: 'counter',
  store: 'shelf', gasshop: 'shelf', library: 'shelf', station_city: 'gate', subway: 'bench', sewer: 'desk',
};
const TILED = new Set([21, 22, 26]); // 地上鋪磁磚（一格深一格淺）

// 記在地圖上（map.sites.city）：之後只拿得到 map 的地方也查得到
export function citySites(w) {
  const { map } = w;
  if (!w.zoneGrid) return;
  const rooms = [];
  for (const b of w.buildings) if (!b.inside && !TOWERS[b.name] && FURNITURE[b.name]) rooms.push({ ...b, kind: FURNITURE[b.name] });
  for (const z of w.zones) {
    const roof = z.label.endsWith('屋頂');
    const kind = roof ? 'hvac' : z.building === 'psych' && z.floor === 1 ? 'desk' : z.building === 'hospital' && z.floor === 1 ? 'bed' : FURNITURE[z.building];
    rooms.push({ x: z.x, y: z.y, w: z.w, h: z.h, kind, roof, zone: z });
  }
  // 屋頂的樓梯間：和它旁邊的牆一樣是一層樓高的小屋，不是矮牆
  const W = w.wells?.find((q) => q.zone && w.zones[q.zone - 1].label.endsWith('屋頂'));
  const hut = W && { x: W.x - 1, y: W.y - 1, w: 5, h: W.run + 2 };
  map.sites.city = { rooms, hut, shells: w.buildings.filter((b) => TOWERS[b.name] && !b.inside), roof: rooms.find((r) => r.roof) ?? null, pipe: rooms.find((r) => r.zone?.building === 'sewer') ?? null };
}
const roomAt = (map, x, y) => map.sites?.city?.rooms.find((r) => inside(r, x, y));
export const furniture = (map, x, y) => roomAt(map, x, y)?.kind ?? 'table';
export const onRoof = (map, x, y) => Boolean(map.sites?.city?.roof && inside(map.sites.city.roof, x, y) && !inHut(map, x, y));
export const inHut = (map, x, y) => Boolean(map.sites?.city?.hut && inside(map.sites.city.hut, x, y));
export const inPipe = (map, x, y) => roomAt(map, x, y)?.zone?.building === 'sewer';
// 這一格的天花板（牆頂）多高
export const ceilAt = (map, x, y) => (map.sites?.city?.pipe && inside(map.sites.city.pipe, x, y) ? SEWER_H : WALL_H);
export const shellAt = (map, x, y) => map.sites?.city?.shells.find((b) => inside(b, x, y));

// 哪些格子有天花板：大樓、捷運、下水道整塊都是室內，屋頂那一層露天
export function cityRoofs(w, roof) {
  if (!w.zoneGrid) return roof;
  const { map } = w;
  for (const z of w.zones) {
    const open = z.label.endsWith('屋頂');
    for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) {
      const i = y * map.w + x;
      roof[i] = (open && !inHut(map, x, y)) || map.block[i] === B.VOID ? 0 : 1;
    }
  }
  return roof;
}
// 室內最暗的地方剩多少（一般的房子 0.2）
export const zoneDark = (w, x, y) => ({ sewer: 0.03, subway: 0.1 }[w.zones?.[zoneOf(w, x, y) - 1]?.building] ?? 0.2);

// ---------- 佔多大 ----------

const BOX = [0.06, 2.45]; // 貨櫃：離邊邊多少、多高
export const isContainer = (map, W, H) => Boolean(map.sites?.city) && Math.max(W, H) >= 5;
export const containerParts = (c) => [{ z0: 0, z1: BOX[1], x0: c.x + BOX[0], y0: c.y + BOX[0], x1: c.x + c.W - BOX[0], y1: c.y + c.H - BOX[0] }];

const whole = (z0, z1, q = [0, 0, 1, 1], hard = true) => ({ z0, z1, q, bullet: hard, sight: hard });
// 家具：[{ z0, z1, q: 這一格的哪裡, bullet, sight }]
export function furnitureParts(kind) {
  if (kind === 'desk' || kind === 'table') return [whole(0.68, 0.76, [0, 0.06, 1, 0.94]), whole(0, 0.68, [0.08, 0.1, 0.92, 0.9], false)];
  if (kind === 'counter' || kind === 'case') return [whole(0, 1.05, [0, 0.12, 1, 0.88])];
  if (kind === 'shelf') return [whole(0, 1.42, [0, 0.18, 1, 0.82], false)]; // 和櫃子一樣：比站著的眼睛矮，子彈打得過去
  if (kind === 'bed') return [whole(0.3, 0.62, [0, 0.08, 1, 0.92])];
  if (kind === 'bench') return [whole(0.38, 0.46, [0, 0.2, 1, 0.8]), whole(0.46, 0.9, [0, 0.46, 1, 0.54])];
  if (kind === 'gate') return [whole(0, 1.02, [0.34, 0, 0.66, 1])];
  return [whole(0, 1.35, [0, 0, 1, 1])]; // hvac
}

// ---------- 大樓的外殼 ----------

const GLASS = [0.16, 0.2, 0.25];
const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const facing = ([dx, dy], x, y) => {
  // 牆的一面的座標：a 沿著牆 0～1、d 往外幾公尺
  const X = (a, d) => (dx ? x + (dx > 0 ? 1 + d : -d) : x + a);
  const Y = (a, d) => (dx ? y + a : y + (dy > 0 ? 1 + d : -d));
  return { X, Y, box: (g, a0, z0, d0, a1, z1, d1, e = 0) => g.box(Math.min(X(a0, d0), X(a1, d1)), z0, Math.min(Y(a0, d0), Y(a1, d1)), Math.max(X(a0, d0), X(a1, d1)), z1, Math.max(Y(a0, d0), Y(a1, d1)), e) };
};
// 大樓的一格：屋頂、朝外的牆。1 樓照格子（牆、窗、門）開洞，2 樓以上是看不進去的窗戶
export function shellBlock(g, w, x, y, panes) {
  const { map } = w;
  const s = shellAt(map, x, y);
  if (!s) return;
  const T = TOWERS[s.name];
  const top = towerTop(s.name);
  const on = (a, b) => inside(s, a, b);
  if (!wellAt(w, x, y)) { // 樓梯間通到屋頂，上面不封
    g.set('concrete', [0.62, 0.62, 0.6], 0.95);
    g.box(x, top - 0.02, y, x + 1, top, y + 1, 0, 'x-x+z-z+y-');
  }
  for (const D of SIDES) {
    const [dx, dy] = D;
    if (on(x + dx, y + dy)) continue;
    const F0 = facing(D, x, y);
    const along = dx ? y - s.y : x - s.x;
    const len = dx ? s.h : s.w;
    const id = map.getBlock(x, y);
    const door = isDoorway(id);
    const end = along === 0 || along === len - 1;
    // 1 樓的牆：窗戶、門的地方是空的
    g.set(...T.wall, 0.92);
    for (const [lo, hi] of door ? [[DOOR_H, T.floor]] : id === B.WINDOW ? [[0, 1], [2, T.floor]] : [[0, T.floor]]) {
      g.quad(...[[0, lo], [1, lo], [1, hi], [0, hi]].map(([a, z]) => [F0.X(a, 0), z, F0.Y(a, 0)]), [[0, lo], [1, lo], [1, hi], [0, hi]].map(([a, z]) => [((dx ? y : x) + a) / 2.5, -z / 2.5]), Array(4).fill([dx, 0, dy]));
    }
    if (id === B.WINDOW) {
      panes.set('gunmetal', [0.05, 0.055, 0.065], 0.6);
      F0.box(panes, 0, 1, -0.12, 1, 2, -0.1);
      // 外面的窗台、窗框
      g.set('plaster', T.trim.map((v) => v * 0.8), 0.9);
      F0.box(g, -0.02, 0.92, 0, 1.02, 1.01, 0.1);
      F0.box(g, -0.02, 2, 0, 1.02, 2.08, 0.05);
      if (T.bars) {
        g.set('rust', [0.8, 0.75, 0.7], 0.9);
        for (let i = 1; i < 6; i++) F0.box(g, i / 6 - 0.012, 1, 0.03, i / 6 + 0.012, 2, 0.055);
        F0.box(g, 0, 1.48, 0.025, 1, 1.51, 0.06);
      }
    }
    for (let f = 0; f < T.n; f++) {
      const z = f * T.floor;
      if (f) {
        g.set(...T.wall, 0.92);
        F0.box(g, 0, z, -0.2, 1, z + T.floor, 0);
      }
      // 樓層之間的橫條
      g.set('plaster', T.trim, 0.95);
      F0.box(g, 0, z + T.floor - 0.42, 0, 1, z + T.floor - 0.06, 0.05);
      if (end) {
        g.set(...T.wall, 0.86); // 轉角的柱子
        F0.box(g, 0, z, 0, 1, z + T.floor - 0.42, 0.07);
        continue;
      }
      if (!f || (T.every && (along + f) % T.every)) continue;
      const w0 = (1 - T.glass) / 2;
      const z0 = z + 0.72;
      const z1 = Math.min(z + T.floor - 0.55, z0 + T.floor * T.tall);
      const broken = hash2(x * 3 + dx, y * 3 + dy, 130 + f);
      g.set('gunmetal', broken < 0.16 ? [0.05, 0.05, 0.05] : GLASS.map((v) => v * (0.8 + broken * 0.5)), 0.95);
      F0.box(g, w0, z0, 0, 1 - w0, z1, 0.012);
      g.set('plaster', T.trim.map((v) => v * 0.8), 0.9);
      F0.box(g, w0 - 0.03, z0 - 0.08, 0, 1 - w0 + 0.03, z0, 0.09);
      F0.box(g, w0 - 0.02, z0, 0, w0 + 0.03, z1, 0.04);
      if (T.bars) {
        g.set('rust', [0.8, 0.75, 0.7], 0.9);
        for (let i = 1; i < 6; i++) F0.box(g, w0 + ((1 - 2 * w0) * i) / 6 - 0.012, z0, 0.05, w0 + ((1 - 2 * w0) * i) / 6 + 0.012, z1, 0.075);
        for (const h of [0.15, 0.85]) F0.box(g, w0, z0 + (z1 - z0) * h, 0.045, 1 - w0, z0 + (z1 - z0) * h + 0.03, 0.08);
      } else if (broken < 0.1) {
        g.set('plank', [0.9, 0.8, 0.66], 0.9); // 釘起來的木板
        for (const h of [0.2, 0.55]) F0.box(g, w0 - 0.04, z0 + (z1 - z0) * h, 0.03, 1 - w0 + 0.04, z0 + (z1 - z0) * h + 0.2, 0.06);
      }
    }
    // 屋頂的矮牆
    g.set(...T.wall, 0.95);
    F0.box(g, 0, top, -0.2, 1, top + PARAPET - 0.1, 0);
    g.set('plaster', T.trim.map((v) => v * 0.9), 0.95);
    F0.box(g, 0, top + PARAPET - 0.1, -0.24, 1, top + PARAPET, 0.06);
    // 水泥牆腳
    g.set('concrete', [0.7, 0.7, 0.68], 0.8);
    if (!door) F0.box(g, 0, 0, 0, 1, 0.5, 0.06);
    else awning(g, F0);
    if (T.cross && along === (len >> 1) && T.n > 1) {
      // 醫院：外牆上的紅十字
      const z = top - T.floor * 0.5;
      g.set('plaster', [1.3, 1.3, 1.25], 0.95);
      F0.box(g, -1, z - 1.1, 0.02, 2, z + 1.1, 0.1, 0.02);
      g.set('cloth', [1.6, 0.14, 0.12], 0.95);
      F0.box(g, 0.24, z - 0.85, 0.1, 0.76, z + 0.85, 0.14);
      F0.box(g, -0.35, z - 0.26, 0.1, 1.35, z + 0.26, 0.142);
    }
  }
}
const isDoorway = (id) => id === B.DOOR || id === B.DOOR_OPEN || id === B.LOCKED;
// 這一格是大樓朝街上的大門
export const mainDoor = (map, x, y) => {
  const s = isDoorway(map.getBlock(x, y)) && shellAt(map, x, y);
  return Boolean(s) && SIDES.some(([dx, dy]) => !inside(s, x + dx, y + dy));
};
// 大門上面的雨遮和亮著的牌子（發電機撐著的緊急照明，找得到路）
function awning(g, F0) {
  g.set('concrete', [0.6, 0.6, 0.6], 0.9);
  F0.box(g, -1, 2.62, 0, 2, 2.78, 1.5, 0.02);
  sign(g, F0, 'in', 2.36, 1.42);
}

// 2 樓以上朝外的牆，裡面那一面：看得到窗戶，但是看不出去（毛玻璃、百葉窗、拉上的窗簾）。(dx, dy) 朝房間的那一面
export function blindWindow(g, z, x, y, dx, dy) {
  const T = TOWERS[z.building];
  const along = dx ? y - z.y : x - z.x;
  const edge = dx ? (dx > 0 ? x === z.x : x === z.x + z.w - 1) : dy > 0 ? y === z.y : y === z.y + z.h - 1;
  if (!T || !edge || !paneAt(along)) return;
  const F0 = facing([dx, dy], x, y);
  const [lo, hi] = [0.95, 2.2];
  const right = along % 4 === 2; // 兩格一扇：外側才有框
  const h = hash2(x >> 1, y >> 1, 140 + z.floor);
  g.set('glow', [0.028, 0.034, 0.05]); // 外面透進來的一點點光
  F0.box(g, 0, lo, 0, 1, hi, 0.012);
  g.set('fence', [0.95, 0.96, 0.95], 0.45);
  F0.box(g, 0, lo - 0.07, 0, 1, lo, 0.13);
  F0.box(g, 0, hi, 0, 1, hi + 0.06, 0.05);
  F0.box(g, right ? 0.95 : 0, lo, 0, right ? 1 : 0.05, hi, 0.05);
  F0.box(g, right ? 0 : 0.975, lo, 0, right ? 0.025 : 1, hi, 0.04);
  if (T.bars) {
    g.set('rust', [0.8, 0.75, 0.7], 0.4);
    for (let i = 0; i < 6; i++) F0.box(g, (i + 0.5) / 6 - 0.012, lo, 0.05, (i + 0.5) / 6 + 0.012, hi, 0.075);
  } else if (h < 0.45) {
    // 百葉窗：放到不同的高度
    const bottom = lo + (h < 0.12 ? 0.5 : 0.04);
    g.set('plaster', [0.92, 0.92, 0.86], 0.42);
    for (let q = hi - 0.05; q > bottom; q -= 0.075) F0.box(g, 0.02, q - 0.045, 0.022, 0.98, q, 0.04);
    F0.box(g, 0.01, hi - 0.05, 0.015, 0.99, hi, 0.07);
  } else if (h < 0.8) {
    // 窗簾：一折一折
    const c = { tower: [0.5, 0.55, 0.62], hospital: [0.55, 0.85, 0.75], mall: [0.8, 0.5, 0.4], teaching: [0.5, 0.65, 0.5], police: [0.5, 0.55, 0.7] }[z.building] ?? [0.7, 0.7, 0.7];
    for (let i = 0; i < 8; i++) {
      g.set('cloth', c.map((v) => v * (i % 2 ? 0.8 : 1)), 0.4);
      F0.box(g, i / 8, lo - 0.12, 0.05, (i + 1) / 8, hi + 0.02, i % 2 ? 0.065 : 0.09);
    }
    g.set('gunmetal', [0.6, 0.6, 0.58], 0.5);
    F0.box(g, -0.02, hi + 0.02, 0.04, 1.02, hi + 0.045, 0.07);
  }
}

// 大門：玻璃門、上面的雨遮和亮著的牌子（發電機撐著的緊急照明，找得到路）
export function entrance(g, map, x, y, room, lit) {
  const D = SIDES.find(([dx, dy]) => !map.isSolid(x + dx, y + dy)) ?? [0, 1];
  const F0 = facing(D, x, y);
  g.set('gunmetal', [0.1, 0.12, 0.14], lit);
  F0.box(g, 0.06, 0.02, 0, 0.94, 2.3, 0.02);
  g.set('gunmetal', [0.75, 0.76, 0.74], lit);
  F0.box(g, 0, 0, 0, 0.07, 2.42, 0.08);
  F0.box(g, 0.93, 0, 0, 1, 2.42, 0.08);
  F0.box(g, 0, 2.3, 0, 1, 2.42, 0.08);
  // 兩扇玻璃門：四邊的鐵框、中間的橫條、踢腳板、鉸鏈、長把手
  for (const [a, b, pull, pin] of [[0.075, 0.497, 0.43, 0.075], [0.503, 0.925, 0.55, 0.905]]) {
    g.set('gunmetal', [0.62, 0.63, 0.61], lit);
    F0.box(g, a, 0.02, 0.02, a + 0.05, 2.29, 0.055, 0.003);
    F0.box(g, b - 0.05, 0.02, 0.02, b, 2.29, 0.055, 0.003);
    for (const [lo, hi] of [[0.02, 0.24], [1.02, 1.09], [2.2, 2.29]]) F0.box(g, a + 0.05, lo, 0.02, b - 0.05, hi, 0.05, 0.003);
    g.set('gunmetal', [0.95, 0.95, 0.92], lit);
    F0.box(g, a + 0.03, 0.05, 0.05, b - 0.03, 0.21, 0.058, 0.002);
    for (const h of [0.3, 1.2, 2.0]) F0.box(g, pin, h, 0.05, pin + 0.02, h + 0.12, 0.075, 0.003);
    // 玻璃上斜斜的反光
    g.set('gunmetal', [0.2, 0.24, 0.27], lit);
    for (const [h, w] of [[1.2, 0.07], [1.36, 0.03]]) g.quad(...[[a + 0.07, h], [a + 0.07, h + w * 2], [b - 0.07, h + 0.5 + w * 2], [b - 0.07, h + 0.5]].map(([s, z]) => [F0.X(s, 0.024), z, F0.Y(s, 0.024)]));
    g.set('gunmetal', [1.3, 1.2, 0.9], lit);
    F0.box(g, pull, 0.8, 0.095, pull + 0.024, 1.5, 0.12, 0.006);
    for (const h of [0.86, 1.4]) F0.box(g, pull + 0.004, h, 0.05, pull + 0.02, h + 0.03, 0.1);
  }
  if (!room) {
    g.set('concrete', [0.6, 0.6, 0.6], 0.9);
    F0.box(g, -1, 2.62, 0, 2, 2.78, 1.5, 0.02);
  }
  sign(g, F0, room ? 'out' : 'in', 2.44, room ? 0.02 : 1.5);
}
// 發光的牌子：out 綠色的出口、up 往上、down 往下、in 大門口的燈
function sign(g, F0, kind, z, d) {
  g.set('gunmetal', [0.14, 0.15, 0.14]);
  F0.box(g, 0.2, z, d, 0.8, z + 0.26, d + 0.05);
  g.set('glow', kind === 'in' ? [0.5, 0.42, 0.24] : [0.06, 0.5, 0.22]);
  F0.box(g, 0.22, z + 0.02, d + 0.05, 0.78, z + 0.24, d + 0.055);
  if (kind === 'in') return;
  // 箭頭（白色）
  g.set('glow', [0.8, 0.9, 0.8]);
  const tri = kind === 'up' ? [[0.44, 0.09], [0.56, 0.09], [0.5, 0.19]] : kind === 'down' ? [[0.44, 0.17], [0.56, 0.17], [0.5, 0.07]] : [[0.4, 0.06], [0.4, 0.2], [0.52, 0.13]];
  g.quad(...[tri[0], tri[1], tri[2], tri[2]].map(([a, h]) => [F0.X(a, d + 0.058), z + h, F0.Y(a, d + 0.058)]));
  if (kind === 'out') F0.box(g, 0.52, z + 0.06, d + 0.055, 0.6, z + 0.2, d + 0.058);
}

// 樓梯：一階一階往上，或是地上一個洞往下。front：人站的那一邊
export function stairs(g, w, x, y, lit) {
  const p = w.portalAt?.get(y * w.map.w + x);
  const up = p?.dir === 'up';
  const D = p ? [Math.sign(Math.round(p.ax - x - 0.5)), Math.sign(Math.round(p.ay - y - 0.5))] : [0, 1];
  const F0 = facing(D, x, y); // d 是負的：往格子裡面
  const n = 7;
  g.set('concrete', [0.86, 0.86, 0.84], lit);
  for (let i = 0; i < n; i++) {
    const [d0, d1] = [-(i + 1) / n, -i / n];
    if (up) F0.box(g, 0.05, 0, d0, 0.95, (i + 1) * 0.27, d1, 0.012);
    else F0.box(g, 0.05, -2.2, d0, 0.95, -(i + 1) * 0.27, d1, 0.012);
  }
  g.set('rust', [0.95, 0.85, 0.3], lit); // 階梯邊緣的黃色防滑條
  for (let i = 0; i < n; i++) {
    const z = up ? (i + 1) * 0.27 : -(i + 1) * 0.27;
    F0.box(g, 0.05, z - 0.03, -i / n - 0.03, 0.95, z + 0.006, -i / n + 0.004);
  }
  g.set('gunmetal', [0.55, 0.57, 0.56], lit);
  if (up) for (const a of [0.0, 0.95]) {
    // 兩邊的扶手跟著階梯往上
    for (let i = 0; i < n; i++) F0.box(g, a, (i + 1) * 0.27, -(i + 1) / n + 0.05, a + 0.05, (i + 1) * 0.27 + 0.85, -(i + 1) / n + 0.09);
    const P = (d, z) => [F0.X(a + 0.025, d), z, F0.Y(a + 0.025, d)];
    const Q = (d, z) => [F0.X(a + 0.055, d), z, F0.Y(a + 0.055, d)];
    g.quad(P(0, 1.02), P(-1, 1.02 + n * 0.27), P(-1, 1.1 + n * 0.27), P(0, 1.1));
    g.quad(P(0, 1.1), P(-1, 1.1 + n * 0.27), Q(-1, 1.1 + n * 0.27), Q(0, 1.1));
  } else {
    // 洞的牆、三邊的欄杆
    g.set('concrete', [0.4, 0.4, 0.4], lit * 0.6);
    F0.box(g, 0, -2.2, -1, 0.05, 0, 0);
    F0.box(g, 0.95, -2.2, -1, 1, 0, 0);
    F0.box(g, 0, -2.2, -1.02, 1, 0, -1);
    g.set('gunmetal', [0.55, 0.57, 0.56], lit);
    for (const h of [0.5, 0.98]) {
      F0.box(g, 0, h, -1, 0.04, h + 0.05, 0);
      F0.box(g, 0.96, h, -1, 1, h + 0.05, 0);
      F0.box(g, 0, h, -1, 1, h + 0.05, -0.96);
    }
    for (const a of [0, 0.96]) for (const d of [-1, -0.5, -0.04]) F0.box(g, a, 0, d, a + 0.04, 1.03, d + 0.04);
  }
  // 牌子掛在天花板：看得出往上還是往下
  sign(g, F0, up ? 'up' : 'down', WALL_H - 0.4, -0.04);
}

// 人孔。街上：鎖著是蓋子、打開是一個洞；下水道裡：往上爬的鐵梯
export function manhole(g, w, x, y, id, lit) {
  const [X, Y] = [x + 0.5, y + 0.5];
  const disc = (z, r, n = 20) => flatRing(X, z, Y, r, r, 2, n);
  if (inPipe(w.map, x, y)) {
    g.set('rust', [0.95, 0.85, 0.75], lit);
    const p = w.portalAt?.get(y * w.map.w + x);
    const D = p ? [Math.sign(Math.round(x + 0.5 - p.ax)), Math.sign(Math.round(y + 0.5 - p.ay))] : [0, -1];
    const F0 = facing(D, x, y);
    for (const a of [0.24, 0.72]) F0.box(g, a, 0, -0.1, a + 0.045, SEWER_H, -0.055, 0.006);
    for (let i = 0; i < 13; i++) F0.box(g, 0.26, 0.2 + i * 0.3, -0.09, 0.74, 0.235 + i * 0.3, -0.06);
    g.set('concrete', [0.9, 0.9, 0.86], lit);
    g.loft([[SEWER_H - 0.12, 0.5], [SEWER_H - 0.02, 0.5], [SEWER_H - 0.02, 0.36], [SEWER_H - 0.12, 0.36], [SEWER_H - 0.12, 0.5]].map(([z, r]) => disc(z, r)), { cap: false });
    g.set('glow', [0.1, 0.13, 0.19]); // 上面透下來的月光
    g.loft([disc(SEWER_H - 0.03, 0.36), disc(SEWER_H - 0.025, 0.3)]);
    return;
  }
  g.set('gunmetal', [0.5, 0.5, 0.5], 0.9);
  g.loft([[0.004, 0.46], [0.03, 0.46], [0.035, 0.4], [0.004, 0.4]].map(([z, r]) => disc(z, r)), { cap: false });
  const open = id === B.MANHOLE;
  g.set('gunmetal', open ? [0.01, 0.01, 0.01] : [0.42, 0.41, 0.4], open ? 0 : 0.9);
  g.loft([disc(0.012, 0.4), disc(0.014, 0.38)]);
  if (!open) {
    for (let i = -3; i <= 3; i++) g.box(X - Math.sqrt(0.13 - (i * 0.09) ** 2), 0.014, Y + i * 0.09 - 0.012, X + Math.sqrt(0.13 - (i * 0.09) ** 2), 0.026, Y + i * 0.09 + 0.012, 0);
    return;
  }
  g.set('gunmetal', [0.42, 0.41, 0.4], 0.9); // 蓋子推到旁邊
  g.loft([[0.03, 0.4], [0.07, 0.4]].map(([z, r]) => flatRing(X + 0.6, z, Y + 0.25, r, r, 2, 20)));
}

// 電閘：灰色的大鐵箱，拉桿、紅燈（拉下來變綠燈）
export function breaker(g, map, x, y, id, lit) {
  const free = SIDES.filter(([dx, dy]) => !map.isSolid(x + dx, y + dy));
  const D = free.find(([dx, dy]) => map.isSolid(x - dx, y - dy)) ?? free[0] ?? [0, 1]; // 背靠著牆
  const F0 = facing(D, x, y);
  const on = id === B.BREAKER_ON;
  g.set('green', [0.95, 1.05, 1], lit);
  F0.box(g, 0.08, 0.1, -0.7, 0.92, 1.8, -0.12, 0.02);
  g.set('gunmetal', [0.4, 0.4, 0.4], lit);
  F0.box(g, 0.04, 0, -0.74, 0.96, 0.1, -0.08, 0.01);
  F0.box(g, 0.2, 0.7, -0.12, 0.8, 1.36, -0.09, 0.01);
  F0.box(g, 0.3, 1.8, -0.5, 0.42, ceilAt(map, x, y), -0.38);
  F0.box(g, 0.58, 1.8, -0.5, 0.7, ceilAt(map, x, y), -0.38);
  g.set('cloth', [1.5, 0.2, 0.14], lit);
  const z = on ? 0.78 : 1.2;
  F0.box(g, 0.44, z, -0.09, 0.56, z + 0.1, 0.12, 0.01);
  F0.box(g, 0.3, z + 0.01, 0.08, 0.7, z + 0.09, 0.14, 0.012);
  g.set('plaster', [1.6, 1.3, 0.3], lit);
  F0.box(g, 0.14, 1.48, -0.12, 0.44, 1.7, -0.11);
  for (const [a, c, lamp] of [[0.56, [0.9, 0.07, 0.04], !on], [0.72, [0.08, 0.8, 0.2], on]]) {
    g.set(lamp ? 'glow' : 'gunmetal', lamp ? c : c.map((v) => v * 0.2), lit);
    F0.box(g, a, 1.54, -0.12, a + 0.1, 1.64, -0.08, 0.01);
  }
}

// ---------- 家具 ----------

const row = (map, x, y, dx, dy) => map.getBlock(x + dx, y + dy) === B.COUNTER;
export function furnish1(g, map, x, y, lit) {
  const kind = furniture(map, x, y);
  const h = (n) => hash2(x, y, n);
  const box = (x0, z0, y0, x1, z1, y1, e = 0.01) => g.box(x + x0, z0, y + y0, x + x1, z1, y + y1, e);
  const [L, R] = [row(map, x, y, -1, 0), row(map, x, y, 1, 0)];
  if (kind === 'desk') {
    g.set('plank', [1, 0.94, 0.84], lit);
    box(L ? 0 : 0.03, 0.72, 0.06, R ? 1 : 0.97, 0.76, 0.94);
    g.set('gunmetal', [0.6, 0.62, 0.62], lit);
    for (const b of [0.12, 0.82]) box(L ? 0.9 : 0.08, 0, b, L ? 0.95 : 0.13, 0.72, b + 0.05, 0);
    if (!R) for (const b of [0.12, 0.82]) box(0.87, 0, b, 0.92, 0.72, b + 0.05, 0);
    box(L ? 0 : 0.1, 0.3, 0.84, R ? 1 : 0.9, 0.7, 0.86, 0);
    if (h(61) < 0.55) {
      // 螢幕、鍵盤：都打不開了
      const tip = h(66) < 0.2;
      g.set('polymer', [0.55, 0.56, 0.58], lit);
      if (tip) box(0.2, 0.76, 0.3, 0.72, 0.8, 0.68);
      else {
        box(0.24, 0.86, 0.6, 0.76, 1.18, 0.64);
        box(0.46, 0.76, 0.6, 0.54, 0.88, 0.64, 0);
        box(0.36, 0.76, 0.54, 0.64, 0.775, 0.72);
        g.set('gunmetal', [0.06, 0.07, 0.08], lit);
        box(0.265, 0.885, 0.592, 0.735, 1.155, 0.6, 0);
      }
      g.set('polymer', [0.4, 0.4, 0.42], lit);
      box(0.28, 0.76, 0.24, 0.7, 0.78, 0.4, 0.004);
    } else {
      g.set('plaster', [1.15, 1.12, 1], lit);
      for (let i = 0; i < 3; i++) box(0.18 + h(62 + i) * 0.3, 0.76 + i * 0.006, 0.2 + h(65 + i) * 0.3, 0.42 + h(62 + i) * 0.3, 0.766 + i * 0.006, 0.52 + h(65 + i) * 0.3, 0);
      g.set('cloth', [[0.9, 0.3, 0.24], [0.3, 0.5, 0.9], [0.4, 0.8, 0.5]][Math.floor(h(69) * 2.99)], lit);
      if (h(68) < 0.6) box(0.62, 0.76, 0.5, 0.7, 1.04, 0.76, 0.006);
    }
    return;
  }
  if (kind === 'counter') {
    g.set('plank', [0.82, 0.74, 0.66], lit);
    box(0, 0.08, 0.18, 1, 0.98, 0.82, 0);
    g.set('gunmetal', [0.3, 0.3, 0.3], lit);
    box(0.02, 0, 0.24, 0.98, 0.08, 0.76, 0);
    g.set('concrete', [1.15, 1.15, 1.12], lit);
    box(L ? 0 : -0.02, 0.98, 0.1, R ? 1 : 1.02, 1.05, 0.9);
    if (h(61) < 0.35) {
      g.set('polymer', [0.45, 0.45, 0.47], lit);
      box(0.3, 1.05, 0.3, 0.7, 1.32, 0.56);
    } else if (h(61) < 0.7) {
      g.set('plaster', [1.15, 1.12, 1], lit);
      box(0.24, 1.05, 0.3, 0.54, 1.07, 0.7, 0);
    }
    return;
  }
  if (kind === 'case') {
    // 玻璃櫃：下面是木頭，上面是玻璃，裡面都被拿光了
    g.set('plank', [0.62, 0.5, 0.42], lit);
    box(0, 0, 0.14, 1, 0.58, 0.86, 0);
    g.set('cloth', [0.7, 0.16, 0.2], lit);
    box(0.03, 0.58, 0.18, 0.97, 0.61, 0.82, 0);
    g.set('gunmetal', [1.2, 1.05, 0.7], lit);
    for (const b of [0.12, 0.85]) {
      box(L ? 0 : 0, 1.02, b, 1, 1.05, b + 0.03, 0);
      for (const a of [...(L ? [] : [0]), ...(R ? [] : [0.97])]) box(a, 0.58, b, a + 0.03, 1.02, b + 0.03, 0);
    }
    g.set('gunmetal', [0.3, 0.36, 0.4], lit);
    if (h(61) < 0.6) box(0, 1.03, 0.15, 1, 1.045, 0.85, 0);
    g.set('plaster', [1.1, 1.05, 0.95], lit);
    if (h(62) < 0.4) box(0.4, 0.61, 0.4, 0.6, 0.7, 0.6, 0.02);
    return;
  }
  if (kind === 'shelf') {
    g.set('plank', [0.86, 0.7, 0.54], lit);
    for (const z of [0.04, 0.5, 0.94, 1.37]) box(0, z, 0.2, 1, z + 0.045, 0.8, 0);
    for (const a of [...(L ? [] : [0]), ...(R ? [] : [0.95])]) box(a, 0, 0.18, a + 0.05, 1.42, 0.82, 0.006);
    box(0, 0.04, 0.485, 1, 1.4, 0.515, 0);
    // 書、罐頭：東倒西歪，有的整排空了
    for (const [i, z] of [0.085, 0.545, 0.985].entries()) for (const b of [0.24, 0.54]) {
      if (h(70 + i * 3 + b * 10) < 0.3) continue;
      let a = 0.06 + h(71 + i + b * 7) * 0.2;
      while (a < 0.88) {
        const k = hash2(Math.floor(a * 97) + x * 7, y * 5 + i, 74 + Math.floor(b * 10));
        const t = 0.05 + k * 0.06;
        g.set('cloth', [[0.8, 0.34, 0.26], [0.34, 0.48, 0.78], [0.42, 0.62, 0.36], [0.95, 0.84, 0.58], [0.5, 0.36, 0.5]][Math.floor(k * 4.99)], lit);
        if (k > 0.12) g.box(x + a, z, y + b, x + Math.min(0.95, a + t), z + 0.24 + k * 0.1, y + b + 0.2, 0);
        a += t + (k > 0.85 ? 0.16 : 0.008);
      }
    }
    return;
  }
  if (kind === 'bed') {
    g.set('gunmetal', [1.1, 1.12, 1.12], lit);
    if (!L) box(0.02, 0.1, 0.1, 0.06, 0.98, 0.9, 0.01);
    if (!R) box(0.94, 0.1, 0.1, 0.98, 0.8, 0.9, 0.01);
    for (const b of [0.12, 0.84]) box(L ? 0 : 0.04, 0.34, b, R ? 1 : 0.96, 0.4, b + 0.04, 0);
    g.set('cloth', [1.25, 1.25, 1.18], lit);
    box(L ? 0 : 0.06, 0.4, 0.14, R ? 1 : 0.94, 0.56, 0.86, 0.02);
    g.set('cloth', [0.5, 0.82, 0.78], lit);
    if (L) box(0, 0.555, 0.12, R ? 1 : 0.92, 0.6, 0.88, 0.02);
    else {
      g.set('cloth', [1.4, 1.4, 1.35], lit);
      box(0.1, 0.55, 0.26, 0.42, 0.64, 0.74, 0.04);
    }
    g.set('cloth', [0.42, 0.05, 0.04], lit);
    if (h(63) < 0.5) box(0.4 + h(64) * 0.2, 0.6, 0.3 + h(65) * 0.2, 0.62 + h(64) * 0.3, 0.604, 0.52 + h(65) * 0.3, 0);
    return;
  }
  if (kind === 'bench') {
    g.set('gunmetal', [0.62, 0.66, 0.68], lit);
    box(L ? 0 : 0.03, 0.4, 0.22, R ? 1 : 0.97, 0.45, 0.78);
    box(L ? 0 : 0.03, 0.5, 0.47, R ? 1 : 0.97, 0.88, 0.52);
    for (const a of L ? [0.86] : [0.1]) for (const b of [0.3, 0.66]) box(a, 0, b, a + 0.05, 0.4, b + 0.05, 0);
    return;
  }
  if (kind === 'gate') {
    // 捷運的閘門
    g.set('gunmetal', [0.95, 0.97, 0.98], lit);
    box(0.35, 0, 0.02, 0.65, 0.98, 0.98, 0.03);
    g.set('gunmetal', [0.25, 0.26, 0.28], lit);
    box(0.33, 0.98, 0, 0.67, 1.02, 1, 0.01);
    g.set('cloth', [1.4, 0.3, 0.2], lit);
    for (const a of [0.3, 0.65]) box(a, 0.62, 0.42, a + 0.05, 0.86, 0.6, 0.01);
    return;
  }
  if (kind === 'hvac') {
    // 屋頂的冷氣室外機：2 × 2 格是一台
    const [U, Dn] = [row(map, x, y, 0, -1), row(map, x, y, 0, 1)];
    g.set('gunmetal', [0.85, 0.86, 0.84], lit);
    box(L ? 0 : 0.04, 0.12, U ? 0 : 0.04, R ? 1 : 0.96, 1.3, Dn ? 1 : 0.96, 0.01);
    g.set('gunmetal', [0.3, 0.3, 0.3], lit);
    for (let i = 0; i < 8; i++) {
      const z = 0.28 + i * 0.12;
      if (!U) box(L ? 0 : 0.12, z, 0.02, R ? 1 : 0.88, z + 0.05, 0.05, 0);
      if (!Dn) box(L ? 0 : 0.12, z, 0.95, R ? 1 : 0.88, z + 0.05, 0.98, 0);
    }
    if (!L && !U) {
      g.set('gunmetal', [0.2, 0.2, 0.2], lit);
      g.loft([[1.3, 0.8], [1.35, 0.8], [1.35, 0.7]].map(([z, r]) => flatRing(x + 1, z, y + 1, r, r, 2, 24)));
      g.set('gunmetal', [0.7, 0.7, 0.68], lit);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        g.quad([x + 1 + c * 0.1 - s * 0.05, 1.355, y + 1 + s * 0.1 + c * 0.05], [x + 1 + c * 0.66 - s * 0.16, 1.355, y + 1 + s * 0.66 + c * 0.16], [x + 1 + c * 0.66 + s * 0.12, 1.36, y + 1 + s * 0.66 - c * 0.12], [x + 1 + c * 0.1 + s * 0.05, 1.36, y + 1 + s * 0.1 - c * 0.05]);
      }
    }
    return;
  }
  return true; // 餐桌：用 fmine.js 的 table
}

// 貨櫃：波浪鐵皮、四個角的鐵塊、門
export function container(g, c) {
  const paint = [[1.35, 0.4, 0.28], [0.34, 0.6, 1.05], [0.4, 0.92, 0.6], [1.35, 0.95, 0.34], [0.95, 0.95, 0.95]][Math.floor(hash2(c.x, c.y, 47) * 4.99)];
  const [e, top] = BOX;
  const [x0, x1, y0, y1] = [c.x + e, c.x + c.W - e, c.y + e, c.y + c.H - e];
  g.set('roof', paint, 0.92);
  g.box(x0 + 0.05, 0.12, y0 + 0.05, x1 - 0.05, top - 0.04, y1 - 0.05, 0);
  const n = Math.round((x1 - x0) / 0.36);
  for (let i = 0; i < n; i++) {
    const a = x0 + 0.1 + ((x1 - x0 - 0.2) * i) / n;
    for (const b of [y0, y1 - 0.05]) g.box(a, 0.2, b, a + 0.17, top - 0.14, b + 0.05, 0);
  }
  g.set('gunmetal', paint.map((v) => v * 0.6), 0.9);
  for (const a of [x0, x1 - 0.12]) for (const b of [y0, y1 - 0.12]) g.box(a, 0, b, a + 0.12, top, b + 0.12, 0.01);
  for (const [z0, z1] of [[0.04, 0.2], [top - 0.14, top]]) for (const b of [y0, y1 - 0.08]) g.box(x0, z0, b, x1, z1, b + 0.08, 0.008);
  for (const [z0, z1] of [[0.04, 0.2], [top - 0.14, top]]) for (const a of [x0, x1 - 0.08]) g.box(a, z0, y0, a + 0.08, z1, y1, 0.008);
  // 門：兩片，直的鎖桿
  g.set('gunmetal', [0.8, 0.8, 0.78], 0.9);
  const m = (y0 + y1) / 2;
  g.box(x1 - 0.05, 0.2, m - 0.012, x1 - 0.03, top - 0.14, m + 0.012, 0);
  for (const b of [m - 0.6, m - 0.22, m + 0.2, m + 0.58]) g.box(x1 - 0.05, 0.2, b, x1, top - 0.16, b + 0.035, 0);
}

// 下水道的鐵柵欄（排水口）：從地上到天花板
export function grate(g, x, y, { L, R, U, D }, lit) {
  g.set('rust', [0.8, 0.72, 0.66], lit);
  const ns = U || D;
  for (let i = 0; i < 6; i++) {
    const a = 0.08 + i * 0.167;
    if (ns) g.box(x + 0.47, 0, y + a - 0.02, x + 0.53, WALL_H, y + a + 0.02, 0);
    else g.box(x + a - 0.02, 0, y + 0.47, x + a + 0.02, WALL_H, y + 0.53, 0);
  }
  for (const z of [0.1, 1.3, 2.5]) g.box(x + (ns ? 0.45 : 0), z, y + (ns ? 0 : 0.45), x + (ns ? 0.55 : 1), z + 0.07, y + (ns ? 1 : 0.55), 0);
}

// ---------- 地上、天花板 ----------

// 地磚：一格深一格淺
export const floorTint = (style, x, y) => (TILED.has(style) ? ((x + y) % 2 ? [1.12, 1.12, 1.08] : [0.74, 0.76, 0.76]) : style === 27 ? [0.62, 0.68, 0.56] : style === 25 ? [0.74, 0.78, 0.68] : null);
export const topTint = (style) => ({ 26: ['concrete', [0.7, 0.72, 0.74]], 27: ['stone', [0.55, 0.6, 0.5]], 20: ['plaster', [0.95, 0.95, 0.93]] }[style] ?? ['plaster', [0.86, 0.87, 0.82]]);

// 天花板上的東西：不亮的日光燈、下水道的水管
export function ceiling(g, w, x, y, style, lit) {
  const { map } = w;
  if (style === 27) return;
  const free = !isStructure(map.getBlock(x, y));
  if (!free || x % 4 !== 1 || y % 3 !== 1 || isStructure(map.getBlock(x + 1, y))) return;
  const hang = hash2(x, y, 95) < 0.18;
  g.set('gunmetal', [0.9, 0.9, 0.88], lit);
  if (hang) {
    // 掉一頭下來
    g.quad([x + 0.1, WALL_H - 0.05, y + 0.36], [x + 1.3, WALL_H - 0.62, y + 0.36], [x + 1.3, WALL_H - 0.62, y + 0.64], [x + 0.1, WALL_H - 0.05, y + 0.64]);
    g.box(x + 1.28, WALL_H - 0.62, y + 0.5, x + 1.29, WALL_H, y + 0.51, 0);
    return;
  }
  g.box(x + 0.1, WALL_H - 0.07, y + 0.34, x + 1.5, WALL_H, y + 0.66, 0, 'y+');
  g.set('plaster', [1.2, 1.22, 1.2], lit);
  for (const b of [0.41, 0.54]) g.box(x + 0.14, WALL_H - 0.1, y + b, x + 1.46, WALL_H - 0.07, y + b + 0.05, 0, 'y+');
}

// 下水道牆上的水管。D：牆面對著哪一邊
export function pipes(g, x, y, D, lit) {
  if (hash2(D[0] ? x : y, D[0] ? y >> 4 : x >> 4, 97) < 0.35) return;
  const F0 = facing(D, x, y);
  for (const [z, r, c] of [[3.3, 0.17, [0.6, 0.6, 0.56]], [2.28, 0.09, [0.7, 0.62, 0.52]], [2.03, 0.055, [0.5, 0.66, 0.56]]]) {
    g.set('rust', c, lit);
    const rings = [0, 1].map((a) => [...Array(8)].map((_, i) => {
      const t = (i / 8) * Math.PI * 2;
      return [F0.X(a, r + 0.03 + Math.cos(t) * r), z + Math.sin(t) * r, F0.Y(a, r + 0.03 + Math.cos(t) * r)];
    }));
    g.loft(rings, { cap: false });
    if ((D[0] ? y : x) % 4 === 0) F0.box(g, 0.42, z - r - 0.03, 0, 0.5, z + r + 0.03, r * 2 + 0.05);
  }
}
// 水溝邊的水泥邊條
export function curbs(g, map, x, y, lit) {
  for (const D of SIDES) {
    const [X, Y] = [x + D[0], y + D[1]];
    if (map.getFloor(X, Y) !== F.WATER || isStructure(map.getBlock(X, Y))) continue;
    g.set('concrete', [0.8, 0.84, 0.7], lit);
    facing(D, x, y).box(g, 0, 0, -0.14, 1, 0.07, 0, 0.012);
  }
}

// 捷運的鐵軌：兩條、枕木。軌道 3 格寬是一線
export function tracks(g, map, x, y, lit) {
  const on = (a, b) => map.getFloor(a, b) === F.GRAVEL && !isStructure(map.getBlock(a, b));
  const run = (dx, dy) => {
    let n = 0;
    for (const s of [1, -1]) for (let i = 1; i < 9 && on(x + dx * i * s, y + dy * i * s); i++) n++;
    return n;
  };
  const ew = run(1, 0) > run(0, 1);
  let k = 0;
  while (on(x - (ew ? 0 : k + 1), y - (ew ? k + 1 : 0)) && k < 9) k++;
  const bar = (a0, a1, b0, b1, z0, z1) => (ew ? g.box(x + a0, z0, y + b0, x + a1, z1, y + b1, 0) : g.box(x + b0, z0, y + a0, x + b1, z1, y + a1, 0));
  g.set('concrete', [0.75, 0.75, 0.72], lit);
  const m = k % 3;
  for (const o of [0.1, 0.6]) bar(o, o + 0.22, m === 0 ? 0.3 : 0, m === 2 ? 0.7 : 1, 0, 0.07);
  if (m === 1) return;
  const b = m === 0 ? 0.8 : 0.2;
  g.set('rust', [0.95, 0.9, 0.85], lit);
  bar(0, 1, b - 0.05, b + 0.05, 0.07, 0.09);
  g.set('gunmetal', [1.3, 1.25, 1.2], lit);
  bar(0, 1, b - 0.03, b + 0.03, 0.09, 0.19);
}

// 馬路的線：中間的黃線、路口的斑馬線
const ROADS = [30, 80, 130, 180];
export function lanes(g, map, x, y) {
  if (map.getFloor(x, y) !== F.ASPHALT) return;
  const line = (x0, y0, x1, y1) => g.box(x0, 0.005, y0, x1, 0.009, y1, 0, 'x-x+z-z+y-');
  const near = (v) => ROADS.find((c) => v >= c - 6 && v < c + 6);
  for (const ns of [true, false]) {
    const [a, t] = ns ? [x, y] : [y, x];
    const road = ROADS.find((c) => a >= c - 3 && a < c + 3);
    if (road === undefined || (!ns && x > 200 && y > 203)) continue;
    const c = near(t);
    const cross = c !== undefined && (t < c - 3 || t >= c + 3);
    if (c !== undefined && !cross) continue; // 路口中間
    const put = (a0, t0, a1, t1) => (ns ? line(a0, t0, a1, t1) : line(t0, a0, t1, a1));
    if (cross) {
      if (t !== c - 5 && t !== c - 6 && t !== c + 4 && t !== c + 5) continue;
      if (hash2(x, y, 98) < 0.15) continue;
      g.set('plaster', [0.72, 0.72, 0.7], 0.95);
      put(a + 0.24, t, a + 0.76, t + 1);
    } else if (a === road && t % 5 < 3) {
      g.set('plaster', [0.86, 0.62, 0.16], 0.95);
      put(road - 0.06, t, road + 0.06, t + 1);
    }
  }
}

// ---------- 圍牆外面：走不到的城市 ----------

const RIVER = 203;
// 一塊 16 × 16 蓋一兩棟樓，只有外形和一排一排的窗
export function skyline(g, cx, cy, size) {
  const [X, Y] = [cx * size, cy * size];
  if (X + size > 0 && X < MAIN_W && Y + size > 0 && Y < MAIN_W) return; // 地圖裡面
  if (Y + size > RIVER && Y < RIVER + 48) return; // 河
  const street = (v, list) => list.some((c) => v < c + 5 && v + size > c - 5);
  if ((X >= MAIN_W || X + size <= 0 ? street(Y, [130]) : false) || (Y < 0 && street(X, [130])) || (Y > RIVER && street(X, [80]))) return; // 路往外延伸
  const r = (n) => hash2(cx + 64, cy + 64, n);
  const two = r(101) < 0.45;
  for (let i = 0; i < (two ? 2 : 1); i++) {
    const [x0, x1] = two ? (i ? [X + 8.6, X + 15] : [X + 1, X + 7.6]) : [X + 1.5, X + 14.5];
    const [y0, y1] = [Y + 1 + r(103 + i) * 2, Y + 15 - r(105 + i) * 2];
    const n = 3 + Math.floor(r(107 + i) ** 2 * 9);
    const H = n * 3.4 + 1;
    const c = [[0.9, 0.86, 0.8], [0.7, 0.74, 0.8], [0.95, 0.74, 0.62], [0.78, 0.82, 0.74]][Math.floor(r(109 + i) * 3.99)];
    g.set('concrete', c, 0.9);
    g.box(x0, 0, y0, x1, H, y1, 0);
    g.set('gunmetal', [0.16, 0.19, 0.23], 0.9);
    for (let f = 0; f < n; f++) {
      const z = f * 3.4 + 1.2;
      g.box(x0 + 0.6, z, y0 - 0.04, x1 - 0.6, z + 1.5, y1 + 0.04, 0, 'x-x+y-y+');
      g.box(x0 - 0.04, z, y0 + 0.6, x1 + 0.04, z + 1.5, y1 - 0.6, 0, 'z-z+y-y+');
    }
    g.set('concrete', c.map((v) => v * 0.86), 0.9);
    for (let a = x0 + 1.9; a < x1 - 1; a += 1.9) for (const b of [y0 - 0.1, y1]) g.box(a, 0, b, a + 0.34, H, b + 0.1, 0, 'y-');
    for (let b = y0 + 1.9; b < y1 - 1; b += 1.9) for (const a of [x0 - 0.1, x1]) g.box(a, 0, b, a + 0.1, H, b + 0.34, 0, 'y-');
    // 水塔
    if (r(111 + i) < 0.6) {
      g.set('gunmetal', [0.7, 0.72, 0.74], 0.95);
      const q = [(x0 + x1) / 2 + r(113 + i) * 2, (y0 + y1) / 2];
      g.loft([[H, 0.9], [H + 1.7, 0.9], [H + 2, 0.5]].map(([z, k]) => flatRing(q[0], z, q[1], k, k, 2, 12)));
    }
  }
}

// ---------- 船、直升機 ----------
// 座標：前面是 +z、離水面（地面）的高度是 y

export function boatGeo(g) {
  // 小貨船：船身、甲板、駕駛艙、船頭的燈
  const hull = [[-4.6, 0.9, 1.15], [-4.4, 1.35, 1.2], [-1, 1.6, 1.15], [2, 1.45, 1.2], [3.8, 0.85, 1.4], [4.7, 0.12, 1.65]];
  g.set('green', [0.5, 0.75, 1.1]);
  g.loft(hull.map(([z, w, h]) => [[-w, h, z], [-w * 0.86, 0.3, z], [-w * 0.4, -0.35, z], [w * 0.4, -0.35, z], [w * 0.86, 0.3, z], [w, h, z], [w * 0.92, h, z], [w * 0.9, 0.75, z], [-w * 0.9, 0.75, z], [-w * 0.92, h, z]]));
  g.set('gunmetal', [1.7, 1.7, 1.62]);
  g.box(-1.05, 0.75, -3.4, 1.05, 2.7, -1.2, 0.04);
  g.box(-1.25, 2.7, -3.6, 1.25, 2.82, -0.9, 0.02);
  g.set('gunmetal', [0.1, 0.12, 0.14]);
  g.box(-0.9, 1.75, -1.21, 0.9, 2.45, -1.18, 0);
  for (const s of [-1, 1]) g.box(s * 1.05 - 0.015, 1.75, -3, s * 1.05 + 0.015, 2.45, -1.5, 0);
  g.set('leather', [0.25, 0.25, 0.26]);
  for (const s of [-1, 1]) for (const z of [-3, -0.6, 1.8]) g.loft([[-0.12, 0.3], [-0.09, 0.36], [0.09, 0.36], [0.12, 0.3]].map(([d, r]) => flatRing(0, 0, 0, r, r, 2, 14).map(([a, , b]) => [s * 1.66 + d, 0.75 + a, z + b])));
  g.set('plank', [0.9, 0.78, 0.6]);
  g.box(-0.5, 0.75, 0.2, 0.5, 1.4, 1.2, 0.02);
  g.set('gunmetal', [0.6, 0.6, 0.6]);
  g.box(-0.03, 2.82, -2.4, 0.03, 4.1, -2.34, 0);
  g.set('glow', [1, 0.92, 0.7]);
  g.box(-0.1, 4.0, -2.47, 0.1, 4.16, -2.27, 0.02);
  g.box(-0.14, 2.84, -1.1, 0.14, 3.02, -0.96, 0.02);
}

// 直升機：機身、尾桁、起落架。旋翼另外一個零件（會轉）
export function heliGeo(g) {
  const paint = [0.72, 0.82, 0.62];
  g.set('green', paint);
  const body = [[-1.9, 0.35, 1.9, 0.4], [-1.3, 0.85, 1.65, 0.85], [0, 1.08, 1.5, 1.05], [1.3, 1, 1.42, 0.98], [2.2, 0.72, 1.25, 0.72], [2.75, 0.2, 1.1, 0.25]];
  g.loft(body.map(([z, w, c, h]) => flatRing(0, 0, 0, w, h, 2.6, 18).map(([a, , b]) => [a, c + b, z])));
  g.loft([[-6.2, 0.13, 2.35], [-1.7, 0.36, 2]].map(([z, r, c]) => flatRing(0, 0, 0, r, r, 2, 12).map(([a, , b]) => [a, c + b, z])));
  g.extrude([[-6.7, 3.6], [-6.2, 3.6], [-5.6, 2.45], [-6.2, 2.2]], -0.05, 0.05, 0.01);
  g.box(-0.9, 2.3, -5.9, 0.9, 2.36, -5.5, 0.01);
  g.box(-0.4, 2.45, -0.9, 0.4, 2.8, 0.7, 0.06);
  g.set('gunmetal', [0.1, 0.12, 0.15]);
  g.loft([[1.32, 1.02, 1.5, 0.94], [2.1, 0.78, 1.36, 0.74], [2.6, 0.36, 1.24, 0.4]].map(([z, w, c, h]) => flatRing(0, 0, 0, w, h, 2.6, 18).slice(0, 10).map(([a, , b]) => [a, c + Math.abs(b) + 0.02, z])), { closed: false, cap: false });
  for (const s of [-1, 1]) g.box(s * 1.07 - 0.02, 1.1, -0.7, s * 1.07 + 0.02, 2.15, 0.75, 0.01);
  g.set('gunmetal', [0.5, 0.5, 0.5]);
  for (const s of [-1, 1]) {
    g.box(s * 1.15 - 0.05, 0.02, -1.5, s * 1.15 + 0.05, 0.12, 1.9, 0.02);
    for (const z of [-0.8, 1.1]) g.box(s * 0.95 - 0.04 + s * 0.1, 0.1, z, s * 0.95 + 0.04 + s * 0.1, 0.7, z + 0.08, 0.01);
  }
  g.box(-0.07, 2.8, -0.17, 0.07, 3.15, -0.03, 0.01);
  g.set('glow', [1.1, 1.05, 0.85]);
  g.box(-0.16, 0.5, 2.35, 0.16, 0.72, 2.5, 0.03);
  g.set('glow', [1, 0.08, 0.05]);
  g.box(-0.05, 3.6, -6.5, 0.05, 3.7, -6.4, 0.01);
}
export function rotorGeo(g) {
  g.set('gunmetal', [0.24, 0.24, 0.25]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    g.quad([c * 0.2 - s * 0.14, 0, s * 0.2 + c * 0.14], [c * 5.2 - s * 0.14, 0.12, s * 5.2 + c * 0.14], [c * 5.2 + s * 0.14, 0.1, s * 5.2 - c * 0.14], [c * 0.2 + s * 0.14, -0.02, s * 0.2 - c * 0.14]);
  }
  g.box(-0.2, -0.06, -0.2, 0.2, 0.08, 0.2, 0.03);
}
// 垂下來的繩梯
export function ropeGeo(g) {
  g.set('cloth', [0.9, 0.8, 0.6]);
  for (const s of [-0.18, 0.18]) g.box(s - 0.015, -4, -0.015, s + 0.015, 0.4, 0.015, 0);
  g.set('plank', [1, 0.86, 0.66]);
  for (let i = 0; i < 12; i++) g.box(-0.2, -3.8 + i * 0.33, -0.02, 0.2, -3.76 + i * 0.33, 0.02, 0);
}

// 現在看得到的船、直升機：{ x, y, zone, list }。時間還沒到的最後幾秒開過來，走的時候慢慢離開
export function visitors(w, time) {
  const out = [];
  if (!w.zoneGrid || !w.raid) return out;
  const defs = extractDefs(w);
  for (const [i, e] of defs.entries()) {
    if (e.type === 'train') {
      const t = raidElapsed(w);
      const off = e.windows.map(([a, b]) => (t < a ? a - t : t > b ? t - b : 0) * (t < a ? -1 : 1)).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      if (Math.abs(off) > VISIT.boat) continue;
      const x = e.x + Math.sign(off) * off * off * 0.09;
      const y = e.y + 4.4;
      out.push({ x, y, zone: 0, list: [['city.boat', joint(facingOf(x, -0.12 + Math.sin(time * 0.9) * 0.05, y, 0), 0, 0, 0, Math.sin(time * 0.7) * 0.02), 1, '']] });
    } else if (e.type === 'timed') {
      const s = extractStatus(w, i);
      const left = s.state === 'open' ? 0 : s.at === undefined ? 99 : s.at - w.time;
      if (left > VISIT.heli) continue;
      const k = (left / VISIT.heli) ** 1.6;
      const [x, y, z] = [e.x + k * 70 + Math.sin(time * 0.6) * 0.15, e.y - k * 30 + Math.cos(time * 0.5) * 0.12, 4.6 + k * 26 + Math.sin(time * 1.1) * 0.1];
      const M = joint(facingOf(x, z, y, Math.PI * (1 - 0.13 * k)), 0, 0, 0, k * 0.2);
      const list = [['city.heli', M, 1, ''], ['city.rotor', joint(M, 0, 3.2, -0.1, 0, time * 24), 1, '']];
      if (left === 0) list.push(['city.rope', joint(M, 1.3, 0.1, 0.1, Math.sin(time * 1.3) * 0.05), 1, '']);
      out.push({ x, y, zone: zoneOf(w, e.x, e.y), list, z, heli: true });
    }
  }
  return out;
}
