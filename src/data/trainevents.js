// 火車模式的事件（0.82，第 6 批的第一步）：路線圖上的「事件 ？」站。到站跳出一張事件卡，大家投票選一個（跟休息站一樣：
// 一樣就照走、不一樣從大家的票裡抽一張），照選的結果加減東西，有的要打一場（打完沒有守住一站的獎勵，只有事件說的）。
//   opts：label 按鈕上的字、desc 說明、req 要先有（{ parts: 15 }：全隊零件不夠就不能選）、fx 結果
//   fx：[種類, 數量…]
//     fuel、wood、parts、tammo：全隊的燃料、木板、零件、砲塔彈藥箱（負的是扣，扣到 0 為止）
//     heal：每個活著的人回幾成生命　hurt：每個活著的人扣多少生命（不會扣到倒地，最少剩 10）
//     mist：霧追近幾站（負的是退後）　ammo：每個活著的人幾發子彈（手上那把槍的）　item：每個活著的人一個 [東西]
//     fight：要打幾波（這一站的屍群）
//     chance：['chance', 機率, [成功的 fx…], [失敗的 fx…]]（say：成功、失敗的時候跳的字）
export const TRAIN_EVENTS = [
  {
    id: 'tree', title: '倒在鐵軌上的樹', text: '一棵大樹倒在鐵軌上，擋住了去路。',
    opts: [
      { label: '下車鋸開', desc: '鋸子很吵：要打一波屍群', fx: [['fight', 1]] },
      { label: '倒車繞路', desc: '燃料 −2', fx: [['fuel', -2]] },
    ],
  },
  {
    id: 'wagon', title: '廢棄的貨車', text: '旁邊的支線停著一節貨車，車門用鐵鍊鎖著，裡面好像有東西在動。',
    opts: [
      { label: '撬開看看', desc: '一半機率是物資（零件 +15、燃料 +2），一半是一波屍群（打完零件 +15）', fx: [['chance', 0.5, [['parts', 15], ['fuel', 2]], [['fight', 1], ['parts', 15]]]], say: ['裡面是物資！', '裡面是殭屍！'] },
      { label: '不理它', desc: '什麼都不會發生', fx: [] },
    ],
  },
  {
    id: 'waver', title: '招手的人', text: '月台上有個人一直揮手，背包鼓鼓的，手臂上綁著布。',
    opts: [
      { label: '讓他上車', desc: '七成他分大家東西（零件 +8、每人 15 發子彈）；三成他被咬了（一波屍群）', fx: [['chance', 0.7, [['parts', 8], ['ammo', 15]], [['fight', 1]]]], say: ['他分了大家一些東西，下一站就下車了', '他被咬了……屍群跟著過來了'] },
      { label: '不理他', desc: '什麼都不會發生', fx: [] },
    ],
  },
  {
    id: 'boiler', title: '鍋爐壓力太高', text: '壓力表的指針一直往紅色那邊爬，鍋爐發出嘶嘶的聲音。',
    opts: [
      { label: '放掉蒸汽', desc: '燃料 −1', fx: [['fuel', -1]] },
      { label: '硬撐', desc: '一半機率開得特別快（霧退後一站）；一半爆管（零件 −10，大家被燙到 −15 生命）', fx: [['chance', 0.5, [['mist', -1]], [['parts', -10], ['hurt', 15]]]], say: ['撐過去了，開得特別快', '爆管了！'] },
    ],
  },
  {
    id: 'doctor', title: '流浪醫生', text: '一個背著藥箱的醫生在月台上等車，說可以幫忙看病，但要收零件。',
    opts: [
      { label: '請他看病', desc: '零件 −15：大家回滿生命', req: { parts: 15 }, fx: [['parts', -15], ['heal', 1]] },
      { label: '跟他換繃帶', desc: '零件 −8：每人一個繃帶', req: { parts: 8 }, fx: [['parts', -8], ['item', 'med_bandage']] },
      { label: '不用了', desc: '什麼都不會發生', fx: [] },
    ],
  },
  {
    id: 'checkpoint', title: '軍方檢查哨', text: '鐵軌上架了路障，幾個穿軍服的人拿著槍，要火車停下來。',
    opts: [
      { label: '交 10 個零件', desc: '他們放行，還塞給你一箱砲塔彈藥', req: { parts: 10 }, fx: [['parts', -10], ['tammo', 1]] },
      { label: '硬闖', desc: '槍聲引來兩波屍群（打完零件 +10）', fx: [['fight', 2], ['parts', 10]] },
    ],
  },
  {
    id: 'safe', title: '煤堆裡的保險箱', text: '加煤的時候，鏟子敲到一個鐵盒子，是一個生鏽的保險箱。',
    opts: [
      { label: '花時間撬開', desc: '零件 +20，但霧追近一站', fx: [['parts', 20], ['mist', 1]] },
      { label: '丟回煤堆', desc: '什麼都不會發生', fx: [] },
    ],
  },
  {
    id: 'bento', title: '鐵路便當', text: '車站的便當店居然還有人在，熱騰騰的排骨便當。',
    opts: [
      { label: '現在吃', desc: '大家回三成生命', fx: [['heal', 0.3]] },
      { label: '拿去跟人換燃料', desc: '燃料 +2', fx: [['fuel', 2]] },
    ],
  },
  {
    id: 'fog', title: '霧變濃了', text: '前面的霧突然變得很濃，連鐵軌都看不清楚。',
    opts: [
      { label: '全速衝過去', desc: '燃料 −2', fx: [['fuel', -2]] },
      { label: '慢慢開', desc: '霧追近一站', fx: [['mist', 1]] },
    ],
  },
  {
    id: 'flare', title: '遠處的照明彈', text: '樹林那邊升起一顆紅色的照明彈，有人在求救，或是在引誘人過去。',
    opts: [
      { label: '過去看看', desc: '一波屍群；打完砲塔彈藥 +1、每人 20 發子彈', fx: [['fight', 1], ['tammo', 1], ['ammo', 20]] },
      { label: '不理', desc: '什麼都不會發生', fx: [] },
    ],
  },
];

// 0.95 出發準備：新的一趟第一站，玩法介紹看完、第一波之前，大家投票選一個出發獎勵（從 pool 照這一趟的種子抽 pick 個）
//   跟事件一樣投票（一樣就照做，不一樣從大家的票裡抽一張）；fx 跟事件一樣，多了：
//     turret：平車上放一座那一級的機槍塔（裝好一箱子彈）　passenger：車上多一個乘客 [種類, 坐幾站]　item：[東西, 每個人幾個]
export const START_EVENT = 99; // 出發獎勵的「事件編號」（不是 TRAIN_EVENTS 裡的）
export const START_BONUS = {
  title: '出發之前',
  text: '水加滿了，煤也鏟好了。司爐問大家：這一趟要多帶什麼上路？只能選一樣。',
  pick: 3,
  pickMax: 4, // 1.3.0 出發升級「四選一」：抽 4 張
  pool: [
    { label: '平車上的砲塔', desc: 'Lv1 機槍塔，裝好一箱子彈', fx: [['turret', 1]] },
    { label: '多帶燃料', desc: '燃料 +4', fx: [['fuel', 4]] },
    { label: '一箱零件', desc: '零件 +25（蓋砲塔、升級、詞條都要用）', fx: [['parts', 25]] },
    { label: '霰彈槍', desc: '每人一把泵動霰彈槍、12 發鹿彈', fx: [['item', 'shotgun_pump', 1], ['item', 'ammo_12g', 12]] },
    { label: '急救包', desc: '每人一個急救包', fx: [['item', 'med_firstaid', 1]] },
    { label: '鐵路技師', desc: '車上多一個乘客（坐 3 站）：每到一站木板補滿、殭屍拆木板慢一半；燃料多燒兩成', fx: [['passenger', 'tech', 3]] },
  ],
};

// 1.11.0 開車途中的事件（企劃書：一段路大約兩成；2026-11-23 使用者：大家投票要不要停下來處理，開車照樣繼續，投完再處理）
//   chance：一段路遇到的機率　at：開到這段路的幾成跳出來（不在隧道、長橋上）　vote：投幾秒（沒投、平手：不停）　haltGap：停車的時候每幾秒來一隻（人多一點更多）
export const DRIVE_EV = { chance: 0.2, at: [0.25, 0.6], vote: 12, haltGap: 2.2 };
//   opts[0]：停車（halt 秒：火車停下來，殭屍從四面八方過來；停完才拿到）　opts[1]：不停（有的有代價）
//   fx：wood 木板、parts 零件、fuel 燃料、ammo 每個人一盒子彈（幾發）、bandage 每個人幾個繃帶、pass 多一個乘客（坐滿了：零件 +10）、
//       extra 一停下來就多幾隻殭屍、boiler 鍋爐扣多少（不會扣到 0）、boards 一扇窗掉幾片木板、plowSafe 破障車頭、排障器不會（撞得開）
//   done：拿到、扣了之後的提示
export const DRIVE_EVENTS = [
  {
    id: 'tree', title: '鐵軌上倒了一棵樹', text: '前面的鐵軌上橫著一棵枯樹。停下來鋸開，還是直接撞過去？',
    opts: [
      { label: '停車鋸開', desc: '停 12 秒（殭屍會圍過來），木板 +4', halt: 12, fx: { wood: 4 }, done: '鋸開了：木板 +4' },
      { label: '直接撞過去', desc: '鍋爐 −60（破障車頭、排障器撞得開）', fx: { boiler: 60, plowSafe: true }, done: '撞過去了：鍋爐 −60', safe: '大犁把樹推開了：鍋爐沒事' },
    ],
  },
  {
    id: 'train', title: '旁邊停著一列火車', text: '一列被丟下的貨運列車停在旁邊的鐵軌上，車門開著，裡面黑漆漆的。',
    opts: [
      { label: '停車過去搜', desc: '停 15 秒，零件 +15、每個人一盒子彈；裡面跑出幾隻殭屍', halt: 15, fx: { parts: 15, ammo: 30, extra: 4 }, done: '搜完了：零件 +15、每個人一盒子彈' },
      { label: '不理它', desc: '開過去' },
    ],
  },
  {
    id: 'wave', title: '有人在鐵軌旁邊招手', text: '一個人站在鐵軌旁邊拚命揮手，後面的樹林裡有東西在動。',
    opts: [
      { label: '停車讓他上來', desc: '停 8 秒，多一個乘客（車上坐滿了：零件 +10）', halt: 8, fx: { pass: 1 }, done: '他上車了' },
      { label: '不停', desc: '開過去' },
    ],
  },
  {
    id: 'coal', title: '支線上的煤車', text: '支線上停著幾節裝滿煤的貨車。',
    opts: [
      { label: '停車搬煤', desc: '停 12 秒，燃料 +3', halt: 12, fx: { fuel: 3 }, done: '搬完了：燃料 +3' },
      { label: '不停', desc: '開過去' },
    ],
  },
  {
    id: 'crash', title: '平交道的車禍', text: '平交道上卡著幾輛撞爛的車子。',
    opts: [
      { label: '停車推開', desc: '停 10 秒，零件 +8', halt: 10, fx: { parts: 8 }, done: '推開了：零件 +8' },
      { label: '衝過去', desc: '鍋爐 −40，一扇窗掉 2 片木板（破障車頭、排障器撞得開）', fx: { boiler: 40, boards: 2, plowSafe: true }, done: '衝過去了：鍋爐 −40，一扇窗掉了木板', safe: '大犁把車子推開了：沒事' },
    ],
  },
  {
    id: 'cache', title: '翻倒的軍用卡車', text: '鐵軌旁邊翻倒了一輛軍用卡車，箱子散了一地。',
    opts: [
      { label: '停車去拿', desc: '停 10 秒，每個人一個繃帶、一盒子彈', halt: 10, fx: { bandage: 1, ammo: 30 }, done: '拿到了：每個人一個繃帶、一盒子彈' },
      { label: '不停', desc: '開過去' },
    ],
  },
];
