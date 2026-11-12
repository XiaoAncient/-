// 搶劫模式的哨戒砲塔（0.72）：警察會打它（有生命，打壞了停下來，按住 E 修好）；
// 子彈打完不會消失（按住 E 用手上那把槍的備用子彈補，B 收回來）。砲塔怎麼開槍在 heist.js 的 sentryTick
import { DEPLOYS } from '../data/heist.js';
import { rayCircle } from './visibility.js';

export const SENTRY_R = 0.32; // 子彈打得到的大小（比人小一點）

// 警察、保全的子彈這一步會先打到哪一台（還沒壞的）：{ k, t }；玩家的子彈打不到。
// target：這一步本來會打到的人（和砲塔疊在一起就打人：站在砲塔上不會變成盾牌）；子彈從砲塔裡面出發的（警察站在砲塔上）不算
export function sentryInPath(world, b, dist, target = null) {
  if (!world.hs || b.shooterKind !== 'npc') return null;
  let best = null;
  for (const k of world.hs.deps) {
    if (k.kind !== 'sentry' || k.broken) continue;
    if (Math.hypot(k.x - b.x, k.y - b.y) < SENTRY_R) continue;
    if (target && Math.hypot(target.x - k.x, target.y - k.y) < (target.radius ?? 0.34) + SENTRY_R) continue;
    const t = rayCircle(b.x, b.y, b.dx, b.dy, k.x, k.y, SENTRY_R);
    if (t >= 0 && t < dist && (!best || t < best.t)) best = { k, t };
  }
  return best;
}

// 扣生命，扣完就壞了（停下來）
export function damageSentry(world, k, dmg) {
  if (k.broken || !(dmg > 0)) return;
  k.hp = Math.max(0, (k.hp ?? DEPLOYS.sentry.hp) - dmg);
  if (k.hp > 0) return;
  k.broken = true;
  world.events.push({ type: 'hsSentry', id: k.owner, kind: 3, x: k.x, y: k.y });
}

// 警察把砲塔當目標：給 AI 用的替身（位置、壞了沒）。不放在砲塔身上（不會變成循環的資料）
const proxies = new WeakMap();
export function sentryProxy(k) {
  let q = proxies.get(k);
  if (!q) {
    q = { id: -(100000 + k.id), kind: 'sentry', radius: SENTRY_R, vx: 0, vy: 0, crouching: false, dep: k };
    proxies.set(k, q);
  }
  q.x = k.x;
  q.y = k.y;
  q.dead = Boolean(k.broken);
  return q;
}
