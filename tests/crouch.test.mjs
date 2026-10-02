import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { currentSpread, fire, CROUCH } from '../src/sim/combat.js';
import { canSee } from '../src/sim/ai.js';
import { coverHides, COVER } from '../src/sim/visibility.js';
import { makeItem } from '../src/sim/inventory.js';
import { WEAPONS } from '../src/data/items.js';
import { GameHost, encodeEntity } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

// 蹲下：準度變好、外觀不同（連線時別人也看得到）、蹲在沙包後面遠處的人看不到

function arena(npcs = []) {
  const map = new GameMap(60, 30);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  world.player.weapons[0] = makeItem(world, 'rifle_ar');
  world.player.slot = 0;
  return world;
}

test('蹲下：散佈小 25%，蹲著移動的散佈懲罰減半', () => {
  const world = arena();
  const p = world.player;
  const def = WEAPONS.rifle_ar;
  p.bloom = 0;
  const stand = currentSpread(p, def, false, false);
  const standMove = currentSpread(p, def, false, true);
  p.crouching = true;
  assert.ok(Math.abs(currentSpread(p, def, false, false) - stand * CROUCH.spread) < 1e-9);
  assert.ok(currentSpread(p, def, false, true) - currentSpread(p, def, false, false) < standMove - stand, '蹲著移動的懲罰比較小');
  assert.ok(currentSpread(p, def, true, false) < currentSpread(p, def, false, false), '蹲著瞄準還是更準');
});

test('蹲下：後座力小 20%', () => {
  const world = arena();
  const p = world.player;
  p.bloom = 0;
  fire(world, p, 0, false, false);
  const stand = p.bloom;
  p.bloom = 0;
  p.fireCd = 0;
  p.crouching = true;
  fire(world, p, 0, false, false);
  assert.ok(Math.abs(p.bloom - stand * CROUCH.recoil) < 1e-9);
});

test('掩護：蹲在沙包後面，遠處的敵人看不到；站起來、靠太近、旁邊沒有沙包都看得到', () => {
  const world = arena([{ x: 24.5, y: 15.5, angle: Math.PI }]); // 14 格外（視野 17 格內）
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  world.map.setBlock(11, 15, B.BARRIER); // 玩家東邊緊貼著沙包
  assert.equal(canSee(world, n, p), true, '站著：沙包看得過去');
  p.crouching = true;
  assert.equal(canSee(world, n, p), false, '蹲下：躲在沙包後面');
  n.x = p.x + COVER.minDist - 0.5;
  assert.equal(canSee(world, n, p), true, '靠得很近還是看得到');
  n.x = 10.5;
  n.y = 27.5; // 換個角度（正南方）：視線沒經過沙包
  n.angle = Math.atan2(p.y - n.y, p.x - n.x);
  assert.equal(canSee(world, n, p), true, '沙包不在中間就沒用');
  assert.equal(coverHides(world.map, 30.5, 15.5, { x: 10.5, y: 15.5, crouching: false }), false);
});

test('連線：蹲著的樣子會送給別人；蹲在沙包後面的人不送', () => {
  const host = new GameHost({ seed: 5, code: '123456' });
  const join = (name) => {
    const sess = host.connect(() => {}, () => {});
    host.hello(sess, { t: 'hello', v: GAME_VERSION, code: '123456', name });
    return sess;
  };
  const a = join('A');
  const b = join('B');
  const pa = a.player;
  const pb = b.player;
  // 搬到一塊空地
  const map = host.world.map;
  for (let y = 100; y < 110; y++) for (let x = 100; x < 125; x++) map.setBlock(x, y, B.NONE);
  for (const e of host.world.entities) if (e.kind === 'npc') e.dead = true;
  pa.x = pa.px = 102.5;
  pa.y = pa.py = 105.5;
  pb.x = pb.px = 112.5;
  pb.y = pb.py = 105.5;
  pb.crouching = true;
  assert.equal(encodeEntity(pb).cr, 1);
  assert.equal(host.canShow(pa, pb), true, '沒有沙包：看得到');
  const mirror = createMirror(5, pa.id);
  applySnapshot(mirror, host.snapshot(a, [], []));
  assert.equal(mirror.byId.get(pb.id).crouching, true, '加入的人那邊也知道他蹲著');
  map.setBlock(111, 105, B.BARRIER);
  assert.equal(host.canShow(pa, pb), false, '蹲在沙包後面：不送');
});

test('蹲著走：敵人沒看到就不會注意到你（貼在背後也一樣）；站著走到背後會被發現', () => {
  const world = arena([{ x: 20.5, y: 15.5, angle: 0 }]); // 敵人面向東邊（背對玩家）
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  n.state = 'idle';
  n.stateT = 99;
  p.x = p.px = 19.6; // 貼在背後
  p.crouching = true;
  assert.equal(canSee(world, n, p), false, '蹲著：背後察覺不到');
  for (let i = 0; i < 60; i++) stepWorld(world, { ...emptyInput(), moveY: i % 20 < 10 ? 0.3 : -0.3 });
  assert.notEqual(n.state, 'combat', '蹲著走的腳步聲不理會');
  assert.ok((n.awareness ?? 0) < 0.3, `沒有起疑：${n.awareness}`);
  p.crouching = false;
  assert.equal(canSee(world, n, p), true, '站著：貼身範圍背後也察覺得到');
});

test('背刺：近戰從背後砍沒發現你的敵人會爆擊；正面、已經發現你、用槍都不會', async () => {
  const { dealDamage, BACKSTAB, isBackstab } = await import('../src/sim/combat.js');
  const world = arena([{ x: 20.5, y: 15.5, angle: 0, noArmor: true }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  n.state = 'idle';
  n.stateT = 99;
  p.melee = makeItem(world, 'melee_knife');
  p.slot = 2;
  p.crouching = true;
  p.x = p.px = 19.6;
  p.y = p.py = 15.5;
  p.angle = 0;
  assert.equal(isBackstab(world, p, n), true);
  const events = [];
  for (let i = 0; i < 60 && !n.dead; i++) {
    stepWorld(world, { ...emptyInput(), firePressed: i === 0, aimX: n.x, aimY: n.y });
    events.push(...world.events.splice(0));
  }
  const hit = events.find((ev) => ev.type === 'hit' && ev.id === n.id);
  assert.ok(hit && hit.crit, '背刺');
  assert.equal(hit.damage, 34 * BACKSTAB.mult, '小刀 34 × 3');
  assert.ok(n.dead, '拾荒者一刀斃命');
  // 正面：不算
  const w2 = arena([{ x: 20.5, y: 15.5, angle: Math.PI }]);
  const n2 = w2.entities.find((e) => e.kind === 'npc');
  n2.state = 'idle';
  w2.player.x = 19.6;
  assert.equal(isBackstab(w2, w2.player, n2), false, '面對面');
  // 已經發現你：不算
  n2.angle = 0;
  n2.state = 'combat';
  assert.equal(isBackstab(w2, w2.player, n2), false, '交戰中');
  // 槍：沒有爆擊（dealDamage 沒有帶 crit）
  n2.state = 'idle';
  const before = n2.hp;
  dealDamage(w2, n2, 10, w2.player, WEAPONS.pistol_old);
  assert.equal(before - n2.hp, 10);
});

test('防彈衣的插袋：穿上多幾格；插袋裡有東西時，換成插袋少的或卸下來要放得下', async () => {
  const { capacity, extraSlots, BASE_SLOTS } = await import('../src/sim/inventory.js');
  const { ITEMS } = await import('../src/data/items.js');
  const world = arena();
  const p = world.player;
  p.backpack = null;
  p.armor = null;
  p.inv = [];
  assert.equal(capacity(p), BASE_SLOTS);
  p.armor = makeItem(world, 'armor_juggernaut');
  assert.equal(extraSlots(p.armor), ITEMS.armor_juggernaut.pouch);
  assert.equal(capacity(p), BASE_SLOTS + ITEMS.armor_juggernaut.pouch);
  // 插袋塞滿：卸不下來
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_can'));
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'unequip', slot: 'armor' }] });
  assert.ok(p.armor, '放不下就卸不下來');
  // 換成插袋比較少的：也不行
  const cloth = makeItem(world, 'armor_cloth');
  p.inv[0] = cloth;
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'equip', uid: cloth.uid }] });
  assert.equal(p.armor.id, 'armor_juggernaut');
  for (const id of ['armor_cloth', 'armor_police', 'armor_military', 'armor_heavy', 'armor_assault', 'armor_juggernaut']) assert.ok(ITEMS[id].pouch >= 1, id);
});

test('背刺：剛交過手、還在找你的敵人不算沒發現；放鬆 12 秒以後才算', async () => {
  const { isBackstab, BACKSTAB } = await import('../src/sim/combat.js');
  const world = arena([{ x: 20.5, y: 15.5, angle: 0 }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  p.x = p.px = 19.6;
  p.crouching = true;
  n.state = 'search';
  n.awareness = 0.6;
  n.alertAt = world.time - 3;
  assert.equal(isBackstab(world, p, n), false, '交手後 3 秒，還在搜索');
  n.alertAt = world.time - BACKSTAB.calm - 0.1;
  assert.equal(isBackstab(world, p, n), true, '放鬆下來了');
  // enterCombat 會記下時間
  const { enterCombat } = await import('../src/sim/ai.js');
  enterCombat(world, n, p);
  assert.equal(n.alertAt, world.time);
});

test('蹲著揮刀：準備動作的聲音敵人不理會，斜後方用斧頭砍也爆擊；站著揮刀他會轉頭', () => {
  const run = (crouch) => {
    const world = arena([{ x: 20.5, y: 15.5, angle: 0, noArmor: true }]);
    const p = world.player;
    const n = world.entities.find((e) => e.kind === 'npc');
    n.state = 'idle';
    n.stateT = 99;
    p.melee = makeItem(world, 'melee_axe');
    p.slot = 2;
    p.crouching = crouch;
    const a = (125 * Math.PI) / 180; // 敵人面向的 125 度（斜後方）
    p.x = p.px = n.x + Math.cos(a) * 0.9;
    p.y = p.py = n.y + Math.sin(a) * 0.9;
    const events = [];
    for (let i = 0; i < 40; i++) {
      stepWorld(world, { ...emptyInput(), firePressed: i === 0, aimX: n.x, aimY: n.y });
      events.push(...world.events.splice(0));
    }
    return events.find((ev) => ev.type === 'hit' && ev.id === n.id);
  };
  const quiet = run(true);
  assert.ok(quiet && quiet.crit, '蹲著：背刺');
  const loud = run(false);
  assert.ok(loud && !loud.crit, '站著：揮刀的聲音讓他轉頭，不算背刺');
});

test('蹲著死掉的玩家：屍體不會被沙包藏起來', () => {
  const world = arena();
  world.map.setBlock(11, 15, B.BARRIER);
  const t = { x: 10.5, y: 15.5, crouching: true, dead: false };
  assert.equal(coverHides(world.map, 30.5, 15.5, t), true);
  t.dead = true;
  assert.equal(coverHides(world.map, 30.5, 15.5, t), false);
});
