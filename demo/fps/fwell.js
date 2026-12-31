// 大樓的樓梯間：貫穿每一層的一整座，畫的時候搬到現在這一層的位置。純計算，不碰 WebGL
// 形狀和 fray.js 的 shaft（子彈、視線）、fstack.js 的 liftAt（站多高）是同一套：A 道往上半層 → 平台 → B 道再往上半層
import { STACKS, WALL_H } from './fdata.js';
import { HALF, STEP_T } from './fstack.js';
import { Geo } from './fshape.js';

const RISE = 0.175; // 一階大約多高
const BAND = 1.1; // 牆下半截的顏色到多高
// 七段數字，畫幾樓用：上、左上、右上、中、左下、右下、下
const SEG = { 1: '0010010', 2: '1011101', 3: '1011011', 4: '0111010', F: '1101100', R: '1111100' };
const BARS = [[0, 0.88, 1, 1], [0, 0.5, 0.2, 1], [0.8, 0.5, 1, 1], [0, 0.44, 1, 0.56], [0, 0, 0.2, 0.5], [0.8, 0, 1, 0.5], [0, 0, 1, 0.12]];

// look：fgeo.js 的 STYLE（牆的材質、顏色、下半截的顏色）。座標：x、y 從大樓的左上角算，高度從 1 樓的地板算
export function buildWell(stack, look, topName = null) {
  const S = STACKS[stack.name];
  const g = new Geo(6000);
  const { floor: H } = stack;
  const n = stack.at.length;
  const [X, E, D, R] = [S.x, S.edge, S.dir, S.run];
  const Y = (s) => E + D * s;
  const top = (n - 1) * H + WALL_H;
  // 平台的牆上有一盞緊急照明，越遠越暗
  const glow = (x, z, s) => {
    let d = 9;
    for (let f = 0; f + 1 < n; f++) d = Math.min(d, Math.hypot(x - X - HALF, s - R - 1, (z - (f + 0.5) * H - 2) * 0.8));
    return 0.2 + 0.3 * Math.max(0, 1 - d / 4);
  };
  const V = (x, z, s, nn, u, v) => {
    g.sky = glow(x, z, s);
    g.vert([x, z, Y(s)], nn, u, v);
  };
  const quad = (P, nn, uv) => {
    for (const i of [0, 1, 2, 0, 2, 3]) V(...P[i], nn, ...uv(P[i]));
  };
  const mat = look[1];
  const col = look[3]?.[1] ?? [1, 1, 1];
  const low = look[5] ?? [0.6, 0.6, 0.6];
  const k = 1 / 2.5;
  // 直的牆：側面（x 固定）和正面（s 固定），切成小塊亮度才會漸層
  const cut = (a, b, step) => {
    const m = Math.max(1, Math.round((b - a) / step));
    return Array.from({ length: m }, (_, i) => [a + ((b - a) * i) / m, a + ((b - a) * (i + 1)) / m]);
  };
  const side = (x, nx, s0, s1, z0, z1) => {
    for (const [a, b] of cut(s0, s1, 1)) for (const [c, d] of cut(z0, z1, 1.05)) quad([[x, c, a], [x, c, b], [x, d, b], [x, d, a]], [nx, 0, 0], (p) => [p[2] * k, -p[1] * k]);
  };
  const face = (s, ns, x0, x1, z0, z1) => {
    if (z1 > z0 + 1e-6) for (const [a, b] of cut(x0, x1, 1)) for (const [c, d] of cut(z0, z1, 1.05)) quad([[a, c, s], [b, c, s], [b, d, s], [a, d, s]], [0, 0, ns * D], (p) => [p[0] * k, -p[1] * k]);
  };
  const flat = (z, x0, x1, s0, s1, up) => {
    for (const [a, b] of cut(x0, x1, 1)) quad([[a, z, s0], [b, z, s0], [b, z, s1], [a, z, s1]], [0, up, 0], (p) => [p[0] * k, p[2] * k]);
  };
  const box = (x0, z0, s0, x1, z1, s1, e = 0, skip = '') => {
    g.sky = glow((x0 + x1) / 2, (z0 + z1) / 2, (s0 + s1) / 2);
    g.box(x0, z0, Math.min(Y(s0), Y(s1)), x1, z1, Math.max(Y(s0), Y(s1)), e, skip);
  };

  g.set(mat, col);
  face(R + 1, -1, X, X + 3, 0, top);
  side(X, 1, 0, R + 1, 0, top);
  side(X + 3, -1, 0, R + 1, 0, top);
  side(X + 1, -1, 0, R, 0, top); // 中間的牆：兩面和盡頭
  side(X + 2, 1, 0, R, 0, top);
  face(R, 1, X + 1, X + 2, 0, top);
  for (let f = 0; f < n; f++) {
    // 樓梯口：兩道上面的牆，還有這一層沒有的那一道
    const over = Math.min(top, (f + 1) * H);
    // 往裡面 2 公分：外面那一面是地圖塊畫的，疊在一起會閃
    face(0.02, 1, X, X + 1, f + 1 < n ? f * H + WALL_H : f * H, over);
    face(0.02, 1, X + 2, X + 3, f ? f * H + WALL_H : 0, over);
  }
  g.set('plaster', [0.86, 0.87, 0.82]);
  flat(top, X, X + 3, 0, R + 1, -1);

  const steps = Math.round(H / 2 / RISE);
  const [r, t] = [H / 2 / steps, R / steps];
  for (let f = 0; f + 1 < n; f++) {
    // 兩段樓梯：[左邊的 x, 從哪裡開始, 往平台走是升還是降]
    for (const [x, z, way] of [[X, f * H, 1], [X + 2, (f + 1) * H, -1]]) {
      const at = (s) => z + (way * H * s) / 2 / R;
      for (let i = 0; i < steps; i++) {
        const h = z + way * (i + 0.5) * r;
        const front = way > 0 ? i * t : (i + 1) * t; // 階梯的邊
        g.set('concrete', [0.82, 0.82, 0.8]);
        box(x, h - r - 0.02, i * t, x + 1, h, (i + 1) * t, 0, 'x-x+y-');
        g.set('rust', [0.95, 0.85, 0.3]); // 黃色防滑條
        box(x + 0.02, h - 0.02, front, x + 0.98, h + 0.004, front + way * 0.035);
      }
      // 樓梯底
      g.set('plaster', [0.7, 0.71, 0.68]);
      quad([[x, at(0) - STEP_T, 0], [x + 1, at(0) - STEP_T, 0], [x + 1, at(R) - STEP_T, R], [x, at(R) - STEP_T, R]], [0, -1, 0], (p) => [p[0] * k, p[2] * k]);
      // 兩邊的牆：下半截的顏色、跟著樓梯走的扶手
      for (const [w, nx] of [[x, 1], [x + 1, -1]]) {
        const q = w + nx * 0.004;
        g.set(mat, low);
        for (const [a, b] of cut(0, R, 1)) quad([[q, at(a), a], [q, at(b), b], [q, at(b) + BAND, b], [q, at(a) + BAND, a]], [nx, 0, 0], (p) => [p[2] * k, -p[1] * k]);
        const [m0, m1] = [w + nx * 0.05, w + nx * 0.095];
        const rail = (a, b, h0, h1) => {
          const P = (m, s, h) => [m, at(s) + h, s];
          const uv = (p) => [p[2] * 4, p[0] * 4];
          quad([P(m0, a, h1), P(m1, a, h1), P(m1, b, h1), P(m0, b, h1)], [0, 1, 0], uv);
          quad([P(m0, a, h0), P(m1, a, h0), P(m1, b, h0), P(m0, b, h0)], [0, -1, 0], uv);
          quad([P(m1, a, h0), P(m1, b, h0), P(m1, b, h1), P(m1, a, h1)], [nx, 0, 0], uv);
          quad([P(m0, a, h0), P(m0, b, h0), P(m0, b, h1), P(m0, a, h1)], [-nx, 0, 0], uv);
          quad([P(m0, a, h0), P(m1, a, h0), P(m1, a, h1), P(m0, a, h1)], [0, 0, -D], uv);
          quad([P(m0, b, h0), P(m1, b, h0), P(m1, b, h1), P(m0, b, h1)], [0, 0, D], uv);
        };
        g.set('gunmetal', [0.6, 0.62, 0.6]);
        rail(0.12, R - 0.05, 0.9, 0.945);
        for (const s of [0.35, R / 2, R - 0.35]) box(Math.min(w, m1), at(s) + 0.86, s - 0.015, Math.max(w, m1), at(s) + 0.9, s + 0.015);
      }
    }
    // 平台：地板、底、牆的下半截
    const z = (f + 0.5) * H;
    g.set('concrete', [0.78, 0.78, 0.76]);
    flat(z, X, X + 3, R, R + 1, 1);
    g.set('plaster', [0.7, 0.71, 0.68]);
    flat(z - STEP_T, X, X + 3, R, R + 1, -1);
    face(R, -1, X, X + 1, z - STEP_T, z - r / 2);
    face(R, -1, X + 2, X + 3, z - STEP_T, z);
    g.set(mat, low);
    face(R + 0.996, -1, X, X + 3, z, z + BAND);
    face(R + 0.004, 1, X + 1, X + 2, z, z + BAND);
    side(X + 0.004, 1, R, R + 1, z, z + BAND);
    side(X + 2.996, -1, R, R + 1, z, z + BAND);
    // 緊急照明、幾樓
    const c = X + HALF;
    g.set('gunmetal', [0.4, 0.42, 0.4]);
    box(c - 0.2, z + 1.98, R + 0.93, c + 0.2, z + 2.12, R + 1, 0.01);
    g.set('glow', [0.62, 0.5, 0.26]);
    box(c - 0.17, z + 1.94, R + 0.94, c + 0.17, z + 1.98, R + 0.99);
    // 往上走的人看到「上面那層 ↑」，往下走的人看到「下面那層 ↓」
    for (const [x, q, way] of [[X + 0.5, f + 1, 1], [X + 2.5, f, -1]]) plate(R + 0.985, x, z + 1.5, q, way);
  }
  // 每一層的樓梯口：兩道中間的牆上寫幾樓
  for (let f = 0; f < n; f++) plate(-0.015, X + HALF, f * H + 1.62, f, 0);

  // 一塊牌子：幾樓，way 1 有往上的箭頭、-1 往下
  function plate(s, x, z, f, way) {
    const flip = -D; // 看的人的右手邊是 +x 還是 -x
    const bar = (a0, z0, a1, z1, d) => box(Math.min(x + flip * a0, x + flip * a1), z + Math.min(z0, z1), s, Math.max(x + flip * a0, x + flip * a1), z + Math.max(z0, z1), s - d);
    g.set('gunmetal', [0.2, 0.34, 0.28]);
    bar(-0.27, -0.17, 0.27, 0.17, 0.012);
    g.set('plaster', [1.5, 1.5, 1.42]);
    const text = f === n - 1 && topName ? topName : `${f + 1}F`;
    [...text].forEach((c, i) => {
      const x0 = -(text.length * 0.15 - 0.03) / 2 + i * 0.15 + (way ? -0.08 : 0);
      BARS.forEach(([a0, z0, a1, z1], j) => SEG[c][j] === '1' && bar(x0 + a0 * 0.115, -0.1 + z0 * 0.2, x0 + a1 * 0.115, -0.1 + z1 * 0.2, 0.017));
      if (c === 'R') for (let j = 0; j < 4; j++) bar(x0 + 0.04 + j * 0.017, -0.012 - j * 0.022, x0 + 0.064 + j * 0.017, -0.034 - j * 0.022, 0.017);
    });
    if (!way) return;
    // 箭頭
    for (let i = 0; i < 4; i++) bar(0.17 - 0.014 * (i + 1), way * (0.075 - i * 0.022), 0.17 + 0.014 * (i + 1), way * (0.075 - (i + 1) * 0.022), 0.017);
    bar(0.155, way * -0.013, 0.185, way * -0.09, 0.017);
  }
  if (topName) {
    // 屋頂的小屋：上面一塊水泥板
    g.set('concrete', [0.6, 0.6, 0.6], 0.95);
    g.box(X - 1.12, top + 0.005, Math.min(Y(-0.12), Y(R + 2)), X + 4, top + 0.17, Math.max(Y(-0.12), Y(R + 2)), 0.015);
  }
  g.sky = 1;
  return g;
}
