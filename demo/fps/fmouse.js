// 滑鼠轉視角：把瀏覽器偶爾送出來的假移動量擋掉（不碰 DOM，測試跑得到）
// Windows 版 Chromium 在滑鼠鎖定、移動很快的時候，偶爾會多送一筆很大的移動量，畫面就突然跳到別的方向（原版的 src/input.js 也有擋）
import { MOUSE } from './fdata.js';

export class MouseFilter {
  constructor() {
    this.reset();
  }
  // 剛鎖住滑鼠、滑鼠離開又回來：下一筆的移動量不可信
  reset(skip = 0) {
    this.skip = skip;
    this.vx = 0; // 最近的速度（每毫秒幾點）
    this.vy = 0;
    this.t = null;
    this.held = null; // 上一筆被擋掉的
  }
  // 一筆移動量 → 真的要轉多少 [x, y]。t：毫秒；w、h：視窗大小
  take(dx, dy, t, w, h) {
    if (this.skip > 0) {
      this.skip--;
      this.t = t;
      return [0, 0];
    }
    const gap = this.t === null ? 16 : Math.max(1, Math.min(100, t - this.t));
    this.t = t;
    const d = Math.hypot(dx, dy);
    const v = Math.hypot(this.vx, this.vy);
    const speed = d / Math.max(gap, 4);
    const back = v > MOUSE.moving && dx * this.vx + dy * this.vy < 0; // 正在往一邊甩，突然有一大筆往反方向
    const huge = Math.abs(dx) > w * MOUSE.most || Math.abs(dy) > h * MOUSE.most; // 一筆就超過半個畫面
    const odd = (huge && (back || speed > 3 * v)) // 剛剛就這麼快的話是真的（畫面很慢的時候一筆會很大）
      || (d > MOUSE.big && back)
      || (d > MOUSE.big * 2 && speed > MOUSE.burst * Math.max(v, MOUSE.moving)); // 比剛剛快太多
    // 真的甩很快的話下一筆還是往同一個方向：只擋第一筆，不會卡住
    if (odd && !(this.held && dx * this.held[0] + dy * this.held[1] > 0)) {
      this.held = [dx, dy];
      return [0, 0];
    }
    this.held = null;
    const k = 1 - Math.exp(-gap / MOUSE.memory);
    this.vx += (dx / gap - this.vx) * k;
    this.vy += (dy / gap - this.vy) * k;
    return [dx, dy];
  }
}

// 鎖滑鼠。和原版一樣用一般的鎖法；剛按 Esc 馬上再鎖，瀏覽器會拒絕，所以隔一下自動再試幾次
// 回傳 '' 是鎖住了，不然是鎖不住的原因（這個網頁的框不給鎖、瀏覽器不支援）
export async function lockMouse(el, doc = document, wait = (ms) => new Promise((ok) => setTimeout(ok, ms))) {
  if (!el.requestPointerLock) return '瀏覽器不支援';
  let why = '';
  for (let i = 0; i < 5; i++) {
    if (i) await wait(350);
    if (doc.pointerLockElement === el) return '';
    why = await once(el, doc, wait);
    if (!why || /sandbox/i.test(why)) return why; // 框不給鎖：再試也沒用
  }
  return why;
}
async function once(el, doc, wait) {
  let bad = '';
  const err = () => (bad = 'pointerlockerror');
  doc.addEventListener('pointerlockerror', err, { once: true });
  try {
    await el.requestPointerLock();
    // 舊的瀏覽器不會告訴你結果，等一下再看
    for (let i = 0; i < 10 && !bad && doc.pointerLockElement !== el; i++) await wait(30);
    return doc.pointerLockElement === el ? '' : bad || '沒有回應';
  } catch (e) {
    return String(e?.message || e?.name || e);
  } finally {
    doc.removeEventListener('pointerlockerror', err);
  }
}

// 沒鎖住的時候：滑鼠在畫面邊邊、或已經滑出去了，就往那一邊一直轉。回傳 [左右, 上下]（-1、0、1）
// out：已經離開畫面（算離哪一邊最近）
export function edgeOf(x, y, w, h, out = false) {
  if (out) {
    const d = [x, w - x, y, h - y];
    const k = d.indexOf(Math.min(...d));
    return [[-1, 0], [1, 0], [0, -1], [0, 1]][k];
  }
  const m = MOUSE.edge;
  return [x < w * m ? -1 : x > w * (1 - m) ? 1 : 0, y < h * m ? -1 : y > h * (1 - m) ? 1 : 0];
}
