// 1.31.3 使用者（2026-11-26）：火車模式的白天、晚上看得到的不一樣
//   白天：外面全亮（沒有扇形、隔著牆也看得到，像從天上往下看）；室內（搜刮站、車站、殘骸的房子，火車的車廂）從外面看不到，
//         走進去那一間整間都看得到（火車整列算一間：人在車上，車廂裡都看得到；平車上面是開的，外面看得到）
//   晚上、隧道裡：照停電回合那樣（扇形，外面全黑；data/train.js 的 NIGHT）
//   畫面（render/renderer.js）、房主送給每個人的東西（net/host.js）都照這裡算
import { CARS, TOP, layOf } from '../data/train.js';
import { inTunnel } from './traindrive.js';
import { B } from './tiles.js';

// 白天多送的（隔著牆、在外面的）只送畫面附近的（畫面 40 × 22 格，鏡頭還會往滑鼠的方向偏）
export const DAY_SEND = { x: 32, y: 22 };

// 現在是不是白天：火車模式、不是晚上（開車的那一段跟著剛離開的那一站）、不在隧道裡
export function trainDay(world) {
  const T = world?.zm?.train;
  return Boolean(T) && !T.station?.night && !inTunnel(T);
}

const rect = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 }); // 連續座標：x0 ≤ x < x1、y0 ≤ y < y1
const within = (r, x, y) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
const cache = new WeakMap();

// 室內：{ inside 人站在這裡面就算在這一間, hide 從外面看不到的範圍（牆裡面）}
export function trainRooms(world) {
  const T = world?.zm?.train;
  if (!T) return [];
  const lay = layOf(world);
  const bs = T.lootMap?.buildings ?? [];
  const c = cache.get(world);
  if (c && c.lay === lay && c.bs === bs) return c.rooms;
  const end = CARS.loco.x1 + lay.fx + 1;
  const rows = [TOP + 1, TOP + 5]; // 車廂的牆是第 TOP、TOP + 5 行（窗戶在牆上），裡面是中間四行
  const rooms = [{
    inside: rect(CARS.living.x0, TOP, end, TOP + 6),
    hide: [
      rect(CARS.living.x0, rows[0], CARS.living.x1 + 1, rows[1]),
      ...lay.cars.map((k) => rect(k.x0, rows[0], k.x1 + 1, rows[1])),
      rect(CARS.tender.x0 + lay.fx, rows[0], end, rows[1]), // 煤水車的走道、駕駛室
    ],
  }];
  for (const b of bs) rooms.push({ inside: rect(b.x0, b.y0, b.x1 + 1, b.y1 + 1), hide: [rect(b.x0 + 1, b.y0 + 1, b.x1, b.y1)] });
  cache.set(world, { lay, bs, rooms });
  return rooms;
}

// ---------- 1.42.2 有隔間的房子（1.41.0：中央車站、渡輪站、有後場的店…）：一棟切成好幾間 ----------
//   審查（進度那邊）：之前一棟算一間，走進任何一間，整棟的殭屍都看得到
//   隔間的牆（地圖上的 B.WALL、B.WINDOW）和門（lootMap.doors，外牆、隔牆上的開口）把房子裡面切開，連在一起的格子是一間
//   mask：房子範圍（含牆）每一格屬於哪幾間（第 r 間 = 第 r 個位元）：那一間的格子，和挨著它的牆、門（8 個方向）
//     站在 A 格看 B 格：兩格的 mask 有同一間就看得到（站在門口：兩邊都看得到；牆挨著自己這一間的看得到）
//   只有一間（沒有隔間）、超過 30 間：mask 是 null，照以前整棟一間
const MAX_ROOMS = 30;
const sightCache = new WeakMap();

function splitBuilding(world, b, doors) {
  const map = world.map;
  if (!map) return null;
  const W = b.x1 - b.x0 + 1;
  const H = b.y1 - b.y0 + 1;
  const room = new Int16Array(W * H).fill(-1);
  const at = (x, y) => (y - b.y0) * W + (x - b.x0);
  const open = (x, y) => {
    if (x <= b.x0 || x >= b.x1 || y <= b.y0 || y >= b.y1) return false; // 外牆
    const k = map.getBlock(x, y);
    return k !== B.WALL && k !== B.WINDOW && !doors.has(y * map.w + x);
  };
  let n = 0;
  for (let y = b.y0 + 1; y < b.y1; y++) {
    for (let x = b.x0 + 1; x < b.x1; x++) {
      if (room[at(x, y)] >= 0 || !open(x, y)) continue;
      if (n >= MAX_ROOMS) return null;
      const q = [[x, y]];
      room[at(x, y)] = n;
      while (q.length) {
        const [cx, cy] = q.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!open(nx, ny) || room[at(nx, ny)] >= 0) continue;
          room[at(nx, ny)] = n;
          q.push([nx, ny]);
        }
      }
      n++;
    }
  }
  if (n <= 1) return null;
  const mask = new Int32Array(W * H);
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      const r = room[at(x, y)];
      if (r >= 0) {
        mask[at(x, y)] |= 1 << r;
        continue;
      }
      // 牆、門：挨著哪幾間（8 個方向）
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < b.x0 || nx > b.x1 || ny < b.y0 || ny > b.y1) continue;
        const s = room[at(nx, ny)];
        if (s >= 0) mask[at(x, y)] |= 1 << s;
      }
    }
  }
  return { mask, W, n, hidden: new Map() };
}

// 這個世界的室內（快取）：train 火車那一間、bs 每一棟 { inside 整棟（含牆）, hide 牆裡面, split 有隔間的 mask }
function sight(world) {
  const rooms = trainRooms(world);
  const c = sightCache.get(world);
  if (c && c.rooms === rooms) return c;
  const L = world.zm.train.lootMap;
  const doors = new Set((L?.doors ?? []).map(([x, y]) => y * (world.map?.w ?? 0) + x));
  const bs = (L?.buildings ?? []).map((b, i) => ({ ...rooms[i + 1], b, split: splitBuilding(world, b, doors) }));
  const out = { rooms, train: rooms[0], bs };
  sightCache.set(world, out);
  return out;
}

const maskAt = (B0, x, y) => {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  if (fx < B0.b.x0 || fx > B0.b.x1 || fy < B0.b.y0 || fy > B0.b.y1) return 0;
  return B0.split.mask[(fy - B0.b.y0) * B0.split.W + (fx - B0.b.x0)];
};

// 有隔間的房子：站在 mask vm 的格子，看不到的格子合成幾個長方形（一行一行接起來，上下一樣寬的併在一起）
function splitHidden(B0, vm) {
  const S = B0.split;
  let list = S.hidden.get(vm);
  if (list) return list;
  list = [];
  let prev = new Map(); // 上一行的長方形：「x0,x1」→ 長方形
  for (let y = B0.b.y0 + 1; y < B0.b.y1; y++) {
    const cur = new Map();
    let x = B0.b.x0 + 1;
    while (x < B0.b.x1) {
      if (S.mask[(y - B0.b.y0) * S.W + (x - B0.b.x0)] & vm) {
        x++;
        continue;
      }
      let e = x;
      while (e < B0.b.x1 && !(S.mask[(y - B0.b.y0) * S.W + (e - B0.b.x0)] & vm)) e++;
      const key = `${x},${e}`;
      const r = prev.get(key);
      if (r) {
        r.y1 = y + 1;
        cur.set(key, r);
      } else {
        const nr = rect(x, y, e, y + 1);
        list.push(nr);
        cur.set(key, nr);
      }
      x = e;
    }
    prev = cur;
  }
  S.hidden.set(vm, list);
  return list;
}

// 白天：站在 (vx, vy) 看不看得到 (x, y)：外面看得到；室內要人在同一間
export function daySees(world, vx, vy, x, y) {
  if (!world?.zm?.train) return true;
  const S = sight(world);
  if (S.train.hide.some((h) => within(h, x, y))) return within(S.train.inside, vx, vy);
  for (const B0 of S.bs) {
    if (!B0.hide.some((h) => within(h, x, y))) continue;
    if (!within(B0.inside, vx, vy)) return false;
    return !B0.split || (maskAt(B0, x, y) & maskAt(B0, vx, vy)) !== 0; // 1.42.2 有隔間：要在同一間
  }
  return true;
}

// 白天：站在 (vx, vy) 看不到的範圍（畫面蓋暗）：不是自己那一間的室內
export function hiddenRects(world, vx, vy) {
  if (!world?.zm?.train) return [];
  const S = sight(world);
  const out = [];
  if (!within(S.train.inside, vx, vy)) out.push(...S.train.hide);
  for (const B0 of S.bs) {
    if (!within(B0.inside, vx, vy)) out.push(...B0.hide);
    else if (B0.split) out.push(...splitHidden(B0, maskAt(B0, vx, vy))); // 1.42.2 有隔間：別間蓋暗
  }
  return out;
}

// 房主：白天要不要把 e 送給站在 v 的人（看得到、在畫面附近）
export function daySend(world, v, e) {
  return Math.abs(e.x - v.x) <= DAY_SEND.x && Math.abs(e.y - v.y) <= DAY_SEND.y && daySees(world, v.x, v.y, e.x, e.y);
}
