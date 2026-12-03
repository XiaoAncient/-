import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TOP, TTRAP, TRAP_KINDS } from '../src/data/train.js';
import { RECIPES } from '../src/data/trainmelee.js';
import { ITEMS } from '../src/data/items.js';
import { newRun, cleanRun, publicRun, stationSeed } from '../src/sim/trainrun.js';
import { startUse } from '../src/sim/medical.js';
import { makeItem } from '../src/sim/inventory.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { xtrapTick, wireTick, trapBlast, cleanXTraps } from '../src/sim/traintraps.js';
import { turretBlast } from '../src/sim/throwables.js';
import { cleanEvents } from '../src/net/events.js';
import { NetClient } from '../src/net/client.js';

// 1.48.0 第 14 批的第二步：陷阱（通電鐵網、拒馬、詭雷、油桶）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  const ev = [];
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, idle(w));
    ev.push(...w.events.splice(0));
  }
  return ev;
};
function trainWorld() {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 1, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.toSpawn = 0;
  w.player = w.players[0];
  w.player.hp = w.player.maxHp = 100;
  return w;
}
const give = (w, p, id, n = 1) => {
  const it = makeItem(w, id, n);
  it.n = n;
  p.inv.push(it);
  return it;
};
function use(w, p, id) {
  const it = p.inv.find((s) => s.id === id);
  const ok = startUse(w, p, it.uid);
  if (ok) steps(w, SIM_HZ * 3);
  return ok;
}
function zombie(w, x, y) {
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], x, y);
  Object.assign(z, { zstate: 'in', hp: 1e4, maxHp: 1e4, speed: 0, baseSpeed: 0 });
  return z;
}

test('四種陷阱都是工作台做的工具（不用工作車廂）', () => {
  for (const id of ['train_wire', 'train_cheval', 'train_mine', 'train_barrel']) {
    assert.ok(ITEMS[id]?.zombieOnly, id);
    const r = RECIPES.find((q) => q.id === id);
    assert.ok(r, `${id} 有配方`);
    assert.equal(r.car, undefined);
  }
  assert.deepEqual(TRAP_KINDS, ['wire', 'cheval', 'mine', 'barrel']);
});

test('拒馬：放在腳下；殭屍擠過去走得很慢、一直被刺；擠久了就壞；車上的跟著火車走', () => {
  const w = trainWorld();
  const p = w.player;
  Object.assign(p, { x: 30.5, y: TOP + 2.5 });
  give(w, p, 'train_cheval', 2);
  assert.equal(use(w, p, 'train_cheval'), true);
  const T = w.zm.train;
  assert.equal(T.run.xtraps.length, 1);
  const k = T.run.xtraps[0];
  assert.equal(k.k, 'cheval');
  Object.assign(p, { x: 20.5, y: TOP + 2.5 });
  const z = zombie(w, k.x, k.y);
  xtrapTick(w, 0.1);
  assert.equal(z.zslowMul, TTRAP.cheval.slowMul, '很慢');
  for (let i = 0; i < 10; i++) xtrapTick(w, 0.1);
  assert.ok(z.hp < 1e4, '被刺');
  assert.ok(k.n < TTRAP.cheval.n, '磨損');
  // 帶到下一站（車上的）
  const r = cleanRun(JSON.parse(JSON.stringify(publicRun(T.run))));
  assert.equal(r.xtraps.length, 1);
  assert.equal(cleanXTraps([{ k: 'cheval', x: 30, y: 5, n: 10 }], []).length, 0, '車外的留在這一站');
  // 擠到壞
  for (let i = 0; i < 600 && T.run.xtraps.length; i++) xtrapTick(w, 0.1); // 耐久 40：一隻殭屍擠一秒扣 1
  assert.equal(T.run.xtraps.length, 0, '壞了');
});

test('詭雷：殭屍靠近就喀一聲，等一下爆（炸不到人）；被炸到也會跟著爆', () => {
  const w = trainWorld();
  const p = w.player;
  Object.assign(p, { x: 30.5, y: TOP + 2.5 });
  give(w, p, 'train_mine', 2);
  assert.equal(use(w, p, 'train_mine'), true);
  const T = w.zm.train;
  const k = T.run.xtraps[0];
  assert.equal(k.k, 'mine');
  const z = zombie(w, k.x + 0.5, k.y);
  const near = zombie(w, k.x + 1.5, k.y + 0.5);
  w.events.length = 0;
  xtrapTick(w, 0.05);
  assert.ok(w.events.some((e) => e.type === 'txtrap' && e.what === 3), '喀一聲');
  assert.equal(z.hp, 1e4, '還沒爆');
  for (let i = 0; i < 10; i++) xtrapTick(w, 0.05);
  assert.ok(z.hp < 1e4 && near.hp < 1e4, '爆了，旁邊的也炸到');
  assert.equal(p.hp, 100, '站在旁邊的人沒事');
  assert.equal(T.run.xtraps.length, 0);
  // 被炸到也會跟著爆
  T.run.xtraps = [{ k: 'mine', x: 20, y: 30, n: 1 }, { k: 'barrel', x: 22, y: 30, n: 1 }];
  turretBlast(w, 21, 30, { radius: 3, damage: 10, pen: 1, noise: 10 }, 't');
  assert.ok(T.run.xtraps[0].fuse > 0, '詭雷等一下爆');
  assert.equal(T.run.xtraps[1].n, 0, '油桶破了');
  void trapBlast;
});

test('油桶：殭屍撞到就破，地上燒一片火（燒不到人）', () => {
  const w = trainWorld();
  const p = w.player;
  w.zm.train.run.xtraps = [{ k: 'barrel', x: 20.5, y: 30.5, n: 1 }];
  Object.assign(p, { x: 22.5, y: 30.5 }); // 在火裡（2.6 格內）
  const z = zombie(w, 20.8, 30.5);
  z.dmg = 0; // 不讓旁邊的殭屍咬人（只看火）
  const f0 = w.fires.length;
  xtrapTick(w, 0.05);
  assert.equal(w.fires.length, f0 + 1, '燒起來了');
  assert.equal(w.zm.train.run.xtraps.length, 0);
  for (let i = 0; i < SIM_HZ * 2; i++) stepWorldMulti(w, idle(w));
  assert.ok(z.hp < 1e4, '燒到殭屍');
  assert.equal(p.hp, 100, '人沒事');
});

test('通電鐵網：對著窗戶裝在窗外；拆這扇窗的殭屍每 1.5 秒被電一下、停一下；電完就壞；跟著火車走', () => {
  const w = trainWorld();
  const p = w.player;
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 29);
  Object.assign(p, { x: win.x + 0.5, y: win.y + 1.5, angle: -Math.PI / 2 });
  give(w, p, 'train_wire', 1);
  assert.equal(use(w, p, 'train_wire'), true);
  const T = w.zm.train;
  assert.equal(T.run.wires[win.wi], TTRAP.wire.uses);
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  Object.assign(z, { hp: 1e4, maxHp: 1e4 });
  w.events.length = 0;
  wireTick(w, z, win, TTRAP.wire.zap + 0.01);
  assert.equal(z.hp, 1e4 - TTRAP.wire.dmg);
  assert.ok(z.zstunUntil > w.time, '停一下');
  assert.equal(T.run.wires[win.wi], TTRAP.wire.uses - 1);
  assert.ok(w.events.some((e) => e.type === 'twinzap'));
  assert.equal(cleanRun(JSON.parse(JSON.stringify(publicRun(T.run)))).wires[win.wi], TTRAP.wire.uses - 1, '跟著火車走');
  for (let i = 0; i < TTRAP.wire.uses; i++) wireTick(w, z, win, TTRAP.wire.zap + 0.01);
  assert.equal(T.run.wires[win.wi], 0, '壞了');
});

test('連線：陷阱、通電鐵網送給加入的人；事件過得了檢查', () => {
  const run = { ...newRun(3), xtraps: [{ k: 'mine', x: 30.5, y: 21.5, n: 1 }], wires: [0, 0, 0, 0, 0, 12] };
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  assert.equal(c.world.zm.train.run.xtraps[0].k, 'mine');
  const tn = Array(36).fill(null);
  Object.assign(tn, { 0: 0, 1: 0, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 34: [[3, 205, 305, 10], [9, 1, 1, 1]], 35: [0, 3] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.deepEqual(c.world.zm.train.run.xtraps, [{ k: 'barrel', x: 20.5, y: 30.5, n: 1 }]);
  assert.deepEqual(c.world.zm.train.run.wires, [0, 3]);
  assert.equal(cleanEvents([{ type: 'txtrap', what: 2, k: 2, by: -1, x: 3, y: 3 }], 64, 44).length, 1);
});
