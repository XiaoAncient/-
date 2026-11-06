import { attValue } from '../data/attachments.js';
import { ITEMS, AMMO, GEAR, WEAPONS } from '../data/items.js';
import { Rng } from './rng.js';
import { makeItem, addItem, capacity, sameStack } from './inventory.js';
import { putInStash } from './containers.js';
import { isFree, slotsLeft } from './stash.js';

// 安全屋的商人：收購、販賣。貨架每次從一局回來就換一批。
//   收購：貴重品、素材照原價收（這是主要收入）；其他東西收大約 45%；護甲越破越不值錢
//   販賣：價格是原價 × 加價倍率；三階子彈很貴，而且只有少量、不一定有貨

export const SELL_RATE = { valuable: 1, material: 1, default: 0.45 };

// 貨架上可能出現的東西：chance 有貨的機率、n 數量範圍（子彈是發數）、markup 加價倍率
export const STOCK_TABLE = [
  // 普通子彈：一定有、很多
  ...['ammo_9mm', 'ammo_45', 'ammo_12g'].map((id) => ({ id, chance: 1, n: [60, 120], markup: 1.6 })),
  ...['ammo_556', 'ammo_762'].map((id) => ({ id, chance: 0.9, n: [40, 90], markup: 1.6 })),
  { id: 'ammo_308', chance: 0.6, n: [10, 25], markup: 1.8 },
  { id: 'ammo_bolt', chance: 0.6, n: [10, 20], markup: 1.8 },
  // 穿甲彈：常常有，數量普通
  ...['ammo_9mm_ap', 'ammo_45_ap', 'ammo_12g_ap', 'ammo_556_ap', 'ammo_762_ap'].map((id) => ({ id, chance: 0.6, n: [20, 40], markup: 2 })),
  { id: 'ammo_308_ap', chance: 0.4, n: [5, 12], markup: 2.2 },
  { id: 'ammo_bolt_ap', chance: 0.4, n: [5, 10], markup: 2.2 },
  // 高穿甲彈：很貴、很少，而且不一定有
  ...['ammo_9mm_hap', 'ammo_45_hap', 'ammo_12g_hap', 'ammo_556_hap', 'ammo_762_hap'].map((id) => ({ id, chance: 0.35, n: [5, 15], markup: 3 })),
  { id: 'ammo_308_hap', chance: 0.2, n: [2, 5], markup: 3.5 },
  // 醫療、修理
  { id: 'med_bandage', chance: 1, n: [5, 10], markup: 1.5 },
  { id: 'med_regen', chance: 0.75, n: [1, 2], markup: 1.6 },
  { id: 'med_firstaid', chance: 0.8, n: [2, 4], markup: 1.6 },
  { id: 'med_military', chance: 0.4, n: [1, 2], markup: 2.2 },
  { id: 'repair_armor', chance: 0.7, n: [1, 3], markup: 1.8 },
  { id: 'repair_helmet', chance: 0.6, n: [1, 3], markup: 1.8 },
  { id: 'repair_armor_mil', chance: 0.3, n: [1, 1], markup: 2.4 },
  { id: 'med_energy', chance: 0.7, n: [2, 4], markup: 1.6 },
  { id: 'med_adrenaline', chance: 0.3, n: [1, 2], markup: 2.2 },
  // 投擲物
  { id: 'throw_smoke', chance: 0.5, n: [1, 3], markup: 1.8 },
  { id: 'throw_frag', chance: 0.3, n: [1, 2], markup: 2.2 },
  // 武器：便宜的一定有，好一點的偶爾有
  { id: 'pistol_old', chance: 1, n: [1, 2], markup: 1.5 },
  { id: 'shotgun_double', chance: 0.8, n: [1, 2], markup: 1.5 },
  { id: 'pistol_service', chance: 0.6, n: [1, 1], markup: 1.8 },
  { id: 'smg_worn', chance: 0.6, n: [1, 1], markup: 1.8 },
  { id: 'pistol_revolver', chance: 0.5, n: [1, 1], markup: 1.8 },
  { id: 'rifle_carbine', chance: 0.4, n: [1, 1], markup: 2 },
  { id: 'smg_45', chance: 0.4, n: [1, 1], markup: 2 },
  { id: 'pistol_silenced', chance: 0.1, n: [1, 1], markup: 2.5 },
  { id: 'sniper_single', chance: 0.3, n: [1, 1], markup: 2 },
  { id: 'melee_machete', chance: 0.4, n: [1, 1], markup: 1.8 },
  // 護甲、背包
  { id: 'armor_cloth', chance: 1, n: [1, 2], markup: 1.5 },
  { id: 'armor_police', chance: 0.6, n: [1, 1], markup: 1.8 },
  { id: 'armor_military', chance: 0.25, n: [1, 1], markup: 2.4 },
  { id: 'helmet_hard', chance: 1, n: [1, 2], markup: 1.5 },
  { id: 'helmet_police', chance: 0.5, n: [1, 1], markup: 1.8 },
  { id: 'bag_small', chance: 1, n: [1, 1], markup: 1.5 },
  { id: 'bag_hiking', chance: 0.5, n: [1, 1], markup: 1.8 },
  // 鑰匙：偶爾有，很貴
  { id: 'key_radar', chance: 0.2, n: [1, 1], markup: 1.8 },
  { id: 'key_bunker', chance: 0.2, n: [1, 1], markup: 1.8 },
  { id: 'key_sanatorium', chance: 0.2, n: [1, 1], markup: 1.8 },
  { id: 'key_magazine', chance: 0.2, n: [1, 1], markup: 1.8 },
  { id: 'key_tunnel', chance: 0.35, n: [1, 1], markup: 1.6 },
  // 夾板一定有（骨折要好治）；鎮痛針、閃光彈、汽油彈偶爾有（放在最後面：原本的貨擲出來的結果不變）
  { id: 'med_splint', chance: 1, n: [3, 6], markup: 1.3 },
  { id: 'med_morphine', chance: 0.6, n: [1, 2], markup: 1.5 },
  { id: 'throw_flash', chance: 0.5, n: [1, 2], markup: 1.7 },
  { id: 'throw_molotov', chance: 0.5, n: [1, 2], markup: 1.7 },
  // 武器配件：只賣普通的（進階的要自己找或做）
  { id: 'att_grip', chance: 0.6, n: [1, 2], markup: 1.4 },
  { id: 'att_light', chance: 0.5, n: [1, 1], markup: 1.4 },
  { id: 'att_reddot', chance: 0.35, n: [1, 1], markup: 1.5 },
  { id: 'att_brake', chance: 0.25, n: [1, 1], markup: 1.6 },
  // 0.25：新款 .45 手槍、警用霰彈槍偶爾有；40mm 榴彈偶爾有（做不出來）。放在最後面：原本的貨擲出來的結果不變
  { id: 'pistol_45', chance: 0.35, n: [1, 1], markup: 1.8 },
  { id: 'shotgun_police', chance: 0.2, n: [1, 1], markup: 2.2 },
  { id: 'ammo_40mm', chance: 0.3, n: [3, 8], markup: 2.5 },
  // 0.28：市區的鑰匙（機房鑰匙不賣）
  { id: 'key_armory', chance: 0.2, n: [1, 1], markup: 1.8 },
  { id: 'key_pharmacy', chance: 0.2, n: [1, 1], markup: 1.8 },
  { id: 'key_subway', chance: 0.3, n: [1, 1], markup: 1.6 },
  // 0.39：做醫療品的布、醫用酒精（放在最後面：原本的貨擲出來的結果不變）
  { id: 'loot_cloth', chance: 0.8, n: [3, 8], markup: 1.5 },
  { id: 'loot_alcohol', chance: 0.5, n: [1, 3], markup: 1.6 },
  // 0.60：頭盔的頭燈（下水道要用；放在最後面：原本的貨擲出來的結果不變）
  { id: 'att_headlamp', chance: 0.5, n: [1, 1], markup: 1.4 },
];

// 免費補給：每一局可以在商人那裡領一次：老舊手槍、16 發 9mm（8 發裝在彈匣裡）、3 個繃帶、1 個夾板。送的就是一般的東西（能賣、能疊）。
// 領了之後，要打完一局「有算」的才會再送：被打死、從撤離點撤離，或待滿 3 分鐘。
// 不然「領了 → 空手出發馬上放棄 → 再領」可以一直刷錢（一份賣 298 元；3 分鐘一份比正常打一局賺得少很多）
export const AID = { gun: 'pistol_old', ammo: 'ammo_9mm', rounds: 16, med: 'med_bandage', meds: 3, splint: 'med_splint', splints: 1 };
export const AID_TEXT = '老舊手槍、16 發 9mm、3 個繃帶、1 個夾板';
export const AID_MIN_RAID = 180; // 放棄、斷線、房主提早結束：要待滿這麼多秒才算

// 現在可不可以領
export function aidReady(profile) {
  return profile.aidOk === true;
}

// 一局結束：died 被打死、extracted 從撤離點撤離（房主結束這一局不算）、seconds 這一局待了幾秒。
// 還沒領的不會因為這一局不算就沒了
export function aidAfterRaid(profile, { died = false, extracted = false, seconds = 0 } = {}) {
  if (died || extracted || seconds >= AID_MIN_RAID) profile.aidOk = true;
}

// 領補給：放進背包，放不下的放倉庫。回傳提示文字（成功是 null）
export function claimAid(world, profile) {
  const p = world.player;
  const stash = world.stash;
  if (!aidReady(profile)) return '補給已經領過了。打完下一局（被打死、撤離，或待滿 3 分鐘）再來領';
  const mag = Math.min(WEAPONS[AID.gun].mag, AID.rounds);
  const gun = makeItem(world, AID.gun, 1);
  gun.mag = mag;
  gun.ammoId = AID.ammo;
  const items = [gun, makeItem(world, AID.ammo, AID.rounds - mag), makeItem(world, AID.med, AID.meds), makeItem(world, AID.splint, AID.splints)];
  // 背包的空格＋倉庫的空格（子彈、醫療品不佔倉庫的格數，另外算）。佔格的先放（先放背包，背包滿了放倉庫），不佔格的最後放
  items.sort((a, b) => isFree(a.id) - isFree(b.id));
  const bag = Math.max(0, capacity(p) - p.inv.length);
  const slotN = items.filter((it) => !isFree(it.id)).length;
  const box = stash ? Math.max(0, slotsLeft(stash, AID.gun)) : 0; // 倉庫的一般格子（用會佔格的槍算；0.60 起醫療品不佔格）
  const boxFree = stash ? Math.max(0, slotsLeft(stash, AID.ammo)) : 0;
  // 佔格的：背包的空格＋倉庫的空格；不佔格的（子彈、繃帶、夾板）：佔格的放完之後背包剩下的空格＋倉庫不佔格的空位
  if (slotN > bag + box || items.length - slotN > Math.max(0, bag - slotN) + boxFree) return '背包和倉庫都滿了';
  for (const it of items) if (addItem(world, p, it) > 0) putInStash(stash, it);
  if (stash) stash.revealed = stash.items.length;
  profile.aidOk = false;
  return null;
}

// 商人賣最便宜的那把槍要多少錢
export function aidLimit() {
  const s = STOCK_TABLE.find((x) => x.id === AID.gun);
  return Math.ceil(ITEMS[AID.gun].value * (s ? s.markup : 1.5));
}

// 一次買幾個：子彈一次買一包（最多 20 發）、其他一次一個
export function buyPack(id) {
  return AMMO[id] ? Math.min(20, ITEMS[id].stack) : 1;
}

// 賣給商人能拿多少錢（整疊）
export function sellPrice(it) {
  const d = ITEMS[it.id];
  let v = d.value * (it.n || 1);
  if ((d.cat === 'armor' || d.cat === 'helmet') && it.max) v *= Math.max(0.1, it.dur / GEAR[it.id].dur);
  // 詞條：每一階多 12%
  if (it.aff) v *= 1 + 0.12 * it.aff.reduce((sum, a) => sum + a.t, 0);
  v += attValue(it); // 槍上的配件一起賣
  if (d.cat === 'weapon' && it.mag) v += (AMMO[it.ammoId]?.value ?? 0) * it.mag; // 彈匣裡的子彈也算錢
  return Math.max(1, Math.floor(v * (SELL_RATE[d.cat] ?? SELL_RATE.default)));
}

// 換一批貨（seed 決定，同一個存檔同一次回來結果一樣）
export function rollStock(seed) {
  const rng = new Rng(seed >>> 0);
  const stock = [];
  for (const s of STOCK_TABLE) {
    if (!rng.chance(s.chance)) continue;
    const n = rng.int(s.n[0], s.n[1]);
    stock.push({ id: s.id, n, price: Math.ceil(ITEMS[s.id].value * s.markup) });
  }
  return stock;
}

// 從一局回來：沒有貨架、或是又打了新的一局，就換一批貨
export function refreshTrader(profile) {
  if (!profile.trader || profile.trader.raids !== profile.stats.raids) {
    profile.trader = { stock: rollStock(0x7ade + profile.stats.raids * 7919 + profile.stats.extracts * 31), raids: profile.stats.raids };
  }
  return profile.trader;
}

// 買：錢夠、貨架上有、放得下（先放背包，背包滿了放倉庫）才買得到。回傳提示文字（成功是 null）
export function buy(world, p, stash, profile, index) {
  const entry = profile.trader?.stock[index];
  if (!entry || entry.n <= 0) return '賣完了';
  const qty = Math.min(buyPack(entry.id), entry.n);
  const cost = entry.price * qty;
  if (profile.money < cost) return '錢不夠';
  const it = makeItem(world, entry.id, qty);
  it.n = qty;
  if (ITEMS[entry.id].cat === 'weapon') it.mag = 0; // 買來的槍彈匣是空的
  const left = addItem(world, p, it);
  if (left > 0) {
    // 背包放不下的部分放倉庫
    if (!stash || slotsLeft(stash, entry.id) <= 0) {
      // 退掉放進背包的那部分
      takeBack(p, it, qty - left);
      return '背包和倉庫都滿了';
    }
    const rest = makeItem(world, entry.id, left);
    rest.n = left;
    if (ITEMS[entry.id].cat === 'weapon') rest.mag = 0;
    stash.items.push(rest);
    stash.revealed = stash.items.length;
  }
  profile.money -= cost;
  entry.n -= qty;
  return null;
}

// 把剛剛放進背包的東西拿回來（買不成的時候）
function takeBack(p, it, n) {
  let need = n;
  for (let i = p.inv.length - 1; i >= 0 && need > 0; i--) {
    const s = p.inv[i];
    if (!sameStack(s, it)) continue;
    const k = Math.min(s.n, need);
    s.n -= k;
    need -= k;
    if (s.n <= 0) p.inv.splice(i, 1);
  }
}

// 賣：背包或倉庫裡的東西（身上裝備的要先卸下來）。回傳賣到的錢，失敗回傳 0
export function sell(p, stash, profile, uid) {
  for (const list of [p.inv, stash ? stash.items : []]) {
    const i = list.findIndex((s) => s.uid === uid);
    if (i < 0) continue;
    const got = sellPrice(list[i]);
    list.splice(i, 1);
    if (stash && list === stash.items) stash.revealed = stash.items.length;
    profile.money += got;
    return got;
  }
  return 0;
}

export { capacity };
