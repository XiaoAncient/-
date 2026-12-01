// 火車模式（0.94，D 批）：避難乘客。2026-11-18 使用者同意的設計（docs/火車模式企劃.md）
//   大約一半的車站（戰鬥站下車搜的時候、搜刮站；1.31.4 之前三成）有人躲在房子裡，靠近會聽到小聲喊救命（殭屍聽不到）
//   按 E 帶他走：他跟著你（你蹲他也蹲；沒蹲著走路殭屍聽得到），安全帶回車上才算接到；他說要去哪一站、下車給什麼
//   每一個燃料多燒兩成（司爐反而少一成）；爬進車廂的殭屍貼著乘客會咬他，死了就沒有報酬
//   開車的時候還沒上車的（跟著你、在等你的）：留在這一站
//   1.38.0（第 11 批的第二步，2026-11-26 使用者定的）：
//     車上最多 4 個（生活車廂 4 個位子：床邊、火爐旁邊、長桌旁邊、角落）；在車上按 E 叫他跟你走，走到車上任何地方再按 E「坐這裡」
//     （駕駛室、加掛的車廂都可以）；爬進來的殭屍靠近 3 格內會自己躲開（老奶奶跑不動、退伍軍人留下來打）；坐 2～4 站，坐越久給越多
//     6 種新乘客（調度員、走私販、帳房、廚師、警察、護士）、14 種長得不一樣（render/sprites.js 的 PASS_LOOKS）、特性、聲音（頭上的字＋合成的嘰哩咕嚕）
//     4 種搗蛋乘客（網紅、熊孩子、酒鬼大叔、奧客：trouble）：四成的車站站在外面，一定會黏上來、趕不走、不佔位子、下車偷東西或搞破壞
//   邏輯在 src/sim/trainpass.js、src/sim/traintrouble.js

export const PASS = {
  chance: 0.5, // 有人躲著的車站（戰鬥站、搜刮站）；1.31.4 使用者：遇到乘客的機率高一點（三成 → 一半）
  max: 4, // 車上最多幾個（跟著你走的也算；搗蛋乘客不算）（1.38.0：2 → 4）
  ride: [2, 4], // 坐幾站（到了就下車給報酬；最多到這一段的終點站）（1.38.0：1～2 → 2～4）
  rideMul: 0.25, // 1.38.0 坐越久給越多：坐 2 站照原本的，之後每多一站多兩成五（零件、燃料、材料、子彈、東西的數量）
  hp: 60,
  fuel: 0.2, // 每一個乘客：燃料多燒兩成
  // 躲著的人：每幾秒小聲喊一次救命（玩家幾格內聽得到；畫面上幾格內有提示）
  cry: { every: [4, 7], hear: 12, hint: 9 },
  // 跟著走：離帶他的人幾格就停下來、太遠（追不上）就小跑、超過幾格就跟丟（在原地等）
  follow: { gap: 1.3, jog: 4, lost: 26, speed: 3.0, crouch: 1.5, jogMul: 1.4, noiseEvery: 0.45 },
  // 殭屍貼著乘客（沒發現人、被打暈的不算）：每秒掉幾點；多久叫一次痛
  bite: { dps: 9, reach: 0.25, cry: 0.8 },
  heal: 0.2, // 醫生：每到一站全隊回兩成生命
  hunter: { every: 1.4, range: 14, dmg: 45, weapon: 'train_lever' }, // 獵人：從窗戶打殭屍（車上、窗邊、離車 6 格內在追人的）
  vet: { every: 0.9, range: 7, reach: 1.1, dmg: 16, stun: 0.45, weapon: 'melee_machete' }, // 退伍軍人：車廂裡拿刀打爬進來的殭屍（×2.5 打殭屍）
  smith: 0.7, // 鐵匠：工作台的詞條（零件）便宜三成
  tear: 2, // 鐵路技師：殭屍拆一片木板要兩倍時間
  // 1.38.0 新的乘客
  police: { every: 1.1, range: 9, dmg: 32, weapon: 'pistol_old' }, // 警察：在車廂裡拿手槍打爬進來的殭屍（先打正在咬乘客的）
  cook: 0.1, // 廚師：每到一站全隊回一成生命
  nurse: 0.3, // 護士：每到一站幫血最少的那個人止血、回三成生命
  medPair: 1.5, // 醫生和護士都在車上：兩個人的治療都多一半
  dispatch: 0.5, // 調度員：轉轍器便宜一半
  accountant: 1.2, // 帳房：賣貴重品多兩成零件
  // 1.38.0 特性
  grannySpeed: 0.5, // 老奶奶：跟著走的速度
  childSpeed: 1.3, // 小孩：跑得快
  childCry: { near: 5, every: 3, noise: 16 }, // 小孩：殭屍靠近 near 格內就哭（殭屍聽得到；老奶奶在車上就不哭）
  smithHp: 1.5, // 鐵匠：血多
  flee: { near: 3, speed: 3.4, calm: 3 }, // 爬進來的殭屍 near 格內：躲到離牠最遠的位子；calm 秒沒有殭屍靠近才回去坐
  // 1.38.0 車上的位子（生活車廂的地上）：床邊（最好的：奧客會搶）、火爐旁邊（廚師）、長桌旁邊、角落
  seats: [{ k: 'bed', x: 12.5, y: 21.4 }, { k: 'stove', x: 16.5, y: 21.4 }, { k: 'bench', x: 15.4, y: 23.5 }, { k: 'corner', x: 11.6, y: 23.5 }],
  // 小孩、老奶奶的報酬：稀有的東西（抽 3 個；老奶奶 4 個）
  rare: [['med_firstaid', 0.24], ['med_adrenaline', 0.2], ['bigammo', 0.18], ['throw_frag', 0.18], ['loot_cloth', 0.2]], // 1.12.0 拿掉夾板（火車模式不會骨折）：換成乾淨的布
  // 1.38.0 說話：在車上的、跟著走的每 idle 秒（開車的時候）隨機一個說一句；搗蛋乘客 trouble.talk 秒（什麼時候都說）
  idle: [40, 60],
  // 1.38.0 搗蛋乘客：chance 的車站站在外面（車門附近空曠的地方），坐 ride 站，沒有報酬；車上已經有一個就不會再來
  //   talk：每幾秒大聲講話（殭屍聽得到 noise 格）；prank：每幾秒搞一次（每一種不一樣，sim/traintrouble.js）
  trouble: { chance: 0.4, ride: [1, 2], talk: [7, 12], noise: 18, prank: [16, 26], near: [8, 16] },
};

// 乘客的種類（連線送的是第幾個：新的加在後面）
//   fac：哪一個陣營（1.37.0，data/trainfaction.js）　help：在車上的時候　give：下車給的（items 東西放在生活車廂地上；parts、fuel、mats 全隊；ammo 每個活著的人手上那把槍的子彈；melee 抽一把近戰；rare 抽幾個稀有的；vals 隨機幾個貴重品）
//   trouble：搗蛋乘客（沒有陣營、不佔位子、沒有報酬）　quirk：特性（寫在說明上）
export const PASS_TYPES = [
  { id: 'doctor', fac: 'shelter', name: '醫生', help: '每到一站全隊回兩成生命（護士也在車上：多一半）', give: { items: [['med_firstaid', 1], ['med_bandage', 2]] }, giveText: '急救包、繃帶 ×2' },
  { id: 'tech', fac: 'rail', name: '鐵路技師', help: '每到一站窗戶的木板免費補滿、殭屍拆木板慢一半', give: { parts: 25 }, giveText: '零件 25' },
  { id: 'hunter', fac: 'militia', name: '獵人', help: '從窗戶幫忙打殭屍（用他自己的子彈）', give: { ammo: 20, items: [['throw_frag', 2]] }, giveText: '每人 20 發子彈、手榴彈 ×2' },
  { id: 'veteran', fac: 'militia', name: '退伍軍人', help: '在車廂裡拿刀跟你一起打爬進來的殭屍', quirk: '殭屍爬進來不會躲，留下來打（比較容易被咬）', give: { melee: ['melee_machete', 'melee_axe', 'melee_pickaxe', 'melee_spear'] }, giveText: '一把近戰武器' },
  { id: 'smith', fac: 'rail', name: '鐵匠', help: '工作台的詞條便宜三成', quirk: '壯：血多一半', give: { mats: 10 }, giveText: '材料 ×10' },
  { id: 'stoker', fac: 'rail', name: '司爐', help: '燃料不會多燒，反而少一成', quirk: '上車就自己走到駕駛室', give: { fuel: 2 }, giveText: '燃料 +2', fuel: -0.1 },
  { id: 'child', fac: 'shelter', name: '小孩', help: '不會幫忙', quirk: '跑得快；殭屍靠近會哭（殭屍聽得到；老奶奶在車上就不哭）', give: { rare: 3 }, giveText: '三樣稀有的東西' },
  { id: 'granny', fac: 'shelter', name: '老奶奶', help: '不會幫忙', quirk: '走得很慢、跑不動（殭屍爬進來躲不開）；報酬最好', give: { rare: 4 }, giveText: '四樣稀有的東西' },
  // 1.38.0 新的乘客
  { id: 'dispatcher', fac: 'rail', name: '調度員', help: '轉轍器便宜一半', give: { parts: 20, fuel: 1 }, giveText: '零件 20、燃料 +1' },
  { id: 'smuggler', fac: 'caravan', name: '走私販', help: '商人站多一樣貨', quirk: '商隊冷淡（好感 −20 以下）的時候，下車順手拿走雜物箱的一樣東西', give: { vals: 3 }, giveText: '三樣貴重品' },
  { id: 'accountant', fac: 'caravan', name: '帳房', help: '賣貴重品多兩成零件', give: { parts: 35 }, giveText: '零件 35' },
  { id: 'cook', fac: 'caravan', name: '廚師', help: '每到一站全隊回一成生命', quirk: '坐在火爐旁邊', give: { fuel: 1, items: [['med_bandage', 2]] }, giveText: '燃料 +1、繃帶 ×2' },
  { id: 'police', fac: 'militia', name: '警察', help: '在車廂裡拿手槍打爬進來的殭屍（先打正在咬乘客的）', give: { ammo: 25, items: [['throw_frag', 1]] }, giveText: '每人 25 發子彈、手榴彈 ×1' },
  { id: 'nurse', fac: 'shelter', name: '護士', help: '每到一站幫血最少的人止血、回三成生命（醫生也在車上：多一半）', give: { items: [['med_firstaid', 1], ['med_bandage', 3]] }, giveText: '急救包、繃帶 ×3' },
  // 1.38.0 搗蛋乘客
  { id: 'influencer', trouble: true, name: '網紅', help: '大聲直播：窗外的殭屍聽得到、來得比較多；有車門的站偶爾把車門打開', give: {}, giveText: '沒有（下車順手拿走一樣藥）' },
  { id: 'brat', trouble: true, name: '熊孩子', help: '亂拉汽笛、開車的時候亂扳檔位、拔窗戶的木板', give: {}, giveText: '沒有（下車順手拿走雜物箱的一樣東西）' },
  { id: 'drunk', trouble: true, name: '酒鬼大叔', help: '在走道上晃來晃去，一直偷喝燃料（全隊的燃料慢慢變少）', give: {}, giveText: '沒有（下車拿走 1 燃料）' },
  { id: 'karen', trouble: true, name: '奧客', help: '霸佔最好的位子（床邊），一直抱怨', give: {}, giveText: '沒有（下車拿走 10 個零件、把一扇窗的木板踹掉）' },
];
export const PASS_IDS = PASS_TYPES.map((t) => t.id);
// 一般的乘客（會躲著、事件會給的）
export const PASS_NORMAL = PASS_TYPES.map((t, i) => (t.trouble ? -1 : i)).filter((i) => i >= 0);
export const PASS_TROUBLE = PASS_TYPES.map((t, i) => (t.trouble ? i : -1)).filter((i) => i >= 0);
// 乘客的狀態（連線送的是第幾個）：躲著、跟著人走、在原地等、在車上
export const PASS_STATES = ['hide', 'follow', 'wait', 'aboard'];

// ---------- 1.38.0 乘客說話（頭上的字＋合成的嘰哩咕嚕；連線只送哪一種話、第幾句：tpsay） ----------
//   found 找到他　follow 跟你走　wait 叫他等　board 上車　near 殭屍靠近　bitten 被咬　seat 換位子　off 下車道謝　idle 開車的時候聊天
//   quarrel 吵架（1.39.0）　talk、prank 搗蛋乘客
export const PASS_LINE_KEYS = ['found', 'follow', 'wait', 'board', 'near', 'bitten', 'seat', 'off', 'idle', 'quarrel', 'talk', 'prank'];
const BASE_LINES = {
  found: ['得救了……', '你們是火車上的人？', '別丟下我！', '終於有人來了！'],
  follow: ['我跟著你。', '好，走吧。', '帶路吧。'],
  wait: ['我在這裡等你。', '快點回來……', '好，我不動。'],
  board: ['謝謝你們！', '總算上車了。', '這車還真破……不過謝了。'],
  near: ['有殭屍進來了！', '救命啊！', '別過來！'],
  bitten: ['啊！牠咬我！', '好痛！', '救我！'],
  seat: ['坐這裡嗎？好。', '這裡不錯。', '好，我坐這裡。'],
  off: ['我到了，謝謝你們！', '東西留給你們，保重！', '一路平安！'],
  idle: ['還要開多久啊……', '外面的霧好濃。', '我以前常坐這條線。', '不知道家裡的人還好嗎。', '這一站會比較安全吧？'],
  quarrel: ['你說什麼？', '別以為我怕你！', '我受夠你了！'],
  talk: ['……'],
  prank: ['嘿嘿。'],
};
const OWN_LINES = {
  doctor: { bitten: ['我沒事……先救別人！'], idle: ['有人受傷要說，我這裡有藥。', '這幾天看太多傷口了。'] },
  tech: { idle: ['這節車廂的軸承快不行了。', '聽這聲音，鍋爐還撐得住。'], board: ['工會的？好，交給我。'] },
  hunter: { idle: ['霧裡的鹿都不見了。', '子彈要省著用。'], near: ['蹲下！我來！'] },
  veteran: { near: ['來啊！', '交給我！'], idle: ['以前在部隊，比這慘多了。'] },
  smith: { idle: ['這把刀我幫你磨一磨。', '鐵板要用好一點的。'] },
  stoker: { board: ['我去駕駛室幫忙加煤。'], seat: ['我還是待在鍋爐旁邊比較安心。'], idle: ['火要燒旺一點。'] },
  child: { found: ['媽媽……？'], near: ['嗚哇——！', '好可怕！'], idle: ['我們要去哪裡？', '我肚子餓了。', '那是什麼鳥？'], board: ['火車耶！'] },
  granny: { board: ['哎呀，謝謝你啊年輕人。'], follow: ['慢一點、慢一點……'], idle: ['我年輕的時候，這條鐵路好熱鬧的。', '你吃飽了沒有？'], near: ['阿彌陀佛……'] },
  dispatcher: { idle: ['下一個岔道往左比較近。', '這條線的轉轍器我都熟。'] },
  smuggler: { found: ['噓……我有貨，帶我走就分你。'], idle: ['商人那邊我有門路。', '這個……你沒看到。'] },
  accountant: { idle: ['這一趟的帳……不太好算。', '貴重品別亂賣，我幫你談。'] },
  cook: { board: ['火爐借我用一下。'], idle: ['等一下煮點熱的給大家。', '鹽快沒了。'] },
  police: { near: ['不許動！', '退後！'], idle: ['大家待在車廂裡，別亂跑。'] },
  nurse: { bitten: ['先別管我……'], idle: ['誰還在流血？過來。', '醫生，繃帶夠嗎？'] },
  influencer: { talk: ['家人們看好了，這隻殭屍超醜的啦！', '按讚訂閱開啟小鈴鐺～', '欸你擋到我鏡頭了', '直播人數破千了！', '大家刷一波禮物！'], prank: ['開個門給觀眾看一下外面～'], off: ['今天的直播就到這裡，掰掰～'], found: ['欸欸欸，直播主來了！'] },
  brat: { talk: ['這個按鈕是幹嘛的？', '好無聊喔～', '我要跟我媽講！', '我要喝飲料！'], prank: ['嘿嘿嘿！', '叭叭——！'], off: ['略略略～'], found: ['你們的火車好醜喔！'] },
  drunk: { talk: ['我沒醉…嗝', '殭屍兄弟，一起喝一杯啦', '這油…喝起來還不錯…嗝'], prank: ['再一口就好…嗝'], off: ['掰啦…嗝'], found: ['嘿…載我一程…嗝'] },
  karen: { talk: ['我要找你們負責人！', '這什麼爛火車，我要退票！', '你知道我是誰嗎？', '這位子是我的。'], prank: ['讓開，這是我的位子！'], off: ['我一定會去投訴你們！'], found: ['喂！你們這火車給我停下來！'], quarrel: ['你算哪根蔥？'] },
};
// 這一種乘客這一種話（沒有自己的：用一般的）
export function passLines(id, key) {
  const own = OWN_LINES[id];
  if (own && Object.hasOwn(own, key)) return own[key];
  return Object.hasOwn(BASE_LINES, key) ? BASE_LINES[key] : null;
}
export function passLineText(t, line, v) {
  const id = PASS_IDS[t];
  const list = id ? passLines(id, PASS_LINE_KEYS[line] ?? '') : null;
  if (!list?.length) return '';
  return list[((v % list.length) + list.length) % list.length];
}
// 說話的聲音：f0 音高（Hz）、rate 快慢（1 是一般）
export const PASS_VOICE = {
  doctor: { f0: 120, rate: 1 }, tech: { f0: 110, rate: 1 }, hunter: { f0: 100, rate: 0.95 }, veteran: { f0: 82, rate: 0.9 }, smith: { f0: 90, rate: 0.9 },
  stoker: { f0: 105, rate: 1.05 }, child: { f0: 260, rate: 1.4 }, granny: { f0: 190, rate: 0.6 }, dispatcher: { f0: 115, rate: 1.05 }, smuggler: { f0: 108, rate: 1.15 },
  accountant: { f0: 125, rate: 1.1 }, cook: { f0: 112, rate: 1 }, police: { f0: 98, rate: 1 }, nurse: { f0: 210, rate: 1.1 },
  influencer: { f0: 230, rate: 1.35 }, brat: { f0: 280, rate: 1.45 }, drunk: { f0: 95, rate: 0.7 }, karen: { f0: 220, rate: 1.25 },
};
