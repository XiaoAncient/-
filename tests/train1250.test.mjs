import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { DEPOT, TRADE, TVAL, TVAL_IDS, STEEL, STATION_LOOT, TRAIN_LOOT, REWARD_STAGE_INFO, ROUTE } from '../src/data/train.js';
import { ITEMS } from '../src/data/items.js';
import { newRun, routeMap, stationSeed, stationOf, publicRun, cleanRun, trainVote } from '../src/sim/trainrun.js';
import { trainBuy, trainSell } from '../src/sim/traintrade.js';
import { rollTrainLoot, trainDeposit } from '../src/sim/trainloot.js';
import { rewardOpen } from '../src/sim/trainreward.js';
import { zombieTargetAt, zombieUse } from '../src/sim/zombies.js';
import { makeItem } from '../src/sim/inventory.js';
import { Rng } from '../src/sim/rng.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';

// 1.25.0 鐵板、貴重品（使用者 2026-11-23：鋼板窗 = 鐵板 2 + 零件 10；鐵板從車站的工具箱（工廠、調車場多）、商人、獎勵關卡；貴重品只拿來跟商人換東西）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
function runAt(type, extra = {}) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === type);
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, ...extra };
  }
  return null;
}
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('鐵板：帶回車上就變成全隊的鐵板（不佔背包）；換站帶著走，加入的人看得到', () => {
  const w = worldOf(runAt('trade'));
  const p = w.players[0];
  const it = makeItem(w, 'train_steel', 2);
  it.n = 2;
  p.inv.push(it);
  w.events.length = 0;
  trainDeposit(w);
  assert.equal(w.zm.train.run.steel, 2);
  assert.equal(count(p, 'train_steel'), 0, '放下了');
  const ev = cleanEvents(w.events.filter((e) => e.type === 'tdeposit'), 64, 44)[0];
  assert.equal(ev.steel, 2);
  assert.equal(publicRun(w.zm.train.run).steel, 2);
  assert.equal(cleanRun(publicRun(w.zm.train.run)).steel, 2);
  assert.equal(ITEMS.train_steel.stack, 2);
  // 加入的人：tn[12][6]
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: w.seed, mapId: TRAIN_MAP, coop: true, run: publicRun(w.zm.train.run), tick: 0, time: 0 });
  const tn = Array(26).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 12: [40, 0, 0, 0, 0, 0, 5] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.equal(c.world.zm.train.run.steel, 5);
});

test('機廠：鋼板窗要鐵板 2 片 + 零件 10（鐵板不夠升不了）；鐵網照舊 15 個零件', () => {
  const C = ROUTE.cols;
  const m = routeMap(7);
  const node = m.cols[C - 2].findIndex((n) => n.type === 'rest');
  const run = { ...newRun(7), col: C - 2, node, path: [...Array(C - 2).fill(0), node], station: C - 2, mist: C - 5, parts: 100, steel: 1 };
  const w = worldOf(run);
  for (const p of w.players) trainVote(w, p.id, 0);
  stepWorldMulti(w, idle(w));
  const p = w.players[0];
  const win = w.zm.windows.find((q) => !q.steel);
  const T = w.zm.train;
  const at = () => zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y));
  assert.equal(DEPOT.win.cost[0], 15);
  zombieUse(w, p, at());
  assert.equal(T.run.winLv[win.wi], 1);
  assert.equal(T.run.parts, 85);
  const t = at();
  assert.equal(t.steel, 2);
  assert.equal(t.has, 1);
  zombieUse(w, p, t);
  assert.equal(T.run.winLv[win.wi], 1, '鐵板不夠');
  assert.equal(T.run.parts, 85, '零件沒扣');
  assert.ok(w.events.some((e) => e.type === 'notice' && /鐵板不夠/.test(e.text)));
  T.run.steel = 3;
  zombieUse(w, p, at());
  assert.equal(T.run.winLv[win.wi], 2, '鋼板');
  assert.equal(T.run.parts, 75);
  assert.equal(T.run.steel, 1);
});

test('工具箱抽得到鐵板，工廠、調車場比較多；櫃子、木箱抽得到貴重品（照 TVAL 的比重）', () => {
  const roll = (station, site, kind, n) => {
    const w = { zm: { train: { lootMap: { station, site }, run: newRun(1) } }, nextItemId: 1 };
    w.nextId = 1;
    const rng = new Rng(99);
    const out = {};
    for (let i = 0; i < n; i++) for (const it of rollTrainLoot(w, rng, kind)) out[it.id] = (out[it.id] ?? 0) + it.n;
    return out;
  };
  const halt = roll(true, 'signal', 'toolbox', 3000).train_steel ?? 0;
  const yard = roll(true, 'yard', 'toolbox', 3000).train_steel ?? 0;
  assert.ok(halt > 150, `一般車站 ${halt}`);
  assert.ok(yard > halt * 1.6, `調車場多（${yard} / ${halt}）`);
  const coal = roll(false, 'coal', 'toolbox', 3000).train_steel ?? 0;
  const factory = roll(false, 'factory', 'toolbox', 3000).train_steel ?? 0;
  assert.ok(factory > coal * 1.6, `工廠多（${factory} / ${coal}）`);
  assert.equal(STEEL.more.factory, 2);
  const cab = roll(false, 'village', 'cabinet', 4000);
  const vals = TVAL_IDS.map((id) => cab[id] ?? 0);
  assert.ok(vals.reduce((s, v) => s + v, 0) > 200, '櫃子有貴重品');
  assert.ok(vals[0] > vals[TVAL_IDS.length - 1] * 4, '便宜的多、貴的少');
  const scab = roll(true, 'town', 'cabinet', 3000);
  assert.ok(TVAL_IDS.some((id) => scab[id] > 0), '車站的櫃子也有');
  assert.ok(STATION_LOOT.toolbox.table.some(([k]) => k === 'train_steel') && TRAIN_LOOT.toolbox.table.some(([k]) => k === 'train_steel'));
  for (const id of TVAL_IDS) assert.equal(ITEMS[id].cat, 'valuable', id);
});

test('商人：賣全隊鐵板 +2；貴重品一次賣掉同一種的全部，換全隊的零件；不是商人站、身上沒有、死了都不算', () => {
  const run = runAt('trade', { parts: 50 });
  const w = worldOf(run, 1);
  const T = w.zm.train;
  const p = w.players[0];
  // 鐵板（照這一站的貨架；沒有就放一個上去）
  const gk = TRADE.goods.findIndex((g) => g.team === 'steel');
  assert.ok(gk >= 0);
  let i = T.shop.findIndex((s) => s.k === gk);
  if (i < 0) i = T.shop.push({ k: gk, left: 1 }) - 1;
  assert.equal(trainBuy(w, p.id, i), true);
  assert.equal(T.run.steel, TRADE.goods[gk].n);
  assert.equal(T.run.parts, 50 - TRADE.goods[gk].price);
  // 貴重品：懷錶 2 個（分兩疊）
  const parts = T.run.parts;
  const k = TVAL_IDS.indexOf('loot_pocketwatch');
  p.inv.push(makeItem(w, 'loot_pocketwatch', 1), makeItem(w, 'loot_pocketwatch', 1));
  w.events.length = 0;
  assert.equal(trainSell(w, p.id, k), true);
  assert.equal(count(p, 'loot_pocketwatch'), 0);
  assert.equal(T.run.parts, parts + 2 * TVAL.loot_pocketwatch[0]);
  const ev = cleanEvents(w.events.filter((e) => e.type === 'tsell'), 64, 44)[0];
  assert.deepEqual([ev.k, ev.n, ev.parts], [k, 2, 2 * TVAL.loot_pocketwatch[0]]);
  assert.equal(trainSell(w, p.id, k), false, '身上沒有了');
  assert.equal(trainSell(w, p.id, 99), false);
  p.inv.push(makeItem(w, 'loot_coins', 1));
  p.dead = true;
  assert.equal(trainSell(w, p.id, 0), false, '死了');
  p.dead = false;
  // 不是商人站
  const f = worldOf(runAt('event'), 1);
  f.players[0].inv.push(makeItem(f, 'loot_coins', 1));
  f.zm.train.phase = 'route';
  assert.equal(trainSell(f, f.players[0].id, 0), false);
});

test('獎勵關卡的鐵板車：全隊鐵板 +6', () => {
  let run = null;
  for (let seed = 1; seed < 40000 && !run; seed++) {
    const m = routeMap(seed);
    for (let c = 2; c < m.cols.length - 1 && !run; c++) {
      for (let j = 0; j < m.cols[c].length && !run; j++) {
        if (m.cols[c][j].type !== 'mystery') continue;
        const r = { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
        if (stationOf(r).reward === 'steel') run = r;
      }
    }
  }
  assert.ok(run, '開得出鐵板車');
  const w = worldOf(run);
  assert.equal(rewardOpen(w, w.players[0]), true);
  assert.equal(w.zm.train.run.steel, REWARD_STAGE_INFO.steel.n);
  const ev = w.events.find((e) => e.type === 'trwd');
  assert.equal(Object.keys(REWARD_STAGE_INFO)[ev.k], 'steel');
});
