import test from 'node:test';
import assert from 'node:assert/strict';
import { TOP, LOOT_DOOR, STATION_SITES, LOOT_SITES } from '../src/data/train.js';
import { generateStationMap } from '../src/sim/mapgen_stations.js';
import { generateLootStation } from '../src/sim/mapgen_loot.js';
import { findPath } from '../src/sim/pathfind.js';
import { B } from '../src/sim/tiles.js';

// 1.40.0 後兩段地圖做細（第 12 批的第一步）：市區線、海港線的美術（人孔蓋、垃圾、廢車、電線桿、招牌、繫船柱、油漬）

const kinds = (g) => g.loot.decor.map((d) => d[0]);
const props = (g, k) => g.loot.props.filter((p) => p[0] === k);

test('第一段的地圖不佈置（跟以前一樣）；第二段有人孔蓋、垃圾、招牌；第三段有海的站有繫船柱、油漬', () => {
  for (let s = 1; s < 20; s++) {
    const g = generateStationMap(s * 131, undefined, 1);
    assert.equal(g.loot.decor.length, 0, '第一段');
    assert.equal(props(g, 'wreckcar').length + props(g, 'pole').length, 0);
    assert.equal(generateLootStation(s * 17, undefined, false, 1).loot.decor.length, 0);
  }
  let manhole = 0;
  let trash = 0;
  let sign = 0;
  let wreck = 0;
  let pole = 0;
  for (let s = 1; s < 40; s++) {
    const g = generateStationMap(s * 131, undefined, 2);
    manhole += kinds(g).filter((k) => k === 'manhole').length;
    trash += kinds(g).filter((k) => k === 'trash').length;
    sign += kinds(g).filter((k) => k === 'sign').length;
    wreck += props(g, 'wreckcar').length;
    pole += props(g, 'pole').length;
  }
  assert.ok(manhole > 40 && trash > 300 && sign > 40 && wreck > 30 && pole > 10, `人孔蓋 ${manhole}、垃圾 ${trash}、招牌 ${sign}、廢車 ${wreck}、電線桿 ${pole}`);
  let bollard = 0;
  let oil = 0;
  for (let s = 1; s < 40; s++) {
    const g = generateStationMap(s * 131, undefined, 3);
    if (!g.loot.sea.length) continue;
    bollard += kinds(g).filter((k) => k === 'bollard').length;
    oil += kinds(g).filter((k) => k === 'oil').length;
  }
  assert.ok(bollard > 100 && oil > 100, `繫船柱 ${bollard}、油漬 ${oil}`);
  // 一樣的種子：一樣的佈置（房主、加入的人一樣）
  assert.deepEqual(generateStationMap(777, undefined, 2).loot.decor, generateStationMap(777, undefined, 2).loot.decor);
});

test('廢車、電線桿是實心的，但不會擋住車門出去的路、箱子、房子的門', () => {
  const check = (g, label) => {
    const map = g.map;
    const sx = LOOT_DOOR.x;
    const sy = LOOT_DOOR.y + 1;
    for (const [x, y] of g.loot.boxes) {
      let ok = false;
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        if (map.getBlock(x + dx, y + dy) !== B.NONE) continue;
        if (findPath(map, sx, sy, x + dx, y + dy, 40000, false)) ok = true;
      }
      assert.ok(ok, `${label} 箱子 ${x},${y}`);
    }
    // 實心的東西旁邊一格沒有門
    for (const [k, x, y, w, h] of g.loot.props) {
      if (k !== 'wreckcar' && k !== 'pole') continue;
      for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) assert.ok(map.getBlock(xx, yy) !== B.DOOR && map.getBlock(xx, yy) !== B.DOOR_OPEN, `${label} ${k} 旁邊有門`);
      assert.ok(y > TOP + 7, '不在火車旁邊');
    }
  };
  for (let s = 1; s < 25; s++) {
    for (const seg of [2, 3]) {
      const g = generateStationMap(s * 131, undefined, seg);
      // 車站要守住才開門：先打開
      for (let x = 0; x < g.map.w; x++) if (g.map.getBlock(x, LOOT_DOOR.y) === B.WALL && x === LOOT_DOOR.x) g.map.setBlock(x, LOOT_DOOR.y, B.DOOR_OPEN);
      check(g, `車站 ${g.loot.site} 種子 ${s * 131}`);
      check(generateLootStation(s * 17, undefined, false, seg), `搜刮站 種子 ${s * 17} 第 ${seg} 段`);
    }
  }
  assert.ok(STATION_SITES.length > 0 && LOOT_SITES.length > 0);
});
