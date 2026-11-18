import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { PARTS, TTURRET, TOP, ROUTE } from '../src/data/train.js';
import { newRun, nextChoices, nextWorldRun, stationSeed, cleanRun, publicRun, stationWin } from '../src/sim/trainrun.js';
import { trainTurret, trainTurretUse, turretAction, turretState } from '../src/sim/trainbuild.js';
import { trainDeposit } from '../src/sim/trainloot.js';
import { spawnHordeAt, TURRET } from '../src/sim/zombies.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeItem } from '../src/sim/inventory.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 0.80 火車模式（第 5 批第一步）：零件、平車上的砲塔（蓋、修、裝子彈、升級；跟著火車走）、砲塔彈藥箱

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
// 0.84：按一下要等一秒才能再按
const use = (w, p) => {
  w.time += 1.1;
  return trainTurretUse(w, p);
};

test('零件：一開始 20；守住一站 8～12、三成機率一箱砲塔彈藥；一袋零件、砲塔彈藥箱帶回車上就放進全隊的', () => {
  const run = newRun(1);
  assert.equal(run.parts, PARTS.start);
  assert.equal(run.tammo, 0);
  assert.equal(run.turret, null);
  let boxes = 0;
  for (let s = 1; s <= 200; s++) {
    const w = createWorld(s, null, { map: TRAIN_MAP, players: 1 });
    const p0 = w.zm.train.run.parts;
    stationWin(w);
    const got = w.zm.train.run.parts - p0;
    assert.ok(got >= PARTS.win[0] && got <= PARTS.win[1]);
    assert.deepEqual(w.zm.train.won, { parts: got, tammo: w.zm.train.run.tammo, mats: w.zm.train.won.mats }); // 0.89 多 1～2 個材料
    boxes += w.zm.train.run.tammo;
  }
  assert.ok(Math.abs(boxes / 200 - TTURRET.winBox) < 0.1, `彈藥箱大約三成（${boxes / 200}）`);
  const w = createWorld(3, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.inv.push(makeItem(w, 'train_parts'), makeItem(w, 'train_tammo'));
  const p0 = w.zm.train.run.parts;
  trainDeposit(w);
  assert.equal(w.zm.train.run.parts, p0 + PARTS.bag);
  assert.equal(w.zm.train.run.tammo, 1);
});

test('砲塔：平車的砲塔座按 E 蓋（30 零件，有彈藥箱就順便裝一箱）；零件不夠蓋不了；裝子彈、升級', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const T = w.zm.train;
  const p = w.players[0];
  p.x = TTURRET.spot.x - 1.2;
  p.y = TTURRET.spot.y + 0.5;
  p.angle = 0;
  const t = findInteractable(w, p);
  assert.equal(t?.kind, 'tturret');
  assert.equal(t.act, 'build');
  T.run.parts = 10;
  assert.equal(use(w, p), false, '零件不夠');
  assert.equal(trainTurret(w), null);
  T.run.parts = 100;
  T.run.tammo = 2;
  stepWorldMulti(w, new Map([[p.id, { ...emptyInput(), interactPressed: true, aimX: TTURRET.spot.x, aimY: TTURRET.spot.y }]]));
  const k = trainTurret(w);
  assert.ok(k, '蓋好了');
  assert.equal(T.run.parts, 100 - TTURRET.build);
  assert.equal(k.ammo, TTURRET.box, '順便裝一箱');
  assert.equal(T.run.tammo, 1);
  assert.equal(turretAction(w).act, 'load');
  use(w, p);
  assert.equal(k.ammo, TTURRET.cap);
  assert.equal(T.run.tammo, 0);
  assert.equal(turretAction(w).act, 'up');
  use(w, p);
  assert.equal(k.level, 2);
  assert.equal(T.run.parts, 100 - TTURRET.build - TTURRET.up[0]);
  // 壞了：修
  k.broken = true;
  k.hp = 0;
  assert.equal(turretAction(w).act, 'fix');
  use(w, p);
  assert.equal(k.broken, false);
  assert.equal(k.hp, TURRET.hp);
  // B 不能把它收起來
  stepWorldMulti(w, new Map([[p.id, { ...emptyInput(), placePressed: true }]]));
  assert.ok(trainTurret(w));
});

test('砲塔會打殭屍、用砲塔彈藥；沒子彈就不打', () => {
  const w = createWorld(6, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  w.zm.train.run.parts = 100;
  w.zm.train.run.tammo = 1;
  use(w, p);
  const k = trainTurret(w);
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
  const z = spawnHordeAt(w, 'zombie', win, k.x + 1, k.y - 6);
  const a0 = k.ammo;
  for (let i = 0; i < SIM_HZ * 4 && !z.dead; i++) stepWorldMulti(w, idle(w));
  assert.ok(k.ammo < a0, '用了子彈');
  assert.ok(z.dead || z.hp < z.maxHp, '打到了');
  k.ammo = 0;
  const z2 = spawnHordeAt(w, 'zombie', win, k.x + 1, k.y - 6);
  const hp = z2.hp;
  for (let i = 0; i < SIM_HZ * 2; i++) stepWorldMulti(w, idle(w));
  assert.equal(z2.hp, hp, '沒子彈不打');
});

test('砲塔跟著火車走：等級、血、子彈帶到開車的那一段、再帶到下一站；連線送的旅程也有', () => {
  const st = createWorld(7, null, { map: TRAIN_MAP, players: 1 });
  const p = st.players[0];
  st.zm.train.run.parts = 200;
  use(st, p);
  use(st, p); // 沒有彈藥箱：直接升級
  const k = trainTurret(st);
  assert.equal(k.level, 2);
  k.ammo = 33;
  k.hp = 500;
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const dr = nextWorldRun(st);
  assert.deepEqual(dr.turret, { lv: 2, hp: 500, ammo: 33 });
  const wd = createWorld(stationSeed(dr), null, { map: TRAIN_MAP, players: 1, run: dr });
  const kd = trainTurret(wd);
  assert.equal(kd.level, 2);
  assert.equal(kd.ammo, 33);
  assert.equal(kd.hp, 500);
  kd.ammo = 20;
  const nx = nextWorldRun(wd);
  assert.equal(nx.turret.ammo, 20);
  assert.equal(nx.parts, st.zm.train.run.parts);
  const pub = publicRun({ ...nx });
  assert.deepEqual(cleanRun(pub).turret, { lv: 2, hp: 500, ammo: 20 });
  assert.equal(cleanRun({ ...pub, turret: { lv: 9, hp: -5, ammo: 9999 } }).turret.lv, 5, '亂送的夾掉');
  assert.equal(turretState(createWorld(1, null, { map: TRAIN_MAP, players: 1 })), null);
  // 加入的人：砲塔是大家的（誰放的 -1）、子彈數照 tn[12]
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(nx), mapId: TRAIN_MAP, coop: true, run: pub, tick: 0, time: 0 });
  assert.ok(trainTurret(c.world), '鏡像世界也放好了');
  assert.ok(ROUTE.cols > 0);
});

test('事件：蓋砲塔、沒子彈、獎勵的零件過得了檢查', () => {
  const ev = cleanEvents([
    { type: 'tbuild', what: 3, lv: 2, by: 1, x: 30.5, y: TOP + 3 },
    { type: 'tturretDry', x: 30.5, y: TOP + 3 },
    { type: 'treward', fuel: 1, wood: 2, parts: 9, tammo: 1 },
    { type: 'tdeposit', id: 1, fuel: 0, wood: 0, parts: 5, tammo: 1 },
  ], 64, 44);
  assert.equal(ev.length, 4);
  assert.equal(ev[2].parts, 9);
  assert.equal(ev[3].tammo, 1);
});

test('審查後：砲塔按一下要等一秒才能再按（裝完子彈不會馬上被下一下升級）', () => {
  const w = createWorld(8, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  w.zm.train.run.parts = 200;
  w.zm.train.run.tammo = 1;
  assert.equal(trainTurretUse(w, p), true);
  assert.equal(trainTurretUse(w, p), false, '馬上再按：不算');
  w.time += 1.1;
  assert.equal(trainTurretUse(w, p), true);
});
