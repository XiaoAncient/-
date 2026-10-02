import { NOISE } from '../config.js';
import { B } from './tiles.js';
import { circleOverlapsTile } from './collision.js';
import { emitNoise } from './noise.js';
import { ITEMS } from '../data/items.js';

export function openDoor(world, x, y, by) {
  if (world.map.getBlock(x, y) !== B.DOOR) return false;
  world.map.setBlock(x, y, B.DOOR_OPEN);
  emitNoise(world, x + 0.5, y + 0.5, NOISE.door, 'door', by.id);
  return true;
}

export function closeDoor(world, x, y, by) {
  if (world.map.getBlock(x, y) !== B.DOOR_OPEN) return false;
  // 有人（活的）站在門口就關不起來
  for (const e of world.entities) {
    if (!e.dead && circleOverlapsTile(e.x, e.y, e.radius, x, y)) return false;
  }
  world.map.setBlock(x, y, B.DOOR);
  emitNoise(world, x + 0.5, y + 0.5, NOISE.door, 'door', by.id);
  return true;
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

// 開鎖：有鑰匙就打開（之後就是一般的門，大家都能進出）；沒有就告訴他要哪一把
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
  return true;
}
