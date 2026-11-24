import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ, SIM_DT } from '../src/config.js';
import { CULT, THUMAN, LOOT_DOOR, TOP } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, stationSeed, trainVote, publicRun } from '../src/sim/trainrun.js';
import { startRaid } from '../src/sim/trainraid.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { dealDamage } from '../src/sim/combat.js';
import { allyInLine } from '../src/sim/ai.js';
import { findPath } from '../src/sim/pathfind.js';
import { doorStation } from '../src/sim/trainloot.js';
import { makeItem } from '../src/sim/inventory.js';
import { B } from '../src/sim/tiles.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { TM_MELEE, TM_FEEL } from '../src/data/trainmelee.js';

// 1.20.1 1.14.0、1.17.0、1.19.0、1.20.0 的審查找到的

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
function eventRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, parts: 60 };
  }
  return null;
}
function eventWorld(id, extra = {}) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = eventRun();
  for (let k = 0; k < 500; k++) {
    const r = { ...run, ...extra, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
    if (w.zm.train.event?.e === want) {
      for (const p of w.players) p.hp = p.maxHp = 1e6;
      return w;
    }
  }
  throw new Error('找不到');
}
const raiders = (w) => w.entities.filter((e) => e.traid && !e.dead && !e.despawn);
const comeOn = (w) => {
  for (let i = 0; i < SIM_HZ * 15 && !w.zm.train.raid?.on; i++) steps(w, 1);
};
function raidEvent(id, c) {
  const w = eventWorld(id);
  for (const p of w.players) trainVote(w, p.id, c);
  steps(w, 1);
  comeOn(w);
  return w;
}

test('事件站打完人類敵人：生活車廂的車門打開，走得到屍體；開車要等大家回到車上；加入的人也知道', () => {
  const w = raidEvent('roadblock', 1);
  const T = w.zm.train;
  assert.notEqual(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR, '打之前沒有門');
  for (let i = 0; i < SIM_HZ * 8; i++) steps(w, 1); // 讓他們走到窗外
  for (const e of raiders(w)) dealDamage(w, e, 1e6, w.players[0], TEST, { bleed: 0 });
  steps(w, 2);
  assert.equal(T.phase, 'route');
  assert.equal(T.exit, true);
  assert.equal(doorStation(T), true, '開車要等大家回到車上');
  assert.equal(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR);
  const p = w.players[0];
  const bodies = w.containers.filter((c) => c.kind === 'corpse');
  assert.equal(bodies.length, 4);
  for (const c of bodies) assert.ok(findPath(w.map, Math.floor(p.x), Math.floor(p.y), Math.floor(c.x), Math.floor(c.y)), '走得到屍體（格子座標）');
  // 加入的人：tn[25] 第 6 個
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(T.run), mapId: TRAIN_MAP, coop: true, run: publicRun(T.run), tick: 0, time: 0 });
  const tn = Array(26).fill(null);
  Object.assign(tn, { 0: 1, 1: 1, 2: 10, 3: 1, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 25: [0, 0, 4, 1, 0, 1] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.equal(c.world.zm.train.exit, true);
  // 全部撤退（沒有屍體）：不開門
  const v = raidEvent('roadblock', 1);
  v.zm.train.raid.t = THUMAN.give - 0.01;
  steps(v, 6);
  assert.equal(v.zm.train.phase, 'route');
  assert.ok(!v.zm.train.exit);
});

test('打太久、剩下的撤退：事件說的東西被他們帶走了（屍體照樣搜得到）', () => {
  const w = raidEvent('roadblock', 1);
  const T = w.zm.train;
  const fuel0 = T.run.fuel;
  dealDamage(w, raiders(w)[0], 1e6, w.players[0], TEST, { bleed: 0 });
  T.raid.t = THUMAN.give - 0.01;
  steps(w, 6);
  assert.equal(T.phase, 'route');
  assert.equal(T.raid.fled, true);
  assert.equal(T.run.fuel, fuel0, '路障後面的燃料沒拿到');
  assert.equal(T.exit, true, '打倒的那一個照樣搜得到');
});

test('人類敵人的子彈不會打到其他人類敵人（兩邊隔著車廂對著同一個人開槍）', () => {
  for (const kind of ['bandit', 'cult']) {
    const w = createWorld(5, null, { map: TRAIN_MAP, players: 2 });
    for (const p of w.players) p.hp = p.maxHp = 1e9;
    w.zm.state = 'active';
    w.zm.toSpawn = 0;
    startRaid(w, kind);
    const ids = new Set(raiders(w).map((e) => e.id));
    let friendly = 0;
    for (let i = 0; i < SIM_HZ * 60; i++) {
      const e0 = w.events.length;
      steps(w, 1);
      for (const ev of w.events.slice(e0)) if (ev.type === 'death' && ids.has(ev.id)) friendly++;
      w.events.length = 0;
    }
    assert.equal(friendly, 0, kind);
    assert.ok(w.players.some((p) => p.hp < 1e9), '照樣打得到人');
  }
});

test('擋在前面的同伴：人類敵人只算人類敵人（殭屍不擋）', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const e = spawnEnemy(w, 'tbandit', 30, TOP - 6, 0);
  e.traid = 'bandit';
  e.angle = 0;
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], 33, TOP - 6);
  assert.equal(allyInLine(w, e, 8), false, '殭屍不擋');
  const f = spawnEnemy(w, 'tbandit', 34, TOP - 6, 0);
  f.traid = 'bandit';
  assert.equal(allyInLine(w, e, 8), true, '同伴擋著不開槍');
  assert.ok(z);
});

test('商隊護衛的手榴彈一定是破片手榴彈', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 2 });
  for (let i = 0; i < 40; i++) {
    const e = spawnEnemy(w, 'tmerc', 30 + (i % 5), TOP - 6, 0);
    assert.deepEqual(e.inv.map((it) => [it.id, it.n]), [['throw_frag', 1]]);
  }
});

test('投完票之後零件變少了：買不起的票不算（照買得起的選）', () => {
  for (let k = 0; k < 6; k++) {
    const w = eventWorld('caravan', { parts: 20 });
    const [a, b] = w.players;
    assert.equal(trainVote(w, a.id, 1), true, '做生意（20 個零件）');
    w.zm.train.run.parts = 5; // 投完之後把零件花掉了
    assert.equal(trainVote(w, b.id, 2), true);
    steps(w, 1);
    assert.equal(w.zm.train.phase, 'fight', '照買得起的：硬闖');
    assert.equal(w.zm.train.run.parts, 5);
  }
  // 都買不起：選不用零件的
  const w = eventWorld('caravan', { parts: 20 });
  for (const p of w.players) trainVote(w, p.id, 1);
  w.zm.train.run.parts = 0;
  steps(w, 1);
  assert.equal(w.zm.train.phase, 'fight');
});

test('霧的祝福：事件的屍群也算（用掉）；第一波的提示房主送（加入的人也看得到）', () => {
  const w = eventWorld('checkpoint', { bless: true });
  const T = w.zm.train;
  for (const p of w.players) trainVote(w, p.id, 1);
  steps(w, 1);
  assert.equal(T.fight.blessed, true);
  assert.equal(T.run.bless, false);
  w.zm.timer = 0.01;
  w.events.length = 0;
  steps(w, 2);
  assert.ok(w.events.some((e) => e.type === 'zround' && e.bless === true));
  assert.equal(cleanEvents([{ type: 'zround', round: 1, train: true, bless: true }], 64, 44)[0].bless, true);
  assert.ok(CULT.bless < 1);
});

test('刀砍到人類敵人：退一點、停一下（不會一直停住）；砍死滑出去，搜的位置跟著屍體', () => {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  w.zm.toSpawn = 0;
  const p = w.players[0];
  Object.assign(p, { x: 30, y: TOP + 2.5, angle: 0, slot: 2, hp: 1e6, maxHp: 1e6 });
  p.melee = makeItem(w, 'melee_wrench');
  const b = spawnEnemy(w, 'tbandit', p.x + 1, p.y, Math.PI);
  b.traid = 'bandit';
  b.hp = b.maxHp = 5000;
  b.zstunUntil = w.time + 5; // 先愣著（不然一開始就退開了）
  const x0 = b.x;
  const n = Math.round((TM_MELEE.tap + TM_FEEL.melee_wrench.charge + 0.05) / SIM_DT);
  const heavy = (i) => new Map(w.players.map((q) => [q.id, q === p ? { ...emptyInput(), aimX: p.x + 5, aimY: p.y, firePressed: i === 0, fireHeld: i < n } : emptyInput()]));
  let pushed = 0;
  for (let i = 0; i < n + 45; i++) {
    stepWorldMulti(w, heavy(i));
    pushed = Math.max(pushed, b.x - x0);
  }
  assert.ok(b.hp < 5000, '打到了');
  assert.ok(pushed > 0.1, `退了一點 ${pushed}`);
  steps(w, SIM_HZ * 2);
  assert.equal(b.tmHs ?? 0, 0, '停頓會消掉');
  // 砍死：屍體滑出去，搜的位置跟著
  Object.assign(b, { x: p.x + 1, y: p.y, hp: 1, zstunUntil: w.time + 5 });
  for (let i = 0; i < n + 60; i++) stepWorldMulti(w, heavy(i));
  assert.ok(b.dead);
  const c = w.containers.find((k) => k.id === b.corpse);
  assert.ok(c);
  assert.ok(Math.hypot(c.x - b.x, c.y - b.y) < 0.01);
});
