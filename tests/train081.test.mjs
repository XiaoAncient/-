import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TRADE } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { trainBuy, tradeState } from '../src/sim/traintrade.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';

// 0.81 火車模式：商人（用全隊的零件買東西）

function tradeRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'trade');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);

test('商人：第 2 欄開始才有；到站就可以投票（沒有屍群）；貨架照種子擲（一定有子彈、繃帶、砲塔彈藥箱、燃料）', () => {
  let n = 0;
  for (let s = 1; s <= 60; s++) n += routeMap(s).cols.slice(2).flat().filter((x) => x.type === 'trade').length;
  assert.ok(n > 5, `有商人（${n}）`);
  for (let s = 1; s <= 60; s++) assert.ok(routeMap(s).cols[1].every((x) => x.type !== 'trade'));
  const run = tradeRun();
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  const T = w.zm.train;
  assert.equal(T.phase, 'route');
  assert.equal(T.fight, null);
  assert.ok(Array.isArray(T.shop));
  for (const g of TRADE.goods.filter((x) => x.always && !x.shells)) // 1.44.0 砲彈箱：有藍圖才賣（train1440）
    assert.ok(T.shop.some((s) => TRADE.goods[s.k] === g), `${g.name} 一定有`);
  assert.deepEqual(tradeState(w.seed), T.shop, '照種子擲（加入的人一樣）');
});

test('買東西：扣全隊的零件、少一個；全隊的（燃料、木板、砲塔彈藥箱）加到全隊，其他的放進背包；零件不夠、賣完了、死了不能買', () => {
  const run = tradeRun();
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  const T = w.zm.train;
  const p = w.players[0];
  const i9 = T.shop.findIndex((s) => TRADE.goods[s.k].item === 'ammo_9mm');
  const g9 = TRADE.goods[T.shop[i9].k];
  T.run.parts = 100;
  const a0 = count(p, 'ammo_9mm');
  const left0 = T.shop[i9].left;
  assert.equal(trainBuy(w, p.id, i9), true);
  assert.equal(count(p, 'ammo_9mm'), a0 + g9.n);
  assert.equal(T.run.parts, 100 - g9.price);
  assert.equal(T.shop[i9].left, left0 - 1);
  assert.ok(w.events.some((e) => e.type === 'tbuy' && e.id === p.id));
  const it = T.shop.findIndex((s) => TRADE.goods[s.k].team === 'tammo');
  const t0 = T.run.tammo;
  trainBuy(w, p.id, it);
  assert.equal(T.run.tammo, t0 + 1);
  const fu = T.shop.findIndex((s) => TRADE.goods[s.k].team === 'fuel');
  const f0 = T.run.fuel;
  trainBuy(w, p.id, fu);
  assert.equal(T.run.fuel, f0 + 2);
  T.run.parts = 0;
  assert.equal(trainBuy(w, p.id, i9), false, '零件不夠');
  T.run.parts = 999;
  T.shop[i9].left = 0;
  assert.equal(trainBuy(w, p.id, i9), false, '賣完了');
  assert.equal(trainBuy(w, p.id, 99), false);
  assert.equal(trainBuy(w, p.id, 'x'), false);
  p.dead = true;
  assert.equal(trainBuy(w, p.id, fu), false, '死了');
  // 不是商人的站
  const s = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  assert.equal(trainBuy(s, s.players[0].id, 0), false);
});

test('連線：鏡像世界的貨架一樣，剩幾個照房主送的（亂送的夾掉）；買東西的事件過得了檢查', () => {
  const run = tradeRun();
  const seed = stationSeed(run);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed, mapId: TRAIN_MAP, coop: true, run, tick: 0, time: 0 });
  assert.deepEqual(c.world.zm.train.shop, tradeState(seed));
  const ev = cleanEvents([{ type: 'tbuy', id: 2, k: 3 }], 64, 44);
  assert.deepEqual(ev[0], { type: 'tbuy', id: 2, k: 3 });
});
