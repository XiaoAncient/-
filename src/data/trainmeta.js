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
