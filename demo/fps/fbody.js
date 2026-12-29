// 敵人的身體：骨架（骨盆、上半身、大腿、小腿、手臂、頭）和倒下去的動作
import { at, drawGun, facing, gunModel, joint, key, leftHand, rightHand } from './fmodel.js';
import { OUTFIT_COUNT } from './fsoldier.js';
import { norm } from './fshape.js';

const RAD = Math.PI / 180;
const HIP = 0.82;
const THIGH = 0.42;

// 一個姿勢是一排數字（角度是度，和地面比；正的 = 往後仰、腳往前踢）：
//  0 骨盆高度  1 往前移幾公尺  2 上半身  3 左大腿  4 左小腿  5 右大腿  6 右小腿
//  7 左手臂抬高（-90 垂下、0 往前、90 往上，和上半身比）  8 左手往外張  9 右手臂抬高  10 右手往外張  11 頭（和上半身比）  12 往旁邊歪
const STAND = [HIP, 0, 0, 0, 0, 0, 0, -10, 20, -10, 0, 0, 0];
const KNEEL = [0.45, 0.05, -12, 6, -84, -4, -88, -75, 10, -70, 10, -30, 0]; // 兩個膝蓋著地
const FACE_DOWN = [0.14, 0.3, -88, -92, -90, -86, -90, 86, 35, -92, 20, -8, 0];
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
  // 前後都是牆：靠著坐倒在原地
  slump: [[0, STAND], [0.3, [0.5, 0, -6, 60, -48, 52, -54, -70, 15, -75, 12, -20, 3]], [0.6, [0.15, 0, -4, 88, 84, 96, 78, -70, 25, -72, 22, -30, 4]], [0.9, [0.14, 0, -14, 91, 89, 96, 80, -68, 25, -70, 22, -48, 6]]],
};
export const DEATH_TIME = (type) => DEATHS[type].at(-1)[0];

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
function arm(out, man, S, W, pole) {
  let d = sub(W, S);
  let l = Math.hypot(...d);
  d = d.map((v) => v / l);
  l = Math.min(l, (UPPER + LOWER) * 0.995);
  const x = (UPPER * UPPER - LOWER * LOWER + l * l) / (2 * l);
  const h = Math.sqrt(Math.max(0, UPPER * UPPER - x * x));
  const side = norm(cross(cross(d, pole), d));
  const E = move(move(S, d, x), side, h);
  const end = move(S, d, l);
  out.add(`${man}.upper`, toward(S, sub(E, S), side.map((v) => -v)));
  out.add(`${man}.lower`, toward(E, sub(end, E), side.map((v) => -v)));
}

// 畫一個人。M：腳底的位置、面向；q：姿勢；man：哪一套衣服。活著的時候回傳槍的位置
function drawBody(out, M, q, side, { man, arms, reload, gun }) {
  const R = joint(M, 0, Math.max(q[0], legDepth(q)), q[1], 0, 0, q[12] * RAD * side);
  for (const s of [-1, 1]) {
    const i = s * side < 0 ? 3 : 5; // side：左右對調，看起來才不會每個人都一樣
    const T = joint(R, s * 0.1, 0, 0, q[i] * RAD);
    out.add(`${man}.thigh`, T);
    out.add(`${man}.shin`, joint(T, 0, -THIGH, 0, (q[i + 1] - q[i]) * RAD));
  }
  const B = joint(R, 0, -0.02, 0, q[2] * RAD);
  const C = arms ? B : joint(B, 0, 0, 0, 0, 0.42); // 端槍的時候左肩在前面
  out.add(`${man}.torso`, C);
  const N = joint(B, 0, 0.66, 0, q[11] * RAD);
  out.add(`${man}.head`, joint(N, 0, 0.16, 0, 0, arms ? 0 : 0.08, arms ? 0 : 0.1));
  if (arms) {
    // 死掉：兩隻手鬆開
    for (const s of [-1, 1]) {
      const i = s * side < 0 ? 7 : 9;
      const U = joint(B, s * 0.21, 0.585, 0, q[i] * RAD, q[i + 1] * RAD * s);
      out.add(`${man}.upper`, U);
      const L = joint(U, 0, 0, UPPER, -12 * RAD);
      out.add(`${man}.lower`, L);
      out.add(`${man}.open`, joint(L, 0, 0, LOWER));
    }
    return null;
  }
  // 活著：右手握槍、左手扶槍（換彈的時候左手下去拿彈匣再上來）
  const A = joint(B, 0.085, 0.585, 0.02, (q[9] + 10) * RAD);
  const G = joint(A, 0, 0, 0.27, reload * 0.35, 0, -reload * 0.5);
  const g = gunModel(gun);
  const fore = [g.fore[0] - reload * 0.05, g.fore[1] - reload * 0.26, Math.min(0.26, g.fore[2]) * (1 - reload * 0.6)];
  const down = B.u.map((v) => -v);
  arm(out, man, at(C, 0.2, 0.585, 0), at(G, g.grip[0] + 0.03, g.grip[1] - 0.005, g.grip[2] - 0.05), norm(move(down, B.r, 0.55)));
  arm(out, man, at(C, -0.2, 0.585, 0), at(G, fore[0] - 0.02, fore[1] - 0.045, fore[2] - 0.05), norm(move(down, B.r, -0.35)));
  rightHand(out, G, g.grip);
  leftHand(out, G, fore, g.fore[2] < 0.1 ? 1 - Math.min(1, reload * 4) : 0);
  return G;
}

// 拾荒者。站著的時候頭的中心、身體的高度要和 fdata.js 的 BODY 對得上（看到哪裡就打得到哪裡）
export function drawScav(out, e, t) {
  const look = { man: `man.${e.id % OUTFIT_COUNT}`, gun: e.gun.id };
  const x = e.px + (e.x - e.px) * t;
  const y = e.py + (e.y - e.py) * t;
  if (e.dead) {
    const T = Math.max(0, e.deadT);
    const d = e.death;
    const M = facing(x, 0, y, deathYaw(d, T));
    drawBody(out, M, key(DEATHS[d.type], T), d.side, { ...look, arms: true });
    // 槍脫手，掉在旁邊
    const F = facing(x, key([[0, 1.3], [0.2, 1.05], [0.5, 0.05]], T), y, d.from + d.side * 0.6);
    const G = joint(F, 0.15 + 0.4 * Math.min(1, T * 2), 0, 0.35 + 0.25 * Math.min(1, T * 2), key([[0, 0], [0.25, -0.7], [0.5, 0]], T), T < 0.5 ? T * 2 : 1, key([[0, 0], [0.5, Math.PI / 2]], T));
    drawGun(out, G, e.gun.id);
    return;
  }
  const run = Math.min(1, e.speed / 2);
  const s = Math.sin(e.walk * 3.2);
  const c = Math.cos(e.walk * 3.2);
  const up = e.state === 'fight' ? 0 : -43; // 發現你就舉起來，平常槍口朝下
  const bend = (v) => -Math.max(0, v) * 45 * run; // 往前收的那隻腳膝蓋彎起來
  const q = [HIP, 0, (e.flinch > 0 ? 9 : 0) - run * 4, s * 32 * run, s * 32 * run + bend(c), -s * 32 * run, -s * 32 * run + bend(-c), up - 10, 0, up - 10, 0, 0, 0];
  const r = e.reloadT > 0 ? Math.sin(Math.min(1, e.reloadT / 0.35, (e.reloadDur - e.reloadT) / 0.35) * (Math.PI / 2)) * (0.75 + 0.25 * Math.sin(e.reloadT * 9)) : 0;
  const G = drawBody(out, facing(x, 0, y, e.yaw), q, 1, { ...look, arms: false, reload: r });
  drawGun(out, G, e.gun.id);
}
