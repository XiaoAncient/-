// 手上的動作做到哪裡：換彈、塞子彈、拉槍機、滑套、拿槍出來。只看遊戲的狀態算時間，樣子在 fmodel.js（純計算，不碰畫面）
import { RELOAD, DRAW } from './fdata.js';
import { bowHolds, feedStep } from './fmodel.js';
import { gunOf, handCycled, shellFed } from './fsim.js';
import { WEAPONS } from '../../src/data/items.js';

// 一發一發塞的
export const byOne = (id) => shellFed(id) || [...RELOAD.drum, ...RELOAD.hinge, ...RELOAD.string].includes(id);
const NOTHING = { reload: null, feed: null, cycle: null, slide: 0 };

// 從哪裡拿出來：手槍從腿上的槍套、長槍從背後、重的近戰從背後往上舉
export const raiseKind = (item) => (item?.kind !== 'gun' ? (item?.id === 'melee_axe' || item?.id === 'melee_wrench' ? 'heavy' : 'blade') : WEAPONS[item.id].type === 'pistol' ? 'pistol' : 'long');

export class Hands {
  constructor() {
    this.shells = { k: 0, u: 0, first: false, on: false, n: 0, base: 0, of: null };
    this.undo = null; // 換到一半取消：手慢慢回到槍上
    this.shown = null; // 畫面上手裡拿著什麼
    this.away = 0; // 舊的放下去多少
    this.draw = null; // 正在拿出來的
    this.seen = new Set();
  }

  // 換彈、拉槍機、滑套做到哪裡。item：手上的東西；dt：這格畫面多久；left：這格畫面比邏輯晚幾秒（邏輯一秒 60 步，螢幕更快的時候動作才不會一頓一頓）
  // fix：截圖用，停在哪裡 { reload, empty, cycle }
  of(p, item, dt, left, fix = {}) {
    const cw = gunOf(p);
    if (!cw || item?.kind !== 'gun') {
      this.shells = { ...this.shells, k: 0, on: false };
      this.undo = null;
      return NOTHING;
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
    if (one && busy) Object.assign(this.shells, { n, base: cw.inst.mag, of: cw.inst }); // 塞第幾發、開始塞之前有幾發（一發一發加的，兩個加起來不變）
    // 左輪：塞好的留在洞裡。塞到一半不塞了，彈巢闔上之前還看得到
    const s = this.shells;
    const rounds = cw.inst.mag + (s.k > 0 && s.of === cw.inst && s.base === cw.inst.mag ? s.n + (s.u > 0.94 ? 1 : 0) : 0);
    let reload = !one && busy ? { u: Math.max(0, gone / p.reloadDur), empty: p.reloadEmpty, k: 1, it: item.it } : null;
    if (reload) this.undo = reload.u < 0.94 ? reload : null;
    else if (this.undo) {
      // 換到一半去做別的：手慢慢回到槍上，不要一下子跳回去
      this.undo = { ...this.undo, k: this.undo.k - dt / 0.22 };
      if (this.undo.k <= 0) this.undo = null;
      else reload = this.undo;
    }
    const since = 60 / rpm - p.fireCd - left; // 上一發之後過了幾秒
    let cycle = handCycled(id) && p.fireCd > 0 ? Math.max(0, since / (60 / rpm)) : null;
    if (fix.reload !== undefined) {
      if (one) Object.assign(this.shells, { k: 1, u: fix.reload, first: false, on: true, n: 0, base: cw.inst.mag, of: cw.inst });
      else reload = { u: fix.reload, empty: fix.empty };
    }
    if (fix.cycle !== undefined) cycle = fix.cycle;
    // 滑套：開槍的時候往後一下；手槍打光了就停在後面
    const slide = cycle !== null || one ? 0 : type === 'pistol' && cw.inst.mag <= 0 ? 1.28 : p.fireCd > 0 ? Math.max(0, 1 - since / 0.06) : 0;
    return { reload, feed: { ...this.shells, lead: lead / per }, cycle, slide, loaded: cw.inst.mag > 0, rounds };
  }

  // 換武器：先把舊的放下去，看不到了才換成新的。回傳 { shown 畫面上手裡的東西, down 放下去多少 0～1 }
  swap(item, dt) {
    const same = this.shown?.it === item?.it;
    if (same) {
      this.shown = item;
      this.away = Math.max(0, this.away - dt / DRAW.away);
    } else {
      this.away = this.shown ? this.away + dt / DRAW.away : 1; // 本來空手：直接拿
      if (this.away >= 1) {
        this.shown = item;
        this.away = 0;
      }
    }
    return { shown: this.shown, down: this.away * this.away * (3 - 2 * this.away) };
  }

  // 拿東西出來的動作做到哪裡。hurry：要開槍、瞄準、換彈了，快點拿好
  // 回傳 null（拿好了）或 { kind, a 拿起來 0～1, b 拉一下槍機 0～1, w 拉槍機的動作剩幾成（急著做別的事就收掉）, start 剛開始, wait 幾秒後拉槍機 }
  raise(dt, hurry) {
    const uid = this.shown?.it?.uid ?? null;
    let d = this.draw;
    if (uid !== (d?.uid ?? null)) {
      if (uid === null) return (this.draw = null);
      const { id, it, kind } = this.shown;
      const gun = kind === 'gun';
      const check = gun && !this.seen.has(uid) && it.mag > 0 && !DRAW.noCheck.includes(id); // 這一局第一次拿：拉一下槍機，看有沒有上膛
      this.seen.add(uid);
      const T = DRAW.time[gun ? WEAPONS[id].type : 'melee'];
      d = this.draw = { uid, t: 0, T, check, w: 1, kind: raiseKind(this.shown) };
      return { kind: d.kind, a: 0, b: 0, w: 1, start: true, wait: check ? T * DRAW.join + DRAW.check * 0.5 : 0 };
    }
    if (!d || d.done) return null;
    if (d.t < d.T) {
      if (hurry) d.check = d.t > d.T * DRAW.join && d.check;
      d.t = Math.min(hurry ? d.T : Infinity, d.t + dt * (hurry ? DRAW.hurry : 1));
    } else {
      d.t += dt;
      if (hurry) d.w -= dt / DRAW.drop;
    }
    const b = d.check ? Math.max(0, (d.t - d.T * DRAW.join) / DRAW.check) : 0;
    if (d.t >= d.T && (!d.check || b >= 1 || d.w <= 0)) {
      d.done = true;
      return null;
    }
    return { kind: d.kind, a: Math.min(1, d.t / d.T), b: Math.min(1, b), w: Math.max(0, d.w), start: false };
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
    this.draw = this.shown = this.undo = null;
    this.away = 0;
  }
}
