import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { openBuyDoor, skipToRound, updateZombieMode, zombieTargetAt, zombieUse, rollTime, roundHp, roundCount, ZM, BOSS, bossRound } from '../src/sim/zombies.js';
import { otRoll, otBossHp, spawnStaff, otLeap, startOvertime } from '../src/sim/overtime.js';
import { OT, OT_STAFF, STAFF_HP, MARAN_HOP, payslip, otClock, otValue } from '../src/data/overtime.js';
import { BUY_DOORS } from '../src/data/asylum.js';
import { ENEMIES } from '../src/data/enemies.js';
import { BY_TYPE, OT_KEYS, LINE_KEYS, lineText } from '../src/data/voices.js';
import { dealDamage } from '../src/sim/combat.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ, SIM_DT } from '../src/config.js';

// 0.41：加班回合（殭屍模式的彩蛋）

const HIT = { name: '測試', rarity: 'common' };
const of = (world, type) => world.events.filter((e) => e.type === type);

function steps(world, n) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + 1, aimY: p.y });
}

// 第 r 回合強制加班；boss：等 AI wang 出場
function otWorld({ seed = 5, r = 8, boss = true, zombies = false } = {}) {
  const world = createWorld(seed, null, { map: 'asylum' });
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  world.zm.otForce = true;
  skipToRound(world, r);
  steps(world, 1);
  assert.ok(world.zm.ot, '加班了');
  if (boss) {
    for (let i = 0; i < SIM_HZ * 8 && world.zm.bossId === null; i++) steps(world, 1);
    assert.ok(world.zm.bossId !== null, 'AI wang 出場了');
  } else world.zm.bossPending.t = 1e9; // AI wang 先不要出來（回合也不會結束）
  if (!zombies) {
    // 只測加班的東西：一般殭屍拿掉
    world.zm.toSpawn = 0;
    for (const e of world.entities) if (e.horde && !e.ot) e.despawn = true;
  }
  return world;
}
const aiwang = (world) => world.byId.get(world.zm.bossId);
const staff = (world) => world.entities.filter((e) => e.ot && !e.zboss && !e.dead && !e.despawn);
function clearStaff(world) {
  for (const e of staff(world)) e.despawn = true;
  world.zm.ot.called = OT_STAFF.length; // 不要再叫
}

test('什麼時候加班：第 6 回合以後每回合約 2%，不搶 Boss、野狗回合，一場最多一次；測試開關隨時都可以', () => {
  let n = 0;
  let total = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const world = createWorld(seed, null, { map: 'asylum' });
    const zm = world.zm;
    for (let r = 1; r <= 50; r++) {
      const boss = bossRound(r);
      const hit = otRoll(world, r, boss);
      if (r < OT.from || boss || r === zm.dogRound) assert.equal(hit, false, `第 ${r} 回合不會`);
      else {
        total++;
        if (hit) n++;
      }
    }
    zm.otDone = true;
    assert.equal(otRoll(world, 20, null), false, '加班過了就不會再加班');
    zm.otForce = true;
    assert.equal(otRoll(world, 2, 'big'), true, '測試開關：哪一回合都可以');
  }
  assert.ok(n / total > 0.012 && n / total < 0.03, `${((n / total) * 100).toFixed(2)}%`);
});

test('加班回合：一般殭屍照常出，但場上最多 20 隻；AI wang 和同事不算；殭屍和 AI wang 都處理掉回合才結束', () => {
  const world = otWorld({ r: 12, zombies: true });
  const zm = world.zm;
  const p = world.player;
  const normal = () => world.entities.filter((e) => e.horde && !e.ot && !e.dead && !e.despawn).length;
  assert.ok(roundCount(12, 1) > OT.zombieCap);
  assert.ok(zm.toSpawn + normal() >= roundCount(12, 1) - 1, '數量和一般回合一樣');
  let most = 0;
  for (let i = 0; i < SIM_HZ * 40; i++) {
    zm.spawnT = 0; // 一直出
    steps(world, 1);
    most = Math.max(most, normal());
  }
  assert.equal(most, OT.zombieCap, '場上最多 20 隻');
  assert.ok(zm.toSpawn > 0, '還有沒出來的');
  // 打倒 AI wang：殭屍還沒清完，回合不會結束
  const b = aiwang(world);
  b.otGuard = false;
  let ev0 = world.events.length;
  dealDamage(world, b, b.hp + 1, p, HIT);
  updateZombieMode(world, SIM_DT, ev0);
  steps(world, SIM_HZ * (OT.leaveT + 0.5));
  assert.equal(zm.state, 'active', '殭屍還沒清完');
  // 清完：結束（之後出來的也沒有上限問題）
  zm.toSpawn = 0;
  for (const e of world.entities) if (e.horde && !e.dead) e.despawn = true;
  steps(world, 2);
  assert.equal(zm.state, 'break');
  assert.equal(zm.ot, null);
});

test('加班回合：AI wang 出場（生命至少照第 10 回合、比大 Boss 硬），先叫一個同事；不會自動回血；不掉道具', () => {
  const world = otWorld({ r: 3 });
  const zm = world.zm;
  assert.equal(zm.toSpawn, 0);
  assert.equal(of(world, 'zround').at(-1).ot, true);
  const b = aiwang(world);
  assert.equal(b.type, 'aiwang');
  assert.equal(b.maxHp, otBossHp(3, 1));
  assert.equal(b.maxHp, Math.round(roundHp(OT.hpRound) * OT.bossHp), '第 3 回合也照第 10 回合算');
  assert.ok(b.maxHp > Math.round(roundHp(10) * BOSS.bigHp), '比大 Boss 硬');
  assert.equal(otBossHp(10, 2), Math.round(otBossHp(10, 1) * (1 + BOSS.perMate)), '多一個人多 6 成');
  steps(world, SIM_HZ * 2);
  const s = staff(world);
  assert.equal(s.length, 1, '一開始只叫一個');
  assert.ok(OT_STAFF.includes(s[0].type) && s[0].ot && s[0].horde);
  assert.equal(s[0].maxHp, Math.round(roundHp(OT.hpRound) * STAFF_HP[s[0].type]), '小 Boss：生命照第 10 回合算');
  assert.ok(s[0].maxHp > roundHp(10) * 5, '比一般的殭屍硬很多');
  assert.ok(of(world, 'zotCall').some((e) => e.kind === s[0].type));
  // 責任制：不會自動回血
  const p = world.player;
  p.hp = 40;
  p.maxHp = 100;
  p.lastHitTime = -99;
  clearStaff(world);
  b.x = b.px = p.x + 30; // 離遠一點（不要打到人）
  b.otNext = 1e9;
  steps(world, SIM_HZ * 2);
  assert.equal(p.hp, 40, '加班：不會回血');
  // 不掉道具
  const before = zm.drops.length;
  for (let i = 0; i < 200; i++) {
    const m = spawnStaff(world, 'ot_ccw', p.x + 20, p.y, 0);
    m.otRehired = true;
    const ev0 = world.events.length;
    dealDamage(world, m, m.hp + 1, p, HIT);
    updateZombieMode(world, SIM_DT, ev0);
  }
  assert.equal(zm.drops.length, before, '加班回合不掉道具');
});

test('小 Boss：AI wang 的血每掉 1/6 叫下一個（一次一個、每個人只出場一次）；轉正時還沒來的都會來', () => {
  const world = otWorld({ seed: 12 });
  const zm = world.zm;
  const p = world.player;
  const b = aiwang(world);
  b.x = b.px = p.x + 25; // 離遠一點，不要一直打到人
  b.otNext = 1e9;
  const seen = new Map(); // 出場過的：id → 種類
  const step = (n) => {
    for (let i = 0; i < n; i++) {
      steps(world, 1);
      for (const e of staff(world)) seen.set(e.id, e.type);
    }
  };
  step(SIM_HZ * 2);
  assert.equal(zm.ot.called, 1);
  step(SIM_HZ * 10);
  assert.equal(zm.ot.called, 1, '血沒掉：不會再叫');
  // 血掉到一半：3 段 → 一個一個來（隔 gap 秒）
  b.hp = b.maxHp * 0.5;
  step(2);
  assert.equal(zm.ot.called, 2, '一次只叫一個');
  step(Math.ceil(OT.staff.gap * SIM_HZ) + 2);
  assert.equal(zm.ot.called, 3);
  step(Math.ceil(OT.staff.gap * SIM_HZ) + 2);
  assert.equal(zm.ot.called, 4, '掉到一半：4 個');
  step(SIM_HZ * 8);
  assert.equal(zm.ot.called, 4);
  // 打死現在場上的同事：不會補新的
  staff(world).forEach((e, i) => {
    e.x = e.px = p.x - 12 - i * 8; // 分開、離 AI wang 遠一點（CTO 甩鍋不會甩到別人身上）
    e.otRehired = true;
    const ev0 = world.events.length;
    dealDamage(world, e, e.hp + 1, p, HIT);
    updateZombieMode(world, SIM_DT, ev0);
  });
  step(SIM_HZ * 6);
  assert.equal(staff(world).length, 0, '死了就沒了，不會補');
  // 轉正：還沒來的全部來（一個一個）
  dealDamage(world, b, b.hp * 10, p, HIT);
  step(Math.ceil((OT.staff.gap * 3 + 1) * SIM_HZ));
  assert.equal(zm.ot.phase, 2);
  assert.equal(zm.ot.called, OT_STAFF.length);
  const types = [...seen.values()];
  assert.deepEqual([...types].sort(), [...OT_STAFF].sort(), '每個人剛好出場一次');
  step(SIM_HZ * 10);
  assert.equal(seen.size, OT_STAFF.length, '不會再多');
});

test('小 Boss 和 Boss 一樣：陷阱、一擊必殺打不死，卡住了換地方（不會消失）', () => {
  const world = otWorld({ boss: false });
  const zm = world.zm;
  const p = world.player;
  const m = spawnStaff(world, 'ot_sch', p.x + 20, p.y);
  zm.insta = 10;
  dealDamage(world, m, 1, p, HIT);
  assert.ok(!m.dead && m.hp > m.maxHp - 2, '一擊必殺沒用');
  m.prog = { x: m.x, y: m.y, t: world.time - ZM.stuck - 1 };
  const toSpawn = zm.toSpawn;
  steps(world, 1);
  assert.ok(!m.despawn, '卡住：換地方，不會消失');
  assert.equal(zm.toSpawn, toSpawn, '也不會多出一隻殭屍');
});

test('做白工：打同事、AI wang 只拿一半分數', () => {
  const world = otWorld({ boss: false });
  const p = world.player;
  const m = spawnStaff(world, 'ot_ccw', p.x + 20, p.y, 0);
  m.otRehired = true;
  const ev0 = world.events.length;
  dealDamage(world, m, 1, p, HIT);
  dealDamage(world, m, m.hp + 1, p, HIT);
  updateZombieMode(world, SIM_DT, ev0);
  const got = world.events.slice(ev0).filter((e) => e.type === 'zpts' && e.id === p.id).map((e) => e.n);
  assert.deepEqual(got, [ZM.hit / 2, ZM.kill / 2]);
});

test('AI wang：第一次血打光說「明年營運一定轉正」回一半血（出招變快）；打倒了只有薪資單（實領 3 分、一個大餅），大家消失、這一回合結束', () => {
  const world = otWorld();
  const zm = world.zm;
  const p = world.player;
  const b = aiwang(world);
  dealDamage(world, b, b.hp * 10, p, HIT);
  assert.equal(b.dead, false, '停在 1');
  assert.equal(b.hp, 1);
  steps(world, 1);
  assert.equal(zm.ot.phase, 2);
  assert.equal(b.hp, Math.round(b.maxHp * OT.turn));
  assert.ok(of(world, 'zotCast').some((e) => e.k === 'turn'));
  assert.ok(of(world, 'say').some((e) => e.id === b.id && e.line === 'turn'));
  assert.match(lineText('aiwang', 'turn', 0, true), /^明、明、明、/);
  // 第二次：真的倒了
  const pts = p.pts;
  const ev0 = world.events.length;
  dealDamage(world, b, b.hp + 1, p, HIT);
  assert.ok(b.dead);
  updateZombieMode(world, SIM_DT, ev0);
  assert.equal(staff(world).length, 0, '（場上剛好沒有同事）');
  assert.equal(zm.state, 'active', '發完薪水等一下大家才消失、回合才結束');
  const pays = world.events.slice(ev0).filter((e) => e.type === 'zpts' && e.id === p.id).map((e) => e.n);
  assert.ok(pays.includes(OT.pay), `實領 ${OT.pay}`);
  assert.equal(p.pts, pts + pays.reduce((s, n) => s + n, 0));
  assert.ok(!pays.includes(BOSS.kill) && !pays.includes(BOSS.team), '沒有 Boss 的獎勵');
  assert.equal(p.otPies, 1, '一個大餅');
  const end = of(world, 'zotEnd').at(-1);
  assert.equal(end.how, 'pay');
  assert.equal(zm.drops.length, 0, '沒有掉東西');
  steps(world, SIM_HZ * (OT.leaveT + 0.5));
  assert.equal(staff(world).length, 0, '同事都下班了');
  assert.equal(zm.state, 'break', '這一回合結束');
  assert.equal(zm.ot, null);
  // 下一回合：一般的回合（一場最多一次）
  zm.timer = 0;
  steps(world, 1);
  assert.equal(zm.ot, null);
  assert.ok(zm.toSpawn > 0);
});

test('加班中全滅：結束了，加班的狀態也清掉', () => {
  const world = otWorld();
  const p = world.player;
  p.hp = p.maxHp = 100;
  world.zm.ot.glare = 1;
  const ev0 = world.events.length;
  dealDamage(world, p, 1e6, aiwang(world), HIT);
  updateZombieMode(world, SIM_DT, ev0);
  assert.ok(world.zm.over);
  assert.equal(world.zm.ot, null);
});

test('撐到 00:00：AI wang 下班（明、明天繼續），什麼都沒有', () => {
  const world = otWorld();
  const zm = world.zm;
  const p = world.player;
  const b = aiwang(world);
  assert.equal(otClock(0), '18:00');
  assert.equal(otClock(OT.dur / 2), '21:00');
  assert.equal(otClock(OT.dur), '00:00');
  zm.ot.t = OT.dur - SIM_DT / 2;
  const pts = p.pts;
  steps(world, 1);
  assert.equal(of(world, 'zotEnd').at(-1).how, 'leave');
  assert.ok(of(world, 'say').some((e) => e.id === b.id && e.line === 'leave'));
  steps(world, SIM_HZ * (OT.leaveT + 0.5));
  assert.equal(zm.state, 'break');
  assert.ok(b.despawn);
  assert.equal(p.otPies ?? 0, 0);
  assert.ok(p.pts <= pts, '沒有拿到分數');
});

test('AI wang 一直出招（結巴就是預告）：畫大餅、高鐵、市值崩盤、公司和諧是不好的、開會', () => {
  const world = otWorld({ seed: 9 });
  const b = aiwang(world);
  const kinds = new Set();
  const stutters = new Set();
  for (let i = 0; i < SIM_HZ * 90; i++) {
    const ev0 = world.events.length;
    steps(world, 1);
    for (const e of world.events.slice(ev0)) {
      if (e.type === 'zotCast') kinds.add(e.k);
      if (e.type === 'say' && e.id === b.id && e.line !== 'talk') stutters.add(e.line);
    }
    world.events.length = 0;
  }
  for (const k of ['pie', 'train', 'crash', 'harmony', 'meeting']) {
    assert.ok(kinds.has(k), `出過 ${k}`);
    assert.ok(stutters.has(k), `出 ${k} 之前先說話`);
  }
});

test('招式：大餅砸到扣血、地上的餅是畫的；K 棒扣血扣分；高鐵穿過去撞一次、撞開；開會把人拉過去', () => {
  const world = otWorld();
  const zm = world.zm;
  const p = world.player;
  const b = aiwang(world);
  clearStaff(world);
  b.otNext = 1e9;
  b.x = b.px = p.x;
  b.y = b.py = p.y + 30;
  const mark = (m) => zm.ot.marks.push({ x2: m.x, y2: m.y, t: 0, ...m });
  // 大餅
  let hp = p.hp;
  mark({ k: 'pie', x: p.x, y: p.y, r: OT.pie.r, dur: 0.05, w: 0.05 });
  steps(world, 5);
  assert.equal(hp - p.hp, OT.pie.dmg);
  assert.ok(of(world, 'zotPie').some((e) => e.id === p.id), '踩到地上的餅：是畫的');
  assert.equal(zm.ot.pies.length, 0);
  assert.equal(hp - p.hp, OT.pie.dmg, '沒有補血');
  // 掉在別的地方的餅：放太久就不見
  zm.ot.pies.push({ x: p.x + 10, y: p.y, t: 0.05 });
  steps(world, 5);
  assert.equal(zm.ot.pies.length, 0);
  // K 棒
  hp = p.hp;
  p.pts = 300;
  mark({ k: 'crash', x: p.x + 0.3, y: p.y, r: OT.crash.r, dur: 0.05, w: 0.05 });
  steps(world, 5);
  assert.equal(hp - p.hp, OT.crash.dmg);
  assert.equal(p.pts, 300 - OT.crash.pts);
  assert.ok(of(world, 'notice').some((e) => e.id === p.id && /市值/.test(e.text)));
  p.pts = 10;
  mark({ k: 'crash', x: p.x, y: p.y, r: OT.crash.r, dur: 0.05, w: 0.05 });
  steps(world, 5);
  assert.equal(p.pts, 0, '分數不會變負的');
  // 高鐵：線從左邊穿過你
  hp = p.hp;
  const x0 = p.x;
  const y0 = p.y;
  mark({ k: 'train', x: p.x - 18, y: p.y, x2: p.x + 18, y2: p.y, r: OT.train.half, dur: 0.1 + OT.train.run, w: 0.1, hits: [] });
  steps(world, Math.ceil((0.2 + OT.train.run) * SIM_HZ));
  assert.equal(hp - p.hp, OT.train.dmg, '只撞一次');
  assert.ok(Math.abs(p.y - y0) > 1 || Math.hypot(p.x - x0, p.y - y0) > 1, '被撞開');
  // 開會：圈裡的人被拉過去、走得慢
  const cx = p.x + 3;
  mark({ k: 'meeting', x: cx, y: p.y, r: OT.meeting.r, dur: 2, w: 0 });
  const d0 = Math.abs(p.x - cx);
  steps(world, SIM_HZ);
  assert.ok(Math.abs(p.x - cx) < d0 - 1, '被拉過去');
  assert.ok(p.zslow > world.time);
});

test('公司和諧是不好的：合作時幾秒內隊友的子彈打得到彼此（平常打不到）', () => {
  const world = otWorld({ boss: false });
  world.coop = true;
  const a = world.player;
  const b = addPlayer(world, { name: 'B' });
  b.hp = b.maxHp = 100;
  dealDamage(world, b, 20, a, HIT);
  assert.equal(b.hp, 100, '平常打不到隊友');
  world.zm.ot.ff = OT.harmony.dur;
  dealDamage(world, b, 20, a, HIT);
  assert.ok(b.hp < 100, '公司和諧是不好的：打得到');
  const hp = b.hp;
  world.zm.ot.ff = 0;
  dealDamage(world, b, 20, a, HIT);
  assert.equal(b.hp, hp);
});

test('同事的小巧思：CTO 甩鍋、CCW 回聘、慣老闆回滿血和退件重做、SCH 輪早班、朱老師同學再見和關燈、Maran 的節奏和液晶', () => {
  const world = otWorld({ boss: false });
  const zm = world.zm;
  const p = world.player;
  const x = p.x + 15;
  const y = p.y;
  // CTO 甩鍋：旁邊有同事，一半的傷害轉過去
  const cto = spawnStaff(world, 'ot_cto', x, y);
  const ccw = spawnStaff(world, 'ot_ccw', x + 1, y);
  ccw.otRehired = true;
  const [h1, h2] = [cto.hp, ccw.hp];
  dealDamage(world, cto, 100, p, HIT);
  assert.equal(h1 - cto.hp, 100 * (1 - OT.blame));
  assert.equal(h2 - ccw.hp, 100 * OT.blame);
  assert.ok(of(world, 'say').some((e) => e.id === cto.id && e.line === 'blame'));
  ccw.despawn = true;
  const h3 = cto.hp;
  dealDamage(world, cto, 30, p, HIT);
  assert.equal(h3 - cto.hp, 30, '旁邊沒有人可以甩鍋');
  cto.despawn = true;
  // CCW 回聘：有機會在別的地方再出來一次（血剩一半），只會一次
  let rehired = null;
  for (let i = 0; i < 30 && !rehired; i++) {
    const c = spawnStaff(world, 'ot_ccw', x, y);
    const ev0 = world.events.length;
    dealDamage(world, c, c.hp + 1, p, HIT);
    updateZombieMode(world, SIM_DT, ev0);
    world.tick++;
    rehired = staff(world).find((e) => e.type === 'ot_ccw' && e.otRehired) ?? null;
  }
  assert.ok(rehired, '回聘了');
  assert.equal(rehired.hp, Math.round(roundHp(OT.hpRound) * STAFF_HP.ot_ccw * 0.5));
  assert.ok(of(world, 'zotRehire').length >= 1);
  const ev1 = world.events.length;
  dealDamage(world, rehired, rehired.hp + 1, p, HIT);
  updateZombieMode(world, SIM_DT, ev1);
  assert.equal(world.events.slice(ev1).filter((e) => e.type === 'zotRehire').length, 0, '回聘的不會再回聘');
  // 慣老闆：一陣子沒被打就回滿
  const boss = spawnStaff(world, 'ot_boss', x, y + 30);
  dealDamage(world, boss, 50, p, HIT);
  assert.ok(boss.hp < boss.maxHp);
  steps(world, Math.ceil((OT.fine + 0.2) * SIM_HZ));
  assert.equal(boss.hp, boss.maxHp);
  assert.ok(of(world, 'zotFine').some((e) => e.id === boss.id));
  // 慣老闆咬到你：退件重做（彈匣清空，子彈退回身上）
  const gun = p.weapons[p.slot];
  gun.mag = 7;
  const ammo = () => p.inv.reduce((s, it) => s + (it.id === gun.ammoId ? it.n : 0), 0);
  const a0 = ammo();
  let ev0 = world.events.length;
  dealDamage(world, p, 5, boss, HIT, { melee: true, bleed: 0 });
  updateZombieMode(world, SIM_DT, ev0);
  assert.equal(gun.mag, 0);
  assert.equal(ammo(), a0 + 7);
  // SCH：輪早班（體力歸零）
  const sch = spawnStaff(world, 'ot_sch', x, y + 32);
  p.stamina = p.staminaMax;
  ev0 = world.events.length;
  dealDamage(world, p, 5, sch, HIT, { melee: true, bleed: 0 });
  updateZombieMode(world, SIM_DT, ev0);
  assert.equal(p.stamina, 0);
  assert.equal(p.exhausted, true);
  // 朱老師：咬一口就跳開
  const zhu = spawnStaff(world, 'ot_zhu', x, y + 34);
  ev0 = world.events.length;
  dealDamage(world, p, 5, zhu, HIT, { melee: true, bleed: 0 });
  updateZombieMode(world, SIM_DT, ev0);
  assert.ok(zhu.otFlee > world.time);
  assert.ok(world.events.slice(ev0).some((e) => e.type === 'say' && e.id === zhu.id && e.line === 'bye'));
  // 朱老師開燈：不關的話畫面越來越亮；按 E 關掉
  zhu.otLampT = 0;
  steps(world, 1);
  const lamp = zm.ot.lamp;
  assert.ok(lamp, '開了一盞燈');
  assert.ok(of(world, 'zotLamp').some((e) => e.on));
  lamp.t = OT.lamp.grace + OT.lamp.rise / 2;
  steps(world, 1);
  assert.ok(zm.ot.glare > 0.4, '越來越亮');
  const t = zombieTargetAt(world, p, lamp.cx, lamp.cy, 0);
  assert.equal(t.kind, 'zlamp');
  // 走到燈旁邊按 E
  const back = { x: p.x, y: p.y };
  p.x = p.px = lamp.x;
  p.y = p.py = lamp.y;
  stepWorld(world, { ...emptyInput(), aimX: lamp.x + 1, aimY: lamp.y, interactPressed: true, interactHeld: true });
  assert.equal(zm.ot.lamp, null, '按 E 關掉了');
  assert.ok(of(world, 'zotLamp').some((e) => !e.on && e.by === p.id));
  p.x = p.px = back.x;
  p.y = p.py = back.y;
  steps(world, SIM_HZ * 3);
  assert.equal(zm.ot.glare, 0, '關掉就暗回來');
  // Maran：三小跳、一大撲（落地留一灘液晶：走得慢、不扣血）
  const maran = spawnStaff(world, 'ot_maran', x, y);
  assert.equal(otLeap(maran, ENEMIES.ot_maran), MARAN_HOP);
  maran.otHop = 3;
  assert.equal(otLeap(maran, ENEMIES.ot_maran), ENEMIES.ot_maran.leap);
  maran.x = maran.px = p.x + 4;
  maran.y = maran.py = p.y;
  maran.leapReady = 0;
  zhu.despawn = true;
  sch.despawn = true;
  boss.despawn = true;
  let lcd = null;
  for (let i = 0; i < SIM_HZ * 3 && !lcd; i++) {
    steps(world, 1);
    lcd = zm.acids.find((a) => a.lcd) ?? null;
  }
  assert.ok(lcd, '大撲落地：液晶');
  assert.equal(lcd.dps, 0);
  assert.ok(of(world, 'say').some((e) => e.id === maran.id && e.line === 'lcd'));
  maran.despawn = true;
  p.x = p.px = lcd.x;
  p.y = p.py = lcd.y;
  const hp = p.hp;
  steps(world, SIM_HZ);
  assert.equal(p.hp, hp, '液晶不扣血');
  assert.ok(p.zslow > world.time, '走得慢');
});

test('神秘箱要簽核（轉 3 倍久）；台詞照同事給的，AI wang 結巴；加班的人在殭屍模式也會說話', () => {
  const world = otWorld({ boss: false });
  const zm = world.zm;
  const p = world.player;
  p.pts = 99999;
  zombieUse(world, p, { kind: 'zbox' });
  assert.equal(rollTime(zm.box.roll), ZM.boxRoll * OT.boxMul);
  assert.equal(rollTime({ t: 0 }), ZM.boxRoll);
  // 台詞
  for (const k of OT_KEYS) assert.ok(LINE_KEYS.includes(k));
  for (const type of ['aiwang', ...OT_STAFF]) {
    assert.ok(BY_TYPE[type]?.talk?.length, type);
    for (const k of Object.keys(BY_TYPE[type])) assert.ok(LINE_KEYS.includes(k), `${type}.${k}`);
  }
  assert.ok(BY_TYPE.aiwang.talk.every((t) => /^.、/.test(t)), 'AI wang 講話都會結巴');
  assert.ok(BY_TYPE.ot_maran.talk.includes('液晶~~'));
  assert.ok(BY_TYPE.ot_sch.talk.includes('因為你有請假，所以假日要來輪早班'));
  const m = spawnStaff(world, 'ot_sch', p.x + 20, p.y);
  m.otTalkT = 0;
  steps(world, 1);
  assert.ok(of(world, 'say').some((e) => e.id === m.id && e.line === 'talk'), '殭屍模式裡也會說話');
  // 市值、薪資單
  assert.equal(otValue(100, 100), OT.value);
  assert.ok(otValue(1, 100) < 3, '三塊以下');
  for (const down of [false, true]) {
    const slip = payslip(down);
    assert.equal(slip.rows.reduce((s, [, n]) => s + n, 0), OT.pay, '加起來就是實領');
    assert.equal(slip.total, OT.pay);
  }
  assert.match(payslip(true).rows.map(([l]) => l).join(), /因為你有請假/);
});

test('連線：加班測試按不了（0.53：只在測試房間）；加班的狀態照表送給加入的人；事件照表檢查', () => {
  const KEY = 'k'.repeat(24);
  const h = new GameHost({ seed: 31, code: '123456', map: 'asylum', hostKey: KEY });
  const join = (name, extra = {}) => {
    const box = [];
    const s = h.connect((t) => box.push(JSON.parse(t)), () => {});
    h.message(s, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name, ...extra }));
    return { s, box };
  };
  const guest = join('客人');
  h.message(guest.s, '{"t":"ot"}');
  assert.equal(h.world.zm.otForce, false, '別人按沒有用');
  const host = join('房主', { hostKey: KEY });
  h.message(host.s, '{"t":"ot"}');
  assert.equal(h.world.zm.otForce, false, '0.53：房主按也沒有用（測試只在測試房間）');
  h.world.zm.otForce = true;
  h.world.zm.timer = 0.01;
  for (let i = 0; i < SIM_HZ * 4; i++) h.tick();
  const zm = h.world.zm;
  assert.ok(zm.ot);
  zm.ot.marks.push({ k: 'train', x: 10, y: 10, x2: 30, y2: 10, r: 1, t: 0.2, dur: 2, w: 1.4, hits: [] });
  zm.ot.pies.push({ x: 12, y: 12, t: 10 });
  zm.ot.lamp = { x: 20.5, y: 21.5, cx: 20, cy: 21, t: OT.lamp.grace + OT.lamp.rise / 2 };
  h.tick();
  const snap = guest.box.filter((m) => m.t === 's').at(-1);
  assert.ok(Array.isArray(snap.zm.ot));
  const w = guest.box.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  applySnapshot(mirror, snap);
  assert.ok(mirror.zm.ot);
  assert.ok(Math.abs(mirror.zm.ot.glare - 0.5) < 0.05);
  assert.equal(mirror.zm.ot.marks.find((m) => m.k === 'train').x2, 30);
  assert.equal(mirror.zm.ot.pies.length, 1);
  assert.deepEqual([mirror.zm.ot.lamp.cx, mirror.zm.ot.lamp.cy], [20, 21]);
  // 小 Boss 的血條：場上的清單、叫了幾個
  assert.equal(mirror.zm.ot.called, zm.ot.called);
  assert.equal(mirror.zm.ot.staff.length, zm.ot.called);
  assert.ok(mirror.zm.ot.staff.every((q) => OT_STAFF.includes(q.type) && q.hp === 1));
  // 壞掉的資料：不會當掉、不收
  applySnapshot(mirror, { ...snap, zm: { ...snap.zm, ot: [1e9, 7, 'x', 99, 5, 99], os: [[99, 50], ['x', 1], [0, 1e9], [1, 'x']], om: [[99, 1, 2], 'x', [0, 'a', 1]], op: [[NaN, 1]], ol: ['x'] } });
  assert.ok(mirror.zm.ot.t <= OT.dur + 5);
  assert.equal(mirror.zm.ot.phase, 1);
  assert.equal(mirror.zm.ot.glare, 1);
  assert.equal(mirror.zm.ot.end, null);
  assert.equal(mirror.zm.ot.marks.length, 0);
  assert.equal(mirror.zm.ot.pies.length, 0);
  assert.equal(mirror.zm.ot.lamp, null);
  assert.equal(mirror.zm.ot.called, OT_STAFF.length);
  assert.deepEqual(mirror.zm.ot.staff, [{ type: OT_STAFF[0], hp: 1 }]);
  applySnapshot(mirror, { ...snap, zm: { ...snap.zm, ot: null } });
  assert.equal(mirror.zm.ot, null);
  const ev = cleanEvents([
    { type: 'zotCast', id: 3, k: 'train', x: 1, y: 2, ff: true },
    { type: 'zotCast', id: 3, k: '<b>', x: 1, y: 2 },
    { type: 'zotEnd', how: 'pay', down: true },
    { type: 'zotEnd', how: 'bonus' },
    { type: 'zotHit', k: 'crash', x: 1, y: 2 },
    { type: 'zround', round: 7, dogs: false, ot: true },
    { type: 'say', id: 4, kind: 'aiwang', line: 'train', v: 0, x: 1, y: 2 },
    { type: 'zotCall', kind: 'ot_sch', x: 1, y: 2 },
    { type: 'zotCall', kind: 'aiwang', x: 1, y: 2 },
  ], 96, 96);
  assert.deepEqual(ev.map((e) => e.type), ['zotCast', 'zotEnd', 'zotHit', 'zround', 'say', 'zotCall']);
  assert.equal(ev[3].ot, true);
});

test('單人：startOvertime 之後不是一般的回合；回合結束就恢復', () => {
  const world = createWorld(5, null, { map: 'asylum' });
  const zm = world.zm;
  zm.state = 'active';
  zm.round = 7;
  startOvertime(world);
  assert.ok(zm.ot && zm.otDone);
  assert.equal(zm.otForce, false);
  zm.bossPending = null;
  zm.toSpawn = 0;
  steps(world, 2);
  assert.equal(zm.state, 'break', '沒有人了：回合結束');
  assert.equal(zm.ot, null);
  void stepWorldMulti;
});
