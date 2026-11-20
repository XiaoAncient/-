import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION } from '../src/config.js';
import { TRAIN_WINDOWS, START_CAR, CAR_IDS, XCAR, cleanStart, startCost, startText, layOf } from '../src/data/train.js';
import { UPS, cleanUps, unlockUp } from '../src/data/trainmeta.js';
import { START_BONUS, START_EVENT } from '../src/data/trainevents.js';
import { newRun, stationSeed, routeMap, startRun, publicRun, cleanRun } from '../src/sim/trainrun.js';
import { startBonusPick, startBonusVote } from '../src/sim/trainevent.js';
import { cleanTrainSave } from '../src/sim/profile.js';
import { cleanEvents } from '../src/net/events.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.3.0 出發（G 批的最後一步）：出發的時候房長花里程加掛一節或升級一節（二選一）；機廠多一點、每一張地圖一定有一個；出發升級「四選一」

const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
const C = 10;

test('路線圖：每一張都有機廠（第 3 欄到終點前兩欄），比以前多', () => {
  let total = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const m = routeMap(seed);
    let n = 0;
    m.cols.forEach((col, c) => col.forEach((node) => {
      if (node.type !== 'depot') return;
      n++;
      assert.ok(c >= 3 && c < m.cols.length - 2, `第 ${c} 欄`);
    }));
    assert.ok(n >= 1, `種子 ${seed} 沒有機廠`);
    total += n;
  }
  assert.ok(total / 600 > 1.5, `平均 ${(total / 600).toFixed(2)} 個（以前大約 1.3）`); // 1.3.0 機會 6% → 9%
  assert.equal(routeMap(5).cols.length, C);
});

test('出發的時候的選擇：認得的才算；里程、說明', () => {
  assert.deepEqual(cleanStart({ k: 'add', id: 'med' }), { k: 'add', id: 'med' });
  assert.deepEqual(cleanStart({ k: 'up', id: 'living' }), { k: 'up', id: 'living' });
  for (const v of [null, 'add', [1], { k: 'add', id: 'nope' }, { k: 'up', id: 'loco' }, { k: 'up', id: '__proto__' }, { k: 'x', id: 'med' }]) assert.equal(cleanStart(v), null);
  assert.equal(startCost({ k: 'add', id: 'store' }), START_CAR.add);
  assert.equal(startCost({ k: 'up', id: 'flat' }), START_CAR.up);
  assert.equal(startCost(null), 0);
  assert.match(startText({ k: 'add', id: 'armor' }), /裝甲車廂/);
  assert.match(startText({ k: 'up', id: 'flat' }), /平車/);
});

test('加掛一節：一開始就掛著（地圖加寬）；裝甲車廂的窗是鋼板；升級一節：那一節的窗戶都是鐵網；第二站之後不算', () => {
  const add = worldOf(startRun(newRun(7), { k: 'med', id: 'x' }));
  assert.equal(layOf(add).cars.length, 0, '不認得的不加');
  const w = worldOf(startRun(newRun(7), { k: 'add', id: 'med' }));
  assert.deepEqual(layOf(w).cars.map((c) => c.type), ['med']);
  assert.equal(w.map.w, 64 + XCAR.w);
  assert.deepEqual(w.zm.train.run.start, { k: 'add', id: 'med' });
  const ar = startRun(newRun(7), { k: 'add', id: 'armor' });
  assert.equal(ar.winLv[TRAIN_WINDOWS.length], 2);
  assert.equal(ar.winLv[TRAIN_WINDOWS.length + 1], 2);
  const up = startRun(newRun(7), { k: 'up', id: 'living' });
  TRAIN_WINDOWS.forEach((q, i) => assert.equal(up.winLv[i] ?? 0, q.car === 'living' ? 1 : 0, `${i}`));
  const fl = startRun(newRun(7), { k: 'up', id: 'flat' });
  TRAIN_WINDOWS.forEach((q, i) => assert.equal(fl.winLv[i] ?? 0, q.car === 'flat' ? 1 : 0, `${i}`));
  const later = startRun({ ...newRun(7), station: 2, col: 2 }, { k: 'add', id: 'med' });
  assert.equal(later.cars?.length ?? 0, 0);
  assert.deepEqual(cleanRun(publicRun(up)).start, { k: 'up', id: 'living' });
});

test('出發升級：用里程解鎖（四選一 60）；存檔檢查；房間裡有人解鎖就抽 4 張', () => {
  const save = { miles: 70 };
  assert.equal(unlockUp(save, 'pick4'), null);
  assert.equal(save.miles, 70 - UPS.pick4.cost);
  assert.match(unlockUp(save, 'pick4'), /已經有了/);
  assert.match(unlockUp({ miles: 5 }, 'pick4'), /要 60 里程/);
  assert.ok(unlockUp({ miles: 999 }, '__proto__'));
  assert.deepEqual(cleanUps(['pick4', 'x', 'pick4', 3]), ['pick4']);
  assert.deepEqual(cleanTrainSave({ ups: ['pick4', 'nope'] }).ups, ['pick4']);
  const four = startBonusPick(9, 4);
  assert.equal(four.length, 4);
  assert.equal(new Set(four).size, 4);
  assert.deepEqual(startBonusPick(9, 3), startBonusPick(9));
  const vote = (ups) => {
    const w = worldOf(newRun(9));
    if (ups) w.players[1].ups = ['pick4'];
    assert.equal(startBonusVote(w), true);
    return w.zm.train.event.pick.length;
  };
  assert.equal(vote(false), START_BONUS.pick);
  assert.equal(vote(true), START_BONUS.pickMax);
});

function room(code, seed, joins) {
  const srv = new GameServer({ seed, code });
  const ks = joins.map((extra, i) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name: 'ABC'[i], room: TRAIN_MAP, ...extra });
    return k;
  });
  srv.tick();
  return { srv, host: srv.rooms.get(TRAIN_MAP), ks };
}
const start = (R) => {
  const [a, ...rest] = R.ks;
  for (const k of rest) k.say({ t: 'ready', on: true });
  R.srv.tick();
  a.say({ t: 'start' });
  R.srv.tick();
};

test('連線：房長在大廳選「加掛醫療車廂」（里程夠才算、別人選的不算），開始的時候一開始就掛著、房長收到扣里程；加入的人蓋一樣的火車', () => {
  const R = room('130001', 81, [{ miles: 80 }, { miles: 999 }]);
  const [a, b] = R.ks;
  a.say({ t: 'tstart', opt: { k: 'add', id: 'nope' } });
  R.srv.tick();
  assert.equal(R.host.trainStartOpt(), null);
  a.say({ t: 'tstart', opt: { k: 'add', id: 'med' } });
  b.say({ t: 'tstart', opt: { k: 'add', id: 'store' } }); // 不是房長：蓋不掉房長選的
  b.say({ t: 'tstart', opt: null });
  for (let i = 0; i < 70; i++) R.srv.tick();
  assert.deepEqual(R.host.trainStartOpt(), { k: 'add', id: 'med' });
  assert.deepEqual(b.inbox.filter((m) => m.t === 'lobby').at(-1).start, { k: 'add', id: 'med' }, '大家看得到');
  start(R);
  const w = R.host.world;
  assert.deepEqual(layOf(w).cars.map((c) => c.type), ['med'], '一開始就掛著');
  assert.equal(w.map.w, 64 + XCAR.w);
  assert.equal(w.players.length, 2);
  for (let i = 0; i < 4; i++) R.srv.tick();
  const pays = a.inbox.filter((m) => m.t === 's').flatMap((m) => m.ev ?? []).filter((e) => e.type === 'tpay');
  assert.equal(pays.length, 1, '房長收到一個付錢的事件');
  assert.equal(pays[0].n, START_CAR.add);
  assert.equal(pays[0].id, w.players.find((p) => p.name === 'A').id);
  const welcome = b.inbox.find((m) => m.t === 'w');
  assert.deepEqual(welcome.run.cars, ['med']);
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'B' });
  mir.handle(welcome);
  assert.equal(mir.world.map.w, w.map.w, '加入的人的地圖一樣寬');
  assert.deepEqual(layOf(mir.world).cars.map((c) => c.type), ['med']);
  assert.equal(R.host.startOpt, null, '付過了：下一趟要重新選');
  R.srv.stop?.();
});

test('連線：里程不夠不能選；房長換人了就不算（新房長要自己選、自己付）；房長收到的是「扣 N 里程」的事件', () => {
  const R = room('130002', 83, [{ miles: 20 }, { miles: 999 }]);
  const [a, b] = R.ks;
  a.say({ t: 'tstart', opt: { k: 'up', id: 'living' } }); // 30 > 20
  R.srv.tick();
  assert.equal(R.host.trainStartOpt(), null);
  a.say({ t: 'tstart', opt: { k: 'up', id: 'living' }, miles: 40 }); // 在大廳的時候拿到里程了（帶著新的里程）
  R.srv.tick();
  assert.deepEqual(R.host.trainStartOpt(), { k: 'up', id: 'living' });
  R.srv.disconnect(a.link);
  for (let i = 0; i < 3; i++) R.srv.tick();
  assert.equal(R.host.trainStartOpt(), null, '房長換人了');
  const ev = cleanEvents([{ type: 'tpay', id: 3, n: 50, k: 0, t: CAR_IDS.indexOf('med') }], 100, 100);
  assert.ok(ev.some((e) => e.type === 'tpay' && e.id === 3 && e.n === 50 && e.k === 0 && e.t === CAR_IDS.indexOf('med')), '過得了檢查');
  R.srv.stop?.();
});

test('連線：升級生活車廂：開始的時候那幾扇窗是鐵網（加入的人也是）；房長付的事件只有一個', () => {
  const R = room('130003', 85, [{ miles: 100 }, {}]);
  const [a] = R.ks;
  a.say({ t: 'tstart', opt: { k: 'up', id: 'living' } });
  R.srv.tick();
  start(R);
  const w = R.host.world;
  TRAIN_WINDOWS.forEach((q, i) => assert.equal(w.zm.train.run.winLv[i] ?? 0, q.car === 'living' ? 1 : 0));
  for (let i = 0; i < 4; i++) R.srv.tick();
  const pays = a.inbox.filter((m) => m.t === 's').flatMap((m) => m.ev ?? []).filter((e) => e.type === 'tpay');
  assert.equal(pays.length, 1);
  assert.equal(pays[0].n, START_CAR.up);
  assert.equal(pays[0].id, w.players.find((p) => p.name === 'A').id, '付的是房長');
  R.srv.stop?.();
});

test('連線：四選一：房間裡有人解鎖，出發準備抽 4 張，加入的人也看到 4 張', () => {
  const R = room('130004', 87, [{}, { ups: ['pick4'] }]);
  const [a, b] = R.ks;
  start(R);
  a.say({ t: 'intro' });
  b.say({ t: 'intro' });
  for (let i = 0; i < 3; i++) R.srv.tick();
  const T = R.host.world.zm.train;
  assert.equal(T.event?.e, START_EVENT);
  assert.equal(T.event.pick.length, 4);
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'A' });
  for (const m of a.inbox) if (m.t === 'w' || m.t === 's') mir.handle(m);
  for (let i = 0; i < 3; i++) {
    R.srv.tick();
    for (const m of a.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  assert.equal(mir.world.zm.train.event?.pick?.length, 4);
  R.srv.stop?.();
});
