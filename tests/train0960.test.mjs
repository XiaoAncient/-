import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, BOILER, CARS } from '../src/data/train.js';
import { newRun, nextChoices, nextWorldRun, cleanRun, publicRun, stationSeed, trainVote, routeMap } from '../src/sim/trainrun.js';
import { spawnHordeAt, onTrain, atBoiler, hurtBoiler } from '../src/sim/zombies.js';
import { findPath } from '../src/sim/pathfind.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.96 鍋爐（火車的命）：車頭駕駛室前面的鍋爐。爬進車上的殭屍附近沒人就去打它（重屍、Boss 直衝）；打爛了這一趟結束。
//   從平車沿著煤水車中間的走道走得到駕駛室；駕駛室兩邊的鐵門殭屍也拆得開（比木板慢三倍）；按住 E 用零件修；休息站修三成五

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function trainWorld(players = 2) {
  const w = createWorld(7, null, { map: TRAIN_MAP, players, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.toSpawn = 0;
  w.zm.state = 'active';
  return w;
}
function steps(w, n, f) {
  const ev = [];
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, f ? f(i) : idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
}
// 車上（生活車廂裡面）放一隻殭屍
function zombieIn(w, type = 'zombie', x = 14.5, y = TOP + 2.5) {
  const z = spawnHordeAt(w, type, w.zm.windows[0], x, y);
  z.zstate = 'in';
  z.hp = z.maxHp = 1e6;
  return z;
}
const away = (w) => {
  for (const p of w.players) {
    p.x = 30.5;
    p.y = 2.5; // 月台（離車上很遠）
    p.hp = p.maxHp = 1e9;
  }
};

test('地圖：生活車廂走得到駕駛室（平車 → 煤水車的走道）；鍋爐那一排擋住；駕駛室兩邊是鐵門（殭屍的窗戶）', () => {
  const w = trainWorld();
  const m = w.map;
  assert.ok(findPath(m, 15, TOP + 2, 44, TOP + 3, 20000, false), '走得到駕駛室');
  for (let y = BOILER.y0; y <= BOILER.y1; y++) assert.equal(m.getBlock(BOILER.x, y), B.WALL, '鍋爐擋住');
  for (const x of [43, 44]) for (let y = TOP + 1; y <= TOP + 4; y++) assert.equal(m.getBlock(x, y), 0, '駕駛室裡面空的');
  const steel = w.zm.windows.filter((q) => q.steel);
  assert.equal(steel.length, 4, '上下兩扇門，各兩格');
  for (const q of steel) assert.equal(m.getBlock(q.x, q.y), B.BOARDS_6);
  assert.equal(w.zm.train.run.boiler, BOILER.hp);
});

test('爬進車上的殭屍：附近沒人就走去打鍋爐；附近有人先咬人；重屍直衝鍋爐', () => {
  const w = trainWorld();
  away(w);
  const z = zombieIn(w);
  const ev = steps(w, 60 * 25);
  assert.ok(onTrain(z));
  assert.ok(atBoiler(z), '走到爐門前面');
  assert.ok(w.zm.train.run.boiler < BOILER.hp, '鍋爐被打了');
  assert.ok(ev.some((e) => e.type === 'tboiler'), '跳警報');
  // 附近有人：先咬人（鍋爐不掉）
  const v = trainWorld();
  const p = v.players[0];
  p.x = 15.5;
  p.y = TOP + 2.5;
  p.hp = p.maxHp = 1e9;
  v.players[1].x = 30.5;
  v.players[1].y = 2.5;
  zombieIn(v, 'zombie', 14.5, TOP + 3.5);
  steps(v, 60 * 10);
  assert.equal(v.zm.train.run.boiler, BOILER.hp, '有人在旁邊：不打鍋爐');
  // 重屍：旁邊有人也直衝鍋爐
  const r = trainWorld();
  const q = r.players[0];
  q.x = 15.5;
  q.y = TOP + 2.5;
  q.hp = q.maxHp = 1e9;
  r.players[1].x = 30.5;
  r.players[1].y = 2.5;
  const tank = zombieIn(r, 'tank', 14.5, TOP + 3.5);
  steps(r, 60 * 30);
  assert.ok(tank.x > 30, `重屍走向鍋爐（x=${tank.x.toFixed(1)}）`);
});

test('鍋爐打爛了：這一趟結束（鍋爐爆了）', () => {
  const w = trainWorld();
  w.events.length = 0;
  hurtBoiler(w, BOILER.hp + 5);
  assert.equal(w.zm.train.run.boiler, 0);
  assert.equal(w.zm.over?.won, false);
  assert.ok(w.events.some((e) => e.type === 'tboom'));
  for (const p of w.players) assert.match(p.result.title, /鍋爐爆了/);
});

test('按住 E 修鍋爐：每 0.5 秒 1 個零件 +15；零件不夠修不了；滿了就不修', () => {
  const w = trainWorld();
  const p = w.players[0];
  p.x = 44.5;
  p.y = TOP + 2.5;
  p.angle = 0;
  w.zm.train.run.boiler = 300;
  const parts = w.zm.train.run.parts;
  assert.equal(findInteractable(w, p)?.kind, 'tboiler');
  const hold = (i) => {
    const m = idle(w);
    m.set(p.id, { ...emptyInput(), interactHeld: true, aimX: p.x + 3, aimY: p.y });
    return m;
  };
  steps(w, 64, hold);
  assert.equal(w.zm.train.run.boiler, 300 + 2 * BOILER.repair.hp, '一秒多一點 +30');
  assert.equal(w.zm.train.run.parts, parts - 2 * BOILER.repair.parts);
  w.zm.train.run.parts = 0;
  const ev = steps(w, 64, hold);
  assert.equal(w.zm.train.run.boiler, 330, '沒零件：修不了');
  assert.ok(ev.some((e) => e.type === 'notice' && /零件不夠/.test(e.text)));
});

test('駕駛室的鐵門：拆一片要三倍時間', () => {
  const tear = (steel) => {
    const w = trainWorld();
    away(w);
    const win = w.zm.windows.find((q) => Boolean(q.steel) === steel && q.dy !== 0);
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    z.zstate = 'tear';
    for (let i = 1; i < 5000; i++) {
      w.zm.toSpawn = 0;
      stepWorldMulti(w, idle(w));
      if (w.map.getBlock(win.x, win.y) !== B.BOARDS_6) return i;
    }
    return Infinity;
  };
  const a = tear(false);
  const b = tear(true);
  assert.ok(b > a * 2.6 && b < a * 3.4, `木板 ${a} 步、鐵門 ${b} 步`);
});

test('鍋爐的血量帶到下一站；休息站修三成五；加入的人的旅程也有（壞掉的當滿的）', () => {
  const w = trainWorld();
  w.zm.train.run.boiler = 250;
  w.zm.train.next = nextChoices(w.zm.train.run)[0].node;
  const next = nextWorldRun(w);
  assert.equal(next.boiler, 250);
  const d = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 2, run: next });
  assert.equal(d.zm.train.run.boiler, 250, '開車的路上一樣');
  assert.equal(cleanRun(publicRun({ ...newRun(3), boiler: 123 })).boiler, 123);
  assert.equal(cleanRun({ ...publicRun(newRun(3)), boiler: 'x' }).boiler, BOILER.hp);
  assert.equal(cleanRun({ ...publicRun(newRun(3)), boiler: 1e9 }).boiler, BOILER.hp);
  // 休息站：修三成五
  const run = { ...newRun(9) };
  let r = null;
  for (let seed = 1; seed < 500 && !r; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length && !r; c++) {
      const hit = m.links[c - 1][path[c - 1]].find(([j]) => m.cols[c][j].type === 'rest');
      if (hit) r = { ...newRun(seed), col: c, node: hit[0], path: [...path, hit[0]], station: c, mist: c - 3 };
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  assert.ok(r, '找到休息站');
  r.boiler = 100;
  const v = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
  assert.equal(v.zm.train.phase, 'rest');
  for (const p of v.players) trainVote(v, p.id, 0);
  stepWorldMulti(v, idle(v));
  assert.equal(v.zm.train.run.boiler, 100 + BOILER.hp * BOILER.rest);
  assert.ok(run && CARS);
});

test('連線：加入的人看得到鍋爐的血量；事件照格式檢查', () => {
  const CODE = '960960';
  const srv = new GameServer({ seed: 57, code: CODE });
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
  room.world.zm.train.run.boiler = 222;
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  assert.equal(mir.world.zm.train.run.boiler, 222);
  const evs = cleanEvents([{ type: 'tboiler', hp: 0.4 }, { type: 'tboiler', hp: 9 }, { type: 'tboom', x: 45, y: 21 }, { type: 'tfix', id: 3, hp: 0.5 }], 100, 100);
  assert.equal(evs[0].hp, 0.4);
  assert.equal(evs[1].hp, 1);
  assert.equal(evs.length, 4);
  srv.stop?.();
});
