import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafehouse, syncProfile } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { rollStock, refreshTrader, buy, sell, sellPrice, STOCK_TABLE, buyPack } from '../src/sim/trader.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { usedSlots } from '../src/sim/stash.js';
import { ITEMS, AMMO } from '../src/data/items.js';

function setup() {
  const profile = newProfile();
  const world = createSafehouse(profile);
  refreshTrader(profile);
  return { profile, world, p: world.player, stash: world.stash };
}

test('貨架：同一個 seed 一樣；三階子彈很貴（至少 3 倍）而且量少', () => {
  assert.deepEqual(rollStock(42), rollStock(42));
  for (const s of STOCK_TABLE) {
    const a = AMMO[s.id];
    if (a && a.tier === 3) {
      assert.ok(s.markup >= 3, `${s.id} 不夠貴`);
      assert.ok(s.n[1] <= 15, `${s.id} 太多`);
      assert.ok(s.chance < 1, `${s.id} 不應該一定有貨`);
    }
  }
});

test('打完一局回來才換貨', () => {
  const { profile } = setup();
  const first = profile.trader;
  refreshTrader(profile);
  assert.equal(profile.trader, first, '沒打新的一局不換');
  profile.stats.raids++;
  refreshTrader(profile);
  assert.notEqual(profile.trader, first);
});

test('買東西：扣錢、東西進背包；錢不夠買不到；子彈一次一包', () => {
  const { profile, world, p, stash } = setup();
  const i = profile.trader.stock.findIndex((s) => s.id === 'ammo_9mm');
  const before = profile.money;
  const count = () => p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0);
  const had = count();
  assert.equal(buy(world, p, stash, profile, i), null);
  assert.equal(count(), had + buyPack('ammo_9mm'));
  assert.equal(profile.money, before - profile.trader.stock[i].price * buyPack('ammo_9mm'));
  profile.money = 0;
  assert.equal(buy(world, p, stash, profile, i), '錢不夠');
});

test('背包滿了：買的東西放進倉庫；兩邊都滿就買不了（也不扣錢）', () => {
  const { profile, world, p, stash } = setup();
  profile.money = 1e6;
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  const i = profile.trader.stock.findIndex((s) => s.id === 'pistol_old');
  const n = stash.items.length;
  assert.equal(buy(world, p, stash, profile, i), null);
  assert.equal(stash.items.length, n + 1);
  while (usedSlots(stash.items) < stash.capacity) stash.items.push(makeItem(world, 'helmet_hard', 1)); // 金條、子彈不佔倉庫的格子，要放佔格的
  const money = profile.money;
  assert.equal(buy(world, p, stash, profile, i), '背包和倉庫都滿了');
  assert.equal(profile.money, money);
});

test('賣東西：貴重品照原價、其他打折、破掉的護甲比較不值錢', () => {
  const { profile, world, p, stash } = setup();
  const gold = makeItem(world, 'loot_goldbar', 2);
  gold.n = 2;
  p.inv.push(gold);
  const money = profile.money;
  assert.equal(sell(p, stash, profile, gold.uid), ITEMS.loot_goldbar.value * 2);
  assert.equal(profile.money, money + ITEMS.loot_goldbar.value * 2);
  assert.ok(!p.inv.includes(gold));
  const good = makeItem(world, 'armor_military');
  const bad = makeItem(world, 'armor_military');
  bad.dur = 6;
  assert.ok(sellPrice(bad) < sellPrice(good) * 0.2);
  assert.ok(sellPrice(makeItem(world, 'pistol_old')) < ITEMS.pistol_old.value);
});

test('安全屋的東西存回存檔：倉庫、身上的裝備', () => {
  const { profile, world, p, stash } = setup();
  stash.items.push(makeItem(world, 'loot_jade'));
  p.weapons[0] = null;
  syncProfile(world, profile);
  const back = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.ok(back.stash.some((s) => s.id === 'loot_jade'));
  assert.equal(back.loadout.weapons[0], null);
});
