// 別人手上的動作，和他自己畫面上的同一套：換武器（收起來、拿出來、檢查一下）、按 Y 檢視、換彈、打一發拉一次槍機。敵人的換彈、拉槍機也是這裡
// 這裡只記動作做到哪裡；樣子是 fmodel.js 的 drawViewGun、drawViewMelee，槍和手臂在 fbody.js 對到他身上
import { DRAW, DT, MATE } from './fdata.js';
import { handCycled } from './fsim.js';
import { Hands, joinOf, raiseAct, raiseKind } from './fhold.js';
import { drawViewGun, gunModel, joint, Parts } from './fmodel.js';
import { yAct, yTime } from './fshow.js';
import { blendM } from './fgore.js';
import { WEAPONS } from '../../src/data/items.js';

export const CALM = { kick: 0, kickYaw: 0, push: 0, strafe: 0, breath: 0, bob: 0, move: 0, run: 0, lower: 0, lean: 0 };
const STILL = { ...CALM, aim: 0, slide: 0, reload: null, feed: null, cycle: null, raise: null };
const NONE = { reload: null, feed: null, cycle: null, slide: 0, loaded: true };
const ease = (v) => {
  const k = Math.max(0, Math.min(1, v));
  return k * k * (3 - 2 * k);
};

// 左手扶在哪裡：手臂比畫面上的短，護木太長的扶近一點
export const foreOf = (id) => {
  const { fore } = gunModel(id);
  return [fore[0], fore[1], Math.min(MATE.fore, fore[2])];
};

// 拿著不動的時候槍在畫面的哪裡：動作都從這裡開始
const rests = new Map();
function restOf(id) {
  if (!rests.has(id)) rests.set(id, drawViewGun(new Parts(), id, STILL).M);
  return rests.get(id);
}

// 手上拿著什麼
const heldBy = (e) => (e.gun ? { kind: 'gun', id: e.gun.id, it: e.gun } : e.kind === 'player' && e.melee ? { kind: 'melee', id: e.melee.id, it: e.melee } : null);
const same = (a, b) => a?.id === b?.id;
const fullOf = (e) => !e.show?.empty;
// raiseAct、yAct 要知道槍裡有沒有子彈：連線不會送有幾發，只送是不是空的
const withAmmo = (item, full) => ({ ...item, it: { mag: full ? WEAPONS[item.id]?.mag ?? 0 : 0 } });

export class MateLoad {
  constructor() {
    this.hands = new Hands();
    this.gun = null; // 槍裡有幾發，連線不會送：從這次裝幾發推回去
    this.on = false;
    this.gone = 0; // 上一格做到幾成
    this.item = undefined; // 手上的東西；undefined：第一次看到這個人
    this.move = null; // 正在換武器、檢視
    this.cd = 0; // 打一發之後，拉槍機還要多久
  }

  // 每一格畫面一次。t：這格畫面在兩步邏輯中間的哪裡。回傳 null（只是拿著）或動作做到哪裡
  step(e, dt, t = 1) {
    const item = e.dead ? null : heldBy(e);
    if (e.dead || e.downed) {
      Object.assign(this, { hands: new Hands(), gun: null, on: false, item, move: null, cd: 0, shots: e.shotN });
      return (this.act = null);
    }
    const swap = e.kind === 'player' ? this.swap(e, item, dt) : null;
    this.item = item;
    const work = item?.kind === 'gun' ? this.load(e, item, dt, t) : null;
    if (swap?.stow === 1) return (this.act = { ...NONE, ...swap }); // 舊的還在收
    if (!work && !swap) return (this.act = null);
    return (this.act = { ...NONE, item, ...work, ...(swap && { ...swap, loaded: work?.loaded !== false && fullOf(e) }) });
  }

  // 換彈、打一發拉一次槍機
  load(e, { id }, dt, t) {
    const cap = WEAPONS[id].mag;
    if (this.gun?.id !== id) Object.assign(this, { hands: new Hands(), gun: { id, uid: id, mag: cap }, on: false, cd: 0, shots: e.shotN });
    const busy = e.reloadT > 0;
    const n = Math.max(1, Math.min(cap, e.feedN || cap));
    if (busy) {
      if (!this.on || e.feedN !== this.n) this.gun.mag = e.reloadEmpty ? 0 : Math.max(0, cap - n);
      this.n = e.feedN;
      this.gone = 1 - e.reloadT / e.reloadDur;
    } else if (this.on && this.gone > 0.9) this.gun.mag = cap; // 換好了；不然就是換到一半不換了
    this.on = busy;
    this.cd = Math.max(0, this.cd - dt);
    if (this.shots !== e.shotN) [this.shots, this.cd] = [e.shotN, handCycled(id) ? 60 / WEAPONS[id].rpm : 0];
    const like = {
      weapons: [this.gun, null], slot: 0, reloadT: busy ? e.reloadT : 0, reloadDur: e.reloadDur || 1, feedN: n, reloadEmpty: e.reloadEmpty, press: Boolean(e.press),
      fireCd: busy ? 0 : this.cd, fired: this.cd > 0 ? id : null,
    };
    const act = this.hands.of(like, { kind: 'gun', id, it: this.gun }, dt, busy ? (1 - t) * DT : 0);
    return act.reload || act.feed.k > 0 || act.cycle !== null ? act : null;
  }

  // 換武器、按 Y。他自己的畫面會送來正在做哪一個（e.show），急著開槍、瞄準的時候就快點收掉
  swap(e, item, dt) {
    const { show } = e;
    const fresh = this.item === undefined;
    if (!item) return (this.move = null);
    if (fresh ? show?.act === 'draw' : !same(this.item, item)) this.begin(fresh ? null : this.item, item);
    else if (show?.act === 'look' && !this.move && !show.quick) {
      this.move = { look: true, item, t: show.t, w: 1, len: show.len, act: null, wait: 0, total: 0, put: 0 };
    }
    const m = this.move;
    if (!m) return null;
    // 自己的畫面上已經沒在做了（差一點點不算）
    if (e.reloadT > 0 || e.swing || show?.quick || (this.shot ?? e.shotN) !== e.shotN || (!show && m.t > m.wait + 0.2)) m.hurry = true;
    this.shot = e.shotN;
    const up = m.t >= m.total;
    const blade = item.kind !== 'gun';
    const was = m.t;
    if (!up) m.t = Math.min(m.hurry ? m.total : Infinity, m.t + dt * (m.hurry ? MATE.swap.hurry : 1));
    else if (!m.hurry || !blade) m.t += dt; // 花招收掉的時候刀停在那裡，直接回到手上
    if (up && m.hurry) m.w -= dt / MATE.swap.drop;
    else if (m.hurry && m.act && !m.look && joinOf(item) === 0) {
      m.wait += m.t - was; // 甩著拿出來的刀急著用：花招停住，邊拿起來邊回到手上
      m.w -= dt / MATE.swap.drop;
    }
    // 檢查、檢視：開始的時候才知道槍裡有沒有子彈
    if (m.act === null && m.t > m.wait) {
      const it = withAmmo(item, fullOf(e));
      if (m.look) m.act = blade ? 'look' : yAct(item.id, it.it.mag > 0);
      else m.act = m.hurry ? false : raiseAct(it);
      m.len = m.look && !blade ? yTime(item.id, it.it.mag > 0) : show?.len ?? DRAW.act[m.act] ?? DRAW.melee[item.id]?.[0] ?? 0.1;
    }
    const b = m.act ? Math.max(0, (m.t - m.wait) / m.len) : 0;
    if (m.t >= m.total && (!m.act || b >= 1 || m.w <= 0)) return (this.move = null);
    if (m.t < m.put) return { item: m.old, stow: 1, k: m.t / m.put, holster: raiseKind(m.old), raise: null };
    const a = m.total > m.put ? Math.min(1, (m.t - m.put) / (m.total - m.put)) : 1;
    return { item, stow: a < 1 ? 2 : 0, k: a, holster: raiseKind(item), raise: { kind: raiseKind(item), act: m.act || null, a: 1, b: Math.min(1, b), w: ease(m.w), len: m.len } };
  }

  begin(old, item) {
    const m = this.move;
    const T = DRAW.time[item.kind === 'gun' ? WEAPONS[item.id].type : 'melee'];
    const lead = old ? DRAW.away : 0;
    const total = lead + T; // 收和拿一共多久和他自己的畫面一樣；在別人身上看得到整個動作，所以收久一點、拿快一點
    const put = old ? total * MATE.swap.put : 0;
    // 上一把還沒收好、還沒拿好又換：接著現在的樣子收
    let t = 0;
    if (m?.old && m.t < m.put) [old, t] = [m.old, (m.t / m.put) * put];
    else if (m && m.t < m.total) t = put * (1 - (m.t - m.put) / (m.total - m.put));
    this.move = { old, item, t, w: 1, len: 0, act: null, wait: joinOf(item) ? lead + T * DRAW.join : put + (total - put) * MATE.swap.grab, total, put }; // 稀有的刀：手一拔出來就在甩
  }
}

// 收在身上的哪裡（上半身的座標：[右, 上, 前, 槍口抬高, 往右轉, 往右歪]），中間經過哪裡。每一把從哪裡拿見 fdata.js 的 DRAW.guns
// 自己畫面上掛在胸前的，在別人身上改成掛在身體兩側、背後：不然槍會憑空出現在胸口
const HOLSTER = {
  hip: [[0.21, 0.1, 0.0, -1.45, 0, 0], [0.22, 0.3, 0.12, -0.8, 0, 0.1]],
  chest: [[-0.1, 0.33, 0.1, -0.7, -1.2, -0.5], [0.0, 0.42, 0.2, -0.3, -0.6, -0.4]],
  under: [[0.21, 0.2, -0.04, -1.25, 0.1, 0], [0.22, 0.38, 0.12, -0.7, -0.15, -0.15]],
  sling: [[0.22, 0.16, -0.08, -1.35, 0.1, 0.2], [0.27, 0.26, 0.12, -0.8, 0, 0.2]],
  back: [[0.16, 0.32, -0.18, 1.35, 0.2, 0.3], [0.32, 0.34, 0.04, 0.85, 0.2, 0.3]],
  port: [[0.12, 0.3, -0.18, 1.5, -0.4, 0.2], [0.3, 0.4, 0.06, 1.0, -0.2, 0.1]],
  // 近戰：刀插在腰上、斧頭和管鉗背在背後（頭朝上）
  blade: [[0.23, 0.08, -0.02, -1.3, 0.2, 0], [0.27, 0.26, 0.16, -0.5, 0.2, 0]],
  heavy: [[0.22, 0.12, -0.16, 1.5, 0, 0.1], [0.34, 0.24, 0.06, 1.15, 0, 0.1]],
  haul: [[0.18, 0.22, -0.16, 1.1, 0.4, 0.4], [0.32, 0.2, 0.08, 0.3, 0.2, 0.3]],
};
// k：0 收好了、1 拿在手上（G）。lie：趴著的時候槍放在身體旁邊、槍口朝頭，從旁邊拿過去，不會擦過肩膀、也不會插到地上
export function carry(B, G, kind, k, lie = 0) {
  const [from, via] = HOLSTER[kind].map(([x, y, z, up, ...rot], i) => joint(B, x + (i ? 0.3 : 0.1) * lie, y + (0.5 - y) * 0.6 * lie, z, up + ((i ? 1.35 : 1.5) - up) * lie, ...rot.map((v) => v * (1 - lie))));
  const v = ease(k);
  return blendM(blendM(from, via, v), blendM(via, G, v), v);
}

// 畫手和槍（鏡頭座標），給 fbody.js 的 drawBody 用。low：趴著多少（手不能伸到地底下）
// stow：null 或 { kind 收在哪裡, k 拿起來多少 0～1, grab 右手搆到了多少, left 左手扶上去多少 }
export function loadWork(act, low = 0) {
  const { id, it } = act.item;
  const info = {};
  const two = Boolean(gunModel(id).pair); // 雙槍：兩手一起從腰上抽出來
  if (two && act.stow) act = { ...act, raise: { act: null, b: 0, w: 1, len: 0.1, ...act.raise, kind: act.holster, a: Math.max(0, stowOf(act).k) } };
  const pose = (out) => {
    const v = drawViewGun(out, id, { ...STILL, ...act, att: it.att, body: { fore: foreOf(id), low, fromVest: true } });
    const [R, L] = out.list.filter(([n]) => n === 'hand.palm').map(([, H]) => H.o);
    Object.assign(info, { shine: v.shine, mist: v.mist, fire: v.fire });
    return { wrist: { R, L }, hold: v.M };
  };
  return Object.assign(pose, { at: 'gun', rest: restOf(id), stow: stowOf(act), look: Boolean(act.raise), info, two });
}

export function stowOf({ stow, k, holster }) {
  if (!stow) return null;
  const { grab, left } = MATE.swap;
  if (stow === 1) return { kind: holster, k: 1 - k, grab: 1, left: 1 - ease(k / 0.5) };
  return { kind: holster, k: (k - grab) / (1 - grab), grab: ease(k / grab), left: ease((k - left) / (0.97 - left)) };
}
