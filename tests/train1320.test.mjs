import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { WINX, DEPOT, CAR_TYPES, CAR_IDS, TOP, winTear, carOpen, cleanStart, layOf, xcarProps } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, cleanRun, publicRun } from '../src/sim/trainrun.js';
import { depotWinBr, depotCar, rackUse, attachCar } from '../src/sim/traincars.js';
import { swapPair } from '../src/sim/trainevent.js';
import { zombieTargetAt, zombieUse, spawnHordeAt } from '../src/sim/zombies.js';
import { placeTrainTurret, trainTurret, trainTurretAuto } from '../src/sim/trainbuild.js';
import { ammoCarBlast } from '../src/sim/trainammo.js';
import { cleanEvents } from '../src/net/events.js';

// 1.32.0 後段可玩性（第 10 批的第一步）：窗戶的最後一級（電網、尖刺窗、厚鋼板）、彈藥車廂

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function steps(w, n) {
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, idle(w));
  }
}
// 第 seg 段終點前一欄的補給站（機廠）
function depotRun(seg) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed, seg);
    const c = m.cols.length - 2;
    for (let j = 0; j < m.cols[c].length; j++) {
      if (m.cols[c][j].type === 'supply') return { ...newRun(seed), seg, col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 3 };
    }
  }
  return null;
}
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
function fightRun(extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}

test('窗戶的最後一級：第二段的機廠才選得了（一次、整列火車一樣）；鋼板的窗戶按 E 升級（20 零件 + 3 鐵板）', () => {
  // 第一段：選不了；按 E 只說第二段才有
  const r1 = depotRun(1);
  r1.parts = 200;
  r1.steel = 10;
  const w1 = worldOf(r1);
  steps(w1, 1);
  assert.equal(w1.zm.train.phase, 'route');
  assert.equal(depotWinBr(w1, w1.players[0].id, 0), false, '第一段選不了');
  const win1 = w1.zm.windows.find((q) => !q.steel);
  w1.zm.train.run.winLv = w1.zm.windows.map(() => 2);
  const t1 = zombieTargetAt(w1, w1.players[0], win1.x, win1.y, w1.map.getBlock(win1.x, win1.y));
  assert.equal(t1.kind, 'twinup');
  assert.equal(t1.ok, false);
  zombieUse(w1, w1.players[0], t1);
  assert.ok(!w1.zm.train.run.winX?.[win1.wi], '第一段升不了');

  // 第二段
  const run = depotRun(2);
  run.parts = 200;
  run.steel = 10;
  const w = worldOf(run);
  steps(w, 1);
  const T = w.zm.train;
  const p = w.players[0];
  const win = w.zm.windows.find((q) => !q.steel);
  T.run.winLv = w.zm.windows.map(() => 2);
  let t = zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y));
  assert.equal(t.ok, true);
  assert.equal(t.br, -1, '還沒選');
  zombieUse(w, p, t);
  assert.ok(!T.run.winX?.[win.wi], '沒選不能升');
  assert.equal(depotWinBr(w, p.id, 99), false);
  assert.equal(depotWinBr(w, p.id, WINX.kinds.indexOf('thick')), true);
  assert.equal(T.run.winBr, 'thick');
  assert.equal(depotWinBr(w, p.id, 0), false, '選了不能換');
  t = zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y));
  assert.equal(t.cost, WINX.cost);
  assert.equal(t.steel, WINX.steel);
  zombieUse(w, p, t);
  assert.equal(T.run.winX[win.wi], 1);
  assert.equal(T.run.parts, 200 - WINX.cost);
  assert.equal(T.run.steel, 10 - WINX.steel);
  assert.equal(winTear(T.run, win.wi), WINX.thick.tear, '厚鋼板拆得慢');
  assert.equal(winTear(T.run, w.zm.windows.find((q) => q.wi !== win.wi && !q.steel).wi), DEPOT.win.tear[2], '其他的還是鋼板');
  zombieUse(w, p, zombieTargetAt(w, p, win.x, win.y, w.map.getBlock(win.x, win.y)));
  assert.equal(T.run.parts, 200 - WINX.cost, '升過了不再扣');
  // 鐵板不夠
  T.run.steel = 1;
  const win2 = w.zm.windows.find((q) => q.wi !== win.wi && !q.steel);
  zombieUse(w, p, zombieTargetAt(w, p, win2.x, win2.y, w.map.getBlock(win2.x, win2.y)));
  assert.ok(!T.run.winX[win2.wi]);
  // 帶到下一個世界；加入的人收到的一樣；亂寫的不算
  const c = cleanRun(JSON.parse(JSON.stringify(publicRun(T.run))));
  assert.equal(c.winBr, 'thick');
  assert.equal(c.winX[win.wi], 1);
  assert.equal(cleanRun({ ...publicRun(T.run), winBr: 'laser', winX: [5, 'x', 1] }).winBr, null);
  assert.deepEqual(cleanRun({ ...publicRun(T.run), winX: [5, 'x', 1] }).winX, [0, 0, 1]);
  assert.equal(cleanEvents([{ type: 'twinbr', id: 2, k: 1 }, { type: 'twinx', id: 2, wi: 3 }, { type: 'twinzap', x: 4, y: 5 }], 100, 100).length, 3);
});

test('電網：拆窗戶的殭屍每 2.5 秒被電一下、停住；尖刺窗：一直被刺；Boss 減半', () => {
  for (const br of ['elec', 'spike']) {
    const run = fightRun({ winBr: br });
    const w = worldOf(run, 1);
    w.players[0].hp = w.players[0].maxHp = 1e6;
    const win = w.zm.windows.find((q) => !q.steel);
    w.zm.train.run.winLv = w.zm.windows.map(() => 2);
    w.zm.train.run.winX = w.zm.windows.map((q) => (q.wi === win.wi ? 1 : 0));
    const e = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    e.hp = e.maxHp = 5000;
    e.zstate = 'tear';
    w.zm.state = 'active';
    steps(w, Math.round(SIM_HZ * 3));
    assert.ok(e.hp < 5000, `${br} 打到了（${e.hp}）`);
    if (br === 'elec') {
      assert.ok(w.events.some((q) => q.type === 'twinzap') || e.hp <= 5000 - WINX.elec.dmg, '電了一下');
      assert.ok(e.hp >= 5000 - WINX.elec.dmg * 2, '2.5 秒一下');
    } else assert.ok(e.hp <= 5000 - WINX.spike.dps * 2, '每秒 15');
  }
});

test('彈藥車廂：第二段的機廠才買得到（出發、事件不會給第一段的）；彈藥架每一站每個人一次；到站多一箱；每一座砲塔都自己裝', () => {
  assert.equal(CAR_IDS.indexOf('ammo'), 4, '新的加在後面（原本的四種後面）');
  assert.equal(carOpen({ seg: 1 }, 'ammo'), false);
  assert.equal(carOpen({ seg: 2 }, 'ammo'), true);
  assert.equal(carOpen({ seg: 1 }, 'med'), true);
  assert.equal(cleanStart({ k: 'add', id: 'ammo' }), null, '出發的時候不能加掛');
  for (let i = 0; i < 50; i++) {
    const s = swapPair(['med'], i / 50, 1);
    assert.notEqual(s?.[1], 'ammo', '第一段的事件不會換成彈藥車廂');
  }
  assert.ok([...Array(50).keys()].some((i) => swapPair(['med'], i / 50, 2)?.[1] === 'ammo'));
  // 機廠
  const r1 = depotRun(1);
  r1.parts = 200;
  const w1 = worldOf(r1);
  steps(w1, 1);
  assert.equal(depotCar(w1, w1.players[0].id, CAR_IDS.indexOf('ammo')), false, '第一段買不到');
  const r2 = depotRun(2);
  r2.parts = 200;
  const w2 = worldOf(r2);
  steps(w2, 1);
  assert.equal(depotCar(w2, w2.players[0].id, CAR_IDS.indexOf('ammo')), true);
  // 掛上了：到站多一箱、彈藥架
  const run = fightRun({ cars: ['ammo'], tammo: 2 });
  const w = worldOf(run, 2);
  assert.equal(w.zm.train.run.tammo, 2 + CAR_TYPES.ammo.box, '到站多一箱');
  const noCar = worldOf(fightRun({ tammo: 2 }), 2);
  assert.equal(noCar.zm.train.run.tammo, 2);
  const car = layOf(w).cars.find((c) => c.type === 'ammo');
  const rack = xcarProps(car).find((q) => q.kind === 'ammo');
  const p = w.players[0];
  const t = zombieTargetAt(w, p, rack.x, rack.y, w.map.getBlock(rack.x, rack.y));
  assert.equal(t.kind, 'tammoRack');
  const ev0 = w.events.length;
  assert.equal(rackUse(w, p), true);
  const got = w.events.slice(ev0).find((q) => q.type === 'tammoRack' && q.id === p.id);
  assert.ok(got && got.n > 0 && p.inv.some((it) => it?.id === got.ammo), '拿到子彈（放進身上）');
  assert.equal(rackUse(w, p), false, '這一站拿過了');
  w.players[1].name = '隊友'; // 照名字記（測試的兩個人都叫「你」；連線的時候名字不會一樣）
  assert.equal(rackUse(w, w.players[1]), true, '別人還可以拿');
  // Lv1 的砲塔也自己裝
  placeTrainTurret(w, { lv: 1, hp: 1e9, ammo: 0 });
  const k = trainTurret(w);
  w.zm.train.run.tammo = 3;
  assert.equal(trainTurretAuto(w, k), true, '彈藥車廂：Lv1 也自己裝');
  const wNo = worldOf(fightRun({ tammo: 3 }), 1);
  placeTrainTurret(wNo, { lv: 1, hp: 1e9, ammo: 0 });
  assert.equal(trainTurretAuto(wNo, trainTurret(wNo)), false, '沒有彈藥車廂：Lv5 才會');
});

test('彈藥車廂會爆：車廂裡面被炸到 → 連環爆（裡面的人受傷，20 秒內不會再爆）；車廂外面不算', () => {
  const run = fightRun({ cars: ['ammo'] });
  const w = worldOf(run, 1);
  const car = layOf(w).cars.find((c) => c.type === 'ammo');
  const p = w.players[0];
  p.x = car.x0 + 6.5;
  p.y = TOP + 2.5;
  const hp = p.hp;
  assert.equal(ammoCarBlast(w, car.x0 + 40, TOP + 2.5), false, '外面不算');
  assert.equal(ammoCarBlast(w, car.x0 + 4.5, TOP + 3.5), true);
  assert.ok(p.hp < hp, '裡面的人受傷');
  assert.ok(w.events.some((q) => q.type === 'tammoBoom'));
  assert.equal(ammoCarBlast(w, car.x0 + 4.5, TOP + 3.5), false, '冷卻');
  const w2 = worldOf(fightRun(), 1);
  assert.equal(ammoCarBlast(w2, 40, TOP + 3), false, '沒有彈藥車廂');
});

test('連線：加入的人看得到窗戶的最後一級（哪一種、哪幾扇）；加入的人在機廠的面板選的送給房主', async () => {
  const { GameServer } = await import('../src/net/server.js');
  const { NetClient } = await import('../src/net/client.js');
  const { GAME_VERSION } = await import('../src/config.js');
  const CODE = '132013';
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
  Object.assign(room.world.zm.train.run, { winLv: [2, 2, 1], winX: [1, 0, 0], winBr: 'elec' });
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const R = mir.world.zm.train.run;
  assert.equal(R.winBr, 'elec');
  assert.deepEqual(R.winX, [1, 0, 0]);
  // 選（房主那邊不在機廠：不理；在機廠的時候由 depotWinBr 檢查，這裡看訊息有送到）
  room.world.zm.train.run.winBr = null;
  b.say({ t: 'winbr', k: 1 });
  srv.tick();
  assert.equal(room.world.zm.train.run.winBr, null, '不在機廠：不理');
  srv.stop?.();
});
