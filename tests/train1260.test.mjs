import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TKINDS, TBUILD, TSHOT, TFLAME, TTURRET } from '../src/data/train.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretAction, turretState, placeTrainTurret, trainTurretAuto, turretPlan } from '../src/sim/trainbuild.js';
import { spawnHordeAt, zombieTargetAt, FLAME, TURRET } from '../src/sim/zombies.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';
import { publicRun, stationSeed, newRun } from '../src/sim/trainrun.js';

// 1.26.0 霰彈塔、火焰塔（企劃書的第一批砲塔）：空的砲塔座按 B 換一種、E 蓋

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const use = (w, p, slot = 0) => {
  w.time += 1.1;
  return trainTurretUse(w, p, slot);
};
function base(seed = 6) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  w.zm.train.run.parts = 200;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  const k0 = TTURRET.spot;
  Object.assign(p, { x: k0.x + 1, y: k0.y });
  return { w, p };
}

test('空的砲塔座按 B：機槍塔 → 霰彈塔 → 火焰塔 →（1.27.0 探照燈 →）機槍塔；E 照選的蓋（零件照種類）；砲塔蓋好了 B 照舊是開關', () => {
  const { w, p } = base();
  assert.equal(turretPlan(w, 0), 'mg');
  const seen = [];
  for (let i = 0; i < 9; i++) {
    w.events.length = 0;
    assert.equal(trainTurretSwitch(w, p), true);
    seen.push(turretPlan(w, 0));
    const ev = cleanEvents(w.events.filter((e) => e.type === 'tplan'), 64, 44)[0];
    assert.equal(TKINDS[ev.k], turretPlan(w, 0));
  }
  assert.deepEqual(seen, ['shot', 'flame', 'lamp', 'ballista', 'nail', 'manual', 'lure', 'rack', 'mg']); // 1.47.0 誘餌喇叭、彈藥架 // 1.45.0 弩砲、釘槍塔、手動機槍座
  trainTurretSwitch(w, p); // 霰彈塔
  const t = zombieTargetAt(w, p, Math.floor(TTURRET.spot.x), Math.floor(TTURRET.spot.y), w.map.getBlock(Math.floor(TTURRET.spot.x), Math.floor(TTURRET.spot.y)));
  assert.equal(t.act, 'build');
  assert.equal(t.tk, 'shot');
  assert.equal(t.cost, TBUILD.shot);
  w.zm.train.run.tammo = 1;
  use(w, p);
  const k = trainTurret(w);
  assert.equal(k.kind, 'shot');
  assert.equal(w.zm.train.run.parts, 200 - TBUILD.shot);
  assert.equal(k.ammo, TTURRET.box, '蓋好順便裝一箱');
  trainTurretSwitch(w, p);
  assert.equal(k.aim, 'tough', '蓋好了：B 換攻擊目標（1.46.0；第三下停火）');
  trainTurretSwitch(w, p);
  trainTurretSwitch(w, p);
  assert.equal(k.off, true, '停火');
  assert.equal(turretPlan(w, 0), 'shot', '不會換種類');
});

test('霰彈塔：近（射程 TSHOT.range）、一槍好幾顆散開、一槍用 2 發砲塔子彈', () => {
  const { w, p } = base();
  trainTurretSwitch(w, p);
  w.zm.train.run.tammo = 1;
  use(w, p);
  const k = trainTurret(w);
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
  const far = spawnHordeAt(w, 'zombie', win, k.x + 1, k.y - (TSHOT.range + 3));
  far.speed = far.baseSpeed = 0;
  const a0 = k.ammo;
  for (let i = 0; i < SIM_HZ * 2; i++) stepWorldMulti(w, idle(w));
  assert.equal(k.ammo, a0, '太遠不打');
  far.despawn = true;
  stepWorldMulti(w, idle(w));
  const z = spawnHordeAt(w, 'zombie', win, k.x + 1, k.y - 5);
  z.speed = z.baseSpeed = 0;
  let pellets = 0;
  for (let i = 0; i < SIM_HZ * 3 && k.ammo === a0; i++) {
    stepWorldMulti(w, idle(w));
    pellets = w.bullets.filter((b) => b.weapon === TSHOT.weapon && b.turret).length;
  }
  assert.equal(k.ammo, a0 - TSHOT.ammo, '一槍 2 發');
  assert.equal(pellets, TSHOT.pellets, '一槍好幾顆');
  for (let i = 0; i < SIM_HZ * 3 && !z.dead; i++) stepWorldMulti(w, idle(w));
  assert.ok(z.dead || z.hp < z.maxHp, '打到了');
});

test('火焰塔：蓋好的時候全隊燃料夠（2 以上）順便加滿（燃料 −1）；燒附近的殭屍、用燃料罐；剩不到一半按 E 加滿（燃料 −1）；Lv5 不會自己加', () => {
  const { w, p } = base();
  const run = w.zm.train.run;
  trainTurretSwitch(w, p);
  trainTurretSwitch(w, p);
  assert.equal(turretPlan(w, 0), 'flame');
  run.fuel = 1;
  use(w, p);
  const k = trainTurret(w);
  assert.equal(k.kind, 'flame');
  assert.equal(run.parts, 200 - TBUILD.flame);
  assert.equal(k.fuel, 0, '燃料只剩 1：不會順便加');
  assert.equal(run.fuel, 1);
  assert.equal(turretAction(w).act, 'fuel', '空的：E 加滿');
  use(w, p);
  assert.equal(k.fuel, FLAME.fuel);
  assert.equal(run.fuel, 1 - TFLAME.fuel);
  assert.equal(turretAction(w).act, 'up', '滿的：E 升級');
  // 燒殭屍
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
  const z = spawnHordeAt(w, 'zombie', win, k.x + 0.5, k.y - 3.5);
  z.speed = z.baseSpeed = 0;
  for (let i = 0; i < SIM_HZ * 3 && !z.dead; i++) stepWorldMulti(w, idle(w));
  assert.ok(z.dead || z.hp < z.maxHp, '燒到了');
  assert.ok(k.fuel < FLAME.fuel, '用了燃料');
  // 燃料剩不到一半、全隊有燃料：E 加滿
  k.fuel = FLAME.fuel * 0.4;
  run.fuel = 3;
  assert.equal(turretAction(w).act, 'fuel');
  use(w, p);
  assert.equal(k.fuel, FLAME.fuel);
  assert.equal(run.fuel, 3 - TFLAME.fuel);
  // Lv5：不會自己加燃料、不會拿砲塔彈藥箱
  k.level = TURRET_MAX_LV;
  k.fuel = 0;
  run.tammo = 2;
  assert.equal(trainTurretAuto(w, k), false);
  assert.equal(k.fuel, 0);
  assert.equal(run.tammo, 2);
  // 蓋的時候燃料夠：順便加滿
  const b = base(7);
  trainTurretSwitch(b.w, b.p);
  trainTurretSwitch(b.w, b.p);
  b.w.zm.train.run.fuel = 4;
  use(b.w, b.p);
  assert.equal(trainTurret(b.w).fuel, FLAME.fuel);
  assert.equal(b.w.zm.train.run.fuel, 4 - TFLAME.fuel);
});

test('種類、火焰塔的燃料跟著火車到下一站；加入的人看得到是哪一種、空的砲塔座要蓋哪一種', () => {
  const { w, p } = base();
  trainTurretSwitch(w, p);
  trainTurretSwitch(w, p);
  use(w, p);
  const k = trainTurret(w);
  k.fuel = 12.34;
  const st = turretState(w);
  assert.equal(st.kind, 'flame');
  assert.equal(st.fuel, 12.3);
  const w2 = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
  const k2 = placeTrainTurret(w2, st);
  assert.equal(k2.kind, 'flame');
  assert.equal(k2.fuel, 12.3);
  assert.equal(placeTrainTurret(createWorld(10, null, { map: TRAIN_MAP, players: 1 }), { lv: 1, kind: 'laser' }).kind, 'mg', '不認得的：機槍塔');
  // 加入的人
  const run = newRun(3);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const tn = Array(27).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 26: [2, 1] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn, tu: [[5, 30.5, 10, 0, 100, -1, 0, 2, 0, 0, 2, 0, 0]] } });
  assert.deepEqual(c.world.zm.train.plan, ['flame', 'shot']);
  assert.equal(c.world.zm.turrets[0].kind, 'shot');
  const ev = cleanEvents([{ type: 'tbuild', what: 5, lv: 1, by: 1, x: 3, y: 3, k: 2 }], 64, 44)[0];
  assert.equal(ev.k, 2);
  assert.equal(TURRET.hp, FLAME.hp, '火焰塔、機槍塔一樣硬');
});
