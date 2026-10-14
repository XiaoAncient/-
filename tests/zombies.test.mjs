import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { ZM, roundCount, aliveCount, skipToRound, reserveFor, BOX_POOL, zombiesLeft, BOSS } from '../src/sim/zombies.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { WINDOWS, BUY_DOORS, WALL_BUYS, BOX_SPOTS, BOX_PRICE, ASYLUM_SPAWNS } from '../src/data/asylum.js';
import { generateAsylum, windowOut, SPAWN_OUT } from '../src/sim/mapgen_asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { dealDamage } from '../src/sim/combat.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { NEXT_RAID_DELAY } from '../src/net/protocol.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 殭屍模式（src/sim/zombies.js）：和主遊戲完全分開；回合、窗戶的木板、分數、牆上的槍、神秘箱、開門

const inside = (w) => {
  const [dx, dy] = windowOut(w);
  return { x: w.x - dx, y: w.y - dy };
};

function flood(map, sx, sy, pass) {
  const seen = new Uint8Array(map.w * map.h);
  const q = [[sx, sy]];
  seen[sy * map.w + sx] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!map.inBounds(nx, ny) || seen[ny * map.w + nx] || !pass(nx, ny)) continue;
      seen[ny * map.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return (x, y) => seen[y * map.w + x] === 1;
}

// 沒有殭屍會跑出來的世界（倒數停住）
function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  return world;
}

// 站到某一格（中心）面向某一格，跑幾步（按住／按一下 E）
function stand(world, p, cell, face) {
  p.x = p.px = cell.x + 0.5;
  p.y = p.py = cell.y + 0.5;
  p.angle = Math.atan2(face.y - cell.y, face.x - cell.x);
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 2, aimY: p.y + Math.sin(p.angle) * 2, ...input });
}
function pressE(world) {
  steps(world, 1, { interactPressed: true, interactHeld: true });
  steps(world, 1);
}

test('療養院：從大廳走得到大廳的窗戶、牆上的槍、神秘箱；別的區要開門；每扇窗外面的路通到窗戶', () => {
  for (const seed of [1, 7, 99]) {
    const { map } = generateAsylum(seed);
    const s = ASYLUM_SPAWNS[0];
    const lobby = flood(map, s.x, s.y, (x, y) => !map.isSolid(x, y));
    const all = flood(map, s.x, s.y, (x, y) => !map.isSolid(x, y) || map.getBlock(x, y) === B.BUYDOOR);
    for (const w of WINDOWS) {
      assert.equal(boardsAt(map.getBlock(w.x, w.y)), 6, '一開始 6 片木板');
      const c = inside(w);
      assert.equal(lobby(c.x, c.y), w.area === 0, `窗戶 (${w.x},${w.y}) 窗內：大廳的才走得到`);
      assert.ok(all(c.x, c.y), `窗戶 (${w.x},${w.y}) 開了門就走得到`);
      // 窗外：殭屍出現的地方走得到窗外那一格
      const [dx, dy] = windowOut(w);
      const out = flood(map, w.x + dx * SPAWN_OUT, w.y + dy * SPAWN_OUT, (x, y) => !map.isSolid(x, y));
      assert.ok(out(w.x + dx, w.y + dy), `窗戶 (${w.x},${w.y}) 窗外的路是通的`);
      assert.ok(!all(w.x + dx, w.y + dy), '玩家走不到外面');
    }
    const near = (c, seen) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen(c.x + dx, c.y + dy));
    for (const g of WALL_BUYS) assert.ok(near(g, all), `牆上的槍 ${g.weapon} 摸得到`);
    for (const b of BOX_SPOTS) assert.ok(near(b, all) && !map.isSolid(b.x, b.y), '神秘箱的位置是空地、摸得到');
  }
});

test('和主遊戲分開：帶來的裝備、安全屋的升級都不算，一律老舊手槍、小刀、2 顆手榴彈、500 分；沒有敵人、沒有箱子', () => {
  const loadout = { weapons: [{ id: 'rifle_mil' }, { id: 'pistol_45' }], melee: { id: 'melee_axe' }, armor: { id: 'armor_juggernaut' }, helmet: { id: 'helmet_visor' }, backpack: null, inv: [{ id: 'med_firstaid', n: 2 }], secure: [] };
  const world = createWorld(5, null, { map: 'asylum', loadout, upgrades: { health: 5, pockets: 3, stamina: 3 } });
  const p = world.player;
  assert.equal(world.mapDef.zombies, true);
  assert.equal(p.weapons[0], null);
  assert.equal(p.weapons[1].id, 'pistol_old');
  assert.equal(p.slot, 1);
  assert.equal(p.melee.id, 'melee_knife');
  assert.equal(p.armor, null);
  assert.equal(p.helmet, null);
  assert.equal(p.maxHp, 100);
  assert.equal(p.pts, ZM.startPoints);
  assert.equal(p.canBleed, false);
  assert.equal(p.inv.filter((s) => s.id === 'throw_frag').reduce((n, s) => n + s.n, 0), 2);
  assert.equal(p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0), reserveFor('pistol_old'));
  assert.ok(!p.inv.some((s) => s.id === 'med_firstaid'));
  assert.equal(world.containers.length, 0);
  assert.equal(world.entities.filter((e) => e.kind === 'npc').length, 0);
  // 背包操作一律不理（丟東西、裝備…）
  steps(world, 1, { actions: [{ op: 'drop', uid: p.weapons[1].uid }] });
  assert.equal(p.weapons[1].id, 'pistol_old');
});

test('回合：倒數完開始第 1 回合；殭屍從窗外走過來、一片一片拆木板，拆光就爬進來咬人', () => {
  const world = createWorld(11, null, { map: 'asylum' });
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  steps(world, (ZM.firstDelay + 0.5) * SIM_HZ);
  assert.equal(world.zm.round, 1);
  assert.equal(zombiesLeft(world), roundCount(1, 1));
  let tore = false;
  let climbed = false;
  for (let i = 0; i < 70 * SIM_HZ && !climbed; i++) {
    steps(world, 1);
    if (world.zm.windows.some((w) => boardsAt(world.map.getBlock(w.x, w.y)) < 6)) tore = true;
    if (world.entities.some((e) => e.horde && e.zstate === 'in')) climbed = true;
  }
  assert.ok(tore, '有窗戶的木板被拆了');
  assert.ok(climbed, '有殭屍爬進來了');
  // 只有大廳的窗戶有殭屍（別的區還沒開）
  for (const e of world.entities) if (e.horde) assert.equal(world.zm.windows[e.win].area, 0);
  for (let i = 0; i < 20 * SIM_HZ && p.hp === p.maxHp; i++) steps(world, 1);
  assert.ok(p.hp < p.maxHp, '爬進來的殭屍會追過來咬');
});

test('修窗戶：站在窗邊按住 E，一片一片釘回去，一片 +10 分（每回合有上限）', () => {
  const world = calm();
  const p = world.player;
  const w = WINDOWS[0];
  world.map.setBlock(w.x, w.y, B.BOARDS_0 + 2);
  stand(world, p, inside(w), w);
  assert.equal(findInteractable(world, p)?.kind, 'zwindow');
  steps(world, Math.ceil(ZM.repairTime * 2 * SIM_HZ) + 2, { interactHeld: true });
  assert.equal(boardsAt(world.map.getBlock(w.x, w.y)), 4);
  assert.equal(p.pts, ZM.startPoints + 2 * ZM.board);
  p.zrepair = ZM.boardCap - 3;
  steps(world, Math.ceil(ZM.repairTime * SIM_HZ) + 1, { interactHeld: true });
  assert.equal(boardsAt(world.map.getBlock(w.x, w.y)), 5);
  assert.equal(p.pts, ZM.startPoints + 2 * ZM.board + 3, '到上限了：只拿到剩下的');
  steps(world, Math.ceil(ZM.repairTime * 3 * SIM_HZ), { interactHeld: true });
  assert.equal(boardsAt(world.map.getBlock(w.x, w.y)), 6, '最多 6 片');
  // 換一扇窗：前一扇按到一半的進度不會帶過去
  const w2 = WINDOWS[1];
  world.map.setBlock(w.x, w.y, B.BOARDS_0 + 3);
  world.map.setBlock(w2.x, w2.y, B.BOARDS_0 + 3);
  steps(world, Math.floor(ZM.repairTime * 0.8 * SIM_HZ), { interactHeld: true });
  stand(world, p, inside(w2), w2);
  steps(world, Math.floor(ZM.repairTime * 0.5 * SIM_HZ), { interactHeld: true });
  assert.equal(boardsAt(world.map.getBlock(w2.x, w2.y)), 3, '進度重新算');
  stand(world, p, inside(w), w);
  // 放開 E 就停
  world.map.setBlock(w.x, w.y, B.BOARDS_0 + 1);
  steps(world, SIM_HZ);
  assert.equal(boardsAt(world.map.getBlock(w.x, w.y)), 1);
});

test('牆上的槍：分數夠才買得到；已經有同一把就是補子彈（半價）', () => {
  const world = calm();
  const p = world.player;
  const wb = WALL_BUYS.find((g) => g.weapon === 'rifle_carbine');
  stand(world, p, { x: wb.x + 1, y: wb.y }, wb);
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'zbuy');
  assert.equal(t.price, wb.price);
  pressE(world);
  assert.ok(!p.weapons.some((w) => w && w.id === 'rifle_carbine'), '500 分買不起 600 的槍');
  p.pts = 1000;
  pressE(world);
  assert.equal(p.weapons[0].id, 'rifle_carbine', '放進空的那一格');
  assert.equal(p.slot, 0);
  assert.equal(p.pts, 1000 - wb.price);
  const ammo = (id) => p.inv.filter((s) => s.id === id).reduce((n, s) => n + s.n, 0);
  assert.equal(ammo('ammo_762'), reserveFor('rifle_carbine'));
  assert.equal(findInteractable(world, p).price, Math.ceil(wb.price / 2));
  pressE(world);
  assert.equal(p.pts, 1000 - wb.price, '子彈是滿的：不收錢');
  p.weapons[0].mag = 0;
  pressE(world);
  assert.equal(p.weapons[0].mag, 10);
  assert.equal(p.pts, 1000 - wb.price - Math.ceil(wb.price / 2));
  // 兩把都有了，再買第三把：換掉手上那一把
  p.pts = 5000;
  const smg = WALL_BUYS.find((g) => g.weapon === 'shotgun_double');
  stand(world, p, { x: smg.x, y: smg.y - 1 }, smg);
  pressE(world);
  assert.equal(p.weapons[0].id, 'shotgun_double');
  assert.equal(p.weapons[1].id, 'pistol_old');
});

test('堵住的門：花分數打開，那一區的窗戶開始有殭屍', () => {
  const world = calm();
  const p = world.player;
  const d = BUY_DOORS.find((k) => k.id === 'A');
  const c = d.cells[0];
  stand(world, p, { x: c.x, y: c.y + 1 }, c);
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'zdoor');
  assert.equal(t.area, '病房區');
  p.pts = d.price - 1;
  pressE(world);
  assert.equal(world.map.getBlock(c.x, c.y), B.BUYDOOR);
  p.pts = d.price;
  pressE(world);
  for (const k of d.cells) assert.equal(world.map.getBlock(k.x, k.y), B.NONE);
  assert.equal(p.pts, 0);
  assert.deepEqual(world.zm.areas, [true, true, false, false]);
  // 第 1 回合：病房區的窗戶也會出殭屍
  world.zm.timer = 0;
  p.hp = p.maxHp = 1e6;
  const used = new Set();
  for (let i = 0; i < 30 * SIM_HZ; i++) {
    steps(world, 1);
    for (const e of world.entities) if (e.horde) used.add(world.zm.windows[e.win].area);
  }
  assert.ok(used.has(1), '病房區的窗戶出了殭屍');
  assert.ok(!used.has(2) && !used.has(3), '還沒開的區域不會');
});

test('神秘箱：950 分轉一把槍，轉完才知道是什麼，要在時間內拿；抽到熊就退錢、搬家', () => {
  const world = calm(21);
  const p = world.player;
  const box = world.zm.box;
  const spot = BOX_SPOTS[box.spot];
  assert.equal(world.map.getBlock(spot.x, spot.y), B.MYSTERYBOX);
  const cell = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: spot.x + dx, y: spot.y + dy })).find((k) => !world.map.isSolid(k.x, k.y));
  stand(world, p, cell, spot);
  p.pts = 3000;
  box.moveAfter = 5;
  pressE(world);
  assert.equal(p.pts, 3000 - BOX_PRICE);
  assert.ok(box.roll && box.roll.owner === p.id);
  assert.equal(findInteractable(world, p).ready, false, '還在轉');
  steps(world, ZM.boxRoll * SIM_HZ + 2);
  const t = findInteractable(world, p);
  assert.equal(t.ready, true);
  assert.ok(Object.hasOwn(BOX_POOL, t.weapon));
  pressE(world);
  assert.ok(p.weapons.some((w) => w && w.id === t.weapon), '拿到了');
  assert.equal(box.roll, null);
  // 沒拿：時間到就收回去
  pressE(world);
  steps(world, (ZM.boxRoll + ZM.boxTake) * SIM_HZ + 2);
  assert.equal(box.roll, null);
  // 抽到熊：退錢，箱子飛走，過一下在別的地方出現
  box.uses = box.moveAfter;
  const before = p.pts;
  pressE(world);
  assert.equal(box.roll.teddy, true);
  steps(world, ZM.boxRoll * SIM_HZ + 2);
  assert.equal(p.pts, before, '分數退回來了');
  assert.equal(world.map.getBlock(spot.x, spot.y), B.NONE);
  steps(world, ZM.boxAway * SIM_HZ + 2);
  const next = BOX_SPOTS[box.spot];
  assert.notEqual(next, spot);
  assert.equal(world.map.getBlock(next.x, next.y), B.MYSTERYBOX);
  assert.equal(box.uses, 0);
});

// 第 r 回合的第一隻殭屍，直接放到玩家面前（已經爬進來了）
function zombieInFront(world, r = 1) {
  const p = world.player;
  world.zm.timer = 0;
  skipToRound(world, r);
  let z = null;
  for (let i = 0; i < 5 * SIM_HZ && !z; i++) {
    steps(world, 1);
    z = world.entities.find((e) => e.horde && !e.dead);
  }
  world.zm.toSpawn = 0;
  z.zstate = 'in';
  z.x = z.px = p.x + Math.cos(p.angle) * 1.6;
  z.y = z.py = p.y + Math.sin(p.angle) * 1.6;
  return z;
}

test('分數：打中 +10、打死 +50（爆頭 +50、刀砍 +80）；沒有屍體可以搜，屍體過幾秒消失', () => {
  const world = calm();
  const p = world.player;
  stand(world, p, ASYLUM_SPAWNS[0], { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  const z = zombieInFront(world);
  z.hp = 1;
  const start = p.pts;
  const head = [];
  for (let i = 0; i < 30 && !z.dead; i++) {
    steps(world, 1, { firePressed: true, fireHeld: true, aimX: z.x, aimY: z.y });
    for (const ev of world.events) if (ev.type === 'hit' && ev.id === z.id) head.push(ev.headshot);
  }
  assert.ok(z.dead, '打死了');
  assert.equal(p.pts - start, ZM.hit + ZM.kill + (head.at(-1) ? ZM.head : 0));
  assert.equal(p.zkills, 1);
  assert.equal(world.containers.length, 0, '沒有屍體可以搜');
  // 刀砍
  const z2 = zombieInFront(world, 2);
  z2.hp = 1;
  z2.x = z2.px = p.x + Math.cos(p.angle) * 0.9;
  z2.y = z2.py = p.y + Math.sin(p.angle) * 0.9;
  const before = p.pts;
  steps(world, 1, { slot: 2 });
  for (let i = 0; i < 60 && !z2.dead; i++) steps(world, 1, { firePressed: true, fireHeld: true, aimX: z2.x, aimY: z2.y });
  assert.ok(z2.dead, '砍死了');
  assert.equal(p.pts - before, ZM.hit + ZM.kill + ZM.melee);
  steps(world, (ZM.bodies + 1) * SIM_HZ);
  assert.ok(!world.byId.has(z.id) && !world.byId.has(z2.id), '屍體消失了');
});

test('爆屍：死掉的時候爆炸，旁邊的人和殭屍都會被炸到（炸死的殭屍算打死爆屍的人的）', () => {
  const world = calm();
  const p = world.player;
  stand(world, p, ASYLUM_SPAWNS[0], { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  const z = zombieInFront(world, 6);
  z.type = 'bloater';
  z.hp = 1;
  // 第二隻：站在爆屍旁邊（生命少一點，一定炸得死）
  world.zm.toSpawn = 1;
  world.zm.spawnT = 0;
  let other = null;
  for (let i = 0; i < 5 * SIM_HZ && !other; i++) {
    steps(world, 1);
    other = world.entities.find((e) => e.horde && !e.dead && e !== z) ?? null;
  }
  other.zstate = 'in';
  other.x = other.px = z.x + Math.cos(p.angle) * 0.9;
  other.y = other.py = z.y + Math.sin(p.angle) * 0.9;
  other.hp = 5;
  z.x = z.px = p.x + Math.cos(p.angle) * 1.6;
  z.y = z.py = p.y + Math.sin(p.angle) * 1.6;
  const kills = p.zkills ?? 0;
  let boom = false;
  for (let i = 0; i < 30 && !z.dead; i++) {
    steps(world, 1, { firePressed: true, fireHeld: true, aimX: z.x, aimY: z.y });
    if (world.events.some((e) => e.type === 'explode')) boom = true;
  }
  assert.ok(z.dead);
  assert.ok(boom, '爆炸了');
  assert.ok(p.hp < p.maxHp, '站太近：被炸到了');
  assert.ok(other.dead, '旁邊的殭屍被炸死了');
  assert.equal(p.zkills, kills + 2, '兩隻都算你的');
});

test('單人：死了就結束（撐到第幾回合、殺了幾隻），沒有屍體；合作：死掉的人下一回合用老舊手槍回來，分數保留，打不到隊友', () => {
  const solo = calm();
  const sp = solo.player;
  solo.zm.timer = 0;
  steps(solo, 2);
  dealDamage(solo, sp, 500, { id: -5, kind: 'npc', name: '霧屍', x: sp.x + 1, y: sp.y }, { name: '霧屍的撲咬', rarity: 'common' });
  assert.ok(sp.dead);
  steps(solo, 2);
  assert.ok(solo.zm.over);
  assert.equal(sp.result.zombies, true);
  assert.match(sp.result.title, /第 1 回合/);
  assert.equal(solo.containers.length, 0);

  const world = calm();
  world.coop = true;
  const a = world.player;
  const b = addPlayer(world, { name: 'B', loadout: { weapons: [{ id: 'rifle_mil' }, null], melee: null, armor: null, helmet: null, backpack: null, inv: [], secure: [] } });
  assert.equal(b.weapons[1].id, 'pistol_old', '中途加入一樣是老舊手槍');
  // 打不到隊友
  dealDamage(world, b, 50, a, { name: '老舊手槍', rarity: 'common' });
  assert.equal(b.hp, b.maxHp);
  b.pts = 1234;
  giveRifle(world, b);
  const zsrc = { id: -5, kind: 'npc', name: '霧屍', x: b.x + 1, y: b.y };
  dealDamage(world, b, 500, zsrc, { name: '霧屍的撲咬', rarity: 'common' });
  assert.ok(b.downed, '還有隊友：先倒地');
  dealDamage(world, b, 500, zsrc, { name: '霧屍的撲咬', rarity: 'common' });
  assert.ok(b.dead);
  stepWorldMulti(world, new Map());
  assert.equal(world.zm.over, null, '還有人活著：繼續');
  assert.equal(b.result, null);
  skipToRound(world, 2);
  stepWorldMulti(world, new Map());
  assert.equal(world.zm.round, 2);
  assert.equal(b.dead, false, '下一回合回來了');
  assert.equal(b.hp, b.maxHp);
  assert.equal(b.weapons[0], null);
  assert.equal(b.weapons[1].id, 'pistol_old');
  assert.equal(b.pts, 1234, '分數保留');
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) < 4, '在隊友旁邊回來');
});

function giveRifle(world, p) {
  p.weapons[0] = { uid: 999, id: 'rifle_ar', n: 1, mag: 30, ammoId: 'ammo_762' };
}

test('回合越後面殭屍越多、越硬；撐過最後一回合（打倒最終 Boss）就贏', () => {
  assert.ok(roundCount(10) > roundCount(5) && roundCount(5) > roundCount(1));
  assert.ok(roundCount(5, 4) > roundCount(5, 1));
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  skipToRound(world, ZM.maxRound);
  steps(world, 2);
  assert.equal(world.zm.round, ZM.maxRound);
  world.zm.toSpawn = 0;
  for (const e of world.entities) if (e.horde) e.despawn = true;
  steps(world, 2);
  assert.ok(!world.zm.over, '最終 Boss 還沒出來、還沒打倒');
  steps(world, (BOSS.delay + 0.5) * SIM_HZ);
  const boss = world.byId.get(world.zm.bossId);
  assert.equal(boss.type, 'mistmother');
  for (const e of world.entities) if (e.horde && e !== boss) e.despawn = true;
  dealDamage(world, boss, boss.hp + 1, p, { name: '測試', rarity: 'common' });
  steps(world, 2);
  assert.ok(world.zm.over && world.zm.over.won);
  assert.match(p.result.title, /撐過了/);
});

test('連線：殭屍模式一定是合作；帶來的裝備不算；回合、分數、神秘箱送給加入的人（轉完才知道是什麼槍）', () => {
  const h = new GameHost({ seed: 77, code: '123456', map: 'asylum', mode: 'ffa' });
  assert.equal(h.mode, 'coop');
  assert.equal(h.world.coop, true);
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明', loadout: { weapons: [{ id: 'rifle_mil' }, null], melee: null, armor: null, helmet: null, backpack: null, inv: [], secure: [] } }));
  const w = msgs.find((m) => m.t === 'w');
  assert.equal(w.mapId, 'asylum');
  const me = h.world.byId.get(w.id);
  assert.equal(me.weapons[1].id, 'pistol_old');
  assert.equal(me.weapons[0], null);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  assert.ok(mirror.zm, '鏡像世界也是殭屍模式');
  h.world.zm.timer = 0.05;
  for (let i = 0; i < 10; i++) h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.round, 1);
  assert.equal(mirror.zm.state, 'active');
  assert.equal(mirror.player.pts, ZM.startPoints);
  // 神秘箱：轉動中不送轉到什麼
  h.world.zm.box.roll = { t: 1, owner: me.id, teddy: false, weapon: 'rifle_mil' };
  h.tick();
  assert.equal(msgs.at(-1).zm.b[4], '');
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.box.roll.weapon, null);
  h.world.zm.box.roll.t = ZM.boxRoll + 0.5;
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.box.roll.weapon, 'rifle_mil');
  // 結束之後不讓人加入，幾秒後開新的一場
  dealDamage(h.world, me, 1e6, { id: -5, kind: 'npc', name: '霧屍', x: me.x, y: me.y }, { name: '霧屍的撲咬', rarity: 'common' });
  h.tick();
  assert.ok(h.world.zm.over);
  const late = [];
  const s2 = h.connect((t) => late.push(JSON.parse(t)), () => {});
  h.message(s2, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '晚到' }));
  assert.match(late.find((m) => m.t === 'x').text, /結束/);
  const no = h.raidNo;
  for (let i = 0; i < (NEXT_RAID_DELAY + 1) * SIM_HZ && h.raidNo === no; i++) h.tick();
  assert.equal(h.raidNo, no + 1, '開了新的一場');
  assert.ok(h.world.zm && h.world.zm.round === 0);
});

test('連線：殭屍模式最多 4 個人', () => {
  const h = new GameHost({ seed: 78, code: '123456', map: 'asylum' });
  const join = (name) => {
    const box = [];
    const s = h.connect((t) => box.push(JSON.parse(t)), () => {});
    h.message(s, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name }));
    return box;
  };
  for (let i = 0; i < 4; i++) assert.ok(join(`P${i}`).some((m) => m.t === 'w'));
  const fifth = join('第五個');
  assert.match(fifth.find((m) => m.t === 'x').text, /最多 4 人/);
  assert.equal(h.world.players.length, 4);
});

test('殭屍模式的事件照表檢查（加入的那一邊）', () => {
  const out = cleanEvents([
    { type: 'zround', round: 3 },
    { type: 'zpts', id: 4, n: -950 },
    { type: 'zpts', id: 4, n: 'x' },
    { type: 'zboard', x: 30, y: 40, n: 5, fix: true },
    { type: 'zgun', id: 4, weapon: 'nope' },
    { type: 'zdoor', door: 'A', x: 30, y: 40, area: '<b>病房區</b>', by: 4 },
    { type: 'zbox', x: 1, y: 2, open: true },
  ], 96, 76);
  assert.deepEqual(out.map((e) => e.type), ['zround', 'zpts', 'zpts', 'zboard', 'zgun', 'zdoor', 'zbox']);
  assert.equal(out[4].weapon, undefined, '不認得的東西：不寫是什麼（介面就不跳提示）');
  assert.equal(out[1].n, -950);
  assert.equal(out[2].n, 0);
});
