import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, LOOT_DOOR, TRAIN_WINDOWS } from '../src/data/train.js';
import { PASS, PASS_TYPES, PASS_IDS } from '../src/data/trainpass.js';
import { ITEMS, MELEE } from '../src/data/items.js';
import { routeMap, stationSeed, nextChoices, nextRun, nextWorldRun, newRun, cleanRun, publicRun } from '../src/sim/trainrun.js';
import { inTrain } from '../src/sim/trainloot.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { findPath } from '../src/sim/pathfind.js';
import { findInteractable } from '../src/sim/containers.js';
import { dealDamage } from '../src/sim/combat.js';
import { affixNeed } from '../src/sim/traincraft.js';
import { B } from '../src/sim/tiles.js';
import { spawnPassenger, passengerUse, passOut, fuelMul, passHas, passEncode, passDecode, passEncodeList, passDecodeList, cleanPass } from '../src/sim/trainpass.js';
import { encodeEntity } from '../src/net/host.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_DT, GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.94（D 批）：避難乘客。車站、搜刮站有人躲著（喊救命）；按 E 帶他走（你蹲他也蹲）；帶回車上坐 1～2 站，下車給報酬；
//   車上最多 2 個，每個多燒兩成燃料；醫生、鐵路技師、獵人、退伍軍人、鐵匠、司爐、小孩、老奶奶；殭屍貼著會咬他

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n, f) => {
  const ev = [];
  for (let i = 0; i < n; i++) {
    stepWorldMulti(w, f ? f(i) : idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
};
const tidx = (id) => PASS_IDS.indexOf(id);
function stationRun(type = 'loot', seed0 = 1) {
  for (let seed = seed0; seed < 2000; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === type);
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}
const world = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
// 離 (x, y) 最近的空地
function freeNear(w, x, y) {
  for (let r = 0; r < 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = Math.floor(x) + dx;
        const ty = Math.floor(y) + dy;
        if (w.map.inBounds(tx, ty) && w.map.getBlock(tx, ty) === 0) return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  }
  return null;
}
const living = (w) => w.entities.filter((e) => e.tpass && !e.dead);

test('資料：八種乘客；下車給的東西都認得；在車上的幫忙、報酬都有寫', () => {
  // 1.38.0：14 種一般的＋4 種搗蛋的（新的加在後面：連線送的是第幾個）
  assert.equal(PASS_TYPES.length, 18);
  assert.deepEqual(PASS_IDS.slice(0, 8), ['doctor', 'tech', 'hunter', 'veteran', 'smith', 'stoker', 'child', 'granny']);
  for (const t of PASS_TYPES) {
    assert.ok(t.name && t.help && t.giveText, t.id);
    for (const [id] of t.give.items ?? []) assert.ok(ITEMS[id], id);
    for (const id of t.give.melee ?? []) assert.ok(MELEE[id], id);
  }
  for (const [id] of PASS.rare) assert.ok(id === 'bigammo' || ITEMS[id], id);
  assert.equal(PASS.max, 4); // 1.38.0（2026-11-26 使用者：2 → 4）
  assert.equal(PASS.fuel, 0.2);
});

test('躲著的人：車站、搜刮站大約一半（1.31.4 之前三成）；躲在離火車遠的房子裡（從車門走得到）；開車的時候、車上已經 2 個就沒有', () => {
  let n = 0;
  let has = 0;
  for (let s = 1; n < 60 && s < 4000; s++) {
    const run = stationRun('loot', s);
    if (!run) break;
    s = run.seed;
    n++;
    const w = world(run);
    const hide = living(w).filter((e) => e.tpass.s === 'hide');
    assert.ok(hide.length <= 1);
    if (!hide.length) continue;
    has++;
    const e = hide[0];
    assert.equal(w.map.getBlock(Math.floor(e.x), Math.floor(e.y)), 0, '不在牆裡');
    assert.ok(Math.hypot(e.x - LOOT_DOOR.x, e.y - LOOT_DOOR.y) > 12, '離火車遠');
    assert.ok(findPath(w.map, LOOT_DOOR.x, LOOT_DOOR.y + 1, Math.floor(e.x), Math.floor(e.y), 20000, false), '走得到');
    assert.ok(e.tpass.dest > run.station && e.tpass.dest <= run.station + PASS.ride[1], '坐 1～2 站');
  }
  assert.ok(n >= 40, `試了 ${n} 站`);
  assert.ok(has / n > PASS.chance - 0.2 && has / n < PASS.chance + 0.15, `${has}/${n} 站有人躲著`);
  // 車上已經坐滿（1.38.0：4 個）：不會再有人躲著
  for (let s = 1, k = 0; k < 40 && s < 4000; s++, k++) {
    const run = stationRun('loot', s);
    s = run.seed;
    run.pass = [{ t: 0, dest: 9 }, { t: 1, dest: 9 }, { t: 2, dest: 9 }, { t: 3, dest: 9 }];
    const w = world(run);
    assert.equal(living(w).filter((e) => e.tpass.s === 'hide').length, 0);
    assert.equal(living(w).filter((e) => e.tpass.s === 'aboard').length, 4, '車上的坐回位子');
  }
});

test('按 E：帶他走（跟著你走，靠近就停）；你蹲他也蹲（蹲著聽不到，走路聽得到）；叫他等、換人帶；帶他的人倒下了就在原地等', () => {
  const run = stationRun('loot');
  const w = world(run);
  const [a, b] = w.players;
  for (const e of living(w)) e.dead = true;
  const at = freeNear(w, 21.5, TOP + 9.5);
  a.x = at.x;
  a.y = at.y;
  const sp = freeNear(w, at.x + 5, at.y);
  const e = spawnPassenger(w, { t: tidx('doctor'), dest: run.station + 1 }, sp.x, sp.y, 'hide');
  // 面前的東西：乘客（按 E 帶他走）
  a.x = e.x - 1;
  a.y = e.y;
  a.angle = 0;
  const t = findInteractable(w, a);
  assert.equal(t?.kind, 'tpass');
  passengerUse(w, a, e.id);
  assert.equal(e.tpass.s, 'follow');
  assert.equal(e.tpass.lead, a.id);
  assert.ok(w.events.some((ev) => ev.type === 'tpassgo' && ev.by === a.id && ev.first));
  // 帶他的人走開：跟上來
  a.x = at.x;
  a.y = at.y;
  steps(w, 180);
  assert.ok(Math.hypot(e.x - a.x, e.y - a.y) < PASS.follow.gap + 0.8, '跟上來了');
  // 蹲著：他也蹲，走過來不出聲；站著走：殭屍聽得到
  a.crouching = true;
  e.x = sp.x;
  e.y = sp.y;
  const n0 = w.noises.filter((q) => q.sourceId === e.id).length;
  steps(w, 60);
  assert.equal(e.crouching, true);
  assert.equal(w.noises.filter((q) => q.sourceId === e.id).length, n0, '蹲著走聽不到');
  a.crouching = false;
  e.x = sp.x;
  e.y = sp.y;
  steps(w, 60);
  assert.ok(w.noises.filter((q) => q.sourceId === e.id).length > n0, '站著走：聽得到');
  // 叫他等、換人帶
  passengerUse(w, a, e.id);
  assert.equal(e.tpass.s, 'wait');
  passengerUse(w, b, e.id);
  assert.equal(e.tpass.lead, b.id);
  // 帶他的人倒下了：在原地等（誰都可以再帶）
  b.dead = true;
  const ev = steps(w, 2);
  assert.equal(e.tpass.s, 'wait');
  assert.ok(ev.some((q) => q.type === 'tpasswait'));
});

test('車上最多 4 個（跟著人走的也算；1.38.0：2 → 4）', () => {
  const run = stationRun('loot');
  const w = world(run);
  const a = w.players[0];
  for (const e of living(w)) e.dead = true;
  spawnPassenger(w, { t: 0, dest: 9 }, 15.5, TOP + 2.5, 'aboard');
  spawnPassenger(w, { t: 3, dest: 9 }, 13.5, TOP + 2.5, 'aboard');
  spawnPassenger(w, { t: 4, dest: 9 }, 12.5, TOP + 2.5, 'aboard');
  spawnPassenger(w, { t: 1, dest: 9 }, a.x + 1, a.y, 'follow');
  const e = spawnPassenger(w, { t: 2, dest: 9 }, a.x - 1, a.y, 'hide');
  passengerUse(w, a, e.id);
  assert.equal(e.tpass.s, 'hide');
  assert.ok(w.events.some((ev) => ev.type === 'notice' && /最多 4 個/.test(ev.text)));
});

test('帶回車上：走進車廂就算接到（坐到位子上）；開車的時候還沒上車的留在這一站', () => {
  const run = stationRun('loot');
  const w = world(run);
  const [a, b] = w.players;
  for (const e of living(w)) e.dead = true;
  w.map.setBlock(LOOT_DOOR.x, LOOT_DOOR.y, B.DOOR_OPEN);
  a.x = 20.5;
  a.y = TOP + 3.5;
  const out = freeNear(w, LOOT_DOOR.x + 0.5, LOOT_DOOR.y + 1.6);
  const e = spawnPassenger(w, { t: tidx('hunter'), dest: run.station + 1 }, out.x, out.y, 'hide');
  passengerUse(w, a, e.id);
  const ev = steps(w, 300);
  assert.equal(e.tpass.s, 'aboard', '進了車廂：接到了');
  assert.ok(inTrain(e));
  assert.ok(ev.some((q) => q.type === 'tpasson' && q.pt === tidx('hunter')));
  // 另一個還跟著 B 在車外
  const out2 = freeNear(w, 21.5, TOP + 10.5);
  b.x = out2.x;
  b.y = out2.y;
  const f = spawnPassenger(w, { t: tidx('child'), dest: run.station + 2 }, out2.x + 0.6, out2.y, 'hide');
  passengerUse(w, b, f.id);
  w.zm.train.next = nextChoices(w.zm.train.run)[0].node;
  const next = nextWorldRun(w);
  assert.deepEqual(next.pass.map(({ t, dest }) => ({ t, dest })), [{ t: tidx('hunter'), dest: run.station + 1 }], '在車上的跟著火車走（1.38.0 也記得上車的站、位子）');
  assert.deepEqual(next.passLost, [tidx('child')], '還沒上車的留在這一站');
  // 開車的世界：坐在位子上；一開始說一聲誰留在上一站
  const d = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 2, run: next });
  const sit = living(d);
  assert.equal(sit.length, 1);
  assert.equal(sit[0].tpass.s, 'aboard');
  assert.ok(inTrain(sit[0]));
  const dev = steps(d, 2);
  assert.ok(dev.some((q) => q.type === 'tpasslost' && q.pt === tidx('child')));
  assert.ok(!dev.some((q) => q.type === 'tpassoff'), '開車的路上不會下車');
});

test('到站：到了的下車給報酬（東西放在生活車廂地上；零件、燃料、材料是全隊的）；醫生每到一站全隊回兩成生命', () => {
  const run = stationRun('fight');
  run.pass = [{ t: tidx('doctor'), dest: run.station }, { t: tidx('tech'), dest: run.station }];
  const w = world(run);
  assert.equal(living(w).filter((e) => e.tpass.s === 'aboard').length, 0, '到站的不坐回位子（這一站躲著的人另外算）');
  for (const p of w.players) p.hp = 30;
  const parts = w.zm.train.run.parts;
  const ev = steps(w, 2);
  assert.ok(ev.filter((q) => q.type === 'tpassoff').length === 2);
  assert.ok(ev.some((q) => q.type === 'tpassheal'));
  for (const p of w.players) assert.ok(Math.abs(p.hp - (30 + p.maxHp * PASS.heal)) < 1e-6, '醫生：回兩成');
  assert.equal(w.zm.train.run.parts, parts + 25, '鐵路技師：零件 25');
  const piles = w.containers.filter((c) => c.kind === 'pile' && inTrain(c));
  const ids = piles.flatMap((c) => c.items.map((it) => it.id));
  assert.equal(ids.filter((id) => id === 'med_firstaid').length, 1);
  assert.equal(ids.filter((id) => id === 'med_bandage').length, 2);
  // 小孩、老奶奶：三樣稀有的；退伍軍人：一把近戰；司爐：燃料；鐵匠：材料；獵人：每人子彈＋手榴彈
  for (const id of ['child', 'granny', 'veteran', 'stoker', 'smith', 'hunter']) {
    const r = stationRun('fight');
    r.pass = [{ t: tidx(id), dest: r.station }];
    r.fuel = 3;
    const v = world(r);
    const fuel = v.zm.train.run.fuel;
    const mats = Object.values(v.zm.train.run.mats ?? {}).reduce((s, n) => s + n, 0);
    const before = v.players.map((p) => p.inv.reduce((s, it) => s + it.n, 0));
    steps(v, 2);
    const drops = v.containers.filter((c) => c.kind === 'pile' && inTrain(c)).flatMap((c) => c.items);
    const got = v.players.map((p, i) => p.inv.reduce((s, it) => s + it.n, 0) - before[i]);
    if (id === 'veteran') assert.ok(drops.some((it) => MELEE[it.id]), '近戰武器');
    if (id === 'stoker') assert.equal(v.zm.train.run.fuel, fuel + 2);
    if (id === 'smith') assert.equal(Object.values(v.zm.train.run.mats).reduce((s, n) => s + n, 0), mats + 10);
    if (id === 'hunter') {
      assert.equal(drops.filter((it) => it.id === 'throw_frag').length, 2);
      assert.ok(got.every((n) => n > 0), '每個人都拿到子彈');
    }
    if (id === 'child' || id === 'granny') assert.ok(drops.length + got.reduce((s, n) => s + n, 0) >= 3, '三樣稀有的');
  }
});

test('在車上的幫忙：鐵路技師（到站木板補滿、拆木板慢一半）、鐵匠（詞條便宜三成）、燃料（每個多兩成，司爐少一成）', () => {
  // 鐵路技師：到站木板補滿
  const run = stationRun('fight');
  run.boards = TRAIN_WINDOWS.map(() => 1);
  run.pass = [{ t: tidx('tech'), dest: run.station + 2 }];
  const w = world(run);
  for (const win of w.zm.windows) assert.equal(w.map.getBlock(win.x, win.y), B.BOARDS_6, '補滿了');
  assert.equal(passHas(w, 'tech'), true);
  // 拆木板慢一半：同一個窗戶，拆掉一片要的時間
  const tearTicks = (tech) => {
    const r = stationRun('fight');
    r.pass = tech ? [{ t: tidx('tech'), dest: r.station + 2 }] : [];
    const v = world(r);
    for (const e of v.entities) if (e.horde) e.despawn = true;
    for (const p of v.players) {
      p.x = 33.5;
      p.y = TOP + 2.5;
    }
    const win = v.zm.windows[0];
    const z = spawnHordeAt(v, 'zombie', win, win.ax, win.ay);
    z.zstate = 'tear';
    v.zm.state = 'active';
    v.zm.toSpawn = 0;
    for (let i = 1; i < 2000; i++) {
      v.zm.toSpawn = 0;
      stepWorldMulti(v, idle(v));
      if (v.map.getBlock(win.x, win.y) !== B.BOARDS_6) return i;
    }
    return Infinity;
  };
  const a = tearTicks(false);
  const b = tearTicks(true);
  assert.ok(b > a * 1.7 && b < a * 2.4, `拆一片：沒有 ${a} 步、有技師 ${b} 步`);
  // 鐵匠：零件便宜三成
  const r2 = stationRun('fight');
  r2.pass = [{ t: tidx('smith'), dest: r2.station + 2 }];
  const s = world(r2);
  assert.equal(affixNeed(s, 't_sharp').parts, 7);
  const r3 = stationRun('fight');
  assert.equal(affixNeed(world(r3), 't_sharp').parts, 10);
  // 燃料：醫生＋獵人 ×1.4；醫生＋司爐 ×1.1
  const f1 = stationRun('fight');
  f1.pass = [{ t: tidx('doctor'), dest: 9 }, { t: tidx('hunter'), dest: 9 }];
  assert.ok(Math.abs(fuelMul(world(f1)) - 1.4) < 1e-9);
  const f2 = stationRun('fight');
  f2.pass = [{ t: tidx('doctor'), dest: 9 }, { t: tidx('stoker'), dest: 9 }];
  assert.ok(Math.abs(fuelMul(world(f2)) - 1.1) < 1e-9);
});

test('開車燒的燃料：兩個乘客多燒四成', () => {
  const used = (pass) => {
    const st = world(stationRun('fight'));
    st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
    const run = nextWorldRun(st);
    run.pass = pass;
    run.fuel = 12;
    const d = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    for (const p of d.players) p.hp = p.maxHp = 1e9;
    for (let i = 0; i < 300; i++) {
      d.zm.toSpawn = 0;
      stepWorldMulti(d, idle(d));
    }
    return 12 - d.zm.train.run.fuel;
  };
  const a = used([]);
  const b = used([{ t: tidx('doctor'), dest: 9 }, { t: tidx('child'), dest: 9 }]);
  assert.ok(a > 0);
  assert.ok(Math.abs(b / a - 1.4) < 0.05, `沒有 ${a.toFixed(3)}、兩個 ${b.toFixed(3)}`);
});

test('獵人打車上的殭屍、退伍軍人拿刀砍爬進來的；殭屍貼著乘客會咬他（死了沒有報酬）；子彈、手榴彈、近戰打不到乘客', () => {
  const run = stationRun('fight');
  run.pass = [{ t: tidx('hunter'), dest: 9 }, { t: tidx('veteran'), dest: 9 }];
  const w = world(run);
  for (const e of w.entities) if (e.horde) e.despawn = true;
  for (const p of w.players) {
    p.x = 33.5;
    p.y = TOP + 2.5;
    p.hp = p.maxHp = 1e9;
  }
  const [hunter, vet] = [living(w).find((e) => e.tpass.t === tidx('hunter')), living(w).find((e) => e.tpass.t === tidx('veteran'))];
  const win = w.zm.windows[0];
  const z = spawnHordeAt(w, 'zombie', win, 18.5, TOP + 3.5);
  z.zstate = 'in';
  z.hp = z.maxHp = 5000;
  z.frozen = true; // 站著不動（只看乘客）
  const ev = steps(w, 200);
  assert.ok(z.hp < 5000, '被打了');
  assert.ok(ev.some((q) => q.type === 'muzzle' && q.id === hunter.id), '獵人開槍');
  assert.ok(ev.some((q) => q.type === 'swing' && q.id === vet.id), '退伍軍人揮刀');
  // 咬：貼著乘客的殭屍（沒暈）
  const r = stationRun('fight');
  r.pass = [{ t: tidx('granny'), dest: 9 }]; // 1.38.0 小孩看到殭屍會躲開；老奶奶跑不動
  const v = world(r);
  for (const e of v.entities) if (e.horde) e.despawn = true;
  const kid = living(v)[0];
  const zz = spawnHordeAt(v, 'zombie', v.zm.windows[0], kid.x + 0.5, kid.y);
  zz.zstate = 'in';
  zz.frozen = true;
  const hp = kid.hp;
  const e2 = steps(v, 30);
  assert.ok(kid.hp < hp, '被咬');
  assert.ok(e2.some((q) => q.type === 'tpasshurt'));
  const e3 = steps(v, 60 * 12);
  assert.equal(kid.dead, true);
  assert.ok(e3.some((q) => q.type === 'tpassdie'));
  v.zm.train.next = nextChoices(v.zm.train.run)[0].node;
  assert.deepEqual(nextWorldRun(v).pass, [], '死了：不跟著走');
  // 打不到
  const p = v.players[0];
  const kid2 = spawnPassenger(v, { t: 0, dest: 9 }, 15.5, TOP + 2.5, 'aboard');
  dealDamage(v, kid2, 500, p, MELEE.melee_axe, { melee: true });
  assert.equal(kid2.hp, PASS.hp);
});

test('連線：乘客的狀態送得到（不是殭屍）；火車上的乘客名單；事件照格式檢查；旅程記得車上的乘客；鏡像世界自己生的拿掉', () => {
  const run = stationRun('loot');
  const w = world(run);
  const e = spawnPassenger(w, { t: tidx('smith'), dest: 4 }, 15.5, TOP + 2.5, 'aboard');
  const o = encodeEntity(e, w.time);
  assert.deepEqual(o.tp, [tidx('smith'), 3, -1, 4, 0]); // 1.38.0 最後一個：換位子中
  assert.deepEqual(passDecode(passEncode(e)), { t: tidx('smith'), s: 'aboard', lead: -1, dest: 4, move: false });
  assert.equal(passDecode([99, 99, 'x', -5]).t, 0, '壞掉的：當成第一種');
  assert.deepEqual(passDecodeList(passEncodeList(w)).map((r) => r.s), living(w).filter((x) => x.tpass.s !== 'hide').map((x) => x.tpass.s));
  assert.deepEqual(cleanPass([{ t: 1, dest: 3 }, { t: 99, dest: 3 }, { t: 2, dest: 'x' }, { t: 0, dest: 5 }]), [{ t: 1, dest: 3 }, { t: 0, dest: 5 }]); // 1.38.0 最多 4 個
  const c = cleanRun({ ...publicRun({ ...run, pass: [{ t: 2, dest: 4 }] }) });
  assert.deepEqual(c.pass, [{ t: 2, dest: 4 }]);
  const evs = cleanEvents([{ type: 'tpassgo', id: 5, by: 2, pt: 3, n: 2, first: true }, { type: 'tpasson', id: 5, by: 2, pt: 99, n: 1 }], 100, 100);
  assert.equal(evs[0].pt, 3);
  assert.equal(evs[1].pt, 0);
  // 伺服器的房間：加入的人看得到乘客（不是殭屍）、面前按 E 是乘客；按了房主那邊的乘客跟著他
  const CODE = '940940';
  const srv = new GameServer({ seed: 51, code: CODE });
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
  const hw = room.world;
  hw.zm.train.intro = null;
  const pb = hw.players.find((p) => p.name === 'B');
  const spot = freeNear(hw, 21.5, TOP + 10.5); // 車外（在車廂裡按 E 會馬上算上車）
  pb.x = spot.x;
  pb.y = spot.y;
  pb.angle = 0;
  const q = spawnPassenger(hw, { t: tidx('granny'), dest: hw.zm.train.run.station + 1 }, pb.x + 1, pb.y, 'hide');
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 3; i++) {
    srv.tick();
    for (const m of b.inbox.splice(0)) if (m.t === 's') mir.handle(m);
  }
  const mq = mir.world.byId.get(q.id);
  assert.ok(mq, '加入的人看得到');
  assert.equal(mq.type, 'tpass');
  assert.equal(mq.horde, false, '不是殭屍');
  assert.deepEqual(mq.tpass, { t: tidx('granny'), s: 'hide', lead: -1, dest: q.tpass.dest, move: false }); // 1.38.0 move：換位子中
  const me = mir.world.player;
  me.angle = 0;
  assert.equal(findInteractable(mir.world, me)?.kind, 'tpass', '面前按 E：乘客');
  b.say({ t: 'in', i: { ...emptyInput(), aimX: pb.x + 3, aimY: pb.y, interactPressed: true }, q: 1 });
  srv.tick();
  assert.equal(q.tpass.s, 'follow');
  assert.equal(q.tpass.lead, pb.id);
  srv.stop?.();
  assert.ok(SIM_DT > 0);
});

// ---------- 審查之後（0.94.0）：看不到的殭屍聽得到乘客；燃料的提示算乘客 ----------
import { makeBlind } from '../src/sim/trainblind.js';
test('看不到的殭屍聽得到站著走的乘客（蹲著走聽不到）；碰到乘客也會醒', () => {
  const mode = (crouch) => {
    const run = stationRun('loot');
    const w = world(run);
    w.zm.train.loot.placed = true; // 不要自己放外面晃的殭屍
    for (const e of w.entities) if (e.horde || e.tpass) e.dead = true;
    const a = w.players[0];
    const at = freeNear(w, 21.5, TOP + 10.5);
    a.x = at.x;
    a.y = at.y;
    a.crouching = crouch;
    const sp = freeNear(w, at.x + 5, at.y);
    const q = spawnPassenger(w, { t: 0, dest: run.station + 1 }, sp.x, sp.y, 'follow');
    q.tpass.lead = a.id;
    const zs = freeNear(w, sp.x, sp.y + 4);
    const z = makeBlind(w, spawnHordeAt(w, 'zombie', w.zm.windows[0], zs.x, zs.y), 'idle');
    z.blind.t = w.time + 99; // 一直站著聽
    for (let i = 0; i < 90; i++) {
      w.zm.toSpawn = 0;
      stepWorldMulti(w, idle(w));
    }
    return z.blind.mode;
  };
  assert.ok(['go', 'look', 'chase'].includes(mode(false)), '站著走：聽到了');
  assert.equal(mode(true), 'idle', '蹲著走：聽不到');
});

test('投票決定了：燃料的提示算乘客多燒的（兩個乘客 ×1.4）', () => {
  const run = stationRun('fight');
  run.pass = [{ t: tidx('doctor'), dest: 9 }, { t: tidx('child'), dest: 9 }];
  const w = world(run);
  const T = w.zm.train;
  for (const e of w.entities) if (e.horde) e.dead = true;
  T.phase = 'route';
  T.loot = null;
  const o = nextChoices(T.run)[0];
  for (const p of w.players) T.votes[p.id] = o.node;
  const ev = steps(w, 1);
  const v = ev.find((q) => q.type === 'tvoted');
  assert.ok(v);
  assert.equal(v.cost, Math.round(o.cost * 1.4 * 10) / 10);
});
