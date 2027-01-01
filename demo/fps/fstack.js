// 市區的六棟大樓：1 樓直接在街上（大門是真的門、窗戶看得穿），樓梯用走的上去。只有第一人稱這樣，原版的市區不變
// 原版的世界先照原樣產生（箱子裡的東西、敵人都一樣），這裡再把 1 樓搬到街上的外殼裡。連線的另一邊也叫同一支，兩邊的地圖才對得上
// 規則還是平面的：2 樓以上的格子留在地圖右邊那一塊（src/sim/mapgen_city.js），只有畫面疊在 1 樓正上方
//
// 樓梯井：三格寬，每一層都在同一個位置。中間是牆，A 道往上、B 道往下，盡頭是平台：
//   從 A 道走上去（升半層）→ 平台走到中間 → 換成上一層的 B 道（再升半層）→ 走出去就是樓上
// 中間那道牆讓上下兩層的人看不到彼此，不會看得到卻打不到
import { B, F } from '../../src/sim/tiles.js';
import { ECHO, echoNoise, emitNoise } from '../../src/sim/noise.js';
import { zoneOf } from '../../src/sim/zones.js';
import { CLIMB, STACKS, WALL_H } from './fdata.js';

export const HALF = 1.5; // 平台的中線：過了就換一層
export const STEP_T = 0.24; // 樓梯板多厚
export const wellTop = () => WALL_H; // 樓梯口上面從多高開始是牆
const GLYPH = { '#': B.WALL, D: B.DOOR, '.': B.NONE, C: B.COUNTER };

// ---------- 改地圖 ----------

export function stackCity(w) {
  if (w.stacks || !w.zones?.some((z) => STACKS[z.building])) return w;
  const { map } = w;
  const at = (x, y) => y * map.w + x;
  w.stacks = [];
  w.wells = [];
  w.wellGrid = new Uint8Array(map.w * map.h);
  for (const [name, S] of Object.entries(STACKS)) {
    const shell = w.buildings.find((b) => b.name === name && !b.inside);
    const zones = w.zones.filter((z) => z.building === name);
    const [ground] = zones;
    const { w: W, h: H } = ground;
    const old = { x: ground.x, y: ground.y };
    // 每一層要改的格子、搬走的箱子
    zones.forEach((z, f) => {
      const fix = S.fix[f] ?? {};
      const put = (x, y, b) => (map.block[at(z.x + x, z.y + y)] = b);
      for (const [x, y, X, Y] of fix.move ?? []) {
        const [i, j] = [at(z.x + x, z.y + y), at(z.x + X, z.y + Y)];
        map.block[j] = map.block[i];
        map.block[i] = B.NONE;
        const c = w.containerAt.get(i);
        if (!c) continue;
        w.containerAt.delete(i);
        w.containerAt.set(j, Object.assign(c, { x: z.x + X + 0.5, y: z.y + Y + 0.5, tile: j }));
      }
      for (const [x0, y0, x1, y1, k] of fix.fill ?? []) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, GLYPH[k]);
      // 樓梯井：走得到的那一道是空地，另一道、中間是牆，平台中間是樓梯（敵人從這裡換層，人直接走過去）
      const [up, down] = [f < zones.length - 1, f > 0];
      for (let a = 0; a < 3; a++) for (let s = 0; s <= S.run; s++) {
        const [x, y] = [S.x + a, S.dir < 0 ? S.edge - 1 - s : S.edge + s];
        put(x, y, a === 1 ? (s === S.run ? B.STAIRS : B.WALL) : (a ? down : up) ? B.NONE : B.WALL);
        map.floor[at(z.x + x, z.y + y)] = F.CONCRETE;
      }
    });
    // 1 樓搬到街上，原本那一塊填黑
    const moved = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [i, j] = [at(old.x + x, old.y + y), at(shell.x + x, shell.y + y)];
      map.block[j] = map.block[i];
      map.floor[j] = map.floor[i];
      map.block[i] = B.VOID;
      map.floor[i] = F.CONCRETE;
      if (w.zoneGrid) w.zoneGrid[i] = 0;
      if (w.locks.has(i)) {
        w.locks.set(j, w.locks.get(i));
        w.locks.delete(i);
      }
      const c = w.containerAt.get(i);
      if (!c) continue;
      w.containerAt.delete(i);
      moved.push([j, Object.assign(c, { x: c.x + shell.x - old.x, y: c.y + shell.y - old.y, tile: j })]);
    }
    for (const [j, c] of moved) w.containerAt.set(j, c);
    const [dx, dy] = [shell.x - old.x, shell.y - old.y];
    const within = (o) => o && o.x >= old.x && o.y >= old.y && o.x < old.x + W && o.y < old.y + H;
    for (const e of w.entities) if (within(e)) {
      for (const [x, y] of [['x', 'y'], ['px', 'py']]) Object.assign(e, { [x]: e[x] + dx, [y]: e[y] + dy });
      for (const k of ['home', 'goal', 'post']) if (within(e[k])) e[k] = { ...e[k], x: e[k].x + dx, y: e[k].y + dy };
    }
    const room = w.buildings.find((b) => b.inside && b.x === old.x && b.y === old.y);
    if (room) Object.assign(room, { x: shell.x, y: shell.y });
    Object.assign(ground, { x: shell.x, y: shell.y, street: true });
    // 大門：兩扇，直接通街上
    for (const [x, y] of S.door) map.block[at(shell.x + x, shell.y + y)] = B.DOOR;
    windows(map, shell, S);
    const stack = { name, x: shell.x, y: shell.y, w: W, h: H, floor: S.floor, at: zones.map((z) => ({ x: z.x, y: z.y, zone: z.street ? 0 : w.zones.indexOf(z) + 1, label: z.label })) };
    w.stacks.push(stack);
    wells(w, stack, S);
    portals(w, stack, S);
  }
  // 原版的回音（人孔、捷運）用：大樓的樓梯不算
  w.stillPortals = w.portals.map((p) => (p.stack ? { zone: -1 } : p));
  w.portalRoutes = null;
  w.echo = echo;
  w.linked = (v, x, y, r) => linked(w, v, x, y, r);
  return w;
}

// 外牆的窗：兩格一組、隔兩格。裡面那一格要是空地；上鎖的房間、樓梯井沒有窗戶
export const paneAt = (along) => along % 4 === 1 || along % 4 === 2;
function windows(map, b, S) {
  const get = (x, y) => map.block[(b.y + y) * map.w + b.x + x];
  const shut = [...(S.shut ?? []), S.dir < 0 ? [S.x - 1, 0, S.x + 3, S.edge] : [S.x - 1, S.edge, S.x + 3, b.h - 1]];
  const hidden = (x, y) => shut.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  for (const [dx, dy, len] of [[0, -1, b.w], [0, 1, b.w], [-1, 0, b.h], [1, 0, b.h]]) for (let i = 1; i < len - 1; i++) {
    const [x, y] = dx ? [dx < 0 ? 0 : b.w - 1, i] : [i, dy < 0 ? 0 : b.h - 1];
    if (!paneAt(i) || hidden(x, y) || get(x, y) !== B.WALL || get(x - dx, y - dy) !== B.NONE) continue;
    if (S.door.some(([X, Y]) => Math.abs(X - x) + Math.abs(Y - y) < 2)) continue;
    map.block[(b.y + y) * map.w + b.x + x] = B.WINDOW;
  }
}

function wells(w, stack, S) {
  stack.wells = stack.at.map((q, f) => {
    const well = {
      stack, f, zone: q.zone, x: q.x + S.x, y: q.y + (S.dir < 0 ? S.edge - 1 - S.run : S.edge), edge: q.y + S.edge, dir: S.dir, run: S.run, floor: S.floor,
      up: f < stack.at.length - 1, down: f > 0,
    };
    w.wells.push(well);
    for (let y = 0; y <= S.run; y++) for (let x = 0; x < 3; x++) w.wellGrid[(well.y + y) * w.map.w + well.x + x] = w.wells.length;
    return well;
  });
}

// 大門不用傳送了；樓梯留著給敵人找路用（他們照原版走到平台，換到另一層）
function portals(w, stack, S) {
  const mine = (p) => stack.at.some((q) => q.x <= p.x && q.y <= p.y && p.x < q.x + stack.w && p.y < q.y + stack.h) || w.zones[p.zone - 1]?.building === stack.name;
  for (const p of w.portals) {
    if (p.stack || !mine(p)) continue;
    w.portalAt.delete(p.y * w.map.w + p.x);
    p.stack = stack.name;
    if (p.kind === 'door') {
      Object.assign(p, { zone: -1, gone: true, link: p.id });
      continue;
    }
    const f = w.zones[p.zone - 1].floor;
    const W = stack.wells[f];
    const y = W.edge + W.dir * (W.run + 0.5);
    Object.assign(p, { zone: W.zone, x: W.x + 1, y: Math.floor(y), ax: W.x + (p.dir === 'up' ? 0.5 : 2.5), ay: y });
  }
}

// ---------- 高度、換層 ----------

export const wellAt = (w, x, y) => (w.wells ? w.wells[w.wellGrid[Math.floor(y) * w.map.w + Math.floor(x)] - 1] ?? null : null);
// 往平台走了幾公尺（0 是樓梯口）
export const climbed = (W, y) => (y - W.edge) * W.dir;
// 這裡比這一層的地板高多少。prev：剛剛多高（平台上兩邊都通的時候，照剛剛是在上面還是下面）
export function liftAt(w, x, y, prev = 0) {
  const W = wellAt(w, x, y);
  if (!W) return 0;
  const s = climbed(W, y);
  const a = x - W.x;
  const h = (W.floor / 2) * Math.max(0, Math.min(1, s / W.run));
  if (!W.up) return -h;
  if (!W.down) return h;
  if (s > W.run - 1 && Math.abs(prev) > 0.3) return Math.sign(prev) * h;
  return a < HALF ? h : -h;
}

// 從這一層換到同一棟的另一層：座標要加多少、地板高多少
export function hop(W, T) {
  return { x: T.x - W.x, y: T.y - W.y, z: (T.f - W.f) * W.floor };
}
export function shiftTo(e, d) {
  e.x += d.x;
  e.y += d.y;
  e.px += d.x;
  e.py += d.y;
  e.lift = (e.lift ?? 0) - d.z;
  e.plift = (e.plift ?? 0) - d.z;
}
// 兩個位置是同一棟的不同層：從 a 那一層換到 b 那一層要加多少；不是就回傳 null（畫面內插、連線修正用）
export function between(w, a, b) {
  if (!w.stacks) return null;
  const [p, q] = [floorOf(w, a.x, a.y), floorOf(w, b.x, b.y)];
  if (!p || !q || p.stack !== q.stack || p.f === q.f) return null;
  const [A, C] = [p.stack.at[p.f], q.stack.at[q.f]];
  return { x: C.x - A.x, y: C.y - A.y, z: (q.f - p.f) * p.stack.floor };
}
// 人走過平台的中線：換到上一層、下一層。位置、高度接得起來，畫面不會跳
export function climb(w, p) {
  const W = wellAt(w, p.x, p.y);
  const was = p.lift ?? 0;
  if (!W || climbed(W, p.y) < 0.4) p.onStairs = false;
  if (!W) return void (p.lift = 0);
  p.lift = liftAt(w, p.x, p.y, was);
  if (!p.onStairs && climbed(W, p.y) >= 0.4) trail(w, p, W, p.lift > 0 ? 'up' : 'down');
  if (climbed(W, p.y) < W.run) return;
  const a = p.x - W.x;
  const go = p.lift > 0 && W.up && a > HALF + 0.02 ? 1 : p.lift < 0 && W.down && a < HALF - 0.02 ? -1 : 0;
  if (!go) return;
  const T = W.stack.wells[W.f + go];
  shiftTo(p, hop(W, T));
  p.lift = liftAt(w, p.x, p.y, p.lift);
  p.path = null;
  p.looting = null;
}
// 往樓梯上走、往下走：看到他走進樓梯的敵人會跟過來
function trail(w, p, W, dir) {
  p.onStairs = true;
  const from = w.portals.find((q) => q.stack === W.stack.name && q.zone === W.zone && q.dir === dir);
  if (from) p.portalTrail = { from: from.id, to: from.link, t: w.time, well: w.wells.indexOf(W) };
}
// 追丟了：最後看到他在樓梯口，就上樓、下樓去找（原版是看到他消失在樓梯的那一格）
export function tail(w, e, before, p) {
  if (!w.wells || e.state !== 'chase' || before === 'chase' || !e.lastSeen || !p) return;
  const tr = p.portalTrail;
  const W = w.wells[tr?.well];
  const to = w.portals[tr?.to];
  if (!W || !to || w.time - tr.t > CLIMB.trail || zoneOf(w, e.x, e.y) !== W.zone) return;
  if (Math.hypot(e.lastSeen.x - w.portals[tr.from].ax, e.lastSeen.y - W.edge) > W.run + 1) return;
  Object.assign(e, { goal: { x: to.ax, y: to.ay }, path: null, repathT: 0 });
}

// 敵人照原版走到平台就「傳送」到另一層的平台：改成慢慢走過去。before：這一步之前在哪裡
export function cross(w, e, before) {
  if (!w.wells || e.portalTick !== w.tick || e.dead) return;
  const [W, T] = [wellAt(w, before.x, before.y), wellAt(w, e.x, e.y)];
  if (!W || !T || W.stack !== T.stack || W === T) return;
  e.cross = { x: e.x, y: e.y, W, T };
  Object.assign(e, before, { pangle: before.angle });
  // 原版這時候有開門聲，走樓梯沒有
  const mine = (n) => n.kind === 'door' && n.sourceId === e.id && n.time === w.time;
  w.noises.splice(0, Infinity, ...w.noises.filter((n) => !mine(n)));
  w.events.splice(0, Infinity, ...w.events.filter((v) => (v.type !== 'noise' || !mine(v.noise)) && (v.type !== 'portal' || v.id !== e.id)));
}
// 正在走過平台：這幾步不想別的事。先走上平台，再轉彎走到中間、換成另一層的座標，走完回傳 false
export function crossing(w, e, dt) {
  const c = e.cross;
  if (!c) return false;
  if (e.dead) {
    e.cross = null;
    return false;
  }
  const { W, T } = c;
  const on = c.over ? c : { x: W.x + HALF, y: W.edge + W.dir * (W.run + 0.5) };
  const dy = on.y - e.y;
  const dx = Math.abs(dy) > 0.02 ? 0 : on.x - e.x;
  const d = Math.hypot(dx, dy);
  const go = CLIMB.cross * dt;
  if (d <= go && Math.abs(on.x - e.x) <= go) {
    Object.assign(e, { x: on.x, y: on.y });
    if (c.over) {
      e.cross = null;
      return false;
    }
    c.over = true;
    shiftTo(e, hop(W, T));
    return true;
  }
  e.x += (dx / d) * Math.min(go, d);
  e.y += (dy / d) * Math.min(go, d);
  const to = Math.atan2(dy, dx);
  e.angle += Math.atan2(Math.sin(to - e.angle), Math.cos(to - e.angle)) * Math.min(1, 9 * dt);
  return true;
}
// 大家站多高（每一步的最後）
export function settle(w) {
  if (!w.wells) return;
  for (const e of w.entities) e.lift = liftAt(w, e.x, e.y, e.lift);
}

// ---------- 哪一棟的幾樓 ----------

const has = (s, q, x, y) => x >= q.x && y >= q.y && x < q.x + s.w && y < q.y + s.h;
export function floorOf(w, x, y) {
  if (!w.stacks) return null;
  const zone = zoneOf(w, x, y);
  if (zone) {
    const { building, floor } = w.zones[zone - 1];
    const stack = w.stacks.find((s) => s.name === building);
    return stack ? { stack, f: floor } : null;
  }
  const stack = w.stacks.find((s) => has(s, s, x, y));
  return stack ? { stack, f: 0 } : null;
}
// 這個位置在街上的哪裡（樓上就是正下方）；不是大樓照原版（門口、人孔外面）
export function streetPos(w, x, y) {
  const q = floorOf(w, x, y);
  if (q) return { x: q.stack.x + x - q.stack.at[q.f].x, y: q.stack.y + y - q.stack.at[q.f].y };
  const z = zoneOf(w, x, y);
  return z ? w.zones[z - 1].anchor : { x, y };
}

// 別的樓層、街上的一點 q（{ x, y, z }），從 p 站的那一層看過去在哪裡：隊友的名字、標記的方向和高度才會對
export function seenFrom(w, q, p) {
  if (!w.stacks) return q;
  const [a, b] = [floorOf(w, q.x, q.y), floorOf(w, p.x, p.y)];
  if ((!a && !b) || (a && b && a.stack === b.stack && a.f === b.f)) return q;
  if ((!a && zoneOf(w, q.x, q.y)) || (!b && zoneOf(w, p.x, p.y))) return q; // 捷運、下水道
  const s = streetPos(w, q.x, q.y);
  const o = b ? { x: b.stack.at[b.f].x - b.stack.x, y: b.stack.at[b.f].y - b.stack.y, z: b.f * b.stack.floor } : { x: 0, y: 0, z: 0 };
  return { ...q, x: s.x + o.x, y: s.y + o.y, z: (q.z ?? 0) + (a ? a.f * a.stack.floor : 0) - o.z };
}

// 站在樓梯附近看得到隔壁那一層：畫面先畫好、連線也先送過去，走上去才不會突然冒出來
export function nearWell(w, x, y, far = CLIMB.near) {
  const q = floorOf(w, x, y);
  if (!q) return null;
  const W = q.stack.wells[q.f];
  const dx = Math.max(W.x - x, 0, x - W.x - 3);
  const dy = Math.max(W.y - y, 0, y - W.y - W.run - 1);
  return Math.hypot(dx, dy) < far ? W : null;
}
function linked(w, v, x, y, r) {
  const W = nearWell(w, v.x, v.y);
  if (!W) return false;
  const q = floorOf(w, x, y);
  if (!q || q.stack !== W.stack || Math.abs(q.f - W.f) !== 1) return false;
  const k = between(w, { x, y }, v);
  return Math.hypot(x + k.x - v.x, y + k.y - v.y) <= r;
}

// ---------- 聲音 ----------

// 大樓裡外的聲音：每隔一層剩一半遠，從正上方、正下方傳過來；街上的聲音從離大樓最近的那一面傳進去。1 樓和街上是同一個空間，不用另外傳
export function echo(w, n) {
  const here = floorOf(w, n.x, n.y);
  const send = (s, f, x, y, r, from) => {
    if (r < CLIMB.faint) return;
    const m = emitNoise(w, s.at[f].x + x, s.at[f].y + y, r, n.kind, n.sourceId, true);
    if (n.kind === 'door') m.shut = w.map.getBlock(Math.floor(n.x), Math.floor(n.y)) === B.DOOR;
    m.dz = (from - f) * s.floor; // 從上面還是下面來的
  };
  if (here) {
    const { stack: s, f: from } = here;
    const q = s.at[from];
    s.at.forEach((_, f) => f !== from && send(s, f, n.x - q.x, n.y - q.y, n.radius * ECHO ** Math.abs(f - from), from));
    if (from) return;
  }
  if (!n.zone && !here) for (const s of w.stacks) {
    const x = Math.max(1.5, Math.min(s.w - 1.5, n.x - s.x));
    const y = Math.max(1.5, Math.min(s.h - 1.5, n.y - s.y));
    const d = Math.hypot(n.x - s.x - x, n.y - s.y - y);
    for (let f = 1; f < s.at.length; f++) send(s, f, x, y, (n.radius - d) * ECHO ** f, 0);
  }
  const { portals } = w;
  w.portals = w.stillPortals;
  try {
    echoNoise(w, n);
  } finally {
    w.portals = portals;
  }
}
