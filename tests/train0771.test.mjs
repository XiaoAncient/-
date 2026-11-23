import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, removePlayer, addPlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ROUTE, REWARD, REWARD_INFO } from '../src/data/train.js';
import { rollOffer, stationWin, trainPick, trainVote, nextChoices, REWARD_KINDS } from '../src/sim/trainrun.js';
import { Rng } from '../src/sim/rng.js';
import { capacity } from '../src/sim/inventory.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
const sanitizeEvent = (ev) => cleanEvents([ev], 64, 44)[0];
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.77.1 火車模式：守住一站之後的獎勵畫面。全隊的燃料、木板直接加；每個活著的人選一個（子彈一定有、第二個抽、三成多一個稀有的）；
// 死掉的人沒有子彈，一半機率醒來多一個繃帶；開車的時候還沒選的自動拿子彈

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
const SECOND = REWARD.second.map(([k]) => k);
const THIRD = REWARD.thirdPool.map(([k]) => k);

// 直接跳到「剛守住這一站」
function won(seed = 9, players = 2) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players });
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.train.phase = 'route';
  w.zm.state = 'calm';
  w.zm.train.station = { ...w.zm.train.station, type: 'horde' }; // 1.12.0 一般的站守住了不選卡（改成每一段路）：用屍潮的站（撐過去照舊選）
  return w;
}

test('選項：第一個一定是子彈（25～35）；第二個是繃帶或全隊的木板、燃料；大約三成多一個稀有的（夾板、大盒子彈、急救包、腎上腺素）', () => {
  const rng = new Rng(5);
  let thirds = 0;
  const seen = new Set();
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const o = rollOffer(rng);
    assert.ok(o.length === 2 || o.length === 3);
    assert.equal(o[0].k, 'ammo');
    assert.ok(o[0].n >= REWARD.ammo[0] && o[0].n <= REWARD.ammo[1]);
    assert.ok(SECOND.includes(o[1].k));
    assert.equal(o[1].n, o[1].k === 'wood' ? REWARD.wood : o[1].k === 'fuel' ? REWARD.fuel : 1);
    if (o[2]) {
      thirds++;
      assert.ok(THIRD.includes(o[2].k));
      if (o[2].k === 'bigammo') assert.ok(o[2].n >= REWARD.bigAmmo[0] && o[2].n <= REWARD.bigAmmo[1]);
      else assert.equal(o[2].n, 1);
    }
    for (const x of o) seen.add(x.k);
  }
  assert.ok(Math.abs(thirds / N - REWARD.third) < 0.04, `第三個選項大約三成（${thirds / N}）`);
  for (let i = 0; i < 400; i++) for (const x of rollOffer(rng, true)) seen.add(x.k); // 0.90 精英的站（5.56 突擊步槍）
  for (const k of REWARD_KINDS) {
    if (k === 'splint') continue; // 1.12.0 拿掉夾板（火車模式不會骨折）
    assert.ok(seen.has(k), `${k} 抽得到`);
    assert.ok(REWARD_INFO[k]?.name, `${k} 有名字`);
  }
});

test('守住了：全隊燃料、木板直接加；活著的人有 2～3 個選項；死掉的人沒有選項、一半機率身上多一個繃帶', () => {
  const w = won();
  const [a, b] = w.players;
  b.dead = true;
  const f0 = w.zm.train.run.fuel;
  const w0 = w.zm.train.wood;
  stationWin(w);
  const T = w.zm.train;
  assert.equal(T.run.fuel, f0 + ROUTE.win.fuel);
  assert.equal(T.wood, w0 + ROUTE.win.wood);
  assert.equal(T.rewards[a.id].dead, false);
  assert.ok(T.rewards[a.id].opts.length >= 2);
  assert.equal(T.rewards[b.id].dead, true);
  assert.equal(T.rewards[b.id].opts.length, 0);
  assert.ok(w.events.some((e) => e.type === 'treward' && e.fuel === ROUTE.win.fuel && e.wood === ROUTE.win.wood));
  // 死掉的人：大約一半有繃帶（真的放進身上）
  let got = 0;
  const N = 300;
  for (let s = 1; s <= N; s++) {
    const x = won(s, 2);
    const d = x.players[1];
    d.dead = true;
    const before = count(d, 'med_bandage');
    stationWin(x);
    const r = x.zm.train.rewards[d.id];
    assert.equal(count(d, 'med_bandage'), before + (r.bandage ? 1 : 0));
    if (r.bandage) got++;
  }
  assert.ok(Math.abs(got / N - REWARD.deadBandage) < 0.1, `死掉的人一半機率有繃帶（${got / N}）`);
});

test('選獎勵：子彈照手上那把槍的口徑；全隊的木板、燃料加到全隊；道具放進背包；選過了、死了、亂送的不算；背包滿了放在腳邊', () => {
  const w = won();
  const [a, b] = w.players;
  stationWin(w);
  const T = w.zm.train;
  // 子彈
  T.rewards[a.id].opts = [{ k: 'ammo', n: 30 }, { k: 'wood', n: 2 }, { k: 'adrenaline', n: 1 }];
  const ammo0 = count(a, 'ammo_9mm');
  assert.equal(trainPick(w, a.id, 5), false, '沒有這個選項');
  assert.equal(trainPick(w, a.id, 'x'), false);
  assert.equal(trainPick(w, a.id, 0), true);
  assert.equal(count(a, 'ammo_9mm'), ammo0 + 30, '老舊手槍：9mm');
  assert.equal(trainPick(w, a.id, 1), false, '只能選一個');
  assert.equal(T.rewards[a.id].pick, 0);
  assert.ok(w.events.some((e) => e.type === 'tpick' && e.id === a.id && e.k === REWARD_KINDS.indexOf('ammo') && e.n === 30));
  // 全隊的木板、燃料
  T.rewards[b.id].opts = [{ k: 'ammo', n: 30 }, { k: 'wood', n: 2 }];
  const wood0 = T.wood;
  trainPick(w, b.id, 1);
  assert.equal(T.wood, wood0 + 2);
  assert.equal(T.run.wood, T.wood);
  const c = won(3);
  stationWin(c);
  const [ca, cb] = c.players;
  c.zm.train.rewards[ca.id].opts = [{ k: 'ammo', n: 30 }, { k: 'fuel', n: 1 }, { k: 'splint', n: 1 }];
  const fuel0 = c.zm.train.run.fuel;
  trainPick(c, ca.id, 1);
  assert.equal(c.zm.train.run.fuel, fuel0 + 1);
  // 道具
  c.zm.train.rewards[cb.id].opts = [{ k: 'ammo', n: 30 }, { k: 'bandage', n: 1 }, { k: 'adrenaline', n: 1 }];
  trainPick(c, cb.id, 2);
  assert.equal(count(cb, 'med_adrenaline'), 1);
  // 死掉的人、不在的人
  const d = won(4);
  d.players[1].dead = true;
  stationWin(d);
  assert.equal(trainPick(d, d.players[1].id, 0), false, '死掉的人沒得選');
  assert.equal(trainPick(d, 999, 0), false);
  // 背包滿了：放在腳邊的地上
  const e = won(6);
  stationWin(e);
  const ep = e.players[0];
  while (ep.inv.length < capacity(ep)) ep.inv.push({ uid: e.nextUid++, id: 'med_splint', n: 1 });
  e.zm.train.rewards[ep.id].opts = [{ k: 'ammo', n: 30 }, { k: 'bandage', n: 1 }, { k: 'firstaid', n: 1 }];
  const piles0 = e.containers.filter((k) => k.kind === 'pile').length;
  trainPick(e, ep.id, 2);
  assert.ok(ep.inv.length <= capacity(ep), '不會超過背包格數');
  const pile = e.containers.find((k) => k.kind === 'pile' && k.items.some((it) => it.id === 'med_firstaid'));
  assert.ok(pile && e.containers.filter((k) => k.kind === 'pile').length === piles0 + 1, '放在地上');
  assert.ok(e.events.some((x) => x.type === 'tpick' && x.ground === true));
});

test('開車的時候還沒選的自動拿子彈；選過的不會再拿；死掉的人不會拿', () => {
  const w = won(11, 3);
  const [a, b, c] = w.players;
  c.dead = true;
  stationWin(w);
  const T = w.zm.train;
  T.rewards[a.id].opts = [{ k: 'ammo', n: 25 }, { k: 'bandage', n: 1 }];
  T.rewards[b.id].opts = [{ k: 'ammo', n: 33 }, { k: 'bandage', n: 1 }];
  trainPick(w, a.id, 1);
  const [a0, b0, c0] = [count(a, 'ammo_9mm'), count(b, 'ammo_9mm'), count(c, 'ammo_9mm')];
  const ch = nextChoices(T.run)[0].node;
  for (const p of w.players) trainVote(w, p.id, ch);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart');
  assert.equal(count(a, 'ammo_9mm'), a0, 'A 選了繃帶，不會再拿子彈');
  assert.equal(count(b, 'ammo_9mm'), b0 + 33, 'B 沒選：自動拿子彈');
  assert.equal(count(c, 'ammo_9mm'), c0, '死掉的人沒有');
  assert.equal(T.rewards[b.id].pick, 0);
});

test('選到一半離開又回來：還沒選的獎勵跟著換到新的編號（照名字）', () => {
  const w = won(12, 2);
  const [a, b] = w.players;
  a.name = '阿明';
  b.name = '小華';
  stationWin(w);
  const r = w.zm.train.rewards[b.id];
  removePlayer(w, b.id);
  const b2 = addPlayer(w, { name: b.name });
  assert.notEqual(b2.id, b.id);
  assert.equal(w.zm.train.rewards[b2.id], r);
  assert.equal(w.zm.train.rewards[b.id], undefined);
  assert.equal(trainPick(w, b2.id, 0), true);
  assert.ok(w.zm.train.rewards[a.id], 'A 的不動');
  // 名字一樣的人還在：不會把他的拿走（單人測試的世界名字可能一樣）
  const x = won(13, 2);
  const [xa, xb] = x.players;
  xa.name = xb.name = '玩家';
  stationWin(x);
  const ra = x.zm.train.rewards[xa.id];
  removePlayer(x, xb.id);
  const xb2 = addPlayer(x, { name: '玩家' });
  assert.equal(x.zm.train.rewards[xa.id], ra, '還在的人的獎勵不動');
  assert.ok(x.zm.train.rewards[xb2.id]);
});

test('事件：tpick、treward 的欄位過得了檢查（亂送的拿掉）', () => {
  assert.deepEqual(sanitizeEvent({ type: 'tpick', id: 3, k: 1, n: 1, ground: true }), { type: 'tpick', id: 3, k: 1, n: 1, ground: true, auto: false });
  const bad = sanitizeEvent({ type: 'tpick', id: 3, k: 'x', n: 1, ground: 1 });
  assert.ok(!bad || (bad.k === 0 && bad.ground === false), '不認得的變成 0、不是 true 的變成 false');
  const tr = sanitizeEvent({ type: 'treward', fuel: 1, wood: 2, ammo: 30 });
  assert.equal(tr.ammo, undefined, '子彈不在 treward 裡了');
});

// ---------- 連線：選獎勵（pick）、畫面狀態送每個人的選項（tn[9]）、加入的人看得到 ----------
test('連線：房主送每個人的選項；加入的人選了（pick）房主照算；鏡像世界解得出來（亂送的夾掉）', () => {
  const CODE = '771771';
  const srv = new GameServer({ seed: 41, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    c.say(first);
    return c;
  };
  const join = (name) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room: TRAIN_MAP });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) srv.tick();
  };
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  tick();
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const w = room.world;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.train.phase = 'route';
  w.zm.state = 'calm';
  w.zm.train.station = { ...w.zm.train.station, type: 'horde' }; // 1.12.0 屍潮的站：撐過去照舊選卡
  stationWin(w);
  const pa = w.players.find((p) => p.name === 'A');
  const pb = w.players.find((p) => p.name === 'B');
  const offerB = w.zm.train.rewards[pb.id].opts;
  b.say({ t: 'pick', i: 0 });
  b.say({ t: 'pick', i: 1 }); // 第二次：不理
  b.say({ t: 'pick', i: 'z' }); // 亂送：不理（不算違規）
  tick();
  assert.equal(w.zm.train.rewards[pb.id].pick, 0);
  assert.equal(b.closed, false, '亂送的不算違規');
  for (const k of [a, b]) k.say({ t: 'p' });
  tick(2);
  const snap = b.last('s');
  const rows = snap.zm.tn[9];
  assert.equal(rows.length, 2);
  const rb = rows.find((r) => r[0] === pb.id);
  assert.equal(rb[3], 0, 'B 選了第一個');
  assert.deepEqual(rb[4], offerB.map((o) => [REWARD_KINDS.indexOf(o.k), o.n]));
  assert.equal(rows.find((r) => r[0] === pa.id)[3], -1, 'A 還沒選');
  // 加入的人（B）的鏡像世界
  const nc = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  nc.handle(b.inbox.find((m) => m.t === 'w'));
  nc.handle(snap);
  const T = nc.world.zm.train;
  assert.equal(T.phase, 'route');
  assert.equal(T.rewards[pb.id].pick, 0);
  assert.deepEqual(T.rewards[pb.id].opts, offerB);
  assert.equal(T.rewards[pa.id].pick, null);
  // 亂送的：種類不認得、選了不存在的那一個
  const bad = structuredClone(snap);
  bad.tick = snap.tick + 2;
  bad.zm.tn[9] = [[pa.id, 0, 0, 7, [[99, 5], [0, 30], [1, 1e9]]], 'x', [null]];
  nc.handle(bad);
  const r = nc.world.zm.train.rewards[pa.id];
  assert.deepEqual(r.opts, [{ k: 'ammo', n: 30 }, { k: 'bandage', n: 999 }]);
  assert.equal(r.pick, null);
  assert.equal(Object.keys(nc.world.zm.train.rewards).length, 1);
  srv.stop?.();
});

// ---------- 審查後 ----------
test('審查後：打完時倒地、後來死了 → 獎勵換成死掉的（一半機率繃帶）；倒地的時候不能選；開車時還倒著也算死掉的', () => {
  const w = won(21, 3);
  const [a, b, c] = w.players;
  b.downed = { t: 30, revive: 0 };
  c.downed = { t: 30, revive: 0 };
  stationWin(w);
  const T = w.zm.train;
  assert.equal(T.rewards[b.id].dead, false, '倒地的人打完的時候還有獎勵（可能被扶起來）');
  assert.equal(trainPick(w, b.id, 0), false, '倒地的時候不能選');
  // B 死了：下一步獎勵就換成死掉的
  b.downed = null;
  b.dead = true;
  stepWorldMulti(w, idle(w));
  assert.equal(T.rewards[b.id].dead, true);
  assert.equal(T.rewards[b.id].opts.length, 0);
  // C 開車的時候還倒著：換成死掉的（不會拿子彈）
  const c0 = count(c, 'ammo_9mm');
  const ch = nextChoices(T.run)[0].node;
  for (const p of w.players) trainVote(w, p.id, ch);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart');
  assert.equal(T.rewards[c.id].dead, true);
  assert.equal(count(c, 'ammo_9mm'), c0);
  assert.equal(T.rewards[a.id].pick, 0, 'A 自動拿子彈');
  assert.ok(w.events.some((e) => e.type === 'tpick' && e.id === a.id && e.auto === true));
});

test('審查後：開車了就不能自己選；開車倒數時才回來的人直接拿子彈；兩把槍都丟了拿最後開槍那把的子彈', () => {
  const w = won(22, 2);
  const [a, b] = w.players;
  a.name = '阿明';
  b.name = '小華';
  stationWin(w);
  const T = w.zm.train;
  removePlayer(w, b.id);
  const ch = nextChoices(T.run)[0].node;
  trainVote(w, a.id, ch);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart');
  assert.equal(trainPick(w, a.id, 1), false, '開車了不能再選');
  const b2 = addPlayer(w, { name: '小華' });
  stepWorldMulti(w, idle(w));
  assert.equal(T.rewards[b2.id].pick, 0, '回來就直接拿子彈');
  // 沒有槍
  const x = won(23, 2);
  const xp = x.players[0];
  xp.weapons = [null, null];
  stationWin(x);
  x.zm.train.rewards[xp.id].opts = [{ k: 'ammo', n: 30 }, { k: 'bandage', n: 1 }];
  xp.lastGun = 'shotgun_pump'; // 最後開槍的是霰彈槍
  const before = count(xp, 'ammo_12g');
  trainPick(x, xp.id, 0);
  assert.equal(count(xp, 'ammo_12g'), before + Math.round(30 * 0.27), '最後用的那把槍的子彈（0.90：12 號照比例少一點）');
  // 一槍都沒開過：老舊手槍的 9mm
  const y = won(24, 2);
  const yp = y.players[0];
  yp.weapons = [null, null];
  stationWin(y);
  y.zm.train.rewards[yp.id].opts = [{ k: 'ammo', n: 30 }, { k: 'bandage', n: 1 }];
  const y0 = count(yp, 'ammo_9mm');
  trainPick(y, yp.id, 0);
  assert.equal(count(yp, 'ammo_9mm'), y0 + 30);
});
