import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, addPlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TRAIN_KIT, TRAIN_LOOT, STATION_LOOT, TRADE, REWARD, REWARD_INFO } from '../src/data/train.js';
import { RECIPES, SEW } from '../src/data/trainmelee.js';
import { ITEMS } from '../src/data/items.js';
import { newRun, stationSeed, personOf, REWARD_KINDS, trainPick } from '../src/sim/trainrun.js';
import { trainCraftItem } from '../src/sim/traincraft.js';
import { applyAction } from '../src/sim/player.js';
import { applyDamage } from '../src/sim/combat.js';
import { makeItem, capacity, BASE_SLOTS } from '../src/sim/inventory.js';
import { RANGE_ARMORS } from '../src/sim/profile.js';
import { TOP } from '../src/data/train.js';

// 1.9.0 背包（2026-11-23 使用者）：開局沒有背包（口袋 8 格），縫口袋（布 2、零件 10，+2 格，最多兩次），
//   背心那一格穿工作背心 +3、戰術背心 +5（不擋子彈），撿到背包才大

const SEW_R = RECIPES.findIndex((r) => r.sew);
function station(tal) {
  const run = newRun(7);
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run, tal });
  const p = w.players[0];
  p.x = 17; // 工作台旁邊
  p.y = TOP + 3.5;
  return { w, p, T: w.zm.train };
}
const cloth = (w, p, n) => p.inv.push(makeItem(w, 'loot_cloth', n));

test('開局沒有背包：口袋 8 格，子彈、繃帶用掉 2 格，還剩 6 格（1.12.0 沒有夾板）', () => {
  assert.equal(TRAIN_KIT.backpack, null);
  const { w } = station();
  for (const p of w.players) {
    assert.equal(p.backpack, null);
    assert.equal(capacity(p), BASE_SLOTS);
    assert.equal(BASE_SLOTS, 8);
    assert.equal(p.inv.length, 2, '子彈一疊、繃帶一疊');
    assert.equal(capacity(p) - p.inv.length, 6);
  }
});

test('縫口袋：工作台，布 2、零件 10，背包 +2 格，每個人最多兩次；不夠、縫滿了都不行', () => {
  assert.ok(SEW_R >= 0);
  assert.equal(SEW_R, RECIPES.length - 1, '加在最後面（之前的配方編號不變）');
  assert.deepEqual(RECIPES[SEW_R].need, { cloth: 2, parts: 10 });
  assert.deepEqual(SEW, { slots: 2, max: 2 });
  const { w, p, T } = station();
  T.run.parts = 100;
  assert.equal(trainCraftItem(w, p.id, SEW_R), false, '沒有布');
  cloth(w, p, 6);
  const cap0 = capacity(p);
  assert.equal(trainCraftItem(w, p.id, SEW_R), true);
  assert.equal(capacity(p), cap0 + 2);
  assert.equal(p.sewn, 1);
  assert.equal(T.run.parts, 90);
  assert.equal(p.inv.filter((it) => it.id === 'loot_cloth').reduce((s, it) => s + it.n, 0), 4);
  assert.ok(w.events.some((e) => e.type === 'tcraft' && e.r === SEW_R));
  assert.equal(trainCraftItem(w, p.id, SEW_R), true);
  assert.equal(capacity(p), cap0 + 4);
  assert.equal(trainCraftItem(w, p.id, SEW_R), false, '最多兩次');
  assert.equal(p.sewn, 2);
  assert.equal(T.run.parts, 80, '縫滿了不扣錢');
  assert.ok(p.inv.every((it) => ITEMS[it.id]), '沒有做出奇怪的東西');
  // 零件不夠
  const s2 = station();
  cloth(s2.w, s2.p, 2);
  s2.T.run.parts = 9;
  assert.equal(trainCraftItem(s2.w, s2.p.id, SEW_R), false);
  assert.equal(s2.p.sewn ?? 0, 0);
});

test('縫過的口袋跟著人換站（天賦的格子照算）；奇怪的次數夾在 0～2', () => {
  const { w, p, T } = station({ bag: 2 });
  T.run.parts = 100;
  cloth(w, p, 4);
  trainCraftItem(w, p.id, SEW_R);
  assert.equal(p.pocketBonus, 2 + 2);
  const rec = personOf(p);
  assert.equal(rec.sewn, 1);
  const next = createWorld(stationSeed(newRun(8)), null, { map: TRAIN_MAP, players: 0, run: newRun(8) });
  const q = addPlayer(next, { name: 'A', tal: { bag: 2 }, trainRec: { ...rec, wake: false } });
  assert.equal(q.sewn, 1);
  assert.equal(q.pocketBonus, 4, '天賦 +2、縫一次 +2');
  assert.equal(capacity(q), BASE_SLOTS + 4);
  const bad = addPlayer(next, { name: 'B', trainRec: { ...rec, sewn: 99, wake: false } });
  assert.equal(bad.sewn, 2);
  assert.equal(bad.pocketBonus, 4);
  const odd = addPlayer(next, { name: 'C', trainRec: { ...rec, sewn: '2', wake: false } });
  assert.equal(odd.sewn, 0);
});

test('背心：穿在背心那一格（工作 +3、戰術 +5），不擋子彈、沒有耐久；帶不出火車模式；靶場的護甲不算', () => {
  for (const [id, n] of [['vest_work', 3], ['vest_tactical', 5]]) {
    const d = ITEMS[id];
    assert.equal(d.cat, 'armor');
    assert.equal(d.cls, 0);
    assert.equal(d.pouch, n);
    assert.ok(d.noPool && d.zombieOnly, '搜打撤拿不到、帶不出去');
    assert.ok(!RANGE_ARMORS.includes(id));
  }
  const { w, p } = station();
  const vest = makeItem(w, 'vest_tactical', 1);
  p.inv.push(vest);
  const cap0 = capacity(p);
  applyAction(w, p, { op: 'equip', uid: vest.uid });
  assert.equal(p.armor?.id, 'vest_tactical');
  assert.equal(capacity(p), cap0 + 5, '+5 格（放下去的那一格也空出來）');
  const work = makeItem(w, 'vest_work', 1);
  p.inv.push(work);
  applyAction(w, p, { op: 'equip', uid: work.uid });
  assert.equal(p.armor?.id, 'vest_work');
  assert.ok(p.inv.some((it) => it.id === 'vest_tactical'), '換下來的放回背包');
  // 不擋子彈：穿背心、沒穿，扣的血一樣
  const [a, b] = w.players;
  a.hp = b.hp = 100;
  b.armor = null;
  const z = { id: 999, kind: 'zombie', x: 1, y: 1 };
  applyDamage(w, a, 30, 1, false, 1, z, {});
  applyDamage(w, b, 30, 1, false, 1, z, {});
  assert.ok(b.hp < 100, '真的有打到');
  assert.equal(a.hp, b.hp);
  assert.equal(a.armor?.id, 'vest_work', '背心沒有壞掉');
});

test('背心從哪裡來：車站、搜刮站的櫃子（工作背心）、倉庫區的武器箱（戰術背心）、商人（工作背心）、精英站的獎勵（戰術背心）', () => {
  const flat = (t) => JSON.stringify(t);
  assert.match(flat(STATION_LOOT), /vest_work/);
  assert.match(flat(TRAIN_LOOT), /vest_work/);
  assert.match(flat(TRAIN_LOOT), /vest_tactical/);
  const g = TRADE.goods.find((x) => x.item === 'vest_work');
  assert.ok(g && g.price === 15);
  assert.ok(REWARD.elitePool.some(([k]) => k === 'tvest'));
  assert.ok(!REWARD.thirdPool.some(([k]) => k === 'tvest'), '一般的站沒有');
  assert.equal(REWARD_KINDS[REWARD_KINDS.length - 1], 'tvest', '加在最後面（之前的編號不變）');
  assert.ok(REWARD_INFO.tvest.name);
  // 選了就拿到戰術背心
  const { w, p, T } = station();
  T.rewards = { [p.id]: { opts: [{ k: 'ammo', n: 10 }, { k: 'tvest', n: 1 }], pick: null } };
  T.phase = 'route';
  trainPick(w, p.id, 1);
  const all = [p.armor, ...p.inv, ...w.containers.flatMap((c) => c.items)].filter(Boolean);
  assert.ok(all.some((it) => it.id === 'vest_tactical'));
});
