import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, stationSeed, trainVote, cleanRun, publicRun } from '../src/sim/trainrun.js';
import { pickEvent, applyFx, optionOk } from '../src/sim/trainevent.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';
import { dealDamage } from '../src/sim/combat.js';

// 0.82 火車模式：事件（到站跳出事件卡，大家投票選一個）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function eventRun(extra = {}) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, ...extra };
  }
  return null;
}
// 指定事件的世界（找一個種子挑到那一個事件）
function eventWorld(id, players = 1, extra = {}) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = eventRun(extra);
  for (let k = 0; k < 500; k++) {
    const r = { ...run, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players, run: r });
    if (w.zm.train.event?.e === want) return w;
  }
  throw new Error('找不到');
}

test('事件站：第 2 欄開始才有；到站是投票選事件的選項；這一趟遇過的不會再遇到（都遇過了才重來）', () => {
  let n = 0;
  for (let s = 1; s <= 60; s++) n += routeMap(s).cols.slice(2).flat().filter((x) => x.type === 'event').length;
  assert.ok(n > 10);
  const run = eventRun();
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  assert.equal(w.zm.train.phase, 'event');
  assert.ok(TRAIN_EVENTS[w.zm.train.event.e]);
  const seen = TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== 3);
  assert.equal(pickEvent(12345, { evs: seen }), 3);
  const all = TRAIN_EVENTS.map((_, i) => i);
  assert.ok(Number.isInteger(pickEvent(1, { evs: all })));
  assert.deepEqual(cleanRun(publicRun({ ...run, evs: [1, 2, 'x', 99] })).evs, [1, 2]);
});

test('投票：大家選一樣就照做（倒車繞路：燃料 −2），選完接著投票選下一站；這個事件記下來', () => {
  const w = eventWorld('tree', 2);
  const T = w.zm.train;
  const f0 = T.run.fuel;
  for (const p of w.players) trainVote(w, p.id, 1);
  stepWorldMulti(w, idle(w));
  assert.equal(T.run.fuel, f0 - 2);
  assert.equal(T.phase, 'route');
  assert.ok(T.run.evs.includes(T.event.e));
  assert.ok(w.events.some((e) => e.type === 'tevent' && e.c === 1 && e.u === true));
});

test('要打的：先打那幾波（沒有守住一站的獎勵），打完才拿事件說的東西', () => {
  const w = eventWorld('checkpoint', 1); // 1.19.0 照明彈改成求救或搶匪的陷阱：改用檢查哨的硬闖（兩波）
  const T = w.zm.train;
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  const parts0 = T.run.parts;
  trainVote(w, p.id, 1);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'fight');
  assert.equal(T.waves, 2);
  assert.equal(T.run.parts, parts0, '打完才拿');
  for (let i = 0; i < SIM_HZ * 300 && T.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const e of w.entities) if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 2) dealDamage(w, e, 1e6, p, { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(T.phase, 'route');
  assert.equal(T.run.parts, parts0 + 10, '打完拿到零件');
  assert.equal(T.rewards, undefined, '沒有守住一站的獎勵畫面');
});

test('要零件的選項：零件不夠不能選；機率的選項照擲出來的走', () => {
  const w = eventWorld('doctor', 1);
  const T = w.zm.train;
  const p = w.players[0];
  T.run.parts = 5;
  assert.equal(optionOk(T, 0), false);
  assert.equal(trainVote(w, p.id, 0), false, '零件不夠');
  T.run.parts = 30;
  p.hp = 20;
  assert.equal(trainVote(w, p.id, 0), true);
  stepWorldMulti(w, idle(w));
  assert.equal(T.run.parts, 15);
  assert.equal(p.hp, p.maxHp, '回滿');
  // fx
  const v = eventWorld('safe', 1);
  const V = v.zm.train;
  const m0 = V.run.mist;
  applyFx(v, [['parts', 20], ['mist', 1], ['fuel', -99], ['hurt', 500]]);
  assert.equal(V.run.mist, Math.min(V.run.col + 1, m0 + 1));
  assert.equal(V.run.fuel, 0);
  assert.ok(v.players[0].hp >= 10, '扣血不會扣到倒地');
});

test('連線：鏡像世界的事件一樣；選了哪一個照房主送的；事件的欄位過得了檢查', () => {
  const run = eventRun();
  const seed = stationSeed(run);
  const host = createWorld(seed, null, { map: TRAIN_MAP, players: 1, run });
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed, mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  assert.equal(c.world.zm.train.event.e, host.zm.train.event.e);
  assert.equal(c.world.zm.train.phase, 'event');
  const ev = cleanEvents([{ type: 'tevent', e: 2, c: 1, r: 0, u: true }], 64, 44);
  assert.deepEqual(ev[0], { type: 'tevent', e: 2, c: 1, r: 0, u: true });
});
