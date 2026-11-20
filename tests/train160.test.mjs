import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SWITCH } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, nextChoices, trainVote, nextWorldRun, cleanRun, publicRun } from '../src/sim/trainrun.js';

// 1.6.0 轉轍器（企劃書：付零件換軌）：連過去的站旁邊、沒連過去的站，付零件也開得過去

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
// 有轉轍器可以選的站
function switchRun() {
  for (let seed = 1; seed < 500; seed++) {
    const m = routeMap(seed);
    for (let c = 1; c < m.cols.length - 2; c++) {
      for (let i = 0; i < m.cols[c].length; i++) {
        const run = { ...newRun(seed), col: c, node: i, path: [...Array(c).fill(0), i], station: c, mist: c - 3 };
        if (nextChoices(run).some((o) => o.sw)) return run;
      }
    }
  }
  return null;
}

test('轉轍器的選項：連過去的站旁邊、沒連過去的；要付零件；連過去的排在前面', () => {
  const run = switchRun();
  assert.ok(run);
  const m = routeMap(run.seed);
  const links = m.links[run.col][run.node].map(([j]) => j);
  const ch = nextChoices(run);
  ch.forEach((o, k) => {
    if (k < links.length) {
      assert.equal(o.node, links[k]);
      assert.equal(o.sw, undefined);
    } else {
      assert.equal(o.sw, SWITCH.parts);
      assert.equal(o.cost, SWITCH.cost);
      assert.ok(!links.includes(o.node));
      assert.ok(links.some((j) => Math.abs(j - o.node) === 1), '在旁邊');
    }
  });
});

function routeWorld(parts) {
  const run = { ...switchRun(), parts };
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.train.phase = 'route';
  w.zm.train.loot = null;
  w.zm.state = 'calm';
  return w;
}

test('投轉轍器：零件不夠不能投；夠的話出發的時候扣零件、開往那一站', () => {
  const poor = routeWorld(SWITCH.parts - 1);
  const sw = nextChoices(poor.zm.train.run).find((o) => o.sw);
  assert.equal(trainVote(poor, poor.players[0].id, sw.node), false, '零件不夠');
  const w = routeWorld(40);
  const T = w.zm.train;
  const o = nextChoices(T.run).find((q) => q.sw);
  for (const p of w.players) assert.equal(trainVote(w, p.id, o.node), true);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart');
  assert.equal(T.next, o.node);
  assert.equal(T.run.parts, 40 - SWITCH.parts);
  // 開車：去轉轍器的那一站，燃料照 SWITCH.cost
  const run = nextWorldRun(w);
  assert.equal(run.drive.to, o.node);
  assert.equal(run.drive.cost, SWITCH.cost);
  // 加入的人的旅程：開往的站照樣是轉轍器的那一站（沒被改成連過去的）
  assert.equal(cleanRun(publicRun(run)).drive.to, o.node);
});

test('投了轉轍器之後零件被用掉了：出發的時候改走第一條連過去的，不扣零件', () => {
  const w = routeWorld(40);
  const T = w.zm.train;
  const o = nextChoices(T.run).find((q) => q.sw);
  for (const p of w.players) trainVote(w, p.id, o.node);
  T.run.parts = 3;
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart');
  assert.equal(T.next, nextChoices(T.run)[0].node);
  assert.equal(T.run.parts, 3);
});
