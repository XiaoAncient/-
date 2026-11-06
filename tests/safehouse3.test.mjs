import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile, stashSlots, RANGE_REFUND } from '../src/sim/profile.js';
import { medbayRepair } from '../src/sim/upgrades.js';
import { findInteractable } from '../src/sim/containers.js';
import { UPGRADES, MEDBAY_REPAIR } from '../src/data/upgrades.js';
import { GEAR } from '../src/data/items.js';

// 安全屋的升級（第二批）：醫療站、靶場升級（0.61 拿掉了，改成直接有每一級的假人）、倉庫擴建多兩級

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

test('靶場（0.61）：直接有 7 個假人（沒有護甲、1～6 級，排在北邊的牆下）；靶場升級拿掉了，蓋過的存檔退 3000 元（只退一次）', () => {
  const profile = newProfile();
  const world = createSafehouse(profile);
  assert.deepEqual(world.targets.map((t) => (t.armor ? t.armor.cls : 0)), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(world.targets[3].name, '靶（3 級防彈衣）');
  for (const t of world.targets) {
    if (t.armor) assert.equal(t.armor.max, GEAR[t.armor.id].dur, '真的防彈衣');
    assert.ok(t.x > world.range.x0 && t.x < world.range.x1 && t.y > world.range.y0 && t.y < world.range.y1, '在靶場裡');
    assert.ok(!world.map.isSolid(Math.floor(t.x), Math.floor(t.y) + 2), '南邊站得到人');
  }
  // 間隔夠，往北打不會打到旁邊的
  const xs = world.targets.map((t) => t.x).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 2.5);
  // 走到假人旁邊按 E 不會跳換護甲（升級拿掉了）
  const p = world.player;
  p.x = world.targets[0].x;
  p.y = world.targets[0].y + 1;
  assert.notEqual(findInteractable(world, p)?.kind, 'rangeTarget');
  assert.equal(UPGRADES.range, undefined);
  // 蓋過靶場升級的舊存檔：退 3000 元，存回去之後不會再退；舊的靶子設定不理
  const old = { ...JSON.parse(JSON.stringify(profile)), money: 100, upgrades: { ...profile.upgrades, range: 1 }, rangeArmor: ['armor_heavy', null, null] };
  const once = sanitizeProfile(old);
  assert.equal(once.money, 100 + RANGE_REFUND);
  assert.equal(once.upgrades.range, undefined);
  assert.equal(once.rangeArmor, undefined);
  assert.equal(sanitizeProfile(JSON.parse(JSON.stringify(once))).money, 100 + RANGE_REFUND, '只退一次');
  assert.equal(sanitizeProfile({ ...old, upgrades: { range: 'x' } }).money, 100, '亂改的不退');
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
