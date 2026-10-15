import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { openBuyDoor, TURRET, FLAME, FUEL_ASK, turretDamage, roundHp, zombieUse, updateZombieMode } from '../src/sim/zombies.js';
import { throwLanding } from '../src/sim/throwables.js';
import { BUY_DOORS, ASYLUM_SPAWNS, FLAME_SPOT, FLAME_PRICE, FLAME_FIX, FLAME_FUEL, TURRET_PRICE } from '../src/data/asylum.js';
import { B } from '../src/sim/tiles.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { dealDamage } from '../src/sim/combat.js';
import { Rng } from '../src/sim/rng.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ, SIM_DT } from '../src/config.js';

// 殭屍模式 0.45：火焰塔（停屍間的火焰塔箱買；噴火讓殭屍著火 5 秒、變慢 3 秒；比機槍塔弱、比較貴；要加燃料）

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  const s = ASYLUM_SPAWNS[0];
  const p = world.player;
  p.x = p.px = s.x + 0.5;
  p.y = p.py = s.y + 0.5;
  p.angle = 0;
  p.hp = p.maxHp = 1e9;
  return world;
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 3, aimY: p.y + Math.sin(p.angle) * 3, ...input });
}
function pressE(world) {
  steps(world, 1, { interactPressed: true, interactHeld: true });
  steps(world, 1);
}
function spawnAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 1e6, maxHp: 1e6, lastHp: 1e6, dmg: 0, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = extra.speed ?? 0;
  return e;
}
// lv：等級（0.47 起買來是 Lv1；這裡的測試看的是原本的強度 = Lv5）
function withFlame(world, fuel = FLAME.fuel, lv = 5) {
  const p = world.player;
  p.zturret = 2;
  p.zturretFuel = fuel;
  p.zturretLv = lv;
  steps(world, 1, { placePressed: true });
  const k = world.zm.turrets.find((q) => q.kind === 'flame');
  assert.ok(k, '放好了');
  return k;
}

test('火焰塔箱：在停屍間；4000 分買（比機槍塔貴），身上一次帶一座；機槍塔、火焰塔每種各一座', () => {
  const world = calm();
  const p = world.player;
  assert.equal(world.map.getBlock(FLAME_SPOT.x, FLAME_SPOT.y), B.FLAMEBOX);
  assert.ok(FLAME_PRICE > TURRET_PRICE);
  p.x = p.px = FLAME_SPOT.x + 0.5;
  p.y = p.py = FLAME_SPOT.y + 1.5;
  p.angle = -Math.PI / 2;
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'zturret');
  assert.equal(t.tkind, 'flame');
  assert.equal(t.price, FLAME_PRICE);
  p.pts = 20000;
  pressE(world);
  assert.equal(p.zturret, 2, '帶著火焰塔');
  assert.equal(p.pts, 20000 - FLAME_PRICE);
  zombieUse(world, p, { kind: 'zturret', tkind: 'mg', x: 0, y: 0 });
  assert.equal(p.zturret, 2, '身上一次只帶得了一座');
  p.angle = Math.PI / 2; // 轉過來（面前是箱子放不下）
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets.length, 1);
  assert.equal(world.zm.turrets[0].kind, 'flame');
  // 火焰塔放下了：還可以買機槍塔；不能再買火焰塔
  zombieUse(world, p, { kind: 'zturret', tkind: 'flame', x: 0, y: 0 });
  assert.equal(p.zturret, 0, '已經有火焰塔了');
  zombieUse(world, p, { kind: 'zturret', tkind: 'mg', x: 0, y: 0 });
  assert.equal(p.zturret, 1, '機槍塔另外算');
});

test('火焰塔：扇形裡的殭屍都會燒到（扇形外的不會），著火 5 秒、變慢 3 秒；用燃料；燒到的不算打中的分數，打死照算', () => {
  const world = calm();
  const p = world.player;
  world.zm.round = 10;
  const k = withFlame(world);
  const a = spawnAt(world, 'zombie', k.x + 3, k.y, { speed: 2 });
  const b = spawnAt(world, 'zombie', k.x + 3.5, k.y + 0.6, { speed: 2 });
  const c = spawnAt(world, 'zombie', k.x, k.y + 4, { speed: 2 }); // 旁邊（扇形外）
  k.angle = 0;
  const pts = p.pts;
  steps(world, 1);
  steps(world, Math.ceil(SIM_HZ * 0.5));
  assert.ok(k.fuel < FLAME.fuel, '用燃料');
  for (const e of [a, b]) {
    assert.ok(e.hp < e.maxHp, '燒到了');
    assert.ok(e.burn && e.burn.t > FLAME.burn.t - 1, '著火');
    assert.ok(e.zslowUntil > world.time, '變慢');
    assert.ok(e.speed < e.baseSpeed, '走得比較慢');
  }
  assert.equal(c.hp, c.maxHp, '扇形外的沒燒到');
  assert.equal(p.pts, pts, '燒到的不算打中的分數');
  // 離開火：還會燒一陣子
  a.x = a.px = k.x - 6;
  const hp = a.hp;
  steps(world, SIM_HZ * 2);
  assert.ok(a.hp < hp, '離開火還在燒');
  // 打死照算（燒死的也算）：別的殭屍拿掉（不然火焰塔會轉去燒最近的那隻）
  for (const e of [a, b, c]) e.despawn = true;
  const z = spawnAt(world, 'zombie', k.x + 2, k.y - 0.3, { hp: 5, maxHp: 5, lastHp: 5 });
  for (let i = 0; i < SIM_HZ && !z.dead; i++) steps(world, 1);
  assert.ok(z.dead);
  assert.ok(p.pts > pts, '燒死的分數算放的人的');
});

test('火焰塔：比機槍塔弱（單一隻的傷害）；打 Boss 一半、Boss 變慢得少一點；焚化爐屍不怕火（一下只扣 1 點、不著火、不變慢）', () => {
  for (const r of [3, 10, 30]) {
    const base = roundHp(r);
    const flame = Math.max(FLAME.minDmg, base * FLAME.dmg) / FLAME.tick + Math.max(FLAME.burn.min, base * FLAME.burn.dps);
    const mg = turretDamage(r) * (TURRET.rpm / 60);
    assert.ok(flame < mg, `第 ${r} 回合：火焰塔 ${flame.toFixed(0)}／秒、機槍塔 ${mg.toFixed(0)}／秒`);
  }
  const world = calm();
  world.zm.round = 10;
  const k = withFlame(world);
  k.angle = 0;
  const z = spawnAt(world, 'zombie', k.x + 3, k.y);
  const boss = spawnAt(world, 'butcher', k.x + 3, k.y + 0.4, { zboss: 'mini' });
  const burner = spawnAt(world, 'burner', k.x + 3.5, k.y - 0.5, { zboss: 'big', fireImmune: true });
  steps(world, 2);
  const dz = z.maxHp - z.hp;
  const db = boss.maxHp - boss.hp;
  assert.ok(dz > 0);
  assert.ok(Math.abs(db - dz / 2) < 1, `一般 ${dz}、Boss ${db}`);
  assert.ok(boss.zslowUntil > world.time, 'Boss 也會變慢');
  assert.equal(boss.zslowMul, FLAME.slow.boss);
  assert.ok(FLAME.slow.boss > FLAME.slow.mul, '但變慢得比較少');
  assert.equal(z.zslowMul, FLAME.slow.mul);
  assert.ok(burner.hp < burner.maxHp && burner.hp >= burner.maxHp - FLAME.immune * 2, `焚化爐屍一下只扣 1 點（扣了 ${burner.maxHp - burner.hp}）`);
  assert.equal(burner.burn ?? null, null, '不著火');
  assert.ok(!(burner.zslowUntil > world.time), '不變慢');
});

test('火焰塔：燃料用完就停（提示放的人），按 E 加燃料（500 分）；壞了按 E 修理（1500 分）；收回來燃料不會變', () => {
  const world = calm();
  const p = world.player;
  const k = withFlame(world, 0.3);
  assert.ok(FLAME.fuel * 0.95 > FLAME.fuel * (FUEL_ASK / 100));
  k.angle = 0;
  spawnAt(world, 'zombie', k.x + 3, k.y);
  steps(world, SIM_HZ);
  assert.equal(k.fuel, 0);
  assert.equal(k.firing, false);
  assert.ok(world.events.some((e) => e.type === 'zfuelOut' && e.id === p.id));
  p.x = p.px = k.x - 1;
  p.angle = 0;
  const t = findInteractable(world, p);
  assert.equal(t?.kind, 'zfuel');
  assert.equal(t.price, FLAME_FUEL);
  p.pts = 10000;
  pressE(world);
  assert.equal(p.pts, 10000 - FLAME_FUEL);
  assert.ok(k.fuel > FLAME.fuel - 1, '加滿了');
  // 壞了：先修
  Object.assign(k, { hp: 0, broken: true, firing: false });
  const t2 = findInteractable(world, p);
  assert.equal(t2?.kind, 'zfix');
  assert.equal(t2.price, FLAME_FIX);
  pressE(world);
  assert.equal(k.broken, false);
  assert.equal(k.hp, FLAME.hp);
  assert.equal(p.pts, 10000 - FLAME_FUEL - FLAME_FIX);
  // 收回來再放：燃料一樣
  k.fuel = 12;
  for (const e of world.entities) if (e.horde) e.despawn = true;
  steps(world, 1, { placePressed: true });
  assert.equal(p.zturret, 2, '收回火焰塔');
  steps(world, 1, { placePressed: true });
  const k2 = world.zm.turrets.find((q) => q.kind === 'flame');
  assert.ok(Math.abs(k2.fuel - 12) < 0.1, '燃料不會變');
});

test('連線：火焰塔（種類、燃料、正在噴火）送給加入的人；身上帶著火焰塔；新的事件檢查過才用', () => {
  const h = new GameHost({ seed: 81, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  h.world.zm.turrets.push({ id: 5, kind: 'flame', owner: me.id, x: me.x + 1, y: me.y, angle: 0, hp: FLAME.hp / 2, broken: false, cd: 0, fuel: FLAME.fuel / 4, firing: false, tickT: 0 });
  me.zturret = 2;
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  const k = mirror.zm.turrets[0];
  assert.equal(k.kind, 'flame');
  assert.ok(Math.abs(k.hp - FLAME.hp / 2) < FLAME.hp * 0.02);
  assert.ok(Math.abs(k.fuel - FLAME.fuel / 4) < FLAME.fuel * 0.02);
  assert.equal(mirror.player.zturret, 2);
  // 壞掉的資料
  applySnapshot(mirror, { t: 's', k: 1, tm: 2, e: [], b: [], c: [], ev: [], zm: { tu: [[1, 2, 3, 0, 50, 7, 0, 1, 'x', 1], [2, 2, 3, 0, 50, 7, 0, 'flame', 999, 1]] }, me: { zt: 3 } });
  assert.equal(mirror.zm.turrets[0].kind, 'flame');
  assert.ok(Number.isFinite(mirror.zm.turrets[0].fuel) && mirror.zm.turrets[0].fuel <= FLAME.fuel);
  assert.equal(mirror.zm.turrets[1].kind, 'mg', '不認得的當作機槍塔');
  assert.equal(mirror.player.zturret, 0);
  const ev = cleanEvents([{ type: 'zfuelOut', id: 1, x: 1, y: 2 }, { type: 'zflame', x: 1, y: 2, angle: 0.5 }, { type: 'zflame', x: 'a', y: 2 }, { type: 'zturret', id: 1, x: 1, y: 1, flame: true }], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zfuelOut', 'zflame', 'zturret']);
  assert.equal(ev[2].flame, true);
});

// ---------- 審查後補的 ----------

test('火焰塔瞄準：Boss 和小怪都在，先打小怪（Boss 比較近也一樣）；只有 Boss 才打 Boss（焚化爐屍也打，一下 1 點）', () => {
  const world = calm();
  world.zm.round = 10;
  const k = withFlame(world);
  k.angle = 0;
  const burner = spawnAt(world, 'burner', k.x + 2.5, k.y, { zboss: 'big', fireImmune: true });
  const z = spawnAt(world, 'zombie', k.x, k.y + 4);
  steps(world, SIM_HZ * 2);
  assert.ok(z.hp < z.maxHp, '轉去燒小怪');
  assert.ok(Math.abs(angleDiffOf(k.angle, Math.PI / 2)) < FLAME.aim, '對著小怪');
  // 小怪死了：只剩 Boss，轉回來打 Boss
  z.despawn = true;
  const hp = burner.hp;
  steps(world, SIM_HZ * 2);
  assert.ok(burner.hp < hp, '只剩 Boss：打 Boss');
  assert.ok(hp - burner.hp <= Math.ceil((SIM_HZ * 2 * SIM_DT) / FLAME.tick) + 1, '一下 1 點');
  // 一般的 Boss 和小怪：一樣先打小怪
  const w2 = calm();
  const k2 = withFlame(w2);
  k2.angle = 0;
  const b2 = spawnAt(w2, 'butcher', k2.x + 2, k2.y, { zboss: 'mini' });
  const z2 = spawnAt(w2, 'zombie', k2.x, k2.y - 4);
  steps(w2, SIM_HZ * 2);
  assert.ok(Math.abs(angleDiffOf(k2.angle, -Math.PI / 2)) < FLAME.aim, '先轉去打小怪');
  assert.ok(z2.hp < z2.maxHp);
  void b2;
});

function angleDiffOf(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

test('火焰塔：燃料 90% 以上不問要不要加；B 先收回沒壞的那一座；結束了就不噴', () => {
  const world = calm();
  const p = world.player;
  world.zm.round = 10;
  const k = withFlame(world);
  k.angle = 0;
  // 燃料 95%：不問；85%：問
  for (const e of world.entities) if (e.horde) e.despawn = true;
  steps(world, 1);
  p.x = p.px = k.x - 1;
  p.y = p.py = k.y;
  p.angle = 0;
  k.fuel = FLAME.fuel * 0.95;
  assert.notEqual(findInteractable(world, p)?.kind, 'zfuel');
  k.fuel = FLAME.fuel * 0.85;
  assert.equal(findInteractable(world, p)?.kind, 'zfuel');
  // 壞掉的機槍塔、沒壞的火焰塔都在旁邊：B 收回火焰塔
  world.zm.turrets.push({ id: 99, owner: p.id, kind: 'mg', x: p.x - 0.8, y: p.y, angle: 0, hp: 0, broken: true, cd: 0, hitT: -1 });
  world.zm.turrets.reverse(); // 壞掉的排在前面
  steps(world, 1, { placePressed: true });
  assert.equal(p.zturret, 2, '收回火焰塔');
  assert.ok(world.zm.turrets.some((q) => q.id === 99), '壞掉的機槍塔還在');
  // 結束：不噴
  p.zturret = 0;
  const k2 = { id: 100, owner: p.id, kind: 'flame', x: p.x + 1, y: p.y, angle: 0, hp: 1200, broken: false, cd: 0, fuel: 30, tickT: 0, firing: true };
  world.zm.turrets.push(k2);
  world.player.dead = true;
  steps(world, 2);
  assert.ok(world.zm.over);
  assert.equal(k2.firing, false);
});

test('投擲物：火焰塔箱擋得住（不會掉進箱子裡）', () => {
  const world = calm();
  const at = throwLanding(world, FLAME_SPOT.x + 0.5, FLAME_SPOT.y + 3.5, FLAME_SPOT.x + 0.5, FLAME_SPOT.y + 0.5);
  assert.ok(!(Math.floor(at.x) === FLAME_SPOT.x && Math.floor(at.y) === FLAME_SPOT.y), '停在箱子前面');
});
