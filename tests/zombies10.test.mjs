import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { openBuyDoor, pickType, TURRET, BOX_POOL, RAYGUN_CHANCE, rollBoxWeapon, zombieUse, updateZombieMode } from '../src/sim/zombies.js';
import { BUY_DOORS, ASYLUM_SPAWNS, TURRET_PRICE, TURRET_FIX } from '../src/data/asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { dealDamage } from '../src/sim/combat.js';
import { Rng } from '../src/sim/rng.js';
import { ENEMIES } from '../src/data/enemies.js';
import { nextSlot } from '../src/input.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 殭屍模式 0.42：機槍塔沒有時間限制但會被打壞（要修）、滾輪換武器、霧光槍 2%、隱形屍、勾人屍

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9; // 一直停在第 1 回合之前：不會自己出殭屍
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  return world;
}
function lobby(world, p = world.player, i = 0) {
  const s = ASYLUM_SPAWNS[i];
  p.x = p.px = s.x + 0.5;
  p.y = p.py = s.y + 0.5;
  p.angle = 0;
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 3, aimY: p.y + Math.sin(p.angle) * 3, ...input });
}
function pressE(world) {
  steps(world, 1, { interactPressed: true, interactHeld: true });
  steps(world, 1);
}
// 直接放一隻已經爬進來的殭屍
function spawnAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 1000, maxHp: 1000, lastHp: 1000, dmg: 20, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = extra.speed ?? 0;
  return e;
}
const HIT = { name: '測試', rarity: 'common' };

// ---------- 機槍塔 ----------

function withTurret(world, p = world.player) {
  lobby(world, p);
  p.zturret = 1;
  p.zturretHp = TURRET.hp;
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets.length, 1);
  return world.zm.turrets[0];
}

test('機槍塔：比最近的人還近的殭屍會打它，血扣光就壞掉（不會再開槍）；人比較近就打人', () => {
  const world = calm();
  const p = world.player;
  const k = withTurret(world);
  k.cd = 1e9; // 先不要開槍（看殭屍打它）
  // 人站在機槍塔後面 3 格：殭屍貼著機槍塔，先打機槍塔
  p.x = p.px = k.x - 3;
  const z = spawnAt(world, 'zombie', k.x + 0.9, k.y, { dmg: 40 });
  for (let i = 0; i < SIM_HZ * 3; i++) steps(world, 1);
  assert.ok(k.hp < TURRET.hp, '機槍塔被打');
  assert.ok(p.hp >= p.maxHp, '人沒被咬');
  assert.ok(world.events.some((e) => e.type === 'zturretHit') || k.hp < TURRET.hp);
  // 打到壞掉
  for (let i = 0; i < SIM_HZ * 60 && !k.broken; i++) steps(world, 1);
  assert.equal(k.broken, true, '壞掉了');
  assert.equal(k.hp, 0);
  assert.equal(world.zm.turrets.length, 1, '壞掉的還在原地（等人來修）');
  // 壞掉的不會開槍
  k.cd = 0;
  z.despawn = true;
  spawnAt(world, 'zombie', k.x + 5, k.y + 2, { speed: 0 });
  steps(world, 30);
  assert.equal(world.bullets.filter((b) => b.turret).length, 0, '壞掉的不開槍');
  // 人比機槍塔近：打人
  const world2 = calm();
  const k2 = withTurret(world2);
  k2.cd = 1e9;
  const p2 = world2.player;
  p2.x = p2.px = k2.x + 1.4;
  spawnAt(world2, 'zombie', k2.x + 2.2, k2.y, { dmg: 40 });
  for (let i = 0; i < SIM_HZ * 3; i++) steps(world2, 1);
  assert.equal(k2.hp, TURRET.hp, '機槍塔沒事');
  assert.ok(p2.hp < p2.maxHp, '人被咬');
});

test('機槍塔：壞了按 E 修理（1000 分，誰修都可以）；分數不夠不能修；修好血全滿、繼續打', () => {
  const world = calm();
  const p = world.player;
  const k = withTurret(world);
  Object.assign(k, { hp: 0, broken: true });
  p.x = p.px = k.x - 1;
  p.angle = 0;
  const t = findInteractable(world, p);
  assert.equal(t?.kind, 'zfix');
  assert.equal(t.price, TURRET_FIX);
  p.pts = TURRET_FIX - 1;
  pressE(world);
  assert.equal(k.broken, true, '分數不夠');
  // 隊友修
  const mate = addPlayer(world, '小華');
  mate.x = mate.px = k.x + 1;
  mate.y = mate.py = k.y;
  mate.angle = Math.PI;
  mate.pts = 5000;
  stepWorldMulti(world, new Map([[p.id, emptyInput()], [mate.id, { ...emptyInput(), interactPressed: true, aimX: k.x, aimY: k.y }]]));
  assert.equal(k.broken, false, '隊友修好了');
  assert.equal(k.hp, TURRET.hp);
  assert.equal(mate.pts, 5000 - TURRET_FIX);
  assert.equal(k.owner, p.id, '還是放的人的');
  assert.ok(world.events.some((e) => e.type === 'zturretFix' && e.id === mate.id));
});

test('機槍塔：站在旁邊按 B 收回來（血不會回）；壞掉的不能收；場上有一座就不能再買', () => {
  const world = calm();
  const p = world.player;
  const k = withTurret(world);
  k.hp = 500;
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets.length, 0, '收回來了');
  assert.equal(p.zturret, 1);
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets.length, 1, '再放下');
  assert.equal(world.zm.turrets[0].hp, 500, '血不會因為收起來就回滿');
  // 壞掉的不能收
  Object.assign(world.zm.turrets[0], { hp: 0, broken: true });
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets.length, 1);
  assert.equal(p.zturret, 0);
  // 不能再買（直接呼叫購買，不用走到機槍塔箱）
  p.pts = 10000;
  const before = p.pts;
  zombieUse(world, p, { kind: 'zturret', x: 0, y: 0, price: TURRET_PRICE });
  assert.equal(p.pts, before, '場上已經有一座：不能再買');
  assert.equal(TURRET_PRICE, 3000);
  assert.equal(TURRET_FIX, 1000);
});

test('機槍塔：爆屍在旁邊爆炸也會炸壞它', () => {
  const world = calm();
  const p = world.player;
  const k = withTurret(world);
  k.cd = 1e9;
  p.x = p.px = k.x - 6;
  const b = spawnAt(world, 'bloater', k.x + 1, k.y, { hp: 10, maxHp: 10, lastHp: 10 });
  const ev0 = world.events.length;
  dealDamage(world, b, 100, p, HIT);
  updateZombieMode(world, 1 / SIM_HZ, ev0);
  assert.ok(b.dead);
  assert.ok(k.hp < TURRET.hp - ENEMIES.bloater.explode.damage, '被炸到');
});

test('連線：機槍塔的血、壞了沒送給加入的人；打壞、修好、被打的事件檢查過才用', () => {
  const h = new GameHost({ seed: 81, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  h.world.zm.turrets.push({ id: 1, owner: me.id, x: me.x + 1, y: me.y, angle: 0, hp: 0, broken: true, cd: 0 });
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.turrets[0].broken, true);
  assert.equal(mirror.zm.turrets[0].hp, 0);
  mirror.player.x = me.x;
  mirror.player.y = me.y;
  mirror.player.angle = 0;
  assert.equal(findInteractable(mirror, mirror.player)?.kind, 'zfix', '加入的人也看得到「E 修理」');
  const ev = cleanEvents([
    { type: 'zturretHit', x: 1, y: 2 }, { type: 'zturretBreak', id: 3, x: 1, y: 2 }, { type: 'zturretFix', id: 3, x: 'a', y: 2 },
  ], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zturretHit', 'zturretBreak']);
});

// ---------- 滾輪換武器 ----------

test('滾輪換武器：往下捲換下一把、往上捲換上一把，跳過空的格子', () => {
  const has = (list) => (s) => list.includes(s);
  assert.equal(nextSlot(0, 1, has([0, 1, 2])), 1);
  assert.equal(nextSlot(1, 1, has([0, 1, 2])), 2);
  assert.equal(nextSlot(2, 1, has([0, 1, 2])), 0, '轉一圈回到主武器');
  assert.equal(nextSlot(0, -1, has([0, 1, 2])), 2);
  assert.equal(nextSlot(1, 1, has([1, 2])), 2);
  assert.equal(nextSlot(2, 1, has([1, 2])), 1, '沒有主武器：跳過');
  assert.equal(nextSlot(1, -1, has([1, 2])), 2);
  assert.equal(nextSlot(1, 1, has([1])), 1, '只有一把：還是那把');
  // 兩個模式都一樣：遊戲裡收到的就是一般的換武器（slot）
  const world = calm();
  const p = world.player;
  assert.ok(p.weapons[1] && p.melee);
  p.slot = 1;
  steps(world, 1, { slot: nextSlot(p.slot, 1, (s) => Boolean(s === 2 ? p.melee : p.weapons[s])) });
  assert.equal(p.slot, 2, '殭屍模式：換成刀');
  const raid = createWorld(7);
  const q = raid.player;
  const from = q.slot;
  const to = nextSlot(from, 1, (s) => Boolean(s === 2 ? q.melee : q.weapons[s]));
  stepWorld(raid, { ...emptyInput(), slot: to, aimX: q.x + 1, aimY: q.y });
  assert.equal(q.slot, to, '一般模式也一樣');
});

// ---------- 霧光槍 ----------

test('神秘箱：霧光槍的機率是 2%', () => {
  const total = Object.values(BOX_POOL).reduce((s, w) => s + w, 0);
  assert.equal(RAYGUN_CHANCE, 0.02);
  assert.ok(Math.abs(BOX_POOL.zw_raygun / total - 0.02) < 0.0002, `${((BOX_POOL.zw_raygun / total) * 100).toFixed(3)}%`);
  const rng = new Rng(9);
  const p = { weapons: [null, null], inv: [] };
  let n = 0;
  const N = 60000;
  for (let i = 0; i < N; i++) if (rollBoxWeapon(rng, p) === 'zw_raygun') n++;
  assert.ok(n / N > 0.017 && n / N < 0.023, `抽到 ${((n / N) * 100).toFixed(2)}%`);
});

// ---------- 隱形屍 ----------

test('隱形屍：第 8 回合開始出現；平常看不見，被打到之後 1.5 秒、撲咬的時候現形', () => {
  const rng = new Rng(3);
  const seen = (r) => {
    const s = new Set();
    for (let i = 0; i < 20000; i++) s.add(pickType(rng, r, false));
    return s;
  };
  assert.ok(!seen(7).has('shade'));
  assert.ok(seen(8).has('shade'), '單人也有');
  const world = calm();
  const p = world.player;
  lobby(world);
  const z = spawnAt(world, 'shade', p.x + 8, p.y, { speed: 0 });
  steps(world, 1);
  assert.equal(z.cloaked, true, '看不見');
  dealDamage(world, z, 1, p, HIT);
  steps(world, 1);
  assert.equal(z.cloaked, false, '被打到：現形');
  steps(world, Math.ceil(SIM_HZ * (ENEMIES.shade.cloak.reveal + 0.2)));
  assert.equal(z.cloaked, true, '過一下又看不見了');
  // 撲咬的時候現形
  z.x = z.px = p.x + 0.9;
  z.speed = z.baseSpeed = 3;
  let bit = false;
  for (let i = 0; i < SIM_HZ * 2 && !bit; i++) {
    steps(world, 1);
    if (z.bite) bit = !z.cloaked;
  }
  assert.ok(bit, '撲咬：現形');
});

test('連線：隱形屍看不見、勾人屍的鉤子、被勾住的人送給加入的人', () => {
  const h = new GameHost({ seed: 81, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  me.angle = 0; // 面向東邊：牠們都在看得到的地方（看不到的不會送）
  const s = spawnAt(h.world, 'shade', me.x + 2, me.y - 1);
  s.cloaked = true;
  const g = spawnAt(h.world, 'snagger', me.x + 3, me.y);
  g.hook = { phase: 'pull', id: me.id, t: 0, hp0: g.hp };
  me.hooked = { by: g.id };
  const g2 = spawnAt(h.world, 'snagger', me.x + 4, me.y + 1);
  g2.hook = { phase: 'fly', x: me.x + 6, y: me.y + 2, t: 0, dx: 1, dy: 0, left: 9 };
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.byId.get(s.id)?.cloaked, true);
  assert.equal(mirror.byId.get(g.id)?.hook?.phase, 'pull');
  assert.equal(mirror.byId.get(g.id)?.hook?.id, me.id);
  assert.equal(mirror.byId.get(g2.id)?.hook?.phase, 'fly');
  assert.ok(Math.abs(mirror.byId.get(g2.id).hook.y - (me.y + 2)) < 0.01, '鉤子的位置');
  assert.ok(mirror.player.hooked, '自己被勾住（提示用）');
  // 壞掉的資料：當作沒有
  applySnapshot(mirror, { t: 's', k: 1, tm: 2, e: [{ i: g2.id, k: 'n', x: 1, y: 1, a: 0, t: 'snagger', hk: [2, 'x', null] }, { i: g.id, k: 'n', x: 1, y: 1, a: 0, t: 'snagger', hk: { a: 1 } }], b: [], c: [], ev: [] });
  assert.equal(mirror.byId.get(g2.id)?.hook, null);
  assert.equal(mirror.byId.get(g.id)?.hook, null);
  const ev = cleanEvents([{ type: 'zhook', id: 1, by: 2, x: 1, y: 2 }, { type: 'zhookW', id: 2, x: 1, y: 'q' }, { type: 'zhookFly', id: 2, x: 1, y: 1 }], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zhook', 'zhookFly']);
});

// ---------- 勾人屍 ----------

function snagScene() {
  const world = calm();
  const p = world.player;
  lobby(world);
  const g = spawnAt(world, 'snagger', p.x + 7, p.y, { speed: 0, hp: 300, maxHp: 300, lastHp: 300 });
  g.angle = Math.PI;
  return { world, p, g };
}

test('勾人屍：第 10 回合開始出現（單人也有）；舉手、丟鉤子、勾到人就拉過去（不能走），拉到身邊咬一口再放開', () => {
  const rng = new Rng(4);
  const seen = (r) => {
    const s = new Set();
    for (let i = 0; i < 20000; i++) s.add(pickType(rng, r, false));
    return s;
  };
  assert.ok(!seen(9).has('snagger'));
  assert.ok(seen(10).has('snagger'));
  const { world, p, g } = snagScene();
  const H = ENEMIES.snagger.hook;
  steps(world, 2);
  assert.equal(g.hook?.phase, 'windup', '舉手');
  assert.ok(world.events.some((e) => e.type === 'zhookW'));
  for (let i = 0; i < SIM_HZ * 2 && !p.hooked; i++) steps(world, 1);
  assert.ok(p.hooked, '勾到了');
  assert.equal(g.hook.phase, 'pull');
  const x0 = p.x;
  // 被勾住：往反方向走也走不動，被拉過去
  steps(world, 10, { moveX: 1 });
  assert.ok(p.x > x0 + 0.3, '被拉過去');
  const hp0 = p.hp;
  for (let i = 0; i < SIM_HZ * 3 && p.hooked; i++) steps(world, 1, { moveX: 1 });
  assert.ok(!p.hooked, '拉到身邊就放開');
  assert.ok(p.hp <= hp0 - H.damage + 1, '咬一口');
  assert.ok(g.hookReady > world.time, '要等一下才能再丟');
  // 放開之後可以走
  const x1 = p.x;
  steps(world, 20, { moveX: -1 });
  assert.ok(p.x < x1 - 0.3, '可以走了');
});

test('勾人屍：拉的時候打牠打夠痛（或打死）就鬆開；被勾住的人可以開槍', () => {
  const { world, p, g } = snagScene();
  for (let i = 0; i < SIM_HZ * 2 && !p.hooked; i++) steps(world, 1);
  assert.ok(p.hooked);
  // 被勾住也可以開槍
  p.angle = 0;
  const shots = world.events.filter((e) => e.type === 'muzzle' && e.id === p.id).length;
  steps(world, 1, { firePressed: true, fireHeld: true, aimX: g.x, aimY: g.y });
  assert.ok(world.events.filter((e) => e.type === 'muzzle' && e.id === p.id).length > shots || world.bullets.some((b) => b.shooter === p.id), '可以開槍');
  // 打牠打夠痛：鬆開
  dealDamage(world, g, g.maxHp * ENEMIES.snagger.hook.breakHp + 1, p, HIT);
  steps(world, 1);
  assert.ok(!p.hooked, '鬆開了');
  assert.ok(!g.hook);
  // 再勾一次，打死：鬆開
  g.hookReady = 0;
  g.hp = g.maxHp;
  p.x = p.px = g.x - 7;
  for (let i = 0; i < SIM_HZ * 3 && !p.hooked; i++) steps(world, 1);
  assert.ok(p.hooked);
  const ev0 = world.events.length;
  dealDamage(world, g, g.hp + 10, p, HIT);
  updateZombieMode(world, 1 / SIM_HZ, ev0);
  steps(world, 1);
  assert.ok(!p.hooked, '打死了就放開');
});

test('勾人屍：鉤子被牆擋住就勾不到；中間沒有東西擋才會丟', () => {
  const { world, p, g } = snagScene();
  // 中間放一道牆
  const wx = Math.floor(p.x) + 3;
  for (let y = Math.floor(p.y) - 2; y <= Math.floor(p.y) + 2; y++) world.map.setBlock(wx, y, 1);
  steps(world, SIM_HZ * 3);
  assert.ok(!p.hooked);
  assert.ok(!g.hook || g.hook.phase !== 'pull');
  // 舉手之後人躲到牆後面：鉤子打到牆
  for (let y = Math.floor(p.y) - 2; y <= Math.floor(p.y) + 2; y++) world.map.setBlock(wx, y, 0);
  for (let i = 0; i < SIM_HZ * 2 && g.hook?.phase !== 'windup'; i++) steps(world, 1);
  assert.equal(g.hook?.phase, 'windup');
  for (let y = Math.floor(p.y) - 2; y <= Math.floor(p.y) + 2; y++) world.map.setBlock(wx, y, 1);
  steps(world, SIM_HZ * 2);
  assert.ok(!p.hooked, '打到牆');
});

// ---------- 審查後補的 ----------

test('勾人屍：正在扶人的被勾走，倒地隊友的進度條歸零；纏人屍抓到一半人被勾走就不抓', () => {
  const { world, p, g } = snagScene();
  const mate = addPlayer(world, '小華');
  world.coop = true;
  mate.x = mate.px = p.x - 0.8;
  mate.y = mate.py = p.y;
  mate.downed = { t: 30, revive: 0 };
  mate.hp = 1;
  g.hookReady = 1e9; // 先扶一下
  const both = (inp) => stepWorldMulti(world, new Map([[p.id, { ...emptyInput(), interactHeld: true, aimX: p.x + 1, aimY: p.y, ...inp }], [mate.id, emptyInput()]]));
  for (let i = 0; i < 20; i++) both();
  assert.ok(mate.downed.revive > 0, '有在扶');
  g.hookReady = 0;
  for (let i = 0; i < SIM_HZ * 2 && !p.hooked; i++) both();
  assert.ok(p.hooked, '被勾走');
  both();
  assert.equal(p.reviving, null);
  assert.equal(mate.downed.revive, 0, '隊友的進度條歸零');
  // 纏人屍：抓到一半（準備動作），人被勾走 → 不抓
  const w2 = snagScene();
  const q = addPlayer(w2.world, '小美');
  q.x = q.px = w2.p.x - 4;
  q.y = q.py = w2.p.y + 2;
  const gr = spawnAt(w2.world, 'grabber', w2.p.x - 0.9, w2.p.y, { speed: 0 });
  gr.grabW = { t: ENEMIES.grabber.grab.windup - 0.001, id: w2.p.id }; // 下一步就抓下去（人還在身邊）
  w2.p.hooked = { by: w2.g.id };
  w2.g.hook = { phase: 'pull', id: w2.p.id, t: 0, hp0: w2.g.hp, stuck: 0 };
  for (let i = 0; i < 3; i++) stepWorldMulti(w2.world, new Map([[w2.p.id, emptyInput()], [q.id, emptyInput()]]));
  assert.ok(w2.p.hooked, '還被勾著');
  assert.ok(!w2.p.pinned, '不會同時被抓又被勾');
});

test('機槍塔：一直被打一直有火花（每 0.2 秒最多一次）；一隻殭屍一直打沒人顧的機槍塔，不會被當成卡住拿掉', () => {
  const world = calm();
  const p = world.player;
  const k = withTurret(world);
  k.cd = 1e9;
  p.x = p.px = k.x - 7;
  const z = spawnAt(world, 'zombie', k.x + 0.9, k.y, { dmg: 1 });
  const ev0 = world.events.length;
  for (let i = 0; i < SIM_HZ * 30; i++) steps(world, 1);
  const sparks = world.events.slice(ev0).filter((e) => e.type === 'zturretHit').length;
  assert.ok(sparks >= 10, `火花 ${sparks} 次`);
  assert.ok(!z.despawn && !z.dead, '還在打（不是卡住）');
  assert.ok(k.hp < TURRET.hp - 10);
});
