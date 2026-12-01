import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { LINE_Z, WINX, ROOF } from '../src/data/train.js';
import { ENEMIES } from '../src/data/enemies.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { spawnHordeAt, HP_MUL, aliveCount, fromSea, shoreOf, speedFor } from '../src/sim/zombies.js';
import { winxTick } from '../src/sim/trainbuild.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { Rng } from '../src/sim/rng.js';
import { cleanEvents } from '../src/net/events.js';

// 1.36.0 後段可玩性（第 10 批的第五步）：海港線自己的殭屍（水鬼、浸水屍）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function fightRun(seg = 1, extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed, seg);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), seg, col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
// 南邊（靠海那一邊）一扇還有木板的窗戶
const southWin = (w) => w.zm.windows.find((q) => !q.steel && q.dy === 1 && boardsAt(w.map.getBlock(q.x, q.y)) > 0);

test('海港線（第三段）一般的霧屍有一成多換成水鬼、浸水屍；第一、二段沒有', () => {
  for (const [seg, want] of [[1, false], [2, false], [3, true]]) {
    const w = worldOf(fightRun(seg));
    const types = [];
    for (let i = 0; i < 400; i++) types.push(spawnHordeAt(w, 'zombie', w.zm.windows[0], 5, 5).type);
    const n = types.filter((t) => t === 'zwater' || t === 'zsoak').length;
    if (want) {
      assert.ok(n > 400 * LINE_Z[3].chance * 0.5 && n < 400 * LINE_Z[3].chance * 1.6, `第三段 ${n} 隻`);
      assert.ok(types.includes('zwater') && types.includes('zsoak'));
      assert.ok(!types.includes('zacid') && !types.includes('zriot'), '市區線的不會出現在海港線');
    } else assert.equal(n, 0, `第 ${seg} 段沒有`);
  }
  assert.ok(HP_MUL.zsoak > 1 && HP_MUL.zwater < 1);
  assert.ok(ENEMIES.zwater.roof && ENEMIES.zsoak.fireproof && ENEMIES.zsoak.wet > 1);
});

test('水鬼：海港的站從海裡爬上岸（岸邊、南邊一格是深水），往最近的窗戶走；沒有海的站照原本的地方', () => {
  const w = worldOf(fightRun(3));
  const shore = shoreOf(w.map);
  assert.ok(shore.length > 10, `岸邊 ${shore.length} 格`);
  const e = spawnHordeAt(w, 'zwater', w.zm.windows[0], 5, 5);
  fromSea(w, e);
  assert.equal(w.map.getBlock(Math.floor(e.x), Math.floor(e.y) + 1), B.DEEP, '站在岸邊');
  assert.ok(w.events.some((q) => q.type === 'tsplash'), '水花');
  const win = w.zm.windows[e.win];
  for (const q of w.zm.windows) if (!q.steel) assert.ok(Math.hypot(win.ax - e.x, win.ay - e.y) <= Math.hypot(q.ax - e.x, q.ay - e.y) + 1e-9, '最近的窗戶');
  // 浸水屍、一般的殭屍不會
  const z = spawnHordeAt(w, 'zsoak', w.zm.windows[0], 5, 5);
  fromSea(w, z);
  assert.ok(z.x === 5 && z.y === 5);
  // 市區線（沒有海）
  const w2 = worldOf(fightRun(2));
  assert.equal(shoreOf(w2.map).length, 0);
  const e2 = spawnHordeAt(w2, 'zwater', w2.zm.windows[0], 5, 5);
  fromSea(w2, e2);
  assert.ok(e2.x === 5 && e2.y === 5);
  assert.equal(cleanEvents([{ type: 'tsplash', x: 1, y: 2 }], 100, 100).length, 1);
});

test('水鬼：走到車邊不拆窗戶，爬上車頂（車頂上的也算這一波還沒打完），走幾秒從梯口跳進來，血不會回來', () => {
  const w = worldOf(fightRun(3));
  w.players[0].hp = w.players[0].maxHp = 1e6;
  w.zm.toSpawn = 0;
  for (const t of w.zm.turrets) t.ammo = 0; // 砲塔不打
  const win = southWin(w);
  assert.ok(win);
  const n0 = boardsAt(w.map.getBlock(win.x, win.y));
  const e = spawnHordeAt(w, 'zwater', win, win.ax, win.ay + 0.6);
  e.zstate = 'out';
  const hp = Math.round(e.maxHp * 0.4);
  e.hp = e.lastHp = hp;
  for (let i = 0; i < SIM_HZ * (ENEMIES.zwater.roof.climb + 0.6) && !e.despawn; i++) stepWorldMulti(w, idle(w));
  assert.ok(e.despawn, '爬上去了');
  assert.equal(boardsAt(w.map.getBlock(win.x, win.y)), n0, '沒有拆窗戶');
  assert.equal(w.zm.train.roof.length, 1);
  assert.ok(aliveCount(w) >= 1, '車頂上的也算');
  let down = null;
  for (let i = 0; i < SIM_HZ * (ROOF.walk[1] + 1) && !down; i++) {
    stepWorldMulti(w, idle(w));
    down = w.entities.find((q) => q.type === 'zwater' && !q.dead && !q.despawn);
  }
  assert.ok(down, '跳下來了');
  assert.equal(down.zstate, 'in');
  assert.equal(down.hp, hp, '血照爬上去的時候（不會回滿）');
  assert.equal(w.zm.train.roof.length, 0);
});

test('水鬼：窗戶的木板沒了就直接爬窗；車頂滿了照常拆窗戶', () => {
  const w = worldOf(fightRun(3));
  w.players[0].hp = w.players[0].maxHp = 1e6;
  w.zm.toSpawn = 0;
  for (const t of w.zm.turrets) t.ammo = 0;
  const win = southWin(w);
  w.map.setBlock(win.x, win.y, w.map.getBlock(win.x, win.y) - boardsAt(w.map.getBlock(win.x, win.y)));
  const e = spawnHordeAt(w, 'zwater', win, win.ax, win.ay + 0.6);
  e.zstate = 'out';
  e.hp = e.maxHp = 1e6;
  for (let i = 0; i < SIM_HZ * 3 && e.zstate !== 'in'; i++) stepWorldMulti(w, idle(w));
  assert.ok(!e.despawn && (e.zstate === 'climb' || e.zstate === 'in'), `爬窗 ${e.zstate}`);
  assert.equal(w.zm.train.roof?.length ?? 0, 0);
  // 車頂滿了
  const w2 = worldOf(fightRun(3));
  w2.zm.toSpawn = 0;
  for (const t of w2.zm.turrets) t.ammo = 0;
  w2.zm.train.roof = Array.from({ length: ROOF.max }, () => ({ type: 'zombie', t: 999, to: { x: 27.5, y: 3 } }));
  const win2 = southWin(w2);
  const z = spawnHordeAt(w2, 'zwater', win2, win2.ax, win2.ay + 0.6);
  z.zstate = 'out';
  z.hp = z.maxHp = 1e6;
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorldMulti(w2, idle(w2));
  assert.ok(!z.despawn && z.noRoof, '上不去');
  assert.ok(z.zstate === 'tear' || boardsAt(w2.map.getBlock(win2.x, win2.y)) < 6, `照常拆 ${z.zstate}`);
});

test('浸水屍：不怕火；電網電牠兩倍', () => {
  const w = worldOf(fightRun(3));
  const win = southWin(w);
  const run = w.zm.train.run;
  run.winBr = 'elec';
  run.winX = w.zm.windows.map(() => 1);
  const hurt = (type) => {
    const e = spawnHordeAt(w, type, win, win.ax, win.ay);
    e.hp = e.maxHp = e.lastHp = 1e6;
    winxTick(w, e, win, WINX.elec.every + 0.01);
    return 1e6 - e.hp;
  };
  const soak = hurt('zsoak');
  const zom = hurt('zcop');
  assert.ok(zom > 0, `${zom}`);
  assert.ok(Math.abs(soak - zom * ENEMIES.zsoak.wet) < 1, `浸水屍 ${soak}、一般 ${zom}`);
  assert.equal(spawnHordeAt(w, 'zsoak', win, 5, 5).fireImmune, true);
  assert.ok(!spawnHordeAt(w, 'zwater', win, 5, 5).fireImmune);
});

test('防暴屍、浸水屍走得比霧屍慢（1.35.0 的防暴屍原本沒設，比霧屍還快）；水鬼至少小跑', () => {
  for (const r of [1, 4, 8, 15, 25]) {
    for (let s = 1; s < 30; s++) {
      const zom = speedFor('zombie', new Rng(s), r);
      assert.ok(speedFor('zriot', new Rng(s), r) < zom, `防暴屍 r${r}`);
      assert.ok(speedFor('zsoak', new Rng(s), r) < zom, `浸水屍 r${r}`);
      assert.ok(speedFor('zwater', new Rng(s), r) >= 2.5, `水鬼 r${r}`);
    }
  }
});
