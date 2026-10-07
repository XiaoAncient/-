import { GEAR, WEAPONS } from './items.js';

// 詞條：槍、近戰武器、防彈衣、頭盔身上可以有 1～2 條詞條，讓它更好用。數值集中在這裡，調平衡只改這個檔案。
//   在安全屋的工作檯「改造」：花錢和電子零件，把這件東西的詞條整個重抽一次（種類、階級都隨機）
//   「精煉」：花霧之心，把所有詞條升到最高階（種類不變）
//   箱子裡搜到的武器、護甲偶爾也會自帶一條詞條
//
// 每條詞條有三階（t 1～3），values 是各階的數值（大部分是百分比）；cats 是哪些東西可以有
// 存檔裡記的是 aff: [{ k: 詞條, t: 階 }]，不記數值（調平衡不影響舊存檔）

export const AFFIXES = {
  // ---------- 槍 ----------
  steady: { name: '穩定', cats: ['weapon'], values: [10, 20, 30], text: (v) => `後座力 −${v}%` },
  accurate: { name: '精準', cats: ['weapon'], values: [8, 15, 22], text: (v) => `散佈 −${v}%` },
  quick: { name: '快手', cats: ['weapon'], values: [10, 18, 26], text: (v) => `換彈時間 −${v}%` },
  extended: { name: '擴充彈匣', cats: ['weapon'], values: [15, 30, 50], text: (v) => `彈匣 +${v}%（至少多 1 發）` },
  heavy: { name: '重擊', cats: ['weapon'], values: [4, 8, 12], text: (v) => `傷害 +${v}%` },
  deadeye: { name: '神射', cats: ['weapon'], values: [2, 4, 6], text: (v) => `爆頭率 +${v}%` },
  quiet: { name: '消聲', cats: ['weapon'], values: [10, 20, 30], text: (v) => `槍聲範圍 −${v}%` },
  // ---------- 近戰 ----------
  sharp: { name: '鋒利', cats: ['melee'], values: [6, 12, 18], text: (v) => `傷害 +${v}%` },
  swift: { name: '迅捷', cats: ['melee'], values: [8, 15, 22], text: (v) => `揮砍間隔 −${v}%` },
  bleeder: { name: '放血', cats: ['melee'], values: [10, 20, 30], text: (v) => `流血機率 +${v}%` },
  // ---------- 防彈衣、頭盔 ----------
  sturdy: { name: '耐磨', cats: ['armor', 'helmet'], values: [15, 30, 45], text: (v) => `磨損 −${v}%` },
  padded: { name: '緩衝', cats: ['armor', 'helmet'], values: [15, 30, 45], text: (v) => `中彈時流血的機率 −${v}%` },
  light: { name: '輕量', cats: ['armor'], values: [30, 60, 100], text: (v) => `移動減速 −${v}%` },
};

export const AFFIX_CATS = ['weapon', 'melee', 'armor', 'helmet'];
// 幾條詞條：看稀有度
export const AFFIX_SLOTS = { common: 1, uncommon: 1, rare: 2, epic: 2, legendary: 2 };
// 重抽時各階的機率（權重）
export const AFFIX_TIER_WEIGHT = { 1: 60, 2: 30, 3: 10 };
// 箱子裡搜到的東西自帶一條詞條的機率（只會是 1～2 階）
export const FOUND_AFFIX_CHANCE = 0.15;

// 改造（重抽）的價格：看稀有度
export const REROLL_COST = {
  common: { money: 500, mats: { loot_radio: 1 } },
  uncommon: { money: 1000, mats: { loot_radio: 1 } },
  rare: { money: 2200, mats: { loot_radio: 2 } },
  epic: { money: 4500, mats: { loot_radio: 3 } },
  legendary: { money: 9000, mats: { loot_radio: 4 } },
};
// 精煉（全部升到 3 階）的價格
export const REFINE_COST = { money: 5000, mats: { loot_mistheart: 1 } };

// 這一類東西（這一件）可以有哪些詞條。輕量只給會減速的防彈衣（不然沒有效果）
export function affixesFor(cat, id) {
  // 榴彈發射器：不會有擴充彈匣（單發）、神射（沒有爆頭）
  const launcher = Boolean(id && WEAPONS[id]?.launcher);
  return Object.keys(AFFIXES).filter((k) => AFFIXES[k].cats.includes(cat) && (k !== 'light' || !id || (GEAR[id] && GEAR[id].speedMul < 1)) && !(launcher && (k === 'extended' || k === 'deadeye')));
}

// 存檔、連線收到的詞條：只留下合法的（這一類可以有的種類、1～3 階、不重複、數量不超過上限）
export function cleanAffixes(raw, cat, rarity, id) {
  if (!Array.isArray(raw) || !AFFIX_CATS.includes(cat)) return undefined;
  const allowed = affixesFor(cat, id);
  const out = [];
  const max = AFFIX_SLOTS[rarity] ?? 1;
  for (const a of raw.slice(0, 4)) {
    if (!a || typeof a !== 'object' || typeof a.k !== 'string' || !Object.hasOwn(AFFIXES, a.k)) continue;
    if (!allowed.includes(a.k) || out.some((b) => b.k === a.k)) continue;
    if (!Number.isInteger(a.t) || a.t < 1 || a.t > 3) continue;
    out.push({ k: a.k, t: a.t });
    if (out.length >= max) break;
  }
  return out.length ? out : undefined;
}

// 某一件東西身上某個詞條的數值（沒有就是 0）
export function affixValue(it, key) {
  if (!it || !it.aff) return 0;
  const a = it.aff.find((x) => x.k === key);
  return a ? AFFIXES[key].values[a.t - 1] : 0;
}

export function affixText(a) {
  const d = AFFIXES[a.k];
  return `${d.name} ${'I'.repeat(a.t)}：${d.text(d.values[a.t - 1])}`;
}

function pickTier(rng, table) {
  let r = rng.float() * Object.values(table).reduce((s, w) => s + w, 0);
  for (const [t, w] of Object.entries(table)) {
    r -= w;
    if (r < 0) return Number(t);
  }
  return 1;
}

// 抽一組詞條。count：幾條（沒給就看稀有度）　tiers：各階的權重
export function rollAffixes(rng, cat, rarity, count = AFFIX_SLOTS[rarity] ?? 1, tiers = AFFIX_TIER_WEIGHT, id) {
  const pool = affixesFor(cat, id);
  const out = [];
  while (out.length < count && pool.length) {
    const k = pool.splice(Math.floor(rng.float() * pool.length), 1)[0];
    out.push({ k, t: pickTier(rng, tiers) });
  }
  return out;
}
