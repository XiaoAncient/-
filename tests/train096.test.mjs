import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { MILES, MILE_KINDS, MILE_NAMES } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, nextChoices, nextWorldRun, stationWin } from '../src/sim/trainrun.js';
import { dealDamage } from '../src/sim/combat.js';
import { PASS_IDS } from '../src/data/trainpass.js';
import { newProfile, sanitizeProfile, cleanTrainSave } from '../src/sim/profile.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 0.96 里程：每走一站 +1、守住精英的站 +3、打倒終點站的 Boss +10、乘客平安下車 +2、通關 +20（全隊一起拿，每個人存在自己的存檔）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const miles = (evs, kind) => evs.filter((e) => e.type === 'tmile' && MILE_KINDS[e.k] === kind).reduce((s, e) => s + e.n, 0);
function steps(w, n) {
  const ev = [];
  for (let i = 0; i < n; i++) {
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
}
function runAt(col, type) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < col; c++) path.push(m.links[c - 1][path[c - 1]][0][0]);
    const hit = m.links[col - 1][path[col - 1]].find(([j]) => !type || m.cols[col][j].type === type);
    if (hit) return { ...newRun(seed), col, node: hit[0], path: [...path, hit[0]], station: col, mist: col - 3 };
  }
  return null;
}

test('資料：五種、名字都有', () => {
  assert.deepEqual(MILES, { station: 1, elite: 3, boss: 10, pass: 2, clear: 20 });
  assert.equal(MILE_KINDS.length, MILE_NAMES.length);
});

test('到站 +1（第一站、開車的路上不算；一站只給一次）', () => {
  const first = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  assert.equal(miles(steps(first, 3), 'station'), 0, '第一站不算');
  const run = runAt(2, 'fight');
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  assert.equal(miles(steps(w, 5), 'station'), MILES.station, '到站 +1，只給一次');
  w.zm.train.next = nextChoices(w.zm.train.run)[0].node;
  const d = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run: nextWorldRun(w) });
  assert.equal(d.zm.train.phase, 'drive');
  assert.equal(miles(steps(d, 5), 'station'), 0, '開車的路上不算');
});

test('守住精英的站 +3；乘客平安下車 +2', () => {
  const run = runAt(3, 'elite');
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  w.events.length = 0;
  stationWin(w);
  assert.equal(miles(w.events.splice(0), 'elite'), MILES.elite);
  const r2 = runAt(2, 'fight');
  r2.pass = [{ t: PASS_IDS.indexOf('child'), dest: r2.station }, { t: PASS_IDS.indexOf('doctor'), dest: r2.station }];
  const v = createWorld(stationSeed(r2), null, { map: TRAIN_MAP, players: 2, run: r2 });
  assert.equal(miles(steps(v, 2), 'pass'), MILES.pass * 2, '兩個乘客下車：+4');
});

test('終點站：打倒 Boss +10、通關 +20', () => {
  const run = { ...newRun(3), seg: 3, col: 9, node: 0, path: Array(10).fill(0), station: 29, mist: 0 }; // 1.4.0 第三段的終點站才通關
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  const [a] = w.players;
  const ev = [];
  for (let i = 0; i < SIM_HZ * 1200 && !w.zm.over; i++) {
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
    for (const p of w.players) p.hp = p.maxHp = 1e6;
    for (const e of w.entities) if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 3) dealDamage(w, e, 1e6, a, { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(w.zm.over?.won, true);
  assert.equal(miles(ev, 'boss'), MILES.boss);
  assert.equal(miles(ev, 'clear'), MILES.clear);
});

test('存檔：火車模式的里程、跑了幾趟、通關幾次（壞掉的變 0；舊存檔沒有也可以）', () => {
  const tal = { hp: 0, stam: 0, loot: 0, bag: 0 }; // 1.0.0 機務段的天賦
  assert.deepEqual(newProfile().train, { miles: 0, runs: 0, cleared: 0, lastSeed: -1, wonSeed: -1, tal, locos: [], fogMax: 0, ups: [], bps: [] });
  assert.deepEqual(cleanTrainSave({ miles: 12.6, runs: -3, cleared: 'x' }), { miles: 13, runs: 0, cleared: 0, lastSeed: -1, wonSeed: -1, tal, locos: [], fogMax: 0, ups: [], bps: [] });
  const p = newProfile();
  p.train = { miles: 42, runs: 3, cleared: 1, lastSeed: 77, wonSeed: -1 };
  assert.deepEqual(sanitizeProfile(JSON.parse(JSON.stringify(p))).train, { miles: 42, runs: 3, cleared: 1, lastSeed: 77, wonSeed: -1, tal, locos: [], fogMax: 0, ups: [], bps: [] });
  const old = newProfile();
  delete old.train;
  assert.deepEqual(sanitizeProfile(JSON.parse(JSON.stringify(old))).train, { miles: 0, runs: 0, cleared: 0, lastSeed: -1, wonSeed: -1, tal, locos: [], fogMax: 0, ups: [], bps: [] }, '舊存檔');
  const evs = cleanEvents([{ type: 'tmile', k: 2, n: 10 }, { type: 'tmile', k: 'x', n: -5 }], 100, 100);
  assert.equal(evs[0].n, 10);
  assert.equal(evs[1].n, 0, '壞掉的：0（不加）');
});
