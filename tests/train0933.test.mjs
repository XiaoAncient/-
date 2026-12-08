import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP, MAPS } from '../src/data/maps.js';
import { TOP, LOOT_STATION, BLIND, DRIVE } from '../src/data/train.js';
import { routeMap, stationSeed, nextChoices, trainVote, newRun } from '../src/sim/trainrun.js';
import { inTrain, startScavenge } from '../src/sim/trainloot.js';
import { makeItem } from '../src/sim/inventory.js';
import { applyAction } from '../src/sim/player.js';
import { SIM_DT, GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.93.3 試玩找到的：火車模式撿不起來、要先下車搜才投票、車門、晚上隊友的燈、屍潮多一點

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function lootRun(type = 'loot') {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === type);
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}
const lootWorld = (players = 2, type = 'loot') => {
  const run = lootRun(type);
  return createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
};
// 站在箱子旁邊（走得到、2 格內）
function besideBox(w, p) {
  for (const c of w.containers) {
    if (c.tile === undefined || !c.items.length) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = Math.floor(c.x) + dx;
      const y = Math.floor(c.y) + dy;
      if (w.map.getBlock(x, y) !== 0 || w.containerAt.has(y * w.map.w + x)) continue;
      p.x = x + 0.5;
      p.y = y + 0.5;
      return c;
    }
  }
  return null;
}

test('火車模式：箱子裡、殭屍掉的東西撿得起來（拿、丟、裝備）；殭屍模式照舊沒有背包操作', () => {
  const w = lootWorld(2);
  const p = w.players[0];
  const c = besideBox(w, p);
  assert.ok(c, '找到箱子');
  p.looting = c.id;
  c.revealed = c.items.length;
  const it = c.items[0];
  const before = p.inv.length;
  const inputs = idle(w);
  inputs.set(p.id, { ...emptyInput(), actions: [{ op: 'take', c: c.id, uid: it.uid }] });
  stepWorldMulti(w, inputs);
  assert.ok(!c.items.includes(it), '箱子裡少了那一件');
  assert.ok(p.inv.length > before || p.inv.some((s) => s.id === it.id), '放進背包了');
  // 殭屍掉的（地上的一堆）：一樣拿得到
  const pile = { id: 9999, kind: 'pile', x: p.x, y: p.y, items: [makeItem(w, 'med_bandage')], revealed: 1 };
  w.containers.push(pile);
  w.containerById.set(pile.id, pile);
  p.looting = pile.id;
  applyAction(w, p, { op: 'take', c: pile.id, uid: pile.items[0].uid });
  assert.equal(pile.items.length, 0, '地上的也拿得到');
  // 殭屍模式（療養院）：照舊不處理
  const z = createWorld(3, null, { map: Object.keys(MAPS).find((k) => MAPS[k].zombies && !MAPS[k].train), players: 1 });
  const q = z.players[0];
  const box = { id: 9998, kind: 'pile', x: q.x, y: q.y, items: [makeItem(z, 'med_bandage')], revealed: 1 };
  z.containers.push(box);
  z.containerById.set(box.id, box);
  q.looting = box.id;
  applyAction(z, q, { op: 'take', c: box.id, uid: box.items[0].uid });
  assert.equal(box.items.length, 1, '殭屍模式：沒有背包操作');
});

test('連線（伺服器的房間）：加入的人從搜刮站的箱子拿東西，房主那邊真的拿到了', () => {
  const CODE = '933933';
  const srv = new GameServer({ seed: 47, code: CODE });
  const open = (first) => {
    const c = { inbox: [] };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.say(first);
    return c;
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
  const pb = w.players.find((p) => p.name === 'B');
  // 第一站沒有箱子：自己放一個在 B 旁邊
  const it = makeItem(w, 'med_bandage');
  const box = { id: 7777, kind: 'pile', x: pb.x + 0.6, y: pb.y, items: [it], revealed: 1 };
  w.containers.push(box);
  w.containerById.set(box.id, box);
  pb.looting = box.id;
  let q = 1;
  b.say({ t: 'in', i: { ...emptyInput(), aimX: pb.x + 3, aimY: pb.y, actions: [{ op: 'take', c: box.id, uid: it.uid }] }, q: q++ });
  srv.tick();
  assert.equal(box.items.length, 0, '房主那邊：箱子空了');
  assert.ok(pb.inv.some((s) => s.uid === it.uid || s.id === 'med_bandage'), 'B 的背包裡有');
  srv.stop?.();
});

test('車站、搜刮站：先下車搜，大家都回到車上才能投票；時間到了、屍潮來了、警報響了照樣可以投', () => {
  const w = lootWorld(2);
  const T = w.zm.train;
  const [a, b] = w.players;
  const c = nextChoices(T.run)[0].node;
  assert.ok(inTrain(a) && inTrain(b));
  assert.equal(trainVote(w, a.id, c), false, '一到站：還不能投');
  // A 下車：開始倒數，還不能投
  a.x = 21.5;
  a.y = TOP + 8.5;
  stepWorldMulti(w, idle(w));
  assert.equal(T.loot.started, true);
  assert.equal(T.loot.voteOpen, false);
  assert.equal(trainVote(w, b.id, c), false, '有人在車外：還不能投');
  // A 回來了：可以投（打開了就一直開著）
  a.x = 15.5;
  a.y = TOP + 2.5;
  stepWorldMulti(w, idle(w));
  assert.equal(T.loot.voteOpen, true);
  assert.ok(w.events.some((e) => e.type === 'tvoteopen'), '跳提示：大家都回到車上了');
  a.x = 21.5;
  a.y = TOP + 8.5;
  stepWorldMulti(w, idle(w));
  assert.equal(trainVote(w, b.id, c), true, '打開了：A 又下車也可以投');
  // 時間到了、屍潮、警報：照樣可以投（還在車外也一樣）
  for (const k of ['left', 'horde', 'alarm']) {
    const v = lootWorld(2);
    const L = v.zm.train.loot;
    v.players[0].x = 21.5;
    v.players[0].y = TOP + 8.5;
    if (k === 'left') L.left = 0;
    if (k === 'horde') L.horde = true;
    if (k === 'alarm') L.alarm = true;
    stepWorldMulti(v, idle(v));
    assert.equal(L.voteOpen, true, k);
    assert.ok(!v.events.some((e) => e.type === 'tvoteopen'), `${k}：不跳「大家都回到車上了」`);
  }
  // 戰鬥的車站：守住了開始下車搜，一樣要先搜
  const s = lootWorld(2, 'fight');
  if (s.zm.train.lootMap?.station) {
    for (const e of s.entities) if (e.horde) e.dead = true;
    startScavenge(s);
    s.zm.train.phase = 'route';
    assert.equal(trainVote(s, s.players[0].id, nextChoices(s.zm.train.run)[0].node), false, '車站：守住了也要先下車搜');
  }
});

test('屍潮多一點：搜刮的時間到了、警報響了（34 隻、0.45 秒一隻、多 18 隻）；開車的屍潮站（1.49.0 試玩：18 隻、0.45）', () => {
  assert.equal(LOOT_STATION.horde.cap, 34);
  assert.equal(LOOT_STATION.horde.gap, 0.45);
  assert.equal(BLIND.hordeMore, 18);
  assert.equal(DRIVE.horde.cap, 18);
  assert.equal(DRIVE.horde.gap, 0.45);
  const w = lootWorld(2);
  const L = w.zm.train.loot;
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  L.started = true;
  L.voteOpen = true;
  L.t = LOOT_STATION.first + 1;
  L.left = 0.01;
  let most = 0;
  for (let i = 0; i < 60 * 40; i++) {
    stepWorldMulti(w, idle(w));
    most = Math.max(most, w.entities.filter((e) => e.horde && !e.dead && !e.despawn).length);
  }
  assert.ok(most > 24, `屍潮最多 ${most} 隻（0.93.3 之前最多 24 隻；同時擠得到幾隻看搜刮站的地形，大約 26～31）`); // 1.5.0 路線圖改了，找到的搜刮站不一樣
  assert.ok(SIM_DT > 0);
});
