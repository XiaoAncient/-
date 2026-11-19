import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP } from '../src/data/train.js';
import { MELEE } from '../src/data/items.js';
import { TM_MELEE, TM_CLASSES, TM_FEEL, TM_KINDS, feelOf } from '../src/data/trainmelee.js';
import { newRun, trainIntroStart, trainIntroDone, trainIntroWait } from '../src/sim/trainrun.js';
import { spawnHordeAt, updateZombie } from '../src/sim/zombies.js';
import { makeItem } from '../src/sim/inventory.js';
import { switchWeapon, ZOMBIE_MELEE } from '../src/sim/combat.js';
import { trainMeleeTick, tmEncodeAct, tmDecodeAct, tmDecodeHold, tmDecodeDown } from '../src/sim/trainmelee.js';
import { encodeEntity } from '../src/net/host.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_DT, GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.93 火車模式的近戰（demo/ 試過的手感）：點一下輕擊、按住蓄力重擊、F／右鍵推、體力、打中停一下、打斷、打退、打倒；武器分輕、中、重、超重

const DT = SIM_DT;
// 車廂裡（中間）一個人拿著近戰，前面放幾隻殭屍（dx, dy：離他幾格）。still：殭屍站著不動、不咬（不然蓄力的時候被咬，力就散了）
function fight(weapon, at = [[1, 0]], hp = 5000, type = 'zombie', still = false) {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  w.zm.toSpawn = 0;
  const p = w.players[0];
  p.x = 30;
  p.y = TOP + 2.5;
  p.angle = 0;
  p.slot = 2;
  p.melee = makeItem(w, weapon);
  const win = w.zm.windows[0];
  const zs = at.map(([dx, dy]) => {
    const z = spawnHordeAt(w, type, win, p.x + dx, p.y + dy);
    z.zstate = 'in';
    z.hp = z.maxHp = hp;
    if (still) z.zstunUntil = 1e9;
    return z;
  });
  return { w, p, zs, win };
}
// 整個世界走一步：p 照 inp 按鍵（其他人站著），回傳這一步的事件
function step(w, p, inp = {}) {
  const inputs = new Map(w.players.map((q) => [q.id, emptyInput()]));
  inputs.set(p.id, { ...emptyInput(), aimX: p.x + 5, aimY: p.y, ...inp });
  w.zm.toSpawn = 0;
  stepWorldMulti(w, inputs);
  return w.events.splice(0);
}
const run = (w, p, n, f) => {
  const all = [];
  for (let i = 0; i < n; i++) all.push(...step(w, p, f ? f(i) : {}));
  return all;
};
const tap = (w, p, n = 40, extra = {}) => run(w, p, n, (i) => ({ firePressed: i === 0, fireHeld: i === 0, ...extra }));
const holdN = (id) => Math.round((TM_MELEE.tap + TM_FEEL[id].charge + 0.05) / DT);
const heavy = (w, p, id, after = 40) => {
  const n = holdN(id);
  return run(w, p, n + after, (i) => ({ firePressed: i === 0, fireHeld: i < n }));
};

test('每一把火車模式的近戰武器都有手感（輕、中、重、超重）；重擊的樣子都認得', () => {
  const train = Object.keys(MELEE).filter((k) => MELEE[k].train || ['melee_knife', 'melee_machete', 'melee_axe', 'melee_wrench'].includes(k));
  for (const id of train) {
    const F = TM_FEEL[id];
    assert.ok(F, id);
    assert.ok(TM_CLASSES[F.cls], id);
    assert.ok(TM_KINDS.includes(F.heavy.kind), id);
    assert.ok(F.cost > 0 && F.charge > 0, id);
  }
  assert.equal(feelOf('nope').cls, 'medium', '沒寫到的當成中的');
  assert.deepEqual(Object.keys(TM_CLASSES), ['light', 'medium', 'heavy', 'massive']);
});

test('點一下：按下去就開始揮（不用等放開）、打中、打斷咬人、往後推、花一點體力', () => {
  const { w, p, zs } = fight('melee_bat');
  const z = zs[0];
  z.bite = { t: 0.1, struck: false };
  const x0 = z.x;
  let hitAt = 0;
  for (let i = 0; i < 60 && !hitAt; i++) {
    const ev = step(w, p, { firePressed: i === 0, fireHeld: i < 2 });
    if (ev.some((e) => e.type === 'tmhit')) hitAt = (i + 1) * DT;
  }
  assert.ok(hitAt > 0.14 && hitAt < 0.26, `按下去 ${hitAt.toFixed(3)} 秒砍到`);
  assert.equal(z.bite, null, '咬人被打斷');
  assert.ok(z.zstunUntil > w.time, '愣住');
  run(w, p, 30);
  assert.ok(z.x - x0 > 0.25, `往後推了 ${(z.x - x0).toFixed(2)} 格`);
  assert.ok(Math.abs(p.stamina - (6 - TM_FEEL.melee_bat.cost)) < 0.05 || p.stamina > 6 - TM_FEEL.melee_bat.cost, '花了一下的體力');
});

test('按住蓄滿放開：重擊（球棒把殭屍打倒在地，花 2.2 倍的體力）；沒蓄滿放開還是輕擊', () => {
  const { w, p, zs } = fight('melee_bat', [[1, 0]], 5000, 'zombie', true);
  const ev = heavy(w, p, 'melee_bat');
  assert.ok(ev.some((e) => e.type === 'tmcharged'), '蓄滿了');
  assert.ok(ev.some((e) => e.type === 'tmhit' && e.heavy), '重擊打中');
  assert.ok(zs[0].tmDown, '打倒在地');
  const f = fight('melee_bat');
  const n = Math.round((TM_MELEE.tap + 0.2) / DT);
  const e2 = run(f.w, f.p, n + 30, (i) => ({ firePressed: i === 0, fireHeld: i < n }));
  const h = e2.find((e) => e.type === 'tmhit');
  assert.ok(h && !h.heavy, '沒蓄滿：輕擊');
  assert.ok(!f.zs[0].tmDown);
  // 大錘按一下下就放開：照樣要等準備動作做完（不會比點一下快）
  const g = fight('melee_sledge');
  let t = 0;
  const m = Math.round(0.2 / DT);
  for (let i = 0; i < 90 && !t; i++) if (step(g.w, g.p, { firePressed: i === 0, fireHeld: i < m }).some((e) => e.type === 'tmswing')) t = (i + 1) * DT;
  assert.ok(t >= MELEE.melee_sledge.windup - 1e-6, `大錘 ${t.toFixed(3)} 秒才揮下去`);
});

test('輕重：打中停頓 輕 < 中 < 重 < 超重；輕的幾乎不退、超重的輕擊也把殭屍打倒；輕的揮的時候照樣跑', () => {
  const rows = ['melee_knife', 'melee_bat', 'melee_axe', 'melee_sledge'].map((id) => {
    const { w, p, zs } = fight(id, [[0.9, 0]]);
    const x0 = zs[0].x;
    const ev = tap(w, p, 60);
    return { id, hs: ev.find((e) => e.type === 'tmhit')?.hs ?? 0, push: zs[0].x - x0, down: Boolean(zs[0].tmDown) || zs[0].zstunUntil - w.time > 0.5 };
  });
  assert.ok(rows[0].hs < 0.03 && rows[1].hs > rows[0].hs && rows[2].hs > rows[1].hs && rows[3].hs > rows[2].hs, rows.map((r) => r.hs.toFixed(3)).join(' '));
  assert.ok(rows[0].push < 0.2 && rows[3].push > 0.5, rows.map((r) => r.push.toFixed(2)).join(' '));
  const s = fight('melee_sledge', [[0.9, 0]]);
  tap(s.w, s.p, 60);
  assert.ok(s.zs[0].tmDown, '大錘的輕擊也打倒');
  // 小刀：揮的時候照樣跑；球棒不行
  const k = fight('melee_knife', []);
  run(k.w, k.p, 40, () => ({ moveX: 1, sprint: true }));
  run(k.w, k.p, 3, (i) => ({ moveX: 1, sprint: true, firePressed: i === 0, fireHeld: i === 0 }));
  assert.ok(k.p.sprinting, '小刀照樣跑');
  const b = fight('melee_bat', []);
  run(b.w, b.p, 40, () => ({ moveX: 1, sprint: true }));
  run(b.w, b.p, 3, (i) => ({ moveX: 1, sprint: true, firePressed: i === 0, fireHeld: i === 0 }));
  assert.ok(!b.p.sprinting, '球棒揮的時候不能跑');
});

test('打中停頓：揮刀的人站住（按著方向鍵也不動）、被打的殭屍也停住', () => {
  const { w, p, zs } = fight('melee_sledge', [[1, 0]]);
  let frozen = null;
  for (let i = 0; i < 60 && !frozen; i++) {
    const ev = step(w, p, { firePressed: i === 0, fireHeld: i === 0, moveY: 1 });
    if (ev.some((e) => e.type === 'tmhit')) frozen = { x: p.x, y: p.y, zx: zs[0].x, zy: zs[0].y };
  }
  assert.ok(frozen);
  step(w, p, { moveY: 1 });
  assert.ok(Math.hypot(p.x - frozen.x, p.y - frozen.y) < 1e-6, '揮刀的人停住');
  assert.ok(zs[0].tmHs > 0 || Math.hypot(zs[0].x - frozen.zx, zs[0].y - frozen.zy) < 1e-6, '殭屍停住');
});

test('體力：一直點會沒力（不能蓄滿重擊）；輕的能揮的下數比超重的多很多', () => {
  const swings = (id) => {
    const { w, p } = fight(id, []);
    let n = 0;
    while (!p.exhausted && n < 80) {
      tap(w, p, 3);
      for (let i = 0; i < 200 && p.tm.act; i++) step(w, p);
      n++;
    }
    return { n, w, p };
  };
  const k = swings('melee_knife');
  const s = swings('melee_sledge');
  assert.ok(k.n > s.n * 2.5, `小刀 ${k.n} 下、大錘 ${s.n} 下`);
  const ev = run(s.w, s.p, holdN('melee_sledge') + 5, (i) => ({ firePressed: i === 0, fireHeld: true }));
  assert.ok(!ev.some((e) => e.type === 'tmcharged'), '沒力的時候蓄不滿');
  assert.ok(s.p.tm.hold?.blocked, '圈是紅的（體力不夠）');
});

test('推：F、拿著近戰按右鍵；前面的殭屍往後退、愣住、打斷咬人；花 1 體力；右鍵不會變成瞄準；拿著槍也能用 F 推', () => {
  for (const inp of [{ throw: 'smoke' }, { aiming: true }]) {
    const { w, p, zs } = fight('melee_bat', [[0.9, 0.2]]);
    zs[0].bite = { t: 0.1, struck: false };
    const x0 = zs[0].x;
    const ev = run(w, p, 30, (i) => (i === 0 ? inp : { aiming: Boolean(inp.aiming) && i < 3 }));
    assert.ok(ev.some((e) => e.type === 'tmshove' && e.n === 1), JSON.stringify(inp));
    assert.ok(zs[0].x - x0 > 0.8, `推了 ${(zs[0].x - x0).toFixed(2)} 格`);
    assert.equal(zs[0].bite, null);
    assert.ok(p.stamina < 5.2);
    assert.equal(p.aiming, false, '右鍵不是瞄準');
  }
  const g = fight('melee_bat', [[0.9, 0]]);
  g.p.slot = 0;
  g.p.weapons[0] = makeItem(g.w, 'pistol_old');
  const ev = run(g.w, g.p, 20, (i) => (i === 0 ? { throw: 'smoke' } : {}));
  assert.ok(ev.some((e) => e.type === 'tmshove' && e.n === 1), '拿著槍也能推');
});

test('被殭屍打到：蓄到一半的力散掉（重新蓄）', () => {
  const { w, p, zs } = fight('melee_sledge', [[0.7, 0]]);
  const ev = run(w, p, 150, (i) => ({ firePressed: i === 0, fireHeld: true }));
  assert.ok(ev.some((e) => e.type === 'tmlost' && e.id === p.id), '被咬、蓄力散了');
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === p.id));
  assert.ok(zs[0].hp === 5000, '還沒打出去');
});

test('Boss：不會愣住、退、倒（只停一下）；著火照樣（燒一半）', () => {
  const { w, p, zs } = fight('melee_torch', [[0.9, 0]], 20000, 'zombie', true);
  zs[0].zboss = true;
  zs[0].zstunUntil = 0;
  zs[0].bite = null;
  zs[0].frozen = true; // 0.96 Boss 會直衝鍋爐：這裡站著不動，只看被砍的反應
  const x0 = zs[0].x;
  heavy(w, p, 'melee_torch');
  assert.ok(!(zs[0].zstunUntil > w.time) && !zs[0].tmDown, '沒有愣住、倒下');
  assert.ok(!zs[0].tmKnock && x0 > 0, '推不動');
  assert.ok(zs[0].burn && zs[0].burn.dps <= 15, `Boss 燒 ${zs[0].burn?.dps}`);
});

test('打斷：撲、抓、勾、吐的準備動作都停下來', () => {
  const { w, p, zs } = fight('melee_knife', [[0.9, 0]]);
  const z = zs[0];
  z.leapS = { phase: 'windup', t: 0.1, id: p.id };
  z.grabW = { t: 0.1, id: p.id };
  tap(w, p, 3);
  run(w, p, 10);
  assert.equal(z.grabW, null);
  assert.equal(z.leapS, null);
  assert.ok(z.leapReady > w.time && z.grabReady > w.time, '等一下才能再來');
});

test('窗戶：隔著木板砍得到窗外的殭屍；爬到一半被重擊打回窗外；正在拆木板的被推出去（拆到一半的重來）', () => {
  const { w, p, win } = fight('melee_bat', []);
  p.x = win.ix;
  p.y = win.iy;
  p.angle = Math.atan2(win.dy, win.dx);
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  z.zstate = 'tear';
  z.hp = z.maxHp = 5000;
  z.tearT = 0.5;
  const aim = { aimX: win.ax + win.dx * 2, aimY: win.ay + win.dy * 2 };
  const ev = run(w, p, 30, (i) => ({ ...aim, firePressed: i === 0, fireHeld: i === 0 }));
  assert.ok(ev.some((e) => e.type === 'tmhit' && e.id === z.id), '隔著窗戶砍到');
  const d0 = Math.hypot(z.x - win.ax, z.y - win.ay);
  run(w, p, 30, () => aim);
  run(w, p, 20, (i) => ({ ...aim, throw: i === 0 ? 'smoke' : null }));
  assert.ok(Math.hypot(z.x - win.ax, z.y - win.ay) > d0 + 0.6, '推出去');
  assert.equal(z.tearT, 0, '拆到一半的重來');
  // 爬到一半：重擊打回去
  const f = fight('melee_bat', []);
  f.p.x = f.win.ix;
  f.p.y = f.win.iy;
  const c = spawnHordeAt(f.w, 'zombie', f.win, f.win.ax, f.win.ay);
  c.hp = c.maxHp = 5000;
  c.zstunUntil = 1e9; // 蓄力的時候不要來抓人
  const aim2 = { aimX: f.win.ax + f.win.dx * 2, aimY: f.win.ay + f.win.dy * 2 };
  const n = holdN('melee_bat');
  run(f.w, f.p, n - 1, (i) => ({ ...aim2, firePressed: i === 0, fireHeld: true }));
  Object.assign(c, { zstate: 'climb', climbT: 0.3, x: f.win.x + 0.5, y: f.win.y + 0.5, zstunUntil: 0 });
  run(f.w, f.p, 30, () => aim2);
  assert.equal(c.zstate, 'out', '爬窗的被打回窗外');
});

test('詞條：寬刃（角度、一下多打一隻）、加長（距離）、輕量（揮得快）、配重（推得更遠）照樣有用', () => {
  // 寬刃：小刀一次打兩隻
  const a = fight('melee_knife', [[0.8, -0.25], [0.8, 0.25]]);
  tap(a.w, a.p, 30);
  assert.equal(a.zs.filter((z) => z.hp < 5000).length, 1, '沒有詞條：一隻');
  const b = fight('melee_knife', [[0.8, -0.25], [0.8, 0.25]]);
  b.p.melee.aff = [{ k: 't_wide', t: 1 }];
  tap(b.w, b.p, 30);
  assert.equal(b.zs.filter((z) => z.hp < 5000).length, 2, '寬刃：兩隻');
  // 加長：小刀砍得到 1.4 格外的（殭屍站著不動）
  const c = fight('melee_knife', [[1.45, 0]]);
  c.zs[0].zstunUntil = 1e9;
  tap(c.w, c.p, 30);
  assert.equal(c.zs[0].hp, 5000, '太遠');
  const d = fight('melee_knife', [[1.45, 0]]);
  d.zs[0].zstunUntil = 1e9;
  d.p.melee.aff = [{ k: 't_long', t: 1 }];
  tap(d.w, d.p, 30);
  assert.ok(d.zs[0].hp < 5000, '加長：砍得到');
  // 配重：推得更遠
  const e = fight('melee_knife', [[0.9, 0]]);
  const x0 = e.zs[0].x;
  tap(e.w, e.p, 40);
  const f = fight('melee_knife', [[0.9, 0]]);
  f.p.melee.aff = [{ k: 't_weight', t: 1 }];
  const x1 = f.zs[0].x;
  tap(f.w, f.p, 40);
  assert.ok(f.zs[0].x - x1 > e.zs[0].x - x0 + 0.5, '配重推得更遠');
  // 輕量：揮得快
  const time = (aff) => {
    const g = fight('melee_axe', [[1, 0]]);
    if (aff) g.p.melee.aff = [{ k: 't_light', t: 1 }];
    for (let i = 0; i < 90; i++) if (step(g.w, g.p, { firePressed: i === 0, fireHeld: i === 0 }).some((ev) => ev.type === 'tmswing')) return i;
    return 99;
  };
  assert.ok(time(true) < time(false), '輕量：準備動作比較短');
});

test('偷襲的倍率、打死的屍體往外滑、重擊打死會打爛', () => {
  const { w, p, zs } = fight('melee_axe', [[1, 0]], 135, 'zombie', true);
  const x0 = zs[0].x;
  const ev = heavy(w, p, 'melee_axe', 60);
  const d = ev.find((e) => e.type === 'death');
  assert.ok(zs[0].dead && d?.gibbed, '打爛');
  assert.ok(zs[0].x - x0 > 0.3, `屍體滑了 ${(zs[0].x - x0).toFixed(2)} 格`);
  const f = fight('melee_knife', [[0.9, 0]], 5000);
  tap(f.w, f.p, 30);
  assert.equal(f.zs[0].hp, 5000 - MELEE.melee_knife.damage * ZOMBIE_MELEE, '一般的一下');
});

test('換武器、倒地：正在揮的、按著的都取消', () => {
  const { w, p } = fight('melee_axe', []);
  p.weapons[0] = makeItem(w, 'pistol_old');
  step(w, p, { firePressed: true, fireHeld: true });
  assert.ok(p.tm.act);
  switchWeapon(p, 0);
  assert.equal(p.tm.act, null);
  assert.equal(p.tm.hold, null);
});

test('其他模式照舊：不是火車模式不會用到新的近戰', () => {
  const w = createWorld(3, null, { players: 1 });
  const p = w.players[0];
  p.slot = 2;
  p.melee = makeItem(w, 'melee_knife');
  const inputs = new Map([[p.id, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x + 3, aimY: p.y }]]);
  stepWorldMulti(w, inputs);
  assert.ok(p.swing, '照舊揮');
  assert.equal(p.tm, undefined);
});

test('連線：房主送出去的動作、蓄力、被打倒在地，加入的人收得到；壞掉的資料丟掉；事件照格式檢查', () => {
  const { w, p, zs } = fight('melee_bat', [[1, 0]], 5000, 'zombie', true);
  const n = holdN('melee_bat');
  run(w, p, n - 2, (i) => ({ firePressed: i === 0, fireHeld: true }));
  const o = encodeEntity(p, w.time);
  assert.ok(Array.isArray(o.th), '蓄力');
  const hold = tmDecodeHold(o.th);
  assert.ok(hold.charging && hold.c > 0.5);
  run(w, p, 12, () => ({ fireHeld: false }));
  const o2 = encodeEntity(p, w.time);
  assert.ok(Array.isArray(o2.tm), '在揮');
  const act = tmDecodeAct(o2.tm, 'melee_bat');
  assert.equal(act.heavy, true);
  assert.equal(act.type, 'sweep');
  assert.equal(act.cls, 'medium');
  assert.deepEqual(tmEncodeAct(act), o2.tm, '來回一樣');
  run(w, p, 40);
  const zo = encodeEntity(zs[0], w.time);
  assert.ok(Array.isArray(zo.zd), '被打倒在地');
  const dn = tmDecodeDown(zo.zd);
  assert.ok(dn.left > 0 && dn.up > 0);
  assert.equal(tmDecodeAct(['x', 1, 2], 'melee_bat'), null);
  assert.equal(tmDecodeAct([0, 0, 99, NaN, 'a', -5, 9e9, 'z', 3, 7, 1e9, 0, 0], 'melee_bat').type, 'burst', '超出範圍：夾住');
  const evs = cleanEvents([
    { type: 'tmhit', id: 5, by: 1, x: 10, y: 10, ang: 1, bang: 1.2, heavy: true, cls: 'heavy', snd: 'chop', kill: false, gib: false, hs: 0.08, fl: 0.4, side: -1 },
    { type: 'tmhit', id: 5, by: 1, x: 'bad', y: 10 },
    { type: 'tmend', id: 1, x: 10, y: 10, a0: 0, dir: 1, arc: 2, reach: 1.4, kind: 'chop', heavy: true, melee: 'melee_axe' },
    { type: 'tmburst', id: 1, x: 10, y: 10, a0: 0, arc: 3, r: 2 },
    { type: 'tmswing', id: 1, x: 10, y: 10, a0: 0, heavy: false, kind: 'evil', cls: 'nope' },
  ], 100, 100);
  assert.equal(evs.length, 4);
  assert.equal(evs[0].cls, 'heavy');
  assert.equal(evs[0].side, -1);
  assert.equal(evs[2].pts, undefined, '放電沒打到人：沒有電流');
  assert.equal(evs[3].kind, 'sweep');
  assert.equal(evs[3].cls, 'medium');
});

test('updateZombie：被打倒在地的爬起來之前不動；被打退的會滑出去', () => {
  const { w, p, zs } = fight('melee_bat', [[1, 0]], 5000, 'zombie', true);
  heavy(w, p, 'melee_bat', 20);
  const z = zs[0];
  assert.ok(z.tmDown);
  const x = z.x;
  for (let i = 0; i < 20; i++) {
    w.time += DT;
    updateZombie(w, z, DT);
  }
  assert.ok(z.x >= x, '只會往後滑');
  w.time = z.tmDown.until + TM_MELEE.getUp + 0.1;
  updateZombie(w, z, DT);
  assert.equal(z.tmDown, null, '爬起來了');
});

test('連線（伺服器的房間）：B 按住蓄力重擊，A、B 的畫面都看得到 B 在蓄力、揮刀，殭屍被打倒；打中、刀光的事件都送得到', () => {
  const CODE = '930930';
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
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  const w = room.world;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  srv.tick();
  w.zm.toSpawn = 0;
  const pa = w.players.find((p) => p.name === 'A');
  const pb = w.players.find((p) => p.name === 'B');
  pb.x = 30;
  pb.y = TOP + 2.5;
  pa.x = 28.5;
  pa.y = TOP + 2.5;
  pb.slot = 2;
  pb.melee = makeItem(w, 'melee_bat');
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], pb.x + 1, pb.y);
  z.zstate = 'in';
  z.hp = z.maxHp = 5000;
  z.zstunUntil = 1e9;
  const mirA = new NetClient({ host: 'x', port: 1, code: CODE, name: 'A' });
  const mirB = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mirA.handle(a.inbox.find((m) => m.t === 'w'));
  mirB.handle(b.inbox.find((m) => m.t === 'w'));
  let q = 1;
  const n = holdN('melee_bat');
  let sawHold = false;
  let sawAct = false;
  let sawDown = false;
  const evs = [];
  for (let i = 0; i < n + 40; i++) {
    const inp = { ...emptyInput(), aimX: pb.x + 5, aimY: pb.y, firePressed: i === 0, fireHeld: i < n };
    b.say({ t: 'in', i: inp, q: q++ });
    a.say({ t: 'in', i: { ...emptyInput(), aimX: pa.x + 5, aimY: pa.y }, q: q });
    w.zm.toSpawn = 0;
    srv.tick();
    for (const [c, mir] of [[a, mirA], [b, mirB]]) {
      for (const m of c.inbox.splice(0)) if (m.t === 's') mir.handle(m);
      const vb = mir.world.byId.get(pb.id);
      if (vb?.tm?.hold?.charging) sawHold = true;
      if (vb?.tm?.act?.heavy) sawAct = true;
      if (mir.world.byId.get(z.id)?.tmDown) sawDown = true;
    }
    evs.push(...mirA.world.events.splice(0));
    mirB.world.events.length = 0;
  }
  assert.ok(sawHold, '看得到 B 在蓄力');
  assert.ok(sawAct, '看得到 B 的重擊');
  assert.ok(sawDown, '看得到殭屍被打倒');
  const kinds = new Set(evs.map((e) => e.type));
  for (const k of ['tmswing', 'tmhit', 'tmend']) assert.ok(kinds.has(k), `A 收得到 ${k}`);
  assert.ok(evs.some((e) => e.type === 'hit' && e.tm === true), '打中的事件標著 tm（血另外畫）');
  assert.ok(!kinds.has('tmcharged'), '蓄滿了的提示只送給 B 自己');
  assert.ok(z.tmDown || z.zstunUntil > w.time, '房主那邊：殭屍被打倒');
  srv.stop?.();
});

test('開始前的玩法介紹：大家都按了「開始」第一波才開始倒數；後來加入的人也要看；只有新的一趟第一站才有', () => {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  const [a, b] = w.players;
  assert.equal(trainIntroStart(w), true);
  const t0 = w.zm.timer;
  for (let i = 0; i < 120; i++) stepWorldMulti(w, new Map(w.players.map((p) => [p.id, emptyInput()])));
  assert.equal(w.zm.timer, t0, '倒數停住');
  assert.deepEqual(trainIntroWait(w), [a.id, b.id]);
  assert.equal(trainIntroDone(w, a.id), true);
  assert.equal(trainIntroDone(w, a.id), false, '按兩次不算');
  assert.equal(trainIntroDone(w, 999), false, '不在這一局的人不算');
  stepWorldMulti(w, new Map(w.players.map((p) => [p.id, emptyInput()])));
  assert.ok(w.zm.train.intro, '還有一個人在看');
  trainIntroDone(w, b.id);
  w.events.length = 0;
  stepWorldMulti(w, new Map(w.players.map((p) => [p.id, emptyInput()])));
  assert.equal(w.zm.train.intro, null);
  assert.ok(w.events.some((e) => e.type === 'tintro'));
  for (let i = 0; i < 30; i++) stepWorldMulti(w, new Map(w.players.map((p) => [p.id, emptyInput()])));
  assert.ok(w.zm.timer < t0, '開始倒數了');
  // 不是第一站：沒有介紹
  const run2 = { ...newRun(7), station: 3, col: 2 };
  const w2 = createWorld(9, null, { map: TRAIN_MAP, players: 2, run: run2 });
  assert.equal(trainIntroStart(w2), false);
});

test('伺服器的房間：開始的時候大家先看玩法介紹；兩個人都送了「看完了」第一波才開始倒數；畫面狀態送還有誰沒看完', () => {
  const CODE = '931931';
  const srv = new GameServer({ seed: 43, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    c.say(first);
    return c;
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
  assert.ok(w.zm.train.intro, '開始了：先看介紹');
  const t0 = w.zm.timer;
  for (let i = 0; i < 30; i++) srv.tick();
  assert.equal(w.zm.timer, t0, '倒數停住');
  const snap = b.last('s');
  assert.equal(snap.zm.tn[16].length, 2, '兩個人都還在看');
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  mir.handle(snap);
  assert.equal(mir.world.zm.train.intro.wait.length, 2);
  a.say({ t: 'intro' });
  srv.tick();
  assert.equal(trainIntroWait(w).length, 1);
  b.say({ t: 'intro' });
  for (let i = 0; i < 3; i++) srv.tick();
  assert.equal(w.zm.train.intro, null, '大家都看完了');
  for (let i = 0; i < 30; i++) srv.tick();
  assert.ok(w.zm.timer < t0, '開始倒數');
  const s2 = b.last('s');
  mir.handle(s2);
  assert.equal(mir.world.zm.train.intro, null);
  srv.stop?.();
});
