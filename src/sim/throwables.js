import { damageBarrier, SANDBAG } from './cover.js';
import { THROWABLES, ITEMS } from '../data/items.js';
import { BLOCK_INFO, B, BULLETPROOF } from './tiles.js';
import { castRayMask, lineClear } from './visibility.js';
import { emitNoise } from './noise.js';
import { applyDamage } from './combat.js';
import { consumeOne } from './inventory.js';

// 投擲物（純邏輯）：破片手榴彈、煙霧彈。
//   丟出去會飛向滑鼠的位置（最遠 THROW_RANGE 格），碰到牆、樹、關著的門就停下來；
//   可以丟過圍籬、沙包、木箱、灌木。引信從丟出去開始算，時間到就爆炸／冒煙。
// 破片：範圍內的人都會受傷（越近越痛），牆、樹、沙包後面的不會；會被防彈衣擋（算穿甲等級）。
// 煙霧：一團擋住所有人視線的煙（玩家、敵人都看不穿），子彈還是打得過去。

export const THROW_RANGE = 14; // 最遠丟幾格
export const THROW_SPEED = 13; // 飛行速度（格/秒）
export const THROW_COOLDOWN = 0.8; // 丟完多久才能再丟
const MAX_THROWABLES = 40; // 同時在地上的投擲物上限（防止連線的人一直丟，拖慢房主）
const MAX_SMOKES = 12;

// 會擋住投擲物的：牆、窗、門、樹、岩石、廢車…（圍籬、沙包、木箱、灌木丟得過去）
const THROW_BLOCK = Uint8Array.from(BLOCK_INFO, (b, i) => (
  i === B.WALL || i === B.WINDOW || i === B.DOOR || i === B.TREE || i === B.ROCK || i === B.WRECK || i === B.LOCKED ||
  i === B.EXIT || i === B.GENERATOR || i === B.COUNTER || i === B.CAVE ? 1 : 0
));
const ray = { dist: 0, tx: 0, ty: 0, hit: false };

// 身上某一種投擲物（kind：frag / smoke）的第一疊
export function throwableOf(p, kind) {
  return p.inv.find((it) => ITEMS[it.id] && ITEMS[it.id].cat === 'throw' && THROWABLES[it.id].kind === kind) ?? null;
}

export function throwItem(world, p, kind, aimX, aimY) {
  if (world.safehouse || p.dead || p.result || (p.throwCd ?? 0) > 0 || p.swing) return false;
  if (world.throwables.length >= MAX_THROWABLES) return false;
  const it = throwableOf(p, kind);
  if (!it) {
    world.events.push({ type: 'notice', id: p.id, text: kind === 'frag' ? '沒有手榴彈' : '沒有煙霧彈' });
    return false;
  }
  const def = THROWABLES[it.id];
  consumeOne(p, it.uid);
  p.throwCd = THROW_COOLDOWN;
  p.using = null; // 丟東西會中斷治療、換彈
  p.reloadT = 0;
  // 目標點：滑鼠的位置，太遠就丟到最遠的地方
  let dx = Number.isFinite(aimX) ? aimX - p.x : Math.cos(p.angle);
  let dy = Number.isFinite(aimY) ? aimY - p.y : Math.sin(p.angle);
  let d = Math.hypot(dx, dy);
  if (d < 1e-3) {
    dx = Math.cos(p.angle);
    dy = Math.sin(p.angle);
    d = 1;
  }
  const dist = Math.min(THROW_RANGE, Math.max(1, d));
  world.throwables.push({
    id: world.nextThrowId++, item: it.id, kind: def.kind, owner: p.id, ownerName: p.name,
    x: p.x, y: p.y, px: p.x, py: p.y, dx: dx / d, dy: dy / d, left: dist, t: 0, fuse: def.fuse, landed: false,
  });
  emitNoise(world, p.x, p.y, 3, 'swing', p.id);
  world.events.push({ type: 'throw', id: p.id, x: p.x, y: p.y, kind: def.kind });
  return true;
}

export function updateThrowables(world, dt) {
  for (const g of world.throwables) {
    g.px = g.x;
    g.py = g.y;
    g.t += dt;
    if (!g.landed) {
      const step = Math.min(THROW_SPEED * dt, g.left);
      const r = castRayMask(world.map, THROW_BLOCK, g.x, g.y, g.dx, g.dy, step + 0.15, ray);
      if (r.hit && r.dist < step + 0.15) {
        // 撞到東西：停在前面一點點
        const stop = Math.max(0, r.dist - 0.2);
        g.x += g.dx * stop;
        g.y += g.dy * stop;
        g.landed = true;
        world.events.push({ type: 'land', x: g.x, y: g.y, kind: g.kind });
      } else {
        g.x += g.dx * step;
        g.y += g.dy * step;
        g.left -= step;
        if (g.left <= 1e-6) {
          g.landed = true;
          world.events.push({ type: 'land', x: g.x, y: g.y, kind: g.kind });
        }
      }
    }
    if (g.t >= g.fuse) detonate(world, g);
  }
  world.throwables = world.throwables.filter((g) => !g.done);
  for (const s of world.smokes) s.t += dt;
  world.smokes = world.smokes.filter((s) => s.t < s.dur);
}

function detonate(world, g) {
  g.done = true;
  const def = THROWABLES[g.item];
  if (def.kind === 'smoke') {
    if (world.smokes.length >= MAX_SMOKES) world.smokes.shift();
    world.smokes.push({ x: g.x, y: g.y, t: 0, dur: def.duration, radius: def.radius });
    emitNoise(world, g.x, g.y, 10, 'smoke', g.owner);
    world.events.push({ type: 'smoke', x: g.x, y: g.y });
    return;
  }
  emitNoise(world, g.x, g.y, def.noise, 'explosion', g.owner);
  world.events.push({ type: 'explode', x: g.x, y: g.y, radius: def.radius });
  // 丟的人可能已經死了、離開了：一樣算他的
  const source = world.byId.get(g.owner) ?? { id: g.owner, kind: 'player', name: g.ownerName || '玩家', x: g.x, y: g.y };
  const blast = { ...source, x: g.x, y: g.y }; // 受傷的方向是從爆炸點過來
  // 附近的沙袋扣耐久（越近扣越多）
  const r = Math.ceil(def.radius);
  for (let ty = Math.floor(g.y) - r; ty <= Math.floor(g.y) + r; ty++) {
    for (let tx = Math.floor(g.x) - r; tx <= Math.floor(g.x) + r; tx++) {
      const d = Math.hypot(tx + 0.5 - g.x, ty + 0.5 - g.y);
      if (d <= def.radius) damageBarrier(world, tx, ty, SANDBAG.blast * (1 - d / (def.radius + 1)));
    }
  }
  for (const e of world.entities.slice()) {
    if (e.dead || e.hp === undefined) continue;
    const d = Math.hypot(e.x - g.x, e.y - g.y);
    if (d > def.radius) continue;
    // 牆、樹、沙包、木箱後面的不會被炸到
    if (!lineClear(world.map, BULLETPROOF, g.x, g.y, e.x, e.y)) continue;
    const k = d < 1.2 ? 1 : 1 - (d - 1.2) / (def.radius - 1.2);
    applyDamage(world, e, def.damage * k, def.pen, false, 1, { ...blast, id: source.id, kind: source.kind, name: source.name }, def, 2);
  }
}

// 目前的煙有多大（冒出來 2 秒內變大，最後 4 秒慢慢散掉）
export function smokeRadius(s) {
  const grow = Math.max(0, Math.min(1, s.t / 2));
  const fade = Math.max(0, Math.min(1, (s.dur - s.t) / 4));
  return s.radius * (0.4 + 0.6 * grow) * (0.6 + 0.4 * fade);
}

// 視線有沒有被煙擋住：兩點之間的線段穿過煙（或其中一點在煙裡面）
export function smokeBlocks(world, x0, y0, x1, y1) {
  const list = world.smokes;
  if (!list || !list.length) return false;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  for (const s of list) {
    const r = smokeRadius(s) * 0.85;
    if (s.t > s.dur - 1.5) continue; // 快散光了
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((s.x - x0) * dx + (s.y - y0) * dy) / len2)) : 0;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    if (Math.hypot(s.x - cx, s.y - cy) < r) return true;
  }
  return false;
}
