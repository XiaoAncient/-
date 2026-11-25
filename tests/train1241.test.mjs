import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { OT } from '../src/data/overtime.js';
import { newRun, routeMap, stationSeed, trainVote } from '../src/sim/trainrun.js';
import { TURRET } from '../src/sim/zombies.js';
import { spawnStaff, otEvent } from '../src/sim/overtime.js';
import { makeItem, addItem } from '../src/sim/inventory.js';

// 1.24.1 1.24.0（加班列車：AI wang 和同事）的審查找到的

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const want = TRAIN_EVENTS.findIndex((e) => e.id === 'overtime');
function startOt() {
  let run = null;
  for (let seed = 1; seed < 999 && !run; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) run = { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1, parts: 60, fuel: 6 };
  }
  for (let k = 0; k < 800; k++) {
    const r = { ...run, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players: 2, run: r });
    if (w.zm.train.event?.e !== want) continue;
    w.coop = true;
    for (const p of w.players) p.hp = p.maxHp = 1e6;
    for (const p of w.players) trainVote(w, p.id, 0);
    steps(w, 1);
    for (let i = 0; i < SIM_HZ * 20 && w.zm.state !== 'active'; i++) {
      if (w.zm.state === 'pre') w.zm.timer = Math.min(w.zm.timer, 0.05);
      steps(w, 1);
    }
    return w;
  }
  throw new Error('找不到加班列車');
}
const wang = (w) => w.entities.find((e) => e.type === 'aiwang' && !e.dead && !e.despawn);
function inside(w, e) {
  const win = w.zm.windows[e.win];
  Object.assign(e, { zstate: 'in', x: win.ix, y: win.iy, state: 'idle', path: null, goal: null });
}

test('有人一直貼著 AI wang：照樣會出招（之前揮完同一步又開始下一下，招式永遠出不來）', () => {
  const w = startOt();
  const b = wang(w);
  inside(w, b);
  w.zm.toSpawn = 0;
  w.zm.ot.callT = 1e9; // 不叫同事（只看他自己）
  const [p, q] = w.players;
  let casts = 0;
  let biting = 0;
  let n = 0;
  for (let i = 0; i < SIM_HZ * 40; i++) {
    for (const z of w.entities) if (z.horde && !z.ot && !z.dead) z.despawn = true; // 只留他
    Object.assign(p, { x: b.x + Math.cos(b.angle) * 0.9, y: b.y + Math.sin(b.angle) * 0.9 }); // 一直站在他面前
    q.x = p.x;
    q.y = p.y;
    steps(w, 1);
    casts += w.events.filter((e) => e.type === 'zotCast' && e.k !== 'turn').length;
    if (b.bite) biting++;
    n++;
  }
  assert.ok(biting > n * 0.3, '他一直在揮（有人貼著）');
  assert.ok(casts >= 3, `出招 ${casts} 次`);
});

test('公司和諧是不好的：火車模式的砲塔（大家的）照樣不打人；隊友的子彈打得到', () => {
  const w = startOt();
  const [a, c] = w.players;
  // 找一段車廂裡左右都是空地的地方，讓 c 站在子彈的路上
  let spot = null;
  for (let y = 0; y < w.map.h && !spot; y++) {
    for (let x = 0; x < w.map.w - 4 && !spot; x++) {
      if ([0, 1, 2, 3].every((k) => !w.map.isSolid(x + k, y)) && w.zm.train && Math.abs(y - c.y) < 4) spot = { x, y };
    }
  }
  assert.ok(spot);
  Object.assign(c, { x: spot.x + 3.5, y: spot.y + 0.5 });
  a.x = -50; // 不擋路
  w.zm.ot.ff = OT.harmony.dur;
  const shot = (turret) => ({
    x: spot.x + 0.5, y: spot.y + 0.5, px: spot.x + 0.5, py: spot.y + 0.5, dx: 1, dy: 0, speed: 60, left: 6, traveled: 0,
    shooter: turret ? -1 : a.id, shooterName: turret ? '砲塔' : a.name, shooterKind: 'player', weapon: TURRET.weapon, pen: TURRET.pen, dmgMul: 1, hs: 0, pellets: 1,
    dmg: 30, shot: 0, quiet: false, ox: spot.x + 0.5, oy: spot.y + 0.5, aim: null, pierce: 0, ...(turret ? { turret: true, bossMul: TURRET.bossMul } : {}),
  });
  const hp0 = c.hp;
  w.bullets.push(shot(true));
  steps(w, 10);
  assert.equal(c.hp, hp0, '砲塔不打人');
  w.bullets.push(shot(false));
  steps(w, 10);
  assert.ok(c.hp < hp0, '隊友的子彈打得到');
});

test('慣老闆的退件重做：火車模式照背包的格數，放不下的子彈掉在腳邊（不會多出格子）', () => {
  const w = startOt();
  const b = wang(w);
  inside(w, b);
  const m = spawnStaff(w, 'ot_boss', b.x, b.y);
  const p = w.players[0];
  const inst = p.weapons[0] ?? p.weapons[1];
  assert.ok(inst?.ammoId && inst.mag > 0, '手上有子彈的槍');
  p.slot = p.weapons[0] === inst ? 0 : 1;
  p.inv = p.inv.filter((it) => it.id !== inst.ammoId); // 身上沒有同一種子彈可以疊
  for (let i = 0; i < 300; i++) if (addItem(w, p, makeItem(w, 'med_bandage', 1)) > 0) break; // 背包塞滿
  const len = p.inv.length;
  const mag = inst.mag;
  const piles = w.containers.length;
  otEvent(w, { type: 'hit', by: m.id, id: p.id });
  assert.equal(inst.mag, 0, '彈匣清空');
  assert.equal(p.inv.length, len, '沒有多出格子');
  assert.ok(w.containers.length > piles, '掉在腳邊');
  const on = w.containers.slice(piles).flatMap((k) => k.items).filter((it) => it.id === inst.ammoId).reduce((s, it) => s + it.n, 0);
  assert.equal(on, mag, '子彈一發都沒少');
});
