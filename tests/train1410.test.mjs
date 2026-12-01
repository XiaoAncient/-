import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOT_DOOR } from '../src/data/train.js';
import { generateStationMap, stationSiteOf, variantOf } from '../src/sim/mapgen_stations.js';
import { generateLootStation, lootSiteOf, lootVariantOf } from '../src/sim/mapgen_loot.js';
import { findPath } from '../src/sim/pathfind.js';
import { B } from '../src/sim/tiles.js';

// 1.41.0 後兩段地圖做細（第 12 批的第二步）：格局。市區、海港的車站和搜刮站多一種擺法（有隔間的建築、有後場的店面、小巷）

const reachable = (g) => {
  for (const [x, y] of g.loot.boxes) {
    let ok = false;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      if (g.map.getBlock(x + dx, y + dy) === B.NONE && findPath(g.map, LOOT_DOOR.x, LOOT_DOOR.y + 1, x + dx, y + dy, 80000, false)) {
        ok = true;
        break;
      }
    }
    if (!ok) return [x, y];
  }
  return null;
};

test('市區、海港的 6 種車站、4 種搜刮站：兩種擺法都會出現（照種子，另外的亂數）；第一段的站只有原本的擺法', () => {
  const seen = new Set();
  for (const seg of [2, 3]) {
    for (let s = 1; s < 400; s++) {
      const id = stationSiteOf(s, seg).id;
      seen.add(`${id}${variantOf(s, id)}`);
      const lid = lootSiteOf(s, seg).id;
      seen.add(`${lid}${lootVariantOf(s, lid)}`);
    }
  }
  for (const id of ['street', 'market', 'central', 'fishery', 'ferry', 'docks', 'mall', 'apartment', 'warehouse', 'shipyard']) {
    assert.ok(seen.has(`${id}0`) && seen.has(`${id}1`), id);
  }
  for (const id of ['halt', 'signal', 'lumber', 'mining', 'town', 'yard', 'village', 'factory', 'coal', 'depot']) assert.equal(variantOf(5, id) + lootVariantOf(5, id), 0, id);
  // 一樣的種子：一樣的擺法
  assert.deepEqual(generateStationMap(321, undefined, 2).loot.boxes, generateStationMap(321, undefined, 2).loot.boxes);
});

test('B 擺法：箱子都走得到；有小巷、有隔間；箱子數量跟原本的差不多', () => {
  const count = { 0: {}, 1: {} };
  for (const seg of [2, 3]) {
    for (let s = 1; s < 160; s++) {
      const g = generateStationMap(s, undefined, seg);
      g.map.setBlock(LOOT_DOOR.x, LOOT_DOOR.y, B.DOOR_OPEN); // 車站要守住才開門：先打開
      const v = g.loot.variant ?? 0;
      assert.equal(reachable(g), null, `${g.loot.site}${v} 種子 ${s}`);
      (count[v][g.loot.site] ??= []).push(g.loot.boxes.length);
      if (v && ['street', 'docks'].includes(g.loot.site)) assert.ok(g.loot.alleys?.length >= 1, `${g.loot.site} 有小巷`);
      if (s % 4) continue;
      const l = generateLootStation(s, undefined, false, seg);
      assert.equal(reachable(l), null, `${l.loot.site}${l.loot.variant} 種子 ${s}`);
      (count[l.loot.variant ?? 0][l.loot.site] ??= []).push(l.loot.boxes.length);
    }
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const id of Object.keys(count[1])) {
    if (!count[0][id]) continue;
    const r = avg(count[1][id]) / avg(count[0][id]);
    assert.ok(r > 0.7 && r < 1.35, `${id}：B ${avg(count[1][id]).toFixed(1)}、A ${avg(count[0][id]).toFixed(1)}`);
  }
});
