import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCity } from '../src/sim/mapgen_city.js';
import { createWorld } from '../src/sim/world.js';
import { B, F, CONTAINER_KIND, BLOCK_INFO } from '../src/sim/tiles.js';
import { CITY_SPAWNS, CITY_EXTRACTS } from '../src/data/raid_city.js';
import { MAPS, mapDef } from '../src/data/maps.js';
import { ITEMS } from '../src/data/items.js';
import { extractDefs, raidTime } from '../src/sim/raid.js';
import { GameHost } from '../src/net/host.js';
import { createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

// 第三張地圖：市區（大樓這一版只有外殼，還進不去）

function reach(map, sx, sy) {
  const pass = (x, y) => map.inBounds(x, y) && (!map.isSolid(x, y) || map.getBlock(x, y) === B.DOOR);
  const seen = new Uint8Array(map.w * map.h);
  const q = [[Math.floor(sx), Math.floor(sy)]];
  assert.ok(pass(...q[0]), `起點 (${sx},${sy}) 在牆裡`);
  seen[q[0][1] * map.w + q[0][0]] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!pass(nx, ny) || seen[ny * map.w + nx]) continue;
      seen[ny * map.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return (x, y) => seen[Math.floor(y) * map.w + Math.floor(x)] === 1;
}

test('市區：註冊在地圖清單裡，220 × 220', () => {
  assert.equal(mapDef('city').name, MAPS.city.name);
  const g = generateCity(7331);
  assert.equal(g.map.w, 220);
  assert.equal(g.map.h, 220);
  assert.equal(BLOCK_INFO[B.ROOF].solid && BLOCK_INFO[B.ROOF].opaque && BLOCK_INFO[B.ROOF].bulletproof, true, '大樓擋住一切');
  assert.ok(Object.values(F).includes(F.ASPHALT));
});

test('市區：每個出生點都走得到每一扇門、每個容器、每個撤離點和敵人', () => {
  for (const seed of [7331, 1, 2, 3, 99]) {
    const g = generateCity(seed);
    const { map } = g;
    for (const s of CITY_SPAWNS) {
      const seen = reach(map, s.x + 0.5, s.y + 0.5);
      for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
          const b = map.getBlock(x, y);
          if (b === B.DOOR) assert.ok(seen(x, y), `種子 ${seed} ${s.id}：門 (${x},${y}) 走不到`);
          if (CONTAINER_KIND[b]) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen(x + dx, y + dy)), `種子 ${seed}：容器 (${x},${y}) 摸不到`);
        }
      }
      for (const e of CITY_EXTRACTS) assert.ok(seen(e.x, e.y), `種子 ${seed} ${s.id}：撤離點 ${e.id} 走不到`);
      for (const n of g.npcSpawns) assert.ok(seen(n.x, n.y), `種子 ${seed}：${n.type} (${n.x},${n.y}) 走不到`);
    }
  }
});

test('市區：出生點彼此至少 30 格、離撤離點至少 35 格；大樓的外殼都在地圖裡、互相不重疊', () => {
  for (let i = 0; i < CITY_SPAWNS.length; i++) {
    const a = CITY_SPAWNS[i];
    for (const b of CITY_SPAWNS.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 30, `${a.id} ${b.id}`);
    for (const e of CITY_EXTRACTS) assert.ok(Math.hypot(a.x - e.x, a.y - e.y) >= 35, `${a.id} 離 ${e.id} 太近`);
  }
  const g = generateCity(7331);
  assert.equal(g.shells.length, 6);
  for (const s of g.shells) {
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) assert.equal(g.map.getBlock(x, y), B.ROOF, `${s.label} (${x},${y})`);
  }
});

test('市區的世界：撤離點、局時照這張地圖；箱子裡沒有 Boss 才有的東西；同一個種子一樣', () => {
  const a = createWorld(7331, null, { map: 'city' });
  const b = createWorld(7331, null, { map: 'city' });
  assert.equal(a.mapId, 'city');
  assert.equal(extractDefs(a), CITY_EXTRACTS);
  assert.equal(raidTime(a), MAPS.city.raidTime);
  for (const c of a.containers) for (const it of c.items) assert.ok(!ITEMS[it.id].special, it.id);
  const sig = (w) => w.containers.map((c) => c.items.map((it) => it.id).join(',')).join('|') + w.entities.map((e) => `${e.type}@${e.x},${e.y}`).join('|');
  assert.equal(sig(a), sig(b));
  const types = {};
  for (const e of a.entities) if (e.kind === 'npc') types[e.type] = (types[e.type] ?? 0) + 1;
  assert.ok(types.scav >= 40 && types.merc >= 8, JSON.stringify(types));
});

test('連線：房主可以開市區', () => {
  const h = new GameHost({ seed: 5, code: '123456', map: 'city' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  assert.equal(h.world.mapId, 'city');
  const w = inbox.find((m) => m.t === 'w');
  assert.equal(w.mapId, 'city');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  assert.equal(mirror.map.w, 220);
  assert.deepEqual(Array.from(mirror.map.block), Array.from(h.world.map.block), '鏡像的地圖和房主一樣');
});

test('出生點附近沒有敵人：市區至少 24 格（看得到的距離＋閒晃的範圍），林場、礦場至少看得到的距離外', async () => {
  const { NPC } = await import('../src/config.js');
  const { generateMap } = await import('../src/sim/mapgen.js');
  const { generateMine } = await import('../src/sim/mapgen_mine.js');
  const { SPAWNS } = await import('../src/data/raid.js');
  const { MINE_SPAWNS } = await import('../src/data/raid_mine.js');
  const check = (gen, spawns, min, name) => {
    for (const seed of [1, 2, 3, 7331, 42, 99]) {
      for (const n of gen(seed).npcSpawns) {
        for (const s of spawns) {
          const d = Math.hypot(n.x - (s.x + 0.5), n.y - (s.y + 0.5));
          assert.ok(d >= min, `${name} 種子 ${seed}：${n.type ?? 'scav'} (${n.x},${n.y}) 離 ${s.id} 只有 ${d.toFixed(1)} 格`);
        }
      }
    }
  };
  check(generateCity, CITY_SPAWNS, 24, '市區');
  check(generateMap, SPAWNS, NPC.visionRange, '林場');
  check(generateMine, MINE_SPAWNS, NPC.visionRange, '礦場');
});
