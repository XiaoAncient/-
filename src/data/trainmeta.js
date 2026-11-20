// 1.0.0 機務段（企劃書「九、永久升級」）：用里程買的永久升級。里程每個人自己存（profile.train.miles）
//   G 批：天賦（1.0.0）→ 車頭（房長解鎖、房長選）→ 霧濃度、出發升級、乘客池、情報
//   原則（企劃書）：多一些選擇，數字加成很小
//
// 天賦：每個人自己的（存檔 profile.train.tal），加入火車的房間時帶給房主（hello 的 tal；房主照 cleanTal 檢查），各 TALENT_MAX 級
//   per：一級加多少（hp 生命上限、stam 體力上限的倍率、loot 搜箱子的速度、bag 背包的格數）
//   2026-11-20 使用者：原本的「修窗快」換成「耐力」
export const TALENTS = {
  hp: { name: '生命', per: 5, text: (n) => `生命上限 +${n * 5}` },
  stam: { name: '耐力', per: 0.1, text: (n) => `體力上限 +${n * 10}%（跑得久、多揮幾下）` },
  loot: { name: '搜刮', per: 0.1, text: (n) => `搜箱子快 ${n * 10}%` },
  bag: { name: '背包', per: 1, text: (n) => `背包 +${n} 格` },
};
export const TALENT_IDS = Object.keys(TALENTS);
export const TALENT_MAX = 3;
export const TALENT_COST = [15, 30, 60]; // 學第 1、2、3 級各要幾個里程（四種全滿 420：大約通關 9 次）

// 存檔、連線送來的天賦：每一種 0～TALENT_MAX 的整數（不認得的、奇怪的值：0）
export function cleanTal(t) {
  const o = t && typeof t === 'object' && !Array.isArray(t) ? t : {};
  return Object.fromEntries(TALENT_IDS.map((id) => [id, Number.isInteger(o[id]) ? Math.max(0, Math.min(TALENT_MAX, o[id])) : 0]));
}

// 學下一級要幾個里程（學滿了、沒有這一種：null）
export function talentCost(tal, id) {
  if (!Object.hasOwn(TALENTS, id)) return null;
  const n = cleanTal(tal)[id];
  return n >= TALENT_MAX ? null : TALENT_COST[n];
}

// 學下一級（save：存檔的 profile.train）。成功：null；不行：說明的文字
export function learnTalent(save, id) {
  if (!Object.hasOwn(TALENTS, id)) return '沒有這個天賦';
  save.tal = cleanTal(save.tal);
  const cost = talentCost(save.tal, id);
  if (cost === null) return `${TALENTS[id].name}已經學滿了`;
  if ((save.miles ?? 0) < cost) return `要 ${cost} 里程（你有 ${save.miles ?? 0}）`;
  save.miles -= cost;
  save.tal[id]++;
  return null;
}

// 天賦的數字（sim/traintalent.js 的 applyTalents 用）
export function talentStats(tal) {
  const t = cleanTal(tal);
  return {
    hp: TALENTS.hp.per * t.hp,
    stam: Math.round((1 + TALENTS.stam.per * t.stam) * 100) / 100,
    search: Math.round((1 + TALENTS.loot.per * t.loot) * 100) / 100,
    slots: TALENTS.bag.per * t.bag,
  };
}

// ---------- 車頭（G 批的第二步，1.1.0）：機務段用里程解鎖（自己的存檔 profile.train.locos），房長在大廳選這一趟開哪一個 ----------
//   2026-11-20 使用者：六種一次做完（好處、壞處照企劃書；最多加掛的節數照 G 批的提案）
//   cost：解鎖要幾個里程　speed：開車的速度倍率　fuel：燃料倍率（跟乘客、加掛的車廂相乘）　boiler：鍋爐的血量倍率　cars：最多加掛幾節
//   door：駕駛室的鐵門難拆幾倍（裝甲）　chase：開車的時候追上來的殭屍幾倍（柴油：很吵）　arrive：到站引來的第一波幾倍（柴油：不冒煙）
//   depart：開車倒數幾倍（柴油：起步快）　smoke：煙囪冒不冒煙　selfFix：開車的時候鍋爐每秒自己修多少（工程）　fix：按 E 修鍋爐一次修幾倍（工程）
//   plow：前面的大犁（破障：屍潮那一段也能換檔、快檔的樹枝打不掉木板）
export const LOCOS = {
  steam: { name: '舊蒸汽車頭', short: '舊蒸汽', cost: 0, speed: 1, fuel: 1, boiler: 1, cars: 3, good: '一開始就有、最多加掛 3 節', bad: '沒有特別的' },
  light: { name: '輕便車頭', short: '輕便', cost: 30, speed: 1.25, fuel: 0.7, boiler: 0.7, cars: 1, good: '開得快（1.25 倍）、燃料省三成', bad: '鍋爐只有七成、只能加掛 1 節' },
  armored: { name: '裝甲車頭', short: '裝甲', cost: 50, speed: 0.85, fuel: 1.3, boiler: 1.5, cars: 2, door: 1.5, good: '鍋爐 1.5 倍、駕駛室的鐵門難拆 1.5 倍', bad: '開得慢（0.85 倍）、燃料多三成、最多 2 節' },
  diesel: { name: '柴油車頭', short: '柴油', cost: 60, speed: 1, fuel: 1, boiler: 1, cars: 4, chase: 1.5, arrive: 0.8, depart: 0.5, smoke: false, good: '不冒煙（車站引來的第一波少兩成）、起步快（開車倒數少一半）、最多加掛 4 節', bad: '很吵：開車的時候追上來的殭屍多五成' },
  crane: { name: '工程車頭', short: '工程', cost: 40, speed: 0.85, fuel: 1, boiler: 0.8, cars: 2, selfFix: 2, fix: 2, good: '開車的時候鍋爐自己慢慢修（每秒 2）、按 E 修鍋爐一次修兩倍（零件省一半）', bad: '開得慢（0.85 倍）、鍋爐只有八成、最多 2 節' },
  plow: { name: '破障車頭', short: '破障', cost: 50, speed: 1, fuel: 1.2, boiler: 1, cars: 3, plow: true, good: '前面的大犁：屍潮那一段也能換檔、快檔的時候樹枝打不掉木板', bad: '燃料多兩成' },
};
export const LOCO_IDS = Object.keys(LOCOS);

// 車頭的編號（不認得的：舊蒸汽）
export function locoId(v) {
  return typeof v === 'string' && Object.hasOwn(LOCOS, v) ? v : 'steam';
}
// 這一趟的車頭（run.loco）
export function locoOf(run) {
  return LOCOS[locoId(run?.loco)];
}
// 解鎖了哪些車頭（存檔、連線送來的；舊蒸汽一開始就有，不用記）
export function cleanLocos(v) {
  return Array.isArray(v) ? [...new Set(v.filter((id) => typeof id === 'string' && id !== 'steam' && Object.hasOwn(LOCOS, id)))] : [];
}
export function hasLoco(locos, id) {
  return id === 'steam' || (typeof id === 'string' && cleanLocos(locos).includes(id));
}
// 機務段：用里程解鎖（save：存檔的 profile.train）。成功：null；不行：說明的文字
export function unlockLoco(save, id) {
  if (typeof id !== 'string' || !Object.hasOwn(LOCOS, id)) return '沒有這個車頭';
  save.locos = cleanLocos(save.locos);
  if (hasLoco(save.locos, id)) return `${LOCOS[id].name}已經有了`;
  const cost = LOCOS[id].cost;
  if ((save.miles ?? 0) < cost) return `要 ${cost} 里程（你有 ${save.miles ?? 0}）`;
  save.miles -= cost;
  save.locos.push(id);
  return null;
}
