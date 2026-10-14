// 標記（滑鼠中鍵）：點一下標記地點；按住跳出選單，往左「？」、往下「需要支援」、往右「小心」、往上「有好東西」。
// 單人、各自為戰只有自己看得到；合作（包括殭屍模式）整間房的人都看得到。
// 標記只是一個事件（誰、哪一種、在哪裡），不會改變遊戲；畫面在 render/pings.js

export const PING_KINDS = ['spot', 'ask', 'help', 'warn', 'loot'];
// cd：同一個人兩次標記至少隔幾秒（不能洗版）
export const PING = { cd: 0.3 };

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
  world.events.push({ type: 'ping', id: p.id, name: p.name ?? '', k: ping.k, x, y });
}
