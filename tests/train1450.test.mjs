import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TKINDS, TBUILD, TTURRET, TGUNS, TBOLT, TNAIL, TU_KINDS, buildKinds } from '../src/data/train.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretPlan, turretAction, placeTrainTurret, ammoOf, boltHome } from '../src/sim/trainbuild.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { updateBullets } from '../src/sim/combat.js';
import { cleanEvents } from '../src/net/events.js';
import { canPredict } from '../src/net/predict.js';
import { NetClient } from '../src/net/client.js';
import { newRun, publicRun, stationSeed } from '../src/sim/trainrun.js';

// 1.45.0 第 13 批的第三步：弩砲（箭撿回七成）、釘槍塔（零件當子彈）、手動機槍座（玩家自己打）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const use = (w, p, slot = 0) => {
  w.time += 1.1;
  return trainTurretUse(w, p, slot);
};
function base(seed = 6, players = 1) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players });
  for (const p of w.players) p.hp = p.maxHp = 1e6;
  w.zm.train.run.parts = 300;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  const k0 = TTURRET.spot;
  Object.assign(w.players[0], { x: k0.x + 1, y: k0.y });
  return { w, p: w.players[0] };
}
function build(w, p, kind) {
  for (let i = 0; i < TKINDS.length && turretPlan(w, 0) !== kind; i++) trainTurretSwitch(w, p);
  assert.equal(turretPlan(w, 0), kind);
  w.zm.train.run.tammo = 3;
  assert.equal(use(w, p), true);
  const k = trainTurret(w);
  assert.equal(k.kind, kind);
  return k;
}
const north = (w) => w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
function still(w, k, dx, dy) {
  const z = spawnHordeAt(w, 'zombie', north(w), k.x + dx, k.y + dy);
  z.speed = z.baseSpeed = 0;
  z.hp = z.maxHp = 1e4;
  return z;
}

test('三種新砲塔不用藍圖：空的砲塔座按 B 換得到；連線的編號在後面', () => {
  assert.deepEqual(buildKinds({ bps: [] }), ['mg', 'shot', 'flame', 'lamp', 'ballista', 'nail', 'manual', 'lure', 'rack']);
  assert.deepEqual(TU_KINDS.slice(8, 11), ['ballista', 'nail', 'manual']);
  assert.equal(TBUILD.ballista, 40);
  assert.equal(ammoOf('ballista').box, TBOLT.box);
  assert.equal(ammoOf('nail').key, 'parts');
});

test('弩砲：一箱砲塔彈藥做成 15 支箭；一支大箭打穿一排；沒有聲音（沒有火光）', () => {
  const { w, p } = base();
  const k = build(w, p, 'ballista');
  assert.equal(k.ammo, TBOLT.box);
  assert.equal(turretAction(w).act, 'load');
  use(w, p);
  assert.equal(k.ammo, TBOLT.cap, '最多 30 支');
  k.level = TURRET_MAX_LV;
  w.zm.train.run.tammo = 0;
  const z1 = still(w, k, 0.3, -4);
  const z2 = still(w, k, 0.6, -7);
  let muzzle = null;
  for (let i = 0; i < SIM_HZ * 3 && (z1.hp === 1e4 || z2.hp === 1e4); i++) {
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    muzzle ??= w.events.find((e) => e.type === 'muzzle' && e.weapon === TGUNS.ballista.weapon) ?? null;
  }
  assert.ok(z1.hp < 1e4 && z2.hp < 1e4, '兩隻都打穿了');
  assert.equal(muzzle?.bow, true, '弓：沒有火光');
});

test('弩砲的箭：停下來的地方七成掉一支；走過去撿，放回箭最少的弩砲；弩砲滿了就留在地上', () => {
  const { w, p } = base();
  const k = build(w, p, 'ballista');
  k.ammo = 0;
  w.zm.drops.length = 0;
  // 20 支箭往空地飛、射程到了就停
  for (let i = 0; i < 20; i++) w.bullets.push({ x: 20, y: 30, px: 20, py: 30, dx: 1, dy: 0, speed: 50, left: 0.01, traveled: 0, shooter: -1, shooterKind: 'player', weapon: 'train_xbow', pen: 4, dmgMul: 1, hs: 0, pellets: 1, dmg: 1, shot: 0, quiet: true, ox: 20, oy: 30, aim: null, pierce: 0, turret: true, tbolt: true });
  updateBullets(w, 1 / SIM_HZ);
  const bolts = w.zm.drops.filter((d) => d.kind === 'tbolt');
  assert.ok(bolts.length >= 9 && bolts.length <= 19, `大約七成（${bolts.length}）`);
  assert.ok(bolts.every((d) => d.t === TBOLT.life));
  // 走過去撿
  const d = bolts[0];
  Object.assign(p, { x: d.x, y: d.y });
  stepWorldMulti(w, idle(w));
  assert.ok(k.ammo >= 1, '放回弩砲');
  // 滿了：留在地上
  k.ammo = TBOLT.cap;
  assert.equal(boltHome(w), null);
  w.zm.drops.push({ kind: 'tbolt', x: 40, y: 30, t: TBOLT.life, n: 1 }); // 同一個地方的箭剛剛一次撿完了：另外放一支
  const left = w.zm.drops.filter((q) => q.kind === 'tbolt').length;
  const d2 = w.zm.drops.find((q) => q.kind === 'tbolt');
  Object.assign(p, { x: d2.x, y: d2.y });
  stepWorldMulti(w, idle(w));
  assert.equal(w.zm.drops.filter((q) => q.kind === 'tbolt').length, left, '留在地上');
  assert.equal(cleanEvents([{ type: 'zdrop', kind: 'tbolt', x: 3, y: 3, quiet: true }], 64, 44).length, 1);
});

test('釘槍塔：沒釘子了自己拿一個零件裝 8 根（不用按 E）；全隊零件剩 10 個以下不拿；射得快、近', () => {
  const { w, p } = base();
  const run = w.zm.train.run;
  const k = build(w, p, 'nail');
  assert.equal(run.parts, 300 - TBUILD.nail, '蓋的時候不拿零件裝釘子');
  assert.notEqual(turretAction(w).act, 'load', '不用 E 裝');
  const z = still(w, k, 0.5, -5);
  const p0 = run.parts;
  for (let i = 0; i < SIM_HZ * 3 && z.hp === 1e4; i++) stepWorldMulti(w, idle(w));
  assert.ok(z.hp < 1e4, '打到了');
  assert.ok(run.parts < p0, '拿了零件');
  assert.ok((p0 - run.parts) * TNAIL.per >= 1);
  // 零件只剩 keep 個：不拿
  run.parts = TNAIL.keep;
  k.ammo = 0;
  for (let i = 0; i < SIM_HZ; i++) stepWorldMulti(w, idle(w));
  assert.equal(run.parts, TNAIL.keep);
  assert.equal(k.ammo, 0);
});

test('手動機槍座：不會自己打；B 坐上去（不能走），滑鼠瞄準、按著左鍵開火；B 下來；倒地也下來；有人坐著別人坐不上去', () => {
  const { w, p } = base(6, 2);
  const q = w.players[1];
  const k = build(w, p, 'manual');
  k.ammo = 60;
  const z = still(w, k, 1, -6);
  for (let i = 0; i < SIM_HZ * 2; i++) stepWorldMulti(w, idle(w));
  assert.equal(z.hp, 1e4, '沒人坐：不打');
  assert.equal(k.ammo, 60);
  w.events.length = 0;
  assert.equal(trainTurretSwitch(w, p), true);
  assert.equal(p.man, k.id);
  const ev = cleanEvents(w.events.filter((e) => e.type === 'tman'), w.map.w, w.map.h)[0];
  assert.equal(ev.on, true);
  Object.assign(q, { x: k.x - 1, y: k.y });
  assert.equal(trainTurretSwitch(w, q), false, '有人坐著');
  // 瞄準殭屍、按著左鍵、同時按著往右走
  const x0 = p.x;
  const fire = () => new Map(w.players.map((o) => [o.id, o === p ? { ...emptyInput(), aimX: z.x, aimY: z.y, fireHeld: true, moveX: 1 } : emptyInput()]));
  for (let i = 0; i < SIM_HZ * 2 && z.hp === 1e4; i++) stepWorldMulti(w, fire());
  assert.ok(z.hp < 1e4, '打到了');
  assert.ok(k.ammo < 60);
  assert.equal(p.x, x0, '坐著不能走');
  // B 下來
  stepWorldMulti(w, new Map(w.players.map((o) => [o.id, o === p ? { ...emptyInput(), placePressed: true } : emptyInput()])));
  assert.equal(p.man, null);
  const a1 = k.ammo;
  for (let i = 0; i < SIM_HZ; i++) stepWorldMulti(w, fire());
  assert.equal(k.ammo, a1, '下來了：不打（左鍵是自己的槍）');
  // 倒地也下來
  Object.assign(p, { x: k.x + 1, y: k.y }); // 下來之後按著右邊走開了：走回來
  trainTurretSwitch(w, p);
  assert.equal(p.man, k.id);
  p.downed = { t: 30, src: null, def: null, revive: 0 };
  stepWorldMulti(w, idle(w));
  assert.equal(p.man, null);
});

test('連線：自己坐上手動機槍座的時候不預測移動（照房主的位置）', () => {
  const run = newRun(3);
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const me = c.world.player;
  assert.equal(canPredict(me), true);
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, ev: [{ type: 'tman', id: me.id, on: true, x: 30, y: 22 }] });
  assert.equal(me.manning, true);
  assert.equal(canPredict(me), false);
  c.handle({ t: 's', sn: 2, k: 1, tm: 0, ev: [{ type: 'tman', id: me.id, on: false, x: 30, y: 22 }] });
  assert.equal(canPredict(me), true);
  assert.equal(placeTrainTurret(createWorld(9, null, { map: TRAIN_MAP, players: 1 }), { lv: 1, kind: 'manual', ammo: 999 }).ammo, TTURRET.cap);
});
