// 火車模式的搜刮站地圖（0.86、0.87 照真實的樣子重做）：比一般的站大（LOOT_MAP，往東、往南加大），火車、月台、車站的位置跟每一站一樣
// （換世界的時候大家站在原地）。四種照這一站的種子抽一種（LOOT_SITES），配置照種子擲（房主、加入的人一樣）：
//   村子：泥土路從車站往南、一條東西向的路；房子沿著路、門朝路（前面是客廳廚房：流理台、爐子、餐桌、櫃子、角落的木箱；
//         後面是臥室：床、衣櫃、醫療櫃）、後院的菜園；穀倉（乾草、推車、木箱、工具箱）、雜貨店（貨架、櫃子、木箱）、路口的井
//   工廠：圍牆鐵網、大門對著車站；廠房（輸送帶、機器、工作台旁邊的工具箱、倉儲區的棧板貨架和木箱）、辦公大樓（辦公室的桌子和檔案櫃、
//         醫務室的病床和醫療櫃）、裝卸區（貨車、棧板）、院子（廢鐵堆、油桶、堆高機）
//   煤場：側線鐵軌和運煤車、大煤堆（邊緣有煤袋）、裝煤塔、地磅房、機具棚（機器、工具箱）、更衣室（置物櫃、醫療櫃），煤渣地
//   倉庫區：圍牆鐵網、大門和警衛亭；一區一區的貨櫃（大部分關著，少數打開的裡面有東西）、門式吊車、大倉庫（貨架、堆高機）、
//         保全室（軍火櫃、醫療櫃）、停著的貨車
// 回傳的 gen.loot：{ site, buildings（畫面：地板、牆的材質；牆照地圖上的格子畫）, boxes（[x, y, 種類]）, props（擺設：[種類, x, y, w, h, 方向]）,
//   roads（路）, fences（圍牆鐵網、木籬笆）, yards（地面）, rails（側線鐵軌）, piles（大煤堆）, gardens（菜園）, crane（門式吊車） }
import { GameMap } from './map.js';
import { B, F } from './tiles.js';
import { Rng } from './rng.js';
import { TOP, STATION, TRAIN_SPAWNS, LOOT_MAP, LOOT_SITES, LOOT_PLATFORM, LOOT_DOOR, LAY0, WRECK, WRECK_SITE, trainDoors } from '../data/train.js';
import { stationBase, buildTrain, trainWindows } from './mapgen_train.js';

export const KIND = { crate: B.CRATE, cabinet: B.CABINET, medbox: B.MEDBOX, gunbox: B.GUNBOX, toolbox: B.TOOLBOX, coalpile: B.COALPILE, cargo: B.CRATE }; // 1.29.0 cargo：殘骸的貨物箱
// 煤堆用 B.WALL（擋視線、擋子彈；B.ROCK 會被畫成石頭）。實心的擺設（擋視線、擋子彈）：貨車、貨櫃、運煤車、裝煤塔、廢鐵堆、警衛亭；家具看得穿
const SOLID_PROPS = new Set(['wreckcar', 'pole', 'truck', 'ship', 'hopper', 'tower', 'scrap', 'booth', 'logs', 'locowreck', 'bogie', 'car', 'bus', 'boat', 'ferry', 'freighter', 'hull']); // 1.31.0 船 // 1.30.0 停著的車、公車 // 1.29.0 翻倒的車頭、轉向架 // logs：0.92 貯木站的原木堆

// 這一站是哪一種搜刮站
// 1.30.0 seg：第幾段（每一段有自己的搜刮站；第一段的跟以前一樣）
export function lootSiteOf(seed, seg = 1) {
  const list = LOOT_SITES.filter((s) => (s.seg ?? [1, 2, 3]).includes(seg));
  return list[new Rng((seed + 5501) >>> 0).int(0, list.length - 1)];
}

function weighted(rng, table) {
  let x = rng.float() * table.reduce((s, r) => s + r[1], 0);
  for (const r of table) if ((x -= r[1]) < 0) return r[0];
  return table[table.length - 1][0];
}

export function generateLootStation(seed, lay = LAY0, wreck = false, seg = 1) {
  const site = wreck ? WRECK_SITE : lootSiteOf(seed, seg); // 1.29.0 殘骸：出軌的列車；1.30.0 每一段自己的
  const v = wreck ? 0 : lootVariantOf(seed, site.id); // 1.41.0 第幾種擺法
  return siteMap(seed, LOOT_MAP.w, LOOT_MAP.h, site.id, (ctx) => {
    for (const [x, y, k] of LOOT_PLATFORM) addBox(ctx, x, y, k);
    (v ? SITES_B : SITES)[site.id](ctx);
  }, { lay, dress: wreck ? 1 : seg, extra: { variant: v } }); // 1.40.0 照第幾段佈置（殘骸在野外：不佈置）
}
// 1.41.0 搜刮站也有好幾種擺法（市區、海港的：SITES_B），照種子挑（另外的亂數）
export function lootVariantOf(seed, siteId) {
  if (!Object.hasOwn(SITES_B, siteId)) return 0;
  return new Rng((seed + 5627) >>> 0).float() < 0.5 ? 1 : 0;
}

// 0.92 搜刮站、車站共用：W × H 的地圖，車站、月台、火車的位置跟每一站一樣；fill(ctx) 擺房子、箱子
//   door：生活車廂下面的門一開始就有（搜刮站）；車站要等守住了才打開（mapgen_stations.js）　extra：放進 gen.loot 的其他東西
export function siteMap(seed, W, H, siteId, fill, { door = true, extra = {}, lay = LAY0, dress = 1 } = {}) {
  W = Math.max(W, lay.w); // 0.98 加掛了車廂：小站不夠寬就往右加寬（房子的位置不變）
  const map = new GameMap(W, H);
  stationBase(map, seed);
  buildTrain(map, lay);
  if (door) for (const d of trainDoors(lay)) map.setBlock(d.x, d.y, B.DOOR); // 1.31.5 每一節車廂上下各一扇
  const rng = new Rng((seed + 5503) >>> 0);
  const L = { site: siteId, dress, ...extra, buildings: [], boxes: [], props: [], roads: [], fences: [], yards: [], rails: [], piles: [], gardens: [], crane: null, doors: [], traps: [], sea: [], decor: [] }; // 1.40.0 decor：只畫不擋路的細節 // 1.29.0 traps：殘骸躲著殭屍的車廂；1.31.0 sea：海
  // 已經用掉的地方：車站、月台、火車、鐵軌（整排）、水塔
  const used = new Uint8Array(W * H);
  const take = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) used[y * W + x] = 1;
  };
  take(0, 0, 57, TOP + 7);
  take(0, TOP - 2, W - 1, TOP + 7);
  take(STATION.tower.x - 4, 0, STATION.tower.x + 4, STATION.tower.y + 4);
  const free = (x0, y0, x1, y1) => {
    if (x0 < 1 || y0 < 1 || x1 > W - 2 || y1 > H - 2) return false;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (used[y * W + x]) return false;
    return true;
  };
  const ctx = { map, L, rng, take, free, W, H };
  fill(ctx);
  // 1.40.0 後兩段的佈置（另外的亂數：原本的擺設不會變）
  if (dress === 2) dressCity({ ...ctx, rng: new Rng((seed + 5611) >>> 0) });
  if (dress === 3) dressHarbor({ ...ctx, rng: new Rng((seed + 5613) >>> 0) });
  const s = TRAIN_SPAWNS[0];
  const R = STATION.roof;
  return {
    map,
    spawn: { x: s.x + 0.5, y: s.y + 0.5 },
    npcSpawns: [],
    buildings: [],
    landmarks: [{ name: STATION.name, x: (R.x0 + R.x1) / 2, y: R.y1 + 2 }],
    zwindows: trainWindows(lay),
    zsources: edgeSources(map),
    loot: L,
    lay,
  };
}

// ---------- 小工具 ----------

// 1.30.0 整片地面（市區：柏油、水泥）
// 1.31.0 海：y0 以南全部是深水（過不去，看得穿、子彈打得過去），岸邊那一排是碼頭（水泥）
export function sea(ctx, y0) {
  const { map, W, H, L } = ctx;
  for (let y = y0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      map.setBlock(x, y, B.DEEP);
      map.setFloor(x, y, F.WATER);
    }
  }
  ctx.take(0, y0, W - 1, H - 1);
  L.sea.push({ x0: 0, y0, x1: W - 1, y1: H - 1 });
}
// 1.31.0 船停在海上（實心；不檢查空地：海本來就佔掉了）
export function boat(ctx, kind, x, y, w, h, dir = 0) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) ctx.map.setBlock(x + i, y + j, B.WALL);
  ctx.L.props.push([kind, x, y, w, h, dir]);
}
// 1.31.0 碼頭（木棧道）：從岸邊伸進海裡，走得上去
export function pier(ctx, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      ctx.map.setBlock(x, y, B.NONE);
      ctx.map.setFloor(x, y, F.PLANK);
    }
  }
  ctx.L.roads.push({ x0, y0, x1, y1, mat: 'pier' });
}

export function L_YARD(ctx, mat) {
  ctx.L.yards.push({ x0: 2, y0: TOP + 8, x1: ctx.W - 3, y1: ctx.H - 3, mat });
  // 地板也是水泥（小地圖、腳步聲跟著；不然還是田）
  for (let y = TOP + 8; y <= ctx.H - 3; y++) for (let x = 2; x <= ctx.W - 3; x++) ctx.map.setFloor(x, y, F.CONCRETE);
}

// 1.30.0 市區的一間店面（車站、搜刮站共用）：w × h，門開在 side（'n' 北、's' 南）的中間；kind 照店的種類擺東西
//   conv 便利商店、pharm 藥局、bike 機車行、eat 小吃店、hardware 五金行、cloth 服飾店、home 住家
const SHOP_ITEMS = {
  conv: [{ kind: 'shelf', w: 3, h: 1, center: true }, { kind: 'shelf', w: 3, h: 1 }, { kind: 'counter', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'crate' }, { box: 'crate', chance: 0.5 }],
  pharm: [{ kind: 'shelf', w: 3, h: 1 }, { kind: 'counter', w: 2, h: 1 }, { box: 'medbox' }, { box: 'medbox', chance: 0.5 }, { box: 'cabinet' }],
  bike: [{ kind: 'workbench', w: 3, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { kind: 'drum', w: 1, h: 1 }, { box: 'toolbox' }, { box: 'toolbox', chance: 0.5 }, { box: 'crate' }],
  eat: [{ kind: 'table', w: 2, h: 1, center: true }, { kind: 'table', w: 2, h: 1, center: true }, { kind: 'counter', w: 3, h: 1 }, { kind: 'stove', w: 1, h: 1 }, { box: 'cabinet' }, { box: 'crate', chance: 0.6 }],
  hardware: [{ kind: 'shelf', w: 3, h: 1 }, { kind: 'shelf', w: 3, h: 1, center: true }, { kind: 'counter', w: 2, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }],
  cloth: [{ kind: 'wardrobe', w: 2, h: 1 }, { kind: 'wardrobe', w: 2, h: 1 }, { kind: 'counter', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'cabinet', chance: 0.5 }],
  home: [{ kind: 'bed', w: 2, h: 1 }, { kind: 'wardrobe', w: 2, h: 1 }, { kind: 'table', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'medbox', chance: 0.3 }, { box: 'crate', chance: 0.5 }],
};
export function shop(ctx, x0, y0, w, h, side, kind) {
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  if (!ctx.free(x0, y0, x1, y1)) return null;
  const dx = x0 + Math.floor(w / 2);
  const dy = side === 'n' ? y0 : y1;
  building(ctx, x0, y0, x1, y1, ctx.rng.float() < 0.5 ? 'concrete' : 'brick', [[dx, dy], [dx - 1, dy]]);
  const room = { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 };
  const from = [dx, side === 'n' ? y0 + 1 : y1 - 1];
  for (const it of SHOP_ITEMS[kind] ?? SHOP_ITEMS.home) {
    if (it.chance !== undefined && ctx.rng.float() >= it.chance) continue;
    furnish(ctx, room, from, it);
  }
  return room;
}

// 房間裡照順序擺東西（擺不下的跳過；跟 mapgen_stations.js 的 fill 一樣）
function fill(ctx, room, from, items) {
  for (const it of items) {
    if (it.chance !== undefined && ctx.rng.float() >= it.chance) continue;
    furnish(ctx, room, from, it);
  }
}
// 1.41.0 有後場的店面（有隔間）：前面是店（照 kind 擺），後面隔一道牆是倉庫（從店裡的內門進去：一、兩個箱子，偶爾有武器箱）
const BACK_BOX = { conv: 'crate', pharm: 'medbox', bike: 'toolbox', eat: 'cabinet', hardware: 'toolbox', cloth: 'cabinet', home: 'cabinet' };
export function shopBack(ctx, x0, y0, w, h, side, kind) {
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  if (h < 9 || !ctx.free(x0, y0, x1, y1)) return null;
  const dx = x0 + Math.floor(w / 2);
  const dy = side === 'n' ? y0 : y1;
  building(ctx, x0, y0, x1, y1, ctx.rng.float() < 0.5 ? 'concrete' : 'brick', [[dx, dy], [dx - 1, dy]]);
  const depth = Math.round((h - 2) * 0.6);
  const wy = side === 'n' ? y0 + depth : y1 - depth;
  const gx = ctx.rng.float() < 0.5 ? x0 + 2 : x1 - 2;
  innerWall(ctx, x0 + 1, wy, x1 - 1, wy, [[gx, wy]]);
  const front = side === 'n' ? { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: wy - 1 } : { x0: x0 + 1, y0: wy + 1, x1: x1 - 1, y1: y1 - 1 };
  const back = side === 'n' ? { x0: x0 + 1, y0: wy + 1, x1: x1 - 1, y1: y1 - 1 } : { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: wy - 1 };
  const from = [dx, side === 'n' ? y0 + 1 : y1 - 1];
  for (const it of SHOP_ITEMS[kind] ?? SHOP_ITEMS.home) {
    if (it.chance !== undefined && ctx.rng.float() >= it.chance) continue;
    furnish(ctx, front, from, it);
  }
  const bfrom = [gx, side === 'n' ? wy + 1 : wy - 1];
  for (const it of [{ box: BACK_BOX[kind] ?? 'crate' }, { kind: 'rack', w: 2, h: 1 }, { box: 'crate', chance: 0.4 }, { box: 'gunbox', chance: 0.12 }]) { // 箱子不要太多（店面本身已經有了）
    if (it.chance !== undefined && ctx.rng.float() >= it.chance) continue;
    furnish(ctx, back, bfrom, it);
  }
  return { front, back };
}
// 1.42.0 貨櫃迷宮（貨櫃碼頭）：cols × rows 格（每一格 3×3 的走道、2 格厚的貨櫃牆），從北邊、南邊各一個入口；死巷底下放木箱（偶爾武器箱）
//   亂數的深度優先打通；牆照一排一排、一段一段合成大的貨櫃（實心）。回傳 true：放好了
export function containerMaze(ctx, x0, y0, cols, rows) {
  const { rng, L } = ctx;
  const w = cols * 5 + 2;
  const h = rows * 5 + 2;
  if (!ctx.free(x0 - 1, y0 - 1, x0 + w, y0 + h)) return false;
  const wall = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => x % 5 < 2 || y % 5 < 2));
  const open = Array.from({ length: rows }, () => Array.from({ length: cols }, () => []));
  const seen = Array.from({ length: rows }, () => Array(cols).fill(false));
  const stack = [[rng.int(0, cols - 1), 0]];
  seen[0][stack[0][0]] = true;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [cx + dx, cy + dy, dx, dy]).filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny][nx]);
    if (!next.length) {
      stack.pop();
      continue;
    }
    const [nx, ny, dx, dy] = next[rng.int(0, next.length - 1)];
    seen[ny][nx] = true;
    open[cy][cx].push([dx, dy]);
    open[ny][nx].push([-dx, -dy]);
    if (dx) for (let y = 2; y <= 4; y++) for (const k of [0, 1]) wall[cy * 5 + y][Math.max(cx, nx) * 5 + k] = false;
    else for (let x = 2; x <= 4; x++) for (const k of [0, 1]) wall[Math.max(cy, ny) * 5 + k][cx * 5 + x] = false;
    stack.push([nx, ny]);
  }
  // 入口：北邊、南邊各一個
  for (const [cy, yy] of [[0, 0], [rows - 1, rows * 5]]) {
    const cx = rng.int(0, cols - 1);
    for (let x = 2; x <= 4; x++) for (const k of [0, 1]) wall[yy + k][cx * 5 + x] = false;
    open[cy][cx].push([0, cy ? 1 : -1]);
  }
  // 牆 → 貨櫃：橫的一排一排（2 格厚），直的一段一段（2 × 3）
  for (let ry = 0; ry < h; ry += 5) {
    let x = 0;
    while (x < w) {
      if (!wall[ry][x]) {
        x++;
        continue;
      }
      let e = x;
      while (e < w && wall[ry][e] && wall[ry + 1][e]) e++;
      if (e === x) {
        x++;
        continue;
      }
      prop(ctx, 'ship', x0 + x, y0 + ry, e - x, 2, rng.int(0, 3));
      x = e;
    }
  }
  for (let cy = 0; cy < rows; cy++) for (let rx = 0; rx < w; rx += 5) if (wall[cy * 5 + 2][rx]) prop(ctx, 'ship', x0 + rx, y0 + cy * 5 + 2, 2, 3, rng.int(0, 3));
  // 死巷：只有一個出口的那一格
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      if (open[cy][cx].length !== 1) continue;
      addBox(ctx, x0 + cx * 5 + 3, y0 + cy * 5 + 3, rng.float() < 0.18 ? 'gunbox' : rng.float() < 0.5 ? 'crate' : 'toolbox');
    }
  }
  L.mazes = [...(L.mazes ?? []), { x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 }];
  ctx.take(x0, y0, x0 + w - 1, y0 + h - 1);
  return true;
}
// 1.41.0 小巷：兩排房子中間留下來的窄路（x0～x1、y0～y1），路邊丟著垃圾、一個木箱
export function alley(ctx, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ctx.map.getBlock(x, y) !== B.NONE) return false;
  ctx.L.alleys = [...(ctx.L.alleys ?? []), { x0, y0, x1, y1 }];
  ctx.take(x0, y0, x1, y1);
  return true;
}
// ---------- 1.40.0 後兩段的佈置（第 12 批的第一步，2026-11-26 使用者：市區、海港的地圖做細） ----------
//   市區：柏油路的人孔蓋、路邊的垃圾、廢車（實心）、電線桿（實心）和電線、店面的招牌（標線在 render/trainart.js 照柏油路畫）
//   海港：岸邊、碼頭的繫船柱、地上的油漬（貨櫃編號、水面反光在 render/trainart.js）
//   L.decor：[種類, x, y, …]（格子；只畫、不擋路）　實心的照 prop() 放在空地（旁邊留一格：不會擋住門、路）
const openAt = (ctx, x, y) => ctx.map.inBounds(x, y) && ctx.map.getBlock(x, y) === B.NONE && y > TOP + 7;
// 電線桿：立在路面最外側那一排（路夠寬，佔一格不擋路）；旁邊一格內有門就不放（不擋店門）
function freePole(ctx, x, y) {
  if (!openAt(ctx, x, y) || (x >= 17 && x <= 25) || nearDoor(ctx.L, x, y, 1)) return false; // 1.42.1 審查：門是空的格子（L.doors），不是 B.DOOR
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const b = ctx.map.getBlock(x + dx, y + dy);
      if (b === B.DOOR || b === B.DOOR_OPEN || b === B.LOCKED) return false;
    }
  }
  return true;
}
function freeSolid(ctx, x, y, w, h) {
  if (!ctx.free(x - 1, y - 1, x + w, y + h)) return false;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (!openAt(ctx, xx, yy)) return false;
  for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) if (nearDoor(ctx.L, xx, yy, 0)) return false; // 1.42.1 審查：門口不擋
  return !(x + w >= 17 && x <= 25); // 通往車門的那條路（x 19～23）不擋
}
function dressCity(ctx) {
  const { L, rng, W, H } = ctx;
  const asphalt = L.roads.filter((R) => R.mat === 'asphalt');
  // 人孔蓋：柏油路上，每十幾格一個
  for (const R of asphalt) {
    const vert = R.y1 - R.y0 > R.x1 - R.x0;
    const len = vert ? R.y1 - R.y0 : R.x1 - R.x0;
    for (let k = rng.int(3, 8); k < len; k += rng.int(10, 16)) {
      const x = vert ? R.x0 + rng.int(0, R.x1 - R.x0) : R.x0 + k;
      const y = vert ? R.y0 + k : R.y0 + rng.int(0, R.y1 - R.y0);
      L.decor.push(['manhole', x + 0.5, y + 0.5]);
    }
  }
  // 垃圾：一袋一袋的、散掉的紙（貼著房子比較多）
  for (let k = 0, n = rng.int(10, 18), tries = 0; k < n && tries < 400; tries++) {
    const x = rng.int(2, W - 3);
    const y = rng.int(TOP + 8, H - 3);
    if (!openAt(ctx, x, y)) continue;
    const wall = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ctx.map.getBlock(x + dx, y + dy) === B.WALL);
    if (!wall && rng.float() < 0.6) continue;
    L.decor.push(['trash', x + rng.range(0.2, 0.8), y + rng.range(0.2, 0.8), rng.int(0, 3)]);
    k++;
  }
  // 廢車：燒過、生鏽的（實心）
  for (let k = 0, n = rng.int(1, 3), tries = 0; k < n && tries < 200; tries++) {
    const flip = rng.float() < 0.5;
    const w = flip ? 2 : 3;
    const h = flip ? 3 : 2;
    const x = rng.int(2, W - 2 - w);
    const y = rng.int(TOP + 9, H - 3 - h);
    if (!freeSolid(ctx, x, y, w, h)) continue;
    prop(ctx, 'wreckcar', x, y, w, h, rng.int(0, 3) + (flip ? 4 : 0));
    ctx.take(x, y, x + w - 1, y + h - 1);
    k++;
  }
  // 電線桿：沿著柏油路（通往車門的那條以外；路面最外側那一排，兩邊都試；路要 4 格寬以上），每 8 格一根，中間拉電線
  const roads = asphalt.filter((R) => !(R.x0 >= 17 && R.x1 <= 25) && Math.min(R.x1 - R.x0, R.y1 - R.y0) >= 3).sort((a, b) => Math.max(b.x1 - b.x0, b.y1 - b.y0) - Math.max(a.x1 - a.x0, a.y1 - a.y0));
  for (const R of roads.slice(0, 2)) {
    const vert = R.y1 - R.y0 > R.x1 - R.x0;
    for (const side of [1, -1]) {
      let last = null;
      let n = 0;
      for (let k = 2; k <= (vert ? R.y1 - R.y0 : R.x1 - R.x0); k += 8) {
        const x = vert ? (side > 0 ? R.x1 : R.x0) : R.x0 + k;
        const y = vert ? R.y0 + k : side > 0 ? R.y1 : R.y0;
        if (!freePole(ctx, x, y)) {
          last = null;
          continue;
        }
        prop(ctx, 'pole', x, y, 1, 1, 0);
        ctx.take(x, y, x, y);
        if (last) L.decor.push(['wire', last.x + 0.5, last.y + 0.3, x + 0.5, y + 0.3]);
        last = { x, y };
        n++;
      }
      if (n >= 2) break; // 一條路拉一邊就好
    }
  }
  // 1.42.0 爬得上去的矮牆：小巷的另一頭（把小巷堵起來：翻過去才拿得到後面的東西）、空地上一兩段
  L.climb = [];
  for (const A of L.alleys ?? []) if (rng.float() < 0.6) lowWall(ctx, A.x0, A.y0, A.x1, A.y0);
  for (let k = 0, n = rng.int(1, 3), tries = 0; k < n && tries < 80; tries++) {
    const len = rng.int(4, 6);
    const horiz = rng.float() < 0.6;
    const x = rng.int(3, W - 4 - len);
    const y = rng.int(TOP + 9, H - 4 - len);
    if (lowWall(ctx, x, y, horiz ? x + len - 1 : x, horiz ? y : y + len - 1, true)) k++;
  }
  // 招牌：水泥、磚造的房子（店面）的牆外面（掛在牆上、伸出來一點：牆是另外畫在上面的，所以畫在牆外那一格）
  for (const S of L.buildings) {
    if (S.mat !== 'brick' && S.mat !== 'concrete') continue;
    if (S.x1 - S.x0 < 4 || rng.float() < 0.25) continue;
    const w = Math.min(4, S.x1 - S.x0 - 2);
    const x = S.x0 + 1 + rng.int(0, S.x1 - S.x0 - 1 - w);
    const north = rng.float() < 0.5;
    const y = north ? S.y0 - 1 : S.y1 + 1;
    let ok = y > TOP + 7;
    for (let xx = x; xx < x + w && ok; xx++) if (ctx.map.getBlock(xx, y) !== B.NONE) ok = false;
    if (ok) L.decor.push(['sign', x, y, w, rng.int(0, 5), north ? 1 : -1]);
  }
}
// 1.42.0 從車門（下面那一格）走得到的格子（BFS；矮牆、廢車放了之後檢查箱子還走不走得到）
function reachSet(ctx) {
  const { map, W, H } = ctx;
  const seen = new Uint8Array(W * H);
  const q = [[LOOT_DOOR.x, LOOT_DOOR.y + 1]];
  seen[(LOOT_DOOR.y + 1) * W + LOOT_DOOR.x] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[ny * W + nx] || map.isSolid(nx, ny)) continue;
      seen[ny * W + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return seen;
}
function boxesReachable(ctx) {
  const seen = reachSet(ctx);
  return ctx.L.boxes.every(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(y + dy) * ctx.W + x + dx]));
}
// 1.42.0 矮牆（爬得上去：玩家按 E 翻過去，殭屍要繞路；sim/trainmapfx.js）：x0～x1、y0～y1 一格寬；兩邊要空著（翻得過去），放了箱子都還走得到才留著
function lowWall(ctx, x0, y0, x1, y1, open = false) {
  const { map, L } = ctx;
  const horiz = y0 === y1;
  // 1.42.1 審查：空地上的（open）不放在房子、別的東西裡面；都不放在門口
  if (open && (!ctx.free(x0 - 1, y0 - 1, x1 + 1, y1 + 1) || L.buildings.some((S) => x1 >= S.x0 && x0 <= S.x1 && y1 >= S.y0 && y0 <= S.y1))) return false;
  for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) if (nearDoor(L, x, y, 0)) return false;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!openAt(ctx, x, y) || (x >= 17 && x <= 25)) return false;
      const [ax, ay, bx, by] = horiz ? [x, y - 1, x, y + 1] : [x - 1, y, x + 1, y];
      if (!openAt(ctx, ax, ay) || !openAt(ctx, bx, by)) return false;
    }
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) map.setBlock(x, y, B.FENCE);
  // 1.42.1 審查：牆的兩邊都要從車門走得到（不然翻過去是一個殭屍、乘客進不去的死角）
  const seen = reachSet(ctx);
  const mx = Math.floor((x0 + x1) / 2);
  const my = Math.floor((y0 + y1) / 2);
  const sides = horiz ? [[mx, my - 1], [mx, my + 1]] : [[mx - 1, my], [mx + 1, my]];
  if (!sides.every(([sx, sy]) => seen[sy * ctx.W + sx]) || !boxesReachable(ctx)) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) map.setBlock(x, y, B.NONE);
    return false;
  }
  L.climb.push({ x0, y0, x1, y1 });
  L.fences.push({ x0, y0, x1, y1, mat: 'low' });
  ctx.take(x0, y0, x1, y1);
  return true;
}
function dressHarbor(ctx) {
  const { L, rng, W, H } = ctx;
  // 繫船柱：岸邊（海的上面那一排）每 5、6 格一根；碼頭的木棧道兩邊
  for (const S of L.sea) {
    for (let x = S.x0 + rng.int(1, 4); x <= S.x1; x += rng.int(5, 7)) if (openAt(ctx, x, S.y0 - 1)) L.decor.push(['bollard', x + 0.5, S.y0 - 0.35]);
  }
  for (const R of L.roads.filter((q) => q.mat === 'pier')) {
    for (let y = R.y0 + 1; y <= R.y1; y += 3) for (const x of [R.x0, R.x1]) L.decor.push(['bollard', x + (x === R.x0 ? 0.2 : 0.8), y + 0.5]);
  }
  // 油漬：地上一灘一灘的（貨櫃區、倉庫外面）
  for (let k = 0, n = rng.int(6, 12), tries = 0; k < n && tries < 300; tries++) {
    const x = rng.int(2, W - 3);
    const y = rng.int(TOP + 8, H - 3);
    if (!openAt(ctx, x, y) || ctx.map.getFloor(x, y) === F.WATER) continue;
    L.decor.push(['oil', x + rng.range(0.2, 0.8), y + rng.range(0.2, 0.8), rng.range(0.6, 1.4)]);
    k++;
  }
}

// 1.30.0 路邊停的車：沿著 y0 那一排（路的上面一格）往東，隔幾格停一台（顏色照種子）；n 台
export function parkCars(ctx, x0, y0, x1, n) {
  let x = x0 + ctx.rng.int(2, 8);
  for (let k = 0; k < n && x < x1 - 4; x += ctx.rng.int(6, 12)) {
    if (x + 3 >= 17 && x <= 25) continue; // 通往車門的那條路（x 19～23）不擋
    let ok = true;
    for (let y = y0; y <= y0 + 3 && ok; y++) for (let xx = x - 1; xx <= x + 3 && ok; xx++) if (ctx.map.getBlock(xx, y) !== B.NONE) ok = false; // 停在路邊（路是空地；旁邊不能是牆、門口）
    if (!ok) continue;
    prop(ctx, 'car', x, y0 + 1, 3, 2, ctx.rng.int(0, 4));
    k++;
  }
}

// 1.29.0 殘骸的一節車廂：生鏽的鐵皮（rust），只有兩頭的門（橫的牆上，關著：B.DOOR），裡面靠牆放箱子；有的門後面躲著殭屍（L.traps）
function wreckCar(ctx, x0, y0, x1, y1, horiz) {
  const { map, L, rng } = ctx;
  // 門：橫的車廂開在上面或下面那一道長牆的中間，直的開在上面或下面那一頭
  const dx = horiz ? Math.floor((x0 + x1) / 2) + rng.int(-2, 2) : Math.floor((x0 + x1) / 2);
  const dy = rng.float() < 0.5 ? y0 : y1;
  building(ctx, x0, y0, x1, y1, 'rust', [[dx, dy]]);
  map.setBlock(dx, dy, B.DOOR);
  const outY = dy === y0 ? y0 - 1 : y1 + 1;
  ctx.take(dx - 1, Math.min(outY, dy === y0 ? outY - 1 : outY), dx + 1, Math.max(outY, dy === y0 ? outY : outY + 1)); // 1.31.1 門口外面留空（掉出來的東西不會擋門）
  // 箱子：沿著裡面的牆（照其他房子的擺法：不擋門、放了之後每一個箱子都走得到；1.31.1 之前自己擺，角落的箱子會被兩旁的圍住）
  const room = { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 };
  const from = [dx, dy === y0 ? y0 + 1 : y1 - 1];
  const kinds = ['cargo', 'cargo', 'cargo', 'toolbox', 'gunbox', 'medbox'];
  const nBox = rng.int(2, 3);
  for (let k = 0; k < nBox; k++) furnish(ctx, room, from, { box: kinds[rng.int(0, kinds.length - 1)] });
  if (rng.float() < WRECK.trap) L.traps.push({ x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1, n: rng.int(WRECK.trapN[0], WRECK.trapN[1]) });
}

export function addBox({ map, L }, x, y, kind) {
  map.setBlock(x, y, KIND[kind]);
  L.boxes.push([x, y, kind]);
}

// 擺設：佔 w × h 格（家具看得穿、擋路；貨車、貨櫃這些實心）；dir：方向或顏色
export function prop(ctx, kind, x, y, w, h, dir = 0) {
  const b = SOLID_PROPS.has(kind) ? B.WALL : B.BED;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) ctx.map.setBlock(x + i, y + j, b);
  ctx.take(x, y, x + w - 1, y + h - 1);
  ctx.L.props.push([kind, x, y, w, h, dir]);
}

export function road(ctx, x0, y0, x1, y1, mat) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ctx.map.inBounds(x, y)) ctx.map.setFloor(x, y, mat === 'dirt' ? F.DIRT : F.CONCRETE);
  ctx.L.roads.push({ x0, y0, x1, y1, mat });
}

// 一圈圍牆（gates：開口的格子）
export function fence(ctx, x0, y0, x1, y1, gates, mat) {
  const gate = new Set(gates.map(([x, y]) => `${x},${y}`));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (x !== x0 && x !== x1 && y !== y0 && y !== y1) continue;
      if (gate.has(`${x},${y}`) || ctx.map.getBlock(x, y) !== B.NONE) continue;
      ctx.map.setBlock(x, y, B.FENCE);
    }
  }
  ctx.L.fences.push({ x0, y0, x1, y1, mat });
}

// 一棟房子：外牆（材質 mat），doors 是牆上開口的格子
export function building(ctx, x0, y0, x1, y1, mat, doors) {
  const { map, L } = ctx;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const edge = x === x0 || x === x1 || y === y0 || y === y1;
      map.setBlock(x, y, edge ? B.WALL : B.NONE);
    }
  }
  for (const [x, y] of doors) {
    map.setBlock(x, y, B.NONE);
    L.doors.push([x, y]);
  }
  ctx.take(x0, y0, x1, y1);
  const b = { x0, y0, x1, y1, mat };
  L.buildings.push(b);
  return b;
}

// 房子裡面的隔牆：從 (x0, y0) 到 (x1, y1) 直的或橫的一道牆，gaps 是門的格子
export function innerWall(ctx, x0, y0, x1, y1, gaps) {
  const gap = new Set(gaps.map(([x, y]) => `${x},${y}`));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (gap.has(`${x},${y}`)) {
        ctx.L.doors.push([x, y]);
        continue;
      }
      ctx.map.setBlock(x, y, B.WALL);
    }
  }
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const nearDoor = (L, x, y, r) => L.doors.some(([dx, dy]) => Math.max(Math.abs(dx - x), Math.abs(dy - y)) <= r);

// 房間裡（room：裡面的範圍，含邊）走不走得通：從 from 走得到每一個空格、每一個箱子旁邊
function roomOk(ctx, room, from) {
  const { map, W } = ctx;
  const inRoom = (x, y) => x >= room.x0 && x <= room.x1 && y >= room.y0 && y <= room.y1;
  const seen = new Set();
  const q = [from];
  seen.add(from[1] * W + from[0]);
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inRoom(nx, ny) || seen.has(ny * W + nx) || map.getBlock(nx, ny) !== B.NONE) continue;
      seen.add(ny * W + nx);
      q.push([nx, ny]);
    }
  }
  for (let y = room.y0; y <= room.y1; y++) {
    for (let x = room.x0; x <= room.x1; x++) {
      const b = map.getBlock(x, y);
      if (b === B.NONE && !seen.has(y * W + x)) return false;
      const isBox = ctx.L.boxes.some(([bx, by]) => bx === x && by === y);
      if (isBox && !N4.some(([dx, dy]) => seen.has((y + dy) * W + x + dx))) return false;
    }
  }
  return true;
}

// 靠牆（center：放中間）放一個東西（家具 w × h，或 box 一格的箱子）：不擋門、放了之後房間還走得通
//   from：房間裡一定走得到的格子（門口）
export function furnish(ctx, room, from, item) {
  const { map, rng, L } = ctx;
  const sizes = item.box ? [[1, 1]] : item.w === item.h ? [[item.w, item.h]] : [[item.w, item.h], [item.h, item.w]];
  const cand = [];
  for (const [w, h] of sizes) {
    for (let y = room.y0; y <= room.y1 - h + 1; y++) {
      for (let x = room.x0; x <= room.x1 - w + 1; x++) {
        const wall = x === room.x0 || x + w - 1 === room.x1 || y === room.y0 || y + h - 1 === room.y1;
        if (item.center ? wall : !wall) continue;
        let ok = true;
        for (let j = 0; j < h && ok; j++) for (let i = 0; i < w && ok; i++) if (map.getBlock(x + i, y + j) !== B.NONE || nearDoor(L, x + i, y + j, 1)) ok = false;
        if (ok) cand.push([x, y, w, h]);
      }
    }
  }
  for (let i = cand.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [cand[i], cand[j]] = [cand[j], cand[i]];
  }
  for (const [x, y, w, h] of cand.slice(0, 30)) {
    if (item.box) {
      addBox(ctx, x, y, item.box);
      if (roomOk(ctx, room, from)) return true;
      map.setBlock(x, y, B.NONE);
      L.boxes.pop();
    } else {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) map.setBlock(x + i, y + j, B.BED);
      if (roomOk(ctx, room, from)) {
        L.props.push([item.kind, x, y, w, h, w >= h ? 0 : 1]);
        return true;
      }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) map.setBlock(x + i, y + j, B.NONE);
    }
  }
  return false;
}

// 在 (x, y) 附近找一塊 w × h 的空地（從近到遠）
export function spot(ctx, x, y, w, h, m = 1) {
  for (let r = 0; r < 30; r++) {
    for (let k = 0; k < 16; k++) {
      const nx = x + ctx.rng.int(-r, r);
      const ny = y + ctx.rng.int(-r, r);
      if (ctx.free(nx - m, ny - m, nx + w - 1 + m, ny + h - 1 + m)) return [nx, ny];
    }
  }
  return null;
}

// ---------- 村子 ----------

// 一間民房：front 是門朝哪一邊（朝路）；前面客廳廚房、後面臥室；有時候後院有菜園
function house(ctx, x0, y0, w, h, front) {
  const { rng } = ctx;
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  const horiz = front === 'n' || front === 's';
  const cx = Math.floor((x0 + x1) / 2);
  const cy = Math.floor((y0 + y1) / 2);
  const door = front === 'n' ? [[cx, y0], [cx + 1, y0]] : front === 's' ? [[cx, y1], [cx + 1, y1]] : front === 'w' ? [[x0, cy], [x0, cy + 1]] : [[x1, cy], [x1, cy + 1]];
  building(ctx, x0, y0, x1, y1, rng.float() < 0.5 ? 'wood' : 'brick', door);
  // 隔牆：跟門那一面平行，前面大約六成是客廳，隔牆的門開在一邊
  let front1;
  let back;
  let gap;
  if (horiz) {
    const wy = front === 'n' ? y0 + Math.round(h * 0.58) : y1 - Math.round(h * 0.58);
    gap = [[rng.float() < 0.5 ? x0 + 2 : x1 - 2, wy]];
    innerWall(ctx, x0 + 1, wy, x1 - 1, wy, gap);
    front1 = front === 'n' ? { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: wy - 1 } : { x0: x0 + 1, y0: wy + 1, x1: x1 - 1, y1: y1 - 1 };
    back = front === 'n' ? { x0: x0 + 1, y0: wy + 1, x1: x1 - 1, y1: y1 - 1 } : { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: wy - 1 };
  } else {
    const wx = front === 'w' ? x0 + Math.round(w * 0.58) : x1 - Math.round(w * 0.58);
    gap = [[wx, rng.float() < 0.5 ? y0 + 2 : y1 - 2]];
    innerWall(ctx, wx, y0 + 1, wx, y1 - 1, gap);
    front1 = front === 'w' ? { x0: x0 + 1, y0: y0 + 1, x1: wx - 1, y1: y1 - 1 } : { x0: wx + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 };
    back = front === 'w' ? { x0: wx + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 } : { x0: x0 + 1, y0: y0 + 1, x1: wx - 1, y1: y1 - 1 };
  }
  const from = [door[0][0] + (front === 'w' ? 1 : front === 'e' ? -1 : 0), door[0][1] + (front === 'n' ? 1 : front === 's' ? -1 : 0)];
  // 客廳、廚房：流理台、爐子、櫃子、餐桌、角落的木箱
  furnish(ctx, front1, from, { kind: 'counter', w: 3, h: 1 });
  furnish(ctx, front1, from, { kind: 'stove', w: 1, h: 1 });
  if (rng.float() < 0.75) furnish(ctx, front1, from, { box: 'cabinet' });
  if (!furnish(ctx, front1, from, { kind: 'table', w: 2, h: 2, center: true })) furnish(ctx, front1, from, { kind: 'table', w: 2, h: 1 });
  if (rng.float() < 0.45) furnish(ctx, front1, from, { box: 'crate' });
  // 臥室：床、衣櫃、醫療櫃（藥）或櫃子
  const bfrom = gap[0];
  furnish(ctx, back, bfrom, { kind: 'bed', w: 2, h: 1 });
  furnish(ctx, back, bfrom, { kind: 'wardrobe', w: 2, h: 1 });
  // 醫療櫃：整個村子只有 1～2 間有（ctx.meds），其他的臥室是櫃子
  const med = (ctx.meds ?? 0) > 0 && rng.float() < 0.35;
  if (med) ctx.meds--;
  if (med || rng.float() < 0.8) furnish(ctx, back, bfrom, { box: med ? 'medbox' : 'cabinet' });
  // 後院的菜園（木籬笆圍起來，角落有時候放著木箱）
  const gd = front === 'n' ? [x0, y1 + 2, x1, y1 + 6] : front === 's' ? [x0, y0 - 6, x1, y0 - 2] : front === 'w' ? [x1 + 2, y0, x1 + 7, y1] : [x0 - 7, y0, x0 - 2, y1];
  if (rng.float() < 0.6 && ctx.free(gd[0], gd[1], gd[2], gd[3])) {
    const gate = front === 'n' ? [[gd[0] + 2, gd[1]]] : front === 's' ? [[gd[0] + 2, gd[3]]] : front === 'w' ? [[gd[0], gd[1] + 2]] : [[gd[2], gd[1] + 2]];
    fence(ctx, gd[0], gd[1], gd[2], gd[3], gate, 'wood');
    ctx.L.gardens.push({ x0: gd[0] + 1, y0: gd[1] + 1, x1: gd[2] - 1, y1: gd[3] - 1, rows: horiz ? 'h' : 'v' });
    ctx.take(gd[0], gd[1], gd[2], gd[3]);
    if (rng.float() < 0.35) addBox(ctx, gd[2] - 1, gd[3] - 1, 'crate');
  }
}

// ---------- 1.41.0 搜刮站的 B 擺法（第 12 批的第二步） ----------
const SITES_B = {
  // 商店街 B：小巷商圈。一條大馬路，兩邊一排有後場的店（店跟店中間是小巷，通到後面的窄巷：垃圾、木箱），南邊停車場
  mall(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'asphalt');
    road(ctx, 19, TOP + 8, 23, H - 3, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 3);
    road(ctx, 2, TOP + 34, W - 3, TOP + 38, 'asphalt');
    ctx.take(2, TOP + 34, W - 3, TOP + 38);
    const kinds = ['conv', 'pharm', 'bike', 'eat', 'hardware', 'cloth', 'home'];
    for (let x = 4; x + 11 < W - 2; x += 15) {
      if (x <= 24 && x + 11 >= 18) continue; // 中間那一條路
      shopBack(ctx, x, TOP + 21, 12, 13, 's', kinds[rng.int(0, kinds.length - 1)]);
      shopBack(ctx, x, TOP + 39, 12, 13, 'n', kinds[rng.int(0, kinds.length - 1)]);
      alley(ctx, x + 12, TOP + 21, x + 13, TOP + 33);
      alley(ctx, x + 12, TOP + 39, x + 13, TOP + 51);
    }
    parkCars(ctx, 2, TOP + 34, W - 3, 4);
    // 後面的窄巷（北邊那一排店的後面、南邊那一排店的後面）：木箱
    for (const [x, y, k] of [[34, TOP + 17, 'crate'], [78, TOP + 18, 'cabinet'], [50, TOP + 54, 'crate'], [96, TOP + 55, 'toolbox']]) {
      if (ctx.map.getBlock(x, y) === B.NONE && ctx.free(x, y, x, y)) {
        addBox(ctx, x, y, k);
        ctx.take(x - 1, y - 1, x + 1, y + 1);
      }
    }
    road(ctx, 26, H - 14, W - 4, H - 9, 'asphalt');
    parkCars(ctx, 26, H - 14, W - 4, 6);
  },
  // 公寓社區 B：老公寓。每一棟中間一條走廊（兩頭有門），走廊兩邊各三戶（每一戶一個門）；中庭、管理室、停車場
  apartment(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    road(ctx, 19, TOP + 8, 23, H - 3, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 3);
    for (const [x0, y0] of [[28, TOP + 12], [72, TOP + 12], [28, TOP + 44], [72, TOP + 44]]) {
      const x1 = x0 + 32;
      const y1 = y0 + 16;
      if (!ctx.free(x0, y0, x1, y1)) continue;
      building(ctx, x0, y0, x1, y1, 'concrete', [[x0, y0 + 8], [x1, y0 + 8]]);
      const ya = y0 + 6;
      const yb = y0 + 10;
      const units = [];
      for (const k of [0, 1, 2]) {
        const ux0 = x0 + 1 + k * 10 + (k ? 1 : 0);
        const ux1 = k === 2 ? x1 - 1 : x0 + (k + 1) * 10 + (k ? 1 : 0) - 1;
        const dx = Math.floor((ux0 + ux1) / 2);
        units.push([{ x0: ux0, y0: y0 + 1, x1: ux1, y1: ya - 1 }, [dx, ya], [dx, ya - 1]]);
        units.push([{ x0: ux0, y0: yb + 1, x1: ux1, y1: y1 - 1 }, [dx, yb], [dx, yb + 1]]);
      }
      innerWall(ctx, x0 + 1, ya, x1 - 1, ya, units.filter((_, i) => i % 2 === 0).map((u) => u[1]));
      innerWall(ctx, x0 + 1, yb, x1 - 1, yb, units.filter((_, i) => i % 2 === 1).map((u) => u[1]));
      for (const wx of [x0 + 11, x0 + 22]) {
        innerWall(ctx, wx, y0 + 1, wx, ya - 1, []);
        innerWall(ctx, wx, yb + 1, wx, y1 - 1, []);
      }
      for (const [room, , from] of units) {
        for (const it of [{ kind: 'bed', w: 2, h: 1 }, { kind: 'table', w: 2, h: 1 }, { box: 'cabinet' }, { box: rng.float() < 0.25 ? 'medbox' : 'crate', chance: 0.6 }]) {
          if (it.chance !== undefined && rng.float() >= it.chance) continue;
          furnish(ctx, room, from, it);
        }
      }
    }
    for (const [x, y] of [[62, TOP + 34], [66, TOP + 34], [62, TOP + 38]]) if (ctx.free(x, y, x + 2, y)) prop(ctx, 'bench', x, y, 3, 1);
    const mgr = { x0: 4, y0: TOP + 30, x1: 14, y1: TOP + 37 };
    if (ctx.free(mgr.x0, mgr.y0, mgr.x1, mgr.y1)) {
      building(ctx, mgr.x0, mgr.y0, mgr.x1, mgr.y1, 'brick', [[14, TOP + 33]]);
      for (const it of [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'toolbox' }]) furnish(ctx, { x0: 5, y0: TOP + 31, x1: 13, y1: TOP + 36 }, [13, TOP + 33], it);
    }
    road(ctx, 26, H - 13, W - 4, H - 8, 'asphalt');
    parkCars(ctx, 26, H - 13, W - 4, 6);
  },
  // 碼頭倉庫 B：一排五座比較小的鐵皮倉庫（每一座隔出一間小辦公室），倉庫中間是小巷；南邊停著貨車、碼頭邊一艘船
  warehouse(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    sea(ctx, H - 16);
    road(ctx, 19, TOP + 8, 23, H - 18, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 18);
    for (const row of [TOP + 10, TOP + 36]) {
      for (const [i, x0] of [28, 46, 64, 82, 100].entries()) {
        const x1 = x0 + 15;
        const y1 = row + 20;
        if (x1 > W - 3 || !ctx.free(x0, row, x1, y1)) continue;
        building(ctx, x0, row, x1, y1, 'steel', [[x0 + 7, y1], [x0 + 8, y1]]);
        const oy = row + 6;
        innerWall(ctx, x0 + 1, oy, x1 - 1, oy, [[i % 2 ? x0 + 3 : x1 - 3, oy]]);
        fill(ctx, { x0: x0 + 1, y0: oy + 1, x1: x1 - 1, y1: y1 - 1 }, [x0 + 7, y1 - 1], [{ kind: 'rack', w: 5, h: 1, center: true }, { kind: 'rack', w: 5, h: 1, center: true }, { kind: 'pallet', w: 2, h: 2 }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox', chance: 0.7 }]);
        fill(ctx, { x0: x0 + 1, y0: row + 1, x1: x1 - 1, y1: oy - 1 }, [i % 2 ? x0 + 3 : x1 - 3, oy - 1], [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox', chance: 0.4 }]);
        if (x1 + 3 < W - 3) alley(ctx, x1 + 1, row, x1 + 2, y1);
      }
    }
    for (let x = 30 + rng.int(0, 6); x < W - 12; x += rng.int(16, 22)) if (ctx.free(x, H - 20, x + 6, H - 18)) prop(ctx, 'truck', x, H - 20, 6, 3, rng.int(0, 1));
    boat(ctx, 'boat', 40 + rng.int(0, 20), H - 13, 9, 4, rng.int(0, 2));
  },
  // 造船廠 B：船塢在西邊；東邊兩座工廠（隔成機器間、工具間），鋼板堆、辦公室
  shipyard(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    sea(ctx, H - 12);
    road(ctx, 19, TOP + 8, 23, H - 14, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 14);
    const dx0 = 28;
    const dx1 = 56;
    const dy0 = TOP + 30;
    for (let y = dy0; y < H - 12; y++) {
      for (let x = dx0; x <= dx1; x++) {
        ctx.map.setBlock(x, y, B.DEEP);
        ctx.map.setFloor(x, y, F.WATER);
      }
    }
    ctx.take(dx0 - 1, dy0 - 1, dx1 + 1, H - 1);
    ctx.L.sea.push({ x0: dx0, y0: dy0, x1: dx1, y1: H - 13 });
    boat(ctx, 'hull', dx0 + 4, dy0 + 4, 20, 9);
    for (const [x0, y0, x1, y1] of [[64, TOP + 12, 92, TOP + 32], [64, TOP + 40, 92, TOP + 58]]) {
      if (!ctx.free(x0, y0, x1, y1)) continue;
      building(ctx, x0, y0, x1, y1, 'brick', [[x0, Math.floor((y0 + y1) / 2)], [x1, Math.floor((y0 + y1) / 2)]]);
      const wx = x0 + 18;
      innerWall(ctx, wx, y0 + 1, wx, y1 - 1, [[wx, Math.floor((y0 + y1) / 2)]]);
      fill(ctx, { x0: x0 + 1, y0: y0 + 1, x1: wx - 1, y1: y1 - 1 }, [x0 + 1, Math.floor((y0 + y1) / 2)], [{ kind: 'machine', w: 3, h: 2, center: true }, { kind: 'machine', w: 3, h: 2, center: true }, { kind: 'workbench', w: 3, h: 1 }, { box: 'crate' }, { box: 'toolbox', chance: 0.6 }]);
      fill(ctx, { x0: wx + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 }, [x1 - 1, Math.floor((y0 + y1) / 2)], [{ kind: 'rack', w: 3, h: 1 }, { kind: 'workbench', w: 3, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate', chance: 0.6 }]);
    }
    const office = { x0: 98, y0: TOP + 14, x1: 112, y1: TOP + 24 };
    if (ctx.free(office.x0, office.y0, office.x1, office.y1)) {
      building(ctx, office.x0, office.y0, office.x1, office.y1, 'concrete', [[office.x0, office.y0 + 5]]);
      for (const it of [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'medbox' }, { box: 'gunbox' }]) furnish(ctx, { x0: office.x0 + 1, y0: office.y0 + 1, x1: office.x1 - 1, y1: office.y1 - 1 }, [office.x0 + 1, office.y0 + 5], it);
    }
    // 材料倉庫（鋼板、木箱）
    const store = { x0: 98, y0: TOP + 30, x1: 112, y1: TOP + 44 };
    if (ctx.free(store.x0, store.y0, store.x1, store.y1)) {
      building(ctx, store.x0, store.y0, store.x1, store.y1, 'steel', [[store.x0, store.y0 + 7]]);
      fill(ctx, { x0: store.x0 + 1, y0: store.y0 + 1, x1: store.x1 - 1, y1: store.y1 - 1 }, [store.x0 + 1, store.y0 + 7], [{ kind: 'rack', w: 3, h: 1 }, { box: 'crate' }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox' }, { box: 'crate', chance: 0.5 }]);
    }
    for (let k = 0; k < 6; k++) {
      const x = rng.int(98, 112);
      const y = rng.int(TOP + 46, H - 16);
      if (ctx.free(x - 1, y - 1, x + 3, y + 2)) prop(ctx, k % 2 ? 'scrap' : 'pallet', x, y, 3, 2);
    }
  },
};

const SITES = {
  village(ctx) {
    const { rng, W, H } = ctx;
    ctx.meds = rng.int(1, 2); // 0.88 整個村子只有 1～2 個醫療櫃（藥很稀有）
    // 路：從車站往南的泥土路（x = rx..rx+2）、一條東西向的路（y = ry..ry+2）
    const rx = 24 + rng.int(0, 6);
    const ry = 46 + rng.int(0, 10);
    road(ctx, rx, TOP + 7, rx + 2, H - 3, 'dirt');
    road(ctx, 4, ry, W - 5, ry + 2, 'dirt');
    ctx.take(rx, TOP + 7, rx + 2, H - 3);
    ctx.take(4, ry, W - 5, ry + 2);
    // 路口的井
    prop(ctx, 'well', rx + 4, ry - 3, 2, 2);
    // 雜貨店：路口東南（貨架一排一排；櫃子、木箱在貨架之間、櫃台後面）
    const sx = rx + 4;
    const sy = ry + 4;
    if (ctx.free(sx - 1, sy - 1, sx + 13, sy + 9)) {
      building(ctx, sx, sy, sx + 12, sy + 8, 'brick', [[sx + 5, sy], [sx + 6, sy]]);
      for (const yy of [sy + 3, sy + 5]) {
        prop(ctx, 'shelf', sx + 2, yy, 4, 1);
        prop(ctx, 'shelf', sx + 8, yy, 3, 1);
      }
      prop(ctx, 'counter', sx + 1, sy + 1, 3, 1);
      for (const [x, y, k] of [[sx + 7, sy + 7, 'crate'], [sx + 11, sy + 7, 'crate'], [sx + 7, sy + 4, 'cabinet'], [sx + 1, sy + 7, 'cabinet'], [sx + 11, sy + 1, 'crate']]) addBox(ctx, x, y, k);
    }
    // 民房：沿著兩條路，門朝路
    const tryHouse = (x0, y0, w, h, front) => {
      if (!ctx.free(x0 - 1, y0 - 1, x0 + w, y0 + h)) return false;
      house(ctx, x0, y0, w, h, front);
      return true;
    };
    for (let y = TOP + 9; y < H - 10; ) {
      const w = rng.int(9, 11);
      const h = rng.int(7, 9);
      if (rng.float() < 0.8) tryHouse(rx - 2 - w, y, w, h, 'e');
      if (rng.float() < 0.8) tryHouse(rx + 5, y + rng.int(0, 2), w, h, 'w');
      y += h + rng.int(3, 6);
    }
    for (let x = rx + 20; x < W - 12; ) {
      const w = rng.int(9, 11);
      const h = rng.int(7, 9);
      if (rng.float() < 0.85) tryHouse(x, ry - 2 - h, w, h, 's');
      if (rng.float() < 0.85) tryHouse(x + rng.int(0, 2), ry + 5, w, h, 'n');
      x += w + rng.int(3, 6);
    }
    // 穀倉：大的木頭房子（乾草、推車、木箱、工具箱）
    const bp = spot(ctx, rng.int(70, 100), rng.int(66, 76), 16, 10, 2);
    if (bp) {
      const [bx, by] = bp;
      building(ctx, bx, by, bx + 15, by + 9, 'wood', [[bx + 7, by], [bx + 8, by], [bx + 9, by]]);
      for (let i = 0; i < 6; i++) prop(ctx, 'hay', bx + 2 + (i % 3) * 2, by + 6 + Math.floor(i / 3), 1, 1);
      prop(ctx, 'cart', bx + 10, by + 6, 3, 2);
      for (const [x, y, k] of [[bx + 1, by + 1, 'crate'], [bx + 2, by + 1, 'crate'], [bx + 14, by + 1, 'toolbox'], [bx + 14, by + 4, 'crate'], [bx + 1, by + 8, 'crate']]) addBox(ctx, x, y, k);
    }
    // 東北邊：沿著小路的幾間房子
    road(ctx, 60, 12, W - 4, 13, 'dirt');
    ctx.take(60, 12, W - 4, 13);
    for (let x = 62; x < W - 12; x += rng.int(12, 15)) tryHouse(x, 3, rng.int(9, 11), 7, 's');
    // 路邊的木箱
    for (let i = 0; i < 4; i++) {
      const p = spot(ctx, rx + rng.int(-6, 40), ry + rng.int(-6, 20), 1, 1, 1);
      if (p) addBox(ctx, p[0], p[1], 'crate');
    }
  },

  factory(ctx) {
    const { rng, W, H, L } = ctx;
    // 圍牆（鐵網）：北邊大門對著車站，柏油路接過去
    const fx0 = 34 + rng.int(0, 6);
    const fy0 = TOP + 9;
    const fx1 = W - 4;
    const fy1 = H - 4;
    const gx = fx0 + 6;
    road(ctx, 28, TOP + 7, gx + 4, TOP + 8, 'asphalt');
    road(ctx, gx, TOP + 7, gx + 4, fy1 - 1, 'asphalt');
    L.yards.push({ x0: fx0 + 1, y0: fy0 + 1, x1: fx1 - 1, y1: fy1 - 1, mat: 'concrete' });
    fence(ctx, fx0, fy0, fx1, fy1, [0, 1, 2, 3, 4].map((i) => [gx + i, fy0]), 'chain');
    ctx.take(fx0, fy0, fx1, fy0);
    ctx.take(gx, fy0, gx + 4, fy1);
    // 廠房：大門的東邊
    const hx0 = gx + 8;
    const hy0 = fy0 + 6;
    const hx1 = Math.min(fx1 - 18, hx0 + 44);
    const hy1 = hy0 + 22;
    building(ctx, hx0, hy0, hx1, hy1, 'concrete', [[hx0, hy0 + 4], [hx0, hy0 + 5], [hx0, hy1 - 5], [hx0, hy1 - 4], ...[0, 1, 2, 3].map((i) => [hx0 + 18 + i, hy1])]);
    // 生產線：兩條輸送帶（中間有缺口走過去）、兩邊的機器
    const storeX = hx1 - 11; // 東邊是倉儲區
    const half = Math.floor((storeX - hx0 - 8) / 2);
    for (const ly of [hy0 + 7, hy0 + 15]) {
      prop(ctx, 'conveyor', hx0 + 4, ly, half, 1, 0);
      prop(ctx, 'conveyor', hx0 + 7 + half, ly, half - 3, 1, 0);
      for (let x = hx0 + 5; x < storeX - 4; x += rng.int(6, 8)) {
        prop(ctx, 'machine', x, ly - 3, 2, 2);
        if (rng.float() < 0.6) prop(ctx, 'machine', x + rng.int(-1, 1), ly + 2, 2, 2);
      }
    }
    // 北邊的牆：工作台，旁邊是工具箱
    for (let x = hx0 + 3; x < storeX - 3; x += rng.int(5, 7)) {
      prop(ctx, 'workbench', x, hy0 + 1, 2, 1);
      addBox(ctx, x + 2, hy0 + 1, 'toolbox');
    }
    // 南邊的牆：油桶、工具箱
    for (let x = hx0 + 3; x < hx0 + 16; x += 4) {
      prop(ctx, 'drum', x, hy1 - 1, 1, 1);
      if (rng.float() < 0.5) addBox(ctx, x + 1, hy1 - 1, 'toolbox');
    }
    // 倉儲區：一排一排的棧板貨架，木箱放在貨架之間
    innerWall(ctx, storeX - 1, hy0 + 1, storeX - 1, hy1 - 1, [[storeX - 1, hy0 + 9], [storeX - 1, hy0 + 10], [storeX - 1, hy0 + 11]]);
    for (let x = storeX + 1; x < hx1 - 1; x += 3) {
      prop(ctx, 'rack', x, hy0 + 2, 1, 7, 1);
      prop(ctx, 'rack', x, hy0 + 13, 1, 7, 1);
      if (x + 1 < hx1) {
        addBox(ctx, x + 1, hy0 + 2 + rng.int(0, 5), 'crate');
        if (rng.float() < 0.6) addBox(ctx, x + 1, hy0 + 13 + rng.int(1, 5), rng.float() < 0.3 ? 'toolbox' : 'crate');
      }
    }
    // 辦公大樓：廠房東邊（北邊兩張桌子的辦公室、西南小辦公室、東南醫務室）
    const ox0 = hx1 + 4;
    const oy0 = hy0;
    if (ox0 + 12 < fx1) {
      building(ctx, ox0, oy0, ox0 + 12, oy0 + 14, 'brick', [[ox0, oy0 + 3], [ox0, oy0 + 4]]);
      innerWall(ctx, ox0 + 1, oy0 + 7, ox0 + 11, oy0 + 7, [[ox0 + 3, oy0 + 7]]);
      innerWall(ctx, ox0 + 6, oy0 + 8, ox0 + 6, oy0 + 13, [[ox0 + 6, oy0 + 10]]);
      for (const x of [ox0 + 3, ox0 + 7]) prop(ctx, 'desk', x, oy0 + 2, 2, 1);
      for (const [x, y] of [[ox0 + 11, oy0 + 1], [ox0 + 11, oy0 + 5], [ox0 + 7, oy0 + 6]]) addBox(ctx, x, y, 'cabinet');
      prop(ctx, 'desk', ox0 + 2, oy0 + 11, 2, 1);
      addBox(ctx, ox0 + 1, oy0 + 13, 'cabinet');
      prop(ctx, 'bed', ox0 + 8, oy0 + 12, 2, 1);
      addBox(ctx, ox0 + 11, oy0 + 9, 'medbox');
      addBox(ctx, ox0 + 11, oy0 + 13, 'medbox');
    }
    // 裝卸區：廠房南邊（貨車、棧板上的木箱）
    const dy = hy1 + 3;
    if (dy + 5 < fy1) {
      prop(ctx, 'truck', hx0 + 15, dy + 1, 7, 3, 0);
      for (let i = 0; i < 4; i++) {
        prop(ctx, 'pallet', hx0 + 25 + i * 3, dy + 1, 2, 2);
        if (rng.float() < 0.7) addBox(ctx, hx0 + 25 + i * 3, dy + 3, 'crate');
      }
    }
    // 院子：廢鐵堆、堆高機、油桶
    const sp = spot(ctx, fx0 + 4, fy1 - 8, 4, 3, 1);
    if (sp) prop(ctx, 'scrap', sp[0], sp[1], 4, 3);
    const fk = spot(ctx, hx0 + 4, hy1 + 4, 2, 2, 1);
    if (fk) prop(ctx, 'forklift', fk[0], fk[1], 2, 2);
    for (let i = 0; i < 5; i++) {
      const d = spot(ctx, fx0 + rng.int(3, 20), fy0 + rng.int(4, 40), 1, 1, 0);
      if (d) prop(ctx, 'drum', d[0], d[1], 1, 1);
    }
    // 東北邊：材料倉庫（貨架、木箱、工具箱）
    const wx = 70 + rng.int(0, 20);
    if (ctx.free(wx - 1, 2, wx + 15, 13)) {
      building(ctx, wx, 3, wx + 14, 12, 'steel', [[wx + 6, 12], [wx + 7, 12], [wx + 8, 12]]);
      for (let x = wx + 2; x < wx + 13; x += 3) prop(ctx, 'rack', x, 5, 1, 4, 1);
      for (const [x, y, k] of [[wx + 3, 5, 'crate'], [wx + 6, 7, 'crate'], [wx + 9, 5, 'toolbox'], [wx + 12, 8, 'crate']]) addBox(ctx, x, y, k);
    }
  },

  coal(ctx) {
    const { rng, W, H, L, map } = ctx;
    L.yards.push({ x0: 2, y0: TOP + 9, x1: W - 3, y1: H - 3, mat: 'coal' });
    // 圍牆：大門對著車門（車門出來直直走進去）
    fence(ctx, 1, TOP + 8, W - 2, H - 2, [19, 20, 21, 22, 23].map((x) => [x, TOP + 8]), 'chain');
    ctx.take(1, TOP + 8, W - 2, TOP + 8);
    // 側線鐵軌（y = ty），上面停著運煤車
    const ty = TOP + 15 + rng.int(0, 3);
    L.rails.push({ x0: 2, x1: W - 3, y: ty });
    for (let x = 2; x <= W - 3; x++) for (const y of [ty, ty + 1]) map.setFloor(x, y, F.RAIL);
    ctx.take(2, ty - 1, W - 3, ty + 2);
    for (let x = 40 + rng.int(0, 6); x < W - 22; x += rng.int(9, 13)) prop(ctx, 'hopper', x, ty - 1, 7, 3);
    // 裝煤塔：側線的東邊（運煤車停在下面裝煤）
    prop(ctx, 'tower', W - 16, ty - 2, 4, 5);
    // 大煤堆：側線南邊一排（實心的大堆，邊緣有幾袋煤）
    const py = ty + 5;
    for (let x = 8 + rng.int(0, 4); x < W - 16; x += rng.int(17, 22)) {
      const w = rng.int(10, 13);
      const h = rng.int(7, 9);
      if (!ctx.free(x - 1, py - 1, x + w, py + h)) continue;
      const cx = x + w / 2;
      const cy = py + h / 2;
      const cells = [];
      for (let y = py; y < py + h; y++) {
        for (let xx = x; xx < x + w; xx++) {
          if (((xx + 0.5 - cx) / (w / 2)) ** 2 + ((y + 0.5 - cy) / (h / 2)) ** 2 > 1) continue;
          map.setBlock(xx, y, B.WALL);
          cells.push([xx, y]);
        }
      }
      ctx.take(x - 1, py - 1, x + w, py + h);
      L.piles.push({ x0: x, y0: py, x1: x + w - 1, y1: py + h - 1 });
      const edge = cells.filter(([ex, ey]) => N4.some(([dx, dy]) => map.getBlock(ex + dx, ey + dy) === B.NONE));
      for (let i = 0; i < 2 && edge.length; i++) {
        const [ex, ey] = edge.splice(rng.int(0, edge.length - 1), 1)[0];
        addBox(ctx, ex, ey, 'coalpile');
      }
    }
    // 從大門進來的泥土路、地磅、地磅房（桌子、櫃子、醫療櫃）
    const wy = py + 13;
    road(ctx, 19, TOP + 7, 23, H - 4, 'dirt');
    ctx.take(19, TOP + 7, 23, H - 4);
    L.roads.push({ x0: 19, y0: wy, x1: 23, y1: wy + 4, mat: 'scale' });
    if (ctx.free(25, wy - 1, 34, wy + 7)) {
      building(ctx, 26, wy, 33, wy + 6, 'brick', [[26, wy + 2], [26, wy + 3]]);
      prop(ctx, 'desk', 29, wy + 1, 2, 1);
      for (const [x, y, k] of [[32, wy + 1, 'cabinet'], [32, wy + 5, 'medbox'], [27, wy + 5, 'cabinet']]) addBox(ctx, x, y, k);
    }
    // 機具棚（機器、工作台、工具箱）
    const ex = spot(ctx, rng.int(50, 80), wy + rng.int(0, 10), 13, 9, 2);
    if (ex) {
      const [x, y] = ex;
      building(ctx, x, y, x + 12, y + 8, 'steel', [[x + 5, y], [x + 6, y], [x + 7, y]]);
      prop(ctx, 'machine', x + 2, y + 5, 2, 2);
      prop(ctx, 'machine', x + 9, y + 5, 2, 2);
      prop(ctx, 'workbench', x + 5, y + 7, 2, 1);
      for (const [bx, by, k] of [[x + 1, y + 1, 'toolbox'], [x + 11, y + 1, 'toolbox'], [x + 7, y + 7, 'toolbox'], [x + 1, y + 7, 'crate'], [x + 11, y + 7, 'crate']]) addBox(ctx, bx, by, k);
    }
    // 更衣室（置物櫃、醫療櫃、櫃子）
    const cr = spot(ctx, rng.int(40, 70), H - 14, 10, 7, 2);
    if (cr) {
      const [x, y] = cr;
      building(ctx, x, y, x + 9, y + 6, 'wood', [[x + 4, y], [x + 5, y]]);
      for (let i = 0; i < 4; i++) prop(ctx, 'locker', x + 1 + i, y + 5, 1, 1);
      for (const [bx, by, k] of [[x + 8, y + 1, 'medbox'], [x + 8, y + 5, 'cabinet'], [x + 1, y + 1, 'cabinet']]) addBox(ctx, bx, by, k);
    }
    // 東北邊：小煤堆
    for (let i = 0; i < 3; i++) {
      const p = spot(ctx, rng.int(62, 110), rng.int(3, 11), 3, 2, 1);
      if (!p) continue;
      for (let y = p[1]; y < p[1] + 2; y++) for (let x = p[0]; x < p[0] + 3; x++) map.setBlock(x, y, B.WALL);
      addBox(ctx, p[0] + 1, p[1] + 1, 'coalpile');
      L.piles.push({ x0: p[0], y0: p[1], x1: p[0] + 2, y1: p[1] + 1 });
      ctx.take(p[0], p[1], p[0] + 2, p[1] + 1);
    }
    // 散在地上的木箱
    for (let i = 0; i < 4; i++) {
      const p = spot(ctx, rng.int(10, 100), rng.int(py + 10, H - 6), 1, 1, 1);
      if (p) addBox(ctx, p[0], p[1], 'crate');
    }
  },

  // 1.30.0 商店街（市區線）：兩條東西向的商店街，兩邊一排店面（各種店），路邊停的車；中間一條南北的路接到車門
  mall(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'asphalt');
    road(ctx, 19, TOP + 8, 23, H - 3, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 3);
    const kinds = ['conv', 'pharm', 'bike', 'eat', 'hardware', 'cloth', 'home', 'eat', 'conv', 'home'];
    for (const ry of [TOP + 22, TOP + 50]) {
      road(ctx, 2, ry, W - 3, ry + 4, 'asphalt');
      ctx.take(2, ry, W - 3, ry + 4);
      for (let x = 4; x + 11 < W - 2; x += rng.int(13, 15)) {
        if (x <= 24 && x + 11 >= 18) continue; // 中間那一條路
        shop(ctx, x, ry - 11, 12, 10, 's', kinds[rng.int(0, kinds.length - 1)]);
        shop(ctx, x, ry + 6, 12, 10, 'n', kinds[rng.int(0, kinds.length - 1)]);
      }
      parkCars(ctx, 2, ry, W - 3, 5);
    }
  },
  // 1.30.0 公寓社區（市區線）：幾棟水泥公寓（一棟分四戶：床、衣櫃、桌子、櫃子，有的有醫療櫃）、中間的中庭（長椅）、停車場、管理室
  apartment(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    road(ctx, 19, TOP + 8, 23, H - 3, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 3);
    for (const [x0, y0] of [[28, TOP + 12], [64, TOP + 12], [28, TOP + 42], [64, TOP + 42], [92, TOP + 27]]) {
      const x1 = x0 + 23;
      const y1 = y0 + 13;
      if (!ctx.free(x0, y0, x1, y1)) continue;
      building(ctx, x0, y0, x1, y1, 'concrete', [[x0 + 6, y0], [x0 + 17, y0], [x0 + 6, y1], [x0 + 17, y1]]);
      const mx = x0 + 12;
      const my = y0 + 7;
      innerWall(ctx, mx, y0 + 1, mx, y1 - 1, []);
      innerWall(ctx, x0 + 1, my, x1 - 1, my, []);
      for (const [rx0, ry0, rx1, ry1, door] of [[x0 + 1, y0 + 1, mx - 1, my - 1, [x0 + 6, y0 + 1]], [mx + 1, y0 + 1, x1 - 1, my - 1, [x0 + 17, y0 + 1]], [x0 + 1, my + 1, mx - 1, y1 - 1, [x0 + 6, y1 - 1]], [mx + 1, my + 1, x1 - 1, y1 - 1, [x0 + 17, y1 - 1]]]) {
        for (const it of SHOP_ITEMS.home) {
          if (it.chance !== undefined && rng.float() >= it.chance) continue;
          furnish(ctx, { x0: rx0, y0: ry0, x1: rx1, y1: ry1 }, door, it);
        }
      }
    }
    for (const [x, y] of [[56, TOP + 33], [60, TOP + 33], [56, TOP + 37]]) if (ctx.free(x, y, x + 2, y)) prop(ctx, 'bench', x, y, 3, 1);
    const mgr = { x0: 4, y0: TOP + 30, x1: 14, y1: TOP + 37 };
    if (ctx.free(mgr.x0, mgr.y0, mgr.x1, mgr.y1)) {
      building(ctx, mgr.x0, mgr.y0, mgr.x1, mgr.y1, 'brick', [[14, TOP + 33]]);
      for (const it of [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'toolbox' }]) furnish(ctx, { x0: 5, y0: TOP + 31, x1: 13, y1: TOP + 36 }, [13, TOP + 33], it);
    }
    road(ctx, 26, H - 14, W - 4, H - 8, 'asphalt');
    parkCars(ctx, 26, H - 14, W - 4, 7);
  },
  // 1.31.0 碼頭倉庫（海港線）：岸邊三、四座鐵皮大倉庫（一排一排的貨架、棧板、木箱、工具箱、武器箱）、堆高機、停著的貨車；南邊是海，碼頭邊停一艘漁船
  warehouse(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    sea(ctx, H - 16);
    road(ctx, 19, TOP + 8, 23, H - 18, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 18);
    for (const [x0, y0] of [[28, TOP + 10], [70, TOP + 10], [28, TOP + 32], [70, TOP + 32]]) {
      const x1 = x0 + 34;
      const y1 = y0 + 18;
      if (!ctx.free(x0, y0, x1, y1)) continue;
      building(ctx, x0, y0, x1, y1, 'steel', [[x0 + 16, y1], [x0 + 17, y1], [x0, y0 + 9]]);
      const room = { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 };
      const from = [x0 + 16, y1 - 1];
      for (const it of [{ kind: 'rack', w: 6, h: 1, center: true }, { kind: 'rack', w: 6, h: 1, center: true }, { kind: 'rack', w: 6, h: 1, center: true }, { kind: 'pallet', w: 2, h: 2 }, { kind: 'pallet', w: 2, h: 2 }, { kind: 'forklift', w: 2, h: 2 }, { box: 'crate' }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox' }, { box: rng.float() < 0.5 ? 'gunbox' : 'crate' }, { box: 'cabinet' }]) furnish(ctx, room, from, it);
    }
    for (let x = 30 + rng.int(0, 6); x < W - 12; x += rng.int(16, 22)) if (ctx.free(x, H - 20, x + 6, H - 18)) prop(ctx, 'truck', x, H - 20, 6, 3, rng.int(0, 1));
    boat(ctx, 'boat', 40 + rng.int(0, 20), H - 13, 9, 4, rng.int(0, 2));
  },
  // 1.31.0 造船廠（海港線）：海邊挖進來的船塢（裡面一艘蓋到一半的船殼，實心）、兩旁的工廠（機器、工作台、工具箱多，鐵板多）、
  //   鋼板堆（木箱）、辦公室（醫療櫃、武器箱）
  shipyard(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    sea(ctx, H - 12);
    road(ctx, 19, TOP + 8, 23, H - 14, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 14);
    // 船塢：從海往北挖進來一塊水，裡面停著船殼
    const dx0 = 50;
    const dx1 = 80;
    const dy0 = TOP + 26;
    for (let y = dy0; y < H - 12; y++) {
      for (let x = dx0; x <= dx1; x++) {
        ctx.map.setBlock(x, y, B.DEEP);
        ctx.map.setFloor(x, y, F.WATER);
      }
    }
    ctx.take(dx0 - 1, dy0 - 1, dx1 + 1, H - 1);
    ctx.L.sea.push({ x0: dx0, y0: dy0, x1: dx1, y1: H - 13 });
    boat(ctx, 'hull', dx0 + 4, dy0 + 4, 22, 9);
    for (const [x0, y0, x1, y1] of [[26, TOP + 12, 46, TOP + 30], [86, TOP + 12, 112, TOP + 30], [86, TOP + 36, 112, TOP + 52]]) {
      if (!ctx.free(x0, y0, x1, y1)) continue;
      building(ctx, x0, y0, x1, y1, 'brick', [[Math.floor((x0 + x1) / 2), y1], [Math.floor((x0 + x1) / 2) + 1, y1], [x0, Math.floor((y0 + y1) / 2)]]);
      const room = { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 };
      const from = [Math.floor((x0 + x1) / 2), y1 - 1];
      for (const it of [{ kind: 'machine', w: 3, h: 2, center: true }, { kind: 'workbench', w: 3, h: 1 }, { kind: 'workbench', w: 3, h: 1 }, { kind: 'rack', w: 3, h: 1 }, { kind: 'drum', w: 1, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }, { box: 'crate', chance: 0.6 }]) furnish(ctx, room, from, it);
    }
    const office = { x0: 26, y0: TOP + 36, x1: 40, y1: TOP + 46 };
    if (ctx.free(office.x0, office.y0, office.x1, office.y1)) {
      building(ctx, office.x0, office.y0, office.x1, office.y1, 'concrete', [[33, office.y0]]);
      for (const it of [{ kind: 'desk', w: 2, h: 1 }, { kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'medbox' }, { box: 'gunbox' }]) furnish(ctx, { x0: 27, y0: office.y0 + 1, x1: 39, y1: office.y1 - 1 }, [33, office.y0 + 1], it);
    }
    for (let k = 0; k < 6; k++) {
      const x = rng.int(26, 46);
      const y = rng.int(TOP + 50, H - 16);
      if (ctx.free(x - 1, y - 1, x + 3, y + 2)) prop(ctx, k % 2 ? 'scrap' : 'pallet', x, y, 3, 2);
    }
  },
  // 1.29.0 殘骸：出軌的列車倒在鐵軌南邊。一節一節生鏽的車廂（rust）照一條折來折去的線往東排（橫的、直的交錯），車頭翻倒在最前面；
  //   車廂的門都關著（只有兩頭的門：畫在橫的牆上），裡面是貨物箱（cargo）、工具箱、武器箱、醫療櫃；WRECK.trap 的車廂門後面躲著殭屍（L.traps）
  //   車廂外面：扭掉的鐵軌、掉出來的木箱和貨物箱、轉向架、廢鐵
  wreck(ctx) {
    const { rng, W, H, L, map } = ctx;
    L.yards.push({ x0: 2, y0: TOP + 9, x1: W - 3, y1: H - 3, mat: 'dirt' });
    // 扭掉的鐵軌：一段一段往東南斜
    let ry = TOP + 11 + rng.int(0, 3);
    for (let x = 4; x < W - 8; x += 14) {
      const len = rng.int(8, 12);
      L.rails.push({ x0: x, x1: Math.min(W - 4, x + len), y: ry });
      for (let xx = x; xx <= Math.min(W - 4, x + len); xx++) for (const y of [ry, ry + 1]) map.setFloor(xx, y, F.RAIL);
      ry = Math.max(TOP + 10, Math.min(H - 6, ry + rng.int(-1, 3)));
    }
    // 車廂
    const want = rng.int(WRECK.cars[0], WRECK.cars[1]);
    let x = 8 + rng.int(0, 5);
    let baseY = TOP + 14 + rng.int(0, 4);
    let n = 0;
    for (let i = 0; n < want && x < W - 30 && i < 12; i++) {
      const horiz = i % 2 === 0;
      const w = horiz ? rng.int(11, 13) : rng.int(5, 6);
      const h = horiz ? rng.int(5, 6) : rng.int(10, 12);
      const y = Math.max(TOP + 10, Math.min(H - h - 5, baseY + rng.int(-3, 7)));
      if (ctx.free(x - 1, y - 1, x + w, y + h)) {
        wreckCar(ctx, x, y, x + w - 1, y + h - 1, horiz);
        n++;
        baseY = y;
        x += w + rng.int(3, 6);
      } else x += 4;
    }
    // 車頭：翻倒在最前面（實心）
    const ly = Math.max(TOP + 10, Math.min(H - 10, baseY + rng.int(-2, 4)));
    if (ctx.free(x - 1, ly - 1, x + 15, ly + 6)) prop(ctx, 'locowreck', x, ly, 15, 6);
    // 掉出來的東西：木箱、貨物箱、轉向架、廢鐵
    for (let k = 0; k < 40; k++) {
      const bx = rng.int(4, Math.min(W - 6, x + 18));
      const by = rng.int(TOP + 10, Math.min(H - 6, TOP + 46)); // 掉在殘骸附近
      const r = rng.float();
      if (r < 0.35 && ctx.free(bx - 1, by - 1, bx + 1, by + 1)) {
        addBox(ctx, bx, by, rng.float() < 0.3 ? 'cargo' : 'crate');
        ctx.take(bx - 1, by - 1, bx + 1, by + 1);
      } else if (r < 0.6 && ctx.free(bx - 1, by - 1, bx + 2, by + 1)) prop(ctx, 'bogie', bx, by, 2, 1);
      else if (r < 0.8 && ctx.free(bx - 1, by - 1, bx + 3, by + 3)) prop(ctx, 'scrap', bx, by, 3, 2);
    }
  },
  depot(ctx) {
    const { rng, W, H, L } = ctx;
    L.yards.push({ x0: 2, y0: TOP + 8, x1: W - 3, y1: H - 3, mat: 'asphalt' });
    const gx = 26;
    fence(ctx, 1, TOP + 8, W - 2, H - 2, [0, 1, 2, 3, 4].map((i) => [gx + i, TOP + 8]), 'chain');
    // 大門的警衛亭（裡面有軍火櫃：在亭子旁邊）
    prop(ctx, 'booth', gx + 6, TOP + 10, 3, 3);
    addBox(ctx, gx + 9, TOP + 11, 'gunbox');
    road(ctx, gx, TOP + 8, gx + 4, H - 4, 'asphalt');
    ctx.take(gx - 1, TOP + 8, gx + 5, H - 4);
    // 貨櫃區：一區 2 排 × 4 個（7 × 3），走道 3 格；少數打開的（門朝走道那一頭，裡面有箱子）
    const blocks = [];
    for (let by = TOP + 12; by + 7 < H - 22; by += 10) {
      for (let bx = gx + 8; bx + 31 < W - 4; bx += 34) blocks.push([bx, by]);
    }
    for (const [bx, by] of blocks) {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          const x = bx + c * 8;
          const y = by + r * 4;
          if (!ctx.free(x, y, x + 6, y + 2)) continue;
          if (rng.float() < 0.36) {
            const doorX = c === 0 ? x : x + 6;
            const b = building(ctx, x, y, x + 6, y + 2, 'container', [[doorX, y + 1]]);
            b.color = rng.int(0, 3);
            addBox(ctx, c === 0 ? x + 5 : x + 1, y + 1, weighted(rng, [['crate', 50], ['gunbox', 30], ['cabinet', 20]])); // 貨櫃裡只有一排：只放最裡面一個（不然裡面那個拿不到）
          } else prop(ctx, 'ship', x, y, 7, 3, rng.int(0, 3));
        }
      }
    }
    // 門式吊車：橫跨第一區（兩邊的軌道、上面的橫樑）
    if (blocks.length) L.crane = { x: blocks[0][0] + 7, x0: blocks[0][0] - 1, x1: blocks[0][0] + 31, y0: blocks[0][1] - 2, y1: blocks[0][1] + 8 }; // 第一區的兩個貨櫃中間（走道那一格）
    // 大倉庫：南邊（貨架一排一排、木箱在貨架旁邊、堆高機、兩扇裝卸門）
    const wy = H - 20;
    const wx0 = gx + 10;
    const wx1 = Math.min(W - 6, wx0 + 46);
    building(ctx, wx0, wy, wx1, wy + 15, 'steel', [[wx0 + 10, wy], [wx0 + 11, wy], [wx0 + 12, wy], [wx0 + 30, wy], [wx0 + 31, wy], [wx0 + 32, wy]]);
    for (let x = wx0 + 3; x < wx1 - 2; x += 4) {
      prop(ctx, 'rack', x, wy + 4, 1, 8, 1);
      if (rng.float() < 0.75) addBox(ctx, x + 1, wy + 4 + rng.int(0, 7), weighted(rng, [['crate', 60], ['gunbox', 25], ['toolbox', 15]]));
    }
    prop(ctx, 'forklift', wx0 + 20, wy + 2, 2, 2);
    // 保全室（軍火櫃、醫療櫃、櫃子）：倉庫西邊
    const sx = 4;
    const sy = H - 16;
    building(ctx, sx, sy, sx + 10, sy + 8, 'brick', [[sx + 10, sy + 3], [sx + 10, sy + 4]]);
    prop(ctx, 'desk', sx + 3, sy + 2, 2, 1);
    for (const [x, y, k] of [[sx + 1, sy + 1, 'gunbox'], [sx + 1, sy + 2, 'gunbox'], [sx + 1, sy + 7, 'medbox'], [sx + 6, sy + 7, 'cabinet'], [sx + 8, sy + 1, 'cabinet']]) addBox(ctx, x, y, k);
    // 停著的貨車
    for (let i = 0; i < 2; i++) {
      const p = spot(ctx, rng.int(8, 18), TOP + 14 + i * 9, 7, 3, 1);
      if (p) prop(ctx, 'truck', p[0], p[1], 7, 3);
    }
    // 東北邊：一排貨櫃（大部分關著）
    for (let x = 62; x + 7 < W - 3; x += 9) {
      if (!ctx.free(x, 4, x + 6, 6)) continue;
      if (rng.float() < 0.3) {
        const b = building(ctx, x, 4, x + 6, 6, 'container', [[x, 5]]);
        b.color = rng.int(0, 3);
        addBox(ctx, x + 5, 5, weighted(rng, [['crate', 50], ['gunbox', 50]]));
      } else prop(ctx, 'ship', x, 4, 7, 3, rng.int(0, 3));
    }
  },
};

// 殭屍從地圖邊上出來的地方（每 3 格一個；鐵軌北邊的、南邊的分開）
export function edgeSources(map) {
  const north = [];
  const south = [];
  // 有圍牆的地方：邊上那一格是籬笆，放在圍牆裡面一格（翻牆進來的）
  const add = (x, y) => {
    for (let k = 0; k < 3; k++) {
      const nx = x + (x <= 1 ? k : x >= map.w - 2 ? -k : 0);
      const ny = y + (y <= 1 ? k : y >= map.h - 2 ? -k : 0);
      if (map.isSolid(nx, ny)) continue;
      (ny < TOP ? north : south).push({ x: nx, y: ny });
      return;
    }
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
