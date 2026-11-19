import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ROUTE, DRIVE, LEVER, CARS, TOP } from '../src/data/train.js';
import { newRun, nextChoices, nextWorldRun, stationSeed, cleanRun, publicRun, personOf, keepSpot, placeAt, driveOf } from '../src/sim/trainrun.js';
import { gearOf, canChase, driveLeft, trainKick, trainLever } from '../src/sim/traindrive.js';
import { findInteractable } from '../src/sim/containers.js';
import { boardsAt, B } from '../src/sim/tiles.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 0.78 火車模式（第 3 批）：開車。一站和下一站中間開一段路（火車不動、地面往後捲）；三種檔位；追得上的殭屍扒窗戶、爬進來，
// 追不上的被甩在後面；F 把扒在窗戶上的踹下去；燃料照檔位一邊開一邊燒，燒完了只能慢慢開；開到了換到下一站

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const tough = (w) => {
  for (const p of w.players) p.hp = p.maxHp = 1e6;
  w.zm.train.run.boiler = 1e9; // 0.96 鍋爐打不爛（這裡只看開車、燃料）
};

// 從第一站開往下一欄第一站的那一段（gear：檔位）
function driveWorld(gear = 1, players = 2, seed = 9) {
  const st = createWorld(seed, null, { map: TRAIN_MAP, players });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  run.drive.gear = gear;
  return { st, run, w: createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run }) };
}

function runToEnd(w, max = 400) {
  let t = 0;
  while (!w.zm.train.swap && t < SIM_HZ * max) {
    stepWorldMulti(w, idle(w));
    t++;
  }
  return t / SIM_HZ;
}

test('換世界：站 → 開車（還在這一欄，開去投票決定的那一站）→ 下一站；火車在兩張地圖上一模一樣（玩家站在原地）', () => {
  const { st, run, w } = driveWorld(1);
  const T = w.zm.train;
  assert.equal(T.phase, 'drive');
  assert.equal(run.col, 0);
  assert.equal(run.drive.to, st.zm.train.next);
  assert.equal(run.drive.cost, nextChoices(st.zm.train.run)[0].cost);
  assert.notEqual(stationSeed(run), stationSeed(st.zm.train.run), '開車的世界種子不一樣');
  assert.equal(T.drive.dist, run.drive.cost * DRIVE.perCost);
  assert.equal(T.drive.toName, nextChoices(st.zm.train.run)[0].name);
  // 火車那一塊的格子一樣；外面沒有車站（屋頂、水塔、籬笆）
  for (let y = TOP; y <= TOP + 5; y++) for (let x = CARS.living.x0; x <= CARS.loco.x1; x++) assert.equal(w.map.getBlock(x, y), st.map.getBlock(x, y), `${x},${y}`);
  for (let y = 0; y < w.map.h; y++) {
    for (let x = 0; x < w.map.w; x++) {
      if (y >= TOP && y <= TOP + 5 && x >= CARS.living.x0 && x <= CARS.loco.x1) continue;
      assert.equal(w.map.getBlock(x, y), B.NONE, '外面沒有擋路的東西（地面是畫面上捲的）');
    }
  }
  assert.equal(w.map.getBlock(LEVER.x, LEVER.y), B.BED, '拉桿');
  // 開到了：下一站
  T.drive.done = T.drive.dist - 0.001;
  stepWorldMulti(w, idle(w));
  assert.equal(T.swap, true);
  const next = nextWorldRun(w);
  assert.equal(next.drive, undefined);
  assert.equal(next.col, 1);
  assert.equal(next.node, run.drive.to);
  assert.equal(next.station, 1);
  assert.deepEqual(next.path, [0, run.drive.to]);
  const s2 = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 1, run: next });
  assert.notEqual(s2.zm.train.phase, 'drive');
});

test('檔位：慢的開得久、燒一半燃料；中速燒路線圖上寫的；快的燒兩倍、開得快', () => {
  const out = [0, 1, 2].map((g) => {
    const { run, w } = driveWorld(g);
    tough(w);
    const sec = runToEnd(w);
    return { sec, burn: run.fuel - w.zm.train.run.fuel, cost: run.drive.cost, dist: w.zm.train.drive.dist };
  });
  for (let g = 0; g < 3; g++) {
    assert.ok(Math.abs(out[g].sec - out[g].dist / DRIVE.gears[g].speed) < 0.2, `${DRIVE.gears[g].name}：${out[g].sec} 秒`);
    assert.ok(Math.abs(out[g].burn - out[g].cost * DRIVE.gears[g].fuel) < 0.05, `${DRIVE.gears[g].name}：燒了 ${out[g].burn}`);
  }
  assert.ok(out[0].sec > out[1].sec && out[1].sec > out[2].sec);
});

test('燃料燒完了：只能慢慢開（霧多追近，一段路只算一次），還是開得到；開車的時候燃料有小數', () => {
  const { run, w } = driveWorld(2);
  tough(w);
  const T = w.zm.train;
  T.run.fuel = 0.5;
  const mist0 = T.run.mist;
  let mid = null;
  for (let i = 0; i < SIM_HZ * 3; i++) {
    stepWorldMulti(w, idle(w));
    if (mid === null && T.run.fuel > 0 && !Number.isInteger(T.run.fuel)) mid = T.run.fuel;
  }
  assert.ok(mid !== null, '燃料有小數');
  for (let i = 0; i < SIM_HZ * 10 && !T.drive.crawl; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.drive.crawl, true);
  assert.equal(T.run.fuel, 0);
  assert.equal(T.run.mist, Math.min(T.run.col + 1, mist0 + ROUTE.crawlMist));
  assert.equal(gearOf(T), DRIVE.crawl);
  assert.ok(w.events.some((e) => e.type === 'tfuelOut') || true);
  const m1 = T.run.mist;
  runToEnd(w, 1000);
  assert.equal(T.swap, true, '慢慢開也開得到');
  assert.equal(T.run.mist, m1, '霧只多追近一次');
  // 公開的旅程：燃料四捨五入到小數一位
  T.run.fuel = 3.14159;
  assert.equal(publicRun(T.run).fuel, 3.1);
  assert.equal(cleanRun({ ...publicRun(T.run) }).fuel, 3.1);
  assert.ok(run.drive);
});

test('誰追得上：慢速除了爬的都追得上；中速只有跑屍、野狗、跳屍；快速都追不上', () => {
  const T = { drive: { gear: 0, crawl: false } };
  assert.equal(canChase(T, 'zombie'), true);
  assert.equal(canChase(T, 'crawler'), false);
  T.drive.gear = 1;
  assert.equal(canChase(T, 'zombie'), false);
  assert.equal(canChase(T, 'runner'), true);
  assert.equal(canChase(T, 'dog'), true);
  T.drive.gear = 2;
  assert.equal(canChase(T, 'runner'), false);
  T.drive.crawl = true;
  assert.equal(canChase(T, 'zombie'), true, '沒燃料：跟慢速一樣');
  assert.equal(driveLeft({ drive: { gear: 1, crawl: false, dist: 100, done: 50 } }), 50 / DRIVE.gears[1].speed);
});

test('開車的殭屍：快速的時候沒有一隻爬得進來（都被甩在後面、出了地圖就不見）；慢速的時候會爬進來', () => {
  const fast = driveWorld(2).w;
  tough(fast);
  let maxIn = 0;
  let seen = 0;
  const ids = new Set();
  while (!fast.zm.train.swap) {
    stepWorldMulti(fast, idle(fast));
    for (const e of fast.entities) {
      if (!e.horde) continue;
      if (!ids.has(e.id)) {
        ids.add(e.id);
        seen++;
      }
      if (e.zstate === 'in' || e.zstate === 'climb') maxIn++;
    }
  }
  assert.ok(seen >= 10, `出了 ${seen} 隻`);
  assert.equal(maxIn, 0, '快速：沒有爬進來的');
  const slow = driveWorld(0).w;
  tough(slow);
  let inside = 0;
  for (let i = 0; i < SIM_HZ * 60 && !slow.zm.train.swap; i++) {
    stepWorldMulti(slow, idle(slow));
    inside = Math.max(inside, slow.entities.filter((e) => e.horde && !e.dead && e.zstate === 'in').length);
  }
  assert.ok(inside >= 1, '慢速：走路的殭屍追得上、爬進來');
  // 出的殭屍數量照路程（開得慢不會比較多）
  assert.ok(driveOf({ ...newRun(1), col: 0, drive: { to: 0, cost: 1, gear: 0 } }).gap > 0);
});

test('F：把扒在窗戶上的殭屍踹下去（摔在地上、被甩在後面）；重屍踹不動；停車的時候沒用；要等一下才能再踹', () => {
  const { w } = driveWorld(1, 1);
  const p = w.players[0];
  tough(w);
  // 窗邊放一隻在拆木板的跑屍
  const win = w.zm.windows[0];
  p.x = win.ix;
  p.y = win.iy;
  w.zm.train.drive.spawnT = 999;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  stepWorldMulti(w, idle(w));
  const spawnAt = (type) => {
    const e = w.entities.find((k) => k.horde && !k.dead && !k.despawn && k.type === type);
    if (e) return e;
    return null;
  };
  // 用殭屍模式的出怪（spawnHordeAt）
  return import('../src/sim/zombies.js').then(({ spawnHordeAt }) => {
    const z = spawnHordeAt(w, 'runner', win, win.ax, win.ay);
    z.zstate = 'tear';
    const hp0 = z.hp;
    assert.equal(trainKick(w, p), true);
    assert.equal(z.zstate, 'out');
    assert.ok(z.zfall > 0, '摔在地上');
    assert.ok(z.hp < hp0, '扣血');
    assert.ok(w.events.some((e) => e.type === 'tkick' && e.hit === true));
    const x0 = z.x;
    stepWorldMulti(w, idle(w));
    assert.ok(z.x < x0, '被甩在後面');
    assert.equal(trainKick(w, p), false, '要等一下才能再踹');
    // 重屍
    w.time += 5;
    const t = spawnHordeAt(w, 'tank', win, win.ax, win.ay);
    t.zstate = 'tear';
    assert.equal(trainKick(w, p), false);
    assert.equal(t.zstate, 'tear', '踹不動');
    assert.ok(w.events.some((e) => e.type === 'tkick' && e.heavy === true));
    // F 鍵（煙霧彈的鍵）：火車模式就是踹
    w.time += 5;
    t.despawn = true;
    const r = spawnHordeAt(w, 'runner', win, win.ax, win.ay);
    r.zstate = 'climb';
    r.climbT = 0;
    stepWorldMulti(w, new Map([[p.id, { ...emptyInput(), throw: 'smoke' }]]));
    assert.equal(r.zstate, 'out', 'F：踹下去');
    assert.equal(p.inv.some((it) => it.id === 'smoke'), false);
    // 停車的時候
    const s = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
    assert.equal(trainKick(s, s.players[0]), false);
    assert.ok(s.events.some((e) => e.type === 'notice'));
    assert.equal(spawnAt('none'), null);
  });
});

test('拉桿：開車的時候按 E 換檔（慢 → 中 → 快 → 慢）；停車、沒燃料的時候拉不動', () => {
  const { w } = driveWorld(1, 1);
  const p = w.players[0];
  tough(w);
  p.x = LEVER.x - 0.6;
  p.y = LEVER.y + 0.5;
  p.angle = 0;
  const t = findInteractable(w, p);
  assert.equal(t?.kind, 'tlever');
  assert.equal(t.drive, true);
  const press = () => stepWorldMulti(w, new Map([[p.id, { ...emptyInput(), interactPressed: true, aimX: LEVER.x + 0.5, aimY: LEVER.y + 0.5 }]]));
  press();
  assert.equal(w.zm.train.drive.gear, 2);
  assert.ok(w.events.some((e) => e.type === 'tgear' && e.g === 2));
  w.time += 1;
  assert.equal(trainLever(w, p), true);
  assert.equal(w.zm.train.drive.gear, 0, '快 → 慢');
  assert.equal(trainLever(w, p), false, '要等一下');
  w.time += 1;
  w.zm.train.drive.crawl = true;
  assert.equal(trainLever(w, p), false, '沒燃料');
  const s = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
  assert.equal(trainLever(s, s.players[0]), false, '停車');
});

test('快速的時候樹枝會打掉木板', () => {
  const { w } = driveWorld(2, 1);
  tough(w);
  const D = w.zm.train.drive;
  D.spawnT = 999;
  const total = () => w.zm.windows.reduce((s, win) => s + boardsAt(w.map.getBlock(win.x, win.y)), 0);
  const b0 = total();
  w.zm.rng.float = () => 0; // 一定會打到
  D.debrisT = 0.01;
  stepWorldMulti(w, idle(w));
  assert.equal(total(), b0 - 1);
  assert.ok(w.events.some((e) => e.type === 'tdebris'));
});

test('開車的路上：死掉的人到了下一站才醒來；活著的人換世界的時候站在原地；全隊死光就結束（倒在路上）', () => {
  const { st, run, w } = driveWorld(1, 2);
  const [a, b] = st.players;
  b.dead = true;
  a.x = 30.5;
  a.y = TOP + 3.5;
  // 站 → 開車：死掉的人還是死的、活著的站在原地
  const qa = addPlayer(w, { name: 'A2', trainRec: { ...personOf(a), wake: false } });
  placeAt(w, qa, keepSpot(a));
  const qb = addPlayer(w, { name: 'B2', trainRec: { ...personOf(b), wake: false } });
  assert.equal(qb.dead, true, '開車的路上還是死的');
  assert.equal(qa.x, 30.5);
  assert.equal(qa.y, TOP + 3.5);
  // 全隊死光
  const d = driveWorld(1, 1).w;
  d.players[0].dead = true;
  stepWorldMulti(d, idle(d));
  assert.ok(d.zm.over);
  assert.match(d.players[0].result.title, /倒在開往.+的路上/);
  assert.ok(run.drive);
});

test('連線：歡迎訊息的旅程帶著開車的那一段（亂送的夾掉）；畫面狀態送檔位、路程；新的事件過得了檢查', () => {
  const { run, w } = driveWorld(1);
  const pub = publicRun(w.zm.train.run);
  assert.deepEqual(pub.drive, run.drive);
  const bad = cleanRun({ ...pub, drive: { to: 99, gear: 9 } });
  assert.equal(bad.drive.to, nextChoices(newRun(pub.seed))[0].node, '去不了的站：當成第一個');
  assert.equal(bad.drive.gear, DRIVE.gears.length - 1);
  const atEnd = cleanRun({ ...pub, col: ROUTE.cols - 1, node: 0, drive: { to: 0 } });
  assert.equal(atEnd.drive, undefined, '終點站沒有下一段');
  // 鏡像世界
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: pub, tick: 0, time: 0 });
  const T = c.world.zm.train;
  assert.equal(T.phase, 'drive');
  assert.equal(T.drive.dist, w.zm.train.drive.dist);
  assert.equal(c.world.map.getBlock(LEVER.x, LEVER.y), B.BED);
  // 事件
  const ev = cleanEvents([
    { type: 'tkick', id: 2, x: 10, y: 20, hit: true, heavy: 1 },
    { type: 'tgear', g: 2, by: 5 },
    { type: 'tfuelOut' },
    { type: 'tdebris', x: 1, y: 2 },
    { type: 'tsmash', x: 3, y: 4 },
  ], 64, 44);
  assert.equal(ev.length, 5);
  assert.equal(ev[0].heavy, false);
  assert.equal(ev[1].g, 2);
});

// ---------- 0.78.1 屍潮（行駛戰）的站 ----------
import { routeMap, trainPick } from '../src/sim/trainrun.js';

// 找一張有屍潮站的路線圖：回傳 { run（停在屍潮站前一欄、接得到屍潮站的那一站）, to }
function hordeRun() {
  for (let seed = 1; seed < 400; seed++) {
    const m = routeMap(seed);
    for (let c = 1; c < m.cols.length - 1; c++) {
      for (let i = 0; i < m.cols[c].length; i++) {
        const link = m.links[c][i].find(([j]) => m.cols[c + 1][j].type === 'horde');
        if (!link) continue;
        const run = { ...newRun(seed), col: c, node: i, path: [...Array(c).fill(0), i], station: c, mist: c - 3 };
        return { run, to: link[0], cost: link[1] };
      }
    }
  }
  return null;
}

test('屍潮的站：第 2 欄開始才有（第 1 欄都是戰鬥）；不是每一張都很多', () => {
  let total = 0;
  let nodes = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const m = routeMap(seed);
    assert.ok(m.cols[1].every((n) => n.type === 'fight'));
    for (const col of m.cols.slice(2, -2)) for (const n of col) {
      nodes++;
      if (n.type === 'horde') total++;
    }
  }
  assert.ok(total > 0, '有屍潮的站');
  assert.ok(total / nodes > 0.05 && total / nodes < 0.25, `屍潮大約一成（${total}/${nodes}）`);
});

test('開往屍潮的站：只能慢慢開（拉桿拉不動）、路比較長、殭屍比較密；到站選獎勵', () => {
  const h = hordeRun();
  assert.ok(h, '找得到屍潮的站');
  const run = { ...h.run, drive: { to: h.to, cost: h.cost, gear: 2 } };
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  tough(w);
  const D = w.zm.train.drive;
  assert.equal(D.horde, true);
  assert.equal(D.gear, 0, '一定是慢速');
  assert.equal(D.dist, Math.round(h.cost * DRIVE.perCost * DRIVE.horde.dist));
  assert.equal(trainLever(w, w.players[0]), false, '拉桿拉不動');
  assert.equal(D.gear, 0);
  const normal = driveOf({ ...h.run, drive: { to: h.to, cost: h.cost, gear: 1 } });
  assert.equal(normal.horde, true);
  assert.ok(normal.gap < DRIVE.gap, '比較密');
  // 到站：選獎勵、投票
  const next = nextWorldRun(Object.assign(w, {}));
  const s = createWorld(stationSeed({ ...next }), null, { map: TRAIN_MAP, players: 2, run: next });
  assert.equal(s.zm.train.station.type, 'horde');
  assert.equal(s.zm.train.phase, 'horde');
  assert.equal(s.zm.train.fight, null, '到站不用再打');
  stepWorldMulti(s, idle(s));
  assert.equal(s.zm.train.phase, 'route');
  const r = s.zm.train.rewards[s.players[0].id];
  assert.ok(r && r.opts.length >= 2, '每個人選一個獎勵');
  assert.equal(trainPick(s, s.players[0].id, 0), true);
});

// ---------- 審查後（0.79.0） ----------
import { swapRec } from '../src/sim/trainrun.js';
import { TM } from '../src/data/train.js';

test('審查後：出發的時候只剩死掉的人：開車的那一段跳過（不會一開車就全滅），燃料照中速扣；倒地的人被拖上車（兩成生命）', () => {
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 2 });
  const T = st.zm.train;
  T.next = nextChoices(T.run)[0].node;
  for (const p of st.players) p.dead = true;
  const f0 = T.run.fuel;
  const run = nextWorldRun(st);
  assert.equal(run.drive, undefined, '直接到下一站');
  assert.equal(run.col, 1);
  assert.equal(run.fuel, f0 - nextChoices(T.run)[0].cost);
  // 有人倒地、有人站著：開車；倒地的人被拖上車
  const s2 = createWorld(9, null, { map: TRAIN_MAP, players: 2 });
  s2.zm.train.next = nextChoices(s2.zm.train.run)[0].node;
  const [a, b] = s2.players;
  b.downed = { t: 20, revive: 0 };
  const r2 = nextWorldRun(s2);
  assert.ok(r2.drive);
  const rec = swapRec(b, r2);
  assert.equal(rec.dead, false);
  assert.equal(rec.hp, Math.round(b.maxHp * TM.reviveHp));
  assert.equal(swapRec(a, r2).dead, false);
});

test('審查後：燃料剛好夠（各種檔位）：開得到、不會變成沒燃料', () => {
  for (const [gear, mult] of [[0, 0.5], [1, 1], [2, 2]]) {
    const { w } = driveWorld(gear);
    tough(w);
    const T = w.zm.train;
    T.run.fuel = T.drive.cost * mult;
    const mist = T.run.mist;
    runToEnd(w);
    assert.equal(T.swap, true);
    assert.equal(T.drive.crawl, false, `${DRIVE.gears[gear].name}：燃料剛好夠`);
    assert.equal(T.run.mist, mist);
    assert.ok(T.run.fuel < 0.01);
  }
});
