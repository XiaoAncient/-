// 1.28.0 車頭升級的驅屍汽笛、蒸汽噴口（企劃書：要按鍵使用）。機廠用零件買（LOCO_UPS.horn、vent），駕駛室裡按 E：
//   汽笛拉繩掛在駕駛室北邊的牆上、蒸汽閥門在南邊的牆上（cabTools；加掛車廂的時候跟著車頭往右移）
//   驅屍汽笛：窗外的殭屍（正在走過來、拆窗戶的；Boss 不怕）嚇跑 THORN.t 秒，退到窗外 THORN.away 格；冷卻 THORN.cd 秒。
//     但會引來遠處的：打這一波的時候多 THORN.more 隻；汽笛很大聲（THORN.noise 格內聽得到：搜刮站看不到的殭屍會過來）
//   蒸汽噴口：煤水車、駕駛室、車頭附近（ventArea）的殭屍一下扣 TVENT.dmg（Boss × boss），燙到的走得慢 TVENT.slow 秒；
//     每噴一次全隊燃料 −TVENT.fuel（不夠就噴不出來），冷卻 TVENT.cd 秒。車上的人不會被燙到
import { TOP, THORN, TVENT, hasLup, layOf } from '../data/train.js';
import { emitNoise } from './noise.js';
import { dealDamage } from './combat.js';

// 駕駛室牆上的拉繩、閥門在哪一格（牆的格子）
export function cabTools(world) {
  const L = layOf(world);
  return { horn: { x: L.boiler - 1, y: TOP }, vent: { x: L.boiler - 1, y: TOP + 5 } };
}

// 蒸汽燙得到的範圍（煤水車、連結處、駕駛室、車頭，加上車頭外面一圈）
export function ventArea(world) {
  const L = layOf(world);
  return { x0: L.tender.x0 - 0.5, x1: L.loco.x1 + 2.5, y0: TOP - 2, y1: TOP + 7 };
}

// 還要等幾秒才能再用（0：可以用）
export function hornWait(world) {
  return Math.max(0, (world.zm?.train?.hornAt ?? 0) - world.time);
}
export function ventWait(world) {
  return Math.max(0, (world.zm?.train?.ventAt ?? 0) - world.time);
}

// 1.31.2 審查：搜刮站、車站下車搜的時候（屍潮還沒來）外面的殭屍都看不到人、不會拆窗戶，汽笛嚇不到誰，
//   只會引來更多（槍聲那樣）、吵醒警報屍（屍潮 20 秒後就來）：這時候拉不了
export function hornCalm(world) {
  const L = world.zm?.train?.loot;
  return Boolean(L && !L.horde);
}

const notice = (world, p, text) => world.events.push({ type: 'notice', id: p.id, text });

export function hornUse(world, p) {
  const zm = world.zm;
  const T = zm?.train;
  if (!T || !hasLup(T.run, 'horn')) return false;
  if (hornWait(world) > 0) return notice(world, p, `驅屍汽笛還要等 ${Math.ceil(hornWait(world))} 秒`), false;
  if (hornCalm(world)) return notice(world, p, '外面的殭屍還沒圍過來：現在拉汽笛只會把牠們叫過來'), false;
  T.hornAt = world.time + THORN.cd;
  let n = 0;
  for (const e of world.entities) {
    if (!e.horde || e.dead || e.despawn || e.zboss || e.ot) continue;
    if (e.zstate !== 'out' && e.zstate !== 'tear') continue; // 窗外的（走過來、正在拆窗戶的）
    const w = zm.windows[e.win];
    if (!w || Math.hypot(e.x - w.ax, e.y - w.ay) > THORN.near) continue; // 1.31.2 審查：還在遠處走過來的不算（以前整張地圖的都算進「嚇跑了幾隻」）
    e.fleeUntil = world.time + THORN.t;
    e.bite = null;
    n++;
  }
  const at = cabTools(world).horn;
  emitNoise(world, at.x + 0.5, at.y + 0.5, THORN.noise, 'gun', p.id); // 很大聲：遠處的也聽得到
  if (T.phase === 'fight' && zm.state === 'active' && !T.fight?.raid) zm.toSpawn += THORN.more; // 會引來遠處的（1.31.2 審查：人類敵人那一場不出殭屍，也不多）
  world.events.push({ type: 'thorn', by: p.id, n, x: at.x + 0.5, y: at.y + 0.5 });
  return true;
}

const VENT_DEF = { name: '蒸汽噴口', rarity: 'common' };

export function ventUse(world, p) {
  const zm = world.zm;
  const T = zm?.train;
  if (!T || !hasLup(T.run, 'vent')) return false;
  if (ventWait(world) > 0) return notice(world, p, `蒸汽噴口還要等 ${Math.ceil(ventWait(world))} 秒`), false;
  if ((T.run.fuel ?? 0) < TVENT.fuel) return notice(world, p, `燃料不夠：噴一次要 ${TVENT.fuel}`), false;
  T.ventAt = world.time + TVENT.cd;
  T.run.fuel = Math.round((T.run.fuel - TVENT.fuel) * 10) / 10;
  const A = ventArea(world);
  const at = cabTools(world).vent;
  const src = { id: -1, kind: 'trap', name: '蒸汽噴口', turret: true, x: at.x + 0.5, y: at.y + 0.5 }; // 算砲塔打死的（掉東西、不算誰的擊殺）
  let n = 0;
  for (const e of world.entities.slice()) {
    if (!e.horde || e.dead || e.despawn) continue;
    if (e.x < A.x0 || e.x > A.x1 || e.y < A.y0 || e.y > A.y1) continue;
    dealDamage(world, e, TVENT.dmg * (e.zboss || e.ot ? TVENT.boss : 1), src, VENT_DEF, { bleed: 0 });
    if (!e.dead) {
      e.zslowUntil = world.time + TVENT.slow;
      e.zslowMul = 0.6;
    }
    n++;
  }
  world.events.push({ type: 'tvent', by: p.id, n, x: (A.x0 + A.x1) / 2, y: TOP + 2.5 });
  return true;
}
