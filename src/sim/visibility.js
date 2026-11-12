import { CIRCLE_R, OPAQUE, B } from './tiles.js';

// 射線計算（純邏輯，不碰畫面）。
// 玩家的視野遮罩、NPC 的視覺、子彈、聲音傳遞都用這一套，規則才會一致。

const EPS = 1e-4;
const TAU = Math.PI * 2;
const scratch = { dist: 0, tx: 0, ty: 0, hit: false };

// 掩護：蹲在沙包旁邊（1.5 格內），看的人又在 4 格外、視線剛好經過那個沙包，就看不到他。
// 沙包本來看得過去（只擋子彈），蹲低了才躲得住；靠得很近還是看得到。只有玩家會蹲
export const COVER = { reach: 1.5, minDist: 4 };
export function coverHides(map, vx, vy, t) {
  if (!t.crouching || t.dead) return false; // 屍體不算躲著
  const dx = vx - t.x;
  const dy = vy - t.y;
  const d = Math.hypot(dx, dy);
  if (d <= COVER.minDist) return false;
  const ux = dx / d;
  const uy = dy / d;
  for (let s = 0.25; s <= COVER.reach; s += 0.125) {
    const b = map.getBlock(Math.floor(t.x + ux * s), Math.floor(t.y + uy * s));
    if (b === B.BARRIER || b === B.BARRIER_DMG || b === B.PLANTER || b === B.TELLER) return true; // 0.70 搶劫地圖的花台、大理石櫃台也是矮掩體
  }
  return false;
}

// 射線與圓的交點距離；沒碰到回傳 -1
export function rayCircle(ox, oy, dx, dy, cx, cy, r) {
  const lx = cx - ox;
  const ly = cy - oy;
  const b = lx * dx + ly * dy;
  const disc = b * b - (lx * lx + ly * ly - r * r);
  if (disc < 0) return -1;
  return b - Math.sqrt(disc);
}

// 格子 DDA 射線：從 (ox,oy) 沿單位向量 (dx,dy) 前進，碰到第一個 mask 為 1 的格子就停。
// 起點所在的方形格子不算（站在灌木裡時可以往外看），但同一格裡的樹幹還是會擋。
export function castRayMask(map, mask, ox, oy, dx, dy, maxDist, out = scratch) {
  let tx = Math.floor(ox);
  let ty = Math.floor(oy);
  const cr0 = CIRCLE_R[map.getBlock(tx, ty)];
  if (cr0 > 0 && map.maskAt(mask, tx, ty)) {
    const t0 = rayCircle(ox, oy, dx, dy, tx + 0.5, ty + 0.5, cr0);
    if (t0 >= 0 && t0 < maxDist) {
      out.dist = t0;
      out.tx = tx;
      out.ty = ty;
      out.hit = true;
      return out;
    }
  }
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tmx = dx > 0 ? (tx + 1 - ox) * tdx : dx < 0 ? (ox - tx) * tdx : Infinity;
  let tmy = dy > 0 ? (ty + 1 - oy) * tdy : dy < 0 ? (oy - ty) * tdy : Infinity;
  for (;;) {
    let t;
    if (tmx < tmy) {
      t = tmx;
      tmx += tdx;
      tx += stepX;
    } else {
      t = tmy;
      tmy += tdy;
      ty += stepY;
    }
    if (t >= maxDist) {
      out.dist = maxDist;
      out.hit = false;
      return out;
    }
    if (!map.maskAt(mask, tx, ty)) continue;
    let hitT = t;
    const cr = CIRCLE_R[map.getBlock(tx, ty)];
    if (cr > 0) {
      // 圓形地物：射線要真的碰到圓才算擋住，否則從旁邊穿過去
      hitT = rayCircle(ox, oy, dx, dy, tx + 0.5, ty + 0.5, cr);
      if (hitT < 0) continue;
      if (hitT >= maxDist) {
        out.dist = maxDist;
        out.hit = false;
        return out;
      }
    }
    out.dist = hitT;
    out.tx = tx;
    out.ty = ty;
    out.hit = true;
    return out;
  }
}

export function castRay(map, ox, oy, dx, dy, maxDist, out = scratch) {
  return castRayMask(map, OPAQUE, ox, oy, dx, dy, maxDist, out);
}

// 兩點之間有沒有被 mask 擋住
export function lineClear(map, mask, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  return !castRayMask(map, mask, x0, y0, dx / d, dy / d, d).hit;
}

// 視線有沒有被擋住。目標站在灌木裡時也算被擋（要靠近才看得到）。
export function hasLineOfSight(map, x0, y0, x1, y1) {
  return lineClear(map, OPAQUE, x0, y0, x1, y1);
}

// 計算從 (ox,oy) 看出去的可見多邊形（360°），之後再和視野錐取交集。
// 做法：均勻射線 + 對方形障礙的角點、圓形障礙的切線方向補射線，邊緣才會銳利。
export function computeVisibility(map, ox, oy, range) {
  const angles = [];
  const uniform = 240;
  for (let i = 0; i < uniform; i++) angles.push(-Math.PI + (i * TAU) / uniform);

  const reach = Math.ceil(range) + 1;
  const cx = Math.floor(ox);
  const cy = Math.floor(oy);
  const lim2 = (range + 1.5) * (range + 1.5);
  const boxOpaque = (x, y) => map.isOpaque(x, y) && CIRCLE_R[map.getBlock(x, y)] === 0;
  const seen = new Set();
  for (let ty = cy - reach; ty <= cy + reach; ty++) {
    for (let tx = cx - reach; tx <= cx + reach; tx++) {
      if (!map.isOpaque(tx, ty)) continue;
      const cr = CIRCLE_R[map.getBlock(tx, ty)];
      if (cr > 0) {
        const ccx = tx + 0.5 - ox;
        const ccy = ty + 0.5 - oy;
        const d2 = ccx * ccx + ccy * ccy;
        if (d2 > lim2 || d2 <= cr * cr) continue;
        const a0 = Math.atan2(ccy, ccx);
        const da = Math.asin(cr / Math.sqrt(d2));
        angles.push(a0 - da - EPS, a0 - da + EPS, a0 + da - EPS, a0 + da + EPS);
        continue;
      }
      // 四周都被方形障礙包住的格子不會形成輪廓，跳過
      if (boxOpaque(tx - 1, ty) && boxOpaque(tx + 1, ty) && boxOpaque(tx, ty - 1) && boxOpaque(tx, ty + 1)) continue;
      for (let k = 0; k < 4; k++) {
        const px = tx + (k & 1);
        const py = ty + (k >> 1);
        const key = (py + 4096) * 16384 + (px + 4096);
        if (seen.has(key)) continue;
        seen.add(key);
        const ddx = px - ox;
        const ddy = py - oy;
        if (ddx * ddx + ddy * ddy > lim2) continue;
        const a = Math.atan2(ddy, ddx);
        angles.push(a - EPS, a, a + EPS);
      }
    }
  }

  // 角度要先換算回 -π~π 再排序，不然西邊障礙物的切線會排錯位置，影子裡會漏光
  for (let i = 0; i < angles.length; i++) {
    const v = angles[i];
    angles[i] = v > Math.PI ? v - TAU : v < -Math.PI ? v + TAU : v;
  }
  const sorted = Float64Array.from(angles).sort();
  const n = sorted.length;
  const points = new Float32Array(n * 2);
  const hitSet = new Set();
  for (let i = 0; i < n; i++) {
    const a = sorted[i];
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const r = castRay(map, ox, oy, dx, dy, range);
    points[i * 2] = ox + dx * r.dist;
    points[i * 2 + 1] = oy + dy * r.dist;
    if (r.hit) hitSet.add((r.ty + 4096) * 16384 + (r.tx + 4096));
  }

  // 被看到的不透明格子（牆面、樹），畫面會把它們照亮
  const hits = new Int32Array(hitSet.size * 2);
  let j = 0;
  for (const key of hitSet) {
    hits[j++] = (key % 16384) - 4096;
    hits[j++] = Math.floor(key / 16384) - 4096;
  }
  return { points, count: n, hits };
}

export function pointInPolygon(points, count, x, y) {
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = points[i * 2];
    const yi = points[i * 2 + 1];
    const xj = points[j * 2];
    const yj = points[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// 點是否在「視野錐 ∪ 近身感知圈」裡（不考慮遮擋）
export function inViewShape(px, py, angle, halfCone, range, near, x, y) {
  const dx = x - px;
  const dy = y - py;
  const d = Math.hypot(dx, dy);
  if (d <= near) return true;
  if (d > range) return false;
  return Math.abs(angleDiff(Math.atan2(dy, dx), angle)) <= halfCone;
}
