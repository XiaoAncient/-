// 火車模式（0.94，D 批）：避難乘客。2026-11-18 使用者同意的設計（docs/火車模式企劃.md）
//   大約一半的車站（戰鬥站下車搜的時候、搜刮站；1.31.4 之前三成）有人躲在房子裡，靠近會聽到小聲喊救命（殭屍聽不到）
//   按 E 帶他走：他跟著你（你蹲他也蹲；沒蹲著走路殭屍聽得到），安全帶回車上才算接到；他說要去哪一站（1～2 站後）、下車給什麼
//   車上最多 2 個；每一個燃料多燒兩成（司爐反而少一成）；爬進車廂的殭屍貼著乘客會咬他，死了就沒有報酬
//   開車的時候還沒上車的（跟著你、在等你的）：留在這一站
//   邏輯在 src/sim/trainpass.js

export const PASS = {
  chance: 0.5, // 有人躲著的車站（戰鬥站、搜刮站）；1.31.4 使用者：遇到乘客的機率高一點（三成 → 一半）
  max: 2, // 車上最多幾個（跟著你走的也算）
  ride: [1, 2], // 坐幾站（到了就下車給報酬；終點站之後的算終點站）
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
  // 車上的位子（生活車廂的地上）
  seats: [{ x: 11.6, y: 23.5 }, { x: 14.5, y: 20.5 }],
  // 小孩、老奶奶的報酬：稀有的東西（抽 3 個）
  rare: [['med_firstaid', 0.24], ['med_adrenaline', 0.2], ['bigammo', 0.18], ['throw_frag', 0.18], ['loot_cloth', 0.2]], // 1.12.0 拿掉夾板（火車模式不會骨折）：換成乾淨的布
};

// 乘客的種類（連線送的是第幾個：新的加在後面）
//   fac：哪一個陣營（1.37.0，data/trainfaction.js）　help：在車上的時候　give：下車給的（items 東西放在生活車廂地上；parts、fuel、mats 全隊；ammo 每個活著的人手上那把槍的子彈；melee 抽一把近戰；rare 抽幾個稀有的）
export const PASS_TYPES = [
  { id: 'doctor', fac: 'shelter', name: '醫生', help: '每到一站全隊回兩成生命', give: { items: [['med_firstaid', 1], ['med_bandage', 2]] }, giveText: '急救包、繃帶 ×2' },
  { id: 'tech', fac: 'rail', name: '鐵路技師', help: '每到一站窗戶的木板免費補滿、殭屍拆木板慢一半', give: { parts: 25 }, giveText: '零件 25' },
  { id: 'hunter', fac: 'militia', name: '獵人', help: '從窗戶幫忙打殭屍（用他自己的子彈）', give: { ammo: 20, items: [['throw_frag', 2]] }, giveText: '每人 20 發子彈、手榴彈 ×2' },
  { id: 'veteran', fac: 'militia', name: '退伍軍人', help: '在車廂裡拿刀跟你一起打爬進來的殭屍', give: { melee: ['melee_machete', 'melee_axe', 'melee_pickaxe', 'melee_spear'] }, giveText: '一把近戰武器' },
  { id: 'smith', fac: 'rail', name: '鐵匠', help: '工作台的詞條便宜三成', give: { mats: 10 }, giveText: '材料 ×10' },
  { id: 'stoker', fac: 'rail', name: '司爐', help: '燃料不會多燒，反而少一成', give: { fuel: 2 }, giveText: '燃料 +2', fuel: -0.1 },
  { id: 'child', fac: 'shelter', name: '小孩', help: '不會幫忙', give: { rare: 3 }, giveText: '三樣稀有的東西' },
  { id: 'granny', fac: 'shelter', name: '老奶奶', help: '不會幫忙', give: { rare: 3 }, giveText: '三樣稀有的東西' },
];
export const PASS_IDS = PASS_TYPES.map((t) => t.id);
// 乘客的狀態（連線送的是第幾個）：躲著、跟著人走、在原地等、在車上
export const PASS_STATES = ['hide', 'follow', 'wait', 'aboard'];
