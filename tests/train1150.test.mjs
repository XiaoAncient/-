import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { B } from '../src/sim/tiles.js';
import { TTURRET } from '../src/data/train.js';
import { ITEMS } from '../src/data/items.js';
import { placeTrainTurret } from '../src/sim/trainbuild.js';
import { spawnHordeAt, boardedTrain } from '../src/sim/zombies.js';

// 1.15.0（2026-11-24 使用者）：Lv5 的砲塔打完一箱自己裝下一箱；窗戶還有木板，窗外的殭屍抓不到人；砲塔彈藥箱的說明改成 60 發

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};

test('Lv5 的砲塔：打完一箱（空出一箱的位置）自己從全隊的彈藥箱裝下一箱；Lv4、沒有彈藥箱、壞了不裝', () => {
  const at = (lv, ammo, tammo, extra = {}) => {
    const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
    w.zm.train.run.tammo = tammo;
    const k = placeTrainTurret(w, { lv, hp: 1e9, ammo });
    Object.assign(k, extra);
    steps(w, 2);
    return { w, k, run: w.zm.train.run };
  };
  const a = at(5, TTURRET.cap - TTURRET.box, 3);
  assert.equal(a.k.ammo, TTURRET.cap, '打完一箱：裝回滿的');
  assert.equal(a.run.tammo, 2);
  assert.ok(a.w.events.length >= 0);
  const full = at(5, TTURRET.cap - TTURRET.box + 1, 3);
  assert.equal(full.k.ammo, TTURRET.cap - TTURRET.box + 1, '還沒打完一箱：不裝');
  assert.equal(full.run.tammo, 3);
  const empty = at(5, 0, 1);
  assert.equal(empty.k.ammo, TTURRET.box, '只剩一箱：裝一箱');
  assert.equal(empty.run.tammo, 0);
  const none = at(5, 0, 0);
  assert.equal(none.k.ammo, 0, '沒有彈藥箱');
  const lv4 = at(4, 0, 3);
  assert.equal(lv4.k.ammo, 0, 'Lv4 要自己按 E');
  assert.equal(lv4.run.tammo, 3);
  const broken = at(5, 0, 3, { broken: true });
  assert.equal(broken.k.ammo, 0, '壞了不裝');
  // 打著打著：子彈掉到一箱以下就自己裝
  const b = at(5, TTURRET.cap, 2);
  b.k.ammo = TTURRET.cap - TTURRET.box - 5; // 打掉了一箱多
  steps(b.w, 1);
  assert.equal(b.k.ammo, TTURRET.cap - 5);
  assert.equal(b.run.tammo, 1);
});

test('窗戶還有木板：窗外的殭屍抓不到窗內的人；拆光了才抓得到', () => {
  const run = (boards) => {
    const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
    const p = w.players[0];
    p.hp = p.maxHp = 1e6;
    const win = w.zm.windows.find((q) => q.dy !== 0);
    w.map.setBlock(win.x, win.y, B.BOARDS_0 + boards);
    Object.assign(p, { x: win.x + 0.5 - win.dx * 1.1, y: win.y + 0.5 - win.dy * 1.1 });
    w.zm.state = 'active';
    w.zm.toSpawn = 0;
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    z.zstate = 'tear';
    z.tearT = -1e9; // 不拆（只看抓不抓得到）
    let hp = p.hp;
    let hits = 0;
    for (let i = 0; i < SIM_HZ * 4; i++) {
      steps(w, 1);
      Object.assign(p, { x: win.x + 0.5 - win.dx * 1.1, y: win.y + 0.5 - win.dy * 1.1 });
      if (boards) z.tearT = -1e9;
      if (p.hp < hp) hits++;
      hp = p.hp;
    }
    return { hits, boarded: boardedTrain(w, win), win };
  };
  const shut = run(3);
  assert.equal(shut.boarded, true);
  assert.equal(shut.hits, 0, '有木板：抓不到');
  const open = run(0);
  assert.equal(open.boarded, false);
  assert.ok(open.hits > 0, '拆光了：抓得到');
});

test('砲塔彈藥箱的說明：一箱 60 發', () => {
  assert.equal(TTURRET.box, 60);
  assert.ok(ITEMS.train_tammo.desc.includes(`${TTURRET.box} 發`));
  assert.ok(!ITEMS.train_tammo.desc.includes('45 發'));
});

test('子彈少一點：選卡 12～16、大盒 30～40（第二段 ×1.2、第三段 ×1.4）；箱子裡的子彈砍一半', async () => {
  const { REWARD, SEG, TRAIN_LOOT, STATION_LOOT } = await import('../src/data/train.js');
  const { rollOffer, rareCard } = await import('../src/sim/trainrun.js');
  const { Rng } = await import('../src/sim/rng.js');
  assert.deepEqual(REWARD.ammo, [12, 16]);
  assert.deepEqual(REWARD.bigAmmo, [30, 40]);
  assert.deepEqual(SEG.map((s) => s.ammo), [1, 1.2, 1.4]);
  const rng = new Rng(3);
  for (let i = 0; i < 300; i++) {
    const [a] = rollOffer(rng, false, 1.4);
    assert.ok(a.k === 'ammo' && a.n >= Math.round(12 * 1.4) && a.n <= Math.round(16 * 1.4), `${a.n}`);
    const big = rollOffer(rng, true, 1.2).find((o) => o.k === 'bigammo');
    if (big) assert.ok(big.n >= 36 && big.n <= 48, `${big.n}`);
    const r = rareCard(rng, 1.4);
    if (r.k === 'bigammo') assert.ok(r.n >= 42 && r.n <= 56);
  }
  const weight = (table) => table.find(([k]) => k === 'ammo')?.[1] ?? 0;
  assert.deepEqual([TRAIN_LOOT.crate, TRAIN_LOOT.cabinet, TRAIN_LOOT.gunbox].map((d) => weight(d.table)), [11, 15, 22]);
  assert.deepEqual([STATION_LOOT.crate, STATION_LOOT.cabinet].map((d) => weight(d.table)), [4, 6]);
});

test('到站選卡：第二段的子彈卡 ×1.2', async () => {
  const { newRun, stationSeed, legArrive } = await import('../src/sim/trainrun.js');
  const run = { ...newRun(9), seg: 2, col: 2, node: 0, station: 12, leg: [] };
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  const T = w.zm.train;
  T.run.leg = w.players.map((p) => p.name);
  T.legIn = false;
  T.phase = 'fight';
  T.station = { ...T.station, type: 'fight', fogzone: false };
  assert.equal(legArrive(w), true);
  for (const p of w.players) {
    const a = T.rewards[p.id].opts[0];
    assert.ok(a.k === 'ammo' && a.n >= Math.round(12 * 1.2) && a.n <= Math.round(16 * 1.2), `${a.n}`);
  }
});
