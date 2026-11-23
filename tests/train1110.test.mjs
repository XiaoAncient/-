import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { fuelCap } from '../src/data/train.js';
import { DRIVE_EV, DRIVE_EVENTS } from '../src/data/trainevents.js';
import { PASS } from '../src/data/trainpass.js';
import { newRun, nextChoices, nextWorldRun, stationSeed, cleanRun, trainVote } from '../src/sim/trainrun.js';
import { legEvent, legSecs, driveLeft, trainSpeed } from '../src/sim/traindrive.js';
import { passList, spawnPassenger } from '../src/sim/trainpass.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 1.11.0 開車途中的事件（2026-11-23 使用者：大約兩成；大家投票要不要停下來處理，開車照樣繼續，投完再處理）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function driveWorld(gear = 1, players = 2, seed = 9, ups = []) {
  const st = createWorld(seed, null, { map: TRAIN_MAP, players, run: { ...newRun(seed), lups: ups } });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  run.drive.gear = gear;
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
  const T = w.zm.train;
  T.drive.secs = [];
  T.drive.spawnT = 999; // 不要一直出殭屍（這裡只看事件）
  return { w, T, run };
}
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
// 開到事件那裡、跳出來
function openEvent(w, T, id) {
  T.drive.ev = { e: DRIVE_EVENTS.findIndex((q) => q.id === id), at: 0.3 };
  T.drive.done = T.drive.dist * 0.31;
  w.events.length = 0;
  steps(w, 1);
}

test('一段路大約兩成有事件；照種子（房主、加入的人一樣）；不在隧道、長橋上；屍潮的路沒有；每一個事件兩個選項', () => {
  let n = 0;
  const N = 4000;
  for (let s = 1; s <= N; s++) {
    const secs = legSecs(s, 1, 3, 1, 0);
    const E = legEvent(s, 1, 3, 1, 0, false, secs);
    assert.deepEqual(E, legEvent(s, 1, 3, 1, 0, false, secs));
    if (!E) continue;
    n++;
    assert.ok(E.e >= 0 && E.e < DRIVE_EVENTS.length);
    assert.ok(E.at >= 0.08 && E.at <= 0.9, `${E.at}`);
    for (const q of secs) assert.ok(E.at < q.a - 0.02 || E.at >= q.b + 0.02, `在${q.k}上 ${E.at} ${JSON.stringify(q)}`);
  }
  assert.ok(Math.abs(n / N - DRIVE_EV.chance) < 0.03, `${n}`);
  assert.equal(legEvent(5, 1, 2, 1, 0, true, []), null, '屍潮的路沒有');
  for (const d of DRIVE_EVENTS) {
    assert.equal(d.opts.length, 2, d.id);
    assert.ok(d.opts[0].halt > 0, `${d.id} 第一個選項是停車`);
    assert.ok(!d.opts[1].halt, `${d.id} 第二個選項不停`);
  }
  // 開車的世界：加入的人算出來一樣
  const { run, T } = driveWorld();
  const fresh = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 0, run: cleanRun(JSON.parse(JSON.stringify(run))) });
  assert.deepEqual(fresh.zm.train.drive.ev, legEvent(run.seed, run.seg, run.col, run.node, run.drive.to, T.drive.horde, fresh.zm.train.drive.secs, fresh.zm.train.drive.dist));
});

test('開到那裡跳出來，大家投票（開車照樣繼續）；都投停車：停下來，殭屍圍過來，停完才拿到（燃料 +3）', () => {
  const { w, T } = driveWorld();
  T.run.fuel = 2;
  openEvent(w, T, 'coal');
  assert.equal(T.drive.evOpen, true);
  assert.ok(w.events.some((e) => e.type === 'tdev'));
  assert.equal(T.timer, DRIVE_EV.vote);
  const d0 = T.drive.done;
  steps(w, SIM_HZ);
  assert.ok(T.drive.done > d0, '投票的時候照樣開');
  assert.equal(trainVote(w, w.players[0].id, 2), false, '只能 0、1');
  for (const p of w.players) assert.equal(trainVote(w, p.id, 0), true);
  w.events.length = 0;
  steps(w, 1);
  assert.equal(T.drive.evc, 0);
  assert.equal(T.drive.evOpen, false);
  assert.ok(w.events.some((e) => e.type === 'tdevc' && e.c === 0));
  assert.equal(T.drive.halt > 11, true, '停 12 秒');
  assert.equal(trainSpeed(T), 0);
  assert.ok(driveLeft(T) > T.drive.halt && Number.isFinite(driveLeft(T)), '還要開幾秒：加上停的秒數');
  const fuel0 = T.run.fuel;
  const d1 = T.drive.done;
  const z0 = w.entities.filter((e) => e.horde).length;
  steps(w, SIM_HZ * 6);
  assert.equal(T.drive.done, d1, '停著不動');
  assert.equal(T.run.fuel, fuel0, '停著不燒燃料');
  assert.ok(w.entities.filter((e) => e.horde).length > z0, '殭屍圍過來');
  assert.equal(trainVote(w, w.players[0].id, 1), false, '決定了不能再投');
  w.events.length = 0;
  let fxFuel = null;
  for (let i = 0; i < SIM_HZ * 7; i++) {
    stepWorldMulti(w, idle(w));
    if (fxFuel === null && w.events.some((e) => e.type === 'tdevfx')) fxFuel = T.run.fuel; // 停完的那一步
  }
  assert.notEqual(fxFuel, null);
  assert.equal(T.drive.halt, 0);
  assert.ok(Math.abs(fxFuel - Math.min(fuelCap(T.run), fuel0 + 3)) <= 0.05, `燃料 +3（加的時候四捨五入到小數一位） ${fxFuel}`);
  const d2 = T.drive.done;
  steps(w, 10);
  assert.ok(T.drive.done > d2, '又開了');
});

test('沒投、平手：不停（撞樹：鍋爐 −60；排障器撞得開）；只跳一次', () => {
  const { w, T } = driveWorld();
  const b0 = T.run.boiler;
  openEvent(w, T, 'tree');
  trainVote(w, w.players[0].id, 0);
  trainVote(w, w.players[1].id, 1);
  steps(w, 1);
  assert.equal(T.drive.evc, 1, '平手：不停');
  assert.equal(T.drive.halt, 0);
  assert.equal(T.run.boiler, b0 - 60);
  steps(w, SIM_HZ * 2);
  assert.equal(T.drive.evc, 1, '只跳一次');
  // 沒人投：時間到不停
  const s = driveWorld(1, 2, 9, ['catcher']);
  const b1 = s.T.run.boiler;
  openEvent(s.w, s.T, 'tree');
  s.w.events.length = 0;
  steps(s.w, SIM_HZ * (DRIVE_EV.vote + 0.5));
  assert.equal(s.T.drive.evc, 1);
  assert.equal(s.T.run.boiler, b1, '排障器撞得開');
  assert.ok(s.w.events.some((e) => e.type === 'tdevfx' && e.safe));
  // 投票只在跳出來的時候
  const q = driveWorld();
  assert.equal(trainVote(q.w, q.w.players[0].id, 0), false, '還沒跳出來');
});

test('招手的人：停車讓他上來（坐空的位子、到下一站以後下車）；坐滿了：零件 +10', () => {
  const { w, T } = driveWorld();
  openEvent(w, T, 'wave');
  for (const p of w.players) trainVote(w, p.id, 0);
  steps(w, SIM_HZ * 9);
  const on = passList(w).filter((r) => r.s === 'aboard');
  assert.equal(on.length, 1, '多一個乘客');
  assert.ok(on[0].dest >= T.run.station + 1);
  // 坐滿了：零件 +10
  const s = driveWorld();
  for (let i = 0; i < PASS.max; i++) spawnPassenger(s.w, { t: i, dest: s.T.run.station + 3 }, PASS.seats[i].x, PASS.seats[i].y, 'aboard').tpass.seat = i;
  const p0 = s.T.run.parts ?? 0;
  openEvent(s.w, s.T, 'wave');
  for (const p of s.w.players) trainVote(s.w, p.id, 0);
  s.w.events.length = 0;
  let pass = null;
  for (let i = 0; i < SIM_HZ * 9; i++) {
    stepWorldMulti(s.w, idle(s.w));
    pass ??= s.w.events.find((e) => e.type === 'tdevfx')?.pass ?? null;
  }
  assert.equal(passList(s.w).filter((r) => r.s === 'aboard').length, PASS.max);
  assert.equal(s.T.run.parts, p0 + 10);
  assert.equal(pass, false);
  // 連線：事件收得下
  const ev = cleanEvents([{ type: 'tdev', e: 2 }, { type: 'tdevc', e: 2, c: 0 }, { type: 'tdevfx', e: 2, c: 0, safe: false, pass: true }], 100, 100);
  assert.deepEqual(ev.map((e) => e.type), ['tdev', 'tdevc', 'tdevfx']);
});
