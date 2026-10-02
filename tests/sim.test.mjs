import test from 'node:test';
import { ITEMS } from '../src/data/items.js';
import assert from 'node:assert/strict';
import { generateMap } from '../src/sim/mapgen.js';
import { GameMap } from '../src/sim/map.js';
import { B, F, CONTAINER_KIND, OPAQUE, BULLETPROOF } from '../src/sim/tiles.js';
import { SPAWNS, EXTRACTS } from '../src/data/raid.js';
import { TEMPLATES, rotateRows } from '../src/sim/templates.js';
import { hasLineOfSight, computeVisibility, pointInPolygon } from '../src/sim/visibility.js';
import { moveCircle } from '../src/sim/collision.js';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { DEFAULT_SEED, PLAYER } from '../src/config.js';

function run(world, input, steps) {
  for (let i = 0; i < steps; i++) stepWorld(world, { ...emptyInput(), ...input });
}

test('同一個種子產生同一張地圖，不同種子不同', () => {
  const a = generateMap(42);
  const b = generateMap(42);
  assert.deepEqual(a.map.block, b.map.block);
  assert.deepEqual(a.map.floor, b.map.floor);
  assert.notDeepEqual(generateMap(43).map.block, a.map.block);
});

test('模板旋轉四次回到原樣', () => {
  for (const tpl of Object.values(TEMPLATES)) {
    assert.deepEqual(rotateRows(tpl.rows, 4), tpl.rows);
    const r1 = rotateRows(tpl.rows, 1);
    assert.equal(r1.length, tpl.rows[0].length);
    assert.equal(r1[0].length, tpl.rows.length);
  }
});

// 從 (sx, sy) 走得到的格子；blocked(x, y) 可以額外擋住一些格子
// keys：有鑰匙（上鎖的門也走得過去）
function reach(map, sx, sy, blocked = () => false, keys = true) {
  const passable = (x, y) => map.inBounds(x, y) && !blocked(x, y) && (!map.isSolid(x, y) || map.getBlock(x, y) === B.DOOR || (keys && map.getBlock(x, y) === B.LOCKED));
  const seen = new Uint8Array(map.w * map.h);
  const queue = [[Math.floor(sx), Math.floor(sy)]];
  assert.ok(passable(...queue[0]), `起點 (${sx},${sy}) 不能在牆裡`);
  seen[queue[0][1] * map.w + queue[0][0]] = 1;
  while (queue.length) {
    const [x, y] = queue.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!passable(nx, ny) || seen[ny * map.w + nx]) continue;
      seen[ny * map.w + nx] = 1;
      queue.push([nx, ny]);
    }
  }
  return (x, y) => seen[Math.floor(y) * map.w + Math.floor(x)] === 1;
}

test('每個出生點都走得到每一扇門、每個容器、每個撤離點和拾荒者', () => {
  for (const seed of [DEFAULT_SEED, 1, 2, 3, 99]) {
    const { map, spawn, npcSpawns } = generateMap(seed);
    const seen = reach(map, spawn.x, spawn.y);
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const b = map.getBlock(x, y);
        if (b === B.DOOR) assert.ok(seen(x, y), `種子 ${seed}：門 (${x},${y}) 走不到`);
        if (CONTAINER_KIND[b]) {
          const ok = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(([nx, ny]) => map.inBounds(nx, ny) && seen(nx, ny));
          assert.ok(ok, `種子 ${seed}：容器 (${x},${y}) 摸不到`);
        }
      }
    }
    for (const s of SPAWNS) assert.ok(seen(s.x, s.y), `種子 ${seed}：出生點 ${s.id} 走不到`);
    for (const e of EXTRACTS) {
      assert.ok(seen(e.x, e.y), `種子 ${seed}：撤離點 ${e.id} 走不到`);
      if (e.generator) {
        const { x, y } = e.generator;
        const ok = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(([nx, ny]) => seen(nx, ny));
        assert.ok(ok, `種子 ${seed}：${e.id} 的發電機摸不到`);
      }
    }
    for (const n of npcSpawns) assert.ok(seen(n.x, n.y), `種子 ${seed}：拾荒者 (${n.x},${n.y}) 走不到`);
  }
});

test('上鎖的房間：沒有鑰匙進不去，每扇鎖都有對應的鑰匙', () => {
  for (const seed of [DEFAULT_SEED, 1]) {
    const { map, spawn, locks } = generateMap(seed);
    assert.equal(locks.length, 4);
    const withKey = reach(map, spawn.x, spawn.y);
    const noKey = reach(map, spawn.x, spawn.y, () => false, false);
    for (const l of locks) {
      assert.ok(Object.values(ITEMS).some((d) => d.cat === 'key' && d.lock === l.lock), `${l.lock} 沒有鑰匙`);
      // 門的裡面那一格：有鑰匙走得到、沒鑰匙走不到
      const inside = [[l.x + 1, l.y], [l.x - 1, l.y], [l.x, l.y + 1], [l.x, l.y - 1]].filter(([x, y]) => !map.isSolid(x, y));
      assert.ok(inside.some(([x, y]) => withKey(x, y)));
      assert.ok(inside.some(([x, y]) => !noKey(x, y)), `${l.lock} 的房間沒鑰匙也進得去`);
    }
  }
});

test('溪流只有淺灘、吊橋、鐵道橋過得去', () => {
  const { map } = generateMap(DEFAULT_SEED);
  const west = [50, 72]; // 療養院南邊
  const east = [150, 130]; // 村莊
  assert.ok(reach(map, ...west)(...east), '三個過溪點都開著時應該走得過去');
  const crossings = [
    (x, y) => y >= 55 && y <= 69 && x >= 85 && x <= 118, // 淺灘
    (x, y) => y >= 114 && y <= 123 && x >= 100 && x <= 132, // 吊橋
    (x, y) => y >= 193 && y <= 200 && x >= 92 && x <= 124, // 鐵道橋
  ];
  assert.equal(reach(map, ...west, (x, y) => crossings.some((c) => c(x, y)))(...east), false, '擋住三個過溪點後應該過不去');
  for (let i = 0; i < crossings.length; i++) {
    const others = crossings.filter((_, j) => j !== i);
    assert.ok(reach(map, ...west, (x, y) => others.some((c) => c(x, y)))(...east), `只開第 ${i + 1} 個過溪點也要過得去`);
  }
});

test('角色不能穿牆，而且可以貼著牆滑動', () => {
  const map = new GameMap(12, 12);
  for (let y = 0; y < 12; y++) map.setBlock(6, y, B.WALL);
  const e = { x: 4.5, y: 5.5 };
  moveCircle(map, e, 3, 0, 0.34);
  assert.ok(e.x <= 6 - 0.34 + 1e-9, `x=${e.x} 穿進牆裡了`);
  const y0 = e.y;
  moveCircle(map, e, 1, 1, 0.34);
  assert.ok(e.y > y0 + 0.9, '斜著推牆時應該沿牆滑動');
  assert.ok(e.x <= 6 - 0.34 + 1e-9);
});

test('視線：牆擋住、窗戶看得穿、灌木裡的人要靠近才看得到', () => {
  const map = new GameMap(20, 20);
  assert.equal(hasLineOfSight(map, 5.5, 5.5, 15.5, 5.5), true);
  map.setBlock(10, 5, B.WALL);
  assert.equal(hasLineOfSight(map, 5.5, 5.5, 15.5, 5.5), false);
  map.setBlock(10, 5, B.WINDOW);
  assert.equal(hasLineOfSight(map, 5.5, 5.5, 15.5, 5.5), true);
  map.setBlock(15, 5, B.BUSH);
  assert.equal(hasLineOfSight(map, 5.5, 5.5, 15.5, 5.5), false);
  assert.equal(hasLineOfSight(map, 15.5, 5.5, 5.5, 5.5), true, '站在灌木裡可以往外看');
});

test('樹只有樹幹擋視線和移動：從旁邊看得過去、走得過去', () => {
  const map = new GameMap(20, 20);
  map.setBlock(10, 10, B.TREE);
  assert.equal(hasLineOfSight(map, 5.5, 10.5, 15.5, 10.5), false, '正對樹幹要被擋');
  assert.equal(hasLineOfSight(map, 5.5, 10.1, 15.5, 10.1), true, '擦過格子邊緣、沒碰到樹幹要看得到');
  const e = { x: 8.5, y: 10.5 };
  moveCircle(map, e, 3, 0, 0.34);
  assert.ok(Math.hypot(e.x - 10.5, e.y - 10.5) >= 0.3 + 0.34 - 1e-6, '不能走進樹幹');
  const f = { x: 8.5, y: 10.02 };
  moveCircle(map, f, 4, 0, 0.34);
  assert.ok(f.x > 12, '從樹幹旁邊應該擠得過去');
});

// 回歸測試：樹在正西方時，切線角度超出 ±π，排序錯位會讓影子裡漏光
test('西邊的樹影子裡不會漏光', () => {
  for (const [bx, by] of [[39, 40], [36, 40], [39, 41]]) {
    for (const block of [B.TREE, B.ROCK]) {
      const map = new GameMap(80, 80);
      map.setBlock(bx, by, block);
      const ox = 40.5;
      const oy = 40.5;
      const vis = computeVisibility(map, ox, oy, 17);
      let leaked = 0;
      for (let y = 30; y <= 51; y += 0.1) {
        for (let x = 24; x <= 40; x += 0.1) {
          if (Math.hypot(x - ox, y - oy) > 16.5) continue;
          if (Math.hypot(x - (bx + 0.5), y - (by + 0.5)) < 0.6) continue;
          if (!hasLineOfSight(map, ox, oy, x, y) && pointInPolygon(vis.points, vis.count, x, y)) leaked++;
        }
      }
      assert.ok(leaked <= 3, `障礙在 (${bx},${by})：影子裡有 ${leaked} 個點被照亮`);
    }
  }
});

test('貼著樹站、中心在樹的格子裡時，樹幹一樣擋視線', () => {
  const map = new GameMap(20, 20);
  map.setBlock(10, 10, B.TREE);
  assert.equal(hasLineOfSight(map, 10.03, 10.03, 11.9, 11.9), false);
  const vis = computeVisibility(map, 10.03, 10.03, 17);
  assert.equal(pointInPolygon(vis.points, vis.count, 11.9, 11.9), false);
});

test('奔跑也擠不過兩顆石頭之間比身體窄的斜縫；樹縫夠寬就過得去', () => {
  for (const [block, shouldPass] of [[B.ROCK, false], [B.TREE, true]]) {
    const map = new GameMap(20, 20);
    map.setBlock(10, 10, block);
    map.setBlock(11, 11, block);
    const e = { x: 10.2, y: 11.8 };
    for (let i = 0; i < 60; i++) moveCircle(map, e, 0.09, -0.09, 0.34);
    const crossed = e.x - e.y > 0;
    assert.equal(crossed, shouldPass, `${block === B.ROCK ? '石頭' : '樹'}：位置 (${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
  }
});

test('沒力氣時按 Shift 不會把蹲姿取消', () => {
  const world = createWorld(DEFAULT_SEED);
  const p = world.player;
  p.stamina = 0;
  p.exhausted = true;
  run(world, { crouchPressed: true }, 1);
  run(world, { moveY: -1, sprint: true }, 10);
  assert.equal(p.crouching, true);
  assert.equal(p.sprinting, false);
});

test('可見多邊形：牆後的點不在裡面，空地上的點在裡面', () => {
  const map = new GameMap(30, 30);
  for (let y = 8; y < 22; y++) map.setBlock(18, y, B.WALL);
  const vis = computeVisibility(map, 10.5, 15.5, 17);
  assert.ok(vis.count > 240);
  assert.equal(pointInPolygon(vis.points, vis.count, 15.5, 15.5), true);
  assert.equal(pointInPolygon(vis.points, vis.count, 22.5, 15.5), false);
  assert.equal(pointInPolygon(vis.points, vis.count, 10.5, 25.5), true);
  assert.ok(vis.hits.length > 0, '應該有被看到的牆面');
});

test('玩家移動、奔跑耗體力、蹲下腳步聲比較小', () => {
  // 空曠的草地，不受地圖配置影響（出生點附近可能是樹林）
  const world = createWorld(1, { map: new GameMap(40, 40), spawn: { x: 20.5, y: 36.5 }, npcSpawns: [] });
  const p = world.player;
  const y0 = p.y;
  run(world, { moveY: -1 }, 60);
  assert.ok(p.y < y0 - 2, '往北走一秒應該前進 2 格以上');
  const walkNoise = p.noise;

  run(world, { moveY: -1, sprint: true }, 120);
  assert.ok(p.stamina < PLAYER.staminaMax - 1.5, '奔跑兩秒應該消耗體力');
  const sprintNoise = p.noise;

  run(world, { crouchPressed: true }, 1);
  assert.equal(p.crouching, true);
  run(world, { moveY: -1 }, 30);
  const crouchNoise = p.noise;
  assert.ok(crouchNoise < walkNoise && walkNoise < sprintNoise, `噪音 蹲${crouchNoise} 走${walkNoise} 跑${sprintNoise}`);
});

test('按 E 可以開門和關門', () => {
  const world = createWorld(DEFAULT_SEED);
  const map = world.map;
  const p = world.player;
  let door = null;
  for (let y = 0; y < map.h && !door; y++) {
    for (let x = 0; x < map.w && !door; x++) {
      if (map.getBlock(x, y) !== B.DOOR) continue;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!map.isSolid(nx, ny)) {
          door = { x, y, nx, ny };
          break;
        }
      }
    }
  }
  assert.ok(door, '地圖上應該有門');
  p.x = door.nx + 0.5;
  p.y = door.ny + 0.5;
  p.angle = Math.atan2(door.y - door.ny, door.x - door.nx);
  const count = () => map.block.filter((b) => b === B.DOOR_OPEN).length;
  const before = count();
  run(world, { interactPressed: true }, 1);
  assert.equal(count(), before + 1, '門應該被打開');
  assert.ok(map.changes.length > 0, '改動要記錄下來讓畫面重畫');
  run(world, { interactPressed: true }, 1);
  assert.equal(count(), before, '門應該被關上');
});

test('地面材質有被正確寫入', () => {
  const { map } = generateMap(DEFAULT_SEED);
  const kinds = new Set(map.floor);
  for (const f of [F.GRASS, F.GRAVEL, F.WOOD, F.CONCRETE, F.WATER, F.RAIL, F.PLANK]) assert.ok(kinds.has(f));
  assert.ok(map.block.includes(B.DEEP), '溪流中間要有深水');
});

test('路障：沙包看得過去但擋子彈，廢車擋視線也擋子彈；霧神祠前的路有路障和守衛', () => {
  assert.equal(OPAQUE[B.BARRIER], 0);
  assert.equal(BULLETPROOF[B.BARRIER], 1);
  assert.equal(OPAQUE[B.WRECK], 1);
  assert.equal(BULLETPROOF[B.WRECK], 1);
  const { map, npcSpawns } = generateMap(DEFAULT_SEED);
  let barriers = 0;
  for (let y = 42; y <= 62; y++) for (let x = 130; x <= 150; x++) if (map.getBlock(x, y) === B.BARRIER) barriers++;
  assert.ok(barriers >= 10, `霧神祠前的路只有 ${barriers} 格沙包`);
  const guards = npcSpawns.filter((n) => n.x > 128 && n.x < 152 && n.y > 40 && n.y < 64);
  assert.ok(guards.length >= 4, `霧神祠前的路只有 ${guards.length} 個敵人`);
  // 所有路上加起來的沙包
  assert.ok(map.block.filter((b) => b === B.BARRIER).length >= 60);
});

test('野外藏匿點：森林裡有一堆，每個種子位置不同', () => {
  const a = generateMap(DEFAULT_SEED);
  const b = generateMap(DEFAULT_SEED + 1);
  assert.ok(a.stashes.length >= 25, `只有 ${a.stashes.length} 個`);
  const key = (g) => g.stashes.map((s) => `${s.x},${s.y}`).join(' ');
  assert.notEqual(key(a), key(b));
  for (const s of a.stashes) assert.equal(a.map.getBlock(s.x, s.y), B.STASH);
});
