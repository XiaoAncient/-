import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';
import { canSee } from '../src/sim/ai.js';
import { smokeBlocks, THROW_RANGE } from '../src/sim/throwables.js';
import { quickHealChoice, startUse } from '../src/sim/medical.js';
import { THROWABLES, MEDS } from '../src/data/items.js';
import { PLAYER } from '../src/config.js';

// 空曠的測試場，玩家在 (10.5, 20.5)
function arena(npcs = [], build) {
  const map = new GameMap(60, 40);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  return world;
}
const step = (world, input = {}, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
const give = (world, id, n = 1) => {
  const it = makeItem(world, id, n);
  it.n = n;
  world.player.inv.push(it);
  return it;
};
// 不會動的假人
function dummy(world, x, y) {
  const d = {
    id: world.nextId++, kind: 'dummy', name: '假人', x, y, px: x, py: y, angle: 0, pangle: 0,
    radius: 0.34, hp: 1000, maxHp: 1000, dead: false, weapons: [], armor: null, helmet: null, recentDmg: 0, recentT: -1, lastHitBy: -1,
  };
  world.entities.push(d);
  world.byId.set(d.id, d);
  return d;
}

test('手榴彈丟到滑鼠的位置，引信時間到才爆炸；越近越痛', () => {
  const world = arena();
  const p = world.player;
  give(world, 'throw_frag', 2);
  const near = dummy(world, 18.5, 20.5);
  const far = dummy(world, 18.5, 25);
  step(world, { throw: 'frag', aimX: 18.5, aimY: 20.5 });
  assert.equal(world.throwables.length, 1);
  assert.equal(p.inv.find((it) => it.id === 'throw_frag').n, 1, '用掉一顆');
  step(world, {}, 60 * (THROWABLES.throw_frag.fuse - 0.2));
  assert.equal(near.hp, 1000, '還沒爆');
  const g = world.throwables[0];
  assert.ok(Math.hypot(g.x - 18.5, g.y - 20.5) < 0.3, '落在瞄準的位置');
  step(world, {}, 30);
  assert.equal(world.throwables.length, 0);
  assert.ok(near.hp < 1000 - 80, `近的受重傷（${1000 - near.hp}）`);
  assert.ok(far.hp > near.hp, '遠的傷比較輕');
  assert.ok(world.events.some((e) => e.type === 'explode'));
});

test('丟不過牆：碰到牆就停下來，牆後面的炸不到', () => {
  const world = arena([], (map) => {
    for (let y = 10; y < 30; y++) map.setBlock(15, y, B.WALL);
  });
  give(world, 'throw_frag');
  const behind = dummy(world, 17.5, 20.5);
  step(world, { throw: 'frag', aimX: 20.5, aimY: 20.5 });
  step(world, {}, 60 * 4);
  assert.equal(behind.hp, 1000);
  assert.ok(world.player.hp < PLAYER.hp, '炸到自己（丟太近了）');
});

test('最遠只能丟 14 格；丟得過圍籬、沙包', () => {
  const world = arena([], (map) => {
    for (let y = 10; y < 30; y++) map.setBlock(14, y, B.FENCE);
    for (let y = 10; y < 30; y++) map.setBlock(16, y, B.BARRIER);
  });
  give(world, 'throw_smoke');
  step(world, { throw: 'smoke', aimX: 50.5, aimY: 20.5 });
  step(world, {}, 75);
  const g = world.throwables[0];
  assert.ok(Math.abs(g.x - (10.5 + THROW_RANGE)) < 0.3, `落在 ${g.x}`);
});

test('煙霧擋住敵人的視線（也擋住玩家的）', () => {
  const world = arena([{ type: 'scav', x: 22.5, y: 20.5, angle: Math.PI }]);
  const p = world.player;
  const scav = world.entities.find((e) => e.kind === 'npc');
  assert.ok(canSee(world, scav, p));
  give(world, 'throw_smoke');
  step(world, { throw: 'smoke', aimX: 16.5, aimY: 20.5 });
  step(world, {}, 60 * 3);
  assert.equal(world.smokes.length, 1);
  assert.ok(!canSee(world, scav, p), '看不穿煙');
  assert.ok(smokeBlocks(world, p.x, p.y, scav.x, scav.y));
  // 煙散掉之後又看得到
  step(world, {}, 60 * THROWABLES.throw_smoke.duration);
  assert.equal(world.smokes.length, 0);
  scav.angle = Math.PI;
  assert.ok(canSee(world, scav, p));
});

test('敵人看到腳邊的手榴彈會跑開', () => {
  const world = arena([{ type: 'scav', x: 20.5, y: 20.5, angle: Math.PI }]);
  const scav = world.entities.find((e) => e.kind === 'npc');
  give(world, 'throw_frag');
  step(world, { throw: 'frag', aimX: 19.5, aimY: 20.5 });
  step(world, {}, 60 * 2.5);
  assert.ok(Math.hypot(scav.x - 19.5, scav.y - 20.5) > 4, `跑開了（${scav.x.toFixed(1)}, ${scav.y.toFixed(1)}）`);
});

test('手榴彈炸死人算丟的人的（擊殺、死亡畫面）', () => {
  const world = arena([{ type: 'scav', x: 18.5, y: 20.5, angle: 0 }]);
  const scav = world.entities.find((e) => e.kind === 'npc');
  scav.hp = 5;
  scav.armor = null;
  give(world, 'throw_frag');
  step(world, { throw: 'frag', aimX: 18.5, aimY: 20.5 });
  // 落地馬上爆（不給他時間跑開）
  for (let i = 0; i < 60 && !world.throwables[0].landed; i++) step(world);
  world.throwables[0].t = world.throwables[0].fuse;
  let by = null;
  for (let i = 0; i < 60 * 4 && by === null; i++) {
    step(world);
    const d = world.events.find((e) => e.type === 'death' && e.id === scav.id);
    if (d) by = d.by;
    world.events.length = 0;
  }
  assert.equal(by, world.player.id);
});

test('沒有投擲物、在安全屋裡都丟不出去', () => {
  const world = arena();
  step(world, { throw: 'frag', aimX: 15, aimY: 20 });
  assert.equal(world.throwables.length, 0);
  assert.ok(world.events.some((e) => e.type === 'notice' && e.text === '沒有手榴彈'));
  give(world, 'throw_frag');
  world.safehouse = true;
  step(world, { throw: 'frag', aimX: 15, aimY: 20 });
  assert.equal(world.throwables.length, 0);
});

test('腎上腺素（0.48 起是針劑）：20 秒內怎麼跑都不會累；能量飲料：體力回滿、回復變快', () => {
  const world = arena();
  const p = world.player;
  const adr = give(world, 'med_adrenaline');
  p.stamina = 1;
  startUse(world, p, adr.uid);
  step(world, {}, 60 * (MEDS.med_adrenaline.use + 0.1));
  assert.equal(p.stamina, PLAYER.staminaMax);
  assert.ok(p.stims.some((s) => s.id === 'med_adrenaline'));
  step(world, { moveX: 1, sprint: true }, 60 * 15);
  assert.equal(p.stamina, PLAYER.staminaMax, '跑了 15 秒還是滿的');
  step(world, {}, 60 * 6);
  assert.ok(!p.stims.some((s) => s.id === 'med_adrenaline'), '效果結束');
  assert.ok(p.sides.some((s) => s.id === 'med_adrenaline'), '副作用：虛脫');

  const w2 = arena();
  const q = w2.player;
  const drink = give(w2, 'med_energy');
  q.stamina = 0;
  q.exhausted = true;
  startUse(w2, q, drink.uid);
  step(w2, {}, 60 * (MEDS.med_energy.use + 0.1));
  assert.equal(q.stamina, PLAYER.staminaMax);
  assert.equal(q.exhausted, false);
  assert.ok(q.boost.regen > 1);
});

test('H 快速治療不會拿提神的東西', () => {
  const world = arena();
  const p = world.player;
  p.inv = [];
  give(world, 'med_adrenaline');
  give(world, 'med_energy');
  p.hp = 80;
  assert.equal(quickHealChoice(p), null);
});
