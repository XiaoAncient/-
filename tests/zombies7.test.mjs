import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { openBuyDoor, skipToRound, bossRound, bossHp, BOSS, BIG_BOSSES, FINAL_BOSS, updateZombieMode, ZM } from '../src/sim/zombies.js';
import { BUY_DOORS, ASYLUM_SPAWNS } from '../src/data/asylum.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { Rng } from '../src/sim/rng.js';
import { ENEMIES } from '../src/data/enemies.js';
import { dealDamage } from '../src/sim/combat.js';
import { spawnFire } from '../src/sim/throwables.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ, SIM_DT } from '../src/config.js';

// 殭屍模式 0.36：大 Boss（第 10、20、30、40 回合：巨屍、縫合怪、焚化爐屍、瘋院長，同一場不重複；第 50 回合霧之母）

const TEST_DEF = { name: '測試', rarity: 'common' };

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
function lobby(world) {
  const s = ASYLUM_SPAWNS[0];
  stand(world.player, s, { x: s.x + 1, y: s.y });
}
// 直接放一隻 Boss（當成這一回合的 Boss）
function bossAt(world, type, x, y, extra = {}) {
  const def = ENEMIES[type];
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, zboss: def.zboss, hp: 5000, maxHp: 5000, lastHp: 5000, dmg: def.attack.damage, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  if (def.fireImmune) Object.assign(e, { fireImmune: true, aflame: true });
  e.speed = e.baseSpeed = extra.speed ?? def.speed;
  world.zm.bossId = e.id;
  world.zm.bossType = type;
  world.zm.bossParts = [];
  return e;
}
// 在這一步裡打死（分數、Boss 倒下照常算）
function killNow(world, e, by) {
  const ev0 = world.events.length;
  dealDamage(world, e, e.hp + 1, by, TEST_DEF);
  updateZombieMode(world, SIM_DT, ev0);
}

test('大 Boss：第 10、20、30、40 回合四種各一次（每場順序不一樣），第 50 回合是霧之母；生命照回合、人數算', () => {
  for (const r of [10, 20, 30, 40]) assert.equal(bossRound(r), 'big');
  assert.equal(bossRound(50), 'final');
  const orders = new Set();
  for (let seed = 1; seed <= 8; seed++) {
    const world = calm(seed);
    const p = world.player;
    p.hp = p.maxHp = 1e9;
    const got = [];
    for (const r of [10, 20, 30, 40, 50]) {
      world.zm.timer = 0;
      skipToRound(world, r);
      steps(world, 1);
      got.push(world.zm.bossPending.type);
    }
    assert.deepEqual([...got.slice(0, 4)].sort(), [...BIG_BOSSES].sort(), '四種各一次');
    assert.equal(got[4], FINAL_BOSS);
    orders.add(got.slice(0, 4).join(','));
  }
  assert.ok(orders.size >= 2, '每場的順序不一樣');
  assert.ok(bossHp(10, 1, 'big') > bossHp(5, 1, 'mini') * 2);
  assert.ok(bossHp(50, 1, 'final') > bossHp(40, 1, 'big'));
});

test('打倒大 Boss：每個人 +1000、打死的人再 +500，掉彈藥補滿和另一個道具', () => {
  const world = calm();
  world.zm.state = 'active';
  const p = world.player;
  lobby(world);
  const b = bossAt(world, 'giant', p.x + 8, p.y, { speed: 0 });
  const pts = p.pts;
  killNow(world, b, p);
  assert.ok(world.events.some((ev) => ev.type === 'zbossDown' && ev.kind === 'giant'));
  assert.equal(p.pts - pts, ZM.hit + ZM.kill + BOSS.kill + BOSS.team);
  assert.equal(world.zm.drops.length, 2);
  assert.ok(world.zm.drops.some((d) => d.kind === 'ammo'));
  assert.ok(world.zm.drops.some((d) => ['insta', 'double', 'carpenter'].includes(d.kind)));
});

test('巨屍：靠近牠會跺地，地上先出現紅圈，時間到圈裡的人扣血、被震開', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1000;
  lobby(world);
  const b = bossAt(world, 'giant', p.x + 2.5, p.y, { speed: 0 });
  b.chargeReady = 1e9; // 只看跺地
  steps(world, 1);
  assert.ok(b.slamW, '準備跺地');
  assert.ok(world.events.some((ev) => ev.type === 'zslamW' && ev.id === b.id));
  const x0 = p.x;
  const hp0 = p.hp;
  for (let i = 0; i < (ENEMIES.giant.slam.windup + 0.1) * SIM_HZ && !world.events.some((ev) => ev.type === 'zslam'); i++) steps(world, 1);
  assert.ok(world.events.some((ev) => ev.type === 'zslam' && ev.id === b.id));
  assert.ok(p.hp < hp0 - ENEMIES.giant.slam.damage * 0.5 + 1, `扣血（${hp0} → ${p.hp}）`);
  assert.ok(p.x < x0 - 0.5, '被震開');
});

test('縫合怪：打死裂成 3 隻碎塊（血條加起來算），碎塊全部打死才算打倒', () => {
  const world = calm();
  world.zm.state = 'active';
  const p = world.player;
  lobby(world);
  const b = bossAt(world, 'stitch', p.x + 8, p.y, { speed: 0, maxHp: 8000, hp: 8000 });
  killNow(world, b, p);
  assert.ok(world.events.some((ev) => ev.type === 'zsplit'));
  assert.ok(!world.events.some((ev) => ev.type === 'zbossDown'), '還沒打倒');
  const parts = world.zm.bossParts.map((id) => world.byId.get(id));
  assert.equal(parts.length, ENEMIES.stitch.split.n);
  for (const q of parts) {
    assert.equal(q.type, 'stitchling');
    assert.equal(q.zboss, 'part');
    assert.equal(q.maxHp, 8000 * ENEMIES.stitch.split.hp);
  }
  steps(world, 1);
  assert.equal(world.zm.bossBar.type, 'stitch');
  assert.equal(world.zm.bossBar.max, 3 * 8000 * ENEMIES.stitch.split.hp);
  killNow(world, parts[0], p);
  killNow(world, parts[1], p);
  assert.ok(!world.events.some((ev) => ev.type === 'zbossDown'), '還有一隻');
  killNow(world, parts[2], p);
  assert.equal(world.events.filter((ev) => ev.type === 'zbossDown' && ev.kind === 'stitch').length, 1, '打倒了（只算一次）');
});

test('縫合怪：一顆手榴彈同時炸死 3 隻碎塊，也只算打倒一次', () => {
  const world = calm();
  world.zm.state = 'active';
  const p = world.player;
  lobby(world);
  const b = bossAt(world, 'stitch', p.x + 8, p.y, { speed: 0 });
  b.bossGroup = b.id;
  killNow(world, b, p);
  const parts = world.zm.bossParts.map((id) => world.byId.get(id));
  const pts = p.pts;
  const ev0 = world.events.length;
  for (const q of parts) dealDamage(world, q, q.hp + 1, p, TEST_DEF);
  updateZombieMode(world, SIM_DT, ev0);
  assert.equal(world.events.filter((ev) => ev.type === 'zbossDown').length, 1);
  assert.equal(p.pts - pts, 3 * (ZM.hit + ZM.kill) + BOSS.kill + BOSS.team);
  // 之後再有碎塊的死亡（不可能，但保險）也不會再算
  updateZombieMode(world, SIM_DT, ev0);
  assert.equal(world.events.filter((ev) => ev.type === 'zbossDown').length, 1);
});

test('焚化爐屍：走過的地方留下火、不怕火（別的殭屍會被燒），遠遠的會丟火彈', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  lobby(world);
  const b = bossAt(world, 'burner', p.x + 12, p.y);
  b.spitReady = 1e9; // 先只看火的痕跡
  for (let i = 0; i < 3 * SIM_HZ; i++) steps(world, 1);
  assert.ok(world.fires.some((f) => f.owner === b.id), '留下火');
  // 不怕火
  const hp = b.hp;
  spawnFire(world, b.x, b.y, { radius: 2, dur: 5, owner: -9 });
  b.speed = b.baseSpeed = 0;
  const z = addEntity(world, combatant(makeBeast('zombie', { x: b.x + 0.5, y: b.y, angle: 0 }, new Rng(2))));
  Object.assign(z, { horde: true, hp: 500, maxHp: 500, lastHp: 500, zstate: 'in', win: -1, groanT: 99, prog: { x: z.x, y: z.y, t: world.time }, speed: 0, baseSpeed: 0 });
  for (let i = 0; i < 2.5 * SIM_HZ; i++) steps(world, 1);
  assert.equal(b.hp, hp, '不怕火');
  assert.ok(z.hp < 500, '別的殭屍會被燒');
  // 火彈：落地燒起來
  b.spitReady = 0;
  b.x = b.px = p.x + 8;
  b.y = b.py = p.y;
  const before = world.fires.length;
  let fireball = false;
  for (let i = 0; i < 4 * SIM_HZ && !world.events.some((ev) => ev.type === 'ignite'); i++) {
    steps(world, 1);
    fireball ||= world.zm.spits.some((s) => s.fire);
  }
  assert.ok(fireball, '丟了火彈');
  assert.ok(world.events.some((ev) => ev.type === 'ignite'), '落地燒起來');
  assert.ok(world.fires.length >= Math.min(before, 9));
});

test('瘋院長：每隔一陣子消失在霧裡（跑得比較快），會叫跑屍', () => {
  const world = calm();
  world.zm.round = 20;
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  lobby(world);
  const b = bossAt(world, 'warden', p.x + 10, p.y);
  let vanished = false;
  let fast = false;
  let runners = false;
  for (let i = 0; i < 20 * SIM_HZ && !(vanished && runners); i++) {
    steps(world, 1);
    if (b.vanish > 0) {
      vanished = true;
      fast ||= b.speed > b.baseSpeed * 1.5;
    }
    runners ||= world.entities.filter((e) => e.type === 'runner' && !e.dead).length >= ENEMIES.warden.summon.n;
  }
  assert.ok(vanished && world.events.some((ev) => ev.type === 'zvanish' && ev.on));
  assert.ok(fast, '消失的時候跑得快');
  assert.ok(runners, '叫了跑屍');
});

test('霧之母：尖叫震波（圈裡的人扣血、被推開、走得慢），會叫野狗', () => {
  const world = calm();
  world.zm.round = 50;
  const p = world.player;
  p.hp = p.maxHp = 1000;
  lobby(world);
  const b = bossAt(world, 'mistmother', p.x + 6, p.y, { speed: 0 });
  let hit = false;
  for (let i = 0; i < 3 * SIM_HZ && !hit; i++) {
    steps(world, 1);
    hit = world.events.some((ev) => ev.type === 'zslam' && ev.id === b.id);
  }
  assert.ok(hit, '尖叫了');
  assert.ok(p.zslow > world.time + 1, '走得慢');
  assert.ok(p.hp < 1000);
  let dogs = false;
  for (let i = 0; i < 22 * SIM_HZ && !dogs; i++) {
    p.hp = 1000;
    steps(world, 1);
    dogs = world.entities.filter((e) => e.type === 'dog' && !e.dead).length >= ENEMIES.mistmother.summon.n;
  }
  assert.ok(dogs, '叫了野狗');
});

test('連線：跺地的紅圈、消失、身上著火、火彈、Boss 消失時小地圖不畫，送給加入的人（照表檢查）', () => {
  const h = new GameHost({ seed: 85, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  const zm = h.world.zm;
  zm.state = 'active';
  const g = bossAt(h.world, 'giant', me.x + 3, me.y, { speed: 0 });
  g.slamW = { t: 0.5 };
  const burner = addEntity(h.world, combatant(makeBeast('burner', { x: me.x - 3, y: me.y, angle: 0 }, new Rng(3))));
  Object.assign(burner, { horde: true, zboss: 'big', aflame: true, fireImmune: true, zstate: 'in', win: -1, groanT: 99, prog: { x: burner.x, y: burner.y, t: 0 }, speed: 0, baseSpeed: 0 });
  const wd = addEntity(h.world, combatant(makeBeast('warden', { x: me.x, y: me.y + 3, angle: 0 }, new Rng(4))));
  Object.assign(wd, { horde: true, zboss: 'big', vanish: 2, zstate: 'in', win: -1, groanT: 99, prog: { x: wd.x, y: wd.y, t: 0 }, speed: 0, baseSpeed: 0 });
  zm.spits.push({ x: me.x + 1, y: me.y, sx: me.x, sy: me.y, tx: me.x + 5, ty: me.y, t: 0, dur: 9, owner: burner.id, type: 'burner', fire: true });
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  const mg = mirror.byId.get(g.id);
  assert.ok(mg.slamW && mg.slamW.f > 0.4 && mg.slamW.f < 0.6, '紅圈滿了一半');
  assert.ok(mirror.byId.get(burner.id).burn, '身上著火');
  assert.equal(mirror.byId.get(wd.id).vanish, 1, '消失在霧裡');
  assert.ok(mirror.zm.spits.some((s) => s.fire), '火彈');
  // Boss 全部消失在霧裡：小地圖不畫
  zm.bossId = wd.id;
  zm.bossType = 'warden';
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.bossBar.hidden, true);
  const ev = cleanEvents([
    { type: 'zslamW', id: 1, kind: 'giant', x: 1, y: 1 }, { type: 'zslam', id: 1, kind: 'mistmother', x: 1, y: 1, r: 8 },
    { type: 'zslam', id: 1, kind: 'nope', x: 1, y: 1, r: 8 }, { type: 'zvanish', id: 2, x: 1, y: 1, on: true },
    { type: 'zsplit', id: 3, x: 1, y: 1 },
  ], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zslamW', 'zslam', 'zvanish', 'zsplit']);
});
