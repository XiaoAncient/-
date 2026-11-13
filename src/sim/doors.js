import { NOISE } from '../config.js';
import { B } from './tiles.js';
import { circleOverlapsTile } from './collision.js';
import { emitNoise } from './noise.js';
import { ITEMS } from '../data/items.js';

export function openDoor(world, x, y, by) {
  if (world.map.getBlock(x, y) !== B.DOOR) return false;
  world.map.setBlock(x, y, B.DOOR_OPEN);
  doorNoise(world, x, y, by);
  return true;
}

export function closeDoor(world, x, y, by) {
  if (world.map.getBlock(x, y) !== B.DOOR_OPEN) return false;
  // 有人（活的）站在門口就關不起來
  for (const e of world.entities) {
    if (!e.dead && circleOverlapsTile(e.x, e.y, e.radius, x, y)) return false;
  }
  world.map.setBlock(x, y, B.DOOR);
  doorNoise(world, x, y, by);
  return true;
}

// 開門、關門的聲音。0.74 搶劫模式：蹲著慢慢開關很小聲（保全不理會，和蹲著走一樣）
function doorNoise(world, x, y, by) {
  const quiet = Boolean(world.hs) && by?.kind === 'player' && by.crouching;
  const n = emitNoise(world, x + 0.5, y + 0.5, quiet ? NOISE.door * 0.3 : NOISE.door, 'door', by.id);
  if (quiet) n.crouch = true;
}

// 上鎖的門：開哪一扇要哪一把鑰匙（地圖生成時記在 world.locks：格子 → 鎖的名字）
export function lockAt(world, x, y) {
  return world.locks ? world.locks.get(y * world.map.w + x) ?? null : null;
}

// 身上（背包、口袋、安全包）有沒有開這個鎖的鑰匙
export function keyFor(p, lock) {
  if (!lock || !p.inv) return null;
  const fits = (it) => ITEMS[it.id] && ITEMS[it.id].cat === 'key' && ITEMS[it.id].lock === lock;
  return p.inv.find(fits) ?? (p.secure ?? []).find(fits) ?? null;
}

// 鑰匙用一次就沒了（0.51）：從背包或安全包拿掉
export function useUpKey(world, p, key) {
  for (const list of [p.inv, p.secure ?? []]) {
    const i = list.indexOf(key);
    if (i < 0) continue;
    if (key.n > 1) key.n--;
    else list.splice(i, 1);
    world.events.push({ type: 'notice', id: p.id, text: `「${ITEMS[key.id]?.name ?? '鑰匙'}」用掉了` });
    return true;
  }
  return false;
}

// 開鎖：有鑰匙就打開（之後就是一般的門，大家都能進出），鑰匙用掉；沒有就告訴他要哪一把
export function unlockDoor(world, x, y, p) {
  if (world.map.getBlock(x, y) !== B.LOCKED) return false;
  const lock = lockAt(world, x, y);
  const key = keyFor(p, lock);
  if (!key) {
    const need = Object.values(ITEMS).find((d) => d.cat === 'key' && d.lock === lock);
    world.events.push({ type: 'notice', id: p.id, text: need ? `鎖住了，要「${need.name}」` : '鎖住了' });
    return false;
  }
  world.map.setBlock(x, y, B.DOOR_OPEN);
  emitNoise(world, x + 0.5, y + 0.5, NOISE.door, 'door', p.id);
  world.events.push({ type: 'unlock', id: p.id, x: x + 0.5, y: y + 0.5, key: key.id });
  useUpKey(world, p, key);
  return true;
}
