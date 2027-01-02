// 第一人稱原型：數值都在這裡（地圖、槍、子彈的基本數值用遊戲本體 src/ 的，這裡只放第一人稱才需要的）
// 1 格 = 1 公尺。高度的單位也是公尺（0 = 地面）
import { B } from '../../src/sim/tiles.js';
import { LIGHT, VISION } from '../../src/config.js';
import { AID } from '../../src/sim/trader.js';
import './fitems.js';
import { WEAPONS } from '../../src/data/items.js';

export const DT = 1 / 60;
export const WALL_H = 2.8; // 牆頂＝天花板
export const SEWER_H = 4.2; // 下水道比較高：汙水巨獸站起來揮掌有 3.7 公尺
export const DOOR_H = 2.1;
// 門（fdoor.js）。jamb 門框多厚、pin 門軸離格子的邊、deep 門板離外面的牆面多深、thick 門板多厚、stop 擋條多寬、single／pair 單扇和一對的各多寬、near 多近才畫細的
// open 開到幾度、stiff／damp 轉的力道；tap 按多久以內算「直接打開」、hold 慢慢開要按住幾秒（從按下去算到門開）、latch 先轉把手幾秒、ajar 按住的時候開到幾成、slow／back 慢慢開完、放開轉回去（一秒幾成）
export const DOORS = {
  jamb: 0.06, pin: 0.085, deep: 0.1, thick: 0.05, stop: 0.035, single: 0.853, pair: 0.914, near: 16,
  open: (88 * Math.PI) / 180, stiff: 13, damp: 0.85, tap: 0.22, hold: 1.1, latch: 0.3, ajar: 0.3, slow: 0.85, back: 1.2,
};
export const TREE_H = 7;
// 市區的大樓（fstack.js）。座標都是那一棟裡面的格子，每一層一樣大
// floor 一層樓幾公尺（外牆 fcity.js 的 TOWERS 也讀這裡）；door 大門（兩扇）
// 樓梯井：x 左邊那一格、edge 樓梯口在哪一條線、dir 往上走是往 y 的哪一邊、run 斜的幾格（後面再一格是平台）
// fix：每一層改哪些格子。move 搬箱子、家具 [從 x, y, 到 x, y]；fill 填 [x0, y0, x1, y1, 什麼]；shut：1 樓不開窗的地方
export const STACKS = {
  tower: {
    floor: 4.2, door: [[14, 23], [15, 23]], x: 26, edge: 5, dir: -1, run: 3,
    fix: [
      { move: [[28, 1, 24, 1], [26, 3, 22, 1], [24, 5, 28, 5]], fill: [[25, 1, 25, 4, '#']] },
      { fill: [[23, 3, 23, 3, '#'], [24, 1, 25, 4, '#']] },
      { fill: [[24, 1, 25, 4, '#']] },
      { move: [[25, 3, 21, 3], [26, 3, 22, 3], [25, 4, 21, 4], [26, 4, 22, 4]], fill: [[25, 1, 25, 4, '#']] },
    ],
  },
  police: {
    floor: 3.6, door: [[9, 14], [10, 14]], x: 16, edge: 6, dir: -1, run: 4,
    fix: [{ move: [[17, 1, 13, 1], [15, 4, 13, 4]], fill: [[14, 3, 14, 3, '#'], [15, 1, 15, 4, '#']] }, { fill: [[14, 3, 14, 3, '#'], [15, 1, 15, 4, '#']] }],
  },
  mall: {
    floor: 4.4, door: [[14, 21], [15, 21]], x: 16, edge: 5, dir: -1, run: 3,
    fix: [{ fill: [[15, 1, 15, 3, '#'], [19, 1, 20, 3, '#']] }, { fill: [[15, 1, 15, 3, '#'], [19, 1, 20, 3, '#']] }],
  },
  hospital: {
    floor: 3.7, door: [[0, 10], [0, 11]], x: 26, edge: 5, dir: -1, run: 3, shut: [[0, 0, 5, 6]],
    fix: [{ move: [[25, 1, 23, 1], [27, 5, 28, 5]], fill: [[25, 1, 25, 4, '#']] }, { move: [[27, 4, 23, 1]], fill: [[25, 1, 25, 5, '#'], [24, 5, 24, 5, 'D'], [26, 5, 26, 5, '.'], [28, 5, 28, 5, '.']] }],
  },
  teaching: {
    floor: 3.7, door: [[12, 15], [13, 15]], x: 22, edge: 6, dir: -1, run: 4,
    fix: [0, 1].map(() => ({ move: [[23, 1, 20, 1], [21, 3, 20, 3]], fill: [[21, 1, 21, 5, '#'], [19, 5, 19, 5, 'D']] })),
  },
  psych: { floor: 3.7, door: [[11, 0], [12, 0]], x: 20, edge: 4, dir: 1, run: 4, fix: [{}, { fill: [[19, 4, 19, 8, '#']] }] },
};
// 敵人走過平台一秒幾公尺；傳到別層的聲音剩幾公尺以下就聽不到；看到你走進樓梯，幾秒內會跟上去；離樓梯幾公尺以內畫得到（soon：先準備好）隔壁那一層；從街上走到幾公尺以內才畫大樓裡面（再遠窗戶是黑的）
export const CLIMB = { cross: 1.7, faint: 3, trail: 12, near: 7, soon: 16, inner: 20 };
// 桌子：桌面（連抽屜）從 z0 到 z1，下面是四隻腳
const TABLE = (z0, z1) => [[z0, z1, true, true, [0, 0.02, 1, 0.98]], ...[[0.02, 0.08], [0.86, 0.08], [0.02, 0.8], [0.86, 0.8]].map(([a, b]) => [0, z0, true, true, [a, b, a + 0.12, b + 0.12]])];

// 每一種地物擋住哪裡。parts：[從多高, 到多高, 擋子彈, 擋視線, 這一格裡的範圍 [x0, y0, x1, y1]（沒寫就是整格）]
// 畫面（fgeo.js）、子彈、視線、走路都照這張表，看到多大就擋多大。
// 樹、石頭、木箱、沙包、柵欄、廢車每一格長得不一樣，實際的範圍在 fsolid.js 算，這裡只寫高度和擋什麼
// 殭屍模式：窗台多高、窗戶上緣多高、爬窗戶要幾秒（和 src/sim/zombies.js 的 CLIMB 一樣）
// perch：蹲在窗台上的時候頭在前面多遠、離腳底多高；short：爬屍的身體從頭往後多長（下半身沒了，打後面打不到）；hang：爬屍撐在窗邊比站著矮多少；drop：爬屍掉到地上趴好要幾秒
export const ZOMB = { sill: 0.92, head: 2.12, climb: { zombie: 1.2, runner: 0.7, crawler: 1.6, bloater: 1.5, spitter: 1.2, armored: 1.4, screamer: 0.9, tank: 1.8, jumper: 0.6, grabber: 1, shade: 0.8, snagger: 1.1, fireman: 1.3 }, perch: [0.5, 1.0], short: 0.75, hang: 0.3, drop: 0.35,
  watch: 2.5, // 合作死掉幾秒後自動看隊友
  near: 9, marks: 6, // 背後的提示：幾公尺內、最多幾個
  bear: 2.2, // 小熊飛走幾秒
  vanish: 0.14, // 瘋院長、霧之母消失在霧裡：看得到幾成（原版）
  ghost: [[6, 0.1], [2.5, 0.36]], // 隱形屍：離幾公尺、看得到幾成（中間慢慢變）
  mist: 0.62, // 濃霧回合：照得到的距離 × 多少的地方已經快看不到了
  mistCol: [0.05, 0.056, 0.062], gloom: 0.3, // 停電：天光、室內的底光剩多少
};
const box = (h, bullet = true, sight = true, q) => ({ parts: [[0, h, bullet, sight, q]] });
// 機槍塔、火焰塔：槍口離地多高、火噴多高
export const TOWER = { muzzle: 0.93, flame: 0.85, slump: 0.6 };
export const SOLIDS = {
  [B.WALL]: box(WALL_H),
  [B.WINDOW]: { parts: [[0, 1, true, true], [2, WALL_H, true, true]] }, // 中間是玻璃：看得穿、打得穿
  [B.DOOR]: { parts: [[0, DOOR_H, false, true], [DOOR_H, WALL_H, true, true]] }, // 門板和原版一樣擋不住子彈
  [B.DOOR_OPEN]: { parts: [[DOOR_H, WALL_H, true, true]] },
  [B.LOCKED]: box(WALL_H),
  [B.TREE]: box(TREE_H),
  // 原版擋視線的東西（灌木、岩石、廢車）在這裡要畫得比站著的眼睛高，你看不看得到敵人、他看不看得到你才會一致
  [B.BUSH]: box(1.85, false, true),
  [B.ROCK]: box(1.87),
  [B.FENCE]: box(1.2, false, false),
  [B.CRATE]: box(1),
  // 櫃子：原版看得過去、子彈也打得過去，所以比站著的眼睛矮
  [B.CABINET]: box(1.42, false, false, [0.05, 0.09, 0.95, 0.91]),
  [B.MEDBOX]: box(1.4, false, false, [0.08, 0.12, 0.92, 0.88]),
  [B.GUNBOX]: box(0.69, true, true, [0.02, 0.14, 0.98, 0.86]),
  [B.SAFE]: box(0.95, true, true, [0.1, 0.09, 0.9, 0.88]),
  [B.GENERATOR]: { parts: [[0, 0.12, true, true, [0, 0.08, 1, 0.92]], [0.12, 1.1, true, true, [0.05, 0.11, 0.95, 0.88]], [1.1, 1.32, true, true, [0.72, 0.4, 0.8, 0.48]]] },
  [B.STASH]: box(0.28, false, false, [0.28, 0.2, 0.72, 0.8]),
  [B.BARRIER]: box(0.94),
  [B.BARRIER_DMG]: box(0.94),
  [B.WRECK]: box(1.88),
  [B.RELOADER]: { parts: TABLE(0.6, 0.92) },
  [B.CAVE]: box(WALL_H),
  // 市區：大樓的外殼、樓層之間的空白、大門（外面看是整棟那麼高）；樓梯照原版不擋子彈、視線
  [B.ROOF]: box(20), [B.VOID]: box(20), [B.ENTRANCE]: box(20),
  [B.STAIRS]: box(2, false, false),
  [B.BREAKER]: box(1.8, true, true, [0.08, 0.08, 0.92, 0.92]), [B.BREAKER_ON]: box(1.8, true, true, [0.08, 0.08, 0.92, 0.92]),
  // 安全屋
  [B.STASHBOX]: box(0.7, true, true, [0, 0.07, 1, 0.93]),
  [B.COUNTER]: { parts: [[0, 0.98, true, true, [0, 0.16, 1, 0.87]], [0.98, 1.05, true, true, [0, 0.06, 1, 0.96]]] },
  [B.BENCH]: { parts: TABLE(0.6, 0.92) },
  [B.MAPTABLE]: { parts: TABLE(0.8, 0.86) },
  [B.BOARD]: box(WALL_H),
  [B.EXIT]: box(WALL_H),
  // 殭屍模式（療養院）：窗戶中間是空的，木板照原版看得穿、打得穿，只擋人
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [B.BOARDS_0 + n, { parts: [[0, ZOMB.sill, true, true], [ZOMB.head, WALL_H, true, true]] }])),
  [B.BUYDOOR]: box(WALL_H), [B.WALLBUY]: box(WALL_H), [B.TRAP]: box(WALL_H),
  [B.MYSTERYBOX]: box(0.78, true, false, [0, 0.12, 1, 0.88]),
  [B.BED]: box(0.62, false, false),
  [B.PERK]: box(1.95, true, false, [0.06, 0.06, 0.94, 0.94]),
  [B.AMMOBOX]: box(0.72, true, false, [0.03, 0.12, 0.97, 0.88]),
  [B.PAP]: box(1.35, true, false, [0, 0.05, 1, 0.95]),
  [B.TURRETBOX]: box(0.8, true, false, [0, 0.08, 1, 0.92]),
  [B.FLAMEBOX]: box(0.8, true, false, [0, 0.08, 1, 0.92]),
};

// 身體的判定區：頭是一顆球、身體是一根圓柱
export const BODY = {
  r: 0.27,
  stand: { eye: 1.62, top: 1.46, head: 1.62 }, // top：身體（肩膀）到多高；head：頭的中心
  crouch: { eye: 1.05, top: 0.92, head: 1.06 },
  prone: { eye: 0.35, top: 0.32, head: 0.35 },
  headR: 0.16,
  // 趴著：身體在頭的後面，一節一節的球 [往後幾公尺]
  lying: [0.35, 0.7, 1.05, 1.4], lyingR: 0.2, lyingZ: 0.18,
};

// 不是人的敵人：身體的樣子。four：四隻腳（頭在前面）；scale：比人大多少
// 野狗：頭的中心 [往前, 高度]、半徑，身體 [前後各多長, 半徑, 高度]
// tuck：離人多近開始往後退、最多退幾公尺、頭抬高多少（畫的和打得到的一起退，見 fsim.js 的 tuck）
export const SHAPES = {
  dog: { four: true, head: [0.52, 0.62], headR: 0.15, half: 0.36, r: 0.19, z: 0.46, eye: 0.62 },
  bear: { four: true, head: [0.98, 1.02], headR: 0.25, half: 0.5, r: 0.47, z: 0.76, eye: 1.05, tuck: [1.85, 0.9, 0.24] },
  // hunch：駝著背，頭的中心在前面幾公尺、多高 [平常, 發現你, 跑起來]（照 fbody.js 的 claw 畫出來的位置量的）
  zombie: { scale: 1, hunch: [[0.16, 1.6], [0.26, 1.58], [0.31, 1.49]] },
  mistman: { scale: 1.32, hunch: [[0.3, 2.09], [0.43, 2.05], [0.5, 1.92]] },
  // 市區：院長、病患、下水道的怪物是人的樣子；隧道變異體、汙水巨獸和巨熊同一副骨架（size：放大幾倍）
  director: { scale: 1.04, hunch: [[0.17, 1.66], [0.32, 1.63], [0.38, 1.52]] },
  // 殭屍模式：跑屍是人的樣子、壓低身體衝
  runner: { scale: 0.96, hunch: [[0.3, 1.5], [0.42, 1.46], [0.5, 1.34]] },
  // 特殊殭屍（fspecial.js）。girth：身體比一般人寬幾倍；acts：出招的時候頭在哪裡
  bloater: { scale: 1.06, girth: 1.5, hunch: [[-0.04, 1.7], [0.1, 1.72], [0.17, 1.66]] },
  spitter: { scale: 1, hunch: [[0.21, 1.59], [0.29, 1.57], [0.35, 1.51]], acts: { spit: [-0.12, 1.56] } },
  armored: { scale: 1.05, hunch: [[0.09, 1.69], [0.16, 1.69], [0.22, 1.63]] },
  screamer: { scale: 1.03, hunch: [[0.05, 1.65], [0.09, 1.66], [0.16, 1.61]], acts: { scream: [-0.25, 1.58] } },
  tank: { scale: 1.3, girth: 1.2, hunch: [[0.13, 2.08], [0.35, 2.05], [0.42, 1.96]] },
  jumper: { scale: 1, hunch: [[0.35, 1.52], [0.52, 1.36], [0.57, 1.27]], acts: { coil: [0.59, 0.84], leap: [0.69, 1.33], land: [0.71, 1.12] } },
  grabber: { scale: 1.06, hunch: [[0.24, 1.68], [0.32, 1.67], [0.38, 1.6]], acts: { reach: [0.19, 1.7], hug: [0.48, 1.59] } },
  shade: { scale: 1.02, hunch: [[0.09, 1.64], [0.28, 1.61], [0.34, 1.55]] },
  snagger: { scale: 1.07, hunch: [[0.13, 1.72], [0.24, 1.71], [0.3, 1.64]], acts: { aim: [0.08, 1.73], throw: [0.51, 1.59], pull: [0.03, 1.73] } },
  fireman: { scale: 1.05, hunch: [[0.09, 1.69], [0.17, 1.69], [0.24, 1.63]] },
  // Boss（fboss.js）：大小照原版的比例，最大的頭頂剛好不會碰到天花板
  butcher: { scale: 1.3, girth: 1.25, hunch: [[0.05, 2.09], [0.18, 2.09], [0.26, 2.02]] },
  plague: { scale: 1.16, girth: 1.1, hunch: [[0.1, 1.86], [0.22, 1.85], [0.29, 1.78]], acts: { spit: [-0.26, 1.79] } },
  summoner: { scale: 1.14, girth: 1.1, hunch: [[-0.01, 1.83], [0.04, 1.85], [0.11, 1.79]], acts: { cast: [-0.16, 1.81] } },
  giant: { scale: 1.5, girth: 1.3, hunch: [[0.14, 2.41], [0.39, 2.36], [0.48, 2.26]], acts: { stomp: [0.07, 2.4] } },
  stitch: { scale: 1.38, girth: 1.3, hunch: [[0.19, 2.21], [0.4, 2.17], [0.48, 2.08]] },
  stitchling: { scale: 1.02, girth: 1.1, hunch: [[0.25, 1.61], [0.42, 1.56], [0.47, 1.48]] },
  burner: { scale: 1.34, girth: 1.2, hunch: [[0.09, 2.15], [0.23, 2.15], [0.31, 2.07]], acts: { spit: [-0.32, 2.07] } },
  warden: { scale: 1.12, hunch: [[0.05, 1.8], [0.2, 1.79], [0.26, 1.73]], acts: { cast: [-0.01, 1.79] } },
  mistmother: { scale: 1.48, girth: 1.1, hunch: [[0.02, 2.38], [0.14, 2.4], [0.23, 2.32]], acts: { howl: [-0.44, 2.24], cast: [-0.13, 2.36] } },
  aiwang: { scale: 1.34, girth: 1.15, hunch: [[0, 2.15], [-0.05, 2.16], [0.04, 2.1]], acts: { present: [-0.26, 2.11] } },
  ot_ccw: { scale: 1, hunch: [[0.06, 1.61], [0.11, 1.61], [0.17, 1.56]], acts: { coil: [0.25, 1.4], leap: [0.68, 1.33], land: [0.35, 1.56] } },
  ot_cto: { scale: 1.02, hunch: [[0.06, 1.64], [0.11, 1.64], [0.17, 1.59]], acts: { coil: [0.26, 1.42], leap: [0.7, 1.36], land: [0.36, 1.59] } },
  ot_maran: { scale: 1, hunch: [[0.06, 1.6], [0.11, 1.61], [0.17, 1.56]], acts: { coil: [0.25, 1.39], leap: [0.68, 1.33], land: [0.35, 1.55] } },
  ot_sch: { scale: 0.98, hunch: [[0.06, 1.57], [0.1, 1.58], [0.16, 1.53]], acts: { coil: [0.25, 1.37], leap: [0.67, 1.31], land: [0.35, 1.52] } },
  ot_zhu: { scale: 1, hunch: [[0.06, 1.61], [0.11, 1.61], [0.17, 1.56]], acts: { coil: [0.25, 1.4], leap: [0.68, 1.33], land: [0.35, 1.56] } },
  ot_boss: { scale: 1.06, girth: 1.1, hunch: [[0.07, 1.7], [0.11, 1.71], [0.17, 1.65]], acts: { coil: [0.26, 1.48], leap: [0.72, 1.42], land: [0.37, 1.65] } },
  patient: { scale: 0.97, hunch: [[0.23, 1.54], [0.32, 1.51], [0.36, 1.42]] },
  sewerhunter: { scale: 0.96, hunch: [[0.33, 1.49], [0.52, 1.3], [0.55, 1.21]], tuck: [1.15, 0.3, 0] },
  sewerpouncer: { scale: 1, hunch: [[0.42, 1.43], [0.55, 1.22], [0.6, 1.12]], coil: [0.6, 0.6], tuck: [1.2, 0.36, 0] },
  sewerlurker: { scale: 1.12, hunch: [[0.11, 1.81], [0.35, 1.76], [0.4, 1.65]] },
  mutant: null,
  sewerboss: null,
};

const bigger = (S, k) => ({ four: true, size: k, head: S.head.map((v) => v * k), headR: S.headR * k, half: S.half * k, r: S.r * k, z: S.z * k, eye: S.eye * k, tuck: S.tuck.map((v) => v * k) });
SHAPES.mutant = bigger(SHAPES.bear, 1);
// 汙水巨獸：背有 2.7 公尺高，是人（1.8 公尺）的 1.5 倍。貼近的時候頭往下壓，不然只看得到肚子
// wide：身體比原版的 radius 寬很多，人不能走進牠的身體裡（fsim.js 的 shove）
SHAPES.sewerboss = { ...bigger(SHAPES.bear, 2.1), tuck: [3.9, 1.9, -0.3], wide: 0.3 };

// 做好的地圖（src/data/maps.js 的 id），照這個順序給人選
export const PLACES = ['forest', 'mine', 'city'];

export const SHOVE = 9; // 被撞飛的時候畫面滑過去多快

// 開局身上帶的：原版商人那裡的「免費補給」（src/sim/trader.js 的 AID）＋每個人都有的小刀
export const FREE_KIT = {
  weapons: [{ id: AID.gun, mag: Math.min(WEAPONS[AID.gun].mag, AID.rounds), ammoId: AID.ammo }, null],
  melee: { id: 'melee_knife' }, armor: null, helmet: null, backpack: null, secure: [],
  inv: [{ id: AID.ammo, n: AID.rounds - WEAPONS[AID.gun].mag }, { id: AID.med, n: AID.meds }, { id: AID.splint, n: AID.splints }],
};

// 隊友拿刀、用醫療用品：照他自己畫面上的位置擺，那個「眼睛」放在身體的哪裡 [多高, 多前面]（從骨盆算）
// arm：隊友的前臂比自己畫面上的粗幾倍（繃帶要纏在外面）；idle：沒事做的那隻手舉在胸前哪裡；mouth：喝東西的時候舉高、往前多少
export const MATE = { blade: [0.56, 0.05], med: [0.52, -0.1], arm: 1.75, idle: [0.13, 0.4, 0.27], rest: [0.3, 0.76, 0.16], mouth: [0.27, 0.02], fore: 0.26, swap: { put: 0.34, grab: 0.24, left: 0.45, hurry: 1.7, drop: 0.3 }, elbow: 9 };
// fore：拿槍的時候左手最遠扶到哪裡。swap：換武器，put 收舊的占幾成時間，再來拿新的：grab 前幾成右手去握、left 幾成開始左手扶上去、hurry 急著開槍快幾倍、drop 檢查到一半收掉要幾秒。elbow：手肘一秒最多轉幾弧度

// 用醫療用品、修護甲的動作（fmed.js）。slow／fast（針劑）：[槍放下去, 手舉起來, 手放下去] 各幾秒；drop：手從多低的地方上來；turns：繃帶繞幾圈
export const MED = { slow: [0.16, 0.2, 0.16], fast: [0.07, 0.07, 0.14], drop: 0.36, turns: 5 };

// 丟東西（規則 fthrow.js、動作 fhurl.js）。ready：拔插銷、舉起來幾秒（做完才丟得出去）；leave：放開之後幾秒離手；end：幾秒之後才能開槍
// hand：[槍放下去, 手舉上來, 手放下去] 各幾秒。fly：飛在空中、掉在地上的畫多大；trail：後面拖著的那一道多長（公尺）；hop：落地彈兩下 [第幾秒, 多高]
// foe：敵人（照原版，馬上就丟出去）的手：甩出去幾秒、收回槍上幾秒
export const HURL = { ready: 0.46, leave: 0.11, end: 0.34, cue: { pin: 0.19, light: 0.01 }, hand: [0.09, 0.11, 0.14], fly: [1.9, 1.5], trail: 3.2, hop: [[0.3, 0.2], [0.48, 0.06]], foe: [0.3, 0.3] };
// 玩家丟的東西怎麼飛、怎麼彈（fball.js）。speed：離手多快（每次一樣，公尺／秒）；g：往下掉多快；up：平視的時候往上帶多少（弧度）；low、out：從眼睛下面、前面多少出去
// floor、wall：碰到地上、牆 [彈回幾成, 沿著表面滑的剩幾成]；settle：彈起來比這個慢就改成用滾的；drag：滾的時候每秒慢多少；stop：慢到多少就停；slide：在屋頂上最慢滾多快（會滾下來）
// soft：撞得比這個輕就沒有聲音；most：最多幾秒；lay：躺平要多久（畫面）
export const BALL = { speed: 18.5, g: 16, up: 0.21, low: 0.1, out: 0.35, r: 0.05, floor: [0.4, 0.6], wall: [0.5, 0.8], settle: 0.9, drag: 7, stop: 0.3, slide: 4, soft: 1.2, most: 12, lay: 0.15 };

// 榴彈發射器射出去的榴彈：big 畫大幾倍（真的只有 4 公分粗）、out 離槍口多遠開始看得到、side／low 從眼睛的右邊、下面多少出去（不會擋住準星）
// puff：後面的煙 [每隔幾公尺一團, 多大, 散開變大幾倍, 幾秒散掉, 多濃]；clear：離自己的眼睛幾公尺以內的煙比較小、比較淡，才看得到榴彈；tail：緊跟在後面的亮尾巴多長
// lob：每飛一公尺中間拱多高（太平的話，從後面看煙會把榴彈整個蓋住）
export const SHELL = { big: 2.1, out: 0.9, side: 0.16, low: 0.16, lob: 0.04, arc: [0.1, 4], top: 2.6, puff: [0.2, 0.06, 1.9, 1.5, 0.3], clear: 11, tail: 2.2 };

// 倒地、被扶、扶人的動作（fdown.js、fbody.js）。只是樣子，規則照原版的 DOWNED
// stow：槍放下去幾秒；hands：手撐到地上幾秒；up：手收起來幾秒；kneel：蹲下去扶人幾秒；dip：扶人的時候眼睛低多少；jolt／roll：倒下去頭晃多大、躺著歪多少（弧度）
// stride：爬多遠兩隻手各伸一次；look：什麼時候舉手看到血 [開始, 舉好, 放下, 放好]；press：扶到幾成的時候改成拉他的手；pair：多近算是在扶他；shot：扶到一半開槍，槍舉著幾秒
export const DOWN = { stow: 0.14, hands: 0.5, up: 0.28, kneel: 0.34, dip: 0.55, jolt: 2.6, roll: 0.13, stride: 0.95, look: [0.7, 1.15, 2.1, 2.6], press: [0.62, 0.74], pair: 2, shot: 0.7 };

// 夜晚，照原版的視野規則（src/config.js 的 VISION、LIGHT）：自己的燈照多遠、多寬，瞄準的時候比較窄、比較遠
export const NIGHT = {
  range: VISION.range, cone: VISION.coneDeg, aimRange: VISION.aimRange, aimCone: VISION.aimConeDeg,
  keep: [0.92, LIGHT.edgeKeep], // 六成遠、最遠的地方剩多亮
  fade: 1.45, // 超過之後，到幾倍遠完全照不到
  soft: 14, edge: 0.12, // 光圈邊緣幾度變暗、外面剩多亮
  flash: 0.05, // 槍口火光照亮旁邊幾秒
  // 手電筒的光圈：多寬（度，平常、瞄準）、邊緣幾度變暗、多亮；spill：光圈外面、原版看得到的範圍裡剩多亮
  core: { cone: [40, 24], soft: 6, bright: 2.1 }, spill: 0.32,
  // 隊友的燈：最多畫幾個、多亮、離多遠還畫；lens：燈頭的亮點多大、多亮
  mates: { most: 3, bright: 2.2, far: 45, lens: [0.07, 7] },
};

// 安全屋的燈：掛在天花板的哪裡（模板裡的座標，src/sim/templates.js 的 safehouse）、一格暗多少、最暗剩多少；torch：自己的燈在裡面剩多亮
// 靶場：一個假人放在最東邊，往東打。at：站在哪裡（模板裡的座標）、marks：地上的線離假人幾公尺
// 搜打撤的敵人：霧嵐林場、黑石礦場、市區（tools/webdemo.mjs 也照這個名單）
export const FOES = ['scav', 'merc', 'boss', 'sniper', 'dog', 'zombie', 'mistman', 'foreman', 'bear',
  'elite', 'commander', 'sniperboss', 'director', 'patient', 'mutant', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss'];
// 只有殭屍模式才有的（霧屍、野狗搜打撤也有）
export const HORDE = ['runner', 'crawler', 'bloater', 'spitter', 'armored', 'screamer', 'tank', 'jumper', 'grabber', 'shade', 'snagger', 'fireman'];
// 加班回合（彩蛋）的人講話多高（和原版一樣）
export const OT_PITCH = { aiwang: 92, ot_ccw: 130, ot_cto: 108, ot_maran: 104, ot_sch: 126, ot_zhu: 114, ot_boss: 98 };
export const OFFICE = ['aiwang', 'ot_ccw', 'ot_cto', 'ot_maran', 'ot_sch', 'ot_zhu', 'ot_boss'];
export const BOSSES = ['butcher', 'plague', 'summoner', 'giant', 'stitch', 'stitchling', 'burner', 'warden', 'mistmother'];
// 測試房間（地圖是原版的 src/sim/testroom.js）。pass：密碼的雜湊，換密碼看 README 的「開發者工具」；hall：大廳（有屋頂）；range：靶場；dummy：假人站的地方（沙包擋不到）；day：全亮的時候多亮；again：死了幾秒後重來
export const TEST = { pass: 0x72a6b987, hall: { x: 3, y: 3, w: 24, h: 16 }, range: { x0: 27, y0: 1, x1: 54, y1: 17 }, dummy: [50.5, 7], day: 0.8, again: 1.5 };
// 新手教學（fschool.js）。hits：打中靶子幾次；ammo、low：一盒子彈幾發、剩幾發的時候再給；cut：治療那一步先扣到幾點血；floor：流血不會低於
// loot：三個箱子裡的東西（撤離後真的帶得回去，都是便宜的）；day：比平常的晚上亮多少；again：死了幾秒後重來
export const SCHOOL = {
  lock: 'school', targets: [[13.5, 4.5], [17.5, 9.5], [21, 6.5]], hits: 3, ammo: 48, low: 12, cut: 70, floor: 20, day: 0.3, again: 1.5,
  // 被發現的三個狀態一個一個介紹：[樣子, 停幾秒, 弧線從幾成到幾成]。這時候他不會動手、你也不能開槍，介紹完才開打。keep：平常那句話最少留幾秒
  brief: [['calm', 5, 0, 0], ['white', 7, 0.06, 0.32], ['yellow', 7, 0.4, 0.92], ['red', 6, 1, 1]], keep: 2.2,
  foe: { gun: 'pistol_old', hp: 60 },
  loot: { crate: [['loot_can', 1], ['loot_lighter', 1], ['ammo_9mm', 20]], cabinet: [['loot_spoon', 1], ['loot_cigs', 2]], medbox: [['med_bandage', 3]] },
};
export const RANGE = { at: [23.5, 12.5], marks: [5, 10, 15, 20] };
export const HOME = {
  lamps: [[3.5, 3.5], [10.5, 4.2], [14.5, 4.2], [21.5, 3.5], [4.5, 8], [11.5, 8], [18.5, 8], [23.5, 8], [4.5, 13], [10, 13], [15.5, 13], [22.2, 12.5]],
  fade: 0.055, dark: 0.5, torch: 0.22, lampH: 2.35,
  view: 45, // 看多遠（裡面最長 24 公尺，外面不用畫）
  exitAt: -0.25, // 出發的門往北移多少（南邊就是牆角）
  bed: [5, 1], // 床頭在哪一格（模板的座標），往南兩格
  // 從哪裡開始：[x, y, 面向]。bed 床邊醒來（剛打開遊戲、死了、失蹤），對著房門；door 從出發的門走回來（撤離、教學、測試房間、殭屍模式）
  start: { bed: [4.4, 1.9, 0.9], door: [22.4, 8, Math.PI] },
};

// 腳步聲。sound：每一種地面用哪一組錄音、播放多快、多大聲（照原版的倍率：草地 0.6、泥土 0.8、碎石 1.2、水 1.3、木板橋 1.6）
export const STEP = {
  takes: 6, // 每一組錄了幾步
  sound: [['grass', 1, 0.75], ['dirt', 1, 0.85], ['gravel', 1, 1.1], ['wood', 1, 1], ['hard', 1, 1], ['water', 1, 1.15], ['gravel', 1.08, 1.1], ['wood', 0.86, 1.3], ['hard', 0.94, 0.95]], // 順序和 src/sim/tiles.js 的 F 一樣
  mine: { prone: [0.07, 1100], crouch: [0.13, 2400], walk: [0.34, 7000], run: [0.62, 14000] }, // 自己的：[多大聲, 最高頻率]
  other: 0.95, // 別人的：最大聲的時候多大聲（遠近照原版）
  creak: { [7]: 0.45, [3]: 0.12 }, // 木板橋、木地板走幾步會嘎吱一聲（機率）
};

// 使用者在試聽頁選的錄音（assets/fps-audio/fx_名字_第幾段.mp3）：[幾段, 多大聲]。大小聲對著本來合成的那一聲量的
export const FX = {
  boomfar: [2, 3.4], head: [3, 0.88], plate: [2, 0.66], open: [2, 0.4], shut: [2, 0.29], swing: [3, 0.6],
  moan: [3, 0.95], growl: [3, 0.87], whine: [2, 1.5],
  boom: [2, 2.5], wall: [3, 0.33], zfound: [3, 0.78], zdead: [3, 1.55],
  bare: [3, 0.42], vest: [3, 0.4], stop: [3, 0.62], stab: [3, 0.32], bark: [3, 0.52],
  bigsw: [3, 0.6], bighit: [3, 0.58], axesw: [3, 0.46], axehit: [3, 0.58], wrenchsw: [3, 0.55], wrenchhit: [3, 1.15],
  ritualsw: [3, 0.6], ritualhit: [3, 0.32], fastsw: [3, 0.67], fasthit: [3, 0.46], plasticsw: [3, 0.5], plastichit: [3, 0.85],
  // 怪物的叫聲（平常 idle、發現你 alert、倒下 death），大小聲照原版的比例
  bearidle: [2, 0.93], bearalert: [2, 0.84], beardeath: [1, 1.7], mistidle: [2, 0.37], mistalert: [2, 0.59], mistdeath: [1, 0.96],
  runneridle: [2, 1], runneralert: [2, 0.68], runnerdeath: [1, 1.2], jumpidle: [2, 0.88], jumpalert: [2, 0.89], jumpdeath: [1, 0.93],
  grabidle: [2, 0.95], grabalert: [2, 1.6], grabdeath: [1, 1.4], crawlidle: [2, 1.2], crawlalert: [2, 1.4], crawldeath: [1, 0.95],
  bloatidle: [2, 0.46], bloatalert: [2, 0.73], bloatdeath: [1, 0.66], spitidle: [2, 0.49], spitalert: [2, 0.93], spitdeath: [1, 0.62],
  screamidle: [2, 0.51], screamalert: [2, 0.55], screamdeath: [1, 0.85],
  tankidle: [2, 1.3], tankalert: [2, 1.4], tankdeath: [1, 1.6],
  pin: [3, 0.25], light: [1, 0.3], toss: [3, 0.38], bounce: [3, 0.4], // 丟東西：拔插銷、點打火機、甩出去、落地
  brass: [3, 0.29], hull: [3, 0.32], crackby: [3, 0.34], flyby: [3, 0.37], // 彈殼、霰彈殼落地；步槍子彈（超音速，「啪」）、手槍和霰彈的子彈飛過去
  horn: [1, 0.38], shiphorn: [1, 0.55], heli: [1, 1], boat: [1, 1], // 火車、船的汽笛；直升機、船的引擎（一直重複放，大小聲在 MOTOR）
};
// 近戰武器用哪一組揮空（名字＋sw）、砍中（名字＋hit）；沒寫的都用小刀的 swing、stab
export const BLADES = {
  melee_machete: 'big', melee_katana: 'big', melee_kukri: 'big', melee_bowie: 'big', melee_axe: 'axe', melee_wrench: 'wrench', melee_ritual: 'ritual',
  melee_butterfly: 'fast', melee_karambit: 'fast', melee_shadow: 'fast', melee_butter: 'plastic',
};
export const PELLETS = { gap: 0.04, wall: 3 }; // 幾秒內的同一種算同一槍、打到牆最多幾聲
export const BOOM_FAR = 30; // 爆炸離幾公尺以上，放遠的那一種
// 哪一組野獸的哪一種叫聲是錄音（組和原版一樣，見 faudio.js 的 KIN）。盔甲屍：同樣是霧屍的聲音，悶在頭盔裡（lp）
const call = (g) => ({ idle: `${g}idle`, alert: `${g}alert`, death: `${g}death` });
const MOAN = { idle: 'moan', alert: 'zfound', death: 'zdead' };
export const CALLS = {
  zombie: MOAN, armored: { ...MOAN, lp: 900 }, dog: { bark: 'bark', alert: 'growl', death: 'whine' },
  bear: call('bear'), mistman: call('mist'), runner: call('runner'), jumper: call('jump'), grabber: call('grab'), crawler: call('crawl'), bloater: call('bloat'), spitter: call('spit'), screamer: call('scream'), tank: call('tank'),
};

// 聽得到、看不到的聲音在畫面上的提示（顏色、幾秒和原版 src/render/effects.js 一樣）
export const RIPPLE = {
  max: 24, fuzz: 0.1, step: 0.7, life: 1.2, height: 0.9, edge: 34,
  loud: ['gun', 'shout', 'shriek', 'bark', 'explosion', 'roar'],
  color: {
    step: '#cfc8b8', gun: '#f0a040', shout: '#e05a4a', door: '#c9a870', impact: '#f0d080', reload: '#aaaaaa', search: '#beaa82', swing: '#c8c8c8', whistle: '#f0f0c8', generator: '#f0c850',
    meleeHit: '#e06e5a', explosion: '#ff963c', smoke: '#c8c8c8',
  },
};

export const TUNE = {
  sens: 1, // 滑鼠靈敏度
  fov: 80, // 視角（左右）
  view: 130, // 看得到幾公尺（霧）
  headMul: 1, // 爆頭傷害再乘多少（1 = 和原版一樣：多數槍 2 倍，狙擊槍 2.5 倍）
  recoil: 1, // 後座力（畫面往上跳）
  enemyAim: 1, // 敵人的準度誤差倍率（越大越不準）
  bright: 1, // 畫面多亮（每台螢幕不一樣）
  steps: 1, // 別人的腳步聲多大聲
  volume: 70, // 音量、背景音（風、蟲、烏鴉）、配樂：預設和原版一樣
  ambience: 60,
  music: 30,
  ripples: 1, // 聽得到、看不到的聲音要不要在畫面上提示（下面這幾個都是 1 開、0 關）
  numbers: 1, // 打中敵人跳出傷害多少
  shake: 1, // 走路、被打到的鏡頭晃動
  gore: 1, // 血、斷肢
  raw: 1, // 直接讀滑鼠的原始訊號（不經過 Windows 的加速）：甩很快的時候畫面才不會亂跳。下次鎖滑鼠的時候換
  guide: 1, // 新手指引
  spot: 1, // 新手指引的聚光燈
};
// [最小, 最大, 一格, 名稱]
export const TUNE_INFO = {
  sens: [0.2, 3, 0.1, '滑鼠靈敏度'],
  fov: [60, 110, 5, '視角（度）'],
  view: [60, 200, 10, '看多遠（公尺）'],
  headMul: [0.5, 3, 0.25, '爆頭傷害倍率'],
  recoil: [0, 2, 0.1, '後座力'],
  enemyAim: [0.5, 3, 0.1, '敵人的誤差'],
  bright: [0.5, 2.5, 0.1, '亮度'],
  steps: [0.5, 2, 0.1, '敵人的腳步聲'],
  volume: [0, 100, 5, '音量'],
  ambience: [0, 100, 5, '背景音'],
  music: [0, 100, 5, '配樂'],
  ripples: [0, 1, 1, '聲音提示'],
  numbers: [0, 1, 1, '傷害數字'],
  shake: [0, 1, 1, '鏡頭晃動'],
  gore: [0, 1, 1, '血和斷肢'],
  raw: [0, 1, 1, '滑鼠原始訊號'],
  guide: [0, 1, 1, '新手指引'],
  spot: [0, 1, 1, '新手的聚光燈'],
};

// 第一次遇到狀況才跳的提示（ftips.js）：show 顯示幾秒、read 看了幾秒才算教過、rest 兩句中間隔幾秒、scan 幾秒看一次、look 多遠以內的敵人、hot 被發現之後幾秒內還算
export const TIP = { show: 7, read: 2.5, rest: 1.5, scan: 0.25, look: 35, hot: 4 };
// 新手指引的聚光燈（fspot.js）。dim 旁邊多暗、hold 暗幾秒、fade 幾秒變回來、zoom 圈圈幾秒縮進來；look 指多遠以內的箱子、reach 多近就不寫字
// min、most 圈圈最小幾點、最大佔畫面高度幾成；edge 畫面外的貼在離邊邊幾點；scan 幾秒找一次；calm 打起來之後收掉幾秒（near 公尺內有人發現你、起疑到 heed）；brief 撤離點指幾秒、back 走到多近再出來
export const SPOT = { dim: 0.62, hold: 3.2, fade: 0.7, zoom: 0.45, look: 14, reach: 2.4, min: 64, most: 0.7, edge: 64, pad: 9, scan: 0.25, calm: 4, near: 40, heed: 0.2, brief: 15, back: 40 };

// 打到敵人的回饋。mark：標記留幾秒（擋下來、打中、爆頭、打倒）；pop：剛出來大幾成；ear：自己打中的聲音離再遠也聽得到幾成
// flinch：中彈被推的力道 [最少, 每一點傷害加多少, 最多, 沒打穿剩幾成]；lean：往後仰、往旁邊歪多用力；snap：打到頭，頭往後甩多用力；cap 連續中彈最多推到多快
export const HIT = { mark: { block: 0.22, hit: 0.28, head: 0.4, kill: 0.6 }, pop: 0.7, ear: 0.42, flinch: [0.55, 1 / 45, 1.7, 0.45], lean: [290, 230], snap: 620, cap: 520 };

// 滑鼠：擋掉瀏覽器偶爾送來的假移動量（fmouse.js）。most：一筆超過視窗的幾成；big：多大才算可疑（點）；moving：每毫秒幾點算在移動；burst：突然快幾倍；agree、wait：下一筆至少要有幾成快、隔多久以內，才算真的在甩；memory：看最近幾毫秒
// 沒辦法鎖滑鼠的時候：edge：畫面邊邊幾成算在邊邊；turn：一秒往左右、上下轉幾弧度
export const MOUSE = { most: 0.5, big: 60, moving: 0.6, burst: 3, agree: 0.3, wait: 250, memory: 40, edge: 0.04, turn: [2.4, 1.1] };

// 畫質。scale：畫面解析度的倍率、msaa：邊緣平滑、near：多近的樹畫細的、grass：草長到幾公尺外
export const QUALITY = {
  high: { name: '高', scale: 1, msaa: 4, near: 42, grass: 46 },
  medium: { name: '中', scale: 0.85, msaa: 2, near: 28, grass: 32 },
  low: { name: '低（內建顯示）', scale: 0.7, msaa: 0, near: 16, grass: 18 },
};

export const GUNPLAY = {
  aimPush: 0.9, // 瞄準的時候槍往後頂少掉幾成：頂到眼前會忽大忽小，連發看起來就是槍上下抖
  // 散佈（原版是給俯視用的，第一人稱要準很多，「瞄到頭就爆頭」才成立）
  hip: 0.55, aim: 0.2, pellet: 0.6, bloom: 0.25, move: 0.6,
  speedMul: 4, // 子彈速度（原版一秒 45～120 格，第一人稱看起來太慢）
  rangeMul: 1.8, // 射程（原版的畫面看不到那麼遠）
  sniperReach: 130, // 狙擊槍至少打得到這麼遠：和預設看得到的距離（TUNE.view）一樣，不然瞄到了子彈會半路不見
  // 狙擊槍以外的槍，沒裝配件的時候散佈是幾倍（腰射、瞄準、霰彈），配件裝齊了是 1 倍（使用者決定的）。share：每一格配件各佔多少；dotShare：裝得上狙擊鏡的槍裝紅點算幾成
  loose: { hip: 1.7, aim: 2.5, pellet: 1.5 },
  share: { hip: { laser: 0.5, grip: 0.25, muzzle: 0.25 }, aim: { sight: 0.5, grip: 0.25, muzzle: 0.25 } }, dotShare: 0.7,
  // 越稀有越準：腰射、瞄準的散佈再乘（原版沒有，使用者決定的）。敵人的準度不變
  raritySpread: { common: 1, uncommon: 0.93, rare: 0.86, epic: 0.79, legendary: 0.72 },
  // 爆頭改成瞄準之後，稀有的槍原本「比較容易爆頭」沒有了：換成後座力比較小
  rarityKick: { common: 1, uncommon: 0.92, rare: 0.84, epic: 0.76, legendary: 0.68 },
  proneSpread: 0.67, // 趴著再乘（蹲著的倍率用原版的）
  deadeye: 5, // 「神射」詞條：原版爆頭率 +2%／+4%／+6%，這裡瞄到頭就爆頭，換成爆頭傷害 +10%／+20%／+30%
  // 敵人的準度：原版的判定圈半徑 0.34 公尺、沒有高低；這裡身體比較窄、還要瞄高低，誤差縮小到打中的機會和原版差不多（tests/fpsdemo.test.mjs 有比）
  foeSide: 0.77, foeUp: 0.2,
  zoom: { pistol: 1.25, smg: 1.3, shotgun: 1.2, rifle: 1.5, lmg: 1.4, sniper: 4, bow: 1.6, launcher: 1.2, scope: 4, dot: 1.6 }, // scope、dot：裝了狙擊鏡、紅點瞄準器
  aimTime: 0.18,
};

// 後座力：照真的槍算。子彈的衝量 ÷ 槍的重量 ＝ 槍往後的速度，再乘上這種槍「往上翻」的程度
// 衝量（公斤・公尺／秒）是常見彈頭重量、初速估的概略值；重量（公斤）是同類真槍的大概重量
export const IMPULSE = { cell: 1.6, gas: 24, tesla: 9, nail: 1.3, '9mm': 3.3, 45: 4.6, '556': 5.8, '762': 7.8, 308: 11.6, '12g': 15, bolt: 0.6, '40mm': 17 };
// 每一把槍多重（同類真槍的大概重量），沒寫的照 RECOIL 裡同一類的
export const GUN_KG = {
  pistol_old: 0.75, pistol_service: 0.85, pistol_revolver: 1, pistol_auto: 0.9, pistol_silenced: 1.15, pistol_45: 1,
  smg_worn: 3.4, smg_compact: 2.4, smg_45: 3.6, smg_silenced: 3.4, smg_rapid: 2.7, smg_sup556: 3.2,
  rifle_ar: 3.8, rifle_556: 3.4, rifle_mil: 3.6, rifle_battle: 4.5, rifle_carbine: 3.9, rifle_silenced: 4.2, rifle_dmr: 5.2, rifle_marksman: 4.6,
  shotgun_pump: 3.3, shotgun_auto: 3.8, shotgun_double: 3.1, shotgun_short: 2.6, shotgun_foreman: 4.2, shotgun_police: 3.4, shotgun_drum: 5.2,
  sniper_bolt: 4.3, sniper_single: 3.2, sniper_mist: 4.6, sniper_heavy: 6.5, sniper_amr: 12.5,
  zw_raygun: 1.2, zw_thunder: 6.5, zw_tesla: 4.6, zw_nail: 2.6, zw_lever: 3.3, zw_drum: 5.4, zw_belt: 9.5, zw_dual: 1.1, zw_amr: 12,
};
// flip：每 1 公尺／秒往上幾度　side：左右亂跳（往上的幾成）　drift：固定偏右（往上的幾成）
// stay：跳上去之後不會自己回來的部分（連發要自己往下拉）　w：彈回來多快（越大越快）　push：槍身往後撞幾公尺
export const RECOIL = {
  pistol: { kg: 0.85, flip: 0.6, side: 0.3, drift: 0.05, stay: 0.2, w: 15, push: 0.03 }, // 槍輕、沒有槍托：手腕往上翻，回得快
  smg: { kg: 3, flip: 0.5, side: 0.55, drift: 0.1, stay: 0.4, w: 22, push: 0.012 }, // 一發很小，但一直抖
  rifle: { kg: 3.8, flip: 0.52, side: 0.35, drift: 0.22, stay: 0.45, w: 16, push: 0.03 }, // 連發往右上爬
  lmg: { kg: 7.5, flip: 0.6, side: 0.4, drift: 0.12, stay: 0.4, w: 16, push: 0.025 },
  shotgun: { kg: 3.3, flip: 0.95, side: 0.2, drift: 0.08, stay: 0.3, w: 9, push: 0.075 }, // 重重一撞，慢慢回來
  sniper: { kg: 4.3, flip: 1.2, side: 0.15, drift: 0.1, stay: 0.25, w: 8, push: 0.085 },
  bow: { kg: 3.5, flip: 0.5, side: 0.2, drift: 0, stay: 0.2, w: 14, push: 0.01 },
  launcher: { kg: 2.7, flip: 0.75, side: 0.15, drift: 0.05, stay: 0.25, w: 9, push: 0.07 },
  stance: [1, 0.85, 0.5], // 站、蹲、趴：趴著有地面撐住
  hip: 1.25, // 沒有抵肩
};

// 換彈的動作（時間、裝幾發都照原版）。沒寫的是換彈匣
// shell：一發一發塞　drum：左輪，彈巢甩出來一顆一顆塞　hinge：折開槍管塞　string：拉弦上箭
export const RELOAD = {
  shell: ['shotgun_pump', 'shotgun_auto', 'shotgun_short', 'shotgun_police', 'zw_lever'], drum: ['pistol_revolver'], hinge: ['shotgun_double', 'sniper_single', 'launcher_40'], string: ['crossbow', 'bow_steel'], belt: ['lmg_556', 'zw_belt'],
  pair: ['zw_dual'], // 兩把一起：彈匣掉出來，兩把往腰上的新彈匣壓下去
  cell: ['zw_raygun', 'zw_thunder', 'zw_tesla', 'zw_nail'], // 電池、氣罐、釘條：整個換，不能一發一發壓
  cycle: ['shotgun_pump', 'shotgun_short', 'shotgun_police', 'sniper_bolt', 'sniper_mist', 'sniper_heavy', 'sniper_amr', 'zw_amr', 'zw_lever'], // 打一發要拉一次
};

// 壓子彈（背包裡把子彈拖到槍上）：差幾發就一發一發壓幾次，壓一發槍裡才多一發。按 R 換彈還是原版的時間
// each：每一種子彈壓一發幾秒（越大顆、彈簧越硬越久）；out、back：拔出彈匣舉到面前、裝回槍上，是原版換彈時間的幾倍；seat：這一發壓到幾成才算進去
export const PRESS = { each: { '9mm': 0.6, 45: 0.62, 556: 0.68, 762: 0.72, 308: 0.78, '12g': 0.8 }, out: 0.4, back: 0.5, seat: 0.66 };

// 拿槍出來的動作（幾秒）。只是動作：多久才能開槍照原版（換槍 0.35 秒、換刀 0.2 秒），急著開槍動作會快點做完
export const DRAW = {
  away: 0.17, // 舊的放下去
  time: { pistol: 0.45, smg: 0.58, rifle: 0.64, lmg: 0.78, shotgun: 0.64, sniper: 0.72, bow: 0.64, launcher: 0.68, melee: 0.42 }, // 新的拿起來
  // 拿起來之後檢查一下槍：每一種動作多久
  act: { press: 0.62, press2: 0.8, bolt: 0.62, bolt2: 0.86, slap: 0.72, pump: 0.6, turn: 0.72, tap: 0.56, cover: 0.68, drum: 0.84, break: 0.84, string: 0.72, lever: 0.7, twirl: 0.66 },
  // 近戰的花招（樣子在 ftricks.js）：[拿出來的, 按 Y 檢視的] 幾秒。越稀有越久、越花。拿出來 0.2 秒後就能揮，一揮花招就收掉
  melee: { melee_knife: [0.62, 2.3], melee_machete: [0.95, 3.2], melee_hunting: [0.95, 3.4], melee_axe: [0.95, 3.8], melee_wrench: [1.3, 4.4], melee_katana: [1.5, 5], melee_ritual: [1.75, 5.6],
    // 開箱的刀（fitems.js、fflips.js）
    melee_butterfly: [2, 6.4], melee_karambit: [1.7, 5.4], melee_m9: [1.8, 5.4], melee_skeleton: [1.7, 5.6], melee_flip: [1.7, 5.4], melee_kukri: [1.8, 5.6], melee_bowie: [1.8, 5.6], melee_shadow: [1.7, 5.2],
    melee_butter: [0.8, 2.8], melee_cutter: [0.9, 3], melee_fruit: [0.75, 2.6] },
  // 槍按 Y 檢視幾秒（flook.js）：mag 拔彈匣看一看再拉槍機、drum2 左輪轉彈巢、tube／auto 看裝彈口、shell 抽一發出來看、belt 掀機槍上蓋、arrow 拿起箭看；other：其他沿用上面 act 的動作，慢幾倍
  look: { mag: 3, drum2: 2.8, tube: 2.4, auto: 2.5, shell: 2.7, break2: 2, belt: 3.4, arrow: 2.6, twin: 3, other: 1.6 },
  // 金色的槍按 Y 先演的那一段（fshow.js）幾秒；join：最後幾秒和後面拔彈匣的動作接在一起
  show: { rifle_silenced: 3.3, shotgun_foreman: 3.4, sniper_mist: 4.4, rifle_mil: 3.7, smg_sup556: 3.2, bow_steel: 3.7, sniper_amr: 3.8, join: 0.2 },
  mist: { every: 0.09, size: 0.014, a: 0.07, life: 0.7 }, // 祭刀的水氣：多久一團、多大（公尺）、多濃、幾秒散掉
  again: 0.82, // 這一局不是第一次拿這把：檢查的動作快一點
  join: 0.86, // 拿起來做到幾成，左手開始去做檢查
  whip: ['melee_ritual', 'melee_butterfly', 'melee_karambit', 'melee_m9', 'melee_skeleton', 'melee_flip', 'melee_kukri', 'melee_bowie', 'melee_shadow'], // 稀有的刀：不等拿好，從畫面外面就甩著拿出來
  hurry: 4, // 急著開槍、瞄準、換彈：拿起來快幾倍
  drop: 0.12, // 急著做別的事：檢查的動作幾秒內收掉
  hand: { pistol: [0.3, 0.72], other: [-1, 0] }, // 左手什麼時候從畫面外伸過來、扶好：手槍先單手抽出來，長槍從頭到尾兩隻手都在槍上
  // 每一把：[從哪裡拿, 拿起來之後做什麼]，每一把都不一樣
  // 從哪裡（樣子在 fmodel.js 的 RAISE）：hip 腿上的槍套、chest 胸前、under 腋下、sling 掛在身前、back 背後、port 槍口朝上抱在胸前、haul 很重，慢慢抬起來
  // 做什麼（fmodel.js 的 checkPose）：press 拉開滑套看一眼（press2：舊了會卡，拉兩次）、bolt 拉槍機（bolt2 拉兩次）、slap 拉住再拍下去、pump 推拉護木、turn 開栓看一眼、
  //   左手不碰槍口、滅音器（開過槍會燙）
  //   tap 拍一下彈匣底、cover 壓一下機槍的上蓋、drum 甩出彈巢看一眼、break 折開看一眼、string 按一下弦上的箭
  guns: {
    pistol_service: ['hip', 'press'], pistol_old: ['hip', 'press2'], pistol_45: ['chest', 'press'], pistol_auto: ['hip', 'tap'], pistol_silenced: ['chest', 'tap'], pistol_revolver: ['hip', 'drum'],
    smg_compact: ['under', 'slap'], smg_worn: ['under', 'bolt2'], smg_45: ['sling', 'tap'], smg_silenced: ['sling', 'slap'], smg_rapid: ['port', 'slap'], smg_sup556: ['under', 'tap'],
    rifle_ar: ['back', 'bolt'], rifle_556: ['sling', 'bolt'], rifle_mil: ['port', 'tap'], rifle_battle: ['back', 'slap'], rifle_silenced: ['back', 'bolt2'], rifle_carbine: ['port', 'bolt2'], rifle_marksman: ['port', 'bolt'], rifle_dmr: ['back', 'tap'],
    lmg_556: ['haul', 'cover'],
    shotgun_pump: ['back', 'pump'], shotgun_police: ['port', 'pump'], shotgun_short: ['under', 'pump'], shotgun_auto: ['under', 'bolt'], shotgun_foreman: ['haul', 'tap'], shotgun_drum: ['haul', 'bolt'], shotgun_double: ['sling', 'break'],
    sniper_bolt: ['back', 'turn'], sniper_mist: ['port', 'turn'], sniper_single: ['back', 'break'], sniper_heavy: ['haul', 'turn'], sniper_amr: ['haul', 'bolt2'],
    crossbow: ['under', 'string'], bow_steel: ['back', 'string'], launcher_40: ['haul', 'break'],
    // 殭屍模式專用。lever 扳一下槓桿、twirl 兩把一起用手指轉一圈
    zw_raygun: ['chest', 'press2'], zw_thunder: ['back', 'cover'], zw_tesla: ['sling', 'bolt2'], zw_nail: ['hip', 'bolt2'], zw_lever: ['port', 'lever'], zw_drum: ['haul', 'slap'], zw_belt: ['sling', 'cover'], zw_dual: ['hip', 'twirl'], zw_amr: ['sling', 'turn'],
  },
};

// 自己開槍的煙：每一發固定幾團（不看畫面更新率），往兩邊、往上散開，不要擋住準星
export const SMOKE = {
  puffs: { pistol: 1, smg: 1, rifle: 1, lmg: 1, shotgun: 3, sniper: 2, bow: 0, launcher: 2 },
  size: 0.02, grow: 2.2, a: 0.06, life: 0.28, // 一開始多大（公尺）、會變大幾倍、多濃、幾秒散掉
  side: 1.5, up: 0.9, // 往旁邊、往上飄多快
  aim: 0.45, // 瞄準的時候再淡到幾成
};

// 自己槍口的火光。size：腰射的時候多大（公尺，沒寫的是 other）、sup：消音的剩幾成
// aim：瞄準到幾成就完全看不到。開鏡的時候槍口在準星、槍身的正後面，會被擋住；火光在槍口前面，也照不到槍朝自己的這一面
export const FLASH = { size: { pistol: 0.055, shotgun: 0.11, sniper: 0.11 }, other: 0.075, sup: 0.3, aim: 0.9, glow: 0.7 };

// 血、斷肢。cut：打死的那一發，打到 [手腳, 身體, 頭] 有多少機會斷掉（打到身體時斷的是旁邊的手）
export const GORE = {
  cut: { shotgun: [0.95, 0.45, 0.9], sniper: [0.85, 0, 0.9], rifle: [0.35, 0, 0.12], lmg: [0.4, 0, 0.2], smg: [0.08, 0, 0], pistol: [0.05, 0, 0], bow: [0.1, 0, 0], launcher: [0.6, 0.3, 0.3] },
  near: 9, // 霰彈要在幾公尺以內才打得斷
  second: 0.3, // 霰彈一次斷兩個地方的機會
  arm: 0.14, elbow: 1.12, hip: 0.82, knee: 0.5, // 手：離身體中心多遠以外；手肘、骨盆、膝蓋的高度
  hat: 0.7, // 爆頭時帽子飛掉的機會
  spurt: 1.8, // 斷口噴血幾秒
  pool: [0.62, 7], // 血灘最大半徑（公尺）、幾秒擴散完
  stains: 170, // 地上、牆上最多幾塊血跡
  gibs: 40, // 最多幾塊掉在地上的東西（舊的先消失）
};

// 探頭（Q／E）、姿勢
export const MOVES = {
  lean: 0.42, leanRoll: 13, leanTime: 0.16, leanDrop: 0.07, leanProne: 0.55, // 頭往旁邊幾公尺、歪幾度、多快、低多少、趴著剩幾成
  proneSpeed: 0.75, proneTime: 0.75, // 爬多快；趴下、爬起來要多久（這段時間不能開槍）
  proneSeen: 0.55, proneNotice: 0.65, // 趴著：超過原版看得到的距離幾成就不會越來越警覺、近的地方警覺得比蹲著慢
};

// 跳（空白鍵）。up：原地跳多高（公尺）、g：掉下來多快、cost：花多少體力（滿的是 6）、spread：在空中散佈多幾度
// 面前有矮的東西（沙包、柵欄、木箱）就翻過去：reach 幾公尺內、最高 high、最遠落在 far 公尺外、要 time 秒（不能開槍）
export const JUMP = { up: 0.5, g: 12, cost: 0.6, spread: 5, vault: { reach: 0.7, high: 1.25, far: 2.7, time: 0.7, cost: 1, lift: 0.62 } };

// 把燈關掉（L）：只剩月光，看得清楚幾公尺、剩多亮；還沒發現你的敵人，看得到你的距離剩幾成
export const LAMP_OFF = { range: 6, light: 0.24, seen: 0.6 };

// 敵人趴下、探頭（原版沒有）。槍法照原版，只有趴著、探頭的時候停在原地
// lie：遠距離（far 以外）交戰時每秒趴下的機會，你靠近到 near 以內、或看不到你 lost 秒就爬起來
// peek：剛好看不到你的時候，從樹、牆旁邊探頭的機會；露出來 out 秒、縮回去 hide 秒，探 times 次，過 cd 秒才會再來
// snipe：狙擊手在狙擊點趴著；前面沒有箱子擋著（看得到 clear 公尺外）才趴
export const FOE_POSE = {
  lie: { merc: 0.4, elite: 0.4, boss: 0.25, foreman: 0.25, commander: 0.25 }, far: 13.5, near: 12, lost: 1.2, cd: [5, 9],
  peek: { scav: 0.2, merc: 0.7, elite: 0.7, boss: 0.7, foreman: 0.7, commander: 0.7 }, out: [1.2, 2.2], hide: [0.5, 0.9], times: [1, 2], close: 4, speed: 1.6,
  snipe: { clear: 14, open: 0.65, up: 0.95 }, // open：掃視的方向有幾成看得到才趴、up：要離開狙擊點之前幾秒先爬起來
};

// 用槍的敵人跟丟你之後找多久、怎麼找（fseek.js；原版只看 4～8 秒，狙擊手看 12～15 秒）。野獸照原版
// time：找幾秒（other：傭兵、頭目、狙擊手）；miss：只知道大概的位置，差幾公尺；reach：你跑多遠以內他猜得到
// range：在那附近幾公尺找；apart：找過的地方幾公尺內不再找；stay：一個地方看幾秒；heed：找的時候的警覺（黃色）
// 狙擊手：sweep 幾秒換一邊看、glass 看幾秒沒有就換位置、hike 最遠換到幾公尺外　nodes：找路最多看幾格
export const SEEK = {
  time: { scav: [18, 22] }, other: [30, 45], miss: [2.5, 6], reach: 18, range: 11, apart: 3.5, stay: [1.6, 3], heed: 0.4,
  sweep: [1.4, 2.6], glass: [9, 14], hike: 60, nodes: 700,
};

// 警覺到多少會走過來看（原版 src/sim/ai.js：0.35），畫面上的提示從白色變黃色
export const AWARE = { look: 0.35 };

// 敵人說話（字和原版一樣，見 src/data/voices.js；錄音在 assets/fps-audio/v誰_哪一種_第幾句.mp3，改了字要重錄）：幾種人聲、多久說一次、多遠聽得到
export const SAY = { voices: 4, cd: 3.5, hurtCd: 2, gap: 0.7, shout: 55, talk: 22, text: 26, calm: ['hear', 'search', 'calm', 'kill'] };

// 子彈從旁邊幾公尺內飛過去，聽得到
export const WHIZ = 1.8;

export const SPAWN_FIGHT = { id: 'V', name: '村莊外圍（馬上有敵人）', x: 148, y: 130 };

// 背景音、配樂（數字照原版 src/audio.js）：main 是音量 100 的時候整體多大聲、base 是背景音 100 的時候
// scene：在哪裡聽得到多少（crickets 蟲、wind 風、leaves 樹葉、room 房間的底噪；礦場：drips 滴水、deep 地底的迴響、rumble 坑道深處的隆隆聲、gust 比較低的風）；every：烏鴉、遠處的吱嘎幾秒一次、第一次多久
export const AMBIENT = {
  main: 1.21, base: 0.417, music: 0.67, fade: 2.5, combat: 14, near: 30,
  skip: { combat: 8 }, // 交戰那一首前面 8 秒幾乎沒聲音，從第 8 秒開始放
  scene: {
    woods: { crickets: 0.28, wind: 0.35, leaves: 0.04, room: 0 },
    indoor: { crickets: 0.12, wind: 0.105, leaves: 0, room: 0 },
    home: { crickets: 0.05, wind: 0, leaves: 0, room: 0.12 },
    asylum: { wind: 0.16, deep: 0.3, rumble: 0.25, room: 0.06 }, // 殭屍模式：療養院
  },
  mine: { // 黑石礦場：外面、室內、坑道裡
    out: { drips: 0.45, deep: 0.25, rumble: 0.3, gust: 0.18 },
    indoor: { drips: 0.45, deep: 0.25, rumble: 0.3, gust: 0.054 },
    cave: { drips: 0.6, deep: 0.35, rumble: 0.4, gust: 0 },
  },
  city: { // 市區：街上、室內、捷運隧道、城市下水道
    out: { wind: 0.4, rumble: 0.2 },
    indoor: { wind: 0.1, rumble: 0.12, room: 0.08 },
    subway: { rumble: 0.4, deep: 0.22, drips: 0.12 },
    sewer: { drips: 0.6, deep: 0.35, rumble: 0.3 },
  },
  siren: { first: [10, 30], every: [40, 80] },
  howl: { first: [15, 30], every: [25, 50] },
  clank: { first: [10, 40], every: [30, 60] },
  drip: { first: [2, 2], every: [1.5, 5] },
  settle: { first: [10, 30], every: [25, 55] },
  crow: { first: [8, 20], every: [20, 45] },
  creak: { first: [10, 25], every: [25, 50], home: [20, 40] },
};
// 生命剩幾成會聽到心跳、低於幾成跳出警告
export const LOW = { beat: 0.3, half: 0.5, quarter: 0.25 };

// 市區的船、直升機：提早幾秒開過來
export const VISIT = { boat: 26, heli: 14 };
export const MOTOR = { heli: 0.9, boat: 0.5, far: 95, loop: [0.15, 3.45], rec: { heli: 0.45, boat: 0.28 } }; // 引擎多大聲、幾公尺外聽不到；loop：錄音從第幾秒開始、重複多長；rec：放錄音的時候多大聲

// 標記（滑鼠中鍵）：最遠標到哪裡、按住幾秒跳出選單、滑鼠移多少才算選
export const PING_UI = { far: 60, hold: 0.22, dead: 24, max: 3 };
// 傷害數字：最多幾個、在畫面上往上飄多少點
export const NUMBERS = { max: 24, join: 0.12, life: 0.9, crit: 1.3, up: 34 };
// 子彈的光（顏色、長度照原版 src/data/tracers.js）。bright：多亮、long：原版的一格畫幾公尺（子彈快 4 倍，跟著拉長）、bolt：弩箭的箭身
export const TRACER = { bright: 1.15, long: 4.2, bolt: [0.4, 0.27, 0.13] };

// 連線（fhost.js、fmirror.js）
// 原版的說明裡，第一人稱按鍵不一樣的（Z 是趴下，誘餌娃娃改成 V）
export const ownKeys = (s) => s.replace(/按 Z/g, '按 V');
export const NET = {
  ver: 20, // 第一人稱連線的版本：改了會影響連線的東西就加一，兩邊一樣才連得上
  port: 8789, // 伺服器的埠（原版是 8788，兩個可以同時開）
  back: 12, // 打不打得中照開槍的人看到的：最多往回算幾步（12 步 = 0.2 秒）
  delay: 4, // 別人、敵人的畫面慢幾步，中間才補得順
  delayMax: 10, // 網路不穩的時候最多慢幾步
  smooth: 12, // 房主說的位置和自己走的不一樣：多快修過去
  fly: 70, // 多近的投擲物、紅外線會送（公尺）
  pings: 64, // 量延遲：記得最近幾則畫面是什麼時候送的
  pingEvery: 15, // 每幾則畫面告訴大家一次每個人的延遲
  hordeEvery: 3, // 殭屍模式一次要送很多隻：每 3 步送一次（每秒 20 次），其他地圖是 2 步
};

// 瀏覽器當房主（frtc.js、froom.js、fworker.js）：用房號在 PeerJS 的免費配對服務找到對方，找到之後兩邊的瀏覽器直接連
export const ROOM = {
  broker: 'wss://0.peerjs.com/peerjs', // 配對服務
  key: 'peerjs', // 公開的，大家都用這個
  prefix: 'mistforestfps-', // 配對服務是大家共用的：房號前面加這個，不會和別的遊戲撞
  ice: [
    { urls: 'stun:stun.l.google.com:19302' }, // 問自己對外的 IP 是多少
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }, // 直接連不上的時候幫忙轉送（公開的，內容是加密的）
  ],
  letters: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', // 房號用的字：沒有容易看錯的 I、L、O、0、1
  size: 6,
  beat: 2, // 幾秒打一次招呼
  dead: 14, // 幾秒完全沒消息就當作斷了（原版房主也是等 15 秒）
  dial: 20, // 幾秒連不上就放棄
  probe: 10, // 斷線的時候花幾秒確認是不是房主關掉了
  peers: 12, // 最多幾台電腦連著（一局最多 5 人，其他的是在看房間）
  links: 3, // 一台電腦最多同時幾條（查詢、重置、在玩）
  chunk: 12000, // 一次最多送幾個字，長的分開送
  maxIn: 16384, // 房主收的一則訊息最長幾個字（和伺服器一樣）
  maxOut: 4 << 20, // 加入的人收的
  backlog: 1 << 20, // 塞住還沒送出去的超過這麼多就斷線
};

// 安全屋的女僕吳小刻（fmaid.js 動作、fmaidtalk.js 說的話、fmaidui.js 對話的面板）
export const MAID = {
  name: '吳小刻',
  at: [8.2, 6.2, 0.2], // 站在哪裡（模板的座標）、平常面向哪裡：大廳北邊，臥室的門口看得到
  r: 0.42, // 走不進她身體裡
  talk: 2.2, facing: 1.0, // 多近、多正對著她才能按 F 說話
  eye: 1.52, // 她的眼睛多高
  look: 8, near: 3.2, leave: 6, again: 40, // 多遠會看你、走到多近鞠躬、走多遠算離開了、隔多久才會再鞠躬一次
  turn: 1.1, spin: 2.4, // 你在多旁邊她才整個人轉過來、轉多快
  neck: [1.05, 0.42], follow: 0.93, // 頭能轉多少 [左右, 上下]、頭跟上多少（剩下的是眼睛）
  bow: [0.55, 0.35, 0.75], // 彎下去、停住、起來各幾秒
  blink: 0.16,
  moods: ['smile', 'stare', 'smirk', 'sad', 'glad', 'mad', 'wow'],
  // 手的姿勢，右手的座標（她的右邊、高度、前面）：[手腕在哪裡, 手肘朝哪裡, 手掌再彎多少]
  poses: {
    fold: { L: [[0.055, 1.03, 0.2], [0.8, -0.5, -0.5], [0, 0, 0]], R: [[0.05, 1.05, 0.215], [0.8, -0.5, -0.5], [0, 0, 0]] },
    hip: { L: [[0.055, 1.03, 0.2], [0.8, -0.5, -0.5], [0, 0, 0]], R: [[0.2, 1.08, 0.03], [1, 0, -0.6], [0, 0, 0]] },
    chin: { L: [[-0.02, 1.13, 0.19], [0.8, -0.6, -0.3], [0, 0, 0]], R: [[0.075, 1.3, 0.16], [0.5, -1, 0], [0, 0, 0]] },
    heart: { L: [[0.055, 1.03, 0.2], [0.8, -0.5, -0.5], [0, 0, 0]], R: [[0.05, 1.24, 0.17], [0.7, -0.8, -0.2], [0, 0, 0]] },
  },
  // 布和頭髮：pull 拉回原位的力氣、damp 多快停下來、breeze 平常飄多少、body 後面幾節跟著身體（不跟著頭）多少
  cloth: {
    skirt: { pull: 70, damp: 5, breeze: 0.003 },
    back: { pull: 60, damp: 4, breeze: 0.004, body: [0.35, 0.7, 0.9] },
    side: { pull: 70, damp: 4, breeze: 0.003, body: [0.3, 0.7, 0.9] },
  },
  frame: 0.74, aim: 1.36, zoom: 0.5, // 聊天的時候：畫面放得下左右各幾公尺、鏡頭中間對著多高、幾秒拉近
};
