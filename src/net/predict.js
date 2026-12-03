import { SIM_DT } from '../config.js';
import { movePlayer, sanitizeInput, aimIsShove } from '../sim/player.js';
import { tmPredict, tmDecodeFull, tmAim, tmShovePress, tmOf, tmFrozen } from '../sim/trainmelee.js';
import { DRIVE } from '../data/train.js';

// 自己的角色先動（0.53）：連線時按了方向鍵，不等房主回答，先在這台電腦上照同一套移動規則走（src/sim/player.js 的 movePlayer）。
// 房主的畫面狀態到了：從房主算的位置開始，把房主還沒處理的輸入（送出去了、還沒收到「處理到第幾個」的）再走一次。
// 和原本預測的位置差一點點（網路抖了一下、被撞開）就慢慢拉過去，不會一頓一頓；差太多（傳送、被炸飛）直接跳過去。
// 只動自己的角色在這台電腦上的位置，房主那邊照樣用自己算的（改這裡不能作弊）。
// 0.93.1 火車模式的近戰也一樣：按下去自己先揮（動作、蓄力、推、打中的停頓、刀光、聲音），扣血、殭屍的反應等房主。
//   房主送來自己的完整近戰狀態（world.tmFull，算到第 ack 個輸入），從那裡把還沒處理的輸入再算一次。
//   同一個動作的聲音、刀光只放一次：自己先放了，房主那一份到了就不放（filter）；房主先到的，自己算到時也不放。

const MAX_PENDING = 120; // 最多記幾步還沒被處理的輸入（2 秒；網路卡更久就重來）
const SNAP_FAR = 3; // 差超過幾格：直接跳過去
const SMOOTH = 12; // 差距每秒拉回多少（越大越快）

// 可以預測嗎：活著、沒倒地、沒被抓住、沒被勾住、還沒撤離
export function canPredict(p) {
  return Boolean(p) && !p.dead && !p.downed && !p.pinned && !p.hooked && !p.hsTased && !p.result && !(p.climbUntil > performance.now()) && !p.manning; // hsTased：搶劫模式被電擊（0.67）；1.42.1 翻矮牆中（tclimb）；1.45.0 坐在手動機槍座上（tman）
}

// 會自己先放的事件（自己的近戰）：同一個動作只放一次的編號
const PRED = new Set(['tmswing', 'tmend', 'tmwhiff', 'tmshove', 'tmslam', 'tmburst', 'tmcharged', 'tmhit']);
function predKey(ev) {
  if (!PRED.has(ev.type)) return null;
  if (ev.type === 'tmcharged') return Number.isInteger(ev.hid) && ev.hid >= 0 ? `c:${ev.hid}` : null;
  if (!Number.isInteger(ev.aid) || ev.aid < 0) return null;
  return ev.type === 'tmhit' ? `h:${ev.aid}:${ev.id}` : `${ev.type}:${ev.aid}`;
}

// 開車的時候按 F：窗邊有殭屍可能是踹下車（房主決定，這裡不先推）
const maybeKick = (world, p) => world.entities.some((e) => e.horde && !e.dead && !DRIVE.kick.heavy.includes(e.type) && Math.hypot(e.x - p.x, e.y - p.y) <= DRIVE.kick.range);

// 走一步（和房主那邊 updatePlayer 裡的順序一樣：瞄準、右鍵推、蹲下、F 推、走路（打中的停頓站住）、近戰）
//   out：自己的近戰先放的事件（null：不放）
function step(world, p, inp, out) {
  const tm = Boolean(world.zm?.train) && p.tmPred === true; // 有房主的完整近戰狀態才算
  if (tm) {
    // 面向照房主的規則（重的舉起來轉身慢、揮下去不能轉）：p.tmBody 是算出來的面向（main.js 每一步會把 p.angle 改成滑鼠的方向）
    const prev = Number.isFinite(p.tmBody) ? p.tmBody : p.angle;
    p.angle = prev;
    if (Number.isFinite(inp.aimX) && Number.isFinite(inp.aimY)) {
      const dx = inp.aimX - p.x;
      const dy = inp.aimY - p.y;
      if (dx * dx + dy * dy > 0.01) p.angle = Math.atan2(dy, dx);
    }
    tmAim(world, p, prev, SIM_DT);
    p.tmBody = p.angle;
    p.hostAngle = p.angle; // 畫自己的時候（舉起來轉身慢的武器）照這個
  }
  p.aiming = inp.aiming && !p.using && !aimIsShove(world, p);
  if (tm) {
    const T = tmOf(p);
    if (inp.aiming && !T.rmb && aimIsShove(world, p)) tmShovePress(p);
    T.rmb = inp.aiming;
  }
  if (inp.crouchPressed) p.crouching = !p.crouching;
  if (tm && inp.throw === 'smoke' && !(world.zm.train.phase === 'drive' && maybeKick(world, p))) tmShovePress(p);
  if (!(tm && tmFrozen(p))) movePlayer(world, p, inp, SIM_DT);
  if (tm) tmPredict(world, p, inp, SIM_DT, out);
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
    this.seen = new Map(); // 0.93.1 放過的近戰事件（編號 → 什麼時候）
  }

  // 0.93.1 自己的近戰先放的事件：同一個動作只放一次（房主那一份先到了也不放）
  emit(world, ev) {
    const key = predKey(ev);
    if (!key || this.seen.has(key)) return;
    this.seen.set(key, performance.now());
    world.events.push({ ...ev, pred: true });
  }

  // 房主送來的事件（main.js 放之前先過這裡）：自己已經先放了的不要再放；打中的照樣噴血、照樣放打死的聲音（dup）
  filter(world, events) {
    const me = world.player?.id;
    const now = performance.now();
    if (this.seen.size > 256) for (const [k, t] of this.seen) if (now - t > 4000) this.seen.delete(k);
    return events.filter((ev) => {
      if (ev.pred || !PRED.has(ev.type)) return true;
      if ((ev.type === 'tmhit' ? ev.by : ev.id) !== me) return true;
      const key = predKey(ev);
      if (!key) return true;
      if (this.seen.has(key)) {
        if (ev.type !== 'tmhit') return false;
        ev.dup = true;
        return true;
      }
      this.seen.set(key, now); // 房主先到：自己之後算到的不要再放
      return true;
    });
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
    step(world, p, inp, (ev) => this.emit(world, ev));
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
      const seen = this.seen;
      this.reset();
      this.seen = seen; // 放過的近戰事件留著（房主那一份還在路上）
      this.world = world;
      p.tmPred = false;
      return;
    }
    const old = this.pos;
    const oldPrev = this.prev;
    while (this.pending.length && this.pending[0].q <= ack) this.pending.shift();
    // 0.93.1 火車模式：近戰從房主算到 ack 的狀態開始（面向也是房主的），再把還沒處理的輸入算一次
    const T = world.zm?.train ? tmDecodeFull(world.tmFull, p) : null;
    p.tmPred = Boolean(T);
    if (T) {
      p.tm = T;
      p.tmClock = 0;
      p.tmBody = Number.isFinite(p.hostAngle) ? p.hostAngle : p.angle;
    }
    const out = (ev) => this.emit(world, ev);
    for (const { inp } of this.pending) step(world, p, inp, out);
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
