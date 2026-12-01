import { lineClear } from './visibility.js';
import { OPAQUE } from './tiles.js';
import { smokeBlocks } from './throwables.js';

// 標記（滑鼠中鍵）：點一下標記地點；按住跳出選單，往左「？」、往下「需要支援」、往右「小心」、往上「有好東西」。
// 單人、各自為戰只有自己看得到；合作（包括殭屍模式）整間房的人都看得到。
// 標記只是一個事件（誰、哪一種、在哪裡），不會改變遊戲；畫面在 render/pings.js
// 0.72 搶劫模式、殭屍模式：點一下的時候準星旁邊有看得到的敵人，就標記這個敵人（全隊隔著牆、小地圖都看得到，MARK.time 秒）

export const PING_KINDS = ['spot', 'ask', 'help', 'warn', 'loot'];
// cd：同一個人兩次標記至少隔幾秒（不能洗版）
export const PING = { cd: 0.3 };
// 標記敵人：準星 pick 格內、range 格以內、看得到的；標記 time 秒
export const MARK = { time: 10, pick: 1.5, range: 24 };

// 別人送來的標記：種類要認得、座標要是數字（範圍等一下照地圖大小限制）
export function cleanPing(v) {
  if (!v || typeof v !== 'object') return null;
  if (typeof v.k !== 'string' || !PING_KINDS.includes(v.k)) return null;
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
  return { k: v.k, x: v.x, y: v.y };
}

export function doPing(world, p, ping) {
  if (!ping) return;
  if (world.time - (p.pingAt ?? -99) < PING.cd) return;
  p.pingAt = world.time;
  const map = world.map;
  const x = Math.max(0, Math.min(map.w, ping.x));
  const y = Math.max(0, Math.min(map.h, ping.y));
  const e = ping.k === 'spot' ? markable(world, p, x, y) : null;
  if (e) {
    // 0.72：標記這個敵人（地上也打一個「小心」）
    e.marked = true;
    e.markUntil = world.time + MARK.time;
    (world.marks ??= new Set()).add(e.id);
    world.events.push({ type: 'ping', id: p.id, name: p.name ?? '', k: 'warn', x: e.x, y: e.y });
    return;
  }
  world.events.push({ type: 'ping', id: p.id, name: p.name ?? '', k: ping.k, x, y });
}

// 準星旁邊、看得到的敵人（搶劫模式：警察、保全；殭屍模式：殭屍）。平民不算；主遊戲不能標記敵人
function markable(world, p, x, y) {
  if (!world.hs && !world.zm) return null;
  let best = null;
  let bd = MARK.pick;
  for (const e of world.entities) {
    if (e.kind !== 'npc' || e.dead || e.civ || e.tpass || e.tally || hidden(e)) continue; // 0.94 火車模式的乘客不是敵人（1.39.1 審查：來幫忙的盟友也不是）
    const d = Math.hypot(e.x - x, e.y - y);
    if (d >= bd || Math.hypot(e.x - p.x, e.y - p.y) > MARK.range || !lineClear(world.map, OPAQUE, p.x, p.y, e.x, e.y) || smokeBlocks(world, p.x, p.y, e.x, e.y)) continue;
    bd = d;
    best = e;
  }
  return best;
}

// 隱形屍、在霧裡消失的 Boss：標記不了（標記了之後隱形、消失也拿掉）
const hidden = (e) => Boolean(e.cloaked) || e.vanish > 0;

// 時間到了、死了、隱形了：拿掉標記（每一步）
export function tickMarks(world) {
  if (!world.marks?.size) return;
  for (const id of world.marks) {
    const e = world.byId.get(id);
    if (e && !e.dead && !hidden(e) && world.time < e.markUntil) continue;
    if (e) e.marked = false;
    world.marks.delete(id);
  }
}
