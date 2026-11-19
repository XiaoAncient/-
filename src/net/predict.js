import { SIM_DT } from '../config.js';
import { movePlayer, sanitizeInput, aimIsShove } from '../sim/player.js';

// 自己的角色先動（0.53）：連線時按了方向鍵，不等房主回答，先在這台電腦上照同一套移動規則走（src/sim/player.js 的 movePlayer）。
// 房主的畫面狀態到了：從房主算的位置開始，把房主還沒處理的輸入（送出去了、還沒收到「處理到第幾個」的）再走一次。
// 和原本預測的位置差一點點（網路抖了一下、被撞開）就慢慢拉過去，不會一頓一頓；差太多（傳送、被炸飛）直接跳過去。
// 只動自己的角色在這台電腦上的位置，房主那邊照樣用自己算的（改這裡不能作弊）。

const MAX_PENDING = 120; // 最多記幾步還沒被處理的輸入（2 秒；網路卡更久就重來）
const SNAP_FAR = 3; // 差超過幾格：直接跳過去
const SMOOTH = 12; // 差距每秒拉回多少（越大越快）

// 可以預測嗎：活著、沒倒地、沒被抓住、沒被勾住、還沒撤離
export function canPredict(p) {
  return Boolean(p) && !p.dead && !p.downed && !p.pinned && !p.hooked && !p.hsTased && !p.result; // hsTased：搶劫模式被電擊（0.67）
}

// 走一步（和房主那邊 updatePlayer 裡的順序一樣：瞄準、蹲下、走路）
function step(world, p, inp) {
  p.aiming = inp.aiming && !p.using && !aimIsShove(world, p);
  if (inp.crouchPressed) p.crouching = !p.crouching;
  movePlayer(world, p, inp, SIM_DT);
}

export class Predictor {
  constructor() {
    this.reset();
  }

  reset() {
    this.world = null;
    this.pending = []; // [{ q, inp }]：送出去、房主還沒處理的輸入
    this.pos = null; // 預測的位置、速度（畫面上畫的是 place 算的）
    this.prev = null; // 上一步的位置（畫面在兩步之間內插）
    this.err = { x: 0, y: 0 }; // 還沒拉過去的差距
  }

  load(p) {
    p.x = this.pos.x;
    p.y = this.pos.y;
    p.vx = this.pos.vx;
    p.vy = this.pos.vy;
  }

  save(p) {
    this.pos = { x: p.x, y: p.y, vx: p.vx, vy: p.vy };
  }

  // 送出一個輸入之後（q：第幾個；送不出去是 null）：記下來，自己先走一步
  push(world, q, cmd) {
    const p = world.player;
    if (world !== this.world) {
      this.reset();
      this.world = world;
    }
    if (!Number.isInteger(q) || !canPredict(p) || !this.pos) {
      this.pending.length = 0;
      return;
    }
    this.load(p);
    this.prev = { x: p.x, y: p.y };
    const inp = sanitizeInput(cmd);
    step(world, p, inp);
    this.save(p);
    this.pending.push({ q, inp });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
  }

  // 收到新的畫面狀態之後（world.player 的位置、速度是房主算的）。ack：房主處理到第幾個輸入
  reconcile(world, ack) {
    const p = world.player;
    if (world !== this.world) {
      this.reset();
      this.world = world;
    }
    if (!canPredict(p) || !Number.isInteger(ack)) {
      this.reset();
      this.world = world;
      return;
    }
    const old = this.pos;
    const oldPrev = this.prev;
    while (this.pending.length && this.pending[0].q <= ack) this.pending.shift();
    for (const { inp } of this.pending) step(world, p, inp);
    this.save(p);
    if (!old) {
      this.prev = { x: p.x, y: p.y };
      return;
    }
    // 差距：原本預測的位置 - 新算的位置（畫面從原本的位置慢慢拉過來）
    const dx = old.x - p.x;
    const dy = old.y - p.y;
    if (Math.hypot(dx + this.err.x, dy + this.err.y) > SNAP_FAR) {
      this.err = { x: 0, y: 0 };
      this.prev = { x: p.x, y: p.y };
    } else {
      this.err.x += dx;
      this.err.y += dy;
      this.prev = oldPrev ? { x: oldPrev.x - dx, y: oldPrev.y - dy } : { x: p.x, y: p.y };
    }
  }

  // 畫面要畫的位置：上一步到這一步之間（alpha），加上還沒拉過去的差距。dt：這一幀過了幾秒
  place(world, alpha, dt) {
    const p = world.player;
    if (world !== this.world || !this.pos || !this.prev || !canPredict(p)) return false;
    const k = Math.exp(-Math.max(0, dt) * SMOOTH);
    this.err.x *= k;
    this.err.y *= k;
    const a = Math.max(0, Math.min(1, alpha));
    p.x = p.px = this.prev.x + (this.pos.x - this.prev.x) * a + this.err.x;
    p.y = p.py = this.prev.y + (this.pos.y - this.prev.y) * a + this.err.y;
    return true;
  }
}
