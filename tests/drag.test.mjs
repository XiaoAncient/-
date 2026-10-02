import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { addContainer } from '../src/sim/containers.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile } from '../src/sim/profile.js';

// 滑鼠拖曳用到的指令：換位置、疊起來、指定槍位裝上、主副武器互換、裝備欄直接放進箱子／丟掉

function arena() {
  const map = new GameMap(40, 30);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: [] });
  return world;
}

const act = (world, ...actions) => stepWorld(world, { ...emptyInput(), actions });
const ids = (list) => list.map((s) => `${s.id}:${s.n}`);

test('拖曳：背包裡換位置；拖到空格放到最後面', () => {
  const world = arena();
  const p = world.player;
  p.inv = [makeItem(world, 'loot_goldbar', 1), makeItem(world, 'med_bandage', 2), makeItem(world, 'loot_tape', 1)];
  const [a, b, c] = p.inv;
  act(world, { op: 'move', uid: a.uid, onto: c.uid });
  assert.deepEqual(p.inv, [c, b, a], '互換');
  act(world, { op: 'move', uid: c.uid, onto: -1 });
  assert.deepEqual(p.inv, [b, a, c], '拖到空格');
  act(world, { op: 'move', uid: 99999, onto: a.uid });
  assert.deepEqual(p.inv, [b, a, c], '找不到的東西不動');
});

test('拖曳：拖到同種東西上疊起來；疊滿了就互換位置', () => {
  const world = arena();
  const p = world.player;
  const x = makeItem(world, 'ammo_9mm', 20);
  x.n = 20;
  const y = makeItem(world, 'ammo_9mm', 50);
  y.n = 50;
  p.inv = [x, makeItem(world, 'med_bandage', 1), y];
  act(world, { op: 'move', uid: y.uid, onto: x.uid });
  assert.equal(x.n, 60, '疊到滿（一疊 60 發）');
  assert.equal(y.n, 10, '多的留在原本那格');
  assert.ok(p.inv.includes(y));
  // 剩下的 10 發拖到滿的那疊：互換位置
  const before = p.inv.indexOf(x);
  act(world, { op: 'move', uid: y.uid, onto: x.uid });
  assert.equal(p.inv.indexOf(y), before, '互換');
  assert.equal(x.n, 60);
  // 整疊都疊得上去：原本那格不見
  const z = makeItem(world, 'ammo_9mm', 5);
  z.n = 5;
  y.n = 10;
  p.inv.push(z);
  act(world, { op: 'move', uid: z.uid, onto: y.uid });
  assert.equal(y.n, 15);
  assert.ok(!p.inv.includes(z));
});

test('拖曳：安全包裡也能換位置', () => {
  const world = arena();
  const p = world.player;
  p.secure = [makeItem(world, 'loot_goldbar', 1)];
  p.secureBonus = 2;
  p.secure.push(makeItem(world, 'loot_tape', 1));
  const [a, b] = p.secure;
  act(world, { op: 'move', from: 'secure', uid: a.uid, onto: b.uid });
  assert.deepEqual(p.secure, [b, a]);
});

test('拖曳：槍拖到指定的槍位；主副武器互換，手上拿的那把還在手上', () => {
  const world = arena();
  const p = world.player;
  const main = p.weapons[0];
  const gun = makeItem(world, 'rifle_ar');
  p.inv = [gun];
  p.weapons[1] = null;
  act(world, { op: 'equip', uid: gun.uid, slot: 'w1' });
  assert.equal(p.weapons[1], gun, '裝到副武器');
  assert.equal(p.weapons[0], main);
  p.slot = 0;
  act(world, { op: 'swapWeapons' });
  assert.equal(p.weapons[0], gun);
  assert.equal(p.weapons[1], main);
  assert.equal(p.slot, 1, '還是拿著原本那把');
  // 指定的槍位有槍：換下來的進背包
  const smg = makeItem(world, 'smg_worn');
  p.inv = [smg];
  act(world, { op: 'equip', uid: smg.uid, slot: 'w0' });
  assert.equal(p.weapons[0], smg);
  assert.deepEqual(p.inv, [gun]);
});

test('拖曳：箱子裡的槍拖到裝備欄，裝在指定的那一格（不會自動放到別格）', () => {
  const world = arena();
  const p = world.player;
  p.weapons = [null, makeItem(world, 'pistol_old')];
  p.inv = [];
  const gun = makeItem(world, 'rifle_ar');
  const c = addContainer(world, { kind: 'crate', x: 11.2, y: 15.5, items: [gun], revealed: 1 });
  p.looting = c.id;
  const old = p.weapons[1];
  act(world, { op: 'take', c: c.id, uid: gun.uid, to: 'bag' }, { op: 'equip', uid: gun.uid, slot: 'w1' });
  assert.equal(p.weapons[1], gun);
  assert.equal(p.weapons[0], null, '主武器的空位沒被拿去用');
  assert.ok(p.inv.includes(old), '換下來的進背包');
});

test('拖曳：裝備欄的東西直接放進箱子、丟在地上（背包滿了也可以）', () => {
  const world = arena();
  const p = world.player;
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  const c = addContainer(world, { kind: 'crate', x: 11.2, y: 15.5, items: [], revealed: 0 });
  p.looting = c.id;
  const gun = p.weapons[0];
  act(world, { op: 'unequip', slot: 'w0' });
  assert.equal(p.weapons[0], gun, '背包滿了卸不下來');
  act(world, { op: 'slotTo', slot: 'w0', to: 'store', c: c.id });
  assert.equal(p.weapons[0], null);
  assert.ok(c.items.includes(gun), '放進箱子');
  assert.equal(c.revealed, 1, '放進去的不用再搜');
  const knife = p.melee;
  act(world, { op: 'slotTo', slot: 'melee', to: 'drop' });
  assert.equal(p.melee, null);
  assert.ok(world.containers.some((k) => k !== c && k.items.includes(knife)), '丟在地上');
});

test('拖曳：背包丟掉以後放不下原本的東西就不能丟；安全屋丟東西是放進倉庫', () => {
  const world = createSafehouse(newProfile());
  const p = world.player;
  p.backpack = makeItem(world, 'bag_small');
  p.inv = [];
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  act(world, { op: 'slotTo', slot: 'backpack', to: 'drop' });
  assert.ok(p.backpack, '背包裡的東西會沒地方放');
  p.inv.length = 0;
  const bp = p.backpack;
  act(world, { op: 'slotTo', slot: 'backpack', to: 'drop' });
  assert.equal(p.backpack, null);
  assert.ok(world.stash.items.includes(bp), '放進倉庫');
});
