import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { skipToRound, openBuyDoor, giveWeapon, reserveFor, BOX_POOL, rollBoxWeapon } from '../src/sim/zombies.js';
import { WALL_BUYS, BUY_DOORS, ASYLUM_SPAWNS } from '../src/data/asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { PIERCE } from '../src/sim/combat.js';
import { weaponStats, PAP } from '../src/sim/stats.js';
import { WEAPONS, ITEMS, CALIBER_NAME } from '../src/data/items.js';
import { cleanItem } from '../src/sim/loadout.js';
import { SIM_HZ } from '../src/config.js';

// 殭屍模式的一般槍（0.32）：釘槍、槓桿步槍（牆上）、彈鼓霰彈槍、雙槍、彈鏈機槍、反器材狙擊槍（神秘箱）；子彈穿透

const NEW = ['zw_nail', 'zw_lever', 'zw_drum', 'zw_dual', 'zw_belt', 'zw_amr'];

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  return world;
}
function stand(p, cell, face) {
  p.x = p.px = cell.x + 0.5;
  p.y = p.py = cell.y + 0.5;
  p.angle = Math.atan2(face.y - cell.y, face.x - cell.x);
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 3, aimY: p.y + Math.sin(p.angle) * 3, ...input });
}
function pressE(world) {
  steps(world, 1, { interactPressed: true, interactHeld: true });
  steps(world, 1);
}
function beside(world, p, c) {
  const cell = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).find((k) => !world.map.isSolid(k.x, k.y));
  stand(p, cell, c);
}
// n 隻已經爬進來的霧屍，排成一直線擋在玩家面前（第一隻在 d0 格，之後每隔 gap 格一隻）。不會爆頭、沒有硬皮，傷害好算
function lineUp(world, n, d0 = 2, gap = 1) {
  const p = world.player;
  world.zm.timer = 0;
  skipToRound(world, 10);
  const out = [];
  for (let i = 0; i < 20 * SIM_HZ && out.length < n; i++) {
    world.zm.toSpawn = n;
    world.zm.spawnT = 0;
    steps(world, 1);
    for (const e of world.entities) if (e.horde && !e.dead && !out.includes(e) && out.length < n) out.push(e);
  }
  world.zm.toSpawn = 0;
  for (const e of world.entities) if (e.horde && !out.includes(e)) e.despawn = true;
  out.forEach((e, i) => {
    Object.assign(e, { type: 'zombie', zstate: 'in', speed: 0, baseSpeed: 0, noHead: true, hide: 0, armor: null, hp: 10000, maxHp: 10000 });
    e.x = e.px = p.x + Math.cos(p.angle) * (d0 + i * gap);
    e.y = e.py = p.y + Math.sin(p.angle) * (d0 + i * gap);
  });
  return out;
}
// 開一槍（不散佈），等子彈飛完；回傳每一隻掉了多少血
function shootLine(world, id, zs) {
  const p = world.player;
  const w = WEAPONS[id];
  const keep = [w.spread, w.aimSpread];
  w.spread = w.aimSpread = 0;
  try {
    giveWeapon(world, p, id);
    steps(world, 30);
    steps(world, 1, { firePressed: true, fireHeld: true });
    for (let i = 0; i < 60 && world.bullets.length; i++) steps(world, 1);
  } finally {
    [w.spread, w.aimSpread] = keep;
  }
  return zs.map((z) => 10000 - z.hp);
}
function lobby(world) {
  const s = ASYLUM_SPAWNS[0];
  stand(world.player, s, { x: s.x + 1, y: s.y });
}

test('殭屍模式的一般槍：六把都帶不出殭屍模式；釘槍、槓桿步槍在牆上，其他四把在神秘箱；口徑都有名字', () => {
  for (const id of [...NEW, 'ammo_nail']) {
    assert.equal(ITEMS[id].zombieOnly, true, id);
    assert.equal(ITEMS[id].noPool, true, id);
    assert.equal(cleanItem({ id, n: 1 }), null, id);
  }
  for (const id of NEW) assert.ok(CALIBER_NAME[WEAPONS[id].caliber], id);
  // 原本的殭屍模式武器口徑也有名字了（以前背包裡顯示「口徑 undefined」）
  for (const id of ['zw_raygun', 'zw_thunder', 'zw_tesla']) assert.ok(CALIBER_NAME[WEAPONS[id].caliber], id);
  const wall = WALL_BUYS.map((g) => g.weapon);
  for (const id of ['zw_nail', 'zw_lever']) {
    assert.ok(wall.includes(id), `${id} 在牆上`);
    assert.ok(!Object.hasOwn(BOX_POOL, id), `${id} 不在神秘箱`);
  }
  for (const id of ['zw_drum', 'zw_dual', 'zw_belt', 'zw_amr']) assert.ok(Object.hasOwn(BOX_POOL, id), `${id} 在神秘箱`);
  // 神秘箱抽得到新的槍
  const p = { weapons: [], inv: [] };
  const seen = new Set();
  let s = 0.0005;
  for (let i = 0; i < 2000; i++) seen.add(rollBoxWeapon({ float: () => (s = (s * 7919 + 0.137) % 1) }, p));
  for (const id of ['zw_drum', 'zw_dual', 'zw_belt', 'zw_amr']) assert.ok(seen.has(id), `抽得到 ${id}`);
});

test('穿透：釘子打穿一隻再釘下一隻（第二隻傷害 × 0.8），第三隻沒事；同一隻不會打兩次', () => {
  const world = calm();
  lobby(world);
  const zs = lineUp(world, 3);
  const lost = shootLine(world, 'zw_nail', zs);
  assert.ok(Math.abs(lost[0] - WEAPONS.zw_nail.damage) < 1e-6, `第一隻 ${lost[0]}`);
  assert.ok(Math.abs(lost[1] - WEAPONS.zw_nail.damage * PIERCE.falloff) < 1e-6, `第二隻 ${lost[1]}`);
  assert.equal(lost[2], 0, '第三隻沒事');
});

test('反器材狙擊槍：一發打穿一整排（6 隻），每穿一隻 × 0.8，第 7 隻沒事；穿甲 +3', () => {
  const world = calm();
  lobby(world);
  const zs = lineUp(world, 7);
  const lost = shootLine(world, 'zw_amr', zs);
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(lost[i] - WEAPONS.zw_amr.damage * PIERCE.falloff ** i) < 1e-6, `第 ${i + 1} 隻 ${lost[i]}`);
  assert.equal(lost[6], 0, '第 7 隻沒事');
  // 子彈的穿甲：.308 普通彈 3 + 3
  const p = world.player;
  steps(world, 2 * SIM_HZ);
  steps(world, 1, { firePressed: true, fireHeld: true });
  assert.equal(world.bullets.find((b) => b.shooter === p.id).pen, 6);
});

test('不會穿透的槍：打到第一隻就停', () => {
  const world = calm();
  lobby(world);
  const zs = lineUp(world, 2);
  const lost = shootLine(world, 'zw_dual', zs);
  assert.ok(lost[0] > 0);
  assert.equal(lost[1], 0);
});

test('強化台：會穿透的槍多穿一隻；反器材狙擊槍的穿甲 3 + 2；不會穿透的照舊', () => {
  const world = calm();
  const p = world.player;
  giveWeapon(world, p, 'zw_amr');
  const amr = p.weapons.find((w) => w?.id === 'zw_amr');
  amr.pap = true;
  const s = weaponStats(amr);
  assert.equal(s.pierce, WEAPONS.zw_amr.pierce + PAP.pierce);
  assert.equal(s.penBonus, 3 + PAP.pen);
  assert.equal(s.mag, Math.ceil(5 * PAP.mag));
  giveWeapon(world, p, 'rifle_ar');
  const ar = p.weapons.find((w) => w?.id === 'rifle_ar');
  ar.pap = true;
  assert.ok(!weaponStats(ar).pierce);
  assert.equal(weaponStats(ar).penBonus, PAP.pen);
});

test('牆上買釘槍：1500 分，給 200 根釘條；補子彈半價；槓桿步槍 2000 分', () => {
  const world = calm();
  const p = world.player;
  p.pts = 10000;
  const nail = WALL_BUYS.find((g) => g.weapon === 'zw_nail');
  beside(world, p, nail);
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'zbuy');
  assert.equal(t.weapon, 'zw_nail');
  assert.equal(t.price, 1500);
  pressE(world);
  assert.equal(p.pts, 10000 - 1500);
  const gun = p.weapons.find((w) => w?.id === 'zw_nail');
  assert.ok(gun);
  assert.equal(gun.mag, 40);
  const nails = () => p.inv.filter((it) => it.id === 'ammo_nail').reduce((n, it) => n + it.n, 0);
  assert.equal(nails(), reserveFor('zw_nail'));
  assert.equal(reserveFor('zw_nail'), 200);
  gun.mag = 5;
  pressE(world);
  assert.equal(p.pts, 10000 - 1500 - 750, '補子彈半價');
  assert.equal(gun.mag, 40);
  const lever = WALL_BUYS.find((g) => g.weapon === 'zw_lever');
  beside(world, p, lever);
  assert.equal(findInteractable(world, p).price, 2000);
  pressE(world);
  assert.ok(p.weapons.some((w) => w?.id === 'zw_lever'));
});

test('拿彈鏈機槍走得比較慢', () => {
  const run = (id) => {
    const world = calm();
    const p = world.player;
    lobby(world);
    giveWeapon(world, p, id);
    const x0 = p.x;
    for (let i = 0; i < 40; i++) stepWorld(world, { ...emptyInput(), moveX: 1, aimX: p.x + 3, aimY: p.y });
    return p.x - x0;
  };
  assert.ok(run('zw_belt') < run('zw_dual') * 0.9);
});
