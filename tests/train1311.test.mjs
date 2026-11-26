import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { LOOT_DOOR } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { B } from '../src/sim/tiles.js';

// 1.31.1 1.28.0～1.31.0 的審查（審查 agent 被用量上限中斷，我自己審查的）找到的

function reach(map) {
  const ok = new Uint8Array(map.w * map.h);
  const q = [[LOOT_DOOR.x, LOOT_DOOR.y + 1]];
  ok[(LOOT_DOOR.y + 1) * map.w + LOOT_DOOR.x] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h || ok[ny * map.w + nx]) continue;
      if (map.isSolid(nx, ny) && map.getBlock(nx, ny) !== B.DOOR) continue;
      ok[ny * map.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return ok;
}

test('殘骸：每一個箱子都走得到（之前角落的箱子會被兩旁的箱子圍住）；車門外面不會被掉出來的東西擋住', () => {
  let maps = 0;
  for (let seed = 1; seed < 2000 && maps < 60; seed++) {
    for (const seg of [1, 2, 3]) {
      const m = routeMap(seed, seg);
      for (let c = 1; c < m.cols.length - 1; c++) {
        for (let j = 0; j < m.cols[c].length; j++) {
          if (m.cols[c][j].type !== 'wreck' || maps >= 60) continue;
          maps++;
          const run = { ...newRun(seed), seg, col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
          const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
          const ok = reach(w.map);
          const L = w.zm.train.lootMap;
          for (const [x, y] of L.boxes) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ok[(y + dy) * w.map.w + x + dx]), `種子 ${seed} 第 ${seg} 段：${x},${y} 走得到`);
          for (const b of L.buildings.filter((q) => q.mat === 'rust')) {
            for (let x = b.x0; x <= b.x1; x++) {
              for (const y of [b.y0, b.y1]) {
                if (w.map.getBlock(x, y) !== B.DOOR) continue;
                const oy = y === b.y0 ? y - 1 : y + 1;
                assert.ok(!w.map.isSolid(x, oy), `種子 ${seed}：車門外面空著`);
              }
            }
          }
        }
      }
    }
  }
  assert.ok(maps >= 40, `殘骸 ${maps} 張`);
});
