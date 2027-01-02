// 丟東西：按住準備（拔插銷、舉起來），放開才丟；點一下就是做完準備直接丟。還沒離手之前，按右鍵、換武器、打開背包就收回來，東西不會少。
// 這裡是規則（房主、自己先走的畫面都跑這一套），不碰畫面；樣子在 fhurl.js。傷害、引信、丟完多久能再丟都照原版（src/sim/throwables.js），只有距離比較遠
import { THROW_RANGE, THROW_SPEED, throwLanding, throwableOf } from '../../src/sim/throwables.js';
import { HURL, DT } from './fdata.js';

// 這個人現在做不了（手上有別的事、被抓住、倒地…）
const busy = (p) => p.dead || p.result || p.downed || p.vault || p.pinned || p.hooked || p.reviving;

// 每一步一次。c：這一步的操作（c.throw：正按著哪一種、c.stow：收回來）。回傳改過的操作：throw 只有離手的那一步才有，準備的時候不能開槍、換彈、瞄準
// p.windup：null 或 { kind, t 準備了幾秒, out 放開之後幾秒（-1 還沒放開）, aimed 一開始就按著右鍵 }
export function windUp(w, p, c) {
  if (!c.throw) p.throwLock = false;
  if (!c.aiming) p.aimLock = false;
  const calm = (o) => (p.aimLock ? { ...o, aiming: false } : o);
  let q = p.windup;
  if (!q) {
    const kind = c.throw;
    if (!kind || p.throwLock || c.stow || w.safehouse || busy(p) || p.swing || p.throwCd > 0) return calm({ ...c, throw: null });
    if (!throwableOf(p, kind)) {
      p.throwLock = true; // 身上沒有：原版會說「沒有手榴彈」，說一次就好
      return calm(c);
    }
    q = p.windup = { kind, t: 0, out: -1, aimed: c.aiming };
    p.using = null; // 和原版一樣：丟東西會中斷治療、換彈
    p.reloadT = 0;
  }
  if (!c.aiming) q.aimed = false;
  const gone = q.out >= HURL.leave;
  if (busy(p) || (!gone && (c.stow || (c.aiming && !q.aimed) || c.slot >= 0 || c.actions.length || !throwableOf(p, q.kind)))) {
    p.windup = null;
    p.throwLock = Boolean(c.throw); // 放開再按才會再準備
    p.aimLock = c.aiming; // 這一下右鍵是收回來，不是瞄準
    return calm({ ...c, throw: null });
  }
  if (q.out >= 0) q.out += DT;
  else if ((q.t += DT) >= HURL.ready && !c.throw) q.out = 0;
  const now = !gone && q.out >= HURL.leave;
  if (q.out >= HURL.end) p.windup = null;
  return { ...c, throw: now ? q.kind : null, fire: false, firePressed: false, aiming: false, reload: false, ammo: false, heal: false, use: false, useHeld: false, ease: false, slot: gone ? c.slot : -1 };
}

// 丟 d 公尺遠要飛多快：14 公尺以內和原版一樣，再遠就用力一點
export const hurlSpeed = (d) => Math.max(THROW_SPEED, d / HURL.air);

// 往這個方向丟 d 公尺會停在哪裡。原版的算法一次最多 14 公尺，遠的分段算
export function landing(w, x, y, dx, dy, d) {
  let at = { x, y };
  const n = Math.ceil(d / THROW_RANGE);
  const go = d / n;
  for (let i = 0; i < n; i++) {
    const to = throwLanding(w, at.x, at.y, at.x + dx * go, at.y + dy * go);
    const gone = Math.hypot(to.x - at.x, to.y - at.y);
    at = to;
    if (gone < go - 1e-3) break; // 碰到牆了
  }
  return at;
}
