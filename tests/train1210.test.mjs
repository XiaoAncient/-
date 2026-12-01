import test from 'node:test';
import { FAC_IDS } from '../src/data/trainfaction.js';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { boilerMax, RAID_KINDS } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { ITEMS } from '../src/data/items.js';
import { PASS_IDS } from '../src/data/trainpass.js';
import { newRun, routeMap, stationSeed, trainVote } from '../src/sim/trainrun.js';
import { pickEvent, eventWeight, optionOk, applyFx } from '../src/sim/trainevent.js';
import { boardsAt } from '../src/sim/tiles.js';
import { dealDamage } from '../src/sim/combat.js';

// 1.21.0 事件：鐵軌、路況、天氣（企劃書 2、3、6、7、8、36、40、41）；每一段的比重；燃料不夠不能選

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
function eventRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, parts: 60, fuel: 8 };
  }
  return null;
}
export function eventWorld(id, extra = {}) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = eventRun();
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
const boardTotal = (w) => w.zm.windows.reduce((s, q) => s + Math.max(0, boardsAt(w.map.getBlock(q.x, q.y))), 0);
// 打完這一站的屍群（事件的）
function winFight(w) {
  for (let i = 0; i < SIM_HZ * 400 && w.zm.train.phase === 'fight'; i++) {
    steps(w, 1);
    if (w.zm.state === 'pre' || w.zm.state === 'break') w.zm.timer = Math.min(w.zm.timer, 0.05);
    for (const z of w.entities) if (z.horde && !z.dead) dealDamage(w, z, 1e6, w.players[0], TEST, { bleed: 0 });
  }
}

const FX = new Set(['aff', 'fuel', 'fuelHalf', 'wood', 'parts', 'tammo', 'mist', 'heal', 'hurt', 'ammo', 'item', 'fight', 'raid', 'chance', 'passenger', 'bless', 'cult', 'boiler', 'boards', 'turret', 'losePass', 'one', 'winUp', 'swapCar', 'car', 'turretUp', 'boilerUp', 'curse', 'boss', 'ot']); // 1.22.0、1.23.0 加的；1.24.0 ot：加班列車
test('每一個事件的資料都認得（效果、比重、要先有的、機率的提示）；id 不重複；最多 4 個選項', () => {
  const ids = new Set();
  for (const ev of TRAIN_EVENTS) {
    assert.ok(!ids.has(ev.id), ev.id);
    ids.add(ev.id);
    assert.ok(ev.title && ev.text, ev.id);
    assert.ok(ev.opts.length >= 2 && ev.opts.length <= 4, ev.id);
    if (ev.w) assert.ok(ev.w.length === 3 && ev.w.every((v) => v >= 0) && ev.w.some((v) => v > 0), ev.id);
    if (ev.cond) assert.ok(['pass', 'night', 'swap'].includes(ev.cond), ev.id);
    for (const o of ev.opts) {
      assert.ok(o.label && o.desc, ev.id);
      for (const k of Object.keys(o.req ?? {})) assert.ok(['parts', 'fuel'].includes(k), `${ev.id} req ${k}`);
      const all = o.fx.flatMap((f) => (f[0] === 'chance' ? [f, ...f[2], ...f[3]] : [f]));
      for (const f of all) assert.ok(FX.has(f[0]), `${ev.id} ${f[0]}`);
      for (const f of all) if (f[0] === 'item' || f[0] === 'one') assert.ok(ITEMS[f[1]], f[1]);
      for (const f of all) if (f[0] === 'raid') assert.ok(RAID_KINDS.includes(f[1]), f[1]);
      for (const f of all) if (f[0] === 'aff') assert.ok(FAC_IDS.includes(f[1]) && Number.isInteger(f[2]), `${ev.id} aff ${f[1]}`); // 1.37.0
      if (o.fr) assert.ok(FAC_IDS.includes(ev.fac), `${ev.id} 友好的選項要有陣營`);
      for (const f of all) if (f[0] === 'passenger' && f[1]) assert.ok(PASS_IDS.includes(f[1]), f[1]);
      if (o.fx.some((f) => f[0] === 'chance')) assert.equal(o.say?.length, 2, `${ev.id} 機率的兩種提示`);
    }
  }
  assert.ok(TRAIN_EVENTS.length >= 22 && TRAIN_EVENTS.length < 64, '連線送事件的編號（0～63）');
});

test('每一段的比重：林場多霧和大自然、市區多人、海港多鐵軌；照種子（房主、加入的人一樣）；遇過的不會再遇到', () => {
  const share = (seg, pred) => {
    let hit = 0;
    let n = 0;
    for (let s = 1; s <= 3000; s++) {
      const run = { ...newRun(s), seg };
      const e = pickEvent(s * 7 + 3, run);
      assert.equal(e, pickEvent(s * 7 + 3, run));
      n++;
      if (pred(TRAIN_EVENTS[e])) hit++;
    }
    return hit / n;
  };
  const nature = (e) => e.w?.[0] === 2;
  const people = (e) => e.w?.[1] === 2;
  const rail = (e) => e.w?.[2] === 2;
  assert.ok(share(1, nature) > share(2, nature) + 0.05, '林場多霧和大自然');
  assert.ok(share(2, people) > share(1, people) + 0.05, '市區多人');
  assert.ok(share(3, rail) > share(1, rail) + 0.05, '海港多鐵軌');
  for (let i = 0; i < TRAIN_EVENTS.length; i++) assert.ok(eventWeight(i, newRun(1)) > 0);
  // 遇過的不會再遇到
  const run = { ...newRun(3), evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== 5) };
  for (let s = 0; s < 50; s++) assert.equal(pickEvent(s, run), 5);
});

test('卡住的轉轍器：扳開（打一波）、花零件修（−12）、繞另一條線（燃料 −1、霧追近一站）', () => {
  const a = eventWorld('switch');
  vote(a, 0);
  assert.equal(a.zm.train.phase, 'fight');
  assert.equal(a.zm.train.waves, 1);
  const b = eventWorld('switch');
  const p0 = b.zm.train.run.parts;
  vote(b, 1);
  assert.equal(b.zm.train.run.parts, p0 - 12);
  const c = eventWorld('switch');
  const { fuel, mist } = c.zm.train.run;
  vote(c, 2);
  assert.equal(c.zm.train.run.fuel, fuel - 1);
  assert.equal(c.zm.train.run.mist, mist + 1);
});

test('斷橋：搶修（零件 −15，守兩波）；屍潮遷徙：衝過去打三波（這一站最多幾波就幾波），打完零件 +15', () => {
  const a = eventWorld('bridge');
  const p0 = a.zm.train.run.parts;
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, p0 - 15);
  assert.equal(a.zm.train.waves, 2);
  const m = eventWorld('migration');
  const p1 = m.zm.train.run.parts;
  vote(m, 1);
  assert.ok(m.zm.train.waves >= 2);
  winFight(m);
  assert.equal(m.zm.train.phase, 'route');
  assert.equal(m.zm.train.run.parts, p1 + 15);
});

test('淹水：慢慢過（燃料 −1.5，燃料不夠不能選）；硬衝一半沒事、一半鍋爐 −80、窗戶掉木板', () => {
  const a = eventWorld('flood');
  vote(a, 0);
  assert.equal(a.zm.train.run.fuel, 6.5);
  const poor = eventWorld('flood', { fuel: 1 });
  assert.equal(optionOk(poor.zm.train, 0), false, '燃料不夠');
  assert.equal(optionOk(poor.zm.train, 1), true);
  const bad = eventWorld('flood');
  const b0 = bad.zm.train.run.boiler;
  const k0 = boardTotal(bad);
  fixRng(bad, 0.9);
  vote(bad, 1);
  assert.equal(bad.zm.train.run.boiler, b0 - 80);
  assert.equal(boardTotal(bad), k0 - 4, '兩扇窗各掉兩片');
  assert.ok(bad.events.some((e) => e.type === 'zboard'));
  const ok = eventWorld('flood');
  fixRng(ok, 0.1);
  vote(ok, 1);
  assert.equal(ok.zm.train.run.boiler, b0);
});

test('電線：剪斷七成零件 +8、三成觸電；衝過去鍋爐 −50。暴雨：接雨水鍋爐 +100（修到滿為止）。雷擊：滅火大家 −20、讓它燒木板 −5', () => {
  const a = eventWorld('wires');
  const p0 = a.zm.train.run.parts;
  fixRng(a, 0.1);
  vote(a, 0);
  assert.equal(a.zm.train.run.parts, p0 + 8);
  const b = eventWorld('wires');
  fixRng(b, 0.9);
  vote(b, 0);
  assert.ok(b.players.every((p) => p.hp === 1000 - 25));
  const c = eventWorld('wires');
  const b0 = c.zm.train.run.boiler;
  vote(c, 1);
  assert.equal(c.zm.train.run.boiler, b0 - 50);
  const s = eventWorld('storm', { boiler: 100 });
  vote(s, 1);
  assert.equal(s.zm.train.run.boiler, 200);
  const full = eventWorld('storm');
  vote(full, 1);
  assert.equal(full.zm.train.run.boiler, boilerMax(full.zm.train.run), '修到滿為止');
  const l = eventWorld('lightning');
  vote(l, 0);
  assert.ok(l.players.every((p) => p.hp === 980));
  const m = eventWorld('lightning');
  const wood = m.zm.train.wood;
  const k0 = boardTotal(m);
  vote(m, 1);
  assert.equal(m.zm.train.wood, wood - 5);
  assert.ok(boardTotal(m) < k0);
});

test('鍋爐的效果扣不到 0；窗戶都沒木板了不會出錯', () => {
  const w = eventWorld('wires', { boiler: 30 });
  applyFx(w, [['boiler', -50]]);
  assert.equal(w.zm.train.run.boiler, 1);
  for (const q of w.zm.windows) w.map.setBlock(q.x, q.y, 32);
  applyFx(w, [['boards', 2, 3]]);
  assert.equal(boardTotal(w), 0);
});
