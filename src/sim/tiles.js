// 地圖分兩層：地面（floor）與地物（block）。
// 視線、碰撞、子彈、聲音都讀這張表，規則只寫在這裡。

export const F = { GRASS: 0, DIRT: 1, GRAVEL: 2, WOOD: 3, CONCRETE: 4, WATER: 5, RAIL: 6, PLANK: 7, ASPHALT: 8 };

// noiseMul：腳步聲倍率　speedMul：移動速度倍率
export const FLOOR_INFO = [
  { name: '草地', noiseMul: 0.6, speedMul: 1 },
  { name: '泥土', noiseMul: 0.8, speedMul: 1 },
  { name: '碎石', noiseMul: 1.2, speedMul: 1 },
  { name: '木地板', noiseMul: 1.0, speedMul: 1 },
  { name: '水泥', noiseMul: 1.0, speedMul: 1 },
  { name: '淺水', noiseMul: 1.3, speedMul: 0.55 },
  { name: '鐵軌', noiseMul: 1.2, speedMul: 1 },
  { name: '木板橋', noiseMul: 1.6, speedMul: 1 }, // 會嘎吱響
  { name: '柏油路', noiseMul: 1.0, speedMul: 1 },
];

export const B = {
  NONE: 0,
  WALL: 1,
  WINDOW: 2,
  DOOR: 3,
  DOOR_OPEN: 4,
  TREE: 5,
  BUSH: 6,
  ROCK: 7,
  FENCE: 8,
  CRATE: 9,
  CABINET: 10,
  MEDBOX: 11,
  GUNBOX: 12,
  SAFE: 13,
  DEEP: 14, // 深水：過不去，但看得穿、子彈打得過去
  GENERATOR: 15, // 發電機（北方流籠撤離要先啟動）
  STASH: 16, // 野外的藏匿點（樹下的背包、鐵盒），每局位置不同
  BARRIER: 17, // 沙包路障：看得過去，但擋子彈（掩體）
  WRECK: 18, // 廢棄車輛：擋視線也擋子彈
  // 安全屋
  STASHBOX: 19, // 倉庫箱
  BENCH: 20, // 工作檯
  COUNTER: 21, // 商人的櫃台
  EXIT: 22, // 出發的門
  LOCKED: 23, // 上鎖的鐵門：要有對的鑰匙才打得開（開了就變成開著的門）
  CAVE: 24, // 岩壁：坑道、山壁（和牆一樣擋住一切）
  MAPTABLE: 25, // 安全屋的地圖桌（看所有地圖）
  BOARD: 26, // 安全屋牆上的筆記（基礎知識）
  BARRIER_DMG: 27, // 被打到一半的沙包（一樣擋子彈，再打就沒了）
  ROOF: 28, // 大樓的屋頂（市區：外面只看得到大樓的外殼，和牆一樣擋住一切）
  VOID: 29, // 室內樓層之間的空白（全黑，擋住一切）
  ENTRANCE: 30, // 大樓的大門（按 E 進出：外面的大門 ↔ 1 樓的大門）
  STAIRS: 31, // 樓梯（按 E 上下樓）
  // 殭屍模式（src/sim/zombies.js）
  BOARDS_0: 32, // 窗戶的木板：BOARDS_0 + 幾片（0～6）。殭屍在窗外一片一片拆，玩家按住 E 釘回去
  BOARDS_6: 38,
  BUYDOOR: 39, // 堵住的門（花分數打開）
  WALLBUY: 40, // 牆上粉筆畫的槍（按 E 花分數買）
  MYSTERYBOX: 41, // 神秘箱
  BED: 42, // 病床（擺設）
  PERK: 43, // 能力飲料機（殭屍模式；哪一種看位置，見 data/asylum.js）
  AMMOBOX: 44, // 彈藥箱（殭屍模式：花分數補滿手上那把槍，每回合一次）
  PAP: 45, // 強化台（殭屍模式：花分數強化手上那把槍）
  TURRETBOX: 46, // 機槍塔箱（殭屍模式：花分數買一座機槍塔，按 B 放下）
  TRAP: 47, // 陷阱的開關（殭屍模式：在牆上，花分數開門口的電網／火牆）
  FLAMEBOX: 48, // 火焰塔箱（殭屍模式：花分數買一座火焰塔，按 B 放下）
  // 0.57 城市下水道（市區）：街上的人孔蓋 ↔ 下水道的爬梯，按 E 傳送（portals.js）。鎖著的要下水道鑰匙，打開之後大家都能進出
  MANHOLE: 49,
  MANHOLE_LOCKED: 50,
  RELOADER: 51, // 野外的裝彈台（0.57）：按 E 用身上的火藥做子彈（reloader.js）
  BREAKER: 52, // 城市下水道抽水站的電閘（0.60）：按住 E 拉下來，下水道才有電、排水口才會開（power.js）
  BREAKER_ON: 53, // 拉下來的電閘
  // 搶劫模式（0.64，src/sim/heist.js）
  VAULT: 54, // 金庫門（裝鑽頭鑽開：變成地板）
  HSAFE: 55, // 保險櫃（裝鑽頭鑽開）
  HSAFE_OPEN: 56, // 鑽開的保險櫃
  DISPLAY: 57, // 珠寶櫃（按住 E 打破，拿走一袋珠寶）
  DISPLAY_BROKEN: 58, // 打破的珠寶櫃
  CARDDOOR: 59, // 門禁門（有門禁卡按 E 打開）
  VAN: 60, // 逃亡車
  CONSOLE: 61, // 保全室的電腦（0.66：按住 E 讓監視器重播畫面）
  SHELF: 62, // 名牌包的架子（0.66：按住 E 拿一袋名牌包）
  SHELF_EMPTY: 63, // 拿空的架子
  // 0.68 運鈔車、警察局
  ARMORED: 64, // 運鈔車的車身（4 × 2 格）
  TRUCKDOOR: 65, // 運鈔車的後門（裝鑽頭鑽開）
  TRUCKDOOR_OPEN: 66, // 鑽開的後門
  LOCKER: 67, // 證物櫃（按住 E 打開：證物、關鍵證物或空的）
  LOCKER_OPEN: 68, // 打開的證物櫃
  GUNRACK: 69, // 槍械架（按住 E 拿一箱武器）
  GUNRACK_EMPTY: 70, // 拿空的槍械架
  RECORDS: 71, // 檔案室的電腦（按住 E 查出關鍵證物在哪一櫃）
  // 0.70 搶劫地圖的掩體、窗戶
  PLANTER: 72, // 花台（擋路、擋子彈，看得穿：躲在後面還看得到外面）
  TELLER: 73, // 大理石櫃台（搶劫地圖的櫃台：擋子彈，看得穿，袋子、投擲物丟得過去）
  WINDOW_BROKEN: 74, // 打破的窗戶（搶劫模式：子彈、爆炸打破；翻得過去，比較慢）
  DUMPSTER: 75, // 0.75 垃圾子母車（搶劫地圖的後巷：屍袋丟進去藏起來；擋視線、擋子彈）
  // 0.86 火車模式的搜刮站
  COALPILE: 76, // 煤堆（搜得到很多煤袋）
  TOOLBOX: 77, // 工具箱（零件、砲塔彈藥）
};

// solid：擋移動　opaque：擋視線　bulletproof：擋子彈
export const BLOCK_INFO = [
  { name: '', solid: false, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '牆', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '窗', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '門', solid: true, opaque: true, bulletproof: false, speedMul: 1 },
  { name: '開著的門', solid: false, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '樹', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '灌木', solid: false, opaque: true, bulletproof: false, speedMul: 0.6 },
  { name: '岩石', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '圍籬', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '木箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '櫃子', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '醫療櫃', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '武器箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '保險箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '深水', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '發電機', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '藏匿點', solid: false, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '沙包', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '廢棄車輛', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '倉庫箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '工作檯', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '櫃台', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '出發的門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '上鎖的門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '岩壁', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '地圖桌', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '牆上的筆記', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '破掉的沙包', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '大樓', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '大門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '樓梯', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  // 窗戶的木板（0～6 片）：擋得住人和殭屍，但看得穿、子彈打得過去
  ...Array.from({ length: 7 }, (_, n) => ({ name: n ? `窗戶（${n} 片木板）` : '窗戶（木板被拆光了）', solid: true, opaque: false, bulletproof: false, speedMul: 1 })),
  { name: '堵住的門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '牆上的槍', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '神秘箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '病床', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '能力飲料機', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '彈藥箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '強化台', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '機槍塔箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '陷阱的開關', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '火焰塔箱', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '人孔', solid: false, opaque: false, bulletproof: false, speedMul: 1 }, // 平的蓋子（下水道裡是爬梯）：走得過去
  { name: '鎖著的人孔蓋', solid: false, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '裝彈台', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '電閘', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '電閘', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '金庫門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '保險櫃', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '打開的保險櫃', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '珠寶櫃', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '打破的珠寶櫃', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '門禁門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '逃亡車', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '保全室的電腦', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '名牌包的架子', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '空的架子', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '運鈔車', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '運鈔車的後門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '打開的後門', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '證物櫃', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '打開的證物櫃', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '槍械架', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '空的槍械架', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
  { name: '檔案室的電腦', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '花台', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '櫃台', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '打破的窗戶', solid: false, opaque: false, bulletproof: false, speedMul: 0.5 }, // 翻過去：NPC 走一半的速度（玩家另外算，player.js）
  { name: '垃圾子母車', solid: true, opaque: true, bulletproof: true, speedMul: 1 },
  { name: '煤堆', solid: true, opaque: false, bulletproof: true, speedMul: 1 },
  { name: '工具箱', solid: true, opaque: false, bulletproof: false, speedMul: 1 },
];

// 可以搜刮的地物 → 容器種類（掉落表在 data/loot.js）
export const CONTAINER_KIND = { [B.CRATE]: 'crate', [B.CABINET]: 'cabinet', [B.MEDBOX]: 'medbox', [B.GUNBOX]: 'gunbox', [B.SAFE]: 'safe', [B.STASH]: 'stash', [B.COALPILE]: 'coalpile', [B.TOOLBOX]: 'toolbox' };

export const SOLID = Uint8Array.from(BLOCK_INFO, (b) => (b.solid ? 1 : 0));
export const OPAQUE = Uint8Array.from(BLOCK_INFO, (b) => (b.opaque ? 1 : 0));

export const BULLETPROOF = Uint8Array.from(BLOCK_INFO, (b) => (b.bulletproof ? 1 : 0));
// 牆、關著的門、窗會讓聲音變小
export const SOUNDPROOF = Uint8Array.from(BLOCK_INFO, (_, i) => (i === B.WALL || i === B.DOOR || i === B.WINDOW || i === B.LOCKED || i === B.CAVE || i === B.ROOF || i === B.VOID || i === B.ENTRANCE || i === B.BUYDOOR || i === B.WALLBUY || i === B.TRAP || i === B.VAULT || i === B.CARDDOOR ? 1 : 0));
// 貼身時灌木藏不住人，但牆和樹還是擋
export const OPAQUE_NO_BUSH = Uint8Array.from(BLOCK_INFO, (b, i) => (b.opaque && i !== B.BUSH ? 1 : 0));
// 伸手拿東西、開門時會被什麼擋住（不能隔著牆或窗戶搜刮）
export const REACH_BLOCK = Uint8Array.from(BLOCK_INFO, (_, i) => (i === B.WALL || i === B.WINDOW || i === B.DOOR || i === B.TREE || i === B.ROCK || i === B.LOCKED || i === B.CAVE || i === B.ROOF || i === B.VOID || i === B.ENTRANCE || i === B.BUYDOOR || i === B.WALLBUY || i === B.TRAP || i === B.VAULT || i === B.CARDDOOR || i === B.VAN || i === B.ARMORED || i === B.TRUCKDOOR || i === B.TRUCKDOOR_OPEN ? 1 : 0));

// 圓形地物：只有中間的樹幹／石頭本體擋視線和移動，不是整格。
// 這樣樹林裡看得到樹與樹之間的縫隙，每棵樹後面拖著一條影子。
export const CIRCLE_R = Float32Array.from(BLOCK_INFO, (_, i) => (i === B.TREE ? 0.3 : i === B.ROCK ? 0.42 : 0));

// 建築結構（牆、窗、門），用來判斷牆面描邊與門窗方向
export function isStructure(b) {
  return b === B.WALL || b === B.WINDOW || b === B.DOOR || b === B.DOOR_OPEN || b === B.LOCKED || b === B.ENTRANCE || isBoards(b) || b === B.BUYDOOR || b === B.WALLBUY || b === B.TRAP || b === B.VAULT || b === B.CARDDOOR || b === B.WINDOW_BROKEN;
}

// 殭屍模式的窗戶：幾片木板（不是窗戶回傳 -1）
export function boardsAt(b) {
  return b >= B.BOARDS_0 && b <= B.BOARDS_6 ? b - B.BOARDS_0 : -1;
}
export function isBoards(b) {
  return b >= B.BOARDS_0 && b <= B.BOARDS_6;
}
