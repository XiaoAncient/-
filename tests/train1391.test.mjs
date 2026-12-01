import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, CABDOOR, layOf } from '../src/data/train.js';
import { ENEMIES } from '../src/data/enemies.js';
import { PASS_IDS, PASS_TYPES } from '../src/data/trainpass.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { FAC_IDS } from '../src/data/trainfaction.js';
import { routeMap, stationSeed, newRun, nextChoices, nextWorldRun } from '../src/sim/trainrun.js';
import { eventCond, applyFx } from '../src/sim/trainevent.js';
import { spawnPassenger, passOut, freePassType, seatOf } from '../src/sim/trainpass.js';
import { findInteractable } from '../src/sim/containers.js';
import { TEST_ENEMIES } from '../src/sim/testroom.js';
import { Rng } from '../src/sim/rng.js';

// 1.39.1 審查第 11 批（1.37.0～1.39.0）的修正

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const tidx = (id) => PASS_IDS.indexOf(id);
function fightRun(extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('盟友在 ENEMIES 裡（加入的人才認得，不會當成一般的敵人）；測試房間不會列出來', () => {
  assert.ok(Object.hasOwn(ENEMIES, 'tally'));
  assert.ok(!TEST_ENEMIES.includes('tally'));
  assert.match(ENEMIES.tpass.desc, /2～4 站/);
});

test('搗蛋乘客：不算「車上有乘客」的事件條件、事件「少一個乘客」不會挑到他、不是按 E 的目標、多遠都會追人', () => {
  const k = TRAIN_EVENTS.findIndex((e) => e.cond === 'pass');
  assert.ok(k >= 0);
  assert.equal(eventCond(k, { station: 1, pass: [{ t: tidx('brat'), dest: 5 }] }), false);
  assert.equal(eventCond(k, { station: 1, pass: [{ t: tidx('doctor'), dest: 5 }] }), true);
  const w = worldOf(fightRun({ pass: [{ t: tidx('karen'), dest: 9 }] }));
  applyFx(w, [['losePass']]);
  assert.ok(w.entities.some((e) => e.tpass && PASS_IDS[e.tpass.t] === 'karen'), '奧客還在');
  const karen = w.entities.find((e) => e.tpass);
  const p = w.players[0];
  Object.assign(p, { x: karen.x + 0.6, y: karen.y, angle: Math.PI });
  assert.notEqual(findInteractable(w, p)?.kind, 'tpass', '搗蛋乘客不擋按 E');
  // 跟丟了（26 格以上）也照樣追過去
  const w2 = worldOf(fightRun());
  const q = w2.players[0];
  // 車外的空地（同一排，相隔 30 格）
  let row = -1;
  for (let y = TOP + 8; y < w2.map.h - 2 && row < 0; y++) {
    let ok = true;
    for (let x = 8; x <= 40; x++) if (w2.map.isSolid(x, y)) ok = false;
    if (ok) row = y;
  }
  assert.ok(row > 0, '找得到一排空地');
  Object.assign(q, { x: 8.5, y: row + 0.5 });
  const brat = spawnPassenger(w2, { t: tidx('brat'), dest: 9 }, 39.5, row + 0.5, 'follow');
  brat.tpass.lead = q.id;
  const d0 = Math.hypot(brat.x - q.x, brat.y - q.y);
  steps(w2, 60);
  assert.ok(Math.hypot(brat.x - q.x, brat.y - q.y) < d0 - 1, '有在走');
});

test('被奧客擠到走道上的乘客：下一站坐回空的位子（只有自己挑的地方才記下來）', () => {
  const run = fightRun({ pass: ['doctor', 'tech', 'hunter', 'smith', 'karen'].map((id) => ({ t: tidx(id), dest: 9 })) });
  const w = worldOf(run);
  const smith = w.entities.find((e) => e.tpass && PASS_IDS[e.tpass.t] === 'smith');
  assert.equal(smith.tpass.seat, -1, '位子滿了：站在走道上');
  const rec = passOut(w).pass.find((r) => r.t === tidx('smith'));
  assert.ok(!('x' in rec), '走道上的不記');
  const run2 = { ...run, pass: passOut(w).pass.filter((r) => r.t !== tidx('karen')) };
  const v = worldOf(run2);
  const smith2 = v.entities.find((e) => e.tpass && PASS_IDS[e.tpass.t] === 'smith');
  assert.ok(smith2.tpass.seat >= 0, '有空位子就坐');
});

test('敵對的陣營的人不會從事件、營地、路上上車', () => {
  const aff = FAC_IDS.map((f) => (f === 'shelter' ? -60 : 0));
  const w = worldOf(fightRun({ aff }));
  const rng = new Rng(3);
  for (let i = 0; i < 200; i++) assert.notEqual(PASS_TYPES[freePassType(w, rng)].fac, 'shelter');
});

test('司爐：駕駛室的安全門關著也走得進去（人走近門會開），坐好之後門關上（不會一直開著）', () => {
  const run = fightRun({ cabDoor: CABDOOR.hp, pass: [{ t: tidx('stoker'), dest: 9 }] });
  const w = worldOf(run);
  const st = w.entities.find((e) => e.tpass);
  Object.assign(st, { x: 12.5, y: TOP + 2.4 });
  for (let i = 0; i < 30 * 30 && Math.hypot(st.x - seatOf(st).x, st.y - seatOf(st).y) > 0.3; i++) steps(w, 1);
  steps(w, 30);
  const gx = layOf(w).gapC;
  assert.ok(st.x > gx + 0.5, `進了駕駛室 ${st.x}`);
  assert.notEqual(w.map.getBlock(gx, TOP + 2), 0, '門關上了');
});
