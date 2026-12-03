import { ITEMS, REMOVED_ITEMS, MEDS } from '../data/items.js';
import { STARTER_LOADOUT, sanitizeLoadout, cleanItem, buildLoadout, dumpLoadout } from './loadout.js';
import { makeItem } from './inventory.js';
import { cleanUpgrades, upgradeBonus } from '../data/upgrades.js';
import { isFree, FREE_STACKS } from './stash.js';
import { cleanHeistSave } from '../data/heist.js';
import { cleanTal, cleanLocos, cleanFog, cleanUps, cleanBps } from '../data/trainmeta.js';

// 玩家的存檔（純資料，存在每個人自己電腦的「文件\霧嵐林場\存檔」）：
//   money 錢、stash 倉庫、loadout 身上的裝備、stats 戰績、trader 商人的貨、inRaid 是不是在一局裡、upgrades 安全屋升級的等級
//
// 規則（之後更新也要遵守，存檔才不會壞）：
//   - 存檔只記物品編號、數量、耐久、錢，不記傷害、價格這些數值（調平衡不影響舊存檔）
//   - 物品編號永遠不改、不重複使用；真的刪掉的物品寫在 REMOVED_ITEMS，讀檔時換成等值的錢
//   - 格式有變動：SAVE_VERSION 加一，在 MIGRATIONS 寫一段轉換（每個舊版本都要轉得過來，測試會檢查）
//   - 讀檔一律經過 sanitizeProfile：存檔被改壞、亂改也不會讓遊戲出錯

export const SAVE_VERSION = 1;

// 靶子能穿的防彈衣（照等級排）：沒有、1～6 級
export const RANGE_ARMORS = [null, ...Object.keys(ITEMS).filter((id) => ITEMS[id].cat === 'armor' && !ITEMS[id].zombieOnly).sort((a, b) => ITEMS[a].cls - ITEMS[b].cls)];
// 0.61 拿掉了「靶場升級」（靶場直接有每一級的假人）：蓋過的存檔讀進來時退錢
export const RANGE_REFUND = 3000;
export const START_MONEY = 1500;
export const STASH_SLOTS = 60; // 倉庫格數（安全屋升級「倉庫擴建」會再加）
const MAX_STASH = 200;

// 這個存檔的倉庫有幾格
export function stashSlots(profile) {
  return STASH_SLOTS + upgradeBonus(profile.upgrades, 'stash');
}
const MAX_MONEY = 1e9;

// 舊版本 → 新版本的轉換：MIGRATIONS[n] 把第 n 版轉成第 n+1 版
export const MIGRATIONS = {
  // 第 0 版：還沒有存檔系統的時候（只會出現在測試裡），直接當成新存檔
  0: () => newProfile(),
};

export function newProfile() {
  return {
    version: SAVE_VERSION,
    money: START_MONEY,
    stash: [{ id: 'ammo_9mm', n: 60 }, { id: 'med_bandage', n: 3 }, { id: 'loot_tape', n: 1 }],
    loadout: JSON.parse(JSON.stringify(STARTER_LOADOUT)),
    stats: { raids: 0, extracts: 0, deaths: 0, kills: 0 },
    trader: null,
    inRaid: false,
    upgrades: cleanUpgrades(null),
    aidOk: true, // 免費補給：現在可以領（領了就變 false，打完一局「有算」的才又變 true）
    quickbar: [...DEFAULT_QUICKBAR], // 快捷欄 4～8：每格放一種醫療用品（id），沒放是 null
    nextSeed: 0, // 下一局單人的種子（0 是還沒擲）：先擲好，情報桌才能在出發前說哪些撤離點會開
    insured: [], // 這一局保了險的東西（出發時的樣子）
    insReturn: [], // 保險送回來、還沒領的東西（到商人那裡領）
    heist: cleanHeistSave(null), // 搶劫模式（0.64）：贓款、武器庫買過的、選的裝備和職業、紀錄（和主遊戲的錢分開）
    train: cleanTrainSave(null), // 0.96 火車模式：里程（之後機務段用）、跑了幾趟、通關幾次
  };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const int = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);

// 刪掉的物品：換成等值的錢
function refund(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string' || Object.hasOwn(ITEMS, raw.id) || !Object.hasOwn(REMOVED_ITEMS, raw.id)) return 0;
  return REMOVED_ITEMS[raw.id] * int(raw.n, 1, 9999, 1);
}

export function sanitizeProfile(raw) {
  let r = isObj(raw) ? raw : null;
  if (!r) return newProfile();
  // 版本轉換：比現在新的存檔（用舊版遊戲打開新存檔）不轉換，盡量照讀
  let v = int(r.version, 0, SAVE_VERSION, 0);
  while (v < SAVE_VERSION) {
    r = MIGRATIONS[v](r);
    v++;
  }
  let money = int(r.money, 0, MAX_MONEY, START_MONEY);
  if (isObj(r.upgrades) && Number.isInteger(r.upgrades.range) && r.upgrades.range >= 1) money = Math.min(MAX_MONEY, money + RANGE_REFUND); // 0.61：靶場升級拿掉了，退錢（升級清單裡沒有它，存回去就不會再退）
  const upgrades = cleanUpgrades(r.upgrades);
  const slots = Math.min(MAX_STASH, stashSlots({ upgrades }));
  const stashRaw = Array.isArray(r.stash) ? r.stash.slice(0, (MAX_STASH + FREE_STACKS) * 2) : [];
  const stash = [];
  // 子彈、貴重品、醫療品不佔格（另外最多 FREE_STACKS 疊），其他的照倉庫格數。
  // 0.60 以前的存檔：醫療品原本佔格，變成不佔格之後可能超過上限，最多再多倉庫格數那麼多疊（不會不見；超過的時候不能再開新的一疊）
  let used = 0;
  let free = 0;
  for (const it of stashRaw) {
    money += refund(it);
    const c = cleanItem(it);
    if (!c) continue;
    if (isFree(c.id) ? free++ < FREE_STACKS + slots : used++ < slots) stash.push(c);
  }
  const lr = isObj(r.loadout) ? r.loadout : {};
  for (const k of ['melee', 'armor', 'helmet', 'backpack']) money += refund(lr[k]);
  for (const it of [...(Array.isArray(lr.weapons) ? lr.weapons : []), ...(Array.isArray(lr.inv) ? lr.inv : []), ...(Array.isArray(lr.secure) ? lr.secure : [])]) money += refund(it);
  for (const it of Array.isArray(r.insReturn) ? r.insReturn.slice(0, 20) : []) money += refund(it);
  const st = isObj(r.stats) ? r.stats : {};
  const stats = {};
  for (const k of ['raids', 'extracts', 'deaths', 'kills']) stats[k] = int(st[k], 0, 1e7, 0);
  return {
    version: SAVE_VERSION,
    money: Math.min(MAX_MONEY, money),
    stash,
    loadout: sanitizeLoadout(r.loadout, upgradeBonus(upgrades, 'pockets'), upgradeBonus(upgrades, 'secure')),
    stats,
    trader: sanitizeTrader(r.trader),
    inRaid: r.inRaid === true,
    upgrades,
    aidOk: typeof r.aidOk === 'boolean' ? r.aidOk : int(r.aidRaid, -1, 1e7, -1) !== stats.raids,
    quickbar: cleanQuickbar(r.quickbar),
    nextSeed: Number.isInteger(r.nextSeed) && r.nextSeed > 0 && r.nextSeed <= 0x7fffffff ? r.nextSeed : 0,
    insured: (Array.isArray(r.insured) ? r.insured.slice(0, 5) : []).map((d) => cleanItem(d)).filter((d) => d && d.ins),
    insReturn: (Array.isArray(r.insReturn) ? r.insReturn.slice(0, 20) : []).map((d) => cleanItem(d)).filter(Boolean).map(({ ins, ...rest }) => rest),
    heist: cleanHeistSave(r.heist),
    train: cleanTrainSave(r.train),
  };
}

// 0.96 火車模式的存檔：里程、跑了幾趟、通關幾次（和主遊戲分開）
export function cleanTrainSave(t) {
  const o = isObj(t) ? t : {};
  return { miles: int(o.miles, 0, 1e7, 0), runs: int(o.runs, 0, 1e7, 0), cleared: int(o.cleared, 0, 1e7, 0), lastSeed: int(o.lastSeed, -1, 0xffffffff, -1), wonSeed: int(o.wonSeed, -1, 0xffffffff, -1), tal: cleanTal(o.tal), locos: cleanLocos(o.locos), fogMax: cleanFog(o.fogMax), ups: cleanUps(o.ups), bps: cleanBps(o.bps) }; // 1.43.0 bps：解鎖的藍圖 // 1.3.0 ups：出發升級 // 1.2.0 fogMax：霧濃度開到第幾級（通關一次開下一級） // 0.97.1 lastSeed、wonSeed：最後算過的那一趟；1.0.0 tal：機務段的天賦；1.1.0 locos：解鎖的車頭
}

// 商人的貨：[{ id, n, price }]
function sanitizeTrader(t) {
  if (!isObj(t) || !Array.isArray(t.stock)) return null;
  const stock = [];
  for (const s of t.stock.slice(0, 64)) {
    if (!isObj(s) || typeof s.id !== 'string' || !Object.hasOwn(ITEMS, s.id) || ITEMS[s.id].zombieOnly) continue;
    stock.push({ id: s.id, n: int(s.n, 0, 9999, 0), price: int(s.price, 1, MAX_MONEY, 1) });
  }
  return { stock, raids: int(t.raids, 0, 1e7, 0) };
}

// 身上什麼都沒有也不會卡關：最爛的近戰武器一定有
export function ensureBasics(profile) {
  if (!profile.loadout.melee) profile.loadout.melee = { id: 'melee_knife', n: 1 };
  return profile;
}

// ---------- 快捷欄 ----------

export const QUICK_SLOTS = 5; // 4～8
export const DEFAULT_QUICKBAR = ['med_bandage', 'med_regen', 'med_firstaid', 'med_military', 'med_surgery'];
// 拿掉的醫療品（0.48）：快捷欄上的換成這個
const QUICK_RENAMED = { med_painkiller: 'med_regen', med_tourniquet: 'med_regen' };

// 只能放醫療用品（同一種只放一格）；沒有這個欄位（舊存檔）就用預設的
export function cleanQuickbar(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_QUICKBAR];
  const out = [];
  for (let i = 0; i < QUICK_SLOTS; i++) {
    let id = raw[i];
    if (typeof id === 'string' && Object.hasOwn(QUICK_RENAMED, id)) id = QUICK_RENAMED[id];
    out.push(typeof id === 'string' && Object.hasOwn(MEDS, id) && !out.includes(id) ? id : null);
  }
  return out;
}

// ---------- 存檔資料 ↔ 遊戲裡的物品 ----------

// 倉庫：資料 → 物品（每件都有新的 uid）
export function buildStash(world, stash) {
  return stash.map((d) => {
    const it = makeItem(world, d.id, d.n);
    if (d.mag !== undefined) it.mag = d.mag;
    if (d.ammoId) it.ammoId = d.ammoId;
    if (d.max !== undefined) it.max = d.max;
    if (d.dur !== undefined) it.dur = d.dur;
    if (d.aff) it.aff = d.aff.map((a) => ({ ...a }));
    if (d.att) it.att = { ...d.att };
    if (d.ins) it.ins = d.ins;
    return it;
  });
}

export function dumpItems(items) {
  return dumpLoadout({ weapons: [], inv: items }).inv;
}

export { buildLoadout, dumpLoadout };

// 身上會冒險的東西的總價值（出發前用；安全包裡的不算，死了也帶得出去）
export function loadoutValue(data) {
  const all = [...data.weapons, data.melee, data.armor, data.helmet, data.backpack, ...data.inv].filter(Boolean);
  return all.reduce((s, it) => s + ITEMS[it.id].value * (it.n || 1), 0);
}

// 空手（死了、失蹤）：只留下最爛的近戰武器，和安全包裡的東西
export function emptyLoadout(secure = []) {
  return { weapons: [null, null], melee: { id: 'melee_knife', n: 1 }, armor: null, helmet: null, backpack: null, inv: [], secure: Array.isArray(secure) ? secure : [] };
}
