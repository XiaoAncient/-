import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ROUTE, LOCO_UPS, LOCO_UP_IDS, fuelCap, cleanLups, nightView, NIGHT } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, cleanRun, publicRun, addFuel } from '../src/sim/trainrun.js';
import { depotLup } from '../src/sim/traincars.js';
import { fuelMul } from '../src/sim/trainpass.js';
import { cleanEvents } from '../src/net/events.js';

// 1.7.0 車頭升級（機廠用零件）：省煤器、煤水車擴充、車頭裝甲、排障器、探照大燈

const worldOf = (run) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
function depotWorld(parts = 200) {
  for (let seed = 1; seed < 500; seed++) {
    const m = routeMap(seed);
    for (let c = 3; c < m.cols.length - 1; c++) {
      const j = c === m.cols.length - 2 ? m.cols[c].findIndex((n) => n.type === 'supply') : -1; // 1.17.0 機廠：終點前一欄的補給站
      if (j < 0) continue;
      const w = worldOf({ ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 3, parts });
      w.zm.train.phase = 'route';
      return w;
    }
  }
  return null;
}

test('機廠買車頭升級：扣全隊的零件、一種一次；不在機廠、零件不夠、奇怪的 k 都不行', () => {
  const w = depotWorld(40);
  const id = w.players[0].id;
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('eco')), true);
  assert.equal(w.zm.train.run.parts, 40 - LOCO_UPS.eco.cost);
  assert.deepEqual(w.zm.train.run.lups, ['eco']);
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('eco')), false, '買過了');
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('armor')), false, '零件不夠');
  for (const k of ['0', 1.5, -1, 99, null]) assert.equal(depotLup(w, id, k), false);
  const notDepot = worldOf({ ...newRun(5), parts: 200 });
  notDepot.zm.train.phase = 'route';
  assert.equal(depotLup(notDepot, notDepot.players[0].id, 0), false);
});

test('效果：省煤器燃料少 15%、煤水車擴充上限 +4、探照大燈晚上看得遠；連線帶著（亂送的不算）', () => {
  const base = worldOf(newRun(5));
  const eco = worldOf({ ...newRun(5), lups: ['eco'] });
  assert.equal(fuelMul(eco), Math.round(fuelMul(base) * 0.85 * 100) / 100);
  const run = { ...newRun(5), lups: ['tender'], fuel: ROUTE.fuelCap };
  assert.equal(fuelCap(run), ROUTE.fuelCap + LOCO_UPS.tender.cap);
  assert.equal(addFuel(run, 10), LOCO_UPS.tender.cap, '多裝得下 4');
  const lamp = worldOf({ ...newRun(5), lups: ['lamp'] });
  assert.equal(nightView(lamp), Math.min(1, NIGHT.view + LOCO_UPS.lamp.night));
  assert.equal(nightView(base), NIGHT.view);
  assert.deepEqual(cleanRun(publicRun({ ...newRun(5), lups: ['eco', 'x', 'lamp', 'eco'] })).lups, ['eco', 'lamp']);
  assert.deepEqual(cleanLups('eco'), []);
  assert.ok(cleanEvents([{ type: 'tlup', id: 2, k: 1 }], 100, 100).some((e) => e.type === 'tlup' && e.k === 1));
});
