import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { boilerMax, DEPOT, CURSE, CAR_IDS, TRAIN_WINDOWS, XCAR, TTURRET, maxCars, fuelCap } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { newRun, routeMap, stationSeed, trainVote, publicRun, cleanRun, fightOf, stationWin, nextRun } from '../src/sim/trainrun.js';
import { applyFx } from '../src/sim/trainevent.js';
import { trainTurret, placeTrainTurret } from '../src/sim/trainbuild.js';
import { turretLevel } from '../src/sim/zombies.js';
import { dealDamage } from '../src/sim/combat.js';
import { cleanEvents } from '../src/net/events.js';

// 1.23.0 事件：機會、霧和怪事、彩蛋（企劃書 27、28、29、30、31、32、34、38、39、42）；霧之母的詛咒

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
function runAt(type, extra = {}) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length - 1; c++) {
      const hit = m.links[c - 1][path[c - 1]].find(([j]) => m.cols[c][j].type === type);
      if (hit && c >= 2) return { ...newRun(seed), col: c, node: hit[0], path: [...path, hit[0]], station: c, mist: c - 3, parts: 60, fuel: 6, ...extra };
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}
function eventWorld(id, extra = {}) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = runAt('event', extra);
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
const vote = (w, c) => {
  for (const p of w.players) trainVote(w, p.id, c);
  steps(w, 1);
};
const fixRng = (w, r) => (w.zm.rng.float = () => r);
function winFight(w, onStep = null) {
  for (let i = 0; i < SIM_HZ * 400 && w.zm.train.phase === 'fight'; i++) {
    steps(w, 1);
    if (onStep) onStep(w);
    if (w.zm.state === 'pre' || w.zm.state === 'break') w.zm.timer = Math.min(w.zm.timer, 0.05);
    for (const z of w.entities) if (z.horde && !z.dead) dealDamage(w, z, 1e7, w.players[0], TEST, { bleed: 0 });
  }
}

test('廢棄的軍方檢查哨：摸過去都拿得到武器箱（四成被掃到 −30）；露天煤礦：挖越久越多（打三波，燃料 +7，煤水車放得下為止）', () => {
  const a = eventWorld('outpost');
  const t0 = a.zm.train.run.tammo;
  fixRng(a, 0.1);
  vote(a, 0);
  assert.equal(a.zm.train.run.tammo, t0 + 2);
  assert.ok(a.players.every((p) => p.hp === 1000));
  const b = eventWorld('outpost');
  fixRng(b, 0.9);
  vote(b, 0);
  assert.ok(b.players.every((p) => p.hp === 970));
  assert.equal(b.zm.train.run.tammo, t0 + 2);
  const c = eventWorld('pit', { fuel: 1 });
  vote(c, 1);
  assert.ok(c.zm.train.waves >= 2);
  winFight(c);
  assert.equal(c.zm.train.run.fuel, Math.min(fuelCap(c.zm.train.run), 8));
});

test('被屍圍住的貨運列車：打兩波，打完多一節沒掛過的車廂（下一段路才掛上；裝甲車廂的窗戶是鋼板）；掛滿了零件 +30', () => {
  const a = eventWorld('besieged', { cars: ['med'] });
  vote(a, 0);
  assert.equal(a.zm.train.waves, 2);
  a.events.length = 0;
  winFight(a);
  const cars = a.zm.train.run.cars;
  assert.equal(cars.length, 2);
  assert.equal(cars[0], 'med');
  assert.ok(CAR_IDS.includes(cars[1]) && cars[1] !== 'med');
  assert.ok(a.events.some((e) => e.type === 'tcarNew' && e.b === CAR_IDS.indexOf(cars[1])));
  assert.deepEqual(nextRun(a).cars, cars);
  // 加到裝甲車廂：那兩扇窗是鋼板
  const w = eventWorld('besieged', { cars: ['med'] });
  w.zm.rng.int = (lo, hi) => hi; // 沒掛過的：倉庫、瞭望、裝甲 → 裝甲
  applyFx(w, [['car']]);
  assert.deepEqual(w.zm.train.run.cars, ['med', 'armor']);
  const i = TRAIN_WINDOWS.length + 1 * XCAR.win.length;
  assert.equal(w.zm.train.run.winLv[i], DEPOT.win.tear.length - 1);
  // 掛滿了
  const full = eventWorld('besieged', { cars: CAR_IDS.slice(0, 3) });
  const n = maxCars(full.zm.train.run);
  full.zm.train.run.cars = CAR_IDS.slice(0, n);
  const p0 = full.zm.train.run.parts;
  applyFx(full, [['car']]);
  assert.equal(full.zm.train.run.cars.length, n);
  assert.equal(full.zm.train.run.parts, p0 + 30);
});

test('換車廂（1.22.0）：換成裝甲車廂的兩扇窗變鋼板，換掉裝甲車廂的變回木板（不會白送鋼板）', () => {
  const w = eventWorld('besieged', { cars: ['med'] });
  const run = w.zm.train.run;
  w.zm.rng.float = () => 0.99; // 換成最後一種（裝甲）
  applyFx(w, [['swapCar']]);
  assert.equal(run.cars[0], 'armor');
  const i = TRAIN_WINDOWS.length;
  assert.equal(run.winLv[i], DEPOT.win.tear.length - 1);
  assert.equal(run.winLv[i + 1], DEPOT.win.tear.length - 1);
  w.zm.rng.float = () => 0;
  applyFx(w, [['swapCar']]);
  assert.notEqual(run.cars[0], 'armor');
  assert.equal(run.winLv[i], 0);
  assert.equal(run.winLv[i + 1], 0);
});

test('黑市賭局：押 10（三分之一拿回 30）、押 20（零件不夠不能押）；醫院列車：打一波，每人急救包 +1、繃帶 +2', () => {
  const a = eventWorld('gamble');
  fixRng(a, 0.1);
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, 60 - 10 + 30);
  const b = eventWorld('gamble');
  fixRng(b, 0.9);
  vote(b, 1);
  assert.equal(b.zm.train.run.parts, 60 - 20);
  const h = eventWorld('hospital');
  const fa = h.players.map((p) => count(p, 'med_firstaid'));
  const bd = h.players.map((p) => count(p, 'med_bandage'));
  vote(h, 0);
  winFight(h);
  assert.ok(h.players.every((p, i) => count(p, 'med_firstaid') === fa[i] + 1 && count(p, 'med_bandage') === bd[i] + 2));
});

test('舊倉庫的藍圖：砲塔升一級（沒有就蓋一座、滿級裝一箱）、鍋爐加固一次（滿了就是修好）、三扇窗升一級', () => {
  const a = eventWorld('blueprint');
  assert.equal(trainTurret(a), null);
  vote(a, 0);
  assert.equal(turretLevel(trainTurret(a)), 1);
  assert.equal(trainTurret(a).ammo, TTURRET.box);
  const b = eventWorld('blueprint');
  placeTrainTurret(b, { lv: 2, ammo: 0 });
  vote(b, 0);
  assert.equal(turretLevel(trainTurret(b)), 3);
  const c = eventWorld('blueprint');
  placeTrainTurret(c, { lv: TURRET_MAX_LV, ammo: 0 });
  vote(c, 0);
  assert.equal(trainTurret(c).ammo, TTURRET.box);
  const d = eventWorld('blueprint', { boiler: 300 });
  vote(d, 1);
  assert.equal(d.zm.train.run.boilerUp, 1);
  assert.equal(d.zm.train.run.boiler, 300 + DEPOT.boiler.hp);
  const e = eventWorld('blueprint', { boilerUp: DEPOT.boiler.max, boiler: 10 });
  vote(e, 1);
  assert.equal(e.zm.train.run.boilerUp, DEPOT.boiler.max);
  assert.equal(e.zm.train.run.boiler, Math.min(boilerMax(e.zm.train.run), 10 + DEPOT.boiler.hp));
  const f = eventWorld('blueprint', { winLv: [] });
  vote(f, 2);
  assert.equal(f.zm.train.run.winLv.filter((v) => v === 1).length, 3);
});

test('霧之母的叫聲、霧中人：接下來幾個有殭屍的站殭屍多兩成、守住了零件多三成（用掉一站一次）；燒霧草要燃料', () => {
  const a = eventWorld('mothercry');
  vote(a, 0);
  assert.equal(a.zm.train.run.curse, 2);
  assert.equal(cleanRun(publicRun(a.zm.train.run)).curse, 2);
  const r = runAt('fight', { curse: 2 });
  const plain = fightOf(r).count;
  const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
  assert.equal(w.zm.train.fight.cursed, true);
  assert.deepEqual(w.zm.train.fight.count, plain.map((c) => Math.max(1, Math.round(c * CURSE.count))));
  assert.equal(w.zm.train.run.curse, 1, '用掉一站');
  // 守住了零件多三成（同一個種子比一比）
  const v = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: { ...r, curse: 0 } });
  const p0 = w.zm.train.run.parts;
  const q0 = v.zm.train.run.parts;
  stationWin(w);
  stationWin(v);
  const got = w.zm.train.run.parts - p0;
  const base = v.zm.train.run.parts - q0;
  assert.ok(got > base && Math.abs(got - base * CURSE.parts) <= 1.5, `${got} ${base}`);
  // 霧中人：不理它（一站）
  const m = eventWorld('mistman');
  vote(m, 1);
  assert.equal(m.zm.train.run.curse, 1);
  const poor = eventWorld('mothercry', { fuel: 1 });
  for (const p of poor.players) trainVote(poor, p.id, 1);
  assert.notEqual(poor.zm.train.phase, 'route', '燃料不夠不能燒');
  assert.equal(cleanEvents([{ type: 'zround', round: 1, train: true, curse: true }, { type: 'tcarNew', b: -1 }], 64, 44).length, 2);
});

test('奇怪的鐘聲：一半寶物；一半是 Boss（最後一波多一隻精英 Boss，打完零件 +20），都霧追近一站', () => {
  const a = eventWorld('bells');
  const { parts, mist } = a.zm.train.run;
  fixRng(a, 0.1);
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, parts + 20);
  assert.equal(a.zm.train.run.mist, mist + 1);
  const b = eventWorld('bells');
  fixRng(b, 0.9);
  vote(b, 0);
  assert.equal(b.zm.train.phase, 'fight');
  assert.ok(b.zm.train.fight.boss);
  b.zm.rng.float = Math.random;
  let boss = false;
  winFight(b, (w) => {
    if (w.entities.some((e) => e.zboss && !e.dead)) boss = true;
  });
  assert.ok(boss, 'Boss 出來了');
  assert.equal(b.zm.train.run.parts, parts + 20);
  assert.equal(b.zm.train.run.mist, mist + 1);
});

test('加班列車：守住（打兩波，加班費：零件 +20、每人 20 發子彈）；加速甩掉（燃料 −2）', () => {
  const a = eventWorld('overtime');
  const p0 = a.zm.train.run.parts;
  vote(a, 0);
  assert.equal(a.zm.train.waves, 2);
  winFight(a);
  assert.equal(a.zm.train.run.parts, p0 + 20);
  const b = eventWorld('overtime');
  vote(b, 1);
  assert.equal(b.zm.train.run.fuel, 4);
});
