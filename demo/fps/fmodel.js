// 會動的模型：關節、手上的槍和換彈的動作（敵人在 fbody.js）。只算每個零件擺在哪裡，不碰 WebGL
// 零件的形狀：槍 fguns.js、自己的手 fhand.js、士兵 fsoldier.js
import { WEAPONS } from '../../src/data/items.js';
import { GUNS, shapeOf } from './fspec.js';
import { between, mixHold, handFrame, drawHand, drawArm } from './fhand.js';

// 要畫的零件清單：[名字, 位置和方向, 顏色倍率, 是身體的哪一節]
export class Parts {
  constructor() {
    this.list = [];
  }
  clear() {
    this.list.length = 0;
  }
  add(name, M, tint = 1, tag = '') {
    this.list.push([name, M, tint, tag]);
  }
}

// M：原點 o 和三個方向 r（右）、u（上）、f（前），都是世界座標 [x, 高度, y]
export function at(M, x, y, z) {
  return [0, 1, 2].map((i) => M.o[i] + M.r[i] * x + M.u[i] * y + M.f[i] * z);
}
export function facing(x, h, y, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { o: [x, h, y], r: [-s, 0, c], u: [0, 1, 0], f: [c, 0, s] };
}
// 鏡頭座標：右、上、前（畫手上的槍用）
export const CAMERA = { o: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1] };
const mix = (a, b, p, q) => a.map((v, i) => v * p + b[i] * q);
// 在 (x,y,z) 的關節：pitch 往上抬、yaw 往右轉、roll 往右歪
export function joint(M, x, y, z, pitch = 0, yaw = 0, roll = 0) {
  let { r, u, f } = M;
  if (yaw) [f, r] = [mix(f, r, Math.cos(yaw), Math.sin(yaw)), mix(r, f, Math.cos(yaw), -Math.sin(yaw))];
  if (pitch) [f, u] = [mix(f, u, Math.cos(pitch), Math.sin(pitch)), mix(u, f, Math.cos(pitch), -Math.sin(pitch))];
  if (roll) [r, u] = [mix(r, u, Math.cos(roll), -Math.sin(roll)), mix(u, r, Math.cos(roll), Math.sin(roll))];
  return { o: at(M, x, y, z), r, u, f };
}

// 分段的動作：k = [[時間, 數字或陣列], ...]，中間平滑接起來
export function key(k, t) {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t > k[i][0]) continue;
    const q = (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0] || 1);
    const s = q * q * (3 - 2 * q);
    const [a, b] = [k[i - 1][1], k[i][1]];
    return Array.isArray(a) ? a.map((v, j) => v + (b[j] - v) * s) : a + (b - a) * s;
  }
  return k.at(-1)[1];
}

// 和 key 一樣，但是經過每一點都不停下來（手繞圈的時候用）
export function curve(k, t) {
  if (t <= k[0][0]) return k[0][1];
  if (t >= k.at(-1)[0]) return k.at(-1)[1];
  let i = 1;
  while (t > k[i][0]) i++;
  const slope = (n, j) => (n <= 0 || n >= k.length - 1 ? 0 : (k[n + 1][1][j] - k[n - 1][1][j]) / (k[n + 1][0] - k[n - 1][0]));
  const [t0, a] = k[i - 1];
  const [t1, b] = k[i];
  const h = t1 - t0;
  const q = (t - t0) / h;
  const q2 = q * q;
  const q3 = q2 * q;
  return a.map((v, j) => (2 * q3 - 3 * q2 + 1) * v + (q3 - 2 * q2 + q) * h * slope(i - 1, j) + (3 * q2 - 2 * q3) * b[j] + (q3 - q2) * h * slope(i, j));
}

// 槍上握的位置在 fspec.js。att：裝的配件（格子 → 配件 id）
export const gunModel = (id) => GUNS[shapeOf(id)];
const DOT_Y = 0.036; // 紅點鏡、狙擊鏡中心離導軌多高（fguns.js 的 attGeo）
const SCOPE_Y = 0.04;
// 瞄準線：裝了紅點、狙擊鏡就從鏡子看。scoped：畫面換成狙擊鏡
export function sightOf(id, att) {
  const g = gunModel(id);
  if (att?.sight === 'att_scope') return { sight: g.rail + SCOPE_Y, ads: 0.2, drop: 0, scoped: true, dot: null };
  if (att?.sight === 'att_reddot') return { sight: g.rail + DOT_Y, ads: 0.25, drop: 0, scoped: false, dot: [0, g.rail + DOT_Y, 0.03 + Math.max(0, g.rack[2] - 0.05)] };
  return { sight: g.sight, ads: g.ads, drop: g.drop, scoped: Boolean(g.scoped), dot: null };
}
// 槍口在哪裡（裝了滅音器會變長）
export const tipOf = (id, att) => {
  const { tip } = gunModel(id);
  return [tip[0], tip[1], tip[2] + (att?.muzzle === 'att_suppressor' ? 0.16 : att?.muzzle ? 0.06 : 0)];
};

// move：會動的零件 → 移多少 [x,y,z]，null 就不畫；open：折開多少、彈巢甩出來多少（0～1）；pull：弓弦拉開多少；loaded：箭在不在上面
export function drawGun(out, M, id, tint = 1, move = {}, { att = null, open = 0, pull = 1, loaded = true, far = false } = {}) {
  const shape = shapeOf(id);
  const g = GUNS[shape];
  for (const part of g.parts) {
    const o = part in move ? move[part] : ZERO;
    if (!o) continue;
    const name = `gun.${shape}.${part}`;
    if (part === 'string') {
      // 弦：兩邊弓尖到中間勾住的地方
      const z = g.string - 0.02 + (0.045 - g.string) * pull;
      for (const s of [-1, 1]) {
        const tip = [s * 0.285, 0.022, g.string + 0.05];
        const d = [-tip[0], 0.042 - tip[1], z - tip[2]];
        const l = Math.hypot(...d);
        const f = d.map((v) => v / l);
        const side = [f[2], 0, -f[0]];
        const n = Math.hypot(...side) || 1;
        const turn = (v) => [0, 1, 2].map((i) => M.r[i] * v[0] + M.u[i] * v[1] + M.f[i] * v[2]);
        out.add(name, { o: at(M, ...tip), r: turn(side.map((v) => v / n)), u: M.u, f: turn(d) }, tint);
      }
      continue;
    }
    if (part === 'arrow' && !loaded) continue;
    let J = o === ZERO ? M : { ...M, o: at(M, ...o) };
    if (part === 'barrel' && open) {
      const h = joint(M, ...g.hinge, -g.openBy * open);
      J = { ...h, o: at(h, ...g.hinge.map((v) => -v)) };
    }
    if (part === 'drum' && open) J = joint(M, ...g.drum.map((v) => v * open), 0, 0, -0.35 * open);
    out.add(name, J, tint);
  }
  if (att && !far) drawAtt(out, M, g, att, tint, move);
}
function drawAtt(out, M, g, att, tint, move) {
  const [uy, uz, uw] = g.under;
  const put = (id, x, y, z) => id && out.add(`att.${id}`, joint(M, x, y, z), tint);
  put(att.sight, 0, g.rail, Math.max(0, g.rack[2] - 0.05) + (att.sight === 'att_scope' ? 0.02 : 0.03));
  put(att.muzzle, ...g.tip);
  put(att.grip, 0, uy, uz - 0.03);
  put(att.laser, 0, uy, uz + 0.03);
  put(att.light, uw + 0.012, uy + 0.022, uz + 0.02);
  if (att.magazine && move.mag !== null) put(att.magazine, g.mag[0] + (move.mag?.[0] ?? 0), g.mag[1] - 0.02 + (move.mag?.[1] ?? 0), g.mag[2] + (move.mag?.[2] ?? 0));
}
const ZERO = [0, 0, 0];

// ---------- 敵人的手（遠遠看，握拳就好；自己的手在 fhand.js） ----------

// 右手握著握把：手掌在右後方，手指繞到左邊
export function rightHand(out, M, p, tint = 1) {
  const J = joint(M, p[0] - 0.007, p[1] - 0.01, p[2], 0.24, 0.62);
  out.add('hand.trigger', { o: J.o, r: J.f, u: J.u, f: J.r.map((v) => -v) }, tint);
}
// 兩個方向中間的樣子（k：0～1）
function blend(A, B, k) {
  if (k <= 0) return A;
  if (k >= 1) return B;
  const nrm = (v) => v.map((q) => q / Math.hypot(...v));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = nrm(mix(A.f, B.f, 1 - k, k));
  const u0 = mix(A.u, B.u, 1 - k, k);
  const u = nrm(mix(u0, f, 1, -dot(u0, f)));
  const c = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  const s = Math.sign(dot(c, A.r)) || 1; // 左右手的方向要和原本一樣
  return { o: A.o, r: c.map((v) => v * s), u, f };
}
// 左手托著護木（手掌朝上）。side：0～1，握手槍的時候包在右手外面
export function leftHand(out, M, p, side = 0, k = 1.18, tint = 1) {
  const A = joint(M, p[0], p[1], p[2], 0, 0, -0.25);
  const C = joint(M, p[0], p[1], p[2], 0.2, -0.5);
  const S = blend({ o: A.o, r: A.r, u: A.f, f: A.u }, { o: C.o, r: C.f, u: C.u, f: C.r }, side);
  out.add('hand.grip', { o: S.o, r: S.r.map((v) => v * k), u: S.u.map((v) => v * k), f: S.f.map((v) => v * k) }, tint);
}

// ---------- 手上的動作 ----------

// 手勢照時間表換：k = [[時間, 手勢], ...] → 兩個手勢和中間的比例
function holdAt(k, t) {
  let i = 1;
  while (i < k.length - 1 && t > k[i][0]) i++;
  const q = Math.max(0, Math.min(1, (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0] || 1)));
  return [k[i - 1][1], k[i][1], q * q * (3 - 2 * q)];
}

// 換彈匣。u：0～1；empty：打光了，最後要多拉一次槍機
// 手一路不停：扶槍 → 握住彈匣 → 拔下來帶到身上（換一個新的）→ 送上來 → 拍進去 →（拉槍機）→ 扶回去
export function magPose(g, u, empty, pistol) {
  const e = empty ? 0.72 : 1; // 換彈匣的部分佔多少
  const t = Math.min(1, u / e);
  const [x, y, z] = g.mag;
  const down = [x - 0.1, y - 0.32, z - 0.12]; // 手伸到身上拿新的（在畫面外）
  const back = pistol ? -0.045 : -0.08;
  const rack = [g.rack[0], g.rack[1], g.rack[2] + back];
  const path = [[0, g.fore], [0.2 * e, [x, y - 0.012, z]], [0.27 * e, [x - 0.006, y - 0.045, z - 0.008]], [0.5 * e, down], [0.74 * e, [x - 0.004, y - 0.05, z - 0.004]], [0.82 * e, [x, y, z]]];
  if (empty) path.push([0.77, g.rack], [0.86, rack], [0.9, [g.rack[0], g.rack[1] + 0.012, g.rack[2] + 0.02]]);
  path.push([1, g.fore]);
  const hand = curve(path, u);
  // 彈匣跟著手走：握住之後離開槍，拍進去之後留在槍上
  const held = t > 0.2 && t < 0.82;
  const mag = !held ? [0, 0, 0] : t > 0.47 && t < 0.53 ? null : [hand[0] - x, Math.min(0, hand[1] - y + key([[0.2, 0.012], [0.27, 0]], t)), hand[2] - z];
  let bolt = 0;
  if (empty) bolt = pistol ? key([[0, back], [0.85, back], [0.9, 0]], u) : key([[0.77, 0], [0.86, back], [0.9, 0]], u); // 手槍打光了滑套停在後面
  const tilt = key([[0, 0], [0.18, 1], [0.8, 1], [1, 0]], u);
  const bump = key([[0.72, 0], [0.82, 1], [1, 0]], t); // 拍進去的時候槍往上頂一下
  const reach = key([[0.24, 0], [0.5, 1], [0.76, 0]], t); // 手伸下去的時候槍跟著沉一點
  const rest = pistol ? 'cup' : 'fore';
  const holds = [[0, rest], [0.06 * e, rest], [0.19 * e, 'mag'], [0.4 * e, 'mag'], [0.5 * e, 'mag'], [0.83 * e, 'mag']];
  if (empty) holds.push([0.765, pistol ? 'slide' : 'hook'], [0.87, pistol ? 'slide' : 'hook']);
  holds.push([empty ? 0.98 : 0.97, rest]);
  return { hand, mag, bolt, tilt, bump, reach, hold: holdAt(holds, u), turn: empty ? key([[0.58, 0], [0.78, 1], [0.88, 1], [1, 0]], u) : 0 };
}

// 一發一發塞（霰彈、左輪、折開的獵槍、弩箭）：手一直繞圈（往下拿一發 → 送到裝彈口 → 往前推進去 → 再往下），中間不停頓
// 路線是和裝彈口（fspec.js 的 port）差多少
// u：這一發塞到哪裡（1 是塞好了；第一發從負的開始，手從護木過來）；lead：第一發多花的時間（幾發的長度）
// k：0～1，槍翻過來多少（開始、結束都慢慢來）
const FEED = [[0, [0, -0.026, -0.03]], [0.4, [-0.1, -0.296, -0.18]], [0.72, [-0.005, -0.036, -0.1]], [0.9, [0, 0, 0]]];
const FEED_LOOP = [...FEED.slice(-2).map(([t, v]) => [t - 1, v]), ...FEED, ...FEED.slice(0, 2).map(([t, v]) => [t + 1, v])];
export function shellPose(g, u, k, first = false, lead = 0) {
  const port = g.port ?? [0, -0.034, 0.13];
  const path = first ? [[-lead, g.fore.map((v, i) => v - port[i])], ...FEED.slice(1), ...FEED.slice(0, 2).map(([t, v]) => [t + 1, v])] : FEED_LOOP;
  const at3 = curve(path, u).map((v, i) => v + port[i]);
  const K = k * k * (3 - 2 * k);
  const c = first && u < 0 ? 0 : (((u % 1) + 1) % 1);
  const old = first ? 0 : key([[0, 0.65], [0.3, 0]], c); // 上一發推進去之後，槍慢慢回來
  return {
    hand: g.fore.map((v, i) => v + (at3[i] - v) * K),
    shell: c > 0.36 && c < 0.95, // 出現的時候手在畫面外，消失的時候已經在槍裡面
    dip: key([[0.4, 1], [0.74, 0]], c), // 剛拿到的時候子彈頭朝下，送上來才轉正
    reach: (first && u < 0 ? 0 : (1 - Math.cos(c * 2 * Math.PI)) / 2) * K, // 手往下拿的時候槍跟著沉一點
    push: (key([[0.72, 0], [0.9, 1], [1, 0.65]], c) + old) * K, // 推進去的時候槍被頂一下
    tilt: K,
    hold: ['fore', 'shell', K],
  };
}

// 塞霰彈的狀態，每一格畫面更新一次：on 是不是正在塞；fast 塞到一半開槍，要快點擺正
export function feedStep(f, on, u, first, fast, dt) {
  const k = Math.max(0, Math.min(1, f.k + dt / (on ? 0.3 : fast ? -0.14 : -0.28)));
  return on ? { k, u, first, on } : { ...f, k, on };
}

// 打完一發之後拉一次（泵動、栓動）。u：離上一發過了多少（0～1）
export function cyclePose(type, u) {
  if (type === 'shotgun') return { pump: key([[0.28, 0], [0.42, -0.11], [0.48, -0.11], [0.64, 0]], u), tilt: key([[0.2, 0], [0.42, 1], [0.8, 0]], u) };
  // 栓動：右手離開握把去握槍栓（grab）→ 往上扳 → 往後拉 → 推回去 → 扳下來 → 回到握把
  return {
    grab: key([[0.12, 0], [0.28, 1], [0.8, 1], [0.97, 0]], u),
    lift: key([[0.26, 0], [0.38, 1], [0.68, 1], [0.8, 0]], u),
    bolt: key([[0.36, 0], [0.52, -0.1], [0.7, 0]], u),
    tilt: key([[0.1, 0], [0.38, 1], [0.68, 1], [1, 0]], u),
  };
}

// 手肘在哪裡（鏡頭座標，在畫面外面）
const ELBOW = { right: [0.23, -0.34, 0.14], left: [-0.19, -0.38, -0.02] };

// 手上的槍（鏡頭座標）。v：{ aim 0~1, kick, push, bob, move, lower 0~1（換槍、趴下時放下去）, run, lean,
//   sway：[左右, 上下] 槍跟著視角慢一點、strafe：往旁邊走時槍歪一點、breath：呼吸，
//   reload：null 或 { u, empty, k（中途取消時慢慢回到扶槍，1 → 0）}，feed：一發一發塞 { k, u, first, lead, on }，cycle：null 或 0~1，slide：滑套往後（剛開完槍），
//   att：槍上的配件，toss：左手丟東西 null 或 { u, kind }，loaded：弩上有沒有箭 }
export function drawViewGun(out, id, v, tint = 1) {
  const g = gunModel(id);
  const S = sightOf(id, v.att);
  const type = WEAPONS[id].type;
  const pistol = type === 'pistol';
  let fore = g.fore;
  let right = null; // 右手離開握把的時候在哪裡
  let shell = false;
  let tilt = 0;
  let lift = 0;
  let turn = 0;
  let nudge = 0;
  let grab = 0;
  let loosen = 0; // 換彈取消：手勢慢慢回到扶槍
  let dip = 0;
  let open = 0;
  const rest = pistol ? 'cup' : 'fore';
  let hold = [rest, rest, 0]; // 左手的手勢
  const move = { slide: [0, 0, -0.035 * v.slide], bolt: [0, 0, (g.hinge ? 0 : -0.05) * v.slide] };
  if (v.feed?.k > 0) {
    const q = shellPose(g, v.feed.u, v.feed.k, v.feed.first, v.feed.lead);
    fore = q.hand;
    shell = v.feed.on && q.shell;
    dip = q.dip;
    hold = [rest, q.hold[1], q.hold[2]];
    tilt = q.tilt * (g.hinge ? 0.45 : g.family === 'cross' ? 0.25 : 1);
    nudge = q.push;
    lift = q.push * 0.012 - q.reach * 0.016;
    open = q.tilt;
  } else if (v.reload) {
    const q = magPose(g, v.reload.u, v.reload.empty, pistol);
    const k = v.reload.k ?? 1;
    fore = q.hand.map((n, i) => g.fore[i] + (n - g.fore[i]) * k);
    tilt = q.tilt * k;
    lift = (q.bump * 0.016 - q.reach * 0.018) * k;
    turn = q.turn * k;
    hold = k < 1 && q.hold[0] === q.hold[1] ? [rest, q.hold[1], k] : [q.hold[0], q.hold[1], q.hold[2]];
    loosen = 1 - k;
    move.mag = q.mag && q.mag.map((n) => n * k);
    if (q.bolt) move.slide = move.bolt = [0, 0, q.bolt];
  } else if (v.cycle !== null) {
    const q = cyclePose(type, v.cycle);
    if (q.pump) {
      move.pump = [0, 0, q.pump];
      fore = [fore[0], fore[1], fore[2] + q.pump];
    }
    if (q.grab) {
      move.bolt = [-0.01 * q.lift, 0.03 * q.lift, q.bolt];
      const on = [g.rack[0], g.rack[1] + 0.03 * q.lift, g.rack[2] + q.bolt];
      right = g.grip.map((n, i) => n + (on[i] - n) * q.grab);
      grab = q.grab;
    }
    tilt = q.tilt * 0.35;
  }
  const a = v.aim * v.aim * (3 - 2 * v.aim);
  const hip = pistol ? [0.12, -0.15, 0.46] : [0.135, -0.2, 0.4];
  const ads = [0, -S.sight - S.drop, S.ads];
  const M = sway(v, a, hip.map((q, i) => q + (ads[i] - q) * a), { tilt, lift, nudge, turn });
  // 手肘跟著身體，不跟著槍：槍怎麼翻，手臂都是從自己的左右兩邊伸過來
  const R = between(g.stock ? 'wrist' : 'grip', 'bolt', grab);
  const HR = handFrame(M, right ?? g.grip, R);
  drawHand(out, HR, R, tint);
  drawArm(out, HR.o, ELBOW.right, CAMERA.u, tint);
  if (v.toss) tossHand(out, v.toss, tint);
  else {
    let L = between(...hold);
    if (loosen > 0) L = mixHold(L, between(rest, rest, 0), loosen);
    const HL = handFrame(M, fore, L);
    drawHand(out, HL, L, tint);
    drawArm(out, HL.o, ELBOW.left, CAMERA.u, tint);
    if (shell) out.add(`load.${g.shell ?? 'shell'}`, joint(M, fore[0] + 0.004, fore[1] + 0.036 * (g.shell === 'grenade' ? 0.6 : 1), fore[2] + 0.012, -dip * 0.9), tint);
  }
  drawGun(out, M, id, tint, move, { att: v.att, open, pull: v.loaded === false ? 0 : 1, loaded: v.loaded !== false });
  return { tip: at(M, ...tipOf(id, v.att)), dot: S.dot ? at(M, ...S.dot) : null, M };
}

// 拿著東西走路、轉頭、開槍時的晃動
function sway(v, a, pos, { tilt = 0, lift = 0, nudge = 0, turn = 0 } = {}) {
  const k = 1 - a * 0.85;
  const [sx, sy] = v.sway ?? [0, 0];
  const strafe = (v.strafe ?? 0) * (1 - a * 0.8);
  const air = (v.breath ?? 0) * (1 - v.move) * (1 - a * 0.9);
  const runs = v.run * v.run * (3 - 2 * v.run);
  return joint(
    CAMERA,
    pos[0] + Math.cos(v.bob) * (0.012 + 0.016 * runs) * v.move * k - tilt * 0.06 - sx * 0.05 * k,
    pos[1] + (Math.cos(v.bob * 2) - 1) * (0.006 + 0.007 * runs) * v.move * k - v.lower * 0.26 + tilt * 0.095 + lift - sy * 0.05 * k + air * 0.0022,
    pos[2] - v.push * (1 - a * 0.35) + tilt * 0.09 + nudge * 0.022,
    v.kick * (1.1 - a * 0.75) - v.lower * 0.7 - runs * 0.35 + tilt * 0.17 + nudge * 0.035 - sy * 0.35 * k + air * 0.003,
    -0.05 * (1 - a) - runs * 0.5 + tilt * 0.12 + v.kickYaw * 0.6 - sx * 0.35 * k + Math.cos(v.bob) * 0.05 * runs * v.move,
    tilt * 0.55 + nudge * 0.06 - turn * 0.75 + v.lean * 0.1 * (1 - a) + strafe * 0.06 - sx * 0.25 * k, // 換彈匣時槍的底部翻過來，看得到彈匣口；拉槍機時翻到另一邊
  );
}

// 左手丟東西：從下面舉起來 → 往後 → 往前甩出去。u：0～1，0.45 的時候離手
export const TOSS_AT = 0.45;
export const drawToss = (out, t) => tossHand(out, t, 1);
function tossHand(out, { u, kind }, tint) {
  const p = curve([[0, [-0.2, -0.42, 0.24]], [0.22, [-0.24, -0.1, 0.2]], [0.45, [-0.13, 0.03, 0.46]], [0.62, [-0.02, -0.12, 0.52]], [1, [-0.08, -0.5, 0.36]]], u);
  const M = joint(CAMERA, ...p, key([[0, 0.2], [0.22, 1.15], [0.45, 0.25], [0.7, -0.6], [1, -0.9]], u), 0.2, 0.25);
  const L = between('shell', 'open', key([[0.4, 0], [0.5, 1]], u));
  const H = handFrame(M, [0, 0, 0], L);
  drawHand(out, H, L, tint);
  drawArm(out, H.o, ELBOW.left, CAMERA.u, tint);
  if (u < TOSS_AT) out.add(`throw.${kind}`, joint(M, 0.004, 0.03, 0.01), tint);
}

// 近戰：右手拿著，左手在旁邊。swing：null 或 { t 揮了幾秒, windup, recover }
// 輕的（小刀、柴刀、祭刀）從右上往左下劃；重的（斧頭、管鉗）舉過頭往下砸，兩手握
export function drawViewMelee(out, id, v, swing = null, tint = 1) {
  const heavy = id === 'melee_axe' || id === 'melee_wrench';
  const W = swing ? (swing.t < swing.windup ? (swing.t / swing.windup) * 0.4 : 0.4 + Math.min(1, (swing.t - swing.windup) / swing.recover) * 0.6) : 0;
  const path = heavy
    ? [[0, [0.17, -0.21, 0.42]], [0.28, [0.2, 0.1, 0.32]], [0.42, [0.03, -0.1, 0.56]], [0.55, [-0.05, -0.3, 0.46]], [1, [0.17, -0.21, 0.42]]]
    : [[0, [0.17, -0.17, 0.42]], [0.25, [0.27, -0.03, 0.36]], [0.42, [0.0, -0.09, 0.56]], [0.55, [-0.16, -0.2, 0.44]], [1, [0.17, -0.17, 0.42]]];
  const turn = heavy
    ? [[0, [0.75, -0.35, 0.1]], [0.28, [1.9, -0.2, 0.2]], [0.42, [0.25, -0.15, 0.1]], [0.55, [-0.75, -0.3, 0]], [1, [0.75, -0.35, 0.1]]]
    : [[0, [0.55, -0.55, 0.15]], [0.25, [0.75, 0.75, 0.5]], [0.42, [0.1, -0.45, 0.9]], [0.55, [-0.15, -1.35, 1.1]], [1, [0.55, -0.55, 0.15]]];
  const B = sway(v, 0, curve(path, W));
  const M = joint(B, 0, 0, 0, ...curve(turn, W));
  const R = between('melee', 'melee', 0);
  const HR = handFrame(M, [0, 0, 0], R);
  drawHand(out, HR, R, tint);
  drawArm(out, HR.o, ELBOW.right, CAMERA.u, tint);
  if (v.toss) tossHand(out, v.toss, tint);
  else if (heavy) {
    const L = between('meleeL', 'meleeL', 0);
    const HL = handFrame(M, [0, 0, 0.2], L);
    drawHand(out, HL, L, tint);
    drawArm(out, HL.o, ELBOW.left, CAMERA.u, tint);
  }
  out.add(`melee.${id}`, M, tint);
  return { tip: at(M, 0, 0, 0.2), dot: null, M };
}
