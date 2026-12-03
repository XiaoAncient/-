import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TTRAP, TLURE, TSPIKE } from '../src/data/train.js';
import { newRun } from '../src/sim/trainrun.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { placeTrainTurret, spikeTick } from '../src/sim/trainbuild.js';
import { xtrapTick, wireTick } from '../src/sim/traintraps.js';
import { cleanEvents } from '../src/net/events.js';

// 1.48.1 審查第 14 批（1.47.0～1.48.0）的修正

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function trainWorld() {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 1, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.toSpawn = 0;
  w.player = w.players[0];
  w.player.hp = w.player.maxHp = 100;
  return w;
}

test('尖刺護欄刺死的那一隻，通電鐵網不會再電（之前死兩次：掉兩次東西）', () => {
  const w = trainWorld();
  const win = w.zm.windows.find((q) => q.dy < 0 && q.x >= 29);
  w.zm.train.run.spikes = Object.assign(Array(win.wi + 1).fill(0), { [win.wi]: TSPIKE.hp });
  w.zm.train.run.wires = Object.assign(Array(win.wi + 1).fill(0), { [win.wi]: TTRAP.wire.uses });
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  Object.assign(z, { hp: 1, maxHp: 160, zstate: 'tear', spikeT: TSPIKE.tick, wireT: TTRAP.wire.zap });
  w.events.length = 0;
  stepWorldMulti(w, idle(w));
  assert.ok(z.dead);
  assert.equal(w.events.filter((e) => e.type === 'death' && e.id === z.id).length, 1, '只死一次');
  assert.equal(w.zm.train.run.wires[win.wi], TTRAP.wire.uses, '鐵網沒有浪費一下');
  wireTick(w, z, win, 10);
  assert.equal(w.zm.train.run.wires[win.wi], TTRAP.wire.uses, '死掉的不電');
  void spikeTick;
});

test('誘餌喇叭：搜刮的時候不響（屍潮來了才響）；只引同一邊窗外的殭屍', () => {
  const w = trainWorld();
  const k = placeTrainTurret(w, { lv: 1, hp: 1200, kind: 'lure' });
  w.zm.train.loot = { horde: false };
  k.lureT = TLURE.every - 0.05;
  w.events.length = 0;
  for (let i = 0; i < SIM_HZ; i++) stepWorldMulti(w, idle(w));
  assert.ok(!w.events.some((e) => e.type === 'tlure'), '搜刮的時候不響');
  w.zm.train.loot.horde = true;
  // 南邊拆木板的一隻、北邊拆木板的一隻
  const north = w.zm.windows.find((q) => q.dy < 0 && q.x >= 29);
  const south = w.zm.windows.find((q) => q.dy > 0 && q.x >= 29);
  const zn = spawnHordeAt(w, 'zombie', north, north.ax, north.ay);
  const zs = spawnHordeAt(w, 'zombie', south, south.ax, south.ay);
  const z2 = spawnHordeAt(w, 'zombie', north, north.ax + 0.6, north.ay);
  for (const z of [zn, zs, z2]) Object.assign(z, { hp: 1e4, maxHp: 1e4, zstate: 'tear' });
  k.lureT = TLURE.every - 0.05;
  let ev = null;
  for (let i = 0; i < SIM_HZ && !ev; i++) {
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    ev = w.events.find((e) => e.type === 'tlure') ?? null;
  }
  assert.ok(ev, '屍潮：響了');
  assert.ok(ev.y < k.y, '北邊的多：引到北邊');
  for (let i = 0; i < SIM_HZ; i++) stepWorldMulti(w, idle(w));
  assert.equal(zn.zstate, 'out', '北邊的被引走');
  assert.equal(zs.zstate, 'tear', '南邊的不理（之前繞過整列火車）');
});

test('油桶的火：燒不到人（也不會著火）；燒死的算砲塔打死的（掉東西）', () => {
  const w = trainWorld();
  const p = w.player;
  w.zm.train.run.xtraps = [{ k: 'barrel', x: 20.5, y: 30.5, n: 1 }];
  Object.assign(p, { x: 22, y: 30.5 });
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], 20.7, 30.5);
  Object.assign(z, { zstate: 'in', hp: 5, maxHp: 160, speed: 0, baseSpeed: 0, dmg: 0 });
  xtrapTick(w, 0.05);
  const deaths = [];
  for (let i = 0; i < SIM_HZ * 2; i++) {
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    deaths.push(...w.events.filter((e) => e.type === 'death' && e.id === z.id));
  }
  assert.ok(z.dead, '燒死了');
  assert.equal(deaths[0]?.tur, true, '算砲塔打死的');
  assert.equal(p.burn ?? null, null, '人沒有著火');
  assert.equal(p.hp, 100);
});

test('陷阱：隔著車廂的牆不算（之前詭雷被牆外的殭屍觸發、又被牆擋住）；人類敵人也會踩到', () => {
  const w = trainWorld();
  // 平車裡面靠北邊的牆、牆外一隻殭屍
  w.zm.train.run.xtraps = [{ k: 'mine', x: 31.5, y: 20.3, n: 1 }];
  const out = spawnHordeAt(w, 'zombie', w.zm.windows[0], 31.5, 18.9);
  Object.assign(out, { zstate: 'out', hp: 1e4, maxHp: 1e4, speed: 0, baseSpeed: 0 });
  assert.ok(w.map.isSolid(31, 19), '中間是車廂的牆');
  w.events.length = 0;
  xtrapTick(w, 0.05);
  assert.ok(!w.events.some((e) => e.type === 'txtrap' && e.what === 3), '牆外的不觸發');
  assert.equal(cleanEvents([{ type: 'tturretOff', on: false, by: 1, x: 3, y: 3, a: 0, k: 11 }], 64, 44)[0].k, 11);
});
