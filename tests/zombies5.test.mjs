import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { openBuyDoor, pickType, TURRET, turretDamage, ZM } from '../src/sim/zombies.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { BUY_DOORS, ASYLUM_SPAWNS, TURRET_SPOT, TURRET_PRICE } from '../src/data/asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { Rng } from '../src/sim/rng.js';
import { ENEMIES } from '../src/data/enemies.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 殭屍模式 0.34：重屍、跳屍、纏人屍、機槍塔、子彈穿過隊友、死了看隊友

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9; // 一直停在第 1 回合之前：不會自己出殭屍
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
function lobby(world, p = world.player, i = 0) {
  const s = ASYLUM_SPAWNS[i];
  stand(p, s, { x: s.x + 1, y: s.y });
}
// 直接放一隻已經爬進來的殭屍（不跑出生、爬窗戶）
function spawnAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 1000, maxHp: 1000, lastHp: 1000, dmg: 20, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = extra.speed ?? 0;
  return e;
}

test('新的殭屍：跳屍第 7、纏人屍第 11（只有合作）、重屍第 12 回合開始', () => {
  const rng = new Rng(5);
  const seen = (r, coop) => {
    const s = new Set();
    for (let i = 0; i < 20000; i++) s.add(pickType(rng, r, coop));
    return s;
  };
  assert.ok(!seen(6, true).has('jumper'));
  assert.ok(seen(7, false).has('jumper'));
  const r10 = seen(10, true);
  assert.ok(!r10.has('grabber') && !r10.has('tank'));
  const solo = seen(30, false);
  assert.ok(!solo.has('grabber'), '單人不會有纏人屍');
  assert.ok(solo.has('tank'));
  const coop = seen(30, true);
  for (const t of ['grabber', 'tank', 'jumper']) assert.ok(coop.has(t), t);
  for (const t of ['tank', 'jumper', 'grabber']) assert.ok(ENEMIES[t].horde && ENEMIES[t].desc);
});

test('重屍：拆窗戶一次拆兩片；打一下把人推開', () => {
  const world = calm();
  const w = world.zm.windows[0];
  const e = spawnAt(world, 'tank', w.ax, w.ay, { zstate: 'tear', win: w.i, tearT: 0, climbT: 0 });
  for (let i = 0; i < 4 * SIM_HZ && boardsAt(world.map.getBlock(w.x, w.y)) === 6; i++) steps(world, 1);
  assert.equal(boardsAt(world.map.getBlock(w.x, w.y)), 4, '一次兩片');
  // 推開：站在牠面前
  e.despawn = true;
  const p = world.player;
  lobby(world);
  const t = spawnAt(world, 'tank', p.x + 1, p.y, { dmg: 55 });
  const x0 = p.x;
  let hit = false;
  for (let i = 0; i < 3 * SIM_HZ && !hit; i++) {
    steps(world, 1);
    hit = world.events.some((ev) => ev.type === 'bite' && ev.id === t.id && ev.hit);
  }
  assert.ok(hit, '打到了');
  assert.equal(p.hp, 100 - 55);
  assert.ok(p.x < x0 - 1, `被推開了（${(x0 - p.x).toFixed(2)} 格）`);
});

test('跳屍：5 格外先蹲低再撲過來，撲中扣 35；在牠蹲低的時候往旁邊跑就閃得掉', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  const j = spawnAt(world, 'jumper', p.x + 5, p.y);
  let leapAt = -1;
  let hit = false;
  for (let i = 0; i < 3 * SIM_HZ && !hit; i++) {
    steps(world, 1);
    if (leapAt < 0 && world.events.some((ev) => ev.type === 'zleap' && ev.id === j.id)) leapAt = i;
    hit = world.events.some((ev) => ev.type === 'bite' && ev.id === j.id && ev.hit);
  }
  assert.ok(leapAt >= 0, '蹲低了');
  assert.ok(hit, '撲中了');
  assert.equal(p.hp, 100 - ENEMIES.jumper.leap.damage);
  assert.ok(Math.hypot(j.x - p.x, j.y - p.y) < 1.2, '撲到面前');
  // 閃開：一看到牠蹲低就往旁邊跑
  const w2 = calm(6);
  const q = w2.player;
  lobby(w2);
  const j2 = spawnAt(w2, 'jumper', q.x + 5, q.y);
  let saw = false;
  let bit = false;
  for (let i = 0; i < 2 * SIM_HZ; i++) {
    steps(w2, 1, saw ? { moveY: -1, sprint: true } : {});
    if (w2.events.some((ev) => ev.type === 'zleap' && ev.id === j2.id)) saw = true;
    if (w2.events.some((ev) => ev.type === 'bite' && ev.id === j2.id && ev.hit)) bit = true;
  }
  assert.ok(saw);
  assert.ok(!bit, '閃掉了');
  assert.equal(q.hp, 100);
});

test('纏人屍（合作）：抓住的人不能動、不能開槍、一直扣血；隊友隔著他開槍把牠打死就放開，多拿 100 分', () => {
  const world = calm();
  world.coop = true;
  const a = world.player;
  const b = addPlayer(world, { name: 'B' });
  lobby(world, a, 0);
  const g = spawnAt(world, 'grabber', a.x + 0.95, a.y);
  // B 站在 A 的正後面（西邊 3 格），面向東：子彈要穿過 A 才打得到纏人屍
  b.x = b.px = a.x - 3;
  b.y = b.py = a.y;
  b.angle = 0;
  const idle = () => new Map([[a.id, { ...emptyInput(), aimX: a.x + 3, aimY: a.y }], [b.id, { ...emptyInput(), aimX: b.x + 6, aimY: b.y }]]);
  for (let i = 0; i < 2 * SIM_HZ && !a.pinned; i++) stepWorldMulti(world, idle());
  assert.ok(a.pinned, '抓住了');
  assert.equal(a.pinned.by, g.id);
  assert.ok(world.events.some((ev) => ev.type === 'zgrab' && ev.id === a.id));
  // 不能動、不能開槍
  const x0 = a.x;
  const mag = a.weapons[a.slot].mag;
  const hp0 = a.hp;
  for (let i = 0; i < SIM_HZ + 6; i++) stepWorldMulti(world, new Map([[a.id, { ...emptyInput(), moveX: -1, moveY: 1, fireHeld: true, firePressed: true, aimX: a.x + 3, aimY: a.y }], [b.id, emptyInput()]]));
  assert.ok(Math.abs(a.x - x0) < 1e-6, '動不了');
  assert.equal(a.weapons[a.slot].mag, mag, '開不了槍');
  assert.ok(a.hp <= hp0 - ENEMIES.grabber.grab.dps * 0.9, `一直扣血（${hp0} → ${a.hp}）`);
  // B 開槍：子彈穿過 A（隊友），打死纏人屍
  g.hp = 10;
  const pts = b.pts;
  for (let i = 0; i < 2 * SIM_HZ && !g.dead; i++) stepWorldMulti(world, new Map([[a.id, emptyInput()], [b.id, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: g.x, aimY: g.y }]]));
  assert.ok(g.dead, '打死了');
  stepWorldMulti(world, idle());
  assert.ok(!a.pinned, '放開了');
  assert.ok(b.pts - pts >= ZM.kill + ZM.rescue, `救人加分（${b.pts - pts}）`);
  // 放開了：A 又可以動
  const x1 = a.x;
  for (let i = 0; i < 20; i++) stepWorldMulti(world, new Map([[a.id, { ...emptyInput(), moveX: -1, aimX: a.x + 3, aimY: a.y }], [b.id, emptyInput()]]));
  assert.ok(a.x < x1 - 0.3);
});

test('纏人屍：丟誘餌娃娃，牠會放開抓著的人跑過去', () => {
  const world = calm();
  world.coop = true;
  const a = world.player;
  const b = addPlayer(world, { name: 'B' });
  lobby(world, a, 0);
  b.x = b.px = a.x - 3;
  b.y = b.py = a.y;
  const g = spawnAt(world, 'grabber', a.x + 0.95, a.y, { speed: 2 });
  const idle = () => new Map([[a.id, { ...emptyInput(), aimX: a.x + 3, aimY: a.y }], [b.id, { ...emptyInput(), aimX: b.x, aimY: b.y + 5 }]]);
  for (let i = 0; i < 2 * SIM_HZ && !a.pinned; i++) stepWorldMulti(world, idle());
  assert.ok(a.pinned, '抓住了');
  // B 往南邊丟一個誘餌娃娃
  b.hasDecoy = true;
  b.inv.push({ uid: world.nextUid++, id: 'throw_decoy', n: 1 });
  stepWorldMulti(world, new Map([[a.id, emptyInput()], [b.id, { ...emptyInput(), throw: 'decoy', aimX: b.x, aimY: b.y + 6 }]]));
  for (let i = 0; i < 2 * SIM_HZ && a.pinned; i++) stepWorldMulti(world, idle());
  assert.ok(!a.pinned, '放開了');
  assert.ok(!g.grab);
});

test('纏人屍：旁邊沒有隊友能來救（單人）就不抓，只是一般的咬', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  spawnAt(world, 'grabber', p.x + 0.95, p.y);
  for (let i = 0; i < 3 * SIM_HZ; i++) steps(world, 1);
  assert.ok(!p.pinned);
  assert.ok(p.hp < 100, '有被咬');
});

test('機槍塔：在車庫院子的機槍塔箱買（3000 分，每個人最多一座），按 B 放下，自動打死殭屍，分數算你的，不會自己收掉', () => {
  const world = calm();
  const p = world.player;
  p.pts = 5000;
  assert.equal(world.map.getBlock(TURRET_SPOT.x, TURRET_SPOT.y), B.TURRETBOX);
  beside(world, p, TURRET_SPOT);
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'zturret');
  assert.equal(t.price, TURRET_PRICE);
  pressE(world);
  assert.equal(p.zturret, 1);
  assert.equal(p.pts, 5000 - TURRET_PRICE);
  pressE(world);
  assert.equal(p.pts, 5000 - TURRET_PRICE, '身上已經有一座：不能再買');
  // 放在大廳
  lobby(world);
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets.length, 1);
  assert.equal(p.zturret, 0);
  // 前面三隻殭屍
  const zs = [0, 1, 2].map((i) => spawnAt(world, 'zombie', p.x + 6, p.y - 1 + i, { hp: 200, maxHp: 200, lastHp: 200 }));
  const pts = p.pts;
  for (let i = 0; i < 12 * SIM_HZ && zs.some((z) => !z.dead); i++) steps(world, 1); // 0.47：買來是 Lv1（火力大約原本的三成）
  assert.ok(zs.every((z) => z.dead), '機槍塔打死了');
  assert.ok(p.pts - pts >= 3 * ZM.kill, '分數算放的人的');
  assert.ok(p.zkills >= 3);
  for (let i = 0; i < 70 * SIM_HZ; i++) steps(world, 1);
  assert.equal(world.zm.turrets.length, 1, '沒有時間限制');
  assert.ok(turretDamage(30) > turretDamage(1), '傷害跟著回合變強');
});

test('機槍塔：牆裡面放不下', () => {
  const world = calm();
  const p = world.player;
  p.zturret = 1;
  // 站在大廳西邊的牆旁邊，面向牆
  const s = ASYLUM_SPAWNS[0];
  let x = s.x;
  while (!world.map.isSolid(x - 1, s.y)) x--;
  stand(p, { x, y: s.y }, { x: x - 1, y: s.y });
  steps(world, 1, { placePressed: true, aimX: p.x - 3, aimY: p.y });
  assert.equal(world.zm.turrets.length, 0);
  assert.equal(p.zturret, 1);
});

test('連線：機槍塔、跳屍、被抓住、身上的機槍塔送給加入的人；死了可以看隊友', () => {
  const h = new GameHost({ seed: 81, code: '123456', map: 'asylum' });
  const msgs = [[], []];
  const sess = [0, 1].map((k) => h.connect((t) => msgs[k].push(JSON.parse(t)), () => {}));
  sess.forEach((s, k) => h.message(s, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: k ? '小華' : '小明' })));
  const w = msgs[0].find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mate = h.world.players.find((q) => q !== me);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  me.zturret = 1;
  h.world.zm.turrets.push({ id: 1, owner: mate.id, x: me.x + 1, y: me.y, angle: 0.5, hp: TURRET.hp * 0.5, broken: false, cd: 0 });
  const j = spawnAt(h.world, 'jumper', me.x + 2, me.y);
  j.leapS = { phase: 'windup', t: 0, id: me.id, left: 3 };
  mate.pinned = { by: 999 };
  h.tick();
  applySnapshot(mirror, msgs[0].at(-1));
  assert.equal(mirror.player.zturret, 1);
  assert.equal(mirror.zm.turrets.length, 1);
  assert.ok(Math.abs(mirror.zm.turrets[0].angle - h.world.zm.turrets[0].angle) < 0.01, '方向（已經轉向跳屍）');
  assert.ok(Math.abs(mirror.zm.turrets[0].hp - TURRET.hp * 0.5) < TURRET.hp * 0.02, '剩一半血');
  assert.equal(mirror.zm.turrets[0].broken, false);
  assert.equal(mirror.byId.get(j.id)?.leapS?.phase, 'windup');
  // 死了：房主讓他看隊友
  me.dead = true;
  h.message(sess[0], JSON.stringify({ t: 'watch', dir: 0 }));
  h.tick();
  applySnapshot(mirror, msgs[0].at(-1));
  assert.equal(mirror.watch?.id, mate.id, '看隊友');
  // 壞掉的機槍塔資料不會讓加入的人當掉
  applySnapshot(mirror, { t: 's', k: 1, tm: 1, e: [], b: [], c: [], ev: [], zm: { tu: [['x', 1, 2], [3, NaN, 1], 'x', [4, 1e9, -5, 'a', 999, 'b']] }, me: { zt: 'yes' } });
  assert.equal(mirror.zm.turrets.length, 1);
  assert.ok(mirror.zm.turrets[0].x <= mirror.map.w + 8 && mirror.zm.turrets[0].y >= -8, '位置限制在地圖範圍內');
  assert.equal(mirror.player.zturret, 0);
  const ev = cleanEvents([
    { type: 'zgrab', id: 2, by: 7, x: 1, y: 2 }, { type: 'zleap', id: 7, x: 'a', y: 2 },
    { type: 'zturret', id: 2, x: 3, y: 4 }, { type: 'zturretEnd', x: 3, y: 4 },
    { type: 'hit', id: 7, by: 2, damage: 30, x: 1, y: 1, tur: true },
  ], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zgrab', 'zturret', 'zturretEnd', 'hit']);
  assert.equal(ev[3].tur, true);
});
