import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TKINDS, TTURRET, TOP, TMOD, TSHIELD, TAIM, turretSpots, layOf, LAY0 } from '../src/data/train.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretPlan, turretAction, turretState, placeTrainTurret } from '../src/sim/trainbuild.js';
import { spawnHordeAt, zombieTargetAt, hurtTurret, turretLv } from '../src/sim/zombies.js';
import { newRun, cleanRun, publicRun, stationSeed } from '../src/sim/trainrun.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';
import { B } from '../src/sim/tiles.js';

// 1.46.0 第 13 批的最後一步：車頭前面的砲塔座、Lv3 二選一改裝、Lv5 裝甲護盾、切換攻擊目標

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
function still(w, x, y, type = 'zombie') {
  const z = spawnHordeAt(w, type, w.zm.windows.find((q) => q.dy < 0 && q.x >= 25), x, y);
  z.speed = z.baseSpeed = 0;
  z.hp = z.maxHp = type === 'zombie' ? 1e4 : 2e4;
  return z;
}

test('車頭前面的砲塔座：砲塔在車頭前面那一格（車外），操作盤在駕駛室上面的牆；站在駕駛室按 E 蓋、B 操作；打得到車頭前面的殭屍', () => {
  const { w, p } = base();
  const S = turretSpots(layOf(w))[4];
  assert.ok(S.front);
  assert.equal(S.x, LAY0.loco.x1 + 1.5);
  assert.equal(S.y, TOP + 3);
  assert.equal(w.map.isSolid(Math.floor(S.x), Math.floor(S.y)), false, '車外的空地');
  assert.ok(w.map.isSolid(S.use.x, S.use.y), '操作盤在牆上');
  // 站在駕駛室（操作盤下面）
  Object.assign(p, { x: S.use.x + 0.5, y: S.use.y + 1.5 });
  assert.equal(w.map.isSolid(Math.floor(p.x), Math.floor(p.y)), false);
  const t = zombieTargetAt(w, p, S.use.x, S.use.y, w.map.getBlock(S.use.x, S.use.y));
  assert.equal(t.kind, 'tturret');
  assert.equal(t.slot, 4);
  assert.equal(t.act, 'build');
  assert.equal(trainTurretSwitch(w, p), true, 'B 換種類（照操作盤的距離）');
  assert.equal(turretPlan(w, 4), 'shot');
  assert.equal(use(w, p, 4), true);
  const k = trainTurret(w, 4);
  assert.equal(k.kind, 'shot');
  assert.deepEqual([k.x, k.y], [S.x, S.y]);
  // 打車頭前面的殭屍
  const z = still(w, S.x + 4, S.y);
  for (let i = 0; i < SIM_HZ * 3 && z.hp === 1e4; i++) stepWorldMulti(w, idle(w));
  assert.ok(z.hp < 1e4, '打到了');
  // B：攻擊目標（站在駕駛室）
  w.events.length = 0;
  assert.equal(trainTurretSwitch(w, p), true);
  assert.equal(k.aim, 'tough');
  // 換站帶著（run.tx 的第 3 個）
  const st = turretState(w, 4);
  assert.equal(st.kind, 'shot');
  assert.equal(st.aim, 'tough');
  const r = cleanRun({ ...publicRun(w.zm.train.run), tx: [null, null, st] });
  assert.equal(r.tx[2].kind, 'shot');
  const w2 = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 1, run: r });
  assert.equal(trainTurret(w2, 4)?.kind, 'shot');
  assert.equal(trainTurret(w2, 4).aim, 'tough');
});

test('Lv3 改裝二選一：升到 Lv3 之後 E 選、B 換另一種（不用零件）；強化：傷害 1.2 倍；省彈：有的子彈不花', () => {
  const { w, p } = base();
  use(w, p);
  const k = trainTurret(w);
  use(w, p); // 裝第二箱
  assert.equal(turretAction(w).act, 'up');
  use(w, p);
  assert.equal(turretAction(w).act, 'up');
  use(w, p);
  assert.equal(k.level, 3);
  const a = turretAction(w);
  assert.equal(a.act, 'mod');
  assert.equal(a.pick, 'eco');
  w.events.length = 0;
  assert.equal(trainTurretSwitch(w, p), true, 'B：換成強化');
  assert.equal(turretAction(w).pick, 'power');
  assert.equal(k.off, false, 'B 不是停火');
  assert.equal(cleanEvents(w.events.filter((e) => e.type === 'tmodpick'), 64, 44)[0].m, 1);
  const parts = w.zm.train.run.parts;
  use(w, p);
  assert.equal(k.mod, 'power');
  assert.equal(w.zm.train.run.parts, parts, '不用零件');
  assert.ok(Math.abs(turretLv(k).dmg - turretLv({ level: 3 }).dmg * TMOD.power.dmg) < 1e-9);
  assert.equal(turretAction(w).act, 'up', '選好了：E 照樣升級');
  // 省彈：打 200 發大約省四分之一
  const e = placeTrainTurret(createWorld(9, null, { map: TRAIN_MAP, players: 1 }), { lv: 3, hp: 1200, ammo: 120, mod: 'eco' });
  assert.equal(e.mod, 'eco');
  const { w: w3 } = base(9);
  const k3 = placeTrainTurret(w3, { lv: 5, hp: 1200, ammo: 40, mod: 'eco' });
  w3.zm.train.run.tammo = 0;
  const z = still(w3, k3.x + 0.5, k3.y - 6);
  let shots = 0;
  for (let i = 0; i < SIM_HZ * 20 && k3.ammo > 0; i++) {
    w3.events.length = 0;
    stepWorldMulti(w3, idle(w3));
    shots += w3.events.filter((ev) => ev.type === 'muzzle' && ev.id === -1).length;
  }
  void z;
  assert.equal(k3.ammo, 0);
  assert.ok(shots > 40 * 1.15, `省了子彈（40 發打了 ${shots} 槍）`);
});

test('Lv5 裝甲護盾：被殭屍打只扣一半', () => {
  const { w } = base();
  const k = placeTrainTurret(w, { lv: 5, hp: 1200, ammo: 0 });
  hurtTurret(w, k, 100);
  assert.equal(k.hp, 1200 - 100 * TSHIELD.mul);
  const k1 = placeTrainTurret(w, { lv: 4, hp: 1200, ammo: 0 }, 2) ?? placeTrainTurret(w, { lv: 4, hp: 1200, ammo: 0 }, 4);
  hurtTurret(w, k1, 100);
  assert.equal(k1.hp, 1100, 'Lv4 照扣');
});

test('切換攻擊目標：B 自動 → 先打硬的 → 先打窗邊的 → 停火 → 自動；先打硬的打遠的重屍；先打窗邊的打在拆木板的', () => {
  const { w, p } = base();
  use(w, p);
  const k = trainTurret(w);
  w.zm.train.run.tammo = 0;
  const seen = [];
  for (let i = 0; i < 4; i++) {
    trainTurretSwitch(w, p);
    seen.push(k.off ? 'off' : k.aim);
  }
  assert.deepEqual(seen, ['tough', 'window', 'off', 'auto']);
  assert.deepEqual(TAIM.kinds, ['auto', 'tough', 'window']);
  // 先打硬的
  k.aim = 'tough';
  const near = still(w, k.x - 1, k.y - 4);
  const tank = still(w, k.x + 3, k.y - 10, 'tank');
  const t0 = tank.hp;
  for (let i = 0; i < SIM_HZ * 3 && tank.hp === t0; i++) stepWorldMulti(w, idle(w));
  assert.ok(tank.hp < t0, '打重屍');
  assert.equal(near.hp, 1e4, '近的沒打');
  // 先打窗邊的：在窗戶外面拆木板的那一隻（比較遠），近的那一隻不在窗邊
  tank.despawn = true;
  near.despawn = true;
  stepWorldMulti(w, idle(w));
  k.aim = 'window';
  const wins = w.zm.windows.filter((q) => q.dy > 0 && q.x >= 25).sort((a, b) => Math.hypot(b.ax - k.x, b.ay - k.y) - Math.hypot(a.ax - k.x, a.ay - k.y)); // 平車南邊的窗（遠的那一格）
  assert.ok(wins.length);
  const tearer = spawnHordeAt(w, 'zombie', wins[0], wins[0].ax, wins[0].ay);
  Object.assign(tearer, { speed: 0, baseSpeed: 0, hp: 1e4, maxHp: 1e4, zstate: 'tear' });
  const close = still(w, k.x + 0.3, k.y - 3.7); // 北邊，不在窗口（比拆木板的那一隻近）
  assert.ok(Math.hypot(close.x - k.x, close.y - k.y) < Math.hypot(tearer.x - k.x, tearer.y - k.y));
  for (let i = 0; i < SIM_HZ * 2 && tearer.hp === 1e4; i++) stepWorldMulti(w, idle(w));
  assert.equal(tearer.zstate, 'tear');
  assert.ok(tearer.hp < 1e4, '打在拆木板的');
  assert.equal(close.hp, 1e4, '近的沒打');
  // 沒有窗邊的：照自動（打近的）
  tearer.despawn = true;
  const near2 = close;
  stepWorldMulti(w, idle(w));
  for (let i = 0; i < SIM_HZ * 2 && near2.hp === 1e4; i++) stepWorldMulti(w, idle(w));
  assert.ok(near2.hp < 1e4);
});

test('連線：車頭前面那一座的子彈、改裝、攻擊目標送給加入的人', () => {
  const run = newRun(3);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const tn = Array(27).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 12: [30, 1, 12, 0, 0, 0, 0, 0, 0, 0, 44] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn, tu: [[5, 53.5, 22, 0, 100, -1, 0, 0, 0, 0, 3, 4, 0, 2, 0, 2]] } });
  const k = c.world.zm.turrets[0];
  assert.equal(k.slot, 4);
  assert.equal(k.ammo, 44);
  assert.equal(k.mod, 'power');
  assert.equal(k.aim, 'window');
  assert.equal(cleanEvents([{ type: 'tturretOff', on: true, by: 1, x: 3, y: 3, a: 1 }], 64, 44)[0].a, 1);
  assert.equal(B.WALL > 0, true);
  assert.ok(TKINDS.length >= 11);
});
