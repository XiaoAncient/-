import { ITEMS } from '../data/items.js';

// 安全屋的倉庫（0.39）：子彈和貴重品（專門拿來賣錢的東西）放在倉庫裡不佔格數；0.60 起醫療品（繃帶、急救包、針劑…）也不佔（素材照佔）。
// 不佔格的東西另外最多放 FREE_STACKS 疊（存檔不會無限變大）；其他東西照倉庫的格數算

export const FREE_CATS = ['ammo', 'valuable', 'med'];
export const FREE_STACKS = 200;

export function isFree(id) {
  return Object.hasOwn(ITEMS, id) && FREE_CATS.includes(ITEMS[id].cat);
}

// 佔了幾格（不佔格的不算）
export function usedSlots(items) {
  let n = 0;
  for (const s of items) if (s && !isFree(s.id)) n++;
  return n;
}

// 不佔格的放了幾疊
export function freeStacks(items) {
  let n = 0;
  for (const s of items) if (s && isFree(s.id)) n++;
  return n;
}

// 倉庫還能多放幾疊這種東西（開新的一疊）
export function slotsLeft(stash, id) {
  return isFree(id) ? FREE_STACKS - freeStacks(stash.items) : (stash.capacity ?? 60) - usedSlots(stash.items);
}

// 倉庫放得下幾個這種東西：同種沒疊滿的空位＋還能開的新疊
export function stashRoom(stash, id) {
  const max = ITEMS[id].stack ?? 1;
  let room = Math.max(0, slotsLeft(stash, id)) * max;
  if (max > 1) for (const s of stash.items) if (s.id === id) room += Math.max(0, max - s.n);
  return room;
}

// 容器還放得下「一件新的」這種東西嗎（倉庫照上面的規則，別的容器照件數）
export function hasRoomFor(c, id, cap) {
  if (c.kind === 'stashbox') return slotsLeft(c, id) > 0;
  return c.items.length < cap;
}
