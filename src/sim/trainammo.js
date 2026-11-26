// 1.32.0 彈藥車廂會爆（企劃書：彈藥（會爆））：爆炸（自爆屍、手榴彈）炸到彈藥車廂裡面 → 彈藥架連環爆，
//   車廂裡、附近的人和殭屍都會受傷（牆擋得住）；一次之後 CAR_TYPES.ammo.boom.cd 秒內不會再爆。房主算（加入的人不跑）
import { CAR_TYPES, TOP, layOf } from '../data/train.js';
import { BULLETPROOF } from './tiles.js';
import { lineClear } from './visibility.js';
import { emitNoise } from './noise.js';
import { applyDamage } from './combat.js';

const DEF = { name: '彈藥車廂連環爆', rarity: 'common', kind: 'explode' };
const OIL_DEF = { name: '油罐車廂起火', rarity: 'common' };
const SRC = { id: -1, kind: 'trap', name: '彈藥車廂', turret: true }; // 算砲塔打死的（掉東西、不算誰的擊殺）

// (x, y)：爆炸的中心。在彈藥車廂、油罐車廂（1.33.0）裡面（含牆）：連環爆、燒起來，回傳 true
export function ammoCarBlast(world, x, y) {
  const T = world.zm?.train;
  if (!T || world.mirror || world.zm.over) return false;
  const car = layOf(world).cars.find((c) => CAR_TYPES[c.type]?.boom && x >= c.x0 && x < c.x1 + 1 && y >= TOP && y < TOP + 6);
  const key = car?.type === 'oil' ? 'oilBoomAt' : 'ammoBoomAt';
  if (!car || world.time < (T[key] ?? -1e9)) return false;
  const B = CAR_TYPES[car.type].boom;
  T[key] = world.time + B.cd;
  const cx = (car.x0 + car.x1 + 1) / 2;
  const cy = TOP + 3;
  emitNoise(world, cx, cy, 45, 'explosion', -1);
  world.events.push({ type: 'explode', x: cx, y: cy, radius: B.radius });
  world.events.push({ type: 'tammoBoom', x: cx, y: cy, oil: car.type === 'oil' });
  const src = { ...SRC, name: CAR_TYPES[car.type].name, x: cx, y: cy };
  for (const e of world.entities.slice()) {
    if (e.dead || e.despawn || (e.kind !== 'player' && !e.horde)) continue;
    const d = Math.hypot(e.x - cx, e.y - cy);
    if (d > B.radius || !lineClear(world.map, BULLETPROOF, cx, cy, e.x, e.y)) continue;
    const k = d < 1 ? 1 : 1 - ((d - 1) / (B.radius - 1)) * 0.6;
    applyDamage(world, e, B.dmg * k, 3, false, 1, src, DEF, 1, 0, false, true);
    if (B.burn && !e.dead && !e.fireImmune) e.burn = { t: B.burn, tick: e.burn?.tick ?? 0, item: null, src, dps: B.dps, def: OIL_DEF }; // 1.33.0 油罐：燒起來
  }
  return true;
}
