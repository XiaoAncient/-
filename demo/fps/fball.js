// 投擲物怎麼飛、怎麼彈（只有玩家丟的；敵人照原版）：每次用一樣的力氣往看的方向丟，有重力，碰到牆、地上、箱子會彈開，最後滾一下停住。
// 沒有「準星指哪裡就落在哪裡」，落點要自己抓。房主和自己先算的畫面（fmirror.js）都跑這一套，同樣的丟法結果一樣。
// 停下來、引信到了、汽油彈碰到東西之後，交給原版的 src/sim/throwables.js 去爆、冒煙、燒起來。
import { THROWABLES } from '../../src/data/items.js';
import { emitNoise } from '../../src/sim/noise.js';
import { updateThrowables } from '../../src/sim/throwables.js';
import { B, F } from '../../src/sim/tiles.js';
import { ceilAt } from './fcity.js';
import { BALL, DT } from './fdata.js';
import { rayWorld, roofThick } from './fray.js';
import { partsAt } from './fsolid.js';
import { wellAt } from './fstack.js';

// 從眼睛的位置 eye 往 (yaw, pitch) 丟：平視的時候手會自然往上帶一點，越往上、往下看帶得越少
export function toss(w, g, eye, yaw, pitch) {
  const a = pitch + BALL.up * (1 - Math.abs(pitch) / (Math.PI / 2));
  const d = { x: Math.cos(a) * Math.cos(yaw), y: Math.cos(a) * Math.sin(yaw), z: Math.sin(a) };
  const from = { x: eye.x, y: eye.y, z: eye.z - BALL.low };
  const out = rayWorld(w, from, d, BALL.out + 0.1, 'throw') ? 0 : BALL.out; // 貼著牆丟：從眼前出去，不會穿過去
  const [x, y, z] = [from.x + d.x * out, from.y + d.y * out, from.z + d.z * out];
  return Object.assign(g, { ball: true, x, y, z, px: x, py: y, pz: z, v: { x: d.x * BALL.speed, y: d.y * BALL.speed, z: d.z * BALL.speed }, dx: Math.cos(yaw), dy: Math.sin(yaw), rolling: false });
}

// 這一點是不是在東西裡面（牆、地、屋頂、箱子…；樓梯井的斜面不算）
function solid(w, x, y, z) {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!w.map.inBounds(tx, ty)) return true;
  const well = wellAt(w, x, y);
  if (z < 0 && !well) return true;
  const id = w.map.getBlock(tx, ty);
  const top = ceilAt(w.map, tx, ty);
  if (id === B.WINDOW && z < top) return true; // 照原版：玻璃丟不過去
  if (id !== B.NONE && id !== B.BUSH) {
    for (const p of partsAt(w, tx, ty, id) ?? []) {
      if (z < p.z0 || z >= p.z1) continue;
      if (p.r ? Math.hypot(x - p.cx, y - p.cy) < p.r : p.x0 === undefined || (x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1)) return true;
    }
  }
  return Boolean(w.roof?.[ty * w.map.w + tx]) && !well && z >= top && z < top + roofThick(w, tx, ty);
}

// 26 個方向
const AROUND = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) AROUND.push([x, y, z].map((q) => q / Math.hypot(x, y, z)));
// 碰到的那一面朝哪裡：看旁邊一圈哪些方向是實心的。圓的樹、斜的石頭、箱子的角都算得出來
function facing(w, at, d, hit) {
  if (hit.b === -1) return { x: 0, y: 0, z: 1 };
  for (const s of [0.05, 0.12]) {
    const n = [0, 0, 0];
    for (const a of AROUND) if (solid(w, at.x + a[0] * s, at.y + a[1] * s, at.z + a[2] * s)) a.forEach((q, i) => (n[i] -= q));
    const l = Math.hypot(...n);
    if (l > 0.5 && n[0] * d.x + n[1] * d.y + n[2] * d.z < 0) return { x: n[0] / l, y: n[1] / l, z: n[2] / l };
  }
  // 樓梯井的牆、天花板
  if (d.z > 0.6) return { x: 0, y: 0, z: -1 };
  const l = Math.hypot(d.x, d.y) || 1;
  return { x: -d.x / l, y: -d.y / l, z: 0 };
}

const onRoof = (w, g) => Boolean(w.roof?.[Math.floor(g.y) * w.map.w + Math.floor(g.x)]) && g.z > ceilAt(w.map, Math.floor(g.x), Math.floor(g.y));
const wet = (w, g) => w.map.getFloor(Math.floor(g.x), Math.floor(g.y)) === F.WATER;

// 飛一步。hear(多大力)：彈了一下。停下來、汽油彈破了的時候 g.landed 變成 true
export function flyBall(w, g, hear) {
  const { v } = g;
  g.t += DT;
  Object.assign(g, { px: g.x, py: g.y, pz: g.z });
  if (g.rolling) {
    // 下面空了（滾出箱子、屋頂）：掉下去
    if (!solid(w, g.x, g.y, g.z - BALL.r - 0.04)) g.rolling = false;
    else {
      const s = Math.hypot(v.x, v.y);
      // 屋頂是斜的：不會停在上面，一路滾到掉下去
      const to = onRoof(w, g) ? Math.max(s, BALL.slide) : s - BALL.drag * DT;
      if (to < BALL.stop) return void Object.assign(g, { landed: true, v: { x: 0, y: 0, z: 0 } });
      if (s > 1e-6) Object.assign(v, { x: (v.x / s) * to, y: (v.y / s) * to });
      else Object.assign(v, { x: g.dx * to, y: g.dy * to });
    }
  }
  if (!g.rolling) v.z -= BALL.g * DT;
  let left = DT;
  for (let i = 0; i < 5 && left > 1e-6; i++) {
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < 1e-6) break;
    const d = { x: v.x / speed, y: v.y / speed, z: v.z / speed };
    const hit = rayWorld(w, g, d, speed * left, 'throw');
    const go = hit ? hit.t : speed * left;
    if (hit?.gate) { // 樓梯井：換到另一層的座標
      const a = hit.gate;
      for (const [x, y, z] of [['x', 'y', 'z'], ['px', 'py', 'pz'], ['ox', 'oy', null]]) {
        g[x] += a.x;
        g[y] += a.y;
        if (z) g[z] -= a.z;
      }
      for (const k of ['x', 'y', 'z']) g[k] += d[k] * (go + 1e-3);
      left -= go / speed;
      continue;
    }
    const back = hit ? Math.max(0, go - 0.01) : go;
    for (const k of ['x', 'y', 'z']) g[k] += d[k] * back;
    left -= go / speed;
    if (!hit) break;
    const n = facing(w, g, d, hit);
    const ground = n.z > 0.7;
    const into = -(v.x * n.x + v.y * n.y + v.z * n.z); // 撞進去多快
    const roof = ground && onRoof(w, g);
    if (g.kind === 'molotov' && !roof) return void Object.assign(g, { landed: true, v: { x: 0, y: 0, z: 0 } }); // 玻璃瓶：碰到就破
    if (ground && wet(w, g)) { // 掉進水裡：沉下去
      hear?.(into);
      return void Object.assign(g, { landed: true, v: { x: 0, y: 0, z: 0 } });
    }
    const [e, keep] = ground ? BALL.floor : BALL.wall;
    for (const k of ['x', 'y', 'z']) v[k] = (v[k] + n[k] * into) * keep + n[k] * into * e;
    if (into > BALL.soft) hear?.(into);
    // 推出來一點，不會卡在裡面
    const r = solid(w, g.x + n.x * BALL.r, g.y + n.y * BALL.r, g.z + n.z * BALL.r) ? 0.005 : BALL.r;
    for (const k of ['x', 'y', 'z']) g[k] += n[k] * r;
    if (ground && into * e < BALL.settle) {
      v.z = 0;
      if (wellAt(w, g.x, g.y)) return void Object.assign(g, { landed: true, v: { x: 0, y: 0, z: 0 } }); // 樓梯上：卡在那一階
      g.rolling = true;
    }
  }
  if (g.t > BALL.most) g.landed = true; // 怎麼樣都停不下來的保險
}

// 房主每一步：玩家丟的先照上面飛，停下來、時間到了才交給原版
export function updateBalls(w) {
  const flying = [];
  w.throwables = w.throwables.filter((g) => {
    if (!g.ball || g.landed) return true;
    flyBall(w, g, (v) => w.out.push({ type: 'bonk', by: g.owner, kind: g.kind, x: g.x, y: g.y, z: g.z, v }));
    const def = THROWABLES[g.item];
    if (g.landed && onRoof(w, g)) return false; // 很大的屋頂、山上，滾太久還沒下來：不見了，不會燒到下面的人
    const due = g.t >= g.fuse;
    if (g.landed) {
      if (g.kind === 'molotov' || g.kind === 'decoy') w.events.push({ type: 'land', x: g.x, y: g.y, kind: g.kind });
      return true;
    }
    if (due && onRoof(w, g)) {
      if (g.kind === 'frag' || g.kind === 'flash') { // 在屋頂上爆：聽得到、看得到，屋子裡的人沒事
        emitNoise(w, g.x, g.y, def.noise, 'explosion', g.owner);
        w.events.push({ type: g.kind === 'frag' ? 'explode' : 'flash', x: g.x, y: g.y, radius: def.radius });
        return false;
      }
    } else if (due && (g.kind !== 'smoke' || g.rolling)) return (g.landed = true); // 煙霧彈：到地上才冒煙
    flying.push(g);
    return false;
  });
  updateThrowables(w, DT);
  w.throwables.push(...flying);
}
