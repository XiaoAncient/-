// 掉落表：每種容器會出什麼類別、什麼稀有度。數字是權重（相對機率）。

export const CONTAINERS = {
  crate: {
    name: '木箱',
    count: [1, 3],
    empty: 0.15, // 有 15% 是空的
    cats: { valuable: 32, material: 23, ammo: 22, med: 14, armor: 3, helmet: 2, backpack: 4, melee: 3, repair: 4, throw: 2 },
    rarity: { common: 62, uncommon: 27, rare: 9, epic: 2, legendary: 0 },
  },
  cabinet: {
    name: '櫃子',
    count: [1, 3],
    empty: 0.2,
    cats: { valuable: 55, material: 15, med: 20, ammo: 10, melee: 2, repair: 3 },
    rarity: { common: 60, uncommon: 30, rare: 9, epic: 1, legendary: 0 },
  },
  medbox: {
    name: '醫療櫃',
    count: [1, 3],
    empty: 0.05,
    cats: { med: 90, valuable: 10 },
    rarity: { common: 45, uncommon: 38, rare: 13, epic: 4, legendary: 0 },
  },
  // 武器箱：第一件一定是槍（first），其他照類別抽。稀有度照地圖（GUNBOX_RARITY）：林場好槍少、市區多，子彈也一樣
  // 0.86 火車模式的搜刮站才有（東西照 data/train.js 的 TRAIN_LOOT；這裡的類別、稀有度用不到）
  coalpile: { name: '煤堆', count: [2, 4], empty: 0, cats: { material: 100 }, rarity: { common: 100, uncommon: 0, rare: 0, epic: 0, legendary: 0 } },
  toolbox: { name: '工具箱', count: [1, 3], empty: 0.1, cats: { material: 100 }, rarity: { common: 100, uncommon: 0, rare: 0, epic: 0, legendary: 0 } },
  gunbox: {
    name: '武器箱',
    count: [1, 3],
    empty: 0,
    first: 'weapon',
    cats: { weapon: 35, ammo: 40, armor: 15, helmet: 10, melee: 8, repair: 7, throw: 10 },
    rarity: { common: 28, uncommon: 38, rare: 25, epic: 8, legendary: 1 },
  },
  safe: {
    name: '保險箱',
    count: [1, 2],
    empty: 0,
    cats: { valuable: 85, weapon: 15, melee: 4 },
    rarity: { common: 0, uncommon: 0, rare: 55, epic: 37, legendary: 8 },
  },
};

// 野外藏匿點：樹下的背包、鐵盒。東西少、大多普通，但偶爾有好貨
CONTAINERS.stash = {
  name: '藏匿點',
  count: [1, 2],
  empty: 0.1,
  cats: { valuable: 30, material: 22, ammo: 20, med: 16, repair: 6, melee: 3 },
  rarity: { common: 58, uncommon: 30, rare: 10, epic: 2, legendary: 0 },
};

// 武器箱的稀有度（槍、子彈、護甲都照這個）：林場（新手）普通的多，礦場中間，市區好的多一些（但不會太多）
export const GUNBOX_RARITY = {
  forest: { common: 42, uncommon: 38, rare: 15, epic: 4.5, legendary: 0.5 },
  mine: { common: 28, uncommon: 38, rare: 25, epic: 8, legendary: 1 },
  city: { common: 16, uncommon: 34, rare: 32, epic: 14, legendary: 4 },
};
// 0.25 的新槍另外擲的機率（FIND_LOOT 裡的槍）：照地圖再乘一次
export const FIND_WEAPON_MUL = { forest: 0.6, mine: 1, city: 1.4 };

// 箱子裡抽到子彈時一次有幾發（依口徑）
// 做子彈的素材（火藥、碳化鎢彈芯）：另外擲的獨立機率（不是類別權重），用另一個亂數，原本的箱子、敵人身上的東西完全不變
//   EXTRA_LOOT：每個容器（空的也算）　SITE_LOOT：炸藥庫、火藥庫建築裡的容器（保險箱不算）　EXTRA_DROPS：敵人身上
//   每一筆：{ id, chance, n: [最少, 最多] }
export const EXTRA_LOOT = {
  crate: [{ id: 'loot_powder', chance: 0.16, n: [1, 2] }], // 0.57：火藥、碳化鎢彈芯大約多三成
  stash: [{ id: 'loot_powder', chance: 0.13, n: [1, 2] }],
  gunbox: [{ id: 'loot_powder', chance: 0.52, n: [2, 4] }, { id: 'loot_core', chance: 0.04, n: [1, 1] }, { id: 'pistol_silenced', chance: 0.008, n: [1, 1] }],
  safe: [{ id: 'pistol_silenced', chance: 0.008, n: [1, 1] }],
};
export const SITE_LOOT = {
  bunker: {
    crate: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    cabinet: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    gunbox: [{ id: 'loot_powder', chance: 1, n: [2, 4] }, { id: 'loot_core', chance: 0.33, n: [1, 1] }],
  },
  magazine: {
    crate: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    cabinet: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    gunbox: [{ id: 'loot_powder', chance: 1, n: [2, 4] }, { id: 'loot_core', chance: 0.33, n: [1, 1] }],
  },
};
// 拿槍的敵人（拾荒者、傭兵、祠主、工頭）身上一定有繃帶：1 個或 2 個（各一半）
const BANDAGE2 = { id: 'med_bandage', chance: 1, n: [1, 2] };
export const EXTRA_DROPS = {
  scav: [{ id: 'loot_powder', chance: 0.2, n: [1, 1] }, BANDAGE2],
  merc: [{ id: 'loot_powder', chance: 0.65, n: [1, 2] }, { id: 'loot_core', chance: 0.13, n: [1, 1] }, { id: 'pistol_silenced', chance: 0.03, n: [1, 1] }, BANDAGE2],
  boss: [{ id: 'loot_core', chance: 1, n: [1, 1] }, BANDAGE2],
  foreman: [{ id: 'loot_core', chance: 1, n: [1, 1] }, BANDAGE2],
  sniper: [{ id: 'loot_powder', chance: 0.65, n: [1, 2] }, { id: 'loot_core', chance: 0.13, n: [1, 1] }, BANDAGE2], // 0.56 狙擊手
  sniperboss: [{ id: 'loot_core', chance: 1, n: [1, 1] }, BANDAGE2],
  zombie: [{ id: 'med_bandage', chance: 0.5, n: [1, 1] }], // 霧屍：一半的機率有 1 個繃帶
};

export const AMMO_ROLL = { '308': [4, 12], '12g': [5, 15], bolt: [3, 8], '40mm': [1, 3], default: [10, 30] };

// 拾荒者身上除了武器、子彈、護甲之外，還會帶 0~2 件雜物
export const NPC_CARRY = {
  count: [0, 2],
  cats: { valuable: 45, material: 25, med: 25, ammo: 5, melee: 3, repair: 2 },
  rarity: { common: 65, uncommon: 28, rare: 6, epic: 1, legendary: 0 },
};

// 各種敵人身上的雜物（敵人的種類在 data/enemies.js）
export const CARRY = {
  scav: NPC_CARRY,
  // 傭兵：帶的東西比較多、比較好
  merc: {
    count: [1, 3],
    cats: { valuable: 40, med: 28, ammo: 12, repair: 12, material: 8, throw: 10 },
    rarity: { common: 25, uncommon: 42, rare: 24, epic: 8, legendary: 1 },
  },
  // 霧屍：生前口袋裡的東西，很少
  zombie: {
    count: [0, 1],
    cats: { valuable: 65, material: 25, med: 10 },
    rarity: { common: 70, uncommon: 25, rare: 5, epic: 0, legendary: 0 },
  },
};

// 武器配件（另外擲，用自己的亂數：原本箱子、敵人身上的東西都不會變）
//   ATT_LOOSE：這種箱子有幾成機率多 1 個配件（保險箱只出稀有以上）
//   ATT_FOUND_GUN：箱子裡的槍有幾成機率已經裝了 1 個配件
//   ATT_NPC：敵人的槍有幾成機率裝了配件、最多幾個（死了跟著槍掉）
//   ATT_RARITY：抽哪個配件的稀有度比重
export const ATT_LOOSE = { gunbox: 0.45, safe: 0.2, cabinet: 0.05 };
export const ATT_FOUND_GUN = 0.2;
export const ATT_NPC = { scav: { chance: 0.05, max: 1 }, merc: { chance: 0.45, max: 2 }, boss: { chance: 0.75, max: 2 }, foreman: { chance: 0.75, max: 2 } };
export const ATT_RARITY = { common: 40, uncommon: 30, rare: 20, epic: 7, legendary: 0 };

// 另外擲的裝備（夾板、閃光彈、汽油彈）：每個容器照種類擲，用自己的亂數，原本箱子裡的東西不會變
// 夾板要好拿：醫療櫃常常有，櫃子、木箱、藏匿點也可能有（商人也一定有賣、免費補給也給）
export const EXTRA_GEAR = {
  medbox: [{ id: 'med_splint', chance: 0.6, n: [1, 2] }],
  cabinet: [{ id: 'med_splint', chance: 0.18, n: [1, 1] }],
  crate: [{ id: 'med_splint', chance: 0.06, n: [1, 1] }, { id: 'throw_flash', chance: 0.015, n: [1, 1] }, { id: 'throw_molotov', chance: 0.02, n: [1, 1] }],
  stash: [{ id: 'med_splint', chance: 0.12, n: [1, 1] }, { id: 'throw_molotov', chance: 0.03, n: [1, 1] }],
  gunbox: [{ id: 'throw_flash', chance: 0.2, n: [1, 1] }, { id: 'throw_molotov', chance: 0.15, n: [1, 1] }],
};

// 敵人身上的投擲物：帶幾個照以前的手榴彈（傭兵、Boss 2 個，拾荒者一成的人 1 個，見 data/enemies.js 的 grenades），
// 每一個是什麼照這個比重另外擲（每一局用自己的亂數，不動到原本的亂數）。傭兵可能同時帶好幾種
export const NPC_THROW_MIX = { throw_frag: 0.5, throw_flash: 0.25, throw_molotov: 0.25 };

// 0.25 的新東西（新槍、榴彈發射器和 40mm 榴彈、新的貴重品）：另外擲，用自己的亂數，原本箱子、敵人身上的東西不會變。
// 都是 noPool。市區做好之後，警用霰彈槍改成主要在警察局、軍規突擊步槍在公司大樓…
//   FIND_LOOT：每種容器　FIND_SITE：這些建築裡的容器（建築名稱 → 容器種類）　FIND_DROPS：敵人身上
//   每一筆：{ id, chance, n: [最少, 最多] }。保險箱只放稀有以上
const one = (id, chance) => ({ id, chance, n: [1, 1] });
export const FIND_LOOT = {
  crate: [one('loot_phone', 0.015)],
  stash: [one('loot_phone', 0.04)],
  cabinet: [one('pistol_45', 0.01), one('loot_phone', 0.06), one('loot_laptop', 0.025), one('loot_jewelry', 0.01), one('loot_luxwatch', 0.005), one('melee_hunting', 0.012)],
  gunbox: [one('pistol_45', 0.05), one('shotgun_police', 0.04), one('smg_rapid', 0.025), one('rifle_marksman', 0.03), one('launcher_40', 0.015), { id: 'ammo_40mm', chance: 0.08, n: [1, 3] }, one('melee_hunting', 0.06)],
  safe: [
    one('shotgun_police', 0.02), one('smg_rapid', 0.02), one('rifle_marksman', 0.03), one('rifle_mil', 0.015), one('launcher_40', 0.02), { id: 'ammo_40mm', chance: 0.05, n: [1, 3] },
    one('loot_laptop', 0.1), one('loot_jewelry', 0.1), one('loot_luxwatch', 0.1), one('loot_art', 0.03),
  ],
};
const LAUNCHER_SITE = { gunbox: [one('launcher_40', 0.2), { id: 'ammo_40mm', chance: 0.5, n: [2, 4] }] };
export const FIND_SITE = {
  bunker: LAUNCHER_SITE, // 炸藥庫（林場）
  magazine: LAUNCHER_SITE, // 火藥庫（礦場）
  radar: { cabinet: [one('loot_laptop', 0.35)] },
  sanatorium: { cabinet: [one('loot_laptop', 0.2)], safe: [one('loot_art', 0.25)] }, // 療養院（院長室的保險箱）
  shrine: { safe: [one('loot_jewelry', 0.2), one('loot_art', 0.15), one('melee_katana', 0.15)] }, // 霧神祠（武士刀：每張地圖只有一種地方有）
  visitor: { cabinet: [one('loot_phone', 0.2), one('loot_laptop', 0.15)] },
  school: { cabinet: [one('loot_laptop', 0.2)] },
  house: { cabinet: [one('loot_jewelry', 0.08)] },
  cabin: { cabinet: [one('loot_jewelry', 0.08)] },
  plant: { cabinet: [one('loot_laptop', 0.3)], safe: [one('loot_art', 0.25), one('melee_katana', 0.15)] }, // 選礦廠（工頭的辦公室）
  dorm: { cabinet: [one('loot_phone', 0.1)] },
  railoffice: { cabinet: [one('loot_laptop', 0.3)] },
  damhouse: { cabinet: [one('loot_laptop', 0.3)] },
  // 市區
  gunshop: { gunbox: [one('pistol_45', 0.12), one('shotgun_police', 0.06), one('rifle_marksman', 0.04), one('smg_rapid', 0.03), { id: 'ammo_40mm', chance: 0.06, n: [1, 3] }] }, // 槍械店
  jewelry: { safe: [one('loot_jewelry', 0.25), one('loot_luxwatch', 0.15), one('loot_art', 0.02), one('melee_katana', 0.15)], cabinet: [one('loot_luxwatch', 0.05), one('loot_jewelry', 0.05)] }, // 銀樓
  bank: { safe: [one('loot_luxwatch', 0.1), one('loot_jewelry', 0.1), one('loot_art', 0.02)], cabinet: [one('loot_laptop', 0.1)] }, // 銀行（金庫）
  office: { cabinet: [one('loot_laptop', 0.15), one('loot_phone', 0.1)], safe: [one('loot_laptop', 0.15)] }, // 辦公室
  store: { cabinet: [one('loot_phone', 0.08)] }, // 便利商店
  apartment: { cabinet: [one('loot_phone', 0.05), one('loot_jewelry', 0.02)] }, // 公寓
  library: { cabinet: [one('loot_laptop', 0.06)] }, // 大學圖書館
  // 市區的大樓（室內）
  police: { safe: [one('rifle_marksman', 0.05)] }, // 警察局（軍械室的武器箱見 SITE_REPLACE）
  tower: { cabinet: [one('loot_laptop', 0.12), one('loot_phone', 0.08)], gunbox: [one('smg_rapid', 0.06), one('rifle_mil', 0.02)] }, // 公司大樓（保險箱見 SITE_REPLACE）
  hospital: { medbox: [one('med_splint', 0.2)] }, // 醫院（針劑見 NEEDLE_SITE）
  mall: { cabinet: [one('loot_phone', 0.1), one('loot_jewelry', 0.03), one('loot_luxwatch', 0.02)], safe: [one('loot_jewelry', 0.15)] }, // 百貨公司
  teaching: { cabinet: [one('loot_laptop', 0.08)] }, // 大學教學大樓
  psych: { medbox: [one('med_splint', 0.15)], cabinet: [one('loot_phone', 0.05)] }, // 精神病院
};
// 這些地方的容器：原本抽到的東西全部拿掉，改成「抽一次」——抽中 pick 裡的一樣（機率照表，加起來不到一半），
// 沒抽中就是 plain 裡很一般的東西（1～2 樣）。好東西不是一定有
//   沒抽中：plain 裡一樣（武器箱是一把普通的槍：武器箱一定有槍），另外一半的機率再加 extra 裡一樣
export const SITE_REPLACE = {
  police: { // 警察局 2 樓的軍械室
    gunbox: {
      pick: [one('shotgun_police', 0.15), one('pistol_45', 0.15)],
      plain: [one('pistol_service', 1), one('shotgun_pump', 1), one('smg_worn', 1), one('pistol_old', 1)],
      extra: [{ id: 'ammo_9mm', n: [10, 20] }, { id: 'ammo_12g', n: [5, 10] }, { id: 'med_bandage', n: [1, 2] }],
    },
  },
  tower: { // 公司大樓的保險箱
    safe: {
      pick: [one('loot_laptop', 0.15), one('loot_luxwatch', 0.12), one('loot_art', 0.03), one('rifle_mil', 0.03)],
      plain: [{ id: 'loot_coins', n: [2, 6] }, { id: 'loot_cigs', n: [1, 3] }, { id: 'loot_lighter', n: [1, 2] }, { id: 'loot_can', n: [1, 2] }],
      extra: [{ id: 'loot_tape', n: [1, 1] }, { id: 'loot_coins', n: [1, 3] }, { id: 'loot_cigs', n: [1, 2] }],
    },
  },
};
// 0.39：做醫療品的素材（布、醫用酒精、草藥、藥品原料）：另外擲，用自己的亂數，原本箱子、敵人身上的東西不會變
//   MED_LOOT：每種容器　MED_SITE：這些建築裡的容器（建築名稱 → 容器種類）　MED_DROPS：敵人身上
export const MED_LOOT = {
  medbox: [{ id: 'loot_cloth', chance: 0.5, n: [1, 3] }, { id: 'loot_alcohol', chance: 0.4, n: [1, 2] }, one('loot_chem', 0.2)],
  cabinet: [{ id: 'loot_cloth', chance: 0.25, n: [1, 2] }, one('loot_alcohol', 0.12), one('loot_herb', 0.06)],
  crate: [{ id: 'loot_cloth', chance: 0.2, n: [1, 3] }, { id: 'loot_herb', chance: 0.12, n: [1, 2] }],
  stash: [{ id: 'loot_cloth', chance: 0.2, n: [1, 2] }, { id: 'loot_herb', chance: 0.35, n: [1, 3] }],
};
export const MED_SITE = {
  hospital: { medbox: [one('loot_chem', 0.4)], cabinet: [{ id: 'loot_alcohol', chance: 0.3, n: [1, 2] }, one('loot_chem', 0.1)] }, // 醫院
  psych: { medbox: [one('loot_chem', 0.3)] }, // 精神病院
  sanatorium: { medbox: [one('loot_chem', 0.3)], cabinet: [one('loot_alcohol', 0.2)] }, // 療養院
};
export const MED_DROPS = {
  scav: [{ id: 'loot_cloth', chance: 0.15, n: [1, 2] }, one('loot_herb', 0.06)],
  merc: [one('loot_alcohol', 0.1), one('loot_chem', 0.12)],
  sniper: [one('loot_alcohol', 0.1), one('loot_chem', 0.12)],
  zombie: [one('loot_cloth', 0.1)],
};
export const FIND_DROPS = {
  scav: [one('loot_phone', 0.03)],
  zombie: [one('loot_phone', 0.06)],
  merc: [one('loot_phone', 0.08), one('loot_laptop', 0.03), one('loot_luxwatch', 0.04)],
  boss: [one('rifle_mil', 0.1), one('loot_luxwatch', 0.25)],
  foreman: [one('rifle_mil', 0.1), one('loot_luxwatch', 0.25)],
  sniper: [one('loot_phone', 0.08), one('loot_laptop', 0.03)],
};

// 0.57 城市下水道：箱子裡的東西比較好、比較多（另外擲，用自己的亂數，市區地上的箱子不變）。
//   rarity：木箱、櫃子、醫療櫃、武器箱的稀有度　safe：保險箱的稀有度　extra：每個箱子最多多幾件　emptyMul：空箱的機率 ×
export const SEWER_LOOT = {
  rarity: { common: 8, uncommon: 27, rare: 38, epic: 21, legendary: 6 },
  safe: { common: 0, uncommon: 0, rare: 40, epic: 45, legendary: 15 },
  extra: 1,
  emptyMul: 0.3,
};
// 0.59 只有城市下水道才有的東西（setupSewerContainers 擲，用下水道自己的亂數）：每種箱子 [{ id, chance, n }]；
// 倉庫（走私者的倉庫）的箱子另外再擲 warehouse。下水道的怪物身上的在 data/enemies.js 的 drops
export const SEWER_FINDS = {
  gunbox: [{ id: 'bow_steel', chance: 0.06, n: [1, 1] }, { id: 'shotgun_drum', chance: 0.1, n: [1, 1] }, { id: 'smg_sup556', chance: 0.06, n: [1, 1] }, { id: 'sniper_amr', chance: 0.04, n: [1, 1] }, { id: 'ammo_bolt_ap', chance: 0.3, n: [4, 8] }],
  safe: [{ id: 'loot_chip', chance: 0.25, n: [1, 1] }, { id: 'smg_sup556', chance: 0.05, n: [1, 1] }, { id: 'bow_steel', chance: 0.05, n: [1, 1] }],
  crate: [{ id: 'loot_mycel', chance: 0.25, n: [1, 3] }, { id: 'melee_wrench', chance: 0.03, n: [1, 1] }],
  cabinet: [{ id: 'loot_mycel', chance: 0.2, n: [1, 2] }, { id: 'melee_wrench', chance: 0.03, n: [1, 1] }],
  medbox: [{ id: 'loot_mycel', chance: 0.3, n: [1, 2] }],
  warehouse: [{ id: 'loot_chip', chance: 0.2, n: [1, 1] }],
};
// 0.60 金色的子彈、金色背包、頭燈、夜視儀（另外擲，用自己的亂數，原本的東西不變）：
//   loot：地上的箱子　sewer：下水道的箱子　boss：Boss 身上　elite：精英傭兵身上（夜視儀只有他們有）
//   id 'gold_ammo'：隨機一種金色子彈（發數照 GOLD_AMMO_N）
export const GOLD_AMMO = ['ammo_9mm_lg', 'ammo_45_lg', 'ammo_12g_lg', 'ammo_556_lg', 'ammo_762_lg', 'ammo_bolt_lg', 'ammo_308_hap'];
export const GOLD_AMMO_N = { ammo_9mm_lg: [10, 20], ammo_45_lg: [8, 16], ammo_12g_lg: [4, 8], ammo_556_lg: [8, 15], ammo_762_lg: [8, 15], ammo_bolt_lg: [3, 6], ammo_308_hap: [4, 8] };
export const GOLD_FINDS = {
  loot: {
    gunbox: [{ id: 'gold_ammo', chance: 0.03 }, { id: 'att_headlamp', chance: 0.03, n: [1, 1] }],
    safe: [{ id: 'gold_ammo', chance: 0.06 }, { id: 'bag_gold', chance: 0.02, n: [1, 1] }],
    cabinet: [{ id: 'att_headlamp', chance: 0.03, n: [1, 1] }],
  },
  sewer: {
    gunbox: [{ id: 'gold_ammo', chance: 0.12 }],
    safe: [{ id: 'gold_ammo', chance: 0.15 }, { id: 'bag_gold', chance: 0.06, n: [1, 1] }],
  },
  boss: [{ id: 'gold_ammo', chance: 0.4 }, { id: 'bag_gold', chance: 0.15, n: [1, 1] }],
  elite: [{ id: 'att_nvg', chance: 0.15, n: [1, 1] }],
};
// 只有某張地圖才有的東西（另外擲，用自己的亂數）：市區地上的保險箱 3% 有下水道鑰匙（下水道裡的不算）
export const MAP_FINDS = {
  city: { safe: [{ id: 'key_sewer', chance: 0.03, n: [1, 1] }] },
};

// 0.48 針劑：另外擲（用自己的亂數，原本箱子、敵人身上的東西不會變）。每一筆 { chance 有沒有, n: [最少, 最多] 幾支, mix 抽哪一種的比重 }
//   傭兵通常有、精英傭兵幾乎都有，Boss 一定有 1～2 支（續命針主要從 Boss 來）；拾荒者很少有
export const NEEDLE_MIX = {
  scav: { med_regen: 1 },
  common: { med_regen: 50, med_morphine: 35, med_adrenaline: 15 },
  good: { med_regen: 25, med_morphine: 20, med_adrenaline: 18, med_guard: 17, med_focus: 15, med_undying: 5 },
  boss: { med_regen: 15, med_morphine: 15, med_adrenaline: 15, med_guard: 20, med_focus: 15, med_undying: 20 },
};
const BOSS_NEEDLES = { chance: 1, n: [1, 2], mix: 'boss' };
export const NEEDLE_DROPS = {
  scav: { chance: 0.05, n: [1, 1], mix: 'scav' },
  merc: { chance: 0.6, n: [1, 1], mix: 'common' },
  elite: { chance: 0.85, n: [1, 2], mix: 'good' },
  sniper: { chance: 0.6, n: [1, 1], mix: 'common' },
  // Boss：祠主、工頭、傭兵指揮官、院長、隧道變異體、巨熊、霧中人、王牌狙擊手、汙水巨獸
  boss: BOSS_NEEDLES, foreman: BOSS_NEEDLES, commander: BOSS_NEEDLES, director: BOSS_NEEDLES, mutant: BOSS_NEEDLES, bear: BOSS_NEEDLES, mistman: BOSS_NEEDLES, sniperboss: BOSS_NEEDLES, sewerboss: BOSS_NEEDLES,
};
export const NEEDLE_LOOT = {
  medbox: { chance: 0.25, n: [1, 1], mix: 'common' },
  cabinet: { chance: 0.03, n: [1, 1], mix: 'common' },
  safe: { chance: 0.15, n: [1, 1], mix: 'good' },
};
export const NEEDLE_SITE = {
  hospital: { medbox: { chance: 0.3, n: [1, 1], mix: 'common' } }, // 醫院
  sanatorium: { medbox: { chance: 0.2, n: [1, 1], mix: 'common' } }, // 療養院
};
