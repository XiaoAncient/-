import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TRADE } from '../src/data/train.js';
import { PASS_TYPES, PASS_IDS } from '../src/data/trainpass.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { FAC_IDS, AFF, cleanAff, tierOf, priceMul, affOf, allyCount } from '../src/data/trainfaction.js';
import { addAff, factionGifts } from '../src/sim/trainfaction.js';
import { newRun, routeMap, stationSeed, cleanRun, publicRun, stationWin, legArrive } from '../src/sim/trainrun.js';
import { spawnPassenger, passengerUse, passArrive } from '../src/sim/trainpass.js';
import { optionOk, eventChoice, reqParts } from '../src/sim/trainevent.js';
import { trainBuy, tradeState } from '../src/sim/traintrade.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { cleanEvents } from '../src/net/events.js';

// 1.37.0 乘客陣營（第 11 批的第一步）：五個陣營、這一趟的好感度、五個等級

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function fightRun(seg = 1, extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed, seg);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), seg, col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
const affArr = (o) => FAC_IDS.map((f) => o[f] ?? 0);

test('五個陣營；每一種乘客都有陣營；等級、價錢的倍率', () => {
  assert.deepEqual(FAC_IDS, ['rail', 'caravan', 'militia', 'shelter', 'cult']);
  for (const t of PASS_TYPES) assert.ok(t.trouble ? !t.fac : FAC_IDS.includes(t.fac), t.id); // 1.38.0 搗蛋乘客沒有陣營
  assert.equal(PASS_TYPES[PASS_IDS.indexOf('doctor')].fac, 'shelter');
  assert.equal(PASS_TYPES[PASS_IDS.indexOf('stoker')].fac, 'rail');
  assert.equal(PASS_TYPES[PASS_IDS.indexOf('hunter')].fac, 'militia');
  assert.deepEqual([-100, -50, -49, -20, -19, 0, 19, 20, 49, 50, 100].map(tierOf), ['hostile', 'hostile', 'cold', 'cold', 'neutral', 'neutral', 'neutral', 'friendly', 'friendly', 'ally', 'ally']);
  const run = { aff: affArr({ caravan: -30, rail: 25, militia: -60 }) };
  assert.equal(priceMul(run, 'caravan'), 1.2);
  assert.equal(priceMul(run, 'rail'), 0.9);
  assert.equal(priceMul(run, 'militia'), 1.2, '敵對也貴兩成');
  assert.equal(priceMul(run, 'shelter'), 1);
  assert.equal(priceMul(run, undefined), 1);
  assert.deepEqual(cleanAff([500, -500, 'x', 3.4]), [100, -100, 0, 3, 0]);
  assert.equal(affOf({}, 'rail'), 0, '沒有好感度：0');
});

test('好感度跟著旅程走（cleanRun、publicRun）', () => {
  const run = { ...newRun(5), aff: affArr({ rail: 30, cult: -12 }) };
  assert.deepEqual(cleanRun(run).aff, run.aff);
  assert.deepEqual(publicRun(run).aff, run.aff);
  assert.deepEqual(cleanRun(newRun(5)).aff, [0, 0, 0, 0, 0]);
});

test('加好感度：上下限；拉攏霧之教團其他陣營各降一半；送 taff 給大家（負的也送得到）', () => {
  const w = worldOf(fightRun(1));
  addAff(w, 'rail', 150);
  assert.equal(affOf(w.zm.train.run, 'rail'), 100);
  addAff(w, 'cult', 10);
  const run = w.zm.train.run;
  assert.equal(affOf(run, 'cult'), 10);
  assert.equal(affOf(run, 'rail'), 95);
  assert.equal(affOf(run, 'shelter'), -5);
  const ev = w.events.filter((e) => e.type === 'taff');
  assert.equal(ev.at(-1).s, 5);
  addAff(w, 'cult', -20);
  assert.equal(affOf(run, 'shelter'), -5, '教團降了不會影響別人');
  const c = cleanEvents([{ type: 'taff', f: 3, n: -15, v: -40, s: 0 }], 100, 100);
  assert.equal(c[0].n, -15);
  assert.equal(c[0].v, -40);
});

test('送到乘客：那個陣營 +10；死在車上 −15', () => {
  const doc = PASS_IDS.indexOf('doctor');
  const w = worldOf(fightRun(1, { pass: [{ t: doc, dest: 1 }] }));
  passArrive(w);
  assert.equal(affOf(w.zm.train.run, 'shelter'), AFF.deliver);
  // 死在車上
  const w2 = worldOf(fightRun(1));
  w2.zm.toSpawn = 0;
  const hunter = PASS_IDS.indexOf('hunter');
  const e = spawnPassenger(w2, { t: hunter, dest: 5 }, 12.5, w2.zm.train.lay ? 23.5 : 23.5, 'aboard');
  e.hp = 0.01;
  const z = spawnHordeAt(w2, 'zombie', w2.zm.windows[0], e.x + 0.3, e.y);
  Object.assign(z, { zstate: 'in', hp: 1e6, maxHp: 1e6 });
  for (let i = 0; i < 10 && !e.dead; i++) stepWorldMulti(w2, idle(w2));
  assert.ok(e.dead);
  assert.equal(affOf(w2.zm.train.run, 'militia'), AFF.die);
});

test('敵對的陣營：他們的人不肯跟你走', () => {
  const w = worldOf(fightRun(1, { aff: affArr({ shelter: -60 }) }));
  const p = w.players[0];
  const e = spawnPassenger(w, { t: PASS_IDS.indexOf('granny'), dest: 3 }, p.x + 1, p.y, 'hide');
  passengerUse(w, p, e.id);
  assert.equal(e.tpass.s, 'hide');
  assert.ok(w.events.some((q) => q.type === 'notice' && q.text.includes('避難所')));
  // 別的陣營照常
  const e2 = spawnPassenger(w, { t: PASS_IDS.indexOf('tech'), dest: 3 }, p.x - 1, p.y, 'hide');
  passengerUse(w, p, e2.id);
  assert.equal(e2.tpass.s, 'follow');
});

test('商人：商隊冷淡貴兩成、友好九折；買一樣商隊 +2', () => {
  for (const [v, mul] of [[-30, 1.2], [0, 1], [25, 0.9]]) {
    const w = worldOf(fightRun(1, { aff: affArr({ caravan: v }), parts: 500 }));
    const T = w.zm.train;
    T.shop = tradeState(77);
    T.phase = 'route';
    const g = TRADE.goods[T.shop[0].k];
    assert.ok(trainBuy(w, w.players[0].id, 0));
    assert.equal(500 - T.run.parts, Math.round(g.price * mul), `好感 ${v}`);
    assert.equal(affOf(T.run, 'caravan'), v + AFF.buy);
  }
});

test('事件：陣營的事件付零件照好感度、友好才選得了的好選項、選了就加減好感度', () => {
  const k = TRAIN_EVENTS.findIndex((e) => e.id === 'caravan');
  const ev = TRAIN_EVENTS[k];
  assert.equal(ev.fac, 'caravan');
  const fr = ev.opts.findIndex((o) => o.fr);
  assert.ok(fr >= 0);
  const mk = (aff, parts = 100) => {
    const w = worldOf(fightRun(1, { aff: affArr({ caravan: aff }), parts }));
    Object.assign(w.zm.train, { phase: 'event', event: { e: k } });
    return w;
  };
  // 普通：好選項選不了
  const w0 = mk(0);
  assert.equal(optionOk(w0.zm.train, fr), false);
  assert.equal(optionOk(w0.zm.train, 0), true);
  // 冷淡：過路費 15 → 18
  const w1 = mk(-30);
  assert.equal(reqParts(w1.zm.train.run, ev, ev.opts[0]), 18);
  eventChoice(w1, 0, true);
  assert.equal(w1.zm.train.run.parts, 100 - 18);
  assert.equal(affOf(w1.zm.train.run, 'caravan'), -25);
  // 冷淡：零件剛好 15 不夠
  assert.equal(optionOk(mk(-30, 15).zm.train, 0), false);
  // 友好：好選項選得了，九折
  const w2 = mk(25);
  assert.equal(optionOk(w2.zm.train, fr), true);
  eventChoice(w2, fr, true);
  assert.equal(w2.zm.train.run.parts, 100 - 9);
  assert.equal(affOf(w2.zm.train.run, 'caravan'), 28);
  // 硬闖（要打一場）：好感度選了就扣，不用打完
  const w3 = mk(0);
  const raid = ev.opts.findIndex((o) => o.fx.some((f) => f[0] === 'raid'));
  eventChoice(w3, raid, true);
  assert.equal(affOf(w3.zm.train.run, 'caravan'), -30);
  // 每一個有陣營的事件都有一個友好才有的選項
  for (const e of TRAIN_EVENTS.filter((q) => q.fac)) {
    assert.ok(FAC_IDS.includes(e.fac), e.id);
    assert.equal(e.opts.filter((o) => o.fr).length, 1, e.id);
  }
});

test('盟友：守住一站每個人多一張稀有卡；每到一站有機會送東西', () => {
  // 撐過一段路（每一站）、守住精英之類的站：都多一張
  const cards = (aff, win = false) => {
    const w = worldOf(fightRun(1, { aff: affArr(aff), leg: ['玩家'] }));
    w.players[0].name = '玩家';
    if (win) w.zm.train.station = { ...w.zm.train.station, type: 'horde' };
    if (win) stationWin(w);
    else legArrive(w);
    return Object.values(w.zm.train.rewards)[0].opts.length;
  };
  const base = cards({});
  assert.equal(cards({ militia: 60 }), base + 1);
  assert.equal(cards({ militia: 60 }, true), cards({}, true) + 1);
  assert.equal(allyCount({ aff: affArr({ militia: 60, rail: 55 }) }), 2);
  // 送東西：每一個盟友各擲一次（照這一站的種子）
  let gifts = 0;
  let parts = 0;
  for (let st = 1; st < 30; st++) {
    const w = worldOf(fightRun(1, { aff: affArr({ caravan: 60 }), station: st, parts: 0 }));
    factionGifts(w);
    gifts += w.events.filter((e) => e.type === 'tgift').length;
    parts += w.zm.train.run.parts;
  }
  assert.ok(gifts >= 4 && gifts <= 20, `${gifts} 次`);
  assert.equal(parts, gifts * AFF.gifts.caravan.parts);
  // 不是盟友：不送
  const w = worldOf(fightRun(1, { aff: affArr({ caravan: 40 }) }));
  for (let i = 0; i < 5; i++) factionGifts(w);
  assert.ok(!w.events.some((e) => e.type === 'tgift'));
});
