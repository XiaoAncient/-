import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, AISLE, CARS, BOILER, XCAR, CAR_TYPES, CAR_IDS, DEPOT, TRAIN_WINDOWS, TRAIN_MAP_W, NIGHT, TTURRET, ELITE, layOf, turretSpots, nightView, xcarProps } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, nextWorldRun, cleanRun, publicRun, stationOf } from '../src/sim/trainrun.js';
import { depotCar, bedUse } from '../src/sim/traincars.js';
import { scoutAt, SCOUT_COLS } from '../src/sim/trainscout.js';
import { trainTurret, trainTurretUse, turretState } from '../src/sim/trainbuild.js';
import { recipeNeed } from '../src/sim/traincraft.js';
import { RECIPES } from '../src/data/trainmelee.js';
import { spawnHordeAt, atBoiler, zombieTargetAt } from '../src/sim/zombies.js';
import { cleanEvents } from '../src/net/events.js';
import { B } from '../src/sim/tiles.js';
import { GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.99 醫療、瞭望、裝甲車廂（F 批第二步）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function steps(w, n) {
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, idle(w));
  }
}
function runAt(type, from = 1) {
  for (let seed = from; seed < 3000; seed++) {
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
const three = { ...newRun(7), cars: ['med', 'look', 'armor'] };

test('資料：四種車廂；三節的火車最長（地圖 64 + 39 格）', () => {
  assert.deepEqual(CAR_IDS.slice(0, 4), ['store', 'med', 'look', 'armor']); // 1.32.0 後面加了彈藥車廂（連線送第幾種：新的加在後面）
  for (const id of CAR_IDS) assert.ok(CAR_TYPES[id].cost > 0 && CAR_TYPES[id].desc, id);
  const w = worldOf(three);
  const L = layOf(w);
  assert.equal(L.fx, 3 * XCAR.w);
  assert.equal(w.map.w, TRAIN_MAP_W + 3 * XCAR.w);
  assert.equal(w.zm.windows.length, (TRAIN_WINDOWS.length + 6) * 2);
  for (const y of AISLE) for (let x = CARS.living.x0 + 1; x < L.boiler; x++) assert.ok(!w.map.isSolid(x, y), `走道 x=${x}`);
  // 窗戶裡面那兩格空著（殭屍爬得進來、人補得到）
  for (const q of w.zm.windows) assert.ok(!w.map.isSolid(q.ix | 0, q.iy | 0), `窗戶裡面 ${q.x},${q.y}`);
});

test('三節的火車：重屍從生活車廂穿過三節車廂走到鍋爐；小車站也加寬', () => {
  const w = worldOf(three);
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.state = 'active';
  for (const p of w.players) Object.assign(p, { x: 30.5, y: 2.5, hp: 1e9, maxHp: 1e9 });
  const z = spawnHordeAt(w, 'tank', w.zm.windows[0], 14.5, TOP + 2.5);
  Object.assign(z, { zstate: 'in', hp: 1e7, maxHp: 1e7 });
  let at = false;
  for (let i = 0; i < 60 * 90 && !at; i++) {
    steps(w, 1);
    at = atBoiler(z, w);
  }
  assert.ok(at, `走到鍋爐（x=${z.x.toFixed(1)}）`);
  for (let from = 1; from < 400; from += 37) {
    const run = { ...runAt('fight', from), cars: ['med', 'look', 'armor'] };
    const v = worldOf(run);
    assert.ok(v.map.w >= layOf(v).w, `車站 ${v.map.w}`);
    assert.equal(v.map.getBlock(layOf(v).boiler, BOILER.y0), B.WALL, `車站 ${v.map.w}：鍋爐`);
  }
});

test('裝甲車廂：買了之後兩扇窗直接是鋼板；車廂中間多一座砲塔（蓋、帶到下一站）', () => {
  const run = runAt('depot');
  run.parts = 200;
  run.cars = ['store'];
  const w = worldOf(run);
  steps(w, 2);
  const p = w.players[0];
  assert.equal(depotCar(w, p.id, CAR_IDS.indexOf('armor')), true);
  const base = TRAIN_WINDOWS.length + 1 * XCAR.win.length; // 第二節
  assert.deepEqual([w.zm.train.run.winLv[base], w.zm.train.run.winLv[base + 1]], [2, 2]);
  assert.ok(w.zm.train.run.winLv.slice(0, base).every((v) => v === 0), '前面的照舊（沒有空洞）');
  // 下一段路：裝甲車廂掛上了，窗戶是鋼板
  w.zm.train.next = 0;
  const d = createWorld(stationSeed(nextWorldRun(w)), null, { map: TRAIN_MAP, players: 1, run: nextWorldRun(w) });
  const armorWins = d.zm.windows.filter((q) => q.wi === base || q.wi === base + 1);
  assert.equal(armorWins.length, 4);
  const c = layOf(d).cars.find((q) => q.type === 'armor');
  assert.ok(armorWins.every((q) => q.x > c.x0 && q.x < c.x1));
  assert.equal(d.zm.train.run.winLv[base], DEPOT.win.tear.length - 1);
  // 砲塔座
  const spots = turretSpots(layOf(d));
  assert.equal(spots.length, 5); // 1.46.0 編號固定：0 平車、1 裝甲車廂、2、3 平車擴充（沒裝：null）、4 車頭前面
  assert.equal(spots[2], null);
  assert.ok(spots[1].x > c.x0 && spots[1].x < c.x1);
  const q = d.players[0];
  Object.assign(q, { x: spots[1].x, y: spots[1].y + 0.6 });
  const t = zombieTargetAt(d, q, Math.floor(spots[1].x), Math.floor(spots[1].y), d.map.getBlock(Math.floor(spots[1].x), Math.floor(spots[1].y)));
  assert.equal(t?.kind, 'tturret');
  assert.equal(t.slot, 1);
  assert.equal(t.act, 'build');
  d.zm.train.run.parts = 100;
  assert.equal(trainTurretUse(d, q, 1), true);
  const k = trainTurret(d, 1);
  assert.ok(k && k.slot === 1 && Math.abs(k.x - spots[1].x) < 1e-9);
  assert.equal(trainTurret(d), null, '平車上的那一座還沒蓋');
  assert.deepEqual(turretState(d, 1), { lv: 1, hp: Math.round(k.hp), ammo: 0 });
  d.zm.train.next = d.zm.train.run.drive.to;
  const r3 = nextWorldRun(d);
  assert.deepEqual(r3.turret2, { lv: 1, hp: Math.round(k.hp), ammo: 0 });
  assert.equal(r3.turret, null);
  const s = worldOf(r3);
  assert.ok(trainTurret(s, 1), '下一站：裝甲車廂的砲塔還在');
  assert.equal(trainTurret(s, 0), null);
  // 沒有裝甲車廂：第 1 座蓋不了
  const plain = worldOf({ ...newRun(7), parts: 100 });
  assert.equal(trainTurretUse(plain, plain.players[0], 1), false);
  assert.equal(trainTurret(plain, 1), null);
});

test('醫療車廂：按 E 躺一下回兩成生命，每一站每個人一次（開車的路上算前一站）；簡易繃帶少用一塊布', () => {
  const run = { ...runAt('rest'), cars: ['med'] };
  const w = worldOf(run);
  const [a, b] = w.players;
  a.name = 'A';
  b.name = 'B';
  const c = layOf(w).cars[0];
  const bed = xcarProps(c).find((q) => q.kind === 'medbed');
  Object.assign(a, { x: bed.x + 1, y: bed.y + 1.5, hp: 30 });
  const t = zombieTargetAt(w, a, bed.x, bed.y, w.map.getBlock(bed.x, bed.y));
  assert.equal(t?.kind, 'tbed');
  w.events.length = 0;
  assert.equal(bedUse(w, a), true);
  assert.equal(a.hp, 30 + Math.round(a.maxHp * CAR_TYPES.med.heal));
  assert.deepEqual(w.events.filter((e) => e.type === 'tbed').map((e) => [e.id, e.n]), [[a.id, Math.round(a.maxHp * CAR_TYPES.med.heal)]]);
  assert.equal(bedUse(w, a), false, '這一站躺過了');
  b.hp = b.maxHp;
  assert.equal(bedUse(w, b), false, '生命是滿的');
  b.hp = 50;
  assert.equal(bedUse(w, b), true, '別人還可以躺');
  // 開車的路上：算前一站（躺過的不能再躺）
  w.zm.train.phase = 'route';
  w.zm.train.next = 0;
  const r2 = nextWorldRun(w);
  assert.deepEqual(r2.beds.sort(), [a.name, b.name].sort());
  const d = createWorld(stationSeed(r2), null, { map: TRAIN_MAP, players: 2, run: r2 });
  d.players[0].name = a.name;
  d.players[0].hp = 10;
  assert.equal(bedUse(d, d.players[0]), false, '開車的路上算前一站');
  // 到了下一站：又可以躺
  d.zm.train.next = r2.drive.to;
  const s = worldOf(nextWorldRun(d));
  assert.deepEqual(s.zm.train.run.beds, []);
  s.players[0].name = a.name;
  s.players[0].hp = 10;
  assert.equal(bedUse(s, s.players[0]), true);
  // 沒有醫療車廂：沒有床
  const plain = worldOf(newRun(7));
  plain.players[0].hp = 10;
  assert.equal(bedUse(plain, plain.players[0]), false);
  // 繃帶
  const rec = RECIPES.find((r) => r.id === 'med_bandage_rough');
  assert.equal(recipeNeed(plain, rec).cloth, rec.need.cloth);
  assert.equal(recipeNeed(w, rec).cloth, rec.need.cloth - CAR_TYPES.med.cloth);
  const other = RECIPES.find((r) => r.id !== 'med_bandage_rough' && r.need.cloth);
  assert.equal(recipeNeed(w, other), other.need, '別的配方不變');
});

test('瞭望車廂：晚上看得遠一點；偵察到的跟真的到站一樣（有人躲著、精英的 Boss）', () => {
  const plain = worldOf(newRun(7));
  const look = worldOf({ ...newRun(7), cars: ['look'] });
  assert.equal(nightView(plain), NIGHT.view);
  assert.ok(Math.abs(nightView(look) - (NIGHT.view + CAR_TYPES.look.night)) < 1e-9);
  assert.ok(nightView(look, true) <= 1 && nightView(look, true) > nightView(plain, true));
  // 有人躲著：照偵察的到站看看（車上沒有乘客）
  let yes = 0;
  let no = 0;
  for (let seed = 1; seed < 60 && (yes < 2 || no < 2); seed++) {
    const run = newRun(seed);
    const m = routeMap(seed);
    m.cols[1].forEach((n, i) => {
      if (n.type !== 'fight' && n.type !== 'loot') return;
      const s = scoutAt(run, 1, i);
      const at = { ...run, col: 1, node: i, path: [0, i], station: 1, mist: -2 };
      const w = createWorld(stationSeed(at), null, { map: TRAIN_MAP, players: 2, run: at });
      const hid = w.entities.some((e) => e.tpass && e.tpass.s === 'hide');
      if (s.pass) yes++;
      else no++;
      if (!s.pass) assert.equal(hid, false, `seed ${seed} 第 ${i} 站：偵察說沒有`);
      else assert.equal(hid, true, `seed ${seed} 第 ${i} 站：偵察說有人躲著`);
    });
  }
  assert.ok(yes >= 2 && no >= 2, `${yes} ${no}`);
  // 精英的 Boss
  const er = runAt('elite');
  const prev = { ...er, col: er.col - 1, node: er.path[er.col - 1], path: er.path.slice(0, er.col), station: er.station - 1 };
  const s = scoutAt(prev, er.col, er.node);
  assert.ok(ELITE.types.includes(s.boss));
  assert.equal(worldOf(er).zm.train.fight.boss, s.boss);
  assert.equal(scoutAt(prev, prev.col + SCOUT_COLS + 1, 0), null, '太遠的看不到');
  assert.equal(scoutAt(prev, prev.col, prev.node), null, '這一站不用偵察');
});

test('旅程、連線：醫療床躺過的人、裝甲車廂的砲塔送給加入的人（檢查過）；砲塔第幾座、子彈', () => {
  const r = cleanRun({ ...newRun(3), beds: ['A', 7, 'x'.repeat(40)], turret2: { lv: 9, hp: 50, ammo: 999 } });
  assert.deepEqual(r.beds, ['A', 'x'.repeat(24)]);
  assert.deepEqual(r.turret2, { lv: 5, hp: 50, ammo: TTURRET.cap });
  assert.equal(cleanRun(newRun(3)).turret2, null);
  assert.deepEqual(publicRun({ ...newRun(3), beds: ['B'] }).beds, ['B']);
  const CODE = '990990';
  const srv = new GameServer({ seed: 63, code: CODE });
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
  const w = room.world;
  // 把房間換成掛了裝甲車廂的火車（房主換站的時候也是這樣）
  w.zm.train.run.cars = ['armor'];
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  // 直接在房主的世界放兩座（第 0 座在平車；第 1 座照裝甲車廂的位置，房主這一站沒掛也放得了：測連線而已）
  const k0 = { id: w.zm.turretSeq++, owner: -1, train: true, slot: 0, kind: 'mg', x: TTURRET.spot.x, y: TTURRET.spot.y, angle: 0, hp: 100, broken: false, cd: 1, hitT: -1, level: 1, ammo: 12 };
  const k1 = { ...k0, id: w.zm.turretSeq++, slot: 1, x: 40.5, ammo: 33 };
  w.zm.turrets.push(k0, k1);
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const ts = mir.world.zm.turrets.filter((k) => k.train).sort((p, q) => p.slot - q.slot);
  assert.deepEqual(ts.map((k) => [k.slot, k.ammo]), [[0, 12], [1, 33]]);
  const evs = cleanEvents([{ type: 'tbed', id: 2, n: 20 }], 100, 100);
  assert.equal(evs[0].n, 20);
  assert.ok(stationOf(w.zm.train.run));
  srv.stop?.();
});
