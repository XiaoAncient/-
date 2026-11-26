import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION } from '../src/config.js';
import { CARS, TOP, NIGHT, CAR_TYPES } from '../src/data/train.js';
import { newRun, stationSeed } from '../src/sim/trainrun.js';
import { trainDay, trainRooms, daySees, hiddenRects, daySend, DAY_SEND } from '../src/sim/trainsight.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { GameServer } from '../src/net/server.js';

// 1.31.3（2026-11-26 使用者）：火車模式白天外面全亮（隔著牆也看得到），室內（房子、車廂）從外面看不到、走進去整間看得到；晚上像停電回合

const world = () => createWorld(stationSeed(newRun(5)), null, { map: TRAIN_MAP, players: 1, run: newRun(5) });
const outside = { x: 16.5, y: TOP - 2.5 }; // 月台上（生活車廂北邊）
const living = { x: 16.5, y: TOP + 2.5 }; // 生活車廂裡面
const flat = { x: 30.5, y: TOP + 2.5 }; // 平車上（上面是開的）

test('白天、晚上、隧道：白天才全亮', () => {
  const w = world();
  assert.equal(trainDay(w), true, '第一站是白天');
  w.zm.train.station = { ...w.zm.train.station, night: true };
  assert.equal(trainDay(w), false, '晚上');
  assert.equal(trainDay(createWorld(5, null, { players: 1 })), false, '搜打撤不算');
  assert.equal(trainDay(createWorld(5, null, { map: 'asylum', players: 1 })), false, '殭屍模式不算');
});

test('室內：火車整列一間（人在車上看得到車廂裡；平車上面是開的），從外面看不到車廂裡面', () => {
  const w = world();
  const [train] = trainRooms(w);
  assert.ok(train && train.hide.length >= 2);
  assert.equal(daySees(w, outside.x, outside.y, living.x, living.y), false, '外面看不到車廂裡面');
  assert.equal(daySees(w, living.x, living.y, living.x, living.y), true);
  assert.equal(daySees(w, flat.x, flat.y, living.x, living.y), true, '站在平車上也算在車上');
  assert.equal(daySees(w, outside.x, outside.y, flat.x, flat.y), true, '平車上面看得到');
  assert.equal(daySees(w, living.x, living.y, outside.x, outside.y + 30), true, '在車上看外面：全亮');
  assert.ok(hiddenRects(w, outside.x, outside.y).length >= 2, '外面：車廂蓋暗');
  assert.equal(hiddenRects(w, living.x, living.y).length, 0, '車上：沒有蓋暗的');
  // 房子（搜刮站、車站的）：一棟一間
  w.zm.train.lootMap = { buildings: [{ x0: 60, y0: 30, x1: 70, y1: 38 }] };
  assert.equal(trainRooms(w).length, 2);
  assert.equal(daySees(w, outside.x, outside.y, 65, 34), false, '外面看不到房子裡面');
  assert.equal(daySees(w, 62, 33, 65, 34), true, '走進去整間都看得到');
  assert.equal(daySees(w, 62, 33, living.x, living.y), false, '在房子裡看不到車廂裡面');
  assert.equal(daySees(w, 62, 33, 50, 50), true, '在房子裡看外面：全亮');
  assert.equal(daySees(w, outside.x, outside.y, 60.5, 30.5), true, '牆（屋頂的邊）看得到');
  assert.ok(CARS.living.x0 < living.x);
});

test('房主：白天隔著車廂也送（畫面附近）；晚上照舊只送看得到的', () => {
  const code = '131300';
  const srv = new GameServer({ seed: 31, code });
  const ks = ['A', 'B'].map((name) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name, room: TRAIN_MAP });
    return k;
  });
  srv.tick();
  ks[1].say({ t: 'ready', on: true });
  srv.tick();
  ks[0].say({ t: 'start' });
  srv.tick();
  const host = srv.rooms.get(TRAIN_MAP);
  const hw = host.world;
  const A = hw.players.find((p) => p.name === 'A');
  Object.assign(A, { x: outside.x, y: outside.y });
  // 車廂另一邊（南邊）的殭屍：隔著生活車廂（兩面牆），看不到
  let z = null;
  for (let x = CARS.living.x0 + 2; x < CARS.living.x1 - 1 && !z; x++) {
    const e = spawnHordeAt(hw, 'zombie', hw.zm.windows[0], x + 0.5, TOP + 8.5);
    Object.assign(A, { x: x + 0.5 });
    if (!host.canShow(A, e)) z = e;
    else e.dead = true;
  }
  assert.ok(z, '找得到隔著車廂的殭屍');
  host.day = trainDay(hw);
  assert.equal(host.day, true);
  assert.equal(host.shownTo({}, A, z), true, '白天：隔著車廂也送');
  // 車廂裡面的殭屍：外面的人看不到（canShow 隔著牆）
  const inCar = spawnHordeAt(hw, 'zombie', hw.zm.windows[0], z.x, TOP + 2.5);
  assert.equal(daySend(hw, A, inCar), false, '白天：車廂裡面不送給車外的人');
  // 太遠的不送
  const far = spawnHordeAt(hw, 'zombie', hw.zm.windows[0], A.x + DAY_SEND.x + 3, TOP + 9);
  assert.equal(daySend(hw, A, far), false, '畫面外面的不多送');
  // 晚上：照舊（隔著牆不送）
  hw.zm.train.station = { ...hw.zm.train.station, night: true };
  host.day = trainDay(hw);
  assert.equal(host.day, false);
  assert.equal(host.shownTo({}, A, z), false, '晚上：隔著車廂看不到');
  srv.stop?.();
});

test('晚上像停電回合：火把、瞭望車廂看得遠一點', () => {
  assert.equal(NIGHT.view, 0.6);
  assert.equal(NIGHT.torch, 0.95);
  assert.equal(CAR_TYPES.look.night, 0.25);
});
