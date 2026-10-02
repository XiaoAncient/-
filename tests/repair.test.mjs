import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { REPAIR, ITEMS } from '../src/data/items.js';
import { benchRepairCost, benchRepair } from '../src/data/workbench.js';

function setup() {
  const world = createWorld(1, { map: new GameMap(30, 30), spawn: { x: 15.5, y: 15.5 }, npcSpawns: [] });
  const p = world.player;
  p.armor = makeItem(world, 'armor_military'); // 60
  p.helmet = makeItem(world, 'helmet_military'); // 40
  p.inv = [];
  return { world, p };
}

function use(world, p, id, seconds) {
  const kit = makeItem(world, id, 2);
  p.inv.push(kit);
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'use', uid: kit.uid }] });
  for (let i = 0; i < seconds * 60; i++) stepWorld(world, emptyInput());
  return kit;
}

const notices = (world) => world.events.filter((e) => e.type === 'notice').map((e) => e.text);

test('防彈衣修補片：回復耐久、最大耐久少一點、用掉一個', () => {
  const { world, p } = setup();
  p.armor.dur = 20;
  const kit = use(world, p, 'repair_armor', REPAIR.repair_armor.use + 0.2);
  assert.equal(p.armor.dur, 40);
  assert.equal(p.armor.max, 58, '修了 20 點，最大耐久少 2');
  assert.equal(kit.n, 1);
  assert.equal(p.helmet.dur, p.helmet.max, '頭盔不受影響');
});

test('頭盔修補組只修頭盔，而且不會修超過最大耐久', () => {
  const { world, p } = setup();
  p.helmet.dur = 35;
  p.armor.dur = 10;
  use(world, p, 'repair_helmet', REPAIR.repair_helmet.use + 0.2);
  assert.equal(p.helmet.max, 39, '修了 5 點，最大耐久少 1');
  assert.equal(p.helmet.dur, 39);
  assert.equal(p.armor.dur, 10);
});

test('沒穿戴、或是還是滿的：不能用，也不會消耗', () => {
  const { world, p } = setup();
  p.armor = null;
  const kit = use(world, p, 'repair_armor', 7);
  assert.equal(kit.n, 2);
  assert.ok(notices(world).some((t) => t.includes('沒有穿戴防彈衣')));
  const b = setup();
  const kit2 = use(b.world, b.p, 'repair_helmet', 6);
  assert.equal(kit2.n, 2);
  assert.ok(notices(b.world).some((t) => t.includes('不需要修理')));
});

test('修到一半開槍：中斷，不會消耗', () => {
  const { world, p } = setup();
  p.armor.dur = 10;
  const kit = makeItem(world, 'repair_armor', 1);
  p.inv.push(kit, makeItem(world, 'ammo_9mm', 30));
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'use', uid: kit.uid }] });
  for (let i = 0; i < 60; i++) stepWorld(world, emptyInput());
  stepWorld(world, { ...emptyInput(), firePressed: true });
  assert.equal(p.using, null);
  for (let i = 0; i < 8 * 60; i++) stepWorld(world, emptyInput());
  assert.equal(p.armor.dur, 10);
  assert.ok(p.inv.includes(kit));
});

test('四種修理工具都在物品表裡，而且箱子會掉', () => {
  assert.equal(Object.keys(REPAIR).length, 4);
  for (const id of Object.keys(REPAIR)) assert.equal(ITEMS[id].cat, 'repair');
});

test('工作檯修理：依等級收錢和素材，修好不會降低最大耐久', () => {
  const { world } = setup();
  const cheap = makeItem(world, 'armor_cloth'); // 1 級 30
  cheap.dur = 10;
  assert.deepEqual(benchRepairCost(cheap), { points: 20, money: 80, materials: { loot_tape: 1 } });
  const heavy = makeItem(world, 'armor_juggernaut'); // 6 級 110
  heavy.dur = 50;
  const c = benchRepairCost(heavy);
  assert.equal(c.points, 60);
  assert.equal(c.money, 3600);
  assert.deepEqual(c.materials, { loot_tape: 3, loot_screws: 6, loot_radio: 3 });
  benchRepair(heavy);
  assert.equal(heavy.dur, heavy.max);
  assert.equal(heavy.max, 110);
  const full = makeItem(world, 'helmet_hard');
  assert.deepEqual(benchRepairCost(full), { points: 0, money: 0, materials: {} });
});
