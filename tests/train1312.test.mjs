import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { THORN, TVENT } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, nextWorldRun } from '../src/sim/trainrun.js';
import { spawnHordeAt, zombieTargetAt } from '../src/sim/zombies.js';
import { hornUse, ventUse, hornWait, ventWait, cabTools } from '../src/sim/trainloco.js';

// 1.31.2 1.28.0～1.31.1 的審查（審查 agent）找到的

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => { for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w)); };

function nodeRun(type, seed0 = 1, colMin = 1) {
  for (let seed = seed0; seed < 3000; seed++) {
    const m = routeMap(seed);
    for (let c = colMin; c < m.cols.length - 1; c++) {
      for (let j = 0; j < m.cols[c].length; j++) {
        if (m.cols[c][j].type === type) return { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
      }
    }
  }
  return null;
}

test('殘骸：外面晃的殭屍（警報屍也是）不會被關在車廂裡、不會往車廂裡的箱子走；躲在車廂裡的只有門後面那幾節', () => {
  let maps = 0;
  let trapIn = 0;
  for (let seed = 1; seed < 2000 && maps < 30; seed++) {
    const m = routeMap(seed);
    for (let c = 1; c < m.cols.length - 1 && maps < 30; c++) {
      for (let j = 0; j < m.cols[c].length && maps < 30; j++) {
        if (m.cols[c][j].type !== 'wreck') continue;
        maps++;
        const run = { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
        const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
        for (const p of w.players) p.hp = p.maxHp = 1e6;
        steps(w, 2);
        w.zm.train.loot.started = true; // 有人下車了：慢慢多出來的那些也開始來
        steps(w, SIM_HZ * 40);
        const L = w.zm.train.lootMap;
        const cars = L.buildings.filter((q) => q.mat === 'rust');
        const inCar = (x, y) => cars.some((b) => x > b.x0 && x < b.x1 + 1 && y > b.y0 && y < b.y1 + 1);
        for (const e of w.entities) {
          if (!e.horde || e.dead) continue;
          if (e.wreckTrap) {
            trapIn++;
            continue;
          }
          assert.ok(!inCar(e.x, e.y), `種子 ${seed}：${e.type} 被關在車廂裡（${e.x.toFixed(1)},${e.y.toFixed(1)}）`);
          if (e.blind?.mode === 'go') assert.ok(!inCar(e.blind.gx, e.blind.gy), `種子 ${seed}：殭屍往關著的車廂裡面走`);
        }
      }
    }
  }
  assert.ok(maps >= 20, `殘骸 ${maps} 張`);
  assert.ok(trapIn > 0, '門後面躲著的照舊');
});

test('驅屍汽笛、蒸汽噴口：冷卻帶到下一個世界（以前一換世界就好了）', () => {
  const run = nodeRun('fight');
  run.lups = ['horn', 'vent'];
  run.fuel = 6;
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  const p = w.players[0];
  assert.equal(hornUse(w, p), true);
  assert.equal(ventUse(w, p), true);
  steps(w, SIM_HZ * 2);
  const next = nextWorldRun(w);
  assert.ok(Math.abs(next.locoCd[0] - (THORN.cd - 2)) < 0.2, `汽笛還要等 ${next.locoCd[0]}`);
  assert.ok(Math.abs(next.locoCd[1] - (TVENT.cd - 2)) < 0.2, `噴口還要等 ${next.locoCd[1]}`);
  const w2 = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 1, run: next });
  assert.ok(Math.abs(hornWait(w2) - (THORN.cd - 2)) < 0.2, '下一個世界接著等');
  assert.ok(Math.abs(ventWait(w2) - (TVENT.cd - 2)) < 0.2);
  assert.equal(hornUse(w2, w2.players[0]), false);
  // 亂改的數字（加入的人送過來的不會用到；房主自己的也夾在冷卻以內）
  const w3 = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 1, run: { ...next, locoCd: [1e9, 'x'] } });
  assert.equal(hornWait(w3), THORN.cd);
  assert.equal(ventWait(w3), 0);
});

test('驅屍汽笛：搜刮站屍潮還沒來的時候拉不了（只會引來更多、吵醒警報屍）；屍潮來了才拉得了', () => {
  const run = nodeRun('loot', 1, 2);
  run.lups = ['horn'];
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  steps(w, 3);
  const L = w.zm.train.loot;
  const left = L.left;
  const C = cabTools(w).horn;
  assert.equal(zombieTargetAt(w, p, C.x, C.y, w.map.getBlock(C.x, C.y)).calm, true);
  assert.equal(hornUse(w, p), false);
  assert.ok(!w.noises.some((n) => n.radius === THORN.noise), '沒有汽笛聲');
  steps(w, SIM_HZ * 3);
  assert.equal(L.alarm, false, '警報屍沒被吵醒');
  assert.ok(L.left >= Math.min(left, 999) - 4, '屍潮沒有提早來');
  L.horde = true;
  assert.equal(zombieTargetAt(w, p, C.x, C.y, w.map.getBlock(C.x, C.y)).calm, false);
  assert.equal(hornUse(w, p), true);
});

test('驅屍汽笛：人類敵人那一場不多出殭屍；只嚇跑窗戶附近的（地圖邊上走過來的不算）', () => {
  const run = nodeRun('fight');
  run.lups = ['horn'];
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  const zm = w.zm;
  const T = zm.train;
  T.phase = 'fight';
  zm.state = 'active';
  T.fight = { ...(T.fight ?? {}), raid: { k: 'bandit' } };
  zm.toSpawn = 0;
  const wi = 0;
  const win = zm.windows[wi];
  const near = spawnHordeAt(w, 'zombie', win, win.ax + win.dx * 3, win.ay + win.dy * 3);
  const far = spawnHordeAt(w, 'zombie', win, win.ax + win.dx * 30, win.ay + win.dy * 30);
  near.zstate = 'out';
  far.zstate = 'out';
  w.events.length = 0;
  assert.equal(hornUse(w, w.players[0]), true);
  assert.equal(zm.toSpawn, 0, '人類敵人那一場不出殭屍');
  assert.ok(near.fleeUntil > w.time, '窗戶附近的嚇跑了');
  assert.ok(!(far.fleeUntil > w.time), '遠處的不算');
  assert.equal(w.events.find((e) => e.type === 'thorn').n, 1);
  // 一般的那一場照樣多出殭屍
  T.fight = { ...T.fight, raid: null };
  T.hornAt = 0;
  assert.equal(hornUse(w, w.players[0]), true);
  assert.equal(zm.toSpawn, THORN.more);
});

test('蒸汽噴口、火焰塔的提示：全隊燃料寫到小數一位（開車的時候房主那邊是一直在扣的原始數字）', () => {
  const run = nodeRun('fight');
  run.lups = ['vent'];
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  w.zm.train.run.fuel = 4.7382;
  const C = cabTools(w).vent;
  assert.equal(zombieTargetAt(w, w.players[0], C.x, C.y, w.map.getBlock(C.x, C.y)).fuel, 4.7);
});
