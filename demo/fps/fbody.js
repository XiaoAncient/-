// 敵人的身體：骨架（骨盆、上半身、大腿、小腿、手臂、頭）和倒下去的動作
import { NO_LEGS, crawlPose, hordePose, hordeStep } from './fhorde.js';
import { SPECIAL_CLAW } from './fspecial.js';
import { BOSS_CLAW } from './fboss.js';
import { OT_CLAW } from './fot.js';
import { MELEE } from '../../src/data/items.js';
import { DOWNED } from '../../src/sim/combat.js';
import { Medic, drawMed } from './fmed.js';
import { Hurler, drawHurl } from './fhurl.js';
import { Parts, at, curve, drawGun, drawMelee, drawViewMelee, facing, gunModel, joint, key, leftHand, rightHand } from './fmodel.js';
import { hasHat, outfitOf } from './fsoldier.js';
import { BEASTS } from './fbeast.js';
import { DOWN, HIT, HURL, MATE, MOVES, SHAPES, ZOMB } from './fdata.js';
import { CALM, carry, foreOf, loadWork, MateLoad, stowOf } from './fmate.js';
import { between, drawHand } from './fhand.js';
import { norm } from './fshape.js';
import { blendM, inside, relative } from './fgore.js';

const RAD = Math.PI / 180;
const HIP = 0.82;
const THIGH = 0.42;

// 一個姿勢是一排數字（角度是度，和地面比；正的 = 往後仰、腳往前踢）：
//  0 骨盆高度  1 往前移幾公尺  2 上半身  3 左大腿  4 左小腿  5 右大腿  6 右小腿
//  7 左手臂抬高（-90 垂下、0 往前、90 往上，和上半身比）  8 左手往外張  9 右手臂抬高  10 右手往外張  11 頭（和上半身比）  12 往旁邊歪
const STAND = [HIP, 0, 0, 0, 0, 0, 0, -10, 20, -10, 0, 0, 0];
const KNEEL = [0.45, 0.05, -12, 6, -84, -4, -88, -75, 10, -70, 10, -30, 0]; // 兩個膝蓋著地
const FACE_DOWN = [0.14, 0.3, -88, -92, -90, -86, -90, 86, 35, -92, 20, -8, 0];
// 趴著拿槍：手肘撐地、胸口微微抬起來、腳張開。頭在人站的那個點上，身體往後（和 fdata.js 的 BODY.lying 對得上）
export const PRONE = [0.15, -0.72, -84, -91, -90, -90, -90, 74, 0, 74, 0, 62, 0, -12, 12];
// 趴下去的中間：先單膝跪下、身體往前倒
const DROP = [0.46, -0.16, -34, 28, -62, -14, -84, 24, 0, 24, 0, 24, 0, 2, -4];
// 倒地等人來扶：半側著、胸口撐起來。HELD：有人拉他的手，上半身再抬高一點
const HURT = [0.17, -0.7, -62, -90, -97, -92, -90, 0, 0, 0, 0, 40, 9, -24, 13];
const HELD = [0.2, -0.62, -42, -84, -100, -92, -92, 0, 0, 0, 0, 34, 4, -20, 12];
// 扶人：右膝跪著、身體往前彎，看著地上的人
const AID = [0.46, -0.16, -58, 72, -12, -8, -86, 0, 0, 0, 0, 24, 0, -7, 7];
const LIMP = [0.14, -0.72, -88, -92, -90, -89, -90, 74, 34, 62, 26, -10, 0];
const ON_BACK = [0.15, -0.55, 80, 91, 89, 122, 48, 5, 80, -40, 75, 6, 0];

// 每一種死法：[秒, 姿勢]。最後一格就是躺著不動的樣子
export const DEATHS = {
  // 爆頭：全身一下子沒力，膝蓋先著地，再往前趴下
  crumple: [[0, STAND], [0.07, [0.8, -0.02, 6, 4, -6, 2, -4, -30, 15, -30, 10, 28, 2]], [0.3, [0.52, 0.08, -8, 38, -52, 30, -58, -80, 8, -85, 8, -25, 5]], [0.42, KNEEL], [0.8, FACE_DOWN], [0.88, [0.16, 0.3, -85, -91, -88, -86, -90, 84, 35, -92, 20, -4, 0]], [0.98, FACE_DOWN]],
  // 爆頭：腿軟往後坐倒，再仰躺
  sitback: [[0, STAND], [0.06, [0.8, -0.04, 10, 2, -4, 4, -6, -20, 15, -25, 10, 35, 0]], [0.34, [0.42, -0.2, 22, 62, -45, 55, -50, -40, 25, -50, 20, 20, 4]], [0.5, [0.17, -0.38, 38, 86, 40, 118, 15, -35, 50, -45, 40, 12, 4]], [0.78, ON_BACK], [0.86, [0.16, -0.55, 76, 92, 86, 121, 47, 8, 78, -38, 74, 0, 0]], [0.96, ON_BACK]],
  // 胸口中彈：退一步，往後倒
  back: [[0, STAND], [0.12, [0.8, -0.08, 14, 8, 2, -14, -20, 20, 35, 15, 25, -18, 3]], [0.34, [0.74, -0.3, 26, 40, 5, -22, -48, 35, 50, 30, 45, -10, 6]], [0.72, [0.2, -0.6, 74, 84, 70, 112, 40, 40, 70, 20, 70, 10, 3]], [0.8, [0.18, -0.6, 72, 90, 82, 120, 46, 12, 80, -30, 74, 14, 0]], [0.95, [0.15, -0.6, 80, 91, 89, 122, 48, 5, 80, -40, 75, 6, 0]]],
  // 背後中彈：被推著往前撲
  front: [[0, STAND], [0.12, [0.8, 0.08, 10, -10, -25, 14, 0, 10, 40, 5, 30, 25, 0]], [0.36, [0.6, 0.35, -38, 30, -42, -20, -70, 30, 25, 20, 25, 10, 4]], [0.68, [0.16, 0.6, -86, -88, -86, -94, -90, 86, 25, 78, 40, 4, 0]], [0.76, [0.18, 0.62, -83, -87, -80, -92, -84, 86, 25, 84, 40, -2, 0]], [0.88, [0.14, 0.62, -88, -91, -90, -87, -90, 88, 28, 86, 45, -6, 0]]],
  // 肩膀中彈：被打得轉過去，再趴下
  spin: [[0, STAND], [0.2, [0.79, 0, 6, 14, -10, -16, -24, 10, 60, 25, 55, 10, 10]], [0.5, [0.6, 0.12, -22, 34, -38, -12, -66, 5, 55, 10, 50, -10, 12]], [0.86, [0.14, 0.42, -86, -90, -88, -92, -90, 82, 70, -92, 25, -8, 0]], [0.94, [0.16, 0.42, -84, -89, -84, -90, -86, 80, 70, -92, 25, -4, 0]], [1.04, [0.14, 0.42, -88, -91, -90, -87, -90, 82, 70, -92, 25, -8, 0]]],
  // 近距離霰彈：整個人往後飛
  thrown: [[0, STAND], [0.08, [0.84, -0.15, 20, 20, 10, 10, -5, 35, 40, 35, 35, -35, 0]], [0.3, [0.62, -0.75, 55, 75, 55, 60, 30, 60, 55, 55, 55, -25, 4]], [0.48, [0.17, -1.15, 82, 105, 92, 112, 80, 70, 65, 60, 65, 12, 2]], [0.6, [0.2, -1.25, 76, 96, 92, 118, 60, 40, 75, 10, 75, -5, 0]], [0.78, [0.15, -1.3, 80, 91, 89, 114, 58, 20, 82, -20, 78, 6, 0]]],
  // 跑到一半：腳軟，帶著衝勁往前撲、滑一段
  stumble: [[0, STAND], [0.14, [0.72, 0.35, -28, 38, -30, -30, -75, 25, 20, 10, 20, 15, 0]], [0.42, [0.32, 0.95, -66, -35, -80, -60, -95, 60, 20, 45, 20, 20, 5]], [0.6, [0.15, 1.35, -87, -88, -84, -96, -92, 88, 20, 80, 30, 8, 0]], [0.95, [0.14, 1.65, -88, -91, -90, -87, -90, 88, 22, 84, 34, -8, 0]]],
  // 肚子中彈：抱著肚子慢慢跪下，撐一下才倒
  slow: [[0, STAND], [0.2, [0.76, -0.05, -24, 18, -24, 12, -28, -55, -25, -60, -20, -12, 0]], [0.65, [0.47, 0.02, -26, 8, -82, 0, -86, -58, -30, -60, -25, -20, 0]], [1.15, [0.45, 0.04, -34, 6, -84, -2, -88, -60, -30, -62, -25, -32, 3]], [1.6, FACE_DOWN], [1.68, [0.16, 0.3, -86, -91, -88, -86, -90, 84, 35, -92, 20, -4, 0]], [1.78, FACE_DOWN]],
  // 本來就趴著：抖一下，臉貼到地上
  lying: [[0, PRONE.slice(0, 13)], [0.07, [0.17, -0.74, -73, -90, -84, -92, -88, 66, 6, 66, 6, 40, 3]], [0.34, LIMP], [0.42, [0.15, -0.72, -86, -91, -88, -89, -90, 73, 33, 62, 25, -4, 0]], [0.55, LIMP]],
  // 前後都是牆：靠著坐倒在原地
  slump: [[0, STAND], [0.3, [0.5, 0, -6, 60, -48, 52, -54, -70, 15, -75, 12, -20, 3]], [0.6, [0.15, 0, -4, 88, 84, 96, 78, -70, 25, -72, 22, -30, 4]], [0.9, [0.14, 0, -14, 91, 89, 96, 80, -68, 25, -70, 22, -48, 6]]],
};
export const DEATH_TIME = (type) => DEATHS[type].at(-1)[0];

// 倒下去的姿勢：經過每一格都不停頓、也不會衝過頭（速度一直是連續的）
export function glide(k, t) {
  if (t <= k[0][0]) return [...k[0][1]];
  if (t >= k.at(-1)[0]) return [...k.at(-1)[1]];
  let i = 1;
  while (t > k[i][0]) i++;
  const rise = (n, j) => (k[n][1][j] - k[n - 1][1][j]) / (k[n][0] - k[n - 1][0]);
  const slope = (n, j) => {
    if (n <= 0 || n >= k.length - 1) return 0;
    const [a, b] = [rise(n, j), rise(n + 1, j)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const [t0, a] = k[i - 1];
  const [t1, b] = k[i];
  const h = t1 - t0;
  const q = (t - t0) / h;
  const q2 = q * q;
  const q3 = q2 * q;
  return a.map((v, j) => (2 * q3 - 3 * q2 + 1) * v + (q3 - 2 * q2 + q) * h * slope(i - 1, j) + (3 * q2 - 2 * q3) * b[j] + (q3 - q2) * h * slope(i, j));
}

// 倒下去的時候面向哪裡：從原本的方向轉過去（spin 是被打得整個人轉半圈）
export function deathYaw(d, t) {
  const turn = Math.atan2(Math.sin(d.yaw - d.from), Math.cos(d.yaw - d.from)) + (d.type === 'spin' ? Math.PI * d.side : 0);
  return d.from + key([[0, 0], [d.type === 'spin' ? 0.5 : 0.3, turn]], t);
}

// 骨盆至少要多高，腳和膝蓋才不會踩進地裡
function legDepth(q) {
  let low = 0;
  for (const i of [3, 5]) {
    const knee = THIGH * Math.cos(q[i] * RAD);
    const a = q[i + 1] * RAD;
    const sole = 0.4 * Math.cos(a) + Math.max(-0.15 * Math.sin(a), 0.09 * Math.sin(a)); // 腳尖、腳跟
    low = Math.max(low, knee + sole, knee + 0.07);
  }
  return low;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const move = (a, d, k) => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
// 從 o 指向 dir 的座標（up：大概往上的方向）
function toward(o, dir, up) {
  const f = norm(dir);
  const r = norm(cross(f, up));
  return { o, r, u: cross(r, f), f };
}
const UPPER = 0.26;
const LOWER = 0.225;
// 手臂：肩膀 S、手腕要到 W，手肘往 pole 的方向彎
function arm(S, W, pole) {
  let d = sub(W, S);
  let l = Math.hypot(...d);
  d = d.map((v) => v / l);
  l = Math.min(l, (UPPER + LOWER) * 0.995);
  const x = (UPPER * UPPER - LOWER * LOWER + l * l) / (2 * l);
  const h = Math.sqrt(Math.max(0, UPPER * UPPER - x * x));
  const side = norm(cross(cross(d, pole), d));
  const E = move(move(S, d, x), side, h);
  const end = move(S, d, l);
  const up = side.map((v) => -v);
  return [toward(S, sub(E, S), up), toward(E, sub(end, E), up)];
}

// 手肘繞著手臂轉有最快的速度（MATE.elbow）：手繞過身體前面的時候，手肘才不會一下子翻到另一邊
// turn：{ old 上一格 [手肘朝哪裡, 手往哪裡伸]（上半身的座標）, max 這一格最多轉幾弧度, now 這一格的 }
function elbowTo(turn, B, n, S, W, pole) {
  if (!turn) return pole;
  const d = norm(sub(W, S));
  const flat = (v) => {
    const k = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
    return v.map((q, i) => q - d[i] * k);
  };
  let to = norm(flat(pole));
  const old = turn.old?.[n];
  if (old) {
    // 手臂轉了方向，手肘先跟著轉過去（轉得最少的那一種），再看還差多少
    const [side0, d0] = old.map((v) => [0, 1, 2].map((i) => B.r[i] * v[0] + B.u[i] * v[1] + B.f[i] * v[2]));
    const k = Math.max(-0.99, d0[0] * d[0] + d0[1] * d[1] + d0[2] * d[2]);
    const s = side0[0] * d[0] + side0[1] * d[1] + side0[2] * d[2];
    const from = norm(flat(side0.map((v, i) => v - ((d0[i] + d[i]) * s) / (1 + k))));
    const c = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
    const a = Math.acos(Math.max(-1, Math.min(1, c)));
    if (a > turn.max) {
      const side = cross(d, from);
      const s = side[0] * to[0] + side[1] * to[1] + side[2] * to[2] < 0 ? -1 : 1;
      to = from.map((v, i) => v * Math.cos(turn.max) + side[i] * s * Math.sin(turn.max));
    }
  }
  turn.now[n] = [to, d].map((q) => [B.r, B.u, B.f].map((v) => v[0] * q[0] + v[1] * q[1] + v[2] * q[2]));
  return to;
}

// ---------- 活著的動作 ----------

// 每個敵人畫面上的狀態：遊戲邏輯是「走／不走」「舉槍／放下」這種開關，這裡把它變成慢慢加速、慢慢停
const four = (e) => (e.beast && SHAPES[e.type]?.four ? BEASTS[e.type] : null); // 四隻腳的：自己的模型和動作
export const newAnim = (e) => (four(e) ? four(e)[0]() : { fwd: 0, lat: 0, up: aimUp(e), upV: 0, ready: e.hot ? 1 : 0, pit: 0, pitV: 0, rol: 0, rolV: 0, kick: 0, kickV: 0, hitN: e.hitN ?? 0, shotN: e.shotN ?? 0, breath: (e.id ?? 0) * 1.7, hat: hasHat(e), last: null });
const aimUp = (e) => (e.hot ? 0 : -43); // 發現你就舉起來，平常槍口朝下
// 彈簧往 to 靠過去，damp 1 剛好不晃、小於 1 會晃一下
export function springTo(A, k, to, w, damp, dt) {
  const v = `${k}V`;
  for (let left = dt; left > 1e-6; left -= 1 / 120) {
    const h = Math.min(left, 1 / 120);
    A[v] += (-w * w * (A[k] - to) - 2 * damp * w * A[v]) * h;
    A[k] += A[v] * h;
  }
}
// t：這格畫面在兩步邏輯中間的哪裡
export function animate(A, e, dt, t = 1) {
  if (e.dead || dt <= 0) return A;
  if (four(e)) return four(e)[1](A, e, dt, springTo);
  const vx = (e.x - e.px) * 60;
  const vy = (e.y - e.py) * 60;
  const c = Math.cos(e.yaw);
  const s = Math.sin(e.yaw);
  const k = 1 - Math.exp(-9 * dt);
  if (e.horde) hordeStep(e, A, dt);
  A.fwd += (vx * c + vy * s - A.fwd) * k;
  A.lat += (-vx * s + vy * c - A.lat) * k;
  A.ready += ((e.hot ? 1 : 0) - A.ready) * k;
  A.breath += dt * 1.8;
  // 趴下、爬起來（和判定一樣久）；探頭跟著頭伸出去多少
  const go = dt / (e.type === 'crawler' ? ZOMB.drop : MOVES.proneTime);
  A.lie = Math.max(0, Math.min(1, (A.lie ?? (e.down ? 1 : 0)) + (e.down ? go : -go)));
  A.lean = (A.lean ?? 0) + ((e.leanOff ?? 0) - (A.lean ?? 0)) * (1 - Math.exp(-22 * dt));
  if (e.kind === 'player') {
    // 隊友：蹲下、站起來、跳
    A.duck = (A.duck ?? 0) + ((e.crouching && !e.down ? 1 : 0) - (A.duck ?? 0)) * (1 - Math.exp(-12 * dt));
    A.hop = (A.hop ?? 0) + ((e.hop ?? 0) - (A.hop ?? 0)) * (1 - Math.exp(-28 * dt));
  }
  // 換彈、換武器、檢視、拉槍機：和他自己畫面上的動作一樣（fmate.js）
  A.elbowT = (A.elbowT ?? 0) + dt * MATE.elbow;
  A.loader ??= new MateLoad();
  A.loader.step(e, dt, t);
  if (e.kind === 'player') {
    // 用醫療用品、修護甲：和他自己畫面上的動作一樣（fmed.js）
    A.medic ??= new Medic();
    A.cure = A.medic.step(e.downed ? null : e.using, dt);
    // 丟東西（fhurl.js）
    A.hurler ??= new Hurler();
    A.hurl = A.hurler.step(e.downed ? null : e.windup, dt);
    // 倒地、被扶、扶人（誰扶誰見 fdown.js 的 pairUp）
    if (A.seen !== e.shotN) [A.seen, A.gunT] = [e.shotN, A.seen === undefined ? 0 : DOWN.shot];
    A.gunT = Math.max(0, A.gunT - dt);
    const to = (k, on, s) => (A[k] = Math.max(0, Math.min(1, (A[k] ?? (on ? 1 : 0)) + (on ? dt / s : -dt / s))));
    to('hurt', e.downed, e.downed ? 0.3 : 0.55);
    to('aid', e.aid && !A.gunT && !(e.reloadT > 0), DOWN.kneel);
    A.aidT = e.aid ? (A.aidT ?? 0) + dt : A.aid > 0 ? A.aidT ?? 0 : 0;
    A.riseT = e.helper ? (A.riseT ?? 0) + dt : A.hurt > 0 && !e.downed ? A.riseT ?? 0 : 0;
    A.held = (A.held ?? 0) + ((e.downed && A.riseT / DOWNED.revive > DOWN.press[0] ? 1 : 0) - (A.held ?? 0)) * (1 - Math.exp(-9 * dt));
    A.crawl = (A.crawl ?? 0) + ((e.downed && Math.hypot(vx, vy) > 0.15 ? 1 : 0) - (A.crawl ?? 0)) * (1 - Math.exp(-5 * dt));
  }
  // 敵人丟東西：照原版一丟就飛出去，所以從離手的地方開始甩
  if (!('threw' in A)) Object.assign(A, { threw: e.threwAt, tossT: null }); // 第一次看到他：之前丟的不算
  if (e.kind !== 'player' && A.threw !== e.threwAt) Object.assign(A, { threw: e.threwAt, tossT: 0 });
  if (A.tossT !== null && (A.tossT += dt) > HURL.foe[0] + HURL.foe[1]) A.tossT = null;
  springTo(A, 'up', aimUp(e), 9, 0.85, dt);
  // 中彈：往子彈飛的方向被推一下，再站穩
  if (A.hitN !== e.hitN) {
    A.hitN = e.hitN;
    const a = e.hitDir - e.yaw;
    const cap = (v) => Math.max(-HIT.cap, Math.min(HIT.cap, v)); // 連續中彈不會折成兩半
    A.pitV = cap(A.pitV - Math.cos(a) * HIT.lean[0] * e.hitPow);
    A.rolV = cap(A.rolV + Math.sin(a) * HIT.lean[1] * e.hitPow);
    if (e.hitHead) A.snapV = cap((A.snapV ?? 0) - Math.cos(a) * HIT.snap * e.hitPow);
  }
  springTo(A, 'pit', 0, 13, 0.5, dt);
  springTo(A, 'rol', 0, 13, 0.5, dt);
  if (A.snapV !== undefined) {
    A.snap ??= 0;
    springTo(A, 'snap', 0, 15, 0.55, dt);
  }
  if (A.shotN !== e.shotN) {
    A.shotN = e.shotN;
    A.kickV += 95; // 開槍的後座力
  }
  springTo(A, 'kick', 0, 22, 0.8, dt);
  return A;
}
const ease = (v) => {
  const k = Math.max(0, Math.min(1, v));
  return k * k * (3 - 2 * k);
};
const cap1 = (v) => Math.max(-1, Math.min(1, v));

// 活著的姿勢（格式同上，多兩個：13 左腳、14 右腳往旁邊張開幾度）
export function livePose(e, A, t = 1) {
  const go = Math.hypot(A.fwd, A.lat);
  const amp = Math.min(1, go / 2);
  const f = cap1(A.fwd / 2) * (1 + 0.2 * Math.max(0, Math.min(1, go / 2 - 1)));
  const l = cap1(A.lat / 2);
  const ph = (e.pwalk + (e.walk - e.pwalk) * t) * 3.2;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const bend = (v) => -((Math.max(0, v) ** 1.5) * (34 + 16 * Math.abs(f)) * amp); // 往前收的那隻腳膝蓋彎起來
  const stand = 9 * A.ready * (1 - amp * 0.5) + 4 * amp; // 戒備的時候膝蓋微彎
  const lean = -4.5 * f * amp - 2.5 * A.ready;
  const breath = Math.sin(A.breath) * (1 - amp);
  const pit = lean + A.pit + breath * 0.5;
  const q = [0, 0, pit, s * 32 * f + stand, s * 32 * f - stand + bend(c), -s * 32 * f + stand, -s * 32 * f - stand + bend(-c),
    A.up - 10 + A.kick * 0.5 - lean + breath * 0.7, 0, A.up - 10 + A.kick * 0.5 - lean + breath * 0.7, 0, -pit * 0.7 + (A.snap ?? 0), A.rol - l * 3 * amp, s * 15 * l + 3 * A.ready, -s * 15 * l - 3 * A.ready];
  if (e.beast) claw(e, A, t, q);
  if (e.horde) hordePose(e, A, q, ph);
  if (e.kind === 'merchant') {
    // 站在櫃台後面：兩隻手放在前面
    q[7] = q[9] = -52 + breath;
    q[8] = q[10] = -9;
    q[11] = 2;
  }
  if (A.lean) {
    // 探頭：腳站在原地，上半身往旁邊歪
    const a = (A.lean / MOVES.lean) * LEAN;
    q[12] += a;
    q[13] -= a;
    q[14] -= a;
  }
  if (A.duck) CROUCH.forEach((v, i) => (q[i] += v * A.duck));
  if (A.aid) {
    const k = A.aid * A.aid * (3 - 2 * A.aid);
    AID.forEach((v, i) => (q[i] += (v + (i === 2 ? breath : 0) - q[i]) * k));
  }
  q[0] = legDepth(q);
  if (!A.lie) return q;
  const k = A.lie;
  const low = PRONE.map((v, i) => v + ((i === 2 ? A.pit * 0.3 + breath * 0.4 : i === 7 || i === 9 ? A.kick * 0.35 - breath * 0.4 : 0)));
  if (A.hurt) {
    // 倒地：撐著等人來扶；爬的時候兩隻腳輪流往上縮、蹬出去
    const w = ph / 3.2 / DOWN.stride * Math.PI * 2;
    const c = A.crawl ?? 0;
    HURT.forEach((v, i) => {
      let to = v + (HELD[i] - v) * (A.held ?? 0);
      if (i === 2) to += A.pit * 0.4 + breath * 1.6 - 9 * c;
      if (i === 4) to -= 34 * c * Math.max(0, Math.sin(w));
      if (i === 6) to -= 34 * c * Math.max(0, -Math.sin(w));
      if (i === 12) to = to * (1 - c) + 7 * c * Math.sin(w);
      if (i === 13) to = to * (1 - c) - c * (10 + 22 * Math.max(0, Math.sin(w)));
      if (i === 14) to = to * (1 - c) + c * (10 + 22 * Math.max(0, -Math.sin(w)));
      low[i] += (to - low[i]) * A.hurt;
    });
  }
  const p = glide([[0, q], [0.45, DROP], [1, low]], k);
  p[0] = Math.max(p[0], legDepth(p));
  if (e.type === 'crawler') { // 爬屍：趴下去之後用爬的
    const flat = [...p];
    const s = strikeAt(e, t);
    crawlPose(e, A, flat, ph, s === null ? 0 : key([[0, 0], [0.2, -0.3], [0.36, 1], [0.8, 0]], s));
    for (let i = 0; i < 13; i++) p[i] += (flat[i] - p[i]) * k * k;
  }
  return p;
}
// 隊友蹲著：在站著的姿勢上加多少（一腳在前一腳在後，頭的高度對得上 fdata.js 的 BODY.crouch）
const CROUCH = [0, -0.06, -12, 74, -22, 22, -72, 6, 0, 6, 0, 8];
const LEAN = 30; // 探頭最多歪幾度
// 霧屍、霧中人：平常手垂著晃，發現你就往前伸；撲過來的時候先往後收再往前抓
export const strikeAt = (e, t) => (e.lunge === undefined || e.lunge === null ? null : e.lunge + t / 60);
function claw(e, A, t, q) {
  const s = strikeAt(e, t);
  const hit = s === null ? 0 : key([[0, 0], [0.2, -1], [0.36, 1], [0.8, 0]], s);
  const sway = Math.sin(A.breath * 0.9);
  const r = A.ready;
  const tall = e.type === 'mistman';
  const style = CLAW[e.type] ?? SPECIAL_CLAW[e.type] ?? BOSS_CLAW[e.type] ?? OT_CLAW[e.type];
  q[2] += (tall ? -17 : -11) - 6 * r + sway * 2 - Math.max(0, hit) * 22 + Math.max(0, -hit) * 10;
  q[7] = -78 + r * (tall ? 48 : 70) + sway * 5 + hit * -26 + Math.max(0, -hit) * 40;
  q[9] = -76 + r * (tall ? 42 : 62) - sway * 6 + hit * -30 + Math.max(0, -hit) * 34;
  q[8] = 12 + 8 * r;
  q[10] = 10 + 12 * r;
  q[11] = -q[2] * 0.75 + 4 + sway * 3; // 駝著背、頭往前伸
  q[12] += sway * 3;
  if (!style) return;
  // 市區的：盲獵者壓低身體左右聞、撲擊者四肢著地一樣地走、潛伏者挺著肚子慢慢拖
  const go = Math.min(1, Math.hypot(A.fwd, A.lat) / 2);
  for (const [i, v] of Object.entries(style.calm)) q[i] += v;
  for (const [i, v] of Object.entries(style.hot)) q[i] += v * r;
  if (style.sniff) {
    q[11] += Math.sin(A.breath * 2.3) * style.sniff * (1 - go);
    q[12] += Math.sin(A.breath * 1.3) * style.sniff * 0.6 * (1 - go);
  }
  if (style.chop && hit) q[9] += hit < 0 ? -hit * -86 : -hit * 42; // 右手的刀舉高再砍下去
  if (e.type === 'director' && hit) q[7] += 40 * Math.abs(hit); // 只有拿骨鋸的右手砍下去
  // 飛撲：先縮起來、跳出去的時候整個人拉直，撞到牆暈倒
  if (style.heavy && hit) for (const i of [7, 9]) q[i] += hit < 0 ? -hit * 70 : -hit * 34; // 重拳：兩手舉高再砸下來
  const phase = { coil: 'windup', leap: 'run', land: 'stun' }[e.act?.[0]] ?? e.charge?.phase;
  const to = (k, v, w) => (A[k] = (A[k] ?? 0) + (v - (A[k] ?? 0)) * w);
  to('coil', phase === 'windup' ? 1 : 0, phase === 'windup' ? 0.25 : 0.4);
  to('leap', phase === 'run' ? 1 : 0, 0.4);
  to('daze', phase === 'stun' ? 1 : 0, 0.15);
  if (style.ram) {
    // 屠夫、巨屍的衝撞：先低頭、縮起來，再用肩膀頂著跑（腳照跑步的動作）
    for (const [i, v] of Object.entries(RAM_UP)) q[i] += v * A.coil;
    for (const [i, v] of Object.entries(RAM)) q[i] += (v - q[i]) * A.leap;
  } else {
    if (A.coil > 0.01) COIL.forEach((v, i) => (q[i] += v * A.coil));
    if (A.leap > 0.01) LEAP.forEach((v, i) => (q[i] += (v - q[i]) * A.leap));
  }
  if (A.daze > 0.01) DAZE.forEach((v, i) => (q[i] += (v + (i === 12 || i === 11 ? Math.sin(A.breath * 6) * 9 : 0)) * A.daze));
}
// 每一種平常、發現你之後的姿勢要再加多少（第幾個數字見最上面的說明）
const CLAW = {
  director: { calm: { 7: -4, 9: 8, 10: 8 }, hot: { 2: -4, 7: -36, 8: 14, 9: 26 }, sniff: 0 },
  patient: { calm: { 2: -5, 12: 4 }, hot: { 7: 6, 9: 10, 8: 8, 10: 6 }, sniff: 5 },
  sewerhunter: { calm: { 2: -14, 3: 16, 4: -14, 5: 16, 6: -14, 7: 22, 9: 26, 11: 8 }, hot: { 2: -10, 3: 8, 5: 8, 4: -8, 6: -8, 7: -18, 9: -22, 8: 14, 10: 14 }, sniff: 11 },
  sewerpouncer: { calm: { 2: -21, 3: 32, 4: -34, 5: 32, 6: -34, 7: 30, 9: 30, 11: 14 }, hot: { 2: -8, 7: -20, 9: -20, 8: 10, 10: 10 }, sniff: 8 },
  sewerlurker: { calm: { 2: 6, 8: 10, 10: 10, 11: -6 }, hot: { 2: -8, 8: 8, 10: 8, 7: -8, 9: -8 }, sniff: 6 },
};
const RAM_UP = { 1: -0.04, 2: -24, 3: 30, 4: -22, 5: -6, 6: -30, 7: 20, 9: 20, 8: 12, 10: 12, 11: -14 };
const RAM = { 2: -46, 7: -14, 8: -18, 9: -30, 10: 20, 11: 34, 12: 7 };
const COIL = [0, -0.05, -20, 34, -40, 34, -40, -34, 14, -34, 14, 26, 0];
const LEAP = [0, 0.1, -52, -22, -40, -34, -56, 62, 12, 62, 12, 44, 0];
const DAZE = [0, 0, -16, 14, -22, 6, -16, -40, 6, -40, 6, -16, 0];

// 倒地、扶人：手肘往外、往後彎
const freePole = (B, s) => norm([0, 1, 2].map((i) => B.r[i] * s - B.f[i] - B.u[i] * 0.4));

// 畫一個人。M：腳底的位置、面向；q：姿勢；look：衣服、帽子、斷掉的地方。回傳每一節在哪裡
function drawBody(out, M, q, side, { man, tool, arms, gun, work, free, turn, back = 0, lie = 0, hat = true, gone = [], last = null, k = 1 }) {
  const bones = {};
  const off = (n) => gone.includes(n);
  const put = (tag, name, J) => {
    bones[tag] = J;
    out.add(`${man}.${name}`, J, 1, tag);
  };
  // 斷口：a 是往外的方向、b 是另一個方向
  const stump = (tag, o, a, b, r) => {
    const J = { o, r: cross(a, b).map((v) => v * r), u: b.map((v) => v * r), f: a.map((v) => v * r) };
    bones[`cut.${tag}`] = J;
    out.add('gore.cut', J, 1, `cut.${tag}`);
  };
  const neg = (v) => v.map((n) => -n);
  const R = joint(M, 0, off('thighL') && off('thighR') ? q[0] : Math.max(q[0], legDepth(q)), q[1], 0, 0, q[12] * RAD * side);
  for (const s of [-1, 1]) {
    const n = s < 0 ? 'L' : 'R';
    const i = s * side < 0 ? 3 : 5; // side：左右對調，看起來才不會每個人都一樣
    const T = joint(R, s * 0.1, 0, 0, q[i] * RAD, 0, (q[s < 0 ? 13 : 14] ?? 0) * RAD);
    if (off(`thigh${n}`)) {
      stump(`thigh${n}`, at(T, 0, -0.03, 0), neg(T.u), T.f, 0.09);
      continue;
    }
    put(`thigh${n}`, 'thigh', T);
    const S = joint(T, 0, -THIGH, 0, (q[i + 1] - q[i]) * RAD);
    if (off(`shin${n}`)) stump(`shin${n}`, at(T, 0, -0.435, 0.004), neg(T.u), T.f, 0.072);
    else put(`shin${n}`, 'shin', S);
  }
  const B = joint(R, 0, -0.02, 0, q[2] * RAD);
  const C = joint(B, 0, 0, 0, 0, 0.42 * (arms ? 1 - k : 1)); // 端槍的時候左肩在前面
  put('torso', 'torso', C);
  const N = joint(B, 0, 0.66, 0, q[11] * RAD);
  if (off('head')) stump('head', at(N, 0, 0.0, 0.004), N.u, neg(N.f), 0.062);
  else {
    const e = arms ? k : 0;
    const H = joint(N, 0, 0.16, 0, 0, 0.08 * e, 0.1 * e);
    put('head', 'head', H);
    if (hat) put('hat', 'hat', H);
  }
  bones.body = B;
  if (arms) {
    // 死掉：兩隻手從拿槍的樣子慢慢鬆開
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'L' : 'R';
      const i = s * side < 0 ? 7 : 9;
      let U = joint(B, s * 0.21, 0.585, 0, q[i] * RAD, q[i + 1] * RAD * s);
      if (last) U = blendM(inside(B, last[`upper${n}`]), U, k);
      if (off(`upper${n}`)) {
        stump(`upper${n}`, at(B, s * 0.175, 0.56, 0), B.r.map((v) => v * s), B.u, 0.068);
        continue;
      }
      put(`upper${n}`, 'upper', U);
      let L = joint(U, 0, 0, UPPER, -12 * RAD);
      if (last) L = { ...blendM(inside(B, last[`lower${n}`]), L, k), o: L.o };
      if (off(`lower${n}`)) {
        stump(`lower${n}`, at(U, 0, 0, 0.275), U.f, U.u, 0.053);
        continue;
      }
      put(`lower${n}`, 'lower', L);
      if (tool && s > 0) {
        put(`hand${n}`, 'hand', joint(L, 0, 0, LOWER));
        out.add(`${man}.tool`, joint(L, 0, 0, LOWER, tool === 'hang' ? 0 : -55 * RAD), 1, `hand${n}`); // 院長的骨鋸、勾人屍的肉鉤
      } else put(`hand${n}`, 'open', joint(L, 0, 0, LOWER));
    }
    return bones;
  }
  // 平常拿槍的時候槍在哪裡
  const A = joint(B, 0.085, 0.585, 0.02, (q[9] + 10) * RAD);
  let G = joint(A, 0, 0, 0.27 - back);
  const slip = free ? free.k : 0; // 倒地、扶人：手放開手上的東西，槍甩到背後
  const down = lie ? norm(neg(B.u).map((v, i) => v * (1 - lie) + (i === 1 ? -1.4 : 0) * lie)) : neg(B.u); // 趴著：手肘撐在地上
  const slung = (J) => (slip ? blendM(J, joint(B, 0.12, 0.62, -0.2, -Math.PI / 2 + 0.1, 0, 0.35), Math.min(1, slip * 1.4)) : J);
  const socket = (n) => at(C, n === 'L' ? -0.2 : 0.2, 0.585, 0);
  // 手臂伸不到：槍拿近一點，手才不會離開手臂。回傳要移動多少
  const closer = (spots) => {
    let by = [0, 0, 0];
    for (let i = 0; i < 4; i++) for (const n of Object.keys(spots)) {
      const d = sub(socket(n), move(spots[n], by, 1));
      const l = Math.hypot(...d);
      const over = (l - (UPPER + LOWER) * 0.99) * (1 - slip);
      if (over > 0) by = move(by, d, over / l);
    }
    return by;
  };
  // 手上沒有東西：張開的手，和拿東西的手是同一雙。J：前臂的末端
  const bare = (n, J) => {
    bones[`hand${n}`] = J;
    const s = n === 'L' ? 1 : -1;
    let { f, r } = J;
    const flat = (M.o[1] + 0.03 - J.o[1]) / 0.2;
    if (lie && f[1] < flat) {
      // 趴著：手指碰到地就彎起來貼著地，不會插進去
      f = norm([f[0], flat * lie + f[1] * (1 - lie), f[2]]);
      r = norm(cross(f, J.u));
    }
    const u = cross(r, f);
    drawHand(out, { o: J.o, f, r: u, u: r.map((v) => v * s) }, between('open', 'open', 0));
  };
  // 趴著、手沒有在槍上：手肘往外張，手在肩膀正下方的時候才不會甩來甩去
  const spread = (pole, s, k) => (lie * k > 0 ? norm(pole.map((v, i) => v + (B.r[i] * s + B.f[i] * 0.6 - B.u[i] * 0.2 - v) * lie * k)) : pole);
  // aside：手放開槍多少
  const limb = (n, W, aside = 0) => {
    const s = n === 'L' ? -1 : 1;
    let pole = norm(move(down, B.r, s > 0 ? 0.55 : -0.35));
    if (work) {
      // 手收到肩膀正下方的時候，手肘往後彎，不然會左右亂甩
      const d = norm(sub(W, socket(n)));
      const k = Math.max(0, d[0] * pole[0] + d[1] * pole[1] + d[2] * pole[2]);
      pole = spread(norm(move(pole, B.f, -1.6 * k * k)), s, aside);
    }
    if (slip) {
      const to = free[n](B);
      W = W.map((v, i) => v + (to[i] - v) * slip);
      const p = freePole(B, s);
      pole = norm(pole.map((v, i) => v + (p[i] - v) * slip));
    }
    const [U, L] = arm(socket(n), W, elbowTo(turn, B, n, socket(n), W, pole));
    put(`upper${n}`, 'upper', U);
    put(`lower${n}`, 'lower', L);
    if (slip > 0.25) bare(n, joint(L, 0, 0, LOWER));
    else bones[`hand${n}`] = joint(L, 0, 0, LOWER);
  };
  // 沒有事做的手放在哪裡：站著在肚子前面，趴著撐在頭旁邊的地上
  const idleAt = (s) => {
    const [x, y, z] = MATE.idle.map((v, i) => v + (MATE.rest[i] - v) * lie);
    return at(B, s * x, y, z);
  };
  // 趴著：手和東西不能伸到地底下
  const floor = (W) => (lie ? [W[0], Math.max(W[1], M.o[1] + 0.06 * lie), W[2]] : W);
  const lift = (o, list, place) => {
    if (!lie) return o;
    const low = Math.min(...list.filter(([n]) => /^(hand|gun)/.test(n)).map(([, P]) => place(P).o[1]));
    return [o[0], o[1] + Math.max(0, M.o[1] + 0.03 - low) * lie, o[2]];
  };
  // 換武器的時候：右手先去握新的（from：上一把放手的地方）、左手晚一點才扶上去。回傳兩隻手各要移動多少（null：手張開，不照拿槍的樣子）
  const grip = (spots, stow, from) => {
    const by = {};
    for (const n of ['R', 'L']) {
      const k = !stow ? 1 : n === 'L' ? stow.left : from ? stow.grab : 1;
      const rest = n === 'L' ? floor(idleAt(-1)) : k < 1 ? at(B, ...from) : null;
      const W = k < 1 ? rest.map((v, i) => v + (spots[n][i] - v) * k) : spots[n];
      limb(n, stow || n === 'L' ? floor(W) : W, stow ? 1 - (n === 'L' ? stow.left : ease(stow.k)) : 0);
      const end = bones[`hand${n}`].o;
      by[n] = k < 0.5 ? null : sub(end, spots[n]);
      if (k < 0.5 && slip <= 0.25) bare(n, bones[`hand${n}`]);
    }
    return by;
  };
  // 手、槍、子彈擺到他身上。手腕在 wrist 的哪一邊就是哪一隻手，手指跟在手掌後面
  const show = (list, place, by, wrist) => {
    let n = null;
    for (const [name, P, tint] of list) {
      if (name === 'sleeve') continue;
      if (!name.startsWith('hand.')) {
        out.add(name, place(P), tint);
        continue;
      }
      if (name === 'hand.palm') n = ['R', 'L'].reduce((a, b) => (!wrist[b] || (wrist[a] && Math.hypot(...sub(wrist[a], P.o)) <= Math.hypot(...sub(wrist[b], P.o))) ? a : b));
      if (slip > 0.25 || !by[n]) continue;
      const J = place(P);
      out.add(name, { ...J, o: move(J.o, by[n], 1) }, tint);
    }
  };
  if (work?.at === 'gun') {
    // 換彈：他自己畫面上的那一套，把平常拿著的槍對到身上的槍，其他的跟著過去
    const { rest } = work;
    const H = slung(G);
    const [vr, vu, vf] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => H.r[i] * rest.r[k] + H.u[i] * rest.u[k] + H.f[i] * rest.f[k]));
    const turn = (d) => [0, 1, 2].map((i) => vr[i] * d[0] + vu[i] * d[1] + vf[i] * d[2]);
    let o = sub(H.o, turn(rest.o));
    const parts = new Parts();
    const { wrist, hold } = work(parts);
    const spot = (p) => turn(p).map((v, i) => v + o[i]);
    o = move(o, closer({ L: spot(wrist.L), R: spot(wrist.R) }), 1);
    const place = (P) => ({ o: spot(P.o), r: turn(P.r), u: turn(P.u), f: turn(P.f) });
    let K = place(hold);
    let at0 = place;
    const { stow } = work;
    if (stow) {
      // 換武器：整把槍連手一起，從收著的地方移到手上
      const X = carry(B, K, stow.kind, stow.k, lie);
      const wear = K;
      K = X;
      at0 = (P) => inside(X, relative(wear, place(P)));
      X.o = move(X.o, closer({ R: at0({ ...hold, o: wrist.R }).o }), 1);
      X.o = lift(X.o, parts.list, at0);
    } else if (work.look) {
      o = lift(o, parts.list, place);
      K = place(hold);
    }
    const shift = grip({ R: at0({ ...hold, o: wrist.R }).o, L: at0({ ...hold, o: wrist.L }).o }, stow, work.from);
    show(parts.list, at0, shift, wrist);
    bones.gun = K;
    if (work.info) bones.fx = { shine: work.info.shine, mist: work.info.mist?.map((o) => at0({ ...hold, o }).o), fire: work.info.fire && { k: work.info.fire.k, from: at0({ ...hold, o: work.info.fire.from }).o, to: at0({ ...hold, o: work.info.fire.to }).o } };
    return bones;
  }
  if (work) {
    // 拿刀、用醫療用品：手和東西的位置直接用他自己畫面上的那一套，眼睛換成胸口前面的一點，手臂再接過去
    const V = joint(B, 0, ...MATE[work.at], (q[9] + 10) * RAD);
    const place = (P) => {
      const turn = (d) => [0, 1, 2].map((i) => V.r[i] * d[0] + V.u[i] * d[1] - V.f[i] * d[2]);
      return { o: turn(P.o).map((v, i) => v + V.o[i]), r: turn(P.r), u: turn(P.u), f: turn(P.f) };
    };
    let at0 = place;
    const see = (p) => {
      const d = sub(p, V.o);
      return [V.r, V.u, V.f].map((a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]);
    };
    const solve = (s, W) => arm(at(C, s * 0.2, 0.585, 0), W, elbowTo(turn, B, s < 0 ? 'L' : 'R', at(C, s * 0.2, 0.585, 0), W, spread(norm(move(neg(B.u), B.r, s * 0.6)), s, 1)));
    const spot = (o) => at0({ o, r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] }).o;
    // 先擺一次：手腕太遠、手臂伸不到的時候整組拉近，手才不會離開手臂；再算出手肘，照手肘擺一次（繃帶要纏在前臂上）
    const trial = new Parts();
    const first = work(trial, {});
    if (first.lift) V.o = move(move(V.o, B.u, MATE.mouth[0] * first.lift), V.f, MATE.mouth[1] * first.lift);
    for (let i = 0; i < 4; i++) for (const [n, s] of [['L', -1], ['R', 1]]) {
      if (!first.wrist[n]) continue;
      const d = sub(at(C, s * 0.2, 0.585, 0), spot(first.wrist[n]));
      const l = Math.hypot(...d);
      const over = l - (UPPER + LOWER) * 0.985;
      if (over > 0) V.o = move(V.o, d, over / l);
    }
    V.o = lift(V.o, trial.list, place);
    const { stow, from } = work;
    if (stow && !work.two) {
      // 換武器：從收著的地方移到手上
      const K = place(first.hold);
      const X = carry(B, K, stow.kind, stow.k, lie);
      at0 = (P) => inside(X, relative(K, place(P)));
      X.o = move(X.o, closer({ R: spot(first.wrist.R) }), 1);
      X.o = lift(X.o, trial.list, at0);
    }
    const elbow = {};
    for (const n of ['L', 'R']) {
      const w = work(new Parts(), { ...elbow }).wrist[n];
      if (w) elbow[n] = see(solve(n === 'L' ? -1 : 1, spot(w))[1].o);
    }
    const parts = new Parts();
    const { wrist, hold, flame } = work(parts, elbow);
    if (flame) bones.fx = { flame: { at: spot(flame.at), k: flame.k } }; // 汽油彈點著的布條
    const by = {};
    for (const [n, s] of [['L', -1], ['R', 1]]) {
      const idle = floor(idleAt(s));
      let W = wrist[n] ? spot(wrist[n]) : idle;
      if (stow && from && n === 'R' && stow.grab < 1) W = floor(at(B, ...from).map((v, i) => v + (W[i] - v) * stow.grab));
      else if (stow && n === 'L' && wrist.L) W = idle.map((v, i) => v + (W[i] - v) * stow.left);
      const to = slip ? free[n](B) : W;
      const pole = norm(move(neg(B.u), B.r, s * 0.6));
      const [U, L] = slip ? arm(at(C, s * 0.2, 0.585, 0), W.map((v, i) => v + (to[i] - v) * slip), norm(freePole(B, s).map((v, i) => pole[i] + (v - pole[i]) * slip))) : solve(s, W);
      put(`upper${n}`, 'upper', U);
      put(`lower${n}`, 'lower', L);
      const empty = stow && (n === 'R' ? from && stow.grab < 0.5 : stow.left < 0.5); // 還沒握到、已經放開
      by[n] = empty ? null : sub(at(L, 0, 0, LOWER), spot(wrist[n] ?? [0, 0, 0]));
      if (wrist[n] && !empty && slip < 0.2) bones[`hand${n}`] = joint(L, 0, 0, LOWER);
      else bare(n, joint(L, 0, 0, LOWER));
    }
    if (slip < 0.2) show(parts.list, at0, by, wrist);
    if (hold) bones.gun = at0(hold);
    return bones;
  }
  if (free && !gun) {
    // 倒地、扶人：兩隻手各自要去的地方
    for (const [n, s] of [['L', -1], ['R', 1]]) {
      const [x, y, z] = MATE.idle;
      const W = at(B, s * x, y, z).map((v, i) => v + (free[n](B)[i] - v) * free.k);
      const [U, L] = arm(at(C, s * 0.2, 0.585, 0), W, freePole(B, s));
      put(`upper${n}`, 'upper', U);
      put(`lower${n}`, 'lower', L);
      bare(n, joint(L, 0, 0, LOWER));
    }
    return bones;
  }
  // 活著：右手握槍、左手扶槍
  const g = gunModel(gun);
  const fore = foreOf(gun);
  const wristR = [g.grip[0] + 0.03, g.grip[1] - 0.005, g.grip[2] - 0.05];
  const wristL = [fore[0] - 0.02, fore[1] - 0.045, fore[2] - 0.05];
  if (lie) G = { ...G, o: move(G.o, closer({ L: at(G, ...wristL), R: at(G, ...wristR) }), 1) }; // 趴著：護木比較遠
  limb('R', at(G, ...wristR));
  limb('L', at(G, ...wristL));
  if (slip <= 0.25) {
    rightHand(out, G, g.grip);
    leftHand(out, G, fore, g.fore[2] < 0.1 ? 1 : 0);
  }
  G = slung(G);
  bones.gun = G;
  return bones;
}

// 倒地、扶人的時候兩隻手在哪裡。回傳 null 或 { k 手放開武器多少, L(B), R(B) }（B：上半身的座標）
function handsOf(e, A, M, t) {
  const smooth = (v) => v * v * (3 - 2 * v);
  const step = (a, b, v) => smooth(Math.max(0, Math.min(1, (v - a) / (b - a))));
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const spot = (m) => [m.px + (m.x - m.px) * t, m.py + (m.y - m.py) * t];
  // 兩個人的手拉在一起的地方：倒地的人往扶他的人那邊一點
  const grasp = (m, h) => {
    const [a, b] = [spot(m), spot(h)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const r = Math.min(0.42, d * 0.5) / d;
    return [a[0] + (b[0] - a[0]) * r, 0.55, a[1] + (b[1] - a[1]) * r];
  };
  if (A.hurt > 0) {
    const pull = step(...DOWN.press, A.riseT / DOWNED.revive);
    const c = A.crawl ?? 0;
    const walk = (e.pwalk + (e.walk - e.pwalk) * t) / DOWN.stride;
    const crawl = (s) => {
      const q = (((walk + (s < 0 ? 0.5 : 0)) % 1) + 1) % 1;
      return at(M, s * 0.2, 0.05 + key([[0, 0], [0.18, 0.09], [0.36, 0], [1, 0]], q), key([[0, 0.02], [0.36, 0.3], [0.42, 0.3], [1, 0.02]], q));
    };
    return {
      k: smooth(A.hurt),
      L: (B) => mix(at(B, 0.02, 0.2, 0.15), crawl(-1), c),
      R: () => mix(mix(at(M, 0.27, 0.05, 0.1), crawl(1), c), e.helper ? grasp(e, e.helper) : at(M, 0.2, 0.5, 0.25), pull),
    };
  }
  if (!(A.aid > 0)) return null;
  const m = e.aid ?? A.with;
  A.with = m;
  // 按著他的傷口（身體在頭的後面），手伸不到太旁邊、太遠的地方
  let [x, z] = [0, 0.42];
  let hold = at(M, 0.1, 0.55, 0.4);
  if (m) {
    const [mx, my] = spot(m);
    const d = [mx - Math.cos(m.yaw ?? m.angle) * 0.35 - M.o[0], my - Math.sin(m.yaw ?? m.angle) * 0.35 - M.o[2]];
    const a = Math.max(-0.9, Math.min(0.9, Math.atan2(d[0] * M.r[0] + d[1] * M.r[2], d[0] * M.f[0] + d[1] * M.f[2])));
    const r = Math.max(0.35, Math.min(0.62, Math.hypot(...d)));
    [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    hold = grasp(m, e);
  }
  const push = 0.02 * Math.max(0, Math.sin(A.aidT * 7));
  const pull = step(...DOWN.press, A.aidT / DOWNED.revive);
  return { k: smooth(A.aid), L: () => at(M, x - 0.06, 0.27 - push, z), R: () => mix(at(M, x + 0.05, 0.3 - push, z), hold, pull) };
}

// 手上在做的事：用醫療用品、拿刀（揮、轉、檢視）、換彈、換武器。只是拿著槍是 null
function workOf(e, A, t) {
  const heal = A.cure?.heal;
  if (heal) return Object.assign((out, elbow) => drawMed(out, heal, elbow), { at: 'med' });
  const arm = A.hurl?.arm;
  if (arm) return Object.assign((out, elbow) => drawHurl(out, arm, elbow), { at: 'med' });
  const act = A.loader?.act;
  if (act?.item?.kind === 'gun') return Object.assign(loadWork(act, A.lie ?? 0), { from: A.from });
  if (e.kind !== 'player') return null;
  if (!act && e.gun && gunModel(e.gun.id).pair) return Object.assign(loadWork({ item: { id: e.gun.id, it: e.gun }, reload: null, feed: null, cycle: null, slide: 0, raise: null }, A.lie ?? 0), { from: A.from }); // 雙槍：只是拿著也是一手一把
  const hold = act?.item ?? (e.gun ? null : e.melee);
  const id = hold?.id;
  if (!MELEE[id]) return null;
  const { windup, recover } = MELEE[id];
  const swing = e.swing ? { t: Math.max(0, e.swing.t + (t - 1) / 60), windup, recover } : null;
  let raise = swing ? null : act?.raise ?? null;
  const stow = act ? stowOf(act) : null;
  const two = id === 'melee_shadow'; // 一手一把：兩隻手一起從下面抽出來
  if (stow && two) raise = { ...(raise ?? { act: null, b: 0, w: 1, len: 0.1 }), kind: act.holster, a: Math.max(0, stow.k) };
  const pose = (out) => {
    const { M } = drawViewMelee(out, id, { ...CALM, raise }, swing);
    const [R, L] = out.list.filter(([n]) => n === 'hand.palm').map(([, H]) => H.o);
    return { wrist: { R, L }, hold: M };
  };
  return Object.assign(pose, { at: 'blade', stow, two, from: A.from });
}

// 敵人甩出去的那隻手：槍暫時背到後面，右手從頭上往前往下帶，再回去拿槍
function foeToss(t) {
  const [swing, back] = HURL.foe;
  const k = Math.min(1, 0.35 + t / 0.07) * (1 - ease((t - swing) / back));
  return {
    k,
    R: (B) => at(B, ...curve([[0, [0.24, 0.86, 0.2]], [0.07, [0.16, 0.8, 0.44]], [0.16, [0.02, 0.5, 0.5]], [swing, [-0.08, 0.24, 0.36]]], t)),
    L: (B) => at(B, -0.16, 0.42, 0.4),
  };
}

// 拾荒者。站著的時候頭的中心、身體的高度要和 fdata.js 的 BODY 對得上（看到哪裡就打得到哪裡）
// t：這格畫面在兩步邏輯中間的哪裡；A：newAnim 的狀態
export function drawScav(out, e, t, A = newAnim(e)) {
  if (four(e)) return four(e)[2](out, e, t, A, strikeAt(e, t));
  const look = { gone: e.type === 'crawler' ? NO_LEGS : [], man: `man.${outfitOf(e)}`, tool: e.type === 'director' || BOSS_CLAW[e.type]?.chop || (e.type === 'snagger' && !['throw', 'pull'].includes(e.act?.[0]) && 'hang'), gun: e.gun?.id, hat: A.hat };
  const size = (M) => {
    const k = (e.beast && SHAPES[e.type]?.scale) || 1;
    return k === 1 ? M : { o: M.o, r: M.r.map((v) => v * k), u: M.u.map((v) => v * k), f: M.f.map((v) => v * k) };
  };
  const back = e.back ? (e.pback ?? 0) + (e.back - (e.pback ?? 0)) * t : 0; // 貼著人的時候往後退一點
  const x = e.px + (e.x - e.px) * t - Math.cos(e.yaw) * back;
  const y = e.py + (e.y - e.py) * t - Math.sin(e.yaw) * back;
  if (e.dead) {
    const T = Math.max(0, e.deadT + (t - 1) / 60);
    const d = e.death;
    const M = size(facing(x, 0, y, deathYaw(d, T)));
    const q = glide(DEATHS[d.type], T);
    // 從死掉那一刻的姿勢接過去
    const ease = (n) => {
      const v = Math.min(1, T / n);
      return v * v * (3 - 2 * v);
    };
    const { last } = A;
    if (last && T < 0.3) {
      const from = last.q;
      const was = d.side > 0 ? from : [...from.slice(0, 3), from[5], from[6], from[3], from[4], ...from.slice(7)];
      const k = 1 - ease(0.3);
      for (let i = 0; i < 7; i++) q[i] += (was[i] - DEATHS[d.type][0][1][i]) * k;
      const start = DEATHS[d.type][0][1];
      q[11] += (was[11] - start[11]) * k;
      q[12] += (was[12] * d.side - start[12]) * k;
      q[13] = from[13] * k;
      q[14] = from[14] * k;
    }
    const bones = drawBody(out, M, q, d.side, { ...look, arms: true, gone: d.gone, last, k: ease(0.26) });
    const blade = !e.gun && e.kind === 'player' && e.melee?.id;
    if (!e.gun && !blade) return bones;
    // 槍脫手，掉在旁邊
    const F = facing(x, key(d.type === 'lying' ? [[0, 0.3], [0.3, 0.05]] : [[0, 1.3], [0.2, 1.05], [0.5, 0.05]], T), y, d.from + d.side * 0.6);
    let G = joint(F, 0.15 + 0.4 * ease(0.5), 0, 0.35 + 0.25 * ease(0.5), key([[0, 0], [0.25, -0.7], [0.5, 0]], T), ease(0.5), key([[0, 0], [0.5, Math.PI / 2]], T));
    if (last?.gun) G = blendM(inside(facing(x, 0, y, d.from), last.gun), G, ease(0.34));
    if (blade) drawMelee(out, G, blade);
    else drawGun(out, G, e.gun.id, 1, {}, { att: e.gun.att });
    return bones;
  }
  const yaw = e.pyaw + Math.atan2(Math.sin(e.yaw - e.pyaw), Math.cos(e.yaw - e.pyaw)) * t;
  const q = livePose(e, A, t);
  const M = size(facing(x, (A.hop ?? 0) + (e.plift ?? 0) + ((e.lift ?? 0) - (e.plift ?? 0)) * t, y, yaw));
  const free = e.kind === 'player' ? handsOf(e, A, M, t) : (A.tossT ?? null) !== null && !e.beast ? foeToss(A.tossT) : null;
  const work = free?.k >= 1 ? null : workOf(e, A, t);
  const turn = { old: A.elbow, max: A.elbowT ?? 0, now: {} };
  // 右手剛剛在哪裡：換武器的時候從那裡伸過去拿新的
  const keepHand = (bones) => {
    [A.elbow, A.elbowT] = [turn.now, 0];
    if (A.loader?.act?.stow !== 2) A.from = relative(bones.body, bones.handR ?? { ...bones.lowerR, o: at(bones.lowerR, 0, 0, LOWER) }).o;
    return bones;
  };
  if (work) {
    const bones = drawBody(out, M, q, 1, { ...look, work, free, turn, back: A.kick * 0.006, lie: A.lie ?? 0 });
    A.last = { q, gun: bones.gun ? relative(M, bones.gun) : null };
    for (const n of ['upperL', 'upperR', 'lowerL', 'lowerR']) A.last[n] = relative(bones.body, bones[n]);
    return keepHand(bones);
  }
  if (!e.gun) {
    const bones = drawBody(out, M, q, 1, free ? { ...look, free } : { ...look, arms: true });
    A.last = { q, gun: null };
    for (const n of ['upperL', 'upperR', 'lowerL', 'lowerR']) A.last[n] = relative(bones.body, bones[n]);
    return bones;
  }
  const bones = drawBody(out, M, q, 1, { ...look, arms: false, free, turn, back: A.kick * 0.006, lie: A.lie ?? 0 });
  A.last = { q, gun: relative(M, bones.gun) };
  for (const n of ['upperL', 'upperR', 'lowerL', 'lowerR']) A.last[n] = relative(bones.body, bones[n]);
  drawGun(out, bones.gun, e.gun.id, 1, {}, { att: e.gun.att });
  return keepHand(bones);
}
