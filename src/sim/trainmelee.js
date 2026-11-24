// 0.93 火車模式的近戰（demo/ 試過的手感，2026-11-19 使用者說 OK；其他模式照舊用 combat.js 的 startSwing）
//   左鍵點一下：輕擊（按下去就開始揮、左右交替、刀劃到哪才打到哪、往前踏一步）
//   左鍵按住：蓄力，蓄滿放開是重擊（每種武器不一樣：全力橫掃、突刺、往下劈、砸地、轉一圈、放電）；沒蓄滿放開還是輕擊
//   F（開車的時候窗邊有殭屍：踹下車）、拿著近戰武器按右鍵：推
//   體力跟跑步同一條：揮刀、重擊、推都花；用完（exhausted）揮得慢、傷害少、不能重擊
//   打中停一下（頓幀：揮刀的人、被打的殭屍都停）；殭屍被打會愣住（打斷咬人、撲、抓、勾、吐）、往後退；重擊把殭屍打倒在地；Boss 不會愣住、退、倒
//   武器分輕、中、重、超重（data/trainmelee.js 的 TM_CLASSES、TM_FEEL）：停頓、鏡頭、走路、轉身、揮空、收招都不一樣
//   房主那邊算（扣血、推殭屍）；加入的人照畫面狀態畫（host.js 的 tm、th、zd、zp）
//   0.93.1 加入的人自己的近戰先在自己的電腦上算（tmPredict，net/predict.js）：按下去馬上揮，打中的停頓、刀光、聲音先出來；
//     扣血、殭屍的反應照樣等房主。房主每一則畫面狀態送自己的完整近戰狀態（tmEncodeFull），收到之後從那裡接著算
//     每個動作有編號（T.seq）：同一個動作的聲音、刀光只放一次（房主那一份到了就不放）
import { MELEE } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { TM_MELEE, TM_CLASSES, TM_KINDS, TMELEE_FX, feelOf } from '../data/trainmelee.js';
import { NOISE } from '../config.js';
import { isRaider } from '../data/train.js'; // 1.19.0
import { REACH_BLOCK } from './tiles.js';
import { lineClear, angleDiff } from './visibility.js';
import { moveCircle } from './collision.js';
import { meleeStats } from './stats.js';
import { dealDamage, isBackstab, BACKSTAB, ZOMBIE_MELEE, throughBoards, tmCancel } from './combat.js';
import { hordeHp, releaseGrab, releaseHook } from './zombies.js';
import { emitNoise } from './noise.js';
import { cancelUse } from './medical.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const SLIDE = 9; // 被打退的滑行：速度 = 距離 × 9（每秒減速 e^-9）
const BIG = new Set(['tank']); // 很重的：推不太動、打不倒
const EZ = ['out', 'inout', 'in'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r3 = (v) => Math.round(v * 1000) / 1000;
const int = (v) => (Number.isInteger(v) ? v : 0);

// 預測（加入的人自己的近戰）：{ time 自己的時鐘, out 預測出來的事件 }；房主那邊是 null
let G = null;
const nowOf = (world) => (G ? G.time : world.time);
function emit(world, ev) {
  if (G) G.out?.(ev);
  else world.events.push(ev);
}

// 刀劃過去的快慢：out 一開始就最快（輕、中）、inout 先慢後快再慢（重）、in 越劃越快（超重、砸地）
export function easeOf(ez, k) {
  if (ez === 'in') return k * k;
  if (ez === 'inout') return k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
  return 1 - (1 - k) * (1 - k);
}

// 每個玩家的近戰狀態：act 正在做的動作（揮、推）　hold 按著左鍵（先是輕擊的準備動作，按久了變蓄力）　queued 揮完前按的（揮完接著出）
//   shoveBuf 剛按了推（等一下下還能推）　shoveCd 推的冷卻　swingDir 下一下從哪邊揮（-1 從右往左）　hs 打中的停頓　lunge 往前踏　rmb 右鍵上一步有沒有按著
//   seq 動作的編號（每按一下、每揮一下、每推一下 +1；0.93.1 預測用）　lock 揮到一半換了武器：還要等幾秒才能再揮（0.93.2）
export function tmOf(p) {
  if (!p.tm) p.tm = { act: null, hold: null, queued: null, shoveBuf: 0, shoveCd: 0, swingDir: -1, lastAct: -9, hs: 0, lunge: null, rmb: false, seq: 0 };
  return p.tm;
}
export const tmBoss = (z) => Boolean(z.zboss || z.ot || ENEMIES[z.type]?.boss);

// 這一下的數值：武器（含詞條）＋ 火車模式的手感
function statsOf(p, heavy) {
  const inst = p.melee;
  const base = MELEE[inst.id];
  const def = meleeStats(inst);
  const F = feelOf(inst.id);
  const C = TM_CLASSES[F.cls] ?? TM_CLASSES.medium;
  const H = F.heavy;
  const fast = base.windup > 0 ? def.windup / base.windup : 1; // 輕量詞條
  const wideArc = (def.arc ?? base.arc) - base.arc; // 寬刃詞條
  const wideCleave = (def.cleave ?? 1) - (base.cleave ?? 1);
  const extraKnock = Math.max(0, (def.knock ?? 0) - (base.knock ?? 0)); // 配重詞條：打退 +1 格
  return { inst, base, def, F, C, H, heavy, fast, wideArc, wideCleave, extraKnock, type: heavy ? H.kind : F.light };
}

// 刀劃過去要幾秒：照輕重（重擊再慢一點）；戳快一點、往下劈慢一點
function strikeTime(type, C, heavy, H) {
  if (heavy && H.dur) return H.dur;
  if (type === 'slam') return 0.12;
  if (type === 'burst') return 0.06;
  const base = C.strike * (heavy ? 1.15 : 1);
  return type === 'thrust' ? base * 0.9 : type === 'chop' ? base * 1.1 : base;
}

// 花體力（跟跑步同一條）。花完了：沒力（exhausted，回到 1.5 才恢復，player.js 的 movePlayer）
function spend(world, p, c, delay) {
  const was = p.exhausted;
  p.stamina = Math.max(0, (p.stamina ?? 0) - c);
  p.staminaDelay = Math.max(p.staminaDelay ?? 0, delay * (p.staminaDelayMul ?? 1));
  if (p.stamina <= 0) p.exhausted = true;
  if (p.exhausted && !was) emit(world, { type: 'tmtired', id: p.id });
}

const actLeft = (a) => a.windup + a.strike + a.recover - a.t;

// 按下去：馬上開始揮（輕擊的準備動作），按住超過 tap 秒才變成蓄力（不會因為要等放開而慢半拍）
function beginPress(world, p, t0) {
  const T = tmOf(p);
  T.hold = { id: (T.seq = (T.seq ?? 0) + 1), t: t0, c: 0, full: false, release: false, blocked: false, charging: t0 >= TM_MELEE.tap };
  if (t0 < TM_MELEE.tap) startAttack(world, p, false, { pending: true });
}

// o.pending：剛按下去（還不知道是點一下還是按住），先做輕擊的準備動作，放開才確定（commitLight）
// o.elapsed：蓄到一半放開：已經舉了幾秒（準備動作只剩下沒做完的那一段）
function startAttack(world, p, heavy, o = {}) {
  const T = tmOf(p);
  const s = statsOf(p, heavy);
  const type = s.type;
  const tired = Boolean(p.exhausted);
  if (nowOf(world) - T.lastAct > 1.2 && !T.act) T.swingDir = -1; // 停了一陣子：從右往左揮
  const dir = T.swingDir;
  if (!o.pending) {
    if (p.using && !G) cancelUse(p); // 0.93.2 揮下去：包紮、用藥中斷（跟其他模式一樣）
    spend(world, p, s.F.cost * (heavy ? TM_MELEE.heavyCost : 1), s.C.regenDelay * (heavy ? 1.3 : 1));
    if (type === 'sweep' || type === 'spin' || type === 'chop') T.swingDir = -dir; // 左右交替
  }
  const slow = tired ? TM_MELEE.tired.slow : 1;
  const w0 = (s.F.windup ?? s.base.windup) * s.fast;
  const windup = heavy ? w0 * TM_MELEE.heavyWindup : w0 * slow;
  const recover = (s.F.recover ?? s.base.recover) * s.fast * (heavy ? TM_MELEE.heavyRecover : slow);
  const lightArc = (s.F.light === 'thrust' ? s.F.arc ?? s.base.arc : s.base.arc) + s.wideArc;
  T.act = {
    id: (T.seq = (T.seq ?? 0) + 1), kind: 'attack', type, heavy, s, t: Math.min(windup, o.elapsed ?? 0), dir, tired, pending: Boolean(o.pending),
    windup, strike: strikeTime(type, s.C, heavy, s.H), recover,
    ez: type === 'spin' ? 'inout' : type === 'slam' ? 'in' : type === 'thrust' || type === 'burst' ? 'out' : s.C.ez,
    arc: ((heavy ? (s.H.arc ?? s.base.arc) + s.wideArc : lightArc) * Math.PI) / 180,
    reach: p.radius + s.def.reach + (heavy ? s.H.reach ?? 0 : 0),
    cleave: Math.max(1, (heavy ? s.H.cleave ?? 1 : type === 'thrust' ? s.F.pierce ?? 1 : s.base.cleave ?? 1) + s.wideCleave),
    a0: p.angle, k: 0, n: 0, hit: new Set(), struck: false, done: false, whiff: false, cls: s.F.cls,
  };
  if (!o.pending) swingNoise(world, p, s.def);
}

// 揮刀的聲音（很小聲）：蹲著揮跟蹲著走一樣，NPC 不理會
function swingNoise(world, p, def) {
  if (G) return; // 預測：聲音（殭屍聽得到的）只在房主那邊
  const n = emitNoise(world, p.x, p.y, def.noise ?? 3, 'swing', p.id);
  if (p.crouching && n) n.crouch = true;
}

// 輕擊確定要揮了（放開了）：這時候才花體力、換下一下的方向
function commitLight(world, p, a) {
  if (p.using && !G) cancelUse(p); // 0.93.2 揮下去：包紮、用藥中斷
  spend(world, p, a.s.F.cost, a.s.C.regenDelay);
  a.pending = false;
  if (a.type === 'sweep') tmOf(p).swingDir = -a.dir;
  swingNoise(world, p, a.s.def);
}

// ---------- 每一步（房主，player.js 的 updatePlayer 呼叫） ----------
// 瞄準：刀揮下去之後不能轉；輕的收招做到一成就能轉；重的舉起來、蓄力的時候轉身慢。prev：這一步轉之前的面向
export function tmAim(world, p, prev, dt) {
  const T = p.tm;
  if (!T) return;
  const a = T.act;
  if (T.hs > 0 && a) {
    p.angle = prev; // 停頓：不動
    return;
  }
  let locked = false;
  if (a) {
    if (a.kind === 'shove') locked = true;
    else if (a.struck) {
      const C = TM_CLASSES[a.cls] ?? TM_CLASSES.medium;
      locked = !(a.done && C.aimFree < 1 && (a.t - a.windup - a.strike) / a.recover >= C.aimFree);
    }
  }
  if (locked) {
    p.angle = a.a0;
    return;
  }
  const winding = (a && a.kind === 'attack' && !a.struck) || (T.hold && T.hold.charging);
  const C = p.melee ? TM_CLASSES[feelOf(p.melee.id).cls] : null;
  if (winding && C && C.turn > 0) p.angle = prev + clamp(angleDiff(p.angle, prev), -C.turn * dt, C.turn * dt);
}

// 打中的停頓中（揮刀的人不能走）
export const tmFrozen = (p) => Boolean(p.tm && p.tm.hs > 0);

// 推（F、右鍵）：記下來，等一下下還能推（揮刀的時候按的，收招就推）
export function tmShovePress(p) {
  tmOf(p).shoveBuf = 0.15;
}

export function trainMeleeTick(world, p, input, dt) {
  const T = tmOf(p);
  if (T.lock > 0) T.lock = Math.max(0, T.lock - dt);
  const melee = p.slot === 2 && Boolean(p.melee);
  if (!melee) {
    if (T.act && T.act.kind === 'attack') tmCancel(p); // 換成槍了
    T.hold = null;
    T.queued = null;
  } else {
    // 按鍵（停頓的時候也要記下來，不會漏按）
    if (input.firePressed) {
      if (!T.act && !T.hold && !(T.lock > 0)) beginPress(world, p, 0);
      else if (T.act && !T.hold && actLeft(T.act) <= TM_MELEE.queue) T.queued = { t: 0, released: false };
    }
    if (input.fireHeld) {
      if (T.hold && !T.hold.release) T.hold.t += dt;
      if (T.queued && !T.queued.released) T.queued.t += dt;
    } else {
      if (T.hold) T.hold.release = true;
      if (T.queued) T.queued.released = true;
    }
  }
  if (T.shoveBuf > 0) T.shoveBuf -= dt;
  if (T.shoveCd > 0) T.shoveCd -= dt;
  if (T.hs > 0) {
    T.hs = Math.max(0, T.hs - dt);
    return;
  }
  if (T.shoveBuf > 0 && startShove(world, p)) T.shoveBuf = 0;
  const h = T.hold;
  if (h && melee) {
    const pend = T.act && T.act.pending ? T.act : null;
    if (pend) {
      if (h.release) {
        commitLight(world, p, pend);
        T.hold = null;
      } else if (h.t >= TM_MELEE.tap) {
        T.act = null; // 變成蓄力（輕擊還沒花體力）
        h.charging = true;
      }
    } else if (!T.act) {
      h.charging = true;
      const F = feelOf(p.melee.id);
      const need = F.cost * TM_MELEE.heavyCost;
      const canFull = !p.exhausted && p.stamina >= need - 1e-6;
      h.blocked = !canFull;
      const c = Math.min(1, Math.max(0, h.t - TM_MELEE.tap) / Math.max(0.05, F.charge));
      h.c = canFull ? c : Math.min(c, 0.97);
      if (h.c >= 1 && !h.full) {
        h.full = true;
        emit(world, { type: 'tmcharged', id: p.id, hid: h.id ?? 0 });
      }
      if (h.release) {
        T.hold = null;
        startAttack(world, p, h.full, { elapsed: h.full ? 0 : h.t });
      }
    }
  }
  if (T.act) updateAct(world, p, dt);
  // 揮刀的時候按下去一直沒放：揮完直接開始蓄力
  if (melee && !T.act && !T.hold && !(T.lock > 0) && input.fireHeld && !input.firePressed) beginPress(world, p, TM_MELEE.tap);
  lungeStep(world, p, dt);
}

function updateAct(world, p, dt) {
  const T = tmOf(p);
  const a = T.act;
  a.t += dt;
  if (a.kind === 'attack') {
    if (!a.struck && !a.pending && a.t >= a.windup) {
      a.struck = true;
      a.a0 = p.angle;
      const L = a.heavy ? a.s.H.lunge ?? 0 : a.s.C.lunge;
      if (L > 0) T.lunge = { vx: (Math.cos(a.a0) * L) / TM_MELEE.lungeTime, vy: (Math.sin(a.a0) * L) / TM_MELEE.lungeTime, t: TM_MELEE.lungeTime };
      emit(world, { type: 'tmswing', id: p.id, aid: a.id ?? 0, x: p.x, y: p.y, a0: a.a0, heavy: a.heavy, kind: a.type, cls: a.cls });
    }
    if (a.struck && !a.done) {
      const k = Math.min(1, (a.t - a.windup) / a.strike);
      strikeTick(world, p, a, a.k, k);
      a.k = k;
      if (k >= 1) {
        a.done = true;
        emit(world, { type: 'tmend', id: p.id, aid: a.id ?? 0, x: p.x, y: p.y, a0: a.a0, dir: a.dir, arc: a.arc, reach: a.reach, kind: a.type, heavy: a.heavy, melee: a.s.inst.id });
        const C = a.s.C;
        if (a.n > 0 && C.hitRecover < 1) a.recover *= C.hitRecover; // 輕的打中：可以馬上接下一下
        if (a.n === 0 && C.missRecover > 1 && a.type !== 'burst') {
          // 重的揮空：被武器帶過去（收招比較久、身體往前滑一點）
          a.recover *= C.missRecover * (a.heavy ? 1.1 : 1);
          a.whiff = true;
          const L = Math.min(0.3, 0.5 * (C.missRecover - 1));
          T.lunge = { vx: (Math.cos(a.a0) * L) / 0.18, vy: (Math.sin(a.a0) * L) / 0.18, t: 0.18 };
          emit(world, { type: 'tmwhiff', id: p.id, aid: a.id ?? 0, x: p.x, y: p.y, a0: a.a0, cls: a.cls });
        }
      }
    }
  } else if (a.kind === 'shove' && !a.struck && a.t >= a.windup) {
    a.struck = true;
    shoveStrike(world, p, a);
  }
  if (a.t >= a.windup + a.strike + a.recover) {
    T.act = null;
    T.lastAct = nowOf(world);
    const q = T.queued;
    T.queued = null;
    if (q && p.slot === 2 && p.melee) {
      if (q.released) startAttack(world, p, false); // 揮完接著揮（點太快不會漏）
      else beginPress(world, p, Math.min(q.t, TM_MELEE.tap)); // 還按著：揮完直接開始蓄力
    }
  }
}

// 往前踏一步：前面貼著殭屍就不踏（不會踏進殭屍堆裡）
function lungeStep(world, p, dt) {
  const T = p.tm;
  const L = T?.lunge;
  if (!L) return;
  const a = Math.atan2(L.vy, L.vx);
  const blocked = world.entities.some((z) => z.horde && !z.dead && !z.despawn && z.zstate !== 'out' && Math.hypot(z.x - p.x, z.y - p.y) < p.radius + z.radius + 0.12 && Math.abs(angleDiff(Math.atan2(z.y - p.y, z.x - p.x), a)) < 1.1);
  if (blocked) {
    T.lunge = null;
    return;
  }
  const t = Math.min(dt, L.t);
  moveCircle(world.map, p, L.vx * t, L.vy * t, p.radius);
  L.t -= dt;
  if (L.t <= 0) T.lunge = null;
}

// 這隻殭屍砍不砍得到：距離（隔著窗戶的木板：窗戶的厚度不算）、中間沒有牆
function geom(world, p, z, reach) {
  const dx = z.x - p.x;
  const dy = z.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d - z.radius > reach + TMELEE_FX.window + 0.01) return null;
  if (!lineClear(world.map, REACH_BLOCK, p.x, p.y, z.x, z.y)) return null;
  const dd = d - z.radius > reach && throughBoards(world.map, p, z) ? d - TMELEE_FX.window : d;
  if (dd - z.radius > reach) return null;
  return { d, dd, ang: Math.atan2(dy, dx) };
}

const targets = (world) => world.entities.filter((o) => (o.horde || isRaider(o)) && !o.dead && !o.despawn && o.hp !== undefined); // 1.19.0 人類敵人（加入的人那邊照種類認）

// 刀劃過去：這一步從 k0 劃到 k1，劃過的殭屍才打到（照劃過去的順序）
function strikeTick(world, p, a, k0, k1) {
  const first = k0 === 0;
  if (a.type === 'sweep' || a.type === 'spin') {
    const spin = a.type === 'spin';
    const span = spin ? TAU : a.arc;
    const start = spin ? 0 : -a.arc / 2;
    const b0 = start + span * easeOf(a.ez, k0) - (first ? 1e-6 : 0);
    const b1 = start + span * easeOf(a.ez, k1) + 1e-6;
    const list = [];
    for (const z of targets(world)) {
      if (a.hit.has(z.id)) continue;
      const g = geom(world, p, z, a.reach);
      if (!g) continue;
      let rel = angleDiff(g.ang, a.a0) * a.dir;
      if (spin) rel = (rel + TAU) % TAU;
      else if (Math.abs(rel) > a.arc / 2) {
        const touch = g.d < p.radius + z.radius + 0.3; // 貼在身上的：角度放寬一點（跟原本一樣）
        if (touch && Math.abs(rel) <= 75 * DEG) rel = Math.sign(rel) * (a.arc / 2);
        else continue;
      }
      if (rel > b0 && rel <= b1) list.push({ z, rel, d: g.d, ang: g.ang });
    }
    list.sort((x, y) => x.rel - y.rel || x.d - y.d);
    for (const h of list) {
      if (a.n >= a.cleave) break;
      a.hit.add(h.z.id);
      applyHit(world, p, h.z, a, h.ang, h.ang + a.dir * 0.7);
    }
    return;
  }
  if (a.type === 'thrust') {
    const r1 = a.reach * (0.35 + 0.65 * easeOf(a.ez, k1));
    const list = [];
    for (const z of targets(world)) {
      if (a.hit.has(z.id)) continue;
      const g = geom(world, p, z, r1);
      if (!g) continue;
      const rel = Math.abs(angleDiff(g.ang, a.a0));
      const touch = g.d < p.radius + z.radius + 0.3;
      if (rel > a.arc / 2 && !(touch && rel <= 60 * DEG)) continue;
      list.push({ z, d: g.dd, ang: g.ang });
    }
    list.sort((x, y) => x.d - y.d);
    for (const h of list) {
      if (a.n >= a.cleave) break;
      a.hit.add(h.z.id);
      applyHit(world, p, h.z, a, a.a0, a.a0);
    }
    return;
  }
  if (k1 < 1) return;
  // 往下劈、砸地、放電：揮到底的那一下一起算
  const H = a.s.H;
  const list = [];
  if (a.type === 'chop') {
    for (const z of targets(world)) {
      const g = geom(world, p, z, a.reach);
      if (!g) continue;
      const rel = Math.abs(angleDiff(g.ang, a.a0));
      const touch = g.d < p.radius + z.radius + 0.3;
      if (rel > a.arc / 2 && !(touch && rel <= 75 * DEG)) continue;
      list.push({ z, d: g.dd, ang: g.ang });
    }
  } else if (a.type === 'slam') {
    const cx = p.x + Math.cos(a.a0) * (H.ahead ?? 1);
    const cy = p.y + Math.sin(a.a0) * (H.ahead ?? 1);
    emit(world, { type: 'tmslam', id: p.id, aid: a.id ?? 0, x: cx, y: cy, r: H.radius ?? 1.5 });
    for (const z of targets(world)) {
      const d = Math.hypot(z.x - cx, z.y - cy);
      if (d - z.radius > (H.radius ?? 1.5)) continue;
      if (!lineClear(world.map, REACH_BLOCK, p.x, p.y, z.x, z.y)) continue; // 0.93.2：牆擋住就打不到（木板不擋）
      list.push({ z, d, ang: d > 0.05 ? Math.atan2(z.y - cy, z.x - cx) : a.a0 });
    }
  } else if (a.type === 'burst') {
    for (const z of targets(world)) {
      const g = geom(world, p, z, p.radius + (H.radius ?? 1.8));
      if (!g) continue;
      if (Math.abs(angleDiff(g.ang, a.a0)) > a.arc / 2 && g.d > p.radius + z.radius + 0.3) continue;
      list.push({ z, d: g.d, ang: g.ang });
    }
  }
  list.sort((x, y) => x.d - y.d);
  if (a.type === 'burst') {
    const pts = [[r3(p.x), r3(p.y)], ...list.slice(0, Math.min(a.cleave, 8)).map((h) => [r3(h.z.x), r3(h.z.y)])];
    emit(world, { type: 'tmburst', id: p.id, aid: a.id ?? 0, x: p.x, y: p.y, a0: a.a0, arc: a.arc, r: p.radius + (H.radius ?? 1.8), pts: pts.length >= 2 ? pts : undefined });
  }
  for (const h of list) {
    if (a.n >= a.cleave) break;
    a.hit.add(h.z.id);
    applyHit(world, p, h.z, a, h.ang, h.ang);
  }
}

// 打中一隻：扣血（偷襲：沒發現你的殭屍 ×3，暗殺詞條 ×4）、停頓、愣住、打退、打倒、著火
function applyHit(world, p, z, a, ang, bang) {
  const T = tmOf(p);
  const s = a.s;
  const heavy = a.heavy;
  if (G) {
    // 預測：不扣血、殭屍不動；只有停頓、打中幾隻（收招、揮空照這個算），畫面先出來（血、骨頭碎掉的聲音等房主）
    const hs = (heavy ? s.C.hsHeavy : s.C.hs) * (a.n === 0 ? 1 : a.n === 1 ? 0.5 : 0.25);
    T.hs = Math.max(T.hs, hs);
    a.n++;
    emit(world, { type: 'tmhit', id: z.id, by: p.id, aid: a.id ?? 0, x: z.x, y: z.y, ang, bang, heavy, cls: s.F.cls, snd: s.F.sound, kill: false, gib: false, hs, fl: 0, side: a.dir });
    return;
  }
  const crit = isBackstab(world, p, z);
  const mult = crit ? (ENEMIES[z.type]?.boss ? BACKSTAB.boss : s.def.sneak ?? BACKSTAB.mult) : 1;
  const raw = s.def.damage * (heavy ? s.H.mul : 1) * (a.tired && !heavy ? TM_MELEE.tired.dmg : 1) * mult;
  const gib = (heavy && Boolean(s.H.gib)) || (raw * ZOMBIE_MELEE >= z.maxHp * 2.2 && s.F.weight >= 2); // 重擊打死、打得太痛：打爛
  dealDamage(world, z, raw, p, s.def, { melee: true, bleed: s.def.bleed, crit, tm: true, gib });
  emitNoise(world, z.x, z.y, NOISE.meleeHit, 'meleeHit', p.id);
  const kill = Boolean(z.dead);
  const C = s.C;
  const hs = ((heavy ? C.hsHeavy : C.hs) + (kill ? TM_MELEE.hitstopKill : 0)) * (a.n === 0 ? 1 : a.n === 1 ? 0.5 : 0.25);
  T.hs = Math.max(T.hs, hs);
  a.n++;
  let fl = 0;
  if (kill) {
    const fly = TM_MELEE.killFly * (1 + 0.25 * s.F.weight) * (heavy ? 2.2 : 1);
    z.tmSlide = { vx: Math.cos(ang) * fly, vy: Math.sin(ang) * fly, hold: hs };
  } else {
    z.tmHs = Math.max(z.tmHs ?? 0, hs);
    fl = react(world, p, z, a, ang, hs);
  }
  world.events.push({ type: 'tmhit', id: z.id, by: p.id, aid: a.id ?? 0, x: z.x, y: z.y, ang, bang, heavy, cls: s.F.cls, snd: s.F.sound, kill, gib: Boolean(z.gibbed), hs, fl, side: a.dir });
}

// 打斷：這一口咬不下去，正要撲、抓、勾、吐的也停下來（等一下才能再來）
function interrupt(world, z) {
  const now = world.time;
  z.bite = null;
  z.tbite = null;
  z.bbite = null; // 0.97.1 打鍋爐打到一半的也打斷
  if (z.grabW) {
    z.grabW = null;
    z.grabReady = Math.max(z.grabReady ?? 0, now + 1.2);
  }
  if (z.leapS && z.leapS.phase === 'windup') {
    z.leapS = null;
    z.leapReady = Math.max(z.leapReady ?? 0, now + 1.5);
  }
  if (z.hook && z.hook.phase === 'windup') {
    z.hook = null;
    z.hookReady = Math.max(z.hookReady ?? 0, now + 1.5);
  }
  if (z.spitW) {
    z.spitW = null;
    z.spitReady = Math.max(z.spitReady ?? 0, now + 1.5);
  }
  if (z.zstate === 'tear') z.tearT = 0;
}

// 殭屍被打的反應。回傳愣住幾秒（畫面往後仰用）
function react(world, p, z, a, ang, hs) {
  const s = a.s;
  if (tmBoss(z)) {
    burnSlow(world, p, z, a, true); // Boss：不會愣住、退、倒（只停一下）；著火（燒一半）、變慢（少一點）照樣
    return 0;
  }
  const H = s.H;
  const big = BIG.has(z.type) || isRaider(z); // 1.19.0 人類敵人：跟很重的一樣（打不倒，愣一下、退一點）
  const low = Boolean(ENEMIES[z.type]?.low); // 爬屍：本來就趴著，打不倒
  let flinch = 0;
  let push = 0;
  let down = 0;
  let stun = 0;
  if (a.heavy) {
    push = H.knock ?? 0.5;
    if (H.down) {
      if (big || low) flinch = 0.5;
      else down = H.down;
    } else flinch = H.stagger ?? 0.6;
    if (H.stun) stun = big ? H.stun * 0.5 : H.stun;
  } else {
    push = s.F.push ?? 0.2;
    flinch = s.F.flinch * (a.tired ? TM_MELEE.tired.flinch : 1);
    if (s.def.stun) stun = big ? s.def.stun * 0.5 : s.def.stun;
    const ld = s.C.lightDown;
    if (ld && !big && !low && !a.tired) down = ld; // 超重的輕擊也把一般殭屍打倒
  }
  push += s.extraKnock; // 配重詞條：打退 +1 格、多愣住一下
  if (s.def.weight) flinch += TMELEE_FX.weightStun;
  if (big) push *= 0.4;
  const now = world.time;
  if (flinch > 0 || down > 0 || stun > 0) {
    interrupt(world, z);
    z.zstunUntil = Math.max(z.zstunUntil ?? 0, now + hs + Math.max(flinch, stun, down > 0 ? down + TM_MELEE.getUp : 0));
  }
  if (stun > 0) z.tmZap = Math.max(z.tmZap ?? 0, now + hs + stun);
  if (down > 0) {
    z.tmDown = { until: Math.max(z.tmDown?.until ?? 0, now + hs + down), a: ang }; // 0.93.2 短的不會蓋掉長的
    if (z.grab) releaseGrab(world, z, ENEMIES[z.type]); // 0.93.2 抓著人、勾著人的被打倒：放開
    if (z.hook) releaseHook(world, z, ENEMIES[z.type]);
  }
  burnSlow(world, p, z, a, false);
  if (push > 0) knock(world, z, ang, push);
  return flinch;
}

// 著火（火把、浸油詞條、火把的重擊）：照這一回合霧屍的生命燒（Boss 一半）；變慢（倒鉤詞條，Boss 少一點）
function burnSlow(world, p, z, a, boss) {
  const def = a.s.def;
  const F = TMELEE_FX;
  if (!z.fireImmune && ((a.heavy && a.s.H.fire) || ((def.burn ?? 0) > 0 && world.rng.float() < def.burn))) {
    z.burn = { t: F.burn.t, tick: z.burn?.tick ?? 0, item: null, src: { id: p.id, kind: p.kind, name: p.name, x: p.x, y: p.y }, dps: Math.max(F.burn.min, hordeHp(world) * F.burn.dps) * (boss ? F.burn.boss : 1), def };
  }
  if (def.slow > 0) {
    z.zslowUntil = world.time + def.slow;
    z.zslowMul = boss ? F.slow.boss : F.slow.mul;
  }
}

// 往後推（窗邊的：推回窗外，爬到一半的掉回去）
function knock(world, z, ang, push) {
  let ux = Math.cos(ang);
  let uy = Math.sin(ang);
  if (z.zstate === 'tear' || z.zstate === 'climb') {
    const w = world.zm.windows[z.win];
    if (w) {
      ux = w.dx;
      uy = w.dy;
      if (z.zstate === 'climb') {
        if (push < 0.2) return;
        z.zstate = 'out';
        z.climbT = 0;
        z.x = w.ax;
        z.y = w.ay;
      }
      z.tearT = 0;
    }
  }
  const v = push * SLIDE;
  z.tmKnock = { vx: (z.tmKnock?.vx ?? 0) + ux * v, vy: (z.tmKnock?.vy ?? 0) + uy * v };
}

// ---------- 推 ----------
function startShove(world, p) {
  const T = tmOf(p);
  const S = TM_MELEE.shove;
  const a = T.act;
  const canCancel = a && a.kind === 'attack' && (a.done || a.pending); // 收招、剛按下去還沒揮：可以推（取消掉）
  if (T.shoveCd > 0 || (a && !canCancel) || p.reloadT > 0 || p.downed || p.pinned) return false;
  if (p.using && !G) cancelUse(p); // 0.93.2 推：包紮、用藥中斷（跟揮刀一樣）
  const weak = p.stamina < S.cost - 1e-6 || p.exhausted;
  spend(world, p, S.cost, 0.8);
  T.hold = null;
  T.queued = null;
  T.lunge = null;
  T.act = { id: (T.seq = (T.seq ?? 0) + 1), kind: 'shove', t: 0, windup: S.windup, strike: S.strike, recover: S.recover, a0: p.angle, struck: false, done: false, weak, type: 'sweep', dir: 1, arc: (S.arc * Math.PI) / 180, reach: p.radius + S.reach, ez: 'out', heavy: false, cls: 'medium', k: 0 };
  T.shoveCd = S.cd;
  return true;
}

function shoveStrike(world, p, a) {
  const S = TM_MELEE.shove;
  const T = tmOf(p);
  let n = 0;
  const now = world.time;
  for (const z of targets(world)) {
    const g = geom(world, p, z, p.radius + S.reach);
    if (!g) continue;
    if (Math.abs(angleDiff(g.ang, a.a0)) > (S.arc / 2) * DEG && g.d > p.radius + z.radius + 0.3) continue;
    if (tmBoss(z)) continue; // Boss 推不動
    n++;
    if (G) continue; // 預測：只算推到幾隻（殭屍等房主推）
    const big = BIG.has(z.type) || isRaider(z); // 1.20.1 審查：人類敵人也推不太動
    const weak = a.weak ? 0.5 : 1;
    const push = (big ? S.bigPush : S.push) * weak;
    const st = (big ? S.bigStagger : S.stagger) * weak;
    interrupt(world, z);
    z.zstunUntil = Math.max(z.zstunUntil ?? 0, now + 0.03 + st);
    knock(world, z, g.ang, push);
    z.tmHs = Math.max(z.tmHs ?? 0, 0.03);
    if (n <= 8) world.events.push({ type: 'tmpush', x: z.x, y: z.y });
  }
  if (n) T.hs = Math.max(T.hs, 0.03);
  emit(world, { type: 'tmshove', id: p.id, aid: a.id ?? 0, x: p.x, y: p.y, a0: a.a0, n, weak: Boolean(a.weak) });
}

// ---------- 殭屍那邊（zombies.js 的 updateZombie 一開始呼叫；回傳 true：這一步不動） ----------
//   被打中的停頓、被打退的滑行、被打倒在地（爬起來之前不能動）
export function tmZombie(world, e, dt) {
  if (e.tmHs > 0) {
    e.tmHs = Math.max(0, e.tmHs - dt);
    e.moveSpeed = 0;
    return true;
  }
  const k = e.tmKnock;
  if (k) {
    if (Math.hypot(k.vx, k.vy) < 0.05) e.tmKnock = null;
    else {
      moveCircle(world.map, e, k.vx * dt, k.vy * dt, e.radius);
      const f = Math.exp(-SLIDE * dt);
      k.vx *= f;
      k.vy *= f;
    }
  }
  if (e.tmDown) {
    if (world.time < e.tmDown.until + TM_MELEE.getUp) {
      e.bite = null;
      e.moveSpeed = 0;
      return true;
    }
    e.tmDown = null;
  }
  return false;
}

// 每一步（world.js）：打死的屍體往外滑一下
export function tmWorld(world, dt) {
  for (const e of world.entities) {
    const s = e.tmSlide;
    if (!s || !e.dead) continue;
    if (s.hold > 0) {
      s.hold -= dt;
      continue;
    }
    if (Math.hypot(s.vx, s.vy) < 0.05) {
      e.tmSlide = null;
      continue;
    }
    moveCircle(world.map, e, s.vx * dt, s.vy * dt, Math.min(0.3, e.radius));
    if (e.corpse !== undefined) {
      const c = world.containers.find((k) => k.id === e.corpse); // 1.20.1 審查：火車模式的人類敵人的屍體：搜的位置跟著滑
      if (c) Object.assign(c, { x: e.x, y: e.y });
    }
    const f = Math.exp(-7 * dt);
    s.vx *= f;
    s.vy *= f;
  }
}

// ---------- 走路（player.js 的 movePlayer；加入的人預測自己走路也用） ----------
// 揮的時候走多快、蓄力的時候走多慢
export function tmMoveMul(p) {
  const T = p.tm;
  if (!T) return 1;
  const a = T.act;
  if (a) return a.kind === 'shove' ? 0.6 : Math.min(1, (TM_CLASSES[a.cls] ?? TM_CLASSES.medium).move);
  if (T.hold && T.hold.charging) return TM_MELEE.chargeMove;
  return 1;
}
// 揮刀、蓄力、推的時候不能跑（輕的揮的時候照樣跑）
export function tmNoSprint(p) {
  const T = p.tm;
  if (!T) return false;
  if (T.hold && T.hold.charging) return true;
  const a = T.act;
  if (a) return a.kind === 'shove' || !(TM_CLASSES[a.cls] ?? TM_CLASSES.medium).sprint;
  return false;
}
// 輕的近戰拿在手上：按著左鍵（還沒變成蓄力）也可以跑
export function tmSprintSwing(p) {
  const T = p.tm;
  return Boolean(p.slot === 2 && p.melee && (TM_CLASSES[feelOf(p.melee.id).cls] ?? TM_CLASSES.medium).sprint && !(T && T.hold && T.hold.charging));
}
// 揮刀、蓄力的時候體力不會回
export const tmBusy = (p) => Boolean(p.tm && (p.tm.act || (p.tm.hold && p.tm.hold.charging)));

// ---------- 連線（host.js、client.js） ----------
// 正在做的動作：[推?, 重擊?, 樣子, t, 準備, 劃過去, 收招, 面向, 方向, 角度, 距離, 旗標（1 還沒放開、2 揮空）, 快慢]
export function tmEncodeAct(a) {
  return [a.kind === 'shove' ? 1 : 0, a.heavy ? 1 : 0, Math.max(0, TM_KINDS.indexOf(a.type)), r3(a.t), r3(a.windup), r3(a.strike), r3(a.recover), r3(a.a0), a.dir > 0 ? 1 : -1, r3(a.arc), r3(a.reach), (a.pending ? 1 : 0) | (a.whiff ? 2 : 0), Math.max(0, EZ.indexOf(a.ez))];
}
// 按著左鍵：[按了幾秒, 蓄了幾成, 旗標（1 滿了、2 體力不夠、4 在蓄力）, 下一下的方向]
export function tmEncodeHold(h, dir) {
  return [r3(h.t), r3(h.c), (h.full ? 1 : 0) | (h.blocked ? 2 : 0) | (h.charging ? 4 : 0), dir > 0 ? 1 : -1];
}
// 被打倒在地：[還要躺幾秒, 倒的方向, 爬起來還要幾秒]
export function tmEncodeDown(e, now) {
  const d = e.tmDown;
  if (!d) return null;
  const left = d.until - now;
  return [r3(Math.max(0, left)), r3(d.a), r3(clamp(left > 0 ? TM_MELEE.getUp : TM_MELEE.getUp + left, 0, TM_MELEE.getUp))];
}

const num = (v, lo, hi, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
// 加入的人：把房主送來的動作變回物件（壞掉的就當沒有）。melee：手上那把（輕重、刀光的顏色）
export function tmDecodeAct(v, melee) {
  if (!Array.isArray(v) || v.length < 13) return null;
  const shove = v[0] === 1;
  const kind = TM_KINDS[num(v[2], 0, TM_KINDS.length - 1)] ?? 'sweep';
  const windup = num(v[4], 0, 3);
  const strike = num(v[5], 0.01, 1, 0.08);
  const recover = num(v[6], 0, 4);
  const t = num(v[3], 0, windup + strike + recover);
  const flags = num(v[11], 0, 3);
  const pending = (flags & 1) !== 0;
  const struck = !pending && t >= windup;
  const cls = shove ? 'medium' : feelOf(melee).cls;
  return {
    kind: shove ? 'shove' : 'attack', heavy: v[1] === 1, type: kind, t, windup, strike, recover, a0: num(v[7], -10, 10), dir: v[8] > 0 ? 1 : -1,
    arc: num(v[9], 0, TAU), reach: num(v[10], 0, 5, 1), pending, whiff: (flags & 2) !== 0, ez: EZ[num(v[12], 0, 2)] ?? 'out',
    struck, done: struck && t >= windup + strike, k: struck ? clamp((t - windup) / strike, 0, 1) : 0, cls, melee,
  };
}
export function tmDecodeHold(v) {
  if (!Array.isArray(v) || v.length < 4) return null;
  const f = num(v[2], 0, 7);
  return { t: num(v[0], 0, 60), c: num(v[1], 0, 1), full: (f & 1) !== 0, blocked: (f & 2) !== 0, charging: (f & 4) !== 0, dir: v[3] > 0 ? 1 : -1 };
}
export function tmDecodeDown(v) {
  if (!Array.isArray(v) || v.length < 3) return null;
  return { left: num(v[0], 0, 10), a: num(v[1], -10, 10), up: num(v[2], 0, TM_MELEE.getUp) };
}

// ---------- 0.93.1 加入的人自己先揮（net/predict.js） ----------
// 自己的完整近戰狀態（只送給自己）：[編號, 停頓, 下一下的方向, 上一個動作過了幾秒, 推的緩衝, 推的冷卻, 右鍵, 按著左鍵, 揮完接著出, 正在做的動作, 往前踏]
//   按著左鍵：[編號, 按了幾秒, 蓄了幾成, 旗標（1 滿了、2 體力不夠、4 在蓄力、8 放開了）]　揮完接著出：[按了幾秒, 放開了]
//   動作：[編號, 推?, 重擊?, 樣子, t, 準備, 劃過去, 收招, 面向, 方向, 角度, 距離, 打幾隻, 旗標（1 還沒放開、2 揮空、4 揮下去了、8 劃完了、16 沒力、32 沒力的推）, 快慢, 劃到哪, 打中幾隻, 打中的殭屍]
//   往前踏：[vx, vy, 還有幾秒]
//   時間不四捨五入（只送給自己一個人）：接著算的時候跟自己先算的一步都不差，畫面才不會跳一下
export function tmEncodeFull(T, now) {
  const h = T.hold;
  const q = T.queued;
  const a = T.act;
  const L = T.lunge;
  return [
    T.seq ?? 0, Math.max(0, T.hs), T.swingDir > 0 ? 1 : -1, r3(clamp(now - T.lastAct, 0, 9)), Math.max(0, T.shoveBuf), Math.max(0, T.shoveCd), T.rmb ? 1 : 0,
    h ? [h.id ?? 0, h.t, h.c, (h.full ? 1 : 0) | (h.blocked ? 2 : 0) | (h.charging ? 4 : 0) | (h.release ? 8 : 0)] : 0,
    q ? [q.t, q.released ? 1 : 0] : 0,
    a
      ? [
          a.id ?? 0, a.kind === 'shove' ? 1 : 0, a.heavy ? 1 : 0, Math.max(0, TM_KINDS.indexOf(a.type)), a.t, a.windup, a.strike, a.recover, a.a0, a.dir > 0 ? 1 : -1, a.arc, a.reach, a.cleave ?? 1,
          (a.pending ? 1 : 0) | (a.whiff ? 2 : 0) | (a.struck ? 4 : 0) | (a.done ? 8 : 0) | (a.tired ? 16 : 0) | (a.weak ? 32 : 0), Math.max(0, EZ.indexOf(a.ez)), a.k ?? 0, a.n ?? 0, a.hit ? [...a.hit].slice(0, 16) : [],
        ]
      : 0,
    L ? [L.vx, L.vy, L.t] : 0,
    Math.max(0, T.lock ?? 0),
  ];
}

// 收到自己的完整狀態：變回可以接著算的樣子（壞掉的就當沒有）。p：自己（手上那把近戰、詞條：重算這一下的數值）
export function tmDecodeFull(v, p) {
  if (!Array.isArray(v) || v.length < 11) return null;
  const T = {
    act: null, hold: null, queued: null, shoveBuf: num(v[4], 0, 1), shoveCd: num(v[5], 0, 5), swingDir: v[2] > 0 ? 1 : -1,
    lastAct: -num(v[3], 0, 9, 9), hs: num(v[1], 0, 2), lunge: null, rmb: v[6] === 1, seq: Math.max(0, int(v[0])), lock: num(v[11], 0, 5),
  };
  const h = v[7];
  if (Array.isArray(h) && h.length >= 4) {
    const f = num(h[3], 0, 15);
    T.hold = { id: int(h[0]), t: num(h[1], 0, 60), c: num(h[2], 0, 1), full: (f & 1) !== 0, blocked: (f & 2) !== 0, charging: (f & 4) !== 0, release: (f & 8) !== 0 };
  }
  const q = v[8];
  if (Array.isArray(q) && q.length >= 2) T.queued = { t: num(q[0], 0, 60), released: q[1] === 1 };
  const a = v[9];
  if (Array.isArray(a) && a.length >= 18) {
    const f = num(a[13], 0, 63);
    const windup = num(a[5], 0, 3);
    const strike = num(a[6], 0.01, 1, 0.08);
    const recover = num(a[7], 0, 6);
    const base = {
      id: int(a[0]), heavy: a[2] === 1, t: num(a[4], 0, windup + strike + recover), windup, strike, recover, a0: num(a[8], -10, 10), dir: a[9] > 0 ? 1 : -1,
      arc: num(a[10], 0, TAU), reach: num(a[11], 0, 6, 1), ez: EZ[num(a[14], 0, 2)] ?? 'out', k: num(a[15], 0, 1), struck: (f & 4) !== 0, done: (f & 8) !== 0,
    };
    if (a[1] === 1) T.act = { ...base, kind: 'shove', type: 'sweep', weak: (f & 32) !== 0, cls: 'medium', heavy: false };
    else if (p?.melee && Object.hasOwn(MELEE, p.melee.id)) {
      const s = statsOf(p, base.heavy);
      T.act = {
        ...base, kind: 'attack', type: TM_KINDS[num(a[3], 0, TM_KINDS.length - 1)] ?? 'sweep', s, cls: s.F.cls,
        cleave: Math.max(1, Math.min(16, int(a[12]) || 1)), pending: (f & 1) !== 0, whiff: (f & 2) !== 0, tired: (f & 16) !== 0,
        n: Math.max(0, Math.min(64, int(a[16]))), hit: new Set(Array.isArray(a[17]) ? a[17].filter(Number.isInteger).slice(0, 16) : []),
      };
    }
  }
  const L = v[10];
  if (Array.isArray(L) && L.length >= 3) T.lunge = { vx: num(L[0], -40, 40), vy: num(L[1], -40, 40), t: num(L[2], 0, 1) };
  return T;
}

// 自己的近戰先算一步（加入的人；房主那邊照常用 trainMeleeTick）：不扣血、不推殭屍、殭屍聽不到。out(ev)：算出來的事件（畫面、聲音先放）
//   p.tmClock：自己的時鐘（收到房主的狀態時從 0 開始，揮完多久從左邊揮回來用）
export function tmPredict(world, p, input, dt, out) {
  const g = { time: p.tmClock ?? 0, out };
  G = g;
  try {
    trainMeleeTick(world, p, input, dt);
  } finally {
    G = null;
  }
  p.tmClock = g.time + dt;
}
