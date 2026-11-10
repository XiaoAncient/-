import { F } from '../sim/tiles.js';

// 搶劫模式（0.64，像 Payday）：2～4 個人一起搶銀樓、銀行，把贓款袋搬上逃亡車。和主遊戲完全分開：
// 錢（贓款）、武器庫、職業都是搶劫自己的，存在存檔的 heist 裡；主遊戲的倉庫、身上的裝備帶不進去。
// 邏輯在 src/sim/heist.js，地圖在 src/sim/mapgen_heist.js。數值集中在這裡，調平衡只改這個檔案。

export const HEIST_MAPS = ['heist_jewelry', 'heist_bank'];

// 職業：出發前選一個。dep：帶的部署物（B 放下）　passive：免費的被動技能（說明）
export const CLASSES = {
  mastermind: { name: '指揮官', dep: 'medbag', passive: '扶隊友快一倍', desc: '隊伍的醫生：醫療包補滿生命、倒地次數歸零。' },
  enforcer: { name: '執法者', dep: 'ammobag', passive: '護甲條多 20%', desc: '扛傷害：彈藥包把每個人的子彈補滿。' },
  technician: { name: '技術員', dep: 'sentry', passive: '自己裝的鑽頭快 20%', desc: '鑽頭和砲塔：哨戒砲塔自動打附近的警察。' },
  ghost: { name: '幽靈', dep: 'ecm', passive: '10% 機率閃過子彈、走路聲音小一半', desc: '靈活：干擾器讓附近的警察一陣一陣暈眩。' },
};
export const CLASS_IDS = Object.keys(CLASSES);

// 部署物（每個人一局一個，B 放在面前）
//   medbag 醫療包：uses 次，按 E 補滿生命、倒地次數歸零
//   ammobag 彈藥包：uses 次，按 E 把身上每一把槍的備用子彈補滿
//   sentry 哨戒砲塔：自動打 range 格內看得到的警察，ammo 發打完就停；rpm 每分鐘幾發、dmg 一發的傷害、pen 穿甲、spread 散佈（度）
//   ecm 干擾器：放下後 dur 秒內，每 every 秒讓 radius 格內的警察暈 stun 秒（站著亂轉、不開槍）
export const DEPLOYS = {
  medbag: { name: '醫療包', uses: 4 },
  ammobag: { name: '彈藥包', uses: 4 },
  sentry: { name: '哨戒砲塔', ammo: 180, range: 13, rpm: 420, dmg: 21, pen: 3, spread: 4, speed: 80, turn: 4, weapon: 'lmg_556' },
  ecm: { name: '干擾器', dur: 12, every: 2, radius: 10, stun: 1.6 },
};

// 職業、生命、護甲、倒地
//   armor：護甲條（照防彈衣的等級 1～6；0 是沒穿）　regenDelay：幾秒沒被打到開始回護甲　regenTime：從 0 回滿要幾秒
//   downs：可以倒地幾次（再倒一次就直接被捕；醫療包歸零）　firstAid：帶幾個急救包（H：回血；沒有隊友站著的時候倒地也能自己爬起來）
//   enforcer：執法者的護甲倍率　revive：指揮官扶人的時間倍率　drill：技術員裝的鑽頭的速度倍率　dodge：幽靈閃過子彈的機率　quiet：幽靈的腳步聲倍率
export const HEIST = {
  armor: [0, 30, 45, 60, 80, 100, 125],
  regenDelay: 3,
  regenTime: 1.5,
  downs: 3,
  firstAid: 2,
  grenades: 2,
  enforcer: 1.2,
  revive: 0.5,
  drill: 1.2,
  dodge: 0.1,
  quiet: 0.5,
  copDmg: 0.5, // 警察、保全打玩家的傷害倍率（Payday 普通難度的感覺；之後的難度分級調這個）
  // 子彈（任務供應，不扣倉庫）：每一把槍的備用子彈 = 彈匣 × mags（主武器、副武器各自的上下限）；霰彈槍一半鹿彈一半獨頭彈
  mags: 4,
  reserve: { primary: [40, 240], secondary: [30, 120] },
  ammoTier: 2, // 穿甲彈（12 號是獨頭彈，另外給一樣多的鹿彈）
  pickup: 0.35, // 警察死掉掉一盒子彈的機率（走過去自動撿：每一把槍補上限的 25%）
  pickupFrac: 0.25,
  pickupLife: 30,
  allOut: 0.1, // 沒有人被抓（大家都上了車）：多 10%
  escapeHold: 2, // 大家都站在車旁邊幾秒就出發
  bodies: 20, // 警察的屍體留幾秒
  maxBodies: 30,
};

// 贓款袋：value 一袋多少錢　speed 背著走的速度倍率　sprint 背著能不能跑　throw 丟多遠（格）
export const BAGS = {
  money: { name: '錢袋', value: 6000, speed: 0.9, sprint: true, throw: 6 },
  jewel: { name: '珠寶袋', value: 3000, speed: 0.95, sprint: true, throw: 6.5 },
  gold: { name: '金條袋', value: 12000, speed: 0.65, sprint: false, throw: 3.5 },
};
export const BAG_KINDS = Object.keys(BAGS);

// 武器庫（贓款買的，買了就是你的）：主武器、副武器、防彈衣（等級 1～6）。price 0 是一開始就有的
export const ARMORY = {
  primary: {
    smg_worn: 0, shotgun_pump: 8000, rifle_carbine: 12000, smg_compact: 15000, smg_45: 15000, shotgun_police: 20000,
    rifle_ar: 25000, rifle_556: 30000, rifle_marksman: 35000, shotgun_auto: 45000, smg_rapid: 45000,
    rifle_battle: 60000, rifle_dmr: 60000, lmg_556: 80000, rifle_mil: 120000,
  },
  secondary: { pistol_service: 0, pistol_revolver: 6000, pistol_45: 9000, shotgun_short: 12000, pistol_auto: 14000 },
  armor: [0, 0, 0, 15000, 35000, 60000, 100000],
};
export const STARTER = { primary: 'smg_worn', secondary: 'pistol_service', armor: 2, cls: 'enforcer' };

// 警察：每一波（突擊）場上最多幾個（cap，再照人數 × (0.4 + 0.2 × 人數)：單人 6 成、4 個人 1.2 倍，最多 maxAlive）、每隔幾秒來一個（every）、哪一種的權重（mix）。
// 超過表的波數照最後一個。snipers：這一波開始時場上要有幾個狙擊手
export const POLICE = {
  maxAlive: 20,
  cap: [10, 13, 16, 18, 20],
  every: [3.2, 2.4, 2, 1.7, 1.4],
  mix: [{ cop: 80, swat: 20 }, { cop: 50, swat: 40, heavy: 10 }, { cop: 30, swat: 50, heavy: 20 }, { cop: 20, swat: 50, heavy: 30 }],
  snipers: [0, 1, 1, 2],
  far: 12, // 出生的地方離玩家至少幾格（太近的入口不用）
  hunt: 2.5, // 沒在交戰的警察每隔幾秒重新找一次玩家在哪裡
};
export const POLICE_TYPES = ['cop', 'swat', 'heavy', 'hsniper'];

// 鑽頭：time 鑽幾秒　jams 會卡住幾次（隨機）　fix 卡住了按住 E 幾秒修好　place 按住 E 幾秒裝上去
export const DRILL = { place: 1.5, fix: 2, noise: 30 };
// 珠寶櫃：按住 E 幾秒打破拿走
export const SMASH = 1.2;

// 每一張搶劫地圖：
//   w、h：大小　open：從屋頂（擋住一切的區塊）挖出來的空地 [x, y, 寬, 高, 地面]　building：目標建築（模板：x、y 左上角，rows 一個字元一格）
//   covers：掩體 [x, y, 種類]（v 廢車 3×2、x 沙包、T 樹）　vans：逃亡車可能停的地方（每局隨機一個；zone 是上車的範圍）
//   police：警察進來的地方　snipers：狙擊手出現的地方　alarm：警報響了幾秒後警察到　assault：一波突擊幾秒　rest：喘息幾秒
//   minBags：搬上車幾袋才能走　drill：金庫門、保險櫃要鑽幾秒、卡住幾次　money／gold：金庫裡幾袋（隨機，從 M／G 的位置挑）
//   guards：保全幾個（從 g 的位置挑）
// building 的字元：# 牆　. 地板　W 窗　D 門　C 櫃台　k 櫃子（擺設）　J 珠寶櫃　V 金庫門（兩格）　Z 保險櫃　K 門禁門
//   M 錢袋的位置　G 金條袋的位置　h 門禁卡可能在的地方　g 保全
export const HEIST_LAYOUTS = {
  heist_jewelry: {
    name: '銀樓', w: 56, h: 44,
    open: [
      [13, 1, 32, 4, F.CONCRETE], // 後巷
      [13, 1, 4, 15, F.CONCRETE], // 西邊的小路
      [39, 1, 6, 15, F.CONCRETE], // 東邊的小路
      [0, 16, 56, 2, F.CONCRETE], // 人行道
      [0, 18, 56, 6, F.ASPHALT], // 大街
      [0, 24, 56, 2, F.CONCRETE],
      [18, 26, 20, 10, F.ASPHALT], // 停車場
      [26, 36, 4, 8, F.ASPHALT], // 停車場的出口
    ],
    building: {
      x: 17, y: 5, floor: F.WOOD,
      rows: [
        '##########D###########',
        '#....#..........#k..k#',
        '#.Z..D..........D..g.#',
        '#....#..........#....#',
        '######..........######',
        '#..J...J......J...J..#',
        '#....................#',
        '#......CC......CC....#',
        '#..J...J......J...J..#',
        '#.........g..........#',
        '####WWW##DD##WWW######',
      ],
    },
    covers: [[6, 19, 'v'], [33, 21, 'v'], [44, 18, 'v'], [21, 32, 'v'], [31, 28, 'v'], [10, 25, 'T'], [44, 24, 'T'], [2, 21, 'x'], [2, 22, 'x'], [53, 19, 'x'], [53, 20, 'x']],
    vans: [
      { x: 47, y: 21, zone: [45, 20, 53, 24] },
      { x: 20, y: 28, zone: [19, 27, 26, 31] },
    ],
    police: [[0.5, 20.5], [55.5, 20.5], [27.5, 43.5], [13.5, 2.5]],
    snipers: [[3.5, 25], [52.5, 25]],
    alarm: 25, assault: 80, rest: 25,
    minBags: 3,
    drill: { time: 45, jams: [1, 2] },
    safeBags: ['jewel', 'jewel', 'money'],
    guards: 2,
  },
  heist_bank: {
    name: '銀行', w: 70, h: 52,
    open: [
      [14, 2, 44, 4, F.CONCRETE], // 後巷
      [14, 2, 4, 28, F.CONCRETE], // 西邊的小路
      [52, 2, 6, 28, F.CONCRETE], // 東邊的小路
      [0, 30, 70, 2, F.CONCRETE], // 人行道
      [0, 32, 70, 6, F.ASPHALT], // 大街
      [0, 38, 70, 2, F.CONCRETE],
      [32, 40, 6, 12, F.ASPHALT], // 南邊的巷子
    ],
    building: {
      x: 18, y: 6, floor: F.CONCRETE,
      rows: [
        '##################################',
        '#M.M.M.M.M.M###k......k#k.......k#',
        '#...........###...h....#....h....#',
        '#G.G.....G.G###........#.........#',
        '#...........###k.......#........k#',
        '#M.........M######D#########D#####',
        '#...........###..................#',
        '#M.........M###........g.........#',
        '######VV#######..................D',
        '#.............#..................#',
        '#.............K..................#',
        '#.............#..................#',
        '###############CCCCCCCCCCCCCCDCCC#',
        '#................................#',
        '#................................#',
        '#....#......................#....#',
        '#................................#',
        '#.........g..........g...........#',
        '#................................#',
        '#....#......................#....#',
        '#................................#',
        '#................................#',
        '#................................#',
        '####WWW###WWW##DDDD###WWW###WWW###',
      ],
    },
    covers: [[12, 33, 'v'], [25, 35, 'v'], [41, 33, 'v'], [59, 35, 'v'], [22, 39, 'T'], [47, 39, 'T'], [12, 38, 'x'], [13, 38, 'x'], [55, 31, 'x'], [56, 31, 'x'], [2, 33, 'x'], [2, 34, 'x'], [67, 35, 'x'], [67, 36, 'x']],
    vans: [
      { x: 4, y: 34, zone: [3, 33, 10, 37] },
      { x: 44, y: 2, zone: [42, 2, 50, 6] },
    ],
    police: [[0.5, 34.5], [69.5, 34.5], [34.5, 51.5], [56.5, 2.5]],
    snipers: [[2.5, 39], [67.5, 39]],
    alarm: 35, assault: 110, rest: 30,
    minBags: 4,
    drill: { time: 120, jams: [2, 3] },
    money: [6, 8],
    gold: [2, 3],
    guards: 3,
  },
};

// 出發前選的（存檔的 heist.pick、連線送來的）：只收認得的；不認得的換成一開始就有的
export function cleanPick(v) {
  const o = v && typeof v === 'object' ? v : {};
  return {
    primary: typeof o.primary === 'string' && Object.hasOwn(ARMORY.primary, o.primary) ? o.primary : STARTER.primary,
    secondary: typeof o.secondary === 'string' && Object.hasOwn(ARMORY.secondary, o.secondary) ? o.secondary : STARTER.secondary,
    armor: Number.isInteger(o.armor) && o.armor >= 0 && o.armor <= 6 ? o.armor : STARTER.armor,
    cls: typeof o.cls === 'string' && Object.hasOwn(CLASSES, o.cls) ? o.cls : STARTER.cls,
  };
}

// 存檔裡搶劫的部分（錢、買過的東西、選的裝備、紀錄）：壞掉的換成新的
export function cleanHeistSave(v) {
  const o = v && typeof v === 'object' ? v : {};
  const own = (list, ok) => [...new Set((Array.isArray(list) ? list : []).filter(ok))];
  const guns = own(o.guns, (id) => typeof id === 'string' && (Object.hasOwn(ARMORY.primary, id) || Object.hasOwn(ARMORY.secondary, id)));
  const armor = own(o.armor, (c) => Number.isInteger(c) && c >= 1 && c <= 6);
  for (const [id, price] of [...Object.entries(ARMORY.primary), ...Object.entries(ARMORY.secondary)]) if (!price && !guns.includes(id)) guns.push(id);
  ARMORY.armor.forEach((price, c) => c >= 1 && !price && !armor.includes(c) && armor.push(c));
  const pick = cleanPick(o.pick);
  if (!guns.includes(pick.primary)) pick.primary = STARTER.primary;
  if (!guns.includes(pick.secondary)) pick.secondary = STARTER.secondary;
  if (pick.armor && !armor.includes(pick.armor)) pick.armor = STARTER.armor;
  const n = (x) => (Number.isInteger(x) && x >= 0 ? Math.min(x, 1e9) : 0);
  return { cash: n(o.cash), guns, armor: armor.sort((a, b) => a - b), pick, runs: n(o.runs), wins: n(o.wins), best: n(o.best) };
}

// 武器庫：買（贓款夠、還沒有）。kind：primary、secondary、armor（key 是等級）。回傳錯誤訊息（成功是 null）
export function heistBuy(save, kind, key) {
  const price = kind === 'armor' ? ARMORY.armor[key] : ARMORY[kind]?.[key];
  if (!Number.isInteger(price)) return '武器庫沒有這個';
  const owned = kind === 'armor' ? save.armor.includes(key) : save.guns.includes(key);
  if (owned) return '已經有了';
  if (save.cash < price) return `贓款不夠（要 ${price.toLocaleString()} 元）`;
  save.cash -= price;
  if (kind === 'armor') save.armor = [...save.armor, key].sort((a, b) => a - b);
  else save.guns.push(key);
  heistEquip(save, kind, key);
  return null;
}

// 帶這一個進去（要已經有了；防彈衣 0 是不穿）。回傳錯誤訊息（成功是 null）
export function heistEquip(save, kind, key) {
  if (kind === 'cls') {
    if (!Object.hasOwn(CLASSES, key)) return '沒有這個職業';
    save.pick.cls = key;
    return null;
  }
  if (kind === 'armor') {
    if (key !== 0 && !save.armor.includes(key)) return '還沒有這件防彈衣';
    save.pick.armor = key;
    return null;
  }
  if (!Object.hasOwn(ARMORY[kind] ?? {}, key) || !save.guns.includes(key)) return '還沒有這把槍';
  save.pick[kind] = key;
  return null;
}
