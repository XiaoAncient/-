import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TKINDS, TBUILD, TLAMP, TSPIKE, TTURRET } from '../src/data/train.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretAction, trainTurretAuto, turretPlan, spikeAt, trainSpikeUse, spikeTick } from '../src/sim/trainbuild.js';
import { spawnHordeAt, zombieTargetAt, updateZombie } from '../src/sim/zombies.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';
import { publicRun, cleanRun, stationSeed, newRun } from '../src/sim/trainrun.js';

// 1.27.0 探照燈（砲塔座的第四種）、尖刺護欄（窗外的陷阱）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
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
  return { w, p };
}
function lampWorld() {
  const { w, p } = base();
  Object.assign(p, { x: TTURRET.spot.x + 1, y: TTURRET.spot.y });
  while (turretPlan(w, 0) !== 'lamp') trainTurretSwitch(w, p);
  use(w, p);
  return { w, p, k: trainTurret(w) };
}
// 離平車的砲塔座遠一點的窗戶（B 才會是尖刺護欄，不是砲塔）
function spikeWindow(w) {
  return w.zm.windows.find((q) => !q.steel && q.dy < 0 && Math.hypot(q.x + 0.5 - TTURRET.spot.x, q.y + 0.5 - TTURRET.spot.y) > 6);
}

test('探照燈：砲塔座的第四種（25 個零件），不用子彈、不能升級；照到的殭屍走得慢（Boss 少一點）、隱形屍現形；關掉就不照', () => {
  assert.deepEqual(TKINDS.slice(0, 4), ['mg', 'shot', 'flame', 'lamp']); // 1.43.0 後面多了要藍圖的（重機槍塔、狙擊塔）
  const { w, p, k } = lampWorld();
  assert.equal(k.kind, 'lamp');
  assert.equal(w.zm.train.run.parts, 200 - TBUILD.lamp);
  assert.equal(k.ammo, 0);
  assert.equal(turretAction(w).act, 'max');
  const parts = w.zm.train.run.parts;
  assert.equal(use(w, p), false, '不能升級');
  assert.equal(w.zm.train.run.parts, parts);
  w.zm.train.run.tammo = 3;
  k.level = TURRET_MAX_LV;
  assert.equal(trainTurretAuto(w, k), false, '不會裝子彈');
  k.level = 1;
  // 沒有殭屍：慢慢掃
  const a0 = k.angle;
  steps(w, SIM_HZ);
  assert.ok(Math.abs(k.angle - a0) > TLAMP.sweep * 0.8, '沒有殭屍的時候慢慢掃');
  // 照到的殭屍
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
  const z = spawnHordeAt(w, 'zombie', win, k.x + 1, k.y - 8);
  z.speed = z.baseSpeed = 2;
  for (let i = 0; i < SIM_HZ * 3 && !(z.lampUntil > w.time); i++) steps(w, 1);
  assert.ok(z.lampUntil > w.time, '照到了');
  assert.ok(Math.abs(Math.atan2(z.y - k.y, z.x - k.x) - k.angle) < TLAMP.half + 0.05, '燈轉過去了');
  updateZombie(w, z, 1 / SIM_HZ);
  assert.ok(Math.abs(z.speed - 2 * TLAMP.slow) < 1e-9, `走得慢 ${z.speed}`);
  z.zboss = 'mini';
  updateZombie(w, z, 1 / SIM_HZ);
  assert.ok(Math.abs(z.speed - 2 * TLAMP.boss) < 1e-9, 'Boss 少一點');
  z.zboss = undefined;
  // 隱形屍
  const s = spawnHordeAt(w, 'shade', win, k.x + 1, k.y - 7);
  s.speed = s.baseSpeed = 0;
  steps(w, 6);
  assert.ok(s.lampUntil > w.time);
  assert.equal(s.cloaked, false, '現形');
  // 關掉
  k.off = true;
  z.lampUntil = 0;
  steps(w, SIM_HZ);
  assert.ok(!(z.lampUntil > w.time), '關掉不照');
});

test('尖刺護欄：窗戶旁邊按 B 裝在窗外（12 個零件）；殭屍拆窗戶的時候被刺到、護欄跟著磨損；磨到一半以下按 B 換新的；磨完就壞了', () => {
  const { w, p } = base();
  const win = spikeWindow(w);
  Object.assign(p, { x: win.x + 0.5 - win.dx * 0.9, y: win.y + 0.5 - win.dy * 0.9 });
  const t = zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y));
  assert.equal(t.spikeAct, 'new');
  w.events.length = 0;
  assert.equal(trainTurretSwitch(w, p), true);
  assert.equal(spikeAt(w, win.wi), TSPIKE.hp);
  assert.equal(w.zm.train.run.parts, 200 - TSPIKE.cost);
  const ev = cleanEvents(w.events.filter((e) => e.type === 'tspike'), 64, 44)[0];
  assert.equal(ev.wi, win.wi);
  assert.equal(trainSpikeUse(w, p, win), false, '還好好的：不用換');
  assert.equal(w.zm.train.run.parts, 200 - TSPIKE.cost);
  // 殭屍來拆（人走遠一點）
  p.x = 3;
  p.y = win.y + 0.5 - win.dy * 2;
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  z.hp = z.maxHp = 1e5;
  let tore = 0;
  for (let i = 0; i < SIM_HZ * 6; i++) {
    steps(w, 1);
    if (z.zstate === 'tear') tore++;
  }
  assert.ok(tore > SIM_HZ * 3, '在拆窗戶');
  const dmg = 1e5 - z.hp;
  assert.ok(dmg > TSPIKE.dps * 2, `被刺到 ${dmg}`);
  assert.ok(Math.abs(TSPIKE.hp - spikeAt(w, win.wi) - dmg) < 1e-6, '護欄磨損跟傷害一樣');
  // 磨到一半以下：B 換新的
  w.zm.train.run.spikes[win.wi] = TSPIKE.hp * 0.3;
  Object.assign(p, { x: win.x + 0.5 - win.dx * 0.9, y: win.y + 0.5 - win.dy * 0.9 });
  assert.equal(zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y)).spikeAct, 'renew');
  const parts = w.zm.train.run.parts;
  assert.equal(trainSpikeUse(w, p, win), true);
  assert.equal(spikeAt(w, win.wi), TSPIKE.hp);
  assert.equal(w.zm.train.run.parts, parts - TSPIKE.cost);
  // 磨完：壞了
  w.zm.train.run.spikes[win.wi] = 3;
  p.x = 3;
  w.events.length = 0;
  let broke = false;
  for (let i = 0; i < SIM_HZ * 3 && !broke; i++) {
    steps(w, 1);
    broke = w.events.some((e) => e.type === 'tspikeBreak');
  }
  assert.ok(broke);
  assert.equal(spikeAt(w, win.wi), 0);
});

test('尖刺護欄刺死的算砲塔打死的（掉東西、不算誰的擊殺）；Boss 只刺一半', () => {
  const { w, p } = base();
  const win = spikeWindow(w);
  w.zm.train.run.spikes = [];
  w.zm.train.run.spikes[win.wi] = TSPIKE.hp;
  p.x = 3;
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  z.hp = 15;
  let tur = null;
  for (let i = 0; i < SIM_HZ * 8 && tur === null; i++) {
    steps(w, 1);
    const d = w.events.find((e) => e.type === 'death' && e.id === z.id);
    if (d) tur = d.tur;
  }
  assert.equal(tur, true);
  assert.equal(p.zkills ?? 0, 0);
  const b = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  b.zboss = 'mini';
  b.hp = b.maxHp = 1e5;
  w.zm.train.run.spikes[win.wi] = TSPIKE.hp;
  for (let i = 0; i < SIM_HZ * 5; i++) steps(w, 1);
  const lost = TSPIKE.hp - spikeAt(w, win.wi);
  assert.ok(lost > 0 && Math.abs(lost - (1e5 - b.hp)) < 1e-6);
  // 一下刺多少：一般的 dps × tick，Boss 再 × boss
  const hp0 = b.hp;
  b.spikeT = 0;
  spikeTick(w, b, win, TSPIKE.tick);
  assert.ok(Math.abs(hp0 - b.hp - TSPIKE.dps * TSPIKE.tick * TSPIKE.boss) < 1e-6, 'Boss 一半');
  b.zboss = undefined;
  const hp1 = b.hp;
  b.spikeT = 0;
  spikeTick(w, b, win, TSPIKE.tick);
  assert.ok(Math.abs(hp1 - b.hp - TSPIKE.dps * TSPIKE.tick) < 1e-6, '一般的');
});

test('尖刺護欄跟著火車到下一站；加入的人看得到探照燈、尖刺護欄', () => {
  const run = { ...newRun(3), spikes: [0, 300, TSPIKE.hp + 50, -5] };
  const c1 = cleanRun(publicRun(run));
  assert.deepEqual(c1.spikes, [0, 300, TSPIKE.hp, 0]);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(newRun(3)), tick: 0, time: 0 });
  const tn = Array(28).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 27: [0, 50, 100] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn, tu: [[5, 30.5, 10, 0, 100, -1, 0, 3, 0, 0, 1, 0, 0]] } });
  assert.deepEqual(c.world.zm.train.run.spikes, [0, TSPIKE.hp / 2, TSPIKE.hp]);
  assert.equal(c.world.zm.turrets[0].kind, 'lamp');
  const ev = cleanEvents([{ type: 'tspikeBreak', wi: 2, x: 3, y: 3 }], 64, 44)[0];
  assert.equal(ev.wi, 2);
});
