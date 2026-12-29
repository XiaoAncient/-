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
