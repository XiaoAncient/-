import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { STATION_SITES, LOOT_SITES, LOOT_DOOR, STEEL } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { stationSiteOf } from '../src/sim/mapgen_stations.js';
import { lootSiteOf, edgeSources } from '../src/sim/mapgen_loot.js';
import { B, F } from '../src/sim/tiles.js';

// 1.31.0 海港線（第三段）自己的車站、搜刮站（南邊是海）

function siteRun(want, type, seg) {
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
// 從車門外面走得到的格子（門當作走得過去）
function reach(w) {
  const m = w.map;
  const ok = new Uint8Array(m.w * m.h);
  const q = [[LOOT_DOOR.x, LOOT_DOOR.y + 1]];
  ok[(LOOT_DOOR.y + 1) * m.w + LOOT_DOOR.x] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h || ok[ny * m.w + nx]) continue;
      const b = m.getBlock(nx, ny);
      if (m.isSolid(nx, ny) && b !== B.DOOR) continue;
      ok[ny * m.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return ok;
}

test('第三段抽海港的（還有調車場、工廠、倉庫區）；第一、二段沒有海港的', () => {
  const st = new Set();
  const lt = new Set();
  for (let s = 1; s < 2000; s++) {
    st.add(stationSiteOf(s, 3).id);
    lt.add(lootSiteOf(s, 3).id);
    for (const seg of [1, 2]) {
      assert.ok(!['fishery', 'ferry', 'docks'].includes(stationSiteOf(s, seg).id));
      assert.ok(!['warehouse', 'shipyard'].includes(lootSiteOf(s, seg).id));
    }
  }
  assert.deepEqual([...st].sort(), ['docks', 'ferry', 'fishery', 'yard']);
  assert.deepEqual([...lt].sort(), ['depot', 'factory', 'shipyard', 'warehouse']);
  assert.ok(STEEL.more.shipyard > STEEL.more.factory - 1, '造船廠鐵板多');
  for (const id of ['fishery', 'ferry', 'docks']) assert.ok(STATION_SITES.find((q) => q.id === id).seg.includes(3));
  for (const id of ['warehouse', 'shipyard']) assert.ok(LOOT_SITES.find((q) => q.id === id));
});

test('五種海港的地圖：南邊是海（深水走不過去、殭屍不會從海裡出來），船是實心的，碼頭走得上去；加入的人一樣', () => {
  for (const [id, type, boatKind] of [['fishery', 'fight', 'boat'], ['ferry', 'fight', 'ferry'], ['docks', 'fight', 'freighter'], ['warehouse', 'loot', 'boat'], ['shipyard', 'loot', 'hull']]) {
    const run = siteRun(id, type, 3);
    assert.ok(run, id);
    const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    const L = w.zm.train.lootMap;
    assert.equal(L.site, id);
    assert.ok(L.sea.length >= 1, `${id} 有海`);
    const S = L.sea[0];
    assert.equal(w.map.getBlock(S.x0 + 1, S.y1), B.DEEP);
    assert.equal(w.map.getFloor(S.x0 + 1, S.y1), F.WATER);
    assert.ok(w.map.isSolid(S.x0 + 1, S.y1), '深水走不過去');
    const b = L.props.find(([k]) => k === boatKind);
    assert.ok(b, `${id} 有 ${boatKind}`);
    assert.equal(w.map.getBlock(b[1] + 1, b[2] + 1), B.WALL, '船是實心的');
    const E = edgeSources(w.map);
    assert.ok(E.south.length > 0, `${id} 南邊還是有殭屍來的地方（兩側）`);
    for (const src of [...E.north, ...E.south]) assert.notEqual(w.map.getFloor(src.x, src.y), F.WATER, `${id} 殭屍不從海裡出來`);
    const pierRd = L.roads.find((r) => r.mat === 'pier');
    if (pierRd) assert.ok(!w.map.isSolid(pierRd.x0, pierRd.y1), '碼頭走得上去');
    assert.ok(L.boxes.length >= 10, `${id} 箱子 ${L.boxes.length}`);
    const mirror = createWorld(w.seed, null, { map: TRAIN_MAP, players: 0, run });
    assert.deepEqual(mirror.containers.map((c) => [c.x, c.y, c.items.map((it) => it.id)]), w.containers.map((c) => [c.x, c.y, c.items.map((it) => it.id)]), `${id} 加入的人一樣`);
  }
});

test('十種市區、海港的地圖：每一個箱子從車門都走得到（海、停著的車不會把路切斷）', () => {
  for (const [id, type, seg] of [['street', 'fight', 2], ['market', 'fight', 2], ['central', 'fight', 2], ['mall', 'loot', 2], ['apartment', 'loot', 2], ['fishery', 'fight', 3], ['ferry', 'fight', 3], ['docks', 'fight', 3], ['warehouse', 'loot', 3], ['shipyard', 'loot', 3]]) {
    const run = siteRun(id, type, seg);
    const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
    const ok = reach(w);
    const m = w.map;
    for (const [x, y] of w.zm.train.lootMap.boxes) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ok[(y + dy) * m.w + x + dx]), `${id} ${x},${y} 走得到`);
  }
});
