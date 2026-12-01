// 火車模式（1.37.0，第 11 批的第一步）：乘客的陣營、這一趟的好感度（2026-11-26 使用者定的，docs/火車模式企劃.md 製作順序第 11 批）
//   好感度只算這一趟：run.aff = 五個陣營（FAC_IDS 的順序）各 −100～+100，開始都是 0
//   怎麼變：送到一個乘客 +deliver；乘客死在車上 die；事件的選項（fx ['aff', 陣營, 幾點]）；在商人買一樣東西商隊 +buy
//   拉攏霧之教團：教團每多 n 點，其他四個陣營各降 n × cultSpill（四捨五入）
//   等級（tierOf）：
//     敵對 ≤ hostile：他們的人不肯上車（1.39.0：看到就打）
//     冷淡 ≤ cold：跟他們交易貴兩成（price.cold）
//     普通
//     友好 ≥ friendly：跟他們交易九折（price.friendly）、他們的事件多一個好選項（選項的 fr）
//     盟友 ≥ ally：守住一站每個人多一張稀有卡、每到一站有 gift 的機會送東西（gifts；1.39.0：幫忙守一波）
//   跟誰交易：商人站（商隊）；事件裡要付零件的選項（那個事件的陣營：事件的 fac）
//   邏輯在 src/sim/trainfaction.js；乘客是哪一個陣營：data/trainpass.js 的 fac

export const FACTIONS = [
  { id: 'rail', name: '鐵道工會', color: '#d8903e', who: '鐵路技師、司爐、鐵匠' },
  { id: 'caravan', name: '商隊', color: '#d8c452', who: '商人' },
  { id: 'militia', name: '自警團', color: '#80b060', who: '獵人、退伍軍人' },
  { id: 'shelter', name: '避難所', color: '#6eaad8', who: '醫生、小孩、老奶奶' },
  { id: 'cult', name: '霧之教團', color: '#a894c8', who: '教徒（拉攏教團，其他陣營都會降）' },
];
export const FAC_IDS = FACTIONS.map((f) => f.id);
export const FAC_NAME = Object.fromEntries(FACTIONS.map((f) => [f.id, f.name]));

export const AFF = {
  min: -100,
  max: 100,
  deliver: 10, // 送到一個乘客
  die: -15, // 乘客死在車上
  buy: 2, // 在商人買一樣東西（商隊）
  cultSpill: 0.5, // 拉攏教團：其他陣營各降這麼多倍
  hostile: -50,
  cold: -20,
  friendly: 20,
  ally: 50,
  price: { cold: 1.2, friendly: 0.9 },
  gift: 0.35, // 盟友：每到一站送東西的機會（每一個盟友各擲一次）
  // 1.39.0 吵架（sim/trainquarrel.js）：兩個不同陣營的乘客每一站 chance 會吵（有搗蛋乘客一定吵）；挺誰：他的陣營 +side、另一個 −side，
  //   另一個 leave 的機會提早下車（一半的報酬）；調解：零件 mediate
  quarrel: { chance: 0.5, side: 15, leave: 0.5, mediate: 15 },
  // 1.39.0 盟友幫忙守一波：戰鬥站的最後一波，每一個盟友陣營（最多 max 個）派 n 個人上車幫忙開槍（打不到、不會被咬），打完就走
  help: {
    n: 2, max: 2, every: 1.2, range: 13, dmg: 30, weapon: 'pistol_old',
    look: { rail: 'pass_tech', caravan: 'tmerc', militia: 'pass_hunter', shelter: 'pass_nurse', cult: 'tcult' },
    spots: [{ x: 26.5, y: 20.5 }, { x: 33.5, y: 23.5 }, { x: 19.5, y: 21.5 }, { x: 13.5, y: 22.5 }],
  },
  gifts: {
    rail: { text: '鐵道工會的人送來一箱零件和一袋煤', parts: 12, fuel: 1 },
    caravan: { text: '商隊送來一袋零件', parts: 20 },
    militia: { text: '自警團送來子彈和一箱砲塔彈藥', ammo: 20, tammo: 1 },
    shelter: { text: '避難所送來一包藥（放在生活車廂的地上）', items: [['med_firstaid', 1], ['med_bandage', 2]] },
    cult: { text: '霧之教團替你們祈禱：霧的祝福（下一個有殭屍的站殭屍少一些）', bless: true },
  },
};
export const TIERS = ['hostile', 'cold', 'neutral', 'friendly', 'ally'];
export const TIER_NAMES = { hostile: '敵對', cold: '冷淡', neutral: '普通', friendly: '友好', ally: '盟友' };

// 好感度的名單（壞掉的：全部 0）
export function cleanAff(v) {
  return FAC_IDS.map((_, i) => (Array.isArray(v) && Number.isFinite(v[i]) ? Math.max(AFF.min, Math.min(AFF.max, Math.round(v[i]))) : 0));
}
// 這一趟對 f 陣營的好感度
export function affOf(run, f) {
  const v = run?.aff?.[FAC_IDS.indexOf(f)];
  return Number.isFinite(v) ? v : 0;
}
export function tierOf(v) {
  if (v <= AFF.hostile) return 'hostile';
  if (v <= AFF.cold) return 'cold';
  if (v >= AFF.ally) return 'ally';
  if (v >= AFF.friendly) return 'friendly';
  return 'neutral';
}
export function tierFor(run, f) {
  return tierOf(affOf(run, f));
}
// 至少友好（事件的好選項）
export function friendlyTo(run, f) {
  const t = tierFor(run, f);
  return t === 'friendly' || t === 'ally';
}
// 跟 f 陣營交易的倍率（沒有陣營：1）
export function priceMul(run, f) {
  if (!f || !FAC_IDS.includes(f)) return 1;
  const t = tierFor(run, f);
  return t === 'hostile' || t === 'cold' ? AFF.price.cold : t === 'friendly' || t === 'ally' ? AFF.price.friendly : 1;
}
export function priceOf(run, f, base) {
  return Math.max(0, Math.round(base * priceMul(run, f)));
}
// 有幾個陣營是盟友
export function allyCount(run) {
  return FAC_IDS.filter((f) => tierFor(run, f) === 'ally').length;
}
