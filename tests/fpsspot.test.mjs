import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSafe, createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { STEPS, besideOf, dimAt, fighting, ringOf, tagAt } from '../demo/fps/fspot.js';
import { edgeOf } from '../demo/fps/fmarks.js';
import { TEXT } from '../demo/fps/fguide.js';
import { SPOT, TUNE } from '../demo/fps/fdata.js';
import { load } from '../demo/fps/fcamp.js';
import { B } from '../src/sim/tiles.js';

// 第一人稱新手指引的聚光燈（demo/fps/fspot.js）：每一步要圈的地方找得到、不會透視、打起來會收掉

const view = (p, yaw = 0) => ({ eye: [p.x, 1.6, p.y], yaw, pitch: 0, roll: 0, fov: 90, w: 1280, h: 720 });

test('聚光燈：步驟和左邊的清單一樣多，每一步都有字和要圈的地方，畫面上的格子都在網頁裡', () => {
  const page = fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8');
  for (const k of ['safe', 'raid']) {
    assert.equal(STEPS[k].length, TEXT[k].steps.length, k);
    for (const s of STEPS[k]) {
      assert.ok(s.say && [s.at, s.ui, s.cap].filter(Boolean).length === 1, s.say);
      for (const id of s.ui ?? []) assert.ok(page.includes(`id="${id}"`), id);
    }
  }
  assert.equal(TUNE.spot, 1);
  assert.ok(page.indexOf('id="spot"') < page.indexOf('id="guide"'), '清單要蓋在變暗的上面');
});

test('聚光燈：安全屋的倉庫箱、商人、工作檯、靶場、出發的門都指對地方', () => {
  const w = createSafe(load(null), 7);
  const at = Object.fromEntries(STEPS.safe.filter((s) => s.at && typeof s.say === 'string').map((s) => [s.say, s.at(w)]));
  const range = STEPS.safe[4].at(w);
  const block = (q) => w.map.getBlock(Math.floor(q.x), Math.floor(q.y));
  assert.equal(block(at.倉庫箱), B.STASHBOX);
  assert.equal(block(at.工作檯), B.BENCH);
  assert.equal(block(at.出發的門), B.EXIT);
  assert.deepEqual([at['商人：領免費補給'].x, at['商人：領免費補給'].y], [w.merchant.x, w.merchant.y]);
  assert.deepEqual([range.x, range.y], [w.targets[0].x, w.targets[0].y]);
  assert.equal(fighting(w, 999), false, '安全屋沒有危險');
});

test('聚光燈：三張地圖的撤離點只指開著的；箱子只指看得到的，牆後面、背後的不指', () => {
  for (const map of ['forest', 'mine', 'city']) {
    const w = createWorld(7331, { map });
    const p = w.player;
    step(w, { ...emptyCmd(), yaw: 0, pitch: 0 }); // 撤離點開了沒，走一步才算
    const exit = STEPS.raid[5].at(w);
    assert.ok(exit, map);
    assert.equal(w.raid.extracts.find((e) => e.id === exit.id).open, true, map);
    for (const e of w.raid.extracts) e.open = false;
    assert.equal(STEPS.raid[5].at(w), null, '都沒開就不指');
    // 站在箱子旁邊，找一個看得到它的方向
    let seen = 0;
    for (const c of w.containers) {
      const hit = [[2, 0], [-2, 0], [0, 2], [0, -2]].find(([dx, dy]) => !w.map.getBlock(Math.floor(c.x + dx), Math.floor(c.y + dy)) && !w.map.getBlock(Math.floor(c.x + dx / 2), Math.floor(c.y + dy / 2)));
      if (!hit) continue;
      const [dx, dy] = hit;
      Object.assign(p, { x: c.x + dx, y: c.y + dy });
      const yaw = Math.atan2(-dy, -dx);
      assert.ok(STEPS.raid[2].at(w, view(p, yaw), null), `${map} ${c.kind}`);
      const back = STEPS.raid[2].at(w, view(p, yaw + Math.PI), null);
      assert.notEqual(back?.id, c.id, '背後的不指');
      // 中間多一道牆就看不到
      const [x, y] = [Math.floor(c.x + dx / 2), Math.floor(c.y + dy / 2)];
      w.map.setBlock(x, y, B.WALL);
      assert.notEqual(STEPS.raid[2].at(w, view(p, yaw), c.id)?.id, c.id, '牆後面的不指，本來指著的也要放掉');
      w.map.setBlock(x, y, 0);
      if (++seen >= 6) break;
    }
    assert.ok(seen >= 3, `${map} ${seen}`);
  }
});

test('聚光燈：在前面就圈住它，在旁邊、背後就貼在畫面邊邊用箭頭指', () => {
  const p = { x: 10, y: 10 };
  const front = ringOf({ x: 15, y: 10, h: 1.8, r: 0.45 }, view(p));
  assert.ok(Math.abs(front.x - 640) < 1 && front.off === null && front.w > SPOT.min);
  assert.ok(ringOf({ x: 10.6, y: 10, h: 1.8, r: 0.45 }, view(p)).w <= 720 * SPOT.most, '貼到臉上也不會超過畫面');
  assert.equal(ringOf({ x: 90, y: 10, h: 1.8, r: 0.45 }, view(p)).w, SPOT.min, '很遠也看得到圈');
  for (const [dx, dy, side] of [[0, 9, 1], [0, -9, -1], [-9, 1, 1], [-9, -1, -1]]) {
    const r = ringOf({ x: 10 + dx, y: 10 + dy, h: 1.8, r: 0.45 }, view(p));
    assert.ok(r.off !== null && Math.sign(r.x - 640) === side && Math.sign(Math.cos(r.off)) === side, `${dx} ${dy}`);
    assert.ok(r.x >= SPOT.edge - 1 && r.x <= 1280 - SPOT.edge + 1 && r.y >= SPOT.edge - 1 && r.y <= 720 - SPOT.edge + 1);
  }
  assert.equal(edgeOf({ front: true, x: 640, y: 360 }, view(p), 44), null);
});

test('聚光燈：字不會跑出畫面，也不會蓋到左邊的清單', () => {
  const guide = { x: 14, y: 78, w: 300, h: 170 };
  const tag = { w: 150, h: 36 };
  for (const [W, H] of [[1280, 720], [960, 540], [1920, 1080]]) {
    for (let x = 64; x <= W - 64; x += 40) for (let y = 64; y <= H - 64; y += 40) for (const s of [64, 260]) {
      const q = tagAt({ x, y, w: s, h: s }, tag, W, H, [guide]);
      assert.ok(q.x >= 0 && q.y >= 0 && q.x + tag.w <= W && q.y + tag.h <= H, `${W} ${x} ${y}`);
      if (s === 64) assert.ok(q.x >= guide.x + guide.w || q.y >= guide.y + guide.h || q.y + tag.h <= guide.y, `蓋到清單 ${x} ${y}`);
    }
  }
});

test('聚光燈：貼在左邊的箭頭不會被清單蓋住', () => {
  const guide = { x: 14, y: 78, w: 300, h: 230 };
  for (const H of [360, 540, 720]) for (let y = 64; y <= H - 64; y += 20) {
    const r = besideOf({ x: 64, y, w: 64, h: 64, off: Math.PI }, guide, H);
    assert.ok(r.y - 32 >= 78 + 230 || r.y + 32 <= 78 || r.x - 32 >= 314, `${H} ${y}`);
    assert.ok(r.y + 32 <= H, `${H} ${y}`);
  }
  const front = { x: 64, y: 200, w: 64, h: 64, off: null };
  assert.equal(besideOf(front, guide, 720), front, '圈著東西的不能移開');
});

test('聚光燈：只暗前面幾秒；被打到、附近有人發現你就收掉', () => {
  assert.equal(dimAt(0), 0);
  assert.equal(dimAt(1), SPOT.dim);
  assert.equal(dimAt(SPOT.hold + SPOT.fade), 0);
  assert.equal(dimAt(99), 0);
  const w = createWorld(7331);
  const p = w.player;
  const e = w.enemies[0];
  for (const o of w.enemies) Object.assign(o, { x: p.x + 100, y: p.y, hot: false, heed: 0 });
  assert.equal(fighting(w, p.hp), false);
  assert.equal(fighting(w, p.hp + 5), true, '剛被打到');
  Object.assign(e, { x: p.x + 10, heed: 0.5 });
  assert.equal(fighting(w, p.hp), true, '有人起疑');
  Object.assign(e, { heed: 0, hot: true });
  assert.equal(fighting(w, p.hp), true, '有人發現你');
  e.dead = true;
  assert.equal(fighting(w, p.hp), false);
});
