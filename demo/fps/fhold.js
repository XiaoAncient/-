// 手上的動作做到哪裡：換彈、塞子彈、拉槍機、滑套、拿槍出來。只看遊戲的狀態算時間，樣子在 fmodel.js（純計算，不碰畫面）
import { RELOAD, DRAW } from './fdata.js';
import { bowHolds, feedStep } from './fmodel.js';
import { yAct, yTime } from './fshow.js';
import { shapeOf } from './fspec.js';
import { canPress, gunOf, handCycled, pressTimes, shellFed } from './fsim.js';
import { TRICKS } from './ftricks.js';
import { WEAPONS } from '../../src/data/items.js';

// 一發一發塞的
export const byOne = (id) => shellFed(id) || [...RELOAD.drum, ...RELOAD.hinge, ...RELOAD.string].includes(id);
// 壓子彈的動作：{ n 壓幾發, from 從幾成開始壓, to 到幾成壓完 }
export function pressPlan(id, n) {
  const T = pressTimes(id, n);
  return { n, from: T.out / T.all, to: 1 - T.back / T.all };
}
const NOTHING = { reload: null, feed: null, cycle: null, slide: 0 };

// 從哪裡拿出來、拿起來之後做什麼：每一把槍不一樣（fdata.js 的 DRAW.guns）；重的近戰從背後往上舉
const drawOf = (id) => DRAW.guns[shapeOf(id)];
export const raiseKind = (item) => (item?.kind !== 'gun' ? (item?.id === 'melee_axe' || item?.id === 'melee_wrench' ? 'heavy' : 'blade') : drawOf(item.id)[0]);
// 沒子彈的手槍滑套本來就停在後面，拉不動：改成拍一下彈匣
export const raiseAct = (item) => {
  if (item?.kind !== 'gun') return TRICKS[item?.id] ? 'draw' : null;
  const act = drawOf(item.id)[1];
  return act.startsWith('press') && !(item.it?.mag > 0) ? 'tap' : act;
};
// 急著要用這把槍了嗎：拿出來的動作快點做完。換槍本來就有一段不能開槍的時間（fireCd），那不算急
export const inHurry = (p, fire) => Boolean(p.aiming || p.reloadT > 0 || p.swing || p.using || fire);

// 拿起來做到幾成開始做檢查、花招。稀有的刀一開始就在甩
export const joinOf = (item) => (DRAW.whip.includes(item?.id) ? 0 : DRAW.join);
// 檢查、花招做幾秒
const lenOf = (item, act) => (!act ? 0 : item.kind === 'gun' ? DRAW.act[act] : DRAW.melee[item.id][act === 'look' ? 1 : 0]);

export class Hands {
  constructor() {
    this.shells = { k: 0, u: 0, first: false, on: false, n: 0, base: 0, of: null };
    this.undo = null; // 換到一半取消：手慢慢回到槍上
    this.shown = null; // 畫面上手裡拿著什麼
    this.away = 0; // 舊的放下去多少
    this.draw = null; // 正在拿出來的
    this.seen = new Set();
    this.cutSwing = null; // 揮到一半換成別的：刀放下去的時候手還是接著揮完
  }

  // 換彈、拉槍機、滑套做到哪裡。item：手上的東西；dt：這格畫面多久；left：這格畫面比邏輯晚幾秒（邏輯一秒 60 步，螢幕更快的時候動作才不會一頓一頓）
  // fix：截圖用，停在哪裡 { reload, empty, cycle }
  of(p, item, dt, left, fix = {}) {
    const cw = gunOf(p);
    if (!cw || item?.kind !== 'gun') {
      if (this.shown?.kind !== 'gun' || !(this.undo || this.shells.k > 0)) {
        this.shells = { ...this.shells, k: 0, on: false };
        this.undo = null;
        return NOTHING;
      }
      // 換彈到一半換武器：舊的槍放下去的時候，手也慢慢回到槍上
      this.shells = feedStep(this.shells, false, this.shells.u, this.shells.first, false, dt);
      const reload = this.back(dt);
      const { mag } = this.shown.it;
      return { ...NOTHING, reload, feed: { ...this.shells }, loaded: mag > 0, rounds: mag, slide: WEAPONS[this.shown.id].type === 'pistol' && mag <= 0 ? 1.28 : 0 };
    }
    const { id } = item;
    const { type, rpm } = cw.def;
    const one = byOne(id);
    const busy = p.reloadT > 0;
    // 一發一發塞：第一發多花一點時間（手伸下去拿），後面平均分
    const lead = Math.min(0.35, p.reloadDur * 0.15);
    const per = (p.reloadDur - lead) / Math.max(1, p.feedN);
    const gone = p.reloadDur - p.reloadT - left;
    const n = Math.max(0, Math.min(p.feedN - 1, Math.floor((gone - lead) / per)));
    const u = RELOAD.string.includes(id) ? Math.max(0, gone / p.reloadDur) : (gone - lead) / per - n; // 弩：先拉弦再放箭，整個算一次
    this.shells = one ? feedStep(this.shells, busy, u, n === 0, p.fireCd > 0, dt, RELOAD.string.includes(id) ? (v) => cw.inst.mag <= 0 && bowHolds(v) : undefined) : { ...this.shells, k: 0, on: false };
    if (one && busy) Object.assign(this.shells, { n, base: cw.inst.mag, of: cw.inst.uid }); // 塞第幾發、開始塞之前有幾發（一發一發加的，兩個加起來不變）
    this.shells.lead = lead / per;
    // 左輪：塞好的留在洞裡。塞到一半不塞了，彈巢闔上之前還看得到
    const s = this.shells;
    const rounds = cw.inst.mag + (s.k > 0 && s.of === cw.inst.uid && s.base === cw.inst.mag ? s.n + (s.u > 0.94 ? 1 : 0) : 0);
    let reload = !one && busy ? { u: Math.max(0, gone / p.reloadDur), empty: p.reloadEmpty, k: 1, it: item.it, press: p.press ? pressPlan(id, p.feedN) : null, cal: cw.def.caliber } : null;
    if (reload) this.undo = reload.u < 0.94 ? reload : null;
    else reload = this.back(dt);
    const since = 60 / rpm - p.fireCd - left; // 上一發之後過了幾秒
    const shot = p.fired === cw.inst.uid && p.fireCd > 0; // 換槍之後的等待不是開槍，不要拉槍機
    let cycle = handCycled(id) && shot ? Math.max(0, since / (60 / rpm)) : null;
    if (fix.reload !== undefined) {
      if (one) Object.assign(this.shells, { k: 1, u: fix.reload, first: false, on: true, n: 0, base: cw.inst.mag, of: cw.inst.uid });
      else reload = { u: fix.reload, empty: fix.empty, press: fix.press && canPress(id) ? pressPlan(id, cw.def.mag) : null, cal: cw.def.caliber };
    }
    if (fix.cycle !== undefined) cycle = fix.cycle;
    // 滑套：開槍的時候往後一下；手槍打光了就停在後面
    const slide = cycle !== null || one ? 0 : type === 'pistol' && cw.inst.mag <= 0 ? 1.28 : shot ? Math.max(0, 1 - since / 0.06) : 0;
    return { reload, feed: { ...this.shells }, cycle, slide, loaded: cw.inst.mag > 0, rounds };
  }

  // 換彈換到一半去做別的：手慢慢回到槍上，不要一下子跳回去
  back(dt) {
    if (!this.undo) return null;
    this.undo = { ...this.undo, k: this.undo.k - dt / 0.22 };
    if (this.undo.k <= 0) this.undo = null;
    return this.undo;
  }

  // 揮刀做到哪裡：{ t, windup, recover } 或 null。left：這格畫面比邏輯晚幾秒
  swing(p, dt, left) {
    if (this.shown?.kind !== 'melee') return (this.cutSwing = null);
    if (p.swing?.def) {
      const { windup, recover } = p.swing.def;
      return (this.cutSwing = { t: Math.max(0, p.swing.t - left), windup, recover });
    }
    const c = this.cutSwing;
    return (this.cutSwing = c && c.t + dt < c.windup + c.recover ? { ...c, t: c.t + dt } : null);
  }

  // 換武器：先把舊的放下去，看不到了才換成新的。回傳 { shown 畫面上手裡的東西, down 放下去多少 0～1 }
  swap(item, dt) {
    const same = (this.shown?.it.uid ?? null) === (item?.it.uid ?? null); // 看編號：連線的時候每開一槍背包就重送一次，東西是新的一份，但還是同一把
    if (same) {
      this.shown = item;
      this.away = Math.max(0, this.away - dt / DRAW.away);
    } else {
      this.away = this.shown ? this.away + dt / DRAW.away : 1; // 本來空手：直接拿
      if (this.away >= 1) {
        this.shown = item;
        this.away = 0;
        this.undo = null; // 舊的已經看不到了
        this.shells = { ...this.shells, k: 0, on: false, drop: false };
      }
    }
    return { shown: this.shown, down: this.away * this.away * (3 - 2 * this.away) };
  }

  // 拿東西出來的動作做到哪裡。hurry：要開槍、瞄準、換彈了，快點拿好
  // 回傳 null（拿好了）或 { kind 從哪裡拿, act 檢查什麼, a 拿起來 0～1, b 檢查做到哪裡 0～1, w 檢查的動作剩幾成（急著做別的事就收掉）, start 剛開始, wait 幾秒後開始檢查, len 檢查幾秒 }
  raise(dt, hurry) {
    const uid = this.shown?.it?.uid ?? null;
    let d = this.draw;
    if (hurry || !d?.done) this.want = false;
    this.cut = false; // 這一格剛開始急著做別的事：還沒放的聲音不要放
    if (uid !== (d?.uid ?? null)) {
      if (uid === null) return (this.draw = null);
      const { id, kind } = this.shown;
      const act = raiseAct(this.shown);
      const len = lenOf(this.shown, act) * (this.seen.has(uid) ? DRAW.again : 1);
      this.seen.add(uid);
      const T = DRAW.time[kind === 'gun' ? WEAPONS[id].type : 'melee'];
      d = this.draw = { uid, t: 0, T, act, len, check: Boolean(act), w: 1, kind: raiseKind(this.shown) };
      return { kind: d.kind, act, a: 0, b: 0, w: 1, start: true, wait: act ? T * joinOf(this.shown) : 0, len };
    }
    if (this.want && d?.done) {
      // 按了 Y：刀是檢視的花招，槍是拔彈匣出來看、拉槍機（flook.js），金色的槍先演一段自己的（fshow.js）
      this.want = false;
      const gun = this.shown?.kind === 'gun';
      const act = gun ? yAct(this.shown.id, this.shown.it?.mag > 0) : raiseAct(this.shown) && 'look';
      if (act && !hurry) {
        const len = gun ? yTime(this.shown.id, this.shown.it?.mag > 0) : lenOf(this.shown, act);
        this.draw = { uid, t: d.T, T: d.T, act, len, check: true, w: 1, kind: d.kind, from: 0 }; // 已經拿在手上了，直接開始
        return { kind: d.kind, act, a: 1, b: 0, w: 1, start: true, wait: 0, len, look: true };
      }
    }
    if (!d || d.done) return null;
    if (d.hurry && this.shown.kind !== 'gun' && d.t >= d.T) hurry = true; // 花招收到一半就收完，不要又接著轉
    if (hurry && !d.hurry) d.hurry = this.cut = true;
    if (d.t < d.T) {
      if (hurry) d.check = d.t > d.T * joinOf(this.shown) && d.check;
      const was = d.t;
      d.t = Math.min(hurry ? d.T : Infinity, d.t + dt * (hurry ? DRAW.hurry : 1));
      if (hurry && d.check && joinOf(this.shown) === 0) {
        // 甩著拿出來的刀：急著用的時候花招停在那裡，邊拿起來邊回到手上（不然會跟著一起快轉）
        d.skip = (d.skip ?? 0) + d.t - was;
        d.w -= dt / DRAW.drop;
      }
    } else {
      if (!hurry || this.shown.kind === 'gun') d.t += dt; // 花招停在那裡，直接回到手上
      if (hurry) d.w -= dt / DRAW.drop;
    }
    const b = d.check ? Math.max(0, (d.t - (d.skip ?? 0) - d.T * (d.from === 0 ? 1 : joinOf(this.shown))) / d.len) : 0;
    if (d.t >= d.T && (!d.check || b >= 1 || d.w <= 0)) {
      d.done = true;
      return null;
    }
    return { kind: d.kind, act: d.act, a: Math.min(1, d.t / d.T), b: Math.min(1, b), w: Math.max(0, d.w), start: false, len: d.len };
  }

  // 按 Y：檢視手上的東西。正在拿出來、換武器的時候不行
  look() {
    if (this.shown && this.draw?.done && this.away === 0) this.want = true;
  }

  // 直接拿好，不做動作（截圖用）
  pose(item) {
    this.shown = item;
    this.away = 0;
    this.draw = item ? { uid: item.it.uid, done: true } : null;
  }

  // 新的一局：從拿出來開始
  reset() {
    this.seen.clear();
    this.draw = this.shown = this.undo = this.cutSwing = null;
    this.want = false;
    this.away = 0;
  }
}
