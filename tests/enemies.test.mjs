import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B, F } from '../src/sim/tiles.js';
import { applyDamage, dealDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS, WEAPONS } from '../src/data/items.js';
import { DEFAULT_SEED } from '../src/config.js';

// 空曠的測試場，玩家在 (10.5, 20.5) 面向東邊。npcs：[{ type, x, y, angle, ... }]
function arena(npcs = [], build, w = 80, h = 40) {
  const map = new GameMap(w, h);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  return world;
}

function step(world, input = {}, n = 1) {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
}

const npcsOf = (world, type) => world.entities.filter((e) => e.kind === 'npc' && e.type === type);

test('預設地圖上有傭兵、祠主、野狗、霧屍、霧中人', () => {
  const world = createWorld(DEFAULT_SEED);
  assert.ok(npcsOf(world, 'merc').length >= 9);
  assert.equal(npcsOf(world, 'boss').length, 1);
  assert.equal(npcsOf(world, 'mistman').length, 1);
  assert.equal(npcsOf(world, 'dog').length, 8);
  assert.ok(npcsOf(world, 'zombie').length >= 15);
  // 每一個都站在走得到的地方（不在牆裡、水裡）
  for (const e of world.entities) {
    if (e.kind !== 'npc') continue;
    assert.ok(!world.map.isSolid(Math.floor(e.x), Math.floor(e.y)), `${e.name} 在 (${e.x}, ${e.y}) 卡在牆裡`);
  }
});

test('Boss 一定帶著傳說級的東西；傭兵是菁英、裝備比拾荒者好', () => {
  for (const seed of [1, 2, 3]) {
    const world = createWorld(seed);
    const boss = npcsOf(world, 'boss')[0];
    assert.equal(boss.hp, ENEMIES.boss.hp);
    assert.equal(boss.skill, 'boss');
    assert.ok(boss.carry.some((it) => it.id === 'melee_ritual'));
    const mist = npcsOf(world, 'mistman')[0];
    assert.ok(mist.carry.some((it) => it.id === 'loot_mistheart'));
    for (const m of npcsOf(world, 'merc')) {
      assert.equal(m.skill, 'elite');
      assert.ok(m.armor && m.armor.cls >= 2);
      assert.ok(Object.hasOwn(ENEMIES.merc.weapons, m.weapons[0].id));
    }
  }
});

test('Boss 的 HP 只比一般敵人高一些（不會打不死）', () => {
  assert.ok(ENEMIES.boss.hp <= 250);
  assert.ok(ENEMIES.mistman.hp <= 250);
});

test('只有特定敵人才有的東西，箱子裡搜不到', () => {
  const world = createWorld(DEFAULT_SEED);
  for (const c of world.containers) {
    for (const it of c.items) assert.ok(!ITEMS[it.id].special, `${c.kind} 裡有 ${it.id}`);
  }
});

test('野狗看到你會衝過來咬，咬死了死亡畫面寫「野狗」', () => {
  const world = arena([{ type: 'dog', x: 20.5, y: 20.5 }]);
  const p = world.player;
  const dog = npcsOf(world, 'dog')[0];
  let bites = 0;
  for (let i = 0; i < 60 * 30 && !p.dead; i++) {
    step(world);
    bites += world.events.filter((e) => e.type === 'bite' && e.hit).length;
    world.events.length = 0;
  }
  assert.ok(bites >= 1);
  assert.ok(p.dead);
  assert.ok(Math.hypot(dog.x - p.x, dog.y - p.y) < 1.5);
  assert.notEqual(dog.state, 'hunt', '咬死了就不追了');
  assert.equal(p.result.killer, '野狗');
  assert.equal(p.result.weapon, '野狗的利牙');
});

test('撲咬之前有準備動作：咬下去的那一刻不在攻擊範圍就咬不到', () => {
  const world = arena([{ type: 'dog', x: 12.2, y: 20.5 }]);
  const p = world.player;
  const dog = npcsOf(world, 'dog')[0];
  // 等牠開始撲
  for (let i = 0; i < 600 && !dog.bite; i++) step(world);
  assert.ok(dog.bite);
  // 撲下去之前閃開（直接移走，模擬往旁邊翻滾）
  p.x = p.px = 10.5;
  p.y = p.py = 26;
  let hit = null;
  for (let i = 0; i < 30 && hit === null; i++) {
    step(world);
    const ev = world.events.find((e) => e.type === 'bite');
    if (ev) hit = ev.hit;
    world.events.length = 0;
  }
  assert.equal(hit, false);
  assert.equal(p.hp, 100);
});

test('野狗不會開門：躲進房間把門關上就安全', () => {
  // 玩家在一間小屋裡（門關著），野狗在外面
  const world = arena([{ type: 'dog', x: 30.5, y: 20.5 }], (map) => {
    for (let y = 16; y <= 24; y++) for (let x = 6; x <= 14; x++) {
      if (x === 6 || x === 14 || y === 16 || y === 24) map.setBlock(x, y, B.WALL);
    }
    map.setBlock(14, 20, B.DOOR);
  });
  const p = world.player;
  const dog = npcsOf(world, 'dog')[0];
  // 野狗知道你在哪（聞得到），但進不來
  dog.targetId = p.id;
  dog.state = 'hunt';
  dog.lastSeen = { x: p.x, y: p.y };
  for (let i = 0; i < 60 * 20; i++) step(world);
  assert.equal(p.hp, 100);
  assert.equal(world.map.getBlock(14, 20), B.DOOR);
  assert.ok(dog.x > 14, '野狗還在屋外');
});

test('霧屍會開門', () => {
  const world = arena([{ type: 'zombie', x: 20.5, y: 20.5 }], (map) => {
    for (let y = 16; y <= 24; y++) for (let x = 6; x <= 14; x++) {
      if (x === 6 || x === 14 || y === 16 || y === 24) map.setBlock(x, y, B.WALL);
    }
    map.setBlock(14, 20, B.DOOR);
  });
  const p = world.player;
  const z = npcsOf(world, 'zombie')[0];
  z.targetId = p.id;
  z.state = 'hunt';
  z.lastSeen = { x: p.x, y: p.y };
  for (let i = 0; i < 60 * 20 && p.hp === 100; i++) step(world);
  assert.ok(p.hp < 100, '霧屍開門進來咬人');
});

test('野狗追氣味：看不到也追得到，但你走進淺水氣味就斷了', () => {
  // 一道牆擋住視線；牆後面有一條淺水溝
  const world = arena([{ type: 'dog', x: 40.5, y: 20.5 }], (map) => {
    for (let y = 0; y < 40; y++) for (let x = 20; x <= 22; x++) map.setFloor(x, y, F.WATER);
  });
  const p = world.player;
  const dog = npcsOf(world, 'dog')[0];
  dog.targetId = p.id;
  dog.state = 'hunt';
  dog.lastSeen = { x: 30, y: 20 };
  // 玩家在牠背後很遠、看不到的地方：氣味追得到
  p.x = p.px = 30.5;
  p.y = p.py = 5.5;
  dog.angle = 0;
  step(world, {}, 5);
  assert.equal(dog.scentLost, false);
  assert.ok(Math.hypot(dog.lastSeen.x - p.x, dog.lastSeen.y - p.y) < 0.5);
  // 站進淺水：氣味斷了
  p.x = p.px = 21.5;
  p.y = p.py = 5.5;
  dog.angle = Math.PI / 2; // 背對你，看不到
  step(world, {}, 2);
  assert.equal(dog.scentLost, true);
});

test('霧屍會被遠處的槍聲引過去', () => {
  const world = arena([{ type: 'zombie', x: 45.5, y: 20.5 }], null, 90, 40);
  const p = world.player;
  const z = npcsOf(world, 'zombie')[0];
  p.weapons = [makeItem(world, 'rifle_ar'), null];
  p.weapons[0].mag = 30;
  p.weapons[0].ammoId = 'ammo_762';
  p.slot = 0;
  p.angle = -Math.PI / 2; // 朝北邊開槍，不是朝著霧屍
  const d0 = Math.hypot(z.x - p.x, z.y - p.y);
  assert.ok(d0 > ENEMIES.zombie.vision);
  step(world, { fireHeld: true, firePressed: true, aimX: p.x, aimY: p.y - 5 });
  step(world, {}, 60 * 4);
  assert.ok(z.state === 'investigate' || z.state === 'hunt' || z.state === 'search');
  assert.ok(Math.hypot(z.x - p.x, z.y - p.y) < d0 - 3, '霧屍往槍聲的方向走');
});

test('野狗叫一聲，同一群的都會來', () => {
  const world = arena([
    { type: 'dog', x: 20.5, y: 20.5, pack: 1, angle: Math.PI },
    { type: 'dog', x: 30.5, y: 20.5, pack: 1, angle: 0 }, // 背對玩家、看不到
    { type: 'dog', x: 30.5, y: 30.5, pack: 2, angle: 0 }, // 別群的
  ]);
  const [a, b, c] = npcsOf(world, 'dog');
  for (let i = 0; i < 60 && a.state !== 'hunt'; i++) step(world);
  assert.equal(a.state, 'hunt');
  step(world, {}, 2);
  assert.equal(b.state, 'hunt');
  assert.notEqual(c.state, 'hunt');
});

test('霧中人看不到遠處，但聽得到腳步聲', () => {
  const world = arena([{ type: 'mistman', x: 20.5, y: 20.5, angle: Math.PI }]);
  const p = world.player;
  const m = npcsOf(world, 'mistman')[0];
  // 站著不動、在 4 格外：沒發現
  p.x = p.px = 12.5;
  step(world, {}, 60 * 2);
  assert.notEqual(m.state, 'hunt');
  // 蹲著慢慢走也不太會被聽到
  // 跑起來：腳步聲很大，馬上撲過來
  step(world, { moveX: -1, sprint: true }, 30);
  assert.equal(m.state, 'hunt');
});

test('霧中人的硬皮：普通子彈幾乎沒用、穿甲彈有用，打頭沒有保護；刀砍一半傷害', () => {
  const world = arena([{ type: 'mistman', x: 40.5, y: 20.5 }]);
  const m = npcsOf(world, 'mistman')[0];
  const p = world.player;
  const hp0 = m.hp;
  applyDamage(world, m, 30, 1, false, 1, p, WEAPONS.rifle_ar);
  assert.ok(hp0 - m.hp <= 1, '普通子彈只擦傷');
  let hp = m.hp;
  applyDamage(world, m, 30, 3, false, 1, p, WEAPONS.rifle_ar);
  assert.ok(Math.abs(hp - m.hp - 18) < 1e-6, '穿甲彈 ×0.6');
  hp = m.hp;
  applyDamage(world, m, 30, 1, true, 2, p, WEAPONS.rifle_ar);
  assert.ok(Math.abs(hp - m.hp - 60) < 1e-6, '爆頭沒有保護');
  hp = m.hp;
  dealDamage(world, m, 40, p, { name: '刀' }, { melee: true });
  assert.ok(Math.abs(hp - m.hp - 20) < 1e-6, '刀砍一半');
});

test('霧屍的頭是弱點：比較容易爆頭', () => {
  const count = (type) => {
    const world = arena([{ type, x: 20.5, y: 20.5 }]);
    const e = world.entities.find((x) => x.kind === 'npc');
    const p = world.player;
    p.weapons = [makeItem(world, 'pistol_old'), null];
    p.slot = 0;
    let heads = 0;
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      e.hp = 1e9;
      e.x = e.px = 20.5;
      e.y = e.py = 20.5;
      e.state = 'idle';
      e.stateT = 99;
      e.armor = null;
      e.helmet = null;
      p.weapons[0].mag = 8;
      p.fireCd = 0;
      p.bloom = 0;
      step(world, { fireHeld: true, firePressed: true, aimX: 20.5, aimY: 20.5, aiming: true });
      step(world, {}, 30);
      for (const ev of world.events) {
        if (ev.type === 'hit' && ev.id === e.id) {
          hits++;
          if (ev.headshot) heads++;
        }
      }
      world.events.length = 0;
    }
    return heads / Math.max(1, hits);
  };
  const zombie = count('zombie');
  const scav = count('scav');
  assert.ok(zombie > scav + 0.15, `霧屍 ${zombie.toFixed(2)}、拾荒者 ${scav.toFixed(2)}`);
});

test('霧中人不會離開黑沼：你跑出牠的地盤就放棄', () => {
  const world = arena([{ type: 'mistman', x: 10.5, y: 10.5 }], null, 120, 40);
  const p = world.player;
  const m = npcsOf(world, 'mistman')[0];
  m.targetId = p.id;
  m.state = 'hunt';
  m.lastSeen = { x: p.x, y: p.y };
  // 玩家瞬間到很遠的地方（超出地盤），牠追出地盤就回去
  p.x = p.px = 100.5;
  p.y = p.py = 20.5;
  m.x = m.px = 10.5 + ENEMIES.mistman.leash + 1;
  step(world, {}, 3);
  assert.equal(m.state, 'wander');
  assert.equal(m.targetId, null);
});

test('拾荒者不理會野獸的叫聲', () => {
  const world = arena([
    { type: 'scav', x: 50.5, y: 20.5, angle: 0 },
    { type: 'dog', x: 20.5, y: 20.5 },
  ]);
  const scav = npcsOf(world, 'scav')[0];
  const dog = npcsOf(world, 'dog')[0];
  for (let i = 0; i < 60 && dog.state !== 'hunt'; i++) step(world);
  assert.equal(dog.state, 'hunt');
  step(world, {}, 5);
  assert.notEqual(scav.state, 'investigate');
});

test('打倒野獸可以搜屍體：野狗有機會有毛皮', () => {
  const world = createWorld(DEFAULT_SEED);
  const dogs = npcsOf(world, 'dog');
  assert.ok(dogs.some((d) => d.carry.some((it) => it.id === 'loot_hide')));
  const d = dogs[0];
  dealDamage(world, d, 999, world.player, WEAPONS.pistol_old, {});
  assert.ok(d.dead);
  const c = world.containerById.get(d.corpse);
  assert.equal(c.name, '野狗');
});

// 霧中人不會躲了（窮追不捨，見 mistman.test.mjs）；發瘋的院長還是會：被打痛了先退開躲著，過幾秒再撲回來
test('發瘋的院長被打痛了會先退開躲起來，過幾秒再撲回來', () => {
  const world = arena([{ type: 'director', x: 22.5, y: 20.5 }]); // 院長的地盤小（18 格）：你要在地盤裡
  const p = world.player;
  const m = npcsOf(world, 'director')[0];
  m.targetId = p.id;
  m.state = 'hunt';
  m.lastSeen = { x: p.x, y: p.y };
  step(world);
  applyDamage(world, m, 60, 6, false, 1, p, WEAPONS.rifle_ar);
  step(world, {}, 2);
  assert.equal(m.state, 'lurk');
  const d0 = Math.hypot(m.x - p.x, m.y - p.y);
  step(world, {}, 60);
  assert.ok(Math.hypot(m.x - p.x, m.y - p.y) > d0, '往遠離你的方向退');
  step(world, {}, 60 * 5);
  assert.equal(m.state, 'hunt');
});
