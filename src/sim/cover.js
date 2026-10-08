import { B, BULLETPROOF } from './tiles.js';
import { castRayMask } from './visibility.js';

// 沙袋掩體：
//   躲在沙袋後面（own 格內）往外開槍：子彈從自己的沙袋上面飛過去
//   打到別人的沙袋：子彈被擋下來，沙袋扣耐久（扣到一半變成破的樣子，扣完就沒了）
//   對方也躲在沙袋後面：準心要瞄在他身上（只有玩家），子彈才會越過他的沙袋。敵人不會這招，只能打爛沙袋、繞過去或丟手榴彈
export const SANDBAG = { hp: 400, own: 1.6, behind: 1.7, blast: 260 };

export function isBarrier(b) {
  return b === B.BARRIER || b === B.BARRIER_DMG;
}

// 子彈打到這格沙袋：要不要飛過去
export function passesBarrier(world, b, tx, ty) {
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  if (Number.isFinite(b.ox) && Math.hypot(b.ox - cx, b.oy - cy) <= SANDBAG.own) return true; // 開槍的人自己的掩體
  if (b.aim) {
    // 玩家的準心瞄在沙袋後面的人身上
    for (const o of world.entities) {
      if (o.dead || o.hp === undefined || o.id === b.shooter) continue;
      if (Math.hypot(o.x - b.aim.x, o.y - b.aim.y) > (o.radius ?? 0.35) + 0.35) continue;
      if (Math.hypot(o.x - cx, o.y - cy) <= SANDBAG.behind) return true;
    }
  }
  return false;
}

// 沙袋扣耐久：一半以下變成破的樣子，扣完就沒了（地圖的改動會送給連線的人）
export function damageBarrier(world, tx, ty, amount) {
  const map = world.map;
  const b = map.getBlock(tx, ty);
  if (!isBarrier(b) || !(amount > 0)) return;
  world.barrierHp ??= new Map();
  const i = ty * map.w + tx;
  const hp = (world.barrierHp.get(i) ?? SANDBAG.hp) - amount;
  if (hp <= 0) {
    world.barrierHp.delete(i);
    map.setBlock(tx, ty, B.NONE);
    world.events.push({ type: 'barrierBreak', x: tx + 0.5, y: ty + 0.5 });
    return;
  }
  world.barrierHp.set(i, hp);
  if (b === B.BARRIER && hp <= SANDBAG.hp / 2) map.setBlock(tx, ty, B.BARRIER_DMG);
}

// 射線離開這一格的距離
function tileExit(x, y, dx, dy, tx, ty) {
  const ex = dx > 0 ? (tx + 1 - x) / dx : dx < 0 ? (tx - x) / dx : Infinity;
  const ey = dy > 0 ? (ty + 1 - y) / dy : dy < 0 ? (ty - y) / dy : Infinity;
  return Math.min(ex, ey);
}

// 子彈這一步會打到什麼：飛過可以飛過去的沙袋，回傳 { hit, dist, tx, ty, barrier }
const ray = { hit: false, dist: 0, tx: 0, ty: 0 };
export function bulletRay(world, b, step) {
  let ox = b.x;
  let oy = b.y;
  let went = 0;
  for (let n = 0; n < 6; n++) {
    const w = castRayMask(world.map, BULLETPROOF, ox, oy, b.dx, b.dy, step - went, ray);
    if (!w.hit) return { hit: false, dist: step };
    const at = went + w.dist;
    const block = world.map.getBlock(w.tx, w.ty);
    if (!isBarrier(block)) return { hit: true, dist: at, tx: w.tx, ty: w.ty, barrier: false };
    if (!passesBarrier(world, b, w.tx, w.ty)) return { hit: true, dist: at, tx: w.tx, ty: w.ty, barrier: true };
    // 飛過這一格沙袋，從另一邊繼續找
    const exit = tileExit(b.x, b.y, b.dx, b.dy, w.tx, w.ty) + 1e-4;
    if (exit >= step) return { hit: false, dist: step };
    went = exit;
    ox = b.x + b.dx * exit;
    oy = b.y + b.dy * exit;
  }
  return { hit: false, dist: step };
}

// 他躲在沙袋後面嗎：從 e 打過去（自己的沙袋不算），先打到他身邊的沙袋
export function coveredFrom(world, e, t) {
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  if (d < 0.5) return false;
  const b = { x: e.x, y: e.y, dx: (t.x - e.x) / d, dy: (t.y - e.y) / d, ox: e.x, oy: e.y, aim: null, shooter: e.id };
  const r = bulletRay(world, b, d);
  if (!r.hit || !r.barrier) return false;
  return Math.hypot(t.x - (r.tx + 0.5), t.y - (r.ty + 0.5)) <= SANDBAG.behind;
}

// 地圖上多放一些沙袋掩體（短的一排或 L 形，2～3 格）：放在空地上，周圍一圈要空的（不會擋路）；
// 不放在室內、水、鐵軌、橋上；離 avoid 裡的點（出生點、撤離點）至少 7 格。用另外的亂數，原本的地圖不受影響
const SHAPES = [
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [0, 1], [0, 2]],
  [[0, 0], [1, 0], [0, 1]],
  [[0, 0], [1, 0], [1, 1]],
  [[0, 0], [1, 0]],
  [[0, 0], [0, 1]],
];
const BAD_FLOOR = new Set([3, 5, 6, 7]); // 木地板（室內）、淺水、鐵軌、木板橋
// near：敵人站的位置（離 2.5 格以上，不要把人圍起來）
export function sandbagNests(map, rng, count, avoid = [], near = [], maxW = map.w) {
  let placed = 0;
  for (let tries = 0; tries < count * 60 && placed < count; tries++) {
    const x = rng.int(4, maxW - 6);
    const y = rng.int(4, map.h - 6);
    if (avoid.some((p) => Math.hypot(p.x - x, p.y - y) < 7)) continue;
    if (near.some((p) => Math.hypot(p.x - x, p.y - y) < 4)) continue;
    const shape = SHAPES[rng.int(0, SHAPES.length - 1)];
    const cells = shape.map(([dx, dy]) => [x + dx, y + dy]);
    let ok = true;
    for (const [cx, cy] of cells) {
      if (map.getBlock(cx, cy) !== B.NONE || BAD_FLOOR.has(map.getFloor(cx, cy))) ok = false;
    }
    if (!ok) continue;
    // 周圍兩圈：不能有擋路的東西（牆、門、樹、岩石…），免得把通道堵住
    for (const [cx, cy] of cells) {
      for (let dy = -2; dy <= 2 && ok; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (cells.some(([qx, qy]) => qx === cx + dx && qy === cy + dy)) continue;
          const b = map.getBlock(cx + dx, cy + dy);
          if (b !== B.NONE && b !== B.BUSH) {
            ok = false;
            break;
          }
        }
      }
    }
    if (!ok) continue;
    for (const [cx, cy] of cells) map.setBlock(cx, cy, B.BARRIER);
    placed++;
  }
  return placed;
}
