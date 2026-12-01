// 火車模式（1.42.0，第 12 批的第三步）：後兩段的地圖機制（2026-11-26 使用者：汽車警報、爬得上去的牆；貨櫃迷宮、吊車、漲潮）
//   汽車警報（市區）：路邊停的車有 alarm.armed 的機會裝了警報；被子彈打到、被炸到就響 dur 秒（每 every 秒一聲，殭屍 noise 格內聽得到），一台響一次
//   爬得上去的牆（市區，mapgen_loot.js 的 L.climb）：矮牆，玩家對著按 E 翻過去（climb.t 秒）；殭屍翻不過去（要繞路）
//   貨櫃迷宮（貨櫃碼頭，mapgen_loot.js 的 containerMaze）：只是地圖
//   吊車（貨櫃碼頭，L.crane）：操作亭按 E，吊車把吊著的貨櫃砸在吊臂下面殭屍最多的地方（warn 秒前地上看得到影子）；一站一次
//   漲潮（海港：有海的站）：tide 秒一輪，退潮 → 漲潮（岸邊 rows 排一排一排變成淺水：人、殭屍走得慢）→ 滿潮 → 退潮
//   只在房主那邊算（漲潮的格子加入的人照 tn[33] 的水位自己算）
import { TOP, TM } from '../data/train.js';
import { B, F } from './tiles.js';
import { Rng } from './rng.js';
import { emitNoise } from './noise.js';
import { dealDamage } from './combat.js';

export const MAPFX = {
  alarm: { armed: 0.4, dur: 8, every: 0.8, noise: 40 },
  climb: { t: 0.7 },
  crane: { warn: 2, dmg: 500, hurt: 60, w: 3, h: 2 },
  tide: { low: 60, rise: 9, high: 40, fall: 9, rows: 3 },
};
const CRANE_DEF = { name: '吊車的貨櫃', rarity: 'common' };
const CRANE_SRC = { id: -1, kind: 'trap', name: '吊車的貨櫃', turret: true }; // 跟尖刺護欄一樣：算砲塔打死的（掉東西、不算誰的擊殺）

// ---------- 開局（world.js：房主、加入的人都跑） ----------
export function setupMapFx(world, seed) {
  const T = world.zm?.train;
  const L = T?.lootMap;
  if (!T || !L || T.phase === 'drive') return;
  const rng = new Rng((seed + 9401) >>> 0);
  // 汽車警報：路邊停的車
  T.cars = (L.props ?? []).filter((p) => p[0] === 'car').map(([, x, y, w, h]) => ({ x0: x, y0: y, w, h, armed: rng.float() < MAPFX.alarm.armed, on: 0, done: false, noiseT: 0 }));
  // 吊車：操作亭在下面那隻腳旁邊（找空地）；1.42.1 審查：只有海港線（第一段的倉庫區也有吊車，只是擺設）
  if (L.crane && (T.run?.seg ?? 1) >= 3) {
    const C = L.crane;
    let booth = null;
    for (let r = 1; r < 6 && !booth; r++) {
      for (const [dx, dy] of [[0, r], [r, r], [-r, r], [r, 0], [-r, 0]]) {
        const x = C.x + dx;
        const y = C.y1 + 1 + dy - 1;
        if (world.map.inBounds(x, y) && world.map.getBlock(x, y) === B.NONE) {
          booth = { x, y };
          break;
        }
      }
    }
    T.crane = booth ? { ...C, booth, used: false, drop: null } : null;
  }
  // 漲潮：岸邊（海的上面那幾排、空地）
  if ((L.sea ?? []).length) {
    const rows = [];
    for (let k = 1; k <= MAPFX.tide.rows; k++) {
      const row = [];
      for (const S of L.sea) {
        const y = S.y0 - k;
        if (y <= TOP + 7) continue;
        for (let x = S.x0; x <= S.x1; x++) if (world.map.getBlock(x, y) === B.NONE && world.map.getFloor(x, y) !== F.WATER) row.push([x, y, world.map.getFloor(x, y)]);
      }
      rows.push(row);
    }
    T.tide = { rows, level: 0, t: rng.range(0, MAPFX.tide.low * 0.6) };
  }
}

// ---------- 每一步（zombies.js；只有房主） ----------
export function mapFxTick(world, dt) {
  const T = world.zm.train;
  for (const c of T.cars ?? []) {
    if (c.on <= 0) continue;
    c.on -= dt;
    c.noiseT -= dt;
    if (c.noiseT <= 0) {
      c.noiseT = MAPFX.alarm.every;
      emitNoise(world, c.x0 + c.w / 2, c.y0 + c.h / 2, MAPFX.alarm.noise, 'alarm', -1); // 1.42.1 審查：自己一種聲音（看不到的殭屍不管是誰發的都會過去；不是人喊的聲音）
    }
  }
  if (T.tide) tideTick(world, T.tide, dt);
  const K = T.crane;
  if (K?.drop) {
    K.drop.t -= dt;
    if (K.drop.t <= 0) craneHit(world, K);
  }
}

// ---------- 汽車警報 ----------
const carAt = (T, x, y) => (T?.cars ?? []).find((c) => x >= c.x0 && x < c.x0 + c.w && y >= c.y0 && y < c.y0 + c.h);
function alarm(world, c) {
  if (!c.armed || c.done) return;
  c.done = true;
  c.on = MAPFX.alarm.dur;
  c.noiseT = 0;
  world.events.push({ type: 'tcaralarm', x: c.x0 + c.w / 2, y: c.y0 + c.h / 2, w: c.w, h: c.h });
}
// 子彈打到牆（combat.js）：那一格是車
export function carAlarmHit(world, tx, ty) {
  const c = carAt(world.zm?.train, tx, ty);
  if (c) alarm(world, c);
}
// 爆炸（throwables.js）：r 格內的車
export function carAlarmBlast(world, x, y, r) {
  for (const c of world.zm?.train?.cars ?? []) if (Math.hypot(c.x0 + c.w / 2 - x, c.y0 + c.h / 2 - y) < r + 1.5) alarm(world, c);
}

// ---------- 爬得上去的牆 ----------
// 這一格是不是爬得上去的矮牆
export function isClimb(world, x, y) {
  return (world.zm?.train?.lootMap?.climb ?? []).some((q) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1) && world.map.getBlock(x, y) === B.FENCE;
}
// 面前的矮牆：翻過去落在哪一格（翻不過去：null）
export function climbTarget(world, p) {
  const px = Math.floor(p.x);
  const py = Math.floor(p.y);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = px + dx;
    const y = py + dy;
    if (!isClimb(world, x, y)) continue;
    if (Math.cos(Math.atan2(dy, dx) - p.angle) < 0.3) continue; // 要面對著牆
    const lx = x + dx;
    const ly = y + dy;
    if (world.map.getBlock(lx, ly) !== B.NONE) continue;
    return { x, y, lx, ly };
  }
  return null;
}
export function startClimb(world, p, t) {
  if (p.climb || !isClimb(world, t.x, t.y) || world.map.getBlock(t.lx, t.ly) !== B.NONE) return false;
  p.climb = { t: MAPFX.climb.t, from: { x: p.x, y: p.y }, to: { x: t.lx + 0.5, y: t.ly + 0.5 } };
  world.events.push({ type: 'tclimb', id: p.id, x: t.x + 0.5, y: t.y + 0.5 });
  return true;
}
// 1.42.1 審查：翻到一半倒地、被抓住：回到原本那一邊（不然倒在牆裡、扶起來又被拉回去）
export function cancelClimb(p) {
  if (!p.climb) return;
  p.x = p.climb.from.x;
  p.y = p.climb.from.y;
  p.climb = null;
}
// 翻牆中（player.js 的 updatePlayer）：站著不動（慢慢移過去），時間到了落地
export function climbTick(world, p, dt) {
  const C = p.climb;
  C.t -= dt;
  const k = Math.min(1, 1 - C.t / MAPFX.climb.t);
  p.x = C.from.x + (C.to.x - C.from.x) * k;
  p.y = C.from.y + (C.to.y - C.from.y) * k;
  p.vx = 0;
  p.vy = 0;
  if (C.t <= 0) {
    p.x = C.to.x;
    p.y = C.to.y;
    p.climb = null;
  }
}

// ---------- 吊車 ----------
// 操作亭（按 E）
export function craneTarget(world, p) {
  const K = world.zm?.train?.crane;
  if (!K || K.used) return null;
  return Math.hypot(p.x - K.booth.x - 0.5, p.y - K.booth.y - 0.5) < 1.6 ? K : null;
}
// 開始：吊臂下面（x ± 1，y0～y1）挑殭屍最多的地方（沒有殭屍：中間）
export function craneStart(world, p) {
  const K = world.zm?.train?.crane;
  if (!K || K.used) return false;
  K.used = true;
  let best = { x: K.x - 1, y: Math.floor((K.y0 + K.y1) / 2) - 1, n: 0 }; // 1.42.1 審查：沒有殭屍：砸在中間（之前是最上面那一排）
  for (let y = K.y0; y <= K.y1 - 1; y++) {
    let n = 0;
    for (const z of world.entities) if (z.horde && !z.dead && !z.despawn && z.x >= K.x - 1.5 && z.x <= K.x + 2.5 && z.y >= y - 0.5 && z.y <= y + 2.5) n++;
    if (n > best.n) best = { x: K.x - 1, y, n };
  }
  K.drop = { t: MAPFX.crane.warn, x: best.x, y: best.y };
  world.events.push({ type: 'tcrane', x: best.x + MAPFX.crane.w / 2, y: best.y + MAPFX.crane.h / 2, t: MAPFX.crane.warn, by: p.id });
  return true;
}
function craneHit(world, K) {
  const { x, y } = K.drop;
  const C = MAPFX.crane;
  for (const e of world.entities) {
    if (e.dead || e.tpass || e.tally) continue;
    if (e.x < x - 0.3 || e.x > x + C.w + 0.3 || e.y < y - 0.3 || e.y > y + C.h + 0.3) continue;
    if (e.horde) dealDamage(world, e, C.dmg, { ...CRANE_SRC, x: x + C.w / 2, y: y + C.h / 2 }, CRANE_DEF, { bleed: 0 });
  }
  for (const p of world.players) {
    if (p.dead || p.result || p.x < x - 0.3 || p.x > x + C.w + 0.3 || p.y < y - 0.3 || p.y > y + C.h + 0.3) continue;
    dealDamage(world, p, C.hurt / TM.zombieDmg, { ...CRANE_SRC, x: x + C.w / 2, y: y - 1 }, CRANE_DEF, { bleed: 0 }); // 1.42.1 審查：陷阱一類的打玩家只有兩成（combat.js）：除回去，真的扣 hurt
  }
  K.dropped = { x, y };
  K.drop = null;
  world.events.push({ type: 'tcranedrop', x: x + C.w / 2, y: y + C.h / 2 });
}

// ---------- 漲潮 ----------
const period = () => MAPFX.tide.low + MAPFX.tide.rise + MAPFX.tide.high + MAPFX.tide.fall;
// 這一輪的第幾秒 → 幾排是淺水
export function tideLevel(t) {
  const D = MAPFX.tide;
  const s = ((t % period()) + period()) % period();
  if (s < D.low) return 0;
  if (s < D.low + D.rise) return Math.min(D.rows, 1 + Math.floor(((s - D.low) / D.rise) * D.rows));
  if (s < D.low + D.rise + D.high) return D.rows;
  return Math.max(0, D.rows - 1 - Math.floor(((s - D.low - D.rise - D.high) / D.fall) * D.rows));
}
function tideTick(world, tide, dt) {
  tide.t += dt;
  setTide(world, tideLevel(tide.t));
}
// 水位：最靠海的 level 排是淺水（加入的人照房主送來的水位叫這裡）
export function setTide(world, level) {
  const tide = world.zm?.train?.tide;
  if (!tide || tide.level === level) return;
  const up = level > tide.level;
  tide.level = level;
  tide.rows.forEach((row, i) => {
    for (const [x, y, f] of row) world.map.setFloor(x, y, i < level ? F.WATER : f);
  });
  if (!world.mirror && (level === 1 && up)) world.events.push({ type: 'ttide', up: true });
  if (!world.mirror && level === 0 && !up) world.events.push({ type: 'ttide', up: false });
}
// 畫面用：現在淹水的格子
export function tideTiles(world) {
  const tide = world.zm?.train?.tide;
  if (!tide?.level) return [];
  return tide.rows.slice(0, tide.level).flat();
}
