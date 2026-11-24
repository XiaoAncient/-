import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { DRIVE, TDROP_KINDS } from '../src/data/train.js';
import { DRIVE_EV, DRIVE_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, nextChoices, nextWorldRun, stationSeed, trainVote } from '../src/sim/trainrun.js';
import { legEvent, legSecs, gearOf, secAt } from '../src/sim/traindrive.js';
import { spawnHordeAt, updateZombieMode } from '../src/sim/zombies.js';
import { inTrain } from '../src/sim/trainloot.js';
import { dealDamage } from '../src/sim/combat.js';

// 1.13.1 開車這一批（1.10.0～1.13.0）審查找到的

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
function driveWorld(gear = 1, players = 2, seed = 9) {
  const st = createWorld(seed, null, { map: TRAIN_MAP, players, run: newRun(seed) });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  run.drive.gear = gear;
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
  const T = w.zm.train;
  T.drive.secs = [];
  T.drive.spawnT = 999;
  return { w, T };
}
const evId = (id) => DRIVE_EVENTS.findIndex((q) => q.id === id);

test('審查：事件跳出來的地方前面留一段路投票（中速 8 秒；不會投到一半進隧道、長橋或到站）；兩成的機率差不多', () => {
  for (const dist of [220, 330, 440, 616]) {
    const room = Math.min(0.3, (DRIVE_EV.room * DRIVE.gears[DRIVE.start].speed) / dist);
    let n = 0;
    const N = 3000;
    for (let s = 1; s <= N; s++) {
      const secs = legSecs(s, 2, 3, 1, 0);
      const E = legEvent(s, 2, 3, 1, 0, false, secs, dist);
      if (!E) continue;
      n++;
      const next = Math.min(1, ...secs.filter((q) => q.a > E.at).map((q) => q.a));
      assert.ok(next - E.at >= room - 1e-3, `${dist} ${E.at} ${JSON.stringify(secs)}`);
      for (const q of secs) assert.ok(E.at < q.a - 0.02 || E.at >= q.b + 0.02);
    }
    assert.ok(n / N > DRIVE_EV.chance - (dist < 300 ? 0.06 : 0.03), `${dist}: ${n / N}`);
  }
});

test('審查：開得快、跳出來沒多久就到站：到站之前投完（沒投：照樣撞過去扣鍋爐）；投停車：停完才到站', () => {
  // 沒投、快速：到站之前就決定不停（扣鍋爐），不會整個事件不見
  const { w, T } = driveWorld(2);
  const b0 = T.run.boiler;
  T.drive.ev = { e: evId('tree'), at: 0.9 };
  T.drive.done = T.drive.dist * 0.901;
  steps(w, 1);
  assert.equal(T.drive.evOpen, true);
  assert.ok(T.timer < DRIVE_EV.vote && T.timer <= (T.drive.dist - T.drive.done) / 8 + 0.01, `投票的時間縮短 ${T.timer}`);
  let decided = null;
  for (let i = 0; i < SIM_HZ * 20 && T.phase === 'drive'; i++) {
    steps(w, 1);
    if (decided === null && T.drive.evc >= 0) decided = T.drive.done / T.drive.dist;
  }
  assert.equal(T.phase, 'done', '到站了');
  assert.ok(decided !== null && decided < 1, '到站之前決定');
  assert.equal(T.drive.evc, 1);
  assert.equal(T.run.boiler, b0 - 60, '撞過去');
  // 大家投停車：停在站前面，停完拿到燃料才到站
  const s = driveWorld(2);
  s.T.run.fuel = 1;
  s.T.drive.ev = { e: evId('coal'), at: 0.9 };
  s.T.drive.done = s.T.drive.dist * 0.901;
  steps(s.w, 1);
  for (const p of s.w.players) trainVote(s.w, p.id, 0);
  steps(s.w, 1);
  assert.ok(s.T.drive.halt > 0);
  steps(s.w, SIM_HZ * 5);
  assert.equal(s.T.phase, 'drive', '停車的時候不會到站');
  for (let i = 0; i < SIM_HZ * 20 && s.T.phase === 'drive'; i++) steps(s.w, 1);
  assert.equal(s.T.phase, 'done');
  assert.ok(s.T.run.fuel > 3, `${s.T.run.fuel}`);
  // 保險：停車的時候已經開到了（照理不會）也等停完才到站
  const q = driveWorld(1);
  Object.assign(q.T.drive, { ev: { e: evId('coal'), at: 0.3 }, evc: 0, halt: 3, done: q.T.drive.dist });
  steps(q.w, SIM_HZ);
  assert.equal(q.T.phase, 'drive');
  steps(q.w, SIM_HZ * 3);
  assert.equal(q.T.phase, 'done');
});

test('審查：前面快到隧道：進隧道之前投完（停車也停在隧道外面）', () => {
  for (const vote of [null, 0]) {
    const { w, T } = driveWorld(2);
    T.drive.secs = [{ k: 'tunnel', a: 0.5, b: 0.7 }];
    T.drive.ev = { e: evId('cache'), at: 0.46 };
    T.drive.done = T.drive.dist * 0.461;
    steps(w, 1);
    assert.equal(T.drive.evOpen, true);
    if (vote !== null) for (const p of w.players) trainVote(w, p.id, vote);
    for (let i = 0; i < SIM_HZ * 15 && T.drive.evc < 0; i++) steps(w, 1);
    assert.ok(T.drive.evc >= 0);
    assert.equal(secAt(T), null, '還沒進隧道');
    assert.ok(T.drive.done / T.drive.dist < 0.5);
    if (vote === 0) {
      assert.ok(T.drive.halt > 0, '停在隧道外面');
      assert.equal(T.drive.sec ?? null, null);
    }
  }
});

test('審查：燃料燒完了停車搬煤：不用再慢慢開（換回中速、照常燒燃料）', () => {
  const { w, T } = driveWorld(2);
  T.run.fuel = 0;
  T.drive.crawl = true;
  T.drive.ev = { e: evId('coal'), at: 0.3 };
  T.drive.done = T.drive.dist * 0.31;
  steps(w, 1);
  for (const p of w.players) trainVote(w, p.id, 0);
  steps(w, SIM_HZ * 13);
  assert.equal(T.drive.halt, 0);
  assert.equal(T.drive.crawl, false);
  assert.equal(T.drive.gear, DRIVE.start);
  assert.equal(gearOf(T), DRIVE.gears[DRIVE.start]);
  const f0 = T.run.fuel;
  steps(w, SIM_HZ * 2);
  assert.ok(T.run.fuel < f0, '照常燒燃料');
});

test('審查：Boss 叫出來的殭屍打死不掉東西（不然留著 Boss 一直刷零件）；一般的照掉', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  const win = w.zm.windows.find((q) => q.side === 'north');
  const kill = (summoned) => {
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const z = spawnHordeAt(w, 'runner', win, win.ax, win.ay - 3);
      if (summoned) z.summoned = true;
      const e0 = w.events.length;
      w.zm.drops.length = 0;
      dealDamage(w, z, 1e9, p, { name: 't', rarity: 'common' }, { bleed: 0 });
      updateZombieMode(w, 0, e0);
      n += w.zm.drops.filter((d) => TDROP_KINDS.includes(d.kind)).length;
      w.events.length = 0;
    }
    return n;
  };
  assert.equal(kill(true), 0);
  assert.ok(kill(false) > 50);
  // 喚屍者叫出來的有 summoned
  const b = spawnHordeAt(w, 'summoner', win, win.ix, win.iy + 1); // 車廂裡面
  Object.assign(b, { zboss: 'mini', zstate: 'in', hp: 1e7, maxHp: 1e7, summonT: 0, rageId: p.id });
  Object.assign(p, { x: b.x + 1.5, y: b.y, hp: 1e9, maxHp: 1e9 }); // 看到人才叫
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  const before = new Set(w.entities.map((e) => e.id));
  steps(w, 10);
  const made = w.entities.filter((e) => !before.has(e.id) && e.horde);
  assert.ok(made.length > 0, '叫出來了');
  assert.ok(made.every((e) => e.summoned === true));
});

test('審查：下車追人的 Boss 在車外卡住：放回窗外（不會跑進車廂）', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 2 });
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  const win = w.zm.windows.find((q) => q.side === 'south');
  const e = spawnHordeAt(w, 'butcher', win, win.ax + 4, win.ay + 7);
  Object.assign(e, { zboss: 'mini', hp: 1e7, maxHp: 1e7, zstate: 'in', hunt: true });
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  assert.equal(inTrain(e, w), false);
  for (const p of w.players) assert.ok(Math.hypot(p.x - e.x, p.y - e.y) > 5);
  e.prog = { x: e.x, y: e.y, t: w.time - 30 };
  steps(w, 1);
  assert.equal(inTrain(e, w), false, '還在車外');
  assert.ok(Math.hypot(e.x - win.ax, e.y - win.ay) < 1, '放回窗外');
  assert.equal(e.zstate, 'out');
});

test('審查：商人、機廠的站也有這段路的獎勵：獎勵、路線圖、商人（加掛車廂）都打得開', async () => {
  // 很小的 DOM（只有 TrainUi 用得到的）
  class E {
    constructor(t) { Object.assign(this, { tagName: t, children: [], listeners: {}, style: {}, hidden: false, textContent: '', className: '', disabled: false }); }
    addEventListener(k, f) { (this.listeners[k] ??= []).push(f); }
    append(...c) { this.children.push(...c); }
    replaceChildren(...c) { this.children = c; }
    getContext() { return new Proxy({}, { get: () => () => ({}) }); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 1, height: 1 }; }
    click() { for (const f of this.listeners.click ?? []) f({}); }
  }
  const old = globalThis.document;
  globalThis.document = { createElement: (t) => new E(t) };
  try {
    const { TrainUi } = await import('../src/ui/trainui.js');
    for (const want of ['trade', 'depot']) {
      let seed, col, node;
      outer: for (seed = 1; seed < 500; seed++) {
        const m = routeMap(seed, 1);
        for (col = 2; col < m.cols.length - 1; col++) for (node = 0; node < m.cols[col].length; node++) if (want === 'depot' ? col === m.cols.length - 2 && m.cols[col][node].type === 'supply' : m.cols[col][node].type === want) break outer; // 1.17.0 機廠：終點前一欄的補給站
      }
      const run = { ...newRun(seed), col, node, path: [0, ...Array(col - 1).fill(0), node], station: col };
      const w = createWorld(seed * 7 + 1, null, { map: TRAIN_MAP, players: 2, run });
      const T = w.zm.train;
      T.run.leg = w.players.map((p) => p.name);
      T.legIn = false;
      steps(w, 2);
      w.player = w.players[0];
      const ui = new TrainUi(new E('div'), {});
      ui.update(w);
      assert.ok(want === 'depot' ? T.station.depot === true : T.station.type === want, want); // 1.17.0 機廠：終點前一欄的補給站
      assert.ok(ui.hasReward(T) && ui.hasShop(T), want);
      assert.equal(ui.view, 'reward', '先看獎勵');
      assert.equal(ui.shopBtn.hidden, false, '另外一個按鈕');
      assert.ok(ui.el.children.some((c) => c.children.includes(ui.shopBtn) && c.children.includes(ui.switchBtn)), '放在下面那一排');
      ui.shopBtn.click();
      ui.update(w);
      assert.equal(ui.view, 'shop');
      assert.equal(ui.shop.hidden, false);
      assert.ok(ui.title.textContent.startsWith(want === 'depot' ? '機廠' : '商人'), ui.title.textContent);
      assert.equal(ui.shopBtn.hidden, true);
      ui.switchBtn.click();
      assert.equal(ui.view, 'map'); // 路線圖要真的畫布才畫得出來：這裡不 update
      ui.switchBtn.click();
      ui.update(w);
      assert.equal(ui.view, 'reward');
    }
  } finally {
    globalThis.document = old;
  }
});
