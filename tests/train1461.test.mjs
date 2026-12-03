import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { TTURRET, TBOLT, TDROP, TMOD, turretSpots, layOf } from '../src/data/train.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, placeTrainTurret, turretAction } from '../src/sim/trainbuild.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { updateBullets } from '../src/sim/combat.js';
import { NetClient } from '../src/net/client.js';
import { GameServer } from '../src/net/server.js';
import { newRun, publicRun, stationSeed } from '../src/sim/trainrun.js';

// 1.46.1 審查第 13 批（1.43.0～1.46.0）的修正

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function base(seed = 6) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 100;
  w.zm.train.run.parts = 500;
  w.zm.train.run.tammo = 5;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  return { w, p };
}

test('車頭前面的手動機槍座：站在駕駛室坐上去不會馬上被拉下來，打得到車頭前面的殭屍', () => {
  const { w, p } = base();
  const S = turretSpots(layOf(w))[4];
  const k = placeTrainTurret(w, { lv: 1, hp: 1200, ammo: 60, kind: 'manual' }, 4);
  Object.assign(p, { x: S.use.x + 0.5, y: S.use.y + 1.5 });
  assert.equal(trainTurretSwitch(w, p), true);
  assert.equal(p.man, k.id);
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], S.x + 5, S.y);
  Object.assign(z, { speed: 0, baseSpeed: 0, hp: 1e4, maxHp: 1e4 });
  const fire = () => new Map([[p.id, { ...emptyInput(), aimX: z.x, aimY: z.y, fireHeld: true }]]);
  for (let i = 0; i < SIM_HZ * 2 && z.hp === 1e4; i++) stepWorldMulti(w, fire());
  assert.equal(p.man, k.id, '還坐著');
  assert.ok(z.hp < 1e4, '打到了');
});

test('坐在機槍座上照樣流血（之前坐著就不流血了）', () => {
  const { w, p } = base();
  const k = placeTrainTurret(w, { lv: 1, hp: 1200, ammo: 60, kind: 'manual' });
  Object.assign(p, { x: k.x + 1, y: k.y, hp: 80, bleeding: true, bleedUntil: w.time + 5 });
  trainTurretSwitch(w, p);
  assert.equal(p.man, k.id);
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorldMulti(w, idle(w));
  assert.ok(p.hp < 80, `扣了（${p.hp}）`);
  assert.equal(p.man, k.id);
});

test('手動機槍座的 Lv3 改裝：還沒選的時候 B 換另一種（選好了 B 才是坐上去）', () => {
  const { w, p } = base();
  const k = placeTrainTurret(w, { lv: 3, hp: 1200, ammo: 60, kind: 'manual' });
  Object.assign(p, { x: k.x + 1, y: k.y });
  assert.equal(turretAction(w).act, 'mod');
  trainTurretSwitch(w, p);
  assert.equal(p.man ?? null, null, '沒有坐上去');
  assert.equal(turretAction(w).pick, 'power');
  w.time += 1.1;
  trainTurretUse(w, p, 0);
  assert.equal(k.mod, 'power');
  trainTurretSwitch(w, p);
  assert.equal(p.man, k.id, '選好了：B 坐上去');
  assert.deepEqual(TMOD.kinds, ['eco', 'power']);
});

test('弩砲的箭：地上滿了，最舊的那一支不見、新的照樣掉（之前新的掉不下來）', () => {
  const { w } = base();
  w.zm.drops.length = 0;
  for (let i = 0; i < TBOLT.max; i++) w.zm.drops.push({ kind: 'tbolt', x: 20 + i * 0.1, y: 30, t: TBOLT.life, n: 1, old: i });
  w.rng.float = () => 0; // 一定掉
  w.bullets.push({ x: 40, y: 30, px: 40, py: 30, dx: 1, dy: 0, speed: 50, left: 0.01, traveled: 0, shooter: -1, shooterKind: 'player', weapon: 'train_xbow', pen: 4, dmgMul: 1, hs: 0, pellets: 1, dmg: 1, shot: 0, quiet: true, ox: 40, oy: 30, aim: null, pierce: 0, turret: true, tbolt: true });
  updateBullets(w, 1 / SIM_HZ);
  const bolts = w.zm.drops.filter((d) => d.kind === 'tbolt');
  assert.equal(bolts.length, TBOLT.max);
  assert.ok(!bolts.some((d) => d.old === 0), '最舊的不見了');
  assert.ok(bolts.some((d) => d.old === undefined), '新的掉了');
});

test('連線：自己坐在機槍座上照快照（tman 事件掉了也對）', () => {
  const run = newRun(3);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const me = c.world.player;
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, me: { id: me.id, mn: 1 } });
  assert.equal(me.manning, true);
  c.handle({ t: 's', sn: 2, k: 1, tm: 0, me: { id: me.id } });
  assert.equal(me.manning, false, '沒寫：下來了');
});

test('連線：車頭前面那一座要蓋哪一種也送給加入的人', () => {
  const srv = new GameServer({ seed: 71, code: '146101' });
  const ks = ['A', 'B'].map((name) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code: '146101', name, room: TRAIN_MAP });
    return k;
  });
  srv.tick();
  ks[1].say({ t: 'ready', on: true });
  srv.tick();
  ks[0].say({ t: 'start' });
  srv.tick();
  const w = srv.rooms.get(TRAIN_MAP).world;
  w.zm.train.plan = ['mg', 'mg', 'mg', 'mg', 'shot'];
  // 地上 24 個零件 + 20 支箭：都送得出去（之前只送最新的 24 個：箭把零件擠掉）
  for (let i = 0; i < 24; i++) w.zm.drops.push({ kind: 'tparts', x: 10 + i * 0.3, y: 30, t: 30, n: 1 });
  for (let i = 0; i < 20; i++) w.zm.drops.push({ kind: 'tbolt', x: 10 + i * 0.3, y: 32, t: 200, n: 1 });
  for (let i = 0; i < 3; i++) srv.tick();
  const snap = ks[1].inbox.filter((m) => m.t === 's' && Array.isArray(m.zm?.tn?.[26])).at(-1);
  assert.equal(snap.zm.tn[26].length, 5);
  assert.equal(snap.zm.dr.length, 44);
  assert.ok(44 <= TDROP.max + TBOLT.max);
  const c = new NetClient({ host: 'x', port: 1, code: '0', name: 'B' });
  c.handle(ks[1].inbox.find((m) => m.t === 'w'));
  c.handle(snap);
  assert.equal(c.world.zm.train.plan[4], 'shot');
  assert.equal(c.world.zm.drops.length, 44);
  srv.stop?.();
  void trainTurret;
  void TTURRET;
});
