import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, BOILER, DEPOT, boilerMax } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, nextChoices, nextWorldRun, cleanRun, publicRun, stationOf } from '../src/sim/trainrun.js';
import { depotAt } from '../src/data/train.js';
import { zombieTargetAt, zombieUse, spawnHordeAt } from '../src/sim/zombies.js';
import { B } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.97 機廠：路線圖上的站（第 3 欄開始）。到站鍋爐修好、窗戶的木板補滿；窗戶按 E 升級（木板 → 鐵網 → 鋼板），鍋爐按 E 加固（最大血量 +100，最多三次）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function runAt(type) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length; c++) {
      const hit = m.links[c - 1][path[c - 1]].find(([j]) => (type === 'depot' ? c === m.cols.length - 2 && m.cols[c][j].type === 'supply' : m.cols[c][j].type === type)); // 1.17.0 機廠：終點前一欄的補給站
      if (hit) return { ...newRun(seed), col: c, node: hit[0], path: [...path, hit[0]], station: c, mist: c - 3 };
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}
const world = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('路線圖：1.17.0 中間沒有機廠；終點前一欄（休息、補給）都是機廠', () => {
  for (let seed = 1; seed <= 300; seed++) {
    for (let seg = 1; seg <= 3; seg++) {
      const m = routeMap(seed, seg);
      const C = m.cols.length;
      m.cols.forEach((col, c) => col.forEach((node, j) => {
        assert.notEqual(node.type, 'depot', `第 ${c} 欄有機廠`);
        const st = stationOf({ ...newRun(seed), seg, col: c, node: j });
        assert.equal(depotAt(st), c === C - 2, `第 ${c} 欄`);
      }));
      assert.deepEqual(m.cols[C - 2].map((n) => n.type).sort(), ['rest', 'supply']);
    }
  }
});

test('到機廠（1.17.0 終點前一欄的補給站）：鍋爐修好、窗戶的木板補滿（免費），補給照拿，然後選下一站', () => {
  const run = runAt('depot');
  run.boiler = 100;
  run.boards = Array(18).fill(1);
  const w = world(run);
  const T = w.zm.train;
  assert.equal(T.phase, 'supply');
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'route');
  assert.equal(T.run.boiler, BOILER.hp, '鍋爐修好了');
  for (const q of w.zm.windows) assert.equal(w.map.getBlock(q.x, q.y), B.BOARDS_6, '木板補滿');
  assert.ok(w.events.some((e) => e.type === 'tdepot'));
});

test('機廠：窗戶按 E 升級（鐵網 15 個零件、鋼板鐵板 2 片 + 10 個零件（1.25.0））；鍋爐按 E 加固（30 個零件，最大血量 +100，最多三次）；不是機廠的時候照舊修', () => {
  const run = runAt('depot');
  run.parts = 200;
  run.steel = 2; // 1.25.0 鋼板要鐵板
  const w = world(run);
  stepWorldMulti(w, idle(w));
  const p = w.players[0];
  const win = w.zm.windows.find((q) => !q.steel);
  let t = zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y));
  assert.equal(t.kind, 'twinup');
  zombieUse(w, p, t);
  assert.equal(w.zm.train.run.winLv[win.wi], 1);
  assert.equal(w.zm.train.run.parts, 200 - DEPOT.win.cost[0]);
  t = zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y));
  zombieUse(w, p, t);
  assert.equal(w.zm.train.run.winLv[win.wi], 2, '鋼板');
  assert.equal(w.zm.train.run.parts, 200 - DEPOT.win.cost[0] - DEPOT.win.cost[1]);
  assert.equal(w.zm.train.run.steel, 0, '鐵板用掉了');
  zombieUse(w, p, zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y)));
  assert.equal(w.zm.train.run.winLv[win.wi], 2, '鋼板是最好的');
  // 同一扇的另一格：一起升級了
  const pair = w.zm.windows.find((q) => q !== win && q.wi === win.wi);
  assert.equal(zombieTargetAt(w, p, pair.x, pair.y, w.map.getBlock(pair.x, pair.y)).lv, 2);
  // 鍋爐
  for (let i = 0; i < 4; i++) zombieUse(w, p, zombieTargetAt(w, p, BOILER.x, BOILER.y0, w.map.getBlock(BOILER.x, BOILER.y0)));
  assert.equal(w.zm.train.run.boilerUp, DEPOT.boiler.max);
  assert.equal(boilerMax(w.zm.train.run), BOILER.hp + DEPOT.boiler.max * DEPOT.boiler.hp);
  assert.equal(w.zm.train.run.boiler, boilerMax(w.zm.train.run));
  // 零件不夠
  w.zm.train.run.parts = 3;
  const win2 = w.zm.windows.find((q) => !q.steel && q.wi !== win.wi);
  zombieUse(w, p, zombieTargetAt(w, p, win2.x, win2.y, w.map.getBlock(win2.x, win2.y)));
  assert.equal(w.zm.train.run.winLv[win2.wi] ?? 0, 0);
  assert.ok(w.events.some((e) => e.type === 'notice' && /零件不夠/.test(e.text)));
  // 不是機廠：窗戶是修、鍋爐是修
  const v = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  assert.equal(zombieTargetAt(v, v.players[0], win.x, win.y, v.map.getBlock(win.x, win.y)).kind, 'zwindow');
  assert.equal(zombieTargetAt(v, v.players[0], BOILER.x, BOILER.y0, B.WALL).kind, 'tboiler');
});

test('升級過的窗戶殭屍拆得慢（鐵網 1.6 倍、鋼板 2.5 倍）；機廠升級的帶到下一站', () => {
  const tear = (lv) => {
    const run = newRun(7);
    run.winLv = Array(9).fill(lv);
    const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run });
    for (const e of w.entities) if (e.horde) e.dead = true;
    for (const p of w.players) {
      p.x = 30.5;
      p.y = 2.5;
      p.hp = p.maxHp = 1e9;
    }
    w.zm.state = 'active';
    const win = w.zm.windows.find((q) => !q.steel && q.dy !== 0);
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    z.zstate = 'tear';
    for (let i = 1; i < 5000; i++) {
      w.zm.toSpawn = 0;
      stepWorldMulti(w, idle(w));
      if (w.map.getBlock(win.x, win.y) !== B.BOARDS_6) return i;
    }
    return Infinity;
  };
  const a = tear(0);
  const b = tear(1);
  const c = tear(2);
  assert.ok(b / a > 1.45 && b / a < 1.75, `鐵網 ${a} → ${b}`);
  assert.ok(c / a > 2.3 && c / a < 2.7, `鋼板 ${a} → ${c}`);
  // 帶到下一站
  const run = runAt('depot');
  const w = world(run);
  stepWorldMulti(w, idle(w));
  w.zm.train.run.winLv = [1, 2, 0, 1];
  w.zm.train.run.boilerUp = 2;
  w.zm.train.next = nextChoices(w.zm.train.run)[0].node;
  const next = nextWorldRun(w);
  assert.deepEqual(next.winLv, [1, 2, 0, 1]);
  assert.equal(next.boilerUp, 2);
  const cl = cleanRun(publicRun({ ...next, winLv: [5, -1, 'x', 2], boilerUp: 9, boiler: 1e9 }));
  assert.deepEqual(cl.winLv, [2, 0, 0, 2]);
  assert.equal(cl.boilerUp, DEPOT.boiler.max + DEPOT.boiler.more); // 1.34.0 第三段的機廠多加固兩次
  assert.equal(cl.boiler, boilerMax(cl));
});

test('連線：加入的人看得到窗戶、鍋爐升級了幾級；事件照格式檢查', () => {
  const CODE = '970970';
  const srv = new GameServer({ seed: 59, code: CODE });
  const open = (first) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say(first);
    return k;
  };
  const join = (name) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room: TRAIN_MAP });
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  Object.assign(room.world.zm.train.run, { winLv: [2, 1], boilerUp: 1, boiler: 650 });
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const R = mir.world.zm.train.run;
  assert.deepEqual(R.winLv, [2, 1]);
  assert.equal(R.boilerUp, 1);
  assert.equal(R.boiler, 650, '加固過：超過 600 也收');
  const evs = cleanEvents([{ type: 'twinup', id: 2, wi: 3, lv: 2 }, { type: 'tboilup', id: 2, lv: 1 }, { type: 'tdepot' }], 100, 100);
  assert.equal(evs.length, 3);
  assert.ok(TOP > 0);
  srv.stop?.();
});
