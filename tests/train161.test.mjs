import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION } from '../src/config.js';
import { ROUTE, START_CAR, startPayment } from '../src/data/train.js';
import { newRun, stationSeed } from '../src/sim/trainrun.js';
import { bossDeath } from '../src/sim/zombies.js';
import { GameServer } from '../src/net/server.js';

// 1.6.1 審查 G 批（1.0.0～1.3.0）找到的：惡意的房主送假的「付里程」扣光加入的人的里程、霧濃度 10 級先打倒精英卻說打倒了大 Boss、
//   開始之後才送到的大廳點擊被算違規

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));

test('付里程：只照自己選的那一個的價錢扣，一趟一次、第一站才算（房主送來的數字不算）', () => {
  const run = newRun(5);
  assert.equal(startPayment(null, run, -1), 0, '自己沒選：不扣（惡意的房主送假的也一樣）');
  assert.equal(startPayment({ k: 'add', id: 'med' }, run, -1), START_CAR.add);
  assert.equal(startPayment({ k: 'up', id: 'living' }, run, -1), START_CAR.up);
  assert.equal(startPayment({ k: 'add', id: 'med' }, run, run.seed), 0, '這一趟扣過了');
  assert.equal(startPayment({ k: 'add', id: 'med' }, { ...run, station: 3 }, -1), 0, '不是開始的時候');
  assert.equal(startPayment({ k: 'add', id: 'nope' }, run, -1), 0);
  assert.equal(startPayment({ k: 'add', id: 'med' }, null, -1), 0);
});

test('霧濃度 10 級的終點站：先打倒多出來的精英，提示是精英；大 Boss 死了才是大 Boss', () => {
  const m = { ...newRun(13), seg: 3, col: ROUTE.cols - 1, node: 0, path: Array(ROUTE.cols).fill(0), station: 29, mist: 0, fog: 10 };
  const w = createWorld(stationSeed(m), null, { map: TRAIN_MAP, players: 1, run: m });
  const T = w.zm.train;
  for (const e of w.entities) if (e.horde) e.dead = true;
  T.wave = T.waves - 1;
  w.zm.state = 'break';
  w.zm.timer = 0;
  stepWorldMulti(w, idle(w));
  const bosses = w.entities.filter((e) => e.zboss && !e.dead);
  const mini = bosses.find((e) => e.zboss === 'mini');
  const big = bosses.find((e) => e.zboss === 'big');
  assert.ok(mini && big);
  w.events.length = 0;
  mini.dead = true;
  bossDeath(w, mini, w.players[0]); // 精英先死（死掉的事件照這個處理）
  const downs = () => w.events.filter((e) => e.type === 'zbossDown').map((e) => e.kind);
  assert.deepEqual(downs(), [mini.type], '打倒的是精英');
  assert.ok(!big.dead);
  w.events.length = 0;
  if (big.type !== 'stitch') { // 縫合怪會先裂開成碎塊
    big.dead = true;
    bossDeath(w, big, w.players[0]);
    assert.deepEqual(downs(), [big.type], '大 Boss');
  }
});

test('開始之後才送到的大廳點擊（車頭、霧濃度、出發、難度）：不理，不算違規', () => {
  const srv = new GameServer({ seed: 61, code: '161001' });
  const ks = ['A', 'B'].map((name) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (msg) => srv.message(k.link, JSON.stringify(msg));
    k.say({ t: 'hello', v: GAME_VERSION, code: '161001', name, room: TRAIN_MAP, locos: ['light'], fogMax: 3, miles: 100 });
    return k;
  });
  srv.tick();
  ks[1].say({ t: 'ready', on: true });
  srv.tick();
  ks[0].say({ t: 'start' });
  srv.tick();
  const host = srv.rooms.get(TRAIN_MAP);
  const sess = [...host.sessions].find((s) => s.player?.name === 'A');
  const before = sess.strikes;
  for (let i = 0; i < 6; i++) {
    ks[0].say({ t: 'loco', id: 'light' });
    ks[0].say({ t: 'fog', n: 2 });
    ks[0].say({ t: 'tstart', opt: { k: 'add', id: 'med' } });
    ks[0].say({ t: 'diff', d: 1 });
  }
  srv.tick();
  assert.equal(sess.strikes, before, '沒有算違規');
  assert.equal(host.world.zm.train.run.loco, 'steam', '開始之後也不能換');
  assert.ok(host.sessions.has(sess), '沒被踢');
  srv.stop?.();
});
