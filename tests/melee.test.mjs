import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { applyDamage } from '../src/sim/combat.js';
import { sanitizeInput } from '../src/sim/player.js';
import { makeItem } from '../src/sim/inventory.js';
import { addContainer } from '../src/sim/containers.js';
import { MELEE, ITEMS } from '../src/data/items.js';

// 60×40 的空曠測試場，玩家在 (10.5, 20.5) 面向東邊，手上拿近戰武器
function arena(npcs = [], build) {
  const map = new GameMap(60, 40);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs });
  const p = world.player;
  p.angle = 0;
  p.weapons = [makeItem(world, 'rifle_ar'), makeItem(world, 'pistol_old')];
  p.inv = [makeItem(world, 'ammo_762', 60)];
  p.slot = 2;
  return world;
}

// 不會動的假人（不跑 AI），用來量近戰的判定
function dummy(world, x, y, fields = {}) {
  const d = {
    id: world.nextId++, kind: 'dummy', name: '假人', x, y, px: x, py: y, angle: Math.PI, pangle: Math.PI,
    radius: 0.34, hp: 100, maxHp: 100, dead: false, weapons: [], armor: null, helmet: null,
    recentDmg: 0, recentT: -1, lastHitBy: -1, ...fields,
  };
  world.entities.push(d);
  world.byId.set(d.id, d);
  return d;
}

function step(world, input = {}, n = 1) {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
}

// 按住攻擊 n 步，回傳砍下去幾次
function hold(world, n) {
  let slashes = 0;
  for (let i = 0; i < n; i++) {
    stepWorld(world, { ...emptyInput(), fireHeld: true, firePressed: i === 0 });
    slashes += world.events.filter((e) => e.type === 'slash' && e.id === world.player.id).length;
    world.events.length = 0;
  }
  return slashes;
}

test('開局就帶著最爛的近戰武器（生鏽小刀）', () => {
  const world = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 10.5, y: 10.5 }, npcSpawns: [] });
  assert.equal(world.player.melee.id, 'melee_knife');
  assert.equal(ITEMS.melee_knife.rarity, 'common');
});

test('七種近戰武器（0.59 加了下水道的巨型管鉗，1.49.1 加了獵刀、武士刀）：最爛的 3 下砍死一個人，沒有一把要超過 3 下', () => {
  const raid = Object.entries(MELEE).filter(([, d]) => !d.train); // 0.89 火車模式才有的近戰武器另外算（打殭屍，tests/train089）
  assert.equal(raid.length, 7);
  assert.equal(Math.ceil(100 / MELEE.melee_knife.damage), 3);
  for (const [id, d] of raid) assert.ok(Math.ceil(100 / d.damage) <= 3, `${id} 要 ${Math.ceil(100 / d.damage)} 下`);
});

test('近戰無視護甲：最好的防彈衣和頭盔都擋不住，也不會磨損', () => {
  const world = arena();
  const d = dummy(world, 11.5, 20.5, { armor: makeItem(world, 'armor_juggernaut'), helmet: makeItem(world, 'helmet_visor') });
  step(world, { firePressed: true }, 20);
  assert.equal(d.hp, 100 - MELEE.melee_knife.damage);
  assert.equal(d.armor.dur, d.armor.max);
  assert.equal(d.helmet.dur, d.helmet.max);
});

test('生鏽小刀按住連砍：3 下砍死生命 100 的人，第 2 下之後還活著', () => {
  const world = arena();
  const d = dummy(world, 11.5, 20.5, { armor: makeItem(world, 'armor_juggernaut') });
  assert.equal(hold(world, 58), 2);
  assert.equal(d.dead, false);
  assert.ok(Math.abs(d.hp - (100 - 2 * MELEE.melee_knife.damage)) < 1e-9);
  hold(world, 22);
  assert.equal(d.dead, true, '第 3 下要砍死');
});

test('消防斧 2 下砍死生命 100 的人，但揮得比小刀慢', () => {
  const world = arena();
  world.player.melee = makeItem(world, 'melee_axe');
  const d = dummy(world, 11.6, 20.5);
  hold(world, 60);
  assert.equal(d.dead, false);
  assert.equal(d.hp, 50);
  hold(world, 40);
  assert.equal(d.dead, true);
  const knife = arena();
  const axe = arena();
  axe.player.melee = makeItem(axe, 'melee_axe');
  assert.ok(hold(knife, 180) > hold(axe, 180), '同樣的時間小刀揮比較多下');
});

test('攻擊距離：剛好在範圍內砍得到，遠一點就揮空', () => {
  const reach = 0.34 + MELEE.melee_knife.reach + 0.34; // 兩個人中心的最遠距離
  const near = arena();
  const a = dummy(near, 10.5 + reach - 0.05, 20.5);
  step(near, { firePressed: true }, 20);
  assert.ok(a.hp < 100, '範圍內要砍得到');
  const far = arena();
  const b = dummy(far, 10.5 + reach + 0.05, 20.5);
  step(far, { firePressed: true }, 20);
  assert.equal(b.hp, 100, '範圍外要揮空');
});

test('只砍得到面前：背後、旁邊的人砍不到', () => {
  const world = arena();
  const behind = dummy(world, 9.5, 20.5);
  const side = dummy(world, 10.5, 21.5);
  step(world, { firePressed: true }, 20);
  assert.equal(behind.hp, 100);
  assert.equal(side.hp, 100);
});

test('一次只砍一個人（最近的那個）', () => {
  const world = arena();
  world.player.melee = makeItem(world, 'melee_axe');
  const close = dummy(world, 11.3, 20.5);
  const next = dummy(world, 11.9, 20.9);
  step(world, { firePressed: true }, 30);
  assert.equal(close.hp, 50);
  assert.equal(next.hp, 100);
});

test('牆、關著的門、窗戶後面的人砍不到', () => {
  for (const block of [B.WALL, B.DOOR, B.WINDOW]) {
    const world = arena([], (m) => m.setBlock(11, 20, block));
    world.player.melee = makeItem(world, 'melee_axe');
    const d = dummy(world, 12.2, 20.5);
    step(world, { firePressed: true }, 30);
    assert.equal(d.hp, 100, `隔著 ${block} 不該砍到`);
  }
  // 對照組：沒有牆就砍得到
  const open = arena();
  open.player.melee = makeItem(open, 'melee_axe');
  const d = dummy(open, 12.2, 20.5);
  step(open, { firePressed: true }, 30);
  assert.equal(d.hp, 50);
});

test('拿著近戰武器時不會開槍；切回槍才開槍', () => {
  const world = arena();
  const mag = world.player.weapons[0].mag;
  step(world, { firePressed: true }, 5);
  assert.equal(world.bullets.length, 0);
  assert.equal(world.player.weapons[0].mag, mag);
  step(world, { slot: 0 }, 30);
  assert.equal(world.player.slot, 0);
  step(world, { firePressed: true }, 1);
  assert.equal(world.player.weapons[0].mag, mag - 1);
});

test('還沒砍下去就切武器：這一刀取消', () => {
  const world = arena();
  const d = dummy(world, 11.5, 20.5);
  step(world, { firePressed: true }, 2);
  assert.ok(world.player.swing, '應該在準備揮砍');
  step(world, { slot: 0 }, 1);
  assert.equal(world.player.swing, null);
  step(world, {}, 30);
  assert.equal(d.hp, 100);
});

test('按 3 切到近戰（沒有近戰武器就切不過去），輸入只接受 0、1、2（3 是殭屍模式「多帶一把槍」換背上那把，主遊戲沒有作用）', () => {
  assert.equal(sanitizeInput({ slot: 2 }).slot, 2);
  assert.equal(sanitizeInput({ slot: '2' }).slot, -1);
  assert.equal(sanitizeInput({ slot: 3 }).slot, 3);
  assert.equal(sanitizeInput({ slot: 4 }).slot, -1);
  const world = arena();
  world.player.slot = 0;
  step(world, { slot: 2 }, 1);
  assert.equal(world.player.slot, 2);
  world.player.slot = 0;
  world.player.melee = null;
  step(world, { slot: 2 }, 1);
  assert.equal(world.player.slot, 0);
  // 主遊戲：3 沒有作用
  const before = world.player.weapons.map((w) => w?.id ?? null);
  step(world, { slot: 3 }, 1);
  assert.equal(world.player.slot, 0);
  assert.deepEqual(world.player.weapons.map((w) => w?.id ?? null), before);
});

test('背包：換上別的近戰武器、卸下近戰武器、撿到時自動裝上', () => {
  const world = arena();
  const p = world.player;
  const axe = makeItem(world, 'melee_axe');
  p.inv.push(axe);
  step(world, { actions: [{ op: 'equip', uid: axe.uid }] }, 1);
  assert.equal(p.melee.id, 'melee_axe');
  assert.ok(p.inv.some((s) => s.id === 'melee_knife'), '換下來的小刀放回背包');
  step(world, { actions: [{ op: 'unequip', slot: 'melee' }] }, 1);
  assert.equal(p.melee, null);
  assert.equal(p.slot, 0, '卸下手上的近戰武器後改拿槍');
  assert.ok(p.inv.some((s) => s.id === 'melee_axe'));
  // 地上撿到近戰武器、近戰欄是空的：直接裝上
  p.inv = p.inv.filter((s) => ITEMS[s.id].cat !== 'melee');
  const blade = makeItem(world, 'melee_ritual');
  const c = addContainer(world, { kind: 'pile', x: p.x, y: p.y, items: [blade], revealed: 1 });
  p.looting = c.id;
  step(world, { actions: [{ op: 'take', c: c.id, uid: blade.uid }] }, 1);
  assert.equal(p.melee, blade);
});

test('拿著近戰武器走得比較快', () => {
  const speed = (slot) => {
    const world = arena();
    world.player.slot = slot;
    const x0 = world.player.x;
    step(world, { moveX: 1 }, 60);
    return world.player.x - x0;
  };
  assert.ok(speed(2) > speed(0) * 1.05);
});

test('倒下的拾荒者身上的近戰武器可以搜到', () => {
  const world = arena([{ x: 30.5, y: 20.5, angle: 0 }]);
  const npc = world.entities.find((e) => e.kind === 'npc');
  npc.melee = makeItem(world, 'melee_machete');
  applyDamage(world, npc, 500, 9, false, 1, world.player, ITEMS.rifle_ar);
  const corpse = world.containerById.get(npc.corpse);
  assert.ok(corpse.items.some((s) => s.id === 'melee_machete'));
});

test('揮砍很安靜：背對著、6 格外的拾荒者聽不到', () => {
  const world = arena([{ x: 4.5, y: 20.5, angle: Math.PI }]);
  const npc = world.entities.find((e) => e.kind === 'npc');
  dummy(world, 11.5, 20.5);
  step(world, { firePressed: true }, 30);
  assert.notEqual(npc.state, 'investigate');
  assert.notEqual(npc.state, 'combat');
});

test('被砍的拾荒者會馬上反擊', () => {
  const world = arena([{ x: 11.5, y: 20.5, angle: 0, noArmor: true }]);
  const npc = world.entities.find((e) => e.kind === 'npc');
  step(world, { firePressed: true }, 12);
  assert.ok(npc.hp < npc.maxHp);
  assert.equal(npc.state, 'combat');
});
