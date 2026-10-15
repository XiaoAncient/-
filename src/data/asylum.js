// 殭屍模式的地圖：山上廢棄的療養院（地圖本身在 src/sim/mapgen_asylum.js，玩法在 src/sim/zombies.js）。
// 座標都是整張地圖上的格子。主建築 51 × 39 格，分成四區（中間的牆隔開）：
//
//   ┌────────────┬──────────┐
//   │ 病房區（1）│ 停屍間（3）│      大廳 ─A→ 病房區 ─C→ 停屍間
//   ├──── A ─────┼──── D ───┤      大廳 ─B→ 車庫院子 ─D→ 停屍間
//   │ 大廳（0）  B 車庫院子（2）│
//   └────────────┴──────────┘
// 從大廳開始；A～D 是堵住的門，花分數打開（打開就可以去那一區，那一區的窗戶也開始有殭屍爬進來）

export const ASYLUM_W = 96;
export const ASYLUM_H = 76;
const OX = 22; // 主建築的左上角
const OY = 18;
export const ASYLUM_BOX = { x: OX, y: OY, w: 51, h: 39 };

const at = (x, y) => ({ x: OX + x, y: OY + y });

// 四區：名字、範圍（不含牆）、地板
export const AREAS = [
  { id: 0, name: '大廳', x: OX + 1, y: OY + 20, w: 26, h: 18, floor: 'concrete' },
  { id: 1, name: '病房區', x: OX + 1, y: OY + 1, w: 26, h: 18, floor: 'wood' },
  { id: 2, name: '車庫院子', x: OX + 28, y: OY + 20, w: 22, h: 18, floor: 'gravel' },
  { id: 3, name: '停屍間', x: OX + 28, y: OY + 1, w: 22, h: 18, floor: 'concrete' },
];

// 堵住的門（2 格寬）：打開要多少分數，連接哪兩區
export const BUY_DOORS = [
  { id: 'A', price: 750, cells: [at(12, 19), at(13, 19)], areas: [0, 1] },
  { id: 'B', price: 1000, cells: [at(27, 28), at(27, 29)], areas: [0, 2] },
  { id: 'C', price: 1250, cells: [at(27, 9), at(27, 10)], areas: [1, 3] },
  { id: 'D', price: 1250, cells: [at(38, 19), at(39, 19)], areas: [2, 3] },
];

// 窗戶（殭屍從這裡爬進來）：在外牆上，屬於哪一區。每扇兩格寬（這裡是第一格，第二格沿著牆的下一格，見 mapgen_asylum.js 的 windowPair）
export const WINDOWS = [
  { area: 0, ...at(0, 24) }, { area: 0, ...at(0, 32) }, { area: 0, ...at(8, 38) }, { area: 0, ...at(19, 38) },
  { area: 1, ...at(0, 9) }, { area: 1, ...at(6, 0) }, { area: 1, ...at(14, 0) }, { area: 1, ...at(22, 0) },
  { area: 2, ...at(50, 25) }, { area: 2, ...at(50, 33) }, { area: 2, ...at(34, 38) }, { area: 2, ...at(44, 38) },
  { area: 3, ...at(33, 0) }, { area: 3, ...at(44, 0) }, { area: 3, ...at(50, 10) },
];

// 牆上的槍（外牆的內側）：買槍的價錢；已經有同一把就是補子彈（半價）
export const WALL_BUYS = [
  { weapon: 'rifle_carbine', price: 600, ...at(0, 28) },
  { weapon: 'shotgun_double', price: 500, ...at(13, 38) },
  { weapon: 'pistol_service', price: 500, ...at(0, 36) },
  { weapon: 'smg_worn', price: 1000, ...at(10, 0) },
  { weapon: 'shotgun_pump', price: 1200, ...at(0, 16) },
  { weapon: 'smg_45', price: 1300, ...at(50, 29) },
  { weapon: 'pistol_revolver', price: 900, ...at(39, 38) },
  { weapon: 'shotgun_short', price: 1500, ...at(39, 0) },
  { weapon: 'smg_compact', price: 1600, ...at(50, 4) },
  // 殭屍模式專用的槍（0.32）
  { weapon: 'zw_nail', price: 1500, ...at(30, 38) },
  { weapon: 'zw_lever', price: 2000, ...at(50, 16) },
];

// 神秘箱可能出現的位置（每一區一個）。一開始在大廳、病房區、車庫院子其中一個
export const BOX_SPOTS = [
  { area: 0, ...at(25, 21) },
  { area: 1, ...at(26, 16) },
  { area: 2, ...at(29, 36) },
  { area: 3, ...at(48, 17) },
];
export const BOX_PRICE = 950;

// 發電機（停屍間）：開了之後能力飲料機才能用（自救除外）
export const GENERATOR = at(39, 10);

// 能力飲料機：喝了就有，倒地（或死掉）就全部沒了。最多同時 4 種
export const PERKS = {
  jug: { name: '生命上限', price: 2500, color: '#c8402e', short: '命', desc: '生命上限 100 → 250' },
  speed: { name: '換彈快', price: 3000, color: '#3aa860', short: '彈', desc: '換彈時間減半' },
  tap: { name: '射速快', price: 2000, color: '#d89a30', short: '速', desc: '射速快三分之一' },
  revive: { name: '自救', price: 500, coopPrice: 1500, color: '#4a8fd6', short: '救', desc: '單人：倒下時自己站起來（一場最多買 3 次）；合作：扶隊友快一倍。不用電' },
  stamina: { name: '耐力', price: 2500, color: '#d8c84a', short: '耐', desc: '體力 2.5 倍、體力回復快一倍、停下來很快就開始回復、跑得快一點' },
  mule: { name: '多帶一把槍', price: 4000, color: '#4ab89a', short: '三', desc: '可以帶三把槍（第三把背在背上，按 4 和手上那把交換）；倒地第三把槍就不見了' },
  phd: { name: '不怕爆炸', price: 2000, color: '#b05ad8', short: '爆', desc: '自己的手榴彈、榴彈、誘餌娃娃炸不到自己；別的爆炸（爆屍）只扣一半' },
};
export const PERK_MAX = 4;
// 耐力（0.44 加強）：max 體力上限倍率　regen 體力回復速度倍率　delay 停下來到開始回復的時間倍率　sprint 跑步速度倍率
export const STAMINA_PERK = { max: 2.5, regen: 2, delay: 0.4, sprint: 1.07 };

// 彈藥箱（每一區一個）：花分數補滿手上那把槍（彈匣＋備彈），每一回合每個人用一次。
// 牆上的槍：牆上補子彈的價錢（半價）；開局的老舊手槍 starter；其他的槍（神秘箱的）price
export const AMMO_BOX = { price: 1500, starter: 300 };

// 強化台（車庫院子）：要有電。花分數強化手上那把槍，每把可以強化兩次：第一次、第二次的價錢（數值在 src/sim/stats.js 的 PAP）
export const PAP_SPOT = at(45, 31);
export const PAP_PRICES = [5000, 10000];
export const AMMO_SPOTS = [at(1, 21), at(1, 13), at(28, 21), at(49, 1)];

// 機槍塔箱（車庫院子）：花分數買一座機槍塔（每個人最多一座），按 B 放在面前（玩法在 src/sim/zombies.js 的 TURRET）
//   沒有時間限制，但會被殭屍打壞：壞了走過去按 E 修理（TURRET_FIX 分，誰修都可以）
export const TURRET_SPOT = at(32, 20);
export const TURRET_PRICE = 3000;
export const TURRET_FIX = 1000;
// 火焰塔箱（停屍間，0.45）：花分數買一座火焰塔（和機槍塔一樣按 B 放下、會被打壞要修），還要花分數加燃料（玩法在 src/sim/zombies.js 的 FLAME）
export const FLAME_SPOT = at(30, 1);
export const FLAME_PRICE = 4000;
export const FLAME_FIX = 1500;
export const FLAME_FUEL = 500;
// 機槍塔、火焰塔升級（0.47）：買來是 Lv1，站在旁邊按 E 升級（誰升都可以；壞了要先修，火焰塔燃料不到九成先加燃料）。
// 每一級轉得更快、射得更快（火焰塔：燒得更密）、傷害更高，Lv5 就是 0.46 的強度（倍率在 src/sim/zombies.js 的 TURRET_LV）；收回再放下等級不變
export const TURRET_MAX_LV = 5;
export const TURRET_UP = [1000, 1500, 2000, 2500]; // 機槍塔：Lv1→2、2→3、3→4、4→5
export const FLAME_UP = [1500, 2000, 2500, 3000]; // 火焰塔

// 陷阱：每一扇堵住的門旁邊的牆上有一個開關。門打開了、有電才能開，花 price 分開 dur 秒，關掉之後要等 cool 秒才能再開。
// 開著的時候，門口那一塊（門的兩格和前後各一格）每 tick 秒扣一次血（0.47：不會馬上死）：殭屍每秒扣這一回合霧屍生命的 dps 倍
// （走路的大概走到另一邊就死了，跑的過得去），Boss 每秒扣生命的 bossPct，人走進去每秒扣 hurt。
// 陷阱打死的不算分數。shock 電網、fire 火牆（火牆燒不到不怕火的焚化爐屍、防火屍）
export const TRAP = { price: 1000, dur: 30, cool: 60, hurt: 30, bossPct: 0.04, dps: 0.5, tick: 0.25 };
export const TRAPS = [
  { door: 'A', kind: 'shock', ...at(11, 19) },
  { door: 'B', kind: 'fire', ...at(27, 27) },
  { door: 'C', kind: 'shock', ...at(27, 11) },
  { door: 'D', kind: 'fire', ...at(40, 19) },
];
// 陷阱的範圍：門的兩格，和門前後各一格（{ x0, y0, x1, y1 }，格子座標，含 x1、y1）
export function trapZone(t) {
  const d = BUY_DOORS.find((k) => k.id === t.door);
  const xs = d.cells.map((c) => c.x);
  const ys = d.cells.map((c) => c.y);
  const across = xs[0] === xs[1]; // 門是直的（左右兩區）：前後是 x 方向
  return across
    ? { x0: xs[0] - 1, x1: xs[0] + 1, y0: Math.min(...ys), y1: Math.max(...ys) }
    : { x0: Math.min(...xs), x1: Math.max(...xs), y0: ys[0] - 1, y1: ys[0] + 1 };
}

// 掉落道具（打死殭屍偶爾掉，走過去就撿到，大家一起生效）
export const DROP_KINDS = ['ammo', 'insta', 'double', 'nuke', 'carpenter'];
export const DROP_NAMES = { ammo: '彈藥補滿', insta: '一擊必殺', double: '雙倍分數', nuke: '全場爆炸', carpenter: '木板全修' };
export const PERK_SPOTS = [
  { perk: 'mule', ...at(25, 1) },
  { perk: 'phd', ...at(49, 37) },
  { perk: 'revive', ...at(26, 34) },
  { perk: 'speed', ...at(15, 18) },
  { perk: 'jug', ...at(49, 20) },
  { perk: 'tap', ...at(28, 17) },
  { perk: 'stamina', ...at(49, 14) },
];

// 玩家的出生點（大廳中間）
export const ASYLUM_SPAWNS = [
  { id: 'S1', ...at(11, 30) },
  { id: 'S2', ...at(15, 30) },
  { id: 'S3', ...at(11, 33) },
  { id: 'S4', ...at(15, 33) },
];

// 擺設（相對主建築的座標）：病床、櫃台、柱子、停屍櫃、廢車、木箱
const rel = (list) => list.map(([x, y]) => at(x, y));
export const DECOR = {
  // 病房：北邊三間、南邊兩間，每間兩張床
  beds: rel([[2, 3], [2, 4], [7, 3], [7, 4], [11, 3], [11, 4], [16, 3], [16, 4], [20, 3], [20, 4], [25, 3], [25, 4],
    [3, 15], [3, 16], [8, 15], [8, 16], [18, 15], [18, 16], [23, 15], [23, 16],
    // 停屍間的解剖台
    [35, 9], [36, 9], [42, 9], [43, 9]]),
  counter: rel([[9, 23], [10, 23], [11, 23], [12, 23], [13, 23], [14, 23], [15, 23], [16, 23], [17, 23]]),
  pillars: rel([[7, 27], [19, 27], [7, 33], [19, 33]]),
  drawers: rel([[31, 4], [32, 4], [33, 4], [34, 4], [35, 4], [36, 4], [41, 4], [42, 4], [43, 4], [44, 4], [45, 4], [46, 4],
    [31, 14], [32, 14], [33, 14], [34, 14], [35, 14], [36, 14], [41, 14], [42, 14], [43, 14], [44, 14], [45, 14], [46, 14]]),
  wrecks: rel([[40, 26], [41, 26], [40, 27], [41, 27], [40, 28], [41, 28], [40, 29], [41, 29]]),
  crates: rel([[31, 34], [32, 34], [31, 33], [46, 22], [47, 22]]),
};

// 病房區裡面的隔間：牆（相對主建築），留門口
export const WARD_WALLS = {
  north: { y: 7, from: 1, to: 26, gaps: [4, 5, 13, 14, 22, 23] }, // 北邊病房和走廊之間
  south: { y: 12, from: 1, to: 26, gaps: [5, 6, 21, 22] }, // 走廊和南邊病房之間
  cols: [{ x: 9, from: 1, to: 6 }, { x: 18, from: 1, to: 6 }, { x: 14, from: 13, to: 18 }], // 病房之間
};
export { OX as ASYLUM_OX, OY as ASYLUM_OY };
