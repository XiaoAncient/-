import { ITEMS, WEAPONS, AMMO, GEAR } from '../data/items.js';
import { cleanAffixes } from '../data/affixes.js';
import { cleanAttachments } from '../data/attachments.js';
import { weaponStats } from './stats.js';
import { makeItem, BASE_SLOTS, SECURE_BASE, SECURE_MAX, SECURE_CATS } from './inventory.js';

// 帶進這一局的裝備（純資料，可以存檔、可以從網路送過來）：
//   { weapons: [槍, 槍], melee, armor, helmet, backpack, inv: [...], secure: [...]（安全包） }
//   每件是 { id, n?, mag?, ammoId?, dur?, max? }
// 區網連線時這份資料是別人的電腦送來的，所以一律先用 sanitizeLoadout 檢查：
// 不認得的物品丟掉、數量和耐久限制在合理範圍、放錯欄位的丟掉。不會因為資料壞掉而出錯。

// 1.49.0 試玩：衝鋒槍的 60 發換成穿甲彈（之前一次打 3 個拾荒者只贏 30%、近距離打傭兵 13～17%；穿甲彈 47%、57～73%）
// 起始裝備（新存檔、測試用；剛起步的拾荒者等級）。平常帶進一局的是存檔裡的裝備
export const STARTER_LOADOUT = {
  weapons: [{ id: 'smg_worn' }, { id: 'pistol_old' }],
  melee: { id: 'melee_knife' },
  armor: { id: 'armor_cloth' },
  helmet: null,
  backpack: { id: 'bag_small' },
  inv: [{ id: 'ammo_9mm_ap', n: 60 }, { id: 'ammo_9mm', n: 20 }, { id: 'med_bandage', n: 2 }, { id: 'med_firstaid', n: 1 }],
  secure: [],
};

const MAX_INV = 64; // 不管背包多大，最多看前面幾件（防止超大的資料）

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function int(v, lo, hi, dflt) {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : dflt;
}

// 一件物品：id 要存在（不能是 __proto__ 之類的），cats 是這個欄位允許的類別（存檔的倉庫也用這個檢查）
export function cleanItem(raw, cats) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !Object.hasOwn(ITEMS, raw.id)) return null;
  const d = ITEMS[raw.id];
  if (d.zombieOnly) return null; // 殭屍模式專用的（霧光槍…）帶不出殭屍模式
  if (cats && !cats.includes(d.cat)) return null;
  const it = { id: raw.id, n: int(raw.n, 1, d.stack ?? 1, 1) };
  if (typeof raw.ins === 'string' && /^[\w-]{1,32}$/.test(raw.ins) && !(d.stack > 1)) it.ins = raw.ins; // 保了險（這一局）
  const aff = cleanAffixes(raw.aff, d.cat, d.rarity, raw.id);
  if (aff) it.aff = aff;
  if (d.cat === 'weapon') {
    // 配件：要在算彈匣大小之前（加長彈匣的子彈才不會被砍掉）
    const att = cleanAttachments(raw.att, raw.id);
    if (att) it.att = att;
    const w = weaponStats(it); // 擴充彈匣的詞條、加長彈匣：彈匣比較大
    it.n = 1;
    it.mag = int(raw.mag, 0, w.mag, w.mag);
    const ammo = typeof raw.ammoId === 'string' && Object.hasOwn(AMMO, raw.ammoId) ? AMMO[raw.ammoId] : null;
    if (ammo && ammo.caliber === w.caliber) it.ammoId = raw.ammoId;
  }
  if (d.cat === 'armor' || d.cat === 'helmet') {
    const full = GEAR[raw.id].dur;
    it.max = int(raw.max, 1, full, full); // 野外修補過的最大耐久會比較低
    it.dur = Number.isFinite(raw.dur) ? Math.max(0, Math.min(it.max, Math.round(raw.dur * 10) / 10)) : it.max;
    const att = d.cat === 'helmet' ? cleanAttachments(raw.att, raw.id) : undefined; // 頭盔的配件（0.60）
    if (att) it.att = att;
  }
  return it;
}

// pocketBonus：安全屋升級加的口袋格數（背包裡能放幾件）；secureBonus：安全包多幾格
export function sanitizeLoadout(raw, pocketBonus = 0, secureBonus = 0) {
  const r = isObj(raw) ? raw : {};
  const weapons = Array.isArray(r.weapons) ? r.weapons.slice(0, 2) : [];
  const out = {
    weapons: [cleanItem(weapons[0], ['weapon']), cleanItem(weapons[1], ['weapon'])],
    melee: cleanItem(r.melee, ['melee']),
    armor: cleanItem(r.armor, ['armor']),
    helmet: cleanItem(r.helmet, ['helmet']),
    backpack: cleanItem(r.backpack, ['backpack']),
    inv: [],
  };
  const cap = BASE_SLOTS + (Number.isInteger(pocketBonus) ? Math.max(0, Math.min(20, pocketBonus)) : 0) + (out.backpack ? GEAR[out.backpack.id].slots : 0) + (out.armor ? GEAR[out.armor.id].pouch ?? 0 : 0);
  const inv = Array.isArray(r.inv) ? r.inv.slice(0, MAX_INV) : [];
  for (const raw2 of inv) {
    if (out.inv.length >= cap) break;
    const it = cleanItem(raw2);
    if (it) out.inv.push(it);
  }
  // 安全包：只放得下小東西，格數照升級
  const secCap = Math.min(SECURE_MAX, SECURE_BASE + (Number.isInteger(secureBonus) ? Math.max(0, secureBonus) : 0));
  out.secure = [];
  for (const raw2 of Array.isArray(r.secure) ? r.secure.slice(0, SECURE_MAX * 2) : []) {
    if (out.secure.length >= secCap) break;
    const it = cleanItem(raw2, SECURE_CATS);
    if (it) out.secure.push(it);
  }
  // 保險最多 5 件（保險顧問最高級；多的拿掉）；安全包裡的不用保
  let ins = 0;
  for (const it of [...out.weapons, out.melee, out.armor, out.helmet, out.backpack, ...out.inv]) if (it && it.ins && ++ins > 5) delete it.ins;
  for (const it of out.secure) delete it.ins;
  return out;
}

// 檢查過的資料 → 遊戲裡的物品（每件都有新的 uid）
export function buildLoadout(world, data) {
  const make = (d) => {
    if (!d) return null;
    const it = makeItem(world, d.id, d.n);
    if (d.mag !== undefined) it.mag = d.mag;
    if (d.ammoId) it.ammoId = d.ammoId;
    if (d.max !== undefined) it.max = d.max;
    if (d.dur !== undefined) it.dur = d.dur;
    if (d.aff) it.aff = d.aff.map((a) => ({ ...a }));
    if (d.att) it.att = { ...d.att };
    if (d.ins) it.ins = d.ins;
    return it;
  };
  return {
    weapons: [make(data.weapons[0]), make(data.weapons[1])],
    melee: make(data.melee),
    armor: make(data.armor),
    helmet: make(data.helmet),
    backpack: make(data.backpack),
    inv: data.inv.map(make),
    secure: (data.secure ?? []).map(make),
  };
}

// 遊戲裡的物品 → 純資料（撤離後存進倉庫、送回給玩家用）
export function dumpLoadout(p) {
  const dump = (it) => {
    if (!it) return null;
    const d = { id: it.id, n: it.n };
    if (it.mag !== undefined) d.mag = it.mag;
    if (it.ammoId) d.ammoId = it.ammoId;
    if (it.max !== undefined) d.max = it.max;
    if (it.dur !== undefined) d.dur = Math.round(it.dur * 10) / 10;
    if (it.aff && it.aff.length) d.aff = it.aff.map((a) => ({ k: a.k, t: a.t }));
    if (it.att && Object.keys(it.att).length) d.att = { ...it.att };
    if (it.ins) d.ins = it.ins;
    return d;
  };
  return {
    weapons: [dump(p.weapons[0]), dump(p.weapons[1])],
    melee: dump(p.melee),
    armor: dump(p.armor),
    helmet: dump(p.helmet),
    backpack: dump(p.backpack),
    inv: p.inv.map(dump),
    secure: (p.secure ?? []).map(dump),
  };
}
