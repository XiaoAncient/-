// 1.48.0 陷阱（第 14 批的第二步，2026-12-03 使用者選的）：工作台做的工具（data/items.js 的 TTOOLS），在背包點一下用
//   （開始、用完照 sim/traintools.js 的 toolBlock、applyTool：新的四種轉到這裡）
//   通電鐵網（wire）：對著一扇窗裝在窗外，正在拆這扇窗的殭屍每 zap 秒被電一下（扣血、停一下），電 uses 下就壞。跟著火車走（run.wires[wi]）
//   拒馬（cheval）：放在腳下，r 格內的殭屍走得很慢、一直被刺；耐久用完就壞
//   詭雷（mine）：放在腳下，殭屍靠近 r 格就爆（delay 秒後；炸不到人、炸不到自己的彈藥車廂：跟砲塔的爆炸一樣）
//   油桶（barrel）：放在腳下，殭屍撞到、被炸到就破，地上一片火（dur 秒）
//   拒馬、詭雷、油桶在車上的跟著火車走，車外的留在這一站（run.xtraps，跟釘板陷阱一樣）
//   只在房主（單人）那邊算；加入的人照快照畫（tn[34] 陷阱、tn[35] 通電鐵網）
import { TTRAP, TRAP_KINDS, CAR_TYPES, layOf } from '../data/train.js';
import { ENEMIES } from '../data/enemies.js';
import { dealDamage } from './combat.js';
import { findInteractable } from './containers.js';
import { turretBlast, spawnFire } from './throwables.js';
import { inTrainRect } from './traintools.js';
import { lineClear } from './visibility.js';
import { BULLETPROOF } from './tiles.js';

const say = (world, p, text) => world.events.push({ type: 'notice', id: p.id, text });
const SRC = { id: -1, kind: 'trap', turret: true }; // 算砲塔打死的（照樣掉東西，不算誰的擊殺）
const DEF = { wire: { name: '通電鐵網', rarity: 'common' }, cheval: { name: '拒馬', rarity: 'common' } };

function facingWindow(world, p) {
  const t = findInteractable(world, p);
  return t?.kind === 'zwindow' ? world.zm.windows.find((q) => q.x === t.x && q.y === t.y) ?? null : null;
}

// 這一扇窗外的通電鐵網還能電幾下（0：沒有）
export function wireAt(world, wi) {
  return Math.max(0, world.zm?.train?.run?.wires?.[wi] ?? 0);
}

// 用之前：能不能用（不能：為什麼；能：null）
export function trapBlock(world, p, tool) {
  const T = world.zm?.train;
  if (!T) return '只有火車模式用得到';
  if (tool === 'wire') {
    const w = facingWindow(world, p);
    if (!w) return '要對著一扇窗（站在車廂裡的窗邊）';
    if (wireAt(world, w.wi) > TTRAP.wire.uses / 2) return '這扇窗外的通電鐵網還好好的';
    return null;
  }
  if (world.map.isSolid(Math.floor(p.x), Math.floor(p.y))) return '這裡放不了';
  const n = (T.run.xtraps ?? []).filter((k) => k.k === tool).length;
  if (n >= TTRAP[tool].max) return `${DEF[tool]?.name ?? TTRAP[tool].name}最多放 ${TTRAP[tool].max} 個`;
  if ((T.run.xtraps ?? []).some((k) => Math.hypot(k.x - p.x, k.y - p.y) < 0.8)) return '這裡已經有一個了（往旁邊站一點）';
  return null;
}

// 用完了：放下去。回傳 true：用掉一個
export function trapApply(world, p, tool) {
  const T = world.zm.train;
  if (tool === 'wire') {
    const w = facingWindow(world, p);
    T.run.wires = [...(T.run.wires ?? [])];
    while (T.run.wires.length <= w.wi) T.run.wires.push(0);
    T.run.wires[w.wi] = TTRAP.wire.uses;
    world.events.push({ type: 'txtrap', what: 0, k: TRAP_KINDS.indexOf('wire'), by: p.id, x: w.x + 0.5, y: w.y + 0.5 });
    return true;
  }
  T.run.xtraps = [...(T.run.xtraps ?? []), { k: tool, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, n: TTRAP[tool].n }];
  world.events.push({ type: 'txtrap', what: 0, k: TRAP_KINDS.indexOf(tool), by: p.id, x: p.x, y: p.y });
  return true;
}

// 窗外拆窗戶的殭屍被通電鐵網電到（zombies.js 的 tear 呼叫，跟尖刺護欄一樣）
export function wireTick(world, e, w, dt) {
  const run = world.zm?.train?.run;
  const left = wireAt(world, w.wi);
  if (!run || left <= 0 || e.dead) return; // 1.48.1 審查：死掉的不電
  const W = TTRAP.wire;
  e.wireT = (e.wireT ?? 0) + dt;
  if (e.wireT < W.zap) return;
  e.wireT = 0;
  const boss = Boolean(e.zboss || e.ot);
  const power = layOf(world).cars.some((c) => c.type === 'power') ? CAR_TYPES.power.elec : 1; // 發電車廂：電得更痛
  dealDamage(world, e, W.dmg * (boss ? W.boss : 1) * power * (ENEMIES[e.type]?.wet ?? 1), { ...SRC, name: '通電鐵網', x: w.x + 0.5 + w.dx, y: w.y + 0.5 + w.dy }, DEF.wire, { bleed: 0 });
  if (!e.dead && !boss) e.zstunUntil = Math.max(e.zstunUntil ?? 0, world.time + W.stun);
  run.wires = [...run.wires];
  run.wires[w.wi] = left - 1;
  world.events.push({ type: 'twinzap', x: w.x + 0.5, y: w.y + 0.5 });
  if (left - 1 <= 0) world.events.push({ type: 'txtrap', what: 1, k: TRAP_KINDS.indexOf('wire'), by: -1, x: w.x + 0.5, y: w.y + 0.5 });
}

// 爆炸（手榴彈、砲塔、詭雷）炸到：詭雷跟著爆（等一下）、油桶破掉（throwables.js 的 explode 呼叫）
export function trapBlast(world, x, y, radius) {
  const list = world.zm?.train?.run?.xtraps;
  if (!list?.length || world.mirror) return;
  for (const k of list) {
    if (k.n <= 0 || Math.hypot(k.x - x, k.y - y) > radius) continue;
    if (k.k === 'mine' && !(k.fuse > 0)) k.fuse = 0.15;
    else if (k.k === 'barrel') burst(world, k);
  }
}

function burst(world, k) {
  const B = TTRAP.barrel;
  k.n = 0;
  spawnFire(world, k.x, k.y, { radius: B.radius, dur: B.dur, owner: -1, ownerName: '油桶', loud: true, trap: true }); // 1.48.1 審查：trap：燒不到人、燒死的算砲塔打死的（掉東西）
  world.events.push({ type: 'txtrap', what: 2, k: TRAP_KINDS.indexOf('barrel'), by: -1, x: k.x, y: k.y });
}

const foe = (e) => (e.horde || e.traid) && !e.dead && !e.despawn && !e.tpass && !e.tally; // 1.48.1 審查：人類敵人也會踩到

// 每一步（房主、單人）：拒馬刺、擋；詭雷、油桶有殭屍靠近
export function xtrapTick(world, dt) {
  const T = world.zm?.train;
  const list = T?.run?.xtraps;
  if (!list?.length || world.mirror) return;
  let changed = false;
  for (const k of list) {
    if (k.n <= 0) continue;
    const R = TTRAP[k.k];
    if (k.k === 'mine' && k.fuse > 0) {
      k.fuse -= dt;
      if (k.fuse <= 0) {
        k.n = 0;
        changed = true;
        turretBlast(world, k.x, k.y, { radius: R.radius, damage: R.dmg, pen: 3, noise: 80, boss: R.boss }, '詭雷');
        world.events.push({ type: 'txtrap', what: 2, k: TRAP_KINDS.indexOf('mine'), by: -1, x: k.x, y: k.y });
      }
      continue;
    }
    const near = world.entities.filter((e) => foe(e) && Math.abs(e.x - k.x) <= R.r + 0.4 && Math.abs(e.y - k.y) <= R.r + 0.4 && Math.hypot(e.x - k.x, e.y - k.y) <= R.r + (e.radius ?? 0.3) && lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)); // 1.48.1 審查：隔著車廂的牆不算
    if (!near.length) continue;
    if (k.k === 'mine') {
      k.fuse = R.delay; // 喀一聲，等一下才爆
      world.events.push({ type: 'txtrap', what: 3, k: TRAP_KINDS.indexOf('mine'), by: -1, x: k.x, y: k.y });
    } else if (k.k === 'barrel') {
      burst(world, k);
      changed = true;
    } else if (k.k === 'cheval') {
      k.tick = (k.tick ?? 0) + dt;
      for (const e of near) {
        const boss = Boolean(e.zboss || e.ot);
        e.zslowMul = e.zslowUntil > world.time ? Math.min(e.zslowMul ?? 1, boss ? R.bossSlow : R.slowMul) : boss ? R.bossSlow : R.slowMul;
        e.zslowUntil = Math.max(e.zslowUntil ?? 0, world.time + 0.3);
      }
      if (k.tick < R.every) continue;
      k.tick = 0;
      for (const e of near) {
        dealDamage(world, e, R.dps * R.every * (e.zboss || e.ot ? R.boss : 1), { ...SRC, name: '拒馬', x: k.x, y: k.y }, DEF.cheval, { bleed: 0 });
        k.n -= R.every;
      }
      changed = true;
      if (k.n <= 0) world.events.push({ type: 'txtrap', what: 1, k: TRAP_KINDS.indexOf('cheval'), by: -1, x: k.x, y: k.y });
    }
  }
  if (changed || list.some((k) => k.n <= 0)) T.run.xtraps = list.filter((k) => k.n > 0);
}

// 換世界：車上的跟著火車走，車外的留在這一站（trainrun.js 的 cleanRun）
export function cleanXTraps(v, cars) {
  if (!Array.isArray(v)) return [];
  const out = v.filter((k) => k && TRAP_KINDS.includes(k.k) && k.k !== 'wire' && Number.isFinite(k.x) && Number.isFinite(k.y) && Number.isFinite(k.n) && k.n > 0 && inTrainRect(cars, k.x, k.y))
    .map((k) => ({ k: k.k, x: Math.round(k.x * 10) / 10, y: Math.round(k.y * 10) / 10, n: Math.min(TTRAP[k.k].n, Math.round(k.n * 10) / 10) }));
  return TRAP_KINDS.flatMap((t) => out.filter((k) => k.k === t).slice(0, TTRAP[t]?.max ?? 0));
}
export function cleanWires(v) {
  return Array.isArray(v) ? v.slice(0, 24).map((n) => (Number.isInteger(n) ? Math.max(0, Math.min(TTRAP.wire.uses, n)) : 0)) : [];
}
