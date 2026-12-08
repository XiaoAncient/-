// 加班回合（殭屍模式的彩蛋，0.41）：數值、薪資單。邏輯在 src/sim/overtime.js，頭像在 src/render/faces.js
//   回合開始時（第 from 回合以後，不是 Boss、野狗回合）有 chance 的機率變成加班回合，一場最多一次（暫停選單可以直接叫出來測試）
//   一般殭屍照常出（數量和一般回合一樣），但場上最多 zombieCap 隻；AI wang 一開始就在，同事（小 Boss）是他叫出來的：一次叫一個、每個人只出場一次，AI wang 的血每掉一段叫下一個。撐到 00:00 他就下班（什麼都沒有）；打倒他拿薪資單（實領 3 分）
//   這一回合：不會自動回血（責任制）、打同事只拿一半分數（做白工）、神秘箱要「簽核」（轉 3 倍久）、不掉道具

export const OT = {
  chance: 0.02,
  from: 6,
  hpRound: 10, // 生命至少照第 10 回合算（太早出現也一樣難）
  dur: 240, // 18:00 → 24:00（秒）
  start: 18, // 幾點開始加班
  bossDelay: 2.5, // 回合開始幾秒後 AI wang 出場
  bossHp: 70, // AI wang 的生命是同一回合霧屍的幾倍（大 Boss 60），多一個人多 BOSS.perMate
  turn: 0.5, // 轉正：第一次血打光時回到幾成（之後出招變快）
  value: 87, // 血條上的「市值」：滿血是幾塊
  pay: 3, // 薪資單實領幾分
  leaveT: 1.8, // 下班、發薪水之後幾秒大家消失
  zombieCap: 20, // 一般殭屍場上最多幾隻（一般回合是 ZM.maxAlive 40 隻；AI wang 和同事不算）
  // 同事（小 Boss）：AI wang 出場 first 秒後叫第一個；之後他的血每掉 1/6 再叫一個（每個人只出場一次，順序每場不一樣）；
  //   一下子掉了好幾段：一個一個來，隔 gap 秒。第一次血打光（轉正）時還沒來的都會來
  staff: { first: 1.2, gap: 2.5 },
  gap: [[5.5, 7.5], [3.5, 5]], // AI wang 兩招之間隔幾秒（一般、轉正之後）
  stutter: 0.35, // 每結巴一次，準備時間多幾秒（結巴越多招越大）
  fast: 0.8, // 轉正之後準備時間 × 幾
  // 畫大餅：丟 n 顆餅（一顆砸在每個人身上，其他的散在旁邊 spread 格內），飛 flight 秒，砸中 r 格內的人扣 dmg；
  //   掉在地上的餅留 life 秒，看起來像補血，走過去（near 格）才發現是畫的
  pie: { n: [3, 5], flight: 1.1, r: 1.4, dmg: 45, life: 20, spread: 2.5, near: 0.8 },
  // 高鐵：從 AI wang 往你的方向畫一條 len 格長、寬 half × 2 的線，warn 秒後高鐵在 run 秒內開過去，撞到 dmg、被撞開 push 格（穿牆）
  train: { warn: 1.4, run: 0.8, len: 36, half: 1.0, dmg: 90, push: 2.5 },
  // 市值崩盤：天上掉 n 根往下的 K 棒（一根對準每個人，其他的散在旁邊 spread 格內），warn 秒後落地，r 格內扣 dmg、扣 pts 分
  crash: { n: [10, 14], warn: 1.3, r: 1.1, dmg: 30, pts: 50, spread: 5 },
  harmony: { dur: 8 }, // 公司和諧是不好的：合作時隊友的子彈互相打得到幾秒（單人：同事一起撲過來）
  meeting: { warn: 1.2, dur: 3, r: 5, pull: 2.2 }, // 開會：腳下 r 格的圈，warn 秒後 dur 秒內圈裡的人被拉向中間、走得慢
  // 同事的小巧思
  blame: 0.5, // CTO 甩鍋：打他的傷害有幾成轉到附近 blameR 格內的同事（或 AI wang）身上
  blameR: 6,
  rehire: 0.5, // CCW 被打倒：有幾成機率在別的地方被回聘（血剩一半，只會一次）
  flee: 2.2, // 朱老師咬了一口：往後跳開幾秒（同學再見）
  lamp: { first: [6, 10], every: [22, 30], grace: 10, rise: 20 }, // 朱老師叫你關燈：多久一盞；開著 grace 秒後開始變亮，再 rise 秒最亮（畫面刺眼）
  cheer: { every: [8, 12], r: 10, dur: 5 }, // SCH 喊加油拚上市：附近的同事變快幾秒
  shift: 3, // SCH 咬到：體力歸零（輪早班），幾秒之後才開始回
  fine: 4, // 慣老闆：幾秒沒被打就把傷全部回滿（這個還好吧）
  talk: [6, 11], // 每隔幾秒講一句話
  boxMul: 3, // 神秘箱「簽核中」：轉幾倍久
};

// 1.24.0 火車模式的「加班列車」事件（使用者：Boss 換成 AI wang 和同事，技能保留、燈拿掉、不要太難）：
//   選「守住」打一波屍群（殭屍 × count），AI wang 從窗戶爬進車廂，進來了才開始出招、叫同事（一次一個，跟殭屍模式一樣）
//   生命照火車模式的精英 Boss 算：這一站的強度 × boss（多一個人多 ELITE.perMate；霧濃度 3 級起多兩成），同事是 STAFF_HP × staff
//   招式打到人 × skill（殭屍咬人是 TM.zombieDmg）；市值崩盤：打到一個人全隊零件 −parts（火車模式沒有分數）；朱老師不叫你關燈
//   打倒 AI wang：加班費（全隊零件 +pay、每人 ammo 發子彈）；撐到 00:00 他下班了：加班費沒有（責任制）
export const OT_TRAIN = { boss: 6, staff: 0.25, skill: 0.5, count: 0.6, parts: 2, pay: 30, ammo: 30 }; // 1.49.0 試玩：boss 8 → 6（跟精英 Boss 一樣；AI wang 身體大，之前也卡在窗外）

// 同事（小 Boss，AI wang 叫出來的）：種類、生命是霧屍的幾倍（至少照第 10 回合；多一個人多 BOSS.perMate）
export const OT_STAFF = ['ot_ccw', 'ot_cto', 'ot_maran', 'ot_sch', 'ot_zhu', 'ot_boss'];
export const STAFF_HP = { ot_ccw: 8, ot_cto: 8, ot_maran: 7, ot_sch: 8, ot_zhu: 6, ot_boss: 9 };
// Maran 的節奏：嘟嘟嚕 × 3 三小跳，搭搭搭一大撲（落地留一灘液晶）
export const MARAN_HOP = { name: 'Maran 的嘟嘟嚕', min: 1.2, max: 3.5, windup: 0.18, speed: 10, damage: 14, reach: 0.8, cooldown: 0.25 };
export const LCD = { r: 1.4, dur: 7 }; // 液晶：一灘彩色的，踩到走得慢（不扣血）

// AI wang 的招式（連線送編號）、地上的預警、結束的方式
export const OT_SKILLS = ['pie', 'train', 'crash', 'harmony', 'meeting', 'turn'];
export const OT_MARKS = ['pie', 'crash', 'train', 'meeting'];
export const OT_ENDS = ['pay', 'leave'];
// 每一招結巴幾次（準備時間 = 0.5 + 結巴 × stutter）
export const STUTTER = { pie: 1, train: 2, crash: 2, harmony: 1, meeting: 0, turn: 3 };

// 照片的代號（render/faces.js）
export const OT_FACE = { aiwang: 'aiwang', ot_ccw: 'ccw', ot_cto: 'cto', ot_maran: 'maran', ot_sch: 'sch', ot_zhu: 'zhu', ot_boss: 'boss' };

// 打卡鐘：加班了幾秒 → 'HH:MM'（240 秒 = 6 小時）
export function otClock(t) {
  const m = Math.floor((Math.max(0, Math.min(OT.dur, t)) / OT.dur) * 360);
  const h = (OT.start + Math.floor(m / 60)) % 24;
  return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// 血條上的市值：滿血 87 塊
export function otValue(hp, max) {
  return Math.max(0, (OT.value * hp) / Math.max(1, max));
}

// 薪資單（down：這一回合有人倒地 → 全勤獎金沒了）。實領一定是 OT.pay（1.24.0 火車模式的加班列車：OT_TRAIN.pay 個零件）
export function payslip(down, train = false) {
  const pay = train ? OT_TRAIN.pay : OT.pay;
  const rows = [
    ['本薪', pay + 19],
    ['加班費（責任制）', 0],
    ['勞健保', -6],
    ['福委會', -2],
    [down ? '全勤獎金（因為你有請假）' : '全勤獎金（下個月再說）', down ? -10 : 0],
  ];
  const sum = rows.reduce((s, [, n]) => s + n, 0);
  rows.push(['其他扣款（明細不公開）', pay - sum]);
  return { rows, note: '年終：明年營運轉正再發', total: pay, totalText: train ? `實領　零件 ${pay}` : `實領　${pay} 分`, gift: train ? `另外發：每人 ${OT_TRAIN.ammo} 發子彈` : '附贈：大餅一個（看起來很好吃，沒有任何效果）' };
}
