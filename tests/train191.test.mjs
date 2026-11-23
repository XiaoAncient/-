import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { REWARD_CAR, LOOT_DOOR } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, stationOf, nextChoices, trainVote } from '../src/sim/trainrun.js';
import { rewardOpen } from '../src/sim/trainreward.js';
import { outsideCount } from '../src/sim/trainloot.js';
import { SIM_HZ } from '../src/config.js';

// 1.9.1 審查（1.8.0～1.9.0 的審查 agent 找到的）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function rewardRun(want) {
  for (let seed = 1; seed < 20000; seed++) {
    const m = routeMap(seed);
    for (let c = 2; c < m.cols.length - 1; c++) {
      for (let j = 0; j < m.cols[c].length; j++) {
        if (m.cols[c][j].type !== 'mystery') continue;
        const r = { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
        if (stationOf(r).reward === want) return r;
      }
    }
  }
  return null;
}
const worldOf = (run) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });

test('獎勵關卡：有人在車外的時候算得出幾個（右上角、路線圖寫「等還沒上車的人」，加入的人照位置算）', () => {
  const w = worldOf(rewardRun('wood'));
  assert.equal(outsideCount(w), 0);
  const p = w.players[0];
  p.x = REWARD_CAR.x + 2.5;
  p.y = REWARD_CAR.y + REWARD_CAR.h + 0.6;
  assert.equal(outsideCount(w), 1);
  const c = nextChoices(w.zm.train.run)[0].node;
  for (const q of w.players) trainVote(w, q.id, c);
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorldMulti(w, idle(w));
  assert.equal(w.zm.train.phase, 'depart');
  assert.equal(outsideCount(w), 1, '還在等');
  p.x = LOOT_DOOR.x + 0.5;
  p.y = LOOT_DOOR.y - 1.5;
  assert.equal(outsideCount(w), 0);
  // 一般的站：0
  assert.equal(outsideCount(createWorld(9, null, { map: TRAIN_MAP, players: 1 })), 0);
});

test('煤車：燃料補滿又拿到煤袋，「煤水車滿了」一站只說一次（之前每 8 秒一次）', () => {
  const w = worldOf(rewardRun('coal'));
  rewardOpen(w, w.players[0]);
  w.events.length = 0;
  let n = 0;
  for (let i = 0; i < SIM_HZ * 30; i++) {
    stepWorldMulti(w, idle(w));
    n += w.events.filter((e) => e.type === 'notice' && e.id === w.players[0].id && /煤水車滿了/.test(e.text)).length;
    w.events.length = 0;
  }
  assert.equal(n, 1);
});
