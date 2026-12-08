import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, removePlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ROUTE, TM, LINES } from '../src/data/train.js';
import { routeMap, newRun, stationOf, nextChoices, fightOf, trainVote, cleanRun, stationSeed } from '../src/sim/trainrun.js';
import { dealDamage } from '../src/sim/combat.js';
import { GameServer } from '../src/net/server.js';
import { NetClient, cleanLobby } from '../src/net/client.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.77 火車模式（第 2 批）：路線圖、投票（要等每個人都投了；一樣照走、不一樣抽一張）、燒燃料、霧追過來、休息站、補給站、
// 換站（房主換世界、大家留在連線上，照名字帶著東西；死掉的人下一站醒來）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const ammo = (p) => p.inv.filter((it) => it.id === 'ammo_9mm').reduce((s, it) => s + it.n, 0);

// 把這一站的屍群打完（出來 2 秒就打死）
function clearFight(w, by = w.players[0]) {
  for (let i = 0; i < SIM_HZ * 600 && !w.zm.over && w.zm.train.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const p of w.players) if (!p.dead) p.hp = p.maxHp;
    for (const e of w.entities) {
      if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 2) dealDamage(w, e, 1e6, by, { name: '測試', rarity: 'common' }, { bleed: 0 });
    }
  }
}

test('路線圖：照種子算（一樣的種子一樣）；10 欄；連線不交叉、每一站走得到也走得出去；第 1 欄都是戰鬥、終點前一欄有休息和補給；站名不重複', () => {
  for (const seed of [1, 7, 42, 999, 123456]) {
    const m = routeMap(seed);
    assert.deepEqual(m, routeMap(seed));
    assert.equal(m.cols.length, ROUTE.cols);
    assert.equal(m.cols[0][0].type, 'start');
    assert.equal(m.cols[0][0].name, LINES[0].start);
    assert.equal(m.cols[ROUTE.cols - 1][0].type, 'end');
    assert.equal(m.cols[ROUTE.cols - 1][0].name, LINES[0].end);
    assert.ok(m.cols[1].every((n) => n.type === 'fight'));
    assert.deepEqual(m.cols[ROUTE.cols - 2].map((n) => n.type).sort(), ['rest', 'supply']);
    const names = m.cols.flat().map((n) => n.name);
    assert.equal(new Set(names).size, names.length, '站名不重複');
    for (let c = 0; c < ROUTE.cols - 1; c++) {
      const L = m.links[c];
      assert.equal(L.length, m.cols[c].length);
      for (const outs of L) {
        assert.ok(outs.length >= 1, '每一站都走得出去');
        for (const [j, cost] of outs) assert.ok(j >= 0 && j < m.cols[c + 1].length && (cost === 1 || cost === 2));
      }
      for (let j = 0; j < m.cols[c + 1].length; j++) assert.ok(L.some((outs) => outs.some(([k]) => k === j)), `第 ${c + 1} 欄第 ${j} 站走得到`);
      // 不交叉：前面的站接到的最大，不會大過後面的站接到的最小
      for (let i = 0; i + 1 < L.length; i++) assert.ok(Math.max(...L[i].map(([j]) => j)) <= Math.min(...L[i + 1].map(([j]) => j)), '連線不交叉');
    }
  }
  assert.notDeepEqual(routeMap(1), routeMap(2), '不一樣的種子不一樣');
});

test('每一站的屍群：越後面越強；終點站 2 波（1.12.0）；被霧追上的站多 3 成、強一級；休息站、補給站沒有屍群', () => {
  const run = newRun(7);
  assert.deepEqual(fightOf(run), { waves: 1, diff: [3], count: [30] }); // 1.12.0 一開始的站：一波 30 隻（原本三波 8 + 10 + 12）
  const m = routeMap(7);
  const late = { ...run, col: 7, node: 0, mist: 0 };
  assert.ok(fightOf(late).diff[0] > 2);
  const end = { ...run, col: ROUTE.cols - 1, node: 0, mist: 0 };
  assert.equal(stationOf(end).type, 'end');
  assert.equal(fightOf(end).waves, 2);
  const endBase = 2 + Math.floor((ROUTE.cols - 2) / 3);
  assert.deepEqual(fightOf(end).diff, [endBase + 1, endBase + 3], '強度平均跟以前（四波）差不多');
  const mulEnd = 1 + 0.04 * (ROUTE.cols - 2);
  assert.deepEqual(fightOf(end).count, [16, 22].map((n) => Math.round(n * mulEnd)), '1.49.0 試玩：16 + 22 隻 × 那一欄的倍率（之前 22 + 30）');
  const misty = { ...run, col: 2, node: 0, mist: 2 };
  assert.equal(stationOf(misty).misty, true);
  const clear = { ...misty, mist: 0 };
  assert.deepEqual(fightOf(misty).diff, fightOf(clear).diff.map((d) => d + 1));
  assert.ok(fightOf(misty).count.every((n, i) => n > fightOf(clear).count[i]));
  // 休息站：沒有屍群（calm），直接投票
  const restCol = m.cols.findIndex((c, i) => i > 0 && c.some((n) => n.type === 'rest'));
  const rw = createWorld(3, null, { map: TRAIN_MAP, players: 1, run: { ...run, col: restCol, node: m.cols[restCol].findIndex((n) => n.type === 'rest'), mist: 0 } });
  assert.equal(rw.zm.train.phase, 'rest');
  assert.equal(rw.zm.state, 'calm');
  stepWorldMulti(rw, idle(rw));
  assert.equal(rw.entities.filter((e) => e.horde).length, 0);
});

test('投票：要等每個人都投了；一樣就照走；不一樣從大家的票裡抽一張；去不了的站、不是投票的時候不算；離開的人不算，死掉的人要投', () => {
  const w = createWorld(11, null, { map: TRAIN_MAP, players: 3 });
  const [a, b, c] = w.players;
  assert.equal(trainVote(w, a.id, 0), false, '還在打屍群：不能投');
  w.zm.train.phase = 'route';
  w.zm.state = 'calm';
  const choices = nextChoices(w.zm.train.run);
  assert.ok(choices.length >= 1);
  assert.equal(trainVote(w, a.id, 99), false, '去不了的站');
  assert.equal(trainVote(w, a.id, choices[0].node), true);
  c.dead = true; // 死掉的人也要投
  stepWorldMulti(w, idle(w));
  assert.equal(w.zm.train.phase, 'route', '還有人沒投');
  trainVote(w, b.id, choices[0].node);
  stepWorldMulti(w, idle(w));
  assert.equal(w.zm.train.phase, 'route', '死掉的人還沒投');
  removePlayer(w, c.id); // 離開的人不算
  stepWorldMulti(w, idle(w));
  assert.equal(w.zm.train.phase, 'depart');
  assert.equal(w.zm.train.next, choices[0].node);
  // 不一樣：抽一張（一定是有人投的）
  const picks = new Set();
  for (let s = 1; s <= 30; s++) {
    const v = createWorld(s, null, { map: TRAIN_MAP, players: 2 });
    v.zm.train.phase = 'route';
    v.zm.state = 'calm';
    const ch = nextChoices(v.zm.train.run);
    if (ch.length < 2) continue;
    trainVote(v, v.players[0].id, ch[0].node);
    trainVote(v, v.players[1].id, ch[1].node);
    stepWorldMulti(v, idle(v));
    assert.ok([ch[0].node, ch[1].node].includes(v.zm.train.next));
    picks.add(v.zm.train.next === ch[0].node ? 0 : 1);
  }
  assert.equal(picks.size, 2, '兩邊都抽得到');
});

test('開車：霧也前進一站（差距不變）；燃料在開車的路上才燒（0.78）；倒數完就換世界', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const T = w.zm.train;
  T.phase = 'route';
  w.zm.state = 'calm';
  const ch = nextChoices(T.run)[0];
  const fuel = T.run.fuel;
  const gap = T.run.col - T.run.mist;
  trainVote(w, w.players[0].id, ch.node);
  stepWorldMulti(w, idle(w));
  assert.equal(T.run.fuel, fuel, '投票的時候還沒燒');
  assert.equal(T.run.col + 1 - T.run.mist, gap, '霧和火車一起前進');
  for (let i = 0; i < SIM_HZ * (ROUTE.depart + 1); i++) stepWorldMulti(w, idle(w));
  assert.equal(T.swap, true);
  // 沒燃料：還是開得走（提示燃料不夠），燒燃料、慢慢開在開車的時候算（train078）
  const v = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  Object.assign(v.zm.train, { phase: 'route' });
  v.zm.state = 'calm';
  v.zm.train.run.fuel = 0;
  trainVote(v, v.players[0].id, nextChoices(v.zm.train.run)[0].node);
  stepWorldMulti(v, idle(v));
  assert.equal(v.zm.train.phase, 'depart');
  assert.ok(v.events.some((e) => e.type === 'tvoted' && e.crawl === true), '提示燃料不夠');
});

test('休息站：休息全隊回五成生命；睡覺回滿、霧追近一站；補給站到站就拿燃料、木板', () => {
  const m = routeMap(7);
  const col = m.cols.findIndex((c, i) => i > 0 && c.some((n) => n.type === 'rest'));
  const run = { ...newRun(7), col, node: m.cols[col].findIndex((n) => n.type === 'rest'), path: [], mist: 0 };
  for (const [choice, hp, mist] of [[0, 70, 0], [1, 100, 1]]) {
    const w = createWorld(3, null, { map: TRAIN_MAP, players: 2, run });
    for (const p of w.players) p.hp = 20;
    for (const p of w.players) trainVote(w, p.id, choice);
    stepWorldMulti(w, idle(w));
    assert.deepEqual(w.players.map((p) => p.hp), [hp, hp]);
    assert.equal(w.zm.train.run.mist, mist);
    assert.equal(w.zm.train.phase, 'route', '接著選下一站');
  }
  const sc = m.cols.findIndex((c, i) => i > 0 && c.some((n) => n.type === 'supply'));
  const s = createWorld(3, null, { map: TRAIN_MAP, players: 1, run: { ...newRun(7), col: sc, node: m.cols[sc].findIndex((n) => n.type === 'supply'), mist: 0 } });
  const f0 = s.zm.train.run.fuel;
  const w0 = s.zm.train.wood;
  stepWorldMulti(s, idle(s));
  assert.equal(s.zm.train.run.fuel, f0 + ROUTE.supply.fuel);
  assert.equal(s.zm.train.wood, w0 + ROUTE.supply.wood);
  assert.equal(s.zm.train.phase, 'route');
});

test('守住一站：撿到燃料、木板（加在打完剩下的木板上）；每個人的獎勵等獎勵畫面選（0.77.1）；接著投票；終點站守住就通關', () => {
  const w = createWorld(9, null, { map: TRAIN_MAP, players: 2 });
  const [a, b] = w.players;
  const before = ammo(a);
  w.zm.train.wood = 3; // 打的時候用掉 5 塊
  b.dead = true;
  clearFight(w, a);
  assert.equal(w.zm.train.phase, 'route');
  assert.equal(w.zm.train.wood, 3 + ROUTE.win.wood);
  assert.equal(w.zm.train.run.fuel, ROUTE.fuel + ROUTE.win.fuel);
  assert.equal(ammo(a), before, '子彈不是直接給（0.77.1 獎勵畫面自己選）');
  assert.equal(Object.keys(w.zm.train.rewards ?? {}).length, 0, '1.12.0 一般的站守住了不選卡（每撐過一段路才選）');
  assert.equal(b.dead, true, '死掉的人這一站還是死的（下一站醒來）');
  assert.equal(w.zm.over, null, '有人死了也不是全滅');
  // 終點站
  const end = createWorld(9, null, { map: TRAIN_MAP, players: 1, run: { ...newRun(9), seg: 3, col: ROUTE.cols - 1, node: 0, mist: 0, station: 29 } }); // 1.4.0 第三段的終點站才通關
  clearFight(end);
  assert.equal(end.zm.over.won, true);
  assert.match(end.players[0].result.title, /通關！開到了海港站/);
});

// ---------- 伺服器：整個換站 ----------
const CODE = '777777';
function server() {
  const srv = new GameServer({ seed: 31, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    if (first) c.say(first);
    return c;
  };
  const join = (name) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room: TRAIN_MAP });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) srv.tick();
  };
  return { srv, open, join, tick };
}

test('伺服器換站：守住 → 大家投票 → 開車 → 房主換世界、送「歡迎」（st）；連線照舊；東西、生命帶過去；死掉的人醒來（兩成）；中途離開的人下一站回來照舊', () => {
  const { srv, join, tick } = server();
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  const c = join('C');
  tick();
  b.say({ t: 'ready', on: true });
  c.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const w1 = room.world;
  const pa = w1.players.find((p) => p.name === 'A');
  const pb = w1.players.find((p) => p.name === 'B');
  for (const k of [a, b, c]) k.say({ t: 'intro' }); // 0.93 開始前的玩法介紹：大家都看完了
  // 打的時候：B 死了、C 離開（帶走 20 發）
  pb.dead = true;
  const pc = w1.players.find((p) => p.name === 'C');
  pc.inv.find((it) => it.id === 'ammo_9mm').n = 20;
  c.say({ t: 'bye' });
  tick();
  for (const k of [a, b]) k.say({ t: 'vote', c: 0 }); // 0.95 出發準備：看完介紹先投票選出發獎勵（死掉的人也要投）
  tick();
  for (let i = 0; i < SIM_HZ * 600 && w1.zm.train.phase === 'fight'; i++) {
    if (i % SIM_HZ === 0) for (const k of [a, b]) k.say({ t: 'p' }); // 「我還在」（不然太久沒回應會被踢掉）
    tick();
    pa.hp = pa.maxHp;
    for (const e of w1.entities) if (e.horde && !e.dead && w1.time - (e.bornT ??= w1.time) > 2) dealDamage(w1, e, 1e6, pa, { name: '測試', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(w1.zm.train.phase, 'route');
  // 1.12.0 第一站守住了不選卡（選卡改到每撐過一段路，見下面到站的時候）
  assert.equal(Object.keys(w1.zm.train.rewards ?? {}).length, 0, '第一站守住了：不選卡');
  const aAmmo = ammo(pa);
  // 房主送了投票的狀態（tn；畫面狀態每 2 步送一次）
  tick(2);
  const snap = a.last('s');
  assert.equal(snap.zm.tn[3], 1, '進行到 route');
  const ch = nextChoices(w1.zm.train.run);
  a.say({ t: 'vote', c: ch[0].node });
  a.say({ t: 'vote', c: 99 }); // 去不了的：不理（也不算違規）
  tick();
  assert.equal(w1.zm.train.phase, 'route', 'B 還沒投（死了也要投）');
  b.say({ t: 'vote', c: ch[0].node });
  tick();
  assert.equal(w1.zm.train.phase, 'depart');
  for (let i = 0; i < ROUTE.depart + 1; i++) {
    for (const k of [a, b]) k.say({ t: 'p' });
    tick(SIM_HZ);
  }
  // 0.78：先開車（另一個世界），B 在路上還是死的；開到了才換到下一站
  const wd = room.world;
  assert.notEqual(wd, w1, '換到開車的世界');
  assert.equal(wd.zm.train.phase, 'drive');
  assert.equal(wd.players.find((p) => p.name === 'B').dead, true, '開車的路上還是死的');
  wd.zm.train.drive.done = wd.zm.train.drive.dist - 0.01;
  for (const k of [a, b]) k.say({ t: 'p' });
  tick(2);
  const w2 = room.world;
  assert.notEqual(w2, wd, '換了世界');
  assert.equal(w2.zm.train.run.station, 1);
  assert.equal(w2.zm.train.run.col, 1);
  assert.equal(w2.zm.train.run.node, ch[0].node);
  assert.equal(room.seed, stationSeed(w2.zm.train.run));
  assert.equal(a.link.sess.stage, 'play', 'A 還在連線上');
  const wa = a.inbox.filter((m) => m.t === 'w');
  assert.equal(wa.length, 3);
  assert.equal(wa[1].st, 1, '開車的歡迎訊息');
  assert.equal(wa[1].run.drive.to, ch[0].node);
  assert.equal(wa[2].st, 1, '換站的歡迎訊息');
  assert.equal(wa[2].run.station, 1);
  assert.equal(wa[2].run.drive, undefined);
  assert.equal(wa[2].id, a.link.sess.id);
  const pa2 = w2.players.find((p) => p.name === 'A');
  const pb2 = w2.players.find((p) => p.name === 'B');
  assert.equal(ammo(pa2), aAmmo, 'A 的子彈帶過來了');
  assert.equal(pb2.dead, false, 'B 在下一站醒來');
  assert.equal(pb2.hp, Math.round(pb2.maxHp * TM.reviveHp));
  assert.equal(w2.zm.train.phase, w2.zm.train.station.type === 'fight' ? 'fight' : w2.zm.train.station.type);
  // 1.12.0 撐過這段路：到站每個人選一個（B 在路上是死的：沒有選項）；到站在打殭屍的時候也可以選
  const legA = w2.zm.train.rewards?.[pa2.id];
  assert.ok(legA && legA.opts[0].k === 'ammo', 'A 撐過這段路：有選項');
  assert.equal(w2.zm.train.rewards[pb2.id].dead, true, 'B 在路上是死的：沒有選項');
  a.say({ t: 'pick', i: 0 });
  b.say({ t: 'pick', i: 0 });
  tick();
  assert.equal(w2.zm.train.rewards[pa2.id].pick, 0, 'A 選了子彈');
  assert.ok(ammo(pa2) > aAmmo);
  assert.equal(w2.zm.train.rewards[pb2.id].pick, null, '死掉的人不能選');
  // 換站之後的畫面狀態是新的世界
  tick(2);
  assert.equal(a.last('s').me !== undefined, true);
  // C 回來：照離開時的樣子（20 發），不是新的裝備
  join('C');
  tick();
  const pc2 = w2.players.find((p) => p.name === 'C');
  assert.equal(ammo(pc2), 20);
  // 東西的編號在新的世界不重複
  const uids = w2.players.flatMap((p) => [...p.weapons, p.melee, p.backpack, ...p.inv].filter(Boolean).map((it) => it.uid));
  assert.equal(new Set(uids).size, uids.length);
});

test('加入的人：收到換站的「歡迎」就換一個新的鏡像世界（站、旅程照房主送的；亂送的旅程數字夾在範圍裡）', () => {
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  let welcomed = null;
  let swapped = null;
  c.onWelcome = (w) => (welcomed = w);
  c.onStation = (w) => (swapped = w);
  const run1 = newRun(55);
  c.handle({ t: 'w', id: 3, seed: stationSeed(run1), mapId: TRAIN_MAP, coop: true, run: run1, tick: 0, time: 0 });
  assert.ok(welcomed);
  assert.equal(welcomed.zm.train.station.name, '林場站');
  const ch = nextChoices(run1)[0];
  const run2 = { ...run1, col: 1, node: ch.node, path: [0, ch.node], station: 1, fuel: 7 };
  c.handle({ t: 'w', id: 9, seed: stationSeed(run2), mapId: TRAIN_MAP, run: run2, st: 1, tick: 5, time: 1 });
  assert.ok(swapped);
  assert.notEqual(c.world, welcomed);
  assert.equal(c.world.player.id, 9);
  assert.equal(c.world.coop, true, '合作照舊');
  assert.equal(c.world.zm.train.run.station, 1);
  assert.equal(c.world.zm.train.station.name, routeMap(55).cols[1][ch.node].name);
  const bad = cleanRun({ seed: -5, col: 999, node: 'x', path: [0, 99, 'a'], mist: 1e9, fuel: -3, wood: 'w', station: 1.5 });
  assert.equal(bad.col, ROUTE.cols - 1);
  assert.ok(bad.mist <= ROUTE.cols && bad.fuel === 0 && bad.wood === 0 && bad.station === 0);
});

test('審查後：換站之後一定會送身上的東西；不會跳「加入」；名字一樣的人各自帶自己的東西（第二個改成「玩家2」）', () => {
  const { srv, join, tick } = server();
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('玩家');
  const b = join('玩家');
  tick();
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const w1 = room.world;
  assert.deepEqual(w1.players.map((p) => p.name), ['玩家', '玩家2'], '名字不重複');
  const [pa, pb] = w1.players;
  pa.inv.find((it) => it.id === 'ammo_9mm').n = 28;
  pb.dead = true;
  for (const k of [a, b]) k.say({ t: 'p' });
  tick(4);
  w1.zm.train.phase = 'route';
  w1.zm.state = 'calm';
  for (const e of w1.entities) if (e.horde) e.despawn = true;
  const ch = nextChoices(w1.zm.train.run)[0].node;
  a.say({ t: 'vote', c: ch });
  b.say({ t: 'vote', c: ch });
  for (let i = 0; i < ROUTE.depart + 1; i++) {
    for (const k of [a, b]) k.say({ t: 'p' });
    tick(SIM_HZ);
  }
  room.world.zm.train.drive.done = room.world.zm.train.drive.dist - 0.01; // 0.78：開車的那一段直接開到
  tick(2);
  const w2 = room.world;
  assert.notEqual(w2, w1);
  assert.notEqual(w2.zm.train.phase, 'drive');
  const qa = w2.players.find((p) => p.name === '玩家');
  const qb = w2.players.find((p) => p.name === '玩家2');
  assert.equal(ammo(qa), 28, '活著的人帶自己的子彈');
  assert.equal(qb.dead, false);
  assert.equal(qb.hp, Math.round(qb.maxHp * TM.reviveHp), '死掉的人醒來（兩成），不是拿到別人的東西');
  tick(2);
  const wi = a.inbox.findLastIndex((m) => m.t === 'w');
  const after = a.inbox.slice(wi + 1).filter((m) => m.t === 's');
  assert.ok(after.length >= 1);
  assert.ok(Array.isArray(after[0].me.inv?.inv) && after[0].me.inv.weapons, '換站之後的第一則畫面狀態就有身上的東西');
  assert.ok(!after.some((s) => (s.ev ?? []).some((e) => e.type === 'join')), '換站不跳「加入」');
});

test('審查後：打完之後只剩死掉的人在線上：照樣投票、開車（下一站醒來），不會卡住；離開的人的票拿掉；最後一搏借的手槍不會帶到下一站', async () => {
  const { personOf } = await import('../src/sim/trainrun.js');
  const w = createWorld(13, null, { map: TRAIN_MAP, players: 2 });
  const [a, b] = w.players;
  w.zm.train.phase = 'route';
  w.zm.state = 'calm';
  b.dead = true;
  const ch = nextChoices(w.zm.train.run)[0].node;
  trainVote(w, a.id, ch);
  removePlayer(w, a.id);
  assert.equal(w.zm.train.votes[a.id], undefined, '離開的人的票拿掉');
  trainVote(w, b.id, ch);
  for (let i = 0; i < SIM_HZ * (ROUTE.depart + 1); i++) stepWorldMulti(w, idle(w));
  assert.equal(w.zm.train.swap, true, '只剩死掉的人也會開到下一站');
  assert.equal(w.zm.over, null);
  // 最後一搏：倒地時借了一把手槍（和子彈），死了以後帶到下一站的是原本的東西
  const own = { uid: 900, id: 'rifle_ar', n: 1 };
  const lent = { uid: 901, id: 'pistol_old', n: 1 };
  const bullets = { uid: 902, id: 'ammo_9mm', n: 16 };
  const p = { dead: true, hp: 0, weapons: [null, lent], melee: null, armor: null, helmet: null, backpack: null, inv: [bullets], lastStand: { item: own, ammo: 902 } };
  const rec = personOf(p);
  assert.equal(rec.weapons[1], own);
  assert.deepEqual(rec.inv, []);
});
