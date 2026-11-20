import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { ROUTE, PARTS, NIGHT, isNight, MILES, MILE_KINDS } from '../src/data/train.js';
import { FOG, cleanFog, fogLv, fogMiles } from '../src/data/trainmeta.js';
import { newRun, stationSeed, routeMap, fightOf, driveOf, stationOf, setFog, cleanRun, publicRun } from '../src/sim/trainrun.js';
import { rollTrainLoot } from '../src/sim/trainloot.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { B } from '../src/sim/tiles.js';
import { Rng } from '../src/sim/rng.js';
import { cleanTrainSave } from '../src/sim/profile.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.2.0 霧濃度（G 批的第三步）：通關一次開下一級，房長在大廳選；一級一級疊上去，里程多幾成

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
function runAt(type, fog = 0, from = 1) {
  for (let seed = from; seed < 4000; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length; c++) {
      const j = m.cols[c].findIndex((n) => n.type === type);
      if (j >= 0) return { ...newRun(seed), col: c, node: j, path: [...path, j], station: c, mist: c - 3, fog };
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}

test('資料：十級；不是 0～10 的整數當 0；里程照等級多幾成；存檔記開到第幾級', () => {
  assert.equal(FOG.text.length, FOG.max);
  assert.equal(cleanFog(11), 10);
  assert.equal(cleanFog(-1), 0);
  assert.equal(cleanFog(2.5), 0);
  assert.equal(cleanFog('3'), 0);
  assert.equal(fogLv({ fog: 4 }), 4);
  assert.equal(fogMiles({ fog: 0 }, 20), 20);
  assert.equal(fogMiles({ fog: 5 }, 20), 30);
  assert.equal(fogMiles({ fog: 10 }, 1), 2);
  assert.equal(cleanTrainSave({ fogMax: 3 }).fogMax, 3);
  assert.equal(cleanTrainSave({ fogMax: 99 }).fogMax, 10);
  assert.equal(cleanTrainSave({}).fogMax, 0);
  const c = cleanRun(publicRun({ ...newRun(5), fog: 7 }));
  assert.equal(c.fog, 7);
  assert.equal(cleanRun({ ...publicRun(newRun(5)), fog: 'x' }).fog, 0);
});

test('開始的時候（第一站）：2 級霧近一站、4 級零件少 10、6 級燃料少 2；叫兩次也一樣、換回 0 級補回來；之後的站換不了', () => {
  const w = worldOf(newRun(7));
  const T = w.zm.train;
  const base = { mist: T.run.mist, parts: T.run.parts, fuel: T.run.fuel };
  assert.equal(setFog(w, 1), true);
  assert.deepEqual({ mist: T.run.mist, parts: T.run.parts, fuel: T.run.fuel }, base);
  setFog(w, 10);
  setFog(w, 10);
  assert.equal(T.run.fog, 10);
  assert.equal(T.run.mist, base.mist + 1);
  assert.equal(T.run.parts, PARTS.start - 10);
  assert.equal(T.run.fuel, ROUTE.fuel - 2);
  setFog(w, 0);
  assert.deepEqual({ mist: T.run.mist, parts: T.run.parts, fuel: T.run.fuel }, base, '換回 0 級：補回來');
  assert.equal(setFog(worldOf(runAt('fight')), 3), false, '第二站之後不能換');
});

test('殭屍多一成（1 級）、再強一級（7 級）：車站的屍群、開車的那一段、第一站的屍群也跟著改', () => {
  const st = runAt('fight');
  const f0 = fightOf({ ...st, fog: 0 });
  const f1 = fightOf({ ...st, fog: 1 });
  const f7 = fightOf({ ...st, fog: 7 });
  assert.ok(f1.count[0] > f0.count[0] || Math.round(f0.count[0] * 1.1) === f0.count[0], `${f0.count[0]} → ${f1.count[0]}`);
  assert.deepEqual(f1.diff, f0.diff);
  assert.deepEqual(f7.diff, f0.diff.map((d) => d + 1));
  const drv = { ...newRun(7), drive: { to: 0, cost: 2, gear: 1 } };
  assert.equal(driveOf({ ...drv, fog: 7 }).diff, driveOf(drv).diff + 1);
  // 第一站（開始的時候選的）
  const w = worldOf(newRun(7));
  const before = w.zm.train.fight.diff.slice();
  setFog(w, 7);
  assert.deepEqual(w.zm.train.fight.diff, before.map((d) => d + 1));
});

test('9 級：晚上比較多（每兩欄一個晚上，終點站不算）；車站的晚上照霧濃度', () => {
  const night = (fog) => [...Array(ROUTE.cols).keys()].filter((c) => isNight(c, 'fight', fog));
  assert.ok(night(9).length > night(0).length, `${night(0)} → ${night(9)}`);
  assert.deepEqual(night(8), night(0));
  assert.equal(isNight(ROUTE.cols - 1, 'end', 9), false);
  const st = runAt('fight');
  const c = st.col;
  assert.equal(stationOf({ ...st, fog: 9 }).night, isNight(c, 'fight', 9));
  assert.ok(NIGHT.count > 1);
});

test('8 級：醫療櫃更常是空的（三成 → 五成）', () => {
  const rate = (fog) => {
    const w = worldOf({ ...runAt('loot'), fog });
    const rng = new Rng(3);
    let empty = 0;
    for (let i = 0; i < 3000; i++) if (!rollTrainLoot(w, rng, 'medbox').length) empty++;
    return empty / 3000;
  };
  const a = rate(7);
  const b = rate(8);
  assert.ok(Math.abs(a - 0.3) < 0.04, `7 級 ${a}`);
  assert.ok(Math.abs(b - FOG.medEmpty) < 0.04, `8 級 ${b}`);
});

test('5 級：殭屍拆木板快一成', () => {
  const tear = (fog) => {
    const w = worldOf({ ...newRun(7), fog });
    for (const e of w.entities) if (e.horde) e.dead = true;
    w.zm.toSpawn = 0;
    w.zm.state = 'active';
    for (const p of w.players) {
      p.x = 30.5;
      p.y = 2.5;
      p.hp = p.maxHp = 1e9;
    }
    const win = w.zm.windows.find((q) => !q.steel && q.dy !== 0);
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    z.zstate = 'tear';
    for (let i = 1; i < 8000; i++) {
      w.zm.toSpawn = 0;
      stepWorldMulti(w, idle(w));
      if (w.map.getBlock(win.x, win.y) !== B.BOARDS_6) return i;
    }
    return Infinity;
  };
  const a = tear(4);
  const b = tear(5);
  assert.ok(Math.abs(b / a - 1 / FOG.tear) < 0.05, `4 級 ${a} 步、5 級 ${b} 步`);
});

// 跳到最後一波（Boss 出來）
function lastWave(run) {
  const w = worldOf(run);
  const T = w.zm.train;
  for (const e of w.entities) if (e.horde) e.dead = true;
  T.wave = T.waves - 1;
  w.zm.state = 'break';
  w.zm.timer = 0;
  stepWorldMulti(w, idle(w));
  return w.entities.filter((e) => e.zboss && !e.dead);
}

test('3 級：精英、Boss 的血多兩成；10 級：終點站多一隻精英 Boss', () => {
  const elite = runAt('elite');
  const b0 = lastWave({ ...elite, fog: 2 });
  const b3 = lastWave({ ...elite, fog: 3 });
  assert.equal(b0.length, 1);
  assert.ok(Math.abs(b3[0].maxHp / b0[0].maxHp - FOG.bossHp) < 0.01, `${b0[0].maxHp} → ${b3[0].maxHp}`);
  const end = runAt('end');
  assert.equal(lastWave({ ...end, fog: 9 }).length, 1, '9 級：一隻大 Boss');
  const both = lastWave({ ...end, fog: 10 });
  assert.equal(both.length, 2, '10 級：大 Boss + 精英');
  assert.ok(both.some((e) => e.zboss === 'big') && both.some((e) => e.zboss === 'mini'));
});

test('里程照霧濃度多幾成（到站、通關都是）', () => {
  const st = runAt('fight', 5);
  const w = worldOf(st);
  stepWorldMulti(w, idle(w));
  const ev = w.events.find((e) => e.type === 'tmile' && e.k === MILE_KINDS.indexOf('station'));
  assert.ok(ev, '到站 +1');
  assert.equal(ev.n, fogMiles(st, MILES.station));
  assert.equal(fogMiles(st, MILES.clear), 30);
});

function room(code, seed, fogA, fogB = 0) {
  const srv = new GameServer({ seed, code });
  const ks = [fogA, fogB].map((fogMax, i) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name: 'AB'[i], room: TRAIN_MAP, ...(fogMax !== null ? { fogMax } : {}) });
    return k;
  });
  srv.tick();
  return { srv, host: srv.rooms.get(TRAIN_MAP), ks };
}

test('連線：房長在大廳選霧濃度（他開到的等級以內；別人選的不算），開始的時候套上去，加入的人的旅程一樣', () => {
  const R = room('120001', 61, 4, 9);
  const [a, b] = R.ks;
  b.say({ t: 'fog', n: 3 }); // 不是房長
  a.say({ t: 'fog', n: 6 }); // 房長只開到 4 級
  for (const n of ['3', 2.5, -1, null]) a.say({ t: 'fog', n });
  R.srv.tick();
  assert.equal(R.host.trainFog(), 0);
  a.say({ t: 'fog', n: 4 });
  for (let i = 0; i < 70; i++) R.srv.tick();
  assert.equal(R.host.trainFog(), 4);
  assert.equal(b.inbox.filter((m) => m.t === 'lobby').at(-1).fog, 4, '大家看得到');
  b.say({ t: 'ready', on: true });
  R.srv.tick();
  a.say({ t: 'start' });
  R.srv.tick();
  const T = R.host.world.zm.train;
  assert.equal(T.run.fog, 4);
  assert.equal(T.run.parts, PARTS.start - FOG.parts);
  const welcome = b.inbox.find((m) => m.t === 'w');
  assert.equal(welcome.run.fog, 4);
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'B' });
  mir.handle(welcome);
  assert.equal(mir.world.zm.train.run.fog, 4);
  assert.deepEqual(mir.world.zm.train.fight.diff, T.fight.diff, '第一站的屍群一樣');
  R.srv.stop?.();
});

test('連線：房長在大廳的時候才通關升級（帶著新的等級也算）；房長換人了，夾到新房長開到的等級', () => {
  const R = room('120002', 63, 0, 2);
  const [a, b] = R.ks;
  a.say({ t: 'fog', n: 2 });
  R.srv.tick();
  assert.equal(R.host.trainFog(), 0);
  a.say({ t: 'fog', n: 2, fogMax: 3 });
  R.srv.tick();
  assert.equal(R.host.trainFog(), 2);
  a.say({ t: 'fog', n: 3, fogMax: 3 });
  R.srv.tick();
  assert.equal(R.host.trainFog(), 3);
  // 房長離開：B 當房長（開到 2 級）
  R.srv.disconnect(a.link);
  for (let i = 0; i < 5; i++) R.srv.tick();
  assert.equal(R.host.lobbySessions().length, 1);
  assert.equal(R.host.trainFog(), 2, '新房長開到 2 級');
  R.srv.stop?.();
});
