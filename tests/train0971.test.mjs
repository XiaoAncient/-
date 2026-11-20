import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, BOILER, LEVER, AISLE, CARS } from '../src/data/train.js';
import { ENEMIES } from '../src/data/enemies.js';
import { newRun, routeMap, stationSeed, nextChoices, trainVote } from '../src/sim/trainrun.js';
import { spawnHordeAt, atBoiler } from '../src/sim/zombies.js';
import { inTrain } from '../src/sim/trainloot.js';
import { placeTrainTurret } from '../src/sim/trainbuild.js';
import { makeItem } from '../src/sim/inventory.js';
import { SIM_DT } from '../src/config.js';

// 0.97.1 審查 0.95.1～0.97.0 找到的：大隻的 Boss 卡在拉桿、駕駛室不算車上、殭屍不打砲塔、砍不斷打鍋爐、機廠的提示、跑了幾趟多算

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function trainWorld() {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  for (const p of w.players) {
    p.x = 30.5;
    p.y = 2.5; // 月台（離車上很遠）
    p.hp = p.maxHp = 1e9;
  }
  return w;
}
function steps(w, n) {
  for (let i = 0; i < n; i++) {
    w.zm.toSpawn = 0;
    stepWorldMulti(w, idle(w));
  }
}

test('拉桿不擋走道：大隻的 Boss（巨屍、縫合怪、焚化爐屍、屠夫）從生活車廂走得到鍋爐', () => {
  assert.ok(!AISLE.includes(LEVER.y), '拉桿不在走道那兩行');
  for (const type of ['giant', 'stitch', 'burner', 'butcher']) {
    const w = trainWorld();
    const z = spawnHordeAt(w, type, w.zm.windows[0], 14.5, TOP + 2.5);
    Object.assign(z, { zstate: 'in', zboss: ENEMIES[type].zboss, hp: 1e7, maxHp: 1e7 });
    let at = false;
    for (let i = 0; i < 60 * 60 && !at; i++) {
      steps(w, 1);
      at = atBoiler(z);
    }
    assert.ok(at, `${type}（r ${ENEMIES[type].radius}）走到鍋爐（x=${z.x.toFixed(1)}）`);
  }
});

test('在不在車上：煤水車的走道、駕駛室也算；有人在駕駛室修鍋爐，大家投完照樣開車', () => {
  assert.equal(inTrain({ x: 44.5, y: TOP + 2.5 }), true, '駕駛室');
  assert.equal(inTrain({ x: 39.5, y: TOP + 3.5 }), true, '煤水車的走道');
  assert.equal(inTrain({ x: BOILER.x + 0.5, y: TOP + 2.5 }), false, '鍋爐前面就不是了');
  let run = null;
  for (let seed = 1; seed < 999 && !run; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'loot');
    if (hit) run = { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  const T = w.zm.train;
  T.loot.started = true;
  T.loot.voteOpen = true;
  w.players[0].x = 44.5;
  w.players[0].y = TOP + 2.5; // 在駕駛室
  for (const p of w.players) trainVote(w, p.id, nextChoices(T.run)[0].node);
  for (let i = 0; i < 60 * 6; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.swap, true, '開車了（駕駛室裡的人算在車上）');
});

test('殭屍照舊先打比人近的砲塔；重屍直衝鍋爐不理砲塔', () => {
  const w = trainWorld();
  const k = placeTrainTurret(w, { lv: 1, ammo: 0 });
  const hp = k.hp;
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], 28.5, TOP + 3.5);
  z.zstate = 'in';
  z.hp = z.maxHp = 1e6;
  steps(w, 60 * 15);
  assert.ok(k.hp < hp, '砲塔被打了');
  assert.equal(w.zm.train.run.boiler, BOILER.hp, '鍋爐沒事');
  const v = trainWorld();
  const k2 = placeTrainTurret(v, { lv: 1, ammo: 0 });
  const t = spawnHordeAt(v, 'tank', v.zm.windows[0], 28.5, TOP + 3.5);
  t.zstate = 'in';
  t.hp = t.maxHp = 1e6;
  steps(v, 60 * 20);
  assert.equal(k2.hp, hp, '重屍不理砲塔');
  assert.ok(t.x > 36, '往鍋爐走');
});

test('砍到正在打鍋爐的殭屍：這一下打不下去', () => {
  const w = trainWorld();
  const p = w.players[0];
  p.x = 43.4;
  p.y = TOP + 2.5;
  p.angle = 0;
  p.slot = 2;
  p.melee = makeItem(w, 'melee_bat');
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], BOILER.stand, TOP + 2.5);
  z.zstate = 'in';
  z.hp = z.maxHp = 1e6;
  z.bbite = { t: 0, struck: false };
  for (let i = 0; i < 30; i++) {
    const m = idle(w);
    m.set(p.id, { ...emptyInput(), aimX: z.x, aimY: z.y, firePressed: i === 0, fireHeld: i === 0 });
    w.zm.toSpawn = 0;
    stepWorldMulti(w, m);
  }
  assert.equal(w.zm.train.run.boiler, BOILER.hp, '鍋爐沒被打到');
  assert.ok(SIM_DT > 0 && CARS);
});

test('走不到鍋爐（卡住）：6 秒後放棄一陣子', () => {
  const w = trainWorld();
  // 把平車往煤水車的出口堵起來
  for (const y of AISLE) w.map.setBlock(CARS.flat.x1, y, 2);
  const z = spawnHordeAt(w, 'tank', w.zm.windows[0], 28.5, TOP + 3.5);
  z.zstate = 'in';
  z.hp = z.maxHp = 1e6;
  steps(w, 60 * 9);
  assert.ok(z.noBoilerUntil > w.time, '放棄了');
});
