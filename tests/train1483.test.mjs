import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP } from '../src/data/train.js';
import { PASS, PASS_TYPES } from '../src/data/trainpass.js';
import { newRun } from '../src/sim/trainrun.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { spawnPassenger } from '../src/sim/trainpass.js';
import { allyHelp } from '../src/sim/trainfaction.js';

// 1.48.3（2026-12-04 使用者）：乘客（獵人、退伍軍人、警察…）、盟友打死的殭屍照常掉東西（跟砲塔打死的一樣，不算誰的擊殺）
//   之前只有玩家、砲塔打死的才掉（全面審查提的）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function trainWorld() {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.toSpawn = 0;
  w.zm.state = 'active';
  for (const p of w.players) Object.assign(p, { x: 30.5, y: 2.5, hp: 1e9, maxHp: 1e9 }); // 月台上，離車很遠（不會去撿）
  return w;
}
// 窗外放 n 隻一下就死的殭屍，跑到牠們都死了；回傳掉了幾個
function killRun(w, n) {
  const zs = [];
  const wins = w.zm.windows.filter((q) => q.x < 24 && !q.steel);
  for (let i = 0; i < n; i++) {
    const win = wins[i % wins.length];
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    z.hp = z.maxHp = 1;
    zs.push(z);
  }
  const d0 = w.zm.drops.length;
  for (let i = 0; i < 60 * 60 && zs.some((z) => !z.dead); i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, idle(w));
    w.events.length = 0;
  }
  return { dead: zs.filter((z) => z.dead).length, drops: w.zm.drops.length - d0 };
}

test('乘客（獵人）打死的殭屍照常掉東西', () => {
  const w = trainWorld();
  const seat = PASS.seats[0];
  const h = spawnPassenger(w, { t: PASS_TYPES.findIndex((q) => q.id === 'hunter'), dest: 9 }, seat.x, seat.y, 'aboard');
  h.tpass.seat = 0;
  const r = killRun(w, 12);
  assert.ok(r.dead >= 10, `獵人打死了 ${r.dead} 隻`);
  assert.ok(r.drops > 0, `掉了 ${r.drops} 個`);
  for (const p of w.players) assert.ok(!(p.zkills > 0), '不算玩家的擊殺');
});

test('盟友打死的殭屍照常掉東西', () => {
  const w = trainWorld();
  w.zm.train.run.aff = [80, 0, 0, 0, 0]; // 鐵道工會是盟友
  assert.ok(allyHelp(w) > 0, '盟友上車了');
  assert.ok(w.entities.some((e) => e.tally && !e.dead));
  const r = killRun(w, 12);
  assert.ok(r.dead >= 10, `盟友打死了 ${r.dead} 隻`);
  assert.ok(r.drops > 0, `掉了 ${r.drops} 個`);
});
