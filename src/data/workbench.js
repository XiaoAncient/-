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

// 修到滿要花多少：{ points, money, materials: { 物品 id: 數量 } }。discount：工具組的修理費折扣（0～1）
export function benchRepairCost(gear, discount = 0) {
  const points = Math.max(0, Math.ceil(gear.max - gear.dur));
  const sets = Math.ceil(points / BENCH_POINTS_PER_SET);
  const table = BENCH_MATERIALS.find((m) => gear.cls <= m.maxCls) ?? BENCH_MATERIALS[BENCH_MATERIALS.length - 1];
  const materials = {};
  for (const [id, n] of Object.entries(table.items)) if (sets > 0) materials[id] = n * sets;
  return { points, money: Math.round(points * (BENCH_COST_PER_POINT[gear.cls] ?? 60) * (1 - discount)), materials };
}

// ---------- 做配件（工作檯的「配件」分頁，配件台 2、3 級） ----------
// lv：配件台要幾級。規則和做子彈一樣：光是錢就比做出來的配件賣給商人拿到的多（不能拿來賺錢），
// 加上素材大約是配件的價值（比跟商人買便宜一點）。滅音器做不出來，只能找
export const ATT_RECIPES = {
  att_grip: { lv: 2, money: 300, mats: { loot_screws: 3, loot_tape: 1 } },
  att_light: { lv: 2, money: 380, mats: { loot_battery: 2, loot_screws: 2 } },
  att_headlamp: { lv: 2, money: 450, mats: { loot_battery: 2, loot_screws: 2, loot_tape: 1 } }, // 0.60 頭盔的頭燈
  att_reddot: { lv: 2, money: 600, mats: { loot_radio: 1, loot_battery: 1 } },
  att_brake: { lv: 2, money: 700, mats: { loot_screws: 5, loot_tape: 1 } },
  att_laser: { lv: 3, money: 1100, mats: { loot_radio: 2, loot_battery: 2 } },
  att_magext: { lv: 3, money: 1000, mats: { loot_screws: 6, loot_tape: 3 } },
  att_scope: { lv: 3, money: 1600, mats: { loot_radio: 2, loot_core: 1 } },
};

// ---------- 做醫療品（工作檯的「做醫療品」分頁，醫療站 1～3 級） ----------
// lv：醫療站要幾級　n：做出幾個。規則和做子彈一樣：光是錢就比做出來的賣給商人拿到的多（不能拿來賺錢），
// 加上素材（照原價算）比跟商人買便宜一點。素材有新的（布、醫用酒精、草藥、藥品原料），也有用便宜的醫療品做好的
export const MED_RECIPES = {
  med_bandage: { lv: 1, n: 2, money: 100, mats: { loot_cloth: 2 } },
  med_splint: { lv: 1, n: 1, money: 60, mats: { loot_cloth: 1, loot_tape: 1 } },
  med_regen: { lv: 2, n: 1, money: 320, mats: { loot_herb: 2, loot_alcohol: 1 } },
  med_morphine: { lv: 2, n: 1, money: 300, mats: { loot_herb: 3 } },
  med_energy: { lv: 2, n: 1, money: 140, mats: { loot_herb: 3 } },
  med_firstaid: { lv: 2, n: 1, money: 360, mats: { med_bandage: 2, loot_alcohol: 1 } },
  med_military: { lv: 3, n: 1, money: 1860, mats: { med_firstaid: 1, loot_chem: 1, loot_alcohol: 1 } },
  med_adrenaline: { lv: 3, n: 1, money: 1280, mats: { loot_chem: 2 } },
  med_guard: { lv: 3, n: 1, money: 950, mats: { loot_chem: 2, loot_alcohol: 1 } },
  med_focus: { lv: 3, n: 1, money: 850, mats: { loot_chem: 1, loot_herb: 3 } },
  med_surgery: { lv: 3, n: 1, money: 2600, mats: { med_military: 1, loot_chem: 2, loot_alcohol: 2 } },
};

// ---------- 分解（工作檯的「分解」分頁） ----------
// 把用不到的東西拆成素材。拆出來的素材總共值「賣價 × 比例」，一定比直接賣給商人少（素材照原價收購）；
// 好處是升級、修理缺的素材自己拆得出來。工具組升級會提高比例、降低修理費。
export const DISMANTLE_RATE = [0.5, 0.65, 0.8]; // 工具組 0、1、2 級
export const REPAIR_DISCOUNT = [0, 0.15, 0.3]; // 工具組 0、1、2 級：工作檯修理費打折

// 拆成哪幾種素材、各佔幾成（加起來是 1）。照價值高的排前面：
// 前面的湊不滿一個，零頭留給後面的（最後一種拿剩下的全部），所以便宜的東西大多拆出螺絲、膠帶。
// 每種素材一次最多拆出一疊（例如螺絲 10 個、膠帶 5 個），很貴的東西拆了很虧，賣掉比較好
export const DISMANTLE = {
  weapon: [['loot_radio', 0.35], ['loot_powder', 0.15], ['loot_tape', 0.2], ['loot_screws', 0.3]],
  melee: [['loot_tape', 0.4], ['loot_screws', 0.6]],
  armor: [['loot_radio', 0.3], ['loot_tape', 0.4], ['loot_screws', 0.3]],
  helmet: [['loot_radio', 0.3], ['loot_tape', 0.35], ['loot_screws', 0.35]],
  backpack: [['loot_hide', 0.5], ['loot_tape', 0.5]],
  ammo: [['loot_powder', 1]],
  attachment: [['loot_radio', 0.4], ['loot_tape', 0.2], ['loot_screws', 0.4]],
};
// 貴重品裡拆得開的（電子、機械類）；其他貴重品直接賣比較好
export const DISMANTLE_ITEMS = {
  loot_camera: [['loot_radio', 0.7], ['loot_battery', 0.3]],
  loot_drive: [['loot_radio', 1]],
  loot_lamp: [['loot_battery', 1]],
  loot_pocketwatch: [['loot_screws', 1]],
  loot_phone: [['loot_radio', 0.6], ['loot_battery', 0.4]],
  loot_laptop: [['loot_radio', 0.7], ['loot_battery', 0.3]],
};

// 修到滿（呼叫前要先確認錢和素材夠，並扣掉）
export function benchRepair(gear) {
  gear.dur = gear.max;
}
