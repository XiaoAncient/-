import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafehouse } from '../src/sim/safehouse.js';
import { cycleTargetArmor } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile, stashSlots, RANGE_ARMORS } from '../src/sim/profile.js';
import { medbayRepair } from '../src/sim/upgrades.js';
import { findInteractable } from '../src/sim/containers.js';
import { stepWorld, emptyInput } from '../src/sim/world.js';
import { UPGRADES, MEDBAY_REPAIR } from '../src/data/upgrades.js';
import { GEAR } from '../src/data/items.js';

// 安全屋的升級（第二批）：醫療站、靶場升級、倉庫擴建多兩級

test('醫療站：撤離回來時，身上和背包裡的護甲修一部分（不降最大耐久、不超過最大耐久）；倉庫裡的不修', () => {
  const profile = newProfile();
  const L = profile.loadout;
  L.armor = { id: 'armor_military', n: 1, dur: 10, max: 60 };
  L.helmet = { id: 'helmet_military', n: 1, dur: 38, max: 40 };
  L.inv.push({ id: 'armor_police', n: 1, dur: 5, max: 45 });
  profile.stash.push({ id: 'armor_heavy', n: 1, dur: 1, max: 80 });
  assert.equal(medbayRepair(profile), 0, '還沒蓋：不修');
  assert.equal(L.armor.dur, 10);
  profile.upgrades.medbay = 2; // 30%
  const fixed = medbayRepair(profile);
  assert.equal(L.armor.dur, 10 + 18, '60 × 30% = 18');
  assert.equal(L.armor.max, 60, '最大耐久不變');
  assert.equal(L.helmet.dur, 40, '修到滿就停');
  assert.equal(L.inv.at(-1).dur, 5 + Math.ceil(45 * 0.3), '背包裡的也修');
  assert.equal(profile.stash.at(-1).dur, 1, '倉庫裡的不修');
  assert.equal(fixed, 18 + 2 + 14);
  assert.equal(MEDBAY_REPAIR.length, UPGRADES.medbay.levels.length + 1);
});

test('靶場升級：走到靶子旁邊按 E 換防彈衣（沒有、1～6 級輪流）；存檔記得', () => {
  const profile = newProfile();
  const world = createSafehouse(profile);
  const t = world.targets[0];
  assert.equal(t.armor, null);
  assert.match(cycleTargetArmor(world, profile, t.id).err, /靶場升級/);
  profile.upgrades.range = 1;
  const seen = [];
  for (let i = 0; i < RANGE_ARMORS.length; i++) {
    assert.equal(cycleTargetArmor(world, profile, t.id).err, undefined);
    seen.push(t.armor ? t.armor.cls : 0);
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 0], '輪一圈回到沒有護甲');
  cycleTargetArmor(world, profile, t.id); // 1 級
  assert.equal(profile.rangeArmor[0], 'armor_cloth');
  // 存檔記得，下次進來還是一樣
  const back = createSafehouse(sanitizeProfile(JSON.parse(JSON.stringify(profile))));
  assert.equal(back.targets[0].armor.id, 'armor_cloth');
  assert.equal(back.targets[0].name, '靶（1 級防彈衣）');
  // 亂改的存檔：認不得的拿掉
  const bad = sanitizeProfile({ ...JSON.parse(JSON.stringify(profile)), rangeArmor: ['helmet_hard', '__proto__', 'armor_heavy'] });
  assert.deepEqual(bad.rangeArmor, [null, null, 'armor_heavy']);
  assert.equal(sanitizeProfile({ ...JSON.parse(JSON.stringify(profile)), rangeArmor: 'x' }).rangeArmor, null);
  // 靶子要是真的防彈衣（等級、耐久照資料）
  assert.equal(back.targets[2].armor.max, GEAR[back.targets[2].armor.id].dur);
});

test('靶場升級：靶子旁邊的提示是「換護甲」，按 E 送出 range 事件', () => {
  const profile = newProfile();
  profile.upgrades.range = 1;
  const world = createSafehouse(profile);
  const p = world.player;
  const t = world.targets[1];
  p.x = p.px = t.x - 1;
  p.y = p.py = t.y;
  p.angle = 0;
  const near = findInteractable(world, p);
  assert.equal(near.kind, 'rangeTarget');
  assert.equal(near.id, t.id);
  world.events.splice(0);
  stepWorld(world, { ...emptyInput(), interactPressed: true });
  assert.ok(world.events.some((ev) => ev.type === 'ui' && ev.ui === 'range' && ev.target === t.id));
});

test('倉庫擴建：多兩級（最多 180 格），存檔放得下', () => {
  const lv = UPGRADES.stash.levels.length;
  assert.equal(lv, 5);
  const profile = newProfile();
  profile.upgrades.stash = lv;
  assert.equal(stashSlots(profile), 180);
  profile.stash = Array.from({ length: 180 }, () => ({ id: 'loot_goldbar', n: 1 }));
  assert.equal(sanitizeProfile(JSON.parse(JSON.stringify(profile))).stash.length, 180);
  const world = createSafehouse(profile);
  assert.equal(world.stash.capacity, 180);
});
