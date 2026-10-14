import { ENEMIES } from '../data/enemies.js';
import { linesOf } from '../data/voices.js';
import { hash2 } from './rng.js';

// 敵人說話（0.40）：送一個 say 事件（誰、哪一種話、第幾句），畫面跳字、音效合成一段像講話的聲音。
// 不影響遊戲（不會引來別人：會引人的叫聲還是原本的 shout、bark 這些聲音）；不用遊戲的亂數（原本的東西不會變）。
// 殭屍模式不說話（一大群殭屍頭上跳字太亂）

export const SAY = { cd: 3.5, hurtCd: 2, hurtChance: 0.6 };
const FORCE = new Set(['die', 'frag', 'flash', 'molotov']); // 這幾句不管剛剛有沒有說過話都說

// chance：這一次說的機率（照誰、什麼時候算，不用遊戲的亂數）
export function say(world, e, key, chance = 1) {
  if (!e || e.kind !== 'npc' || world.zm || e.horde) return false;
  const def = ENEMIES[e.type];
  if (!def) return false;
  const list = linesOf(e.type, key, def.beast === true);
  if (!list) return false;
  const roll = hash2(e.id, world.tick, key.length * 131 + key.charCodeAt(0));
  if (chance < 1 && roll >= chance) return false;
  if (key === 'hurt') {
    if (world.time - (e.hurtSayAt ?? -99) < SAY.hurtCd) return false;
    e.hurtSayAt = world.time;
  } else if (!FORCE.has(key) && world.time - (e.sayAt ?? -99) < SAY.cd) return false;
  e.sayAt = world.time;
  const v = Math.floor(hash2(world.tick, e.id, 77) * list.length);
  world.events.push({ type: 'say', id: e.id, kind: e.type, line: key, v, x: e.x, y: e.y });
  return true;
}
