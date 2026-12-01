import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { DEPOT, fuelCap, boilerUps } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { applyFx } from '../src/sim/trainevent.js';
import { boardsAt } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';

// 1.36.1 審查第 10 批（1.32.0～1.36.0）的修正

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function fightRun(seg = 1, extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed, seg);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), seg, col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('腐蝕屍吐窗戶的事件不再跟吐酸屍的 zacid 撞名：兩種都送得到（tx、ty 也到得了加入的人）', () => {
  const a = cleanEvents([{ type: 'zacidw', x: 1, y: 2, tx: 3, ty: 4 }, { type: 'zacid', x: 5, y: 6 }], 100, 100);
  assert.equal(a.length, 2);
  assert.deepEqual([a[0].tx, a[0].ty], [3, 4]);
  assert.deepEqual([a[1].x, a[1].y], [5, 6]);
});

test('腐蝕屍：站著吐窗戶，吐掉一片算有進展（不會被當成卡住換掉）', () => {
  const w = worldOf(fightRun(2));
  w.players[0].hp = w.players[0].maxHp = 1e6;
  w.zm.toSpawn = 0;
  for (const t of w.zm.turrets) t.ammo = 0;
  const win = w.zm.windows.find((q) => !q.steel && q.dy === -1);
  const e = spawnHordeAt(w, 'zacid', win, win.ax, win.ay - 4);
  e.zstate = 'out';
  e.hp = e.maxHp = 1e6;
  const n0 = boardsAt(w.map.getBlock(win.x, win.y));
  for (let i = 0; i < SIM_HZ * 30; i++) {
    if (boardsAt(w.map.getBlock(win.x, win.y)) < 2) w.map.setBlock(win.x, win.y, w.map.getBlock(win.x, win.y) + 3); // 一直有木板（有人在補）
    for (const p of w.players) Object.assign(p, { x: win.x + 0.5, y: win.y + 6 }); // 人在 5 格外
    stepWorldMulti(w, idle(w));
  }
  assert.ok(n0 > 0);
  assert.ok(!e.despawn, '30 秒還在（之前 25 秒會被換掉）');
});

test('鍋爐的藍圖（事件）：第三段跟機廠一樣可以加固到 5 次', () => {
  const w = worldOf(fightRun(3));
  const run = w.zm.train.run;
  run.boilerUp = DEPOT.boiler.max;
  applyFx(w, [['boilerUp']]);
  assert.equal(run.boilerUp, DEPOT.boiler.max + 1);
  run.boilerUp = boilerUps(run);
  applyFx(w, [['boilerUp']]);
  assert.equal(run.boilerUp, boilerUps(run), '滿了就是修好');
  const w1 = worldOf(fightRun(1));
  w1.zm.train.run.boilerUp = DEPOT.boiler.max;
  applyFx(w1, [['boilerUp']]);
  assert.equal(w1.zm.train.run.boilerUp, DEPOT.boiler.max, '第一段還是 3 次');
});

test('換車廂的事件換掉油罐車廂：燃料不會超過新的上限', () => {
  for (let k = 0; k < 40; k++) {
    const w = worldOf(fightRun(2));
    const run = w.zm.train.run;
    run.cars = ['oil'];
    run.fuel = fuelCap(run);
    applyFx(w, [['swapCar']]);
    assert.ok(run.fuel <= fuelCap(run) + 1e-9, `${run.cars} ${run.fuel}/${fuelCap(run)}`);
  }
});
