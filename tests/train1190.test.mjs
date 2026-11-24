import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ, SIM_DT } from '../src/config.js';
import { TM, TOP, THUMAN, RAID_KINDS, isRaider } from '../src/data/train.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS } from '../src/data/items.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { newRun, routeMap, stationSeed, trainVote, publicRun } from '../src/sim/trainrun.js';
import { applyFx } from '../src/sim/trainevent.js';
import { raidCount, raidersLeft, startRaid } from '../src/sim/trainraid.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { placeTrainTurret } from '../src/sim/trainbuild.js';
import { dealDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { TM_MELEE, TM_FEEL } from '../src/data/trainmelee.js';
import { NetClient } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';

// 1.19.0 人類敵人（企劃書：只從事件出現；2026-11-23 使用者：比殭屍難一點、掉的東西比較好、打人的傷害打五折）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
const TEST = { name: '測試', rarity: 'common' };
function eventRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'event');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}
function eventWorld(id, players = 2) {
  const want = TRAIN_EVENTS.findIndex((e) => e.id === id);
  const run = eventRun();
  for (let k = 0; k < 500; k++) {
    const r = { ...run, evs: TRAIN_EVENTS.map((_, i) => i).filter((i) => i !== want) };
    const w = createWorld(stationSeed(r), null, { map: TRAIN_MAP, players, run: r });
    if (w.zm.train.event?.e === want) {
      for (const p of w.players) p.hp = p.maxHp = 1e6;
      return w;
    }
  }
  throw new Error('找不到');
}
// 大家投同一個選項，走到人類敵人來了
function raidWorld(id, c, players = 2) {
  const w = eventWorld(id, players);
  for (const p of w.players) trainVote(w, p.id, c);
  steps(w, 1);
  return w;
}
const comeOn = (w) => {
  for (let i = 0; i < SIM_HZ * 12 && !w.zm.train.raid?.on; i++) steps(w, 1);
};
const raiders = (w) => w.entities.filter((e) => e.traid && !e.dead && !e.despawn);

test('人類敵人的資料：火車模式撿得到的槍、沒有防彈衣；兩群；人多一點多幾個（最多 6 個）', () => {
  for (const g of Object.values(THUMAN.groups)) {
    const def = ENEMIES[g.type];
    assert.ok(def?.human && def.train, g.type);
    for (const id of Object.keys(def.weapons)) assert.ok(ITEMS[id], id);
    assert.ok(def.hp < ENEMIES.scav.hp + 1, '血比搜打撤的少一點');
    for (const [id] of THUMAN.loot[g.type].table) assert.ok(ITEMS[id], id);
  }
  assert.equal(raidCount('bandit', 2), 4);
  assert.equal(raidCount('bandit', 3), 5);
  assert.equal(raidCount('bandit', 9), THUMAN.max);
  assert.equal(raidCount('caravan', 2), 3);
  assert.equal(isRaider({ kind: 'npc', type: 'tbandit' }), true);
  assert.equal(isRaider({ kind: 'npc', type: 'scav' }), false);
  assert.deepEqual(RAID_KINDS.slice(0, 2), ['bandit', 'caravan'], '連線送第幾種：新的加在後面');
});

test('搶匪的路障：交出一半燃料；開打：不出殭屍，4 個搶匪從兩邊過來；全部倒下才打完，打完燃料 +2；屍體搜得到（槍、子彈）', () => {
  // 交出一半
  const a = eventWorld('roadblock');
  a.zm.train.run.fuel = 7.5;
  for (const p of a.players) trainVote(a, p.id, 0);
  steps(a, 1);
  assert.equal(a.zm.train.run.fuel, 3.7);
  assert.equal(a.zm.train.phase, 'route');
  // 開打
  const w = raidWorld('roadblock', 1);
  const T = w.zm.train;
  assert.equal(T.phase, 'fight');
  assert.equal(T.raid.on, false, '還沒來：右上角先寫誰要來了');
  assert.equal(T.raid.k, 'bandit');
  const fuel0 = T.run.fuel;
  w.events.length = 0;
  comeOn(w);
  assert.equal(T.raid.on, true);
  assert.ok(w.events.some((e) => e.type === 'traid' && e.k === 0 && e.n === 4));
  const list = raiders(w);
  assert.equal(list.length, 4);
  assert.ok(list.every((e) => e.type === 'tbandit' && e.traid === 'bandit' && !e.armor && !e.helmet));
  // 大家在車廂裡（走不進去）：往窗外開槍的位置跑
  for (const e of list) {
    assert.ok(e.state === 'chase' || e.state === 'combat', e.state);
    assert.ok(e.raidSpot && w.zm.windows.some((q) => Math.hypot(q.ax - e.raidSpot.x, q.ay - e.raidSpot.y) < 6.6), '窗外');
    assert.ok(!w.map.isSolid(Math.floor(e.raidSpot.x), Math.floor(e.raidSpot.y)));
  }
  assert.ok(list.some((e) => e.y < TOP) && list.some((e) => e.y > TOP + 6), '兩邊都有');
  for (const e of list) for (const p of w.players) assert.ok(Math.hypot(p.x - e.x, p.y - e.y) >= THUMAN.far - 1, '離玩家遠一點');
  steps(w, SIM_HZ * 2);
  assert.equal(w.entities.filter((e) => e.horde && !e.dead).length, 0, '不出殭屍');
  assert.equal(T.phase, 'fight', '還有人：還沒打完');
  assert.equal(T.run.fuel, fuel0, '打完才拿');
  const p = w.players[0];
  for (const e of raiders(w)) dealDamage(w, e, 1e6, p, TEST, { bleed: 0 });
  steps(w, 2);
  assert.equal(T.phase, 'route');
  assert.ok(Math.abs(T.run.fuel - Math.min(fuel0 + 2, T.run.fuel)) < 1e-6 && T.run.fuel > fuel0, '燃料 +2');
  const bodies = w.containers.filter((c) => c.kind === 'corpse');
  assert.equal(bodies.length, 4, '屍體搜得到');
  for (const b of bodies) {
    const gun = b.items.find((it) => ITEMS[it.id]?.kind === 'gun' || it.ammoId);
    assert.ok(gun, '他的槍');
    assert.ok(b.items.some((it) => it.id === gun.ammoId && it.n >= THUMAN.loot.tbandit.ammo[0]), '他的子彈');
    assert.ok(b.items.length >= 3, '還有身上的東西');
  }
  assert.equal(p.zkills ?? 0, 0, '不算殺了幾隻殭屍');
  assert.equal(w.zm.drops.length, 0, '不掉殭屍的東西（零件、木板…）');
  steps(w, SIM_HZ * 40);
  assert.equal(w.containers.filter((c) => c.kind === 'corpse').length, 4, '屍體不會像殭屍一樣不見');
});

test('出生點離玩家遠一點（有人站在地圖邊上也不會出在他旁邊）', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 2 });
  const T = w.zm.train;
  const [a, b] = w.players;
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  const c = T.sources.north[Math.floor(T.sources.north.length / 2)];
  Object.assign(a, { x: c.x + 0.5, y: c.y + 0.5 });
  const d = T.sources.south[Math.floor(T.sources.south.length / 2)];
  Object.assign(b, { x: d.x + 0.5, y: d.y + 0.5 });
  assert.equal(startRaid(w, 'bandit'), 4);
  for (const e of raiders(w)) for (const p of w.players) assert.ok(Math.hypot(p.x - e.x, p.y - e.y) >= THUMAN.far - 0.8, `${e.x},${e.y}`);
});

test('打玩家的傷害打五折（殭屍是兩折）', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1000;
  const b = spawnEnemy(w, 'tbandit', p.x + 6, p.y, 0);
  b.traid = 'bandit';
  dealDamage(w, p, 40, b, TEST, { bleed: 0 });
  assert.equal(p.hp, 1000 - 40 * THUMAN.dmg);
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], p.x + 2, p.y);
  dealDamage(w, p, 40, z, TEST, { bleed: 0 });
  assert.equal(p.hp, 1000 - 40 * THUMAN.dmg - 40 * TM.zombieDmg);
});

test('武裝商隊：付過路費、做生意（零件不夠不能選）；硬闖：3 個商隊護衛，打完零件 +20', () => {
  const w = raidWorld('caravan', 2);
  const T = w.zm.train;
  const parts0 = T.run.parts;
  comeOn(w);
  assert.equal(raiders(w).length, 3);
  assert.ok(raiders(w).every((e) => e.type === 'tmerc'));
  for (const e of raiders(w)) dealDamage(w, e, 1e6, w.players[0], TEST, { bleed: 0 });
  steps(w, 2);
  assert.equal(T.phase, 'route');
  assert.equal(T.run.parts, parts0 + 20);
  const def = TRAIN_EVENTS.find((e) => e.id === 'caravan');
  assert.equal(def.opts[0].req.parts, 15);
  assert.equal(def.opts[1].req.parts, 20);
});

test('遠處的照明彈：一半是求救的倖存者（多一個乘客、子彈），一半是搶匪的陷阱', () => {
  let rescue = 0;
  let trap = 0;
  for (let s = 0; s < 30 && (!rescue || !trap); s++) {
    const w = eventWorld('flare');
    w.zm.rng.float = ((r) => () => r)(s % 2 ? 0.9 : 0.1);
    for (const p of w.players) trainVote(w, p.id, 0);
    steps(w, 1);
    const T = w.zm.train;
    if (T.raid) {
      trap++;
      assert.equal(T.raid.k, 'bandit');
      assert.equal(T.phase, 'fight');
    } else {
      rescue++;
      assert.equal(w.entities.filter((e) => e.tpass && !e.dead).length, 1, '多一個乘客');
      assert.equal(T.phase, 'route');
    }
  }
  assert.ok(rescue > 0 && trap > 0);
  // 隨機的乘客坐滿了：零件 +10
  const w = eventWorld('flare');
  const run = w.zm.train.run;
  const p0 = run.parts;
  for (let i = 0; i < 12; i++) applyFx(w, [['passenger', null, 2]]);
  assert.ok(run.parts > p0, '坐滿了：零件 +10');
});

test('沒在打的往最近的人過去；打太久（150 秒）剩下的撤退，這一場就算打完', () => {
  const w = raidWorld('roadblock', 1);
  const T = w.zm.train;
  comeOn(w);
  const e = raiders(w)[0];
  e.state = 'idle';
  e.raidSpot = null;
  steps(w, Math.ceil(SIM_HZ * (THUMAN.hunt + 0.2)));
  assert.ok(e.state === 'chase' || e.state === 'combat', `又往人那邊過去 ${e.state}`);
  assert.ok(e.raidSpot, '窗外開槍的位置');
  T.raid.t = THUMAN.give - 0.05;
  const alive = raidersLeft(w);
  w.events.length = 0;
  steps(w, 6); // 撤退的那一步之後，下一步拿掉
  assert.ok(w.events.some((q) => q.type === 'traidGone' && q.n === alive));
  assert.equal(raidersLeft(w), 0);
  assert.equal(w.entities.filter((q) => q.traid && !q.dead).length, 0, '撤退的拿掉了（屍體留著）');
  assert.equal(T.phase, 'route');
});

test('刀砍得到人類敵人（不算殭屍的倍率；打不倒，只會愣一下）；平車的砲塔也打他們', () => {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  w.zm.toSpawn = 0;
  const p = w.players[0];
  Object.assign(p, { x: 30, y: TOP + 2.5, angle: 0, slot: 2, hp: 1e6, maxHp: 1e6 });
  p.melee = makeItem(w, 'melee_knife');
  const b = spawnEnemy(w, 'tbandit', p.x + 1, p.y, Math.PI);
  b.traid = 'bandit';
  b.hp = b.maxHp = 500;
  b.zstunUntil = w.time + 0.5;
  const inputs = (i) => new Map(w.players.map((q) => [q.id, q === p ? { ...emptyInput(), aimX: p.x + 5, aimY: p.y, firePressed: i === 0, fireHeld: i === 0 } : emptyInput()]));
  for (let i = 0; i < 40; i++) stepWorldMulti(w, inputs(i));
  assert.ok(b.hp < 500, '砍到了');
  assert.equal(500 - b.hp, ITEMS.melee_knife.damage, '一刀 34（不乘殭屍的倍率）');
  assert.ok(!b.tmDown, '打不倒');
  // 扳手的重擊（殭屍會被打倒）：人類敵人打不倒，只愣一下
  p.melee = makeItem(w, 'melee_wrench');
  Object.assign(b, { x: p.x + 1, y: p.y, zstunUntil: w.time + 5 }); // 砍完他會退開：放回面前、先愣著
  const n = Math.round((TM_MELEE.tap + TM_FEEL.melee_wrench.charge + 0.05) / SIM_DT);
  const hp1 = b.hp;
  const heavy = (i) => new Map(w.players.map((q) => [q.id, q === p ? { ...emptyInput(), aimX: p.x + 5, aimY: p.y, firePressed: i === 0, fireHeld: i < n } : emptyInput()]));
  for (let i = 0; i < n + 40; i++) stepWorldMulti(w, heavy(i));
  assert.ok(b.hp < hp1, '重擊打到了');
  assert.ok(!b.tmDown, '重擊也打不倒');
  // 愣住的時候不動
  b.zstunUntil = w.time + 1;
  const x0 = b.x;
  const y0 = b.y;
  for (let i = 0; i < 10; i++) stepWorldMulti(w, idle(w));
  assert.ok(Math.hypot(b.x - x0, b.y - y0) < 0.05);
  // 砲塔
  const v = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  v.players[0].hp = v.players[0].maxHp = 1e9;
  const k = placeTrainTurret(v, { lv: 1, hp: 1e9, ammo: 60 });
  v.zm.state = 'active';
  v.zm.toSpawn = 0;
  const r = spawnEnemy(v, 'tbandit', k.x, k.y - 4, 0);
  r.traid = 'bandit';
  r.hp = r.maxHp = 1e6;
  r.zstunUntil = 1e9;
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorldMulti(v, idle(v));
  assert.ok(k.ammo < 60 && r.hp < 1e6, '砲塔打人類敵人');
});

test('連線：還剩幾個、哪一群照 tn[25]；事件過得了檢查；加入的人那邊照種類認得', () => {
  const run = eventRun();
  const c = new NetClient({ host: 'x', port: 1, code: '1', name: 'A' });
  c.handle({ t: 'w', id: 3, seed: stationSeed(run), mapId: TRAIN_MAP, coop: true, run: publicRun(run), tick: 0, time: 0 });
  const tn = Array(26).fill(null);
  Object.assign(tn, { 0: 1, 1: 1, 2: 10, 3: 0, 4: 5, 5: -1, 6: 0, 7: [], 8: -1, 25: [1, 2, 3, 1] });
  c.handle({ t: 's', sn: 1, k: 1, tm: 0, zm: { tn } });
  assert.deepEqual(c.world.zm.train.raid, { k: 'caravan', left: 2, n: 3, on: true, mix: false });
  tn[25] = [9, 2, 3, 1];
  c.handle({ t: 's', sn: 2, k: 1, tm: 0, zm: { tn } });
  assert.equal(c.world.zm.train.raid, null, '亂送的不算');
  const ev = cleanEvents([{ type: 'traid', k: 0, n: 4 }, { type: 'traidGone', k: 1, n: 2 }], 64, 44);
  assert.deepEqual(ev.map((e) => [e.type, e.k, e.n]), [['traid', 0, 4], ['traidGone', 1, 2]]);
});

test('時間：SIM_DT 和 SIM_HZ 一致（測試用）', () => {
  assert.ok(Math.abs(SIM_DT * SIM_HZ - 1) < 1e-9);
});
