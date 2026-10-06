import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { addContainer } from '../src/sim/containers.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile, emptyLoadout, dumpItems } from '../src/sim/profile.js';
import { syncProfile } from '../src/sim/safehouse.js';
import { insure, departInsurance, settleInsurance, clearIns, claimInsurance } from '../src/sim/insurance.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { GameHost } from '../src/net/host.js';
import { weaponStats } from '../src/sim/stats.js';
import { GAME_VERSION } from '../src/config.js';

// 退彈：Ctrl＋點槍，彈匣裡的子彈退到背包（身上、背包裡的槍，或正在搜的箱子裡的槍）

function arena() {
  const map = new GameMap(40, 30);
  return createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: [] });
}
const act = (world, ...actions) => stepWorld(world, { ...emptyInput(), actions });
const count = (list, id) => list.filter((s) => s && s.id === id).reduce((n, s) => n + s.n, 0);
const notices = (world) => world.events.filter((ev) => ev.type === 'notice').map((ev) => ev.text);

test('退彈：手上的槍、背包裡的槍，子彈退到背包（同種的疊在一起）', () => {
  const world = arena();
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 25;
  p.weapons[0] = gun;
  p.slot = 0;
  const old = makeItem(world, gun.ammoId, 10);
  old.n = 10;
  p.inv = [old];
  act(world, { op: 'unload', uid: gun.uid });
  assert.equal(gun.mag, 0);
  assert.equal(count(p.inv, gun.ammoId), 35, '25 發退回來，和原本的 10 發疊在一起');
  assert.equal(p.inv.length, 1);
  // 背包裡的槍
  const bagGun = makeItem(world, 'pistol_old');
  bagGun.mag = 7;
  p.inv.push(bagGun);
  act(world, { op: 'unload', uid: bagGun.uid });
  assert.equal(bagGun.mag, 0);
  assert.equal(count(p.inv, bagGun.ammoId), 7 + (bagGun.ammoId === gun.ammoId ? 35 : 0));
  // 空的槍：提示，什麼都不動
  world.events.splice(0);
  act(world, { op: 'unload', uid: bagGun.uid });
  assert.ok(notices(world).some((t) => /沒有子彈/.test(t)));
});

test('退彈：不是槍、找不到的、亂送的指令都不動', () => {
  const world = arena();
  const p = world.player;
  const gun = p.weapons[0];
  gun.mag = 5;
  const before = JSON.stringify([p.weapons, p.inv]);
  for (const bad of [{ op: 'unload' }, { op: 'unload', uid: 'x' }, { op: 'unload', uid: 999999 }, { op: 'unload', uid: p.melee.uid }, { op: 'unload', uid: p.inv[0].uid }]) act(world, bad);
  assert.equal(JSON.stringify([p.weapons, p.inv]), before);
  // 槍裡的子彈種類被改壞（不是子彈）：不會變出東西
  gun.ammoId = 'loot_goldbar';
  act(world, { op: 'unload', uid: gun.uid });
  assert.equal(gun.mag, 5);
  assert.equal(count(p.inv, 'loot_goldbar'), 0);
});

test('退彈：背包放不下的留在槍裡（不會掉在地上、不會變多）', () => {
  const world = arena();
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 30;
  p.weapons[0] = gun;
  p.inv = [];
  while (p.inv.length < capacity(p) - 1) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  const part = makeItem(world, gun.ammoId, 50);
  part.n = 50; // 這一疊還放得下 10 發
  p.inv.push(part);
  world.events.splice(0);
  act(world, { op: 'unload', uid: gun.uid });
  assert.equal(part.n, 60);
  assert.equal(gun.mag, 20, '放不下的 20 發留在槍裡');
  assert.ok(notices(world).some((t) => /還有 20 發留在槍裡/.test(t)));
  const piles = world.containers.filter((c) => c.kind === 'pile');
  assert.equal(piles.length, 0, '沒有掉在地上');
  // 完全放不下：什麼都不動
  act(world, { op: 'unload', uid: gun.uid });
  assert.equal(gun.mag, 20);
});

test('退彈：彈匣比一疊還大（擴充彈匣的輕機槍）分成好幾疊', () => {
  const world = arena();
  const p = world.player;
  const lmg = makeItem(world, 'lmg_556');
  lmg.aff = [{ k: 'extended', t: 3 }];
  lmg.mag = weaponStats(lmg).mag;
  assert.ok(lmg.mag > 60, `彈匣 ${lmg.mag} 發`);
  p.inv = [lmg];
  act(world, { op: 'unload', uid: lmg.uid });
  const stacks = p.inv.filter((s) => s.id === lmg.ammoId);
  assert.ok(stacks.every((s) => s.n <= 60), '每疊最多 60 發');
  assert.equal(count(p.inv, lmg.ammoId), weaponStats(lmg).mag);
  assert.equal(lmg.mag, 0);
});

test('退彈：正在換彈的槍會中斷換彈，子彈不會變多', () => {
  const world = arena();
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 10;
  p.weapons[0] = gun;
  p.slot = 0;
  const box = makeItem(world, gun.ammoId, 60);
  box.n = 60;
  p.inv = [box];
  stepWorld(world, { ...emptyInput(), reloadPressed: true });
  assert.ok(p.reloadT > 0, '開始換彈');
  act(world, { op: 'unload', uid: gun.uid });
  assert.equal(p.reloadT, 0, '換彈中斷');
  for (let i = 0; i < 300; i++) stepWorld(world, emptyInput());
  assert.equal(gun.mag, 0);
  assert.equal(count(p.inv, gun.ammoId), 70, '總數不變');
});

test('退彈：背包滿了退不出來，正在換的彈不會被中斷', () => {
  const world = arena();
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 5;
  p.weapons[0] = gun;
  p.slot = 0;
  p.inv = [];
  const box = makeItem(world, gun.ammoId, 60);
  box.n = 60;
  p.inv.push(box);
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  stepWorld(world, { ...emptyInput(), reloadPressed: true });
  assert.ok(p.reloadT > 0);
  act(world, { op: 'unload', uid: gun.uid });
  assert.ok(p.reloadT > 0, '換彈還在');
  for (let i = 0; i < 300; i++) stepWorld(world, emptyInput());
  assert.equal(gun.mag, 30, '換好了');
});

test('退彈：箱子、屍體裡的槍（要已經搜到、正在搜這個箱子）', () => {
  const world = arena();
  const p = world.player;
  p.inv = [];
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 30;
  const hidden = makeItem(world, 'pistol_old');
  hidden.mag = 8;
  const c = addContainer(world, { kind: 'corpse', x: 11.2, y: 15.5, items: [gun, hidden], revealed: 1 });
  // 沒在搜這個箱子：不動
  act(world, { op: 'unload', c: c.id, uid: gun.uid });
  assert.equal(gun.mag, 30);
  p.looting = c.id;
  act(world, { op: 'unload', c: c.id, uid: gun.uid });
  assert.equal(gun.mag, 0);
  assert.ok(c.items.includes(gun), '槍留在箱子裡');
  assert.equal(count(p.inv, gun.ammoId), 30);
  // 還沒搜到的槍：碰不到
  act(world, { op: 'unload', c: c.id, uid: hidden.uid });
  assert.equal(hidden.mag, 8);
  // 別的箱子的編號：不動
  const other = addContainer(world, { kind: 'crate', x: 11.2, y: 15.5, items: [], revealed: 0 });
  hidden.mag = 8;
  c.revealed = 2;
  act(world, { op: 'unload', c: other.id, uid: hidden.uid });
  assert.equal(hidden.mag, 8);
});

test('退彈（安全屋）：背包放不下的放倉庫', () => {
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 30;
  p.inv = [gun];
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  const before = count(world.stash.items, gun.ammoId);
  act(world, { op: 'unload', uid: gun.uid });
  assert.equal(gun.mag, 0);
  assert.equal(count(world.stash.items, gun.ammoId), before + 30, '放進倉庫');
  assert.ok(notices(world).some((t) => /放進倉庫/.test(t)), '有說放進倉庫');
  // 倉庫裡的槍（打開倉庫的時候）
  const stashGun = makeItem(world, 'pistol_old');
  stashGun.mag = 7;
  world.stash.items.push(stashGun);
  world.stash.revealed = world.stash.items.length;
  p.looting = world.stash.id;
  const total = count(world.stash.items, stashGun.ammoId) + count(p.inv, stashGun.ammoId);
  act(world, { op: 'unload', c: world.stash.id, uid: stashGun.uid });
  assert.equal(stashGun.mag, 0);
  assert.equal(count(world.stash.items, stashGun.ammoId) + count(p.inv, stashGun.ammoId), total + 7);
});

test('退彈（連線）：房主照規則處理加入的人送來的退彈', () => {
  const host = new GameHost({ seed: 5, code: '123456' });
  const s = host.connect(() => {}, () => {});
  host.hello(s, { t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' });
  const p = s.player;
  const gun = p.weapons[0];
  gun.mag = 6;
  const ammo = count(p.inv, gun.ammoId);
  host.message(s, JSON.stringify({ t: 'in', i: { ...emptyInput(), actions: [{ op: 'unload', uid: gun.uid }] } }));
  host.tick();
  assert.equal(gun.mag, 0);
  assert.equal(count(p.inv, gun.ammoId), ammo + 6);
  // 別人身上的槍：碰不到
  const t = host.connect(() => {}, () => {});
  host.hello(t, { t: 'hello', v: GAME_VERSION, code: '123456', name: 'B' });
  const other = t.player.weapons[0];
  other.mag = 6;
  host.message(s, JSON.stringify({ t: 'in', i: { ...emptyInput(), actions: [{ op: 'unload', uid: other.uid }] } }));
  host.tick();
  assert.equal(other.mag, 6);
});

// 保險送回來的槍彈匣是空的：不然局裡退出來（放進安全包、被別人從屍體上退走）的子彈會變兩份
test('退彈＋保險：保了險的槍送回來時彈匣是空的（單人：退彈放進安全包再放棄）', () => {
  const profile = newProfile();
  profile.money = 100000;
  const home = createSafehouse(profile);
  const gun = home.player.weapons[0];
  gun.mag = WEAPONS[gun.id].mag;
  const loaded = gun.mag;
  const ammoId = gun.ammoId;
  assert.equal(insure(home, profile, gun.uid), null);
  syncProfile(home, profile);
  departInsurance(profile);
  assert.equal(profile.insured[0].mag, loaded, '出發時記下的樣子');
  // 局裡：退彈，子彈放進安全包，然後放棄（死掉）
  const world = createWorld(7, null, { loadout: profile.loadout, upgrades: profile.upgrades });
  const p = world.player;
  const g = p.weapons.find((w) => w && w.ins);
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'unload', uid: g.uid }] });
  assert.equal(g.mag, 0);
  const pile = p.inv.find((s) => s.id === ammoId && s.n === loaded) ?? p.inv.find((s) => s.id === ammoId);
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'secure', uid: pile.uid }] });
  const kept = count(p.secure, ammoId);
  assert.ok(kept >= loaded, '子彈在安全包裡');
  profile.loadout = emptyLoadout(dumpItems(p.secure));
  settleInsurance(profile, 'all');
  clearIns(profile);
  const back = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(back.insReturn[0].mag, 0, '送回來的槍彈匣是空的');
  const after = createSafehouse(back);
  after.player.inv = [];
  assert.equal(claimInsurance(after, back), null);
  const returned = after.player.inv.find((s) => s.id === g.id);
  assert.equal(returned.mag, 0);
});

test('退彈＋保險（連線）：別人從屍體上退走子彈，送回來的槍是空的，子彈不會變兩份', () => {
  const host = new GameHost({ seed: 5, code: '123456' });
  const join = (name, loadout) => {
    const s = host.connect(() => {}, () => {});
    host.hello(s, { t: 'hello', v: GAME_VERSION, code: '123456', name, loadout });
    return s;
  };
  const profile = newProfile();
  const L = JSON.parse(JSON.stringify(profile.loadout));
  L.weapons[0].ins = 'r0-1';
  L.weapons[0].mag = WEAPONS[L.weapons[0].id].mag;
  const a = join('A', L);
  const b = join('B');
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, a.player, 10000, npc, WEAPONS.pistol_old);
  const corpse = host.world.containers.find((c) => c.kind === 'corpse' && c.entityId === a.player.id);
  const gun = corpse.items.find((it) => it.ins === 'r0-1');
  const ammoId = gun.ammoId;
  const full = gun.mag;
  assert.ok(full > 0);
  // B 走到屍體旁邊搜（搜完）
  b.player.x = corpse.x;
  b.player.y = corpse.y;
  b.player.looting = corpse.id;
  corpse.revealed = corpse.items.length;
  const had = count(b.player.inv, ammoId);
  host.message(b, JSON.stringify({ t: 'in', i: { ...emptyInput(), actions: [{ op: 'unload', c: corpse.id, uid: gun.uid }] } }));
  host.tick();
  assert.equal(gun.mag, 0);
  assert.equal(count(b.player.inv, ammoId), had + full, 'B 拿到子彈');
  // A 離開：槍還在屍體上，保險送回來，但彈匣是空的
  const back = host.claimInsurance(a);
  assert.deepEqual(back, ['r0-1']);
  profile.insured = [{ ...L.weapons[0] }];
  settleInsurance(profile, back);
  assert.equal(profile.insReturn[0].mag, 0, '送回來的槍彈匣是空的');
});
