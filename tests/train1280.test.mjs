import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { THORN, TVENT, LOCO_UPS, LOCO_UP_IDS, TTURRET, hasLup } from '../src/data/train.js';
import { spawnHordeAt, zombieTargetAt, zombieUse } from '../src/sim/zombies.js';
import { cabTools, ventArea, hornUse, ventUse } from '../src/sim/trainloco.js';
import { findInteractable } from '../src/sim/containers.js';
import { boardsAt } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';
import { publicRun, stationSeed, newRun } from '../src/sim/trainrun.js';

// 1.28.0 車頭升級的驅屍汽笛、蒸汽噴口（機廠買，駕駛室牆上按 E）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
function base(lups = ['horn', 'vent']) {
  const w = createWorld(6, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  w.zm.train.run.lups = [...lups];
  w.zm.train.run.fuel = 6;
  return { w, p };
}
const at = (w, p, c) => zombieTargetAt(w, p, c.x, c.y, w.map.getBlock(c.x, c.y));

test('機廠買得到（車頭升級加在後面：連線的編號不變）；沒裝的時候駕駛室牆上沒有東西，裝了才按得到', () => {
  assert.deepEqual(LOCO_UP_IDS.slice(5, 7), ['horn', 'vent']); // 1.34.0 後面加了平車擴充、鍋爐 Lv1～3
  assert.ok(LOCO_UPS.horn.cost > 0 && LOCO_UPS.vent.cost > 0);
  const { w, p } = base([]);
  const C = cabTools(w);
  assert.equal(at(w, p, C.horn), null);
  assert.equal(at(w, p, C.vent), null);
  w.zm.train.run.lups = ['horn', 'vent'];
  assert.equal(at(w, p, C.horn).kind, 'thorn');
  assert.equal(at(w, p, C.vent).kind, 'tvent');
  // 站在駕駛室裡，面向北邊的牆：E 是汽笛；面向南邊：蒸汽
  Object.assign(p, { x: C.horn.x + 0.5, y: C.horn.y + 1.6, angle: -Math.PI / 2 });
  assert.equal(findInteractable(w, p)?.kind, 'thorn');
  Object.assign(p, { x: C.vent.x + 0.5, y: C.vent.y - 0.6, angle: Math.PI / 2 });
  assert.equal(findInteractable(w, p)?.kind, 'tvent');
  assert.ok(hasLup(w.zm.train.run, 'vent'));
});

test('驅屍汽笛：窗外的殭屍嚇跑（不拆窗戶、往外退），時間到了再回來；Boss 不怕；冷卻 60 秒；打這一波的時候多幾隻', () => {
  const { w, p } = base();
  const T = w.zm.train;
  const win = w.zm.windows.find((q) => !q.steel && q.dy < 0 && q.x < 20);
  p.x = 3;
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  const boss = spawnHordeAt(w, 'zombie', win, win.ax + 1, win.ay - 1);
  boss.zboss = 'mini';
  for (let i = 0; i < SIM_HZ * 3 && z.zstate !== 'tear'; i++) steps(w, 1);
  assert.equal(z.zstate, 'tear');
  T.phase = 'fight';
  w.zm.state = 'active';
  const spawn0 = w.zm.toSpawn;
  w.events.length = 0;
  zombieUse(w, p, at(w, p, cabTools(w).horn));
  const ev = cleanEvents(w.events.filter((e) => e.type === 'thorn'), 64, 44)[0];
  assert.ok(ev && ev.n >= 1);
  assert.equal(w.zm.toSpawn, spawn0 + THORN.more, '引來更多');
  assert.ok(!(boss.fleeUntil > w.time), 'Boss 不怕');
  const boards = boardsAt(w.map.getBlock(win.x, win.y));
  steps(w, SIM_HZ * 3);
  assert.notEqual(z.zstate, 'tear');
  assert.ok(Math.hypot(z.x - win.ax, z.y - win.ay) > 2, '往外退');
  w.zm.toSpawn = 0;
  // 冷卻
  w.events.length = 0;
  assert.equal(hornUse(w, p), false);
  assert.ok(w.events.some((e) => e.type === 'notice' && /還要等/.test(e.text)));
  // 時間到：回來拆
  boss.despawn = true;
  for (let i = 0; i < SIM_HZ * (THORN.t + 6) && z.zstate !== 'tear'; i++) steps(w, 1);
  assert.equal(z.zstate, 'tear', '回來拆了');
  assert.ok(boardsAt(w.map.getBlock(win.x, win.y)) <= boards);
});

test('蒸汽噴口：燙傷煤水車、駕駛室、車頭附近的殭屍（Boss 一半），別的地方的不燙；全隊燃料 -0.5；冷卻；燃料不夠噴不出來；車上的人不會被燙到', () => {
  const { w, p } = base();
  const A = ventArea(w);
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
  const near = spawnHordeAt(w, 'zombie', win, (A.x0 + A.x1) / 2, A.y0 + 0.5);
  const big = spawnHordeAt(w, 'zombie', win, A.x1 - 1, A.y1 - 0.5);
  big.zboss = 'mini';
  big.hp = big.maxHp = 1000;
  const far = spawnHordeAt(w, 'zombie', win, 5, A.y0 + 0.5);
  near.hp = near.maxHp = 1000;
  far.hp = far.maxHp = 1000;
  Object.assign(p, { x: cabTools(w).vent.x + 0.5, y: cabTools(w).vent.y - 0.6 });
  const hp = p.hp;
  assert.equal(ventUse(w, p), true);
  assert.equal(near.hp, 1000 - TVENT.dmg);
  assert.equal(big.hp, 1000 - TVENT.dmg * TVENT.boss);
  assert.equal(far.hp, 1000, '別的地方的不燙');
  assert.ok(near.zslowUntil > w.time, '走得慢');
  assert.equal(p.hp, hp);
  assert.equal(w.zm.train.run.fuel, 6 - TVENT.fuel);
  assert.equal(ventUse(w, p), false, '冷卻');
  w.time += TVENT.cd + 0.1;
  w.zm.train.run.fuel = TVENT.fuel - 0.1;
  assert.equal(ventUse(w, p), false, '燃料不夠');
  w.zm.train.run.fuel = TVENT.fuel;
  assert.equal(ventUse(w, p), true);
  assert.equal(w.zm.train.run.fuel, 0);
});

test('加入的人：還要等幾秒照房主送的；事件過得了檢查', () => {
  const run = newRun(3);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const tn = Array(29).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 28: [30, 4] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  const W = c.world;
  assert.ok(Math.abs(W.zm.train.hornAt - W.time - 30) < 1e-6);
  assert.ok(Math.abs(W.zm.train.ventAt - W.time - 4) < 1e-6);
  const ev = cleanEvents([{ type: 'tvent', by: 1, n: 3, x: 40, y: 20 }], 64, 44)[0];
  assert.equal(ev.n, 3);
  assert.ok(TTURRET.spot);
});
