// 會動的模型：方塊、關節、手上的槍和換彈的動作（敵人在 fbody.js）。算出頂點塞進 batch，不碰 WebGL
import { TEX, STRIDE } from './fgeo.js';
import { WEAPONS } from '../../src/data/items.js';

export const SKIN = [0.92, 0.72, 0.56];
const STEEL = [0.3, 0.31, 0.34];
const DARK = [0.2, 0.2, 0.22];
const WOOD = [0.95, 0.72, 0.5];

export class Batch {
  constructor(max = 60000) {
    this.a = new Float32Array(max * STRIDE);
    this.max = max;
    this.n = 0;
  }
  clear() {
    this.n = 0;
  }
  vert(x, y, z, u, v, tex, r, g, b) {
    if (this.n >= this.max) return;
    const i = this.n++ * STRIDE;
    const a = this.a;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = u; a[i + 4] = v; a[i + 5] = tex; a[i + 6] = r; a[i + 7] = g; a[i + 8] = b;
  }
  // 方塊：座標是 M 裡面的（右、上、前）
  box(M, x0, y0, z0, x1, y1, z1, tex, col, k = 1) {
    for (const f of FACES) {
      const L = f.k * k;
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const c = f.c[i];
        const x = c[0] ? x1 : x0;
        const y = c[1] ? y1 : y0;
        const z = c[2] ? z1 : z0;
        const p = at(M, x, y, z);
        const u = f.ax === 0 ? z : x;
        const v = f.ax === 1 ? z : -y;
        this.vert(p[0], p[1], p[2], u, v, tex, col[0] * L, col[1] * L, col[2] * L);
      }
    }
  }
}
const FACES = [
  { ax: 0, k: 0.72, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] }, { ax: 0, k: 0.84, c: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
  { ax: 1, k: 0.5, c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] }, { ax: 1, k: 1.05, c: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]] },
  { ax: 2, k: 0.66, c: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }, { ax: 2, k: 0.92, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
];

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

// 槍：原點在握把上面，z 往前。[x0,y0,z0,x1,y1,z1,貼圖,顏色,會動的零件]
// sight：瞄準線的高度；tip：槍口多前面；fore：左手扶哪裡；mag：彈匣口；rack：左手拉槍機的地方
const m = TEX.metal;
const p = TEX.plank;
const GUNS = {
  pistol: {
    sight: 0.075, tip: 0.2, fore: [-0.012, -0.06, -0.01], mag: [0, -0.13, -0.025], rack: [0, 0.045, -0.02],
    b: [[-0.015, 0, -0.045, 0.015, 0.022, 0.18, m, DARK], [-0.016, 0.022, -0.05, 0.016, 0.052, 0.19, m, STEEL, 'slide'], [-0.014, -0.12, -0.05, 0.014, 0.01, 0.0, m, DARK], [-0.011, -0.13, -0.045, 0.011, -0.02, -0.005, m, STEEL, 'mag'],
      [-0.004, 0.05, 0.17, 0.004, 0.066, 0.18, m, DARK, 'slide'], [-0.012, 0.05, -0.045, -0.006, 0.066, -0.035, m, DARK, 'slide'], [0.006, 0.05, -0.045, 0.012, 0.066, -0.035, m, DARK, 'slide']],
  },
  smg: {
    sight: 0.1, tip: 0.42, fore: [0, -0.02, 0.2], mag: [0, -0.18, 0.125], rack: [0.03, 0.045, 0.12],
    b: [[-0.022, -0.01, -0.12, 0.022, 0.06, 0.24, m, STEEL], [-0.01, 0.015, 0.24, 0.01, 0.04, 0.42, m, DARK], [-0.014, -0.13, -0.05, 0.014, 0, 0, m, DARK], [-0.013, -0.2, 0.1, 0.013, 0, 0.15, m, DARK, 'mag'],
      [-0.012, 0.0, -0.32, 0.012, 0.025, -0.12, m, DARK], [-0.004, 0.06, 0.2, 0.004, 0.09, 0.21, m, DARK], [0.02, 0.035, 0.1, 0.045, 0.05, 0.115, m, STEEL, 'bolt']],
  },
  rifle: {
    sight: 0.115, tip: 0.72, fore: [0, -0.03, 0.34], mag: [0, -0.17, 0.115], rack: [0.035, 0.035, 0.06],
    b: [[-0.024, -0.02, -0.14, 0.024, 0.06, 0.22, m, STEEL], [-0.022, -0.012, 0.22, 0.022, 0.045, 0.46, p, WOOD], [-0.009, 0.01, 0.46, 0.009, 0.034, 0.72, m, DARK], [-0.014, -0.14, -0.08, 0.014, -0.01, -0.03, p, WOOD], [-0.015, -0.19, 0.08, 0.015, -0.01, 0.15, m, DARK, 'mag'],
      [-0.018, -0.07, -0.42, 0.018, 0.035, -0.14, p, WOOD], [-0.004, 0.034, 0.66, 0.004, 0.1, 0.67, m, DARK], [-0.012, 0.06, -0.04, -0.005, 0.1, -0.03, m, DARK], [0.005, 0.06, -0.04, 0.012, 0.1, -0.03, m, DARK], [0.022, 0.03, 0.05, 0.052, 0.045, 0.065, m, DARK, 'bolt']],
  },
  shotgun: {
    sight: 0.085, tip: 0.78, fore: [0, -0.035, 0.42], mag: [0, -0.03, 0.09], rack: [0, -0.035, 0.42],
    b: [[-0.024, -0.02, -0.12, 0.024, 0.055, 0.2, m, STEEL], [-0.013, 0.02, 0.2, 0.013, 0.05, 0.78, m, DARK], [-0.012, -0.01, 0.2, 0.012, 0.018, 0.66, m, DARK], [-0.024, -0.03, 0.32, 0.024, 0.025, 0.52, p, WOOD, 'pump'], [-0.018, -0.09, -0.42, 0.018, 0.02, -0.12, p, WOOD], [-0.004, 0.05, 0.75, 0.004, 0.07, 0.76, m, DARK]],
  },
  sniper: {
    sight: 0.12, tip: 0.95, fore: [0, -0.035, 0.34], mag: [0, -0.08, 0.12], rack: [0.06, 0.03, -0.01],
    b: [[-0.024, -0.03, -0.14, 0.024, 0.04, 0.46, p, WOOD], [-0.01, 0.02, 0.1, 0.01, 0.045, 0.95, m, DARK], [-0.018, -0.1, -0.44, 0.018, 0.02, -0.14, p, WOOD], [-0.022, 0.085, -0.06, 0.022, 0.13, 0.2, m, DARK], [-0.006, 0.04, 0.0, 0.006, 0.09, 0.02, m, DARK], [-0.006, 0.04, 0.12, 0.006, 0.09, 0.14, m, DARK],
      [0.02, 0.02, -0.02, 0.07, 0.035, -0.005, m, STEEL, 'bolt'], [-0.014, -0.075, 0.07, 0.014, -0.02, 0.17, m, DARK, 'mag']],
  },
};
export const gunModel = (id) => GUNS[WEAPONS[id].type] ?? GUNS.rifle;

// move：會動的零件 → 移多少 [x,y,z]，null 就不畫
export function drawGun(b, M, id, k = 1, move = {}) {
  for (const [x0, y0, z0, x1, y1, z1, tex, col, part] of gunModel(id).b) {
    const o = part && part in move ? move[part] : ZERO;
    if (o) b.box(M, x0 + o[0], y0 + o[1], z0 + o[2], x1 + o[0], y1 + o[1], z1 + o[2], tex, col, k);
  }
}
const ZERO = [0, 0, 0];

// ---------- 手上的動作 ----------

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
  return { hand, mag, bolt, tilt, bump, reach, turn: empty ? key([[0.58, 0], [0.78, 1], [0.88, 1], [1, 0]], u) : 0 };
}

// 塞霰彈：手一直繞圈（往下拿一發 → 送到裝彈口 → 往前推進去 → 再往下），中間不停頓
// u：這一發塞到哪裡（1 是塞好了；第一發從負的開始，手從護木過來）；lead：第一發多花的時間（幾發的長度）
// k：0～1，槍翻過來多少（開始、結束都慢慢來）
const FEED = [[0, [0, -0.06, 0.1]], [0.4, [-0.1, -0.33, -0.05]], [0.72, [-0.005, -0.07, 0.03]], [0.9, [0, -0.034, 0.13]]];
const FEED_LOOP = [...FEED.slice(-2).map(([t, v]) => [t - 1, v]), ...FEED, ...FEED.slice(0, 2).map(([t, v]) => [t + 1, v])];
export function shellPose(g, u, k, first = false, lead = 0) {
  const path = first ? [[-lead, g.fore], ...FEED.slice(1), ...FEED.slice(0, 2).map(([t, v]) => [t + 1, v])] : FEED_LOOP;
  const at3 = curve(path, u);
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

const GRIP = [0.001, -0.075, -0.03]; // 右手握把
const SLEEVE = [0.36, 0.4, 0.3];
function hand(b, M, at3, k, yaw, pitch) {
  const [x, y, z] = at3;
  b.box(M, x - 0.032, y - 0.03, z - 0.045, x + 0.032, y + 0.025, z + 0.045, TEX.white, SKIN, k * 0.85);
  b.box(joint(M, x, y - 0.01, z - 0.02, pitch, yaw), -0.035, -0.04, -0.5, 0.035, 0.03, -0.02, TEX.cloth, SLEEVE, k);
}

// 手上的槍（鏡頭座標）。v：{ aim 0~1, kick, push, bob, move, lower 0~1（換槍、趴下時放下去）, run, lean,
//   reload：null 或 { u, empty }，feed：塞霰彈 { k, u, first, lead, on }，cycle：null 或 0~1，slide：滑套往後（剛開完槍）}
export function drawViewGun(b, id, v, k) {
  const g = gunModel(id);
  const type = WEAPONS[id].type;
  const pistol = g === GUNS.pistol;
  let fore = g.fore;
  let right = null; // 右手離開握把的時候在哪裡
  let shell = false;
  let tilt = 0;
  let lift = 0;
  let turn = 0;
  let nudge = 0;
  let grab = 0;
  let dip = 0;
  const move = { slide: [0, 0, -0.035 * v.slide], bolt: [0, 0, -0.05 * v.slide] };
  if (v.feed?.k > 0) {
    const q = shellPose(g, v.feed.u, v.feed.k, v.feed.first, v.feed.lead);
    fore = q.hand;
    shell = v.feed.on && q.shell;
    dip = q.dip;
    tilt = q.tilt;
    nudge = q.push;
    lift = q.push * 0.012 - q.reach * 0.016;
  } else if (v.reload) {
    const q = magPose(g, v.reload.u, v.reload.empty, pistol);
    fore = q.hand;
    tilt = q.tilt;
    lift = q.bump * 0.016 - q.reach * 0.018;
    turn = q.turn;
    move.mag = q.mag;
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
      right = GRIP.map((n, i) => n + (on[i] - n) * q.grab);
      grab = q.grab;
    }
    tilt = q.tilt * 0.35;
  }
  const a = v.aim * v.aim * (3 - 2 * v.aim);
  const hip = [0.17, -0.2, 0.36];
  const ads = [0, -g.sight - 0.012, 0.36]; // 準星柱的頂端剛好在畫面中心下面，不會擋住目標
  const pos = hip.map((q, i) => q + (ads[i] - q) * a);
  const sway = 1 - a * 0.85;
  const M = joint(
    CAMERA,
    pos[0] + Math.cos(v.bob) * 0.012 * v.move * sway - tilt * 0.08,
    pos[1] - Math.abs(Math.sin(v.bob)) * 0.014 * v.move * sway - v.lower * 0.26 + tilt * 0.115 + lift,
    pos[2] - v.push * (1 - a * 0.35) + tilt * 0.13 + nudge * 0.022,
    v.kick * (1.1 - a * 0.75) - v.lower * 0.7 - v.run * 0.35 + tilt * 0.3 + nudge * 0.035,
    -0.05 * (1 - a) - v.run * 0.5 + tilt * 0.12 + v.kickYaw * 0.6,
    tilt * 0.75 + nudge * 0.06 - turn * 1.05 + v.lean * 0.1 * (1 - a), // 換彈匣時槍的底部翻過來，看得到彈匣口；拉槍機時翻到另一邊
  );
  hand(b, M, right ?? GRIP, k, 0.12 + grab * 0.38, 0.35);
  hand(b, M, fore, k, 0.55, 0.5);
  if (shell) {
    const S = joint(M, fore[0], fore[1] + 0.034, fore[2], -dip * 0.9);
    b.box(S, -0.012, -0.012, 0.004, 0.012, 0.012, 0.06, TEX.white, [0.7, 0.16, 0.12], k);
    b.box(S, -0.0125, -0.0125, -0.01, 0.0125, 0.0125, 0.004, TEX.metal, [1.3, 1.05, 0.5], k); // 黃銅底
  }
  drawGun(b, M, id, k * 1.5, move);
  return at(M, 0, g.sight * 0.4, g.tip);
}
