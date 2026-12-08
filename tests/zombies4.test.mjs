import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { skipToRound, openBuyDoor, giveWeapon, reserveFor, BOX_POOL, rollBoxWeapon, ammoBoxPrice } from '../src/sim/zombies.js';
import { WALL_BUYS, BUY_DOORS, ASYLUM_SPAWNS, PAP_SPOT, PAP_PRICES } from '../src/data/asylum.js';
import { cleanEvents } from '../src/net/events.js';
import { findInteractable } from '../src/sim/containers.js';
import { PIERCE } from '../src/sim/combat.js';
import { weaponStats, PAP, papLevel, papText } from '../src/sim/stats.js';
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
  amr.pap = 1;
  const s = weaponStats(amr);
  assert.equal(s.pierce, WEAPONS.zw_amr.pierce + PAP[0].pierce);
  assert.equal(s.penBonus, 3 + PAP[0].pen);
  assert.equal(s.mag, Math.ceil(5 * PAP[0].mag));
  giveWeapon(world, p, 'rifle_ar');
  const ar = p.weapons.find((w) => w?.id === 'rifle_ar');
  ar.pap = 1;
  assert.ok(!weaponStats(ar).pierce);
  assert.equal(weaponStats(ar).penBonus, PAP[0].pen);
});

test('強化台第二次：再 10000 分；傷害 ×3、彈匣和備彈 ×2、穿甲 +3、射速 +20%、換彈快 25%、名字「（強化 II）」；第三次不行；補子彈更貴', () => {
  const world = calm();
  const p = world.player;
  world.zm.power = true;
  p.pts = 30000;
  giveWeapon(world, p, 'rifle_ar');
  const gun = p.weapons.find((w) => w?.id === 'rifle_ar');
  beside(world, p, PAP_SPOT);
  assert.equal(findInteractable(world, p).price, PAP_PRICES[0]);
  pressE(world);
  assert.equal(gun.pap, 1);
  let t = findInteractable(world, p);
  assert.equal(t.level, 1);
  assert.equal(t.price, PAP_PRICES[1]);
  assert.equal(t.done, false);
  pressE(world);
  assert.equal(gun.pap, 2);
  assert.equal(p.pts, 30000 - PAP_PRICES[0] - PAP_PRICES[1]);
  const base = WEAPONS.rifle_ar;
  const s = weaponStats(gun);
  assert.equal(s.damage, base.damage * 3);
  assert.equal(s.mag, base.mag * 2);
  assert.equal(s.penBonus, 3);
  assert.ok(Math.abs(s.rpm - base.rpm * 1.2) < 1e-9);
  assert.ok(Math.abs(s.reload - base.reload * 0.75) < 1e-9);
  assert.equal(s.name, `${base.name}（強化 II）`);
  assert.ok(s.papColor);
  assert.equal(gun.mag, base.mag * 2);
  assert.equal(p.inv.filter((it) => it.id === 'ammo_762').reduce((n, it) => n + it.n, 0), reserveFor('rifle_ar', 2));
  assert.equal(reserveFor('rifle_ar', 2), reserveFor('rifle_ar') * 2);
  // 第三次：不行，分數不會少
  t = findInteractable(world, p);
  assert.equal(t.done, true);
  pressE(world);
  assert.equal(gun.pap, 2);
  assert.equal(p.pts, 30000 - PAP_PRICES[0] - PAP_PRICES[1]);
  // 射速快：開一槍之後等的時間比較短
  steps(world, 30);
  steps(world, 1, { firePressed: true, fireHeld: true });
  assert.ok(Math.abs(p.fireCd + 1 / 60 - 60 / (base.rpm * 1.2)) < 0.02, `fireCd ${p.fireCd}`);
  // 補子彈：彈藥箱 × 3、牆上 × 4
  assert.equal(ammoBoxPrice('rifle_ar', 2), ammoBoxPrice('rifle_ar') * 3);
  giveWeapon(world, p, 'zw_nail');
  p.weapons.find((w) => w?.id === 'zw_nail').pap = 2;
  beside(world, p, WALL_BUYS.find((g) => g.weapon === 'zw_nail'));
  assert.equal(findInteractable(world, p).price, 750 * 4);
});

test('強化的次數：舊的 true 算 1 次，最多 2 次，亂七八糟的值不算；連線的事件也照表檢查', () => {
  assert.equal(papLevel(true), 1);
  assert.equal(papLevel(1), 1);
  assert.equal(papLevel(2), 2);
  assert.equal(papLevel(99), 2);
  assert.equal(papLevel('2'), 0);
  assert.equal(papLevel(-3), 0);
  assert.equal(papLevel(1.5), 0);
  assert.equal(papLevel({ pap: 2 }), 2);
  assert.equal(papLevel(null), 0);
  assert.equal(PAP.length, PAP_PRICES.length);
  assert.ok(papText(2).includes('射速 +20%'));
  assert.doesNotMatch(papText(1), /射速/);
  const out = cleanEvents([
    { type: 'zpap', id: 1, weapon: 'rifle_ar', level: 2 },
    { type: 'zpap', id: 1, weapon: 'rifle_ar', level: 9 },
    { type: 'zpap', id: 1, weapon: 'rifle_ar', level: 'x' },
  ], 96, 76);
  assert.deepEqual(out.map((e) => e.level), [2, 2, 1]);
});

test('牆上買釘槍：1500 分，給 280 根釘條（1.49.0 試玩：彈匣 × 7）；補子彈半價；槓桿步槍 2000 分', () => {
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
  assert.equal(reserveFor('zw_nail'), 280);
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
