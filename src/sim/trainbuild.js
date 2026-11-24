// 火車模式的蓋東西（0.80，第 5 批的第一步）：零件、平車上的砲塔。
//   零件（run.parts）：全隊共用，蓋砲塔、升級、修。砲塔彈藥箱（run.tammo）：全隊的庫存，站在砲塔旁邊按 E 裝進去（一箱 TTURRET.box 發）
//   砲塔（run.turret = { lv, hp, ammo }）：用殭屍模式的機槍塔（zm.turrets 裡 train: true、owner -1 的那一座），每一站照 run.turret 放回砲塔座；
//     換世界的時候把現在的樣子記回 run.turret（trainrun.js 的 nextRun、nextWorldRun）
//   E（站在砲塔座旁邊）：還沒蓋 → 蓋；壞了 → 修；子彈不滿一箱的空間、有彈藥箱 → 裝一箱；不然 → 升級（1.15.0 Lv5：自己裝，trainTurretAuto）
import { TTURRET, turretSpots, layOf } from '../data/train.js';
import { TURRET_MAX_LV } from '../data/asylum.js';
import { TURRET, turretLevel } from './zombies.js';

// slot：第幾座（0 平車上的、1 裝甲車廂的，0.99）
export function trainTurret(world, slot = 0) {
  return world.zm?.turrets?.find((k) => k.train && (k.slot ?? 0) === slot) ?? null;
}

// 這一站一開始：照 run.turret（0.99 裝甲車廂的：run.turret2）放回砲塔座（zombies.js 的 setupZombies）
export function placeTrainTurret(world, t, slot = 0) {
  const zm = world.zm;
  const S = turretSpots(layOf(world))[slot];
  if (!t || !S || trainTurret(world, slot)) return null;
  const hp = Math.max(0, Math.min(TURRET.hp, Number.isFinite(t.hp) ? t.hp : TURRET.hp));
  const k = {
    id: zm.turretSeq++, owner: -1, train: true, slot, kind: 'mg', x: S.x, y: S.y, angle: 0, hp, broken: hp <= 0, cd: 0.6, hitT: -1,
    level: turretLevel({ level: t.lv }), ammo: Math.max(0, Math.min(TTURRET.cap, Math.round(t.ammo ?? 0))), off: t.off === true, // 1.12.0 off：關掉了（不開火）
  };
  zm.turrets.push(k);
  return k;
}

// 換世界的時候：砲塔現在的樣子（沒蓋：null）
export function turretState(world, slot = 0) {
  const k = trainTurret(world, slot);
  if (!k) return (slot ? world.zm?.train?.run?.turret2 : world.zm?.train?.run?.turret) ?? null;
  return { lv: turretLevel(k), hp: k.broken ? 0 : Math.round(k.hp), ammo: k.ammo ?? 0, ...(k.off ? { off: true } : {}) };
}

// E 這一下會做什麼（介面的提示也用）：{ act: 'build'|'fix'|'load'|'up'|'max', cost }
export function turretAction(world, slot = 0) {
  const run = world.zm.train.run;
  const k = trainTurret(world, slot);
  if (!k) return { act: 'build', cost: TTURRET.build };
  if (k.broken) return { act: 'fix', cost: TTURRET.fix };
  if ((k.ammo ?? 0) <= TTURRET.cap - TTURRET.box && run.tammo > 0) return { act: 'load', cost: 0 };
  const lv = turretLevel(k);
  if (lv < TURRET_MAX_LV) return { act: 'up', cost: TTURRET.up[lv - 1] };
  return { act: 'max', cost: 0 };
}

export function trainTurretUse(world, p, slot = 0) {
  const zm = world.zm;
  const run = zm.train.run;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  if (!turretSpots(layOf(world))[slot]) return false;
  const k0 = trainTurret(world, slot);
  if (k0 && (k0.useAt ?? -9) > world.time) return false; // 0.84 審查：按一下等一秒（裝完子彈不會馬上被下一下升級）
  const a = turretAction(world, slot);
  if (a.act === 'max') return say((trainTurret(world, slot).ammo ?? 0) >= TTURRET.cap ? '砲塔已經是最高級、子彈也是滿的' : '砲塔已經是最高級了（沒有砲塔彈藥箱可以裝）'), false;
  if (run.parts < a.cost) {
    const what = a.act === 'build' ? '蓋砲塔' : a.act === 'fix' ? '修砲塔' : `升到 Lv${turretLevel(trainTurret(world, slot)) + 1}`;
    return say(`${what}要 ${a.cost} 個零件（全隊有 ${run.parts} 個）`), false;
  }
  run.parts -= a.cost;
  let k = trainTurret(world, slot);
  if (a.act === 'build') {
    k = placeTrainTurret(world, { lv: 1, hp: TURRET.hp, ammo: 0 }, slot);
    if (run.tammo > 0) {
      run.tammo--;
      k.ammo = TTURRET.box; // 有彈藥箱：蓋好就順便裝一箱
    }
  } else if (a.act === 'fix') {
    k.broken = false;
    k.hp = TURRET.hp;
  } else if (a.act === 'load') {
    run.tammo--;
    k.ammo = Math.min(TTURRET.cap, (k.ammo ?? 0) + TTURRET.box);
  } else k.level = turretLevel(k) + 1;
  k.useAt = world.time + 1;
  world.events.push({ type: 'tbuild', what: ['build', 'fix', 'load', 'up'].indexOf(a.act), lv: turretLevel(k), by: p.id, x: k.x, y: k.y });
  return true;
}

// 1.15.0 使用者：升到最滿（Lv5）的砲塔：打完一箱（砲塔裡空出一箱的位置，跟按 E 裝一樣）自己從全隊的砲塔彈藥箱裝下一箱，不用按 E
//   沒有彈藥箱就不裝；壞了不裝（修好了再裝）
export function trainTurretAuto(world, k) {
  const run = world.zm?.train?.run;
  if (!run || !k?.train || k.broken || turretLevel(k) < TURRET_MAX_LV) return false;
  if ((k.ammo ?? 0) > TTURRET.cap - TTURRET.box || !(run.tammo > 0)) return false;
  run.tammo--;
  k.ammo = Math.min(TTURRET.cap, (k.ammo ?? 0) + TTURRET.box);
  world.events.push({ type: 'tbuild', what: 4, lv: turretLevel(k), by: -1, x: k.x, y: k.y });
  return true;
}

// 1.12.0 使用者：砲塔的開關（B）：站在砲塔旁邊（switchRange 格內，最近的那一座）按 B，開火 ↔ 停火（停火的時候不打，省子彈）
export function trainTurretSwitch(world, p) {
  const zm = world.zm;
  if (!zm?.train || zm.over || !p || p.dead || p.downed || p.result) return false;
  let best = null;
  let bd = TTURRET.switchRange;
  for (const k of zm.turrets ?? []) {
    if (!k.train) continue;
    const d = Math.hypot(k.x - p.x, k.y - p.y);
    if (d <= bd) {
      bd = d;
      best = k;
    }
  }
  if (!best) return false;
  best.off = !best.off;
  world.events.push({ type: 'tturretOff', on: !best.off, by: p.id, x: best.x, y: best.y });
  return true;
}
