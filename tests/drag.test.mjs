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

// 搜刮用：玩家旁邊放一個已經搜完的箱子
function box(world, items) {
  const c = addContainer(world, { kind: 'crate', x: 11.2, y: 15.5, items, revealed: items.length });
  world.player.looting = c.id;
  return c;
}
const fill = (world) => {
  const p = world.player;
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
};

test('拖曳：背包滿了，箱子裡的槍拖到裝備欄也裝得上去，原本那把放回箱子同一格', () => {
  const world = arena();
  const p = world.player;
  fill(world);
  const old = p.weapons[0];
  const gun = makeItem(world, 'rifle_ar');
  const c = box(world, [makeItem(world, 'loot_tape', 1), gun]);
  act(world, { op: 'equipLoot', c: c.id, uid: gun.uid, slot: 'w0' });
  assert.equal(p.weapons[0], gun);
  assert.equal(c.items[1], old, '原本的槍放回箱子同一格');
  assert.equal(c.revealed, 2);
  // 裝備欄空的：直接裝上，箱子少一件
  p.melee = null;
  const knife = makeItem(world, 'melee_machete');
  c.items.push(knife);
  c.revealed = c.items.length;
  act(world, { op: 'equipLoot', c: c.id, uid: knife.uid, slot: 'melee' });
  assert.equal(p.melee, knife);
  assert.ok(!c.items.includes(knife));
  // 類別不對、還沒搜到的：不動
  const tape = c.items[0];
  const armor = p.armor;
  act(world, { op: 'equipLoot', c: c.id, uid: tape.uid, slot: 'armor' });
  assert.equal(p.armor, armor, '膠帶不能當防彈衣');
  assert.ok(c.items.includes(tape));
  const hidden = makeItem(world, 'rifle_556');
  c.items.push(hidden); // revealed 沒加：還沒搜到
  act(world, { op: 'equipLoot', c: c.id, uid: hidden.uid, slot: 'w1' });
  assert.notEqual(p.weapons[1], hidden);
});

test('拖曳：箱子裡的背包換上去，格子變少放不下原本的東西就不換', () => {
  const world = arena();
  const p = world.player;
  p.backpack = makeItem(world, 'bag_military');
  fill(world);
  const small = makeItem(world, 'bag_small');
  const c = box(world, [small]);
  const before = p.backpack;
  world.events.splice(0);
  act(world, { op: 'equipLoot', c: c.id, uid: small.uid, slot: 'backpack' });
  assert.equal(p.backpack, before);
  assert.ok(world.events.some((ev) => ev.type === 'notice'));
});

test('拖曳：背包、安全包、箱子之間拖到別的東西上就互換；同一種就疊上去', () => {
  const world = arena();
  const p = world.player;
  p.secureBonus = 1;
  const gold = makeItem(world, 'loot_goldbar', 1);
  const tape = makeItem(world, 'loot_tape', 1);
  p.inv = [gold];
  fill(world);
  const rifle = makeItem(world, 'rifle_ar');
  const c = box(world, [rifle, tape]);
  // 背包滿了：箱子的槍拖到背包的金條上 → 互換
  act(world, { op: 'swap', from: 'loot', to: 'inv', c: c.id, uid: rifle.uid, with: gold.uid });
  assert.equal(p.inv[0], rifle);
  assert.equal(c.items[0], gold);
  // 背包 → 安全包互換：槍放不進安全包
  p.secure = [makeItem(world, 'loot_diamond', 1)];
  world.events.splice(0);
  act(world, { op: 'swap', from: 'inv', to: 'secure', uid: rifle.uid, with: p.secure[0].uid });
  assert.equal(p.inv[0], rifle, '槍放不進安全包');
  assert.ok(world.events.some((ev) => ev.type === 'notice'));
  // 安全包的鑽戒和背包的金條互換
  const bar = p.inv[1];
  const ring = p.secure[0];
  act(world, { op: 'swap', from: 'secure', to: 'inv', uid: ring.uid, with: bar.uid });
  assert.equal(p.inv[1], ring);
  assert.equal(p.secure[0], bar);
  // 同一種：疊上去
  const a1 = makeItem(world, 'ammo_9mm', 30);
  a1.n = 30;
  const a2 = makeItem(world, 'ammo_9mm', 20);
  a2.n = 20;
  p.inv[2] = a1;
  c.items.push(a2);
  c.revealed = c.items.length;
  act(world, { op: 'swap', from: 'inv', to: 'loot', c: c.id, uid: a1.uid, with: a2.uid });
  assert.equal(a2.n, 50);
  assert.ok(!p.inv.includes(a1), '整疊都疊上去了');
  // 還沒搜到的不能換
  const hidden = makeItem(world, 'loot_diamond', 1);
  c.items.push(hidden);
  act(world, { op: 'swap', from: 'inv', to: 'loot', c: c.id, uid: p.inv[3].uid, with: hidden.uid });
  assert.ok(c.items.includes(hidden) && c.items.indexOf(hidden) === c.items.length - 1);
});

test('快捷欄：存檔裡記 5 格醫療用品；不是醫療用品、亂寫的都清掉；舊存檔用預設的', async () => {
  const { sanitizeProfile, DEFAULT_QUICKBAR, cleanQuickbar } = await import('../src/sim/profile.js');
  assert.deepEqual(newProfile().quickbar, DEFAULT_QUICKBAR);
  assert.deepEqual(cleanQuickbar(['med_energy', 'rifle_ar', 5, '__proto__', null, 'med_bandage']), ['med_energy', null, null, null, null]);
  const old = newProfile();
  delete old.quickbar;
  assert.deepEqual(sanitizeProfile(JSON.parse(JSON.stringify(old))).quickbar, DEFAULT_QUICKBAR);
});
