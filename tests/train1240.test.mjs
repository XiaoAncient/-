import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TM, ELITE } from '../src/data/train.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { OT, OT_TRAIN, OT_STAFF, STAFF_HP, payslip } from '../src/data/overtime.js';
import { newRun, routeMap, stationSeed, trainVote, fightOf } from '../src/sim/trainrun.js';
import { trainBossHp, roundHp, updateZombieMode } from '../src/sim/zombies.js';
import { spawnStaff } from '../src/sim/overtime.js';
import { dealDamage } from '../src/sim/combat.js';

// 1.24.0 加班列車（事件）：Boss 換成 AI wang 和同事（使用者：技能保留、燈拿掉，回聘、一個一個出來、公司和諧留著，血不要太難）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
const ammoOf = (p) => p.inv.filter((it) => it.id.startsWith('ammo_')).reduce((s, it) => s + it.n, 0);
function eventRun(extra = {}) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, parts: 60, fuel: 6, ...extra };
  }
  return null;
}
const want = TRAIN_EVENTS.findIndex((e) => e.id === 'overtime');
function otWorld(extra = {}) {
  const run = eventRun(extra);
  for (let k = 0; k < 800; k++) {
    const r = { ...run, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
    if (w.zm.train.event?.e === want) {
      w.coop = true; // 連線的時候房主設的（殭屍模式、火車模式一定是合作）
      for (const p of w.players) p.hp = p.maxHp = 1000;
      return w;
    }
  }
  throw new Error('找不到加班列車');
}
// 選「守住」，等到這一波開始（AI wang 出場）
function startOt(extra = {}) {
  const w = otWorld(extra);
  for (const p of w.players) trainVote(w, p.id, 0);
  steps(w, 1);
  for (let i = 0; i < SIM_HZ * 20 && w.zm.state !== 'active'; i++) {
    if (w.zm.state === 'pre') w.zm.timer = Math.min(w.zm.timer, 0.05);
    steps(w, 1);
  }
  assert.equal(w.zm.state, 'active');
  return w;
}
const wang = (w) => w.entities.find((e) => e.type === 'aiwang' && !e.dead && !e.despawn);
const staff = (w) => w.entities.filter((e) => e.ot && e.type !== 'aiwang' && !e.dead && !e.despawn);
// 讓 AI wang 已經爬進車廂（站在他那扇窗的裡面）
function inside(w, e) {
  const win = w.zm.windows[e.win];
  Object.assign(e, { zstate: 'in', x: win.ix, y: win.iy, state: 'idle', path: null, goal: null });
}
// 在一步外面打的：事件（打死了）照樣算（overtime.test.mjs 的作法）
function hit(w, z, d) {
  const ev0 = w.events.length;
  dealDamage(w, z, d, w.players[0], TEST, { bleed: 0 });
  updateZombieMode(w, 0, ev0);
  w.tick++;
}
// 打到底：每一步把場上的都打一下（AI wang 第一次停在 1：爬進來才會轉正）
function winFight(w, onStep = null) {
  for (let i = 0; i < SIM_HZ * 400 && w.zm.train.phase === 'fight'; i++) {
    steps(w, 1);
    if (onStep) onStep(w);
    const b = wang(w);
    if (b && b.zstate !== 'in') inside(w, b);
    for (const z of [...w.entities]) if (z.horde && !z.dead) hit(w, z, 1e7);
  }
}

test('加班列車「守住」：一波屍群（少一點），AI wang 從窗外過來，生命照精英 Boss 算；說明的加班費照 OT_TRAIN', () => {
  const ev = TRAIN_EVENTS[want];
  const o = ev.opts[0];
  assert.ok(o.fx.some((f) => f[0] === 'ot'));
  assert.ok(o.desc.includes(`零件 +${OT_TRAIN.pay}`) && o.desc.includes(`每人 ${OT_TRAIN.ammo} 發子彈`));
  const w = startOt();
  const T = w.zm.train;
  assert.equal(T.waves, 1);
  assert.ok(T.fight.ot);
  const F = fightOf(T.run);
  assert.equal(T.fight.count[0], Math.max(1, Math.round(F.count[0] * OT_TRAIN.count)), '殭屍少一點');
  assert.ok(w.zm.ot, '開始加班');
  const b = wang(w);
  assert.ok(b, 'AI wang 出場');
  assert.equal(b.zboss, 'ot');
  assert.ok(b.ot && b.otGuard);
  assert.notEqual(b.zstate, 'in', '從窗外過來（爬進車廂）');
  assert.equal(b.maxHp, trainBossHp(w, OT_TRAIN.boss));
  assert.equal(OT_TRAIN.boss, ELITE.hpMul, '跟精英 Boss 一樣');
  assert.equal(trainBossHp(w, 1), Math.round(roundHp(w.zm.round) * (1 + ELITE.perMate)), '2 個人');
  assert.equal(w.zm.bossBar?.type, 'aiwang', '血條');
});

test('同事：AI wang 爬進車廂才開始叫，一次一個（每個人只出場一次）；生命照火車模式算，車門擋得住', () => {
  const w = startOt();
  const b = wang(w);
  steps(w, SIM_HZ * 6);
  assert.equal(staff(w).length, 0, '還在窗外：不叫');
  assert.equal(w.zm.ot.called, 0);
  inside(w, b);
  steps(w, Math.ceil(SIM_HZ * (OT.staff.first + 0.3)));
  assert.equal(staff(w).length, 1, '進來了：叫第一個');
  const m = staff(w)[0];
  assert.equal(m.maxHp, Math.max(1, Math.round(trainBossHp(w, STAFF_HP[m.type] * OT_TRAIN.staff))));
  assert.equal(m.noDoors, true);
  // 血打掉一大段：一個一個來（隔 gap 秒）
  b.hp = Math.round(b.maxHp * 0.3);
  b.lastHp = b.hp;
  steps(w, Math.ceil(SIM_HZ * 0.2));
  const n1 = w.zm.ot.called;
  assert.ok(n1 <= 2, '一次一個');
  steps(w, Math.ceil(SIM_HZ * (OT.staff.gap * 4 + 1)));
  assert.ok(w.zm.ot.called > n1);
  const types = w.entities.filter((e) => e.ot && e.type !== 'aiwang').map((e) => e.type);
  assert.equal(new Set(types).size, types.length, '每個人只出場一次');
  assert.ok(types.every((t) => OT_STAFF.includes(t)));
});

test('朱老師不叫你關燈（火車模式沒有燈）；其他的小巧思照舊', () => {
  const w = startOt();
  const b = wang(w);
  inside(w, b);
  const m = spawnStaff(w, 'ot_zhu', b.x, b.y);
  m.otLampT = 0.01;
  steps(w, SIM_HZ * 3);
  assert.equal(w.zm.ot.lamp, null);
  assert.equal(w.zm.ot.glare, 0);
});

test('招式打到人：火車模式照 OT_TRAIN.skill；市值崩盤扣全隊零件（不會變負的）', () => {
  const w = startOt({ parts: 3 });
  const b = wang(w);
  b.otNext = 1e9; // 不要自己出招
  const p = w.players[0];
  const hp0 = p.hp;
  w.zm.ot.marks.push({ k: 'pie', x: p.x, y: p.y, x2: p.x, y2: p.y, r: OT.pie.r, t: 0, dur: 0.01, w: 0.01 });
  steps(w, 2);
  assert.ok(Math.abs(hp0 - p.hp - OT.pie.dmg * OT_TRAIN.skill) < 1e-6, `大餅 ${hp0 - p.hp}`);
  const hp1 = p.hp;
  w.zm.ot.marks.push({ k: 'crash', x: p.x, y: p.y, x2: p.x, y2: p.y, r: OT.crash.r, t: 0, dur: 0.01, w: 0.01 });
  steps(w, 2);
  assert.ok(Math.abs(hp1 - p.hp - OT.crash.dmg * OT_TRAIN.skill) < 1e-6);
  assert.equal(w.zm.train.run.parts, 3 - OT_TRAIN.parts, '零件蒸發');
  w.zm.ot.marks.push({ k: 'crash', x: p.x, y: p.y, x2: p.x, y2: p.y, r: OT.crash.r, t: 0, dur: 0.01, w: 0.01 });
  steps(w, 2);
  assert.equal(w.zm.train.run.parts, 0, '不會變負的');
});

test('公司和諧是不好的：火車模式隊友的子彈也互相打得到（時間到就打不到）', () => {
  const w = startOt();
  const [a, c] = w.players;
  const hp0 = c.hp;
  dealDamage(w, c, 10, a, TEST, { bleed: 0, shot: true });
  assert.equal(c.hp, hp0, '平常打不到隊友');
  w.zm.ot.ff = OT.harmony.dur;
  dealDamage(w, c, 10, a, TEST, { bleed: 0, shot: true });
  assert.ok(c.hp < hp0, '和諧的時候打得到');
});

test('CCW 被打倒：火車模式也會被回聘（車廂裡別的地方，血剩一半）', () => {
  const w = startOt();
  const b = wang(w);
  inside(w, b);
  let back = null;
  for (let k = 0; k < 30 && !back; k++) {
    const m = spawnStaff(w, 'ot_ccw', b.x, b.y);
    hit(w, m, 1e7);
    back = w.entities.find((e) => e.type === 'ot_ccw' && e.otRehired && !e.dead);
  }
  assert.ok(back, '回聘了');
  assert.equal(back.maxHp, Math.max(1, Math.round(trainBossHp(w, STAFF_HP.ot_ccw * OT_TRAIN.staff) * 0.5)));
  assert.equal(back.noDoors, true);
});

test('打倒 AI wang（先轉正）：加班費（全隊零件、每人子彈），薪資單是零件', () => {
  const w = startOt();
  const parts = w.zm.train.run.parts;
  const ammo = w.players.map(ammoOf);
  let turned = false;
  let paid = false;
  winFight(w, (x) => {
    if (x.zm.ot?.phase === 2) turned = true;
    if (x.events.some((e) => e.type === 'zotEnd' && e.how === 'pay')) paid = true;
    assert.ok(!x.events.some((e) => e.type === 'zbossDown'), '不跳一般 Boss 的「打倒了」');
  });
  assert.ok(turned, '轉正');
  assert.ok(paid);
  assert.equal(w.zm.train.phase, 'route');
  assert.equal(w.zm.ot, null, '打完了');
  assert.equal(w.zm.train.run.parts, parts + OT_TRAIN.pay);
  w.players.forEach((p, i) => assert.equal(ammoOf(p), ammo[i] + OT_TRAIN.ammo));
  for (const down of [false, true]) {
    const s = payslip(down, true);
    assert.equal(s.rows.reduce((t, [, n]) => t + n, 0), OT_TRAIN.pay, '加起來就是實領');
    assert.ok(s.totalText.includes(`零件 ${OT_TRAIN.pay}`));
    assert.ok(s.rows.slice(1).every(([, n]) => n <= 0), '扣的都是負的');
  }
  assert.equal(payslip(false).totalText, `實領　${OT.pay} 分`, '殭屍模式照舊');
  assert.equal(count(w.players[0], 'zz_none'), 0);
});

test('撐到 00:00：AI wang 和同事下班了，加班費沒有（責任制）；剩下的殭屍打完照樣開車', () => {
  const w = startOt();
  const parts = w.zm.train.run.parts;
  const b = wang(w);
  inside(w, b);
  steps(w, SIM_HZ * 4);
  w.zm.ot.t = OT.dur - 0.01;
  let left = false;
  for (let i = 0; i < SIM_HZ * 3; i++) {
    steps(w, 1);
    if (w.events.some((e) => e.type === 'zotEnd' && e.how === 'leave')) left = true;
  }
  assert.ok(left);
  assert.ok(!wang(w) && staff(w).length === 0, '大家都消失了');
  winFight(w);
  assert.equal(w.zm.train.phase, 'route');
  assert.equal(w.zm.train.run.parts, parts, '加班費沒有');
});

test('殭屍模式的加班回合照舊：火車模式的改動不影響（AI wang 的生命、市值崩盤扣分）', () => {
  assert.equal(TM.zombieDmg > 0, true);
  assert.equal(payslip(true).total, OT.pay);
});
