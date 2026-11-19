import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TM, ROUTE, TTURRET } from '../src/data/train.js';
import { START_EVENT, START_BONUS } from '../src/data/trainevents.js';
import { newRun, trainIntroStart, trainIntroDone, trainVote, nextChoices } from '../src/sim/trainrun.js';
import { startBonusPick, startBonusVote, eventDef } from '../src/sim/trainevent.js';
import { trainTurret } from '../src/sim/trainbuild.js';
import { PASS_IDS } from '../src/data/trainpass.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.95 出發準備：新的一趟第一站，玩法介紹看完、第一波之前，大家投票選一個出發獎勵（三選一，照種子抽）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const count = (p, id) => [...p.inv, ...p.weapons.filter(Boolean)].filter((it) => it.id === id).reduce((s, it) => s + (it.n ?? 1), 0);

test('抽三個（不重複、照種子：房主、加入的人一樣）', () => {
  const seen = new Set();
  for (let s = 1; s < 200; s++) {
    const a = startBonusPick(s);
    assert.equal(a.length, START_BONUS.pick);
    assert.equal(new Set(a).size, a.length);
    assert.ok(a.every((i) => i >= 0 && i < START_BONUS.pool.length));
    assert.deepEqual(a, startBonusPick(s));
    for (const i of a) seen.add(i);
  }
  assert.equal(seen.size, START_BONUS.pool.length, '每一種都抽得到');
});

test('玩法介紹看完：大家投票選出發獎勵（投的時候第一波不倒數）；選完才開始第一波倒數；不是第一站沒有', () => {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  const T = w.zm.train;
  const [a, b] = w.players;
  trainIntroStart(w);
  trainIntroDone(w, a.id);
  trainIntroDone(w, b.id);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'event');
  assert.equal(T.event.e, START_EVENT);
  assert.deepEqual(T.event.pick, startBonusPick(T.run.seed));
  assert.equal(eventDef(T).opts.length, 3);
  const timer = w.zm.timer;
  for (let i = 0; i < 300; i++) stepWorldMulti(w, idle(w));
  assert.equal(w.zm.timer, timer, '投票的時候第一波不倒數');
  assert.equal(w.zm.state, 'pre');
  assert.equal(trainVote(w, a.id, 0), true);
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'event', '還有人沒投');
  trainVote(w, b.id, 0);
  w.events.length = 0;
  stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'fight');
  assert.equal(T.event, null);
  assert.ok(Math.abs(w.zm.timer - (TM.first - 1 / 60)) < 0.05, '開始第一波倒數');
  const ev = w.events.find((e) => e.type === 'tevent');
  assert.equal(ev.e, START_EVENT);
  assert.equal(ev.c, T.run.seed !== undefined ? startBonusPick(T.run.seed)[0] : 0, '送的是獎勵的編號');
  assert.ok(!(T.run.evs ?? []).includes(START_EVENT), '不算遇過的事件');
  // 不是第一站：沒有
  const run = newRun(7);
  run.station = 3;
  const v = createWorld(9, null, { map: TRAIN_MAP, players: 2, run });
  assert.equal(startBonusVote(v), false);
});

test('每一種出發獎勵都有用：砲塔、燃料、零件、霰彈槍、急救包、鐵路技師', () => {
  START_BONUS.pool.forEach((opt, k) => {
    // 找一趟抽得到這一種的
    let seed = 1;
    while (!startBonusPick(seed).includes(k)) seed++;
    const run = newRun(seed);
    const w = createWorld(seed, null, { map: TRAIN_MAP, players: 2, run });
    const T = w.zm.train;
    const fuel = T.run.fuel;
    const parts = T.run.parts;
    startBonusVote(w);
    const c = T.event.pick.indexOf(k);
    for (const p of w.players) trainVote(w, p.id, c);
    stepWorldMulti(w, idle(w));
    assert.equal(T.phase, 'fight', opt.label);
    const kind = opt.fx[0][0];
    if (kind === 'turret') {
      const t = trainTurret(w);
      assert.ok(t, '平車上有砲塔');
      assert.equal(t.ammo, TTURRET.box);
    }
    if (kind === 'fuel') assert.equal(T.run.fuel, Math.min(ROUTE.fuelCap, fuel + 4));
    if (kind === 'parts') assert.equal(T.run.parts, parts + 25);
    if (kind === 'item') {
      for (const [, id, n] of opt.fx) for (const p of w.players) assert.ok(count(p, id) >= n, `${p.name} 有 ${id}`);
    }
    if (kind === 'passenger') {
      const q = w.entities.filter((e) => e.tpass && !e.dead && e.tpass.s === 'aboard');
      assert.equal(q.length, 1);
      assert.equal(q[0].tpass.t, PASS_IDS.indexOf('tech'));
      assert.equal(q[0].tpass.dest, 3);
    }
  });
});

test('連線（伺服器的房間）：兩個人看完介紹，大家都看得到出發獎勵的三個選項、投得到票；選完開始第一波倒數', () => {
  const CODE = '950950';
  const srv = new GameServer({ seed: 53, code: CODE });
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
  a.say({ t: 'intro' });
  b.say({ t: 'intro' });
  srv.tick();
  srv.tick();
  assert.equal(w.zm.train.phase, 'event');
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const MT = mir.world.zm.train;
  assert.equal(MT.phase, 'event');
  assert.equal(MT.event?.e, START_EVENT, '加入的人知道是出發獎勵');
  assert.deepEqual(MT.event.pick, w.zm.train.event.pick, '選項一樣');
  assert.equal(eventDef(MT).opts.length, 3);
  a.say({ t: 'vote', c: 1 });
  b.say({ t: 'vote', c: 1 });
  srv.tick();
  srv.tick();
  assert.equal(w.zm.train.phase, 'fight');
  assert.equal(w.zm.state, 'pre');
  for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  assert.equal(mir.world.zm.train.event, null, '選完了：加入的人那邊也沒有了');
  const evs = cleanEvents([{ type: 'tevent', e: START_EVENT, c: 4, r: 0, u: true }], 100, 100);
  assert.equal(evs[0].e, START_EVENT);
  srv.stop?.();
  assert.ok(nextChoices);
});

import { applyFx } from '../src/sim/trainevent.js';
test('事件說的「每人幾發子彈」「每人一個東西」真的拿得到（0.82 起就沒作用：扣血那一行吃掉了後面的 else）', () => {
  const w = createWorld(3, null, { map: TRAIN_MAP, players: 2, run: newRun(3) });
  const ammo = (p) => p.inv.filter((it) => it.id.startsWith('ammo_')).reduce((s, it) => s + it.n, 0);
  const before = w.players.map(ammo);
  const band = w.players.map((p) => count(p, 'med_bandage'));
  applyFx(w, [['hurt', 5], ['ammo', 15], ['item', 'med_bandage']]);
  w.players.forEach((p, i) => {
    assert.equal(ammo(p), before[i] + 15, '每人 15 發');
    assert.equal(count(p, 'med_bandage'), band[i] + 1, '每人一個繃帶');
  });
});
