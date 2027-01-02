// 安全屋的女僕吳小刻：模型怎麼讀、站著的動作（呼吸、眨眼、看著你、鞠躬、手勢）、裙子和頭髮怎麼擺。畫在 fdraw.js，說的話在 fmaidtalk.js
// 模型是 tools/fpsmaid/ 從 demo/fps/maid/source 轉出來的。座標：腳底是 0、臉朝 +z、她的右手在 +x
import { MAID } from './fdata.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a + (b - a) * k;
const mix3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => mul(a, 1 / (len(a) || 1));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t) => t * t * (3 - 2 * t);

// 3×3 矩陣，一列一列排
const ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const rx = (a) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)]; // 正的：往前彎
const ry = (a) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)]; // 正的：轉向她的右邊
const rz = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1]; // 正的：往她的左邊歪
const mm = (A, B) => {
  const out = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return out;
};
const mv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const cols = (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
const flip = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const blend = (A, B, k) => {
  if (k <= 0) return A;
  const x = norm([mix(A[0], B[0], k), mix(A[3], B[3], k), mix(A[6], B[6], k)]);
  let y = [mix(A[1], B[1], k), mix(A[4], B[4], k), mix(A[7], B[7], k)];
  y = norm(sub(y, mul(x, dot(x, y))));
  return cols(x, y, cross(x, y));
};
// 把 a 轉到 b 最短的轉法
function swing(a, b) {
  const v = cross(a, b);
  const c = dot(a, b);
  if (c < -0.999) return rx(Math.PI);
  const k = 1 / (1 + c);
  return [v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1], v[1] * v[0] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0], v[2] * v[0] * k - v[1], v[2] * v[1] * k + v[0], v[2] * v[2] * k + c];
}
// 一個方向、一個大概的側面 → 三個軸
function axes(d, side) {
  const s = norm(sub(side, mul(d, dot(d, side))));
  return cols(d, s, cross(d, s));
}

// ---------- 模型 ----------

const STRIDE = 24; // 位置 3×2 位元組、空 2、法線 3、空 1、貼圖 2×2、骨頭 4、權重 4
export function readMaid(buf) {
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size)));
  const at = 4 + size;
  const verts = new Uint8Array(buf, at, head.n * STRIDE);
  const index = new Uint16Array(buf, at + head.n * STRIDE, head.m);
  const morphs = {};
  for (const [name, from, n] of head.morphs) {
    const d = new DataView(buf, at + from, n * 8);
    const ids = new Uint16Array(n);
    const go = new Int16Array(n * 3);
    for (let i = 0; i < n; i++) {
      ids[i] = d.getUint16(i * 8, true);
      for (let a = 0; a < 3; a++) go[i * 3 + a] = d.getInt16(i * 8 + 2 + a * 2, true);
    }
    morphs[name] = { ids, go };
  }
  return { ...head, verts, index, morphs, stride: STRIDE };
}

// 表情：只有臉的那些點（排在最前面）會動。want：{ 表情: 多少 }，和上次一樣就回傳 null（不用重新傳給顯示卡）
export class Face {
  constructor(model) {
    this.model = model;
    this.now = '';
    this.bytes = model.verts.slice(0, model.face * STRIDE);
    this.u16 = new Uint16Array(this.bytes.buffer);
    this.base = this.u16.slice();
    this.sum = new Float32Array(model.face * 3);
  }
  set(want) {
    const list = Object.entries(want).map(([k, v]) => [k, Math.round(clamp(v, 0, 1) * 50) / 50]).filter(([k, v]) => v > 0 && this.model.morphs[k]);
    const key = list.join();
    if (key === this.now) return null;
    this.now = key;
    const { sum, u16, base } = this;
    sum.fill(0);
    for (const [k, v] of list) {
      const { ids, go } = this.model.morphs[k];
      for (let i = 0; i < ids.length; i++) for (let a = 0; a < 3; a++) sum[ids[i] * 3 + a] += go[i * 3 + a] * v;
    }
    for (let i = 0; i < this.model.face; i++) for (let a = 0; a < 3; a++) u16[i * (STRIDE / 2) + a] = clamp(Math.round(base[i * (STRIDE / 2) + a] + sum[i * 3 + a]), 0, 65535);
    return this.bytes;
  }
}

// ---------- 骨頭 ----------

// 一組姿勢 → 每根骨頭的矩陣（3 列 × 4），存在 out 裡給顯示卡
export class Rig {
  constructor(model) {
    this.names = Object.fromEntries(model.bones.map(([n], i) => [n, i]));
    this.par = model.bones.map((b) => b[1]);
    this.rest = model.bones.map((b) => b[2]);
    this.R = model.bones.map(() => ONE);
    this.O = this.rest.map((p) => [...p]);
    this.out = new Float32Array(model.bones.length * 12);
    const order = { skirt: 0, back: 0, side: 0 };
    this.chains = model.chains.map(([kind, from, n, end]) => {
      const pts = [...Array(n).keys()].map((k) => this.rest[from + k]).concat([end]);
      return { kind, from, n, pts, no: order[kind]++, at: pts.map((p) => [...p]), was: pts.map((p) => [...p]), long: pts.slice(1).map((p, i) => len(sub(p, pts[i]))) };
    });
    this.first = Math.min(...this.chains.map((c) => c.from));
    this.arm = {};
    for (const s of ['L', 'R']) {
      const [a, b, c] = ['arm', 'elbow', 'hand'].map((n) => this.rest[this.names[n + s]]);
      const back = [0, 0, -1];
      this.arm[s] = { up: len(sub(b, a)), low: len(sub(c, b)), upA: flip(axes(norm(sub(b, a)), back)), lowA: flip(axes(norm(sub(c, b)), back)) };
    }
  }
  point(i, p) { // 原本在 p 的點，跟著第 i 根骨頭現在在哪裡
    return add(this.O[i], mv(this.R[i], sub(p, this.rest[i])));
  }
  // turn：{ 骨頭: 自己轉多少（3×3） }、move：整個人移動多少、hands：{ L, R }：[手腕在哪裡, 手肘朝哪裡, 手掌再轉多少]（在上半身的座標裡）
  pose(turn, move, hands) {
    const { names, par, rest, R, O } = this;
    for (let i = 0; i < this.first; i++) {
      const p = par[i];
      const name = this.key(i);
      R[i] = p < 0 ? ONE : R[p];
      O[i] = p < 0 ? add(rest[i], move) : this.point(p, rest[i]);
      const side = name.slice(-1);
      if (hands[side] && /^(arm|elbow|hand)/.test(name)) {
        if (name === `arm${side}`) this.reach(side, hands[side]);
        R[i] = this.got[name];
        if (turn[name]) R[i] = mm(R[i], turn[name]);
      } else if (turn[name]) R[i] = mm(R[i], turn[name]);
    }
    return names;
  }
  key(i) {
    return (this.keys ??= Object.keys(this.names))[i];
  }
  // 手腕要到那裡：手肘怎麼彎（兩節的手臂）
  reach(s, [to, pole, wrist]) {
    const A = this.arm[s];
    const chest = this.names.chest;
    const from = this.O[this.names[`arm${s}`]];
    const goal = this.point(chest, to);
    const d = sub(goal, from);
    const l = clamp(len(d), 0.05, (A.up + A.low) * 0.995);
    const dir = norm(d);
    const P = mv(this.R[chest], pole);
    const out = norm(sub(P, mul(dir, dot(P, dir))));
    const x = (A.up * A.up - A.low * A.low + l * l) / (2 * l);
    const h = Math.sqrt(Math.max(0, A.up * A.up - x * x));
    const elbow = add(from, add(mul(dir, x), mul(out, h)));
    const end = add(from, mul(dir, l));
    const up = mm(axes(norm(sub(elbow, from)), out), A.upA);
    const low = mm(axes(norm(sub(end, elbow)), out), A.lowA);
    this.got = { [`arm${s}`]: up, [`elbow${s}`]: low, [`hand${s}`]: wrist ? mm(low, wrist) : low };
  }
  // 裙子、頭髮：每一節的尾巴追著該在的地方跑，有慣性、不會變長。turned：這一步整個人轉了多少（布會慢半拍）
  sway(dt, time, turned) {
    const { R, O, names } = this;
    const [head, chest] = [names.head, names.chest];
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = Math.min(dt, 0.1) / n;
    const lag = ry(-turned);
    for (const c of this.chains) {
      const C = MAID.cloth[c.kind];
      const p = this.par[c.from];
      const base = [];
      for (let k = 0; k < c.n; k++) base.push(blend(R[p], R[chest], c.kind === 'skirt' ? 0 : C.body[k]));
      c.at[0] = this.point(p, c.pts[0]);
      const goal = c.pts.map((q, k) => {
        if (!k) return c.at[0];
        const a = this.point(p, q);
        return c.kind === 'skirt' ? a : mix3(a, this.point(chest, q), C.body[k - 1]);
      });
      if (turned) for (let k = 1; k <= c.n; k++) {
        c.at[k] = mv(lag, c.at[k]);
        c.was[k] = mv(lag, c.was[k]);
      }
      for (let s = 0; s < n; s++) {
        for (let k = 1; k <= c.n; k++) {
          const b = C.breeze * k;
          const t = add(goal[k], [Math.sin(time * 0.9 + c.no * 1.7 + k) * b, 0, Math.cos(time * 0.7 + c.no * 2.3 + k) * b]);
          const v = mul(sub(c.at[k], c.was[k]), Math.exp(-C.damp * h));
          c.was[k] = c.at[k];
          let q = add(add(c.at[k], v), mul(sub(t, c.at[k]), C.pull * h * h));
          // 不會跑進身體裡：頭髮在背後、胸前，裙子不會往內縮
          const body = this.point(c.kind === 'skirt' ? p : chest, c.pts[k]);
          if (c.kind === 'back') q[2] = Math.min(q[2], body[2] + 0.015);
          if (c.kind === 'side') q[2] = Math.max(q[2], body[2] - 0.01);
          if (c.kind === 'skirt') {
            const o = [O[p][0], O[p][2]];
            const r = Math.hypot(q[0] - o[0], q[2] - o[1]) || 1;
            const need = Math.hypot(body[0] - o[0], body[2] - o[1]) * 0.94;
            if (r < need) q = [o[0] + ((q[0] - o[0]) * need) / r, q[1], o[1] + ((q[2] - o[1]) * need) / r];
          }
          c.at[k] = add(c.at[k - 1], mul(norm(sub(q, c.at[k - 1])), c.long[k - 1]));
        }
      }
      for (let k = 0; k < c.n; k++) {
        const want = norm(sub(c.at[k + 1], c.at[k]));
        R[c.from + k] = mm(swing(norm(mv(base[k], sub(c.pts[k + 1], c.pts[k]))), want), base[k]);
        O[c.from + k] = c.at[k];
      }
    }
  }
  // 布先靜止下來（剛進安全屋的時候）
  settle() {
    for (const c of this.chains) {
      const p = this.par[c.from];
      c.at = c.pts.map((q) => this.point(p, q));
      c.was = c.at.map((q) => [...q]);
    }
    for (let i = 0; i < 90; i++) this.sway(1 / 60, 0, 0);
  }
  pack() {
    const { R, O, rest, out } = this;
    for (let i = 0; i < R.length; i++) {
      const t = sub(O[i], mv(R[i], rest[i]));
      for (let r = 0; r < 3; r++) {
        out[i * 12 + r * 4] = R[i][r * 3];
        out[i * 12 + r * 4 + 1] = R[i][r * 3 + 1];
        out[i * 12 + r * 4 + 2] = R[i][r * 3 + 2];
        out[i * 12 + r * 4 + 3] = t[r];
      }
    }
    return out;
  }
}

// ---------- 站著做什麼 ----------

const mirror = ([x, y, z]) => [-x, y, z];
// 姿勢：左右手的手腕在哪裡、手肘朝哪裡（右手的座標，左手鏡射過來）、手掌怎麼轉 [彎, 轉, 歪]
function handOf(side, [at, pole, twist = [0, 0, 0]]) {
  const s = side === 'L' ? -1 : 1;
  return [s < 0 ? mirror(at) : at, s < 0 ? mirror(pole) : pole, twist];
}
const wristOf = (side, [a, b, c]) => {
  const s = side === 'L' ? -1 : 1;
  return mm(rx(a), mm(ry(b * s), rz(c * s)));
};

export class Maid {
  constructor(model, rnd = Math.random) {
    this.rig = new Rig(model);
    this.face = new Face(model);
    this.rnd = rnd;
    this.reset(0);
  }
  reset(yaw) {
    Object.assign(this, { yaw, home: yaw, t: 0, head: [0, 0], eyes: [0, 0], turnT: 0, turning: false, steps: 0, bow: -1, met: false, cool: 0, blink: 2, shut: 0, mood: {}, feel: {}, mouth: 0, pose: 'fold', hands: null, glance: [0, 0], glanceT: 0, tilt: 0 });
    this.fresh = true;
  }
  // c：{ at [往右幾公尺, 高度, 往前幾公尺]（你的眼睛，世界的方向）, d 多遠, see 看得到你, talk 正在聊天, loud 正在說話, mood 表情, pose 姿勢 }。回傳 'bow'：這一步開始鞠躬
  update(dt, { dx, dy, high, see, talk = false, loud = false, mood = {}, pose = null }) {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const { t } = this;
    const d = Math.hypot(dx, dy);
    const to = Math.atan2(dy, dx);
    const on = see && d < MAID.look;
    let said = null;
    this.cool = Math.max(0, this.cool - dt);
    if (!on || d > MAID.leave) this.met &&= this.cool > 0;
    if (on && !talk && d < MAID.near && !this.met && Math.abs(wrap(to - this.yaw)) < 0.9) {
      this.met = true;
      this.cool = MAID.again;
      this.bow = 0;
      said = 'bow';
    }

    // 身體：你走到旁邊、後面，就整個人轉過來（小步小步）。你走了一陣子再轉回原本的方向
    const was = this.yaw;
    const face = on ? to : this.home;
    const off = wrap(face - this.yaw);
    this.turnT = Math.abs(off) > (on ? (talk ? 0.15 : MAID.turn) : 0.05) ? this.turnT + dt : 0;
    if (this.turnT > (on ? 0.25 : 3)) this.turning = true;
    if (this.turning) {
      this.yaw = wrap(this.yaw + clamp(off * 3.5, -MAID.spin, MAID.spin) * dt);
      this.steps += dt * 2.1;
      if (Math.abs(off) < 0.04) this.turning = false;
    }
    const foot = this.turning ? 1 : 0;
    this.foot = mix(this.foot ?? 0, foot, 1 - Math.exp(-9 * dt));
    const turned = wrap(this.yaw - was);

    // 頭和眼睛：看著你，超過脖子能轉的就不看了。沒有人的時候慢慢看看四周
    this.glanceT -= dt;
    if (this.glanceT <= 0) {
      this.glance = [(this.rnd() - 0.5) * 0.9, (this.rnd() - 0.6) * 0.25];
      this.glanceT = 2.5 + this.rnd() * 4;
    }
    const rel = wrap(to - this.yaw);
    const mine = on && Math.abs(rel) < MAID.neck[0] + 0.5;
    const want = mine ? [clamp(rel, -MAID.neck[0], MAID.neck[0]), clamp(Math.atan2(high - MAID.eye, Math.max(0.3, d)), -MAID.neck[1], MAID.neck[1])] : this.glance;
    const k = 1 - Math.exp(-(mine ? 5 : 2) * dt);
    this.head = [mix(this.head[0], want[0], k), mix(this.head[1], want[1], k)];
    const ek = 1 - Math.exp(-16 * dt);
    this.eyes = [0, 1].map((i) => mix(this.eyes[i], clamp(want[i] - this.head[i] * MAID.follow, -0.22, 0.22), ek)); // 眼睛先到，頭才跟上

    // 鞠躬：往前彎、停一下、起來
    let bend = 0;
    if (this.bow >= 0) {
      this.bow += dt;
      const [a, b, c] = MAID.bow;
      bend = this.bow < a ? ease(this.bow / a) : this.bow < a + b ? 1 : ease(Math.max(0, 1 - (this.bow - a - b) / c));
      if (this.bow > a + b + c) this.bow = -1;
    }
    const breath = Math.sin(t * 1.65);
    const shift = Math.sin(t * 0.31) * 0.6 + Math.sin(t * 0.47 + 2) * 0.4;
    this.tilt = mix(this.tilt, mood.tilt ?? 0, 1 - Math.exp(-4 * dt));
    const nod = loud ? Math.sin(t * 5.3) * 0.018 + Math.sin(t * 3.1) * 0.014 : 0;
    const [hy, hp] = this.head;
    const turn = {
      hips: mm(rz(shift * 0.012), rx(bend * 0.1)),
      spine: mm(rx(bend * 0.24 + breath * 0.006), rz(-shift * 0.016)),
      chest: mm(rx(bend * 0.2 - breath * 0.012), ry(hy * 0.12)),
      neck: mm(ry(hy * 0.33), rx(bend * 0.1 - hp * 0.35)),
      head: mm(ry(hy * 0.55 * (1 - bend * 0.5)), mm(rx(bend * 0.16 - hp * 0.6 + nod), rz(this.tilt + shift * 0.012))),
      shoulderL: rz(-breath * 0.012), shoulderR: rz(breath * 0.012),
    };
    for (const s of 'LR') turn[`eye${s}`] = mm(ry(this.eyes[0]), rx(-this.eyes[1]));
    for (const [s, o] of [['L', 0], ['R', Math.PI]]) {
      const up = Math.max(0, Math.sin(this.steps * Math.PI * 2 + o)) * this.foot;
      turn[`thigh${s}`] = rx(-up * 0.2);
      turn[`knee${s}`] = rx(up * 0.42);
      turn[`foot${s}`] = rx(-up * 0.15);
    }

    // 手：換姿勢的時候慢慢移過去
    const P = MAID.poses[pose ?? 'fold'] ?? MAID.poses.fold;
    const hand = Object.fromEntries([['L', P.L], ['R', P.R]].map(([s, h]) => [s, handOf(s, h)]));
    const hk = this.hands ? 1 - Math.exp(-5.5 * dt) : 1;
    this.hands = Object.fromEntries(['L', 'R'].map((s) => [s, hand[s].map((v, i) => (this.hands ? mix3(this.hands[s][i], v, hk) : v))]));
    const hands = Object.fromEntries(['L', 'R'].map((s) => {
      const [at, pole, twist] = this.hands[s];
      const wave = loud && pose && pose !== 'fold' ? Math.sin(t * 4.1 + (s === 'L' ? 1 : 0)) * 0.006 : 0;
      return [s, [add(at, [0, breath * 0.002 + wave, 0]), pole, wristOf(s, twist)]];
    }));
    this.rig.pose(turn, [shift * 0.008, -bend * 0.008 - this.foot * 0.004, -bend * 0.035], hands);
    if (this.fresh) this.rig.settle();
    this.fresh = false;
    this.rig.sway(dt, t, turned);

    // 臉：眨眼、嘴巴、心情
    this.blink -= dt;
    if (this.blink <= 0) {
      this.shut = MAID.blink;
      this.blink = this.rnd() < 0.18 ? 0.28 : 2.2 + this.rnd() * 3.8; // 偶爾連眨兩下
    }
    this.shut = Math.max(0, this.shut - dt);
    const lid = this.shut > 0 ? Math.sin((this.shut / MAID.blink) * Math.PI) : 0;
    this.mouth = mix(this.mouth, loud ? 0.35 + 0.35 * Math.sin(t * 17) + 0.25 * Math.sin(t * 11.3) : 0, 1 - Math.exp(-22 * dt));
    for (const m of MAID.moods) this.feel[m] = mix(this.feel[m] ?? 0, mood[m] ?? 0, 1 - Math.exp(-9 * dt));
    const closed = Math.max(lid, bend * 0.9) * (1 - (this.feel.smile ?? 0)) * (1 - 0.35 * (this.feel.stare ?? 0));
    this.faceNow = { ...this.feel, blink: closed, a: clamp(this.mouth, 0, 1) };
    return said;
  }
}
