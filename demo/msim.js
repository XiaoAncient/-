// 近戰手感 Demo 的模擬（不碰畫面，node 也跑得動）：玩家、殭屍、近戰、車廂的窗戶。
//   新手感（feel: 'new'）：點一下輕擊、按住蓄力重擊、推、體力、打中停一下（頓幀）、打斷、打退、打倒、刀劃到哪才打到哪、往前踏
//   現在的手感（feel: 'old'）：照遊戲現在的寫法（按住一直揮、準備完一瞬間判定、只有打退、打暈的武器打得斷）
import { WEAPONS, ZTYPES, MELEE, BURN, PLAYER, SWIPE, WINDOW_THICK, ZOMBIE_MELEE, ZOMBIE_DMG, roundHp, tearTime, walkerSpeed, clsOf } from './mdata.js';

export const DT = 1 / 60;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const SLIDE = 9; // 被打退的滑行：速度 = 距離 × 9（每秒減速 e^-9）
export const angDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const ease = (k) => 1 - (1 - k) * (1 - k);
// 刀劃過去的快慢：out 一開始就最快（輕、中）、inout 先慢後快再慢（重）、in 越劃越快（超重、砸地）
export function easeOf(ez, k) {
  if (ez === 'in') return k * k;
  if (ez === 'inout') return k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
  return 1 - (1 - k) * (1 - k);
}

function makeRng(seed) {
  let s = seed >>> 0;
  const float = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { float, range: (a, b) => a + (b - a) * float(), pick: (arr) => arr[Math.floor(float() * arr.length)] };
}

// ---------- 地圖：0 地板、1 牆（擋路、擋刀）、2 窗戶（擋路，刀砍得過去）、3 箱子（擋路、擋刀） ----------
function fieldMap() {
  const W = 46;
  const H = 30;
  const t = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) t[x] = t[(H - 1) * W + x] = 1;
  for (let y = 0; y < H; y++) t[y * W] = t[y * W + W - 1] = 1;
  for (const [x, y] of [[14, 9], [15, 9], [30, 19], [31, 19], [31, 20], [12, 21], [34, 8], [22, 24]]) t[y * W + x] = 3;
  return { W, H, t, start: { x: 23, y: 15 }, windows: [], car: null };
}

function trainMap() {
  const W = 36;
  const H = 24;
  const t = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) t[x] = t[(H - 1) * W + x] = 1;
  for (let y = 0; y < H; y++) t[y * W] = t[y * W + W - 1] = 1;
  const car = { x0: 8, x1: 27, y0: 9, y1: 14 }; // 車廂的牆（裡面是 x 9～26、y 10～13）
  for (let x = car.x0; x <= car.x1; x++) t[car.y0 * W + x] = t[car.y1 * W + x] = 1;
  for (let y = car.y0; y <= car.y1; y++) t[y * W + car.x0] = t[y * W + car.x1] = 1;
  const windows = [];
  for (const x of [11, 17, 23]) windows.push({ x, y: car.y0, dx: 0, dy: -1 });
  for (const x of [12, 18, 24]) windows.push({ x, y: car.y1, dx: 0, dy: 1 });
  windows.forEach((wd, i) => {
    t[wd.y * W + wd.x] = 2;
    Object.assign(wd, { i, boards: 6, cx: wd.x + 0.5, cy: wd.y + 0.5, ax: wd.x + 0.5 + wd.dx * 0.95, ay: wd.y + 0.5 + wd.dy * 0.95, ix: wd.x + 0.5 - wd.dx * 0.95, iy: wd.y + 0.5 - wd.dy * 0.95 });
  });
  return { W, H, t, start: { x: 17.5, y: 11.5 }, windows, car };
}

export function tileAt(w, x, y) {
  const m = w.map;
  if (x < 0 || y < 0 || x >= m.W || y >= m.H) return 1;
  return m.t[y * m.W + x];
}

// 圓形撞牆：推到牆外
function collide(w, e) {
  const r = e.radius;
  for (let pass = 0; pass < 2; pass++) {
    const x0 = Math.floor(e.x - r);
    const x1 = Math.floor(e.x + r);
    const y0 = Math.floor(e.y - r);
    const y1 = Math.floor(e.y + r);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (tileAt(w, tx, ty) === 0) continue;
        const cx = clamp(e.x, tx, tx + 1);
        const cy = clamp(e.y, ty, ty + 1);
        const dx = e.x - cx;
        const dy = e.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          e.x += (dx / d) * (r - d);
          e.y += (dy / d) * (r - d);
        } else {
          const l = e.x - tx;
          const rr = tx + 1 - e.x;
          const u = e.y - ty;
          const dn = ty + 1 - e.y;
          const m = Math.min(l, rr, u, dn);
          if (m === l) e.x = tx - r;
          else if (m === rr) e.x = tx + 1 + r;
          else if (m === u) e.y = ty - r;
          else e.y = ty + 1 + r;
        }
      }
    }
  }
}

export function moveCircle(w, e, dx, dy) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.15));
  for (let i = 0; i < n; i++) {
    e.x += dx / n;
    e.y += dy / n;
    collide(w, e);
  }
}

// 中間有沒有擋刀的東西（牆、箱子）；win：有沒有穿過窗戶
export function reachLine(w, x0, y0, x1, y1) {
  let tx = Math.floor(x0);
  let ty = Math.floor(y0);
  const ex = Math.floor(x1);
  const ey = Math.floor(y1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tmx = dx !== 0 ? (dx > 0 ? tx + 1 - x0 : x0 - tx) * tdx : Infinity;
  let tmy = dy !== 0 ? (dy > 0 ? ty + 1 - y0 : y0 - ty) * tdy : Infinity;
  let win = false;
  for (let i = 0; i < 80; i++) {
    const t = tileAt(w, tx, ty);
    if (t === 1 || t === 3) return { clear: false, win };
    if (t === 2) win = true;
    if (tx === ex && ty === ey) break;
    if (tmx < tmy) {
      tmx += tdx;
      tx += sx;
    } else {
      tmy += tdy;
      ty += sy;
    }
  }
  return { clear: true, win };
}

// ---------- 世界 ----------
// opts：{ scene: 'field'|'train', feel: 'new'|'old', diff, count, types: { zombie: true, ... }, god, chargeBreak, tune, weapon, seed }
export function createWorld(opts) {
  const map = opts.scene === 'train' ? trainMap() : fieldMap();
  const w = { time: 0, opts, map, rng: makeRng(opts.seed ?? 20261119), zombies: [], corpses: [], events: [], nextId: 1, spawnT: 0.8, kills: 0, scene: opts.scene };
  w.player = makePlayer(w);
  return w;
}

function makePlayer(w) {
  const s = w.map.start;
  return {
    id: 0, kind: 'player', x: s.x, y: s.y, vx: 0, vy: 0, radius: PLAYER.radius, angle: 0, hp: PLAYER.hp, maxHp: PLAYER.hp,
    stamina: MELEE.stamina.max, stDelay: 0, tired: false, sprinting: false, moving: false,
    weapon: clamp(w.opts.weapon ?? 1, 0, WEAPONS.length - 1), act: null, hold: null, queued: null, hs: 0, lunge: null,
    swingDir: -1, lastAct: -9, oldCd: 0, oldBuf: 0, shoveCd: 0, repairT: 0, hurtAt: -9, downs: 0, dead: false,
  };
}

export const weaponOf = (p) => WEAPONS[p.weapon];
const isOld = (w) => w.opts.feel === 'old';

// 換武器、切換新舊手感：手上的動作都取消
export function resetHands(p) {
  p.act = null;
  p.hold = null;
  p.queued = null;
  p.lunge = null;
  p.hs = 0;
  p.oldCd = 0;
  p.oldBuf = 0;
}
export function setWeapon(w, i) {
  const p = w.player;
  if (i < 0 || i >= WEAPONS.length || i === p.weapon) return;
  p.weapon = i;
  resetHands(p);
  w.events.push({ type: 'weapon', i });
}

// input：{ mx, my, sprint, down, pressed, released, shove, repair, aimX, aimY }
export function step(w, input) {
  const dt = DT;
  w.time += dt;
  const p = w.player;
  if (!p.dead) {
    if (isOld(w)) updatePlayerOld(w, p, input, dt);
    else updatePlayerNew(w, p, input, dt);
  }
  for (const z of w.zombies) if (!z.dead) updateZombie(w, z, dt);
  if (w.zombies.some((z) => z.dead)) w.zombies = w.zombies.filter((z) => !z.dead);
  updateCorpses(w, dt);
  spawnTick(w, dt);
}

// ---------- 玩家（新手感） ----------
function actLeft(a) {
  return a.windup + a.strike + a.recover - a.t;
}

function aimAngle(p, input) {
  return Math.atan2(input.aimY - p.y, input.aimX - p.x);
}

// 按下去：馬上開始揮（輕擊的準備動作），按住超過 tap 秒才變成蓄力（不會因為要等放開而慢半拍）
function beginPress(w, p, t0) {
  p.hold = { t: t0, c: 0, full: false, release: false, blocked: false, charging: t0 >= MELEE.tap };
  if (t0 < MELEE.tap) startAttack(w, p, false, { pending: true });
}

function updatePlayerNew(w, p, input, dt) {
  const T = w.opts.tune;
  // 按鍵（頓幀的時候也要記下來，不會漏按）
  if (input.pressed) {
    if (!p.act && !p.hold) beginPress(w, p, 0);
    else if (p.act && !p.hold && actLeft(p.act) <= MELEE.queue) p.queued = { t: 0, released: false };
  }
  if (input.down) {
    if (p.hold && !p.hold.release) p.hold.t += dt;
    if (p.queued && !p.queued.released) p.queued.t += dt;
  }
  if (input.released || (!input.down && !input.pressed)) {
    if (p.hold) p.hold.release = true;
    if (p.queued) p.queued.released = true;
  }
  if (input.shove) p.shoveBuf = 0.15;
  else if (p.shoveBuf > 0) p.shoveBuf -= dt;
  if (p.shoveCd > 0) p.shoveCd -= dt;
  // 頓幀：揮刀、走路都停一下
  if (p.hs > 0) {
    p.hs = Math.max(0, p.hs - dt);
    return;
  }
  // 面向滑鼠（刀揮下去之後就不能轉了；輕的收招做到一成就能轉；重的舉起來、蓄力的時候轉身慢）
  const C = clsOf(weaponOf(p));
  const a0 = p.act;
  let locked = false;
  if (a0) {
    if (a0.kind === 'shove') locked = true;
    else if (a0.struck) locked = !(a0.done && C.aimFree < 1 && (a0.t - a0.windup - a0.strike) / a0.recover >= C.aimFree);
  }
  if (!locked) {
    const target = aimAngle(p, input);
    const winding = (a0 && a0.kind === 'attack' && !a0.struck) || (p.hold && p.hold.charging);
    if (winding && C.turn > 0) p.angle += clamp(angDiff(target, p.angle), -C.turn * dt, C.turn * dt);
    else p.angle = target;
  }
  // 推（收招、剛按下去還沒揮的時候也可以推）
  if (p.shoveBuf > 0 && startShove(w, p)) p.shoveBuf = 0;
  // 按住：先是輕擊的準備動作，超過 tap 秒變成蓄力；蓄滿放開是重擊，沒蓄滿放開是輕擊（已經舉好了，馬上揮）
  const wpn = weaponOf(p);
  const h = p.hold;
  if (h) {
    const pend = p.act && p.act.pending ? p.act : null;
    if (pend) {
      if (h.release) {
        commitLight(w, p, pend);
        p.hold = null;
      } else if (h.t >= MELEE.tap) {
        p.act = null; // 變成蓄力（輕擊還沒花體力）
        h.charging = true;
      }
    } else if (!p.act) {
      h.charging = true;
      const need = wpn.cost * MELEE.heavyCost * T.cost;
      const canFull = !p.tired && p.stamina >= need - 1e-6;
      h.blocked = !canFull;
      const c = Math.min(1, Math.max(0, h.t - MELEE.tap) / Math.max(0.05, wpn.charge * T.charge));
      h.c = canFull ? c : Math.min(c, 0.97);
      if (h.c >= 1 && !h.full) {
        h.full = true;
        w.events.push({ type: 'charged', x: p.x, y: p.y });
      }
      if (h.release) {
        p.hold = null;
        startAttack(w, p, h.full, { elapsed: h.full ? 0 : h.t }); // 沒蓄滿：已經舉了多久就算準備了多久（大錘不會因為按一下下就比點一下快）
      }
    }
  }
  if (p.act) updateAct(w, p, dt);
  // 揮刀的時候按下去一直沒放：揮完直接開始蓄力
  if (!p.act && !p.hold && input.down && !input.pressed) beginPress(w, p, MELEE.tap);
  movePlayer(w, p, input, dt);
  if (input.repair) repair(w, p, dt);
  else p.repairT = 0;
  regen(w, p, dt);
}

// 輕擊確定要揮了（放開了）：這時候才花體力、換下一下的方向
function commitLight(w, p, a) {
  const tired = p.tired;
  spend(p, a.w.cost * w.opts.tune.cost, clsOf(a.w).regenDelay);
  if (p.tired && !tired) w.events.push({ type: 'tired' });
  a.pending = false;
  if (a.type === 'sweep') p.swingDir = -a.dir;
}

function spend(p, c, delay = MELEE.stamina.delay) {
  p.stamina -= c;
  p.stDelay = Math.max(p.stDelay, delay);
  if (p.stamina <= 0) {
    p.stamina = 0;
    p.tired = true;
  }
}

function regen(w, p, dt) {
  const charging = p.hold && p.hold.t > MELEE.tap;
  if (p.stDelay > 0) p.stDelay -= dt;
  else if (!p.act && !charging && !p.sprinting) p.stamina = Math.min(MELEE.stamina.max, p.stamina + MELEE.stamina.regen * w.opts.tune.regen * dt);
  if (p.tired && p.stamina >= MELEE.tired.back) {
    p.tired = false;
    w.events.push({ type: 'rested' });
  }
}

// o.pending：剛按下去（還不知道是點一下還是按住），先做輕擊的準備動作，放開才確定（commitLight）
// o.elapsed：蓄到一半放開：已經舉了幾秒（準備動作只剩下沒做完的那一段）
function startAttack(w, p, heavy, o = {}) {
  const T = w.opts.tune;
  const wpn = weaponOf(p);
  const H = wpn.heavy;
  const type = heavy ? H.kind : wpn.light;
  const tired = p.tired;
  if (w.time - p.lastAct > 1.2 && !p.act) p.swingDir = -1; // 停了一陣子：從右往左揮
  const dir = p.swingDir;
  const C = clsOf(wpn);
  if (!o.pending) {
    spend(p, wpn.cost * (heavy ? MELEE.heavyCost : 1) * T.cost, C.regenDelay * (heavy ? 1.3 : 1));
    if (p.tired && !tired) w.events.push({ type: 'tired' });
    if (type === 'sweep' || type === 'spin' || type === 'chop') p.swingDir = -dir; // 左右交替
  }
  const slow = tired ? MELEE.tired.slow : 1;
  const windup = heavy ? wpn.windup * MELEE.heavyWindup : wpn.windup * slow;
  p.act = {
    kind: 'attack', type, heavy, w: wpn, t: Math.min(windup, o.elapsed ?? 0), dir, tired, pending: Boolean(o.pending),
    windup,
    strike: strikeTime(type, C, heavy, H),
    ez: type === 'spin' ? 'inout' : type === 'slam' ? 'in' : type === 'thrust' || type === 'burst' ? 'out' : C.ez,
    recover: (heavy ? wpn.recover * MELEE.heavyRecover : wpn.recover) * slow,
    arc: ((heavy ? H.arc ?? wpn.arc : wpn.arc) * Math.PI) / 180,
    reach: p.radius + wpn.reach + (heavy ? H.reach ?? 0 : 0),
    cleave: heavy ? H.cleave ?? 1 : type === 'thrust' ? wpn.pierce ?? 1 : wpn.cleave ?? 1,
    a0: p.angle, k: 0, n: 0, hit: new Set(), struck: false, done: false,
  };
  if (heavy) w.events.push({ type: 'heavyGo', kind: type, weight: wpn.weight });
}

// 刀劃過去要幾秒：照輕重（重擊再慢一點）；戳快一點、往下劈慢一點
function strikeTime(type, C, heavy, H) {
  if (heavy && H.dur) return H.dur;
  if (type === 'slam') return 0.12;
  if (type === 'burst') return 0.06;
  const base = C.strike * (heavy ? 1.15 : 1);
  return type === 'thrust' ? base * 0.9 : type === 'chop' ? base * 1.1 : base;
}

function updateAct(w, p, dt) {
  const a = p.act;
  a.t += dt;
  if (a.kind === 'attack') {
    if (!a.struck && !a.pending && a.t >= a.windup) {
      a.struck = true;
      a.a0 = p.angle;
      const L = (a.heavy ? a.w.heavy.lunge ?? 0 : clsOf(a.w).lunge) * w.opts.tune.lunge;
      if (L > 0) p.lunge = { vx: (Math.cos(a.a0) * L) / MELEE.lungeTime, vy: (Math.sin(a.a0) * L) / MELEE.lungeTime, t: MELEE.lungeTime };
      w.events.push({ type: 'whoosh', heavy: a.heavy, kind: a.type, weight: a.w.weight, sound: a.w.sound, cls: a.w.cls });
    }
    if (a.struck && !a.done) {
      const k = Math.min(1, (a.t - a.windup) / a.strike);
      strikeTick(w, p, a, a.k, k);
      a.k = k;
      if (k >= 1) {
        a.done = true;
        w.events.push({ type: 'strikeEnd', kind: a.type, heavy: a.heavy, a0: a.a0, dir: a.dir, arc: a.arc, reach: a.reach, w: a.w, ez: a.ez, x: p.x, y: p.y, n: a.n });
        const C = clsOf(a.w);
        if (a.n > 0 && C.hitRecover < 1) a.recover *= C.hitRecover; // 輕的打中：可以馬上接下一下
        if (a.n === 0) {
          w.events.push({ type: 'miss', heavy: a.heavy });
          if (C.missRecover > 1 && a.type !== 'burst') {
            // 重的揮空：被武器帶過去（收招比較久、身體往前滑一點）
            a.recover *= C.missRecover * (a.heavy ? 1.1 : 1);
            a.whiff = true;
            const L = Math.min(0.3, 0.5 * (C.missRecover - 1)) * w.opts.tune.lunge; // 重 0.18 格、超重 0.25 格
            p.lunge = { vx: (Math.cos(a.a0) * L) / 0.18, vy: (Math.sin(a.a0) * L) / 0.18, t: 0.18 };
            w.events.push({ type: 'whiff', x: p.x, y: p.y, a0: a.a0, cls: a.w.cls });
          }
        }
      }
    }
  } else if (a.kind === 'shove' && !a.struck && a.t >= a.windup) {
    a.struck = true;
    shoveStrike(w, p, a);
  }
  if (a.t >= a.windup + a.strike + a.recover) {
    p.act = null;
    p.lastAct = w.time;
    const q = p.queued;
    p.queued = null;
    if (q) {
      if (q.released) startAttack(w, p, false); // 揮完接著揮（點太快不會漏）
      else beginPress(w, p, Math.min(q.t, MELEE.tap)); // 還按著：揮完直接開始蓄力
    }
  }
}

// 這隻殭屍砍不砍得到：距離（隔著窗戶：窗戶的厚度不算）、中間沒有牆
function geom(w, p, z, reach) {
  const dx = z.x - p.x;
  const dy = z.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d - z.radius > reach + WINDOW_THICK + 0.01) return null;
  const line = reachLine(w, p.x, p.y, z.x, z.y);
  if (!line.clear) return null;
  const dEff = line.win && z.zstate !== 'in' && z.zstate !== 'chase' && d - z.radius > reach ? d - WINDOW_THICK : d;
  if (dEff - z.radius > reach) return null;
  return { d, dEff, ang: Math.atan2(dy, dx) };
}

// 刀劃過去：這一步從 k0 劃到 k1，劃過的殭屍才打到（照劃過去的順序）
function strikeTick(w, p, a, k0, k1) {
  const first = k0 === 0;
  if (a.type === 'sweep' || a.type === 'spin') {
    const spin = a.type === 'spin';
    const span = spin ? TAU : a.arc;
    const start = spin ? 0 : -a.arc / 2;
    const b0 = start + span * easeOf(a.ez, k0) - (first ? 1e-6 : 0);
    const b1 = start + span * easeOf(a.ez, k1) + 1e-6;
    const list = [];
    for (const z of w.zombies) {
      if (z.dead || a.hit.has(z.id)) continue;
      const g = geom(w, p, z, a.reach);
      if (!g) continue;
      let rel = angDiff(g.ang, a.a0) * a.dir;
      if (spin) rel = (rel + TAU) % TAU;
      else if (Math.abs(rel) > a.arc / 2) {
        const touch = g.d < p.radius + z.radius + 0.3; // 貼在身上的：角度放寬一點（跟遊戲一樣）
        if (touch && Math.abs(rel) <= 75 * DEG) rel = Math.sign(rel) * (a.arc / 2);
        else continue;
      }
      if (rel > b0 && rel <= b1) list.push({ z, rel, d: g.d, ang: g.ang });
    }
    list.sort((x, y) => x.rel - y.rel || x.d - y.d);
    for (const h of list) {
      if (a.n >= a.cleave) break;
      a.hit.add(h.z.id);
      applyHit(w, p, h.z, a, h.ang, h.ang + a.dir * 0.7);
    }
    return;
  }
  if (a.type === 'thrust') {
    const r1 = a.reach * (0.35 + 0.65 * easeOf(a.ez, k1));
    const list = [];
    for (const z of w.zombies) {
      if (z.dead || a.hit.has(z.id)) continue;
      const g = geom(w, p, z, r1);
      if (!g) continue;
      const rel = Math.abs(angDiff(g.ang, a.a0));
      const touch = g.d < p.radius + z.radius + 0.3;
      if (rel > a.arc / 2 && !(touch && rel <= 60 * DEG)) continue;
      list.push({ z, d: g.dEff, ang: g.ang });
    }
    list.sort((x, y) => x.d - y.d);
    for (const h of list) {
      if (a.n >= a.cleave) break;
      a.hit.add(h.z.id);
      applyHit(w, p, h.z, a, a.a0, a.a0);
    }
    return;
  }
  if (k1 < 1) return;
  // 往下劈、砸地、放電：揮到底的那一下一起算
  const H = a.w.heavy;
  const list = [];
  if (a.type === 'chop') {
    for (const z of w.zombies) {
      if (z.dead) continue;
      const g = geom(w, p, z, a.reach);
      if (!g) continue;
      const rel = Math.abs(angDiff(g.ang, a.a0));
      const touch = g.d < p.radius + z.radius + 0.3;
      if (rel > a.arc / 2 && !(touch && rel <= 75 * DEG)) continue;
      list.push({ z, d: g.dEff, ang: g.ang, bang: g.ang });
    }
  } else if (a.type === 'slam') {
    const cx = p.x + Math.cos(a.a0) * H.ahead;
    const cy = p.y + Math.sin(a.a0) * H.ahead;
    w.events.push({ type: 'slam', x: cx, y: cy, r: H.radius });
    for (const z of w.zombies) {
      if (z.dead) continue;
      const d = Math.hypot(z.x - cx, z.y - cy);
      if (d - z.radius > H.radius) continue;
      if (!reachLine(w, p.x, p.y, z.x, z.y).clear) continue;
      const ang = d > 0.05 ? Math.atan2(z.y - cy, z.x - cx) : a.a0;
      list.push({ z, d, ang, bang: ang });
    }
  } else if (a.type === 'burst') {
    for (const z of w.zombies) {
      if (z.dead) continue;
      const g = geom(w, p, z, p.radius + H.radius);
      if (!g) continue;
      if (Math.abs(angDiff(g.ang, a.a0)) > a.arc / 2 && g.d > p.radius + z.radius + 0.3) continue;
      list.push({ z, d: g.d, ang: g.ang, bang: g.ang });
    }
    list.sort((x, y) => x.d - y.d);
    w.events.push({ type: 'burst', x: p.x, y: p.y, a0: a.a0, arc: a.arc, r: p.radius + H.radius, to: list.slice(0, a.cleave).map((h) => [h.z.x, h.z.y]) });
  }
  list.sort((x, y) => x.d - y.d);
  for (const h of list) {
    if (a.n >= a.cleave) break;
    a.hit.add(h.z.id);
    applyHit(w, p, h.z, a, h.ang, h.bang);
  }
}

// 打中一隻（新手感）：扣血、頓幀、打斷、打退、打倒、著火
function applyHit(w, p, z, a, ang, bang) {
  const wpn = a.w;
  const H = wpn.heavy;
  const T = w.opts.tune;
  const heavy = a.heavy;
  const dmg = wpn.damage * ZOMBIE_MELEE * (heavy ? H.mul : 1) * (a.tired && !heavy ? MELEE.tired.dmg : 1);
  const maxHp = z.maxHp;
  const dealt = damage(w, z, dmg);
  const kill = z.hp <= 0;
  const C = clsOf(wpn);
  const hs = ((heavy ? C.hsHeavy : C.hs) + (kill ? MELEE.hitstopKill : 0)) * T.hitstop * (a.n === 0 ? 1 : a.n === 1 ? 0.5 : 0.25);
  p.hs = Math.max(p.hs, hs);
  a.n++;
  let gib = false;
  if (kill) {
    gib = (heavy && Boolean(H.gib)) || (dmg >= maxHp * 2.2 && wpn.weight >= 2);
    const fly = MELEE.killFly * (1 + 0.25 * wpn.weight) * (heavy ? 2.2 : 1) * T.knock;
    die(w, z, { ang, fly, gib, hold: hs });
  } else {
    z.hs = Math.max(z.hs, hs);
    react(w, p, z, a, ang);
  }
  w.events.push({ type: 'hit', id: z.id, x: z.x, y: z.y, ang, bang, dmg: Math.round(dealt), heavy, weight: wpn.weight, cls: wpn.cls, sound: wpn.sound, kind: a.type, kill, gib, big: Boolean(ZTYPES[z.type].big), hs });
}

function react(w, p, z, a, ang) {
  const wpn = a.w;
  const H = wpn.heavy;
  const T = w.opts.tune;
  const Z = ZTYPES[z.type];
  const big = Boolean(Z.big);
  let flinch = 0;
  let push = 0;
  let down = 0;
  let stun = 0;
  if (a.heavy) {
    push = H.knock ?? 0.5;
    if (H.down) {
      if (big) flinch = 0.5;
      else down = H.down;
    } else flinch = H.stagger ?? 0.6;
    if (H.stun) stun = big ? H.stun * 0.5 : H.stun;
  } else {
    push = wpn.push ?? 0.2;
    flinch = wpn.flinch * (a.tired ? MELEE.tired.flinch : 1);
    if (wpn.stun) stun = big ? wpn.stun * 0.5 : wpn.stun;
    const lightDown = clsOf(wpn).lightDown;
    if (lightDown && !big && !a.tired) down = lightDown; // 超重的輕擊也把一般殭屍打倒
  }
  if (big) push *= 0.4;
  flinch *= T.flinch;
  down *= T.flinch;
  stun *= T.flinch;
  push *= T.knock;
  if (flinch > 0 || down > 0 || stun > 0) {
    z.bite = null; // 打斷：這一口咬不下去
    if (z.zstate === 'tear') z.tearT = 0;
  }
  if (flinch > z.flinch) {
    z.flinch = flinch;
    z.flinchMax = flinch;
  }
  z.stun = Math.max(z.stun, stun);
  if (down > 0) {
    z.down = Math.max(z.down, down);
    z.downA = ang;
    z.up = 0;
  }
  if (wpn.burn || (a.heavy && H.fire)) ignite(w, z);
  if (push > 0) knock(w, z, ang, push);
  z.hitAng = ang;
  z.hitSide = a.dir;
}

// 往後推（窗邊的：推回窗外，爬到一半的掉回去）
function knock(w, z, ang, push) {
  let ux = Math.cos(ang);
  let uy = Math.sin(ang);
  if (z.zstate === 'tear' || z.zstate === 'climb') {
    const win = w.map.windows[z.win];
    ux = win.dx;
    uy = win.dy;
    if (z.zstate === 'climb') {
      if (push < 0.2) return;
      z.zstate = 'out';
      z.climbT = 0;
      z.x = win.ax;
      z.y = win.ay;
      w.events.push({ type: 'fallOut', x: z.x, y: z.y });
    }
    z.tearT = 0;
  }
  z.kx += ux * push * SLIDE;
  z.ky += uy * push * SLIDE;
}

function ignite(w, z) {
  z.burn = BURN.t;
  z.burnDps = Math.max(BURN.min, roundHp(w.opts.diff) * BURN.dps);
}

// ---------- 推 ----------
function startShove(w, p) {
  const S = MELEE.shove;
  const a = p.act;
  const inRecover = a && a.kind === 'attack' && (a.done || a.pending); // 收招、剛按下去還沒揮：可以推（取消掉）
  if (p.shoveCd > 0 || (a && !inRecover)) return false;
  const T = w.opts.tune;
  const weak = p.stamina < S.cost * T.cost - 1e-6 || p.tired;
  const tired = p.tired;
  spend(p, S.cost * T.cost);
  if (p.tired && !tired) w.events.push({ type: 'tired' });
  p.hold = null;
  p.queued = null;
  p.lunge = null;
  p.act = { kind: 'shove', t: 0, windup: S.windup, strike: S.strike, recover: S.recover, a0: p.angle, struck: false, weak };
  p.shoveCd = S.cd;
  w.events.push({ type: 'shoveStart' });
  return true;
}

function shoveStrike(w, p, a) {
  const S = MELEE.shove;
  const T = w.opts.tune;
  let n = 0;
  for (const z of w.zombies) {
    if (z.dead) continue;
    const g = geom(w, p, z, p.radius + S.reach);
    if (!g) continue;
    if (Math.abs(angDiff(g.ang, a.a0)) > (S.arc / 2) * DEG && g.d > p.radius + z.radius + 0.3) continue;
    const big = Boolean(ZTYPES[z.type].big);
    const weak = a.weak ? 0.5 : 1;
    const push = (big ? S.bigPush : S.push) * weak * T.knock;
    const st = (big ? S.bigStagger : S.stagger) * weak * T.flinch;
    z.bite = null;
    if (z.zstate === 'tear') z.tearT = 0;
    if (st > z.flinch) {
      z.flinch = st;
      z.flinchMax = st;
    }
    z.hitAng = g.ang;
    z.hitSide = 0;
    knock(w, z, g.ang, push);
    z.hs = Math.max(z.hs, 0.03 * T.hitstop);
    n++;
    w.events.push({ type: 'shoveHit', x: z.x, y: z.y, ang: g.ang });
  }
  if (n) p.hs = Math.max(p.hs, 0.03 * T.hitstop);
  w.events.push({ type: 'shove', x: p.x, y: p.y, a0: a.a0, n, weak: a.weak });
}

// ---------- 走路、往前踏 ----------
function movePlayer(w, p, input, dt) {
  let mx = input.mx;
  let my = input.my;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const moving = len > 0.01;
  const old = isOld(w);
  const charging = !old && p.hold && p.hold.t > MELEE.tap;
  const busy = !old && Boolean(p.act);
  const C = clsOf(weaponOf(p));
  const swingRun = !old && C.sprint && !(p.act && p.act.kind === 'shove'); // 輕的：揮的時候照樣跑
  const want = input.sprint && moving && !charging && (!busy || swingRun) && !(old ? input.down : p.hold && !swingRun);
  p.sprinting = want && !p.tired && p.stamina > 0;
  if (p.sprinting) {
    p.stamina = Math.max(0, p.stamina - dt);
    p.stDelay = MELEE.stamina.delay;
    if (p.stamina <= 0) {
      p.tired = true;
      if (!old) w.events.push({ type: 'tired' });
    }
  }
  let speed = (p.sprinting ? PLAYER.sprint : PLAYER.walk) * PLAYER.meleeMove;
  if (charging) speed *= MELEE.chargeMove;
  if (busy) speed *= p.act.kind === 'shove' ? 0.6 : Math.min(1, C.move * w.opts.tune.move);
  const k = Math.min(1, PLAYER.accel * dt);
  p.vx += (mx * speed - p.vx) * k;
  p.vy += (my * speed - p.vy) * k;
  const bx = p.x;
  const by = p.y;
  moveCircle(w, p, p.vx * dt, p.vy * dt);
  // 往前踏一步：前面貼著殭屍就不踏（不會踏進殭屍堆裡）
  if (p.lunge) {
    const L = p.lunge;
    const a = Math.atan2(L.vy, L.vx);
    const blocked = w.zombies.some((z) => !z.dead && z.zstate !== 'out' && Math.hypot(z.x - p.x, z.y - p.y) < p.radius + z.radius + 0.12 && Math.abs(angDiff(Math.atan2(z.y - p.y, z.x - p.x), a)) < 1.1);
    if (blocked) p.lunge = null;
    else {
      const t = Math.min(dt, L.t);
      moveCircle(w, p, L.vx * t, L.vy * t);
      L.t -= dt;
      if (L.t <= 0) p.lunge = null;
    }
  }
  // 跟殭屍互相推開
  for (const z of w.zombies) {
    if (z.dead || z.down > 0 || z.zstate === 'climb') continue;
    const dx = p.x - z.x;
    const dy = p.y - z.y;
    const d = Math.hypot(dx, dy);
    const m = p.radius + z.radius;
    if (d < m && d > 1e-4) {
      const push = (m - d) * 0.3;
      p.x += (dx / d) * push;
      p.y += (dy / d) * push;
    }
  }
  collide(w, p);
  p.moving = Math.hypot(p.x - bx, p.y - by) / dt > 0.5;
}

// 車廂：站在窗邊按住 E 釘木板（0.55 秒一片）
function repair(w, p, dt) {
  if (p.act || (p.hold && p.hold.t > MELEE.tap)) return;
  let best = null;
  for (const wd of w.map.windows) {
    const d = Math.hypot(p.x - wd.cx, p.y - wd.cy);
    const inside = (p.x - wd.cx) * wd.dx + (p.y - wd.cy) * wd.dy < 0;
    if (d <= 1.5 && inside && wd.boards < 6 && (!best || d < best.d)) best = { wd, d };
  }
  if (!best || w.zombies.some((z) => z.win === best.wd.i && z.zstate === 'climb')) {
    p.repairT = 0;
    return;
  }
  p.repairT += dt;
  if (p.repairT >= 0.55) {
    p.repairT = 0;
    best.wd.boards++;
    w.events.push({ type: 'board', x: best.wd.cx, y: best.wd.cy, n: best.wd.boards, fix: true });
  }
}

// ---------- 玩家（現在的手感：照遊戲） ----------
function updatePlayerOld(w, p, input, dt) {
  p.angle = aimAngle(p, input);
  if (p.oldCd > 0) p.oldCd -= dt;
  if (input.pressed) p.oldBuf = 0.15;
  else if (p.oldBuf > 0) p.oldBuf -= dt;
  const wpn = weaponOf(p);
  if ((p.oldBuf > 0 || input.down) && p.oldCd <= 0 && !p.act) {
    p.act = { kind: 'old', t: 0, windup: wpn.windup, strike: 0, recover: wpn.recover, struck: false, w: wpn };
    p.oldCd = wpn.windup + wpn.recover;
    p.oldBuf = 0;
  }
  if (p.act) {
    const a = p.act;
    a.t += dt;
    if (!a.struck && a.t >= a.windup) {
      a.struck = true;
      oldStrike(w, p, wpn);
    }
    if (a.t >= a.windup + a.recover) p.act = null;
  }
  if (input.shove && w.time - (p.shoveWarn ?? -9) > 2) {
    p.shoveWarn = w.time;
    w.events.push({ type: 'notice', text: '現在的手感沒有推（F 只有開車的時候能把殭屍踹下車）' });
  }
  movePlayer(w, p, input, dt);
  if (input.repair) repair(w, p, dt);
  else p.repairT = 0;
  if (p.stDelay > 0) p.stDelay -= dt;
  else if (!p.sprinting) p.stamina = Math.min(MELEE.stamina.max, p.stamina + MELEE.stamina.regen * dt);
  if (p.tired && p.stamina >= MELEE.tired.back) p.tired = false;
}

// 遊戲的 strike()：準備完那一瞬間，揮砍範圍內最近的幾隻
function oldStrike(w, p, wpn) {
  const reach = p.radius + wpn.reach;
  const half = (wpn.arc / 2) * DEG;
  const hits = [];
  for (const z of w.zombies) {
    if (z.dead) continue;
    const g = geom(w, p, z, reach);
    if (!g) continue;
    const limit = g.d < p.radius + z.radius + 0.3 ? Math.max(half, 75 * DEG) : half;
    if (Math.abs(angDiff(g.ang, p.angle)) > limit) continue;
    hits.push({ z, d: g.dEff, ang: g.ang });
  }
  hits.sort((a, b) => a.d - b.d);
  const list = hits.slice(0, Math.max(1, wpn.cleave ?? 1));
  w.events.push({ type: 'slash', x: p.x, y: p.y, a: p.angle, reach, hit: list.length > 0 });
  for (const h of list) {
    const z = h.z;
    const dealt = damage(w, z, wpn.damage * ZOMBIE_MELEE);
    const kill = z.hp <= 0;
    if (kill) die(w, z, { ang: h.ang, fly: 0, gib: false, hold: 0 });
    else {
      if (wpn.knock > 0) {
        // 遊戲的 meleeFx：打退（一下推過去）＋ 愣 0.3 秒；爬窗的推回窗外
        knockOld(w, z, h.ang, wpn.knock);
        z.stun = Math.max(z.stun, 0.3);
        z.bite = null;
      }
      if (wpn.stun > 0) {
        z.stun = Math.max(z.stun, wpn.stun);
        z.bite = null;
      }
      if (wpn.burn) ignite(w, z);
    }
    w.events.push({ type: 'oldHit', id: z.id, x: z.x, y: z.y, ang: h.ang, dmg: Math.round(dealt), kill });
  }
}

function knockOld(w, z, ang, dist) {
  if (z.zstate === 'climb') {
    const win = w.map.windows[z.win];
    z.zstate = 'out';
    z.climbT = 0;
    z.x = win.ax;
    z.y = win.ay;
  }
  moveCircle(w, z, Math.cos(ang) * dist, Math.sin(ang) * dist);
}

// ---------- 殭屍 ----------
function pickType(w) {
  const on = Object.entries(ZTYPES).filter(([k]) => w.opts.types?.[k]);
  const list = on.length ? on : [['zombie', ZTYPES.zombie]];
  let r = w.rng.float() * list.reduce((s, [, Z]) => s + Z.weight, 0);
  for (const [k, Z] of list) {
    r -= Z.weight;
    if (r <= 0) return k;
  }
  return list[0][0];
}

function makeZombie(w, type, x, y, zstate, win) {
  const Z = ZTYPES[type];
  const r = w.rng;
  const diff = w.opts.diff;
  const hp = roundHp(diff) * Z.hpMul;
  let speed;
  if (Z.speed) speed = r.range(Z.speed[0], Z.speed[1]);
  else if (type === 'tank') speed = Math.min(1.9, walkerSpeed(r, diff) * 0.75);
  else if (type === 'armored') speed = Math.min(3, walkerSpeed(r, diff));
  else speed = walkerSpeed(r, diff);
  if (type !== 'zombie') speed *= 1.1;
  return {
    id: w.nextId++, kind: 'zombie', type, x, y, kx: 0, ky: 0, radius: Z.radius, angle: Math.atan2(w.player.y - y, w.player.x - x),
    hp, maxHp: hp, vest: Z.vest ? hp : 0, speed, turn: Z.turn, bite: null, flinch: 0, flinchMax: 0.3, stun: 0, down: 0, downA: 0, up: 0,
    burn: 0, burnDps: 0, hs: 0, zstate, win, tearT: 0, climbT: 0, dead: false, hitAng: 0, hitSide: 0, moveSpeed: 0,
  };
}

function spawnTick(w, dt) {
  const want = w.opts.count;
  w.spawnT -= dt;
  if (w.zombies.length >= want || w.spawnT > 0) return;
  w.spawnT = 0.35;
  const type = pickType(w);
  const r = w.rng;
  const m = w.map;
  if (w.scene === 'train') {
    const top = r.float() < 0.5;
    const side = m.windows.filter((wd) => (wd.dy < 0) === top);
    const load = (wd) => w.zombies.filter((z) => z.win === wd.i && z.zstate !== 'in').length;
    const low = Math.min(...side.map(load));
    const wd = r.pick(side.filter((x) => load(x) === low));
    const x = clamp(wd.cx + r.range(-7, 7), 1.6, m.W - 1.6);
    const y = top ? r.range(1.6, 4) : r.range(m.H - 4, m.H - 1.6);
    w.zombies.push(makeZombie(w, type, x, y, 'out', wd.i));
    return;
  }
  const p = w.player;
  for (let i = 0; i < 10; i++) {
    const a = r.range(0, TAU);
    const d = r.range(11, 15);
    const x = clamp(p.x + Math.cos(a) * d, 1.6, m.W - 1.6);
    const y = clamp(p.y + Math.sin(a) * d, 1.6, m.H - 1.6);
    if (tileAt(w, Math.floor(x), Math.floor(y)) !== 0 || Math.hypot(x - p.x, y - p.y) < 8) continue;
    w.zombies.push(makeZombie(w, type, x, y, 'chase', -1));
    return;
  }
}

function turnToward(z, target, maxStep) {
  const d = angDiff(target, z.angle);
  z.angle += clamp(d, -maxStep, maxStep);
}

function updateZombie(w, z, dt) {
  if (z.hs > 0) {
    z.hs = Math.max(0, z.hs - dt); // 頓幀：被打中的那一隻停一下
    return;
  }
  const bx = z.x;
  const by = z.y;
  if (Math.abs(z.kx) + Math.abs(z.ky) > 0.05) {
    moveCircle(w, z, z.kx * dt, z.ky * dt);
    const f = Math.exp(-SLIDE * dt);
    z.kx *= f;
    z.ky *= f;
  } else z.kx = z.ky = 0;
  if (z.burn > 0) {
    z.burn -= dt;
    damage(w, z, z.burnDps * dt);
    if (z.hp <= 0) {
      die(w, z, { ang: z.angle + Math.PI, fly: 0, gib: false, hold: 0, fire: true });
      return;
    }
  }
  if (z.stun > 0) z.stun -= dt;
  if (z.flinch > 0) z.flinch -= dt;
  if (z.down > 0) {
    z.down -= dt;
    if (z.down <= 0) z.up = 0.45; // 爬起來
  } else if (z.up > 0) z.up -= dt;
  if (z.stun > 0 || z.flinch > 0 || z.down > 0 || z.up > 0) {
    z.bite = null;
    z.moveSpeed = Math.hypot(z.x - bx, z.y - by) / dt;
    return;
  }
  if (w.scene === 'train' && z.zstate !== 'in') windowZombie(w, z, dt);
  else chase(w, z, dt);
  z.moveSpeed = Math.hypot(z.x - bx, z.y - by) / dt;
}

function chase(w, z, dt) {
  const p = w.player;
  if (z.bite) {
    updateBite(w, z, dt);
    return;
  }
  if (p.dead) return;
  const Z = ZTYPES[z.type];
  const dx = p.x - z.x;
  const dy = p.y - z.y;
  const d = Math.hypot(dx, dy) || 1e-3;
  turnToward(z, Math.atan2(dy, dx), z.turn * dt);
  if (d <= z.radius + p.radius + Z.reach) {
    z.bite = { t: 0, struck: false };
    w.events.push({ type: 'lunge', id: z.id });
    return;
  }
  moveCircle(w, z, (dx / d) * z.speed * dt, (dy / d) * z.speed * dt);
  separate(w, z);
}

function separate(w, z) {
  for (const o of w.zombies) {
    if (o === z || o.dead || o.zstate === 'climb' || o.down > 0) continue;
    const dx = z.x - o.x;
    const dy = z.y - o.y;
    const d = Math.hypot(dx, dy);
    const m = z.radius + o.radius;
    if (d < m && d > 1e-4) {
      const push = (m - d) * 0.5;
      z.x += (dx / d) * push;
      z.y += (dy / d) * push;
    }
  }
  const p = w.player;
  const dx = z.x - p.x;
  const dy = z.y - p.y;
  const d = Math.hypot(dx, dy);
  const m = z.radius + p.radius;
  if (d < m && d > 1e-4) {
    z.x += (dx / d) * (m - d) * 0.7;
    z.y += (dy / d) * (m - d) * 0.7;
  }
  collide(w, z);
}

// 咬（遊戲的 beasts.js updateBite / strike）：準備 windup 秒，撲下去往前衝一點，面前 ±70° 夠近才咬到
function updateBite(w, z, dt) {
  const Z = ZTYPES[z.type];
  const b = z.bite;
  b.t += dt;
  if (!b.struck && b.t >= Z.windup) {
    b.struck = true;
    const p = w.player;
    let hit = false;
    if (!p.dead) {
      if (b.swipe) {
        hit = Math.hypot(p.x - z.x, p.y - z.y) <= SWIPE + 0.1 && reachLine(w, z.x, z.y, p.x, p.y).clear;
      } else {
        const room = Math.hypot(p.x - z.x, p.y - z.y) - z.radius - p.radius - 0.05;
        const lunge = Math.max(0, Math.min(Z.reach * 0.5, room));
        if (lunge > 0) moveCircle(w, z, Math.cos(z.angle) * lunge, Math.sin(z.angle) * lunge);
        const dx = p.x - z.x;
        const dy = p.y - z.y;
        const d = Math.hypot(dx, dy);
        const limit = d < z.radius + p.radius + 0.3 ? Math.PI / 2 : 70 * DEG;
        hit = d - p.radius <= z.radius + Z.reach && (d < 0.2 || Math.abs(angDiff(Math.atan2(dy, dx), z.angle)) <= limit) && reachLine(w, z.x, z.y, p.x, p.y).clear;
      }
    }
    w.events.push({ type: 'bite', id: z.id, x: z.x, y: z.y, hit });
    if (hit) hurtPlayer(w, z, Z);
  }
  if (b.t >= Z.windup + Z.recover) z.bite = null;
}

function hurtPlayer(w, z, Z) {
  const p = w.player;
  const dmg = Z.dmg * ZOMBIE_DMG;
  p.hp -= dmg;
  p.hurtAt = w.time;
  w.events.push({ type: 'hurt', x: p.x, y: p.y, from: Math.atan2(z.y - p.y, z.x - p.x), dmg });
  if (Z.shove) moveCircle(w, p, Math.cos(z.angle) * Z.shove, Math.sin(z.angle) * Z.shove);
  // 被咬：蓄到一半的力散掉（重新蓄）
  if (!isOld(w) && w.opts.chargeBreak && p.hold && p.hold.t > MELEE.tap) {
    p.hold.t = MELEE.tap;
    p.hold.c = 0;
    p.hold.full = false;
    w.events.push({ type: 'chargeLost' });
  }
  if (p.hp <= 0) {
    if (w.opts.god) {
      p.hp = p.maxHp;
      p.downs++;
      w.events.push({ type: 'pdown' });
    } else {
      p.hp = 0;
      p.dead = true;
      resetHands(p);
      w.events.push({ type: 'pdead' });
    }
  }
}

// 車廂的窗戶：走到窗外 → 拆木板（窗邊有人先抓人）→ 木板拆完爬進來 → 在車廂裡追人
function windowZombie(w, z, dt) {
  const wd = w.map.windows[z.win];
  const Z = ZTYPES[z.type];
  if (z.zstate === 'climb') {
    z.climbT += dt;
    const k = Math.min(1, z.climbT / Z.climb);
    z.x = wd.ax + (wd.ix - wd.ax) * k;
    z.y = wd.ay + (wd.iy - wd.ay) * k;
    z.angle = Math.atan2(-wd.dy, -wd.dx);
    if (k >= 1) {
      z.zstate = 'in';
      collide(w, z);
    }
    return;
  }
  const d = Math.hypot(wd.ax - z.x, wd.ay - z.y);
  if (z.zstate === 'out') {
    if (d < 0.45) {
      z.zstate = 'tear';
      z.tearT = 0;
      return;
    }
    turnToward(z, Math.atan2(wd.ay - z.y, wd.ax - z.x), z.turn * dt);
    const sp = Math.min(z.speed, d / dt);
    moveCircle(w, z, ((wd.ax - z.x) / d) * sp * dt, ((wd.ay - z.y) / d) * sp * dt);
    separate(w, z);
    return;
  }
  // tear
  if (d > 0.9) {
    z.zstate = 'out';
    return;
  }
  if (z.bite) {
    updateBite(w, z, dt);
    return;
  }
  turnToward(z, Math.atan2(-wd.dy, -wd.dx), z.turn * dt);
  const p = w.player;
  if (!p.dead && Math.hypot(p.x - z.x, p.y - z.y) <= SWIPE && reachLine(w, z.x, z.y, p.x, p.y).clear) {
    z.bite = { t: 0, struck: false, swipe: true }; // 窗邊有人：先抓他
    w.events.push({ type: 'lunge', id: z.id });
    return;
  }
  const front = w.zombies.filter((o) => !o.dead && o.win === z.win && o.zstate === 'tear').sort((a, b) => Math.hypot(wd.ax - a.x, wd.ay - a.y) - Math.hypot(wd.ax - b.x, wd.ay - b.y))[0];
  if (front !== z) {
    separate(w, z);
    return;
  }
  if (wd.boards > 0) {
    z.tearT += dt;
    if (z.tearT >= tearTime(w.opts.diff)) {
      z.tearT = 0;
      wd.boards = Math.max(0, wd.boards - (Z.tear ?? 1));
      w.events.push({ type: 'board', x: wd.cx, y: wd.cy, n: wd.boards, fix: false });
    }
  } else {
    z.zstate = 'climb';
    z.climbT = 0;
  }
}

// ---------- 扣血、死掉、屍體 ----------
function damage(w, z, d) {
  if (z.dead || d <= 0) return 0;
  let left = d;
  if (z.vest > 0) {
    const a = Math.min(z.vest, left);
    z.vest -= a;
    left -= a;
    if (z.vest <= 0) w.events.push({ type: 'vest', x: z.x, y: z.y });
  }
  z.hp -= left;
  return d;
}

function die(w, z, info) {
  z.dead = true;
  w.kills++;
  const a = info.ang ?? z.angle + Math.PI;
  w.corpses.push({ type: z.vest > 0 || !ZTYPES[z.type].vest ? z.type : 'armoredBare', x: z.x, y: z.y, a, vx: Math.cos(a) * info.fly, vy: Math.sin(a) * info.fly, gib: info.gib, hold: info.hold ?? 0, t: 0, radius: 0.3, settled: false, baked: false });
  w.events.push({ type: 'death', id: z.id, x: z.x, y: z.y, ang: a, gib: info.gib, fire: Boolean(info.fire) });
}

function updateCorpses(w, dt) {
  for (const c of w.corpses) {
    c.t += dt;
    if (c.settled) continue;
    if (c.hold > 0) {
      c.hold -= dt;
      continue;
    }
    if (Math.hypot(c.vx, c.vy) > 0.05) {
      moveCircle(w, c, c.vx * dt, c.vy * dt);
      const f = Math.exp(-7 * dt);
      c.vx *= f;
      c.vy *= f;
    } else if (c.t > 0.3) c.settled = true;
  }
  if (w.corpses.some((c) => c.baked)) w.corpses = w.corpses.filter((c) => !c.baked);
}
