import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ROUTE, BOILER, REWARD_STAGE, REWARD_STAGE_INFO, depotAt } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, stationOf, nextChoices, nextWorldRun, trainVote } from '../src/sim/trainrun.js';
import { depotCar } from '../src/sim/traincars.js';
import { zombieTargetAt } from '../src/sim/zombies.js';
import { B } from '../src/sim/tiles.js';

// 1.17.0（2026-11-24 使用者）：路線圖中間不再有機廠；每一段終點前一欄（休息、補給）都順便有機廠

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const C = ROUTE.cols;
function preBoss(type, seg = 1, seed = 7) {
  const m = routeMap(seed, seg);
  const node = m.cols[C - 2].findIndex((n) => n.type === type);
  const run = { ...newRun(seed), seg, col: C - 2, node, path: [...Array(C - 2).fill(0), node], station: C - 2, mist: C - 5, parts: 200 };
  return createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
}

test('終點前一欄的休息站：到站鍋爐修好、木板補滿；投完休息之後可以升級窗戶、加掛車廂', () => {
  for (const seg of [1, 2, 3]) {
    const w = preBoss('rest', seg);
    const T = w.zm.train;
    assert.ok(depotAt(T.station));
    T.run.boiler = 50;
    const win = w.zm.windows.find((q) => !q.steel);
    w.map.setBlock(win.x, win.y, B.BOARDS_0 + 1);
    stepWorldMulti(w, idle(w));
    assert.equal(T.run.boiler, BOILER.hp, `第 ${seg} 段：鍋爐修好`);
    assert.equal(w.map.getBlock(win.x, win.y), B.BOARDS_6, '木板補滿');
    assert.ok(w.events.some((e) => e.type === 'tdepot'));
    assert.equal(T.phase, 'rest');
    assert.equal(depotCar(w, w.players[0].id, 0), false, '投票之前還不能買');
    for (const p of w.players) trainVote(w, p.id, 0);
    stepWorldMulti(w, idle(w));
    assert.equal(T.phase, 'route');
    assert.equal(depotCar(w, w.players[0].id, 0), true, '投完可以加掛');
    const p = w.players[0];
    assert.equal(zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y)).kind, 'twinup', '窗戶按 E 升級');
  }
});

test('終點前一欄的補給站：補給照拿，也是機廠；只修一次；開車的路上不算', () => {
  const w = preBoss('supply');
  const T = w.zm.train;
  const fuel0 = T.run.fuel;
  T.run.boiler = 50;
  stepWorldMulti(w, idle(w));
  assert.equal(T.run.boiler, BOILER.hp);
  assert.ok(T.run.fuel > fuel0, '補給照拿');
  T.run.boiler = 70;
  stepWorldMulti(w, idle(w));
  assert.equal(T.run.boiler, 70, '只修一次');
  // 開往終點站的路上：不是機廠
  T.next = nextChoices(T.run)[0].node;
  const run = nextWorldRun(w);
  const d = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  d.zm.train.run.boiler = 60;
  for (let i = 0; i < 5; i++) stepWorldMulti(d, idle(d));
  assert.equal(d.zm.train.run.boiler, 60);
  assert.equal(depotCar(d, d.players[0].id, 1), false);
});

test('其他的站不是機廠；獎勵關卡沒有「藏著的機廠」', () => {
  const run = { ...newRun(7), col: 3, node: 0, station: 3 };
  assert.equal(depotAt(stationOf(run)), false);
  assert.equal(depotAt(stationOf({ ...newRun(7), col: C - 1, node: 0 })), false, '終點站不是');
  assert.ok(!REWARD_STAGE.some(([k]) => k === 'depot'));
  assert.ok(!Object.hasOwn(REWARD_STAGE_INFO, 'depot'));
});
