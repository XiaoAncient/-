// 火車模式的蓋東西（0.80，第 5 批的第一步）：零件、平車上的砲塔。
//   零件（run.parts）：全隊共用，蓋砲塔、升級、修。砲塔彈藥箱（run.tammo）：全隊的庫存，站在砲塔旁邊按 E 裝進去（一箱 TTURRET.box 發）
//   砲塔（run.turret = { lv, hp, ammo }）：用殭屍模式的機槍塔（zm.turrets 裡 train: true、owner -1 的那一座），每一站照 run.turret 放回砲塔座；
//     換世界的時候把現在的樣子記回 run.turret（trainrun.js 的 nextRun、nextWorldRun）
//   E（站在砲塔座旁邊）：還沒蓋 → 蓋；壞了 → 修；子彈不滿一箱的空間、有彈藥箱 → 裝一箱；不然 → 升級（1.15.0 Lv5：自己裝，trainTurretAuto）
import { TTURRET, turretSpots, layOf, TKINDS, TKIND_NAME, TBUILD, TFLAME } from '../data/train.js';
import { TURRET_MAX_LV } from '../data/asylum.js';
import { TURRET, FLAME, turretLevel } from './zombies.js';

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
  const kind = TKINDS.includes(t.kind) ? t.kind : 'mg'; // 1.26.0 霰彈塔、火焰塔
  const k = {
    id: zm.turretSeq++, owner: -1, train: true, slot, kind, x: S.x, y: S.y, angle: 0, hp, broken: hp <= 0, cd: 0.6, hitT: -1,
    level: turretLevel({ level: t.lv }), ammo: kind === 'flame' ? 0 : Math.max(0, Math.min(TTURRET.cap, Math.round(t.ammo ?? 0))), off: t.off === true, // 1.12.0 off：關掉了（不開火）
    ...(kind === 'flame' ? { fuel: Math.max(0, Math.min(FLAME.fuel, Number.isFinite(t.fuel) ? t.fuel : 0)), tickT: 0, firing: false } : {}), // 1.26.0 火焰塔：燃料罐（秒）
  };
  zm.turrets.push(k);
  return k;
}

// 1.26.0 空的砲塔座按 E 會蓋哪一種（B 換）
export function turretPlan(world, slot = 0) {
  const k = world.zm?.train?.plan?.[slot];
  return TKINDS.includes(k) ? k : 'mg';
}

// 換世界的時候：砲塔現在的樣子（沒蓋：null）
export function turretState(world, slot = 0) {
  const k = trainTurret(world, slot);
  if (!k) return (slot ? world.zm?.train?.run?.turret2 : world.zm?.train?.run?.turret) ?? null;
  return { lv: turretLevel(k), hp: k.broken ? 0 : Math.round(k.hp), ammo: k.ammo ?? 0, ...(k.off ? { off: true } : {}), ...(k.kind !== 'mg' ? { kind: k.kind } : {}), ...(k.kind === 'flame' ? { fuel: Math.round((k.fuel ?? 0) * 10) / 10 } : {}) }; // 1.26.0 種類、火焰塔的燃料
}

// E 這一下會做什麼（介面的提示也用）：{ act: 'build'|'fix'|'load'|'fuel'|'up'|'max', cost, tk: 哪一種 }
export function turretAction(world, slot = 0) {
  const run = world.zm.train.run;
  const k = trainTurret(world, slot);
  if (!k) return { act: 'build', cost: TBUILD[turretPlan(world, slot)], tk: turretPlan(world, slot) }; // 1.26.0 照 B 選的種類
  if (k.broken) return { act: 'fix', cost: TTURRET.fix, tk: k.kind };
  if (k.kind === 'flame') {
    if ((k.fuel ?? 0) < FLAME.fuel * TFLAME.low && (run.fuel ?? 0) >= TFLAME.fuel) return { act: 'fuel', cost: 0, tk: k.kind }; // 1.26.0 火焰塔：燒火車的燃料
  } else if ((k.ammo ?? 0) <= TTURRET.cap - TTURRET.box && run.tammo > 0) return { act: 'load', cost: 0, tk: k.kind };
  const lv = turretLevel(k);
  if (lv < TURRET_MAX_LV) return { act: 'up', cost: TTURRET.up[lv - 1], tk: k.kind };
  return { act: 'max', cost: 0, tk: k.kind };
}

export function trainTurretUse(world, p, slot = 0) {
  const zm = world.zm;
  const run = zm.train.run;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  if (!turretSpots(layOf(world))[slot]) return false;
  const k0 = trainTurret(world, slot);
  if (k0 && (k0.useAt ?? -9) > world.time) return false; // 0.84 審查：按一下等一秒（裝完子彈不會馬上被下一下升級）
  const a = turretAction(world, slot);
  const name = TKIND_NAME[a.tk] ?? '砲塔';
  if (a.act === 'max') {
    const k = trainTurret(world, slot);
    if (k.kind === 'flame') return say((k.fuel ?? 0) >= FLAME.fuel * TFLAME.low ? '火焰塔已經是最高級了（燃料罐還有一半以上）' : '火焰塔已經是最高級了（全隊沒有燃料可以加）'), false; // 1.26.0
    return say((k.ammo ?? 0) >= TTURRET.cap ? `${name}已經是最高級、子彈也是滿的` : `${name}已經是最高級了（沒有砲塔彈藥箱可以裝）`), false;
  }
  if (run.parts < a.cost) {
    const what = a.act === 'build' ? `蓋${name}` : a.act === 'fix' ? `修${name}` : `升到 Lv${turretLevel(trainTurret(world, slot)) + 1}`;
    return say(`${what}要 ${a.cost} 個零件（全隊有 ${run.parts} 個）`), false;
  }
  run.parts -= a.cost;
  let k = trainTurret(world, slot);
  if (a.act === 'build') {
    k = placeTrainTurret(world, { lv: 1, hp: TURRET.hp, ammo: 0, kind: a.tk }, slot);
    if (k.kind === 'flame') {
      if ((run.fuel ?? 0) >= TFLAME.keep) {
        run.fuel = Math.round((run.fuel - TFLAME.fuel) * 10) / 10;
        k.fuel = FLAME.fuel; // 1.26.0 全隊燃料夠：蓋好就順便加滿
      }
    } else if (run.tammo > 0) {
      run.tammo--;
      k.ammo = TTURRET.box; // 有彈藥箱：蓋好就順便裝一箱
    }
  } else if (a.act === 'fuel') {
    run.fuel = Math.round((run.fuel - TFLAME.fuel) * 10) / 10; // 1.26.0 火焰塔加滿：全隊燃料 −1
    k.fuel = FLAME.fuel;
  } else if (a.act === 'fix') {
    k.broken = false;
    k.hp = TURRET.hp;
  } else if (a.act === 'load') {
    run.tammo--;
    k.ammo = Math.min(TTURRET.cap, (k.ammo ?? 0) + TTURRET.box);
  } else k.level = turretLevel(k) + 1;
  k.useAt = world.time + 1;
  world.events.push({ type: 'tbuild', what: ['build', 'fix', 'load', 'up', 'auto', 'fuel'].indexOf(a.act), lv: turretLevel(k), by: p.id, x: k.x, y: k.y, k: TKINDS.indexOf(k.kind) });
  return true;
}

// 1.15.0 使用者：升到最滿（Lv5）的砲塔：打完一箱（砲塔裡空出一箱的位置，跟按 E 裝一樣）自己從全隊的砲塔彈藥箱裝下一箱，不用按 E
//   沒有彈藥箱就不裝；壞了不裝（修好了再裝）
export function trainTurretAuto(world, k) {
  const run = world.zm?.train?.run;
  if (!run || !k?.train || k.kind === 'flame' || k.broken || turretLevel(k) < TURRET_MAX_LV) return false; // 1.26.0 火焰塔不會自己加燃料
  if ((k.ammo ?? 0) > TTURRET.cap - TTURRET.box || !(run.tammo > 0)) return false;
  run.tammo--;
  k.ammo = Math.min(TTURRET.cap, (k.ammo ?? 0) + TTURRET.box);
  world.events.push({ type: 'tbuild', what: 4, lv: turretLevel(k), by: -1, x: k.x, y: k.y, k: TKINDS.indexOf(k.kind) });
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
  if (!best) {
    // 1.26.0 旁邊是空的砲塔座：換要蓋哪一種（機槍塔 → 霰彈塔 → 火焰塔）
    const spots = turretSpots(layOf(world));
    const slot = spots.findIndex((s, i) => !trainTurret(world, i) && Math.hypot(s.x - p.x, s.y - p.y) <= TTURRET.switchRange);
    if (slot < 0) return false;
    const T = zm.train;
    const next = TKINDS[(TKINDS.indexOf(turretPlan(world, slot)) + 1) % TKINDS.length];
    T.plan = [...(T.plan ?? [])];
    while (T.plan.length <= slot) T.plan.push('mg');
    T.plan[slot] = next;
    world.events.push({ type: 'tplan', slot, k: TKINDS.indexOf(next), by: p.id, x: spots[slot].x, y: spots[slot].y });
    return true;
  }
  best.off = !best.off;
  world.events.push({ type: 'tturretOff', on: !best.off, by: p.id, x: best.x, y: best.y });
  return true;
}
