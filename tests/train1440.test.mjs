import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TKINDS, TBUILD, TTURRET, TSHELL, TGREN, TMORTAR, TU_KINDS, TRAIN_LOOT, TRADE, TDROP, ELITE, shellsOn, buildKinds } from '../src/data/train.js';
import { BLUEPRINTS, BP_IDS } from '../src/data/trainmeta.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretPlan, turretAction, turretState, placeTrainTurret, trainTurretAuto, ammoOf } from '../src/sim/trainbuild.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { newRun, cleanRun, publicRun } from '../src/sim/trainrun.js';
import { rollTrainLoot, trainDeposit } from '../src/sim/trainloot.js';
import { tradeState } from '../src/sim/traintrade.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';
import { stationSeed } from '../src/sim/trainrun.js';
import { Rng } from '../src/sim/rng.js';
import { makeItem } from '../src/sim/inventory.js';

// 1.44.0 第 13 批的第二步：砲彈箱、榴彈塔、迫擊砲（藍圖）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const use = (w, p, slot = 0) => {
  w.time += 1.1;
  return trainTurretUse(w, p, slot);
};
function base(seed = 6, bps = ['gren', 'mortar']) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  w.zm.train.run.parts = 300;
  w.zm.train.run.bps = bps;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  const k0 = TTURRET.spot;
  Object.assign(p, { x: k0.x + 1, y: k0.y });
  return { w, p };
}
function build(w, p, kind, shells = 2) {
  for (let i = 0; i < TKINDS.length && turretPlan(w, 0) !== kind; i++) trainTurretSwitch(w, p);
  assert.equal(turretPlan(w, 0), kind);
  w.zm.train.run.shells = shells;
  w.zm.train.run.tammo = 5;
  assert.equal(use(w, p), true);
  const k = trainTurret(w);
  assert.equal(k.kind, kind);
  return k;
}
const north = (w) => w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
function still(w, k, dx, dy, type = 'zombie') {
  const z = spawnHordeAt(w, type, north(w), k.x + dx, k.y + dy);
  z.speed = z.baseSpeed = 0;
  return z;
}

test('藍圖：榴彈塔 50、迫擊砲 60 里程；有其中一張這一趟才有砲彈箱', () => {
  assert.deepEqual(BP_IDS, ['hmg', 'sniper', 'gren', 'mortar']);
  assert.equal(BLUEPRINTS.gren.cost, 50);
  assert.equal(BLUEPRINTS.mortar.cost, 60);
  assert.equal(shellsOn({ bps: ['hmg', 'sniper'] }), false);
  assert.equal(shellsOn({ bps: ['mortar'] }), true);
  assert.deepEqual(buildKinds({ bps: ['gren'] }), ['mg', 'shot', 'flame', 'lamp', 'gren', 'ballista', 'nail', 'manual', 'lure', 'rack']);
  assert.deepEqual(TU_KINDS.slice(6, 8), ['gren', 'mortar']);
});

test('榴彈塔：蓋好裝一箱砲彈（不是砲塔彈藥箱）；E 裝砲彈箱；Lv5 自己裝；跟著火車到下一站', () => {
  const { w, p } = base();
  const run = w.zm.train.run;
  const k = build(w, p, 'gren');
  assert.equal(run.parts, 300 - TBUILD.gren);
  assert.equal(k.ammo, TSHELL.box);
  assert.equal(run.shells, 1);
  assert.equal(run.tammo, 5, '砲塔彈藥箱沒動');
  assert.equal(turretAction(w).act, 'load', '還裝得下一箱');
  use(w, p);
  assert.equal(k.ammo, TSHELL.cap);
  assert.equal(run.shells, 0);
  assert.equal(turretAction(w).act, 'up');
  assert.deepEqual(ammoOf('mortar'), { key: 'shells', box: TSHELL.box, cap: TSHELL.cap, name: '砲彈箱', unit: '顆' });
  k.level = TURRET_MAX_LV;
  k.ammo = 5;
  run.shells = 1;
  assert.equal(trainTurretAuto(w, k), true);
  assert.equal(k.ammo, 5 + TSHELL.box);
  assert.equal(run.tammo, 5);
  const st = turretState(w);
  assert.equal(st.kind, 'gren');
  const w2 = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
  assert.equal(placeTrainTurret(w2, { ...st, ammo: 99 }).ammo, TSHELL.cap, '最多 TSHELL.cap');
  assert.equal(cleanRun({ ...publicRun(run), shells: 7 }).shells, 7);
});

test('榴彈塔：打殭屍最擠的地方（一炸好幾隻），一發 1 顆砲彈；太近不打；爆炸不傷人', () => {
  const { w, p } = base();
  const k = build(w, p, 'gren');
  k.level = TURRET_MAX_LV;
  w.zm.train.run.shells = 0;
  const lone = still(w, k, -2, -5);
  const pack = [still(w, k, 3, -9), still(w, k, 3.6, -9.4), still(w, k, 2.6, -9.6)];
  for (const z of [lone, ...pack]) z.hp = z.maxHp = 1e4;
  const close = still(w, k, -1.2, -1.5); // 不在彈道上（擋在前面的話榴彈撞到它，還沒飛滿 3 格不會爆）
  close.hp = close.maxHp = 1e4;
  p.hp = 100;
  Object.assign(p, { x: k.x + 3, y: k.y - 8.5 }); // 站在殭屍堆旁邊：爆炸炸不到自己人
  const a0 = k.ammo;
  for (let i = 0; i < SIM_HZ * 4 && pack.every((z) => z.hp === 1e4); i++) stepWorldMulti(w, idle(w));
  assert.ok(pack.filter((z) => z.hp < 1e4).length >= 2, '一炸好幾隻');
  assert.equal(lone.hp, 1e4, '落單的那一隻沒打');
  assert.equal(close.hp, 1e4, '太近的不打');
  assert.ok(a0 - k.ammo >= TGREN.ammo);
  assert.equal(p.hp, 100, '自己的砲塔炸不到人');
});

test('迫擊砲：越過牆打遠的殭屍堆，7 格內不打；砲彈飛一下才落地（落點有紅圈的事件）；一發 2 顆', () => {
  const { w, p } = base();
  const k = build(w, p, 'mortar');
  k.level = TURRET_MAX_LV;
  w.zm.train.run.shells = 0;
  const near = still(w, k, 1, -4);
  near.hp = near.maxHp = 1e4;
  // 遠的殭屍堆（在車站的房子後面也行：不用看得到）
  const far = [still(w, k, 10, -12), still(w, k, 10.5, -12.3), still(w, k, 9.6, -12.4)];
  for (const z of far) z.hp = z.maxHp = 1e4;
  const a0 = k.ammo;
  let mark = null;
  let firedAt = -1;
  for (let i = 0; i < SIM_HZ * 6 && !mark; i++) {
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    mark = w.events.find((e) => e.type === 'tmortar') ?? null;
    if (mark) firedAt = w.time;
  }
  assert.ok(mark, '開砲了');
  assert.equal(k.ammo, a0 - TMORTAR.ammo);
  assert.ok(Math.hypot(mark.x - far[0].x, mark.y - far[0].y) < 2.5, '落在殭屍堆');
  assert.equal(cleanEvents([mark], w.map.w, w.map.h).length, 1, '事件送得出去');
  assert.ok(far.every((z) => z.hp === 1e4), '還沒落地');
  for (let i = 0; i < SIM_HZ * (TMORTAR.fly + 0.2); i++) stepWorldMulti(w, idle(w));
  assert.ok(far.filter((z) => z.hp < 1e4).length >= 2, '落地炸到好幾隻');
  assert.equal(near.hp, 1e4, '太近的不打');
  assert.ok(w.time - firedAt >= TMORTAR.fly);
});

test('砲彈箱的來源：沒有藍圖不會出現（箱子、商人、殭屍掉的都跟以前一樣）；有藍圖：箱子、商人、守住一站、帶回車上放下', () => {
  // 箱子
  const count = (bps) => {
    const w = createWorld(3, null, { map: TRAIN_MAP, players: 1 });
    w.zm.train.run.bps = bps;
    const rng = new Rng(77);
    let n = 0;
    for (let i = 0; i < 400; i++) for (const it of rollTrainLoot(w, rng, 'gunbox')) if (it.id === 'train_shell') n++;
    return n;
  };
  assert.equal(count([]), 0);
  assert.equal(count(['hmg']), 0);
  assert.ok(count(['gren']) > 20, '武器箱常常有');
  assert.ok(TRAIN_LOOT.cargo.table.some((r) => r[0] === 'train_shell'));
  // 沒有藍圖：箱子跟以前一模一樣（拿掉砲彈箱再抽）
  const w0 = createWorld(3, null, { map: TRAIN_MAP, players: 1 });
  const ids = (bps) => {
    w0.zm.train.run.bps = bps;
    const rng = new Rng(5);
    return Array.from({ length: 30 }, () => rollTrainLoot(w0, rng, 'crate').map((it) => it.id).join(',')).join('|');
  };
  assert.equal(ids([]), ids(['sniper']));
  // 商人
  const has = (shells) => {
    for (let s = 1; s < 40; s++) if (tradeState(s, false, shells).some((g) => TRADE.goods[g.k].team === 'shells')) return true;
    return false;
  };
  assert.equal(has(false), false);
  assert.equal(has(true), true);
  const a = tradeState(11, false, false).map((g) => [g.k, g.left]);
  const b = tradeState(11, false, true).filter((g) => TRADE.goods[g.k].team !== 'shells').map((g) => [g.k, g.left]);
  assert.deepEqual(a, b, '其他的貨一樣');
  assert.ok(TDROP.table.some((r) => r[0] === 'shell'));
  assert.equal(ELITE.shells, 1);
  // 帶回車上：全隊的砲彈箱
  const { w, p } = base();
  p.inv.push(makeItem(w, 'train_shell', 1));
  Object.assign(p, { x: 20, y: TTURRET.spot.y });
  w.events.length = 0;
  trainDeposit(w);
  assert.equal(w.zm.train.run.shells, 1);
  const ev = cleanEvents(w.events.filter((e) => e.type === 'tdeposit'), w.map.w, w.map.h)[0];
  assert.equal(ev.shells, 1);
});

test('連線：砲彈箱的數量、榴彈塔的種類送給加入的人', () => {
  const run = { ...newRun(3), bps: ['gren'], shells: 4 };
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  assert.equal(c.world.zm.train.run.shells, 4);
  const tn = Array(27).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 12: [30, 1, 12, 0, 0, 0, 0, 0, 0, 6] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn, tu: [[5, 30.5, 22, 0, 100, -1, 0, TU_KINDS.indexOf('gren'), 0, 0, 2, 0, 0]] } });
  assert.equal(c.world.zm.turrets[0].kind, 'gren');
  assert.equal(c.world.zm.train.run.shells, 6);
});
