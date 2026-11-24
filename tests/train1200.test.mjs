import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { CULT, THUMAN, RAID_KINDS } from '../src/data/train.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS } from '../src/data/items.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, stationSeed, stationOf, trainVote, publicRun, cleanRun, fightOf, nextRun } from '../src/sim/trainrun.js';
import { optionOk } from '../src/sim/trainevent.js';
import { dealDamage } from '../src/sim/combat.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';

// 1.20.0 霧之教團（企劃書 25：獻上物資換霧的祝福／拒絕，之後來報復）、並排的火車（26：交易／比賽／搶他們）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
// 第 2 欄是某一種站的旅程
function runAt(type, extra = {}) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    // 第 2 欄起（照每一站的第一條連線走過去；精英要第 3 欄以後）
    const path = [0];
    for (let c = 1; c < m.cols.length - 1; c++) {
      const hit = m.links[c - 1][path[c - 1]].find(([j]) => m.cols[c][j].type === type);
      if (hit && c >= 2) return { ...newRun(seed), col: c, node: hit[0], path: [...path, hit[0]], station: c, mist: c - 3, ...extra };
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}
function eventWorld(id, players = 2) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = runAt('event');
  for (let k = 0; k < 500; k++) {
    const r = { ...run, parts: 60, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players, run: r });
    if (w.zm.train.event?.e === want) {
      for (const p of w.players) p.hp = p.maxHp = 1e6;
      return w;
    }
  }
  throw new Error('找不到');
}
const vote = (w, c) => {
  for (const p of w.players) trainVote(w, p.id, c);
  steps(w, 1);
};
const raiders = (w) => w.entities.filter((e) => e.traid && !e.dead && !e.despawn);
const comeOn = (w) => {
  for (let i = 0; i < SIM_HZ * 15 && !w.zm.train.raid?.on; i++) steps(w, 1);
};

test('兩群新的人類敵人：霧之教徒、別的車隊（火車模式撿得到的槍、沒有防彈衣）；連線送第幾種（新的加在後面）', () => {
  assert.deepEqual(RAID_KINDS, ['bandit', 'caravan', 'cult', 'crew']);
  for (const k of ['cult', 'crew']) {
    const g = THUMAN.groups[k];
    const def = ENEMIES[g.type];
    assert.ok(def.human && def.train);
    for (const id of Object.keys(def.weapons)) assert.ok(ITEMS[id], id);
    for (const [id] of THUMAN.loot[g.type].table) assert.ok(ITEMS[id], id);
  }
});

test('霧之教團：獻上物資（零件 −10、燃料 −1、霧追近一站）→ 霧的祝福：下一個有殭屍的站每一波少四成（用掉）', () => {
  const w = eventWorld('cult');
  const run = w.zm.train.run;
  const { parts, fuel, mist } = run;
  vote(w, 0);
  assert.equal(run.parts, parts - 10);
  assert.equal(run.fuel, Math.round((fuel - 1) * 10) / 10);
  assert.equal(run.mist, mist + 1);
  assert.equal(run.bless, true);
  // 跟著火車走（換站、加入的人）
  assert.equal(cleanRun(publicRun(run)).bless, true);
  // 下一個戰鬥站：少四成，用掉
  const r = runAt('fight', { bless: true });
  const plain = fightOf(r).count;
  const f = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
  const T = f.zm.train;
  assert.equal(T.fight.blessed, true);
  assert.deepEqual(T.fight.count, plain.map((c) => Math.max(1, Math.round(c * CULT.bless))));
  assert.equal(T.run.bless, false, '用掉了');
  assert.equal(publicRun(T.run).bless, false);
  // 沒有殭屍的站（休息站）不會用掉
  const rest = runAt('rest', { bless: true });
  const v = createWorld(stationSeed(rest), null, { map: TRAIN_MAP, players: 2, run: rest });
  assert.equal(v.zm.train.run.bless, true);
  assert.equal(nextRun({ zm: v.zm, entities: v.entities, players: v.players, map: v.map, byId: v.byId, containers: v.containers }).bless, true, '帶到下一站');
  // 零件不夠不能選
  const poor = eventWorld('cult');
  poor.zm.train.run.parts = 9;
  assert.equal(optionOk(poor.zm.train, 0), false);
});

test('霧之教團：拒絕 → 兩站以後的第一個戰鬥站，4 個教徒跟著第一波屍群來報復（兩種都倒下才算撐過這一波）', () => {
  const w = eventWorld('cult');
  const run = w.zm.train.run;
  vote(w, 1);
  assert.equal(run.cult, run.station + CULT.after);
  assert.equal(w.zm.train.phase, 'route', '現在什麼都沒發生');
  assert.equal(cleanRun(publicRun(run)).cult, run.cult);
  // 還沒到：不來
  const early = runAt('fight');
  early.cult = early.station + 1;
  const a = createWorld(stationSeed(early), null, { map: TRAIN_MAP, players: 2, run: early });
  assert.equal(a.zm.train.fight.raidMix, undefined);
  assert.equal(a.zm.train.run.cult, early.station + 1);
  // 不是戰鬥站（精英）：不來、不用掉
  const elite = runAt('elite');
  elite.cult = 1;
  assert.ok(elite, '找得到精英站');
  const e = createWorld(stationSeed(elite), null, { map: TRAIN_MAP, players: 2, run: elite });
  assert.equal(e.zm.train.fight.raidMix, undefined);
  assert.equal(e.zm.train.run.cult, 1);
  // 到了：跟著第一波來
  const due = runAt('fight');
  due.cult = due.station;
  const f = createWorld(stationSeed(due), null, { map: TRAIN_MAP, players: 2, run: due });
  const T = f.zm.train;
  for (const p of f.players) p.hp = p.maxHp = 1e6;
  assert.equal(T.fight.raidMix, 'cult');
  assert.equal(T.run.cult, -1, '用掉了（只來一次）');
  f.zm.state = 'pre';
  f.zm.timer = 0.05;
  f.events.length = 0;
  for (let i = 0; i < SIM_HZ && !T.raid?.on; i++) steps(f, 1);
  assert.equal(T.raid.mix, true);
  assert.equal(T.raid.k, 'cult');
  assert.ok(f.events.some((e) => e.type === 'traid' && e.mix === true && e.k === RAID_KINDS.indexOf('cult')));
  assert.equal(raiders(f).length, 4);
  assert.ok(raiders(f).every((e) => e.type === 'tcult'));
  assert.ok(f.zm.toSpawn > 0, '殭屍照樣來');
  // 殭屍都倒了、教徒還在：這一波還沒完
  for (let i = 0; i < SIM_HZ * 60 && f.zm.toSpawn > 0; i++) {
    steps(f, 1);
    for (const z of f.entities) if (z.horde && !z.dead) dealDamage(f, z, 1e6, f.players[0], TEST, { bleed: 0 });
  }
  steps(f, 2);
  for (const z of f.entities) if (z.horde && !z.dead) dealDamage(f, z, 1e6, f.players[0], TEST, { bleed: 0 });
  steps(f, 2);
  assert.equal(f.zm.state, 'active', '教徒還在');
  for (const e of raiders(f)) dealDamage(f, e, 1e6, f.players[0], TEST, { bleed: 0 });
  steps(f, 2);
  assert.notEqual(f.zm.state, 'active', '撐過第一波');
  assert.equal(f.containers.filter((c) => c.kind === 'corpse').length, 4);
});

test('霧之教團：趕走他們（現在就打 4 個教徒）', () => {
  const w = eventWorld('cult');
  vote(w, 2);
  comeOn(w);
  assert.equal(raiders(w).length, 4);
  assert.ok(raiders(w).every((e) => e.type === 'tcult'));
  assert.equal(w.zm.train.raid.mix, false);
  assert.equal(w.zm.train.run.cult ?? -1, -1, '不會再來報復');
});

test('並排的火車：做生意（零件 −15、燃料 +3）；比一比（一半贏、一半輸）；搶他們（4 個車隊的人，打完燃料 +3、零件 +15）', () => {
  const a = eventWorld('rival');
  a.zm.train.run.fuel = 2;
  const p0 = a.zm.train.run.parts;
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, p0 - 15);
  assert.equal(a.zm.train.run.fuel, 5);
  let won = 0;
  let lost = 0;
  for (let s = 0; s < 20 && (!won || !lost); s++) {
    const b = eventWorld('rival');
    b.zm.rng.float = ((r) => () => r)(s % 2 ? 0.9 : 0.1);
    const { parts, mist } = b.zm.train.run;
    vote(b, 1);
    if (b.zm.train.run.parts === parts + 20) won++;
    else if (b.zm.train.run.mist === mist + 1) lost++;
  }
  assert.ok(won && lost);
  const c = eventWorld('rival');
  const { parts, fuel } = c.zm.train.run;
  vote(c, 2);
  comeOn(c);
  assert.equal(raiders(c).length, 4);
  assert.ok(raiders(c).every((e) => e.type === 'tcrew'));
  for (const e of raiders(c)) dealDamage(c, e, 1e6, c.players[0], TEST, { bleed: 0 });
  steps(c, 2);
  assert.equal(c.zm.train.phase, 'route');
  assert.equal(c.zm.train.run.parts, parts + 15);
  assert.equal(c.zm.train.run.fuel, Math.min(c.zm.train.run.fuel, fuel + 3));
  assert.ok(c.zm.train.run.fuel > fuel);
});

test('連線：跟著屍群一起來（tn[25] 第 5 個）、事件的 mix；亂送的教團站數不算', () => {
  const run = runAt('fight');
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const tn = Array(26).fill(null);
  Object.assign(tn, { 0: 1, 1: 1, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 25: [2, 3, 4, 1, 1] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.deepEqual(c.world.zm.train.raid, { k: 'cult', left: 3, n: 4, on: true, mix: true });
  const ev = cleanEvents([{ type: 'traid', k: 2, n: 4, mix: true }], 64, 44);
  assert.equal(ev[0].mix, true);
  assert.equal(cleanRun({ ...publicRun(run), cult: 'x' }).cult, -1);
  assert.equal(cleanRun({ ...publicRun(run), cult: -7 }).cult, -1);
  assert.equal(cleanRun({ ...publicRun(run), bless: 1 }).bless, false);
  assert.ok(stationOf(run).type === 'fight');
});
