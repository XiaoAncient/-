// 安全屋工作檯的修理價格：修理防彈衣、頭盔（介面在 src/ui/shop.js）。
// 和野外的修補包不同，工作檯修理不會降低最大耐久，但要花錢和素材；護甲等級越高越貴。

// 做子彈（工作檯的「做子彈」分頁，要先蓋裝彈台）：成品 id → { n 發數, money 錢, mats 素材 }
// 規則：裝彈台幾級，就做得出幾階的子彈；幾階的子彈就要幾個火藥，高穿甲彈另外要 1 個碳化鎢彈芯。配方不吃子彈。
// 錢 = round((商人每發價 × 發數 × 目標比例 − 素材賣價) / 10) × 10，目標比例 1、2 階 0.75，3 階 0.85
//（做起來比跟商人買便宜一點，但光是錢就比做出來的子彈賣回去的多，不能拿來賺錢）。.308 高穿甲彈（傳說）不能做
export const AMMO_RECIPES = {
  ammo_9mm: { n: 20, money: 70, mats: { loot_powder: 1 } },
  ammo_45: { n: 20, money: 110, mats: { loot_powder: 1 } },
  ammo_12g: { n: 20, money: 160, mats: { loot_powder: 1 } },
  ammo_556: { n: 20, money: 200, mats: { loot_powder: 1 } },
  ammo_762: { n: 20, money: 260, mats: { loot_powder: 1 } },
  ammo_308: { n: 10, money: 370, mats: { loot_powder: 1 } },
  ammo_bolt: { n: 10, money: 230, mats: { loot_powder: 1 } },
  ammo_9mm_ap: { n: 10, money: 100, mats: { loot_powder: 2 } },
  ammo_45_ap: { n: 10, money: 160, mats: { loot_powder: 2 } },
  ammo_12g_ap: { n: 10, money: 300, mats: { loot_powder: 2 } },
  ammo_556_ap: { n: 10, money: 370, mats: { loot_powder: 2 } },
  ammo_762_ap: { n: 10, money: 450, mats: { loot_powder: 2 } },
  ammo_308_ap: { n: 5, money: 670, mats: { loot_powder: 2 } },
  ammo_bolt_ap: { n: 5, money: 420, mats: { loot_powder: 2 } },
  ammo_9mm_hap: { n: 10, money: 370, mats: { loot_powder: 3, loot_core: 1 } },
  ammo_45_hap: { n: 10, money: 500, mats: { loot_powder: 3, loot_core: 1 } },
  ammo_12g_hap: { n: 5, money: 630, mats: { loot_powder: 3, loot_core: 1 } },
  ammo_556_hap: { n: 5, money: 760, mats: { loot_powder: 3, loot_core: 1 } },
  ammo_762_hap: { n: 5, money: 880, mats: { loot_powder: 3, loot_core: 1 } },
};

// 每修 1 點耐久要多少錢（依護甲等級）
export const BENCH_COST_PER_POINT = { 1: 4, 2: 8, 3: 15, 4: 25, 5: 40, 6: 60 };

// 每修 20 點（不滿 20 點也算一份）要的素材
export const BENCH_MATERIALS = [
  { maxCls: 2, items: { loot_tape: 1 } },
  { maxCls: 4, items: { loot_tape: 1, loot_screws: 2 } },
  { maxCls: 6, items: { loot_tape: 1, loot_screws: 2, loot_radio: 1 } },
];
export const BENCH_POINTS_PER_SET = 20;

// 修到滿要花多少：{ points, money, materials: { 物品 id: 數量 } }
export function benchRepairCost(gear) {
  const points = Math.max(0, Math.ceil(gear.max - gear.dur));
  const sets = Math.ceil(points / BENCH_POINTS_PER_SET);
  const table = BENCH_MATERIALS.find((m) => gear.cls <= m.maxCls) ?? BENCH_MATERIALS[BENCH_MATERIALS.length - 1];
  const materials = {};
  for (const [id, n] of Object.entries(table.items)) if (sets > 0) materials[id] = n * sets;
  return { points, money: points * (BENCH_COST_PER_POINT[gear.cls] ?? 60), materials };
}

// 修到滿（呼叫前要先確認錢和素材夠，並扣掉）
export function benchRepair(gear) {
  gear.dur = gear.max;
}
