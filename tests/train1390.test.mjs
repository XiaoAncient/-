import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP } from '../src/data/train.js';
import { PASS_IDS } from '../src/data/trainpass.js';
import { TRAIN_EVENTS, QUARREL_EVENT } from '../src/data/trainevents.js';
import { FAC_IDS, AFF, affOf } from '../src/data/trainfaction.js';
import { routeMap, stationSeed, newRun, trainVote } from '../src/sim/trainrun.js';
import { eventDef, optionOk } from '../src/sim/trainevent.js';
import { quarrelDef } from '../src/sim/trainquarrel.js';
import { allyHelp, allyBye } from '../src/sim/trainfaction.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { cleanEvents } from '../src/net/events.js';

// 1.39.0 乘客陣營（第 11 批的第三步）：吵架、敵對的看到就打、盟友幫忙守一波

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  const ev = [];
  for (let i = 0; i < n; i++) {
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
};
const tidx = (id) => PASS_IDS.indexOf(id);
const affArr = (o) => FAC_IDS.map((f) => o[f] ?? 0);
function fightRun(seed0 = 1, extra = {}) {
  for (let seed = seed0; seed < 4000; seed++) {
    const m = routeMap(seed);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
const pair = (a, b) => [{ t: tidx(a), dest: 9 }, { t: tidx(b), dest: 9 }];

test('吵架：兩個不同陣營的乘客五成會吵；同一個陣營不吵；有搗蛋乘客一定吵', () => {
  let n = 0;
  let q = 0;
  for (let s = 1; n < 60; s++) {
    const run = fightRun(s, { pass: pair('doctor', 'tech') }); // 避難所、鐵道工會
    s = run.seed;
    n++;
    const w = worldOf(run);
    steps(w, 1);
    if (w.zm.train.event?.e === QUARREL_EVENT) q++;
  }
  assert.ok(q / n > 0.3 && q / n < 0.7, `${q}/${n}`);
  for (let s = 1, k = 0; k < 20; s++, k++) {
    const run = fightRun(s, { pass: pair('tech', 'stoker') }); // 都是鐵道工會
    s = run.seed;
    const w = worldOf(run);
    steps(w, 1);
    assert.notEqual(w.zm.train.event?.e, QUARREL_EVENT, '同一個陣營');
  }
  for (let s = 1, k = 0; k < 10; s++, k++) {
    const run = fightRun(s, { pass: pair('tech', 'karen') });
    s = run.seed;
    const w = worldOf(run);
    const ev = steps(w, 1);
    assert.equal(w.zm.train.event?.e, QUARREL_EVENT, '有搗蛋乘客一定吵');
    assert.ok(ev.some((e) => e.type === 'tpsay'), '吵的人說話');
  }
});

test('吵架投票：挺 A（A 的陣營 +15、B −15、B 一半的機會提早下車拿一半的報酬）；調解花零件；投完回到戰鬥的倒數', () => {
  let left = 0;
  let stay = 0;
  for (let s = 1; left + stay < 30; s++) {
    const run = fightRun(s, { pass: pair('doctor', 'tech'), parts: 0 });
    s = run.seed;
    const w = worldOf(run);
    steps(w, 1);
    const T = w.zm.train;
    if (T.event?.e !== QUARREL_EVENT) continue;
    const def = eventDef(T);
    assert.equal(def.title, '乘客吵架');
    assert.equal(def.opts.length, 3);
    const [a, b] = T.event.pick;
    const p = w.players[0];
    assert.equal(optionOk(T, 2), false, '零件不夠：調解不行');
    assert.ok(trainVote(w, p.id, 0));
    const ev = steps(w, 2);
    assert.equal(T.phase, 'fight', '回到戰鬥');
    assert.equal(T.event, null);
    const facA = PASS_IDS[a] === 'doctor' ? 'shelter' : 'rail';
    const facB = facA === 'shelter' ? 'rail' : 'shelter';
    assert.equal(affOf(T.run, facA), AFF.quarrel.side);
    assert.equal(affOf(T.run, facB), -AFF.quarrel.side);
    const end = ev.find((e) => e.type === 'tquarrelEnd');
    assert.ok(end);
    const bAlive = w.entities.some((e) => e.tpass && e.tpass.t === b);
    if (end.off >= 0) {
      left++;
      assert.equal(end.off, b);
      assert.ok(!bAlive, 'B 下車了');
      assert.ok(ev.some((e) => e.type === 'tpassoff' && e.half));
    } else {
      stay++;
      assert.ok(bAlive);
    }
  }
  assert.ok(left > 5 && stay > 5, `下車 ${left}、留下 ${stay}`);
  // 調解
  for (let s = 1; ; s++) {
    const run = fightRun(s, { pass: pair('doctor', 'tech'), parts: 40 });
    s = run.seed;
    const w = worldOf(run);
    steps(w, 1);
    if (w.zm.train.event?.e !== QUARREL_EVENT) continue;
    trainVote(w, w.players[0].id, 2);
    steps(w, 2);
    assert.equal(w.zm.train.run.parts, 40 - AFF.quarrel.mediate);
    assert.deepEqual(w.zm.train.run.aff ?? [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]);
    assert.equal(w.entities.filter((e) => e.tpass && !e.dead).length, 2);
    break;
  }
  // 搗蛋乘客趕不走
  const run = fightRun(1, { pass: pair('tech', 'karen') });
  const w = worldOf(run);
  steps(w, 1);
  trainVote(w, w.players[0].id, 0);
  steps(w, 2);
  assert.ok(w.entities.some((e) => e.tpass && PASS_IDS[e.tpass.t] === 'karen'), '奧客還在');
  assert.match(quarrelDef([tidx('tech'), tidx('karen')]).opts[0].desc, /趕不走/);
});

test('敵對的陣營：一看到你們就開打（事件只能選要打的選項）', () => {
  const k = TRAIN_EVENTS.findIndex((e) => e.id === 'caravan');
  const run = fightRun(1, { aff: affArr({ caravan: -60 }), parts: 100 });
  const w = worldOf(run);
  Object.assign(w.zm.train, { phase: 'event', event: { e: k } });
  const ev = TRAIN_EVENTS[k];
  ev.opts.forEach((o, i) => assert.equal(optionOk(w.zm.train, i), o.fx.some((f) => f[0] === 'raid'), o.label));
  // 沒有要打的選項的事件：照常（避難所的流浪醫生）
  const d = TRAIN_EVENTS.findIndex((e) => e.id === 'doctor');
  const w2 = worldOf(fightRun(1, { aff: affArr({ shelter: -60 }), parts: 100 }));
  Object.assign(w2.zm.train, { phase: 'event', event: { e: d } });
  assert.equal(optionOk(w2.zm.train, 0), true);
});

test('盟友幫忙守最後一波：每個盟友陣營派兩個人上車開槍（打不到）；打完就下車', () => {
  const run = fightRun(1, { aff: affArr({ militia: 60, rail: 55 }) });
  const w = worldOf(run);
  steps(w, 1);
  assert.equal(allyHelp(w), 2);
  const helpers = w.entities.filter((e) => e.tally);
  assert.equal(helpers.length, 4);
  for (const h of helpers) assert.ok(!w.map.isSolid(Math.floor(h.x), Math.floor(h.y)));
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], 24.5, TOP + 2.5);
  Object.assign(z, { zstate: 'in', frozen: true, hp: 1e6, maxHp: 1e6 });
  const ev = steps(w, 30 * 2);
  assert.ok(z.hp < 1e6, '開槍打殭屍');
  assert.ok(ev.some((e) => e.type === 'muzzle' && helpers.some((h) => h.id === e.id)));
  dealDamage(w, helpers[0], 500, w.players[0], WEAPONS.pistol_old, {});
  assert.equal(helpers[0].hp, 999, '打不到');
  allyBye(w);
  assert.equal(w.entities.filter((e) => e.tally).length, 0);
  // 不是盟友：不來
  const w2 = worldOf(fightRun(1, { aff: affArr({ militia: 45 }) }));
  assert.equal(allyHelp(w2), 0);
  // 真的打到最後一波：自己來
  const r3 = fightRun(1, { aff: affArr({ shelter: 70 }) });
  const v = worldOf(r3);
  const T = v.zm.train;
  T.waves = 1;
  v.zm.timer = 0.01;
  const e3 = steps(v, 3);
  assert.ok(e3.some((e) => e.type === 'tallyhelp' && e.f === FAC_IDS.indexOf('shelter')));
  assert.equal(v.entities.filter((e) => e.tally).length, 2);
});

test('連線：吵架、盟友的事件照格式檢查', () => {
  const c = cleanEvents([{ type: 'tquarrel', a: 1, b: 16 }, { type: 'tquarrelEnd', c: 0, a: 1, b: 16, off: -1 }, { type: 'tallyhelp', f: 2 }, { type: 'tallybye' }, { type: 'tpassoff', pt: 1, n: 2, half: true }], 100, 100);
  assert.equal(c.length, 5);
  assert.equal(c[1].off, -1);
  assert.equal(c[4].half, true);
});
