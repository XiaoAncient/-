import { GameMap } from './map.js';
import { F, B } from './tiles.js';
import { fbm } from './rng.js';
import { TRAIN_MAP_W, TRAIN_MAP_H, TOP, CARS, AISLE, TRAIN_WINDOWS, TRAIN_PROPS, TRAIN_SPAWNS, STATION, FIELD, ZOMBIE_SOURCES } from '../data/train.js';

// 火車模式的地圖（0.76）：停在林場站的火車（配置在 data/train.js，畫面在 render/trainart.js）。
// 這裡只決定每一格是什麼（走不走得過去、擋不擋視線、擋不擋子彈）；看起來的樣子全部是 trainart.js 畫的。
//   車廂的牆：B.WALL（擋一切）　窗戶、平車的缺口：B.BOARDS_6（殭屍模式的窗戶）　平車的沙包、鋼板、欄杆、車廂之間的連結器：B.FENCE（擋路，看得穿、子彈打得過去）
//   煤水車、車頭：B.WALL（這一版進不去）　車站的屋頂：B.ROOF　水塔、枯樹：B.ROCK　擺設：B.BED（擋路）

const OUT = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

// 一扇窗的兩格（北、南的牆往右，西、東的牆往下）
export function trainWindowCells(w) {
  return w.side === 'n' || w.side === 's' ? [{ x: w.x, y: w.y }, { x: w.x + 1, y: w.y }] : [{ x: w.x, y: w.y }, { x: w.x, y: w.y + 1 }];
}

export function generateTrainStation(seed) {
  const W = TRAIN_MAP_W;
  const H = TRAIN_MAP_H;
  const map = new GameMap(W, H);
  const rect = (x0, y0, x1, y1, fn) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (map.inBounds(x, y)) fn(x, y);
  };

  // 1) 地面：草地、泥土；鐵軌的碎石；月台的水泥
  rect(0, 0, W - 1, H - 1, (x, y) => map.setFloor(x, y, fbm(x / 8, y / 8, seed + 91) > 0.6 ? F.DIRT : F.GRASS));
  rect(0, TOP - 1, W - 1, TOP + 6, (x, y) => map.setFloor(x, y, Math.abs(y + 0.5 - (TOP + 3)) < 1.5 ? F.RAIL : F.GRAVEL));
  const P = STATION.platform;
  rect(P.x0, P.y0, P.x1, P.y1, (x, y) => map.setFloor(x, y, F.CONCRETE));

  // 2) 車站：屋頂（擋住）、水塔、路燈、長椅、木箱、站牌
  const R = STATION.roof;
  rect(R.x0, R.y0, R.x1, R.y1, (x, y) => map.setBlock(x, y, B.ROOF));
  const T = STATION.tower;
  rect(T.x - T.r, T.y - T.r, T.x + T.r, T.y + T.r, (x, y) => {
    if (Math.hypot(x - T.x, y - T.y) <= T.r + 0.3) map.setBlock(x, y, B.ROCK);
  });
  for (const l of STATION.lamps) map.setBlock(l.x, l.y, B.BED);
  for (const b of STATION.benches) rect(b.x, b.y, b.x + b.w - 1, b.y, (x, y) => map.setBlock(x, y, B.BED));
  for (const c of STATION.crates) map.setBlock(c.x, c.y, B.BED);

  // 3) 田：籬笆（有缺口）、枯樹
  for (let x = 0; x < W; x++) if (!FIELD.fenceGaps.includes(x)) map.setBlock(x, FIELD.fenceY, B.FENCE);
  for (const t of FIELD.trees) map.setBlock(t.x, t.y, B.ROCK);

  // 4) 火車
  const L = CARS.living;
  // 生活車廂：四面的牆，右邊的牆中間是門（走道）；裡面是木地板
  rect(L.x0, TOP, L.x1, TOP + 5, (x, y) => {
    const edge = x === L.x0 || x === L.x1 || y === TOP || y === TOP + 5;
    map.setFloor(x, y, F.WOOD);
    if (edge && !(x === L.x1 && AISLE.includes(y))) map.setBlock(x, y, B.WALL);
  });
  // 車廂之間：中間兩格是走道（鐵板），上下是連結器（擋路）
  for (const g of [CARS.gapA, CARS.gapB, CARS.gapC]) {
    rect(g.x, TOP, g.x, TOP + 5, (x, y) => {
      if (g === CARS.gapA && AISLE.includes(y)) map.setFloor(x, y, F.CONCRETE);
      else map.setBlock(x, y, B.FENCE);
    });
  }
  // 平車：上面沙包、下面鋼板、兩頭欄杆（左邊中間是走道）
  const Fl = CARS.flat;
  rect(Fl.x0, TOP, Fl.x1, TOP + 5, (x, y) => {
    map.setFloor(x, y, F.WOOD);
    const edge = x === Fl.x0 || x === Fl.x1 || y === TOP || y === TOP + 5;
    if (edge && !(x === Fl.x0 && AISLE.includes(y))) map.setBlock(x, y, B.FENCE);
  });
  // 煤水車、車頭：整塊（這一版進不去）
  for (const c of [CARS.tender, CARS.loco]) rect(c.x0, TOP, c.x1, TOP + 5, (x, y) => map.setBlock(x, y, B.WALL));

  // 5) 窗戶、平車的缺口：木板釘滿
  for (const w of TRAIN_WINDOWS) for (const c of trainWindowCells(w)) map.setBlock(c.x, c.y, B.BOARDS_6);
  // 6) 擺設
  for (const p of TRAIN_PROPS) rect(p.x, p.y, p.x + p.w - 1, p.y + p.h - 1, (x, y) => map.setBlock(x, y, B.BED));

  const s = TRAIN_SPAWNS[0];
  return {
    map,
    spawn: { x: s.x + 0.5, y: s.y + 0.5 },
    npcSpawns: [],
    buildings: [],
    landmarks: [{ name: STATION.name, x: (R.x0 + R.x1) / 2, y: R.y1 + 2 }],
    // 殭屍模式用的窗戶（每一格一個）：外面的方向、哪一邊來的殭屍
    zwindows: TRAIN_WINDOWS.flatMap((w) => trainWindowCells(w).map((c) => ({ x: c.x, y: c.y, out: OUT[w.side], side: w.side === 'n' ? 'north' : 'south' }))),
    zsources: ZOMBIE_SOURCES,
  };
}
