// 倒地、被扶起來、扶隊友的動作：自己畫面上的手和鏡頭，還有隊友身上誰在扶誰。只算形狀和位置，不碰 WebGL
// 規則照原版（src/sim/player.js 的 updateDowned）：30 秒、只能慢慢爬、隊友按住 F 3 秒扶起來。這裡只是樣子
// 座標：眼睛在原點，x 右、y 上、z 前。秒數和位置在 fdata.js 的 DOWN
import { DOWN } from './fdata.js';
import { HOLDS } from './fhand.js';
import { Scene } from './fmed.js';
import { key } from './fmodel.js';

const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const ease = (a, b, t) => key([[a, 0], [b, 1]], t);
const clamp = (v) => Math.max(0, Math.min(1, v));

// 誰在扶誰：扶人的 aid 指到倒地的人，倒地的人 helper 指到扶他的人
export function pairUp(w) {
  const p = w.player;
  const all = [p, ...(w.pals ?? [])];
  for (const e of all) e.aid = e.helper = null;
  for (const e of all) {
    if (e.dead || e.downed || !(e === p ? p.reviveFrac > 0 : e.helping)) continue;
    let near = DOWN.pair;
    for (const m of all) {
      if (m === e || !m.downed || m.dead) continue;
      const d = Math.hypot(m.x - e.x, m.y - e.y);
      if (d < near) [near, e.aid] = [d, m];
    }
    if (e.aid) e.aid.helper = e;
  }
}

// 自己的畫面：每一格算一次
export class Fallen {
  constructor() {
    this.reset();
  }
  reset() {
    Object.assign(this, { t: 0, stow: 0, lay: 0, crawl: 0, walk: 0, rev: 0, help: 0, done: 0, roll: 0, rollV: 0 });
  }
  // p：自己；moved：這格爬了幾公尺；dt：幾秒；busy：正在開槍、瞄準、換彈（扶人的手先收起來）
  // 回傳 { stow 槍放下去多少, dip 眼睛低下來幾公尺, roll 頭歪幾弧度, pose: null 或 drawDown 要的 }
  // armed：殭屍模式倒地了還拿著手槍打，手不放開
  step(p, moved, dt, busy = false, armed = false) {
    const down = Boolean(p.downed) && !p.dead;
    const helping = !down && !p.dead && p.reviveFrac > 0;
    const hands = (down && !armed) || (helping && !busy);
    if (down && this.t === 0) this.rollV = DOWN.jolt; // 倒下去的那一下
    this.t = down ? this.t + dt : 0;
    // 先把槍放下去，手才伸出來；手收起來了，槍才拿上來
    if (hands) this.stow = clamp(this.stow + dt / DOWN.stow);
    else if (this.lay <= 0 && this.help <= 0) this.stow = p.dead ? 0 : clamp(this.stow - dt / DOWN.stow);
    const ready = this.stow >= 1;
    this.lay = clamp(this.lay + (down && !armed ? (ready ? dt / DOWN.hands : 0) : -dt / DOWN.up));
    this.help = clamp(this.help + (helping && !busy ? (ready ? dt / DOWN.kneel : 0) : -dt / DOWN.up));
    const near = (k, to, w) => (this[k] += (to - this[k]) * (1 - Math.exp(-w * dt)));
    near('crawl', down && dt > 0 && moved / dt > 0.15 ? 1 : 0, 10);
    if (down) {
      this.walk += moved;
      near('rev', p.downed.revive ?? 0, 14);
    } else if (this.lay <= 0) this.rev = 0;
    if (helping) near('done', p.reviveFrac, 14);
    else if (this.help <= 0) this.done = 0;
    const lean = down ? DOWN.roll * (1 - this.rev) + Math.sin((this.walk / DOWN.stride) * Math.PI * 2) * 0.05 * this.crawl : 0;
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.rollV += (-64 * (this.roll - lean) - 2 * 0.55 * 8 * this.rollV) * h;
      this.roll += this.rollV * h;
    }
    const s = (v) => v * v * (3 - 2 * v);
    return { stow: s(this.stow), dip: DOWN.dip * s(this.help), roll: this.roll, pose: this.lay > 0 || this.help > 0 ? { ...this } : null };
  }
}

// 張開的手（左右都用同一個手勢，方向另外給）
const FLAT = HOLDS.open;
const GRAB = { v: [38, 34, 26, 40, 36, 28, 42, 38, 30, 44, 40, 32, 40, 8, 26, 4, 14, 0] }; // 握著別人的手

const LIFT = [0.02, 0.62, 0.78]; // 躺著舉起手
const DRAG = [0.02, -0.22, 0.97]; // 往前往下伸，把人拉起來
// 兩隻手互相拉住：mine 是自己的手腕，from 是另一個人從哪個方向伸過來
// f：自己的手朝哪裡伸（對方的手就是反過來）
function clasp(S, o, from, f = LIFT) {
  S.hand('R', o, f, [0.95, 0.12, -0.1], GRAB);
  const T = new Scene(S.out, 1, { L: from, R: from }, S.tint * 0.92);
  T.low = from[1] > 0 ? -S.low : S.low; // 放手：從哪裡伸過來就往哪裡收回去
  T.hand('R', [o[0] - 0.033, o[1] + f[1] * 0.15, o[2] + f[2] * 0.14], [-0.05, -f[1] * 1.05, -f[2] * 0.95], [-0.95, 0.12, 0.1], GRAB);
}

// v：Fallen 的狀態；pitch：頭抬多高（手留在地上，不跟著看上看下）；side：扶你的人在哪個方向（弧度，0 是正前方）；breath：呼吸
export function drawDown(out, v, { pitch = 0, side = 0, breath = 0 } = {}, tint = 1) {
  const S = new Scene(out, 1, { L: [-0.34, -0.36, 0.1], R: [0.34, -0.36, 0.1] }, tint);
  if (v.lay <= 0) return helping(S, v, breath);
  S.low = 0.4 * (1 - ease(0, 1, v.lay));
  const a = Math.max(-0.5, Math.min(0.5, pitch)) * 0.6;
  const floor = ([x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), z * Math.cos(a) + y * Math.sin(a)];
  // 爬：兩隻手輪流往前伸、抓地、把身體拖過去
  const crawl = (s) => {
    const q = (((v.walk / DOWN.stride + (s < 0 ? 0.5 : 0)) % 1) + 1) % 1;
    const z = key([[0, 0.36], [0.34, 0.56], [0.42, 0.56], [1, 0.36]], q);
    const y = -0.135 + key([[0, 0], [0.18, 0.075], [0.36, 0], [1, -0.02]], q);
    return floor([s * 0.17, y, z]);
  };
  const sway = breath * 0.004;
  const c = v.crawl;
  const up = ease(...DOWN.press, v.rev);
  // 右手：撐在地上；有人來扶就舉起來讓他拉
  const ground = mix(floor([0.17, -0.13 + sway, 0.47]), crawl(1), c);
  const lift = [0.1, -0.13 + 0.1 * ease(0.78, 1, v.rev) + Math.sin(v.t * 21) * 0.0015, 0.36];
  if (up > 0.98) {
    // 對方在前面就從前面伸過來，在旁邊、後面就從那一邊
    clasp(S, lift, [Math.sin(side) * 0.55 + 0.02, 0.36, 0.42 + Math.cos(side) * 0.6]);
  } else S.hand('R', mix(ground, lift, up), mix([-0.12, 0.12 - 0.3 * c, 1], [0.02, 0.62, 0.78], up), mix([0.12, 1, 0.1], [0.95, 0.12, -0.1], up), FLAT);
  // 左手：先舉起來看到滿手的血，再壓回傷口上
  const see = ease(DOWN.look[0], DOWN.look[1], v.t) * (1 - ease(DOWN.look[2], DOWN.look[3], v.t)) * (1 - c) * (1 - up);
  const press = [-0.07, -0.145 + sway + 0.005 * Math.sin(v.t * 3), 0.36];
  let o = mix(mix(press, [-0.075, -0.1 + sway, 0.36], see), crawl(-1), c);
  let f = mix(mix([0.86, 0.16, 0.3], [0.22, 0.95, 0.1], see), [0.12, -0.18, 1], c);
  let r = mix(mix([-0.1, 0.62, -0.78], [0.12, -0.05, 1], see), [-0.12, 1, 0.1], c);
  S.hand('L', o, f, r, FLAT);
  S.blood('L');
}

// 扶隊友：兩隻手壓住他的傷口，最後拉住他的手把他拉起來
function helping(S, v, breath) {
  S.low = 0.42 * (1 - ease(0, 1, v.help));
  const q = v.done;
  const pull = ease(...DOWN.press, q);
  const push = 0.012 * Math.max(0, Math.sin(v.done * 34)) * (1 - pull) + breath * 0.003;
  const at = [0.0, -0.125 - push, 0.45];
  if (pull < 0.98) S.hand('R', mix([at[0] + 0.055, at[1] + 0.028, at[2] - 0.03], [0.1, -0.12, 0.38], pull), mix([-0.62, 0.02, 0.8], DRAG, pull), mix([0.12, 0.96, 0.18], [0.95, 0.12, -0.1], pull), FLAT);
  else {
    const o = [0.1, -0.13 + 0.09 * ease(0.78, 1, q), 0.38];
    clasp(S, o, [o[0] - 0.02, o[1] - 0.24, o[2] + 0.52], DRAG);
  }
  S.hand('L', [at[0] - 0.05, at[1], at[2] - 0.03], [0.6, -0.02, 0.8], [-0.12, 0.96, 0.18], FLAT);
  S.blood('L');
}
