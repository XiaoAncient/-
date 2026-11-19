import { GameMap } from './map.js';
import { F, B } from './tiles.js';
import { fbm } from './rng.js';
import { TRAIN_MAP_W, TRAIN_MAP_H, TOP, CARS, AISLE, TRAIN_WINDOWS, TRAIN_PROPS, TRAIN_SPAWNS, STATION, FIELD, ZOMBIE_SOURCES, LEVER, TRADE, BOILER } from '../data/train.js';
import { stationOf, newRun } from './trainrun.js';
import { generateLootStation } from './mapgen_loot.js';
import { generateStationMap } from './mapgen_stations.js';

// 火車模式的地圖（0.76）：停在林場站的火車（配置在 data/train.js，畫面在 render/trainart.js）。
// 這裡只決定每一格是什麼（走不走得過去、擋不擋視線、擋不擋子彈）；看起來的樣子全部是 trainart.js 畫的。
//   車廂的牆：B.WALL（擋一切）　窗戶、平車的缺口：B.BOARDS_6（殭屍模式的窗戶）　平車的沙包、鋼板、欄杆、車廂之間的連結器：B.FENCE（擋路，看得穿、子彈打得過去）
//   煤水車：煤堆 B.WALL（0.96 中間兩格是走道）　車頭：駕駛室走得進去（0.96，兩邊的鐵門是窗戶），前面的鍋爐 B.WALL　車站的屋頂：B.ROOF　水塔、枯樹：B.ROCK　擺設：B.BED（擋路）

const OUT = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

// 一扇窗的兩格（北、南的牆往右，西、東的牆往下）
export function trainWindowCells(w) {
  return w.side === 'n' || w.side === 's' ? [{ x: w.x, y: w.y }, { x: w.x + 1, y: w.y }] : [{ x: w.x, y: w.y }, { x: w.x, y: w.y + 1 }];
}

const rectOf = (map) => (x0, y0, x1, y1, fn) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (map.inBounds(x, y)) fn(x, y);
};

// run：這一趟旅程（0.79：搜刮站多了田裡的小屋、箱子、生活車廂的門）
export function generateTrainStation(seed, run = null) {
  if (run && stationOf(run).type === 'loot') return generateLootStation(seed); // 0.86 搜刮站：比較大的地圖（mapgen_loot.js）
  if (stationOf(run ?? newRun(seed)).type === 'fight') return generateStationMap(seed); // 0.92 車站（mapgen_stations.js）
  const W = TRAIN_MAP_W;
  const H = TRAIN_MAP_H;
  const map = new GameMap(W, H);
  const rect = rectOf(map);
  stationBase(map, seed);

  // 3) 田：籬笆（有缺口）、枯樹
  for (let x = 0; x < W; x++) if (!FIELD.fenceGaps.includes(x)) map.setBlock(x, FIELD.fenceY, B.FENCE);
  for (const t of FIELD.trees) map.setBlock(t.x, t.y, B.ROCK);

  buildTrain(map);
  if (run && stationOf(run).type === 'trade') rect(TRADE.cart.x, TRADE.cart.y, TRADE.cart.x + TRADE.cart.w - 1, TRADE.cart.y + TRADE.cart.h - 1, (x, y) => map.setBlock(x, y, B.BED)); // 0.81 商人的攤車
  const s = TRAIN_SPAWNS[0];
  const R = STATION.roof;
  return {
    map,
    spawn: { x: s.x + 0.5, y: s.y + 0.5 },
    npcSpawns: [],
    buildings: [],
    landmarks: [{ name: STATION.name, x: (R.x0 + R.x1) / 2, y: R.y1 + 2 }],
    // 殭屍模式用的窗戶（每一格一個）：外面的方向、哪一邊來的殭屍
    zwindows: trainWindows(),
    zsources: ZOMBIE_SOURCES,
  };
}

// 車站（每一站都一樣，0.86 搜刮站的大地圖也是）：地面、鐵軌（整排）、月台、屋頂、水塔、路燈、長椅、木箱
export function stationBase(map, seed) {
  const W = map.w;
  const H = map.h;
  const rect = rectOf(map);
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
}

export function trainWindows() {
  return TRAIN_WINDOWS.flatMap((w, wi) => trainWindowCells(w).map((c) => ({ x: c.x, y: c.y, out: OUT[w.side], side: w.side === 'n' ? 'north' : 'south', wi, ...(w.steel ? { steel: true } : {}) }))); // 0.96 steel：駕駛室的鐵門；0.97 wi：第幾扇（機廠升級照扇算）
}

// 0.78 開車的時候（一站和下一站中間）：一樣的火車（玩家站的地方不變），外面是空曠的野地（沒有擋路的東西：地面是畫面上往後捲的，
// 地上的東西不會跟著動，所以不放）。殭屍從上下、後面的邊上衝過來（traindrive.js 照位置挑）
export function generateTrainDrive(seed) {
  const W = TRAIN_MAP_W;
  const H = TRAIN_MAP_H;
  const map = new GameMap(W, H);
  const rect = rectOf(map);
  rect(0, 0, W - 1, H - 1, (x, y) => map.setFloor(x, y, fbm(x / 8, y / 8, seed + 91) > 0.6 ? F.DIRT : F.GRASS));
  rect(0, TOP - 1, W - 1, TOP + 6, (x, y) => map.setFloor(x, y, Math.abs(y + 0.5 - (TOP + 3)) < 1.5 ? F.RAIL : F.GRAVEL));
  buildTrain(map);
  const s = TRAIN_SPAWNS[0];
  return {
    map,
    spawn: { x: s.x + 0.5, y: s.y + 0.5 },
    npcSpawns: [],
    buildings: [],
    landmarks: [],
    zwindows: trainWindows(),
    zsources: {
      north: Array.from({ length: 31 }, (_, i) => ({ x: 1 + i * 2, y: 1 })),
      south: Array.from({ length: 31 }, (_, i) => ({ x: 1 + i * 2, y: H - 2 })),
    },
  };
}

// 火車（車站、開車的時候都一樣，座標也一樣：換世界的時候玩家站在原地）
export function buildTrain(map) {
  const rect = rectOf(map);
  const L = CARS.living;
  // 生活車廂：四面的牆，右邊的牆中間是門（走道）；裡面是木地板
  rect(L.x0, TOP, L.x1, TOP + 5, (x, y) => {
    const edge = x === L.x0 || x === L.x1 || y === TOP || y === TOP + 5;
    map.setFloor(x, y, F.WOOD);
    if (edge && !(x === L.x1 && AISLE.includes(y))) map.setBlock(x, y, B.WALL);
  });
  // 車廂之間：中間兩格是走道（鐵板），上下是連結器（擋路）；0.96 平車 → 煤水車 → 車頭也走得過去
  for (const g of [CARS.gapA, CARS.gapB, CARS.gapC]) {
    rect(g.x, TOP, g.x, TOP + 5, (x, y) => {
      if (AISLE.includes(y)) map.setFloor(x, y, F.CONCRETE);
      else map.setBlock(x, y, B.FENCE);
    });
  }
  // 平車：上面沙包、下面鋼板、兩頭欄杆（兩頭中間是走道）
  const Fl = CARS.flat;
  rect(Fl.x0, TOP, Fl.x1, TOP + 5, (x, y) => {
    map.setFloor(x, y, F.WOOD);
    const edge = x === Fl.x0 || x === Fl.x1 || y === TOP || y === TOP + 5;
    if (edge && !((x === Fl.x0 || x === Fl.x1) && AISLE.includes(y))) map.setBlock(x, y, B.FENCE);
  });
  // 煤水車：煤堆（0.96 中間兩格是鐵板走道，走到駕駛室）
  const Tn = CARS.tender;
  rect(Tn.x0, TOP, Tn.x1, TOP + 5, (x, y) => {
    if (AISLE.includes(y)) map.setFloor(x, y, F.CONCRETE);
    else map.setBlock(x, y, B.WALL);
  });
  // 車頭：駕駛室（鍋爐後面那兩格，0.96 走得進去；上下兩邊的鐵門是窗戶），前面的鍋爐、汽缸進不去
  const Lo = CARS.loco;
  rect(Lo.x0, TOP, Lo.x1, TOP + 5, (x, y) => {
    if (x < BOILER.x && y > TOP && y < TOP + 5) map.setFloor(x, y, F.CONCRETE);
    else map.setBlock(x, y, B.WALL);
  });

  // 5) 窗戶、平車的缺口：木板釘滿
  for (const w of TRAIN_WINDOWS) for (const c of trainWindowCells(w)) map.setBlock(c.x, c.y, B.BOARDS_6);
  // 6) 擺設；平車前面的拉桿（0.78）
  for (const p of TRAIN_PROPS) rect(p.x, p.y, p.x + p.w - 1, p.y + p.h - 1, (x, y) => map.setBlock(x, y, B.BED));
  map.setBlock(LEVER.x, LEVER.y, B.BED);
}
