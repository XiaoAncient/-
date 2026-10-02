import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { armorFactor, armorResult, applyDamage, fire, updateBullets } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { WEAPONS, headshotChance } from '../src/data/items.js';
import { findPath } from '../src/sim/pathfind.js';
import { canHear, emitNoise } from '../src/sim/noise.js';
import { DEFAULT_SEED } from '../src/config.js';

// 60×40 的空曠測試場，玩家在 (10.5, 20.5)
function arena(npcs = [], build) {
  const map = new GameMap(60, 40);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs });
  const p = world.player;
  p.angle = 0;
  // 測試用固定裝備（不受開局裝備調整影響）
  p.weapons = [makeItem(world, 'rifle_ar'), makeItem(world, 'pistol_old')];
  p.inv = [makeItem(world, 'ammo_762', 60), makeItem(world, 'ammo_9mm', 30)];
  p.armor = makeItem(world, 'armor_police');
  p.helmet = makeItem(world, 'helmet_hard');
  return world;
}

function step(world, input = {}, n = 1) {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
}

const npcs = (w) => w.entities.filter((e) => e.kind === 'npc');

test('穿甲 vs 護甲：固定公式（高 1 級 ×0.9、同級 ×0.6、低 1 級 ×0.25、低 2 級擦傷、低 3 級彈開）', () => {
  assert.equal(armorFactor(3, 0), 1);
  assert.equal(armorFactor(4, 3), 0.9);
  assert.equal(armorFactor(3, 3), 0.6);
  assert.equal(armorFactor(2, 3), 0.25);
  assert.equal(armorResult(1, 3).flat, 1);
  assert.equal(armorResult(1, 4).bounce, true);
  assert.equal(armorResult(1, 6).bounce, true);
});

test('普通子彈打 3 級甲只剩 1 點，打 4 級甲彈開；掃射磨得穿但要很多發', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: 0, noArmor: true }]);
  const t = npcs(world)[0];
  t.armor = makeItem(world, 'armor_military');
  applyDamage(world, t, 24, 1, false, 1, world.player, WEAPONS.pistol_old);
  assert.equal(t.hp, 79, '3 級甲：只掉 1 點');
  t.armor = makeItem(world, 'armor_heavy');
  const dur = t.armor.dur;
  world.events.length = 0;
  for (let i = 0; i < 50; i++) applyDamage(world, t, 24, 1, false, 1, world.player, WEAPONS.pistol_old);
  assert.equal(t.hp, 79, '4 級甲：全部彈開');
  assert.ok(world.events.every((ev) => ev.type !== 'hit' || ev.bounced), '命中事件要標記彈開');
  assert.ok(t.armor.dur < dur && t.armor.dur > dur * 0.3, `沒打穿也會磨損，但很少：50 發後耐久 ${dur} → ${t.armor.dur.toFixed(1)}`);
  // 一直掃射最後還是磨得穿，磨穿之後就擋不住了
  let n = 50;
  while (t.armor.dur > 0 && n < 1000) {
    applyDamage(world, t, 24, 1, false, 1, world.player, WEAPONS.pistol_old);
    n++;
  }
  assert.ok(n >= 60 && n <= 130, `普通手槍彈要 ${n} 發才磨穿 4 級甲`);
  applyDamage(world, t, 24, 1, false, 1, world.player, WEAPONS.pistol_old);
  assert.equal(t.hp, 79 - 24, '磨穿之後吃全額傷害');
});

test('霰彈的基本磨損整發只算一次：鹿彈磨甲不會比其他普通子彈快好幾倍，獨頭彈比鹿彈快', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: 0, noArmor: true }]);
  const t = npcs(world)[0];
  const shellsToBreak = (pellets, dmg, pen) => {
    t.hp = 1e9;
    t.armor = makeItem(world, 'armor_heavy');
    let n = 0;
    while (t.armor.dur > 0 && n < 500) {
      world.time += 1;
      for (let i = 0; i < pellets; i++) applyDamage(world, t, dmg, pen, false, 1, world.player, WEAPONS.shotgun_pump, 1 / pellets);
      n++;
    }
    return n;
  };
  const buck = shellsToBreak(8, 11, 1);
  const slug = shellsToBreak(1, 11 * 5.5, 2);
  assert.ok(buck >= 25, `鹿彈要 ${buck} 發才磨穿 4 級甲`);
  assert.ok(slug < buck, `獨頭彈 ${slug} 發、鹿彈 ${buck} 發`);
});

test('爆頭率依稀有度、武器類型、瞄準計算', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  near(headshotChance(WEAPONS.pistol_old, false), 0.05);
  near(headshotChance(WEAPONS.rifle_ar, true), 0.12 + 0.03 + 0.03);
  near(headshotChance(WEAPONS.shotgun_pump, false), 0.025);
  near(headshotChance(WEAPONS.sniper_bolt, true), 0.16 + 0.08 + 0.03);
});

test('實際開槍的爆頭比例符合爆頭率', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: Math.PI, weapon: 'pistol_old', noArmor: true }]);
  const p = world.player;
  const target = npcs(world)[0];
  target.hp = 1e9;
  let hits = 0;
  let heads = 0;
  for (let i = 0; i < 3000; i++) {
    p.fireCd = 0;
    p.bloom = 0;
    p.weapons[0].mag = 30;
    world.events.length = 0;
    fire(world, p, 0, true, false);
    while (world.bullets.length) updateBullets(world, 1 / 60);
    for (const ev of world.events) {
      if (ev.type !== 'hit') continue;
      hits++;
      if (ev.headshot) heads++;
    }
  }
  const rate = heads / hits;
  const expected = headshotChance(WEAPONS.rifle_ar, true);
  assert.ok(hits > 2900, `命中 ${hits} 次`);
  assert.ok(Math.abs(rate - expected) < 0.03, `爆頭比例 ${rate.toFixed(3)}，應接近 ${expected}`);
});

test('護甲會減傷而且會磨損', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: Math.PI, noArmor: true }]);
  const t = npcs(world)[0];
  t.armor = { cls: 3, dur: 100, max: 100 };
  applyDamage(world, t, 28, 3, false, 1, world.player, WEAPONS.rifle_ar);
  assert.ok(Math.abs(t.hp - (80 - 28 * 0.6)) < 1e-9, `hp=${t.hp}`);
  assert.ok(t.armor.dur < 100);
  // 爆頭打頭盔，沒有頭盔就吃全額
  applyDamage(world, t, 10, 3, true, 2, world.player, WEAPONS.rifle_ar);
  assert.ok(Math.abs(t.hp - (80 - 28 * 0.6 - 20)) < 1e-9);
});

test('步槍幾發就能打倒沒穿護甲的拾荒者', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: 0, weapon: 'pistol_old', noArmor: true }]);
  const t = npcs(world)[0];
  for (let i = 0; i < 60 && !t.dead; i++) step(world, { aiming: true, fireHeld: true, aimX: 20.5, aimY: 20.5 });
  assert.equal(t.dead, true);
  assert.ok(world.player.weapons[0].mag >= 30 - 4, `花了 ${30 - world.player.weapons[0].mag} 發`);
});

test('牆擋子彈；灌木、關著的門不擋', () => {
  for (const [block, blocks] of [[B.WALL, true], [B.BUSH, false], [B.DOOR, false]]) {
    const world = arena([{ x: 20.5, y: 20.5, angle: 0, noArmor: true }], (m) => {
      for (let y = 0; y < 40; y++) m.setBlock(15, y, block);
    });
    const t = npcs(world)[0];
    step(world, { aiming: true, fireHeld: true, aimX: 20.5, aimY: 20.5 }, 30);
    assert.equal(t.hp < 80, !blocks, `地物 ${block}：hp=${t.hp}`);
  }
});

test('聲音隔著牆只傳一半遠', () => {
  const world = arena([], (m) => {
    for (let y = 0; y < 40; y++) m.setBlock(15, y, B.WALL);
  });
  const n = emitNoise(world, 10.5, 20.5, 20, 'gun', world.player.id);
  assert.equal(canHear(world, n, 22.5, 20.5), false, '隔牆 12 格聽不到');
  assert.equal(canHear(world, n, 18.5, 20.5), true, '隔牆 8 格聽得到');
  assert.equal(canHear(world, n, 10.5, 35.5), true, '沒隔牆 15 格聽得到');
});

test('尋路會穿過門，沒有門就找不到路', () => {
  const room = (m, withDoor) => {
    for (let i = 20; i <= 30; i++) {
      m.setBlock(i, 10, B.WALL);
      m.setBlock(i, 20, B.WALL);
      m.setBlock(20, i - 10, B.WALL);
      m.setBlock(30, i - 10, B.WALL);
    }
    m.setBlock(25, 20, withDoor ? B.DOOR : B.WALL);
  };
  const a = new GameMap(60, 40);
  room(a, true);
  const path = findPath(a, 25, 30, 25, 15);
  assert.ok(path, '應該找得到路');
  assert.ok(path.some(([x, y]) => Math.floor(x) === 25 && Math.floor(y) === 20), '路徑要經過門');
  const b = new GameMap(60, 40);
  room(b, false);
  assert.equal(findPath(b, 25, 30, 25, 15), null);
});

test('拾荒者聽到槍聲會過來查看', () => {
  const world = arena([{ x: 32.5, y: 20.5, angle: 0, weapon: 'pistol_old' }]);
  const npc = npcs(world)[0];
  step(world, { firePressed: true, aimX: 10.5, aimY: 5.5 }, 1);
  assert.ok(world.player.weapons[0].mag < 30, '點一下全自動武器也要開槍');
  step(world, {}, 5);
  assert.equal(npc.state, 'investigate');
  assert.ok(Math.hypot(npc.goal.x - 10.5, npc.goal.y - 20.5) < 5, '要往槍聲的方向去');
});

test('拾荒者看到你會開火，而且有反應時間', () => {
  const world = arena([{ x: 17.5, y: 20.5, angle: Math.PI, weapon: 'smg_worn', noArmor: true }]);
  const npc = npcs(world)[0];
  const p = world.player;
  step(world, {}, 12); // 0.2 秒：還來不及開槍
  assert.equal(p.hp, 100);
  for (let i = 0; i < 360 && p.hp === 100; i++) step(world);
  assert.ok(p.hp < 100, `玩家 hp=${p.hp}`);
  assert.equal(npc.state, 'combat');
});

test('子彈會飛：橫著跑的目標可以閃掉遠處的子彈，站著不動就會被打中', () => {
  const trial = (moveY) => {
    const world = arena([{ x: 25.5, y: 20.5, angle: Math.PI, weapon: 'pistol_old', noArmor: true }]);
    const target = npcs(world)[0];
    target.hp = 1e9;
    const p = world.player;
    // 對 15 格外的目標開 20 槍；步槍子彈飛 0.2 秒，橫移的人會移動約 0.64 格（比身體還寬）
    let hits = 0;
    for (let i = 0; i < 20; i++) {
      p.fireCd = 0;
      p.bloom = 0;
      p.weapons[0].mag = 30;
      world.events.length = 0;
      fire(world, p, Math.atan2(target.y - p.y, target.x - p.x), true, false);
      for (let k = 0; k < 60 && world.bullets.length; k++) {
        target.y += moveY / 60;
        updateBullets(world, 1 / 60);
      }
      hits += world.events.filter((ev) => ev.type === 'hit').length;
    }
    return hits;
  };
  const still = trial(0);
  const strafing = trial(3.2);
  assert.ok(still >= 18, `不動時命中 ${still}/20`);
  assert.ok(strafing <= 4, `橫移時命中 ${strafing}/20`);
});

test('拾荒者的聽力比聲音半徑短', () => {
  const world = arena([{ x: 40.5, y: 20.5, angle: 0, weapon: 'pistol_old' }]);
  const npc = npcs(world)[0];
  // 手槍 35 格 × 0.6 = 21 格；拾荒者在 30 格外聽不到
  world.player.weapons = [world.player.weapons[1]];
  world.player.slot = 0;
  step(world, { firePressed: true, aimX: 10.5, aimY: 5.5 }, 1);
  step(world, {}, 5);
  assert.notEqual(npc.state, 'investigate');
});

test('一般擊殺倒地，一瞬間的重擊會打成肉塊', () => {
  const world = arena([
    { x: 20.5, y: 20.5, angle: 0, noArmor: true },
    { x: 20.5, y: 25.5, angle: 0, noArmor: true },
  ]);
  const [a, b] = npcs(world);
  const p = world.player;
  applyDamage(world, a, 50, 3, false, 1, p, WEAPONS.rifle_ar);
  applyDamage(world, a, 40, 3, false, 1, p, WEAPONS.rifle_ar);
  applyDamage(world, a, 10, 3, false, 1, p, WEAPONS.rifle_ar);
  assert.equal(a.dead, true);
  assert.equal(a.gibbed, true, '0.15 秒內吃了 100 傷害（超過最大血量 1.1 倍）要變肉塊');
  world.time += 1;
  applyDamage(world, b, 60, 3, false, 1, p, WEAPONS.rifle_ar);
  world.time += 1;
  applyDamage(world, b, 28, 3, false, 1, p, WEAPONS.rifle_ar);
  assert.equal(b.dead, true);
  assert.equal(b.gibbed, false, '分開幾槍打死只會倒地');
  assert.ok(Math.abs(b.deathAngle - Math.atan2(b.y - p.y, b.x - p.x)) < 1e-9, '往中彈方向倒');
});

test('全自動步槍連射打死只會倒地，不會變肉塊', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: 0, noArmor: true }]);
  const t = npcs(world)[0];
  for (let i = 0; i < 3; i++) {
    applyDamage(world, t, 28, 3, false, 1, world.player, WEAPONS.rifle_ar);
    world.time += 60 / WEAPONS.rifle_ar.rpm;
  }
  assert.equal(t.dead, true);
  assert.equal(t.gibbed, false);
});

test('蹲在牆後面不會被發現', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: Math.PI, weapon: 'pistol_old' }], (m) => {
    for (let y = 0; y < 40; y++) m.setBlock(14, y, B.WALL);
  });
  step(world, { crouchPressed: true }, 1);
  step(world, {}, 300);
  assert.notEqual(npcs(world)[0].state, 'combat');
  assert.equal(world.player.hp, 100);
});

test('玩家被打死會記錄是誰、用什麼打的', () => {
  const world = arena([{ x: 20.5, y: 20.5, angle: Math.PI, weapon: 'pistol_old', noArmor: true }]);
  const p = world.player;
  applyDamage(world, p, 500, 1, false, 1, npcs(world)[0], WEAPONS.pistol_old);
  assert.equal(p.dead, true);
  assert.deepEqual(world.over, { killer: '拾荒者', weapon: '老舊手槍', rarity: 'common' });
});

test('同樣的種子和輸入，結果完全一樣（區網連線的基礎）', () => {
  const run = () => {
    const world = createWorld(DEFAULT_SEED);
    for (let i = 0; i < 900; i++) {
      stepWorld(world, {
        ...emptyInput(),
        moveY: -1,
        sprint: i % 200 < 80,
        aimX: world.player.x + Math.cos(i / 30),
        aimY: world.player.y - 3,
        fireHeld: i % 90 < 10,
      });
    }
    return JSON.stringify(world.entities.map((e) => [e.x.toFixed(6), e.y.toFixed(6), e.hp, e.state ?? '']));
  };
  assert.equal(run(), run());
});

test('哨兵固守崗位：不巡邏，聽到聲音只轉頭看，不會離開', () => {
  const world = arena([{ x: 30.5, y: 20.5, angle: Math.PI / 2, guard: true }]);
  const g = npcs(world)[0];
  step(world, {}, 60 * 20);
  assert.ok(Math.hypot(g.x - 30.5, g.y - 20.5) < 1.3, '20 秒內不離開崗位');
  // 背後有槍聲
  emitNoise(world, 30.5, 8.5, 40, 'gun', world.player.id);
  step(world, {}, 60 * 3);
  assert.ok(Math.hypot(g.x - 30.5, g.y - 20.5) < 1.3, '聽到槍聲也不離開');
  assert.ok(Math.abs(g.look - -Math.PI / 2) < 0.3, '轉頭看聲音的方向');
});

test('哨兵交戰時不追出去，追丟就回崗位', () => {
  const world = arena([{ x: 30.5, y: 20.5, angle: Math.PI, guard: true, noArmor: true }]);
  const g = npcs(world)[0];
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  p.x = p.px = 24.5;
  step(world, {}, 60 * 2);
  assert.equal(g.state, 'combat');
  // 玩家跑走、躲到遠處
  p.x = p.px = 55.5;
  p.y = p.py = 2.5;
  step(world, {}, 60 * 15);
  assert.ok(Math.hypot(g.x - 30.5, g.y - 20.5) < 5.5, `哨兵跑到 (${g.x.toFixed(1)}, ${g.y.toFixed(1)})`);
  assert.notEqual(g.state, 'chase');
});
