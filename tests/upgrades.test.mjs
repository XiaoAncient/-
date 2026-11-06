import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile, stashSlots, STASH_SLOTS } from '../src/sim/profile.js';
import { createWorld } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { capacity } from '../src/sim/inventory.js';
import { buyUpgrade } from '../src/sim/upgrades.js';
import { UPGRADES, UPGRADE_KEYS, cleanUpgrades, perksOf } from '../src/data/upgrades.js';
import { ITEMS } from '../src/data/items.js';
import { PLAYER } from '../src/config.js';

// 給足夠的錢和素材
function rich(profile) {
  profile.money = 1e6;
  const mats = {};
  for (const k of UPGRADE_KEYS) for (const l of UPGRADES[k].levels) for (const [id, n] of Object.entries(l.mats)) mats[id] = (mats[id] ?? 0) + n;
  profile.stash = Object.entries(mats).flatMap(([id, n]) => {
    const out = [];
    for (let left = n; left > 0; left -= ITEMS[id].stack) out.push({ id, n: Math.min(ITEMS[id].stack, left) });
    return out;
  });
  return profile;
}

test('升級的素材都是真的物品，每一級都比上一級貴、效果更好', () => {
  for (const k of UPGRADE_KEYS) {
    const lv = UPGRADES[k].levels;
    for (let i = 0; i < lv.length; i++) {
      for (const id of Object.keys(lv[i].mats)) assert.ok(ITEMS[id], `${k} 的素材 ${id} 不存在`);
      if (i > 0) {
        assert.ok(lv[i].money > lv[i - 1].money);
        assert.ok(lv[i].bonus > lv[i - 1].bonus);
      }
    }
  }
});

test('升級：扣錢和素材；錢不夠、素材不夠升不了；最高級就停', () => {
  const profile = newProfile();
  const world = createSafehouse(profile, 1);
  profile.money = 0;
  assert.equal(buyUpgrade(world, profile, 'stash'), '錢不夠');
  profile.money = 1e6;
  assert.match(buyUpgrade(world, profile, 'stash'), /不夠/);
  const p2 = rich(newProfile());
  const w2 = createSafehouse(p2, 1);
  const before = p2.money;
  assert.equal(buyUpgrade(w2, p2, 'stash'), null);
  assert.equal(p2.upgrades.stash, 1);
  assert.equal(p2.money, before - UPGRADES.stash.levels[0].money);
  assert.equal(w2.stash.capacity, STASH_SLOTS + UPGRADES.stash.levels[0].bonus);
  while (buyUpgrade(w2, p2, 'stash') === null);
  assert.equal(p2.upgrades.stash, UPGRADES.stash.levels.length);
  assert.equal(buyUpgrade(w2, p2, 'stash'), '已經是最高級了');
  assert.equal(buyUpgrade(w2, p2, '__proto__'), '沒有這個升級');
});

test('升級馬上生效：口袋變多、體力變長、生命變多', () => {
  const profile = rich(newProfile());
  const world = createSafehouse(profile, 1);
  const p = world.player;
  const cap0 = capacity(p);
  for (const k of ['pockets', 'stamina', 'health']) assert.equal(buyUpgrade(world, profile, k), null);
  assert.equal(capacity(p), cap0 + UPGRADES.pockets.levels[0].bonus);
  assert.equal(p.staminaMax, PLAYER.staminaMax + UPGRADES.stamina.levels[0].bonus);
  assert.equal(p.maxHp, PLAYER.hp + UPGRADES.health.levels[0].bonus);
  assert.equal(p.hp, p.maxHp);
});

test('帶進一局：升級的能力跟著帶進去', () => {
  const up = { pockets: 3, stamina: 3, health: 2, stash: 1 };
  const world = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [] }, { upgrades: up });
  const p = world.player;
  const perks = perksOf(up);
  assert.equal(p.maxHp, PLAYER.hp + perks.health);
  assert.equal(p.staminaMax, PLAYER.staminaMax + perks.stamina);
  assert.equal(p.pocketBonus, perks.pockets);
});

test('存檔：升級等級會存；亂改的等級會被修正（超過最高級當最高級）', () => {
  const profile = newProfile();
  profile.upgrades = { pockets: 2, stamina: 99, health: -3, stash: 'x', hack: 5 };
  const s = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.deepEqual(s.upgrades, { pockets: 2, stamina: UPGRADES.stamina.levels.length, health: 0, stash: 0, secure: 0, reloader: 0, tools: 0, broker: 0, intel: 0, attach: 0, medbay: 0 }); // 0.61：靶場升級拿掉了
  // 舊存檔沒有 upgrades：全部 0 級
  const old = newProfile();
  delete old.upgrades;
  assert.deepEqual(sanitizeProfile(old).upgrades, cleanUpgrades(null));
});

test('倉庫擴建後，存檔讀得回比 60 格多的東西；口袋升級後背包裡的東西不會被丟掉', () => {
  const profile = newProfile();
  profile.upgrades = { pockets: 3, stamina: 0, health: 0, stash: 3 };
  profile.stash = Array.from({ length: 110 }, () => ({ id: 'loot_can', n: 1 }));
  profile.loadout.backpack = { id: 'bag_small', n: 1 };
  profile.loadout.inv = Array.from({ length: 20 }, () => ({ id: 'loot_can', n: 1 }));
  const s = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(stashSlots(s), STASH_SLOTS + UPGRADES.stash.levels[2].bonus);
  assert.equal(s.stash.length, 110);
  assert.equal(s.loadout.inv.length, 20); // 口袋 8 + 縫紉桌 6 + 小背包 6（+ 布質背心的口袋 1）
  const w = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [] }, { loadout: s.loadout, upgrades: s.upgrades });
  assert.equal(w.player.inv.length, 20);
  // 沒升級的人：多的會被丟掉
  const w0 = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [] }, { loadout: s.loadout });
  assert.equal(w0.player.inv.length, 15); // 口袋 8 + 小背包 6 + 布質背心的口袋 1
});

test('藥櫃：6 級，升滿總共 200 點生命；前兩級和以前一樣（舊存檔不變）；越後面越貴、加越多', () => {
  const lv = UPGRADES.health.levels;
  assert.equal(lv.length, 6);
  assert.equal(PLAYER.hp + lv.at(-1).bonus, 200);
  assert.equal(lv[0].bonus, 10);
  assert.equal(lv[1].bonus, 20);
  for (let i = 1; i < lv.length; i++) {
    assert.ok(lv[i].bonus > lv[i - 1].bonus);
    assert.ok(lv[i].money > lv[i - 1].money);
  }
  // 中期就升得完：全部加起來不超過倉庫擴建升滿的錢太多
  const total = lv.reduce((s, l) => s + l.money, 0);
  assert.ok(total <= 120000, `合計 ${total}`);
  // 出發時真的是 200
  const world = createWorld(1, null, { upgrades: { health: 6 } });
  assert.equal(world.player.maxHp, 200);
  assert.equal(world.player.hp, 200);
});
