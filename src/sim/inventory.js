import { ITEMS, AMMO, GEAR, itemDef, defaultAmmo } from '../data/items.js';
import { TAL_FINAL } from '../data/trainmeta.js';

// 背包與裝備（純邏輯）。背包是一串格子，每格一疊同種物品；裝備另外放在身上的欄位。
// 物品實體：{ uid, id, n }；武器多了 mag、ammoId；護甲多了 cls、dur、max

export const BASE_SLOTS = 8; // 口袋的格數，背包再往上加

export function makeItem(world, id, n = 1) {
  const d = itemDef(id);
  const it = { uid: world.nextUid++, id, n: Math.max(1, Math.min(n, d.stack)) };
  if (d.cat === 'weapon') {
    it.n = 1;
    it.mag = d.mag;
    it.ammoId = defaultAmmo(d.caliber);
  }
  if (d.cat === 'armor' || d.cat === 'helmet') {
    it.cls = d.cls;
    it.dur = d.dur;
    it.max = d.dur;
  }
  return it;
}

// 安全包：死了、失蹤也帶得出去的格子。一開始 1 格，升級最多 5 格；只放得下小東西
export const SECURE_BASE = 1;
export const SECURE_MAX = 5;
export const SECURE_CATS = ['valuable', 'material', 'key', 'med', 'ammo', 'throw', 'repair'];

export function secureSlots(e) {
  if (e.noSecure) return 0; // 1.1.1 火車模式沒有安全包
  return Math.min(SECURE_MAX, SECURE_BASE + (e.secureBonus || 0));
}

export function canSecure(id) {
  return Object.hasOwn(ITEMS, id) && SECURE_CATS.includes(ITEMS[id].cat);
}

// 身上（背包或安全包）有沒有這種東西（鑰匙放在安全包裡也算帶著）
export function carries(e, id) {
  return (e.inv ?? []).some((s) => s.id === id) || (e.secure ?? []).some((s) => s.id === id);
}

// 放進一個有格數上限的列表（背包、安全包）：能疊的先疊上去，剩下的開新格子。回傳沒放進去的數量
export function addToList(world, list, cap, it) {
  const d = ITEMS[it.id];
  let left = it.n;
  if (d.stack > 1) {
    for (const s of list) {
      if (!sameStack(s, it) || s.n >= d.stack) continue;
      const k = Math.min(d.stack - s.n, left);
      s.n += k;
      left -= k;
      if (left === 0) break;
    }
  }
  let first = true;
  while (left > 0 && list.length < cap) {
    const k = Math.min(d.stack, left);
    if (first && k === it.n) {
      list.push(it);
      return 0;
    }
    list.push({ ...it, uid: world.nextUid++, n: k });
    first = false;
    left -= k;
  }
  it.n = left;
  return left;
}

// 能不能疊在一起：同一種東西
export function sameStack(a, b) {
  return a.id === b.id;
}

// 整理：同一種的疊在一起（疊滿為止，多的空疊拿掉），再照類別、稀有度（高的在前）、價值排好。回傳新的順序
const SORT_CATS = ['weapon', 'melee', 'armor', 'helmet', 'backpack', 'attachment', 'ammo', 'med', 'throw', 'repair', 'key', 'valuable', 'material'];
const SORT_RARITY = ['legendary', 'epic', 'rare', 'uncommon', 'common'];
export function sortItems(list) {
  const out = [];
  const stacks = new Map();
  for (const it of list) {
    const max = ITEMS[it.id].stack ?? 1;
    if (max <= 1) out.push(it);
    else {
      if (!stacks.has(it.id)) stacks.set(it.id, []);
      stacks.get(it.id).push(it);
    }
  }
  for (const [id, group] of stacks) {
    const max = ITEMS[id].stack;
    let total = group.reduce((n, s) => n + s.n, 0);
    for (const s of group) {
      if (total <= 0) break;
      s.n = Math.min(max, total);
      total -= s.n;
      out.push(s);
    }
  }
  const key = (it) => {
    const d = ITEMS[it.id];
    const c = SORT_CATS.indexOf(d.cat);
    return [c < 0 ? 99 : c, SORT_RARITY.indexOf(d.rarity), -d.value, it.id];
  };
  out.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return b.n - a.n;
  });
  return out;
}

// 背包、防彈衣（插袋）多給幾格
export function extraSlots(it) {
  if (!it || !GEAR[it.id]) return 0;
  return GEAR[it.id].slots ?? GEAR[it.id].pouch ?? 0;
}

// pocketBonus：安全屋升級（縫紉桌）加的口袋格數；背包加格子，防彈衣的插袋也加幾格
export function capacity(e) {
  return BASE_SLOTS + (e.pocketBonus || 0) + extraSlots(e.backpack) + extraSlots(e.armor);
}

// 1.16.0 火車模式的天賦「背包」最終升級（搬運工，e.tfin 的 8）：只有材料（cat material：煤袋、木板、零件、砲塔彈藥箱、布、釘子…）佔背包的格子；
//   其他（子彈、藥、武器、手榴彈、背包、背心…）不佔，另外最多 TAL_FINAL.freeBag 疊。沒學的人：每一疊都佔一格（跟以前一樣）
export function bagFree(e, id) {
  return ((e?.tfin ?? 0) & 8) !== 0 && Object.hasOwn(ITEMS, id) && ITEMS[id].cat !== 'material';
}
// 佔了幾格（不佔格的不算）
export function bagUsed(e) {
  let n = 0;
  for (const s of e.inv) if (!bagFree(e, s.id)) n++;
  return n;
}
// 還能多開幾疊這種東西
export function bagSlotsLeft(e, id) {
  if (!bagFree(e, id)) return capacity(e) - bagUsed(e);
  return TAL_FINAL.freeBag - (e.inv.length - bagUsed(e));
}
// 背包還放得下幾個這種東西（同種沒疊滿的空位＋還能開的新疊）
export function bagRoom(e, id) {
  const max = ITEMS[id].stack ?? 1;
  let room = Math.max(0, bagSlotsLeft(e, id)) * max;
  if (max > 1) for (const s of e.inv) if (s.id === id) room += Math.max(0, max - s.n);
  return room;
}
// 一件東西放在背包裡佔幾格（0 或 1）
export function bagCost(e, it) {
  return it && !bagFree(e, it.id) ? 1 : 0;
}

// 放進背包：能疊的先疊上去，剩下的開新格子。回傳沒放進去的數量（0 = 全部放進去了）
export function addItem(world, e, it) {
  const d = ITEMS[it.id];
  let left = it.n;
  if (d.stack > 1) {
    for (const s of e.inv) {
      if (!sameStack(s, it) || s.n >= d.stack) continue;
      const k = Math.min(d.stack - s.n, left);
      s.n += k;
      left -= k;
      if (left === 0) break;
    }
  }
  let first = true;
  while (left > 0 && bagSlotsLeft(e, it.id) > 0) { // 1.16.0 搬運工：不佔格的另外算
    const k = Math.min(d.stack, left);
    if (first && k === it.n) {
      // 整疊放得進去：直接把原本的物品放進背包（保留 uid），它的數量不能再改
      e.inv.push(it);
      return 0;
    }
    e.inv.push({ ...it, uid: world.nextUid++, n: k });
    first = false;
    left -= k;
  }
  it.n = left; // 原本的物品只剩放不進去的部分
  return left;
}

export function ammoCount(e, caliber) {
  if (e.infiniteAmmo) return Infinity;
  let n = 0;
  for (const s of e.inv) if (AMMO[s.id] && AMMO[s.id].caliber === caliber) n += s.n;
  return n;
}

function hasAmmo(e, ammoId) {
  return e.inv.some((s) => s.id === ammoId && s.n > 0);
}

// 換彈要用哪種子彈：原本那種還有就繼續用，沒有就換成背包裡穿甲最高的
export function pickAmmoType(e, caliber, preferred) {
  if (e.infiniteAmmo) return preferred;
  if (preferred && hasAmmo(e, preferred)) return preferred;
  let best = null;
  for (const s of e.inv) {
    const a = AMMO[s.id];
    if (!a || a.caliber !== caliber || s.n <= 0) continue;
    if (!best || a.pen > AMMO[best].pen) best = s.id;
  }
  return best;
}

// 背包裡這個口徑的所有子彈種類（切換子彈用），依穿甲排序
export function ammoTypes(e, caliber) {
  const set = new Set();
  for (const s of e.inv) if (AMMO[s.id] && AMMO[s.id].caliber === caliber && s.n > 0) set.add(s.id);
  return [...set].sort((a, b) => AMMO[a].pen - AMMO[b].pen);
}

// 從背包拿出子彈，回傳實際拿到的數量；空掉的格子會移除
export function takeAmmo(e, ammoId, n) {
  let got = 0;
  for (let i = e.inv.length - 1; i >= 0 && got < n; i--) {
    const s = e.inv[i];
    if (s.id !== ammoId) continue;
    const k = Math.min(s.n, n - got);
    s.n -= k;
    got += k;
    if (s.n === 0) e.inv.splice(i, 1);
  }
  return got;
}

// 這個清單還放得下幾個 id（同一疊沒滿的空位＋空格）
export function roomCount(list, cap, id) {
  const max = ITEMS[id].stack ?? 1;
  let room = Math.max(0, cap - list.length) * max;
  if (max > 1) for (const s of list) if (s.id === id) room += Math.max(0, max - s.n);
  return room;
}

export function findByUid(e, uid) {
  return e.inv.findIndex((s) => s.uid === uid);
}

// 消耗一個（醫療品等），回傳是否成功
export function consumeOne(e, uid) {
  const i = findByUid(e, uid);
  if (i < 0) return false;
  e.inv[i].n -= 1;
  if (e.inv[i].n <= 0) e.inv.splice(i, 1);
  return true;
}
