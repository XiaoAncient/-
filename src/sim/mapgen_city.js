import { sandbagNests } from './cover.js';
import { GameMap } from './map.js';
import { F, B } from './tiles.js';
import { Rng, fbm, hash2 } from './rng.js';
import { TEMPLATES, stampTemplate } from './templates.js';
import { CITY_SPAWNS, CITY_EXTRACTS } from '../data/raid_city.js';

export const CITY_W = 220;
export const CITY_H = 220;

// 第三張地圖：市區（220 × 220 格，1 格 = 1 公尺）。被封鎖的城市，最難、好東西最多。
// 棋盤式的大街（縱橫各 4 條，柏油路＋人行道），中間 3 × 3 個街區，外圍一圈封鎖圍牆，南邊是河。
//
//   北：商業區（百貨公司、銀行、銀樓）、公司大樓　西北：大學（教學大樓、圖書館、餐廳）
//   中：中央公園　西：住宅區（公寓、民宅、便利商店）、商店街（槍械店、辦公室、加油站）
//   東北：醫院　東：精神病院（圍牆裡的庭院）　南：警察局、捷運站　最東邊：工業區（倉庫、貨櫃場、停車場）
//   南邊的河：大橋（常駐撤離）、碼頭（船）
// 大樓（教學大樓、百貨公司、公司大樓、醫院、警察局、精神病院）這一版只有外殼（屋頂），還進不去；
// 室內畫在地圖旁邊、從門口按 E 進去（下一版）。shells 記著每一棟的位置

const ROADS = [30, 80, 130, 180]; // 大街的中線（縱、橫都一樣）：柏油路是中線 -3～+2，兩邊各一格人行道
const RIVER = 203; // 河岸（這一列以南是河）

export function generateCity(seed) {
  const W = CITY_W;
  const H = CITY_H;
  const map = new GameMap(W, H);
  const keepClear = new Uint8Array(W * H);
  const green = new Uint8Array(W * H); // 長樹、灌木的地方：0 空地（很少）、1 公園、2 校園和庭院（稀疏）
  const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const clear = (x, y) => {
    if (inMap(x, y)) keepClear[y * W + x] = 1;
  };
  const clearRect = (x, y, w, h, margin) => {
    for (let yy = y - margin; yy < y + h + margin; yy++) for (let xx = x - margin; xx < x + w + margin; xx++) clear(xx, yy);
  };
  const clearDisc = (cx, cy, r) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) clear(x, y);
    }
  };
  const pave = (x, y, w, h, floor) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (inMap(xx, yy)) map.setFloor(xx, yy, floor);
  };
  const setGreen = (x, y, w, h, v) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (inMap(xx, yy)) green[yy * W + xx] = v;
  };
  const landmarks = [];

  // 1) 地面：沒人整理的空地（草和泥土）
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) map.setFloor(x, y, fbm(x / 8, y / 8, seed + 301) > 0.56 ? F.DIRT : F.GRASS);
  }

  // 2) 河：南邊一整條，靠岸三格是淺水，再過去是深水（過不去）
  for (let y = RIVER; y < H; y++) {
    for (let x = 0; x < W; x++) {
      map.setFloor(x, y, F.WATER);
      if (y >= RIVER + 3) map.setBlock(x, y, B.DEEP);
      clear(x, y);
    }
  }

  // 3) 封鎖圍牆：東、西、北三邊；北邊、西邊各有一個缺口（撤離點）
  for (let y = 0; y < RIVER; y++) {
    for (const x of [0, 1, W - 2, W - 1]) if (!(x < 2 && y >= 127 && y <= 132)) map.setBlock(x, y, B.WALL);
  }
  for (let x = 0; x < W; x++) for (const y of [0, 1]) if (!(x >= 127 && x <= 132)) map.setBlock(x, y, B.WALL);

  // 4) 大街：柏油路＋人行道。南北向的 x=80 那一條過河變成大橋，x=130 往北出圍牆，y=130 往西出圍牆
  const isRoad = (v) => ROADS.some((c) => v >= c - 3 && v <= c + 2);
  const isWalk = (v) => ROADS.some((c) => v === c - 4 || v === c + 3);
  for (let y = 2; y < RIVER; y++) {
    for (let x = 2; x < W - 2; x++) {
      if (isRoad(x) || isRoad(y)) {
        map.setFloor(x, y, F.ASPHALT);
        clear(x, y);
      } else if (isWalk(x) || isWalk(y)) {
        map.setFloor(x, y, F.CONCRETE);
        clear(x, y);
      }
    }
  }
  for (let y = 0; y < 2; y++) for (let x = 127; x <= 132; x++) map.setFloor(x, y, F.ASPHALT);
  for (let x = 0; x < 2; x++) for (let y = 127; y <= 132; y++) map.setFloor(x, y, F.ASPHALT);
  // 大橋：路面接著柏油路，兩邊是欄杆
  for (let y = RIVER; y < H; y++) {
    for (let x = 77; x <= 82; x++) {
      map.setFloor(x, y, F.ASPHALT);
      map.setBlock(x, y, B.NONE);
    }
    map.setBlock(76, y, B.FENCE);
    map.setBlock(83, y, B.FENCE);
  }
  landmarks.push({ name: '大橋', x: 80, y: 210 });

  // 5) 各區的地面：廣場、停車場鋪水泥；公園、校園、庭院長草
  pave(86, 59, 40, 17, F.CONCRETE); // 商業區前面的廣場
  pave(134, 34, 42, 42, F.CONCRETE); // 公司大樓的廣場
  pave(134, 84, 42, 42, F.CONCRETE); // 醫院、停車場
  pave(84, 134, 42, 42, F.CONCRETE); // 警察局、捷運站
  pave(184, 34, 33, 142, F.CONCRETE); // 工業區
  pave(186, 158, 30, 18, F.GRAVEL);
  pave(34, 34, 42, 42, F.GRASS); // 大學
  setGreen(34, 34, 42, 42, 2);
  pave(84, 84, 42, 42, F.GRASS); // 中央公園
  setGreen(84, 84, 42, 42, 1);
  pave(138, 138, 36, 36, F.GRASS); // 精神病院的庭院
  setGreen(138, 138, 36, 36, 2);
  pave(184, 186, 22, 17, F.CONCRETE); // 碼頭
  // 碼頭的木棧橋：伸進河裡（船停在最前面）
  for (let y = RIVER - 1; y <= 210; y++) {
    for (let x = 194; x <= 198; x++) {
      map.setFloor(x, y, F.PLANK);
      map.setBlock(x, y, B.NONE);
      clear(x, y);
    }
  }
  landmarks.push({ name: '碼頭', x: 196, y: 196 });

  // 6) 建築
  const buildings = [];
  const shells = [];
  const locks = [];
  const place = (name, x, y, rot = 0, label) => {
    const fp = stampTemplate(map, TEMPLATES[name], x, y, rot);
    clearRect(fp.x, fp.y, fp.w, fp.h, 2);
    buildings.push({ name, label, ...fp });
    for (let yy = fp.y; yy < fp.y + fp.h; yy++) {
      for (let xx = fp.x; xx < fp.x + fp.w; xx++) if (map.getBlock(xx, yy) === B.LOCKED) locks.push({ x: xx, y: yy, lock: TEMPLATES[name].lock });
    }
    return fp;
  };
  // 大樓：這一版只有外殼（屋頂）
  const shell = (name, label, x, y, w, h) => {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        map.setFloor(xx, yy, F.CONCRETE);
        map.setBlock(xx, yy, B.ROOF);
      }
    }
    clearRect(x, y, w, h, 2);
    const s = { name, label, x, y, w, h };
    shells.push(s);
    buildings.push(s);
    landmarks.push({ name: label, x: x + w / 2, y: y + h / 2 });
  };
  shell('teaching', '大學教學大樓', 40, 37, 26, 16);
  shell('mall', '百貨公司', 86, 36, 32, 22);
  shell('tower', '公司大樓', 139, 37, 30, 24);
  shell('hospital', '醫院', 140, 88, 30, 22);
  shell('police', '警察局', 88, 137, 20, 15);
  shell('psych', '精神病院', 145, 143, 24, 18);

  // 大學：圖書館、學生餐廳、工具間
  place('library', 37, 57, 0, '大學圖書館');
  place('canteen', 60, 57, 0, '學生餐廳');
  place('shed', 62, 68, 0, '工具間');
  landmarks.push({ name: '大學', x: 55, y: 66 });
  // 商業區：銀行、銀樓
  place('bank', 86, 61, 0, '銀行');
  place('jewelry', 107, 63, 0, '銀樓');
  landmarks.push({ name: '商業區', x: 106, y: 74 });
  place('checkpoint', 150, 66, 0, '大樓警衛亭');
  // 住宅區：公寓、民宅、便利商店、餐廳
  place('apartment', 36, 85, 0, '公寓');
  place('apartment', 56, 85, 0, '公寓');
  place('store', 36, 101, 0, '便利商店');
  place('house', 54, 100, 0, '民宅');
  place('restaurant', 36, 114, 0, '餐廳');
  place('house', 56, 114, 0, '民宅');
  landmarks.push({ name: '住宅區', x: 55, y: 112 });
  // 商店街：槍械店、餐廳、便利商店、辦公室、加油站、民宅
  place('gunshop', 36, 135, 0, '槍械店');
  place('restaurant', 52, 135, 0, '餐廳');
  place('store', 36, 149, 0, '便利商店');
  place('office', 52, 149, 0, '辦公室');
  pave(36, 163, 23, 13, F.CONCRETE);
  place('gasshop', 38, 166, 0, '加油站');
  place('house', 61, 164, 0, '民宅');
  landmarks.push({ name: '商店街', x: 52, y: 160 });
  // 警察局的院子（圍籬，南邊有大門）、捷運站
  for (let x = 85; x <= 110; x++) {
    for (const y of [134, 154]) if (!(y === 154 && x >= 96 && x <= 99)) map.setBlock(x, y, B.FENCE);
  }
  for (let y = 134; y <= 154; y++) for (const x of [85, 110]) map.setBlock(x, y, B.FENCE);
  place('station_city', 91, 160, 0, '捷運站');
  // 精神病院：圍牆圍著庭院，北邊、西邊各一個大門
  for (let i = 137; i <= 173; i++) {
    if (!(i >= 154 && i <= 157)) {
      map.setBlock(i, 137, B.WALL);
      map.setBlock(137, i, B.WALL);
    }
    map.setBlock(i, 173, B.WALL);
    map.setBlock(173, i, B.WALL);
  }
  place('shed', 140, 164, 0, '庭院的工具間');
  // 工業區：倉庫、貨櫃場、停車場
  place('warehouse', 190, 36, 0, '倉庫');
  place('warehouse', 190, 86, 0, '倉庫');
  place('warehouse', 192, 136, 0, '倉庫');
  place('shed', 186, 150, 0, '工具間');
  place('shed', 208, 150, 0, '工具間');
  landmarks.push({ name: '貨櫃場', x: 200, y: 62 }, { name: '工業區', x: 200, y: 110 });
  // 外圍：西邊的民宅、北邊的加油站和倉庫、南邊河岸
  place('house', 8, 36, 0, '民宅');
  place('house', 8, 86, 0, '民宅');
  place('house', 8, 140, 0, '民宅');
  place('shed', 12, 160, 0, '工具間');
  place('house', 40, 10, 0, '民宅');
  pave(88, 8, 20, 14, F.CONCRETE);
  place('gasshop', 92, 12, 0, '加油站');
  place('warehouse', 190, 8, 0, '倉庫');
  place('checkpoint', 134, 6, 0, '北邊檢查哨');
  place('shed', 40, 188, 0, '工具間');
  place('house', 100, 186, 0, '民宅');
  place('checkpoint', 84, 197, 0, '大橋檢查哨');
  place('shed', 186, 186, 0, '碼頭的倉庫');
  place('busstop', 20, 70, 0, '公車亭');
  place('busstop', 152, 21, 0, '公車亭');

  // 7) 掩體：貨櫃（一排一排的長方塊）、停車場和街上的廢車、路障
  const fill = (x, y, w, h, b) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (map.getBlock(xx, yy) === B.NONE) map.setBlock(xx, yy, b);
  };
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      if (hash2(row, col, seed + 311) < 0.2) continue; // 有的位置空著（每局不一樣）
      fill(187 + col * 7, 51 + row * 6, 5, 2, B.WRECK);
    }
  }
  const blockNpcs = [];
  const roadblocks = [];
  const roadblock = (x, y, rot, skill) => {
    place('roadblock', x, y, rot, '路障');
    roadblocks.push({ x: x + 5, y: y + 5 });
    if (rot === 0) {
      blockNpcs.push({ x: x + 4.5, y: y - 0.5, angle: Math.PI / 2, guard: true, skill });
      blockNpcs.push({ x: x + 8.5, y: y + 4.5 });
    } else {
      blockNpcs.push({ x: x + 0.5, y: y + 4.5, angle: 0, guard: true, skill });
      blockNpcs.push({ x: x + 4.5, y: y + 8.5 });
    }
  };
  roadblock(60, 78, 0); // 大學、住宅區之間
  roadblock(150, 128, 0, 'strong'); // 醫院、精神病院之間
  roadblock(128, 100, 1); // 公園、醫院之間
  roadblock(78, 150, 1); // 商店街、警察局之間
  const wreck = (x, y, horiz) => {
    const w = horiz ? 3 : 2;
    const h = horiz ? 2 : 3;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (!inMap(xx, yy) || map.getBlock(xx, yy) !== B.NONE) return;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) map.setBlock(xx, yy, B.WRECK);
  };
  // 街上的廢車：靠著某一邊的車道（另一邊一定走得過去），路口、路障旁邊不放
  const nearCross = (v) => ROADS.some((c) => Math.abs(v - c) < 8);
  const nearBlock = (x, y) => roadblocks.some((r) => Math.hypot(r.x - x, r.y - y) < 12);
  for (const c of ROADS) {
    for (let t = 6; t < W - 6; t += 6) {
      const h = hash2(c, t, seed + 321);
      if (h > 0.45 || nearCross(t)) continue;
      const lane = hash2(t, c, seed + 322) < 0.5 ? c - 3 : c + 1;
      if (!nearBlock(t, c) && t < RIVER - 3) wreck(t, lane, true); // 東西向的路
      if (!nearBlock(c, t) && t < RIVER - 3) wreck(lane, t, false); // 南北向的路
    }
  }
  // 停車場：醫院前面、工業區
  for (const [x0, y0, x1, y1] of [[137, 113, 173, 124], [187, 101, 214, 123], [188, 160, 214, 174]]) {
    for (let y = y0; y <= y1 - 1; y += 4) {
      for (let x = x0; x <= x1 - 2; x += 5) if (hash2(x, y, seed + 331) < 0.55) wreck(x, y, hash2(y, x, seed + 332) < 0.5);
    }
  }

  // 北邊加油站的油槍旁邊停一台（不擋門口）
  wreck(102, 13, false);
  wreck(50, 167, false);

  // 出生點周圍、撤離點周圍留空地
  for (const s of CITY_SPAWNS) clearDisc(s.x, s.y, 5);
  for (const e of CITY_EXTRACTS) clearDisc(e.x, e.y, 3);

  // 8) 樹、灌木：公園很多、校園和庭院稀疏、其他空地偶爾一棵；人行道上隔一段有行道樹
  for (let y = 2; y < RIVER; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      if (keepClear[i] || map.block[i] !== B.NONE || map.floor[i] === F.WATER || map.floor[i] === F.CONCRETE || map.floor[i] === F.ASPHALT) continue;
      const g = green[i];
      const density = g === 1 ? 0.13 : g === 2 ? 0.04 : 0.012;
      const bushy = g === 1 ? 0.1 : g === 2 ? 0.07 : 0.03;
      const r = hash2(x, y, seed + 341);
      if (r < density) map.setBlock(x, y, B.TREE);
      else if (r < density + bushy) map.setBlock(x, y, B.BUSH);
    }
  }
  for (const c of ROADS) {
    for (let t = 4; t < RIVER - 2; t += 7) {
      if (nearCross(t)) continue;
      for (const [x, y] of [[t, c - 4], [t, c + 3], [c - 4, t], [c + 3, t]]) {
        if (inMap(x, y) && map.getBlock(x, y) === B.NONE && hash2(x, y, seed + 351) < 0.35 && !buildings.some((b) => x >= b.x - 2 && x < b.x + b.w + 2 && y >= b.y - 2 && y < b.y + b.h + 2)) map.setBlock(x, y, B.TREE);
      }
    }
  }
  // 中央公園：中間的廣場和兩條步道、東北角的池塘
  for (let y = 84; y < 126; y++) {
    for (let x = 84; x < 126; x++) {
      const path = (x >= 103 && x <= 106) || (y >= 103 && y <= 106) || Math.hypot(x + 0.5 - 104.5, y + 0.5 - 104.5) < 6;
      const pond = ((x + 0.5 - 115) / 7) ** 2 + ((y + 0.5 - 93) / 5) ** 2;
      if (path) {
        map.setFloor(x, y, F.CONCRETE);
        map.setBlock(x, y, B.NONE);
      } else if (pond < 1) {
        map.setFloor(x, y, F.WATER);
        map.setBlock(x, y, pond < 0.35 ? B.DEEP : B.NONE);
      }
    }
  }
  for (let y = 103; y <= 106; y++) for (let x = 103; x <= 106; x++) if (Math.hypot(x + 0.5 - 104.5, y + 0.5 - 104.5) < 1.6) map.setFloor(x, y, F.WATER); // 噴水池
  landmarks.push({ name: '中央公園', x: 98, y: 116 });

  // 9) 野外藏匿點：牆角、圍籬邊、廢車旁邊的垃圾堆（只放在走得到的地方）
  const stashes = [];
  const reach = new Uint8Array(W * H);
  const walk = (x, y) => map.inBounds(x, y) && (!map.isSolid(x, y) || map.getBlock(x, y) === B.DOOR);
  const queue = [[8, 8]];
  reach[8 * W + 8] = 1;
  while (queue.length) {
    const [x, y] = queue.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!walk(nx, ny) || reach[ny * W + nx]) continue;
      reach[ny * W + nx] = 1;
      queue.push([nx, ny]);
    }
  }
  const inside = (x, y) => buildings.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  const cover = new Set([B.WALL, B.ROOF, B.FENCE, B.WRECK, B.TREE]);
  for (let gy = 6; gy < RIVER - 4; gy += 9) {
    for (let gx = 6; gx < W - 6; gx += 9) {
      if (hash2(gx, gy, seed + 361) > 0.7) continue;
      const x = gx + Math.floor((hash2(gx, gy, seed + 362) - 0.5) * 9);
      const y = gy + Math.floor((hash2(gx, gy, seed + 363) - 0.5) * 9);
      if (!inMap(x, y) || map.getBlock(x, y) !== B.NONE || !reach[y * W + x] || inside(x, y)) continue;
      const f = map.getFloor(x, y);
      if (f === F.ASPHALT || f === F.WATER || f === F.PLANK) continue;
      if (CITY_SPAWNS.some((s) => Math.hypot(s.x - x, s.y - y) < 8)) continue;
      let walls = 0;
      let open = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (cover.has(map.getBlock(x + dx, y + dy))) walls++;
        if (!map.isSolid(x + dx, y + dy)) open++;
      }
      if (walls < 1 || open < 2) continue;
      map.setBlock(x, y, B.STASH);
      stashes.push({ x, y });
    }
  }

  // 10) 敵人（種類、數值在 data/enemies.js）
  const findOpen = (x, y) => {
    for (let r = 0; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = Math.floor(x) + dx;
          const ty = Math.floor(y) + dy;
          if (map.isSolid(tx, ty) || map.getBlock(tx, ty) === B.BUSH || map.getFloor(tx, ty) === F.WATER || !reach[ty * W + tx]) continue;
          return { x: tx + 0.5, y: ty + 0.5 };
        }
      }
    }
    return { x, y };
  };
  const rng = new Rng((seed ^ 0x51ed270b) >>> 0);
  const npcSpawns = [];
  const add = (type, x, y, extra = {}) => npcSpawns.push({ ...findOpen(x, y), angle: rng.range(-Math.PI, Math.PI), type, ...extra });
  // 拾荒者：每一區都有
  for (const [x, y] of [
    [50, 57], [66, 74], [45, 74], [58, 34], // 大學
    [90, 76], [118, 62], [122, 40], [80, 46], // 商業區
    [40, 98], [54, 98], [68, 102], [44, 112], [64, 124], // 住宅區
    [95, 95], [116, 102], [100, 120], [88, 112], // 中央公園
    [144, 120], [166, 122], [176, 100], // 醫院前面
    [42, 146], [60, 147], [50, 162], [66, 176], // 商店街
    [92, 158], [116, 158], [112, 176], // 捷運站
    [142, 140], [170, 168], [160, 168], // 精神病院的庭院
    [188, 48], [212, 60], [200, 74], [188, 112], [198, 124], [188, 132], [192, 186], [196, 34], // 工業區（離出生點至少 24 格）
    [22, 34], [16, 98], [14, 152], [24, 166], // 西邊
    [40, 22], [96, 24], [168, 16], // 北邊
    [40, 184], [96, 192], [160, 196], [190, 196], // 河岸
  ]) add('scav', x + 0.5, y + 0.5);
  // 哨兵：銀行門口、槍械店、捷運站入口、北邊檢查哨
  add('scav', 95.5, 76.5, { angle: Math.PI / 2, guard: true, skill: 'strong' });
  add('scav', 41.5, 146.5, { angle: Math.PI / 2, guard: true, skill: 'strong' });
  add('scav', 102.5, 174.5, { angle: Math.PI / 2, guard: true });
  add('scav', 136.5, 12.5, { angle: Math.PI / 2, guard: true });
  for (const n of blockNpcs) npcSpawns.push({ ...n, ...findOpen(n.x, n.y), angle: n.angle ?? rng.range(-Math.PI, Math.PI) });
  // 傭兵：公司大樓的廣場、醫院、警察局的院子、貨櫃場、銀行
  add('merc', 145.5, 68.5);
  add('merc', 162.5, 70.5);
  add('merc', 154.5, 72.5, { angle: Math.PI / 2, guard: true });
  add('merc', 150.5, 115.5);
  add('merc', 164.5, 114.5, { angle: Math.PI / 2, guard: true });
  add('merc', 94.5, 156.5, { angle: Math.PI / 2, guard: true });
  add('merc', 104.5, 155.5);
  add('merc', 196.5, 66.5);
  add('merc', 206.5, 72.5);
  add('merc', 100.5, 70.5);
  // 野狗：中央公園、貨櫃場
  [[96, 98, 3], [200, 58, 2]].forEach(([x, y, n], k) => {
    for (let i = 0; i < n; i++) add('dog', x + (i % 2) * 1.5, y + Math.floor(i / 2) * 1.5, { pack: k + 1 });
  });

  const s = CITY_SPAWNS[new Rng((seed + 9) >>> 0).int(0, CITY_SPAWNS.length - 1)];
  // 空地上多放一些沙袋掩體（用另外的亂數）
  sandbagNests(map, new Rng((seed + 777) >>> 0), 30, [...CITY_SPAWNS, ...CITY_EXTRACTS], npcSpawns);
  return { map, spawn: findOpen(s.x, s.y), npcSpawns, buildings, landmarks, stashes, locks, shells };
}
