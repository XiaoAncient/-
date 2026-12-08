import { locoOf, FOG, cleanBps, BLUEPRINTS } from './trainmeta.js'; // 1.1.0 車頭（鍋爐的血量、最多加掛幾節）；1.2.0 霧濃度
// 火車模式（0.76，和主遊戲完全分開；企劃在 docs/火車模式企劃.md）：火車停在車站，全隊守住車廂。
// 玩法沿用殭屍模式（src/sim/zombies.js 的 zm.train）：窗戶的木板、殭屍拆窗爬進來；
// 但是沒有分數、牆上的槍、神秘箱、能力飲料、掉落道具、特殊回合、Boss，子彈打完就沒了，補木板要用「木板」材料。
// 一定要 2 個人以上才能出發（伺服器的房間；單人只有測試網址 ?autotest&train=1）。
//
// 地圖（src/sim/mapgen_train.js）：64 × 44 格。上面是車站（屋頂、月台），中間是鐵軌和火車，下面是田。
// 火車從左到右：生活車廂、平車、煤水車、車頭（車頭朝右）。座標都是格子。

export const TRAIN_MAP_W = 64;
export const TRAIN_MAP_H = 44;

// 火車：上緣在第 TOP 行，6 格寬（上下兩排是車廂的牆）；鐵軌中線在 TOP + 3
export const TOP = 19;
export const TRACK_Y = TOP + 3;

// 每一節的範圍（x0～x1，含）。gap：車廂之間的連接處（中間兩格是走道，上下是連結器，擋路）
export const CARS = {
  living: { x0: 10, x1: 23 }, // 生活車廂：左邊是車尾（有一扇窗），右邊的門通到平車
  gapA: { x: 24 }, // 生活車廂 ↔ 平車：走道
  flat: { x0: 25, x1: 35 }, // 平車：上面沙包、下面鋼板，各有一個爬得上來的缺口（釘木板）
  gapB: { x: 36 }, // 平車 ↔ 煤水車：只有連結器（走不過去）
  tender: { x0: 37, x1: 41 }, // 煤水車（煤堆，進不去）
  gapC: { x: 42 },
  loco: { x0: 43, x1: 52 }, // 車頭（這一版進不去；之後開車的時候才進駕駛室）
};

// 走道（車廂之間、生活車廂的門）的兩行
export const AISLE = [TOP + 2, TOP + 3];

// 殭屍爬進來的地方（每個兩格；木板一開始釘滿 6 片）：side 是外面在哪一邊（n 北、s 南、w 西）
export const TRAIN_WINDOWS = [
  { car: 'living', side: 'n', x: 13, y: TOP },
  { car: 'living', side: 'n', x: 19, y: TOP },
  { car: 'living', side: 's', x: 13, y: TOP + 5 },
  { car: 'living', side: 's', x: 19, y: TOP + 5 },
  { car: 'living', side: 'w', x: 10, y: TOP + 2 },
  { car: 'flat', side: 'n', x: 29, y: TOP },
  { car: 'flat', side: 's', x: 31, y: TOP + 5 },
  // 0.96 駕駛室兩邊原本有鐵門（殭屍拆得開）。1.12.0 使用者：拿掉，駕駛室只能從煤水車的走道進去
];

// 生活車廂裡的擺設（擋路的格子；畫在 render/trainart.js）
export const TRAIN_PROPS = [
  { kind: 'bed', x: 11, y: TOP + 1, w: 2, h: 1 },
  { kind: 'stove', x: 16, y: TOP + 1, w: 1, h: 1 },
  { kind: 'crates', x: 21, y: TOP + 1, w: 2, h: 1 },
  { kind: 'bench', x: 16, y: TOP + 4, w: 2, h: 1 },
  { kind: 'barrel', x: 22, y: TOP + 4, w: 1, h: 1 },
];

// 0.78 平車前面的拉桿（用鋼索連到車頭）：開車的時候按 E 換檔（停車的時候沒用）
export const LEVER = { x: 34, y: TOP + 1 }; // 0.97.1：移到上面一格（不擋往煤水車、駕駛室的走道）

// 玩家出生的地方：生活車廂中間
export const TRAIN_SPAWNS = [
  { x: 15, y: TOP + 2 }, { x: 18, y: TOP + 3 }, { x: 15, y: TOP + 3 }, { x: 18, y: TOP + 2 }, { x: 20, y: TOP + 2 },
];

// 車站：屋頂（擋住）、月台、水塔、月台上的東西
export const STATION = {
  roof: { x0: 6, x1: 46, y0: 0, y1: 5 },
  platform: { x0: 0, x1: 50, y0: 6, y1: TOP - 2 }, // 月台的水泥（含黃線、月台邊）
  tower: { x: 54, y: 3, r: 2 }, // 水塔（圓的，擋住）
  lamps: [{ x: 8, y: 15 }, { x: 22, y: 15 }, { x: 36, y: 15 }],
  benches: [{ x: 12, y: 9, w: 3 }, { x: 30, y: 9, w: 3 }],
  crates: [{ x: 44, y: 8 }, { x: 45, y: 8 }, { x: 44, y: 9 }],
  sign: { x: 18, y: 7, w: 5 },
  name: '林場站',
};

// 田裡：籬笆（中間有缺口）、枯樹
export const FIELD = {
  fenceY: 34,
  fenceGaps: [8, 9, 21, 22, 23, 38, 39, 52, 53],
  trees: [{ x: 58, y: 39 }, { x: 4, y: 30 }],
};

// 殭屍從哪裡走過來（地圖邊上）：外面在北邊的窗戶從 north 挑一個，南邊、西邊的從 south 挑
export const ZOMBIE_SOURCES = {
  north: [
    ...Array.from({ length: 10 }, (_, i) => ({ x: 1, y: 7 + i })),
    ...Array.from({ length: 10 }, (_, i) => ({ x: 61, y: 6 + i })),
  ],
  south: [
    ...Array.from({ length: 20 }, (_, i) => ({ x: 2 + i * 3, y: 42 })),
    ...[28, 30, 32, 36, 38, 40, 42].map((y) => ({ x: 1, y })), // 第 34 行是籬笆
    ...[28, 30, 32, 36, 38, 40, 42].map((y) => ({ x: 62, y })),
  ],
};

// 這一站（第一段第一站）的規則
//   waves：幾波；diff：每一波的殭屍強度（用殭屍模式第幾回合的生命、速度、拆窗速度）；
//   count：每一波幾隻（2 個人的數字；人越多越多：per 是多一個人多幾成。一站：2 人 30、3 人 38、4 人 45、5 人 53）
//   break：波和波之間休息幾秒；first：第一波前幾秒
//   reviveHp：被隊友扶起來剩幾成生命
//   wood：一開始有幾片木板（全隊共用，補一片窗戶用一片）
//   bleedFloor：流血流不死，生命最少剩這麼多（0.76.1；要止血還是要繃帶）
//   zombieDmg：殭屍（Boss、爆屍爆炸、酸液、火彈也算）打玩家的傷害倍率（0.89：太難了，改成原本的五分之一；自己的手榴彈、汽油彈照舊）
//   1.12.0 使用者：一開始的站三波改一波（一次多一點沒關係）：start 這一波幾隻（原本三波 8 + 10 + 12）
//   crouch：蹲著走的速度（格／秒；走路 3.2，只慢一點；其他模式還是 1.6）
//   bleed：流血（使用者：流 5 秒、每秒扣 1，時間到自己停；繃帶照樣止血、回血）
export const TM = {
  waves: 3,
  diff: [2, 3, 4],
  count: [8, 10, 12],
  start: 30,
  crouch: 2.8,
  bleed: { secs: 5, rate: 1 },
  arrive: 16, // 0.92 車站：進站引來的那一波（2 個人的數字）
  per: 0.25,
  first: 10,
  break: 15,
  reviveHp: 0.2,
  wood: 10, // 0.88.1：8 → 10
  bleedFloor: 10,
  zombieDmg: 0.2,
  minPlayers: 2,
  maxPlayers: 5,
};

// 每個人一開始的東西：老舊手槍 + 45 發 9mm、生鏽小刀、繃帶 2（1.9.0 沒有背包；1.12.0 沒有骨折、夾板）
// 1.1.1 火車模式的物品說明（搜打撤的說明寫到這個模式沒有的東西：商人一定有賣、藏匿點、安全屋的工作檯）
export const TRAIN_DESC = {
  loot_cloth: '洗過、曬乾的棉布。車上的工作台用兩塊做一個簡易繃帶（掛了醫療車廂只要一塊）。櫃子、木箱有，商人也有賣，打死殭屍偶爾掉。',
};
// 1.9.0 使用者：開局沒有背包（口袋 8 格），前期靠縫口袋、背心，撿到背包才大
// 1.12.0 使用者：拿掉夾板（火車模式不會骨折）：口袋 8 格，子彈、繃帶用掉 2 格，剩 6 格
export const TRAIN_KIT = { gun: 'pistol_old', ammo: 45, melee: 'melee_knife', backpack: null, items: [['med_bandage', 2]] };

// ---------- 0.77 一趟旅程（第 2 批）：路線圖、投票、換站、霧 ----------
// 路線圖（像殺戮尖塔，橫著往右走）：cols 欄（第 0 欄是起點、最後一欄是終點站），中間每一欄 2～4 站
//   startGap：霧一開始在火車後面幾站（每開一站霧也前進一站；睡覺、沒燃料慢慢開會被追近）
//   fuel：一開始的燃料（每段路燒 1～2；不夠就慢慢開，霧多前進 crawlMist）；fuelCap：燃料最多幾個（煤水車就這麼大，0.88）
//     一整段（9 段路）中速大約燒 12；不靠搜刮站大約拿得到 6 + 守住一站 4 + 補給站 4 = 14 左右（快速開不完，要省著用）
//   win：守住一站之後全隊拿到的燃料、木板（0.77.1：每個人另外在獎勵畫面選一個，見 REWARD）
//   supply：補給站拿到的；rest：休息站的「休息」全隊回幾成生命（「睡覺」回滿，霧多前進 sleepMist）
//   depart：投票決定之後幾秒開車
export const ROUTE = {
  cols: 10,
  startGap: 2, // 1.49.0 試玩：3 → 2（74% 的時候霧還在 3 站後面，只有 3.8% 追得上）
  fuel: 6,
  fuelCap: 12,
  crawlMist: 2,
  sleepMist: 1,
  win: { fuel: 1, wood: 3 }, // 0.88.1 木板多一點：守住一站 2 → 3、補給站 3 → 4
  supply: { fuel: 3, wood: 4 },
  rest: { heal: 0.5 },
  depart: 6,
  misty: { count: 1.3, diff: 1 }, // 被霧追上的那一站：殭屍多 3 成、強一級
};

// ---------- 0.78 開車（第 3 批）：一站和下一站中間開一段路（火車不動、地面往後捲） ----------
//   gears：三種檔位（kmh 畫面上寫的速度；speed 每秒走幾格；fuel 燒燃料的倍率；chase 哪幾種殭屍追得上，null：除了 never 都追得上）
//   crawl：燃料燒完了，只能慢慢開（霧多追近 ROUTE.crawlMist 站，一段路只算一次）
//   perCost：路線圖上寫「燒 1 燃料」（中速）的路有多長（格）：中速大約 45 秒、燒 2 的 90 秒
//   gap：每開幾格出一隻殭屍（2 個人；照路程算：開得慢不會比較多，只是追得上的比較多；越後面越密 gapCol；多一個人多 per 成）；
//   cap：場上最多幾隻；first：開車幾秒之後才開始出
//   mix：開車時出的殭屍；never：怎麼樣都追不上（爬的）
//   kick：F 把扒在窗戶上、爬到一半的殭屍踹下去：多遠踹得到、扣多少血、摔下去幾秒才爬起來（這段時間被火車甩在後面）、多久踹一次；heavy：踹不動的
//   debris：快速的時候每 every 秒有 chance 的機率被路邊的樹枝打掉一片木板
//   diff：開車時的殭屍強度（殭屍模式第幾回合；跟著第幾欄變強，見 trainrun.js 的 driveOf）
export const DRIVE = {
  gears: [
    { name: '慢', kmh: 8, speed: 3, fuel: 0.5, chase: null, desc: '走路的殭屍也追得上，省燃料' },
    { name: '中', kmh: 18, speed: 5, fuel: 1, chase: ['runner', 'dog', 'jumper'], desc: '只有跑屍、野狗追得上' },
    { name: '快', kmh: 30, speed: 8, fuel: 2, chase: [], desc: '都追不上，燃料兩倍，樹枝會打掉木板' },
  ],
  crawl: { name: '沒燃料', kmh: 5, speed: 2, fuel: 0, chase: null, desc: '燃料燒完了：慢慢開，走路的殭屍也追得上' },
  start: 1,
  perCost: 220,
  gap: 11,
  gapCol: 0.03,
  per: 0.25,
  cap: 12,
  first: 4,
  mix: [['zombie', 0.6], ['runner', 0.25], ['dog', 0.1], ['crawler', 0.05], ['jumper', 0.06]], // 1.10.0 跳屍：追到窗邊就跳上車頂
  never: ['crawler'],
  kick: { range: 2.2, damage: 15, down: 2.5, cd: 0.7, heavy: ['tank', 'bloater', 'armored'] },
  debris: { every: 8, chance: 0.3 },
  // 0.78.1 屍潮（行駛戰）的站：開過去的路上只能慢慢開（拉桿拉不動）；路長 dist 倍、殭屍密 gap 倍、最多 cap 隻、強 diff 級、跑屍多一點
  //   撐過去了在那一站選獎勵（跟守住一站一樣）
  horde: { dist: 1.4, gap: 0.45, cap: 18, diff: 1, mix: [['zombie', 0.5], ['runner', 0.35], ['dog', 0.15]] }, // 0.93.3 多一點：0.45、16 → 0.38、22；1.49.0 試玩：第二個難關（傷害是一般站的 50 倍）：0.45、18
};

// 1.10.0 開車途中的隧道、長橋（2026-11-23 使用者：照提案；橋上照樣踹得下去，踹下橋的殭屍掉進河裡直接死）
//   一段路最多一個隧道、一個長橋（照這段路的種子算：房主、加入的人、路線圖一樣；屍潮的路沒有）
//   chance：第幾段（林場線、市區線、海港線）有隧道、長橋的機率　len：多長（這段路的幾成）
//   tunnel：拉桿拉不動、只能慢慢開（出了隧道換回原本的檔位）；很暗（view：看得到的範圍，瞭望車廂、探照大燈、火把照樣加）；
//           殭屍只從車和隧道牆中間的縫（band 格寬）、前後兩頭過來，比較密（gap 倍）；田裡的被擋在隧道外面
//   bridge：拉桿拉不動；兩邊是河：還在跑的殭屍掉下去；踹下去的直接死；殭屍從橋上的鋼架跳到車頂（slow：比平常少幾倍），再從平車、瞭望車廂的梯口下來
export const DRIVE_SECS = {
  chance: { tunnel: [0.3, 0.25, 0.2], bridge: [0.25, 0.3, 0.4] },
  len: { tunnel: [0.22, 0.36], bridge: [0.18, 0.28] },
  tunnel: { view: 0.45, gap: 0.65, band: 2.4 },
  bridge: { slow: 1.6, mix: [['zombie', 0.55], ['runner', 0.3], ['jumper', 0.15]] },
};
export const SEC_NAMES = { tunnel: '隧道', bridge: '長橋' };
// 1.10.0 車頂的殭屍：跳屍追到窗邊 jump 格內就跳上車頂（開車的時候，長橋上不會），在上面走 walk 秒，從平車或瞭望車廂的梯口跳下來；車頂上最多 max 隻
export const ROOF = { jump: 2.6, walk: [3, 5], max: 6 };

// 站的種類（路線圖上的節點）
export const NODE_NAMES = { start: '起點', fight: '戰鬥', rest: '休息', supply: '補給', end: '終點站', horde: '屍潮', loot: '搜刮', trade: '商人', event: '事件', elite: '精英', depot: '機廠', mystery: '未知', fogzone: '霧區', reward: '獎勵關卡', wreck: '殘骸' }; // 1.29.0 殘骸 // 1.5.0 未知 ？？、霧區；1.8.0 獎勵關卡（未知開出來的）
// 1.5.0 未知 ？？（企劃書）：到了才知道。照這一站的種子抽（房主、加入的人一樣；瞭望車廂偵察看得清楚）：事件 45%、戰鬥 20%、商人 10%、搜刮 10%、精英 10%、稀有 5%（機廠）
//   1.8.0 使用者：稀有改成獎勵關卡、多一點（5% → 8%，事件 45% → 42%）
export const MYSTERY = [['event', 42], ['fight', 20], ['trade', 10], ['loot', 10], ['elite', 10], ['reward', 8]];
// 1.8.0 獎勵關卡（2026-11-23 使用者定的表）：沒有殭屍；生活車廂車門下面的田裡停著一節被丟下的車廂，按 E 打開（全隊的），只給一種
//   數量照第幾段（零件的倍率）；藏著的機廠：整站就是機廠（修鍋爐、補木板、升級、加掛車廂）
// 1.17.0 使用者：路線圖中間不再有機廠：拿掉「藏著的機廠」（原本 10）
export const REWARD_STAGE = [['camp', 15], ['bag', 12], ['ammo', 15], ['med', 10], ['parts', 12], ['coal', 10], ['wood', 8], ['tammo', 8], ['steel', 8]]; // 1.25.0 鐵板車
export const REWARD_STAGE_INFO = {
  camp: { name: '倖存者營地', text: '兩個人在車廂旁邊等，按 E 帶他們上車（車上坐滿了：換成零件）' },
  bag: { name: '背包寶箱', text: '一個軍用背包（一成的機會是金色戰術背包），放在車廂旁邊' },
  ammo: { name: '軍火車廂', text: '每個人一大盒子彈（照拿著的槍）' },
  med: { name: '醫療列車', text: '每個人一個急救包，打開的人多一個軍用醫療包（一成的機會再多一個手術包）' },
  parts: { name: '零件堆', text: '全隊零件 +50', n: 50 },
  coal: { name: '煤車', text: '燃料補滿，每個人兩袋煤' },
  wood: { name: '木材車', text: '全隊木板 +15', n: 15 },
  tammo: { name: '砲塔彈藥車', text: '砲塔彈藥箱 ×3', n: 3 },
  steel: { name: '鐵板車', text: '全隊鐵板 +6', n: 6 }, // 1.25.0（加在最後：連線送第幾種）
};
export const REWARD_CAR = { x: 17, y: 27, w: 6, h: 3 }; // 被丟下的車廂（生活車廂車門下面的田裡；擋路）
export const REWARD_AMMO = 90; // 軍火車廂一大盒：9mm 的發數（照拿著的槍換算；很少開到，1.15.0 選卡的子彈少了，這個不動）
// 1.5.0 霧區（企劃書：看不清楚、殭屍很強，獎勵加倍）：一定在霧裡的車站（殭屍多三成、強一級、看不清楚）；守住了零件、材料兩倍，每個人多一張稀有的選項
export const FOGZONE = { parts: 2, mats: 2 };
// 1.6.0 轉轍器（企劃書：付零件換軌）：下一欄沒有連過去、但在旁邊（連過去的站的上一個、下一個）的站，付 parts 個零件也開得過去（燃料照 cost 算）
export const SWITCH = { parts: 15, cost: 2 };

// ---------- 0.83 精英的站（第 7 批的第一步）：一樣三波，最後一波多一隻小 Boss（屠夫、毒婦、喚屍者，殭屍模式的） ----------
//   hpMul：小 Boss 的生命是那一波殭屍的幾倍；perMate：多一個人多幾成
//   守住了：零件 parts 個（一般的站 8～12）、一定有一箱砲塔彈藥、每個人一定有第三個（稀有）選項
//   0.83 終點站（這一段的 Boss 站）：最後一波多一隻大 Boss（巨屍、縫合怪、焚化爐屍、瘋院長），生命是那一波殭屍的 endHpMul 倍
// 0.84 夜晚（第 7 批）：每三站天黑一次（第 2、5、8 欄；終點站不算）：看得到的範圍剩 view 倍、屍群多 count 倍（開車的那一段也是晚上）
export const NIGHT = { every: 3, at: 2, view: 0.6, count: 1.2, torch: 0.95 }; // 0.89 torch：手上拿著火把看得到的範圍（1.31.3 使用者：晚上像停電回合，火把加遠一點 0.85 → 0.95）
// 1.2.0 fog：霧濃度（9 級起每兩欄一個晚上：第 1、3、5、7 欄）
export function isNight(col, type, fog = 0) {
  if (fog >= 9) return col % FOG.nightEvery === 1 && type !== 'end';
  return col % NIGHT.every === NIGHT.at && type !== 'end';
}
export const ELITE = { types: ['butcher', 'plague', 'summoner'], hpMul: 6, perMate: 0.5, parts: [20, 30], tammo: 1, shells: 1, endTypes: ['giant', 'stitch', 'burner', 'warden'], endHpMul: 10, summonCap: 8 }; // 1.49.0 試玩 summonCap：喚屍者叫出來的同時最多 8 隻；hpMul 8 → 6：精英站的小 Boss 會拆窗戶進來了（之前卡在窗外），砲塔、近戰打法 11 局有 3 局死在第一段的精英站（之前 20 局一局都沒有）
// 1.12.0 使用者：終點站（Boss）四波改兩波，殭屍總數不變（10 + 12 + 14 + 16 = 52 → 22 + 30）；diff：強幾級（照那一欄的 base 加；平均跟以前差不多）
export const END_FIGHT = { diff: [1, 3], count: [16, 22] }; // 1.49.0 試玩：22～30 → 16～22（大隻的、Boss 會拆窗戶進來了；之前終點站是一般站的 3～4 倍，80 局有 63 局死在這裡）

// ---------- 0.81 商人（第 5 批）：流動商人的火車，用零件買東西 ----------
//   goods：name 名字、price 幾個零件、n 幾個、stock 每一站有幾個 [最少, 最多]、item 放進背包的東西 / team 全隊的（fuel、wood、tammo）、always 一定有
//   show：不是一定有的東西，每一站擺出來的機率（1.0.0 一樣東西寫了 show：照它自己的）
export const TRADE = {
  cart: { x: 25, y: 11, w: 4, h: 2 }, // 月台上商人的攤車（擋路；畫在 render/trainart.js）
  show: 0.6,
  goods: [
    { name: '9mm 子彈 ×30', item: 'ammo_9mm', n: 30, price: 6, stock: [2, 4], always: true },
    { name: '12 號鹿彈 ×12', item: 'ammo_12g', n: 12, price: 8, stock: [1, 2] },
    { name: '5.56 子彈 ×15', item: 'ammo_556', n: 15, price: 10, stock: [1, 2] }, // 0.90 槓桿步槍一發 110：少一點
    { name: '繃帶', item: 'med_bandage', n: 1, price: 8, stock: [1, 3], always: true },
    { name: '急救包', item: 'med_firstaid', n: 1, price: 25, stock: [1, 1] },
    { name: '乾淨的布 ×2', item: 'loot_cloth', n: 2, price: 4, stock: [1, 3] },
    { name: '砲塔彈藥箱', team: 'tammo', n: 1, price: 25, stock: [1, 2], always: true },
    { name: '全隊燃料 +2', team: 'fuel', n: 2, price: 12, stock: [1, 2], always: true },
    { name: '全隊木板 +4', team: 'wood', n: 4, price: 8, stock: [1, 2] },
    { name: '消防斧', item: 'melee_axe', n: 1, price: 20, stock: [1, 1] },
    { name: '破片手榴彈', item: 'throw_frag', n: 1, price: 12, stock: [1, 2], always: true }, // 0.89
    { name: '材料包（隨機 3 個）', team: 'mats', n: 3, price: 10, stock: [1, 2] }, // 0.89 釘子、膠帶、鐵管…
    { name: '泵動霰彈槍', item: 'shotgun_pump', n: 1, price: 60, stock: [1, 1] },
    { name: '槓桿步槍（5.56）', item: 'train_lever', n: 1, price: 80, stock: [1, 1] }, // 0.90
    { name: '弩箭 ×6', item: 'ammo_bolt', n: 6, price: 6, stock: [1, 2] }, // 0.90
    { name: '登山背包（+10 格）', item: 'bag_hiking', n: 1, price: 30, stock: [1, 1], show: 0.12 }, // 1.0.0（1.2.1 再少：0.35 → 0.12）
    { name: '軍用背包（+14 格）', item: 'bag_military', n: 1, price: 60, stock: [1, 1], show: 0.04 }, // 1.0.0（1.2.1 再少：0.12 → 0.04）
    { name: '工作背心（+3 格）', item: 'vest_work', n: 1, price: 15, stock: [1, 1], show: 0.3 }, // 1.9.0
    { name: '全隊鐵板 +2', team: 'steel', n: 2, price: 18, stock: [1, 2], show: 0.6 }, // 1.25.0
    { name: '砲彈箱', team: 'shells', n: 1, price: 25, stock: [1, 2], always: true, shells: true }, // 1.44.0 這一趟有榴彈塔、迫擊砲的藍圖才賣
  ],
};

// 1.25.0 鐵板（使用者 2026-11-23：車站的工具箱，工廠、調車場比較多；商人；獎勵關卡）：全隊的數量（run.steel），帶回車上就放下
//   more：這幾種站的工具箱抽到鐵板的比重 × 幾（工廠是搜刮站、調車場是大站）
export const STEEL = { more: { factory: 2, yard: 2, shipyard: 3, docks: 2 } }; // 1.31.0 造船廠、貨櫃碼頭也多
// 1.25.0 貴重品（使用者：只拿來跟商人換東西）：搜打撤的那幾樣，火車模式的商人用零件收（[一個幾個零件, 箱子裡抽到「貴重品」的時候的比重]）
//   箱子的 'val'：從這裡抽一樣。放在背包裡（佔格子），商人站的「賣貴重品」一次賣掉同一種的全部
export const TVAL = {
  loot_coins: [2, 25], loot_cigs: [3, 25], loot_lighter: [4, 18], loot_liquor: [8, 10], loot_spoon: [9, 9], loot_pocketwatch: [14, 7], loot_ring: [24, 4], loot_goldbar: [40, 2],
};
export const TVAL_IDS = Object.keys(TVAL);

// ---------- 0.79 搜刮站（第 4 批）：下車搜，汽笛響了要回到車上 ----------
//   time：到站之後幾秒屍潮就來（0.85）；一到站就可以投票，時間到了還沒投完，從投了的票裡抽一張（沒人投就隨便一站）
//   whistle：剩幾秒的時候汽笛響（提醒回車上）
//   火車要等「活著的人都上車了」才開（0.85）：決定好下一站、大家都在車上（倒地的也算，要在車上），depart 秒後開車；
//     有人在車外就一直等（車外的人死了，剩下的都在車上就開）。全部死掉就結束
//   gap：幾秒出一隻殭屍（[一開始, 最後]，越後面越快）；cap：場上最多幾隻；first：到站幾秒之後才開始出
//   horde：時間到了的屍潮（很難）：幾秒一隻、最多幾隻、強幾級，一直出到開車
//   煤袋、一捆木板走進車廂（生活車廂、平車）就自動放下，變成全隊的燃料、木板
// 搜刮站的時候生活車廂下面的牆開一扇門（E 開關；開著殭屍也進得來）。其他的站、開車的時候是牆
export const LOOT_DOOR = { x: 21, y: TOP + 5 };
// ---------- 0.92 車站（C 批）：戰鬥站進站先守一波，清完車門打開，下車偷偷搜（sim/mapgen_stations.js、sim/trainloot.js） ----------
//   六種：小站 84 × 60（time 秒）、大站 120 × 90；mats：這一種車站比較多的材料（箱子裡抽到材料的比重）
const SMALL = { w: 84, h: 60, time: 120 };
const BIG = { w: 120, h: 90, time: 180, big: true };
export const STATION_SITES = [
  // 1.30.0 seg：哪幾段會出現（第一段照舊；第二段市區線：街角小站、市場站、中央車站，還有縣城車站、調車場）
  { id: 'halt', name: '鄉間小站', ...SMALL, seg: [1], mats: { tape: 30, nail: 20, oil: 15, pipe: 10, battery: 10, chain: 5, blade: 5, spike: 5 } },
  { id: 'signal', name: '號誌站', ...SMALL, seg: [1], mats: { pipe: 30, spike: 30, nail: 15, tape: 10, chain: 10, oil: 5 } },
  { id: 'lumber', name: '貯木站', ...SMALL, seg: [1], mats: { blade: 30, nail: 20, chain: 15, oil: 15, tape: 10, pipe: 10 } },
  { id: 'mining', name: '礦工村站', ...SMALL, seg: [1], mats: { battery: 30, chain: 25, pipe: 15, oil: 15, spike: 10, nail: 5 } },
  { id: 'town', name: '縣城車站', ...BIG, seg: [1, 2], mats: { nail: 15, tape: 15, pipe: 15, chain: 10, blade: 10, battery: 15, oil: 10, spike: 10 } },
  { id: 'yard', name: '調車場', ...BIG, seg: [1, 2, 3], mats: { pipe: 30, spike: 25, oil: 20, chain: 10, nail: 10, blade: 5 } },
  // 1.30.0 市區線（第二段）自己的車站
  { id: 'street', name: '街角小站', ...SMALL, seg: [2], mats: { tape: 25, battery: 25, nail: 15, pipe: 10, oil: 10, chain: 5, blade: 5, spike: 5 } },
  { id: 'market', name: '市場站', ...SMALL, seg: [2], mats: { tape: 25, nail: 20, blade: 15, oil: 15, battery: 10, pipe: 10, chain: 5 } },
  { id: 'central', name: '中央車站', ...BIG, seg: [2], mats: { battery: 20, tape: 20, nail: 15, pipe: 15, chain: 10, oil: 10, blade: 5, spike: 5 } },
  // 1.31.0 海港線（第三段）自己的車站（南邊是海）
  { id: 'fishery', name: '漁港站', ...SMALL, seg: [3], mats: { oil: 25, chain: 20, tape: 15, nail: 15, blade: 10, pipe: 10, spike: 5 } },
  { id: 'ferry', name: '渡輪站', ...SMALL, seg: [3], mats: { tape: 20, battery: 20, chain: 15, oil: 15, pipe: 15, nail: 10, spike: 5 } },
  { id: 'docks', name: '貨櫃碼頭', ...BIG, seg: [3], mats: { chain: 25, pipe: 20, oil: 20, spike: 15, nail: 10, blade: 5, battery: 5 } },
];
// 車站的箱子（user：做武器的材料、一點零件、很少子彈；武器櫃有時候有近戰武器，沒有就是材料）
//   一捆木板也算材料（做武器、補窗戶都用得到）。沒有藥、沒有煤袋
export const STATION_LOOT = {
  crate: { count: [1, 2], empty: 0.2, table: [['mat', 55], ['train_parts', 12], ['train_planks', 12], ['ammo', 4], ['loot_cloth', 9], ['frag', 2], ['bag_hiking', 0.15]] }, // 1.0.0 很少的登山背包（1.2.1 再少：0.5 → 0.15）；1.14.0 布多一點 6 → 9
  cabinet: { count: [1, 2], empty: 0.25, table: [['mat', 50], ['ammo', 6], ['loot_cloth', 18], ['train_parts', 10], ['train_planks', 6], ['bag_hiking', 0.15], ['vest_work', 1.2], ['val', 6]] }, // 1.25.0 貴重品（TVAL） // 1.9.0 工作背心；1.14.0 布 12 → 18
  toolbox: { count: [1, 3], empty: 0.1, table: [['mat', 60], ['train_parts', 30], ['melee', 5], ['train_tammo', 5], ['train_steel', 12], ['train_shell', 4]] }, // 1.25.0 鐵板（調車場多一倍：STEEL.more）
  gunbox: { count: [1, 1], empty: 0, table: [['melee', 25], ['mat', 75]] }, // 武器櫃
  medbox: { count: [1, 1], empty: 1, table: [['med_bandage', 1]] },
  coalpile: { count: [1, 1], empty: 1, table: [['train_coal', 1]] },
};

// 0.91 看不到、聽聲音的殭屍（sim/trainblind.js）
//   roam：一到站就在外面晃的有幾隻（small 小站、big 大地圖：搜刮站、大站）　alarm：警報屍幾隻
//   gunCap：槍聲最遠聽得到幾格（大約半張地圖多一點）　close：聽到這麼近的聲音就撲過來　touch：碰到（身體邊緣再多幾格）
//   chase：追人，幾秒沒再聽到就跟丟　look：走到聲音那裡站著聽幾秒　wander：站幾秒就在附近閒晃一小段（wanderDist 格，wanderSpeed 倍速度）
//   giveUp：走不到，幾秒就放棄　extra：開大聲的槍（槍聲 loudGun 格以上；消音槍、弩、釘槍不算）地圖邊上多來幾隻（每一槍 per 隻、冷卻 cd 秒、這一站最多 cap 隻）
//   scream：警報屍叫幾秒（叫完之前打倒就不會響）　alarmLeft：警報響了，幾秒後屍潮　alarmHear：警報屍聽到這麼近的聲音就叫（槍聲多遠都叫）
//   stream：外面慢慢多出來的（幾秒一隻 [一開始, 最後]、最多幾隻）　hordeMore：屍潮來了，再多出幾隻（場上最多：屍潮開始時的數量 + hordeMore，最少 LOOT_STATION.horde.cap）
export const BLIND = {
  roam: { small: [8, 12], big: [16, 22] }, alarm: { small: 1, big: 2 }, gunCap: { small: 30, big: 40 },
  close: 2.5, touch: 0.25, chase: 4, look: [2, 4], wander: [4, 9], wanderDist: [2, 5], wanderSpeed: 0.45, giveUp: 8,
  extra: { per: 2, cd: 3, cap: 12 }, scream: 1.5, alarmLeft: 20, alarmHear: 6, stream: { gap: [22, 12], cap: 30 }, hordeMore: 18, loudGun: 25, // 0.93.3 hordeMore 12 → 18
};
export const LOOT_STATION = { skip: 15, time: 180, whistle: 30, depart: 3, gap: [8, 3], cap: 10, first: 12, horde: { gap: 0.45, cap: 34, diff: 2 } }; // 0.93.3 屍潮多一點：0.6 秒、24 隻 → 0.45 秒、34 隻

// 1.49.0 skip：到站幾秒都沒人下車，就可以投票直接走（不搜）

// 0.86 搜刮站的地圖比一般的站大（往東、往南加大；火車、月台的位置跟每一站一樣），四種照種子抽一種
//   village 村子：很多小房子，藥、布比較多　factory 工廠：一間大廠房（隔成幾間）＋辦公室，工具箱（零件、砲塔彈藥）多
//   coal 煤場：一堆一堆的煤堆（很多煤袋）＋小屋　depot 倉庫區：一排一排的貨櫃，武器箱（子彈、砲塔彈藥、槍）多
//   箱子大概 35～50 個：150 秒搜不完，要選先搜哪裡（煤袋、木板一袋一格，背包滿了要跑回車上放）
export const LOOT_MAP = { w: 120, h: 90 };
export const LOOT_SITES = [
  { id: 'village', name: '村子', seg: [1] },
  { id: 'factory', name: '工廠', seg: [1, 2, 3] },
  { id: 'coal', name: '煤場', seg: [1] },
  { id: 'depot', name: '倉庫區', seg: [1, 2, 3] },
  { id: 'mall', name: '商店街', seg: [2] }, // 1.30.0 市區線
  { id: 'apartment', name: '公寓社區', seg: [2] }, // 1.30.0 市區線
  { id: 'warehouse', name: '碼頭倉庫', seg: [3] }, // 1.31.0 海港線
  { id: 'shipyard', name: '造船廠', seg: [3] }, // 1.31.0 海港線
];
// 月台上的木箱（搜刮站的時候可以搜）
export const LOOT_PLATFORM = [[44, 8, 'crate'], [45, 8, 'crate'], [44, 9, 'crate'], [3, 10, 'cabinet'], [48, 13, 'crate']];

// 搜刮站的箱子裡有什麼（不是搜打撤的那一套）：count 幾件、empty 空的機率、table 每一件抽什麼 [種類, 比重]
//   ammo：子彈（9mm 七成五、12 號一成五、5.56 一成；數量見 TRAIN_AMMO）　melee：近戰武器（柴刀、消防斧、巨型管鉗）　gun：槍（很少）
export const TRAIN_LOOT = {
  // 0.88 藥只在醫療櫃（一個村子 0～2 個）：木箱、櫃子、武器箱都沒有藥
  // 0.88.1 乾淨的布再少（櫃子 30 → 10、木箱 12 → 5、工具箱 10 → 4），木板多一點（木箱 22 → 28）
  // 0.89：材料（mat：釘子、膠帶、鐵管…，見 data/trainmelee.js）、破片手榴彈（frag）；零件多三成
  // 1.0.0 大背包（企劃書「背包升級：撿更大的背包」）：木箱、櫃子有很少的登山背包，倉庫區的武器箱有很少的軍用背包
  //   1.2.1 使用者：再更稀有（大約剩三分之一：村子一趟大約 0.17 個登山背包）
  // 1.14.0 使用者：乾淨的布稍微多一點（大約五成：木箱 5 → 8、櫃子 10 → 15、工具箱 4 → 6；車站的木箱 6 → 9、櫃子 12 → 18）
// 1.15.0 使用者：子彈砍一半（木箱 22 → 11、櫃子 30 → 15、武器箱 45 → 22；車站的木箱 8 → 4、櫃子 12 → 6）
  crate: { count: [1, 3], empty: 0.15, table: [['train_coal', 28], ['train_planks', 28], ['ammo', 11], ['loot_cloth', 8], ['train_parts', 13], ['mat', 14], ['train_tammo', 4], ['melee', 4], ['frag', 3], ['gun', 1], ['bag_hiking', 0.25], ['val', 3], ['train_shell', 3]] }, // 1.25.0 貴重品
  cabinet: { count: [1, 2], empty: 0.2, table: [['loot_cloth', 15], ['ammo', 15], ['train_coal', 10], ['train_planks', 8], ['train_parts', 10], ['mat', 10], ['frag', 1.5], ['bag_hiking', 0.2], ['vest_work', 0.8], ['val', 6]] }, // 1.9.0 工作背心；1.25.0 貴重品
  // 醫療櫃：一個藥（三成是空的；1.12.0 沒有夾板了：繃帶 69%、急救包 23%、腎上腺素 8%）
  medbox: { count: [1, 1], empty: 0.3, table: [['med_bandage', 60], ['med_firstaid', 20], ['med_adrenaline', 7]] },
  // 0.86 煤場的煤堆、工廠的工具箱、倉庫區的武器箱
  coalpile: { count: [1, 2], empty: 0.1, table: [['train_coal', 85], ['train_planks', 10], ['train_parts', 6]] }, // 0.88：一個煤堆 1～2 袋（整張煤場大約 15～20 袋）
  toolbox: { count: [1, 3], empty: 0.1, table: [['train_parts', 60], ['mat', 25], ['train_tammo', 10], ['train_planks', 15], ['loot_cloth', 6], ['melee', 10], ['frag', 3], ['train_steel', 12], ['train_shell', 7]] }, // 1.25.0 鐵板（工廠多一倍：STEEL.more）
  gunbox: { count: [1, 3], empty: 0.05, table: [['ammo', 22], ['train_tammo', 20], ['gun', 8], ['train_parts', 19], ['mat', 6], ['melee', 7], ['frag', 10], ['bag_military', 0.45], ['vest_tactical', 0.6], ['train_shell', 14]] }, // 1.9.0 戰術背心
  // 1.29.0 殘骸的貨物箱（出軌的列車車廂裡）：比一般的箱子好（零件、鐵板、砲塔彈藥、藥、槍、貴重品）
  cargo: { count: [2, 3], empty: 0.05, table: [['train_parts', 30], ['train_steel', 14], ['train_tammo', 12], ['ammo', 12], ['mat', 10], ['med_bandage', 7], ['med_firstaid', 4], ['val', 6], ['gun', 3], ['frag', 4], ['bag_hiking', 0.3], ['train_shell', 8]] },
};
// 1.29.0 殘骸（企劃書：出軌的列車，有好東西也有陷阱）：路線圖上的一種站（第 3 欄開始，從搜刮站分出來），到站照搜刮站的規則（下車搜、倒數、看不到人的殭屍）
//   cars：倒在鐵軌南邊的車廂幾節；trap：一節車廂門後面躲著殭屍的機率，trapN 隻（開門的聲音吵醒牠們）
export const WRECK = { cars: [5, 6], trap: 0.35, trapN: [3, 4] };
export const WRECK_SITE = { id: 'wreck', name: '出軌的列車' };
// 箱子裡抽到「子彈」的時候是哪一種：[子彈, 比重, [幾發]]（0.90 照搜刮站的種類；default：其他地方）
const AMMO_N = { ammo_9mm: [12, 20], ammo_12g: [5, 8], ammo_556: [6, 12], ammo_bolt: [3, 6] };
const ammoTable = (w) => Object.entries(w).map(([id, p]) => [id, p, AMMO_N[id]]);
export const TRAIN_AMMO_BY = {
  village: ammoTable({ ammo_9mm: 55, ammo_12g: 35, ammo_556: 5, ammo_bolt: 5 }), // 農家打獵：12 號比較多
  factory: ammoTable({ ammo_9mm: 75, ammo_12g: 15, ammo_556: 10 }),
  coal: ammoTable({ ammo_9mm: 70, ammo_12g: 25, ammo_556: 5 }),
  depot: ammoTable({ ammo_9mm: 55, ammo_12g: 10, ammo_556: 25, ammo_bolt: 10 }), // 保全室的軍火櫃：5.56 比較多
  default: ammoTable({ ammo_9mm: 75, ammo_12g: 15, ammo_556: 10 }),
};
export const TRAIN_AMMO = TRAIN_AMMO_BY.default;
// 箱子裡抽到「槍」的時候是哪一把（0.90 照搜刮站的種類）
export const FOUND_GUNS = {
  village: [['shotgun_double', 35], ['shotgun_pump', 30], ['pistol_service', 20], ['crossbow', 15]],
  factory: [['pistol_service', 35], ['smg_worn', 30], ['shotgun_pump', 20], ['crossbow', 15]],
  coal: [['pistol_service', 40], ['shotgun_pump', 30], ['smg_worn', 30]],
  depot: [['pistol_service', 20], ['smg_worn', 20], ['crossbow', 20], ['pistol_silenced', 15], ['train_lever', 15], ['rifle_556', 10]],
  default: [['pistol_service', 30], ['smg_worn', 25], ['shotgun_pump', 25], ['shotgun_double', 20]],
};
export const TRAIN_GUNS = FOUND_GUNS.default.map(([id]) => id);
// 0.90 獎勵畫面的子彈卡：卡片上的數字是「9mm 的發數」，照拿著的槍換算（一張卡大約打倒一樣多隻）
//   by：照槍（同一種子彈、差很多的槍）　cal：照口徑　沒寫的：× 1
export const AMMO_CARD = { by: { train_lever: 0.23 }, cal: { '12g': 0.27, bolt: 0.23, nail: 0.67 } };

// ---------- 0.80 蓋東西（第 5 批）：零件、平車上的砲塔 ----------
// 零件：全隊共用（沒有上限），只拿來蓋東西、升級、修。一開始 start 個；守住一站（撐過屍潮）win 個；搜刮站的「一袋零件」帶回車上 bag 個
export const PARTS = { start: 30, win: [10, 14], bag: 8 }; // 0.89：近戰武器的詞條也要花零件（一開始 20 → 30、守住一站 8～12 → 10～14、一袋 5 → 8）
// 平車中間的砲塔座（spot）：build 個零件蓋一座 Lv1 機槍塔（殭屍模式的機槍塔，大家的）；up 升級（Lv1→2 … 4→5）；被打壞了 fix 個零件修
//   砲塔的子彈另外算（砲塔彈藥箱）：一箱 box 發（大約打倒 12～15 隻），砲塔裡最多 cap 發；站在旁邊按 E 裝一箱
//   砲塔彈藥箱：搜刮站的箱子、守住一站 winBox 的機率（全隊的）
//   等級、血、子彈都跟著火車到下一站
//   1.12.0 使用者：一箱多 15 發（45 → 60；最多裝兩箱：90 → 120）；看著砲塔按 B 開關（關著不開火，省子彈）
// 1.26.0 砲塔的種類（企劃書的第一批：霰彈塔、火焰塔；砲塔座空著的時候按 B 換要蓋哪一種、E 蓋）。連線送第幾種（新的加在後面）
//   build：蓋一座要幾個零件（升級、修照 TTURRET）
export const TKINDS = ['mg', 'shot', 'flame', 'lamp', 'hmg', 'sniper', 'gren', 'mortar', 'ballista', 'nail', 'manual', 'lure', 'rack']; // 1.47.0 lure 誘餌喇叭、rack 彈藥架（輔助） // 1.27.0 lamp：探照燈；1.43.0 hmg 重機槍塔、sniper 狙擊塔（要藍圖）；1.44.0 gren 榴彈塔、mortar 迫擊砲（要藍圖，用砲彈箱）；1.45.0 ballista 弩砲、nail 釘槍塔、manual 手動機槍座（不用藍圖）
export const TKIND_NAME = { mg: '機槍塔', shot: '霰彈塔', flame: '火焰塔', lamp: '探照燈', hmg: '重機槍塔', sniper: '狙擊塔', gren: '榴彈塔', mortar: '迫擊砲', ballista: '弩砲', nail: '釘槍塔', manual: '手動機槍座', lure: '誘餌喇叭', rack: '彈藥架' };
export const TBUILD = { mg: 30, shot: 35, flame: 40, lamp: 25, hmg: 45, sniper: 45, gren: 50, mortar: 60, ballista: 40, nail: 35, manual: 30, lure: 30, rack: 25 };
// 1.47.0 輔助（探照燈、誘餌喇叭、彈藥架）：不用子彈、不能升級（一直是 Lv1）、沒有改裝；B 開、關
export const TSUPPORT = ['lamp', 'lure', 'rack'];
// 1.47.0 誘餌喇叭：每 every 秒響 on 秒（一開始等 first 秒）。響的時候，車外 dist 格的地方（北邊、南邊挑殭屍多的那一邊；車頭前面的：再往前）
//   變成誘餌：那一點 near 格內、在窗外的殭屍離開窗戶跑過去（跟噪音罐一樣；Boss 不理、爬到一半的不理）；每秒一聲 noise 格的大聲（看不到的殭屍也過來）
export const TLURE = { every: 20, on: 6, first: 3, dist: 6, near: 14, noise: 40 };
// 1.47.0 彈藥架（佔砲塔座）：near 格內的砲塔打完一箱自己裝下一箱（跟 Lv5 一樣，從全隊的砲塔彈藥箱、砲彈箱拿）；
//   站在旁邊按 E 拿手上那把槍的子彈（跟彈藥車廂的彈藥架一樣，每一站每個人一次，兩個彈藥架算一次）
export const TRACK = { near: 8 };
// 1.48.0 陷阱（工作台做的工具，sim/traintraps.js）。連線送的是 TRAP_KINDS 的第幾種
//   wire 通電鐵網（裝在窗外）：拆這扇窗的殭屍每 zap 秒電一下（dmg，Boss × boss；停 stun 秒），電 uses 下就壞
//   cheval 拒馬：r 格內的殭屍走得很慢（× slowMul，Boss × bossSlow），每 every 秒刺一下（每秒 dps）；耐久 n（一隻殭屍擠一秒扣 1）
//   mine 詭雷：殭屍靠近 r 格，delay 秒後爆（範圍 radius、中心 dmg；不炸人）　barrel 油桶：殭屍撞到、被炸到就破，地上 radius 格的火燒 dur 秒
//   max：全隊最多放幾個（車外、車上一起算）
export const TRAP_KINDS = ['wire', 'cheval', 'mine', 'barrel'];
export const TTRAP = {
  wire: { name: '通電鐵網', zap: 1.5, dmg: 30, stun: 0.6, boss: 0.5, uses: 24 },
  cheval: { name: '拒馬', max: 6, n: 40, r: 0.9, slowMul: 0.3, bossSlow: 0.7, dps: 14, every: 0.5, boss: 0.5 },
  mine: { name: '詭雷', max: 6, n: 1, r: 0.9, delay: 0.35, radius: 3, dmg: 220, boss: 0.5 },
  barrel: { name: '油桶', max: 4, n: 1, r: 0.8, radius: 3, dur: 16 }, // 1.49.0 試玩：火 2.6 → 3 格、10 → 16 秒（一個只燒死 0.05～0.1 隻）
};
// 1.44.0 砲彈箱（榴彈塔、迫擊砲的彈藥；跟砲塔彈藥箱分開，全隊的 run.shells）：一箱 box 顆，砲塔裡最多 cap 顆
//   哪裡拿（企劃書）：搜刮站、車站的箱子（工具箱、武器箱、貨物箱）、守住一站 win 的機率一箱、精英站 elite 箱、商人（25 零件）、殭屍偶爾掉
//   這一趟沒有榴彈塔、迫擊砲的藍圖：都不會出現（shellsOn）
export const TSHELL = { box: 12, cap: 24, win: 0.3, elite: 1 };
export const TSHELL_KINDS = ['gren', 'mortar'];
export function shellsOn(run) {
  return cleanBps(run?.bps).some((k) => TSHELL_KINDS.includes(k));
}
// 1.44.0 榴彈塔（直射：榴彈撞到殭屍、牆就爆）：range 最遠、arm 太近不打（格）　rpm 每分鐘幾發（× 等級的射速）　speed 榴彈飛多快（格/秒）
//   radius 爆炸範圍　dmg 中心的傷害（× 等級的傷害；1.2 格以外越遠越少）　direct 直接打中多扣　ammo 一發用幾顆砲彈　turn 轉速（機槍塔的幾倍）　boss 打 Boss 的倍率
//   瞄準：爆炸範圍裡殭屍最多的那一隻（Boss 算 3 隻；一樣多打最近的）
export const TGREN = { range: 15, arm: 3, rpm: 30, speed: 24, radius: 2.8, dmg: 150, direct: 40, ammo: 1, turn: 0.7, boss: 0.5, pen: 3, noise: 70 };
// 1.49.0 試玩：min 7 → 4（打不到窗邊的殭屍：一箱只打死 5 隻）、ammo 一發 2 → 1 顆
// 1.44.0 迫擊砲（曲射：越過牆、房子）：min 最近、range 最遠（格）　rpm　fly 砲彈飛幾秒（落點先出現紅圈）　spread 落點偏多少（格）
//   radius、dmg、ammo、boss 同上。瞄準：範圍裡殭屍最擠的地方（不用看得到）
export const TMORTAR = { min: 4, range: 32, rpm: 15, fly: 1.6, spread: 0.8, radius: 3.6, dmg: 240, ammo: 1, boss: 0.5, pen: 3, noise: 90 };
// 1.43.0 用砲塔彈藥箱的（槍塔）：Lv5 的專精（TSPEC）、Lv5 自己裝下一箱都照這個
export const TGUN_KINDS = ['mg', 'shot', 'hmg', 'sniper', 'ballista', 'nail', 'manual']; // 1.45.0 弩砲、釘槍塔、手動機槍座也算（彈藥：trainbuild.js 的 ammoOf）
// 1.43.0 這一趟的砲塔座蓋得了哪幾種（B 換的順序）：要藍圖的（data/trainmeta.js 的 BLUEPRINTS）要房長解鎖了（run.bps）
export function buildKinds(run) {
  const bps = cleanBps(run?.bps);
  return TKINDS.filter((k) => !Object.hasOwn(BLUEPRINTS, k) || bps.includes(k));
}
// 1.43.0 連線（快照的 tu）送的種類編號：0 機槍塔、1 火焰塔（殭屍模式也用）、2 霰彈塔、3 探照燈，新的加在後面
export const TU_KINDS = ['mg', 'flame', 'shot', 'lamp', 'hmg', 'sniper', 'gren', 'mortar', 'ballista', 'nail', 'manual', 'lure', 'rack'];
// 1.43.0 重機槍塔、狙擊塔（藍圖）：range 射程（格）　rpm 每分鐘幾槍（× 等級的射速）　dmg 一發（× 等級的傷害）　ammo 一槍用幾發砲塔子彈
//   pierce 打穿幾隻（後面的也打得到）　pen 穿甲　spread 散佈（度）　turn 轉速（機槍塔的幾倍）　boss 打 Boss 的倍率（機槍塔 0.5）
//   speed 子彈速度　weapon 聲音、槍口火光　狙擊塔（tough）：先打最硬的（Boss、精英、血多的；一樣硬打最近的）
export const TGUNS = {
  hmg: { range: 17, rpm: 180, dmg: 85, ammo: 2, pierce: 2, pen: 8, spread: 2, turn: 0.6, boss: 0.75, speed: 90, weapon: 'rifle_battle' },
  sniper: { range: 26, rpm: 40, dmg: 260, ammo: 3, pierce: 1, pen: 6, spread: 0.4, turn: 0.8, boss: 1, speed: 130, weapon: 'sniper_bolt', tough: true },
  // 1.45.0 弩砲：一支大箭打穿一排（pierce），幾乎沒有聲音；箭停下來的地方七成掉一支（走過去撿，放回弩砲：TBOLT）
  ballista: { range: 18, rpm: 40, dmg: 170, ammo: 1, pierce: 3, pen: 4, spread: 0.6, turn: 0.8, boss: 0.5, speed: 50, weapon: 'train_xbow', bolt: true, quiet: true },
  // 1.45.0 釘槍塔：近、射得快、一根不痛；釘子是全隊的零件做的（TNAIL：沒釘子了自己拿一個零件裝 per 根）
  nail: { range: 10, rpm: 200, dmg: 24, ammo: 1, pierce: 0, pen: 1, spread: 7, turn: 1.2, boss: 0.5, speed: 60, weapon: 'smg_silenced', quiet: true },
  // 1.45.0 手動機槍座：不會自己打，玩家坐上去（B）用滑鼠瞄準、左鍵開火；射得快、射得遠
  manual: { range: 22, rpm: 600, dmg: 32, ammo: 1, pierce: 0, pen: 3, spread: 2.5, turn: 1, boss: 0.5, speed: 85, weapon: 'lmg_556', manual: true },
};
// 1.46.0 Lv3 改裝（二選一，每一座自己選；升到 Lv3 之後按 E 選、B 換另一種；不用零件）：
//   eco 省彈：每一發有 save 的機率不花子彈（砲彈、箭、釘子也是）；火焰塔燃料用得少（× fuel）　power 強化：傷害 × dmg
export const TMOD = {
  kinds: ['eco', 'power'], names: { eco: '省彈改裝', power: '強化改裝' },
  desc: { eco: '四發有一發不花子彈（火焰塔：燃料省兩成五）', power: '傷害 1.2 倍' },
  eco: { save: 0.25, fuel: 0.75 }, power: { dmg: 1.2 },
};
// 1.46.0 Lv5 裝甲護盾：殭屍打、爆屍炸到只扣 mul
export const TSHIELD = { mul: 0.5 };
// 1.46.0 攻擊目標：站在砲塔旁邊按 B 輪流換（自動 → 先打硬的 → 先打窗邊的 → 停火 → 自動）。連線送第幾種
//   auto：照種類（狙擊塔先打硬的、榴彈塔和迫擊砲打最擠的、其他打最近的）　tough：血最多的先打（Boss、精英）
//   window：在窗戶外面拆木板的先打（沒有：照自動）
export const TAIM = { kinds: ['auto', 'tough', 'window'], names: { auto: '自動', tough: '先打硬的', window: '先打窗邊的' } };
export function cleanAim(v) {
  return TAIM.kinds.includes(v) ? v : 'auto';
}
export function cleanMod(v) {
  return TMOD.kinds.includes(v) ? v : null;
}

// 1.45.0 弩砲的箭：一箱砲塔彈藥箱裝 box 支、最多 cap 支；撿回來的箭在地上留 life 秒（最多 max 支），放回箭最少的那一座弩砲（都滿了就留在地上）
export const TBOLT = { box: 15, cap: 30, life: 300, max: 30 };
// 1.45.0 釘槍塔的釘子：沒釘子了自己從全隊的零件拿 parts 個裝 per 根（最多 cap 根）；全隊零件剩 keep 個以下就不拿（留著修東西）
export const TNAIL = { per: 5, parts: 1, cap: 16, keep: 10 }; // 1.49.0 試玩：一個零件 8 → 5 根（Lv5 打死一隻花 0.7 零件，殭屍掉的比這個多：自己養自己）
// 1.26.0 霰彈塔（近、範圍大）：一槍 pellets 顆（一顆 dmg × 等級的倍率），散開 spread 度，射程 range 格，每分鐘 rpm 槍（× 等級的射速），一槍用 ammo 發砲塔子彈
export const TSHOT = { range: 9, rpm: 100, pellets: 6, spread: 26, dmg: 14, ammo: 2, weapon: 'shotgun_pump' };
// 1.26.0 火焰塔（殭屍模式的那一座：噴 5.5 格、燒到著火、變慢；火車模式殭屍的血固定，傷害也固定）：燒火車的燃料
//   E 加滿燃料罐（全隊燃料 −fuel），罐子剩不到 low 成才加得了；蓋好的時候全隊燃料還有 keep 以上就順便加滿。不會自己加（Lv5 也不會）
export const TFLAME = { fuel: 1, low: 0.5, keep: 2 };
// 1.27.0 探照燈（輔助，放在砲塔座）：不用子彈、不能升級。轉向 range 格內最近的殭屍（沒有就慢慢掃 sweep 弧度/秒），照到的（左右各 half 弧度、牆擋得住）：
//   晚上、隧道裡看得到（跟隊友照到的一樣）；走得慢（× slow，Boss × boss）；隱形屍現形
export const TLAMP = { range: 16, half: 0.32, turn: 1.6, sweep: 0.5, slow: 0.75, boss: 0.9 };
// 1.27.0 尖刺護欄（陷阱）：站在窗戶旁邊（裡面）按 B 裝在窗外，cost 個零件；殭屍在窗外拆窗戶的時候每秒扣 dps（Boss × boss，每 tick 秒算一次）
//   每扣一點護欄就磨損一點，磨完 hp 就壞了（不見）；剩不到 low 成按 B 換新的（照樣 cost 個零件）。跟著火車到下一站（run.spikes，每一扇窗一個）
export const TSPIKE = { cost: 12, dps: 20, hp: 600, boss: 0.5, tick: 0.5, low: 0.5, reach: 1.6 };
export const TTURRET = { spot: { x: 30.5, y: TOP + 3 }, build: 30, up: [25, 35, 45, 60], fix: 10, box: 60, cap: 120, winBox: 0.3, switchRange: 2.2, dmg: 36 }; // 1.49.0 試玩：dmg 30 → 36（一箱打死 6.7～11 隻，企劃要 12～15） // 1.15.0 使用者：升到最滿（Lv5）打完一箱自己從全隊的砲塔彈藥箱裝下一箱（trainbuild.js 的 trainTurretAuto）；1.13.2 使用者：dmg 一發的傷害固定（殭屍的血固定了；之前跟著第幾站 30～41），再乘等級的倍率

// 1.49.0 試玩：零件 0.5 → 0.25（整趟零件是企劃的 2 倍：約 1,100，企劃 450～550）、砲塔彈藥箱 0.03 → 0.02（機槍塔一發 30 → 36 補回來）
// 1.12.0 打死殭屍掉東西（使用者定的機率；每一種分開擲，一隻可能掉好幾種）：掉在死掉的地方（死在窗外的掉在窗戶裡面），走過去就撿到
//   life：在地上留幾秒　k：連線送的種類（新的加在後面）
//   parts 零件（全隊）、tammo 砲塔彈藥箱（全隊）、wood 木板（全隊）、cloth 乾淨的布（撿的人的背包）、mat 材料（全隊的材料庫，隨機一種）、band 繃帶（撿的人的背包）
export const TDROP = {
  life: 40,
  max: 24,
  table: [['parts', 0.25, [1, 2]], ['tammo', 0.02, [1, 1]], ['wood', 0.1, [1, 1]], ['cloth', 0.05, [1, 1]], ['mat', 0.04, [1, 1]], ['band', 0.01, [1, 1]], ['shell', 0.015, [1, 1]]], // 1.45.0 弩砲的箭（tbolt）不在這裡擲：combat.js 箭停下來的時候 // 1.44.0 shell 砲彈箱（這一趟有藍圖才擲：shellsOn）
};
export const TDROP_KINDS = ['tparts', 'ttammo', 'twood', 'tcloth', 'tmat', 'tband', 'tshell', 'tbolt'];
export const TDROP_NAMES = { tparts: '零件', ttammo: '砲塔彈藥箱', twood: '木板', tcloth: '乾淨的布', tmat: '材料', tband: '繃帶', tshell: '砲彈箱', tbolt: '弩砲的箭' };

// 1.12.0 Boss 戰（使用者：Boss 直衝鍋爐擋不住，要能周旋、下車引開）：
//   Boss 不再直衝鍋爐：誰打它就追誰（hold 秒內不換人；forget 秒沒再打就照最近的人追）；aggro 格內有人就不去打鍋爐
//   精英站、終點站：車門打得開（E；1.31.5 每一節車廂上下各一扇），可以下車把 Boss 引開；Boss 看到車外 see 格內有人就下來追（會開門）
//   火車要等大家都回到車上才開
export const TBOSS = { hold: 2.5, forget: 10, aggro: 14, see: 14 };

// 1.13.0 殭屍的血固定（使用者：不跟著站、段變；用近戰的輕擊來想：小刀輕擊 85，兩下就死）：hp 一般殭屍，其他種類照 HP_MUL 的倍率
//   （跑屍 104、野狗 56、盔甲屍 224、爆屍 272、重屍 640…）；alarm 警報屍一下就死；Boss 照舊跟著段落升
export const TZ = { hp: 160, alarm: 20 };
// 1.13.0 槍的秒殺（使用者同意的表）：玩家的槍打到一般殭屍，有機率一發打死（頭打爛）。[平常, 按住右鍵瞄準]
//   霰彈槍：一槍算一次（不是每一顆），near 格內 chance[0]、遠一點 chance[1]；other：表上沒有的槍
//   tough 的種類（盔甲屍、重屍）不會秒殺，改成傷害 × toughMul；Boss 不會秒殺（爆頭照舊 ×2）；砲塔不會秒殺
//   原本的爆頭（殭屍的頭是弱點：傷害 ×2）照舊
export const TGUN = {
  oneShot: { pistol_old: [0.12, 0.2], pistol_service: [0.15, 0.25], pistol_silenced: [0.2, 0.3], smg_worn: [0.05, 0.08], zw_nail: [0.05, 0.08], rifle_556: [0.08, 0.12], train_lever: [0.4, 0.6], crossbow: [0.35, 0.5], train_xbow: [0.35, 0.5] },
  shotgun: { near: 3, chance: [0.3, 0.08] },
  other: [0.1, 0.15],
  tough: ['armored', 'tank'],
  toughMul: 3,
};

// 1.19.0 人類敵人（企劃書：只從事件出現；2026-11-23 使用者：比殭屍難一點、掉的東西比較好、打人的傷害打五折）
//   dmg：打玩家的傷害倍率（殭屍是 TM.zombieDmg）　per：2 個人以上每多一個人多幾個　max：最多幾個　far：出生點離玩家至少幾格
//   hunt：幾秒看一次（沒在打的：往最近的人過去）　give：打了幾秒還沒打完，剩下的撤退（不會一直卡著）
//   groups：哪一群（事件的 ['raid', 群]）：type 種類、n 2 個人的時候幾個、name 名字
//   loot：屍體上除了槍、子彈之外的東西：count 幾樣、table [東西, 比重]；ammo 子彈幾發（照他的槍）
export const THUMAN = {
  dmg: 0.5, per: 1, max: 6, far: 14, hunt: 2, give: 150,
  groups: {
    bandit: { type: 'tbandit', n: 4, name: '搶匪' },
    caravan: { type: 'tmerc', n: 3, name: '商隊護衛' },
    cult: { type: 'tcult', n: 4, name: '霧之教徒' }, // 1.20.0
    crew: { type: 'tcrew', n: 4, name: '別的車隊' },
  },
  loot: {
    tbandit: { ammo: [10, 20], count: [1, 2], table: [['train_coal', 25], ['train_parts', 25], ['med_bandage', 20], ['loot_cloth', 15], ['throw_frag', 10], ['med_firstaid', 5]] },
    tmerc: { ammo: [15, 30], count: [2, 3], table: [['train_parts', 25], ['med_bandage', 20], ['med_firstaid', 15], ['train_tammo', 15], ['throw_frag', 15], ['train_coal', 10]] },
    tcult: { ammo: [8, 16], count: [1, 2], table: [['med_bandage', 30], ['loot_cloth', 25], ['train_coal', 20], ['throw_frag', 15], ['med_firstaid', 10]] },
    tcrew: { ammo: [12, 24], count: [1, 3], table: [['train_coal', 30], ['train_parts', 25], ['train_tammo', 15], ['med_bandage', 15], ['throw_frag', 10], ['med_firstaid', 5]] },
  },
};
// 1.20.0 霧之教團（企劃書 25）：bless 獻上物資的「霧的祝福」：下一個有殭屍的站，每一波的殭屍 ×bless；
//   拒絕：after 站以後的第一個戰鬥站，教徒（THUMAN.groups.cult）跟著第一波屍群一起來報復
export const CULT = { bless: 0.6, after: 2 };
// 1.23.0 霧之母的叫聲、霧中人（企劃書 38、34）：接下來幾個有殭屍的站（run.curse），每一波的殭屍 ×count、守住了零件 ×parts
export const CURSE = { count: 1.2, parts: 1.3 };
export const RAID_KINDS = Object.keys(THUMAN.groups); // 連線送第幾種（新的加在後面）
export const RAID_TYPES = new Set(Object.values(THUMAN.groups).map((g) => g.type));
export const isRaider = (e) => e?.kind === 'npc' && RAID_TYPES.has(e.type); // 加入的人那邊也認得（照種類）

// 工作台（生活車廂的長桌，TRAIN_PROPS 的 bench）：按 E 打開製作畫面（0.89；配方、詞條在 data/trainmelee.js）
// 1.14.0 使用者：生活車廂（有工作台的那一節）的木箱（TRAIN_PROPS 的 crates）是全隊共用的雜物箱：slots 格（同種東西疊在一起），換站不會丟
export const TBOX = { slots: 10 };

// 第一段：林場線（起點、終點的站名；中間的站從 names 隨機挑）
// 1.4.0 一整趟分三段（企劃書：林場線 → 市區線 → 礦山／海港線）：每一段一張路線圖、段尾是 Boss 站；打倒最後一段的 Boss 才通關
//   上一段的終點就是下一段的起點（舊礦場站、中央車站）
export const SEGS = 3;
// 每一段的難度（企劃書：一站的殭屍第二段 ×1.4、第三段 ×1.8；零件 ×1.2、×1.4）：count 殭屍幾倍　diff 強幾級　parts 零件幾倍　drive 開車追上來的幾倍　ammo 選卡的子彈幾倍（1.15.0）
export const SEG = [
  { count: 1, diff: 0, parts: 1, drive: 1, ammo: 1 },
  { count: 1.4, diff: 2, parts: 1.2, drive: 1.2, ammo: 1.2 },
  { count: 1.8, diff: 4, parts: 1.4, drive: 1.4, ammo: 1.4 },
];
export function segOf(run) {
  return SEG[Math.max(1, Math.min(SEGS, Number.isInteger(run?.seg) ? run.seg : 1)) - 1];
}
export const SEG_NAMES = ['第一段', '第二段', '第三段'];
// 1.35.0 每一條線自己的殭屍（2026-11-26 使用者：後段可玩性）：這一段一般的霧屍有 chance 的機會換成 types 裡的一種（平分）
export const LINE_Z = { 2: { chance: 0.14, types: ['zacid', 'zriot'] }, 3: { chance: 0.14, types: ['zwater', 'zsoak'] } }; // 1.36.0 海港線：水鬼、浸水屍
export const LINES = [
  { name: '林場線', start: '林場站', end: '舊礦場站', names: ['北溪站', '黑沼站', '伐木場', '吊橋站', '山腳站', '白石鎮', '紅葉站', '霧谷站', '松嶺站', '石橋站', '老街站', '礦工村', '水壩站', '舊驛站', '竹林站', '鷹嘴站', '雲杉站', '炭窯站', '十字站', '溫泉站', '野薑站', '鐵橋站', '茶園站', '風口站', '梅林站', '杉林站', '磚窯站', '鹽田站', '水車站', '沙洲站', '蘆葦站', '楓橋站'] },
  // 1.4.0 第二段、第三段
  { name: '市區線', start: '舊礦場站', end: '中央車站', names: ['紡織廠站', '舊城站', '鐘樓站', '市場站', '學院站', '醫院站', '公園站', '河堤站', '電廠站', '貨運站', '倉庫街', '紅磚站', '戲院站', '郵局站', '水塔站', '天橋站', '新村站', '工業區', '菸廠站', '糖廠站', '高架站', '地下道', '市政站', '報社站', '銀行站', '教堂站', '城門站', '環河站', '自來水站', '舊監獄站', '體育場站', '火葬場站'] },
  { name: '海港線', start: '中央車站', end: '海港站', names: ['鹽場站', '燈塔站', '漁村站', '防波堤', '船塢站', '冷凍廠', '貨櫃站', '海關站', '沙灘站', '海堤站', '礁岩站', '風車站', '蚵寮站', '魚市站', '造船廠', '海軍站', '砲台站', '要塞站', '岬角站', '海蝕洞', '潮間站', '紅樹林', '鹹水站', '貝殼站', '浪花站', '港口街', '舊碼頭', '漁港站', '海風站', '岸巡站', '鯨骨站', '霧笛站'] },
];

// 0.77.1 獎勵畫面：守住一站之後，每個活著的人選一個（大家看得到誰選了什麼）
//   第一個一定是子彈 ammo 發（手上那把槍的口徑）；第二個從 second 抽一種（繃帶，或給全隊的木板、燃料）；
//   third 的機率多一個第三選項（從 thirdPool 抽：大盒子彈、急救包、腎上腺素…；1.12.0 拿掉夾板）
//   1.12.0 使用者：選卡改成「每撐過一段路」（開到下一站）都能選；戰鬥站守住了只拿全隊的（燃料、木板、零件、材料），不再選卡
//     精英站、終點站、霧區、屍潮：到站先不選，守住了（屍潮：一到站）照舊選（精英、終點站、霧區多稀有的）
//   死掉的人不能選、沒有子彈：deadBandage 的機率醒來時身上多一個繃帶
//   開車的時候還沒選的：自動拿子彈
//   1.15.0 子彈（ammo、bigAmmo）照第幾段多（SEG 的 ammo：第二段 ×1.2、第三段 ×1.4，跟零件一樣；後面的 Boss 比較硬）
//   兩個人一段（大約 5 場）大約拿到：繃帶 3、夾板 1、急救包 0.75、腎上腺素 0.4（對得上企劃書的稀有度）
export const REWARD = {
  ammo: [12, 16], // 1.15.0 使用者：子彈太多（選卡改成每一段路之後一段 9 次；平常都用刀，只有車上、Boss 戰用槍）：25～35 → 12～16
  second: [['bandage', 0.4], ['wood', 0.3], ['fuel', 0.3], ['frag', 0.15]], // 0.89 破片手榴彈（兩個人一整段大約 3～4 顆，比藥少一點）
  wood: 3, // 0.88.1：2 → 3
  fuel: 1,
  third: 0.3,
  thirdPool: [['bigammo', 0.22], ['firstaid', 0.22], ['adrenaline', 0.12], ['frag', 0.14], ['hike', 0.02]], // 0.89 破片手榴彈；1.0.0 登山背包（1.2.1 再少：0.06 → 0.02）
  elitePool: [['rifle', 0.25], ['bigammo', 0.25], ['firstaid', 0.25], ['frag', 0.25], ['milbag', 0.07], ['tvest', 0.15]], // 1.9.0 戰術背心；0.90 精英的站：一定有的第三個選項（5.56 突擊步槍）；1.0.0 軍用背包（1.2.1 再少：0.2 → 0.07）
  bigAmmo: [30, 40], // 1.15.0：50～70 → 30～40
  deadBandage: 0.5,
};
// 獎勵的名字（介面用）：team 是給全隊的
export const REWARD_INFO = {
  ammo: { name: '子彈', unit: '發', desc: '手上那把槍的子彈' },
  bandage: { name: '繃帶', unit: '個', desc: '止血，慢慢回 15 生命' },
  wood: { name: '全隊木板', unit: '塊', desc: '釘窗戶用（大家共用）', team: true },
  fuel: { name: '全隊燃料', unit: '', desc: '開車用（大家共用）', team: true },
  splint: { name: '夾板', unit: '個', desc: '治好骨折' },
  bigammo: { name: '大盒子彈', unit: '發', desc: '手上那把槍的子彈（很多）' },
  firstaid: { name: '急救包', unit: '個', desc: '止血，馬上回 35 生命' },
  adrenaline: { name: '腎上腺素', unit: '個', desc: '回 20 生命、體力回滿，20 秒內跑不累' },
  rifle: { name: '5.56 突擊步槍', unit: '把', desc: '全自動 30 發（用 5.56，子彈很少）' },
  frag: { name: '破片手榴彈', unit: '顆', desc: 'G 丟出去，3 秒後爆炸（炸不到隊友，會炸到自己）' },
  hike: { name: '登山背包', unit: '個', desc: '背包 +10 格：放進背包，Tab 打開背包換上' }, // 1.0.0
  milbag: { name: '軍用背包', unit: '個', desc: '背包 +14 格：放進背包，Tab 打開背包換上' }, // 1.0.0
  tvest: { name: '戰術背心', unit: '件', desc: '背包 +5 格（穿在背心那一格，不擋子彈）：Tab 打開背包換上' }, // 1.9.0
};

// 0.96 里程（企劃書「九、永久升級」）：每走一站 +1、守住精英的站 +3、打倒終點站的 Boss +10、乘客平安下車 +2、通關（這一段）+20
//   全隊一起拿（房主送 tmile 事件，每個人加到自己的存檔 profile.train.miles）；之後機務段用里程解鎖車頭、車廂、天賦
export const MILES = { station: 1, elite: 3, boss: 10, pass: 2, clear: 20 };
export const MILE_KINDS = ['station', 'elite', 'boss', 'pass', 'clear']; // 連線送的是第幾個
export const MILE_NAMES = ['到站', '守住精英的站', '打倒 Boss', '乘客平安下車', '通關'];

// 0.96 鍋爐（火車的命；2026-11-19 使用者的點子）：車頭駕駛室前面的鍋爐（爐門）。從平車沿著煤水車中間的走道走得到駕駛室。
//   爬進車上的殭屍：aggro 格內有人就先咬人，不然走去打鍋爐（rush 的種類一進來就直衝；1.12.0 Boss 不直衝了，見 TBOSS）；鍋爐打爛了這一趟就結束
//   x：鍋爐那一排格子（駕駛室的前面，y0～y1 行）　stand：殭屍站著打的地方（x）　dmg：殭屍打鍋爐的倍率
//   repair：按住 E 修（每 every 秒花 parts 個零件、修 hp）　rest：休息站修回幾成
//   warn：被打的提示（每幾秒一次）
//   1.12.0 駕駛室的鐵門拿掉了（只能從煤水車的走道進去）
export const BOILER = { hp: 600, x: 45, y0: TOP + 1, y1: TOP + 4, stand: 44.3, aggro: 4, rush: ['tank'], dmg: 1, repair: { every: 0.5, parts: 1, hp: 15 }, rest: 0.35, warn: 3 };
// 1.31.5 使用者：鍋爐房（駕駛室）前面的安全門（sim/traincab.js）：站在門前按 B 用 cost 個零件裝；hp 殭屍要打多少才打爛（鍋爐 600）；
//   repair 按住 E 每 every 秒花 parts 個零件修 hp；near 人離門幾格內自己打開；warn 被打的提示幾秒一次
export const CABDOOR = { cost: 20, hp: 300, repair: { every: 0.5, parts: 1, hp: 15 }, near: 1.6, warn: 3 };

// 0.97 機廠（路線圖上的站，第 3 欄開始，大約 6%）：到站鍋爐修好、窗戶的木板補滿（免費）；用全隊的零件：
//   窗戶按 E 升級：木板 → 鐵網 → 鋼板（cost 每一級的零件；tear 殭屍拆一片的時間倍率；駕駛室的鐵門另外算）
//   鍋爐按 E 加固：最大血量 +hp（cost 零件，最多 max 次）
//   1.25.0 使用者：鋼板要鐵板 2 片（steel）+ 零件 10（之前零件 25）
export const DEPOT = { win: { cost: [15, 10], steel: [0, 2], tear: [1, 1.6, 2.5], names: ['木板', '鐵網', '鋼板'] }, boiler: { cost: 30, hp: 100, max: 3, more: 2, moreSeg: 3 } }; // 1.34.0 more：第 moreSeg 段的機廠開始多加固幾次
// 1.34.0 這一段鍋爐最多加固幾次
export function boilerUps(run) {
  return DEPOT.boiler.max + ((Number.isInteger(run?.seg) ? run.seg : 1) >= DEPOT.boiler.moreSeg ? DEPOT.boiler.more : 0);
}
// 1.32.0 窗戶的最後一級（2026-11-26 使用者：後段可玩性，升到頂要選方向、不能全部蓋滿）：第 seg 段的機廠開始，
//   機廠的面板先選一種（整列火車都一樣，選了這一趟不能換：run.winBr），鋼板的窗戶再按 E 升級（cost 零件 + steel 鐵板，run.winX 每一扇窗 0／1）
//   elec 電網：拆窗戶的殭屍每 every 秒被電一下（dmg，Boss × boss），停 stun 秒
//   spike 尖刺窗：拆窗戶的殭屍每秒扣 dps（Boss × boss）；不會磨損（窗外的尖刺護欄另外算，兩個一起刺）
//   thick 厚鋼板：拆一片的時間 × tear（鋼板 × 2.5）
//   連線送的是 kinds 的第幾種（新的加在後面）
export const WINX = {
  seg: 2, cost: 30, steel: 3, // 1.49.0 試玩：零件 20 → 30（電網、尖刺窗不會壞，每一站每扇窗穩穩打死 2～3 隻）
  kinds: ['elec', 'spike', 'thick'],
  names: { elec: '電網', spike: '尖刺窗', thick: '厚鋼板' },
  desc: { elec: '拆窗戶的殭屍每 2.5 秒被電一下（35 傷害，停一下）', spike: '拆窗戶的殭屍一直被刺（每秒 15）；不會磨損', thick: '拆一片的時間 4 倍（鋼板 2.5 倍）' },
  elec: { every: 2.5, dmg: 35, boss: 0.5, stun: 0.6 }, // 1.49.0 試玩：45 → 35
  spike: { dps: 15, boss: 0.5, tick: 0.5 },
  thick: { tear: 4 },
};
export function cleanWinBr(v) {
  return WINX.kinds.includes(v) ? v : null;
}
// 這一扇窗拆一片的時間倍率（機廠升級過的）
export function winTear(run, wi) {
  if (run?.winX?.[wi] && run.winBr === 'thick') return WINX.thick.tear;
  return DEPOT.win.tear[run?.winLv?.[wi] ?? 0] ?? 1;
}
// 1.17.0 使用者：路線圖中間不再有機廠；每一段終點前一欄（休息、補給，一定會經過其中一站）都順便有機廠：
//   到站鍋爐修好、窗戶的木板補滿；窗戶、鍋爐按 E 升級；加掛車廂、車頭升級（trainrun.js 的 stationOf 標 depot）
export function depotAt(st) {
  return Boolean(st) && (st.type === 'depot' || st.depot === true);
}
// 鍋爐的最大血量（加固過的多一點）
export function boilerMax(run) {
  return Math.round(BOILER.hp * locoOf(run).boiler) + Math.max(0, Math.min(DEPOT.boiler.max + DEPOT.boiler.more, run?.boilerUp ?? 0)) * DEPOT.boiler.hp; // 1.34.0 第三段多兩次 // 1.1.0 照車頭（輕便七成、裝甲 1.5 倍…）
}

// ---------- 0.98 加掛的車廂（F 批，2026-11-20 使用者選了方案 A：火車真的變長） ----------
// 在機廠用全隊的零件加掛（下一段路開始掛在車上）：一節一節接在平車前面，煤水車、車頭往前（右）移，地圖也跟著加寬。
// 沒有加掛的時候，地圖、座標跟以前一模一樣。
//   w：一節佔幾格（車廂 w - 1 格 + 前面的連接處一格）　max：最多掛幾節（1.1.0 車頭最多的：柴油；每一種見 maxCars）　fuel：每多一節燃料多燒幾成
//   win：每一節的兩扇窗（dx：從車廂的後牆算第幾格；上面靠後、下面靠前）。一種車廂只能掛一節
//   store 倉庫：全隊共用的置物櫃（slots 格，同種東西疊在一起），換站不會丟
//   med 醫療（0.99）：兩張醫療床，每一站（開車的路上算前一站）每個人躺一次回 heal 成生命；工作台的簡易繃帶少用 cloth 塊布
//   look 瞭望（0.99）：路線圖上看得到前面兩欄的站的細節（偵察：sim/trainscout.js）；晚上的視野多 night（視野的幾成）
//   armor 裝甲（0.99）：鐵皮車廂，兩扇窗直接是鋼板（機廠升級的最高級）；車廂中間多一個砲塔座（turretSpots）
export const XCAR = { w: 13, max: 4, fuel: 0.1, win: [{ side: 'n', dx: 3 }, { side: 's', dx: 7 }] }; // 1.1.0 max：車頭最多拉得動的（柴油 4 節）；每一種車頭自己的見 maxCars
// 1.1.0 這一趟的車頭最多加掛幾節（舊蒸汽 3、輕便 1、裝甲 2、柴油 4、工程 2、破障 3）
export function maxCars(run) {
  return Math.min(XCAR.max, locoOf(run).cars);
}
export const CAR_TYPES = {
  store: { name: '倉庫車廂', cost: 30, slots: 24, desc: '全隊共用的置物櫃（24 格：槍、藥、材料都放得下），換站不會丟' },
  med: { name: '醫療車廂', cost: 35, heal: 0.2, cloth: 1, desc: '兩張醫療床：每一站每個人可以躺一次，回兩成生命；工作台的簡易繃帶少用一塊布' },
  look: { name: '瞭望車廂', cost: 25, night: 0.25, // 1.31.3 使用者：晚上加遠一點 0.15 → 0.25
    desc: '車頂的瞭望台：路線圖上看得到前面兩欄哪一站有人躲著、精英是哪一種 Boss、搜刮站是哪一種；晚上看得遠一點' },
  armor: { name: '裝甲車廂', cost: 45, desc: '鐵皮車廂：兩扇窗直接是鋼板；車廂中間多一個砲塔座（蓋砲塔、升級跟平車的一樣）' },
  // 1.32.0 彈藥車廂（第 seg 段的機廠開始）：彈藥架（每一站每個人按 E 拿一次手上那把槍的子彈：rack 發 9mm 換算）；到站全隊砲塔彈藥箱 +box；
  //   每一座砲塔（不只 Lv5）打完一箱都自己裝下一箱。會爆：爆炸炸到車廂裡面 → 彈藥架連環爆（boom：半徑、傷害、冷卻）
  ammo: { name: '彈藥車廂', cost: 35, seg: 2, box: 1, rack: 10, boom: { radius: 3.5, dmg: 60, cd: 20 },
    desc: '彈藥架：每一站每個人拿一次子彈（手上那把槍的）；到站全隊多一箱砲塔彈藥；每一座砲塔打完一箱都自己裝下一箱。會爆：炸到車廂裡面會連環爆' },
  // 1.33.0 工作車廂：第二張工作台（兩個人可以同時做）；工作台的土製炸彈、鐵皮護臂、砲塔彈藥箱、乘客的防咬護具要它（1.32.1 的配方，data/trainmelee.js 的 RECIPE_CAR）
  work: { name: '工作車廂', cost: 30, seg: 2, desc: '第二張工作台（兩個人可以同時做東西）；工作台的土製炸彈、鐵皮護臂、砲塔彈藥箱、乘客的防咬護具要它' },
  // 1.33.0 油罐車廂：燃料上限 +fuel；火焰塔加燃料不用全隊的燃料（從油罐抽）。會爆：爆炸炸到車廂裡面 → 燒起來（boom.burn 秒，每秒 boom.dps）
  oil: { name: '油罐車廂', cost: 30, seg: 2, fuel: 6, boom: { radius: 4, dmg: 40, cd: 20, burn: 4, dps: 15 },
    desc: '燃料上限 +6；火焰塔加燃料從油罐抽（不用全隊的燃料）。會爆：炸到車廂裡面會燒起來' },
  // 1.33.0 發電車廂：電網（窗戶的最後一級）電得更痛（× elec）；探照燈照得更遠（+ lamp 格）；車廂的燈：晚上、隧道裡看得遠一點（+ night）
  power: { name: '發電車廂', cost: 35, seg: 2, elec: 1.5, lamp: 6, night: 0.1, desc: '電網電得更痛（1.5 倍）；探照燈照得遠 6 格；車廂的燈：晚上、隧道裡看得遠一點' },
};
// 1.33.0 砲塔 Lv5 的專精（第 seg 段的機廠開始，面板選一種，整列火車都一樣、這一趟不能換；cost 個零件）：
//   Lv5 的機槍塔、霰彈塔都會變（火焰塔、探照燈不算；1.43.0 重機槍塔、狙擊塔也會變：TGUN_KINDS）。連線送的是 kinds 的第幾種（新的加在後面）
//   ap 穿甲彈：傷害 × dmg，打 Boss 不再減半、穿得多（pen）　rapid 速射：射速 × rate（子彈用得快）　fire 燃燒彈：打到的殭屍著火（t 秒、每秒 dps，Boss × boss）
export const TSPEC = {
  seg: 2, cost: 40,
  kinds: ['ap', 'rapid', 'fire'],
  names: { ap: '穿甲彈', rapid: '速射', fire: '燃燒彈' },
  desc: { ap: '傷害 1.3 倍，打 Boss 不再減半', rapid: '射速 1.6 倍（子彈用得快）', fire: '打到的殭屍著火（3 秒、每秒 20）' },
  ap: { dmg: 1.3, pen: 6 }, rapid: { rate: 1.6 }, fire: { t: 3, dps: 20, boss: 0.5 },
};
export function cleanTspec(v) {
  return TSPEC.kinds.includes(v) ? v : null;
}

// 1.32.0 這一段的機廠買得到這一種車廂嗎（seg：第幾段開始）
export function carOpen(run, id) {
  return Object.hasOwn(CAR_TYPES, id) && (Number.isInteger(run?.seg) ? run.seg : 1) >= (CAR_TYPES[id].seg ?? 1);
}
export const CAR_IDS = Object.keys(CAR_TYPES); // 連線送的是第幾個（新的加在後面）

// 1.3.0 出發的時候（2026-11-20 使用者：不管什麼車頭，車廂一開始都一樣；開始的時候可以花里程「升級一節車廂」或「加掛一節車廂」，二選一）
//   房長在大廳選（選車頭的地方），開始的時候花房長的里程；之後照舊在機廠用零件加掛
//   add：加掛一節（哪一種）要幾個里程　up：升級一節（生活車廂、平車：那一節的窗戶都變鐵網）要幾個里程
export const START_CAR = { add: 50, up: 30, upCars: { living: '生活車廂', flat: '平車' } };
// 大廳送來的選擇：{ k: 'add', id: 車廂的種類 } 或 { k: 'up', id: 'living' | 'flat' }；不認得的、不選：null
export function cleanStart(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (v.k === 'add' && typeof v.id === 'string' && Object.hasOwn(CAR_TYPES, v.id) && !((CAR_TYPES[v.id].seg ?? 1) > 1)) return { k: 'add', id: v.id }; // 1.32.0 後面幾段才開放的車廂不能一開始就掛
  if (v.k === 'up' && typeof v.id === 'string' && Object.hasOwn(START_CAR.upCars, v.id)) return { k: 'up', id: v.id };
  return null;
}
export function startCost(opt) {
  return !opt ? 0 : opt.k === 'add' ? START_CAR.add : START_CAR.up;
}
// 1.6.1 審查：房長收到「付里程」（tpay）的時候要扣多少。sent：自己在大廳送出去的選擇（沒選：null）；paidSeed：已經扣過的那一趟
//   只照自己選的那一個的價錢扣（不照房主送來的數字）、一趟只扣一次、第一站（開始的時候）才算；不該扣：0
export function startPayment(sent, run, paidSeed) {
  const o = cleanStart(sent);
  if (!o || !run || (run.station ?? 0) !== 0 || run.seed === paidSeed) return 0;
  return startCost(o);
}
// 1.7.1 審查：付里程的事件（k 0 加掛、1 升級；t 第幾種）寫的是不是這一個選擇
export function startMatches(opt, ev) {
  const o = cleanStart(opt);
  if (!o || !ev) return false;
  return o.k === 'add' ? ev.k === 0 && ev.t === CAR_IDS.indexOf(o.id) : ev.k === 1 && ev.t === Object.keys(START_CAR.upCars).indexOf(o.id);
}
export function startText(opt) {
  if (!opt) return '不加';
  return opt.k === 'add' ? `加掛${CAR_TYPES[opt.id].name}` : `升級${START_CAR.upCars[opt.id]}（窗戶都變鐵網）`;
}

// 這一趟的火車怎麼排（cars：run.cars，例如 ['store']）。fx：煤水車、車頭往前移了幾格；w：地圖最少要多寬（64 格的站、開車）
//   cars：每一節 { type, x0, x1（車廂的範圍，含）, gap（前面的連接處） }
export function trainLay(cars = [], flatX = false) {
  const ids = [...new Set(Array.isArray(cars) ? cars : [])].filter((t) => Object.hasOwn(CAR_TYPES, t)).slice(0, XCAR.max);
  const at = CARS.gapB.x + 1;
  const list = ids.map((type, i) => ({ type, x0: at + i * XCAR.w, x1: at + i * XCAR.w + XCAR.w - 2, gap: at + i * XCAR.w + XCAR.w - 1 }));
  const fx = list.length * XCAR.w;
  return {
    flatX: Boolean(flatX), fx, cars: list, w: TRAIN_MAP_W + fx, // 1.34.0 flatX：平車擴充過（多兩個砲塔座）
    tender: { x0: CARS.tender.x0 + fx, x1: CARS.tender.x1 + fx }, gapC: CARS.gapC.x + fx, loco: { x0: CARS.loco.x0 + fx, x1: CARS.loco.x1 + fx },
    boiler: BOILER.x + fx, stand: BOILER.stand + fx,
  };
}
export const LAY0 = trainLay([]);
// 這個世界的火車（沒有火車、還沒開始：沒有加掛的樣子）
export function layOf(world) {
  return world?.zm?.train?.lay ?? LAY0;
}
// 這一趟的窗戶：原本的（駕駛室的鐵門跟著車頭移）＋每一節加掛的車廂兩扇（加在後面：原本的窗戶編號不變，機廠升級、木板照編號帶過去）
export function layWindows(lay = LAY0) {
  const base = TRAIN_WINDOWS.map((w) => (w.car === 'loco' ? { ...w, x: w.x + lay.fx } : w));
  const extra = lay.cars.flatMap((c, i) => XCAR.win.map((q) => ({ car: c.type, xcar: i, side: q.side, x: c.x0 + q.dx, y: q.side === 'n' ? TOP : TOP + 5 })));
  return [...base, ...extra];
}
// 1.31.5 使用者：每一節車廂都有車門，上下各一扇（生活車廂、加掛的車廂、平車；煤水車是煤堆、駕駛室要守住：沒有）
//   位置避開窗戶、門裡面那一格沒有擺設。什麼時候打得開照以前生活車廂那一扇（LOOT_DOOR）：搜刮站、車站守住了、
//   精英站和終點站、事件打完人類敵人、獎勵關卡；其他時候是牆（開著殭屍也進得來）
//   LOOT_DOOR 是生活車廂下面那一扇（乘客躲在離它遠的地方、殭屍不從它附近出來照舊照它算）
export function trainDoors(lay = LAY0) {
  const F = CARS.flat;
  return [
    { car: 'living', side: 'n', x: 17, y: TOP },
    { car: 'living', side: 's', x: LOOT_DOOR.x, y: TOP + 5 },
    ...lay.cars.flatMap((c) => [{ car: c.type, side: 'n', x: c.x0 + 5, y: TOP }, { car: c.type, side: 's', x: c.x0 + 5, y: TOP + 5 }]),
    { car: 'flat', side: 'n', x: F.x0 + 1, y: TOP },
    { car: 'flat', side: 's', x: F.x1 - 1, y: TOP + 5 },
  ];
}
// 加寬的時候（加掛了車廂）：車頭那一邊（煤水車以後）的東西跟著往右移 fx 格
export const shiftX = (lay) => (x) => (x >= CARS.tender.x0 ? x + lay.fx : x);
// 64 格寬的站：田裡的籬笆缺口、枯樹（沒有加掛：跟以前一樣；加掛的每一節車廂下面也開一個缺口）
export function fieldOf(lay = LAY0) {
  const sx = shiftX(lay);
  const mid = lay.cars.flatMap((c) => [c.x0 + 5, c.x0 + 6]);
  return { gaps: [...FIELD.fenceGaps.map(sx), ...mid], trees: FIELD.trees.map((t) => ({ x: sx(t.x), y: t.y })) };
}
// 加掛的車廂裡的擺設（擋路的格子，一樣畫在 render/trainart.js）：只放在上下兩排（中間兩行是走道，大隻的 Boss 也過得去），窗戶裡面那兩格空著
//   store：置物櫃（locker，打開就是全隊的倉庫）、貨架　med：醫療床（medbed，按 E 躺下）、藥櫃　look：上瞭望台的梯子、地圖桌　armor：彈藥箱（砲塔座在中間，不擋路）
export function xcarProps(c) {
  const x = c.x0;
  if (c.type === 'store') {
    return [
      { kind: 'shelf', x: x + 1, y: TOP + 1, w: 2, h: 1 },
      { kind: 'locker', x: x + 6, y: TOP + 1, w: 4, h: 1 },
      { kind: 'shelf', x: x + 1, y: TOP + 4, w: 4, h: 1 },
      { kind: 'crate', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  if (c.type === 'med') {
    return [
      { kind: 'medbed', x: x + 6, y: TOP + 1, w: 2, h: 1 },
      { kind: 'medcab', x: x + 9, y: TOP + 1, w: 1, h: 1 },
      { kind: 'medbed', x: x + 2, y: TOP + 4, w: 2, h: 1 },
      { kind: 'medcab', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  if (c.type === 'look') {
    return [
      { kind: 'ladder', x: x + 6, y: TOP + 1, w: 1, h: 1 },
      { kind: 'maptable', x: x + 1, y: TOP + 4, w: 2, h: 1 },
      { kind: 'crate', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  if (c.type === 'work') { // 1.33.0 工作車廂：第二張工作台、工具架、木箱（不擋窗戶、車門）
    return [
      { kind: 'bench', x: x + 8, y: TOP + 1, w: 2, h: 1 },
      { kind: 'shelf', x: x + 1, y: TOP + 4, w: 3, h: 1 },
      { kind: 'crate', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  if (c.type === 'oil') { // 1.33.0 油罐車廂：兩個大油罐、油桶
    return [
      { kind: 'tank', x: x + 1, y: TOP + 1, w: 2, h: 1 },
      { kind: 'tank', x: x + 8, y: TOP + 1, w: 3, h: 1 },
      { kind: 'barrel', x: x + 1, y: TOP + 4, w: 1, h: 1 },
      { kind: 'barrel', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  if (c.type === 'power') { // 1.33.0 發電車廂：發電機、配電箱
    return [
      { kind: 'gen', x: x + 8, y: TOP + 1, w: 3, h: 1 },
      { kind: 'fusebox', x: x + 1, y: TOP + 1, w: 1, h: 1 },
      { kind: 'gen', x: x + 1, y: TOP + 4, w: 2, h: 1 },
    ];
  }
  if (c.type === 'ammo') { // 1.32.0 彈藥車廂：三排彈藥架（按 E 拿子彈）、一個木箱（擺法跟裝甲車廂一樣：不擋窗戶、車門）
    return [
      { kind: 'ammo', x: x + 1, y: TOP + 1, w: 2, h: 1 },
      { kind: 'ammo', x: x + 9, y: TOP + 1, w: 2, h: 1 },
      { kind: 'ammo', x: x + 1, y: TOP + 4, w: 2, h: 1 },
      { kind: 'crate', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  if (c.type === 'armor') {
    return [
      { kind: 'ammo', x: x + 1, y: TOP + 1, w: 2, h: 1 },
      { kind: 'ammo', x: x + 9, y: TOP + 1, w: 2, h: 1 },
      { kind: 'ammo', x: x + 1, y: TOP + 4, w: 2, h: 1 },
      { kind: 'crate', x: x + 10, y: TOP + 4, w: 1, h: 1 },
    ];
  }
  return [];
}
// 0.99 砲塔座：第 0 座在平車上（TTURRET.spot），第 1 座在裝甲車廂中間
export function turretSpots(lay = LAY0) {
  const armor = lay.cars.find((c) => c.type === 'armor');
  // 1.34.0 編號固定：0 平車中間、1 裝甲車廂（沒掛：null）、2、3 平車擴充（沒裝：null）
  // 1.46.0 第 4 座：車頭前面（車外的那一格；use：操作盤在駕駛室上面的牆，汽笛的左邊：站在駕駛室按 E、B）
  return [TTURRET.spot, armor ? { x: armor.x0 + 6.5, y: TOP + 3 } : null, lay.flatX ? FLATX.spots[0] : null, lay.flatX ? FLATX.spots[1] : null, { x: lay.loco.x1 + 1.5, y: TOP + 3, use: { x: lay.boiler - 2, y: TOP }, front: true }];
}
// 0.99 晚上看得多遠（視野的幾成）：torch 手上拿著火把；掛了瞭望車廂多一點
// 1.10.0 隧道裡：比晚上暗（瞭望車廂、探照大燈、火把照樣加）
export function tunnelView(world, torch = false) {
  const look = (layOf(world).cars.some((c) => c.type === 'look') ? CAR_TYPES.look.night : 0) + (layOf(world).cars.some((c) => c.type === 'power') ? CAR_TYPES.power.night : 0); // 1.33.0 發電車廂的燈
  const lamp = hasLup(world?.zm?.train?.run, 'lamp') ? LOCO_UPS.lamp.night : 0;
  return Math.min(1, DRIVE_SECS.tunnel.view + (torch ? NIGHT.torch - NIGHT.view : 0) + look + lamp);
}
export function nightView(world, torch = false) {
  const look = (layOf(world).cars.some((c) => c.type === 'look') ? CAR_TYPES.look.night : 0) + (layOf(world).cars.some((c) => c.type === 'power') ? CAR_TYPES.power.night : 0); // 1.33.0 發電車廂的燈
  const lamp = hasLup(world?.zm?.train?.run, 'lamp') ? LOCO_UPS.lamp.night : 0; // 1.7.0 探照大燈
  return Math.min(1, (torch ? NIGHT.torch : NIGHT.view) + look + lamp);
}

// 1.7.0 車頭升級（企劃書：用零件）：機廠用全隊的零件買，一種一次，這一趟都有（跟車頭、車廂一起帶到下一站）
//   驅屍汽笛、蒸汽噴口要按鍵用：之後再做
export const LOCO_UPS = {
  eco: { name: '省煤器', cost: 30, desc: '燃料少燒 15%', fuel: 0.85 },
  tender: { name: '煤水車擴充', cost: 25, desc: '燃料上限 +4（12 → 16）', cap: 4 },
  armor: { name: '車頭裝甲', cost: 30, desc: '鍋爐被殭屍打少兩成五', bdmg: 0.75 }, // 1.12.0 駕駛室的鐵門拿掉了：改成鍋爐少扣血
  catcher: { name: '排障器', cost: 20, desc: '快檔的時候樹枝打不掉木板' },
  lamp: { name: '探照大燈', cost: 20, desc: '晚上看得遠一點（多一成五）', night: 0.15 },
  horn: { name: '驅屍汽笛', cost: 30, desc: '駕駛室拉汽笛（E）：窗外的殭屍嚇跑 6 秒，冷卻 60 秒；但會引來更多殭屍' }, // 1.28.0（sim/trainloco.js）
  vent: { name: '蒸汽噴口', cost: 30, desc: '駕駛室開蒸汽閥（E）：燙傷煤水車、駕駛室、車頭附近的殭屍；每噴一次燃料 -0.5' }, // 1.28.0
  // 1.34.0 第三段的機廠才開放（seg）；need：要先裝哪一樣
  flatx: { name: '平車擴充', cost: 40, seg: 3, desc: '平車多兩個砲塔座（下一段路開始；蓋、升級跟原本的一樣）' },
  blr1: { name: '鍋爐 Lv1', cost: 25, seg: 3, speed: 0.08, desc: '開車快 8%（追上來的殭屍少一點、早一點到站）' },
  blr2: { name: '鍋爐 Lv2', cost: 35, seg: 3, need: 'blr1', speed: 0.08, desc: '再快 8%（要先裝 Lv1）' },
  blr3: { name: '鍋爐 Lv3', cost: 45, seg: 3, need: 'blr2', speed: 0.08, desc: '再快 8%（要先裝 Lv2）' },
};
// 1.34.0 這一段的機廠買得到這一樣車頭升級嗎（seg：第幾段開始；need：要先裝的）
export function lupOpen(run, id) {
  const u = LOCO_UPS[id];
  if (!u) return false;
  if ((Number.isInteger(run?.seg) ? run.seg : 1) < (u.seg ?? 1)) return false;
  return !u.need || hasLup(run, u.need);
}
// 1.34.0 鍋爐 Lv1～3：開車快幾成（檔位、車頭的速度再乘這個）
export function locoSpeedMul(run) {
  return 1 + ['blr1', 'blr2', 'blr3'].reduce((s, id) => s + (hasLup(run, id) ? LOCO_UPS[id].speed : 0), 0);
}
// 1.34.0 平車擴充：多的兩個砲塔座（第 2、3 座；砲塔座的編號：0 平車中間、1 裝甲車廂、2 平車左邊、3 平車右邊）
export const FLATX = { spots: [{ x: 27.5, y: TOP + 3 }, { x: 33.5, y: TOP + 3 }] };
// 1.28.0 驅屍汽笛（sim/trainloco.js）：窗外的殭屍嚇跑 t 秒（退到窗外 away 格），冷卻 cd 秒；打這一波的時候多 more 隻，noise 格內聽得到
//   1.31.2 審查：離窗戶 near 格以內的才算「窗外」（還在地圖邊上走過來的不算、不會被嚇到）
export const THORN = { t: 6, away: 7, cd: 60, more: 6, noise: 80, near: 12 };
// 1.28.0 蒸汽噴口：一下扣 dmg（Boss × boss），走得慢 slow 秒；每噴一次全隊燃料 −fuel，冷卻 cd 秒
export const TVENT = { dmg: 80, boss: 0.5, fuel: 0.5, cd: 8, slow: 3 };
export const LOCO_UP_IDS = Object.keys(LOCO_UPS); // 連線送的是第幾個（新的加在後面）
export function hasLup(run, id) {
  return Array.isArray(run?.lups) && run.lups.includes(id);
}
export function cleanLups(v) {
  return Array.isArray(v) ? [...new Set(v.filter((id) => typeof id === 'string' && Object.hasOwn(LOCO_UPS, id)))] : [];
}
// 燃料上限（煤水車擴充過的多一點）
export function fuelCap(run) {
  return ROUTE.fuelCap + (hasLup(run, 'tender') ? LOCO_UPS.tender.cap : 0) + ((run?.cars ?? []).includes('oil') ? CAR_TYPES.oil.fuel : 0); // 1.33.0 油罐車廂
}
