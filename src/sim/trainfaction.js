// 火車模式（1.37.0）：陣營的好感度（數字、等級在 data/trainfaction.js）。只在房主那邊算；加入的人照 tn[32]
import { AFF, FAC_IDS, FAC_NAME, cleanAff, tierFor } from '../data/trainfaction.js';
import { WEAPONS } from '../data/items.js';
import { addEntity, combatant } from './entity.js';
import { dealDamage } from './combat.js';
import { lineClear } from './visibility.js';
import { BULLETPROOF } from './tiles.js';
import { unaware } from './trainblind.js';
import { TOP } from '../data/train.js';
import { Rng } from './rng.js';
import { makeItem } from './inventory.js';
import { dropToGround } from './containers.js';
import { stationSeed, addFuel, giveAmmo } from './trainrun.js';

// f 陣營的好感度加 n（負的是扣）；拉攏教團：其他四個各降一點。world.events：taff（f 第幾個、n 實際加了多少、v 現在、s 其他陣營降了多少）
export function addAff(world, f, n) {
  const run = world.zm?.train?.run;
  const i = FAC_IDS.indexOf(f);
  if (!run || i < 0 || !Number.isFinite(n) || n === 0) return 0;
  const aff = cleanAff(run.aff);
  const was = aff[i];
  aff[i] = Math.max(AFF.min, Math.min(AFF.max, Math.round(was + n)));
  const got = aff[i] - was;
  let spill = 0;
  if (f === 'cult' && got > 0) {
    spill = Math.round(got * AFF.cultSpill);
    for (let j = 0; j < aff.length; j++) if (j !== i) aff[j] = Math.max(AFF.min, aff[j] - spill);
  }
  run.aff = aff;
  if (got || spill) world.events.push({ type: 'taff', f: i, n: got, v: aff[i], s: spill });
  return got;
}

// ---------- 1.39.0 盟友幫忙守一波（zombies.js 的 startWave：戰鬥站的最後一波） ----------
// 每一個盟友陣營（最多 AFF.help.max 個）派 n 個人上車：拿手槍打殭屍（打不到、不會被咬：combat.js、trainpass.js 照 e.tally 跳過）
export function allyHelp(world) {
  const T = world.zm?.train;
  if (!T || T.fight?.raid || world.mirror) return 0;
  const H = AFF.help;
  const allies = FAC_IDS.filter((f) => tierFor(T.run, f) === 'ally').slice(0, H.max);
  let k = 0;
  for (const f of allies) {
    for (let i = 0; i < H.n; i++) {
      const s = H.spots[k++ % H.spots.length];
      addEntity(world, combatant({
        kind: 'npc', type: 'tally', name: FAC_NAME[f], x: s.x, y: s.y, angle: Math.PI / 2, radius: 0.3, hp: 999, maxHp: 999,
        weapons: [makeItem(world, H.weapon), null], state: 'idle', awareness: 0, noLoot: true, speed: 0, turnRate: 9, moveSpeed: 0,
        goal: null, path: null, repathT: 0, stuckT: 0, stuckCount: 0, pathFailT: 0, tally: { f: FAC_IDS.indexOf(f), atkT: 0.5 + i * 0.3 },
      }));
    }
    world.events.push({ type: 'tallyhelp', f: FAC_IDS.indexOf(f) });
  }
  return allies.length;
}
// 每一步：打最近的、看得到的殭屍（車上的、拆窗戶的、離車近的）
export function allyTick(world, e, dt) {
  const A = e.tally;
  const H = AFF.help;
  A.atkT -= dt;
  if (A.atkT > 0) return;
  let best = null;
  let bd = H.range;
  for (const z of world.entities) {
    if (!z.horde || z.dead || z.despawn || unaware(z)) continue;
    const d = Math.hypot(z.x - e.x, z.y - e.y);
    if (d >= bd || !lineClear(world.map, BULLETPROOF, e.x, e.y, z.x, z.y)) continue;
    bd = d;
    best = z;
  }
  if (!best) return;
  A.atkT = H.every;
  e.angle = Math.atan2(best.y - e.y, best.x - e.x);
  world.events.push({ type: 'muzzle', id: e.id, weapon: H.weapon, angle: e.angle, sx: e.x, sy: e.y, x: e.x + Math.cos(e.angle) * 0.6, y: e.y + Math.sin(e.angle) * 0.6 });
  dealDamage(world, best, H.dmg, e, WEAPONS[H.weapon], {});
}
// 這一站打完了（zombies.js 的 endRound）：幫忙的人下車
export function allyBye(world) {
  if (!world.entities.some((e) => e.tally)) return;
  world.entities = world.entities.filter((e) => {
    if (!e.tally) return true;
    world.byId.delete(e.id);
    return false;
  });
  world.events.push({ type: 'tallybye' });
}

// 每到一站（trainpass.js 的 passArrive，開車途中不算）：盟友有機會送東西（照這一站的種子：房主、加入的人一樣）
export function factionGifts(world) {
  const T = world.zm.train;
  const run = T.run;
  const rng = new Rng((stationSeed(run) + 9311) >>> 0);
  let k = 0;
  for (const [i, f] of FAC_IDS.entries()) {
    const roll = rng.float();
    if (tierFor(run, f) !== 'ally' || roll >= AFF.gift) continue;
    const g = AFF.gifts[f];
    if (g.parts) run.parts = (run.parts ?? 0) + g.parts;
    if (g.fuel) addFuel(run, g.fuel);
    if (g.tammo) run.tammo = (run.tammo ?? 0) + g.tammo;
    if (g.ammo) for (const p of world.players) if (!p.dead && !p.result) giveAmmo(world, p, g.ammo);
    if (g.bless) run.bless = true;
    for (const [id, n] of g.items ?? []) {
      for (let j = 0; j < n; j++) {
        dropToGround(world, 19.5 + (k % 3) * 0.5, TOP + 3.3, makeItem(world, id, 1)); // 跟乘客下車給的放在同一個地方（生活車廂門邊的地上）
        k++;
      }
    }
    world.events.push({ type: 'tgift', f: i });
  }
}
