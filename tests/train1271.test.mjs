import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TTURRET, TSPIKE, TBUILD } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretPlan, placeTrainTurret, spikeAt } from '../src/sim/trainbuild.js';
import { spawnHordeAt, zombieTargetAt, FLAME } from '../src/sim/zombies.js';
import { findInteractable } from '../src/sim/containers.js';
import { applyFx } from '../src/sim/trainevent.js';
import { cleanRun, publicRun, newRun } from '../src/sim/trainrun.js';

// 1.27.1 1.25.0～1.27.0（鐵板、貴重品、霰彈塔、火焰塔、探照燈、尖刺護欄）的審查找到的

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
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

test('火焰塔燒得到人類敵人（之前瞄準他們、用燃料，卻燒不到）', () => {
  const { w } = base();
  const k = placeTrainTurret(w, { lv: 5, kind: 'flame', fuel: FLAME.fuel });
  const r = spawnEnemy(w, 'tbandit', k.x + 0.5, k.y - 3.5, Math.PI / 2);
  r.traid = 'bandit';
  r.hp = r.maxHp = 1000;
  r.speed = 0;
  for (let i = 0; i < SIM_HZ * 3; i++) {
    r.x = k.x + 0.5;
    r.y = k.y - 3.5;
    steps(w, 1);
  }
  assert.ok(k.fuel < FLAME.fuel, '噴了');
  assert.ok(r.hp < 1000, `燒到了（${r.hp}）`);
});

test('噴到一半被 B 關掉的火焰塔：不會一直畫噴火', () => {
  const { w } = base();
  const k = placeTrainTurret(w, { lv: 3, kind: 'flame', fuel: FLAME.fuel });
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
  const z = spawnHordeAt(w, 'zombie', win, k.x + 0.5, k.y - 3);
  z.hp = z.maxHp = 1e5;
  z.speed = z.baseSpeed = 0;
  for (let i = 0; i < SIM_HZ * 2 && !k.firing; i++) steps(w, 1);
  assert.ok(k.firing, '在噴');
  k.off = true;
  steps(w, 2);
  assert.equal(k.firing, false);
});

test('B 照現在對著的東西（跟提示一樣）：平車上對著窗戶是尖刺護欄，對著砲塔是開關；一扇窗兩格的提示一樣', () => {
  const { w, p } = base();
  w.zm.train.run.tammo = 1;
  w.time += 1.1;
  trainTurretUse(w, p);
  const k = trainTurret(w);
  // 平車的窗戶（離砲塔很近）
  const win = w.zm.windows.filter((q) => Math.hypot(q.x + 0.5 - k.x, q.y + 0.5 - k.y) < 3).sort((a, b) => a.y - b.y)[0];
  assert.ok(win, '平車上的窗戶');
  Object.assign(p, { x: win.x + 0.5 - win.dx * 0.9, y: win.y + 0.5 - win.dy * 0.9 });
  p.angle = Math.atan2(win.dy, win.dx);
  const t = findInteractable(w, p);
  assert.equal(t?.kind, 'zwindow', '對著窗戶');
  assert.equal(t.spikeAct, 'new', '提示：B 裝尖刺護欄');
  const parts = w.zm.train.run.parts;
  assert.equal(trainTurretSwitch(w, p), false, '1.49.0 試玩：旁邊有砲塔，第一下只提示');
  assert.equal(w.zm.train.run.parts, parts, '還沒花零件');
  assert.equal(spikeAt(w, win.wi), 0);
  assert.ok(w.events.some((e) => e.type === 'notice' && e.id === p.id && e.text.includes('再按一次 B')));
  w.time += 1;
  assert.equal(trainTurretSwitch(w, p), true, '再按一次：裝');
  assert.equal(spikeAt(w, win.wi), TSPIKE.hp, '裝好了');
  assert.ok(!k.off, '砲塔沒有被關掉');
  // 對著砲塔：開關
  p.angle = Math.atan2(k.y - p.y, k.x - p.x);
  Object.assign(p, { x: k.x + 1, y: k.y });
  p.angle = Math.PI;
  assert.equal(findInteractable(w, p)?.kind, 'tturret');
  trainTurretSwitch(w, p);
  assert.equal(k.aim, 'tough', '對著砲塔：換攻擊目標（1.46.0；不是裝尖刺護欄）');
  trainTurretSwitch(w, p);
  trainTurretSwitch(w, p);
  assert.equal(k.off, true, '第三下停火');
  // 一扇窗的兩格：提示一樣
  const pair = w.zm.windows.filter((q) => q.wi === win.wi);
  assert.equal(pair.length, 2);
  const acts = pair.map((q) => zombieTargetAt(w, p, q.x, q.y, w.map.getBlock(q.x, q.y)).spikeAct);
  assert.equal(acts[0], acts[1]);
  assert.equal(acts[0], 'ok');
});

test('砲塔的藍圖遇到探照燈：不能升級，換成零件；尖刺護欄刺死的方向不是 NaN；cleanRun 留著砲塔的種類、火焰塔的燃料', () => {
  const { w, p } = base();
  while (turretPlan(w, 0) !== 'lamp') trainTurretSwitch(w, Object.assign(p, { x: TTURRET.spot.x + 1, y: TTURRET.spot.y, angle: Math.PI }));
  w.time += 1.1;
  trainTurretUse(w, p);
  const k = trainTurret(w);
  assert.equal(k.kind, 'lamp');
  const parts = w.zm.train.run.parts;
  applyFx(w, [['turretUp']]);
  assert.equal(k.level, 1);
  assert.equal(w.zm.train.run.parts, parts + TTURRET.up[0]);
  assert.ok(TRAIN_EVENTS.some((e) => e.opts.some((o) => o.fx.some((f) => f[0] === 'turretUp'))));
  // 刺死的方向
  const win = w.zm.windows.find((q) => !q.steel && q.dy < 0 && Math.hypot(q.x + 0.5 - TTURRET.spot.x, q.y + 0.5 - TTURRET.spot.y) > 6);
  w.zm.train.run.spikes = [];
  w.zm.train.run.spikes[win.wi] = TSPIKE.hp;
  p.x = 3;
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  z.hp = 5;
  let ev = null;
  for (let i = 0; i < SIM_HZ * 8 && !ev; i++) {
    steps(w, 1);
    ev = w.events.find((e) => e.type === 'death' && e.id === z.id);
  }
  assert.ok(ev, '刺死了');
  assert.ok(Number.isFinite(ev.angle), `倒下的方向 ${ev.angle}`);
  assert.ok(Number.isFinite(z.deathAngle));
  // cleanRun
  const run = { ...newRun(3), turret: { lv: 2, hp: 500, ammo: 0, kind: 'flame', fuel: 12.34 }, turret2: { lv: 1, hp: 900, ammo: 30, kind: 'shot' } };
  const c = cleanRun(publicRun(run));
  assert.deepEqual([c.turret.kind, c.turret.fuel, c.turret2.kind], ['flame', 12.3, 'shot']);
  assert.equal(cleanRun({ ...publicRun(newRun(3)), turret: { lv: 1, hp: 1, ammo: 0, kind: 'laser' } }).turret.kind, undefined, '不認得的：機槍塔');
  assert.equal(TBUILD.lamp, 25);
});
