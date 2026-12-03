import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { LOCO_UPS, LOCO_UP_IDS, FLATX, DEPOT, BOILER, TTURRET, turretSpots, layOf, lupOpen, locoSpeedMul, boilerMax, boilerUps } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, cleanRun, publicRun, nextWorldRun } from '../src/sim/trainrun.js';
import { depotLup } from '../src/sim/traincars.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretState } from '../src/sim/trainbuild.js';
import { trainSpeed } from '../src/sim/traindrive.js';
import { zombieTargetAt, zombieUse } from '../src/sim/zombies.js';

// 1.34.0 後段可玩性（第 10 批的第三步）：第三段的機廠再開一層（平車擴充、鍋爐加固多兩次、鍋爐 Lv1～3）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function depotRun(seg) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed, seg);
    const c = m.cols.length - 2;
    for (let j = 0; j < m.cols[c].length; j++) if (m.cols[c][j].type === 'supply') return { ...newRun(seed), seg, col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 3 };
  }
  return null;
}
function fightRun(extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('第三段才開放：平車擴充、鍋爐 Lv1～3（加在後面：連線的編號不變；Lv2 要先裝 Lv1）', () => {
  assert.deepEqual(LOCO_UP_IDS.slice(-4), ['flatx', 'blr1', 'blr2', 'blr3']);
  for (const seg of [1, 2]) {
    const w = worldOf({ ...depotRun(seg), parts: 300 });
    stepWorldMulti(w, idle(w));
    assert.equal(depotLup(w, w.players[0].id, LOCO_UP_IDS.indexOf('flatx')), false, `第 ${seg} 段買不到`);
    assert.equal(depotLup(w, w.players[0].id, LOCO_UP_IDS.indexOf('eco')), true, '原本的照樣買得到');
  }
  const w = worldOf({ ...depotRun(3), parts: 300 });
  stepWorldMulti(w, idle(w));
  const id = w.players[0].id;
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('blr2')), false, 'Lv2 要先裝 Lv1');
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('blr1')), true);
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('blr2')), true);
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('blr3')), true);
  assert.equal(depotLup(w, id, LOCO_UP_IDS.indexOf('flatx')), true);
  assert.equal(w.zm.train.run.parts, 300 - ['blr1', 'blr2', 'blr3', 'flatx'].reduce((s, k) => s + LOCO_UPS[k].cost, 0));
  assert.equal(lupOpen({ seg: 3, lups: [] }, 'blr3'), false);
});

test('鍋爐 Lv1～3：每一級開車快 8%', () => {
  const T0 = { run: { lups: [] }, drive: { gear: 1 } };
  const T3 = { run: { lups: ['blr1', 'blr2', 'blr3'] }, drive: { gear: 1 } };
  assert.ok(Math.abs(locoSpeedMul(T3.run) - 1.24) < 1e-9);
  assert.ok(Math.abs(trainSpeed(T3) / trainSpeed(T0) - 1.24) < 1e-9);
});

test('鍋爐加固：第三段的機廠多兩次（3 → 5）；之前的機廠照樣最多 3 次', () => {
  for (const [seg, want] of [[2, DEPOT.boiler.max], [3, DEPOT.boiler.max + DEPOT.boiler.more]]) {
    const w = worldOf({ ...depotRun(seg), parts: 1000 });
    stepWorldMulti(w, idle(w));
    const p = w.players[0];
    const B = layOf(w).boiler;
    for (let i = 0; i < 8; i++) zombieUse(w, p, zombieTargetAt(w, p, B, BOILER.y0, w.map.getBlock(B, BOILER.y0)));
    assert.equal(w.zm.train.run.boilerUp, want, `第 ${seg} 段`);
    assert.equal(boilerUps(w.zm.train.run), want);
  }
  const r = cleanRun(publicRun({ ...newRun(3), boilerUp: 5 }));
  assert.equal(r.boilerUp, 5, '帶到下一站');
  assert.equal(boilerMax(r), BOILER.hp + 5 * DEPOT.boiler.hp);
});

test('平車擴充：下一段路開始平車多兩個砲塔座（第 2、3 座），蓋、換種類、帶到下一站都跟原本的一樣；沒裝的時候沒有', () => {
  const w0 = worldOf(fightRun({ parts: 200 }));
  assert.equal(turretSpots(layOf(w0)).filter(Boolean).length, 2, '沒裝：平車中間 + 車頭前面（1.46.0；裝甲車廂、平車擴充是 null）');
  assert.equal(turretSpots(layOf(w0))[2], null);
  assert.equal(turretSpots(layOf(w0))[1], null);
  assert.equal(trainTurretUse(w0, w0.players[0], 2), false, '沒有第 2 座');
  // 這一站放不出來（沒有砲塔座）：照 run 記的帶到下一站（跟裝甲車廂的那一座一樣）
  w0.zm.train.run.tx = [{ lv: 2, hp: 500, ammo: 30, kind: 'shot' }, null];
  assert.equal(nextWorldRun(w0).tx[0].kind, 'shot');
  const w = worldOf(fightRun({ parts: 200, tammo: 3, lups: ['flatx'] }));
  const S = turretSpots(layOf(w));
  assert.deepEqual(S.slice(2, 4), FLATX.spots); // 1.46.0 第 4 座是車頭前面的
  const p = w.players[0];
  // 站在第 2 座旁邊：B 換成霰彈塔，E 蓋
  p.x = S[2].x;
  p.y = S[2].y - 1;
  assert.equal(trainTurretSwitch(w, p), true);
  assert.equal(w.zm.train.plan[2], 'shot');
  const t = zombieTargetAt(w, p, Math.floor(S[2].x), Math.floor(S[2].y), w.map.getBlock(Math.floor(S[2].x), Math.floor(S[2].y)));
  assert.equal(t.kind, 'tturret');
  assert.equal(t.slot, 2);
  assert.equal(trainTurretUse(w, p, 2), true);
  assert.equal(trainTurret(w, 2).kind, 'shot');
  assert.equal(trainTurret(w, 2).x, S[2].x);
  trainTurretUse(w, p, 0);
  trainTurret(w, 3) ?? trainTurretUse(w, p, 3);
  assert.ok(trainTurret(w, 3), '第 3 座');
  // 帶到下一個世界（加入的人收到的也一樣）
  const next = nextWorldRun(w);
  assert.equal(next.tx[0].kind, 'shot');
  assert.ok(next.tx[1]);
  const c = cleanRun(JSON.parse(JSON.stringify(publicRun({ ...w.zm.train.run, ...next }))));
  assert.equal(c.tx[0].kind, 'shot');
  const w2 = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 1, run: next });
  assert.equal(trainTurret(w2, 2)?.kind, 'shot', '下一站照樣在第 2 座');
  assert.ok(trainTurret(w2, 3));
  assert.deepEqual(turretState(w2, 2).kind, 'shot');
  assert.equal(cleanRun({ ...publicRun(w.zm.train.run), tx: [{ lv: 99, ammo: 1e9, kind: 'laser' }, 'x', 5, 6] }).tx.length, 3, '亂寫的夾住（1.46.0 第 3 個是車頭前面的）');
  assert.ok(TTURRET.cap >= cleanRun({ ...publicRun(w.zm.train.run), tx: [{ lv: 99, ammo: 1e9 }] }).tx[0].ammo);
});

test('連線：加入的人看得到平車擴充的砲塔（第幾座、子彈）', async () => {
  const { GameServer } = await import('../src/net/server.js');
  const { NetClient } = await import('../src/net/client.js');
  const { GAME_VERSION } = await import('../src/config.js');
  const { placeTrainTurret } = await import('../src/sim/trainbuild.js');
  const CODE = '134013';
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
  const W = room.world;
  W.zm.train.lay = { ...W.zm.train.lay, flatX: true };
  placeTrainTurret(W, { lv: 3, hp: 1e9, ammo: 77, kind: 'mg' }, 3);
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const k = mir.world.zm.turrets.find((q) => q.slot === 3);
  assert.ok(k, '第 3 座');
  assert.equal(k.ammo, 77);
  srv.stop?.();
});
