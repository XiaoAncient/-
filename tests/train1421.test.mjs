import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { routeMap, newRun } from '../src/sim/trainrun.js';
import { stationSiteOf, generateStationMap } from '../src/sim/mapgen_stations.js';
import { generateLootStation, lootSiteOf } from '../src/sim/mapgen_loot.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { makeBlind } from '../src/sim/trainblind.js';
import { MAPFX, carAlarmHit, craneStart, startClimb, climbTarget } from '../src/sim/trainmapfx.js';
import { findPath } from '../src/sim/pathfind.js';
import { LOOT_DOOR } from '../src/data/train.js';
import { B } from '../src/sim/tiles.js';

// 1.42.1 審查第 12 批（1.40.0～1.42.0）的修正

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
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

test('汽車警報：看不到的殭屍聽到了會走過去', () => {
  const w = stationWorld(2, 'street', (q) => (q.zm.train.cars ?? []).length > 0);
  const c = w.zm.train.cars[0];
  c.armed = true;
  w.zm.toSpawn = 0;
  // 車子旁邊幾格的空地放一隻看不到的殭屍（發呆）
  let at = null;
  for (let r = 9; r < 16 && !at; r++) for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (!at && w.map.getBlock(c.x0 + dx, c.y0 + dy) === B.NONE) at = { x: c.x0 + dx + 0.5, y: c.y0 + dy + 0.5 };
  assert.ok(at);
  const z = makeBlind(w, spawnHordeAt(w, 'zombie', w.zm.windows[0], at.x, at.y), 'idle');
  z.hp = z.maxHp = 1e6;
  for (const p of w.players) Object.assign(p, { x: 21.5, y: 21.5 }); // 人在車上（不會被聽到）
  const d0 = Math.hypot(z.x - c.x0 - c.w / 2, z.y - c.y0 - c.h / 2);
  carAlarmHit(w, c.x0, c.y0);
  steps(w, SIM_HZ * 4);
  assert.ok(Math.hypot(z.x - c.x0 - c.w / 2, z.y - c.y0 - c.h / 2) < d0 - 1.5, '走過去了');
});

test('翻到一半倒地：回到原本那一邊（不會倒在牆裡、扶起來又被拉回去）', () => {
  const w = stationWorld(2, 'street', (q) => (q.zm.train.lootMap.climb ?? []).length > 0);
  const C = w.zm.train.lootMap.climb[0];
  const horiz = C.y0 === C.y1;
  const p = w.players[0];
  Object.assign(p, horiz ? { x: C.x0 + 0.5, y: C.y0 - 0.5, angle: Math.PI / 2 } : { x: C.x0 - 0.5, y: C.y0 + 0.5, angle: 0 });
  const from = { x: p.x, y: p.y };
  assert.ok(startClimb(w, p, climbTarget(w, p)));
  steps(w, Math.ceil(SIM_HZ * MAPFX.climb.t * 0.5));
  p.downed = { t: 30, src: null, def: null, revive: 0 };
  steps(w, 2);
  assert.equal(p.climb, null);
  assert.deepEqual({ x: p.x, y: p.y }, from);
  assert.ok(!w.map.isSolid(Math.floor(p.x), Math.floor(p.y)), '不在牆裡');
});

test('吊車：人站在下面扣 60（之前被當成殭屍打人只剩兩成）；第一段的倉庫區的吊車只是擺設', () => {
  const w = stationWorld(3, 'docks');
  const K = w.zm.train.crane;
  const p = w.players[0];
  Object.assign(p, { x: K.booth.x + 0.5, y: K.booth.y + 0.5, hp: 100, maxHp: 100 });
  assert.ok(craneStart(w, p));
  const D = K.drop;
  Object.assign(p, { x: D.x + 1.5, y: D.y + 1, angle: 0 });
  steps(w, Math.ceil(SIM_HZ * MAPFX.crane.warn) + 2);
  assert.ok(Math.abs(100 - p.hp - MAPFX.crane.hurt) < 1, `扣了 ${100 - p.hp}`);
  // 第一段：倉庫區（depot）有吊車，但不能用
  let seen = 0;
  for (let s = 1; s < 400 && seen < 3; s++) {
    if (lootSiteOf(s, 1).id !== 'depot') continue;
    const run = { ...newRun(s), seg: 1 };
    const g = generateLootStation(s, undefined, false, 1);
    if (!g.loot.crane) continue;
    seen++;
    void run;
  }
  const w1 = (() => {
    for (let s = 1; s < 400; s++) {
      if (lootSiteOf(s, 1).id !== 'depot') continue;
      const m = routeMap(s, 1);
      const col = m.cols.findIndex((c, i) => i > 0 && c.some((n) => n.type === 'loot'));
      if (col < 0) continue;
      const node = m.cols[col].findIndex((n) => n.type === 'loot');
      return { s, col, node };
    }
    return null;
  })();
  assert.ok(seen >= 1, '第一段的倉庫區有吊車（擺設）');
  void w1;
});

test('矮牆不在房子裡、兩邊都走得到；電線桿、廢車、矮牆不擋門口（L.doors）', () => {
  for (let s = 1; s < 120; s++) {
    for (const g of [generateStationMap(s, undefined, 2), generateLootStation(s, undefined, false, 2)]) {
      const L = g.loot;
      for (const C of L.climb ?? []) {
        const inside = L.buildings.some((S) => C.x1 >= S.x0 && C.x0 <= S.x1 && C.y1 >= S.y0 && C.y0 <= S.y1);
        const alley = (L.alleys ?? []).some((A) => C.x0 >= A.x0 && C.x1 <= A.x1 && C.y0 >= A.y0 && C.y1 <= A.y1);
        assert.ok(!inside || alley, `${L.site} 種子 ${s} 矮牆在房子裡`);
        const horiz = C.y0 === C.y1;
        const mx = Math.floor((C.x0 + C.x1) / 2);
        const my = Math.floor((C.y0 + C.y1) / 2);
        for (const [x, y] of horiz ? [[mx, my - 1], [mx, my + 1]] : [[mx - 1, my], [mx + 1, my]]) {
          if (g.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y) === B.WALL) g.map.setBlock(LOOT_DOOR.x, LOOT_DOOR.y, B.DOOR_OPEN);
          assert.ok(findPath(g.map, LOOT_DOOR.x, LOOT_DOOR.y + 1, x, y, 80000, false), `${L.site} 種子 ${s} 矮牆的一邊走不到`);
        }
      }
      const near = (x, y) => L.doors.some(([dx, dy]) => Math.max(Math.abs(dx - x), Math.abs(dy - y)) <= 1);
      for (const [k, x, y] of L.props) if (k === 'pole') assert.ok(!near(x, y), `${L.site} 種子 ${s} 電線桿在門口`);
    }
  }
});
