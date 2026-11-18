// 火車模式的搜刮站地圖（0.86）：比一般的站大（LOOT_MAP，往東、往南加大），火車、月台、車站的位置跟每一站一樣
// （換世界的時候大家站在原地）。四種照這一站的種子抽一種（LOOT_SITES），房子、箱子的位置也照種子擲（房主、加入的人一樣）：
//   村子：很多小房子（木頭、磚）　工廠：一間大廠房（隔成三間）＋辦公室＋倉庫　煤場：一堆一堆的煤堆＋小屋　倉庫區：一排一排的貨櫃＋警衛室
// 回傳的 gen.loot：{ site, buildings（畫面用：牆、門、材質）, boxes（[x, y, 種類]）, heaps（煤堆 2×2 的左上角）, yards（地面：水泥、柏油、煤渣） }
import { GameMap } from './map.js';
import { B } from './tiles.js';
import { Rng } from './rng.js';
import { TOP, STATION, TRAIN_SPAWNS, LOOT_MAP, LOOT_SITES, LOOT_PLATFORM, LOOT_DOOR } from '../data/train.js';
import { stationBase, buildTrain, trainWindows } from './mapgen_train.js';

const KIND = { crate: B.CRATE, cabinet: B.CABINET, medbox: B.MEDBOX, gunbox: B.GUNBOX, toolbox: B.TOOLBOX, coalpile: B.COALPILE };

// 這一站是哪一種搜刮站
export function lootSiteOf(seed) {
  return LOOT_SITES[new Rng((seed + 5501) >>> 0).int(0, LOOT_SITES.length - 1)];
}

function weighted(rng, table) {
  let x = rng.float() * table.reduce((s, r) => s + r[1], 0);
  for (const r of table) if ((x -= r[1]) < 0) return r[0];
  return table[table.length - 1][0];
}

export function generateLootStation(seed) {
  const W = LOOT_MAP.w;
  const H = LOOT_MAP.h;
  const map = new GameMap(W, H);
  stationBase(map, seed);
  buildTrain(map);
  map.setBlock(LOOT_DOOR.x, LOOT_DOOR.y, B.DOOR);
  const rng = new Rng((seed + 5503) >>> 0);
  const site = lootSiteOf(seed);
  const L = { site: site.id, buildings: [], boxes: [], heaps: [], yards: [], doors: [] };
  // 已經用掉的地方：車站、月台、火車、鐵軌（整排）、水塔
  const used = new Uint8Array(W * H);
  const take = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) used[y * W + x] = 1;
  };
  take(0, 0, 57, TOP + 8);
  take(0, TOP - 3, W - 1, TOP + 8);
  take(STATION.tower.x - 4, 0, STATION.tower.x + 4, STATION.tower.y + 4);
  const free = (x0, y0, x1, y1, m) => {
    if (x0 - m < 2 || y0 - m < 2 || x1 + m > W - 3 || y1 + m > H - 3) return false;
    for (let y = y0 - m; y <= y1 + m; y++) for (let x = x0 - m; x <= x1 + m; x++) if (used[y * W + x]) return false;
    return true;
  };
  // 找一塊 w × h 的空地（離別的東西 m 格以上）；zone：'south' 鐵軌南邊、'ne' 東北邊、不給就都可以
  // 散開一點：找 8 個放得下的位置，挑離已經放的東西最遠的那一個
  const spots = [];
  const place = (w, h, m = 2, zone = null) => {
    let best = null;
    let bd = -1;
    let found = 0;
    for (let k = 0; k < 400 && found < 8; k++) {
      const x0 = rng.int(2, W - 3 - w);
      const y0 = zone === 'ne' ? rng.int(2, TOP - 4 - h) : zone === 'south' ? rng.int(TOP + 9, H - 3 - h) : rng.int(2, H - 3 - h);
      const x1 = x0 + w - 1;
      const y1 = y0 + h - 1;
      if (!free(x0, y0, x1, y1, m)) continue;
      found++;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const d = spots.length ? Math.min(...spots.map(([sx, sy]) => Math.hypot(sx - cx, sy - cy))) : 0;
      if (d > bd) {
        bd = d;
        best = { x0, y0, x1, y1 };
      }
    }
    if (!best) return null;
    take(best.x0, best.y0, best.x1, best.y1);
    spots.push([(best.x0 + best.x1) / 2, (best.y0 + best.y1) / 2]);
    return best;
  };
  const ctx = { map, L, rng, place, take, W, H };
  for (const [x, y, k] of LOOT_PLATFORM) addBox(ctx, x, y, k);
  SITES[site.id](ctx);
  const s = TRAIN_SPAWNS[0];
  const R = STATION.roof;
  return {
    map,
    spawn: { x: s.x + 0.5, y: s.y + 0.5 },
    npcSpawns: [],
    buildings: [],
    landmarks: [{ name: STATION.name, x: (R.x0 + R.x1) / 2, y: R.y1 + 2 }],
    zwindows: trainWindows(),
    zsources: edgeSources(map),
    loot: L,
  };
}

function addBox({ map, L }, x, y, kind) {
  map.setBlock(x, y, KIND[kind]);
  L.boxes.push([x, y, kind]);
}

// 一間房子：四面的牆（材質 mat，畫面用），door 那一邊的牆中間開兩格的門
function building(ctx, r, mat, door, extra = {}) {
  const { map, L } = ctx;
  const doors = [];
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.x0; x <= r.x1; x++) {
      const edge = x === r.x0 || x === r.x1 || y === r.y0 || y === r.y1;
      map.setBlock(x, y, edge ? B.WALL : B.NONE);
    }
  }
  const cx = Math.floor((r.x0 + r.x1) / 2);
  const cy = Math.floor((r.y0 + r.y1) / 2);
  const cells = door === 'n' ? [[cx, r.y0], [cx + 1, r.y0]] : door === 's' ? [[cx, r.y1], [cx + 1, r.y1]] : door === 'w' ? [[r.x0, cy], [r.x0, cy + 1]] : [[r.x1, cy], [r.x1, cy + 1]];
  for (const [x, y] of cells) {
    map.setBlock(x, y, B.NONE);
    doors.push([x, y]);
    L.doors.push([x, y]);
  }
  const b = { ...r, mat, doors, ...extra };
  L.buildings.push(b);
  return b;
}

// 牆裡面一間隔間的牆（直的），中間開兩格的門
function partition(ctx, b, x) {
  const { map, L, rng } = ctx;
  const gy = rng.int(b.y0 + 1, b.y1 - 2);
  for (let y = b.y0 + 1; y < b.y1; y++) {
    if (y === gy || y === gy + 1) {
      L.doors.push([x, y]);
      continue;
    }
    map.setBlock(x, y, B.WALL);
  }
  (b.parts ??= []).push({ x, gy });
}

// 沿著牆放 n 個箱子（不擋門：離每一扇門 2 格以上）
function boxesIn(ctx, b, n, table) {
  const { map, L, rng } = ctx;
  const spots = [];
  for (let y = b.y0 + 1; y < b.y1; y++) {
    for (let x = b.x0 + 1; x < b.x1; x++) {
      if (map.getBlock(x, y) !== B.NONE) continue;
      const wall = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => map.getBlock(x + dx, y + dy) === B.WALL);
      if (!wall) continue;
      if (L.doors.some(([dx, dy]) => Math.abs(dx - x) + Math.abs(dy - y) <= 2)) continue;
      spots.push([x, y]);
    }
  }
  for (let i = spots.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  let placed = 0;
  for (const [x, y] of spots) {
    if (placed >= n) break;
    // 兩個箱子不要挨在一起把走道塞住（斜的可以）
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => L.boxes.some(([bx, by]) => bx === x + dx && by === y + dy))) continue;
    addBox(ctx, x, y, weighted(rng, table));
    placed++;
  }
}

const sides = ['n', 's', 'e', 'w'];
const SITES = {
  // 村子：9～12 間小房子（木頭、磚），每間 2～4 個箱子；外面幾個木箱
  village(ctx) {
    const { rng, place } = ctx;
    const n = rng.int(9, 12);
    for (let i = 0; i < n; i++) {
      const r = place(rng.int(6, 10), rng.int(5, 8), 2, i < 2 ? 'ne' : 'south');
      if (!r) continue;
      const b = building(ctx, r, rng.float() < 0.5 ? 'wood' : 'brick', rng.float() < 0.5 ? 'n' : sides[rng.int(0, 3)]);
      boxesIn(ctx, b, rng.int(2, 4), [['crate', 45], ['cabinet', 40], ['medbox', 15]]);
    }
    for (let i = 0; i < 5; i++) {
      const r = place(1, 1, 2, 'south');
      if (r) addBox(ctx, r.x0, r.y0, 'crate');
    }
  },
  // 工廠：一間大廠房（隔成三間，北邊兩扇門）、辦公室、東北邊的倉庫；廠房旁邊是水泥地
  factory(ctx) {
    const { rng, place, L } = ctx;
    const r = place(rng.int(38, 46), rng.int(20, 24), 3, 'south');
    if (r) {
      L.yards.push({ x0: r.x0 - 3, y0: r.y0 - 3, x1: r.x1 + 3, y1: r.y1 + 3, mat: 'concrete' });
      const b = building(ctx, r, 'concrete', 'n', { hall: true });
      // 再開一扇門（東邊或西邊）
      const side = rng.float() < 0.5 ? r.x0 : r.x1;
      const gy = Math.floor((r.y0 + r.y1) / 2);
      for (const y of [gy, gy + 1]) {
        ctx.map.setBlock(side, y, B.NONE);
        b.doors.push([side, y]);
        L.doors.push([side, y]);
      }
      const w = r.x1 - r.x0;
      partition(ctx, b, r.x0 + Math.floor(w / 3));
      partition(ctx, b, r.x0 + Math.floor((w * 2) / 3));
      boxesIn(ctx, b, rng.int(18, 24), [['toolbox', 45], ['crate', 35], ['cabinet', 15], ['medbox', 5]]);
    }
    const o = place(rng.int(8, 10), rng.int(6, 7), 2, 'south');
    if (o) boxesIn(ctx, building(ctx, o, 'brick', 'n'), 4, [['cabinet', 40], ['medbox', 30], ['toolbox', 30]]);
    const s = place(rng.int(10, 14), rng.int(6, 8), 2, 'ne');
    if (s) boxesIn(ctx, building(ctx, s, 'steel', 's'), rng.int(4, 6), [['crate', 50], ['toolbox', 50]]);
    for (let i = 0; i < 4; i++) {
      const c = place(1, 1, 2, 'south');
      if (c) addBox(ctx, c.x0, c.y0, i % 2 ? 'toolbox' : 'crate');
    }
  },
  // 煤場：10～14 堆煤（2×2，一堆裡面好幾袋）、3～4 間小屋、地磅房；煤堆旁邊是黑黑的煤渣地
  coal(ctx) {
    const { rng, place, map, L } = ctx;
    const n = rng.int(10, 14);
    for (let i = 0; i < n; i++) {
      const r = place(2, 2, 2, i < 3 ? 'ne' : 'south');
      if (!r) continue;
      for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) map.setBlock(x, y, B.BED);
      addBox(ctx, r.x0, r.y0, 'coalpile');
      L.heaps.push([r.x0, r.y0]);
      L.yards.push({ x0: r.x0 - 2, y0: r.y0 - 2, x1: r.x1 + 2, y1: r.y1 + 2, mat: 'coal' });
    }
    const m = rng.int(3, 4);
    for (let i = 0; i < m; i++) {
      const r = place(rng.int(6, 8), rng.int(5, 6), 2, 'south');
      if (r) boxesIn(ctx, building(ctx, r, 'wood', sides[rng.int(0, 3)]), rng.int(2, 3), [['crate', 50], ['toolbox', 35], ['cabinet', 15]]);
    }
    const w = place(7, 6, 2, 'south');
    if (w) boxesIn(ctx, building(ctx, w, 'brick', 'n'), 3, [['cabinet', 40], ['medbox', 30], ['crate', 30]]);
  },
  // 倉庫區：一排一排的貨櫃（7×4，一頭開門，每個 1～2 個箱子）、警衛室；地上是柏油
  depot(ctx) {
    const { rng, place, L } = ctx;
    L.yards.push({ x0: 2, y0: TOP + 9, x1: ctx.W - 3, y1: ctx.H - 3, mat: 'asphalt' });
    const n = rng.int(15, 19);
    for (let i = 0; i < n; i++) {
      const r = place(7, 4, 2, i < 3 ? 'ne' : 'south');
      if (!r) continue;
      const b = building(ctx, r, 'container', rng.float() < 0.5 ? 'e' : 'w', { color: rng.int(0, 3) });
      boxesIn(ctx, b, rng.int(1, 2), [['crate', 45], ['gunbox', 35], ['cabinet', 20]]);
    }
    const o = place(8, 6, 2, 'south');
    if (o) boxesIn(ctx, building(ctx, o, 'brick', 'n'), 3, [['medbox', 35], ['cabinet', 35], ['gunbox', 30]]);
  },
};

// 殭屍從地圖邊上出來的地方（每 3 格一個；鐵軌北邊的、南邊的分開）
function edgeSources(map) {
  const north = [];
  const south = [];
  const add = (x, y) => {
    if (map.isSolid(x, y)) return;
    (y < TOP ? north : south).push({ x, y });
  };
  for (let x = 1; x < map.w - 1; x += 3) {
    add(x, 1);
    add(x, map.h - 2);
  }
  for (let y = 4; y < map.h - 1; y += 3) {
    if (y >= TOP - 1 && y <= TOP + 6) continue; // 鐵軌上不出
    add(1, y);
    add(map.w - 2, y);
  }
  return { north, south };
}
