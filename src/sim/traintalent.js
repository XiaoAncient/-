// 1.0.0 天賦（機務段用里程買的，每個人自己的；data/trainmeta.js）：加入、換站的時候照他帶來的等級設定（world.js 的 addPlayer）
//   生命上限、體力上限、搜箱子的速度（containers.js 的 searchTick）、背包的格數（pocketBonus：inventory.js 的 capacity）
//   連線：mh、sx、pk 本來就在自己的快照裡（加入的人的畫面照房主的算）；搜箱子的進度條照房主送的 searchT
import { PLAYER } from '../config.js';
import { cleanTal, talentStats } from '../data/trainmeta.js';

export function applyTalents(p, tal) {
  p.tal = cleanTal(tal);
  const s = talentStats(p.tal);
  p.maxHp = PLAYER.hp + s.hp;
  p.hp = p.maxHp;
  p.staminaMax = Math.round(PLAYER.staminaMax * s.stam * 100) / 100;
  p.stamina = p.staminaMax;
  p.pocketBonus = s.slots;
  p.searchMul = s.search;
}
