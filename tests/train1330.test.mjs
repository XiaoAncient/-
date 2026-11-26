import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TSPEC, WINX, CAR_TYPES, CAR_IDS, TOP, TFLAME, fuelCap, layOf, xcarProps, nightView, carOpen } from '../src/data/train.js';
import { RECIPES } from '../src/data/trainmelee.js';
import { newRun, routeMap, stationSeed, cleanRun, publicRun } from '../src/sim/trainrun.js';
import { depotTspec } from '../src/sim/traincars.js';
import { placeTrainTurret, trainTurret, trainTurretUse, tspecOf, winxTick } from '../src/sim/trainbuild.js';
import { recipeLock, nearBench } from '../src/sim/traincraft.js';
import { zombieTargetAt, spawnHordeAt, FLAME } from '../src/sim/zombies.js';
import { ammoCarBlast } from '../src/sim/trainammo.js';
import { cleanEvents } from '../src/net/events.js';
import { lineClear } from '../src/sim/visibility.js';
import { BULLETPROOF } from '../src/sim/tiles.js';

// 1.33.0 後段可玩性（第 10 批的第二步）：砲塔 Lv5 的專精、工作車廂、油罐車廂、發電車廂

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function steps(w, n) {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
}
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

// 砲塔旁邊放一隻（不會動）殭屍，跑 sec 秒：回傳 [砲塔開了幾槍, 那一槍的子彈, 殭屍]
function shoot(spec, kind = 'mg', sec = 3, boss = false) {
  const w = worldOf(fightRun({ tspec: spec }));
  w.players[0].hp = w.players[0].maxHp = 1e6;
  w.zm.toSpawn = 0;
  const k = placeTrainTurret(w, { lv: 5, hp: 1e9, ammo: 120, kind });
  const win = w.zm.windows[0];
  const e = spawnHordeAt(w, 'zombie', win, k.x + 4, k.y - 4);
  e.hp = e.maxHp = 1e6;
  e.moveSpeed = 0;
  e.speed = 0;
  if (boss) e.zboss = 'test';
  let shots = 0;
  let bullet = null;
  for (let i = 0; i < SIM_HZ * sec; i++) {
    e.x = k.x + 4;
    e.y = k.y - 4;
    k.ammo = 120;
    stepWorldMulti(w, idle(w));
    bullet ??= w.bullets.find((b) => b.turret);
  }
  shots = w.events.filter((q) => q.type === 'muzzle' && q.id === -1).length; // 測試的世界不會清事件：最後算一次
  return [shots, bullet, e, w, k];
}

test('砲塔的專精：第二段的機廠選（40 零件、一次、整列火車一樣）；只有 Lv5 的機槍塔、霰彈塔', () => {
  const w1 = worldOf(depotRun(1));
  w1.zm.train.run.parts = 200;
  steps(w1, 1);
  assert.equal(depotTspec(w1, w1.players[0].id, 0), false, '第一段選不了');
  const w = worldOf(depotRun(2));
  const T = w.zm.train;
  T.run.parts = 100;
  steps(w, 1);
  assert.equal(depotTspec(w, w.players[0].id, 9), false);
  assert.equal(depotTspec(w, w.players[0].id, TSPEC.kinds.indexOf('fire')), true);
  assert.equal(T.run.tspec, 'fire');
  assert.equal(T.run.parts, 100 - TSPEC.cost);
  assert.equal(depotTspec(w, w.players[0].id, 0), false, '選了不能換');
  const k = placeTrainTurret(w, { lv: 4, hp: 1e9, ammo: 0, kind: 'mg' });
  assert.equal(tspecOf(w, k), null, 'Lv4 還不算');
  k.level = 5;
  assert.equal(tspecOf(w, k), 'fire');
  k.kind = 'flame';
  assert.equal(tspecOf(w, k), null, '火焰塔不算');
  assert.equal(cleanRun(JSON.parse(JSON.stringify(publicRun(T.run)))).tspec, 'fire', '帶到下一站');
  assert.equal(cleanRun({ ...publicRun(T.run), tspec: 'laser' }).tspec, null);
  assert.equal(cleanEvents([{ type: 'ttspec', id: 2, k: 1 }], 100, 100).length, 1);
});

test('穿甲彈：傷害 1.3 倍、打 Boss 不減半；速射：開得多；燃燒彈：打到的著火', () => {
  const [n0, b0] = shoot(null);
  const [, bAp] = shoot('ap');
  assert.ok(b0 && bAp, '有開槍');
  assert.ok(Math.abs(bAp.dmg - b0.dmg * TSPEC.ap.dmg) < 1e-6, `穿甲 ${bAp.dmg} vs ${b0.dmg}`);
  assert.equal(bAp.bossMul, 1, '打 Boss 不減半');
  assert.equal(b0.bossMul < 1, true, '沒專精：打 Boss 減半');
  const [nR] = shoot('rapid');
  assert.ok(n0 > 10 && n0 < 40, `一般 3 秒 ${n0} 槍`);
  assert.ok(nR > n0 * 1.35, `速射 ${nR} 槍、一般 ${n0} 槍`);
  const [, , e] = shoot('fire');
  assert.ok(e.burn && e.burn.dps === TSPEC.fire.dps, '燃燒彈：著火');
  const [, , eb] = shoot('fire', 'mg', 3, true);
  assert.ok(eb.burn && eb.burn.dps === TSPEC.fire.dps * TSPEC.fire.boss, 'Boss 燒得少');
  // 霰彈塔也一樣
  const [, s0] = shoot(null, 'shot');
  const [, sAp] = shoot('ap', 'shot');
  assert.ok(Math.abs(sAp.dmg - s0.dmg * TSPEC.ap.dmg) < 1e-6, '霰彈塔的穿甲');
});

test('三種新車廂：第二段的機廠開始；工作車廂多一張工作台、解開四個配方；油罐：燃料上限 +6、火焰塔不用全隊燃料、會燒；發電：電網更痛、探照燈更遠、晚上看得遠', () => {
  for (const id of ['work', 'oil', 'power']) {
    assert.ok(CAR_IDS.indexOf(id) > CAR_IDS.indexOf('ammo'), `${id} 加在後面`);
    assert.equal(carOpen({ seg: 1 }, id), false);
    assert.equal(carOpen({ seg: 2 }, id), true);
  }
  // 工作車廂
  const w = worldOf(fightRun({ cars: ['work'] }));
  const p = w.players[0];
  const bench = xcarProps(layOf(w).cars.find((c) => c.type === 'work')).find((q) => q.kind === 'bench');
  assert.equal(zombieTargetAt(w, p, bench.x, bench.y, w.map.getBlock(bench.x, bench.y)).kind, 'tbench');
  p.x = bench.x + 1;
  p.y = bench.y + 1.5;
  assert.equal(nearBench(p, w), true, '站在工作車廂的工作台旁邊');
  const gated = RECIPES.filter((r) => r.car === 'work');
  assert.equal(gated.length, 4);
  for (const r of gated) assert.equal(recipeLock(w, r), null, `${r.id} 解開了`);
  const w0 = worldOf(fightRun());
  for (const r of gated) assert.ok(recipeLock(w0, r), `${r.id} 沒掛工作車廂：鎖著`);
  // 油罐車廂
  assert.equal(fuelCap({ cars: ['oil'] }), fuelCap({}) + CAR_TYPES.oil.fuel);
  const wo = worldOf(fightRun({ cars: ['oil'], parts: 200, fuel: 0 }));
  const po = wo.players[0];
  assert.ok(trainTurretUse(wo, po, 0) !== false || trainTurret(wo), '蓋好');
  wo.zm.train.plan = ['flame'];
  for (const k of [...wo.zm.turrets]) wo.zm.turrets.splice(wo.zm.turrets.indexOf(k), 1);
  wo.zm.train.run.fuel = 0;
  trainTurretUse(wo, po, 0);
  const fk = trainTurret(wo);
  assert.equal(fk.kind, 'flame');
  assert.equal(fk.fuel, FLAME.fuel, '油罐：蓋好就加滿');
  assert.equal(wo.zm.train.run.fuel, 0, '不用全隊的燃料');
  fk.fuel = 0;
  fk.useAt = -9;
  trainTurretUse(wo, po, 0);
  assert.equal(fk.fuel, FLAME.fuel, '燃料是 0 也加得滿');
  assert.equal(wo.zm.train.run.fuel, 0);
  // 油罐會燒起來
  const car = layOf(wo).cars.find((c) => c.type === 'oil');
  po.x = car.x0 + 6.5;
  po.y = TOP + 2.5;
  assert.equal(ammoCarBlast(wo, car.x0 + 4.5, TOP + 3.5), true);
  assert.ok(po.burn && po.burn.dps === CAR_TYPES.oil.boom.dps, '燒起來');
  // 發電車廂
  const wp = worldOf(fightRun({ cars: ['power'], winBr: 'elec' }));
  const wn = worldOf(fightRun({ winBr: 'elec' }));
  assert.ok(nightView(wp) > nightView(wn), '晚上看得遠');
  for (const W of [wp, wn]) {
    const win = W.zm.windows.find((q) => !q.steel);
    W.zm.train.run.winX = W.zm.windows.map((q) => (q.wi === win.wi ? 1 : 0));
    const e = spawnHordeAt(W, 'zombie', win, win.ax, win.ay);
    e.hp = e.maxHp = 5000;
    winxTick(W, e, win, WINX.elec.every + 0.01);
    W.zzap = 5000 - e.hp;
  }
  assert.ok(Math.abs(wp.zzap - wn.zzap * CAR_TYPES.power.elec) < 1e-6, `電網 ${wp.zzap} vs ${wn.zzap}`);
});

test('發電車廂：探照燈照得遠 6 格', () => {
  const hit = (cars) => {
    const w = worldOf(fightRun({ cars }));
    w.zm.toSpawn = 0;
    const k = placeTrainTurret(w, { lv: 1, hp: 1e9, ammo: 0, kind: 'lamp' });
    // 找一個 19 格外、中間沒有東西擋的方向（車站的牆、平車的鋼板會擋）
    const a = [...Array(72).keys()].map((i) => (i / 72) * Math.PI * 2).find((q) => lineClear(w.map, BULLETPROOF, k.x, k.y, k.x + Math.cos(q) * 19, k.y + Math.sin(q) * 19) && w.map.inBounds?.(Math.floor(k.x + Math.cos(q) * 19), Math.floor(k.y + Math.sin(q) * 19)) !== false);
    assert.ok(a !== undefined, '有看得到的方向');
    const tx = k.x + Math.cos(a) * 19;
    const ty = k.y + Math.sin(a) * 19;
    const e = spawnHordeAt(w, 'zombie', w.zm.windows[0], tx, ty);
    e.zstate = 'out';
    k.angle = a;
    for (let i = 0; i < 10; i++) {
      e.x = tx;
      e.y = ty;
      stepWorldMulti(w, idle(w));
    }
    return (e.lampUntil ?? -Infinity) >= w.time; // 照到的那一步設成 time + 0.25
  };
  assert.equal(hit(['power']), true, '19 格：發電車廂照得到');
  assert.equal(hit([]), false, '沒有：照不到');
});

test('連線：加入的人看得到砲塔的專精', async () => {
  const { GameServer } = await import('../src/net/server.js');
  const { NetClient } = await import('../src/net/client.js');
  const { GAME_VERSION } = await import('../src/config.js');
  const CODE = '133013';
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
  room.world.zm.train.run.tspec = 'rapid';
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  assert.equal(mir.world.zm.train.run.tspec, 'rapid');
  srv.stop?.();
});
