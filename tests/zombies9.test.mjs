import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { openBuyDoor, skipToRound, updateZombieMode, spawnGap, aliveCount, ZM } from '../src/sim/zombies.js';
import { BUY_DOORS } from '../src/data/asylum.js';
import { dealDamage } from '../src/sim/combat.js';
import { SIM_DT } from '../src/config.js';

// 殭屍模式 0.38：出怪的節奏跟著打死的速度

const TEST_DEF = { name: '測試', rarity: 'common' };
const near = (a, b) => Math.abs(a - b) < 1e-6;

function roundOf(r) {
  const world = createWorld(5, null, { map: 'asylum' });
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  skipToRound(world, r);
  stepWorld(world, emptyInput());
  assert.equal(world.zm.state, 'active');
  assert.equal(world.zm.round, r);
  return world;
}
function killNow(world, e, by) {
  const ev0 = world.events.length;
  dealDamage(world, e, e.hp + 1, by, TEST_DEF);
  updateZombieMode(world, SIM_DT, ev0);
}
function spawnNext(world) {
  const n = aliveCount(world);
  world.zm.spawnT = 0;
  stepWorld(world, emptyInput());
  assert.equal(aliveCount(world), n + 1);
}

test('出怪節奏：打死一隻，下一隻提早出來（殺得越快出得越快，最快隔 0.25 秒）；場上快沒殭屍了，間隔變短', () => {
  const world = roundOf(6);
  const zm = world.zm;
  const p = world.player;
  const gap = spawnGap(6);
  // 場上只有 1 隻（少於 3 隻）：間隔 × 0.6
  spawnNext(world);
  assert.ok(near(zm.spawnT, gap * ZM.lowGap));
  // 打死一隻：倒數少「間隔 × 0.5」
  zm.spawnT = 3;
  killNow(world, world.entities.find((e) => e.horde && !e.dead), p);
  assert.ok(near(zm.spawnT, 3 - gap * ZM.haste - SIM_DT), `倒數 ${zm.spawnT}`);
  // 快到了：最快也要等 minGap；已經比 minGap 短的不會被拉長
  spawnNext(world);
  zm.spawnT = 0.3;
  killNow(world, world.entities.find((e) => e.horde && !e.dead), p);
  assert.ok(near(zm.spawnT, ZM.minGap - SIM_DT));
  spawnNext(world);
  zm.spawnT = 0.1;
  killNow(world, world.entities.find((e) => e.horde && !e.dead), p);
  assert.ok(near(zm.spawnT, 0.1 - SIM_DT));
  // 場上很多隻：照原本的間隔
  for (let i = 0; i < 4; i++) spawnNext(world);
  assert.ok(aliveCount(world) >= ZM.lowAlive);
  spawnNext(world);
  assert.ok(near(zm.spawnT, gap));
});

test('出怪節奏：回合之間、這一回合都出完了，打死的不會影響下一回合', () => {
  const world = roundOf(3);
  const zm = world.zm;
  spawnNext(world);
  zm.toSpawn = 0;
  zm.spawnT = 5;
  killNow(world, world.entities.find((e) => e.horde && !e.dead), world.player);
  assert.equal(zm.spawnT, 5);
});
