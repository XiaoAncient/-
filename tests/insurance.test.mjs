import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafehouse, syncProfile } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { makeItem } from '../src/sim/inventory.js';
import { INSURANCE, premium, insure, uninsure, insuredCount, departInsurance, settleInsurance, clearIns, claimInsurance } from '../src/sim/insurance.js';
import { GameHost } from '../src/net/host.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS, ITEMS } from '../src/data/items.js';
import { GAME_VERSION } from '../src/config.js';

// 裝備保險：最多 3 件、15%、只保一局；死掉、失蹤送回來，被別人撿走的回不來

test('保險：最多 3 件、保費是價值的 15%；取消會退錢；子彈、醫療品不能保', () => {
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv.push(makeItem(world, 'rifle_ar'), makeItem(world, 'helmet_police'));
  const items = [p.weapons[0], p.weapons[1], p.armor, ...p.inv.filter((s) => s.id === 'rifle_ar' || s.id === 'helmet_police')];
  const money = profile.money;
  assert.equal(insure(world, profile, items[0].uid), null);
  assert.equal(profile.money, money - premium(items[0]));
  const plain = makeItem(world, 'helmet_police'); // 沒有詞條
  assert.equal(premium(plain), Math.max(INSURANCE.min, Math.round(ITEMS.helmet_police.value * INSURANCE.rate)), '價值的 15%');
  insure(world, profile, items[1].uid);
  insure(world, profile, items[2].uid);
  assert.match(insure(world, profile, items[3].uid), /最多只能保 3 件/);
  assert.equal(insuredCount(p), 3);
  const ammo = p.inv.find((s) => s.id.startsWith('ammo_'));
  assert.match(insure(world, profile, ammo.uid), /只能保/);
  const before = profile.money;
  assert.equal(uninsure(world, profile, items[0].uid), null);
  assert.equal(profile.money, before + premium(items[0]), '退錢');
  assert.equal(insuredCount(p), 2);
});

test('保險：單人死了全部送回來（到商人那裡領）；撤離成功保險就結束；存檔留得住', () => {
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const p = world.player;
  insure(world, profile, p.weapons[0].uid);
  insure(world, profile, p.armor.uid);
  syncProfile(world, profile);
  departInsurance(profile);
  assert.equal(profile.insured.length, 2);
  const saved = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(saved.insured.length, 2, '出發時的樣子存起來了');
  assert.ok(saved.loadout.weapons[0].ins, '身上的記號也在');
  // 死了（單人）：全部送回來
  assert.equal(settleInsurance(profile, 'all'), 2);
  clearIns(profile);
  assert.equal(profile.insReturn.length, 2);
  assert.ok(!profile.insReturn.some((d) => d.ins), '送回來的不再有保險');
  // 回到安全屋領
  const home = createSafehouse(profile);
  home.player.inv = [];
  assert.equal(claimInsurance(home, profile), null);
  assert.equal(profile.insReturn.length, 0);
  assert.ok(home.player.inv.some((s) => s.id === p.weapons[0].id));
  // 撤離成功：保險結束，什麼都不送
  profile.insured = [];
  assert.equal(settleInsurance(profile, 'all'), 0);
});

test('保險（連線）：死了離開時，屍體上還在的送回來；被別人撿走的回不來', () => {
  const host = new GameHost({ seed: 5, code: '123456' });
  const join = (name, loadout) => {
    const s = host.connect(() => {}, () => {});
    host.hello(s, { t: 'hello', v: GAME_VERSION, code: '123456', name, loadout });
    return s;
  };
  const profile = newProfile();
  const L = JSON.parse(JSON.stringify(profile.loadout));
  L.weapons[0].ins = 'r0-1';
  L.armor.ins = 'r0-2';
  const a = join('A', L);
  const b = join('B');
  assert.equal(a.insTokens.size, 2);
  const npc = host.world.entities.find((e) => e.kind === 'npc');
  dealDamage(host.world, a.player, 10000, npc, WEAPONS.pistol_old);
  assert.ok(a.player.dead);
  const corpse = host.world.containers.find((c) => c.kind === 'corpse' && c.entityId === a.player.id);
  // B 撿走 A 的主武器（保了險的）
  const gun = corpse.items.find((it) => it.ins === 'r0-1');
  corpse.items.splice(corpse.items.indexOf(gun), 1);
  b.player.inv.push(gun);
  assert.deepEqual(host.claimInsurance(a), ['r0-2'], '只有還在屍體上的防彈衣回得來');
  assert.ok(!corpse.items.some((it) => it.ins === 'r0-2'), '收回去了：別人撿不到，不會變兩份');
  assert.deepEqual(host.claimInsurance(a), [], '只算一次');
  // 還活著的人不能拿保險
  const c = join('C', L);
  assert.deepEqual(host.claimInsurance(c), []);
  // 存檔：保險的記號最多 5 個（保險顧問最高級），安全包裡的不算
  const p2 = newProfile();
  p2.loadout.inv = ['rifle_ar', 'rifle_556', 'smg_worn', 'pistol_service', 'rifle_carbine', 'shotgun_pump'].map((id, i) => ({ id, n: 1, ins: `x${i}` }));
  const s = sanitizeProfile(JSON.parse(JSON.stringify(p2)));
  assert.equal(s.loadout.inv.filter((d) => d.ins).length, 5);
});
