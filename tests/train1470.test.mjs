import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TKINDS, TTURRET, TLURE, TRACK, TSUPPORT, TU_KINDS, buildKinds, turretSpots, layOf } from '../src/data/train.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretPlan, turretAction, placeTrainTurret, trainTurretAuto, rackNear } from '../src/sim/trainbuild.js';
import { spawnHordeAt, zombieTargetAt } from '../src/sim/zombies.js';
import { cleanEvents } from '../src/net/events.js';
import { makeItem } from '../src/sim/inventory.js';

// 1.47.0 第 14 批的第一步：誘餌喇叭、彈藥架（佔砲塔座的輔助）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const use = (w, p, slot = 0) => {
  w.time += 1.1;
  return trainTurretUse(w, p, slot);
};
function base(seed = 6) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  w.zm.train.run.parts = 500;
  w.zm.train.run.tammo = 5;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  Object.assign(p, { x: TTURRET.spot.x + 1, y: TTURRET.spot.y });
  return { w, p };
}

test('誘餌喇叭、彈藥架：空的砲塔座按 B 換得到；不用子彈、不能升級（Lv1）；B 開、關', () => {
  assert.deepEqual(TU_KINDS.slice(-2), ['lure', 'rack']);
  assert.deepEqual(TSUPPORT, ['lamp', 'lure', 'rack']);
  assert.ok(buildKinds({ bps: [] }).includes('lure') && buildKinds({ bps: [] }).includes('rack'));
  const { w, p } = base();
  for (let i = 0; i < TKINDS.length && turretPlan(w, 0) !== 'lure'; i++) trainTurretSwitch(w, p);
  assert.equal(turretPlan(w, 0), 'lure');
  use(w, p);
  const k = trainTurret(w);
  assert.equal(k.kind, 'lure');
  assert.equal(k.level, 1);
  assert.equal(k.ammo, 0, '不用子彈（蓋的時候沒拿砲塔彈藥箱）');
  assert.equal(w.zm.train.run.tammo, 5);
  assert.equal(turretAction(w).act, 'max');
  assert.equal(use(w, p), false, '不能升級');
  trainTurretSwitch(w, p);
  assert.equal(k.off, true, 'B 關掉');
  trainTurretSwitch(w, p);
  assert.equal(k.off, false);
});

test('誘餌喇叭：響的時候，窗外拆木板的殭屍離開窗戶跑到車外那一點；響完了回來；關掉不響', () => {
  const { w } = base();
  const k = placeTrainTurret(w, { lv: 1, hp: 1200, kind: 'lure' });
  // 平車北邊的窗外放一隻在拆木板
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 29);
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  Object.assign(z, { hp: 1e4, maxHp: 1e4, zstate: 'tear' });
  let ev = null;
  for (let i = 0; i < SIM_HZ * (TLURE.first + 1) && !ev; i++) {
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    ev = w.events.find((e) => e.type === 'tlure') ?? null;
  }
  assert.ok(ev, `${TLURE.first} 秒後響了`);
  assert.equal(cleanEvents([ev], w.map.w, w.map.h).length, 1);
  assert.ok(ev.y < k.y, '北邊（殭屍在北邊）');
  assert.ok(Math.abs(Math.abs(ev.y - k.y) - TLURE.dist) < 3.01);
  const d0 = Math.hypot(z.x - ev.x, z.y - ev.y);
  let heard = false;
  for (let i = 0; i < SIM_HZ * 2; i++) {
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    heard ||= w.events.some((e) => e.type === 'noise' && e.noise.kind === 'alarm' && Math.abs(e.noise.x - ev.x) < 0.01);
  }
  assert.equal(z.zstate, 'out', '離開窗戶');
  assert.ok(Math.hypot(z.x - ev.x, z.y - ev.y) < d0 - 1, '往那一點走');
  assert.ok(heard, '每秒一聲（看不到的殭屍也聽得到）');
  // 響完了：誘餌的那一點不見
  for (let i = 0; i < SIM_HZ * TLURE.on; i++) stepWorldMulti(w, idle(w));
  assert.equal((w.zm.train.lures ?? []).length, 0);
  // 關掉：不響
  k.off = true;
  k.lureT = TLURE.every - 0.1;
  w.events.length = 0;
  for (let i = 0; i < SIM_HZ; i++) stepWorldMulti(w, idle(w));
  assert.ok(!w.events.some((e) => e.type === 'tlure'));
});

test('彈藥架：旁邊的砲塔（Lv1 也是）打完一箱自己裝；太遠、關著不算；E 拿手上那把槍的子彈（每一站一次）', () => {
  const { w, p } = base();
  const S = turretSpots(layOf(w));
  const rack = placeTrainTurret(w, { lv: 1, hp: 1200, kind: 'rack' }, 4); // 車頭前面
  const mg = placeTrainTurret(w, { lv: 1, hp: 1200, ammo: 0 }, 0); // 平車中間：離車頭前面很遠
  assert.ok(Math.hypot(S[4].x - S[0].x, S[4].y - S[0].y) > TRACK.near);
  assert.equal(rackNear(w, mg), false);
  assert.equal(trainTurretAuto(w, mg), false, '太遠');
  // 彈藥架放在平車中間、機槍塔放在第 4 座以外…：直接把彈藥架搬近一點
  rack.x = mg.x + 3;
  rack.y = mg.y;
  assert.equal(rackNear(w, mg), true);
  assert.equal(trainTurretAuto(w, mg), true, 'Lv1 也自己裝');
  assert.equal(mg.ammo, TTURRET.box);
  assert.equal(w.zm.train.run.tammo, 4);
  rack.off = true;
  mg.ammo = 0;
  assert.equal(trainTurretAuto(w, mg), false, '關著不算');
  rack.off = false;
  // E 拿子彈
  rack.x = S[4].x;
  rack.y = S[4].y;
  Object.assign(p, { x: S[4].use.x + 0.5, y: S[4].use.y + 1.5 });
  p.weapons[0] = makeItem(w, 'pistol_service');
  p.slot = 0;
  const t = zombieTargetAt(w, p, S[4].use.x, S[4].use.y, w.map.getBlock(S[4].use.x, S[4].use.y));
  assert.equal(t.act, 'take');
  assert.equal(t.took, false);
  const n0 = p.inv.length;
  w.events.length = 0;
  assert.equal(use(w, p, 4), true);
  assert.ok(p.inv.length > n0 || w.events.some((e) => e.type === 'tammoRack'), '拿到子彈');
  assert.equal(use(w, p, 4), false, '這一站拿過了');
});
