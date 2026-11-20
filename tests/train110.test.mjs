import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { TOP, BOILER, DRIVE, ROUTE, XCAR, TM, LEVER, TRAIN_WINDOWS, boilerMax, maxCars, layOf, trainLay } from '../src/data/train.js';
import { LOCOS, LOCO_IDS, locoId, locoOf, cleanLocos, hasLoco, unlockLoco } from '../src/data/trainmeta.js';
import { newRun, nextChoices, nextWorldRun, cleanRun, publicRun, stationSeed, trainVote, routeMap, fightOf, setLoco } from '../src/sim/trainrun.js';
import { trainSpeed, driveLeft, trainLever } from '../src/sim/traindrive.js';
import { fuelMul } from '../src/sim/trainpass.js';
import { depotCar } from '../src/sim/traincars.js';
import { spawnHordeAt, atBoiler } from '../src/sim/zombies.js';
import { findInteractable } from '../src/sim/containers.js';
import { findPath } from '../src/sim/pathfind.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { cleanTrainSave } from '../src/sim/profile.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.1.0 車頭（G 批的第二步）：機務段用里程解鎖、房長在大廳選；六種車頭的好處、壞處

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const runOf = (loco, seed = 7) => newRun(seed, loco);
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('資料：六種車頭（舊蒸汽一開始就有）；不認得的當舊蒸汽', () => {
  assert.deepEqual(LOCO_IDS, ['steam', 'light', 'armored', 'diesel', 'crane', 'plow']);
  for (const id of LOCO_IDS) {
    const L = LOCOS[id];
    assert.ok(L.name && L.short && L.good && L.bad, id);
    assert.ok(L.cars >= 1 && L.cars <= XCAR.max, id);
  }
  assert.equal(LOCOS.steam.cost, 0);
  assert.deepEqual(LOCO_IDS.map((id) => LOCOS[id].cars), [3, 1, 2, 4, 2, 3], '最多加掛幾節（G 批的提案）');
  assert.equal(locoId('x'), 'steam');
  assert.equal(locoId('constructor'), 'steam');
  assert.equal(locoId(7), 'steam');
  assert.equal(locoOf(null), LOCOS.steam);
  assert.equal(locoOf({ loco: 'diesel' }), LOCOS.diesel);
});

test('機務段：用里程解鎖車頭（舊蒸汽不用）；解鎖過、里程不夠、沒有這一種都不行；存檔檢查', () => {
  const save = { miles: 100 };
  assert.equal(unlockLoco(save, 'light'), null);
  assert.equal(save.miles, 100 - LOCOS.light.cost);
  assert.deepEqual(save.locos, ['light']);
  assert.match(unlockLoco(save, 'light'), /已經有了/);
  assert.match(unlockLoco(save, 'steam'), /已經有了/);
  assert.match(unlockLoco({ miles: 10 }, 'diesel'), /要 60 里程/);
  for (const id of ['constructor', '__proto__', 'x', 3, null]) assert.ok(unlockLoco({ miles: 999 }, id), String(id));
  assert.deepEqual(cleanLocos(['light', 'steam', 'light', 'x', 3, '__proto__', 'plow']), ['light', 'plow']);
  assert.deepEqual(cleanLocos('light'), []);
  assert.equal(hasLoco([], 'steam'), true);
  assert.equal(hasLoco(['crane'], 'crane'), true);
  assert.equal(hasLoco(['crane'], 'plow'), false);
  assert.deepEqual(cleanTrainSave({ locos: ['diesel', 'nope'] }).locos, ['diesel']);
});

test('鍋爐的血量照車頭（輕便七成、裝甲 1.5 倍、工程八成），機廠加固照樣加；旅程帶著車頭（加入的人檢查）', () => {
  assert.equal(boilerMax(runOf('steam')), BOILER.hp);
  assert.equal(boilerMax(runOf('light')), Math.round(BOILER.hp * 0.7));
  assert.equal(boilerMax(runOf('armored')), Math.round(BOILER.hp * 1.5));
  assert.equal(boilerMax(runOf('crane')), Math.round(BOILER.hp * 0.8));
  assert.equal(boilerMax({ ...runOf('armored'), boilerUp: 1 }), Math.round(BOILER.hp * 1.5) + 100);
  assert.equal(runOf('armored').boiler, 900, '一開始是滿的');
  const c = cleanRun(publicRun(runOf('armored')));
  assert.equal(c.loco, 'armored');
  assert.equal(c.boiler, 900, '裝甲的上限比較高：不會被夾成 600');
  assert.equal(cleanRun({ ...publicRun(runOf('steam')), loco: 'nope', boiler: 900 }).boiler, BOILER.hp);
  assert.equal(cleanRun({ ...publicRun(runOf('steam')), loco: 'nope' }).loco, 'steam');
});

test('開車：速度照車頭（輕便快、裝甲慢）；燃料倍率照車頭（跟乘客、車廂相乘）', () => {
  const T = (loco) => ({ run: { loco }, drive: { gear: 1, dist: 100, done: 0 } });
  assert.equal(trainSpeed(T('steam')), DRIVE.gears[1].speed);
  assert.equal(trainSpeed(T('light')), DRIVE.gears[1].speed * 1.25);
  assert.equal(trainSpeed(T('armored')), DRIVE.gears[1].speed * 0.85);
  assert.ok(driveLeft(T('light')) < driveLeft(T('steam')));
  assert.equal(fuelMul(worldOf(runOf('light'))), 0.7);
  assert.equal(fuelMul(worldOf(runOf('armored'))), 1.3);
  assert.equal(fuelMul(worldOf({ ...runOf('armored'), cars: ['store'] })), 1.43, '(1 + 0.1) × 1.3');
  // 真的開：輕便的開到得比較快
  const drive = (loco) => {
    const st = worldOf(runOf(loco));
    st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
    const run = nextWorldRun(st);
    const w = worldOf(run);
    w.zm.train.run.boiler = 1e9;
    for (const p of w.players) p.hp = p.maxHp = 1e9;
    let t = 0;
    while (!w.zm.train.swap && t < 30 * 600) {
      stepWorldMulti(w, idle(w));
      t++;
    }
    return t;
  };
  const a = drive('steam');
  const b = drive('light');
  assert.ok(Math.abs(b / a - 1 / 1.25) < 0.03, `舊蒸汽 ${a} 步、輕便 ${b} 步`);
});

test('最多加掛幾節照車頭：輕便 1 節、柴油 4 節（地圖再加寬，走得到鍋爐，窗戶的等級連線不會少）', () => {
  const depot = (loco) => {
    const w = worldOf({ ...runOf(loco), parts: 999 });
    w.zm.train.station = { ...w.zm.train.station, type: 'depot' };
    w.zm.train.phase = 'route';
    return w;
  };
  const l = depot('light');
  assert.equal(maxCars(l.zm.train.run), 1);
  assert.equal(depotCar(l, l.players[0].id, 0), true);
  assert.equal(depotCar(l, l.players[0].id, 1), false, '輕便只能 1 節');
  const d = depot('diesel');
  for (let k = 0; k < 4; k++) assert.equal(depotCar(d, d.players[0].id, k), true, `第 ${k + 1} 節`);
  assert.deepEqual(d.zm.train.run.cars, ['store', 'med', 'look', 'armor']);
  // 下一段路：4 節都掛上
  const run = { ...publicRun(d.zm.train.run), cars: d.zm.train.run.cars, col: 0 };
  const w = worldOf(run);
  const L = layOf(w);
  assert.equal(L.cars.length, 4);
  assert.equal(w.map.w, 64 + 4 * XCAR.w);
  assert.equal(new Set(w.zm.windows.map((q) => q.wi)).size, TRAIN_WINDOWS.length + 8, '每節兩扇窗');
  const path = findPath(w.map, 14, TOP + 2, Math.floor(L.stand), TOP + 2);
  assert.ok(path, '從生活車廂走得到鍋爐前面');
  // 裝甲車廂是第 4 節：兩扇窗（第 16、17 扇）是鋼板，連線送得到
  const lv = d.zm.train.run.winLv;
  assert.equal(lv[TRAIN_WINDOWS.length + 7], 2);
  assert.equal(cleanRun(publicRun(d.zm.train.run)).winLv[TRAIN_WINDOWS.length + 7], 2, '第 17 扇窗的等級沒被切掉');
  assert.equal(trainLay(['store', 'med', 'look', 'armor', 'store']).cars.length, 4);
});

test('裝甲車頭：駕駛室的鐵門難拆 1.5 倍', () => {
  const tear = (loco) => {
    const w = worldOf(runOf(loco));
    for (const e of w.entities) if (e.horde) e.dead = true;
    w.zm.toSpawn = 0;
    w.zm.state = 'active';
    for (const p of w.players) {
      p.x = 30.5;
      p.y = 2.5;
      p.hp = p.maxHp = 1e9;
    }
    const win = w.zm.windows.find((q) => q.steel && q.dy !== 0);
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    z.zstate = 'tear';
    for (let i = 1; i < 8000; i++) {
      w.zm.toSpawn = 0;
      stepWorldMulti(w, idle(w));
      if (w.map.getBlock(win.x, win.y) !== B.BOARDS_6) return i;
    }
    return Infinity;
  };
  const a = tear('steam');
  const b = tear('armored');
  assert.ok(b > a * 1.35 && b < a * 1.65, `舊蒸汽 ${a} 步、裝甲 ${b} 步`);
});

test('柴油車頭：開車的時候追上來的多五成；車站引來的第一波少兩成；開車倒數少一半；不冒煙', () => {
  assert.equal(LOCOS.diesel.smoke, false);
  // 第一波（車站）
  let st = null;
  for (let seed = 1; seed < 300 && !st; seed++) {
    const m = routeMap(seed);
    const j = m.cols[1].findIndex((n) => n.type === 'fight');
    if (j >= 0) st = { seed, col: 1, node: j, path: [0, j], station: 1, mist: -2 };
  }
  const n0 = fightOf({ ...runOf('steam', st.seed), ...st }).count[0];
  const n1 = fightOf({ ...runOf('diesel', st.seed), ...st }).count[0];
  assert.equal(n0, Math.round(TM.arrive * (1 + 0.04 * 0)));
  assert.ok(n1 < n0 && Math.abs(n1 - n0 * 0.8) <= 1, `${n0} → ${n1}`);
  // 開車倒數
  const timer = (loco) => {
    const w = worldOf(runOf(loco));
    for (const e of w.entities) if (e.horde) e.dead = true;
    w.zm.toSpawn = 0;
    w.zm.train.phase = 'route';
    const c = nextChoices(w.zm.train.run)[0].node;
    for (const p of w.players) assert.equal(trainVote(w, p.id, c), true);
    for (let i = 0; i < 5 && w.zm.train.phase !== 'depart'; i++) stepWorldMulti(w, idle(w)); // 下一步才決定
    assert.equal(w.zm.train.phase, 'depart');
    return w.zm.train.timer;
  };
  const t0 = timer('steam');
  const t1 = timer('diesel');
  assert.ok(t0 > ROUTE.depart - 0.2 && Math.abs(t1 - ROUTE.depart * 0.5) < 0.2, `舊蒸汽 ${t0}、柴油 ${t1}`);
  // 追上來的：出下一隻的距離平均短三分之一
  const gaps = (loco) => {
    const s = worldOf(runOf(loco));
    s.zm.train.next = nextChoices(s.zm.train.run)[0].node;
    const w = worldOf(nextWorldRun(s));
    const D = w.zm.train.drive;
    let sum = 0;
    for (let i = 0; i < 400; i++) {
      D.spawnT = 0;
      D.spawnD = 0;
      w.zm.toSpawn = 0;
      stepWorldMulti(w, idle(w));
      sum += D.spawnD;
    }
    return sum / 400;
  };
  const g0 = gaps('steam');
  const g1 = gaps('diesel');
  assert.ok(Math.abs(g1 / g0 - 1 / 1.5) < 0.08, `${g0.toFixed(2)} → ${g1.toFixed(2)}`);
});

test('工程車頭：開車的時候鍋爐自己慢慢修（每秒 2）；按 E 修一次修兩倍', () => {
  const s = worldOf(runOf('crane'));
  s.zm.train.next = nextChoices(s.zm.train.run)[0].node;
  const w = worldOf(nextWorldRun(s));
  w.zm.train.run.boiler = 200;
  w.zm.train.drive.spawnT = 999;
  for (let i = 0; i < SIM_HZ; i++) stepWorldMulti(w, idle(w));
  assert.ok(Math.abs(w.zm.train.run.boiler - 202) < 0.2, `一秒 +2（${w.zm.train.run.boiler}）`);
  const repair = (loco) => {
    const v = worldOf(runOf(loco));
    for (const e of v.entities) if (e.horde) e.dead = true;
    v.zm.toSpawn = 0;
    v.zm.state = 'active';
    const p = v.players[0];
    p.x = 44.5;
    p.y = TOP + 2.5;
    p.angle = 0;
    v.zm.train.run.boiler = 300;
    assert.equal(findInteractable(v, p)?.kind, 'tboiler');
    for (let i = 0; i < 64; i++) {
      v.zm.toSpawn = 0;
      const m = idle(v);
      m.set(p.id, { ...emptyInput(), interactHeld: true, aimX: p.x + 3, aimY: p.y });
      stepWorldMulti(v, m);
    }
    return v.zm.train.run.boiler - 300;
  };
  assert.equal(repair('steam'), 2 * BOILER.repair.hp);
  assert.equal(repair('crane'), 4 * BOILER.repair.hp, '一樣的零件修兩倍');
});

test('破障車頭：屍潮那一段也能換檔；快檔的時候樹枝打不掉木板', () => {
  let h = null;
  for (let seed = 1; seed < 400 && !h; seed++) {
    const m = routeMap(seed);
    for (let c = 1; c < m.cols.length - 1 && !h; c++) {
      for (let i = 0; i < m.cols[c].length && !h; i++) {
        const link = m.links[c][i].find(([j]) => m.cols[c + 1][j].type === 'horde');
        if (link) h = { seed, c, i, to: link[0], cost: link[1] };
      }
    }
  }
  const horde = (loco) => {
    const run = { ...runOf(loco, h.seed), col: h.c, node: h.i, path: [...Array(h.c).fill(0), h.i], station: h.c, mist: h.c - 3, drive: { to: h.to, cost: h.cost, gear: 1 } };
    const w = worldOf(run, 1);
    w.zm.train.run.boiler = 1e9;
    w.players[0].hp = w.players[0].maxHp = 1e9;
    return w;
  };
  const a = horde('steam');
  assert.equal(a.zm.train.drive.horde, true);
  assert.equal(trainLever(a, a.players[0]), false, '舊蒸汽：拉不動');
  const b = horde('plow');
  assert.equal(b.zm.train.drive.gear, 0, '一開始一樣是慢的');
  assert.equal(trainLever(b, b.players[0]), true, '破障：拉得動');
  assert.equal(b.zm.train.drive.gear, 1);
  const p = b.players[0];
  p.x = LEVER.x - 0.6;
  p.y = LEVER.y + 0.5;
  assert.equal(findInteractable(b, p)?.horde, false, '拉桿的提示不說拉不動');
  // 樹枝
  const branches = (loco) => {
    const s = worldOf(runOf(loco), 1);
    s.zm.train.next = nextChoices(s.zm.train.run)[0].node;
    const run = nextWorldRun(s);
    run.drive.gear = 2;
    const w = worldOf(run, 1);
    w.zm.train.drive.spawnT = 999;
    const total = () => w.zm.windows.reduce((n, win) => n + boardsAt(w.map.getBlock(win.x, win.y)), 0);
    const b0 = total();
    w.zm.rng.float = () => 0;
    w.zm.train.drive.debrisT = 0.01;
    stepWorldMulti(w, idle(w));
    return b0 - total();
  };
  assert.equal(branches('steam'), 1);
  assert.equal(branches('plow'), 0);
});

test('setLoco：只有第一站、開始的時候換得了（鍋爐補到新的上限）', () => {
  const w = worldOf(runOf('steam'));
  assert.equal(setLoco(w, 'armored'), true);
  assert.equal(w.zm.train.run.loco, 'armored');
  assert.equal(w.zm.train.run.boiler, 900);
  assert.equal(setLoco(w, 'nope'), true);
  assert.equal(w.zm.train.run.loco, 'steam', '不認得的：舊蒸汽');
  const later = worldOf({ ...runOf('steam'), station: 2, col: 2, path: [0, 0, 0] });
  assert.equal(setLoco(later, 'light'), false);
  assert.equal(atBoiler({ x: layOf(w).stand, y: TOP + 2 }, w), true);
});

function room(code, seed, locosA, locosB = []) {
  const srv = new GameServer({ seed, code });
  const ks = [locosA, locosB].map((locos, i) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name: 'AB'[i], room: TRAIN_MAP, ...(locos ? { locos } : {}) });
    return k;
  });
  srv.tick();
  return { srv, host: srv.rooms.get(TRAIN_MAP), ks };
}
const lastLobby = (k) => k.inbox.filter((m) => m.t === 'lobby').at(-1);

test('連線：房長在大廳選車頭（要是他解鎖了的；別人選的不算），大家看得到；開始的時候套上去，加入的人的旅程也是這個車頭', () => {
  const R = room('110001', 51, ['diesel', 'armored'], ['plow']);
  const [a, b] = R.ks;
  b.say({ t: 'loco', id: 'diesel' }); // 不是房長（就算房長解鎖了這一個也不算）
  R.srv.tick();
  assert.equal(R.host.trainLoco(), 'steam');
  a.say({ t: 'loco', id: 'plow' }); // 房長沒解鎖
  R.srv.tick();
  assert.equal(R.host.trainLoco(), 'steam');
  a.say({ t: 'loco', id: 'armored' });
  for (let i = 0; i < 70; i++) R.srv.tick();
  assert.equal(R.host.trainLoco(), 'armored');
  assert.equal(lastLobby(b).loco, 'armored', '大家看得到');
  b.say({ t: 'ready', on: true });
  R.srv.tick();
  a.say({ t: 'start' });
  R.srv.tick();
  const w = R.host.world;
  assert.equal(w.zm.train.run.loco, 'armored');
  assert.equal(w.zm.train.run.boiler, 900);
  const welcome = b.inbox.find((m) => m.t === 'w');
  assert.equal(welcome.run.loco, 'armored');
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'B' });
  mir.handle(welcome);
  assert.equal(mir.world.zm.train.run.loco, 'armored');
  assert.equal(mir.world.map.w, w.map.w);
  // 開始之後不能換
  a.say({ t: 'loco', id: 'diesel' });
  R.srv.tick();
  assert.equal(w.zm.train.run.loco, 'armored');
  R.srv.stop?.();
});

test('連線：房長沒解鎖任何車頭（或沒帶）：舊蒸汽；亂送的不理', () => {
  const R = room('110002', 53, null);
  const [a, b] = R.ks;
  for (const id of ['armored', 'x', 7, null, { a: 1 }]) a.say({ t: 'loco', id });
  R.srv.tick();
  assert.equal(R.host.trainLoco(), 'steam');
  b.say({ t: 'ready', on: true });
  R.srv.tick();
  a.say({ t: 'start' });
  R.srv.tick();
  assert.equal(R.host.world.zm.train.run.loco, 'steam');
  assert.equal(R.host.world.zm.train.run.boiler, BOILER.hp);
  assert.ok(ROUTE.depart > 0);
  R.srv.stop?.();
});

test('連線：房長在大廳的時候才去機務段解鎖：選車頭的時候帶著新的清單也算；別人的清單換不了房長的', () => {
  const R = room('110003', 57, null, ['crane']);
  const [a, b] = R.ks;
  a.say({ t: 'loco', id: 'crane' });
  R.srv.tick();
  assert.equal(R.host.trainLoco(), 'steam', '房長還沒解鎖');
  b.say({ t: 'loco', id: 'crane', locos: ['crane'] }); // 不是房長
  R.srv.tick();
  assert.equal(R.host.trainLoco(), 'steam');
  a.say({ t: 'loco', id: 'crane', locos: ['crane', 'x'] }); // 剛解鎖的
  R.srv.tick();
  assert.equal(R.host.trainLoco(), 'crane');
  R.srv.stop?.();
});
