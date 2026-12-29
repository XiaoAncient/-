// 會動的模型：敵人、手上的槍（都是方塊）。算出頂點塞進 batch，不碰 WebGL
import { TEX, STRIDE } from './fgeo.js';
import { WEAPONS } from '../../src/data/items.js';

const SKIN = [0.92, 0.72, 0.56];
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

// 槍：原點在握把上面，z 往前。[x0,y0,z0,x1,y1,z1,貼圖,顏色]；sight：瞄準線的高度；tip：槍口多前面
const m = TEX.metal;
const p = TEX.plank;
const GUNS = {
  pistol: { sight: 0.075, tip: 0.2, b: [[-0.016, 0, -0.05, 0.016, 0.05, 0.19, m, STEEL], [-0.014, -0.12, -0.05, 0.014, 0.01, 0.0, m, DARK], [-0.004, 0.05, 0.17, 0.004, 0.066, 0.18, m, DARK], [-0.012, 0.05, -0.045, -0.006, 0.066, -0.035, m, DARK], [0.006, 0.05, -0.045, 0.012, 0.066, -0.035, m, DARK]] },
  smg: { sight: 0.1, tip: 0.42, b: [[-0.022, -0.01, -0.12, 0.022, 0.06, 0.24, m, STEEL], [-0.01, 0.015, 0.24, 0.01, 0.04, 0.42, m, DARK], [-0.014, -0.13, -0.05, 0.014, 0, 0, m, DARK], [-0.013, -0.2, 0.1, 0.013, 0, 0.15, m, DARK], [-0.012, 0.0, -0.32, 0.012, 0.025, -0.12, m, DARK], [-0.004, 0.06, 0.2, 0.004, 0.09, 0.21, m, DARK]] },
  rifle: { sight: 0.115, tip: 0.72, b: [[-0.024, -0.02, -0.14, 0.024, 0.06, 0.22, m, STEEL], [-0.022, -0.012, 0.22, 0.022, 0.045, 0.46, p, WOOD], [-0.009, 0.01, 0.46, 0.009, 0.034, 0.72, m, DARK], [-0.014, -0.14, -0.08, 0.014, -0.01, -0.03, p, WOOD], [-0.015, -0.19, 0.08, 0.015, -0.01, 0.15, m, DARK], [-0.018, -0.07, -0.42, 0.018, 0.035, -0.14, p, WOOD], [-0.004, 0.034, 0.66, 0.004, 0.1, 0.67, m, DARK], [-0.012, 0.06, -0.04, -0.005, 0.1, -0.03, m, DARK], [0.005, 0.06, -0.04, 0.012, 0.1, -0.03, m, DARK]] },
  shotgun: { sight: 0.085, tip: 0.78, b: [[-0.024, -0.02, -0.12, 0.024, 0.055, 0.2, m, STEEL], [-0.013, 0.02, 0.2, 0.013, 0.05, 0.78, m, DARK], [-0.012, -0.01, 0.2, 0.012, 0.018, 0.66, m, DARK], [-0.024, -0.03, 0.32, 0.024, 0.025, 0.52, p, WOOD], [-0.018, -0.09, -0.42, 0.018, 0.02, -0.12, p, WOOD], [-0.004, 0.05, 0.75, 0.004, 0.07, 0.76, m, DARK]] },
  sniper: { sight: 0.12, tip: 0.95, b: [[-0.024, -0.03, -0.14, 0.024, 0.04, 0.46, p, WOOD], [-0.01, 0.02, 0.1, 0.01, 0.045, 0.95, m, DARK], [-0.018, -0.1, -0.44, 0.018, 0.02, -0.14, p, WOOD], [-0.022, 0.085, -0.06, 0.022, 0.13, 0.2, m, DARK], [-0.006, 0.04, 0.0, 0.006, 0.09, 0.02, m, DARK], [-0.006, 0.04, 0.12, 0.006, 0.09, 0.14, m, DARK], [0.02, 0.02, -0.02, 0.07, 0.035, -0.005, m, STEEL]] },
};
export const gunModel = (id) => GUNS[WEAPONS[id].type] ?? GUNS.rifle;

export function drawGun(b, M, id, k = 1) {
  for (const q of gunModel(id).b) b.box(M, ...q, k);
}

const COATS = [[0.42, 0.45, 0.32], [0.46, 0.38, 0.28], [0.34, 0.4, 0.46], [0.5, 0.34, 0.28], [0.38, 0.38, 0.36]];
const PANTS = [[0.28, 0.28, 0.3], [0.36, 0.32, 0.24], [0.24, 0.28, 0.36]];

// 拾荒者。頭的中心、身體的高度要和 fdata.js 的 BODY 對得上（看到哪裡就打得到哪裡）
export function drawScav(b, e, t, k = 1) {
  const x = e.px + (e.x - e.px) * t;
  const y = e.py + (e.y - e.py) * t;
  let M = facing(x, 0, y, e.yaw);
  if (e.dead) {
    // 往子彈飛的方向倒下去
    const a = Math.min(1, e.deadT / 0.45) ** 2 * (Math.PI / 2) * 0.97;
    const F = facing(x, 0.12 * Math.min(1, e.deadT / 0.45), y, e.fall ?? e.yaw);
    const T = joint(F, 0, 0, 0, -a);
    const d = e.yaw - (e.fall ?? e.yaw);
    M = joint(T, 0, 0, 0, 0, d);
  }
  const cloth = TEX.cloth;
  const coat = COATS[e.id % COATS.length];
  const pants = PANTS[e.id % PANTS.length];
  const run = e.dead ? 0 : Math.min(1, e.speed / 2);
  const s = Math.sin(e.walk * 3.2) * 0.6 * run;
  for (const [side, a] of [[-1, s], [1, -s]]) {
    const L = joint(M, side * 0.1, 0.82, 0, a);
    b.box(L, -0.08, -0.72, -0.09, 0.08, 0, 0.09, cloth, pants, k);
    b.box(L, -0.08, -0.82, -0.1, 0.08, -0.7, 0.15, cloth, [0.2, 0.17, 0.15], k);
  }
  const lean = joint(M, 0, 0.8, 0, e.flinch > 0 ? 0.15 : 0);
  b.box(lean, -0.22, 0, -0.13, 0.22, 0.66, 0.13, cloth, coat, k);
  b.box(lean, -0.17, 0.15, -0.27, 0.17, 0.58, -0.13, cloth, [0.33, 0.29, 0.2], k); // 背包
  b.box(lean, -0.23, 0.0, -0.14, 0.23, 0.07, 0.14, cloth, [0.2, 0.17, 0.12], k); // 皮帶
  // 頭：毛帽、臉、眼睛
  const H = joint(lean, 0, 0.82, 0);
  b.box(H, -0.13, -0.16, -0.13, 0.13, 0.08, 0.13, TEX.white, SKIN, k * 0.92);
  b.box(H, -0.142, 0.03, -0.142, 0.142, 0.165, 0.142, cloth, [coat[0] * 0.7, coat[1] * 0.6, coat[2] * 0.6], k);
  b.box(H, -0.085, -0.03, 0.125, -0.035, 0.01, 0.136, TEX.white, [0.12, 0.1, 0.1], k);
  b.box(H, 0.035, -0.03, 0.125, 0.085, 0.01, 0.136, TEX.white, [0.12, 0.1, 0.1], k);
  b.box(H, -0.1, -0.14, 0.122, 0.1, -0.07, 0.138, cloth, [0.38, 0.3, 0.24], k); // 鬍子
  // 手和槍：發現你就舉起來，平常槍口朝下
  const up = e.dead ? -1.1 : e.state === 'fight' ? 0 : -0.75;
  const A = joint(lean, 0.12, 0.52, 0.05, up);
  b.box(A, 0.02, -0.1, -0.06, 0.12, 0, 0.3, cloth, coat, k);
  b.box(joint(lean, -0.2, 0.5, 0.05, up, 0.5), -0.05, -0.1, -0.05, 0.05, 0, 0.42, cloth, coat, k);
  const G = joint(A, 0, 0.02, 0.34);
  b.box(G, -0.04, -0.1, -0.08, 0.05, 0, 0.0, TEX.white, SKIN, k * 0.9);
  drawGun(b, G, e.gun.id, k * 1.3);
}

// 手上的槍（鏡頭座標）。v：{ aim 0~1, kick, bob, lower 0~1（換槍、換彈放下去）, run }
export function drawViewGun(b, id, v, k) {
  const g = gunModel(id);
  const a = v.aim * v.aim * (3 - 2 * v.aim);
  const hip = [0.17, -0.2, 0.36];
  const ads = [0, -g.sight - 0.012, 0.36]; // 準星柱的頂端剛好在畫面中心下面，不會擋住目標
  const pos = hip.map((q, i) => q + (ads[i] - q) * a);
  const sway = 1 - a * 0.85;
  const M = joint(CAMERA, pos[0] + Math.cos(v.bob) * 0.012 * v.move * sway, pos[1] - Math.abs(Math.sin(v.bob)) * 0.014 * v.move * sway - v.lower * 0.22, pos[2] - v.kick * 0.5, v.kick * (1 - a * 0.6) - v.lower * 0.7 - v.run * 0.35, -0.05 * (1 - a) - v.run * 0.5, 0);
  const sleeve = [0.36, 0.4, 0.3];
  b.box(joint(M, 0.005, -0.1, -0.05, 0.35, 0.12), -0.035, -0.045, -0.45, 0.035, 0.03, -0.03, TEX.cloth, sleeve, k);
  b.box(M, -0.028, -0.12, -0.075, 0.03, -0.03, 0.012, TEX.white, SKIN, k * 0.85);
  const fore = g === GUNS.pistol ? -0.03 : Math.min(0.36, g.tip * 0.5);
  b.box(joint(M, -0.02, -0.07, fore, 0.5, 0.55), -0.035, -0.05, -0.5, 0.035, 0.02, -0.02, TEX.cloth, sleeve, k);
  b.box(M, -0.034, -0.065, fore - 0.045, 0.03, -0.015, fore + 0.045, TEX.white, SKIN, k * 0.85);
  drawGun(b, M, id, k * 1.5);
  return at(M, 0, g.sight * 0.4, g.tip);
}
