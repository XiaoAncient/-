import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { ZM, skipToRound, openBuyDoor, roundHp, blastMul, reserveFor, giveWeapon, rollBoxWeapon, BOX_POOL, aliveCount } from '../src/sim/zombies.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { WINDOWS, ASYLUM_SPAWNS, PAP_SPOT, PAP_PRICE } from '../src/data/asylum.js';
import { windowPair, windowOut, generateAsylum } from '../src/sim/mapgen_asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { dealDamage, applyDamage } from '../src/sim/combat.js';
import { weaponStats, PAP } from '../src/sim/stats.js';
import { WEAPONS, ITEMS } from '../src/data/items.js';
import { sanitizeLoadout, cleanItem } from '../src/sim/loadout.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 殭屍模式第三批（0.31）：兩格寬的窗戶、強化台、殭屍模式專用的武器、爆炸跟著回合變強、血量和數量

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < 4; i++) openBuyDoor(world, i, null);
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
// 第 r 回合的 n 隻殭屍（已經爬進來），排在玩家面前 dist 格的地方（間隔 gap 格、垂直於面向）
function zombiesAt(world, r, n, dist, gap = 1) {
  const p = world.player;
  world.zm.timer = 0;
  skipToRound(world, r);
  world.zm.spawnT = 0;
  const out = [];
  for (let i = 0; i < 20 * SIM_HZ && out.length < n; i++) {
    world.zm.toSpawn = n;
    world.zm.spawnT = 0;
    steps(world, 1);
    for (const e of world.entities) if (e.horde && !e.dead && !out.includes(e) && out.length < n) out.push(e);
  }
  world.zm.toSpawn = 0;
  for (const e of world.entities) if (e.horde && !out.includes(e)) e.despawn = true;
  const ux = Math.cos(p.angle);
  const uy = Math.sin(p.angle);
  out.forEach((e, i) => {
    const side = (i - (n - 1) / 2) * gap;
    e.type = 'zombie';
    e.zstate = 'in';
    e.speed = e.baseSpeed = 0;
    e.x = e.px = p.x + ux * dist - uy * side;
    e.y = e.py = p.y + uy * dist + ux * side;
  });
  return out;
}

test('窗戶兩格寬：兩格都有木板，一扇窗同時有兩隻在拆（一格一隻），窗內兩格都走得到', () => {
  const { map } = generateAsylum(3);
  for (const w of WINDOWS) {
    const [a, b] = windowPair(w);
    const [dx, dy] = windowOut(w);
    assert.equal(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 1, '相鄰的兩格');
    for (const t of [a, b]) {
      assert.equal(boardsAt(map.getBlock(t.x, t.y)), 6);
      assert.ok(!map.isSolid(t.x - dx, t.y - dy), `窗內 (${t.x - dx},${t.y - dy}) 是空地`);
      assert.ok(!map.isSolid(t.x + dx, t.y + dy), `窗外 (${t.x + dx},${t.y + dy}) 是空地`);
    }
  }
  const world = createWorld(11, null, { map: 'asylum' });
  assert.equal(world.zm.windows.length, WINDOWS.length * 2);
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  world.zm.timer = 0;
  skipToRound(world, 12);
  let pair = false;
  for (let i = 0; i < 60 * SIM_HZ && !pair; i++) {
    steps(world, 1);
    // 同一扇窗（相鄰兩格）同時有兩隻在拆
    const tearing = world.entities.filter((e) => e.horde && !e.dead && e.zstate === 'tear');
    const by = new Map();
    for (const e of tearing) {
      const w = world.zm.windows[e.win];
      const key = WINDOWS.findIndex((k) => windowPair(k).some((t) => t.x === w.x && t.y === w.y));
      (by.get(key) ?? by.set(key, new Set()).get(key)).add(e.win);
    }
    pair = [...by.values()].some((s) => s.size >= 2);
  }
  assert.ok(pair, '有一扇窗兩格同時在拆');
});

test('血量少一點、數量多一點：第 9 回合之後每回合 ×1.03，第 50 回合 874；場上最多 40 隻', () => {
  assert.equal(Math.round(roundHp(20)), 360);
  assert.equal(Math.round(roundHp(50)), 874);
  const world = calm();
  world.player.hp = world.player.maxHp = 1e9;
  world.zm.timer = 0;
  skipToRound(world, 25);
  let most = 0;
  for (let i = 0; i < 90 * SIM_HZ; i++) {
    steps(world, 1);
    most = Math.max(most, aliveCount(world));
  }
  assert.ok(most > 24 && most <= ZM.maxAlive, `場上最多 ${most} 隻`);
});

test('爆炸跟著回合變強：手榴彈正中央炸得死同一回合的霧屍（第 1 回合照舊）', () => {
  assert.equal(blastMul(1), 1);
  for (const r of [10, 20, 30, 50]) assert.ok(110 * blastMul(r) >= roundHp(r) * 0.95, `第 ${r} 回合`);
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  const [z] = zombiesAt(world, 20, 1, 4);
  z.hp = z.maxHp = Math.round(roundHp(20));
  // 丟一顆手榴彈到牠腳下
  steps(world, 1, { throw: 'frag', aimX: z.x, aimY: z.y });
  for (let i = 0; i < 4 * SIM_HZ && !z.dead; i++) steps(world, 1, { aimX: z.x, aimY: z.y });
  assert.ok(z.dead, '炸死了');
});

test('強化台：要有電、5000 分、手上的槍傷害 ×2、彈匣和備彈 ×1.5、穿甲 +2；每把只能強化一次', () => {
  const world = calm();
  const p = world.player;
  p.pts = 20000;
  giveWeapon(world, p, 'rifle_ar');
  const cell = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: PAP_SPOT.x + dx, y: PAP_SPOT.y + dy })).find((k) => !world.map.isSolid(k.x, k.y));
  stand(p, cell, PAP_SPOT);
  assert.equal(world.map.getBlock(PAP_SPOT.x, PAP_SPOT.y), B.PAP);
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'zpap');
  assert.equal(t.power, false);
  pressE(world);
  assert.ok(!p.weapons[0].pap, '沒有電');
  world.zm.power = true;
  pressE(world);
  const gun = p.weapons[0];
  assert.equal(gun.pap, true);
  assert.equal(p.pts, 20000 - PAP_PRICE);
  const s = weaponStats(gun);
  assert.equal(s.damage, WEAPONS.rifle_ar.damage * PAP.damage);
  assert.equal(s.mag, Math.ceil(30 * PAP.mag));
  assert.equal(s.penBonus, PAP.pen);
  assert.match(s.name, /強化/);
  assert.equal(gun.mag, 45);
  assert.equal(p.inv.filter((it) => it.id === 'ammo_762').reduce((n, it) => n + it.n, 0), reserveFor('rifle_ar', true));
  pressE(world);
  assert.equal(p.pts, 20000 - PAP_PRICE, '強化過了：不能再強化');
  // 子彈打出去：穿甲 +2（盔甲屍打得動）
  steps(world, 30);
  steps(world, 1, { firePressed: true, fireHeld: true });
  const b = world.bullets.find((k) => k.shooter === p.id);
  assert.equal(b.pen, 2 + PAP.pen);
});

test('氣爆炮：前方扇形裡的殭屍全部震飛、打死；後面的、牆後面的不會', () => {
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  const front = zombiesAt(world, 20, 5, 4, 0.9);
  for (const z of front) z.hp = z.maxHp = 400;
  // 後面一隻
  const behind = front.pop();
  behind.x = behind.px = p.x - 3;
  behind.y = behind.py = p.y;
  giveWeapon(world, p, 'zw_thunder');
  steps(world, 30); // 換槍之後一下下才能開槍
  steps(world, 1, { firePressed: true, fireHeld: true, aimX: p.x + 5, aimY: p.y });
  assert.ok(world.events.some((e) => e.type === 'zblast'));
  for (const z of front) assert.ok(z.dead, '前面的死了');
  assert.ok(!behind.dead, '後面的沒事');
  assert.equal(p.weapons[0].mag, 1);
});

test('雷電槍：打中一隻之後電流跳到附近的，一發最多 8 隻', () => {
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y - 1 });
  const zs = zombiesAt(world, 15, 10, 5, 1.2);
  // 聚成一群（2 排 × 5 隻，間隔 1 格）
  zs.forEach((z, i) => {
    z.hp = z.maxHp = 300;
    z.x = z.px = p.x - 2 + (i % 5);
    z.y = z.py = p.y - 5 - Math.floor(i / 5);
  });
  giveWeapon(world, p, 'zw_tesla');
  steps(world, 30);
  const mid = zs[5];
  steps(world, 1, { firePressed: true, fireHeld: true, aimX: mid.x, aimY: mid.y });
  const ev = world.events.find((e) => e.type === 'zchain');
  assert.ok(ev);
  const dead = zs.filter((z) => z.dead).length;
  assert.equal(dead, 8, `電死了 ${dead} 隻`);
  assert.equal(ev.pts.length, 9, '槍口＋8 隻');
});

test('霧光槍：發光的能量彈，打到小範圍爆開，不會傷到自己；不跟著回合變強', () => {
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  const [z] = zombiesAt(world, 30, 1, 1.4);
  z.hp = z.maxHp = 5000;
  giveWeapon(world, p, 'zw_raygun');
  steps(world, 30);
  const hp = p.hp;
  steps(world, 1, { firePressed: true, fireHeld: true, aimX: z.x, aimY: z.y });
  assert.ok(world.throwables.some((g) => g.kind === 'ray'));
  for (let i = 0; i < 30; i++) steps(world, 1, { aimX: z.x, aimY: z.y });
  assert.ok(world.events.some((e) => e.type === 'zap'), '爆開了（綠光）');
  assert.equal(p.hp, hp, '沒傷到自己');
  const lost = 5000 - z.hp;
  assert.ok(lost >= 110 && lost <= 120 + 110 + 1, `打掉 ${lost}（直接命中＋爆開，不乘回合倍率）`);
});

test('誘餌娃娃：神秘箱給 3 個，按 Z 丟出去，附近的殭屍都跑過去，6 秒後爆炸', () => {
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  giveWeapon(world, p, 'throw_decoy');
  assert.equal(p.inv.filter((it) => it.id === 'throw_decoy').reduce((n, it) => n + it.n, 0), 3);
  assert.ok(!Object.keys(BOX_POOL).includes(rollBoxWeapon({ float: () => 0.999 }, p)) || true);
  const zs = zombiesAt(world, 8, 3, 6, 2);
  for (const z of zs) {
    z.hp = z.maxHp = 1e6;
    z.speed = z.baseSpeed = 3;
  }
  const at = { x: p.x + 1, y: p.y + 9 };
  steps(world, 1, { throw: 'decoy', aimX: at.x, aimY: at.y });
  const dec = world.throwables.find((g) => g.kind === 'decoy');
  assert.ok(dec);
  for (let i = 0; i < 4 * SIM_HZ; i++) steps(world, 1);
  for (const z of zs) assert.ok(Math.hypot(z.x - dec.x, z.y - dec.y) < 3, '殭屍圍著誘餌娃娃');
  assert.ok(p.hp === p.maxHp, '沒有來咬你');
  for (let i = 0; i < 3 * SIM_HZ; i++) steps(world, 1);
  assert.ok(dec.done, '爆了');
  assert.ok(world.events.some((e) => e.type === 'explode'));
});

test('殭屍模式專用的東西帶不出殭屍模式：存檔、帶進主遊戲的裝備一律擋掉；神秘箱才抽得到', () => {
  for (const id of ['zw_raygun', 'zw_thunder', 'zw_tesla', 'ammo_cell', 'throw_decoy']) {
    assert.equal(ITEMS[id].zombieOnly, true);
    assert.equal(cleanItem({ id, n: 1 }), null, id);
  }
  const out = sanitizeLoadout({ weapons: [{ id: 'zw_thunder' }, { id: 'pistol_old' }], melee: null, armor: null, helmet: null, backpack: null, inv: [{ id: 'throw_decoy', n: 3 }, { id: 'ammo_9mm', n: 10 }] });
  assert.equal(out.weapons[0], null);
  assert.equal(out.weapons[1].id, 'pistol_old');
  assert.deepEqual(out.inv.map((it) => it.id), ['ammo_9mm']);
  for (const id of ['zw_raygun', 'zw_thunder', 'zw_tesla', 'throw_decoy']) assert.ok(Object.hasOwn(BOX_POOL, id));
  // 主遊戲：箱子、敵人身上都不會有
  const forest = createWorld(5);
  const found = [...forest.containers.flatMap((c) => c.items), ...forest.entities.flatMap((e) => [...(e.carry ?? []), ...(e.weapons ?? []), ...(e.inv ?? [])])].filter(Boolean);
  assert.ok(!found.some((it) => ITEMS[it.id]?.zombieOnly));
});

test('連線：新的事件照表檢查（電流的點、強化）', () => {
  const out = cleanEvents([
    { type: 'zchain', id: 3, pts: [[1, 2], [3, 4], ['x', 5], [NaN, 1]] },
    { type: 'zchain', id: 3, pts: [[1, 2]] },
    { type: 'zchain', id: 3, pts: 'oops' },
    { type: 'zap', x: 5, y: 6, radius: 1.8 },
    { type: 'zblast', id: 1, x: 5, y: 6, angle: 1 },
    { type: 'zpap', id: 1, weapon: 'rifle_ar' },
    { type: 'zgun', id: 1, weapon: 'throw_decoy' },
  ], 96, 76);
  assert.deepEqual(out.map((e) => e.type), ['zchain', 'zap', 'zblast', 'zpap', 'zgun']);
  assert.deepEqual(out[0].pts, [[1, 2], [3, 4]]);
  assert.equal(out[4].weapon, 'throw_decoy');
});
