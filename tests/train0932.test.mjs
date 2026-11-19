import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP } from '../src/data/train.js';
import { TM_MELEE, TM_FEEL } from '../src/data/trainmelee.js';
import { newRun, nextChoices, nextWorldRun, stationSeed, trainIntroDone } from '../src/sim/trainrun.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { makeItem } from '../src/sim/inventory.js';
import { switchWeapon } from '../src/sim/combat.js';
import { lineClear } from '../src/sim/visibility.js';
import { REACH_BLOCK, B } from '../src/sim/tiles.js';
import { tmEncodeFull, tmDecodeFull } from '../src/sim/trainmelee.js';
import { SIM_DT } from '../src/config.js';

// 0.93.2 審查 0.93.0 找到的問題：換武器跳過收招、揮刀不打斷包紮、砸地隔牆、短的擊倒蓋掉長的、開車踹錯隻、按著右鍵換近戰多推一下、斷線按介紹出錯、被打倒的不放人

const DT = SIM_DT;
function fight(weapon, at = [[1, 0]], hp = 5000, type = 'zombie') {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  w.zm.toSpawn = 0;
  const p = w.players[0];
  p.x = 30;
  p.y = TOP + 2.5;
  p.angle = 0;
  p.slot = 2;
  p.melee = makeItem(w, weapon);
  p.weapons[0] = p.weapons[0] ?? makeItem(w, 'pistol_old');
  const win = w.zm.windows[0];
  const zs = at.map(([dx, dy]) => {
    const z = spawnHordeAt(w, type, win, p.x + dx, p.y + dy);
    z.zstate = 'in';
    z.hp = z.maxHp = hp;
    z.zstunUntil = 1e9;
    return z;
  });
  w.events.length = 0;
  return { w, p, zs, win };
}
function step(w, p, inp = {}) {
  const inputs = new Map(w.players.map((q) => [q.id, emptyInput()]));
  inputs.set(p.id, { ...emptyInput(), aimX: p.x + 5, aimY: p.y, ...inp });
  w.zm.toSpawn = 0;
  stepWorldMulti(w, inputs);
  return w.events.splice(0);
}

test('換武器不能跳過收招：揮完切槍再切回來，要等收招做完才能再揮（10 秒打中的下數跟不換一樣）', () => {
  const hits = (swap) => {
    const { w, p, zs } = fight('melee_sledge');
    let n = 0;
    let state = 0;
    for (let i = 0; i < 600; i++) {
      p.stamina = p.staminaMax; // 體力不算
      p.exhausted = false;
      let inp = {};
      if (swap && state === 1) {
        inp = { slot: 0 };
        state = 2;
      } else if (swap && state === 2) {
        inp = { slot: 2 };
        state = 0;
      } else if (!p.tm?.act && !p.tm?.hold) inp = { firePressed: true, fireHeld: true }; // 點一下（下一步就放開）
      const ev = step(w, p, inp);
      for (const e of ev) {
        if (e.type === 'tmhit' && e.by === p.id) n++;
        if (swap && e.type === 'tmend' && e.id === p.id) state = 1;
      }
      zs[0].x = p.x + 1;
      zs[0].y = p.y;
      zs[0].hp = 5000;
    }
    return n;
  };
  const normal = hits(false);
  const swapped = hits(true);
  assert.ok(normal >= 3, `一般 ${normal}`);
  assert.ok(swapped <= normal + 1, `換武器 ${swapped} 下，一般 ${normal} 下`);
  // 換回來的時候還在收招：按了不會揮；收招做完才能揮
  const { w, p } = fight('melee_sledge', []);
  step(w, p, { firePressed: true, fireHeld: true });
  for (let i = 0; i < 40 && !p.tm.act?.done; i++) step(w, p);
  const left = p.tm.act.windup + p.tm.act.strike + p.tm.act.recover - p.tm.act.t;
  switchWeapon(p, 0);
  switchWeapon(p, 2);
  assert.ok(Math.abs(p.tm.lock - left) < 1e-9, '剩下的收招變成要等的時間');
  step(w, p, { firePressed: true, fireHeld: true });
  assert.equal(p.tm.act, null, '還在等：不會揮');
  const T = tmDecodeFull(JSON.parse(JSON.stringify(tmEncodeFull(p.tm, w.time))), p);
  assert.ok(Math.abs(T.lock - p.tm.lock) < 1e-9, '連線：要等的時間也送給自己（預測）');
  for (let i = 0; i < Math.ceil(left / DT) + 2; i++) step(w, p);
  step(w, p, { firePressed: true, fireHeld: true });
  assert.ok(p.tm.act, '等完了：可以揮');
});

test('揮刀、重擊、推會打斷包紮（跟其他模式一樣）', () => {
  for (const kind of ['tap', 'heavy', 'shove']) {
    const { w, p } = fight('melee_bat', []);
    p.hp = 40;
    p.bleeding = true;
    p.inv.push(makeItem(w, 'med_bandage'));
    const n = Math.round((TM_MELEE.tap + TM_FEEL.melee_bat.charge + 0.05) / DT);
    if (kind === 'heavy') {
      for (let i = 0; i < n; i++) step(w, p, { firePressed: i === 0, fireHeld: true, healPressed: i === 5 });
      assert.ok(p.using, 'heavy：蓄力的時候開始包紮');
      step(w, p, {});
    } else {
      step(w, p, { healPressed: true });
      assert.ok(p.using, `${kind}：包紮中`);
      step(w, p, kind === 'tap' ? { firePressed: true, fireHeld: false } : { throw: 'smoke' });
      if (kind === 'tap') step(w, p, {});
    }
    assert.equal(p.using, null, `${kind}：包紮中斷`);
    assert.ok(p.tm.act, `${kind}：有揮（推）出去`);
  }
});

test('砸地：中間有牆就打不到窗外的殭屍（隔著木板照樣打得到）', () => {
  const isBoard = (b) => b >= B.BOARDS_0 && b <= B.BOARDS_6;
  let tried = 0;
  for (const [P, Z] of [[[1.2, 1.2], [0.1, 0.9]], [[1.4, 1.0], [0.1, 0.9]], [[1.6, 1.3], [0.1, 0.9]]]) {
    const { w, p } = fight('melee_sledge', []);
    let win = null;
    let t = null;
    for (const q of w.zm.windows) for (const s of [1, -1]) {
      const tt = { x: -q.dy * s, y: q.dx * s };
      if (!win && w.map.getBlock(q.x + tt.x, q.y + tt.y) === B.WALL && isBoard(w.map.getBlock(q.x, q.y))) {
        win = q;
        t = tt;
      }
    }
    const c = { x: win.x + 0.5, y: win.y + 0.5 };
    p.x = c.x + t.x * P[0] - win.dx * P[1];
    p.y = c.y + t.y * P[0] - win.dy * P[1];
    const z = spawnHordeAt(w, 'zombie', win, c.x + t.x * Z[0] + win.dx * Z[1], c.y + t.y * Z[0] + win.dy * Z[1]);
    z.zstate = 'out';
    z.hp = z.maxHp = 5000;
    z.zstunUntil = 1e9;
    if (lineClear(w.map, REACH_BLOCK, p.x, p.y, z.x, z.y)) continue;
    tried++;
    const n = Math.round((TM_MELEE.tap + TM_FEEL.melee_sledge.charge + 0.05) / DT);
    let hit = false;
    for (let i = 0; i < n + 60; i++) for (const e of step(w, p, { aimX: z.x, aimY: z.y, firePressed: i === 0, fireHeld: i < n })) if (e.type === 'tmhit' && e.id === z.id) hit = true;
    assert.equal(hit, false, '牆擋住了');
  }
  assert.ok(tried > 0, '有試到牆擋住的位置');
});

test('被打倒在地：後來比較短的不會蓋掉比較長的；抓著人的被打倒會放開', () => {
  const { w, p, zs } = fight('melee_sledge');
  const z = zs[0];
  const n = Math.round((TM_MELEE.tap + TM_FEEL.melee_sledge.charge + 0.05) / DT);
  for (let i = 0; i < n + 30 && !z.tmDown; i++) step(w, p, { firePressed: i === 0, fireHeld: i < n });
  assert.ok(z.tmDown, '重擊打倒');
  z.tmDown.until = w.time + 9; // 還要躺很久
  for (let i = 0; i < 60; i++) step(w, p, {}); // 被打退的滑完
  const long = z.tmDown.until;
  // 另一個人輕擊（超重的輕擊也打倒，比較短）
  const q = w.players[1];
  q.x = z.x - 0.9;
  q.y = z.y;
  q.angle = 0;
  q.slot = 2;
  q.melee = makeItem(w, 'melee_sledge');
  let hit = false;
  for (let i = 0; i < 40; i++) {
    const inputs = new Map(w.players.map((o) => [o.id, emptyInput()]));
    inputs.set(q.id, { ...emptyInput(), aimX: z.x, aimY: z.y, firePressed: i === 0, fireHeld: i === 0 });
    stepWorldMulti(w, inputs);
    if (w.events.splice(0).some((e) => e.type === 'tmhit' && e.by === q.id)) hit = true;
  }
  assert.ok(hit, '第二個人打中了');
  assert.ok(z.tmDown && z.tmDown.until >= long - 1e-9, '還是躺到原本那麼久');
  // 纏人屍抓著人：被打倒就放開
  const G = fight('melee_sledge', [[1, 0]], 5000, 'grabber');
  const g = G.zs[0];
  const victim = G.w.players[1];
  g.zstunUntil = 0; // 暈住的本來就會放開：這裡要沒暈住、正抓著人
  victim.x = g.x + 0.6;
  victim.y = g.y;
  g.grab = { id: victim.id };
  victim.pinned = { by: g.id };
  const n2 = Math.round((TM_MELEE.tap + TM_FEEL.melee_sledge.charge + 0.05) / DT);
  for (let i = 0; i < n2 + 30 && !g.tmDown; i++) {
    step(G.w, G.p, { firePressed: i === 0, fireHeld: i < n2 });
    if (!g.tmDown) {
      g.grab = { id: victim.id }; // 打倒之前一直抓著
      victim.pinned = { by: g.id };
    }
  }
  assert.ok(g.tmDown, '纏人屍被打倒');
  assert.equal(g.grab, null, '放開了');
  assert.equal(victim.pinned, null, '被抓的人自由了');
});

test('開車的時候按 F：旁邊有踹不動的重屍，照樣踹得動的那一隻', () => {
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 2 });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  for (const e of w.entities) if (e.horde) e.despawn = true;
  const p = w.players[0];
  const win = w.zm.windows.find((q) => q.dy !== 0);
  p.x = win.ix;
  p.y = win.iy;
  const big = spawnHordeAt(w, 'armored', win, win.ax, win.ay);
  big.zstate = 'tear';
  const normal = spawnHordeAt(w, 'zombie', win, win.ax + 0.6, win.ay);
  normal.zstate = 'tear';
  const ins = new Map(w.players.map((q) => [q.id, emptyInput()]));
  ins.set(p.id, { ...emptyInput(), throw: 'smoke', aimX: win.ax, aimY: win.ay });
  stepWorldMulti(w, ins);
  assert.equal(normal.zstate, 'out', '踹得動的被踹下去');
  assert.ok(!w.events.some((e) => e.type === 'tkick' && e.heavy), '不會說「太重了」');
});

test('拿著槍按著右鍵（瞄準）換成近戰：不會多推一下；放開再按才推', () => {
  const { w, p } = fight('melee_bat', []);
  p.slot = 0;
  for (let i = 0; i < 5; i++) step(w, p, { aiming: true });
  let shoves = 0;
  for (let i = 0; i < 30; i++) for (const e of step(w, p, { aiming: true, slot: i === 0 ? 2 : -1 })) if (e.type === 'tmshove') shoves++;
  assert.equal(p.slot, 2);
  assert.equal(shoves, 0, '按著右鍵換武器不算');
  step(w, p, {});
  for (let i = 0; i < 20; i++) for (const e of step(w, p, { aiming: true })) if (e.type === 'tmshove') shoves++;
  assert.equal(shoves, 1, '放開再按：推');
});

test('加入的人的畫面（玩法介紹只有 wait）：按「開始」不會出錯', () => {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  w.zm.train.intro = { wait: [w.players[0].id] };
  assert.equal(trainIntroDone(w, w.players[0].id), false);
});
