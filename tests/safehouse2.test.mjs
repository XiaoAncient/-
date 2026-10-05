import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem, sortItems } from '../src/sim/inventory.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile } from '../src/sim/profile.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { GEAR } from '../src/data/items.js';

// 整理按鈕、安全屋的地圖桌和牆上的筆記、林場敵人的護甲上限

const act = (world, ...actions) => stepWorld(world, { ...emptyInput(), actions });

test('整理：同一種疊在一起（疊滿為止），照類別、稀有度排好', () => {
  const world = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [] });
  const p = world.player;
  const a1 = makeItem(world, 'ammo_9mm', 30);
  a1.n = 30;
  const a2 = makeItem(world, 'ammo_9mm', 45);
  a2.n = 45;
  p.inv = [makeItem(world, 'loot_tape', 1), a1, makeItem(world, 'med_bandage', 2), makeItem(world, 'rifle_ar'), a2, makeItem(world, 'med_bandage', 2)];
  act(world, { op: 'sort', what: 'inv' });
  assert.deepEqual(p.inv.map((s) => `${s.id}:${s.n}`), ['rifle_ar:1', 'ammo_9mm:60', 'ammo_9mm:15', 'med_bandage:4', 'loot_tape:1']);
  // 稀有度高的在前
  const sorted = sortItems([makeItem(world, 'loot_goldbar', 1), makeItem(world, 'loot_tape', 1), makeItem(world, 'loot_diamond', 1)]);
  assert.equal(sorted[sorted.length - 1].id, 'loot_tape');
});

test('整理：倉庫要打開才能整理；別的箱子不行', () => {
  const world = createSafehouse(newProfile());
  const p = world.player;
  world.stash.items.push(makeItem(world, 'med_bandage', 1), makeItem(world, 'rifle_ar'));
  world.stash.revealed = world.stash.items.length;
  p.looting = null;
  const before = world.stash.items.map((s) => s.id).join();
  act(world, { op: 'sort', what: 'stash', c: world.stash.id });
  assert.equal(world.stash.items.map((s) => s.id).join(), before, '沒打開不整理');
  p.x = p.px = world.stash.x;
  p.y = p.py = world.stash.y + 1;
  p.looting = world.stash.id;
  act(world, { op: 'sort', what: 'stash', c: world.stash.id });
  assert.equal(world.stash.items[0].id, 'rifle_ar', '槍排在前面');
  assert.equal(world.stash.items.filter((s) => s.id === 'med_bandage').length, 1, '繃帶疊在一起');
});

test('安全屋：有地圖桌和牆上的筆記，走過去按 E 打開', () => {
  const world = createSafehouse(newProfile());
  const map = world.map;
  for (const [block, what] of [[B.MAPTABLE, 'maps'], [B.BOARD, 'guide']]) {
    const i = map.block.findIndex((b) => b === block);
    assert.ok(i >= 0, `有 ${what}`);
    const x = i % map.w;
    const y = Math.floor(i / map.w);
    const p = world.player;
    // 站在旁邊走得到的地方、面向它
    const spots = [[x + 0.5, y - 0.5], [x + 0.5, y + 1.5], [x - 0.5, y + 0.5], [x + 1.5, y + 0.5]].filter(([sx, sy]) => !map.isSolid(Math.floor(sx), Math.floor(sy)));
    let found = null;
    for (const [sx, sy] of spots) {
      p.x = p.px = sx;
      p.y = p.py = sy;
      p.angle = Math.atan2(y + 0.5 - sy, x + 0.5 - sx);
      const t = findInteractable(world, p);
      if (t && t.kind === 'read') found = t;
    }
    assert.ok(found && found.what === what, `按 E 看 ${what}`);
  }
});

test('林場：Boss 以外的敵人護甲、頭盔最多 2 級；礦場的傭兵還是有 3 級以上', () => {
  const max = (world) => {
    let m = 0;
    for (const e of world.entities) {
      if (e.kind !== 'npc' || e.boss) continue;
      for (const g of [e.armor, e.helmet]) if (g) m = Math.max(m, GEAR[g.id].cls);
    }
    return m;
  };
  for (let seed = 1; seed <= 3; seed++) assert.ok(max(createWorld(seed, null, { map: 'forest' })) <= 2, `林場 seed ${seed}`);
  let mineMax = 0;
  for (let seed = 1; seed <= 3; seed++) mineMax = Math.max(mineMax, max(createWorld(seed, null, { map: 'mine' })));
  assert.ok(mineMax >= 3, '礦場還有 3 級以上');
  const boss = createWorld(1, null, { map: 'forest' }).entities.find((e) => e.boss && e.type === 'boss');
  assert.ok(GEAR[boss.armor.id].cls >= 3, 'Boss 照舊');
});
