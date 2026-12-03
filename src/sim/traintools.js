// 1.32.1 使用者（2026-11-26）：工作台做的火車模式工具（data/items.js 的 TTOOLS、data/trainmelee.js 的 TTOOL）
//   在背包點一下用（跟醫療品一樣要花時間；sim/medical.js 的 startUse、updateMedical 叫這裡）：
//     釘板陷阱（trap）：放在腳下。殭屍踩到受傷、走得慢；踩 TTOOL.trap.uses 次就壞。車上的跟著火車走（run.ntraps），車外的留在這一站
//     臨時加固板（brace）：釘在面前那一扇窗，殭屍拆這扇的木板要 TTOOL.brace 倍時間，撐到離開這一站（T.brace）
//     鍋爐修補片（patch）：站在鍋爐旁邊，鍋爐 +TTOOL.patch
//     乘客的防咬護具（passguard）：站在車上的乘客旁邊幫他穿，他被咬扣 TTOOL.passguard 倍（穿到他下車）
//   鐵皮護臂（armguard）：放在背包裡就有效，被殭屍咬、抓、勾少扣兩成（armMul）
//   只在房主（單人）那邊算；加入的人照快照畫（tn[30] 釘板、tn[31] 加固過的窗戶）
import { TTOOLS } from '../data/items.js';
import { TTOOL } from '../data/trainmelee.js';
import { PASS_TYPES } from '../data/trainpass.js';
import { BOILER, TOP, CARS, boilerMax, layOf, trainLay } from '../data/train.js';
import { dealDamage } from './combat.js';
import { findInteractable } from './containers.js';
import { TRAP_KINDS } from '../data/train.js';
import { trapBlock, trapApply } from './traintraps.js'; // 1.48.0 陷阱（通電鐵網、拒馬、詭雷、油桶）

const say = (world, p, text) => world.events.push({ type: 'notice', id: p.id, text });

// 面前那一扇窗（E 的提示是那一扇的時候）
function facingWindow(world, p) {
  const t = findInteractable(world, p);
  return t?.kind === 'zwindow' ? world.zm.windows.find((q) => q.x === t.x && q.y === t.y) ?? null : null;
}
// 站在鍋爐旁邊（駕駛室裡）
function nearBoiler(world, p) {
  const L = layOf(world);
  return p.x > L.stand - 1.6 && p.x < L.boiler && p.y > BOILER.y0 - 0.2 && p.y < BOILER.y1 + 1.2;
}
// 旁邊、在車上的乘客（最近的）
function nearPass(world, p) {
  let best = null;
  let bd = TTOOL.reach;
  for (const e of world.entities) {
    if (!e.tpass || e.dead || e.tpass.s !== 'aboard' || PASS_TYPES[e.tpass.t]?.trouble) continue; // 1.39.1 審查（進度那邊）：搗蛋乘客不給（浪費）
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
}

// 火車的範圍（釘板在車上：跟著火車走）
export function inTrainRect(cars, x, y) {
  const lay = trainLay(cars);
  return x >= CARS.living.x0 && x < lay.loco.x1 + 1 && y >= TOP && y < TOP + 6;
}

// 開始用之前：能不能用（不能：回傳為什麼；能：null）
export function toolBlock(world, p, id) {
  const t = TTOOLS[id];
  const T = world.zm?.train;
  if (!t) return null;
  if (!T) return '只有火車模式用得到';
  if (t.tool === 'armguard') return '放在背包裡就有效（不用點）';
  if (TRAP_KINDS.includes(t.tool)) return trapBlock(world, p, t.tool); // 1.48.0
  if (t.tool === 'trap') {
    if ((T.run.ntraps?.length ?? 0) >= TTOOL.trap.max) return `釘板陷阱最多放 ${TTOOL.trap.max} 個（先等舊的踩壞）`;
    if (world.map.isSolid(Math.floor(p.x), Math.floor(p.y))) return '這裡放不了';
    return null;
  }
  if (t.tool === 'brace') {
    const w = facingWindow(world, p);
    if (!w) return '要對著一扇窗（站在車廂裡的窗邊）';
    if (T.brace?.includes(w.wi)) return '這扇窗已經加固過了（撐到離開這一站）';
    return null;
  }
  if (t.tool === 'patch') {
    if (!nearBoiler(world, p)) return '要站在鍋爐旁邊（車頭的駕駛室）';
    if ((T.run.boiler ?? 0) >= boilerMax(T.run)) return '鍋爐好好的，不用補';
    return null;
  }
  if (t.tool === 'passguard') {
    const e = nearPass(world, p);
    if (!e) return '要站在車上的乘客旁邊';
    if (e.tpass.guard) return `${e.name}已經穿了`;
    return null;
  }
  return null;
}

// 用完了（時間到）：做效果。回傳 true：用掉一個
export function applyTool(world, p, id) {
  const t = TTOOLS[id];
  const T = world.zm?.train;
  const why = toolBlock(world, p, id);
  if (!t || !T || why) {
    if (why) say(world, p, why);
    return false;
  }
  if (TRAP_KINDS.includes(t.tool)) return trapApply(world, p, t.tool); // 1.48.0
  if (t.tool === 'trap') {
    T.run.ntraps = [...(T.run.ntraps ?? []), { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, n: TTOOL.trap.uses }];
    world.events.push({ type: 'ttool', what: 0, by: p.id, x: p.x, y: p.y });
    return true;
  }
  if (t.tool === 'brace') {
    const w = facingWindow(world, p);
    T.brace = [...(T.brace ?? []), w.wi];
    world.events.push({ type: 'ttool', what: 1, by: p.id, x: w.x + 0.5, y: w.y + 0.5 });
    return true;
  }
  if (t.tool === 'patch') {
    T.run.boiler = Math.min(boilerMax(T.run), (T.run.boiler ?? 0) + TTOOL.patch);
    world.events.push({ type: 'tfix', id: p.id, hp: T.run.boiler / boilerMax(T.run) });
    world.events.push({ type: 'ttool', what: 2, by: p.id, x: p.x, y: p.y });
    return true;
  }
  if (t.tool === 'passguard') {
    const e = nearPass(world, p);
    e.tpass.guard = true;
    world.events.push({ type: 'ttool', what: 3, by: p.id, x: e.x, y: e.y });
    return true;
  }
  return false;
}

// 殭屍拆這一扇窗要幾倍時間（加固過：TTOOL.brace）
export function braceMul(world, wi) {
  return world.zm?.train?.brace?.includes(wi) ? TTOOL.brace : 1;
}

// 鐵皮護臂：被殭屍咬、抓、勾扣幾倍（火車模式、背包裡有一個就算）
export function armMul(world, t) {
  return world.zm?.train && t?.inv?.some((it) => it.id === 'train_armguard') ? TTOOL.armguard : 1;
}

const TRAP_SRC = { id: -1, kind: 'trap', name: '釘板陷阱', turret: true }; // 算砲塔打死的（照樣掉東西，不算誰的擊殺）
const TRAP_DEF = { name: '釘板陷阱', rarity: 'common' };

// 每一步（房主、單人）：殭屍踩到釘板。一隻殭屍一秒最多被扎一次；踩完 uses 次就壞
export function trapTick(world) {
  const T = world.zm?.train;
  const list = T?.run?.ntraps;
  if (!list?.length || world.mirror) return;
  const R = TTOOL.trap;
  let changed = false;
  for (const k of list) {
    for (const e of world.entities) {
      if (k.n <= 0) break;
      if (!e.horde || e.dead || e.despawn || e.tpass || (e.ntrapT ?? -9) > world.time) continue;
      if (Math.abs(e.x - k.x) > R.reach || Math.abs(e.y - k.y) > R.reach || Math.hypot(e.x - k.x, e.y - k.y) > R.reach) continue;
      e.ntrapT = world.time + R.gap;
      e.zslowMul = e.zslowUntil > world.time ? Math.min(e.zslowMul ?? 1, R.slowMul) : R.slowMul; // 已經被燒慢了：照比較慢的
      e.zslowUntil = Math.max(e.zslowUntil ?? 0, world.time + R.slow);
      dealDamage(world, e, R.dmg * (e.zboss ? R.boss : 1), { ...TRAP_SRC, x: k.x, y: k.y }, TRAP_DEF, { bleed: 0 });
      k.n--;
      changed = true;
      if (k.n <= 0) world.events.push({ type: 'ttool', what: 4, by: -1, x: k.x, y: k.y });
    }
  }
  if (changed) T.run.ntraps = list.filter((k) => k.n > 0);
}

// 換世界：車上的釘板跟著火車走，車外的留在這一站（trainrun.js 的 cleanRun）
export function cleanTraps(v, cars) {
  if (!Array.isArray(v)) return [];
  return v.filter((k) => k && Number.isFinite(k.x) && Number.isFinite(k.y) && Number.isInteger(k.n) && k.n > 0 && inTrainRect(cars, k.x, k.y))
    .slice(0, TTOOL.trap.max).map((k) => ({ x: Math.round(k.x * 10) / 10, y: Math.round(k.y * 10) / 10, n: Math.min(TTOOL.trap.uses, k.n) }));
}
