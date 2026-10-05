import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { QUIET_FUZZ, DEATH_THUD } from '../src/sim/noise.js';

// 消音槍的規則：被打的人只知道大概的方向；敵人倒地有聲音，旁邊的同伴會過來看

function arena(npcs = []) {
  const map = new GameMap(60, 30);
  const world = createWorld(3, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: npcs.map((n) => ({ angle: 0, ...n })) });
  return world;
}

test('消音槍打中：只知道大概的方向（偏最多 35 度、距離 5～10 成）；一般的槍知道準確的位置', () => {
  const world = arena([{ x: 30.5, y: 15.5 }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  const d = Math.hypot(p.x - n.x, p.y - n.y);
  const real = Math.atan2(p.y - n.y, p.x - n.x);
  let off = 0;
  for (let i = 0; i < 50; i++) {
    n.hp = 1e9;
    dealDamage(world, n, 1, p, WEAPONS.pistol_silenced, { quiet: true });
    const f = n.lastHitFrom;
    const a = Math.atan2(f.y - n.y, f.x - n.x);
    const diff = Math.abs(Math.atan2(Math.sin(a - real), Math.cos(a - real)));
    const r = Math.hypot(f.x - n.x, f.y - n.y);
    assert.ok(diff <= QUIET_FUZZ.angle + 1e-9, `方向偏太多：${diff}`);
    assert.ok(r >= d * QUIET_FUZZ.dist[0] - 1e-9 && r <= d + 1e-9, `距離：${r}`);
    if (Math.hypot(f.x - p.x, f.y - p.y) > 0.5) off++;
  }
  assert.ok(off > 40, '大多數時候都不是準確的位置');
  n.hp = 1e9;
  dealDamage(world, n, 1, p, WEAPONS.pistol_old);
  assert.deepEqual(n.lastHitFrom, { x: p.x, y: p.y }, '一般的槍：準確的位置');
});

test('消音槍開槍：子彈記得是很小聲的槍射的，打中的敵人拿到的是大概的方向', () => {
  const world = arena([{ x: 16.5, y: 15.5, noArmor: true }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  n.hp = 1e9;
  p.weapons[0] = makeItem(world, 'pistol_silenced');
  p.slot = 0;
  p.angle = 0;
  let hit = false;
  for (let i = 0; i < 60 && !hit; i++) {
    stepWorld(world, { ...emptyInput(), firePressed: i % 20 === 0, aimX: n.x, aimY: n.y });
    hit = world.events.splice(0).some((ev) => ev.type === 'hit' && ev.id === n.id);
  }
  assert.ok(hit, '打中了');
  assert.ok(Math.hypot(n.lastHitFrom.x - p.x, n.lastHitFrom.y - p.y) > 0.01, '不是準確的位置');
});

test('倒地聲：敵人被打死時發出聲音，4 格內的同伴會過來看，再遠就聽不到', () => {
  const world = arena([
    { x: 30.5, y: 15.5, noArmor: true },
    { x: 33.5, y: 15.5, angle: 0 }, // 3 格外，背對著
    { x: 38.5, y: 15.5, angle: 0 }, // 8 格外
  ]);
  const [victim, near, far] = world.entities.filter((e) => e.kind === 'npc');
  for (const e of [near, far]) {
    e.state = 'idle';
    e.stateT = 99;
  }
  const p = world.player;
  world.events.splice(0);
  dealDamage(world, victim, 1000, p, WEAPONS.pistol_silenced, { quiet: true });
  assert.ok(victim.dead);
  const thud = world.events.find((ev) => ev.type === 'noise' && ev.noise.kind === 'thud');
  assert.ok(thud && thud.noise.radius === DEATH_THUD, '有倒地聲');
  stepWorld(world, emptyInput());
  assert.notEqual(near.state, 'idle', '旁邊的同伴聽到了');
  assert.equal(far.state, 'idle', '太遠的聽不到');
});
