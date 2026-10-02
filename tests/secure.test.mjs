import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem, secureSlots, capacity, SECURE_CATS } from '../src/sim/inventory.js';
import { addContainer } from '../src/sim/containers.js';
import { dealDamage } from '../src/sim/combat.js';
import { sanitizeLoadout, dumpLoadout } from '../src/sim/loadout.js';
import { newProfile, sanitizeProfile, emptyLoadout } from '../src/sim/profile.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { buyUpgrade } from '../src/sim/upgrades.js';
import { UPGRADES, perksOf } from '../src/data/upgrades.js';
import { ITEMS, WEAPONS } from '../src/data/items.js';
import { GameHost } from '../src/net/host.js';
import { GAME_VERSION } from '../src/config.js';

// 安全包：死了、失蹤也帶得出去的格子（1 格，升級最多 5 格），只放得下小東西

function arena(opts = {}) {
  const map = new GameMap(40, 30);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: [] }, opts);
  const p = world.player;
  p.inv = [makeItem(world, 'loot_goldbar', 2), makeItem(world, 'ammo_9mm', 50), makeItem(world, 'med_bandage', 3)];
  return world;
}

const uidOf = (list, id) => list.find((s) => s.id === id).uid;
const act = (world, ...actions) => stepWorld(world, { ...emptyInput(), actions });

test('安全包：一開始 1 格，升級到最多 5 格', () => {
  const world = arena();
  assert.equal(secureSlots(world.player), 1);
  assert.equal(UPGRADES.secure.base + UPGRADES.secure.levels.at(-1).bonus, 5);
  const up = arena({ upgrades: { secure: 4 } });
  assert.equal(secureSlots(up.player), 5);
  assert.equal(perksOf({ secure: 2 }).secure, 2);
});

test('放進安全包、拿回背包；滿了就放不進去', () => {
  const world = arena();
  const p = world.player;
  act(world, { op: 'secure', uid: uidOf(p.inv, 'loot_goldbar') });
  assert.deepEqual(p.secure.map((s) => [s.id, s.n]), [['loot_goldbar', 2]]);
  assert.ok(!p.inv.some((s) => s.id === 'loot_goldbar'));
  // 只有 1 格：別的東西放不進去
  act(world, { op: 'secure', uid: uidOf(p.inv, 'med_bandage') });
  assert.equal(p.secure.length, 1);
  assert.ok(p.inv.some((s) => s.id === 'med_bandage'));
  // 拿回背包
  act(world, { op: 'unsecure', from: 'secure', uid: p.secure[0].uid });
  assert.equal(p.secure.length, 0);
  assert.ok(p.inv.some((s) => s.id === 'loot_goldbar'));
});

test('安全包只放得下小東西：槍、護甲、背包放不進去', () => {
  const world = arena();
  const p = world.player;
  p.inv.push(makeItem(world, 'rifle_ar'), makeItem(world, 'armor_police'), makeItem(world, 'bag_small'));
  for (const id of ['rifle_ar', 'armor_police', 'bag_small']) act(world, { op: 'secure', uid: uidOf(p.inv, id) });
  assert.equal(p.secure.length, 0);
  assert.ok(!SECURE_CATS.includes('weapon') && !SECURE_CATS.includes('armor') && !SECURE_CATS.includes('backpack'));
  // 存檔被改過、把槍塞進安全包：讀檔時丟掉；格數超過升級的也丟掉
  const clean = sanitizeLoadout({ secure: [{ id: 'rifle_ar' }, { id: 'loot_goldbar', n: 1 }, { id: 'loot_goldbar', n: 1 }] }, 0, 0);
  assert.deepEqual(clean.secure.map((s) => s.id), ['loot_goldbar']);
});

test('安全包裡的東西不能直接用（要先拿回背包）；鑰匙放在安全包裡也開得了門', () => {
  const world = arena({ upgrades: { secure: 1 } });
  const p = world.player;
  act(world, { op: 'secure', uid: uidOf(p.inv, 'med_bandage') });
  act(world, { op: 'use', from: 'secure', uid: p.secure[0].uid });
  assert.equal(p.using, null);
  p.inv.push(makeItem(world, 'key_radar'));
  act(world, { op: 'secure', uid: uidOf(p.inv, 'key_radar') });
  assert.ok(p.secure.some((s) => s.id === 'key_radar'));
});

test('死了：屍體上沒有安全包裡的東西，存檔留著安全包', () => {
  const world = arena();
  const p = world.player;
  act(world, { op: 'secure', uid: uidOf(p.inv, 'loot_goldbar') });
  dealDamage(world, p, 999, p, WEAPONS.pistol_old);
  assert.ok(p.dead);
  const corpse = world.containerById.get(p.corpse);
  assert.ok(corpse.items.some((s) => s.id === 'ammo_9mm'), '背包裡的東西在屍體上');
  assert.ok(!corpse.items.some((s) => s.id === 'loot_goldbar'), '安全包裡的不在');
  const kept = emptyLoadout(dumpLoadout(p).secure);
  assert.deepEqual(kept.secure, [{ id: 'loot_goldbar', n: 2 }]);
  assert.equal(kept.inv.length, 0);
});

test('存檔：安全包存得起來、讀得回來；舊存檔沒有安全包也沒問題', () => {
  const profile = newProfile();
  profile.upgrades.secure = 1;
  profile.loadout.secure = [{ id: 'loot_goldbar', n: 1 }, { id: 'ammo_9mm', n: 30 }, { id: 'med_bandage', n: 1 }];
  const s = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.deepEqual(s.loadout.secure, [{ id: 'loot_goldbar', n: 1 }, { id: 'ammo_9mm', n: 30 }], '2 格');
  const old = newProfile();
  delete old.loadout.secure;
  assert.deepEqual(sanitizeProfile(old).loadout.secure, []);
  // 安全屋裡也帶著
  const world = createSafehouse(s);
  assert.deepEqual(world.player.secure.map((x) => x.id), ['loot_goldbar', 'ammo_9mm']);
});

test('工作檯升級安全包：馬上多一格', () => {
  const profile = newProfile();
  profile.money = 1e6;
  const world = createSafehouse(profile);
  for (const [id, n] of Object.entries(UPGRADES.secure.levels[0].mats)) world.stash.items.push({ uid: 9000 + world.stash.items.length, id, n });
  assert.equal(buyUpgrade(world, profile, 'secure'), null);
  assert.equal(profile.upgrades.secure, 1);
  assert.equal(secureSlots(world.player), 2);
});

test('從箱子直接拿進安全包（Shift＋點）；Ctrl＋點只拿一半', () => {
  const world = arena({ upgrades: { secure: 1 } });
  const p = world.player;
  const c = addContainer(world, { kind: 'crate', x: 11.2, y: 15.5, items: [makeItem(world, 'loot_tape', 4), makeItem(world, 'rifle_ar')], revealed: 2 });
  p.looting = c.id;
  act(world, { op: 'take', c: c.id, uid: c.items[0].uid, to: 'secure' });
  assert.deepEqual(p.secure.map((s) => [s.id, s.n]), [['loot_tape', 4]]);
  act(world, { op: 'take', c: c.id, uid: c.items[0].uid, to: 'secure' });
  assert.ok(c.items.some((s) => s.id === 'rifle_ar'), '槍放不進安全包');
  // Ctrl＋點：拿一半
  c.items.push(makeItem(world, 'ammo_9mm', 40));
  c.revealed = c.items.length;
  const ammo = c.items.at(-1);
  const before = p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0);
  act(world, { op: 'take', c: c.id, uid: ammo.uid, n: 20 });
  assert.equal(ammo.n, 20, '箱子裡剩一半');
  assert.equal(p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0), before + 20);
});

test('切開一疊：背包裡分成兩疊；只有 1 個或沒有空格就不切', () => {
  const world = arena();
  const p = world.player;
  const ammo = p.inv.find((s) => s.id === 'ammo_9mm');
  act(world, { op: 'split', uid: ammo.uid });
  const stacks = p.inv.filter((s) => s.id === 'ammo_9mm');
  assert.deepEqual(stacks.map((s) => s.n), [25, 25]);
  assert.notEqual(stacks[0].uid, stacks[1].uid);
  const one = makeItem(world, 'loot_tape', 1);
  p.inv.push(one);
  const len = p.inv.length;
  act(world, { op: 'split', uid: one.uid });
  assert.equal(p.inv.length, len, '只有 1 個不能切');
  // 背包滿了：不能切
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_can'));
  const full = p.inv.length;
  act(world, { op: 'split', uid: stacks[0].uid });
  assert.equal(p.inv.length, full);
});

test('連線：安全包跟著背包送給加入的人（檢查過類別和格數）', () => {
  const host = new GameHost({ seed: 5, code: '123456' });
  const sess = host.connect(() => {}, () => {});
  host.hello(sess, { t: 'hello', v: GAME_VERSION, code: '123456', name: '小明', loadout: { secure: [{ id: 'rifle_ar' }, { id: 'loot_goldbar', n: 1 }, { id: 'ammo_9mm', n: 5 }] }, upgrades: { secure: 1 } });
  const p = sess.player;
  assert.ok(p, '加入成功');
  assert.deepEqual(p.secure.map((x) => x.id), ['loot_goldbar', 'ammo_9mm'], '槍丟掉、最多 2 格');
  const me = host.encodeMe(sess, p);
  assert.equal(me.sb, 1);
  assert.deepEqual(me.inv.secure.map((x) => x.id), ['loot_goldbar', 'ammo_9mm']);
});

test('免費補給：可以在商人那裡領（老舊手槍、16 發 9mm、3 個繃帶）；領了要打完一局有算的才會再送', async () => {
  const { claimAid, aidReady, aidAfterRaid, AID_MIN_RAID } = await import('../src/sim/trader.js');
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [];
  assert.equal(aidReady(profile), true, '新存檔一開始就能領');
  assert.equal(claimAid(world, profile), null);
  const gun = p.inv.find((s) => s.id === 'pistol_old');
  assert.equal(gun.mag, 8, '彈匣裡先裝好 8 發');
  assert.equal(p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0), 8);
  assert.equal(p.inv.find((s) => s.id === 'med_bandage').n, 3);
  assert.match(claimAid(world, profile), /已經領過/, '領了就不能再領');
  // 一進去就放棄、斷線、房主提早結束：不算
  aidAfterRaid(profile, { seconds: 20 });
  assert.equal(aidReady(profile), false, '馬上放棄不算');
  aidAfterRaid(profile, { seconds: AID_MIN_RAID });
  assert.equal(aidReady(profile), true, '待滿 3 分鐘就算');
  for (const r of [{ died: true, seconds: 5 }, { extracted: true, seconds: 60 }]) {
    profile.aidOk = false;
    aidAfterRaid(profile, r);
    assert.equal(aidReady(profile), true, JSON.stringify(r));
  }
  // 還沒領的：這一局不算也不會不見
  aidAfterRaid(profile, { seconds: 1 });
  assert.equal(aidReady(profile), true);
  // 存檔：領過的紀錄會留著
  profile.aidOk = false;
  const s = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(s.aidOk, false);
});

test('免費補給：送的就是一般的東西（能賣、能和同名的疊在一起）；舊存檔的「送的」標記會拿掉', async () => {
  const { claimAid, sell, sellPrice } = await import('../src/sim/trader.js');
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [makeItem(world, 'med_bandage', 1)];
  claimAid(world, profile);
  const meds = p.inv.filter((s) => s.id === 'med_bandage');
  assert.equal(meds.length, 1, '疊在一起');
  assert.equal(meds[0].n, 4);
  assert.ok(sellPrice(meds[0]) > 0);
  assert.ok(sell(p, world.stash, profile, meds[0].uid) > 0, '可以賣');
  // 舊存檔：送的標記拿掉；以前記的「哪一局領過了」換成現在的格式
  const old = newProfile();
  delete old.aidOk;
  old.aidRaid = 3;
  old.stats.raids = 3;
  old.loadout.inv = [{ id: 'med_bandage', n: 2, gift: true }];
  old.stash.push({ id: 'pistol_old', n: 1, gift: true, mag: 8, ammoId: 'ammo_9mm', magGift: true });
  const s = sanitizeProfile(JSON.parse(JSON.stringify(old)));
  assert.equal(s.aidOk, false, '這一局領過了');
  assert.ok(!s.loadout.inv.some((x) => x.gift));
  assert.ok(!s.stash.some((x) => x.gift || x.magGift));
  assert.equal(sanitizeProfile({ ...JSON.parse(JSON.stringify(old)), aidRaid: 2 }).aidOk, true, '上一局領的，這一局還沒領');
});

test('換子彈：背包和倉庫放不下退出來的子彈就不換（不會憑空消失）', async () => {
  const { startReload } = await import('../src/sim/combat.js');
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  const gun = makeItem(world, 'pistol_old');
  gun.mag = 8;
  gun.ammoId = 'ammo_9mm';
  p.weapons[1] = gun;
  p.slot = 1;
  const g = makeItem(world, 'ammo_9mm', 60);
  g.n = 60; // 已經疊滿了
  p.inv = [g, makeItem(world, 'ammo_9mm_ap', 20)];
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
  world.stash.items = [];
  while (world.stash.items.length < world.stash.capacity) world.stash.items.push(makeItem(world, 'loot_goldbar', 1));
  world.events.splice(0);
  assert.equal(startReload(world, p, 'ammo_9mm_ap'), false);
  assert.ok(world.events.some((ev) => ev.type === 'notice' && /滿了/.test(ev.text)));
  assert.equal(gun.mag, 8);
});
