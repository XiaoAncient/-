// 1.31.3 使用者（2026-11-26）：火車模式的白天、晚上看得到的不一樣
//   白天：外面全亮（沒有扇形、隔著牆也看得到，像從天上往下看）；室內（搜刮站、車站、殘骸的房子，火車的車廂）從外面看不到，
//         走進去那一間整間都看得到（火車整列算一間：人在車上，車廂裡都看得到；平車上面是開的，外面看得到）
//   晚上、隧道裡：照停電回合那樣（扇形，外面全黑；data/train.js 的 NIGHT）
//   畫面（render/renderer.js）、房主送給每個人的東西（net/host.js）都照這裡算
import { CARS, TOP, layOf } from '../data/train.js';
import { inTunnel } from './traindrive.js';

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

// 白天：站在 (vx, vy) 看不看得到 (x, y)：外面看得到；室內要人在同一間
export function daySees(world, vx, vy, x, y) {
  for (const r of trainRooms(world)) if (r.hide.some((h) => within(h, x, y))) return within(r.inside, vx, vy);
  return true;
}

// 白天：站在 (vx, vy) 看不到的範圍（畫面蓋暗）：不是自己那一間的室內
export function hiddenRects(world, vx, vy) {
  const out = [];
  for (const r of trainRooms(world)) if (!within(r.inside, vx, vy)) out.push(...r.hide);
  return out;
}

// 房主：白天要不要把 e 送給站在 v 的人（看得到、在畫面附近）
export function daySend(world, v, e) {
  return Math.abs(e.x - v.x) <= DAY_SEND.x && Math.abs(e.y - v.y) <= DAY_SEND.y && daySees(world, v.x, v.y, e.x, e.y);
}
