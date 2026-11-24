import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { boilerMax, DEPOT } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, stationSeed, stationOf, trainVote, nextRun } from '../src/sim/trainrun.js';
import { pickEvent, eventCond, swapPair } from '../src/sim/trainevent.js';
import { dealDamage } from '../src/sim/combat.js';
import { cleanEvents } from '../src/net/events.js';

// 1.22.0 事件：車上、人（企劃書 10、11、12、14、15、16、20、21、22、24）；有條件才遇到的（乘客、晚上、加掛車廂）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
// 第 col 欄的事件站（night：要晚上的）
function eventRun(night = false) {
  for (let seed = 1; seed < 2000; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length - 1; c++) {
      const hit = m.links[c - 1][path[c - 1]].find(([j]) => m.cols[c][j].type === 'event');
      if (hit && c >= 2) {
        const run = { ...newRun(seed), col: c, node: hit[0], path: [...path, hit[0]], station: c, mist: c - 3, parts: 60, fuel: 8 };
        if (Boolean(stationOf(run).night) === night) return run;
      }
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}
function eventWorld(id, extra = {}, night = false) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = eventRun(night);
  for (let k = 0; k < 800; k++) {
    const r = { ...run, ...extra, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
    if (w.zm.train.event?.e === want) {
      for (const p of w.players) p.hp = p.maxHp = 1000;
      return w;
    }
  }
  throw new Error(`找不到 ${id}`);
}
const vote = (w, c) => {
  for (const p of w.players) trainVote(w, p.id, c);
  steps(w, 1);
};
const fixRng = (w, r) => (w.zm.rng.float = () => r);
const aboard = (w) => w.entities.filter((o) => o.tpass && !o.dead && o.tpass.s === 'aboard').length;
const PASS1 = { pass: [{ t: 1, dest: 9 }] };
function winFight(w) {
  for (let i = 0; i < SIM_HZ * 300 && w.zm.train.phase === 'fight'; i++) {
    steps(w, 1);
    if (w.zm.state === 'pre' || w.zm.state === 'break') w.zm.timer = Math.min(w.zm.timer, 0.05);
    for (const z of w.entities) if (z.horde && !z.dead) dealDamage(w, z, 1e6, w.players[0], TEST, { bleed: 0 });
  }
}

test('有條件的事件：車上有乘客才有「被咬的乘客」、晚上才有「半夜的敲門聲」、有加掛車廂（倉庫以外）才有「另一列火車的車長」', () => {
  const idx = (id) => TRAIN_EVENTS.findIndex((e) => e.id === id);
  const base = newRun(3);
  assert.equal(eventCond(idx('bitten'), base), false);
  assert.equal(eventCond(idx('bitten'), { ...base, ...PASS1 }), true);
  assert.equal(eventCond(idx('knock'), eventRun(false)), false);
  assert.equal(eventCond(idx('knock'), eventRun(true)), true);
  assert.equal(eventCond(idx('conductor'), base), false);
  assert.equal(eventCond(idx('conductor'), { ...base, cars: ['store'] }), false, '倉庫車廂不換');
  assert.equal(eventCond(idx('conductor'), { ...base, cars: ['med'] }), true);
  assert.equal(eventCond(idx('conductor'), { ...base, cars: ['med', 'look', 'armor'] }), false, '沒有別種可以換');
  // 挑事件：條件不對的不會出現
  for (let s = 0; s < 400; s++) {
    const e = TRAIN_EVENTS[pickEvent(s, base)].id;
    assert.ok(!['bitten', 'conductor'].includes(e), e);
  }
  let seen = 0;
  for (let s = 0; s < 400; s++) if (TRAIN_EVENTS[pickEvent(s, { ...base, ...PASS1 })].id === 'bitten') seen++;
  assert.ok(seen > 0);
  // 換車廂：倉庫車廂不換，換成沒掛過的
  for (let r = 0; r < 1; r += 0.07) {
    const [i, t] = swapPair(['store', 'med'], r);
    assert.equal(i, 1);
    assert.ok(['look', 'armor'].includes(t));
  }
});

test('偷渡客：讓他留下（七成多一個乘客、三成一波屍群）；搜身（零件 +6、每人 10 發子彈）', () => {
  const a = eventWorld('stowaway');
  fixRng(a, 0.1);
  vote(a, 0);
  assert.equal(aboard(a), 1);
  assert.equal(a.zm.train.phase, 'route');
  const b = eventWorld('stowaway');
  fixRng(b, 0.9);
  vote(b, 0);
  assert.equal(b.zm.train.phase, 'fight');
  const c = eventWorld('stowaway');
  const p0 = c.zm.train.run.parts;
  const ammo0 = c.players.map((p) => count(p, 'ammo_9mm'));
  vote(c, 1);
  assert.equal(c.zm.train.run.parts, p0 + 6);
  assert.ok(c.players.every((p, i) => count(p, 'ammo_9mm') === ammo0[i] + 10));
});

test('被咬的乘客：請他下車（少一個乘客，留下子彈、零件）；隔離：屍變的話先少一個乘客再打一波；用藥救他（零件 −15）', () => {
  const a = eventWorld('bitten', PASS1);
  assert.equal(aboard(a), 1);
  const p0 = a.zm.train.run.parts;
  a.events.length = 0;
  vote(a, 1);
  assert.equal(aboard(a), 0);
  assert.equal(a.zm.train.run.parts, p0 + 5);
  assert.ok(a.events.some((e) => e.type === 'tpassGone' && e.t === 1));
  assert.equal(nextRun(a).pass.length, 0, '下一站也沒有');
  const b = eventWorld('bitten', PASS1);
  fixRng(b, 0.9);
  vote(b, 0);
  assert.equal(b.zm.train.phase, 'fight');
  assert.equal(aboard(b), 0, '屍變的時候就沒了（不是打完才少）');
  const c = eventWorld('bitten', PASS1);
  fixRng(c, 0.1);
  vote(c, 0);
  assert.equal(aboard(c), 1, '撐過去了');
  const d = eventWorld('bitten', PASS1);
  const p1 = d.zm.train.run.parts;
  vote(d, 2);
  assert.equal(d.zm.train.run.parts, p1 - 15);
  assert.equal(aboard(d), 1);
  assert.equal(cleanEvents([{ type: 'tpassGone', t: 2 }, { type: 'tswap', a: 1, b: 3 }], 64, 44).length, 2);
});

test('車頂的腳步聲（爬上去打一波，打完零件 +8；往上開槍木板 −3）、半夜的敲門聲（一半乘客、一半屍群）、老鼠', () => {
  const a = eventWorld('roofsteps');
  const p0 = a.zm.train.run.parts;
  vote(a, 0);
  assert.equal(a.zm.train.phase, 'fight');
  winFight(a);
  assert.equal(a.zm.train.run.parts, p0 + 8);
  const b = eventWorld('roofsteps');
  const wood = b.zm.train.wood;
  vote(b, 1);
  assert.equal(b.zm.train.wood, wood - 3);
  const k = eventWorld('knock', {}, true);
  fixRng(k, 0.1);
  vote(k, 0);
  assert.equal(aboard(k), 1);
  const r = eventWorld('rats');
  const p1 = r.zm.train.run.parts;
  vote(r, 0);
  assert.equal(r.zm.train.run.parts, p1 - 8);
  const r2 = eventWorld('rats');
  const { parts, mist } = r2.zm.train.run;
  vote(r2, 1);
  assert.equal(r2.zm.train.run.parts, parts + 6);
  assert.equal(r2.zm.train.run.mist, mist + 1);
  assert.ok(r2.players.every((p) => count(p, 'med_bandage') >= 3));
});

test('收音機：照座標去找（霧追近一站；六成乘客、零件 +10，四成搶匪的陷阱）', () => {
  const a = eventWorld('radio');
  const { parts, mist } = a.zm.train.run;
  fixRng(a, 0.1);
  vote(a, 0);
  assert.equal(a.zm.train.run.mist, mist + 1);
  assert.equal(a.zm.train.run.parts, parts + 10);
  assert.equal(aboard(a), 1);
  const b = eventWorld('radio');
  fixRng(b, 0.9);
  vote(b, 0);
  assert.equal(b.zm.train.phase, 'fight');
  assert.equal(b.zm.train.raid?.k, 'bandit');
});

test('受傷的軍人：救他（零件 −10，砲塔彈藥 +2、子彈）；拿他的槍（同一個人拿到步槍和 30 發）', () => {
  const a = eventWorld('soldier');
  const { parts, tammo } = a.zm.train.run;
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, parts - 10);
  assert.equal(a.zm.train.run.tammo, tammo + 2);
  for (let k = 0; k < 4; k++) {
    const b = eventWorld('soldier');
    let turn = k;
    b.zm.rng.int = (lo, hi) => lo + (turn++ % (hi - lo + 1)); // 每抽一次換下一個人：分開抽的話會分給兩個人
    vote(b, 1);
    const who = b.players.filter((p) => p.inv.some((it) => it.id === 'rifle_556') || p.weapons.some((g) => g?.id === 'rifle_556'));
    assert.equal(who.length, 1, '一個人');
    assert.equal(count(who[0], 'ammo_556'), 30, '子彈也給同一個人');
  }
});

test('撿破爛的小孩（跟他去：霧追近一站、零件 +15、木板 +4、砲塔彈藥 +1）；另一列火車的車長（換一節，下一段路才掛上）；老工程師（鍋爐修好、兩扇窗升一級）', () => {
  const a = eventWorld('scavkid');
  const { parts, mist, tammo } = a.zm.train.run;
  const wood = a.zm.train.wood;
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, parts + 15);
  assert.equal(a.zm.train.run.mist, mist + 1);
  assert.equal(a.zm.train.run.tammo, tammo + 1);
  assert.equal(a.zm.train.wood, wood + 4);
  const c = eventWorld('conductor', { cars: ['store', 'med'] });
  const lay = c.zm.train.lay.cars.map((q) => q.type).join();
  c.events.length = 0;
  vote(c, 0);
  const cars = c.zm.train.run.cars;
  assert.equal(cars[0], 'store', '倉庫車廂不換');
  assert.ok(['look', 'armor'].includes(cars[1]), cars[1]);
  assert.equal(c.zm.train.lay.cars.map((q) => q.type).join(), lay, '這一站的火車不變');
  assert.ok(c.events.some((e) => e.type === 'tswap'));
  assert.deepEqual(nextRun(c).cars, cars, '下一段路掛的是換過的');
  const e = eventWorld('engineer', { boiler: 50, winLv: [] });
  vote(e, 0);
  assert.equal(e.zm.train.run.boiler, boilerMax(e.zm.train.run));
  assert.equal(e.zm.train.run.winLv.filter((v) => v === 1).length, 2);
  // 都是鋼板了：不會超過
  const f = eventWorld('engineer', { winLv: Array(24).fill(DEPOT.win.tear.length - 1) });
  vote(f, 0);
  assert.ok(f.zm.train.run.winLv.every((v) => v <= DEPOT.win.tear.length - 1));
});
