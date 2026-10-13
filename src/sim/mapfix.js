import { B, SOLID } from './tiles.js';

// 地圖產生的收尾：從 (fx, fy)（地圖中間的主路）走不到的出生點，砍出一條路。
// 找要砍的樹、岩石最少的那條（0-1 廣度優先：空地 0、樹／岩石／灌木 1），把路上的樹、岩石清掉。
// 牆、岩壁、深水、圍籬、廢車這些故意擋路的不會動（照原本的設計，從缺口走）
const CUTTABLE = new Set([B.TREE, B.ROCK, B.BUSH]);

export function connectSpawns(map, fx, fy, spawns) {
  const W = map.w;
  const H = map.h;
  const cost = (x, y) => {
    if (!map.inBounds(x, y)) return -1;
    const b = map.getBlock(x, y);
    if (!SOLID[b] || b === B.DOOR) return b === B.BUSH ? 1 : 0;
    return CUTTABLE.has(b) ? 1 : -1;
  };
  const dist = new Int32Array(W * H).fill(-1);
  const parent = new Int32Array(W * H).fill(-1);
  const start = Math.floor(fy) * W + Math.floor(fx);
  dist[start] = 0;
  const deque = [start];
  let head = 0;
  // 0-1 BFS：花費 0 的放前面、1 的放後面（用陣列模擬：0 的插到 head 前面）
  const front = [];
  while (front.length || head < deque.length) {
    const i = front.length ? front.pop() : deque[head++];
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const c = cost(nx, ny);
      if (c < 0) continue;
      const j = ny * W + nx;
      const d = dist[i] + c;
      if (dist[j] >= 0 && dist[j] <= d) continue;
      dist[j] = d;
      parent[j] = i;
      if (c === 0) front.push(j);
      else deque.push(j);
    }
  }
  let cut = 0;
  for (const s of spawns) {
    let i = Math.floor(s.y) * W + Math.floor(s.x);
    if (dist[i] <= 0) continue; // 走得到（或根本到不了，不處理）
    while (i >= 0 && i !== start) {
      const x = i % W;
      const y = Math.floor(i / W);
      const b = map.getBlock(x, y);
      if (b === B.TREE || b === B.ROCK) {
        map.setBlock(x, y, B.NONE);
        cut++;
      }
      i = parent[i];
    }
  }
  return cut;
}
