import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stepWorld, emptyInput } from '../src/sim/world.js';
import { dealDamage } from '../src/sim/combat.js';
import { B } from '../src/sim/tiles.js';
import { ITEMS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { MAPS, MAP_IDS, cleanMapId } from '../src/data/maps.js';
import { PERKS } from '../src/data/asylum.js';
import { newProfile } from '../src/sim/profile.js';
import {
  TEST_ROOM, TEST_W, TEST_H, testPassword, generateTestRoom, createTestRoom, createTestZombies, testItems, giveItem, giveAmmoForGuns, clearBag, spawnTestEnemy, clearEnemies, restock,
  healTester, hurtTester, setInfiniteAmmo, respawnTester, TEST_ENEMIES, TEST_ZOMBIES, TEST_BOSSES, TEST_ZGUNS, zSkip, zBoss, zPerk, zTurret, zPap, zGun, zDrop, zPower,
} from '../src/sim/testroom.js';

// 0.50：測試房間（要密碼）：什麼東西都拿得到、什麼敵人都叫得出來、殭屍模式從第幾回合開始；只在這台電腦上跑，存檔不會變

const step = (world, n = 1, input = {}) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: world.player.x + 5, aimY: world.player.y, ...input });
};
const ITEM_CATS = ['weapon', 'melee', 'ammo', 'gear', 'med', 'throw', 'attachment', 'repair', 'valuable', 'material', 'key'];

test('測試房間的密碼：0617 才對，原始碼裡沒有寫出密碼', () => {
  assert.equal(testPassword('0617'), true);
  assert.equal(testPassword(' 0617 '), true, '前後的空白不算');
  for (const bad of ['', '0618', '617', '06170', '1234', 'O617', null, undefined, 617, 'x'.repeat(100)]) assert.equal(testPassword(bad), false, String(bad));
  for (const f of ['src/sim/testroom.js', 'src/main.js', 'src/ui/testpanel.js', 'index.html']) assert.ok(!fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').includes('0617'), `${f} 沒有寫出密碼`);
});

test('測試房間不在地圖清單裡：出發、輪流、地圖桌沒有它，連線收到的地圖 id 也變不成它', () => {
  assert.ok(!Object.hasOwn(MAPS, TEST_ROOM.id));
  assert.ok(!MAP_IDS.includes(TEST_ROOM.id));
  assert.equal(cleanMapId('testroom'), 'forest');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/<option value="testroom"/.test(html), '開房的地圖不能選測試房間');
});

test('測試房間的地圖：出生點、靶場、院子、小倉庫都走得到；上鎖的小房間要鑰匙；靶子 0～6 級各一個', () => {
  const gen = generateTestRoom();
  const map = gen.map;
  assert.equal(map.w, TEST_W);
  assert.equal(map.h, TEST_H);
  // 門算走得過去（按 E 打開），上鎖的門不算
  const pass = (x, y) => {
    const b = map.getBlock(x, y);
    return b === B.DOOR || !map.isSolid(x, y);
  };
  const seen = new Uint8Array(map.w * map.h);
  const sx = Math.floor(gen.spawn.x);
  const sy = Math.floor(gen.spawn.y);
  assert.ok(pass(sx, sy), '出生點不在牆裡');
  const todo = [[sx, sy]];
  seen[sy * map.w + sx] = 1;
  while (todo.length) {
    const [x, y] = todo.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!map.inBounds(nx, ny) || seen[ny * map.w + nx] || !pass(nx, ny)) continue;
      seen[ny * map.w + nx] = 1;
      todo.push([nx, ny]);
    }
  }
  const reach = (x, y) => seen[y * map.w + x] === 1;
  assert.ok(reach(48, 8), '靶場');
  assert.ok(reach(30, 38), '沙包圍起來的掩體');
  assert.ok(reach(55, 37), '小倉庫裡面');
  assert.ok(reach(10, 40), '院子西南角');
  assert.ok(!reach(23, 6), '上鎖的小房間（沒有鑰匙進不去）');
  assert.equal(gen.locks.length, 1);
  assert.equal(map.getBlock(gen.locks[0].x, gen.locks[0].y), B.LOCKED);
  assert.ok(Object.values(ITEMS).some((d) => d.cat === 'key' && d.lock === gen.locks[0].lock), '鑰匙拿得到');
  const world = createTestRoom(7);
  assert.deepEqual(world.targets.map((t) => (t.armor ? t.armor.cls : 0)), [0, 1, 2, 3, 4, 5, 6]);
  const kinds = new Set(world.containers.map((c) => c.kind));
  for (const k of ['crate', 'cabinet', 'medbox', 'gunbox', 'safe', 'stash']) assert.ok(kinds.has(k), `有 ${k}`);
  assert.equal(world.raid.extracts.length, 0, '沒有撤離點');
  assert.equal(world.mapDef.raidTime, Infinity, '沒有時間限制');
  step(world, 120);
  assert.equal(world.player.dead, false);
  assert.equal(world.player.result, null);
});

test('物品：每一種東西都拿得到（一整疊、槍的彈匣是滿的），背包滿了放在腳下；殭屍模式專用的拿不到', () => {
  const world = createTestRoom(3);
  const p = world.player;
  let count = 0;
  for (const cat of ITEM_CATS) {
    for (const d of testItems(cat)) {
      clearBag(p);
      const r = giveItem(world, p, d.id);
      assert.ok(r && !r.lost, d.id);
      const it = p.inv.find((s) => s.id === d.id);
      assert.ok(it, `${d.id} 在背包裡`);
      assert.equal(it.n, d.stack, `${d.id} 一整疊`);
      if (d.cat === 'weapon') assert.equal(it.mag, d.mag, `${d.id} 彈匣是滿的`);
      count++;
    }
  }
  const all = Object.values(ITEMS).filter((d) => !d.zombieOnly).length;
  assert.equal(count, all, '主遊戲的東西全部都在面板上');
  for (const d of Object.values(ITEMS).filter((x) => x.zombieOnly)) assert.equal(giveItem(world, p, d.id), null, d.id);
  assert.equal(giveItem(world, p, 'nope'), null);
  assert.equal(giveItem(world, p, '__proto__'), null);
  // 背包滿了：放在腳下
  clearBag(p);
  let dropped = null;
  for (let i = 0; i < 40 && !dropped; i++) {
    const r = giveItem(world, p, 'loot_goldbar');
    if (r.dropped) dropped = r;
  }
  assert.ok(dropped, '背包滿了');
  assert.ok(world.containers.some((c) => c.kind === 'pile' && c.items.some((s) => s.id === 'loot_goldbar')), '放在地上');
  clearBag(p);
  assert.ok(giveAmmoForGuns(world, p) >= 1, '身上的槍補子彈');
});

test('敵人：每一種都叫得出來（在面前），無敵時打不死，站著不動的不會動；清掉之後屍體也沒了', () => {
  const world = createTestRoom(5);
  const p = world.player;
  world.test.god = true;
  const made = TEST_ENEMIES.map((t) => spawnTestEnemy(world, p, t));
  assert.equal(TEST_ENEMIES.length, Object.values(ENEMIES).filter((d) => !d.horde && !d.civ && !d.passenger).length, '平民只有搶劫模式有（0.66）；火車模式的乘客也不算（0.94）');
  made.forEach((e, i) => {
    assert.ok(e, TEST_ENEMIES[i]);
    assert.equal(e.type, TEST_ENEMIES[i]);
    assert.ok(!world.map.isSolid(Math.floor(e.x), Math.floor(e.y)), `${e.type} 不在牆裡`);
  });
  assert.equal(spawnTestEnemy(world, p, 'runner'), null, '殭屍模式的殭屍在一般的測試房間叫不出來');
  assert.equal(spawnTestEnemy(world, p, 'constructor'), null);
  let hits = 0;
  for (let i = 0; i < 60 * 15; i++) {
    step(world);
    hits += world.events.filter((ev) => ev.type === 'hit' && ev.id === p.id).length;
    world.events.length = 0;
  }
  assert.ok(hits > 5, `敵人真的有打到（${hits} 下）`);
  assert.equal(p.hp, p.maxHp, '無敵：不扣血');
  assert.equal(p.dead, false);
  assert.equal(p.bleeding, false);
  // 站著不動（先清掉前面叫出來的：0.58 的下水道怪物會咬傭兵、把他撞開）
  clearEnemies(world);
  world.test.frozen = true;
  const still = spawnTestEnemy(world, p, 'merc');
  const at = { x: still.x, y: still.y };
  step(world, 60 * 3);
  assert.deepEqual({ x: still.x, y: still.y }, at, '站著不動');
  dealDamage(world, still, 1000, p, ITEMS.rifle_ar);
  assert.equal(still.dead, true, '一樣打得死');
  assert.ok(world.containers.some((c) => c.kind === 'corpse'), '有屍體');
  clearEnemies(world);
  assert.equal(world.entities.filter((e) => e.kind === 'npc').length, 0);
  assert.equal(world.containers.filter((c) => c.kind === 'corpse' || c.kind === 'pile').length, 0);
  assert.ok(world.entities.includes(p), '自己還在');
  assert.equal(world.targets.every((t) => world.entities.includes(t)), true, '靶子還在');
  step(world, 60);
  assert.ok(restock(world) >= 10, '箱子重新裝滿');
});

test('無敵關掉會扣血；回滿、受傷的按鈕；子彈無限', () => {
  const world = createTestRoom(9);
  const p = world.player;
  dealDamage(world, p, 30, { id: -1, kind: 'npc', name: '測試', x: p.x + 3, y: p.y }, ITEMS.rifle_ar);
  assert.equal(p.hp, p.maxHp - 30);
  hurtTester(world, p, 'bleed');
  hurtTester(world, p, 'leg');
  hurtTester(world, p, 'arm');
  hurtTester(world, p, 'blind');
  assert.equal(p.bleeding, true);
  assert.deepEqual(p.fracture, { leg: true, arm: true });
  assert.ok(p.blind);
  for (let i = 0; i < 10; i++) hurtTester(world, p, 'hp');
  assert.equal(p.hp, 1, '扣血不會扣死');
  healTester(world, p);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.bleeding, false);
  assert.equal(p.fracture, null);
  assert.equal(p.blind, null);
  setInfiniteAmmo(world, true);
  assert.equal(p.infiniteAmmo, true);
  clearBag(p);
  const gun = p.weapons.find(Boolean);
  if (gun) {
    gun.mag = 0;
    p.slot = p.weapons.indexOf(gun);
    step(world, 1, { reloadPressed: true });
    step(world, 60 * 6);
    assert.ok(gun.mag > 0, '沒有子彈也換得了彈');
  }
  setInfiniteAmmo(world, false);
  assert.ok(!p.infiniteAmmo);
});

test('死了在出生點重來：帶進來的裝備，屍體留在原地；存檔的裝備不會被動到', () => {
  const profile = newProfile();
  const before = JSON.stringify(profile);
  const world = createTestRoom(11, { loadout: profile.loadout, upgrades: profile.upgrades });
  const p = world.player;
  giveItem(world, p, 'loot_goldbar');
  p.x = p.px = 30;
  p.y = p.py = 30;
  dealDamage(world, p, 1000, { id: -1, kind: 'npc', name: '測試', x: p.x + 3, y: p.y }, ITEMS.rifle_ar);
  assert.equal(p.dead, true);
  const q = respawnTester(world, { loadout: profile.loadout, upgrades: profile.upgrades });
  assert.notEqual(q, p);
  assert.equal(world.player, q);
  assert.deepEqual(world.players, [q]);
  assert.equal(q.dead, false);
  assert.deepEqual({ x: q.x, y: q.y }, world.spawn);
  assert.equal(q.color, p.color, '同一個顏色');
  assert.ok(world.entities.includes(p), '屍體還在');
  assert.ok(world.containers.some((c) => c.kind === 'corpse' && c.items.some((s) => s.id === 'loot_goldbar')), '屍體上的東西撿得回來');
  assert.ok(!q.inv.some((s) => s.id === 'loot_goldbar'), '重來的是帶進來的裝備');
  step(world, 60);
  clearEnemies(world);
  assert.ok(!world.entities.includes(p), '清掉的時候舊的屍體也清掉');
  assert.equal(JSON.stringify(profile), before, '存檔沒有被動到');
});

test('殭屍模式的測試：從第幾回合、幾分開始，門全開、有電；每一種殭屍、Boss 都叫得出來', () => {
  const world = createTestZombies(13, { round: 15, pts: 50000, doors: true, power: true });
  const p = world.player;
  world.test.god = true;
  assert.equal(p.pts, 50000);
  assert.ok(world.zm.doors.every(Boolean));
  assert.equal(world.zm.power, true);
  step(world, 2);
  assert.equal(world.zm.round, 15);
  assert.equal(world.zm.state, 'active');
  for (const t of TEST_ZOMBIES) {
    const e = spawnTestEnemy(world, p, t);
    assert.ok(e && e.horde, t);
    assert.ok(e.hp > 0 && Number.isFinite(e.speed), t);
  }
  assert.equal(spawnTestEnemy(world, p, 'butcher'), null, 'Boss 另外叫');
  step(world, 60 * 10);
  assert.equal(p.dead, false);
  assert.equal(p.downed ?? null, null);
  assert.ok(clearEnemies(world) > 0);
  step(world, 30);
  for (const type of TEST_BOSSES) {
    const w = createTestZombies(17, { round: 12, pts: 0, doors: true, power: true });
    w.test.god = true;
    step(w, 2);
    assert.equal(zBoss(w, type), null, type);
    assert.ok(zBoss(w, type), `${type}：第二隻叫不出來`);
    step(w, 3);
    assert.equal(w.zm.bossType, type, type);
    step(w, 60 * 4);
    assert.equal(w.player.dead, false, type);
  }
  assert.ok(zBoss(world, 'aiwang'), 'AI wang 要從加班回合叫');
  assert.ok(zBoss(world, 'zombie'), '不是 Boss');
});

test('殭屍模式的測試：跳回合、能力飲料（喝、吐掉）、機槍塔、強化、給槍、掉落道具、有電', () => {
  const world = createTestZombies(19, { round: 1, pts: 0 });
  const p = world.player;
  world.test.god = true;
  zSkip(world, 30);
  step(world, 2);
  assert.equal(world.zm.round, 30);
  for (const k of Object.keys(PERKS)) zPerk(world, p, k);
  assert.equal(p.perks.length, Object.keys(PERKS).length, '不限種數');
  assert.equal(p.maxHp, 250);
  zPerk(world, p, 'jug');
  assert.ok(!p.perks.includes('jug'));
  assert.equal(p.maxHp, 100);
  zPerk(world, p, 'nope');
  assert.equal(zTurret(p, 'flame', 4), null);
  assert.equal(p.zturret, 2);
  assert.equal(p.zturretLv, 4);
  assert.ok(zTurret(p, 'mg', 1), '身上已經有一座');
  for (const id of TEST_ZGUNS) zGun(world, p, id);
  zGun(world, p, 'zw_raygun');
  assert.equal(p.weapons[p.slot].id, 'zw_raygun');
  assert.equal(zPap(world, p), null);
  assert.equal(zPap(world, p), null);
  assert.ok(zPap(world, p), '最多強化兩次');
  for (const k of ['ammo', 'insta', 'double', 'nuke', 'carpenter']) zDrop(world, p, k);
  assert.equal(world.zm.drops.length, 5);
  world.zm.dark = 2;
  world.zm.power = false;
  zPower(world, p);
  assert.equal(world.zm.power, true);
  assert.equal(world.zm.dark, 0);
  step(world, 60 * 5);
  assert.equal(p.dead, false);
});

test('一般的世界沒有測試房間的開關；連線的房主不會開出測試房間', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('data-screen="testpw"'));
  assert.ok(html.includes('data-action="testQuit"'));
  const host = fs.readFileSync(new URL('../src/net/host.js', import.meta.url), 'utf8');
  assert.ok(!host.includes('testroom') && !host.includes('createTest'), 'host.js 不碰測試房間');
  const client = fs.readFileSync(new URL('../src/net/client.js', import.meta.url), 'utf8');
  assert.ok(!client.includes('testroom') && !client.includes('createTest'), 'client.js 不碰測試房間');
});

test('審查後：貼著牆、箱子叫敵人不會卡在牆裡；叫出來的 Boss 身上一定有針劑（開局時的額外掉落也照擲）', () => {
  const world = createTestRoom(21);
  const p = world.player;
  world.test.frozen = true;
  // 站在大廳北邊的箱子前面、面向箱子；站在西邊的牆邊、面向牆
  for (const [x, y, a] of [[5.5, 5.6, -Math.PI / 2], [4.5, 12.5, Math.PI], [25.5, 15.5, 0], [61.5, 41.5, Math.PI / 4]]) {
    p.x = p.px = x;
    p.y = p.py = y;
    p.angle = a;
    const e = spawnTestEnemy(world, p, 'merc');
    assert.ok(!world.map.isSolid(Math.floor(e.x), Math.floor(e.y)), `(${x}, ${y}) 叫出來的不在牆、箱子裡`);
  }
  p.x = p.px = 14.5;
  p.y = p.py = 12.5;
  p.angle = 0;
  const boss = spawnTestEnemy(world, p, 'boss');
  assert.ok(boss.carry.some((it) => ITEMS[it.id].cat === 'med' && it.id.startsWith('med_') && ITEMS[it.id].stim), 'Boss 身上一定有針劑');
  const uids = world.entities.flatMap((e) => [...(e.carry ?? []), ...(e.weapons ?? [])]).filter(Boolean).map((it) => it.uid);
  assert.equal(new Set(uids).size, uids.length, '物品編號沒有重複');
  assert.ok(uids.every((u) => u < world.nextUid), '物品編號照世界的往下編');
});

test('審查後：縫合怪裂開的碎塊還活著不能再叫 Boss；跳回合會把加班、特殊回合收掉；無敵時倒地也不會死', () => {
  const world = createTestZombies(23, { round: 12, pts: 0, doors: true, power: true });
  const p = world.player;
  world.test.god = true;
  step(world, 2);
  assert.equal(zBoss(world, 'stitch'), null);
  step(world, 3);
  const body = world.entities.find((e) => e.type === 'stitch' && !e.dead);
  assert.ok(body);
  // 在面前站著不動、剩 1 滴血：開一槍打死（死在遊戲的一步裡面才會裂開）
  Object.assign(body, { frozen: true, hp: 1, x: p.x + 2, y: p.y, px: p.x + 2, py: p.y });
  for (let i = 0; i < 60 && !body.dead; i++) step(world, 1, { fireHeld: true, firePressed: i % 10 === 0, aimX: body.x, aimY: body.y });
  assert.equal(body.dead, true);
  step(world, 2);
  assert.ok(world.entities.some((e) => e.type === 'stitchling' && !e.dead), '裂成碎塊');
  assert.ok(zBoss(world, 'giant'), '碎塊還活著：不能再叫');
  // 加班回合中跳回合
  world.zm.ot = { fake: true };
  world.zm.sp = 'fog';
  world.zm.dogRound = 3;
  zSkip(world, 20);
  assert.equal(world.zm.ot, null);
  assert.equal(world.zm.sp, null);
  assert.ok(world.zm.dogRound > 20, '下一個特殊回合排在後面');
  step(world, 2);
  assert.equal(world.zm.round, 20);
  // 倒地的時候開無敵：再被打也不會死；回滿會扶起來
  p.hp = 0;
  p.downed = { t: 20, revive: 0 };
  dealDamage(world, p, 50, { id: -1, kind: 'npc', name: '測試', x: p.x + 2, y: p.y }, ITEMS.rifle_ar);
  assert.equal(p.dead, false);
  healTester(world, p);
  assert.equal(p.downed, null);
  assert.equal(p.hp, p.maxHp);
});

test('審查後：測試房間裡改快捷欄不會存進存檔；加入連線的回應到了就不能進測試房間、殭屍模式', () => {
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(mode === 'test'\) \{\s*testQuick = cleanQuickbar\(bar\);[^}]*return;/, '測試房間：快捷欄只改這一次的');
  for (const fn of ['startTestRoom', 'startZombies']) {
    const body = main.slice(main.indexOf(`async function ${fn}(`), main.indexOf('\n}\n', main.indexOf(`async function ${fn}(`)));
    assert.match(body, /cancelPendingJoin\(\);\s*if \(net\) return;/, `${fn}：正在進連線的一局`);
    assert.match(body, /if \(net \|\| mode !== 'safe'\) return;/, `${fn}：存檔的時候狀態變了`);
  }
});
