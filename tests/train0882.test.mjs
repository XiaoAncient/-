import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { newRun, nextWorldRun, stationSeed, cleanRun, publicRun, nextChoices } from '../src/sim/trainrun.js';
import { B, boardsAt } from '../src/sim/tiles.js';

// 0.88.2 火車模式：窗戶上的木板跟著火車走（之前換站、開車都會變回滿的 6 片）

const boards = (w) => w.zm.windows.map((q) => boardsAt(w.map.getBlock(q.x, q.y)));
const make = (run) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });

test('木板跟著火車走：站上被拆的，開車的時候、到下一站還是拆掉的；加入的人看到的一樣', () => {
  const w1 = make(newRun(7));
  assert.ok(boards(w1).every((n) => n === 6), '一開始都是滿的');
  w1.zm.windows.forEach((q, i) => {
    if (i % 3 === 0) w1.map.setBlock(q.x, q.y, B.BOARDS_0 + (i % 7));
  });
  const torn = boards(w1);
  assert.ok(torn.some((n) => n < 6));
  w1.zm.train.next = nextChoices(w1.zm.train.run)[0].node;
  // 站 → 開車
  const w2 = make(nextWorldRun(w1));
  assert.equal(w2.zm.train.phase, 'drive');
  assert.deepEqual(boards(w2), torn);
  assert.deepEqual(boards(make(cleanRun(publicRun(w2.zm.train.run)))), torn, '加入的人');
  // 開車的時候又被拆一片 → 下一站
  const q = w2.zm.windows[1];
  w2.map.setBlock(q.x, q.y, B.BOARDS_0 + 2);
  const torn2 = boards(w2);
  const w3 = make(nextWorldRun(w2));
  assert.notEqual(w3.zm.train.phase, 'drive');
  assert.deepEqual(boards(w3), torn2);
  assert.deepEqual(boards(make(cleanRun(publicRun(w3.zm.train.run)))), torn2, '加入的人');
});

test('木板：壞掉的資料（不是 0～6）當成滿的；舊的存檔（沒有 boards）照舊是滿的', () => {
  const run = cleanRun({ ...newRun(3), boards: [0, 9, -1, 'x', 2.5, 3] });
  assert.deepEqual(run.boards, [0, 6, 0, 6, 6, 3]);
  const w = make(newRun(3));
  assert.ok(boards(w).every((n) => n === 6));
});
