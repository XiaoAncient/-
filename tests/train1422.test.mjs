import test from 'node:test';
import assert from 'node:assert/strict';
import { LAY0 } from '../src/data/train.js';
import { generateLootStation } from '../src/sim/mapgen_loot.js';
import { generateStationMap } from '../src/sim/mapgen_stations.js';
import { passable } from '../src/sim/pathfind.js';
import { daySees, hiddenRects } from '../src/sim/trainsight.js';

// 1.42.2（審查，進度那邊提的）：白天視野，有隔間的房子（1.41.0 中央車站、渡輪站、有後場的店）一棟切成好幾間：
//   走進哪一間只看得到那一間（之前整棟都看得到），站在門口兩邊都看得到，外面整棟都看不到

const fake = (gen) => ({ map: gen.map, zm: { train: { lootMap: gen.loot, lay: LAY0, station: {} } } });
const C = (c) => [c.x + 0.5, c.y + 0.5];
const inRects = (rs, x, y) => rs.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);

// 房子裡面走得到的格子
function cellsOf(gen, b) {
  const out = [];
  for (let y = b.y0 + 1; y < b.y1; y++) for (let x = b.x0 + 1; x < b.x1; x++) if (passable(gen.map, x, y)) out.push({ x, y });
  return out;
}

// 隔牆上的門：兩邊是不同間的（[門, 這邊, 那邊]）
function innerDoors(w, gen, b) {
  const out = [];
  for (const [x, y] of gen.loot.doors) {
    if (x <= b.x0 || x >= b.x1 || y <= b.y0 || y >= b.y1) continue;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const p = { x: x - dx, y: y - dy };
      const q = { x: x + dx, y: y + dy };
      if (passable(gen.map, p.x, p.y) && passable(gen.map, q.x, q.y) && !daySees(w, ...C(p), ...C(q))) out.push([{ x, y }, p, q]);
    }
  }
  return out;
}

// 找一棟有隔間的：兩格互相看不到（door：要有隔牆上的門的那種，例如中央車站；不要：公寓那種一戶一個大門的）
function findSplit(door) {
  for (const seg of [2, 3]) {
    for (let seed = 1; seed < 160; seed++) {
      for (const gen of [generateStationMap(seed, LAY0, seg), generateLootStation(seed, LAY0, false, seg)]) {
        const w = fake(gen);
        for (const b of gen.loot.buildings) {
          const cells = cellsOf(gen, b);
          if (cells.length < 8) continue;
          const a = cells[0];
          const other = cells.find((c) => !daySees(w, ...C(a), ...C(c)));
          if (other && (!door || innerDoors(w, gen, b).length)) return { w, gen, b, cells, a, other };
        }
      }
    }
  }
  return null;
}

test('有隔間的房子：走進哪一間只看得到那一間；門口兩邊都看得到；外面整棟看不到；畫面蓋暗的也照這樣', () => {
  const f = findSplit(true);
  assert.ok(f, '第二、三段找得到有隔間的房子');
  const { w, gen, b, cells, a, other } = f;
  assert.equal(daySees(w, ...C(a), ...C(other)), false, '別間看不到');
  assert.equal(daySees(w, ...C(other), ...C(a)), false, '反過來也看不到');
  const mine = cells.filter((c) => daySees(w, ...C(a), ...C(c)));
  assert.ok(mine.length >= 2 && mine.length < cells.length, `自己這一間看得到（${mine.length}/${cells.length}）`);
  for (const c of mine) assert.equal(daySees(w, ...C(c), ...C(a)), true, '同一間互相看得到');
  // 外面：整棟看不到
  const out = [b.x0 - 1.5, b.y0 - 1.5];
  assert.equal(daySees(w, ...out, ...C(a)), false);
  assert.equal(daySees(w, ...out, ...C(other)), false);
  // 隔牆上的門：站在門口，兩邊都看得到
  const ds = innerDoors(w, gen, b);
  assert.ok(ds.length > 0, '有隔牆上的門');
  for (const [d, p, q] of ds) {
    assert.equal(daySees(w, ...C(d), ...C(p)), true, '門口看得到這邊');
    assert.equal(daySees(w, ...C(d), ...C(q)), true, '門口看得到那邊');
  }
  // 公寓那種（一戶一個大門、中間沒有門）也切得開
  const apt = findSplit(false);
  assert.ok(apt);
  assert.equal(daySees(apt.w, ...C(apt.a), ...C(apt.other)), false);
  // 畫面：站在 a，別間蓋暗、自己這一間不蓋
  const hid = hiddenRects(w, ...C(a));
  assert.equal(inRects(hid, ...C(other)), true, '別間蓋暗');
  for (const c of mine) assert.equal(inRects(hid, ...C(c)), false, '自己這一間不蓋');
  assert.ok(hiddenRects(w, ...C(a)) === hid || hiddenRects(w, ...C(a)).length === hid.length, '算過的照用');
  // 外面：整棟蓋暗
  const hidOut = hiddenRects(w, ...out);
  for (const c of cells) assert.equal(inRects(hidOut, ...C(c)), true);
});

test('沒有隔間的房子：照舊整棟一間（走進去整間都看得到）', () => {
  let n = 0;
  for (let seed = 1; seed < 40 && n < 20; seed++) {
    const gen = generateLootStation(seed, LAY0, false, 1); // 第一段：都是一間的房子
    const w = fake(gen);
    for (const b of gen.loot.buildings) {
      const cells = cellsOf(gen, b);
      if (cells.length < 2) continue;
      const all = cells.every((c) => daySees(w, ...C(cells[0]), ...C(c)));
      if (!all) continue; // 第一段也可能有隔間（殘骸之類）：不算
      n++;
      assert.equal(inRects(hiddenRects(w, ...C(cells[0])), ...C(cells[cells.length - 1])), false);
    }
  }
  assert.ok(n >= 10, `${n}`);
});
