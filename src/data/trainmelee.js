// 火車模式的近戰武器、材料、工作台（0.89，A 批）
//   近戰武器分兩種：外面搜到的（撿到就能用，詞條 1 格，四分之一自帶一條詞條）、自己在工作台做的（要材料，有特殊效果，詞條 2 格）
//   材料：搜到帶回車上（走進車廂）就放進全隊的材料庫（不佔背包），工作台做東西用
//   詞條：工作台花零件加在手上那把近戰武器上（一把同一種詞條只能一次；格子滿了先拿掉一條，拿掉不用錢）
//   武器的數值在 data/items.js 的 MELEE（train: true 的是火車模式才有的），詞條的效果在 data/affixes.js（t_ 開頭）

// 材料（全隊的材料庫；k 是連線、存檔用的名字，順序不要改，只能加在後面）
export const TMATS = [
  { k: 'nail', item: 'train_nail', name: '釘子' },
  { k: 'tape', item: 'train_tape', name: '膠帶' },
  { k: 'pipe', item: 'train_pipe', name: '鐵管' },
  { k: 'chain', item: 'train_chain', name: '鏈條' },
  { k: 'blade', item: 'train_blade', name: '鋸片' },
  { k: 'battery', item: 'train_battery', name: '電池' },
  { k: 'oil', item: 'train_oil', name: '油' },
  { k: 'spike', item: 'train_spike', name: '道釘' },
];
export const TMAT_KEYS = TMATS.map((m) => m.k);
export const TMAT_OF_ITEM = Object.fromEntries(TMATS.map((m) => [m.item, m.k]));
export const TMAT_NAME = Object.fromEntries(TMATS.map((m) => [m.k, m.name]));
// 箱子裡抽到「材料」的時候是哪一種（比重）。之後的車站（B、C 批）照車站的種類不一樣
export const TMAT_WEIGHT = [['nail', 18], ['tape', 16], ['pipe', 14], ['chain', 8], ['blade', 8], ['battery', 10], ['oil', 12], ['spike', 14]];
// 守住一站（獎勵畫面）全隊多拿幾個材料 [最少, 最多]；商人的「材料包」幾個
export const TMAT_WIN = [1, 2];
export const TMAT_PACK = 3;

// 外面搜得到的近戰武器：每一種搜刮站各自的比重（default：其他地方）
export const FOUND_MELEE = {
  village: [['melee_machete', 30], ['melee_bat', 30], ['melee_shovel', 25], ['melee_axe', 10], ['melee_crowbar', 5]],
  factory: [['melee_crowbar', 30], ['melee_axe', 20], ['melee_shovel', 15], ['melee_wrench', 15], ['melee_pickaxe', 10], ['melee_sledge', 10]],
  coal: [['melee_shovel', 35], ['melee_pickaxe', 35], ['melee_crowbar', 15], ['melee_axe', 10], ['melee_sledge', 5]],
  depot: [['melee_crowbar', 30], ['melee_axe', 25], ['melee_sledge', 15], ['melee_bat', 15], ['melee_machete', 15]],
  default: [['melee_machete', 25], ['melee_bat', 20], ['melee_crowbar', 20], ['melee_shovel', 15], ['melee_axe', 15], ['melee_pickaxe', 5]],
};
// 搜到的武器自帶一條詞條的機率；詞條幾格（搜到的、自己做的）
export const FOUND_AFFIX = 0.25;
export const MELEE_SLOTS = { found: 1, crafted: 2 };

// 工作台的配方（順序就是連線送的編號，只能加在後面）
//   need：cloth 乾淨的布（自己背包的）、wood 全隊木板、parts 全隊零件、mats 全隊材料、item 要拿一把近戰武器來改（手上的或背包裡的）
export const RECIPES = [
  { id: 'med_bandage_rough', need: { cloth: 2 } },
  { id: 'throw_molotov', need: { cloth: 1, mats: { oil: 1 } } },
  { id: 'melee_nailbat', need: { wood: 3, mats: { nail: 2 } } },
  { id: 'melee_spear', need: { item: 'melee_knife', wood: 2, mats: { tape: 1 } } },
  { id: 'melee_pipespear', need: { mats: { pipe: 1, blade: 1, tape: 1 } } },
  { id: 'melee_flail', need: { mats: { pipe: 1, chain: 2 } } },
  { id: 'melee_sawaxe', need: { item: 'melee_axe', parts: 5, mats: { blade: 2 } } },
  { id: 'melee_spikehammer', need: { parts: 10, mats: { pipe: 1, spike: 3 } } },
  { id: 'melee_baton', need: { mats: { pipe: 1, battery: 2, tape: 1 } } },
  { id: 'melee_torch', need: { wood: 1, cloth: 1, mats: { oil: 1 } } },
  // 0.90 安靜的遠程武器（n：一次做幾個）
  { id: 'train_xbow', need: { wood: 3, mats: { pipe: 1, tape: 1 } } },
  { id: 'ammo_bolt', n: 5, need: { wood: 1, mats: { nail: 1 } } },
  { id: 'zw_nail', need: { parts: 10, mats: { pipe: 1, battery: 2 } } },
  { id: 'ammo_nail', n: 10, need: { mats: { nail: 1 } } },
];
// 0.90 射出去的弩箭：火車模式大約七成撿得回來（掉在箭停下來的地方）
export const BOLT_BACK = 0.7;

// 詞條的價格（工作台）：零件，有的還要木板、材料（順序就是連線送的編號）
export const TAFFIX_COST = {
  t_sharp: { parts: 10 },
  t_long: { parts: 8, wood: 1 },
  t_light: { parts: 12 },
  t_weight: { parts: 10 },
  t_wide: { parts: 15 },
  t_oil: { parts: 6, mats: { oil: 1 } },
  t_hook: { parts: 8 },
  t_assassin: { parts: 12 },
};
export const TAFFIX_KEYS = Object.keys(TAFFIX_COST);

// 近戰打中殭屍的特殊效果（combat.js 的 meleeFx）
//   burn：著火 t 秒，每秒燒「這一回合霧屍的生命」× dps（最少 min；Boss × boss，跟火焰塔一樣不照 Boss 的生命算）　slow：變慢 t 秒（速度 × mul；Boss × boss）
//   knockStun：被打退的殭屍愣住幾秒　weightStun：配重詞條多愣住幾秒　bossKnock：Boss 被打退的倍率（0：打不動）
//   window：火車模式隔著窗戶（木板）砍窗外的殭屍時，窗戶的厚度不算距離（格）
export const TMELEE_FX = { burn: { t: 3, dps: 0.1, min: 3, boss: 0.5 }, slow: { t: 3, mul: 0.6, boss: 0.85 }, knockStun: 0.3, weightStun: 0.5, bossKnock: 0, window: 1.0 };
