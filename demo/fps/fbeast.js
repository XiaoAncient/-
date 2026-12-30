// 野狗：模型（純計算）和動作。大小要和 fdata.js 的 SHAPES.dog 對得上（看到哪裡就打得到哪裡）。霧屍、霧中人是人的樣子，在 fsoldier.js、fbody.js
import { Geo, ring } from './fshape.js';
import { SHAPES } from './fdata.js';
import { facing, joint, key } from './fmodel.js';

const RAD = Math.PI / 180;
const FUR = [0.62, 0.47, 0.33];
const DARK = [0.4, 0.31, 0.24];
const LIGHT = [0.85, 0.66, 0.47];
const UP = 0.23; // 上半截腿多長
const LOW = 0.24;

// 原點：身體在身體中間、頭在脖子上端、腿在關節
export function buildDog() {
  const S = SHAPES.dog;
  const z = (list, x = 0) => list.map(([d, y, a, b]) => ring(x, y, d, a, b, 2.2, 16));
  const body = new Geo(4000).set('cloth', FUR);
  // 屁股 → 肚子 → 胸口 → 脖子
  body.loft(z([[-0.47, 0.05, 0.03, 0.04], [-0.44, 0.04, 0.085, 0.1], [-0.34, 0.02, 0.115, 0.15], [-0.18, 0.02, 0.1, 0.13], [0, 0.0, 0.115, 0.15], [0.17, -0.02, 0.13, 0.185], [0.29, 0.02, 0.115, 0.165], [0.39, 0.09, 0.085, 0.115], [0.47, 0.13, 0.07, 0.08]]));
  body.set('cloth', DARK); // 背上的深色毛
  body.loft(z([[-0.42, 0.12, 0.03, 0.03], [-0.3, 0.145, 0.06, 0.035], [0, 0.13, 0.055, 0.035], [0.22, 0.14, 0.065, 0.04], [0.38, 0.185, 0.045, 0.03]]));
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) body.set('cloth', FUR.map((c) => c * 0.8)).loft(z([[-0.02 + i * 0.05, -0.02, 0.006, 0.08], [0.005 + i * 0.05, -0.02, 0.008, 0.09]], s * 0.117)); // 瘦到看得到肋骨
  const head = new Geo(4000).set('cloth', FUR);
  head.loft(z([[-0.07, 0, 0.055, 0.06], [-0.02, 0.015, 0.082, 0.085], [0.05, 0.015, 0.078, 0.078], [0.1, 0, 0.055, 0.058]]));
  head.set('cloth', LIGHT);
  head.loft(z([[0.085, -0.008, 0.044, 0.043], [0.16, -0.018, 0.034, 0.032], [0.205, -0.02, 0.026, 0.024], [0.215, -0.02, 0.012, 0.012]]));
  head.set('leather', [0.1, 0.08, 0.08]);
  head.box(-0.014, -0.012, 0.2, 0.014, 0.008, 0.222, 0.005);
  head.box(-0.03, -0.038, 0.1, 0.03, -0.034, 0.2, 0); // 嘴的線
  head.set('plaster', [1.1, 1.05, 0.9]);
  for (const s of [-1, 1]) for (const d of [0.13, 0.155, 0.19]) head.box(s * 0.022 - 0.003, -0.05, d, s * 0.022 + 0.003, -0.033, d + 0.007, 0.001);
  head.set('polymer', [2.4, 1.8, 0.6]); // 眼睛反光
  for (const s of [-1, 1]) head.box(s * 0.042 - 0.007, 0.028, 0.083, s * 0.042 + 0.007, 0.042, 0.096, 0.003);
  head.set('cloth', DARK);
  for (const s of [-1, 1]) head.loft([[0.05, 0.032, 0.012], [0.09, 0.03, 0.01], [0.135, 0.008, 0.004]].map(([y, a, b]) => ring(0, 0, 0, a, b, 2, 8).map(([p, q]) => [s * (0.052 + (y - 0.05) * 0.25) + p, y, -0.015 + q])));
  const jaw = new Geo(500).set('cloth', LIGHT.map((c) => c * 0.9));
  jaw.loft(z([[0, 0, 0.035, 0.014], [0.09, 0, 0.026, 0.011], [0.12, 0.002, 0.012, 0.007]]));
  const leg = (r0, r1, len, col) => {
    const g = new Geo(800).set('cloth', col);
    g.loft([[0.05, r0 * 0.8], [0, r0], [-len * 0.6, r1 * 1.1], [-len, r1]].map(([y, r]) => ring(0, 0, 0, r * 0.75, r, 2.2, 10).map(([a, b]) => [a, y, b])));
    return g;
  };
  const low = leg(0.034, 0.022, LOW - 0.03, FUR);
  low.set('cloth', DARK).loft([[-0.03, 0.02, 0.012], [0.01, 0.03, 0.018], [0.05, 0.028, 0.014], [0.065, 0.014, 0.008]].map(([d, a, b]) => ring(0, -LOW + b, d, a, b, 2.4, 10)));
  const tail = new Geo(600).set('cloth', FUR);
  tail.loft(z([[0, 0, 0.028, 0.028], [0.12, 0, 0.03, 0.032], [0.28, 0, 0.02, 0.022], [0.34, 0, 0.006, 0.006]]));
  return { body, head, jaw, thigh: leg(0.075, 0.036, UP, FUR), shin: low, tail };
}

// 每隻狗畫面上的狀態
export const newDog = () => ({ go: 0, breath: Math.random() * 6, pit: 0, pitV: 0, hitN: 0, last: null });
export function animateDog(A, e, dt, spring) {
  const v = Math.hypot(e.x - e.px, e.y - e.py) * 60;
  A.go += (v - A.go) * (1 - Math.exp(-9 * dt));
  A.breath += dt * (e.hot ? 7 : 2.4);
  if (A.hitN !== e.hitN) {
    A.hitN = e.hitN;
    A.pitV += 240 * e.hitPow;
  }
  spring(A, 'pit', 0, 14, 0.5, dt);
}

// strike：撲咬做到哪裡（秒，沒在咬是 null）
export function drawDog(out, e, t, A, strike) {
  const S = SHAPES.dog;
  const x = e.px + (e.x - e.px) * t;
  const y = e.py + (e.y - e.py) * t;
  const T = e.dead ? Math.max(0, e.deadT + (t - 1) / 60) : 0;
  const fall = e.dead ? key([[0, 0], [0.45, 1.06], [0.55, 0.98], [0.65, 1]], T) : 0;
  const side = e.death?.side ?? 1;
  const yaw = e.dead ? e.yaw : e.pyaw + Math.atan2(Math.sin(e.yaw - e.pyaw), Math.cos(e.yaw - e.pyaw)) * t;
  const run = Math.min(1, A.go / 4.5);
  const amp = Math.min(1, A.go / 1.2) * (1 - Math.min(1, fall * 2));
  const ph = (e.pwalk + (e.walk - e.pwalk) * t) * (4.4 - run * 1.6);
  const bite = strike === null || e.dead ? 0 : key([[0, 0], [0.18, -1], [0.34, 1], [0.7, 0]], strike); // 先蹲低再撲上去
  const bob = Math.sin(ph * 2) * 0.02 * amp;
  const M = facing(x, 0, y, yaw);
  const H = S.z + bob - Math.max(0, -bite) * 0.08 + Math.max(0, bite) * 0.12;
  const B = joint(M, side * 0.1 * fall, H + (0.13 - H) * Math.min(1, fall), Math.max(0, bite) * 0.25, (Math.sin(ph * 2 + 1) * 5 * run + A.pit * 0.4 + bite * 14) * RAD, 0, fall * 88 * RAD * side);
  const bones = { body: B };
  const put = (tag, name, J) => {
    bones[tag] = J;
    out.add(`dog.${name}`, J, 1, tag);
  };
  put('torso', 'body', B);
  const N = joint(B, 0, S.head[1] - S.z, S.head[0] - 0.03, (e.hot ? -4 : -14) * RAD * (1 - fall) + Math.sin(A.breath) * 0.02 + bite * 0.3, (e.dead ? 0 : Math.sin(A.breath * 0.23) * 0.25 * (1 - amp)), 0);
  put('head', 'head', N);
  put('jaw', 'jaw', joint(N, 0, -0.045, 0.085, -(0.12 + (e.hot ? 0.22 : 0) + Math.max(0, bite) * 0.5 + 0.06 * Math.sin(A.breath) + fall * 0.2)));
  put('tail', 'tail', joint(B, 0, 0.07, -0.45, Math.PI + (e.hot ? -0.1 : 0.7), Math.sin(ph) * 0.25 * amp));
  for (const [i, [sx, d, off]] of [[-1, 0.24, 0], [1, 0.24, Math.PI], [-1, -0.31, run > 0.6 ? 2.4 : Math.PI], [1, -0.31, run > 0.6 ? 2.9 : 0]].entries()) {
    const s = Math.sin(ph + off);
    const c = Math.cos(ph + off);
    const back = d < 0;
    const stiff = fall * (back ? -18 : 22);
    const a = s * (26 + 16 * run) * amp + (back ? 14 : 6) + stiff + bite * (back ? -18 : 34);
    const bend = -(back ? 34 : 14) - Math.max(0, c) * 48 * amp - Math.max(0, -bite) * 25;
    // 站著的時候腳剛好踩在地上
    const L = joint(B, sx * 0.075, -0.03, d, a * RAD);
    put(`leg${i}`, 'thigh', L);
    put(`paw${i}`, 'shin', joint(L, 0, -UP, 0, (back ? -bend * 0.2 + bend : bend) * RAD));
  }
  return bones;
}
