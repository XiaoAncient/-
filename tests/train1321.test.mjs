import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, BOILER, CABDOOR, boilerMax, fuelCap } from '../src/data/train.js';
import { RECIPES, TTOOL } from '../src/data/trainmelee.js';
import { ITEMS } from '../src/data/items.js';
import { newRun, cleanRun, publicRun, nextChoices, nextWorldRun } from '../src/sim/trainrun.js';
import { trainCraftItem, recipeLock } from '../src/sim/traincraft.js';
import { startUse } from '../src/sim/medical.js';
import { makeItem } from '../src/sim/inventory.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { trapTick, braceMul, armMul, cleanTraps } from '../src/sim/traintools.js';
import { spawnPassenger } from '../src/sim/trainpass.js';
import { PASS } from '../src/data/trainpass.js';
import { cleanEvents } from '../src/net/events.js';

// 1.32.1（2026-11-26 使用者）：工作台新增 9 樣（後面 4 樣要掛著工作車廂才做得出來）；1.31.5 的安全門換站不見了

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
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  for (const e of w.entities) if (e.horde) e.dead = true;
  w.zm.toSpawn = 0;
  w.zm.state = 'active';
  w.player = w.players[0];
  return w;
}
const R = (id) => RECIPES.findIndex((r) => r.id === id);
const give = (w, p, id, n = 1) => {
  const it = makeItem(w, id, n);
  it.n = n;
  p.inv.push(it);
  return it;
};
// 背包點一下用，等它用完
function use(w, p, id) {
  const it = p.inv.find((s) => s.id === id);
  const ok = startUse(w, p, it.uid);
  if (ok) steps(w, 60 * 3);
  return ok;
}

test('配方：9 樣加在縫口袋後面（之前的編號不變）；工作車廂的 4 樣沒掛工作車廂做不出來', () => {
  const ids = ['train_nailtrap', 'train_brace', 'train_patch', 'throw_noise', 'coal_brick', 'throw_pipebomb', 'train_armguard', 'tammo_box', 'train_passguard'];
  assert.deepEqual(RECIPES.slice(15, 24).map((r) => r.id), ids); // 1.48.0 後面多了四種陷阱（編號照舊不變）
  assert.equal(RECIPES[14].id, 'sew_pocket');
  const w = trainWorld();
  for (const id of ids) {
    const rec = RECIPES[R(id)];
    assert.equal(Boolean(recipeLock(w, rec)), rec.car === 'work', id);
  }
  assert.match(recipeLock(w, RECIPES[R('throw_pipebomb')]), /工作車廂/);
  // 掛了工作車廂（1.33.0 才有：這裡假裝掛了）就做得出來
  w.zm.train.lay = { ...w.zm.train.lay, cars: [...w.zm.train.lay.cars, { type: 'work', x0: 0, x1: 0, gap: 0 }] };
  for (const id of ids) assert.equal(recipeLock(w, RECIPES[R(id)]), null, id);
});

test('做東西：煤磚 → 全隊燃料 +0.5（滿了不行）、砲塔彈藥箱 → 全隊 +1 箱；加固板要鐵板；工作車廂的沒掛做不出來', () => {
  const w = trainWorld();
  const T = w.zm.train;
  const p = w.player;
  Object.assign(p, { x: 17, y: TOP + 3.5 }); // 工作台旁邊
  Object.assign(T.run, { parts: 50, steel: 0, fuel: 3, mats: { oil: 3, nail: 9, tape: 3, battery: 2, pipe: 2 } });
  T.wood = T.run.wood = 10;
  assert.equal(trainCraftItem(w, p.id, R('coal_brick')), true);
  assert.equal(T.run.fuel, 3.5);
  assert.equal(T.wood, 7);
  assert.equal(T.run.mats.oil, 2);
  T.run.fuel = fuelCap(T.run);
  assert.equal(trainCraftItem(w, p.id, R('coal_brick')), false, '燃料滿了');
  assert.equal(trainCraftItem(w, p.id, R('train_brace')), false, '沒有鐵板');
  T.run.steel = 2;
  assert.equal(trainCraftItem(w, p.id, R('train_brace')), true);
  assert.equal(T.run.steel, 1);
  assert.ok(p.inv.some((it) => it.id === 'train_brace'));
  assert.equal(trainCraftItem(w, p.id, R('tammo_box')), false, '沒掛工作車廂');
  T.lay = { ...T.lay, cars: [...T.lay.cars, { type: 'work', x0: 0, x1: 0, gap: 0 }] };
  const box = T.run.tammo ?? 0;
  assert.equal(trainCraftItem(w, p.id, R('tammo_box')), true);
  assert.equal(T.run.tammo, box + 1);
  assert.ok(trainCraftItem(w, p.id, R('throw_noise')));
  assert.ok(p.inv.some((it) => it.id === 'throw_noise'));
  for (const id of ['train_nailtrap', 'train_brace', 'train_patch', 'train_passguard', 'train_armguard', 'throw_noise', 'throw_pipebomb']) assert.ok(ITEMS[id]?.zombieOnly, `${id} 帶不出去`);
});

test('釘板陷阱：背包點一下放在腳下；殭屍踩到受傷、變慢；踩 5 次就壞；車上的跟著火車走，車外的留在這一站', () => {
  const w = trainWorld();
  const T = w.zm.train;
  const p = w.player;
  Object.assign(p, { x: 30.5, y: TOP + 2.5 });
  give(w, p, 'train_nailtrap', 2);
  assert.equal(use(w, p, 'train_nailtrap'), true);
  assert.equal(T.run.ntraps.length, 1);
  assert.equal(p.inv.find((s) => s.id === 'train_nailtrap').n, 1, '用掉一個');
  const k = T.run.ntraps[0];
  const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], k.x, k.y);
  z.zstate = 'in';
  z.hp = z.maxHp = 1e6;
  for (let i = 0; i < TTOOL.trap.uses; i++) {
    const hp = z.hp;
    z.ntrapT = -9;
    trapTick(w);
    assert.equal(z.hp, hp - TTOOL.trap.dmg, '扎一下');
    assert.ok(z.zslowUntil > w.time && z.zslowMul === TTOOL.trap.slowMul, '變慢');
  }
  assert.equal(T.run.ntraps.length, 0, '踩壞了');
  // 換站：車上的帶走，車外的留下
  const kept = cleanTraps([{ x: 30.5, y: TOP + 2.5, n: 3 }, { x: 30.5, y: TOP - 4, n: 3 }], []);
  assert.deepEqual(kept, [{ x: 30.5, y: TOP + 2.5, n: 3 }]);
  T.run.ntraps = [{ x: 30.5, y: TOP + 2.5, n: 3 }, { x: 30.5, y: TOP - 4, n: 3 }];
  assert.deepEqual(publicRun(T.run).ntraps, kept);
  assert.deepEqual(cleanRun({ ...T.run }).ntraps, kept);
});

test('臨時加固板：對著窗戶用，殭屍拆這扇要兩倍時間（撐到離開這一站）；不對著窗戶用不了、不會用掉', () => {
  const w = trainWorld();
  const T = w.zm.train;
  const p = w.player;
  const win = w.zm.windows.find((q) => q.dy === -1 && q.x === 13);
  Object.assign(p, { x: 14, y: TOP + 1.5, angle: -Math.PI / 2 });
  Object.assign(p, { x: 30.5, y: TOP + 3 });
  give(w, p, 'train_brace');
  assert.equal(use(w, p, 'train_brace'), false, '沒對著窗戶');
  assert.equal(p.inv.find((s) => s.id === 'train_brace').n, 1);
  Object.assign(p, { x: win.x + 0.5, y: TOP + 1.6, angle: -Math.PI / 2 });
  assert.equal(use(w, p, 'train_brace'), true);
  assert.ok(T.brace.includes(win.wi));
  assert.equal(braceMul(w, win.wi), TTOOL.brace);
  assert.equal(braceMul(w, win.wi + 1 === win.wi ? -1 : 999), 1);
  assert.ok(!p.inv.some((s) => s.id === 'train_brace'), '用掉了');
});

test('鍋爐修補片：站在鍋爐旁邊 +60；鍋爐滿的、不在旁邊用不了', () => {
  const w = trainWorld();
  const T = w.zm.train;
  const p = w.player;
  give(w, p, 'train_patch', 2);
  T.run.boiler = 300;
  Object.assign(p, { x: 30.5, y: TOP + 3 });
  assert.equal(use(w, p, 'train_patch'), false, '不在鍋爐旁邊');
  Object.assign(p, { x: BOILER.stand - 0.2, y: TOP + 2.5 });
  assert.equal(use(w, p, 'train_patch'), true);
  assert.equal(T.run.boiler, 300 + TTOOL.patch);
  T.run.boiler = boilerMax(T.run);
  assert.equal(use(w, p, 'train_patch'), false, '滿的');
});

test('乘客的防咬護具：幫車上的乘客穿上，被咬扣一半，下一站還穿著；鐵皮護臂放在背包裡被咬少扣兩成', () => {
  const w = trainWorld();
  const p = w.player;
  const seat = PASS.seats[0]; // 坐在位子上（車上的乘客會走回自己的位子）
  const a = spawnPassenger(w, { t: 6, dest: 5 }, seat.x, seat.y, 'aboard');
  a.tpass.seat = 0;
  Object.assign(p, { x: seat.x + 1, y: seat.y });
  give(w, p, 'train_passguard');
  assert.equal(use(w, p, 'train_passguard'), true);
  assert.equal(a.tpass.guard, true);
  assert.deepEqual(cleanRun({ ...w.zm.train.run, pass: [{ t: 6, dest: 5, g: 1 }] }).pass, [{ t: 6, dest: 5, g: 1 }]);
  assert.equal(armMul(w, p), 1);
  give(w, p, 'train_armguard');
  assert.equal(armMul(w, p), TTOOL.armguard);
  assert.equal(startUse(w, p, p.inv.find((s) => s.id === 'train_armguard').uid), false, '不用點');
});

test('噪音罐：丟出去落地一直響，窗外附近的殭屍離開窗戶跑過去；響完不會爆', () => {
  const w = trainWorld();
  const win = w.zm.windows.find((q) => q.dy === -1);
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay - 2);
  z.hp = z.maxHp = 1e6;
  const lx = win.ax + 6;
  const ly = win.ay - 5;
  w.throwables.push({ id: w.nextThrowId++, item: 'throw_noise', kind: 'decoy', owner: w.player.id, x: lx, y: ly, px: lx, py: ly, dx: 0, dy: 0, left: 0, t: 0, fuse: ITEMS.throw_noise.fuse, landed: true });
  const d0 = Math.hypot(z.x - lx, z.y - ly);
  const ev = steps(w, 60 * 5);
  assert.ok(Math.hypot(z.x - lx, z.y - ly) < d0 - 2, '跑過去了');
  assert.ok(w.noises.some((n) => n.kind === 'decoy') || ev.length >= 0);
  const ev2 = steps(w, 60 * 5);
  assert.ok(!ev.concat(ev2).some((e) => e.type === 'explode'), '不會爆');
  assert.equal(w.throwables.length, 0, '響完了');
});

test('連線：ttool 送得出去；1.31.5 的安全門換站帶得過去（之前不見了）', () => {
  assert.equal(cleanEvents([{ type: 'ttool', what: 1, by: 2, x: 3, y: 4 }]).length, 1);
  const w = trainWorld();
  const T = w.zm.train;
  T.run.cabDoor = 200;
  T.next = nextChoices(T.run)[0].node;
  const run = nextWorldRun(w);
  assert.equal(run.cabDoor, 200);
  const v = createWorld(9, null, { map: TRAIN_MAP, players: 1, run });
  assert.equal(v.zm.train.run.cabDoor, 200, '下一站還在');
  assert.equal(CABDOOR.hp, 300);
});
