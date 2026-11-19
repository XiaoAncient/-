// 0.93 火車模式的近戰：畫面（動作、刀光、被打倒在地）。demo/mdraw.js 試過的樣子
//   房主那邊照模擬的狀態畫；加入的人照收到的畫面狀態（client.js 的 e.tm、e.tmDown，rx 是收到的時間）畫，兩次之間自己往前推
import { TILE } from '../config.js';
import { TM_CLASSES, TM_MELEE, feelOf } from '../data/trainmelee.js';
import { MELEE } from '../data/items.js';
import { easeOf } from '../sim/trainmelee.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (k) => 1 - (1 - k) * (1 - k);
const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
export const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
const clsOf = (key) => TM_CLASSES[key] ?? TM_CLASSES.medium;

// 正在做的動作（加入的人：照收到之後過了多久往前推一點）
export function actView(e) {
  const a = e.tm?.act;
  if (!a) return null;
  if (e.tm.rx === undefined) return a;
  const total = a.windup + a.strike + a.recover;
  const t = Math.min(total, a.t + Math.min(0.2, Math.max(0, performance.now() - e.tm.rx) / 1000));
  const struck = !a.pending && t >= a.windup;
  const done = struck && t >= a.windup + a.strike;
  return { ...a, t, struck, done, k: struck ? clamp((t - a.windup) / a.strike, 0, 1) : 0 };
}

// 被打倒在地：{ left 還要躺幾秒, up 爬起來還要幾秒, a 倒的方向 }（爬起來了是 null）
export function downView(e, world) {
  const d = e.tmDown;
  if (!d) return null;
  const G = TM_MELEE.getUp;
  let rest;
  if (d.rx === undefined) rest = d.until + G - world.time;
  else rest = d.left + d.up - Math.max(0, performance.now() - d.rx) / 1000;
  if (rest <= 0) return null;
  return { left: Math.max(0, rest - G), up: clamp(rest, 0, G), a: d.a };
}

export const zapOn = (e, world) => e.tmZap === true || (typeof e.tmZap === 'number' && e.tmZap > world.time);

// 拿著近戰的人的動作：{ base 面向, rot 轉多少, fwd 往前（負的是往後）幾像素, scale, jx, jy 抖 }
//   base0：平常的面向　hostAngle：加入的人自己的角色，舉起來轉身慢的武器照房主的面向（不然一放開就跳過去）
export function tmPose(e, base0) {
  const a = actView(e);
  const h = e.tm?.hold;
  let base = base0;
  let rot = 0;
  let fwd = 0;
  let scale = 1;
  let jx = 0;
  let jy = 0;
  let snap = false;
  const melee = e.melee?.id ?? a?.melee;
  if (a && a.kind === 'attack') {
    const C = clsOf(a.cls);
    const wk = clamp(a.t / Math.max(0.01, a.windup), 0, 1);
    const sk = a.struck ? easeOf(a.ez, a.k) : 0;
    const rk = a.done ? clamp((a.t - a.windup - a.strike) / Math.max(0.01, a.recover), 0, 1) : 0;
    const free = a.done && C.aimFree < 1 && rk >= C.aimFree; // 輕的：收招到一半就可以轉身
    if (a.struck && !free) base = a.a0;
    else if (!a.struck && C.turn > 0 && Number.isFinite(e.hostAngle)) base = e.hostAngle;
    snap = a.struck && !a.done;
    if (a.type === 'sweep') {
      const half = a.arc / 2;
      const from = -(half + C.pull);
      const to = half + C.over;
      if (!a.struck) {
        const k = a.heavy ? 1 : ease(wk);
        rot = from * k;
        fwd = -1.5 * k * (C.pull / 0.22);
      } else if (!a.done) {
        rot = from + (to - from) * sk;
        fwd = 1.5;
      } else {
        const k = rk < C.hold ? 0 : easeInOut((rk - C.hold) / (1 - C.hold));
        rot = to * (1 - k);
        fwd = 1.5 * (1 - k) + (a.whiff ? 2.5 * Math.sin(Math.min(1, rk * 2) * Math.PI) : 0);
      }
      rot *= a.dir;
    } else if (a.type === 'spin') {
      if (!a.struck) rot = -0.5 * a.dir;
      else if (!a.done) rot = a.dir * (-0.5 + (TAU + 0.5) * sk);
    } else if (a.type === 'thrust') {
      if (!a.struck) fwd = -4 * (a.heavy ? 1 : ease(wk));
      else if (!a.done) fwd = -4 + 10 * sk;
      else fwd = 6 * (1 - easeInOut(rk));
    } else if (a.type === 'chop' || a.type === 'slam') {
      const big = a.type === 'slam' ? 1.2 : 1.13;
      if (!a.struck) {
        const k = a.heavy ? 1 : ease(wk);
        scale = 1 + (big - 1) * k;
        fwd = -2.5 * k;
        rot = -a.dir * 0.3 * k;
      } else if (!a.done) {
        scale = big - (big - 0.94) * sk;
        fwd = -2.5 + 8 * sk;
        rot = a.dir * (-0.3 + 0.4 * sk);
      } else {
        const k = rk < C.hold ? 0 : easeInOut((rk - C.hold) / (1 - C.hold));
        scale = 0.94 + 0.06 * k;
        fwd = 5.5 * (1 - k) + (a.whiff ? 2 : 0) * (1 - k);
        rot = a.dir * 0.1 * (1 - k);
      }
    } else if (a.type === 'burst') {
      if (!a.struck) {
        fwd = -1.5;
        jx = Math.random() * 1.2 - 0.6;
      } else fwd = a.done ? 3 * (1 - easeInOut(rk)) : 3;
    }
  } else if (a && a.kind === 'shove') {
    base = a.a0;
    if (!a.struck) fwd = -1.5 * clamp(a.t / Math.max(0.01, a.windup), 0, 1);
    else {
      const k = clamp((a.t - a.windup) / Math.max(0.01, a.strike + a.recover), 0, 1);
      fwd = k < 0.25 ? -1.5 + 6.5 * (k / 0.25) : 5 * (1 - easeInOut((k - 0.25) / 0.75));
    }
    snap = true;
  } else if (h && h.charging && melee) {
    // 蓄力：舉著（重擊的準備姿勢），蓄滿了在抖
    const F = feelOf(melee);
    const C = clsOf(F.cls);
    const H = F.heavy;
    if (C.turn > 0 && Number.isFinite(e.hostAngle)) base = e.hostAngle;
    const k = ease(clamp(h.t / Math.max(F.windup ?? MELEE[melee]?.windup ?? 0.2, TM_MELEE.tap), 0, 1));
    const half = ((H.arc ?? 90) * Math.PI) / 360;
    const dir = e.tm.swingDir ?? -1;
    if (H.kind === 'sweep') {
      rot = -dir * (half + C.pull) * k;
      fwd = -1.5 * k * (C.pull / 0.22);
    } else if (H.kind === 'spin') rot = -0.5 * dir * k;
    else if (H.kind === 'thrust') fwd = -4 * k;
    else if (H.kind === 'chop' || H.kind === 'slam') {
      scale = 1 + (H.kind === 'slam' ? 0.2 : 0.13) * k;
      fwd = -2.5 * k;
      rot = -dir * 0.3 * k;
    } else fwd = -1.5 * k;
    if (h.full) {
      jx = Math.random() - 0.5;
      jy = Math.random() - 0.5;
    }
  } else return null;
  return { base, rot, fwd, scale, jx, jy, snap };
}

// 刀光：k0～k1 是刀劃過的那一段（越新越亮）。t：{ kind, heavy, a0, dir, arc, reach, cls, color, ez }
//   fading：揮完之後慢慢消失的那一段（k0 是尾巴追上來的進度）
export function drawSmear(ctx, px, py, t, k0, k1, alpha, fading = false) {
  const c = t.color;
  const C = clsOf(t.cls);
  const R = t.reach * TILE + (t.heavy ? 2 : 1);
  const ez = (k) => (fading ? ease(k) : easeOf(t.ez, k));
  if (t.kind === 'sweep' || t.kind === 'spin') {
    const spin = t.kind === 'spin';
    const span = spin ? TAU : t.arc;
    const start = spin ? 0 : -t.arc / 2;
    const b0 = start + span * ez(k0);
    const b1 = start + span * (fading ? 1 : ez(k1));
    if (b1 - b0 < 0.02) return;
    const rIn = R * Math.max(0.22, C.trail - (t.heavy ? 0.12 : 0));
    const segs = clamp(Math.ceil((b1 - b0) / 0.09), 3, 60);
    for (let i = 0; i < segs; i++) {
      const f0 = b0 + ((b1 - b0) * i) / segs;
      const f1 = b0 + ((b1 - b0) * (i + 1)) / segs + 0.01;
      const k = (i + 1) / segs;
      const A0 = t.a0 + t.dir * f0;
      const A1 = t.a0 + t.dir * f1;
      ctx.fillStyle = rgba(c, alpha * (t.heavy ? 0.8 : 0.6) * k ** 1.1);
      ctx.beginPath();
      ctx.arc(px, py, R, A0, A1, t.dir < 0);
      ctx.arc(px, py, rIn, A1, A0, t.dir > 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba([255, 255, 250], alpha * (t.heavy ? 0.95 : 0.75) * k ** 1.4);
      ctx.lineWidth = t.heavy ? 2 : 1;
      ctx.beginPath();
      ctx.arc(px, py, R - (t.heavy ? 1 : 0.5), A0, A1, t.dir < 0);
      ctx.stroke();
    }
    const A = t.a0 + t.dir * b1;
    ctx.strokeStyle = rgba([255, 255, 255], alpha * 0.85);
    ctx.lineWidth = t.heavy ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(px + Math.cos(A) * rIn, py + Math.sin(A) * rIn);
    ctx.lineTo(px + Math.cos(A) * R, py + Math.sin(A) * R);
    ctx.stroke();
    return;
  }
  if (t.kind === 'thrust') {
    const r0 = 5;
    const r1 = t.reach * TILE * (0.35 + 0.65 * (fading ? 1 : ez(k1)));
    const ca = Math.cos(t.a0);
    const sa = Math.sin(t.a0);
    ctx.strokeStyle = rgba(c, alpha * (t.heavy ? 0.45 : 0.3));
    ctx.lineWidth = t.heavy ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(px + ca * r0, py + sa * r0);
    ctx.lineTo(px + ca * r1, py + sa * r1);
    ctx.stroke();
    ctx.strokeStyle = rgba([255, 255, 255], alpha * 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + ca * (r0 + (r1 - r0) * 0.4), py + sa * (r0 + (r1 - r0) * 0.4));
    ctx.lineTo(px + ca * r1, py + sa * r1);
    ctx.stroke();
    ctx.fillStyle = rgba([255, 255, 255], alpha);
    ctx.fillRect(Math.round(px + ca * r1) - 1, Math.round(py + sa * r1) - 1, 2, 2);
    return;
  }
  if (t.kind === 'chop' || t.kind === 'slam') {
    const half = t.kind === 'slam' ? 0.3 : 0.2;
    const rIn = R * 0.25;
    const reachK = 0.3 + 0.7 * (fading ? 1 : ez(k1));
    ctx.fillStyle = rgba(c, alpha * 0.5);
    ctx.beginPath();
    ctx.arc(px, py, R * reachK, t.a0 - half, t.a0 + half);
    ctx.arc(px, py, rIn, t.a0 + half, t.a0 - half, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba([255, 255, 255], alpha * 0.9);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + Math.cos(t.a0) * rIn, py + Math.sin(t.a0) * rIn);
    ctx.lineTo(px + Math.cos(t.a0) * R * reachK, py + Math.sin(t.a0) * R * reachK);
    ctx.stroke();
    return;
  }
  if (t.kind === 'burst') {
    const r = t.reach * TILE + 5;
    ctx.fillStyle = rgba(c, alpha * 0.25);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, r * (0.4 + 0.6 * (fading ? 1 : ez(k1))), t.a0 - t.arc / 2, t.a0 + t.arc / 2);
    ctx.closePath();
    ctx.fill();
  }
}

// 正在劃過去的刀光（畫面上的人）：揮完了就交給 effects.js（tmend 事件，慢慢消失）
export function drawLiveSmear(ctx, e, px, py) {
  const a = actView(e);
  if (!a || a.kind !== 'attack' || !a.struck || a.done) return;
  const melee = e.melee?.id ?? a.melee;
  const F = feelOf(melee);
  drawSmear(ctx, px, py, { kind: a.type, heavy: a.heavy, a0: a.a0, dir: a.dir, arc: a.arc, reach: a.type === 'burst' ? (F.heavy.radius ?? 1.8) + 0.34 : a.reach, cls: a.cls, color: F.color, ez: a.ez }, 0, a.k, 1);
}

// 蓄力圈、腳下的體力條（自己）；別人蓄滿了也看得到一圈
export function drawChargeUi(ctx, e, x, y, frame, own) {
  const h = e.tm?.hold;
  if (h && h.charging) {
    const col = h.blocked ? [255, 110, 90] : h.full ? [255, 214, 90] : [235, 232, 220];
    if (own || h.full) {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(col, h.full ? 0.7 + 0.3 * Math.sin(frame * 0.5) : 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 13, -Math.PI / 2, -Math.PI / 2 + TAU * h.c);
      ctx.stroke();
    }
  }
  if (!own) return;
  const max = e.staminaMax ?? 6;
  if (e.stamina < max - 0.01 || (h && h.charging)) {
    const bw = 18;
    const bx = Math.round(x - bw / 2);
    const by = Math.round(y + 12);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
    const blink = e.exhausted && frame % 20 < 10;
    ctx.fillStyle = e.exhausted ? (blink ? '#ff6a50' : '#a83a2a') : '#e8c84a';
    ctx.fillRect(bx, by, Math.round((bw * clamp(e.stamina, 0, max)) / max), 2);
    if (e.slot === 2 && e.melee) {
      const need = (feelOf(e.melee.id).cost * TM_MELEE.heavyCost) / max; // 白色的小刻度：重擊要花多少
      if (need > 0 && need <= 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillRect(bx + Math.round(bw * need), by - 1, 1, 4);
      }
    }
  }
}

// 被打倒在地：躺著（比屍體亮一點，還活著）、頭上轉圈的星星；爬起來的時候站著的圖慢慢變大
export function drawDownStars(ctx, x, y, a, frame) {
  const hx = x + Math.cos(a) * 6;
  const hy = y + Math.sin(a) * 6 - 5;
  for (let i = 0; i < 3; i++) {
    const t = frame * 0.15 + (i * TAU) / 3;
    ctx.fillStyle = i ? '#f0d860' : '#fff4b0';
    ctx.fillRect(Math.round(hx + Math.cos(t) * 5), Math.round(hy + Math.sin(t) * 2), 1, 1);
  }
}

// 被電到：身上幾條藍白色的電
export function drawZap(ctx, x, y) {
  ctx.strokeStyle = 'rgba(170,225,255,0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  let px = x + Math.random() * 12 - 6;
  let py = y + Math.random() * 12 - 6;
  ctx.moveTo(px, py);
  for (let i = 0; i < 3; i++) {
    px += Math.random() * 8 - 4;
    py += Math.random() * 8 - 4;
    ctx.lineTo(px, py);
  }
  ctx.stroke();
}
