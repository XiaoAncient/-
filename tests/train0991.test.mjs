import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TRAIN_MAP_W, XCAR, layOf } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { depotCar, lockerOf } from '../src/sim/traincars.js';
import { scoutAt } from '../src/sim/trainscout.js';
import { bigMap } from '../src/sim/trainblind.js';
import { stationSiteOf } from '../src/sim/mapgen_stations.js';
import { GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.99.1 審查 0.98～0.99（加掛車廂）找到的：機廠買了之後才加入的人地圖不一樣、加寬的小站被當成大站、
// 加入的人偵察的事件不對、買車廂的訊息沒檢查、開車倒數的時候還能買、車上坐滿了偵察還說有人躲著

function runAt(type, from = 1, pick = () => true) {
  for (let seed = from; seed < 4000; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length; c++) {
      const hits = m.links[c - 1][path[c - 1]].filter(([j]) => (type === 'depot' ? c === m.cols.length - 2 && m.cols[c][j].type === 'supply' : m.cols[c][j].type === type)); // 1.17.0 機廠：終點前一欄的補給站
      for (const [j] of hits) {
        const run = { ...newRun(seed), col: c, node: j, path: [...path, j], station: c, mist: c - 3 };
        if (pick(run)) return run;
      }
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

function room(code, seed) {
  const srv = new GameServer({ seed, code });
  const open = (first) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say(first);
    return k;
  };
  const join = (name) => open({ t: 'hello', v: GAME_VERSION, code, name, room: TRAIN_MAP });
  const a = join('A');
  const b = join('B');
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  return { srv, join, world: srv.rooms.get(TRAIN_MAP).world, a, b };
}
function mirrorOf(srv, k, name) {
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name });
  mir.handle(k.inbox.find((m) => m.t === 'w'));
  return {
    mir,
    pump(n = 3) {
      for (let i = 0; i < n; i++) {
        srv.tick();
        for (const m of k.inbox.splice(0)) if (m.t === 's') mir.handle(m);
      }
    },
  };
}

test('機廠買了車廂之後才加入（斷線重連）的人：地圖跟房主的一樣（下一段路才掛上），買了什麼照樣看得到', () => {
  const R = room('991001', 71);
  const T = R.world.zm.train;
  T.run.cars = ['store']; // 在這一站剛買的（還沒掛上）
  const c = R.join('C');
  R.srv.tick();
  const { mir, pump } = mirrorOf(R.srv, c, 'C');
  assert.equal(mir.world.map.w, R.world.map.w, '地圖一樣寬');
  assert.equal(R.world.map.w, TRAIN_MAP_W);
  assert.equal(layOf(mir.world).fx, 0, '火車一樣長');
  assert.equal(lockerOf(mir.world), null, '沒有多一個置物櫃（容器的編號不會亂掉）');
  assert.equal(mir.world.zm.windows.length, R.world.zm.windows.length);
  pump();
  assert.deepEqual(mir.world.zm.train.run.cars, ['store'], '買了什麼照樣看得到（機廠的畫面、燃料倍率）');
  R.srv.stop?.();
});

test('加入的人：這一趟遇過的事件也送（瞭望車廂偵察下一站的事件跟房主的一樣）', () => {
  const R = room('991002', 73);
  const { mir, pump } = mirrorOf(R.srv, R.b, 'B');
  R.world.zm.train.run.evs = [3, 5];
  pump();
  assert.deepEqual(mir.world.zm.train.run.evs, [3, 5]);
  // 偵察用的就是這個：照一樣的旅程算出一樣的事件
  for (let seed = 1; seed < 200; seed++) {
    const m = routeMap(seed);
    const i = m.cols[1].findIndex((n) => n.type === 'event');
    if (i < 0) continue;
    const run = { ...newRun(seed), evs: [3, 5] };
    assert.equal(scoutAt(run, 1, i).event, scoutAt({ ...run, evs: [...mir.world.zm.train.run.evs] }, 1, i).event);
    break;
  }
  R.srv.stop?.();
});

test('掛了三節車廂的小車站加寬到 103 格：還是小站（外面晃的殭屍、聽得到槍聲的距離照小站）', () => {
  const small = runAt('fight', 1, (r) => !stationSiteOf(stationSeed(r)).big);
  const big = runAt('fight', 1, (r) => stationSiteOf(stationSeed(r)).big);
  const w = worldOf({ ...small, cars: ['med', 'look', 'armor'] });
  assert.ok(w.map.w >= 100, `加寬了（${w.map.w}）`);
  assert.equal(bigMap(w), false);
  assert.equal(bigMap(worldOf({ ...big, cars: ['store'] })), true, '大站');
  assert.equal(bigMap(worldOf({ ...runAt('loot'), cars: ['store'] })), true, '搜刮站');
  assert.equal(bigMap(worldOf(small)), false);
});

test('機廠買車廂：k 不是整數、奇怪的值不理（不會出錯）；決定了（開車倒數）就不能買', () => {
  const run = { ...runAt('depot'), parts: 200 };
  const w = worldOf(run);
  w.zm.train.phase = 'route';
  const id = w.players[0].id;
  for (const k of ['1', 'length', '__proto__', 'at', 1.5, null, -1, 99]) assert.equal(depotCar(w, id, k), false, `k=${String(k)}`);
  assert.deepEqual(w.zm.train.run.cars ?? [], []);
  w.zm.train.phase = 'depart';
  assert.equal(depotCar(w, id, 0), false, '開車倒數的時候');
  w.zm.train.phase = 'route';
  assert.equal(depotCar(w, id, 0), true);
  assert.ok(XCAR.max >= 1);
});

test('偵察：車上坐滿了（1.38.0：四個乘客到那一站還沒下車）就沒有人躲著；有一個先下車就照舊', () => {
  let found = null;
  for (let seed = 1; seed < 300 && !found; seed++) {
    const run = newRun(seed);
    const i = routeMap(seed).cols[1].findIndex((n, j) => (n.type === 'fight' || n.type === 'loot') && scoutAt(run, 1, j).pass);
    if (i >= 0) found = { run, i };
  }
  assert.ok(found);
  const { run, i } = found;
  assert.equal(scoutAt(run, 1, i, [5, 6, 6, 7]).pass, false, '四個都還沒下車：坐滿了');
  assert.equal(scoutAt(run, 1, i, [run.station + 1, 6, 6, 7]).pass, true, '一個在那一站下車：有空位');
  assert.equal(scoutAt(run, 1, i, [6]).pass, true, '只有一個');
  // 真的到站：坐滿了就沒有人躲著（跟偵察一樣）
  const at = { ...run, col: 1, node: i, path: [0, i], station: 1, mist: -2, pass: [{ t: 0, dest: 5 }, { t: 1, dest: 6 }, { t: 2, dest: 6 }, { t: 3, dest: 7 }] };
  const v = worldOf(at);
  assert.equal(v.entities.some((e) => e.tpass && e.tpass.s === 'hide'), false);
});
