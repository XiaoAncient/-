import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/sim/mapgen.js';
import { generateMine } from '../src/sim/mapgen_mine.js';
import { generateCity } from '../src/sim/mapgen_city.js';
import { B, CONTAINER_KIND } from '../src/sim/tiles.js';
import { SPAWNS, EXTRACTS } from '../src/data/raid.js';
import { MINE_SPAWNS, MINE_EXTRACTS } from '../src/data/raid_mine.js';
import { CITY_SPAWNS, CITY_EXTRACTS } from '../src/data/raid_city.js';

// 以前出過問題的種子：礦場 64 的 S2 被山上的樹林、岩壁整個圍住（出生就走不出去）；
// 林場、礦場有幾個種子的某個敵人被樹包在死角；沙袋放在敵人附近時把人圍住。
// 每個出生點都要走得到所有的敵人、門、箱子、撤離點（大門、樓梯算連在一起，上鎖的門算過得去）

function reach(map, sx, sy, portals = []) {
  const pass = (x, y) => map.inBounds(x, y) && (!map.isSolid(x, y) || map.getBlock(x, y) === B.DOOR || map.getBlock(x, y) === B.LOCKED);
  const seen = new Uint8Array(map.w * map.h);
  const flood = (fx, fy) => {
    const q = [[fx, fy]];
    seen[fy * map.w + fx] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!pass(nx, ny) || seen[ny * map.w + nx]) continue;
        seen[ny * map.w + nx] = 1;
        q.push([nx, ny]);
      }
    }
  };
  flood(Math.floor(sx), Math.floor(sy));
  for (let more = true; more; ) {
    more = false;
    for (const p of portals) {
      const q = portals[p.link];
      const [ax, ay, bx, by] = [Math.floor(p.ax), Math.floor(p.ay), Math.floor(q.ax), Math.floor(q.ay)];
      if (seen[ay * map.w + ax] && !seen[by * map.w + bx] && pass(bx, by)) {
        flood(bx, by);
        more = true;
      }
    }
  }
  return (x, y) => seen[Math.floor(y) * map.w + Math.floor(x)] === 1;
}

for (const [name, gen, spawns, extracts, seeds] of [
  ['林場', generateMap, SPAWNS, EXTRACTS, [5, 14, 34, 51]],
  ['礦場', generateMine, MINE_SPAWNS, MINE_EXTRACTS, [34, 56, 64, 72]],
  ['市區', generateCity, CITY_SPAWNS, CITY_EXTRACTS, [20, 40, 91, 137]],
]) {
  test(`${name}：以前出過問題的種子，每個出生點都走得到所有的敵人、門、箱子、撤離點`, () => {
    for (const seed of seeds) {
      const g = gen(seed);
      const { map } = g;
      for (const s of spawns) {
        const seen = reach(map, s.x + 0.5, s.y + 0.5, g.portals ?? []);
        for (const n of g.npcSpawns) assert.ok(seen(n.x, n.y), `種子 ${seed} ${s.id}：${n.type ?? 'scav'} (${n.x},${n.y}) 走不到`);
        for (const e of extracts) assert.ok(seen(e.x, e.y), `種子 ${seed} ${s.id}：撤離點 ${e.id} 走不到`);
        for (let y = 0; y < map.h; y++) {
          for (let x = 0; x < map.w; x++) {
            const b = map.getBlock(x, y);
            if (b === B.DOOR) assert.ok(seen(x, y), `種子 ${seed} ${s.id}：門 (${x},${y}) 走不到`);
            if (CONTAINER_KIND[b]) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen(x + dx, y + dy)), `種子 ${seed}：容器 (${x},${y}) 摸不到`);
          }
        }
      }
    }
  });
}
