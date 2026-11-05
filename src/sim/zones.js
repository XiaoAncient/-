// 大樓的室內（市區）：每一層是地圖旁邊另外畫的一塊（zone），從大門、樓梯按 E 傳送過去（portals.js）。
// zone 0 是外面（主地圖）；1 以後是 world.zones[i - 1]。world.zoneGrid：每一格屬於哪一個 zone（沒有室內的地圖是 null）

export function zoneOf(world, x, y) {
  const g = world.zoneGrid;
  if (!g) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.map.w || ty >= world.map.h) return 0;
  return g[ty * world.map.w + tx];
}

// 在外面的哪裡（室內的點換成這棟大樓的大門外面）：小地圖、撤離點的距離、大地圖用
export function outsidePos(world, x, y) {
  const z = zoneOf(world, x, y);
  if (!z) return { x, y };
  const a = world.zones[z - 1].anchor;
  return { x: a.x, y: a.y };
}

// 建立每一格的 zone（產生地圖之後呼叫一次）
export function buildZoneGrid(map, zones) {
  if (!zones || !zones.length) return null;
  const g = new Uint8Array(map.w * map.h);
  zones.forEach((z, i) => {
    for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) g[y * map.w + x] = i + 1;
  });
  return g;
}

// 在不在城市下水道裡（0.57，市區的地下：很暗、看得比較近）
export function inSewer(world, x, y) {
  const z = zoneOf(world, x, y);
  return z > 0 && world.zones[z - 1]?.building === 'sewer';
}
