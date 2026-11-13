import { GameMap } from './map.js';
import { F, B } from './tiles.js';
import { Rng, hash2 } from './rng.js';
import { HEIST_LAYOUTS } from '../data/heist.js';

// 搶劫模式的地圖（0.64）：整張先是屋頂（擋住一切的城市街區），再挖出大街、後巷、小路，蓋上目標建築（data/heist.js 的 HEIST_LAYOUTS）。
// 每一局隨機（照種子）：逃亡車停哪裡、門禁卡在哪一間辦公室、金庫裡幾袋錢和金條（放在哪幾個位置）、保全站哪裡
// 回傳的 heist 是這一局的配置（src/sim/heist.js 照這個開局；加入的人用同一個種子算出一模一樣的）

const BLOCKS = {
  '#': B.WALL, W: B.WINDOW, D: B.DOOR, C: B.TELLER, o: B.PLANTER, k: B.CABINET, J: B.DISPLAY, V: B.VAULT, Z: B.HSAFE, K: B.CARDDOOR, Q: B.CONSOLE, S: B.SHELF,
  L: B.LOCKER, A: B.GUNRACK, R: B.RECORDS, // 0.68 警察局
  T: B.TREE, x: B.BARRIER, // 0.70 外面的擺設（shops、props）
  X: B.LOCKED, // 0.74 員工區的後門（鎖著，戴面具按住 E 撬開）
  U: B.DUMPSTER, // 0.75 垃圾子母車（屍袋丟進去藏起來）
};
export const VAN = { w: 3, h: 2 };
export const TRUCK = { w: 4, h: 2 }; // 0.68 運鈔車

export function generateHeist(id, seed) {
  const L = HEIST_LAYOUTS[id];
  const map = new GameMap(L.w, L.h);
  const rng = new Rng((seed + 6464) >>> 0);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    map.setFloor(x, y, F.CONCRETE);
    map.setBlock(x, y, B.ROOF);
  }
  for (const [x0, y0, w, h, floor] of L.open) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      if (!map.inBounds(x, y)) continue;
      map.setFloor(x, y, floor);
      map.setBlock(x, y, B.NONE);
    }
  }
  const b = L.building;
  const spots = { M: [], G: [], h: [], g: [], u: [], n: [], P: [] }; // u 平民、n 經理（0.66）、P 硬碟（0.67）
  let vault = null;
  let safe = null;
  const cases = [];
  const lockers = []; // 0.68 警察局的證物櫃
  b.rows.forEach((row, ly) => {
    for (let lx = 0; lx < row.length; lx++) {
      const ch = row[lx];
      const x = b.x + lx;
      const y = b.y + ly;
      map.setFloor(x, y, b.floor);
      map.setBlock(x, y, BLOCKS[ch] ?? B.NONE);
      if (spots[ch]) spots[ch].push({ x: x + 0.5, y: y + 0.5 });
      if (ch === 'V' && !vault) vault = { x, y, w: row[lx + 1] === 'V' ? 2 : 1 };
      if (ch === 'Z') safe = { x, y };
      if (ch === 'J') cases.push({ x, y });
      if (ch === 'L') lockers.push({ x, y, bag: null });
    }
  });
  // 0.70 對街的小店（可以穿過去：前門在大街、側門或後門通巷子）、外面的擺設（花台、樹、沙包；'.' 和空白不動）。不用亂數
  for (const s of L.shops ?? []) {
    s.rows.forEach((row, ly) => {
      for (let lx = 0; lx < row.length; lx++) {
        map.setFloor(s.x + lx, s.y + ly, s.floor);
        map.setBlock(s.x + lx, s.y + ly, BLOCKS[row[lx]] ?? B.NONE);
      }
    });
  }
  for (const [px, py, rows] of L.props ?? []) {
    (Array.isArray(rows) ? rows : [rows]).forEach((row, ly) => {
      for (let lx = 0; lx < row.length; lx++) if (BLOCKS[row[lx]]) map.setBlock(px + lx, py + ly, BLOCKS[row[lx]]);
    });
  }
  for (const [x, y, k] of L.covers) {
    if (k === 'v') for (let yy = y; yy < y + 2; yy++) for (let xx = x; xx < x + 3; xx++) map.setBlock(xx, yy, B.WRECK);
    else map.setBlock(x, y, k === 'T' ? B.TREE : B.BARRIER);
  }
  const vi = rng.int(0, L.vans.length - 1);
  const v = L.vans[vi];
  for (let y = v.y; y < v.y + VAN.h; y++) for (let x = v.x; x < v.x + VAN.w; x++) map.setBlock(x, y, B.VAN);
  const [zx0, zy0, zx1, zy1] = v.zone;
  const van = { i: vi, x: v.x, y: v.y, zone: { x0: zx0, y0: zy0, x1: zx1, y1: zy1 } };
  // 出生點：車旁邊（上車範圍裡空著的格子，離車最近的幾格）
  const free = [];
  for (let y = zy0; y < zy1; y++) for (let x = zx0; x < zx1; x++) if (!map.isSolid(x, y)) free.push({ x: x + 0.5, y: y + 0.5 });
  free.sort((p, q) => hash2(p.x * 2, p.y * 2, seed) - hash2(q.x * 2, q.y * 2, seed));
  // 鑽頭裝在哪裡：金庫門的外面（門禁門那一邊）、保險櫃前面（空著的那一邊）
  const drills = [];
  if (vault) drills.push({ kind: L.hack ? 'hack' : 'vault', tiles: Array.from({ length: vault.w }, (_, i) => ({ x: vault.x + i, y: vault.y })), ...front(map, vault.x + vault.w / 2, vault.y + 0.5, vault.w) });
  if (safe) drills.push({ kind: 'safe', tiles: [{ x: safe.x, y: safe.y }], ...front(map, safe.x + 0.5, safe.y + 0.5, 1) });
  const pickSome = (list, n) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, Math.max(0, Math.min(a.length, n)));
  };
  const loot = [];
  if (L.money) for (const s of pickSome(spots.M, rng.int(L.money[0], L.money[1]))) loot.push({ kind: 'money', ...s });
  if (L.gold) for (const s of pickSome(spots.G, rng.int(L.gold[0], L.gold[1]))) loot.push({ kind: 'gold', ...s });
  if (L.data) for (const s of pickSome(spots.P, rng.int(L.data[0], L.data[1]))) loot.push({ kind: 'data', ...s });
  const card = spots.h.length ? spots.h[rng.int(0, spots.h.length - 1)] : null;
  // 0.74：保全照路線巡邏（從 patrols 挑 guards 條，從路線上隨便一個點開始）；沒有 patrols 的照舊站在 g 的位置
  const guards = L.patrols
    ? pickSome(L.patrols, L.guards ?? L.patrols.length).map((r) => patrolGuard(r, rng.int(0, r.length - 1)))
    : pickSome(spots.g, L.guards ?? spots.g.length).map((s) => ({ ...s, type: 'guard', angle: rng.range(-Math.PI, Math.PI) }));
  // 看監視器的保全（0.74）：坐在保全室的電腦前面不動（倒了監視器就沒人看）
  if (L.operator) {
    const [lx, ly, deg] = L.operator;
    const a = (deg * Math.PI) / 180;
    guards.push({ x: b.x + lx + 0.5, y: b.y + ly + 0.5, type: 'guard', angle: a, guard: true, extra: { op: true, lookSpan: 0.3 } });
  }
  // 0.66 潛入：平民（經理身上有金庫密碼）、監視器（牆上那一格、面向）、員工區
  const civs = [...spots.u.map((s) => ({ ...s })), ...spots.n.map((s) => ({ ...s, manager: true }))];
  const cams = (L.cameras ?? []).map(([lx, ly, deg]) => {
    const a = (deg * Math.PI) / 180;
    return { tx: b.x + lx, ty: b.y + ly, x: b.x + lx + 0.5 + Math.cos(a) * 0.55, y: b.y + ly + 0.5 + Math.sin(a) * 0.55, base: a };
  });
  const restricted = (L.restricted ?? []).map(([lx, ly, w, h]) => ({ x0: b.x + lx, y0: b.y + ly, x1: b.x + lx + w, y1: b.y + ly + h }));
  // 0.68 運鈔車：挑幾台停在路上（每台裝什麼、保全站旁邊、四周是員工區）；警察局的證物櫃裝什麼。亂數放在最後（其他地圖原本的東西不會變）
  if (L.trucks) {
    for (const t of pickSome(L.trucks, rng.int(L.truckN[0], L.truckN[1]))) {
      const rx = t.rear < 0 ? t.x : t.x + TRUCK.w - 1; // 後門那一排
      for (let y = t.y; y < t.y + TRUCK.h; y++) for (let x = t.x; x < t.x + TRUCK.w; x++) map.setBlock(x, y, x === rx ? B.TRUCKDOOR : B.ARMORED);
      const bags = L.truckBags[rng.int(0, L.truckBags.length - 1)];
      drills.push({ kind: 'truck', tiles: Array.from({ length: TRUCK.h }, (_, i) => ({ x: rx, y: t.y + i })), x: rx + 0.5 + t.rear, y: t.y + TRUCK.h / 2, side: [t.rear, 0], bags: bags.slice(), truck: { x: t.x, y: t.y } });
      // 0.74：一個站在旁邊盯著外面，一個繞著車走
      const [[gx, gy], [hx, hy]] = t.guards;
      guards.push({ x: gx, y: gy, type: 'guard', angle: Math.atan2(gy - (t.y + TRUCK.h / 2), gx - (t.x + TRUCK.w / 2)), guard: true });
      const loop = [[t.x - 1, t.y - 1, 2], [t.x + TRUCK.w, t.y - 1, 2], [t.x + TRUCK.w, t.y + TRUCK.h, 2], [t.x - 1, t.y + TRUCK.h, 2]].filter(([x, y]) => x !== Math.floor(gx) || y !== Math.floor(gy)); // 站著的保全那一格不停
      const near = loop.reduce((bi, q, i) => (Math.hypot(q[0] + 0.5 - hx, q[1] + 0.5 - hy) < Math.hypot(loop[bi][0] + 0.5 - hx, loop[bi][1] + 0.5 - hy) ? i : bi), 0);
      guards.push(patrolGuard(loop, near));
      restricted.push({ x0: t.x - 1, y0: t.y - 1, x1: t.x + TRUCK.w + 1, y1: t.y + TRUCK.h + 1 });
    }
  }
  for (const [x, y] of L.walkers ?? []) civs.push({ x, y }); // 街上的路人
  if (L.lockers && lockers.length) {
    const order = pickSome(lockers.map((_, i) => i), lockers.length);
    order.forEach((i, k) => {
      lockers[i].bag = k < L.lockers.file ? 'file' : k < L.lockers.file + L.lockers.evidence ? 'evidence' : null;
    });
  }
  const spawn = free[0] ?? { x: zx0 + 0.5, y: zy0 + 0.5 };
  return {
    map,
    spawn,
    npcSpawns: guards,
    buildings: [{ x: b.x, y: b.y, w: b.rows[0].length, h: b.rows.length, name: L.name }, ...(L.shops ?? []).map((s) => ({ x: s.x, y: s.y, w: s.rows[0].length, h: s.rows.length, name: s.name }))],
    landmarks: [{ name: L.name, x: b.x + b.rows[0].length / 2, y: b.y - 1 }],
    heist: { van, spawns: free.slice(0, 8), drills, loot, card, cases, civs, cams, restricted, lockers, building: { x: b.x, y: b.y, w: b.rows[0].length, h: b.rows.length }, dark: (L.dark ?? []).map(([x, y, w, h]) => ({ x0: x, y0: y, x1: x + w, y1: y + h })) },
  };
}

// 巡邏的保全（0.74）：route 是路線上的點（格子的中間、停幾秒），從第 i 個點開始
function patrolGuard(r, i) {
  const route = r.map(([x, y, wait]) => ({ x: x + 0.5, y: y + 0.5, wait: wait ?? 3 }));
  const at = route[i];
  const next = route[(i + 1) % route.length];
  return { x: at.x, y: at.y, type: 'guard', angle: Math.atan2(next.y - at.y, next.x - at.x), extra: { route, routeI: i } };
}

// 金庫門、保險櫃前面站人（裝鑽頭）的地方：上下左右空著的那一邊（金庫門兩格寬：照門的中間算）
function front(map, cx, cy, w) {
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const x = cx + dx * (dy ? 0 : (w + 1) / 2);
    const y = cy + dy;
    if (!map.isSolid(Math.floor(x), Math.floor(y))) return { x, y, side: [dx, dy] };
  }
  return { x: cx, y: cy + 1, side: [0, 1] };
}
