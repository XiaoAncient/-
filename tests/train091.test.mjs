import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, BLIND, LOOT_STATION } from '../src/data/train.js';
import { MELEE } from '../src/data/items.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { makeBlind, blindZombie, unaware } from '../src/sim/trainblind.js';
import { lootTick } from '../src/sim/trainloot.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { emitNoise } from '../src/sim/noise.js';
import { ZOMBIE_MELEE } from '../src/sim/combat.js';
import { trainMeleeTick } from '../src/sim/trainmelee.js';
import { makeItem } from '../src/sim/inventory.js';

// 0.91 火車模式：看不到、聽聲音的殭屍（搜刮站）、警報屍、開槍引殭屍、偷襲

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function lootWorld(players = 2) {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'loot');
    if (!hit) continue;
    const run = { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
    return createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
  }
  return null;
}
// 一塊空地：一隻看不到的殭屍，一個人站在旁邊（其他殭屍拿掉）
function field() {
  const w = lootWorld(2);
  w.zm.train.loot.placed = true;
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  const [p, q] = w.players;
  let spot = null;
  for (let y = TOP + 14; y < w.map.h - 6 && !spot; y++) {
    for (let x = 30; x < w.map.w - 30 && !spot; x++) {
      let ok = true;
      for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -6; dx <= 6 && ok; dx++) if (w.map.getBlock(x + dx, y + dy) !== 0) ok = false;
      if (ok) spot = { x: x + 0.5, y: y + 0.5 };
    }
  }
  assert.ok(spot, '有空地');
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], spot.x, spot.y);
  z.type = 'zombie';
  z.hp = z.maxHp = 5000;
  makeBlind(w, z, 'idle');
  z.blind.t = 1e9; // 不要自己走開
  p.x = spot.x - 4;
  p.y = spot.y;
  q.x = 15.5;
  q.y = TOP + 2.5; // 隊友在車上
  return { w, p, z };
}
function tick(w, z, n = 1) {
  for (let i = 0; i < n; i++) {
    w.time += 1 / 60;
    blindZombie(w, z, 1 / 60);
    w.noises.length = 0;
  }
}

test('一到搜刮站：外面已經有看不到的殭屍在晃（還有警報屍）；有人下車才開始倒數', () => {
  const w = lootWorld(2);
  const T = w.zm.train;
  for (const p of w.players) {
    p.x = 15.5;
    p.y = TOP + 2.5;
  }
  stepWorldMulti(w, idle(w));
  const blind = w.entities.filter((e) => e.horde && e.blind);
  assert.ok(blind.length >= BLIND.roam.big[0], `外面有 ${blind.length} 隻`);
  assert.equal(blind.filter((e) => e.type === 'zalarm').length, BLIND.alarm.big);
  const left = T.loot.left;
  for (let i = 0; i < 120; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.loot.started, false);
  assert.equal(T.loot.left, left, '大家都在車上：不倒數');
  w.players[0].x = 30.5;
  w.players[0].y = TOP + 8.5;
  stepWorldMulti(w, idle(w));
  assert.equal(T.loot.started, true);
  assert.ok(w.events.some((e) => e.type === 'tlootgo') || T.loot.left < left);
  assert.equal(LOOT_STATION.time, 180);
});

test('聽不到：蹲著走（多近都聽不到）、揮刀、砍中、翻箱子；聽得到：走路、開槍（最遠 40 格）；碰到就撲過來', () => {
  const { w, p, z } = field();
  // 蹲著走：就在旁邊也聽不到
  p.x = z.x - 1.2;
  const n = emitNoise(w, p.x, p.y, 2, 'step', p.id);
  n.crouch = true;
  emitNoise(w, p.x, p.y, 5, 'swing', p.id);
  emitNoise(w, z.x, z.y, 6, 'meleeHit', p.id);
  emitNoise(w, p.x, p.y, 5, 'search', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'idle');
  assert.equal(unaware(z), true);
  // 走路（8 格）：遠一點的：走過去看
  p.x = z.x - 6;
  emitNoise(w, p.x, p.y, 8, 'step', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'go');
  // 很近的腳步聲：撲過來（追）
  makeBlind(w, z, 'idle');
  z.blind.t = 1e9;
  p.x = z.x - 2;
  emitNoise(w, p.x, p.y, 8, 'step', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'chase');
  assert.equal(unaware(z), false);
  // 碰到
  makeBlind(w, z, 'idle');
  z.blind.t = 1e9;
  p.x = z.x - (z.radius + p.radius + 0.1);
  tick(w, z);
  assert.equal(z.blind.mode, 'chase');
  // 開槍：45 格外聽不到（最遠 40 格），30 格內聽得到
  p.x = z.x - 10; // 走開（不然還貼著）
  makeBlind(w, z, 'idle');
  z.blind.t = 1e9;
  emitNoise(w, z.x + 45, z.y, 60, 'gun', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'idle');
  emitNoise(w, z.x + 30, z.y, 60, 'gun', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'go');
  // 追人：一直沒聲音，幾秒就跟丟（去最後聽到的地方看看）
  makeBlind(w, z, 'idle');
  emitNoise(w, z.x - 1, z.y, 8, 'step', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'chase');
  tick(w, z, Math.ceil((BLIND.chase + 0.2) * 60));
  assert.notEqual(z.blind.mode, 'chase');
});

// 0.93 火車模式的新近戰：點一下（輕擊），揮完為止
function tap(w, p) {
  trainMeleeTick(w, p, { firePressed: true, fireHeld: false }, 1 / 60);
  for (let i = 0; i < 60 && p.tm.act; i++) trainMeleeTick(w, p, { firePressed: false, fireHeld: false }, 1 / 60);
}

test('偷襲：還沒發現你的殭屍，從哪邊砍都是 ×3（暗殺詞條 ×4）', () => {
  const { w, p, z } = field();
  p.slot = 2;
  p.melee = makeItem(w, 'melee_knife');
  p.x = z.x + 0.9; // 從前面
  p.y = z.y;
  p.angle = Math.PI;
  p.crouching = true;
  tap(w, p);
  assert.equal(z.hp, 5000 - MELEE.melee_knife.damage * 3 * ZOMBIE_MELEE);
  const { w: w2, p: p2, z: z2 } = field();
  p2.slot = 2;
  p2.melee = makeItem(w2, 'melee_knife');
  p2.melee.aff = [{ k: 't_assassin', t: 1 }];
  p2.x = z2.x - 0.9;
  p2.y = z2.y;
  p2.angle = 0;
  tap(w2, p2);
  assert.equal(z2.hp, 5000 - MELEE.melee_knife.damage * 4 * ZOMBIE_MELEE);
});

test('警報屍：聽到附近的聲音就叫，叫完之前打倒就不會響；叫完了：屍潮剩 20 秒', () => {
  const { w, p, z } = field();
  const L = w.zm.train.loot;
  L.started = true;
  L.left = 150;
  z.type = 'zalarm';
  emitNoise(w, z.x - 5, z.y, 8, 'step', p.id);
  tick(w, z);
  assert.equal(z.blind.mode, 'scream');
  assert.ok(w.events.some((e) => e.type === 'talarm' && !e.go));
  tick(w, z, 30); // 叫到一半
  assert.equal(L.alarm, false);
  tick(w, z, 70); // 叫完了
  assert.equal(L.alarm, true);
  assert.equal(L.left, BLIND.alarmLeft);
  assert.ok(w.events.some((e) => e.type === 'talarm' && e.go));
  // 叫到一半被打倒：不會響
  const f2 = field();
  const L2 = f2.w.zm.train.loot;
  L2.left = 150;
  f2.z.type = 'zalarm';
  emitNoise(f2.w, f2.z.x - 5, f2.z.y, 8, 'step', f2.p.id);
  tick(f2.w, f2.z);
  f2.z.dead = true;
  for (let i = 0; i < 120; i++) {
    f2.w.time += 1 / 60;
    if (!f2.z.dead) blindZombie(f2.w, f2.z, 1 / 60);
  }
  assert.equal(L2.alarm, false);
  assert.equal(L2.left, 150);
});

test('開槍（不是消音的）：地圖邊上多來 2 隻往槍聲走過去（有冷卻、有上限）；消音的不會', () => {
  const { w, p } = field();
  const L = w.zm.train.loot;
  L.t = 100;
  const n0 = w.entities.filter((e) => e.horde && !e.dead).length;
  emitNoise(w, p.x, p.y, 4, 'gun', p.id); // 消音
  lootTick(w, 1 / 60);
  assert.equal(L.extraN, 0);
  emitNoise(w, p.x, p.y, 35, 'gun', p.id);
  lootTick(w, 1 / 60);
  assert.equal(L.extraN, BLIND.extra.per);
  const extra = w.entities.filter((e) => e.horde && !e.dead && e.blind?.mode === 'go' && Math.hypot(e.blind.gx - p.x, e.blind.gy - p.y) < 0.01);
  assert.equal(extra.length, BLIND.extra.per);
  emitNoise(w, p.x, p.y, 35, 'gun', p.id);
  lootTick(w, 1 / 60);
  assert.equal(L.extraN, BLIND.extra.per, '冷卻');
  assert.ok(w.entities.filter((e) => e.horde && !e.dead).length >= n0 + BLIND.extra.per);
});

test('屍潮來了：看不到的殭屍全部變回知道人在哪（追車外的人、拆窗戶）', () => {
  const { w, z } = field();
  w.zm.train.loot.horde = true;
  assert.equal(blindZombie(w, z, 1 / 60), false);
  assert.equal(z.blind, null);
});

test('審查後：砲塔不打還沒發現人的殭屍；屍潮一來交回原本的 AI 不會被當成卡住拿掉；警報屍聽到遠的槍聲也叫；釘槍不會多引來', async () => {
  const { placeTrainTurret } = await import('../src/sim/trainbuild.js');
  const { updateZombieMode } = await import('../src/sim/zombies.js');
  // 砲塔
  const { w, z } = field();
  placeTrainTurret(w, { lv: 1, hp: 1e9, ammo: 90 });
  const k = w.zm.turrets.find((t) => t.train);
  z.x = k.x + 4;
  z.y = k.y + 3;
  if (w.map.getBlock(Math.floor(z.x), Math.floor(z.y)) === 0) {
    for (let i = 0; i < 120; i++) updateZombieMode(w, 1 / 60, w.events.length);
    assert.equal(z.hp, 5000, '還沒發現人：砲塔不打');
  }
  // 屍潮：剛交回去不會被拿掉
  const f = field();
  f.z.prog = { x: f.z.x, y: f.z.y, t: -100 };
  f.w.time = 50;
  tick(f.w, f.z, 2);
  f.w.zm.train.loot.horde = true;
  blindZombie(f.w, f.z, 1 / 60);
  assert.ok(f.w.time - f.z.prog.t < 1);
  // 警報屍：最近的是隊友的腳步聲（7 格），遠一點有槍聲（20 格）：還是叫
  const g = field();
  g.z.type = 'zalarm';
  emitNoise(g.w, g.z.x - 7, g.z.y, 8, 'step', g.p.id);
  emitNoise(g.w, g.z.x + 20, g.z.y, 35, 'gun', g.p.id);
  tick(g.w, g.z);
  assert.equal(g.z.blind.mode, 'scream');
  // 釘槍（14 格）：不會從地圖邊上多引來
  const h = field();
  h.w.zm.train.loot.t = 100;
  emitNoise(h.w, h.p.x, h.p.y, 14, 'gun', h.p.id);
  lootTick(h.w, 1 / 60);
  assert.equal(h.w.zm.train.loot.extraN, 0);
});
