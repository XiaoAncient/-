import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { STATION_SITES, LOOT_SITES, TOP } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { stationSiteOf } from '../src/sim/mapgen_stations.js';
import { lootSiteOf } from '../src/sim/mapgen_loot.js';
import { scoutAt } from '../src/sim/trainscout.js';
import { F } from '../src/sim/tiles.js';
import { Rng } from '../src/sim/rng.js';

// 1.30.0 市區線（第二段）自己的車站、搜刮站

const CITY_ST = ['street', 'market', 'central'];
const CITY_LOOT = ['mall', 'apartment'];
function siteRun(want, type, seg = 2) {
  for (let seed = 1; seed < 6000; seed++) {
    const m = routeMap(seed, seg);
    for (let c = 1; c < m.cols.length - 1; c++) {
      for (let j = 0; j < m.cols[c].length; j++) {
        if (m.cols[c][j].type !== type) continue;
        const r = { ...newRun(seed), seg, col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
        const id = type === 'fight' ? stationSiteOf(stationSeed(r), seg).id : lootSiteOf(stationSeed(r), seg).id;
        if (id === want) return r;
      }
    }
  }
  return null;
}

test('第一段的車站、搜刮站照舊（抽法跟以前一樣）；第二段抽市區的（還有縣城車站、調車場、工廠、倉庫區）', () => {
  const OLD_LOOT = ['village', 'factory', 'coal', 'depot'];
  for (let s = 1; s < 400; s++) {
    assert.equal(lootSiteOf(s, 1).id, OLD_LOOT[new Rng((s + 5501) >>> 0).int(0, 3)], '第一段照舊');
    assert.ok(!CITY_ST.includes(stationSiteOf(s, 1).id));
    assert.ok(!CITY_LOOT.includes(lootSiteOf(s, 1).id));
    assert.ok(!CITY_LOOT.includes(lootSiteOf(s, 3).id), '第三段還沒有市區的');
  }
  const st = new Set();
  const lt = new Set();
  for (let s = 1; s < 2000; s++) {
    st.add(stationSiteOf(s, 2).id);
    lt.add(lootSiteOf(s, 2).id);
  }
  assert.deepEqual([...st].sort(), ['central', 'market', 'street', 'town', 'yard']);
  assert.deepEqual([...lt].sort(), ['apartment', 'depot', 'factory', 'mall']);
  for (const id of CITY_ST) assert.ok(STATION_SITES.find((q) => q.id === id).seg.includes(2));
  for (const id of CITY_LOOT) assert.ok(LOOT_SITES.find((q) => q.id === id).name);
});

test('五種市區的地圖都產生得出來：店面、箱子、停著的車（市場的攤位、中央車站的公車），地面是水泥；加入的人一樣', () => {
  for (const [id, type, props] of [['street', 'fight', ['car', 'shelf']], ['market', 'fight', ['stall', 'car']], ['central', 'fight', ['bus', 'car', 'bench']], ['mall', 'loot', ['car']], ['apartment', 'loot', ['bed', 'car']]]) {
    const run = siteRun(id, type);
    assert.ok(run, id);
    const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    const L = w.zm.train.lootMap;
    assert.equal(L.site, id);
    assert.ok(L.buildings.length >= 2, `${id} 房子`);
    assert.ok(L.boxes.length >= 10, `${id} 箱子 ${L.boxes.length}`);
    for (const k of props) assert.ok(L.props.some(([p]) => p === k), `${id} 有 ${k}`);
    assert.equal(w.map.getFloor(5, TOP + 20), F.CONCRETE, `${id} 水泥地`);
    const mirror = createWorld(w.seed, null, { map: TRAIN_MAP, players: 0, run });
    assert.equal(mirror.zm.train.lootMap.site, id);
    assert.deepEqual(mirror.containers.map((c) => [c.x, c.y, c.items.map((it) => it.id)]), w.containers.map((c) => [c.x, c.y, c.items.map((it) => it.id)]), `${id} 加入的人一樣`);
  }
});

test('瞭望車廂偵察：第二段的搜刮站寫市區的名字', () => {
  const run = siteRun('mall', 'loot');
  const prev = { ...run, col: run.col - 1, node: run.path[run.col - 1], station: run.station - 1, path: run.path.slice(0, run.col) };
  assert.equal(scoutAt(prev, run.col, run.node, []).site, '商店街');
});
