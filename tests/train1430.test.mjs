import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';
import { TKINDS, TBUILD, TTURRET, TGUNS, TU_KINDS, TSPEC, buildKinds } from '../src/data/train.js';
import { BLUEPRINTS, BP_IDS, cleanBps, unlockBp } from '../src/data/trainmeta.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { trainTurret, trainTurretUse, trainTurretSwitch, turretPlan, turretState, placeTrainTurret, tspecOf } from '../src/sim/trainbuild.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { newRun, cleanRun, publicRun, setBps, stationSeed } from '../src/sim/trainrun.js';
import { cleanTrainSave } from '../src/sim/profile.js';
import { lineClear } from '../src/sim/visibility.js';
import { BULLETPROOF } from '../src/sim/tiles.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.43.0 第 13 批的第一步：藍圖（機務段用里程解鎖，房長的這一趟全隊都能蓋）、重機槍塔、狙擊塔

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const use = (w, p, slot = 0) => {
  w.time += 1.1;
  return trainTurretUse(w, p, slot);
};
function base(seed = 6, bps = []) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  w.zm.train.run.parts = 300;
  w.zm.train.run.bps = bps;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  w.zm.toSpawn = 0;
  const k0 = TTURRET.spot;
  Object.assign(p, { x: k0.x + 1, y: k0.y });
  return { w, p };
}
// 平車的砲塔座蓋一座 kind（B 換到它、E 蓋，順便裝一箱）
function build(w, p, kind) {
  for (let i = 0; i < TKINDS.length && turretPlan(w, 0) !== kind; i++) trainTurretSwitch(w, p);
  assert.equal(turretPlan(w, 0), kind);
  w.zm.train.run.tammo = 3;
  assert.equal(use(w, p), true);
  const k = trainTurret(w);
  assert.equal(k.kind, kind);
  return k;
}
const north = (w, k) => w.zm.windows.find((q) => q.dy < 0 && q.x >= 25);
function still(w, type, k, dx, dy) {
  const z = spawnHordeAt(w, type, north(w, k), k.x + dx, k.y + dy);
  z.speed = z.baseSpeed = 0;
  return z;
}

test('藍圖：用自己的里程解鎖（一直有、不能重複買）；存檔留著', () => {
  const save = { miles: 100 };
  assert.deepEqual(BP_IDS.slice(0, 2), ['hmg', 'sniper']); // 1.44.0 後面還有榴彈塔、迫擊砲
  assert.equal(unlockBp(save, 'hmg'), null);
  assert.equal(save.miles, 100 - BLUEPRINTS.hmg.cost);
  assert.deepEqual(save.bps, ['hmg']);
  assert.match(unlockBp(save, 'hmg'), /已經有了/);
  assert.match(unlockBp(save, 'nope'), /沒有/);
  save.miles = 10;
  assert.match(unlockBp(save, 'sniper'), /要 40 里程/);
  assert.deepEqual(save.bps, ['hmg']);
  assert.deepEqual(cleanBps(['sniper', 'sniper', 'mg', 7, 'x']), ['sniper'], '只認得藍圖（機槍塔不是）');
  assert.deepEqual(cleanTrainSave({ miles: 5, bps: ['hmg', 'zzz'] }).bps, ['hmg']);
});

test('沒有藍圖：B 換不到重機槍塔、狙擊塔；有藍圖：照順序換得到，E 照種類花零件', () => {
  const a = base(6, []);
  assert.deepEqual(buildKinds(a.w.zm.train.run), ['mg', 'shot', 'flame', 'lamp', 'ballista', 'nail', 'manual', 'lure', 'rack']); // 1.45.0 不用藍圖的三種
  const seen = [];
  for (let i = 0; i < 9; i++) {
    trainTurretSwitch(a.w, a.p);
    seen.push(turretPlan(a.w, 0));
  }
  assert.deepEqual(seen, ['shot', 'flame', 'lamp', 'ballista', 'nail', 'manual', 'lure', 'rack', 'mg']);
  // 計畫裡寫著狙擊塔，但這一趟沒有藍圖（例如亂送的）：照機槍塔蓋
  a.w.zm.train.plan = ['sniper'];
  assert.equal(turretPlan(a.w, 0), 'mg');
  const b = base(6, ['sniper', 'hmg']);
  const kinds = [];
  for (let i = 0; i < 11; i++) {
    trainTurretSwitch(b.w, b.p);
    kinds.push(turretPlan(b.w, 0));
  }
  assert.deepEqual(kinds, ['shot', 'flame', 'lamp', 'hmg', 'sniper', 'ballista', 'nail', 'manual', 'lure', 'rack', 'mg'], '照 TKINDS 的順序');
  const k = build(b.w, b.p, 'hmg');
  assert.equal(b.w.zm.train.run.parts, 300 - TBUILD.hmg);
  assert.equal(k.ammo, TTURRET.box, '蓋好順便裝一箱');
  const st = turretState(b.w);
  assert.equal(st.kind, 'hmg');
  const r = cleanRun({ ...publicRun(b.w.zm.train.run), turret: st });
  assert.equal(r.turret.kind, 'hmg', '跟著火車到下一站');
  assert.deepEqual(r.bps, ['sniper', 'hmg']);
  assert.equal(placeTrainTurret(createWorld(9, null, { map: TRAIN_MAP, players: 1 }), st).kind, 'hmg');
});

test('setBps：只有第一站、開始的時候；亂送的不算', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  assert.equal(setBps(w, ['hmg', 'x', 'mg']), true);
  assert.deepEqual(w.zm.train.run.bps, ['hmg']);
  const run = { ...newRun(5), station: 2, col: 2, path: [0, 0, 0] };
  const later = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  assert.equal(setBps(later, ['sniper']), false);
  assert.deepEqual(cleanRun({ seed: 1, bps: 'hmg' }).bps, []);
});

test('重機槍塔：一槍用 2 發、一發很重、打穿兩隻（後面那一隻也被打到）', () => {
  const { w, p } = base(6, ['hmg']);
  const k = build(w, p, 'hmg');
  k.level = TURRET_MAX_LV;
  w.zm.train.run.tammo = 0; // Lv5 打完自己裝：這裡不要
  const z1 = still(w, 'zombie', k, 0.3, -4);
  const z2 = still(w, 'zombie', k, 0.6, -7);
  z1.hp = z1.maxHp = z2.hp = z2.maxHp = 1e4;
  const a0 = k.ammo;
  for (let i = 0; i < SIM_HZ * 3 && k.ammo === a0; i++) stepWorldMulti(w, idle(w));
  assert.equal(k.ammo, a0 - TGUNS.hmg.ammo);
  const b = w.bullets.find((q) => q.turret && q.weapon === TGUNS.hmg.weapon);
  assert.ok(b, '有子彈');
  assert.equal(b.dmg, TGUNS.hmg.dmg);
  assert.equal(b.pierce, TGUNS.hmg.pierce);
  for (let i = 0; i < SIM_HZ && (z1.hp === 1e4 || z2.hp === 1e4); i++) stepWorldMulti(w, idle(w));
  assert.ok(z1.hp < 1e4 && z2.hp < 1e4, `兩隻都打到了（${z1.hp}、${z2.hp}）`);
});

test('狙擊塔：射得遠；先打最硬的（遠的重屍，不是近的一般殭屍）；一槍 3 發；打 Boss 不減半', () => {
  const { w, p } = base(6, ['sniper']);
  const k = build(w, p, 'sniper');
  const near = still(w, 'zombie', k, -1, -4);
  // 遠的：機槍塔打不到（14 格以外）、狙擊塔看得到的空地
  let at = null;
  for (let r = 22; r > 15 && !at; r--) for (let a = 0; a < 64 && !at; a++) {
    const x = k.x + Math.cos((a / 64) * Math.PI * 2) * r;
    const y = k.y + Math.sin((a / 64) * Math.PI * 2) * r;
    if (x > 1 && y > 1 && x < w.map.w - 1 && y < w.map.h - 1 && !w.map.isSolid(Math.floor(x), Math.floor(y)) && lineClear(w.map, BULLETPROOF, k.x, k.y, x, y)) at = { x, y };
  }
  assert.ok(at, '找得到遠的空地');
  const far = still(w, 'tank', k, at.x - k.x, at.y - k.y);
  const n0 = near.hp;
  const f0 = far.hp;
  assert.ok(far.maxHp > near.maxHp);
  const a0 = k.ammo;
  for (let i = 0; i < SIM_HZ * 4 && far.hp === f0; i++) stepWorldMulti(w, idle(w));
  assert.ok(far.hp < f0, '打了遠的重屍');
  assert.equal(near.hp, n0, '近的還沒打');
  assert.equal(k.ammo, a0 - TGUNS.sniper.ammo);
  assert.equal(TGUNS.sniper.boss, 1);
  assert.ok(TGUNS.sniper.range > TTURRET.spot.x - 10 && TGUNS.sniper.range > 20);
});

test('Lv5 的專精：重機槍塔、狙擊塔也算（穿甲彈不會讓穿透變少）', () => {
  const { w, p } = base(6, ['hmg', 'sniper']);
  const k = build(w, p, 'hmg');
  w.zm.train.run.tspec = 'ap';
  assert.equal(tspecOf(w, k), null, 'Lv5 才有');
  k.level = TURRET_MAX_LV;
  assert.equal(tspecOf(w, k), 'ap');
  const z = still(w, 'zombie', k, 0.3, -5);
  z.hp = z.maxHp = 1e4;
  for (let i = 0; i < SIM_HZ * 3 && !w.bullets.some((q) => q.turret); i++) stepWorldMulti(w, idle(w));
  const b = w.bullets.find((q) => q.turret);
  assert.ok(b.dmg > TGUNS.hmg.dmg * 1.2, '穿甲彈傷害多三成');
  assert.ok(b.pen >= TGUNS.hmg.pen);
  assert.equal(b.bossMul, 1);
  assert.ok(TSPEC.kinds.length === 3);
});

function room(code, seed, bpsA, bpsB = []) {
  const srv = new GameServer({ seed, code });
  const ks = [bpsA, bpsB].map((bps, i) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name: 'AB'[i], room: TRAIN_MAP, ...(bps ? { bps } : {}) });
    return k;
  });
  srv.tick();
  return { srv, host: srv.rooms.get(TRAIN_MAP), ks };
}

test('連線：房長的藍圖這一趟全隊都能蓋（別人的不算；開始的時候帶著新的清單也算）；加入的人看得到砲塔的種類', () => {
  const R = room('143001', 61, ['hmg'], ['sniper']);
  const [a, b] = R.ks;
  b.say({ t: 'ready', on: true });
  R.srv.tick();
  a.say({ t: 'start', bps: ['hmg', 'sniper'] }); // 在大廳的時候才去機務段解鎖了狙擊塔
  R.srv.tick();
  const w = R.host.world;
  assert.deepEqual(w.zm.train.run.bps, ['hmg', 'sniper']);
  const welcome = b.inbox.find((m) => m.t === 'w');
  assert.deepEqual(welcome.run.bps, ['hmg', 'sniper']);
  // 蓋一座狙擊塔：加入的人的快照照 TU_KINDS 送
  placeTrainTurret(w, { lv: 2, hp: 1200, ammo: 30, kind: 'sniper' }, 0);
  for (let i = 0; i < 3; i++) R.srv.tick();
  const snap = b.inbox.filter((m) => m.t === 's' && m.zm?.tu?.length).at(-1);
  assert.equal(snap.zm.tu[0][7], TU_KINDS.indexOf('sniper'));
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'B' });
  mir.handle(welcome);
  mir.handle(snap);
  assert.equal(mir.world.zm.turrets[0].kind, 'sniper');
  assert.deepEqual(mir.world.zm.train.run.bps, ['hmg', 'sniper']);
  R.srv.stop?.();
  // 別人送的不算
  const R2 = room('143002', 63, null, ['hmg']);
  R2.ks[1].say({ t: 'ready', on: true, bps: ['hmg'] });
  R2.srv.tick();
  R2.ks[1].say({ t: 'start', bps: ['hmg'] }); // 不是房長
  R2.ks[0].say({ t: 'start' });
  R2.srv.tick();
  assert.deepEqual(R2.host.world.zm.train.run.bps, []);
  R2.srv.stop?.();
});

test('殭屍模式的砲塔編碼不變（0 機槍塔、1 火焰塔）', () => {
  assert.deepEqual(TU_KINDS.slice(0, 4), ['mg', 'flame', 'shot', 'lamp']);
  assert.ok(TKINDS.every((k) => TU_KINDS.includes(k)));
});
