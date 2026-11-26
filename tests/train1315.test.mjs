import test from 'node:test';
import assert from 'node:assert/strict';
import { TOP, CARS, LAY0, LOOT_DOOR, TRAIN_PROPS, trainLay, trainDoors, layWindows, xcarProps, CAR_IDS } from '../src/data/train.js';
import { B } from '../src/sim/tiles.js';
import { passable } from '../src/sim/pathfind.js';
import { generateLootStation } from '../src/sim/mapgen_loot.js';
import { generateStationMap } from '../src/sim/mapgen_stations.js';
import { generateTrainStation } from '../src/sim/mapgen_train.js';

// 1.31.5（2026-11-26 使用者）：每一節車廂都有車門，上下各一扇

const LAYS = [LAY0, trainLay(['store']), trainLay(['med', 'look']), trainLay([...CAR_IDS])];

test('車門：生活車廂、加掛的車廂、平車上下各一扇；不在窗戶上，門裡面那一格沒有擺設', () => {
  for (const lay of LAYS) {
    const doors = trainDoors(lay);
    assert.equal(doors.length, 2 * (2 + lay.cars.length));
    const wins = new Set(layWindows(lay).flatMap((w) => [`${w.x},${w.y}`, `${w.x + 1},${w.y}`]));
    const props = [...TRAIN_PROPS, ...lay.cars.flatMap(xcarProps)];
    const blocked = (x, y) => props.some((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
    for (const d of doors) {
      assert.equal(d.y, d.side === 'n' ? TOP : TOP + 5, '在牆上');
      assert.ok(!wins.has(`${d.x},${d.y}`), `不在窗戶上 ${d.car} ${d.x}`);
      const iy = d.side === 'n' ? d.y + 1 : d.y - 1;
      assert.ok(!blocked(d.x, iy), `門裡面空著 ${d.car} ${d.side} ${d.x}`);
    }
    for (const car of ['living', 'flat', ...lay.cars.map((c) => c.type)]) {
      assert.ok(doors.some((d) => d.car === car && d.side === 'n') && doors.some((d) => d.car === car && d.side === 's'), `${car} 上下各一扇`);
    }
    assert.ok(doors.some((d) => d.x === LOOT_DOOR.x && d.y === LOOT_DOOR.y), '以前那一扇還在');
    assert.ok(doors.every((d) => d.x >= CARS.living.x0 && d.x < lay.tender.x0), '煤水車、車頭沒有');
  }
});

// 從門外那一格（門關著當牆）走得到離火車 5 格以外的地方：下了車不會被困住
function walksAway(map, d) {
  const sx = d.x;
  const sy = d.side === 'n' ? d.y - 1 : d.y + 1;
  if (!passable(map, sx, sy, true)) return false;
  const seen = new Set([`${sx},${sy}`]);
  const q = [[sx, sy]];
  while (q.length && seen.size < 6000) {
    const [x, y] = q.shift();
    if (d.side === 'n' ? y <= TOP - 6 : y >= TOP + 11) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${y + dy}`;
      if (seen.has(k) || !passable(map, x + dx, y + dy, true)) continue;
      seen.add(k);
      q.push([x + dx, y + dy]);
    }
  }
  return false;
}

test('每一種站（三段的搜刮站、車站、殘骸、一般的站）：每一扇門外面都空著、走得出去', () => {
  let n = 0;
  for (const lay of LAYS) {
    for (let seed = 1; seed <= 24; seed++) {
      const maps = [
        ...[1, 2, 3].map((seg) => ['loot', generateLootStation(seed * 31 + seg, lay, false, seg)]),
        ...[1, 2, 3].map((seg) => ['wreck', generateLootStation(seed * 37 + seg, lay, true, seg)]),
        ...[1, 2, 3].map((seg) => ['station', generateStationMap(seed * 41 + seg, lay, seg)]),
        ['plain', generateTrainStation(seed * 43, null)],
      ];
      for (const [kind, gen] of maps) {
        if (kind === 'plain' && lay !== LAY0) continue;
        for (const d of trainDoors(kind === 'plain' ? LAY0 : lay)) {
          gen.map.setBlock(d.x, d.y, B.DOOR);
          assert.ok(walksAway(gen.map, d), `${kind} ${gen.loot?.site ?? ''} 種子 ${seed} 車廂 ${lay.cars.length} 節：${d.car} ${d.side} (${d.x}) 出不去`);
          n++;
        }
      }
    }
  }
  assert.ok(n > 1000, `${n}`);
});

// ---------- 鍋爐房前面的安全門 ----------
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { BOILER, CABDOOR, AISLE } from '../src/data/train.js';
import { newRun, cleanRun } from '../src/sim/trainrun.js';
import { spawnHordeAt, atBoiler } from '../src/sim/zombies.js';
import { cabDoorBuild, cabDoorRepair, cabDoorShut, cabDoorCells, hurtCabDoor } from '../src/sim/traincab.js';
import { findInteractable } from '../src/sim/containers.js';
import { trainTurretSwitch } from '../src/sim/trainbuild.js';
import { cleanEvents } from '../src/net/events.js';

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function cabWorld() {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.toSpawn = 0;
  w.zm.state = 'active';
  return w;
}
function run(w, n) {
  const ev = [];
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
}
const away = (w) => {
  for (const p of w.players) Object.assign(p, { x: 30.5, y: 2.5, hp: 1e9, maxHp: 1e9 });
};

test('安全門：站在門前按 B 用零件裝；人靠近自己開、走開自己關；按住 E 修；跟著火車到下一站', () => {
  const w = cabWorld();
  const p = w.players[0];
  const gx = cabDoorCells(w)[0].x;
  Object.assign(p, { x: gx - 1.2, y: TOP + 3, angle: 0 });
  const t = findInteractable(w, p);
  assert.equal(t?.kind, 'tcabdoor', '提示是安全門');
  w.zm.train.run.parts = 5;
  assert.equal(trainTurretSwitch(w, p), false, '零件不夠');
  w.zm.train.run.parts = 50;
  assert.equal(trainTurretSwitch(w, p), true, 'B 裝');
  assert.equal(w.zm.train.run.parts, 50 - CABDOOR.cost);
  assert.equal(w.zm.train.run.cabDoor, CABDOOR.hp);
  assert.ok(cleanEvents(w.events).some((e) => e.type === 'tcabdoor' && e.what === 0), '連線送得出去');
  p.x = gx - 0.6;
  run(w, 2);
  assert.equal(cabDoorShut(w), false, '人在門前：開著');
  away(w);
  run(w, 2);
  assert.equal(cabDoorShut(w), true, '走開了：關上');
  for (const y of AISLE) assert.equal(w.map.getBlock(gx, y), B.FENCE);
  // 被打了：按住 E 修
  hurtCabDoor(w, 100);
  assert.equal(w.zm.train.run.cabDoor, CABDOOR.hp - 100);
  Object.assign(p, { x: gx - 1.2, y: TOP + 3, angle: 0 });
  for (let i = 0; i < 60; i++) cabDoorRepair(w, p, 1 / 60);
  assert.ok(w.zm.train.run.cabDoor > CABDOOR.hp - 100, '修了一點');
  // 下一站照樣在
  assert.equal(cleanRun({ ...w.zm.train.run }).cabDoor, w.zm.train.run.cabDoor);
  assert.equal(cleanRun({ ...w.zm.train.run, cabDoor: 99999 }).cabDoor, CABDOOR.hp);
});

test('安全門：爬進車上的殭屍先打門（鍋爐不掉），門打爛了才去打鍋爐；沒有門照舊直接打鍋爐', () => {
  const w = cabWorld();
  away(w);
  w.zm.train.run.cabDoor = 120;
  run(w, 2);
  assert.equal(cabDoorShut(w), true);
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], 30.5, TOP + 2.5);
  z.zstate = 'in';
  z.hp = z.maxHp = 1e6;
  const ev = [];
  for (let i = 0; i < 60 * 60 && w.zm.train.run.cabDoor > 0; i++) {
    ev.push(...run(w, 1));
    assert.equal(w.zm.train.run.boiler, BOILER.hp, '門還在的時候鍋爐沒被打');
  }
  assert.ok(ev.some((e) => e.type === 'tcabdoor' && e.what === 1), '跳「在打安全門」');
  assert.equal(w.zm.train.run.cabDoor, 0, '打爛了');
  assert.ok(ev.some((e) => e.type === 'tcabdoor' && e.what === 2));
  assert.equal(cabDoorShut(w), false, '打爛了：通的');
  run(w, 60 * 15);
  assert.ok(atBoiler(z, w), '接著去打鍋爐');
  assert.ok(w.zm.train.run.boiler < BOILER.hp);
});
