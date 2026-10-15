import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { openBuyDoor, giveWeapon, ZM, roundHp } from '../src/sim/zombies.js';
import { B } from '../src/sim/tiles.js';
import { BUY_DOORS, ASYLUM_SPAWNS, TRAP, TRAPS, trapZone, PERK_SPOTS, PERKS } from '../src/data/asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { Rng } from '../src/sim/rng.js';
import { ENEMIES } from '../src/data/enemies.js';
import { dealDamage, applyDamage } from '../src/sim/combat.js';
import { loadRecords, recordZombieGame, recordText } from '../src/zrecords.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 殭屍模式 0.37：陷阱、最後一搏、新能力飲料（多帶一把槍、不怕爆炸）、最高紀錄

function calm(seed = 5, doors = true) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  if (doors) for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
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
function lobby(world, p = world.player) {
  const s = ASYLUM_SPAWNS[0];
  stand(p, s, { x: s.x + 1, y: s.y });
}
function zombieAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: 0 }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 100, maxHp: 100, lastHp: 100, dmg: 20, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time }, speed: 0, baseSpeed: 0 }, extra);
  return e;
}

test('陷阱：門旁邊的牆上有開關；門要打開、要有電；1000 分開 30 秒，走進門口的殭屍慢慢扣血（0.47：不會馬上死；不算分數），Boss 扣得少，人也會受傷；之後冷卻 60 秒', () => {
  const world = calm(5, false);
  const p = world.player;
  p.pts = 10000;
  p.hp = p.maxHp = 1000;
  for (const t of TRAPS) assert.equal(world.map.getBlock(t.x, t.y), B.TRAP);
  const k = TRAPS.findIndex((t) => t.door === 'B'); // 大廳和車庫院子之間
  const def = TRAPS[k];
  beside(world, p, def);
  let t = findInteractable(world, p);
  assert.equal(t.kind, 'ztrap');
  assert.equal(t.open, false);
  pressE(world);
  assert.equal(p.pts, 10000, '門還沒開');
  openBuyDoor(world, BUY_DOORS.findIndex((d) => d.id === 'B'), null);
  pressE(world);
  assert.equal(p.pts, 10000, '沒有電');
  world.zm.power = true;
  t = findInteractable(world, p);
  assert.equal(t.price, TRAP.price);
  pressE(world);
  assert.equal(p.pts, 10000 - TRAP.price);
  assert.ok(world.zm.traps[k].left > TRAP.dur - 1);
  // 門口的殭屍
  const z = trapZone(def);
  const cx = (z.x0 + z.x1 + 1) / 2;
  const cy = (z.y0 + z.y1 + 1) / 2;
  world.zm.round = 10;
  const zhp = Math.round(roundHp(10));
  const a = zombieAt(world, 'zombie', cx, cy, { hp: zhp, maxHp: zhp, lastHp: zhp });
  const boss = zombieAt(world, 'butcher', cx, cy - 0.6, { zboss: 'mini', hp: 4000, maxHp: 4000 });
  const pts = p.pts;
  steps(world, Math.ceil(SIM_HZ * 0.6));
  assert.ok(!a.dead && a.hp < zhp, `不會馬上死，慢慢扣血（${Math.round(a.hp)}/${zhp}）`);
  steps(world, Math.ceil(SIM_HZ * (1 / TRAP.dps)));
  assert.ok(a.dead, '一直站在裡面就死了');
  assert.equal(p.pts, pts, '陷阱打死的不算分數');
  steps(world, SIM_HZ);
  assert.ok(!boss.dead && boss.hp < 4000 && boss.hp > 3000, `Boss 只扣一點（${boss.hp}）`);
  // 人走進去會受傷
  p.x = p.px = cx;
  p.y = p.py = cy;
  const hp = p.hp;
  boss.despawn = true;
  steps(world, SIM_HZ);
  assert.ok(p.hp < hp, '人也會受傷');
  // 時間到關掉；冷卻中不能再開
  beside(world, p, def);
  steps(world, TRAP.dur * SIM_HZ);
  assert.equal(world.zm.traps[k].left, 0);
  assert.ok(world.events.some((ev) => ev.type === 'ztrap' && ev.i === k && !ev.on) || world.zm.traps[k].coolLeft > 0);
  const pts2 = p.pts;
  pressE(world);
  assert.equal(p.pts, pts2, '冷卻中');
  steps(world, TRAP.cool * SIM_HZ);
  pressE(world);
  assert.equal(p.pts, pts2 - TRAP.price, '冷卻完可以再開');
});

test('最後一搏：倒地的時候換成手槍，還可以開槍；沒有手槍就借一把老舊手槍，站起來還原本的槍', () => {
  const world = calm();
  world.coop = true;
  const a = world.player;
  const b = addPlayer(world, { name: 'B' });
  lobby(world, a);
  b.x = b.px = a.x - 4;
  b.y = b.py = a.y;
  // A 手上兩把都不是手槍（開局的老舊手槍換掉）
  giveWeapon(world, a, 'rifle_ar');
  a.slot = 1;
  giveWeapon(world, a, 'shotgun_auto');
  assert.ok(!a.weapons.some((w) => w && w.id === 'pistol_old'));
  const keep = a.weapons[1].id;
  const nine = () => a.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0);
  const nineBefore = nine();
  dealDamage(world, a, a.hp + 1, { id: -5, kind: 'npc', name: '測試', x: a.x + 1, y: a.y }, { name: '測試', rarity: 'common' });
  assert.ok(a.downed, '倒地了');
  assert.equal(a.weapons[a.slot].id, 'pistol_old', '借一把老舊手槍');
  const inputs = (fire) => new Map([[a.id, { ...emptyInput(), firePressed: fire, fireHeld: fire, aimX: a.x + 5, aimY: a.y }], [b.id, emptyInput()]]);
  for (let i = 0; i < 30; i++) stepWorldMulti(world, inputs(false));
  const mag = a.weapons[a.slot].mag;
  stepWorldMulti(world, inputs(true));
  assert.equal(a.weapons[a.slot].mag, mag - 1, '倒地也開得了槍');
  assert.ok(world.bullets.some((k) => k.shooter === a.id));
  // B 來扶
  b.x = b.px = a.x - 1;
  b.y = b.py = a.y;
  for (let i = 0; i < 6 * SIM_HZ && a.downed; i++) stepWorldMulti(world, new Map([[a.id, emptyInput()], [b.id, { ...emptyInput(), interactHeld: true }]]));
  assert.ok(!a.downed, '扶起來了');
  assert.equal(a.weapons[1].id, keep, '原本的槍還回來了');
  assert.ok(!a.weapons.some((w) => w && w.id === 'pistol_old'));
  assert.ok(nine() <= nineBefore, `借的子彈也還回去了（不會倒地一次就多 16 發：${nineBefore} → ${nine()}）`);
});

test('多帶一把槍：可以帶三把槍（第三把背在背上，按 4 交換）；倒地就不見了', () => {
  const world = calm();
  world.coop = true;
  const p = world.player;
  const mate = addPlayer(world, { name: 'B' });
  lobby(world);
  mate.x = mate.px = p.x - 5;
  mate.y = mate.py = p.y;
  world.zm.power = true;
  p.pts = 100000;
  assert.ok(PERKS.mule && PERKS.phd);
  beside(world, p, PERK_SPOTS.find((k) => k.perk === 'mule'));
  pressE(world);
  assert.ok(p.perks.includes('mule'), '喝到了');
  // 開局：老舊手槍。拿到步槍（主武器的位置空著），再拿到霰彈槍：手上的步槍背到背上
  giveWeapon(world, p, 'rifle_ar');
  assert.equal(p.weapons[p.slot].id, 'rifle_ar');
  giveWeapon(world, p, 'shotgun_auto');
  assert.equal(p.weapons.filter(Boolean).length, 3, '三把');
  assert.equal(p.weapons[p.slot].id, 'shotgun_auto');
  assert.equal(p.weapons[2].id, 'rifle_ar', '原本手上那把背到背上');
  steps(world, 30);
  steps(world, 1, { slot: 3 });
  assert.equal(p.weapons[p.slot].id, 'rifle_ar', '按 4：換成背上那把');
  assert.equal(p.weapons[2].id, 'shotgun_auto');
  // 背上那把又拿到一次：補子彈，拿出來
  giveWeapon(world, p, 'shotgun_auto');
  assert.equal(p.weapons[p.slot].id, 'shotgun_auto');
  assert.equal(p.weapons[2].id, 'rifle_ar');
  // 倒地：第三把不見了
  dealDamage(world, p, p.hp + 1, { id: -5, kind: 'npc', name: '測試', x: p.x + 1, y: p.y }, { name: '測試', rarity: 'common' });
  steps(world, 1);
  assert.ok(p.downed);
  assert.ok(!p.weapons[2], '背上那把不見了');
  assert.ok(!p.perks.includes('mule'));
});

test('不怕爆炸：自己的爆炸炸不到自己，別的爆炸只扣一半', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1000;
  lobby(world);
  const boom = (src) => applyDamage(world, p, 100, 3, false, 1, src, { name: '測試', rarity: 'common' }, 1, 0, false, true);
  boom(p);
  assert.equal(p.hp, 900, '還沒喝：自己的手榴彈會炸到自己');
  p.perks = ['phd'];
  boom(p);
  assert.equal(p.hp, 900, '自己的爆炸炸不到自己');
  boom({ id: -7, kind: 'npc', name: '爆屍', x: p.x + 1, y: p.y });
  assert.equal(p.hp, 850, '別的爆炸只扣一半');
});

test('最高紀錄：單人、合作分開記，回合多（或回合一樣殺得多）才算破紀錄；壞掉的紀錄不會出錯', () => {
  const mem = {};
  const st = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
  assert.equal(recordText(loadRecords(st).solo), '還沒有紀錄');
  const day = new Date(2026, 9, 14);
  assert.equal(recordZombieGame({ coop: false, round: 12, kills: 80 }, st, day).isNew, true);
  assert.equal(recordZombieGame({ coop: false, round: 10, kills: 300 }, st, day).isNew, false, '回合比較少');
  assert.equal(recordZombieGame({ coop: false, round: 12, kills: 90 }, st, day).isNew, true, '回合一樣、殺得多');
  assert.equal(recordZombieGame({ coop: true, round: 5, kills: 20 }, st, day).isNew, true, '合作另外記');
  const r = loadRecords(st);
  assert.deepEqual([r.solo.round, r.solo.kills, r.coop.round], [12, 90, 5]);
  assert.match(recordText(r.solo), /第 12 回合、殺了 90 隻（2026-10-14）/);
  assert.match(recordText({ round: 50, kills: 1000, won: true, at: '' }), /撐過了第 50 回合/);
  mem['mist-forest.zombieRecords'] = '{"solo":{"round":"9","kills":-5,"won":1},"coop":null,"__proto__":{"x":1}}';
  const bad = loadRecords(st);
  assert.equal(bad.solo.round, 0);
  assert.equal(bad.solo.won, false);
  mem['mist-forest.zombieRecords'] = 'not json';
  assert.equal(loadRecords(st).coop.round, 0);
  assert.equal(loadRecords({ getItem: () => { throw new Error('no'); } }).solo.round, 0, '存不了也不會出錯');
});

test('連線：陷阱的狀態、背上的第三把槍送給加入的人（照表檢查）', () => {
  const h = new GameHost({ seed: 87, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  Object.assign(h.world.zm.traps[1], { left: 12, coolLeft: 72 });
  me.perks = ['mule'];
  giveWeapon(h.world, me, 'rifle_ar');
  giveWeapon(h.world, me, 'shotgun_auto');
  giveWeapon(h.world, me, 'smg_rapid');
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.ok(Math.abs(mirror.zm.traps[1].left - 12) < 0.1);
  assert.ok(mirror.zm.traps[0].left === 0);
  assert.equal(mirror.player.weapons.length, 3);
  assert.ok(mirror.player.weapons[2]);
  applySnapshot(mirror, { t: 's', k: 1, tm: 1, e: [], b: [], c: [], ev: [], zm: { tr: [[1e9, -5], 'x', [NaN]] } });
  assert.equal(mirror.zm.traps.length, TRAPS.length);
  assert.ok(mirror.zm.traps[0].left <= 120 && mirror.zm.traps[0].coolLeft === 0);
  const ev = cleanEvents([{ type: 'ztrap', i: 2, on: true, x: 1, y: 1 }, { type: 'ztrap', i: 'x', on: 1, x: 1, y: 1 }], 96, 76);
  assert.equal(ev.length, 2);
  assert.equal(ev[1].on, false);
});
