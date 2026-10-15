import { ITEMS } from '../data/items.js';
import { UPGRADES, cleanUpgrades, perksOf, upgradeBonus, MEDBAY_REPAIR } from '../data/upgrades.js';
import { PLAYER } from '../config.js';
import { countMaterial, takeMaterial } from './bench.js';
import { stashSlots } from './profile.js';

// 安全屋升級（工作檯的「升級」分頁）。數值在 data/upgrades.js。
// 安全屋是這台電腦自己跑的：直接改存檔的等級，再把新的能力套到安全屋裡的自己身上。

// 下一級要花多少（已經最高級就是 null）
export function nextLevel(profile, key) {
  const lv = cleanUpgrades(profile.upgrades)[key];
  return UPGRADES[key].levels[lv] ?? null;
}

// 升級：回傳提示文字（成功是 null）
export function buyUpgrade(world, profile, key) {
  if (!Object.hasOwn(UPGRADES, key)) return '沒有這個升級';
  const p = world.player;
  const stash = world.stash;
  const next = nextLevel(profile, key);
  if (!next) return '已經是最高級了';
  if (profile.money < next.money) return '錢不夠';
  for (const [id, n] of Object.entries(next.mats)) {
    if (countMaterial(p, stash, id) < n) return `${ITEMS[id].name}不夠`;
  }
  profile.money -= next.money;
  for (const [id, n] of Object.entries(next.mats)) takeMaterial(p, stash, id, n);
  profile.upgrades = cleanUpgrades(profile.upgrades);
  profile.upgrades[key]++;
  applyUpgrades(world, profile);
  return null;
}

// 把升級後的能力套到安全屋裡：口袋、體力、生命（補滿）、倉庫格數
export function applyUpgrades(world, profile) {
  const p = world.player;
  const perks = perksOf(profile.upgrades);
  p.pocketBonus = perks.pockets;
  p.secureBonus = perks.secure;
  p.staminaMax = PLAYER.staminaMax + perks.stamina;
  p.staminaRegenMul = 1 + perks.staminaRegen;
  p.stamina = p.staminaMax;
  p.maxHp = PLAYER.hp + perks.health;
  p.hp = p.maxHp;
  if (world.stash) world.stash.capacity = stashSlots(profile);
}

// 醫療站：撤離成功時，存檔裡身上（裝備欄、背包）的防彈衣、頭盔修一部分。回傳總共修了幾點
export function medbayRepair(profile) {
  const pct = MEDBAY_REPAIR[upgradeBonus(profile.upgrades, 'medbay')] ?? 0;
  if (pct <= 0) return 0;
  const L = profile.loadout;
  let fixed = 0;
  for (const d of [L.armor, L.helmet, ...L.inv]) {
    if (!d || (ITEMS[d.id]?.cat !== 'armor' && ITEMS[d.id]?.cat !== 'helmet') || !(d.max > 0) || !(d.dur < d.max)) continue;
    const add = Math.min(d.max - d.dur, Math.ceil(d.max * pct));
    d.dur = Math.round((d.dur + add) * 10) / 10;
    fixed += add;
  }
  return Math.round(fixed);
}
