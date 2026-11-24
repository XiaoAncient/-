// 1.0.0 天賦（機務段用里程買的，每個人自己的；data/trainmeta.js）：加入、換站的時候照他帶來的等級設定（world.js 的 addPlayer）
//   生命上限、體力上限、搜箱子的速度（containers.js 的 searchTick）、背包的格數（pocketBonus：inventory.js 的 capacity）
//   連線：mh、sx、pk 本來就在自己的快照裡（加入的人的畫面照房主的算）；搜箱子的進度條照房主送的 searchT
//   1.16.0 最終升級（p.tfin，talentStats 的 fin）：自癒（talentTick）、越打越有力（talentKill）、眼尖（containers.js 的 searchTick、畫面的空箱子）、搬運工（inventory.js 的 bagFree）
import { PLAYER } from '../config.js';
import { cleanTal, talentStats, TALENTS, TAL_FINAL } from '../data/trainmeta.js';

// 學了這個最終升級沒有（id：hp、stam、loot、bag）
export function hasFinal(p, id) {
  return Boolean(p) && ((p.tfin ?? 0) & TALENTS[id].bit) !== 0;
}

export function applyTalents(p, tal) {
  p.tal = cleanTal(tal);
  const s = talentStats(p.tal);
  p.maxHp = PLAYER.hp + s.hp;
  p.hp = p.maxHp;
  p.staminaMax = Math.round(PLAYER.staminaMax * s.stam * 100) / 100;
  p.stamina = p.staminaMax;
  p.pocketBonus = s.slots;
  p.searchMul = s.search;
  p.tfin = s.fin; // 1.16.0 最終升級
  p.regenT = 0;
}

// 1.16.0 自癒（火車模式每一步，zombies.js 的 tick）：沒在流血、倒地，wait 秒沒被打，每 every 秒回 hp 生命（回到滿）
export function talentTick(world, dt) {
  const R = TAL_FINAL.regen;
  for (const p of world.players) {
    if (!hasFinal(p, 'hp')) continue;
    if (p.dead || p.downed || p.result || p.bleeding || p.hp >= p.maxHp || world.time - (p.lastHitTime ?? -1e9) < R.wait) {
      p.regenT = 0;
      continue;
    }
    p.regenT = (p.regenT ?? 0) + dt;
    if (p.regenT >= R.every) {
      p.regenT -= R.every;
      p.hp = Math.min(p.maxHp, p.hp + R.hp);
    }
  }
}

// 1.16.0 越打越有力：打死一隻殭屍（自己打死的，砲塔的不算），體力回上限的 TAL_FINAL.stam
export function talentKill(p) {
  if (!hasFinal(p, 'stam') || p.dead || p.result) return;
  const max = p.staminaMax ?? PLAYER.staminaMax;
  p.stamina = Math.min(max, (p.stamina ?? 0) + max * TAL_FINAL.stam);
  if (p.stamina >= PLAYER.staminaMinToSprint) p.exhausted = false;
}
