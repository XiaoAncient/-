import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, addPlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { PLAYER, GAME_VERSION } from '../src/config.js';
import { TALENTS, TALENT_IDS, TALENT_MAX, TALENT_COST, cleanTal, talentCost, learnTalent } from '../src/data/trainmeta.js';
import { TRAIN_LOOT, STATION_LOOT, TRADE, REWARD } from '../src/data/train.js';
import { ITEMS } from '../src/data/items.js';
import { newRun, stationSeed, REWARD_KINDS, trainPick } from '../src/sim/trainrun.js';
import { rollTrainLoot } from '../src/sim/trainloot.js';
import { tradeState } from '../src/sim/traintrade.js';
import { applyAction } from '../src/sim/player.js';
import { addContainer, searchTick } from '../src/sim/containers.js';
import { makeItem, capacity, BASE_SLOTS } from '../src/sim/inventory.js';
import { Rng } from '../src/sim/rng.js';
import { cleanTrainSave } from '../src/sim/profile.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.0.0 機務段（G 批的第一步）：用里程學天賦（生命、耐力、搜刮、背包）；火車模式撿得到大背包；Tab 打得開背包

const FULL = { hp: 3, stam: 3, loot: 3, bag: 3 };
const trainWorld = (tal, players = 1) => createWorld(stationSeed(newRun(5)), null, { map: TRAIN_MAP, players, run: newRun(5), tal });

test('天賦的存檔：每一種 0～4 級（1.16.0 第 4 級是最終升級），奇怪的值變 0；舊存檔沒有也可以', () => {
  assert.deepEqual(cleanTal(null), { hp: 0, stam: 0, loot: 0, bag: 0 });
  assert.deepEqual(cleanTal({ hp: 9, stam: -2, loot: 1.5, bag: '3', x: 3 }), { hp: 4, stam: 0, loot: 0, bag: 0 });
  assert.deepEqual(cleanTal([1, 2, 3]), { hp: 0, stam: 0, loot: 0, bag: 0 });
  assert.deepEqual(cleanTal(JSON.parse('{"__proto__": {"hp": 3}, "bag": 2}')), { hp: 0, stam: 0, loot: 0, bag: 2 });
  assert.deepEqual(cleanTrainSave({ miles: 5, tal: { hp: 2 } }).tal, { hp: 2, stam: 0, loot: 0, bag: 0 });
  assert.deepEqual(cleanTrainSave({ miles: 5 }).tal, { hp: 0, stam: 0, loot: 0, bag: 0 });
  assert.deepEqual(TALENT_IDS, ['hp', 'stam', 'loot', 'bag'], '修窗快換成耐力（使用者 2026-11-20）');
});

test('機務段：用里程學下一級（15／30／60，最終升級 120），學滿了、里程不夠、沒有這一種都不行', () => {
  const save = { miles: 300 };
  assert.equal(talentCost(save.tal, 'hp'), TALENT_COST[0]);
  assert.equal(learnTalent(save, 'hp'), null);
  assert.equal(save.miles, 300 - TALENT_COST[0]);
  assert.equal(save.tal.hp, 1);
  assert.equal(learnTalent(save, 'hp'), null);
  assert.equal(learnTalent(save, 'hp'), null);
  assert.equal(learnTalent(save, 'hp'), null);
  assert.equal(save.tal.hp, TALENT_MAX);
  assert.equal(save.miles, 300 - TALENT_COST.reduce((a, b) => a + b, 0));
  assert.match(learnTalent(save, 'hp'), /學滿/);
  assert.equal(talentCost(save.tal, 'hp'), null);
  const poor = { miles: TALENT_COST[0] - 1 };
  assert.match(learnTalent(poor, 'bag'), /要 15 里程/);
  assert.equal(poor.miles, TALENT_COST[0] - 1, '沒扣');
  for (const id of ['constructor', '__proto__', 'toString', 'fix', '']) {
    assert.ok(learnTalent({ miles: 999 }, id), id);
    assert.equal(talentCost({}, id), null);
  }
});

test('天賦加在身上：生命上限、體力上限、背包的格數、搜箱子的速度（只有火車模式）', () => {
  const w = trainWorld(FULL);
  const p = w.player;
  assert.equal(p.maxHp, PLAYER.hp + 15);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.staminaMax, 7.8);
  assert.equal(p.stamina, 7.8);
  assert.equal(p.pocketBonus, 3);
  assert.equal(capacity(p), BASE_SLOTS + 3, '1.9.0 沒有背包、天賦 +3');
  assert.equal(p.searchMul, 1.3);
  const none = trainWorld(undefined).player;
  assert.equal(none.maxHp, PLAYER.hp);
  assert.equal(none.staminaMax, PLAYER.staminaMax);
  assert.equal(none.pocketBonus, 0);
  assert.equal(none.searchMul, 1);
  // 搜打撤、殭屍模式：帶了也沒用
  const forest = createWorld(5, null, { tal: FULL });
  assert.equal(forest.player.maxHp, PLAYER.hp);
  assert.equal(forest.player.searchMul, undefined);
  for (const id of TALENT_IDS) assert.ok(TALENTS[id].text(1) && TALENTS[id].text(3));
});

test('搜刮：搜得比較快（進度條照房主的 searchT，一樣準）', () => {
  const ticks = (tal) => {
    const w = trainWorld(tal);
    const c = addContainer(w, { kind: 'crate', x: 30.5, y: 12.5, items: [makeItem(w, 'loot_cloth', 1)] });
    let n = 0;
    while (c.revealed < 1 && n < 999) {
      w.tick++;
      searchTick(w, w.player, c, 1 / 30);
      n++;
    }
    return n;
  };
  const slow = ticks(undefined);
  const fast = ticks({ loot: 3 });
  assert.ok(fast < slow, `${fast} < ${slow}`);
  assert.ok(Math.abs(fast / slow - 1 / 1.3) < 0.08);
});

test('換站：天賦跟著（生命照新的上限算，不會被砍回 100）', () => {
  const w = trainWorld(FULL);
  w.player.hp = 112;
  const w2 = createWorld(stationSeed(newRun(5)), null, { map: TRAIN_MAP, players: 0, run: newRun(5) });
  const q = addPlayer(w2, { name: '你', tal: w.player.tal, trainRec: { weapons: w.player.weapons, melee: w.player.melee, armor: null, helmet: null, backpack: w.player.backpack, inv: w.player.inv, hp: 112, zkills: 0 } });
  assert.equal(q.maxHp, PLAYER.hp + 15);
  assert.equal(q.hp, 112);
  assert.equal(q.pocketBonus, 3);
});

function room(code, seed, tals) {
  const srv = new GameServer({ seed, code });
  const ks = tals.map((tal, i) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name: 'AB'[i], room: TRAIN_MAP, ...(tal !== undefined ? { tal } : {}) });
    return k;
  });
  srv.tick();
  ks[1].say({ t: 'ready', on: true });
  srv.tick();
  ks[0].say({ t: 'start' });
  srv.tick();
  return { srv, host: srv.rooms.get(TRAIN_MAP), ks };
}

test('連線：加入的時候帶天賦（房主檢查），換站還在；加入的人的畫面照房主的數字（生命上限、體力、背包格數）', () => {
  const R = room('100001', 41, [FULL, { hp: 'x', bag: 99, stam: { toString: 1 } }]);
  const byName = (n) => R.host.world.players.find((p) => p.name === n);
  assert.equal(byName('A').maxHp, PLAYER.hp + 15);
  assert.equal(byName('A').pocketBonus, 3);
  assert.deepEqual(byName('B').tal, { hp: 0, stam: 0, loot: 0, bag: 4 }, '奇怪的值不算、太大的變 4（1.16.0 最終升級）');
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'A' });
  const k = R.ks[0];
  mir.handle(k.inbox.find((m) => m.t === 'w'));
  const pump = () => {
    for (let i = 0; i < 3; i++) {
      R.srv.tick();
      for (const m of k.inbox.splice(0)) if (m.t === 's' || m.t === 'w') mir.handle(m);
    }
  };
  pump();
  assert.equal(mir.world.player.maxHp, PLAYER.hp + 15);
  assert.equal(mir.world.player.staminaMax, 7.8);
  assert.equal(mir.world.player.pocketBonus, 3);
  // 換站（開車的那一段）
  R.host.nextStation();
  assert.equal(byName('A').maxHp, PLAYER.hp + 15, '換站之後還在');
  assert.equal(byName('A').searchMul, 1.3);
  assert.deepEqual(byName('A').tal, FULL);
  R.srv.stop?.();
});

test('連線：沒帶天賦（舊版的人、別的模式）就是 0 級', () => {
  const R = room('100002', 43, [undefined, null]);
  for (const p of R.host.world.players) {
    assert.equal(p.maxHp, PLAYER.hp);
    assert.equal(p.pocketBonus, 0);
  }
  R.srv.stop?.();
});

test('大背包：搜刮站的木箱、櫃子有登山背包，倉庫區的武器箱有軍用背包；車站的箱子很少', () => {
  const w = trainWorld(undefined);
  const count = (kind, site, station = false, n = 4000) => {
    w.zm.train.lootMap = { site, station };
    const rng = new Rng(77);
    const got = {};
    for (let i = 0; i < n; i++) for (const it of rollTrainLoot(w, rng, kind)) if (ITEMS[it.id].cat === 'backpack') got[it.id] = (got[it.id] ?? 0) + 1;
    return got;
  };
  const crate = count('crate', 'village', false, 20000);
  assert.ok(crate.bag_hiking > 40 && crate.bag_hiking < 110, `木箱 ${crate.bag_hiking}／20000`); // 1.2.1 再更稀有（大約 70）
  assert.ok(!crate.bag_military && !crate.bag_gold);
  assert.ok(count('cabinet', 'village', false, 20000).bag_hiking > 20);
  const gun = count('gunbox', 'depot', false, 20000);
  assert.ok(gun.bag_military > 90 && gun.bag_military < 200, `武器箱 ${gun.bag_military}／20000`); // 1.2.1 大約 140
  const halt = count('crate', 'halt', true, 20000).bag_hiking ?? 0;
  assert.ok(halt > 15 && halt < 70, `車站的木箱 ${halt}／20000`);
  assert.equal(Object.keys(count('toolbox', 'factory')).length, 0, '工具箱沒有');
  for (const t of [TRAIN_LOOT, STATION_LOOT]) for (const def of Object.values(t)) for (const [k] of def.table) assert.ok(k !== 'bag_gold', '金色的還沒有');
});

test('大背包：商人偶爾有（登山 30、軍用 60 個零件）；獎勵畫面的第三個選項偶爾有', () => {
  const hike = TRADE.goods.findIndex((g) => g.item === 'bag_hiking');
  const mil = TRADE.goods.findIndex((g) => g.item === 'bag_military');
  assert.ok(hike >= 0 && mil >= 0);
  let h = 0;
  let m = 0;
  for (let s = 1; s <= 2000; s++) {
    const list = tradeState(s);
    if (list.some((x) => x.k === hike)) h++;
    if (list.some((x) => x.k === mil)) m++;
  }
  assert.ok(h > 180 && h < 300, `登山背包 ${h}／2000`); // 1.2.1 大約一成二
  assert.ok(m > 45 && m < 120, `軍用背包 ${m}／2000`); // 大約 4%
  assert.ok(REWARD.thirdPool.some(([k]) => k === 'hike'));
  assert.ok(REWARD.elitePool.some(([k]) => k === 'milbag'));
  assert.equal(REWARD_KINDS.indexOf('rifle'), 9, '舊的編號不變');
  // 選了背包的卡：放進背包
  const w = trainWorld(undefined);
  const T = w.zm.train;
  T.phase = 'route';
  T.rewards = { [w.player.id]: { name: '你', dead: false, bandage: false, opts: [{ k: 'ammo', n: 30 }, { k: 'milbag', n: 1 }], pick: null } };
  assert.equal(trainPick(w, w.player.id, 1), true);
  assert.ok(w.player.inv.some((it) => it.id === 'bag_military'));
});

test('火車模式換上撿到的背包（背包操作照樣送給房主）：格子變多', () => {
  const w = trainWorld(undefined);
  const p = w.player;
  const before = capacity(p);
  const bag = makeItem(w, 'bag_hiking', 1);
  p.inv.push(bag);
  applyAction(w, p, { op: 'equip', uid: bag.uid });
  assert.equal(p.backpack.id, 'bag_hiking');
  assert.equal(capacity(p), before + ITEMS.bag_hiking.slots, '1.9.0 開局沒有背包');
  const mil = makeItem(w, 'bag_military', 1);
  p.inv.push(mil);
  applyAction(w, p, { op: 'equip', uid: mil.uid });
  assert.equal(capacity(p), before + ITEMS.bag_military.slots);
  assert.ok(p.inv.some((it) => it.id === 'bag_hiking'), '舊的登山背包放回背包裡');
});
