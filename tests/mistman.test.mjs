import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { emitNoise } from '../src/sim/noise.js';

// 霧中人：平常只待在黑沼（地圖上黑沼的格子），黑沼外面的人、聲音不理；
// 但只要被玩家打到（在黑沼外面打的也一樣），就盯上那個人窮追不捨：追出黑沼也照追，直到他死掉、撤離；不會被打痛就躲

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
  // 黑沼外面（離邊緣 2 格以上）、離霧中人最近的空地
  let outside = null;
  for (let y = 170; y < 246; y++) {
    for (let x = 1; x < 80; x++) {
      const d = Math.hypot(x + 0.5 - m.home.x, y + 0.5 - m.home.y);
      if (inMarsh(x + 0.5, y + 0.5, 2) || world.map.isSolid(x, y)) continue;
      if (!outside || d < outside.d) outside = { x: x + 0.5, y: y + 0.5, d };
    }
  }
  // 離黑沼比較遠（6 格以上）的空地
  let far = null;
  for (let y = 160; y < 250; y++) {
    for (let x = 1; x < 90; x++) {
      const d = Math.hypot(x + 0.5 - m.home.x, y + 0.5 - m.home.y);
      if (inMarsh(x + 0.5, y + 0.5, 6) || world.map.isSolid(x, y)) continue;
      if (!far || d < far.d) far = { x: x + 0.5, y: y + 0.5, d };
    }
  }
  return { world, m, p, inMarsh, outside, far };
}
const hitBy = (world, m, p) => {
  m.lastHitBy = p.id;
  m.lastHitTime = world.time;
  m.lastHitFrom = { x: p.x, y: p.y };
};

test('霧中人平常不出黑沼：黑沼外面的人、聲音不理', () => {
  const { world, m, p, inMarsh, outside } = setup();
  assert.ok(inMarsh(m.x, m.y));
  p.x = p.px = outside.x;
  p.y = p.py = outside.y;
  for (let i = 0; i < 60 * 10; i++) {
    if (i % 60 === 0) emitNoise(world, p.x, p.y, 40, 'gun', p.id); // 在黑沼外面開槍（沒打到牠）
    stepWorld(world, emptyInput());
    assert.ok(inMarsh(m.x, m.y, 2.5), '霧中人跑出黑沼了');
  }
  assert.notEqual(m.state, 'hunt');
  assert.equal(p.hp, p.maxHp);
});

test('霧中人：在黑沼外面打牠，牠追出黑沼窮追不捨（你跑遠了也知道你在哪），直到你撤離才回黑沼', () => {
  const { world, m, p, inMarsh, outside } = setup();
  p.x = p.px = outside.x;
  p.y = p.py = outside.y;
  hitBy(world, m, p);
  let left = false;
  for (let i = 0; i < 60 * 6; i++) {
    stepWorld(world, emptyInput());
    if (!inMarsh(m.x, m.y, 2.5)) left = true;
  }
  assert.equal(m.state, 'hunt', '在追');
  assert.ok(p.hp < p.maxHp, '追到了（被打到）');
  // 你跑到很遠的地方：牠還是知道你在哪，一路追過去
  p.x = p.px = outside.x + 40;
  p.y = p.py = outside.y - 30;
  const before = Math.hypot(m.x - p.x, m.y - p.y);
  for (let i = 0; i < 60 * 6; i++) stepWorld(world, emptyInput());
  assert.equal(m.state, 'hunt', '還在追');
  assert.ok(Math.hypot(m.x - p.x, m.y - p.y) < before - 15, '往你那邊追過去');
  assert.ok(left || !inMarsh(m.x, m.y, 2.5), '追出黑沼');
  // 你撤離了：牠不追了，回黑沼（另外一個玩家在很遠的地方，這一局還在進行）
  addPlayer(world, { name: 'B', spawn: { x: 200.5, y: 30.5 } });
  p.result = { extracted: true };
  world.players = world.players.filter((q) => q !== p);
  for (let i = 0; i < 60 * 2; i++) stepWorld(world, emptyInput());
  assert.notEqual(m.state, 'hunt', '不追了');
  assert.equal(m.rageId, null);
});

test('霧中人：在黑沼裡打牠、跑出黑沼一樣追出來；被打痛也不躲', () => {
  const { world, m, p, inMarsh, far } = setup();
  p.x = p.px = m.x + 3;
  p.y = p.py = m.y;
  hitBy(world, m, p);
  stepWorld(world, emptyInput());
  assert.equal(m.state, 'hunt');
  // 一下子打掉很多血：不會退開躲起來
  m.hp -= 80;
  hitBy(world, m, p);
  for (let i = 0; i < 60 * 2; i++) {
    stepWorld(world, emptyInput());
    assert.notEqual(m.state, 'lurk', '不會躲');
  }
  // 跑出黑沼（離黑沼 6 格以上的地方）
  p.x = p.px = far.x;
  p.y = p.py = far.y;
  let out = false;
  for (let i = 0; i < 60 * 10; i++) {
    stepWorld(world, emptyInput());
    if (!inMarsh(m.x, m.y, 3)) out = true;
  }
  assert.equal(m.state, 'hunt', '還在追');
  assert.ok(out, '追出黑沼');
});
