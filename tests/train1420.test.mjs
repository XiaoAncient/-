import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { routeMap, newRun } from '../src/sim/trainrun.js';
import { stationSiteOf, generateStationMap } from '../src/sim/mapgen_stations.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { MAPFX, carAlarmHit, carAlarmBlast, climbTarget, startClimb, craneTarget, craneStart, tideLevel, setTide, tideTiles } from '../src/sim/trainmapfx.js';
import { B, F } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 1.42.0 後兩段地圖做細（第 12 批的第三步）：地圖機制（汽車警報、爬得上去的牆、貨櫃迷宮、吊車、漲潮）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  const ev = [];
  for (let i = 0; i < n; i++) {
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
};
// 指定第幾段、哪一種車站的世界（跟測試網址 tstation 一樣找種子）
function stationWorld(seg, site, pick = () => true) {
  const run = newRun(7);
  run.seg = seg;
  const m = routeMap(run.seed, seg);
  run.path.push(m.links[0][run.path[0]][0][0]);
  Object.assign(run, { col: 1, node: run.path[1], station: 1, mist: -2 });
  for (let s = 1; s < 3000; s++) {
    if (stationSiteOf(s, seg).id !== site) continue;
    const w = createWorld(s, null, { map: TRAIN_MAP, players: 1, run: structuredClone(run) });
    if (pick(w)) return w;
  }
  return null;
}

test('汽車警報：打到、炸到裝了警報的車就響（一直出聲，殭屍聽得到），一台只響一次；沒裝的不響', () => {
  const w = stationWorld(2, 'street', (q) => (q.zm.train.cars ?? []).length >= 2);
  assert.ok(w);
  const T = w.zm.train;
  const [a, b] = T.cars;
  a.armed = true;
  b.armed = false;
  carAlarmHit(w, a.x0, a.y0);
  const ev = steps(w, SIM_HZ * 3);
  assert.ok(ev.some((e) => e.type === 'tcaralarm'));
  assert.ok(ev.filter((e) => e.type === 'noise' && e.noise?.kind === 'alarm' && Math.abs(e.noise.x - (a.x0 + a.w / 2)) < 0.1).length >= 3, '一直響');
  carAlarmHit(w, a.x0, a.y0);
  assert.ok(!w.events.some((e) => e.type === 'tcaralarm'), '響過了');
  carAlarmBlast(w, b.x0 + 1, b.y0 + 1, 4);
  assert.ok(!w.events.some((e) => e.type === 'tcaralarm'), '沒裝警報');
  const armed = T.cars.filter((c) => c.armed || c === b).length;
  assert.ok(armed >= 1);
});

test('爬得上去的矮牆：玩家對著按 E 翻過去（殭屍過不去：牆是實心的）', () => {
  const w = stationWorld(2, 'street', (q) => (q.zm.train.lootMap.climb ?? []).length > 0);
  assert.ok(w);
  const C = w.zm.train.lootMap.climb[0];
  assert.equal(w.map.getBlock(C.x0, C.y0), B.FENCE);
  const horiz = C.y0 === C.y1;
  const p = w.players[0];
  // 站在牆的一邊、面對牆
  Object.assign(p, horiz ? { x: C.x0 + 0.5, y: C.y0 - 0.5, angle: Math.PI / 2 } : { x: C.x0 - 0.5, y: C.y0 + 0.5, angle: 0 });
  const t = climbTarget(w, p);
  assert.ok(t, '面前有矮牆');
  assert.ok(startClimb(w, p, t));
  steps(w, Math.ceil(SIM_HZ * MAPFX.climb.t) + 2);
  assert.ok(!p.climb);
  assert.ok(horiz ? p.y > C.y0 + 1 : p.x > C.x0 + 1, `翻過去了 ${p.x},${p.y}`);
  // 背對著牆：翻不了
  Object.assign(p, horiz ? { x: C.x0 + 0.5, y: C.y0 - 0.5, angle: -Math.PI / 2 } : { x: C.x0 - 0.5, y: C.y0 + 0.5, angle: Math.PI });
  assert.equal(climbTarget(w, p), null);
});

test('吊車：操作亭按 E，2 秒後貨櫃砸在吊臂下面殭屍最多的地方（殭屍重傷），一站一次', () => {
  const w = stationWorld(3, 'docks');
  assert.ok(w);
  const K = w.zm.train.crane;
  assert.ok(K && K.booth);
  assert.equal(w.map.getBlock(K.booth.x, K.booth.y), B.NONE);
  w.zm.toSpawn = 0;
  const p = w.players[0];
  Object.assign(p, { x: K.booth.x + 0.5, y: K.booth.y + 0.5, hp: 1e6, maxHp: 1e6 });
  assert.equal(craneTarget(w, p), K);
  // 吊臂下面放一隻殭屍（站在走道上：找一格空的）
  let spot = null;
  for (let y = K.y0; y <= K.y1 && !spot; y++) for (let x = K.x - 1; x <= K.x + 1 && !spot; x++) if (w.map.getBlock(x, y) === B.NONE) spot = { x: x + 0.5, y: y + 0.5 };
  assert.ok(spot);
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], spot.x, spot.y);
  Object.assign(z, { zstate: 'out', frozen: true, hp: 400, maxHp: 400 });
  assert.ok(craneStart(w, p));
  assert.equal(craneStart(w, p), false, '一站一次');
  assert.equal(craneTarget(w, p), null);
  const ev = steps(w, Math.ceil(SIM_HZ * MAPFX.crane.warn) + 3);
  assert.ok(ev.some((e) => e.type === 'tcranedrop'));
  assert.ok(z.dead || z.hp < 400, '砸到殭屍');
});

test('漲潮：退潮 → 一排一排淹上來 → 滿潮 → 退回去；淹水的格子是淺水（殭屍走得慢）', () => {
  assert.equal(tideLevel(0), 0);
  assert.equal(tideLevel(MAPFX.tide.low + MAPFX.tide.rise + 1), MAPFX.tide.rows);
  assert.equal(tideLevel(MAPFX.tide.low + MAPFX.tide.rise + MAPFX.tide.high + MAPFX.tide.fall + 1), 0, '下一輪');
  const w = stationWorld(3, 'fishery');
  assert.ok(w);
  const tide = w.zm.train.tide;
  assert.ok(tide && tide.rows[0].length > 10);
  const [x, y] = tide.rows[0][Math.floor(tide.rows[0].length / 2)];
  const before = w.map.getFloor(x, y);
  setTide(w, MAPFX.tide.rows);
  assert.equal(w.map.getFloor(x, y), F.WATER);
  assert.ok(tideTiles(w).length >= tide.rows[0].length);
  // 殭屍在淺水裡走得慢
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], x + 0.5, y + 0.5);
  Object.assign(z, { zstate: 'out', hp: 1e6, maxHp: 1e6 });
  const { walkTo } = await_walk;
  const x0 = z.x;
  walkTo(w, z, z.x + 5, z.y, 0.1);
  const wet = Math.abs(z.x - x0);
  setTide(w, 0);
  assert.equal(w.map.getFloor(x, y), before, '退潮：地板變回來');
  const x1 = z.x;
  walkTo(w, z, z.x + 5, z.y, 0.1);
  assert.ok(wet < Math.abs(z.x - x1) * 0.8, `淺水 ${wet}、乾的 ${Math.abs(z.x - x1)}`);
});

test('貨櫃迷宮：貨櫃碼頭有一區貨櫃排成的迷宮，死巷底下有箱子', () => {
  let n = 0;
  for (let s = 1; s < 200 && n < 8; s++) {
    const g = generateStationMap(s, undefined, 3);
    if (g.loot.site !== 'docks') continue;
    n++;
    const M = g.loot.mazes?.[0];
    assert.ok(M, `種子 ${s}`);
    const inside = g.loot.boxes.filter(([x, y]) => x >= M.x0 && x <= M.x1 && y >= M.y0 && y <= M.y1);
    assert.ok(inside.length >= 2, `死巷的箱子 ${inside.length}`);
  }
  assert.ok(n >= 4);
  const c = cleanEvents([{ type: 'tcaralarm', x: 1, y: 2, w: 3, h: 2 }, { type: 'tcrane', x: 1, y: 2, t: 2, by: 3 }, { type: 'tcranedrop', x: 1, y: 2 }, { type: 'ttide', up: true }, { type: 'tclimb', id: 1, x: 1, y: 2 }], 100, 100);
  assert.equal(c.length, 5);
});

const await_walk = await import('../src/sim/zombies.js');
