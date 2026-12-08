// 火車模式的蓋東西（0.80，第 5 批的第一步）：零件、平車上的砲塔。
//   零件（run.parts）：全隊共用，蓋砲塔、升級、修。砲塔彈藥箱（run.tammo）：全隊的庫存，站在砲塔旁邊按 E 裝進去（一箱 TTURRET.box 發）
//   砲塔（run.turret = { lv, hp, ammo }）：用殭屍模式的機槍塔（zm.turrets 裡 train: true、owner -1 的那一座），每一站照 run.turret 放回砲塔座；
//     換世界的時候把現在的樣子記回 run.turret（trainrun.js 的 nextRun、nextWorldRun）
//   E（站在砲塔座旁邊）：還沒蓋 → 蓋；壞了 → 修；子彈不滿一箱的空間、有彈藥箱 → 裝一箱；不然 → 升級（1.15.0 Lv5：自己裝，trainTurretAuto）
import { TTURRET, turretSpots, layOf, TKINDS, TKIND_NAME, TBUILD, TFLAME, TSPIKE, WINX, CAR_TYPES, cleanTspec, TGUN_KINDS, buildKinds, TSHELL, TSHELL_KINDS, TBOLT, TNAIL, TGUNS, TMOD, TAIM, cleanAim, cleanMod, TSUPPORT, TRACK } from '../data/train.js';
import { TURRET_MAX_LV } from '../data/asylum.js';
import { TURRET, FLAME, turretLevel } from './zombies.js';
import { dealDamage } from './combat.js';
import { ENEMIES } from '../data/enemies.js';
import { findInteractable } from './containers.js';
import { cabDoorBuild } from './traincab.js';
import { rackUse } from './traincars.js';

// 1.33.0 這一個世界的火車掛著這一種車廂（機廠剛買的下一段路才算）
function carOn(world, type) {
  return layOf(world).cars.some((c) => c.type === type);
}

// 1.44.0 這一種砲塔用哪一種彈藥：key（run 裡的庫存：tammo 砲塔彈藥箱、shells 砲彈箱）、box 一箱幾發、cap 最多裝幾發、name；火焰塔、探照燈：null
export function ammoOf(kind) {
  if (TSHELL_KINDS.includes(kind)) return { key: 'shells', box: TSHELL.box, cap: TSHELL.cap, name: '砲彈箱', unit: '顆' };
  if (kind === 'ballista') return { key: 'tammo', box: TBOLT.box, cap: TBOLT.cap, name: '砲塔彈藥箱', unit: '支' }; // 1.45.0 一箱做成 15 支大箭
  if (kind === 'nail') return { key: 'parts', box: TNAIL.per * TNAIL.parts, cap: TNAIL.cap, name: '零件', unit: '根', auto: true }; // 1.45.0 釘子：自己拿零件裝（不用按 E）
  if (TGUN_KINDS.includes(kind)) return { key: 'tammo', box: TTURRET.box, cap: TTURRET.cap, name: '砲塔彈藥箱', unit: '發' };
  return null;
}

// 1.33.0 這一座砲塔的專精（Lv5 的機槍塔、霰彈塔；機廠選的那一種）：沒有 null
export function tspecOf(world, k) {
  if (!k?.train || !TGUN_KINDS.includes(k.kind) || turretLevel(k) < TURRET_MAX_LV) return null; // 1.43.0 重機槍塔、狙擊塔也算
  return cleanTspec(world.zm?.train?.run?.tspec);
}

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
    level: TSUPPORT.includes(kind) ? 1 : turretLevel({ level: t.lv }), ammo: ammoOf(kind) ? Math.max(0, Math.min(ammoOf(kind).cap, Math.round(t.ammo ?? 0))) : 0, off: t.off === true, // 1.12.0 off：關掉了（不開火）；1.44.0 榴彈塔、迫擊砲：砲彈（最多 TSHELL.cap）；1.47.0 輔助：一直是 Lv1
    ...(kind === 'flame' ? { fuel: Math.max(0, Math.min(FLAME.fuel, Number.isFinite(t.fuel) ? t.fuel : 0)), tickT: 0, firing: false } : {}), // 1.26.0 火焰塔：燃料罐（秒）
    mod: cleanMod(t.mod), aim: cleanAim(t.aim), modPick: 0, // 1.46.0 Lv3 改裝、攻擊目標
    ...(S.use ? { ux: S.use.x + 0.5, uy: S.use.y + 0.5 } : {}), // 1.46.0 車頭前面的：操作盤的位置（B 量距離用這裡）
  };
  zm.turrets.push(k);
  return k;
}

// 1.26.0 空的砲塔座按 E 會蓋哪一種（B 換）
export function turretPlan(world, slot = 0) {
  const k = world.zm?.train?.plan?.[slot];
  return buildKinds(world.zm?.train?.run).includes(k) ? k : 'mg'; // 1.43.0 要藍圖的：房長沒解鎖就是機槍塔
}

// 換世界的時候：砲塔現在的樣子（沒蓋：null）
export function turretState(world, slot = 0) {
  const k = trainTurret(world, slot);
  const R = world.zm?.train?.run;
  if (!k) return (slot >= 2 ? R?.tx?.[slot - 2] : slot ? R?.turret2 : R?.turret) ?? null; // 1.34.0 平車擴充的兩座：run.tx
  return { lv: turretLevel(k), hp: k.broken ? 0 : Math.round(k.hp), ammo: k.ammo ?? 0, ...(k.off ? { off: true } : {}), ...(k.mod ? { mod: k.mod } : {}), ...(k.aim && k.aim !== 'auto' ? { aim: k.aim } : {}), ...(k.kind !== 'mg' ? { kind: k.kind } : {}), ...(k.kind === 'flame' ? { fuel: Math.round((k.fuel ?? 0) * 10) / 10 } : {}) }; // 1.26.0 種類、火焰塔的燃料；1.46.0 改裝、攻擊目標
}

// E 這一下會做什麼（介面的提示也用）：{ act: 'build'|'fix'|'load'|'fuel'|'up'|'max', cost, tk: 哪一種 }
export function turretAction(world, slot = 0) {
  const run = world.zm.train.run;
  const k = trainTurret(world, slot);
  if (!k) return { act: 'build', cost: TBUILD[turretPlan(world, slot)], tk: turretPlan(world, slot) }; // 1.26.0 照 B 選的種類
  if (k.broken) return { act: 'fix', cost: TTURRET.fix, tk: k.kind };
  if (k.kind === 'rack') return { act: 'take', cost: 0, tk: k.kind }; // 1.47.0 彈藥架：E 拿子彈
  if (TSUPPORT.includes(k.kind)) return { act: 'max', cost: 0, tk: k.kind }; // 1.27.0 探照燈：不用子彈、不能升級（1.47.0 誘餌喇叭也是）
  if (turretLevel(k) >= 3 && !k.mod) return { act: 'mod', cost: 0, tk: k.kind, pick: TMOD.kinds[k.modPick ?? 0] }; // 1.46.0 Lv3 改裝二選一（E 選，B 換另一種）
  if (k.kind === 'flame') {
    if ((k.fuel ?? 0) < FLAME.fuel * TFLAME.low && ((run.fuel ?? 0) >= TFLAME.fuel || carOn(world, 'oil'))) return { act: 'fuel', cost: 0, tk: k.kind }; // 1.33.0 油罐車廂：從油罐抽 // 1.26.0 火焰塔：燒火車的燃料
  } else if (ammoOf(k.kind) && !ammoOf(k.kind).auto && (k.ammo ?? 0) <= ammoOf(k.kind).cap - ammoOf(k.kind).box && run[ammoOf(k.kind).key] > 0) return { act: 'load', cost: 0, tk: k.kind }; // 1.45.0 釘槍塔：自己拿零件（不用 E） // 1.44.0 榴彈塔、迫擊砲裝砲彈箱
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
  if (a.act === 'take') return rackTake(world, p, k0); // 1.47.0 彈藥架：拿子彈（不用零件）
  if (a.act === 'max') {
    const k = trainTurret(world, slot);
    if (TSUPPORT.includes(k.kind)) return say(`${name}不用子彈，也不能升級`), false; // 1.27.0（1.47.0 誘餌喇叭）
    if (k.kind === 'flame') return say((k.fuel ?? 0) >= FLAME.fuel * TFLAME.low ? '火焰塔已經是最高級了（燃料罐還有一半以上）' : '火焰塔已經是最高級了（全隊沒有燃料可以加）'), false; // 1.26.0
    const A = ammoOf(k.kind); // 1.44.0 砲彈箱
    if (A?.auto) return say(`${name}已經是最高級了（釘子用完自己拿全隊的零件）`), false; // 1.46.1 審查
    return say((k.ammo ?? 0) >= A.cap ? `${name}已經是最高級、${A.key === 'shells' ? '砲彈' : '子彈'}也是滿的` : `${name}已經是最高級了（沒有${A.name}可以裝）`), false;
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
      if (carOn(world, 'oil')) k.fuel = FLAME.fuel; // 1.33.0 油罐車廂：從油罐抽（不用全隊的燃料）
      else if ((run.fuel ?? 0) >= TFLAME.keep) {
        run.fuel = Math.round((run.fuel - TFLAME.fuel) * 10) / 10;
        k.fuel = FLAME.fuel; // 1.26.0 全隊燃料夠：蓋好就順便加滿
      }
    } else if (ammoOf(k.kind) && !ammoOf(k.kind).auto && run[ammoOf(k.kind).key] > 0) {
      run[ammoOf(k.kind).key]--;
      k.ammo = ammoOf(k.kind).box; // 有彈藥箱：蓋好就順便裝一箱（1.44.0 榴彈塔、迫擊砲：砲彈箱）
    }
  } else if (a.act === 'fuel') {
    if (!carOn(world, 'oil')) run.fuel = Math.round((run.fuel - TFLAME.fuel) * 10) / 10; // 1.26.0 火焰塔加滿：全隊燃料 −1（1.33.0 油罐車廂：從油罐抽）
    k.fuel = FLAME.fuel;
  } else if (a.act === 'fix') {
    k.broken = false;
    k.hp = TURRET.hp;
  } else if (a.act === 'mod') {
    k.mod = a.pick; // 1.46.0 Lv3 改裝
  } else if (a.act === 'load') {
    const A = ammoOf(k.kind); // 1.44.0 砲彈箱
    run[A.key]--;
    k.ammo = Math.min(A.cap, (k.ammo ?? 0) + A.box);
  } else k.level = turretLevel(k) + 1;
  k.useAt = world.time + 1;
  world.events.push({ type: 'tbuild', what: ['build', 'fix', 'load', 'up', 'auto', 'fuel', 'mod'].indexOf(a.act), lv: turretLevel(k), by: p.id, x: k.x, y: k.y, k: TKINDS.indexOf(k.kind), ...(a.act === 'mod' ? { m: TMOD.kinds.indexOf(k.mod) } : {}) }); // 1.46.0 what 6：改裝（m：哪一種）
  return true;
}

// ---------- 1.27.0 尖刺護欄（窗外的陷阱；run.spikes[wi] = 還剩多少，0：沒有） ----------

export function spikeAt(world, wi) {
  return Math.max(0, world.zm?.train?.run?.spikes?.[wi] ?? 0);
}

// 這一扇窗（w：zm.windows 的一格）按 B 會做什麼：{ act: 'new'（裝）| 'renew'（剩不到一半：換新的）| 'ok'（還好好的）, w, left（剩幾成） }
//   1.27.1 審查：B 照現在對著的窗戶（E 的提示那一扇；trainTurretSwitch），不是最近的
export function spikeInfo(world, w) {
  const left = spikeAt(world, w.wi) / TSPIKE.hp;
  return { act: left <= 0 ? 'new' : left < TSPIKE.low ? 'renew' : 'ok', w, left };
}

// 1.49.0 試玩：旁邊有砲塔（或空的砲塔座），按 B 會花零件買尖刺護欄：第一下只提示，SPIKE_CONFIRM 秒內對著同一扇窗再按一次才買。回傳 true：這一下是提示
const SPIKE_CONFIRM = 2.5;
function spikeConfirm(world, p, w) {
  const a = spikeInfo(world, w);
  const run = world.zm.train.run;
  if (!a || a.act === 'ok' || (run.parts ?? 0) < TSPIKE.cost || !turretClose(world, p)) return false;
  if (p.spikeArm && p.spikeArm.wi === w.wi && world.time - p.spikeArm.t <= SPIKE_CONFIRM) {
    p.spikeArm = null;
    return false;
  }
  p.spikeArm = { wi: w.wi, t: world.time };
  world.events.push({ type: 'notice', id: p.id, text: `再按一次 B：在這扇窗外裝尖刺護欄（${TSPIKE.cost} 個零件）。要換砲塔：轉過去對著砲塔再按 B` });
  return true;
}
function turretClose(world, p) {
  const R = TTURRET.switchRange;
  if ((world.zm.turrets ?? []).some((k) => k.train && Math.hypot((k.ux ?? k.x) - p.x, (k.uy ?? k.y) - p.y) <= R)) return true;
  const at = (s) => (s.use ? { x: s.use.x + 0.5, y: s.use.y + 0.5 } : s);
  return turretSpots(layOf(world)).some((s) => s && Math.hypot(at(s).x - p.x, at(s).y - p.y) <= R);
}

export function trainSpikeUse(world, p, w) {
  const zm = world.zm;
  const run = zm?.train?.run;
  const a = w ? spikeInfo(world, w) : null;
  if (!run || !a) return false;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  if (a.act === 'ok') return say(`這扇窗外的尖刺護欄還好好的（還剩 ${Math.round(a.left * 100)}%）`), false;
  if ((run.parts ?? 0) < TSPIKE.cost) return say(`尖刺護欄要 ${TSPIKE.cost} 個零件（全隊有 ${run.parts ?? 0} 個）`), false;
  run.parts -= TSPIKE.cost;
  run.spikes = [...(run.spikes ?? [])];
  while (run.spikes.length <= a.w.wi) run.spikes.push(0);
  run.spikes[a.w.wi] = TSPIKE.hp;
  world.events.push({ type: 'tspike', by: p.id, wi: a.w.wi, renew: a.act === 'renew', x: a.w.x + 0.5, y: a.w.y + 0.5 });
  return true;
}

// 窗外拆窗戶的殭屍被刺到（zombies.js 的 tear 呼叫）：每 TSPIKE.tick 秒扣一次；護欄跟著磨損，磨完就壞了
export function spikeTick(world, e, w, dt) {
  const run = world.zm?.train?.run;
  const left = spikeAt(world, w.wi);
  if (!run || left <= 0) return;
  e.spikeT = (e.spikeT ?? 0) + dt;
  if (e.spikeT < TSPIKE.tick) return;
  e.spikeT = 0;
  const d = Math.min(left, TSPIKE.dps * TSPIKE.tick * (e.zboss ? TSPIKE.boss : 1));
  run.spikes = [...run.spikes];
  run.spikes[w.wi] = left - d;
  dealDamage(world, e, d, { ...SPIKE_SRC, x: w.x + 0.5 + w.dx, y: w.y + 0.5 + w.dy }, SPIKE_DEF, { bleed: 0 }); // 1.27.1 審查：從窗外刺（之前沒有位置：倒下的方向是 NaN）
  if (run.spikes[w.wi] <= 0) {
    run.spikes[w.wi] = 0;
    world.events.push({ type: 'tspikeBreak', wi: w.wi, x: w.x + 0.5, y: w.y + 0.5 });
  }
}
const SPIKE_DEF = { name: '尖刺護欄', rarity: 'common' };

// 1.32.0 窗戶的最後一級（機廠，第二段開始）：電網、尖刺窗打正在拆這扇窗的殭屍（厚鋼板只是拆得慢：data/train.js 的 winTear）
export function winxTick(world, e, w, dt) {
  const run = world.zm?.train?.run;
  if (!run?.winX?.[w.wi]) return;
  const at = { x: w.x + 0.5 + w.dx, y: w.y + 0.5 + w.dy };
  if (run.winBr === 'elec') {
    const E = WINX.elec;
    e.elecT = (e.elecT ?? 0) + dt;
    if (e.elecT < E.every) return;
    e.elecT = 0;
    dealDamage(world, e, E.dmg * (e.zboss || e.ot ? E.boss : 1) * (carOn(world, 'power') ? CAR_TYPES.power.elec : 1) * (ENEMIES[e.type]?.wet ?? 1), { ...WINX_SRC, name: '電網', ...at }, ELEC_DEF, { bleed: 0 }); // 1.33.0 發電車廂：電得更痛
    if (!e.dead && !e.zboss && !e.ot) e.zstunUntil = Math.max(e.zstunUntil ?? 0, world.time + E.stun);
    world.events.push({ type: 'twinzap', x: w.x + 0.5, y: w.y + 0.5 });
  } else if (run.winBr === 'spike') {
    const S = WINX.spike;
    e.winSpikeT = (e.winSpikeT ?? 0) + dt;
    if (e.winSpikeT < S.tick) return;
    e.winSpikeT = 0;
    dealDamage(world, e, S.dps * S.tick * (e.zboss || e.ot ? S.boss : 1), { ...WINX_SRC, name: '尖刺窗', ...at }, WSPIKE_DEF, { bleed: 0 });
  }
}
const ELEC_DEF = { name: '電網', rarity: 'common' };
const WSPIKE_DEF = { name: '尖刺窗', rarity: 'common' };
const WINX_SRC = { id: -1, kind: 'trap', turret: true }; // 算砲塔打死的（掉東西、不算誰的擊殺）
const SPIKE_SRC = { id: -1, kind: 'trap', name: '尖刺護欄', turret: true }; // 算砲塔打死的（掉東西、不算誰的擊殺）

// 1.15.0 使用者：升到最滿（Lv5）的砲塔：打完一箱（砲塔裡空出一箱的位置，跟按 E 裝一樣）自己從全隊的砲塔彈藥箱裝下一箱，不用按 E
//   沒有彈藥箱就不裝；壞了不裝（修好了再裝）
export function trainTurretAuto(world, k) {
  const run = world.zm?.train?.run;
  const A = ammoOf(k?.kind); // 1.44.0 榴彈塔、迫擊砲：砲彈箱
  if (A?.auto) return nailFeed(world, k); // 1.45.0 釘槍塔：沒釘子了自己拿零件
  if (!run || !k?.train || !A || k.broken || (turretLevel(k) < TURRET_MAX_LV && !layOf(world).cars.some((c) => c.type === 'ammo') && !rackNear(world, k))) return false; // 1.47.0 旁邊有彈藥架：也自己裝 // 1.32.0 掛著彈藥車廂（機廠剛買的下一段路才算）：每一座都自己裝 // 1.26.0 火焰塔不會自己加燃料；1.27.0 探照燈不用子彈
  if ((k.ammo ?? 0) > A.cap - A.box || !(run[A.key] > 0)) return false;
  run[A.key]--;
  k.ammo = Math.min(A.cap, (k.ammo ?? 0) + A.box);
  world.events.push({ type: 'tbuild', what: 4, lv: turretLevel(k), by: -1, x: k.x, y: k.y, k: TKINDS.indexOf(k.kind) });
  return true;
}

// 1.47.0 彈藥架旁邊（TRACK.near 格內；開著、沒壞）的砲塔：打完一箱自己裝下一箱
export function rackNear(world, k) {
  return (world.zm?.turrets ?? []).some((q) => q.train && q.kind === 'rack' && q !== k && !q.broken && !q.off && Math.hypot(q.x - k.x, q.y - k.y) <= TRACK.near);
}
// 1.47.0 彈藥架：按 E 拿手上那把槍的子彈（traincars.js 的 rackUse：每一站每個人一次）；壞了、關著拿不到
function rackTake(world, p, k) {
  if (!k || k.broken) return false;
  if (k.off) return world.events.push({ type: 'notice', id: p.id, text: '彈藥架關著（B 打開）' }), false;
  return rackUse(world, p, true);
}

// 1.45.0 釘槍塔：釘子不到一次的量了，從全隊的零件拿 TNAIL.parts 個裝 TNAIL.per 根（全隊零件剩 keep 個以下不拿；壞了、關著不拿）
function nailFeed(world, k) {
  const run = world.zm?.train?.run;
  if (!run || k.broken || k.off || (k.ammo ?? 0) >= TNAIL.per || (run.parts ?? 0) - TNAIL.parts < TNAIL.keep) return false;
  run.parts -= TNAIL.parts;
  k.ammo = Math.min(TNAIL.cap, (k.ammo ?? 0) + TNAIL.per * TNAIL.parts);
  return true;
}

// 1.45.0 弩砲的箭撿回來（zombies.js 的掉落）：放回箭最少、還裝得下的那一座弩砲；都滿了（或沒有弩砲）：null（箭留在地上）
export function boltHome(world) {
  let best = null;
  for (const k of world.zm?.turrets ?? []) if (k.train && k.kind === 'ballista' && (k.ammo ?? 0) < TBOLT.cap && (!best || k.ammo < best.ammo)) best = k;
  return best;
}

// 1.45.0 手動機槍座：坐上去（p.man = 砲塔的 id）、下來
export function manOn(world, p, k) {
  const other = world.players.find((q) => q !== p && q.man === k.id && !q.dead && !q.result);
  if (other) return world.events.push({ type: 'notice', id: p.id, text: `${other.name} 在用這座機槍座` }), false;
  if (k.broken) return world.events.push({ type: 'notice', id: p.id, text: '機槍座壞了：按 E 修好才能用' }), false;
  p.man = k.id;
  p.manning = true; // 畫面、提示用（加入的人照 tman 事件設）
  p.using = null;
  p.reloadT = 0;
  k.manFire = false;
  world.events.push({ type: 'tman', id: p.id, on: true, x: k.x, y: k.y });
  return true;
}
export function manOff(world, p) {
  if (p.man === undefined || p.man === null) return false;
  const k = world.zm?.turrets?.find((q) => q.id === p.man);
  if (k) k.manFire = false;
  p.man = null;
  p.manning = false;
  world.events.push({ type: 'tman', id: p.id, on: false, x: p.x, y: p.y });
  return true;
}
// 坐在機槍座上（player.js 的 updatePlayer，倒地、被抓住之前已經下來了）：不能走；滑鼠瞄準（砲塔轉過去），按著左鍵開火（zombies.js 的 updateTurrets）；B 下來
//   機槍座壞了、不見了、離太遠：下來
export function manTick(world, p, input, dt) {
  const k = world.zm?.turrets?.find((q) => q.id === p.man);
  if (!k || k.broken || k.kind !== 'manual' || Math.hypot((k.ux ?? k.x) - p.x, (k.uy ?? k.y) - p.y) > TTURRET.switchRange + 0.5 || input.placePressed) return void manOff(world, p); // 1.46.1 審查：車頭前面的照操作盤量距離
  p.moving = false;
  p.vx = 0;
  p.vy = 0;
  if (Number.isFinite(input.aimX) && Number.isFinite(input.aimY)) {
    const dx = input.aimX - p.x;
    const dy = input.aimY - p.y;
    if (dx * dx + dy * dy > 0.01) p.angle = Math.atan2(dy, dx);
    const kx = input.aimX - k.x;
    const ky = input.aimY - k.y;
    if (kx * kx + ky * ky > 0.25) k.aimTo = Math.atan2(ky, kx);
  }
  k.manFire = Boolean(input.fireHeld);
  k.manT = world.time;
  void dt;
}

// 1.12.0 使用者：砲塔的開關（B）：站在砲塔旁邊（switchRange 格內，最近的那一座）按 B，開火 ↔ 停火（停火的時候不打，省子彈）
export function trainTurretSwitch(world, p) {
  const zm = world.zm;
  if (!zm?.train || zm.over || !p || p.dead || p.downed || p.result) return false;
  // 1.27.1 審查：對著窗戶（E 的提示是那一扇窗）：尖刺護欄。之前旁邊有砲塔就先開關砲塔，提示寫的跟按下去的不一樣
  const t = findInteractable(world, p);
  if (t?.kind === 'tcabdoor') return cabDoorBuild(world, p); // 1.31.5 鍋爐房前面的安全門
  const tw = t?.kind === 'zwindow' ? zm.windows.find((q) => q.x === t.x && q.y === t.y) : null;
  if (tw && spikeConfirm(world, p, tw)) return false; // 1.49.0 試玩：旁邊有砲塔的時候要再按一次（之前想換砲塔，剛好對著窗戶就花了 12 零件）
  if (tw) return trainSpikeUse(world, p, tw);
  let best = null;
  let bd = TTURRET.switchRange;
  for (const k of zm.turrets ?? []) {
    if (!k.train) continue;
    const d = Math.hypot((k.ux ?? k.x) - p.x, (k.uy ?? k.y) - p.y); // 1.46.0 車頭前面的：照駕駛室的操作盤
    if (d <= bd) {
      bd = d;
      best = k;
    }
  }
  if (!best) {
    // 1.26.0 旁邊是空的砲塔座：換要蓋哪一種（機槍塔 → 霰彈塔 → 火焰塔 → 探照燈 → 1.43.0 有藍圖的）
    const spots = turretSpots(layOf(world));
    const at = (s) => (s.use ? { x: s.use.x + 0.5, y: s.use.y + 0.5 } : s); // 1.46.0 車頭前面的：照駕駛室的操作盤
    const slot = spots.findIndex((s, i) => s && !trainTurret(world, i) && Math.hypot(at(s).x - p.x, at(s).y - p.y) <= TTURRET.switchRange); // 1.34.0 第 1 座可能是 null
    if (slot < 0) return false;
    const T = zm.train;
    const kinds = buildKinds(T.run);
    const next = kinds[(kinds.indexOf(turretPlan(world, slot)) + 1) % kinds.length];
    T.plan = [...(T.plan ?? [])];
    while (T.plan.length <= slot) T.plan.push('mg');
    T.plan[slot] = next;
    world.events.push({ type: 'tplan', slot, k: TKINDS.indexOf(next), by: p.id, x: at(spots[slot]).x, y: at(spots[slot]).y });
    return true;
  }
  if (!TSUPPORT.includes(best.kind) && !best.broken && turretLevel(best) >= 3 && !best.mod) { // 1.46.0 改裝還沒選：B 換另一種（1.46.1 審查：手動機槍座也是，選好了 B 才是坐上去）
    best.modPick = ((best.modPick ?? 0) + 1) % TMOD.kinds.length;
    world.events.push({ type: 'tmodpick', m: best.modPick, by: p.id, x: best.x, y: best.y });
    return true;
  }
  if (best.kind === 'manual') return manOn(world, p, best); // 1.45.0 手動機槍座：B 坐上去（下來：manTick）
  // 1.46.0 攻擊目標：自動 → 先打硬的 → 先打窗邊的 → 停火 → 自動（探照燈：開、關）
  if (TSUPPORT.includes(best.kind)) best.off = !best.off; // 1.47.0 輔助：開、關
  else if (best.off) {
    best.off = false;
    best.aim = 'auto';
  } else {
    const i = TAIM.kinds.indexOf(cleanAim(best.aim)) + 1;
    if (i < TAIM.kinds.length) best.aim = TAIM.kinds[i];
    else Object.assign(best, { off: true, aim: 'auto' }); // 停火（再按一下：自動）
  }
  world.events.push({ type: 'tturretOff', on: !best.off, by: p.id, x: best.x, y: best.y, a: TAIM.kinds.indexOf(cleanAim(best.aim)), k: TKINDS.indexOf(best.kind) }); // 1.48.1 k：哪一種（輔助的提示寫開、關）
  return true;
}
