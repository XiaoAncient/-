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
export function magPose(g, u, empty, pistol) {
  const e = empty ? 0.72 : 1; // 換彈匣的部分佔多少
  const t = Math.min(1, u / e);
  const down = [g.mag[0] - 0.1, g.mag[1] - 0.3, g.mag[2] - 0.12]; // 手伸到身上拿新的
  const hand = key([[0, g.fore], [0.2, g.mag], [0.27, g.mag], [0.45, down], [0.55, down], [0.76, [g.mag[0], g.mag[1] - 0.03, g.mag[2]]], [0.82, g.mag], [0.88, g.mag], [1, empty ? g.rack : g.fore]], t);
  const off = key([[0.27, 0], [0.45, 1], [0.55, 1], [0.76, 0.1], [0.82, 0]], t);
  const mag = off > 0.98 ? null : [(down[0] - g.mag[0]) * off, (down[1] - g.mag[1]) * off, (down[2] - g.mag[2]) * off];
  let bolt = 0;
  let h = hand;
  if (empty) {
    const back = pistol ? -0.045 : -0.08;
    bolt = pistol ? key([[0, back], [0.88, back], [0.9, 0]], u) : key([[0.76, 0], [0.86, back], [0.88, back], [0.9, 0]], u); // 手槍打光了滑套停在後面
    if (u > e) h = key([[0.72, g.rack], [0.76, g.rack], [0.86, [g.rack[0], g.rack[1], g.rack[2] + back]], [0.9, g.rack], [1, g.fore]], u);
  }
  const tilt = key([[0, 0], [0.16, 1], [0.84, 1], [1, 0]], u);
  const bump = key([[0.78, 0], [0.82, 1], [0.9, 0]], t); // 拍進去的時候槍往上頂一下
  return { hand: h, mag, bolt, tilt, bump, turn: empty ? key([[0.7, 0], [0.76, 1], [0.92, 1], [1, 0]], u) : 0 };
}

// 塞一發霰彈：手從下面拿一發上來，往前推進去
export function shellPose(g, u) {
  const low = [-0.08, -0.26, 0.0];
  const port = [0, -0.055, 0.06];
  return { hand: key([[0, port], [0.35, low], [0.7, port], [0.9, [0, -0.045, 0.13]], [1, port]], u), shell: u > 0.3 && u < 0.92, tilt: 1 };
}

// 打完一發之後拉一次（泵動、栓動）。u：離上一發過了多少（0～1）
export function cyclePose(type, u) {
  if (type === 'shotgun') return { pump: key([[0.28, 0], [0.42, -0.11], [0.48, -0.11], [0.64, 0]], u), tilt: key([[0.2, 0], [0.42, 1], [0.8, 0]], u) };
  return { bolt: key([[0.36, 0], [0.5, -0.1], [0.56, -0.1], [0.7, 0]], u), lift: key([[0.28, 0], [0.36, 1], [0.7, 1], [0.78, 0]], u), tilt: key([[0.18, 0], [0.36, 1], [0.72, 1], [0.95, 0]], u) };
}

const SLEEVE = [0.36, 0.4, 0.3];
function hand(b, M, at3, k, yaw, pitch) {
  const [x, y, z] = at3;
  b.box(M, x - 0.032, y - 0.03, z - 0.045, x + 0.032, y + 0.025, z + 0.045, TEX.white, SKIN, k * 0.85);
  b.box(joint(M, x, y - 0.01, z - 0.02, pitch, yaw), -0.035, -0.04, -0.5, 0.035, 0.03, -0.02, TEX.cloth, SLEEVE, k);
}

// 手上的槍（鏡頭座標）。v：{ aim 0~1, kick, push, bob, move, lower 0~1（換槍、趴下時放下去）, run, lean,
//   reload：null 或 { u, empty, shell }，cycle：null 或 0~1，slide：滑套往後（剛開完槍）}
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
  const move = { slide: [0, 0, -0.035 * v.slide], bolt: [0, 0, -0.05 * v.slide] };
  if (v.reload) {
    const q = v.reload.shell ? shellPose(g, v.reload.u) : magPose(g, v.reload.u, v.reload.empty, pistol);
    fore = q.hand;
    shell = Boolean(q.shell);
    tilt = q.tilt;
    lift = (q.bump ?? 0) * 0.02;
    turn = q.turn ?? 0;
    if ('mag' in q) move.mag = q.mag;
    if (q.bolt) move.slide = move.bolt = [0, 0, q.bolt];
  } else if (v.cycle !== null) {
    const q = cyclePose(type, v.cycle);
    if (q.pump) {
      move.pump = [0, 0, q.pump];
      fore = [fore[0], fore[1], fore[2] + q.pump];
    }
    if (q.lift) {
      move.bolt = [-0.01 * q.lift, 0.03 * q.lift, q.bolt];
      right = [g.rack[0], g.rack[1] + 0.03 * q.lift, g.rack[2] + q.bolt];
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
    pos[2] - v.push * (1 - a * 0.35) + tilt * 0.13,
    v.kick * (1.1 - a * 0.75) - v.lower * 0.7 - v.run * 0.35 + tilt * 0.3,
    -0.05 * (1 - a) - v.run * 0.5 + tilt * 0.12 + v.kickYaw * 0.6,
    tilt * 0.75 - turn * 1.05 + v.lean * 0.1 * (1 - a), // 換彈匣時槍的底部翻過來，看得到彈匣口；拉槍機時翻到另一邊
  );
  hand(b, M, right ?? [0.001, -0.075, -0.03], k, right ? 0.5 : 0.12, 0.35);
  hand(b, M, fore, k, 0.55, 0.5);
  if (shell) b.box(M, fore[0] - 0.012, fore[1] + 0.022, fore[2] - 0.01, fore[0] + 0.012, fore[1] + 0.046, fore[2] + 0.06, TEX.white, [0.7, 0.16, 0.12], k);
  drawGun(b, M, id, k * 1.5, move);
  return at(M, 0, g.sight * 0.4, g.tip);
}
