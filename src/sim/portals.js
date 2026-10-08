import { NOISE } from '../config.js';
import { emitNoise } from './noise.js';
import { zoneOf } from './zones.js';

// 大門、樓梯（市區的大樓）：按 E 傳送到另一邊。地圖產生時給 world.portals：
//   { id, kind: 'door' | 'stairs', x, y（大門、樓梯那一格）, ax, ay（站在前面的位置，傳送過來就站這裡）, link（另一邊的 id）, zone, label }
// 要站在旁邊、面對它才按得到（房主判斷距離，連線的人不能從遠處傳送）

export function portalAt(world, x, y) {
  return world.portalAt?.get(y * world.map.w + x) ?? null;
}

// 同一個人多久才能再用一次大門、樓梯（不能在門口一直進出：開一槍就躲回去）；剛傳送過來的玩家多久不能開槍
export const PORTAL_COOLDOWN = 0.8;
export const PORTAL_FIRE_DELAY = 0.25;

export function usePortal(world, e, portal) {
  const to = world.portals?.[portal.link];
  if (!to || e.dead || e.result || e.downed) return false;
  if (e.portalT !== undefined && world.time - e.portalT < PORTAL_COOLDOWN) return false;
  emitNoise(world, portal.ax, portal.ay, NOISE.door, 'door', e.id);
  e.x = e.px = to.ax;
  e.y = e.py = to.ay;
  e.vx = 0;
  e.vy = 0;
  // 背對著門口、樓梯站好
  const a = Math.atan2(to.ay - (to.y + 0.5), to.ax - (to.x + 0.5));
  e.angle = a;
  if (e.pangle !== undefined) e.pangle = a;
  e.path = null;
  e.portalT = world.time;
  e.portalTick = world.tick; // 這一步的移動不算走路（腳步聲）
  e.stepAcc = 0;
  if (e.kind === 'player') {
    e.fireCd = Math.max(e.fireCd ?? 0, PORTAL_FIRE_DELAY);
    e.looting = null;
    e.portalTrail = { from: portal.id, to: to.id, t: world.time }; // 追他的敵人看到他從這裡消失，會跟過來
  }
  emitNoise(world, to.ax, to.ay, NOISE.door, 'door', e.id);
  world.events.push({ type: 'portal', id: e.id, kind: portal.kind });
  return true;
}

// 從 zone a 到 zone b，第一步要走哪一個大門、樓梯（廣度優先；結果記起來）。同一個 zone、走不到就是 null
export function nextPortal(world, from, to) {
  if (from === to || !world.portals?.length) return null;
  world.portalRoutes ??= new Map();
  const key = from * 1024 + to;
  if (world.portalRoutes.has(key)) return world.portalRoutes.get(key);
  const first = new Map([[from, null]]);
  const queue = [from];
  let found = null;
  while (queue.length && !found) {
    const z = queue.shift();
    for (const p of world.portals) {
      if (p.zone !== z) continue;
      const nz = world.portals[p.link].zone;
      if (first.has(nz)) continue;
      const step = first.get(z) ?? p;
      first.set(nz, step);
      if (nz === to) {
        found = step;
        break;
      }
      queue.push(nz);
    }
  }
  world.portalRoutes.set(key, found);
  return found;
}

// 追的人走進大樓、上下樓了（看到他消失的地方就是那個大門、樓梯）：回傳另一邊的位置，跟過去。不是就是 null
export function followTrail(world, e, target) {
  const tr = target?.portalTrail;
  if (!tr || world.time - tr.t > 12 || !e.lastSeen) return null;
  const from = world.portals?.[tr.from];
  const to = world.portals?.[tr.to];
  if (!from || !to || Math.hypot(e.lastSeen.x - from.ax, e.lastSeen.y - from.ay) > 4) return null;
  if (zoneOf(world, e.x, e.y) !== from.zone) return null;
  return { x: to.ax, y: to.ay };
}
