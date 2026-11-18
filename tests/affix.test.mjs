import test from 'node:test';
import assert from 'node:assert/strict';
import { AFFIXES, AFFIX_SLOTS, REROLL_COST, cleanAffixes, affixesFor, rollAffixes } from '../src/data/affixes.js';
import { ITEMS, WEAPONS, MELEE, GEAR } from '../src/data/items.js';
import { weaponStats, meleeStats, armorSpeedMul } from '../src/sim/stats.js';
import { cleanItem, sanitizeLoadout, buildLoadout, dumpLoadout } from '../src/sim/loadout.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { rerollAffixes, refineAffixes } from '../src/sim/bench.js';
import { sellPrice } from '../src/sim/trader.js';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { applyDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { Rng } from '../src/sim/rng.js';

test('詞條資料：每條三階、數值越來越好；每一類都有詞條可以抽', () => {
  for (const [k, a] of Object.entries(AFFIXES)) {
    if (a.train) {
      assert.equal(a.values.length, 1, k); // 0.89 火車模式的近戰詞條只有一階
      continue;
    }
    assert.equal(a.values.length, 3, k);
    assert.ok(a.values[0] < a.values[1] && a.values[1] < a.values[2], k);
  }
  for (const cat of ['weapon', 'melee', 'armor', 'helmet']) assert.ok(affixesFor(cat).length >= 2, cat);
});

test('亂改的詞條會被擋掉：不存在的、放錯類別的、階級不對的、重複的、太多條的', () => {
  assert.equal(cleanAffixes('x', 'weapon', 'rare'), undefined);
  assert.equal(cleanAffixes([{ k: '__proto__', t: 1 }], 'weapon', 'rare'), undefined);
  assert.equal(cleanAffixes([{ k: 'sturdy', t: 1 }], 'weapon', 'rare'), undefined, '護甲的詞條不能放在槍上');
  assert.equal(cleanAffixes([{ k: 'steady', t: 4 }, { k: 'steady', t: 0 }, { k: 'steady', t: 1.5 }], 'weapon', 'rare'), undefined);
  assert.equal(cleanAffixes([{ k: 'steady', t: 1 }], 'med', 'rare'), undefined, '醫療品沒有詞條');
  assert.deepEqual(cleanAffixes([{ k: 'steady', t: 2 }, { k: 'steady', t: 3 }, { k: 'quick', t: 1 }, { k: 'heavy', t: 1 }], 'weapon', 'rare'), [{ k: 'steady', t: 2 }, { k: 'quick', t: 1 }]);
  assert.equal(cleanAffixes([{ k: 'steady', t: 2 }, { k: 'quick', t: 1 }], 'weapon', 'common').length, AFFIX_SLOTS.common);
});

test('詞條真的會改變數值：擴充彈匣、快手、重擊、迅捷、輕量', () => {
  const gun = { id: 'rifle_ar', aff: [{ k: 'extended', t: 3 }, { k: 'quick', t: 2 }] };
  const w = weaponStats(gun);
  assert.equal(w.mag, WEAPONS.rifle_ar.mag + Math.round(WEAPONS.rifle_ar.mag * 0.5));
  assert.ok(w.reload < WEAPONS.rifle_ar.reload);
  assert.equal(weaponStats({ id: 'rifle_ar' }), WEAPONS.rifle_ar, '沒有詞條就是原本的數值');
  assert.equal(weaponStats({ id: 'sniper_single', aff: [{ k: 'extended', t: 1 }] }).mag, 2, '單發槍至少多 1 發');
  const knife = meleeStats({ id: 'melee_knife', aff: [{ k: 'sharp', t: 3 }, { k: 'swift', t: 3 }] });
  assert.ok(knife.damage > MELEE.melee_knife.damage && knife.windup < MELEE.melee_knife.windup);
  const heavy = { id: 'armor_heavy', aff: [{ k: 'light', t: 3 }] };
  assert.equal(armorSpeedMul(heavy), 1, '輕量 III：完全不減速');
  assert.equal(armorSpeedMul({ id: 'armor_heavy' }), GEAR.armor_heavy.speedMul);
});

test('存檔、背包資料：詞條會保留；擴充彈匣的子彈數讀得回來', () => {
  const data = { weapons: [{ id: 'rifle_ar', n: 1, mag: 45, ammoId: 'ammo_762', aff: [{ k: 'extended', t: 3 }] }, null], melee: { id: 'melee_knife', n: 1, aff: [{ k: 'sharp', t: 1 }] }, armor: null, helmet: null, backpack: null, inv: [] };
  const clean = sanitizeLoadout(data);
  assert.equal(clean.weapons[0].mag, 45);
  assert.deepEqual(clean.weapons[0].aff, [{ k: 'extended', t: 3 }]);
  const world = createWorld(1, { map: new GameMap(10, 10), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [] }, { loadout: clean });
  const back = dumpLoadout(world.player);
  assert.deepEqual(back.weapons[0].aff, [{ k: 'extended', t: 3 }]);
  assert.deepEqual(back.melee.aff, [{ k: 'sharp', t: 1 }]);
  // 沒有擴充彈匣：彈匣裡最多 30 發
  assert.equal(cleanItem({ id: 'rifle_ar', mag: 45 }).mag, 30);
  void buildLoadout;
});

test('重擊詞條：子彈比較痛', () => {
  const hit = (aff) => {
    const world = createWorld(1, { map: new GameMap(40, 20), spawn: { x: 5.5, y: 10.5 }, npcSpawns: [] });
    const p = world.player;
    p.weapons = [makeItem(world, 'rifle_carbine'), null];
    if (aff) p.weapons[0].aff = aff;
    p.weapons[0].mag = 10;
    p.weapons[0].ammoId = 'ammo_762';
    p.slot = 0;
    const d = { id: 999, kind: 'dummy', x: 12.5, y: 10.5, px: 12.5, py: 10.5, radius: 0.5, hp: 1000, maxHp: 1000, dead: false, weapons: [], recentDmg: 0, recentT: -1 };
    world.entities.push(d);
    world.byId.set(d.id, d);
    stepWorld(world, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: 12.5, aimY: 10.5, aiming: true });
    for (let i = 0; i < 60; i++) stepWorld(world, { ...emptyInput(), aimX: 12.5, aimY: 10.5 });
    const ev = world.events.find((e) => e.type === 'hit' && e.id === 999 && !e.headshot);
    return ev ? ev.damage : null;
  };
  const base = hit(null);
  const heavy = hit([{ k: 'heavy', t: 3 }]);
  assert.ok(base !== null && heavy !== null, '要打中');
  assert.ok(Math.abs(heavy / base - 1.12) < 0.01, `${base} → ${heavy}`);
});

test('耐磨詞條：護甲磨得比較慢', () => {
  const wear = (aff) => {
    const world = createWorld(1, { map: new GameMap(10, 10), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [] });
    const p = world.player;
    p.armor = makeItem(world, 'armor_military');
    if (aff) p.armor.aff = aff;
    const before = p.armor.dur;
    applyDamage(world, p, 30, 3, false, 1, { id: -1, kind: 'npc', name: 'x', x: 0, y: 0 }, WEAPONS.rifle_ar);
    return before - p.armor.dur;
  };
  assert.ok(Math.abs(wear([{ k: 'sturdy', t: 3 }]) / wear(null) - 0.55) < 0.01);
});

test('工作檯改造：花錢和電子零件重抽；精煉用霧之心升到 3 階', () => {
  const profile = newProfile();
  profile.money = 1e5;
  profile.stash = [{ id: 'loot_radio', n: 3 }, { id: 'loot_radio', n: 3 }, { id: 'loot_mistheart', n: 1 }];
  profile.loadout.weapons = [{ id: 'rifle_ar', n: 1, mag: 30, ammoId: 'ammo_762' }, null];
  const world = createSafehouse(sanitizeProfile(profile), 1);
  const gun = world.player.weapons[0];
  const m0 = profile.money;
  assert.equal(rerollAffixes(world, profile, gun.uid), null);
  assert.equal(gun.aff.length, AFFIX_SLOTS[ITEMS.rifle_ar.rarity]);
  assert.equal(profile.money, m0 - REROLL_COST.rare.money);
  assert.equal(refineAffixes(world, profile, gun.uid), null);
  assert.ok(gun.aff.every((a) => a.t === 3));
  assert.equal(refineAffixes(world, profile, gun.uid), '已經是最高階了');
  // 電子零件用完了（稀有要 2 個，一開始 6 個，改造一次用掉 2 個）
  assert.equal(rerollAffixes(world, profile, gun.uid), null);
  assert.equal(rerollAffixes(world, profile, gun.uid), null);
  assert.equal(rerollAffixes(world, profile, gun.uid), '電子零件不夠');
  assert.equal(rerollAffixes(world, profile, 123456), '找不到這件東西');
});

test('有詞條的東西賣比較多錢；箱子裡偶爾搜到自帶詞條的武器、護甲', () => {
  assert.ok(sellPrice({ id: 'rifle_ar', n: 1, aff: [{ k: 'steady', t: 3 }] }) > sellPrice({ id: 'rifle_ar', n: 1 }));
  let found = 0;
  for (const seed of [1, 2, 3]) {
    const world = createWorld(seed);
    for (const c of world.containers) for (const it of c.items) if (it.aff) {
      found++;
      assert.ok(cleanAffixes(it.aff, ITEMS[it.id].cat, ITEMS[it.id].rarity), '自帶的詞條要合法');
      assert.ok(it.aff.every((a) => a.t <= 2), '只會是 1～2 階');
    }
  }
  assert.ok(found > 0);
});

test('抽詞條：同一個種子結果一樣、不重複、數量看稀有度', () => {
  const a = rollAffixes(new Rng(5), 'weapon', 'epic');
  const b = rollAffixes(new Rng(5), 'weapon', 'epic');
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map((x) => x.k)).size, a.length);
  assert.equal(rollAffixes(new Rng(5), 'helmet', 'common').length, 1);
});
