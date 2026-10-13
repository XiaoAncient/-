import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';

// 霧中人只待在黑沼：在黑沼外面打牠不會追出來；在黑沼裡被發現、跑出黑沼，牠也不會追出來（地盤就是黑沼的格子）

function setup() {
  const world = createWorld(7331);
  const m = world.entities.find((e) => e.type === 'mistman');
  for (const e of world.entities) if (e.kind === 'npc' && e !== m) e.dead = true;
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const mask = world.regions.marsh;
  const W = world.map.w;
  const inMarsh = (x, y, slack = 0) => {
    for (let yy = Math.floor(y - slack); yy <= y + slack; yy++) for (let xx = Math.floor(x - slack); xx <= x + slack; xx++) if (mask[yy * W + xx]) return true;
    return false;
  };
  // 黑沼外面（離邊緣 2 格以上），但離霧中人的家不到 leash：以前用圓形地盤時，這裡的人會被追（你遇到的情況）
  let outside = null;
  for (let y = 170; y < 246; y++) {
    for (let x = 1; x < 80; x++) {
      const d = Math.hypot(x + 0.5 - m.home.x, y + 0.5 - m.home.y);
      if (d > 20 || inMarsh(x + 0.5, y + 0.5, 2) || world.map.isSolid(x, y)) continue;
      if (!outside || d < outside.d) outside = { x: x + 0.5, y: y + 0.5, d };
    }
  }
  return { world, m, p, inMarsh, outside };
}

test('霧中人：在黑沼外面打牠，牠不會追出來', () => {
  const { world, m, p, inMarsh, outside } = setup();
  assert.ok(world.regions.marsh, '林場有黑沼的範圍');
  assert.ok(inMarsh(m.x, m.y), '霧中人在黑沼裡');
  assert.ok(!inMarsh(outside.x, outside.y), '那個位置在黑沼外面');
  p.x = p.px = outside.x;
  p.y = p.py = outside.y;
  // 被你打到（你在黑沼外面）
  for (let k = 0; k < 5; k++) {
    m.lastHitBy = p.id;
    m.lastHitTime = world.time;
    m.lastHitFrom = { x: p.x, y: p.y };
    for (let i = 0; i < 60 * 2; i++) {
      stepWorld(world, emptyInput());
      assert.ok(inMarsh(m.x, m.y, 2.5), `霧中人跑出黑沼了（${m.x.toFixed(1)}, ${m.y.toFixed(1)}）`);
    }
  }
  assert.equal(p.hp, p.maxHp, '沒被打到');
});

test('霧中人：在黑沼裡被牠追，跑出黑沼牠就不追了（不會跟出來）', () => {
  const { world, m, p, inMarsh, outside } = setup();
  // 在黑沼裡、牠旁邊被發現
  p.x = p.px = m.x + 3;
  p.y = p.py = m.y;
  let hunting = false;
  for (let i = 0; i < 60 * 5 && !hunting; i++) {
    stepWorld(world, { ...emptyInput(), firePressed: i === 1, aimX: m.x, aimY: m.y });
    hunting = m.state === 'hunt';
  }
  assert.ok(hunting, '開始追');
  // 跑出黑沼（直接到外面）
  p.x = p.px = outside.x;
  p.y = p.py = outside.y;
  for (let i = 0; i < 60 * 10; i++) {
    stepWorld(world, emptyInput());
    assert.ok(inMarsh(m.x, m.y, 2.5), `霧中人跟出黑沼了（${m.x.toFixed(1)}, ${m.y.toFixed(1)}）`);
  }
  assert.notEqual(m.state, 'hunt', '放棄了');
});
