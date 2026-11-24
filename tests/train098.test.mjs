import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, AISLE, CARS, BOILER, XCAR, CAR_TYPES, CAR_IDS, trainLay, LAY0, layOf, TRAIN_WINDOWS, TRAIN_MAP_W } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, nextWorldRun, cleanRun, publicRun, keepSpot, placeAt, stationOf } from '../src/sim/trainrun.js';
import { depotCar, lockerOf, storeOut } from '../src/sim/traincars.js';
import { fuelMul } from '../src/sim/trainpass.js';
import { spawnHordeAt, atBoiler } from '../src/sim/zombies.js';
import { inTrain } from '../src/sim/trainloot.js';
import { makeItem } from '../src/sim/inventory.js';
import { PASS_IDS } from '../src/data/trainpass.js';
import { B } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient, createMirror } from '../src/net/client.js';

// 0.98 加掛的車廂（F 批第一步）：在機廠用零件加掛，接在平車前面（煤水車、車頭往前移、地圖加寬）；倉庫車廂的置物櫃換站不會丟；每多一節燃料多燒一成

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function steps(w, n, inputs = null) {
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, inputs ?? idle(w));
  }
}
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
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
const store = (seed = 7) => ({ ...newRun(seed), cars: ['store'] });

test('排法：沒有加掛跟以前一樣；加掛一節：車廂接在平車前面，煤水車、車頭、鍋爐往前移 13 格', () => {
  assert.equal(LAY0.fx, 0);
  assert.equal(LAY0.w, TRAIN_MAP_W);
  assert.equal(LAY0.boiler, BOILER.x);
  assert.deepEqual(LAY0.tender, { x0: CARS.tender.x0, x1: CARS.tender.x1 });
  const L = trainLay(['store']);
  assert.equal(L.fx, XCAR.w);
  assert.deepEqual(L.cars, [{ type: 'store', x0: CARS.gapB.x + 1, x1: CARS.gapB.x + XCAR.w - 1, gap: CARS.gapB.x + XCAR.w }]);
  assert.equal(L.tender.x0, L.cars[0].gap + 1, '煤水車接在車廂前面');
  assert.equal(L.boiler, BOILER.x + XCAR.w);
  assert.equal(L.w, TRAIN_MAP_W + XCAR.w);
  assert.deepEqual(trainLay(['store', 'store', 'xx', 7]).cars.map((c) => c.type), ['store'], '一種只能一節、不認得的不算');
  assert.ok(CAR_IDS.every((id) => CAR_TYPES[id].cost > 0 && CAR_TYPES[id].name));
});

test('地圖：64 格的站加寬、車廂的牆和門、兩扇窗、置物櫃；從生活車廂走得到駕駛室', () => {
  const w = worldOf(store());
  const L = layOf(w);
  const c = L.cars[0];
  assert.equal(w.map.w, TRAIN_MAP_W + XCAR.w);
  assert.equal(w.map.getBlock(c.x0 + 2, TOP), B.WALL, '上面的牆');
  for (const y of AISLE) {
    assert.equal(w.map.getBlock(c.x0, y), B.NONE, '後面的門');
    assert.equal(w.map.getBlock(c.x1, y), B.NONE, '前面的門');
    assert.equal(w.map.getBlock(c.gap, y), B.NONE, '前面的連接處');
    for (let x = CARS.living.x0 + 1; x < L.boiler; x++) assert.ok(!w.map.isSolid(x, y), `走道 x=${x} y=${y}`);
  }
  assert.equal(w.zm.windows.length, (TRAIN_WINDOWS.length + 2) * 2, '多兩扇窗（每扇兩格）');
  const extra = w.zm.windows.filter((q) => q.wi >= TRAIN_WINDOWS.length);
  assert.deepEqual([...new Set(extra.map((q) => q.side))].sort(), ['north', 'south']);
  assert.ok(extra.every((q) => q.x > c.x0 && q.x < c.x1 && w.map.getBlock(q.x, q.y) === B.BOARDS_6));
  assert.equal(w.zm.windows.filter((q) => q.steel).length, 0, '1.12.0 駕駛室沒有鐵門了');
  for (const x of [L.loco.x0, L.loco.x0 + 1]) assert.equal(w.map.getBlock(x, TOP), B.WALL, '往前移的駕駛室上面是牆');
  assert.equal(w.map.getBlock(L.boiler, BOILER.y0), B.WALL, '鍋爐');
  assert.equal(w.map.getBlock(c.x0 + 7, TOP + 1), B.BED, '置物櫃');
  const k = lockerOf(w);
  assert.ok(k && k.kind === 'tlocker' && k.items.length === 0);
  // 沒有加掛：地圖、窗戶跟以前一樣，沒有置物櫃
  const v = worldOf(newRun(7));
  assert.equal(v.map.w, TRAIN_MAP_W);
  assert.equal(v.zm.windows.length, TRAIN_WINDOWS.length * 2);
  assert.equal(lockerOf(v), null);
});

test('在不在車上、鍋爐：加掛的車廂、往前移的駕駛室都算；重屍從生活車廂穿過倉庫車廂走到鍋爐', () => {
  const w = worldOf(store());
  const L = layOf(w);
  assert.equal(inTrain({ x: L.cars[0].x0 + 5, y: TOP + 2.5 }, w), true, '倉庫車廂');
  assert.equal(inTrain({ x: L.boiler - 0.5, y: TOP + 2.5 }, w), true, '駕駛室');
  assert.equal(inTrain({ x: L.boiler - 0.5, y: TOP + 2.5 }), false, '沒有加掛的火車：那裡是鍋爐前面');
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.state = 'active';
  for (const p of w.players) Object.assign(p, { x: 30.5, y: 2.5, hp: 1e9, maxHp: 1e9 });
  const z = spawnHordeAt(w, 'tank', w.zm.windows[0], 14.5, TOP + 2.5);
  Object.assign(z, { zstate: 'in', hp: 1e7, maxHp: 1e7 });
  let at = false;
  for (let i = 0; i < 60 * 60 && !at; i++) {
    steps(w, 1);
    at = atBoiler(z, w);
  }
  assert.ok(at, `走到鍋爐（x=${z.x.toFixed(1)}）`);
  assert.equal(atBoiler(z), false, '沒給世界：照沒有加掛的鍋爐');
});

test('機廠：用全隊的零件加掛（一種一節、零件不夠、不在機廠、死了都不行）', () => {
  const run = runAt('depot');
  assert.ok(run);
  run.parts = 100;
  const w = worldOf(run);
  steps(w, 2);
  assert.equal(stationOf(w.zm.train.run).depot, true, '1.17.0 終點前一欄的補給站有機廠');
  assert.equal(w.zm.train.phase, 'route');
  const [a, b] = w.players;
  w.events.length = 0;
  assert.equal(depotCar(w, a.id, 0), true);
  assert.equal(w.zm.train.run.parts, 100 - CAR_TYPES.store.cost);
  assert.deepEqual(w.zm.train.run.cars, ['store']);
  assert.deepEqual(w.events.filter((e) => e.type === 'tcar').map((e) => [e.id, e.k]), [[a.id, 0]]);
  assert.equal(depotCar(w, b.id, 0), false, '掛過了');
  assert.equal(depotCar(w, a.id, 9), false, '沒有這一種');
  assert.equal(layOf(w).fx, 0, '這一站的火車不變（下一段路才掛上）');
  assert.ok(Math.abs(fuelMul(w) - (1 + XCAR.fuel)) < 1e-9, '燃料多燒一成（剛買的也算）');
  const poor = worldOf({ ...run, parts: CAR_TYPES.store.cost - 1 });
  steps(poor, 2);
  assert.equal(depotCar(poor, poor.players[0].id, 0), false, '零件不夠');
  const dead = worldOf({ ...run });
  steps(dead, 2);
  dead.players[0].dead = true;
  assert.equal(depotCar(dead, dead.players[0].id, 0), false, '死了');
  const other = worldOf({ ...runAt('fight'), parts: 100 });
  assert.equal(depotCar(other, other.players[0].id, 0), false, '不在機廠');
});

test('換世界：加掛的車廂下一段路掛上（站在駕駛室的跟著往前移）；置物櫃裡的東西一站一站帶著走', () => {
  const run = runAt('depot');
  run.parts = 100;
  const w = worldOf(run);
  steps(w, 2);
  const p = w.players[0];
  Object.assign(p, { x: BOILER.x - 0.5, y: TOP + 2.5 }); // 站在駕駛室
  depotCar(w, p.id, 0);
  w.zm.train.next = 0;
  const at = keepSpot(p, w);
  const r2 = nextWorldRun(w);
  assert.deepEqual(r2.cars, ['store']);
  assert.ok(r2.drive, '開車的那一段');
  const d = createWorld(stationSeed(r2), null, { map: TRAIN_MAP, players: 1, run: r2 });
  assert.equal(layOf(d).fx, XCAR.w, '開車的時候就掛上了');
  assert.equal(d.map.w, TRAIN_MAP_W + XCAR.w);
  placeAt(d, d.players[0], at);
  assert.equal(d.players[0].x, at.x + XCAR.w, '站在駕駛室：跟著往前移');
  const k = lockerOf(d);
  assert.ok(k, '倉庫車廂的置物櫃');
  k.items.push(makeItem(d, 'med_bandage', 3), makeItem(d, 'shotgun_pump', 1));
  k.revealed = k.items.length;
  d.zm.train.next = r2.drive.to;
  const r3 = nextWorldRun(d);
  assert.deepEqual(r3.store.map((it) => [it.id, it.n]), [['med_bandage', 3], ['shotgun_pump', 1]]);
  assert.equal(publicRun(r3).store, undefined, '置物櫃裡的東西不送給加入的人');
  const s = worldOf(r3);
  const k2 = lockerOf(s);
  assert.deepEqual(k2.items.map((it) => [it.id, it.n]), [['med_bandage', 3], ['shotgun_pump', 1]]);
  assert.equal(k2.revealed, 2, '不用再搜');
  const uids = new Set([...s.players.flatMap((q) => [...q.inv, q.melee, ...q.weapons]).filter(Boolean).map((it) => it.uid), ...k2.items.map((it) => it.uid)]);
  assert.equal(uids.size, s.players.flatMap((q) => [...q.inv, q.melee, ...q.weapons]).filter(Boolean).length + 2, '東西的編號重新給（不會跟身上的重複）');
  k2.items[0].n = 1;
  assert.equal(k.items[0].n, 3, '舊的世界不會跟著改');
  assert.equal(storeOut(worldOf(newRun(7))).store, undefined, '沒有倉庫車廂：不帶（1.14.0 生活車廂的雜物箱另外帶）');
});

test('置物櫃：放進去、同種東西疊在一起、滿了放不下', () => {
  const w = worldOf(store());
  const k = lockerOf(w);
  const p = w.players[0];
  Object.assign(p, { x: k.x, y: TOP + 2.5, looting: k.id });
  const act = (a) => {
    const m = idle(w);
    m.set(p.id, { ...emptyInput(), actions: [a] });
    steps(w, 1, m);
  };
  const b1 = makeItem(w, 'med_bandage', 2);
  const b2 = makeItem(w, 'med_bandage', 1);
  p.inv.push(b1, b2);
  act({ op: 'store', c: k.id, uid: b1.uid });
  act({ op: 'store', c: k.id, uid: b2.uid });
  assert.deepEqual(k.items.map((it) => [it.id, it.n]), [['med_bandage', 3]], '疊在一起');
  while (k.items.length < CAR_TYPES.store.slots) k.items.push(makeItem(w, 'helmet_hard'));
  k.revealed = k.items.length;
  const g = makeItem(w, 'shotgun_pump', 1);
  p.inv.push(g);
  act({ op: 'store', c: k.id, uid: g.uid });
  assert.ok(p.inv.includes(g), '滿了放不下');
  assert.equal(k.items.length, CAR_TYPES.store.slots);
});

test('燃料：每多一節多燒一成（跟乘客加在一起）；開車的時候照這個燒', () => {
  const run = { ...store(), pass: [{ t: PASS_IDS.indexOf('child'), dest: 9 }] };
  const w = worldOf(run);
  steps(w, 1);
  const n = w.entities.filter((e) => e.tpass && e.tpass.s === 'aboard').length;
  assert.equal(n, 1);
  assert.ok(Math.abs(fuelMul(w) - (1 + 0.2 + XCAR.fuel)) < 1e-9, `×${fuelMul(w)}`);
});

test('車站、搜刮站的大地圖：一樣照這一趟的火車排（小站不夠寬就加寬）', () => {
  for (const type of ['fight', 'loot']) {
    const run = { ...runAt(type), cars: ['store'] };
    const w = worldOf(run);
    const L = layOf(w);
    assert.equal(L.fx, XCAR.w, type);
    assert.ok(w.map.w >= L.w, `${type} 寬 ${w.map.w}`);
    assert.equal(w.map.getBlock(L.boiler, BOILER.y0), B.WALL, `${type} 鍋爐`);
    assert.ok(lockerOf(w), `${type} 置物櫃`);
    assert.equal(w.zm.windows.length, (TRAIN_WINDOWS.length + 2) * 2);
  }
});

test('旅程：加掛的車廂送給加入的人（檢查過）；加入的人蓋出一樣的火車、一樣編號的置物櫃（裡面是空的）', () => {
  assert.deepEqual(cleanRun({ ...newRun(3), cars: ['store', 'store', 'nope', 5, 'store'] }).cars, ['store']);
  assert.deepEqual(cleanRun({ ...newRun(3), cars: 'x' }).cars, []);
  assert.deepEqual(cleanRun(newRun(3)).cars, [], '舊的旅程沒有');
  const run = store(11);
  const host = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run: { ...run, store: [{ uid: 1, id: 'med_bandage', n: 2 }] } });
  const mir = createMirror(stationSeed(run), 99, TRAIN_MAP, cleanRun(publicRun(host.zm.train.run)));
  assert.equal(mir.map.w, host.map.w);
  for (let x = 0; x < host.map.w; x++) for (let y = TOP; y < TOP + 6; y++) assert.equal(mir.map.getBlock(x, y), host.map.getBlock(x, y), `${x},${y}`);
  assert.equal(lockerOf(mir).id, lockerOf(host).id, '置物櫃的編號一樣');
  assert.equal(lockerOf(host).items.length, 1);
  assert.equal(lockerOf(mir).items.length, 0, '加入的人：搜的時候房主才送');
});

test('連線：加入的人看得到加掛了哪幾節；機廠買車廂的訊息、事件照格式檢查', () => {
  const CODE = '980980';
  const srv = new GameServer({ seed: 61, code: CODE });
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
  room.world.zm.train.run.cars = ['store'];
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  b.say({ t: 'car', k: 0 }); // 不在機廠：不理（不算違規）
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  assert.deepEqual(mir.world.zm.train.run.cars, ['store']);
  assert.equal(layOf(mir.world).fx, 0, '這一站的火車不變');
  assert.deepEqual(room.world.zm.train.run.cars, ['store'], '不在機廠：買不了');
  assert.ok(room.world.players.length === 2, '沒有被踢掉');
  const evs = cleanEvents([{ type: 'tcar', id: 2, k: 0 }], 100, 100);
  assert.equal(evs.length, 1);
  assert.equal(evs[0].k, 0);
  srv.stop?.();
});
