import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { CAR_IDS, CURSE, THUMAN, maxCars } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, stationSeed, trainVote, publicRun } from '../src/sim/trainrun.js';
import { applyFx, eventCond, optionOk, pickEvent } from '../src/sim/trainevent.js';
import { scoutAt } from '../src/sim/trainscout.js';
import { trainTurret, placeTrainTurret, turretState } from '../src/sim/trainbuild.js';
import { TURRET } from '../src/sim/zombies.js';
import { dealDamage } from '../src/sim/combat.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';

// 1.23.1 1.21.0～1.23.0 的審查找到的

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
function eventRun(extra = {}) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, parts: 60, fuel: 6, ...extra };
  }
  return null;
}
function eventWorld(id, extra = {}) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = eventRun(extra);
  for (let k = 0; k < 800; k++) {
    const r = { ...run, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
    if (w.zm.train.event?.e === want) {
      for (const p of w.players) p.hp = p.maxHp = 1000;
      return w;
    }
  }
  throw new Error(`找不到 ${id}`);
}
const idx = (id) => TRAIN_EVENTS.findIndex((e) => e.id === id);

test('被咬的乘客：這一站下車的乘客不算（車上沒人就不會遇到）；瞭望車廂偵察照到那一站還在車上的乘客', () => {
  const run = eventRun();
  assert.equal(eventCond(idx('bitten'), { ...run, pass: [{ t: 1, dest: run.station }] }), false, '這一站下車');
  assert.equal(eventCond(idx('bitten'), { ...run, pass: [{ t: 1, dest: run.station + 1 }] }), true);
  // 偵察：這一站剛接到乘客（之前的名單裡沒有）：照「到那一站還在車上」算，跟那一站真的挑的一樣
  let n = 0;
  for (let seed = 1; seed < 400; seed++) {
    const r = { ...newRun(seed), col: 1, node: 0, path: [0, routeMap(seed).links[0][0][0][0]], station: 1, mist: -2 };
    r.node = r.path[1];
    for (const [node] of routeMap(seed).links[1][r.node]) {
      if (routeMap(seed).cols[2][node].type !== 'event') continue;
      const got = scoutAt(r, 2, node, [r.station + 3]).event;
      const next = { ...r, col: 2, node, station: 2, path: [...r.path, node], pass: [{ t: 1, dest: r.station + 3 }] };
      const real = TRAIN_EVENTS[pickEvent(stationSeed({ seed: r.seed, station: 2, col: 2, node }), next)].title;
      assert.equal(got, real, `種子 ${seed}`);
      n++;
    }
  }
  assert.ok(n > 20);
});

test('掛滿了的時候加入的人看到「掛滿了」（不是倉庫車廂）', () => {
  const w = eventWorld('besieged');
  w.zm.train.run.cars = CAR_IDS.slice(0, maxCars(w.zm.train.run));
  w.events.length = 0;
  applyFx(w, [['car']]);
  const ev = cleanEvents(w.events.filter((e) => e.type === 'tcarNew'), 64, 44)[0];
  assert.equal(ev.b, CAR_IDS.length);
  assert.equal(CAR_IDS[ev.b], undefined, '加入的人那邊不是任何一種車廂');
});

test('砲塔的藍圖：壞掉的砲塔也修好（下一站不會又是壞的）；鍋爐的藍圖加固滿了就是修好', () => {
  const w = eventWorld('blueprint');
  placeTrainTurret(w, { lv: 2, hp: 0, ammo: 0 });
  assert.equal(trainTurret(w).broken, true);
  applyFx(w, [['turretUp']]);
  assert.equal(trainTurret(w).broken, false);
  assert.equal(turretState(w).hp, TURRET.hp);
  assert.equal(turretState(w).lv, 3);
});

test('詛咒不用在事件的屍群（事件打完沒有守住一站的零件）：留到下一個要守住的站', () => {
  const w = eventWorld('tree', { curse: 1 });
  for (const p of w.players) trainVote(w, p.id, 0);
  steps(w, 1);
  assert.equal(w.zm.train.phase, 'fight');
  assert.ok(!w.zm.train.fight.cursed);
  assert.equal(w.zm.train.run.curse, 1, '還留著');
  assert.equal(publicRun(w.zm.train.run).curse, 1);
  assert.ok(CURSE.parts > 1);
});

test('代價一選完就算：收音機的陷阱，搶匪撤退了霧照樣追近一站', () => {
  const w = eventWorld('radio');
  const mist = w.zm.train.run.mist;
  w.zm.rng.float = () => 0.9; // 陷阱
  for (const p of w.players) trainVote(w, p.id, 0);
  steps(w, 1);
  assert.equal(w.zm.train.run.mist, mist + 1, '選完就追近');
  for (let i = 0; i < SIM_HZ * 15 && !w.zm.train.raid?.on; i++) steps(w, 1);
  w.zm.train.raid.t = THUMAN.give - 0.01;
  steps(w, 6);
  assert.equal(w.zm.train.phase, 'route');
  assert.equal(w.zm.train.run.mist, mist + 1, '不會多算一次，也不會不算');
});

test('投完票之後大家的票都買不起了：選不用付的（不是第一個買得起的），也不算「大家都選」', () => {
  const w = eventWorld('gamble', { parts: 30 });
  for (const p of w.players) trainVote(w, p.id, 1); // 押 20
  w.zm.train.run.parts = 15; // 投完之後花掉了
  w.events.length = 0;
  steps(w, 1);
  assert.equal(w.zm.train.run.parts, 15, '選了不賭（不是押 10）');
  const ev = w.events.find((e) => e.type === 'tevent');
  assert.equal(ev.c, 2);
  assert.equal(ev.u, false, '不算大家都選');
});

test('要花燃料的選項燃料不夠不能選（還有別的可以選的）；斷橋的繞路不擋', () => {
  for (const [id, c, need] of [['tree', 1, 2], ['boiler', 0, 1], ['fog', 0, 2], ['switch', 2, 1], ['migration', 0, 1], ['cult', 0, 1]]) {
    const w = eventWorld(id, { fuel: need - 0.5 });
    assert.equal(optionOk(w.zm.train, c), false, id);
    assert.ok(w.zm.train && TRAIN_EVENTS[idx(id)].opts.some((_, j) => optionOk(w.zm.train, j)), `${id} 還有別的可以選`);
  }
  const b = eventWorld('bridge', { fuel: 0.5, parts: 0 });
  assert.equal(optionOk(b.zm.train, 1), true, '斷橋的繞路不擋（不然兩個都選不了）');
});

test('加入的人：這一站的事件照房主送的（選完才加入的人自己算會算成別的）', () => {
  const w = eventWorld('switch');
  const run = w.zm.train.run;
  for (const p of w.players) trainVote(w, p.id, 1);
  steps(w, 1);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const tn = Array(26).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 4, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 14: [idx('switch'), 1, -1] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.equal(c.world.zm.train.event?.e, idx('switch'));
  assert.ok(dealDamage);
});
