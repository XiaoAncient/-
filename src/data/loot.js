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
  gunbox: {
    name: '武器箱',
    count: [1, 3],
    empty: 0,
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

// 箱子裡抽到子彈時一次有幾發（依口徑）
// 做子彈的素材（火藥、碳化鎢彈芯）：另外擲的獨立機率（不是類別權重），用另一個亂數，原本的箱子、敵人身上的東西完全不變
//   EXTRA_LOOT：每個容器（空的也算）　SITE_LOOT：炸藥庫、火藥庫建築裡的容器（保險箱不算）　EXTRA_DROPS：敵人身上
//   每一筆：{ id, chance, n: [最少, 最多] }
export const EXTRA_LOOT = {
  crate: [{ id: 'loot_powder', chance: 0.12, n: [1, 2] }],
  stash: [{ id: 'loot_powder', chance: 0.1, n: [1, 2] }],
  gunbox: [{ id: 'loot_powder', chance: 0.4, n: [2, 4] }, { id: 'pistol_silenced', chance: 0.008, n: [1, 1] }],
  safe: [{ id: 'pistol_silenced', chance: 0.008, n: [1, 1] }],
};
export const SITE_LOOT = {
  bunker: {
    crate: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    cabinet: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    gunbox: [{ id: 'loot_powder', chance: 1, n: [2, 4] }, { id: 'loot_core', chance: 0.25, n: [1, 1] }],
  },
  magazine: {
    crate: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    cabinet: [{ id: 'loot_powder', chance: 1, n: [2, 4] }],
    gunbox: [{ id: 'loot_powder', chance: 1, n: [2, 4] }, { id: 'loot_core', chance: 0.25, n: [1, 1] }],
  },
};
// 拿槍的敵人（拾荒者、傭兵、祠主、工頭）身上一定有繃帶：1 個或 2 個（各一半）
const BANDAGE2 = { id: 'med_bandage', chance: 1, n: [1, 2] };
export const EXTRA_DROPS = {
  scav: [{ id: 'loot_powder', chance: 0.15, n: [1, 1] }, BANDAGE2],
  merc: [{ id: 'loot_powder', chance: 0.5, n: [1, 2] }, { id: 'loot_core', chance: 0.1, n: [1, 1] }, { id: 'pistol_silenced', chance: 0.03, n: [1, 1] }, BANDAGE2],
  boss: [{ id: 'loot_core', chance: 1, n: [1, 1] }, BANDAGE2],
  foreman: [{ id: 'loot_core', chance: 1, n: [1, 1] }, BANDAGE2],
  zombie: [{ id: 'med_bandage', chance: 0.5, n: [1, 1] }], // 霧屍：一半的機率有 1 個繃帶
};

export const AMMO_ROLL = { '308': [4, 12], '12g': [5, 15], bolt: [3, 8], default: [10, 30] };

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

// 另外擲的裝備（夾板、止血帶、閃光彈、汽油彈）：每個容器照種類擲，用自己的亂數，原本箱子裡的東西不會變
// 夾板要好拿：醫療櫃常常有，櫃子、木箱、藏匿點也可能有（商人也一定有賣、免費補給也給）
export const EXTRA_GEAR = {
  medbox: [{ id: 'med_splint', chance: 0.6, n: [1, 2] }, { id: 'med_tourniquet', chance: 0.35, n: [1, 1] }],
  cabinet: [{ id: 'med_splint', chance: 0.18, n: [1, 1] }, { id: 'med_tourniquet', chance: 0.08, n: [1, 1] }],
  crate: [{ id: 'med_splint', chance: 0.06, n: [1, 1] }, { id: 'throw_flash', chance: 0.015, n: [1, 1] }, { id: 'throw_molotov', chance: 0.02, n: [1, 1] }],
  stash: [{ id: 'med_splint', chance: 0.12, n: [1, 1] }, { id: 'med_tourniquet', chance: 0.06, n: [1, 1] }, { id: 'throw_molotov', chance: 0.03, n: [1, 1] }],
  gunbox: [{ id: 'throw_flash', chance: 0.2, n: [1, 1] }, { id: 'throw_molotov', chance: 0.15, n: [1, 1] }],
};

// 敵人身上的投擲物：帶幾個照以前的手榴彈（傭兵、Boss 2 個，拾荒者一成的人 1 個，見 data/enemies.js 的 grenades），
// 每一個是什麼照這個比重另外擲（用出生位置決定，不動到原本的亂數）。傭兵可能同時帶好幾種
export const NPC_THROW_MIX = { throw_frag: 0.5, throw_flash: 0.25, throw_molotov: 0.25 };
