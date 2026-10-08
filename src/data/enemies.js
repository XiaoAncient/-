// 敵人的種類。數值集中在這裡，調平衡只改這個檔案。
//
// human：用槍的人，用拾荒者的 AI（src/sim/ai.js）
//   weapons／armor／helmet：裝備的權重（相對機率，none = 沒有）　ammoTier：子彈階數的權重
//   skill：準度分級（config.js 的 NPC_SKILL）　carry：身上雜物的掉落表（loot.js 的 CARRY）
// beast：近身攻擊的生物，用 src/sim/beasts.js 的 AI
//   speed／walk：追擊／閒晃的速度（格/秒；玩家走路 3.2、奔跑 5.4）　turn：轉身速度（弧度/秒）
//   vision／cone：看得多遠、視野角度（360 = 四面八方）　hearing／hearingMax：聽力倍率、最遠聽到多遠
//   scent：會追氣味（看不到也追得到；走過淺水氣味就斷了）　doors：會不會開門
//   hide：天生的硬皮，和防彈衣一樣算穿甲等級（不會磨損，頭部沒有保護；刀砍只有一半傷害）
//   headWeak：頭是弱點，爆頭率多加幾成　headHide：頭也有硬皮（沒寫就是頭部沒有保護）
//   leash：地盤的半徑。地盤外面的聲音不理、地盤外面的人不追、從地盤外面被打也只會退回去（不能在外面放冷槍）
//   attack：近身攻擊（damage 傷害、reach 攻擊距離、windup 撲過來之前的準備時間、recover 恢復時間、bleed 流血機率）
//   call：發現你時發出的聲音（noise.js 的種類）和可聽半徑，同一群的同伴聽到會一起來
//   idleCall：平常偶爾發出的聲音（霧屍的低吼：聽得到就知道附近有）
//   weave：衝過來時左右閃（amp 幅度、freq 快慢），比較難打中
//   lurk：被打痛了（retreat 秒內受到 hurt 以上的傷害）先退進霧裡躲 hide 秒，再撲回來
//   charge：蓄力衝撞（距離 min～max 格時，準備 windup 秒後以 speed 直線衝 time 秒；撞到人 damage，撞到牆暈 stun 秒；cooldown 秒才能再衝）
// drops：死後身上一定（或有機率）有的東西　desc：說明（物品清單、說明文件用）

export const ENEMIES = {
  scav: { name: '拾荒者', human: true, hp: 80, carry: 'scav', desc: '到處都有。裝備普通，越弱的越不準；有的是固守崗位的哨兵。' },
  merc: {
    name: '傭兵', human: true, hp: 100, skill: 'elite', carry: 'merc', desc: '守在值錢的據點：霧嵐林場的雷達站、炸藥庫、療養院、霧神祠；黑石礦場的選礦廠、調車場；市區的公司大樓廣場、醫院停車場、警察局門口、貨櫃場、銀行。很準、反應快，穿好的護甲，身上的東西也比較好。',
    weapons: { rifle_ar: 35, rifle_556: 30, smg_compact: 15, rifle_carbine: 10, shotgun_auto: 5, rifle_battle: 5 },
    armor: { armor_police: 40, armor_military: 45, armor_heavy: 15 },
    helmet: { none: 10, helmet_police: 50, helmet_military: 40 },
    ammoTier: { 1: 20, 2: 60, 3: 20 },
    grenades: 2, // 帶幾顆手榴彈（躲在掩體後面、躲起來不出來時會丟）
  },
  boss: {
    name: '祠主', human: true, boss: true, hp: 200, skill: 'boss', carry: 'merc', desc: '霧神祠正殿的 Boss，兩個傭兵護衛。戰鬥步槍、重型防彈衣，非常準。一定帶著祭刀和偏殿的鑰匙。',
    weapons: { rifle_battle: 100 },
    armor: { armor_heavy: 100 },
    helmet: { helmet_military: 100 },
    ammoTier: { 2: 100 },
    grenades: 2,
    drops: [{ id: 'melee_ritual', chance: 1 }, { id: 'key_shrine', chance: 1 }, { id: 'loot_jade', chance: 0.5 }, { id: 'rifle_silenced', chance: 0.15 }],
  },
  foreman: {
    name: '工頭', human: true, boss: true, hp: 220, skill: 'boss', carry: 'merc', desc: '黑石礦場選礦廠的 Boss，帶著傭兵護衛。拿著大彈匣的鎮暴霰彈槍，近距離非常危險；重型防彈衣、防彈面罩頭盔。一定帶著辦公室的鑰匙。',
    weapons: { shotgun_foreman: 100 },
    armor: { armor_heavy: 100 },
    helmet: { helmet_visor: 100 },
    ammoTier: { 1: 60, 2: 40 },
    grenades: 2,
    drops: [{ id: 'key_office', chance: 1 }, { id: 'loot_ingot', chance: 0.3 }, { id: 'rifle_silenced', chance: 0.15 }],
  },
  dog: {
    name: '野狗', beast: true, desc: '兩三隻一群。跑得和你一樣快，一隻發現你整群都會來；看不到你也聞得到，走進淺水才甩得掉。不會開門：躲進屋裡把門關上。', hp: 40, radius: 0.3, speed: 5.3, walk: 1.6, turn: 9, vision: 14, cone: 160,
    hearing: 0.8, hearingMax: 32, scent: 30, doors: false,
    attack: { name: '野狗的利牙', damage: 12, reach: 0.75, windup: 0.2, recover: 0.75, bleed: 0.5 },
    call: { kind: 'bark', radius: 22 },
    weave: { amp: 0.45, freq: 7 },
    drops: [{ id: 'loot_hide', chance: 0.8 }],
  },
  zombie: {
    name: '霧屍', beast: true, desc: '走得慢、看得不遠，但遠處的槍聲會把牠們引過去，而且會留在那裡。頭是弱點。平常會低吼，聽得到就知道附近有。', hp: 60, radius: 0.34, speed: 2.7, walk: 0.8, turn: 3.5, vision: 8, cone: 120,
    hearing: 1, hearingMax: 45, doors: true, headWeak: 0.3, carry: 'zombie',
    attack: { name: '霧屍的撲咬', damage: 18, reach: 0.75, windup: 0.45, recover: 1.1, bleed: 0.4 },
    call: { kind: 'groan', radius: 12 },
    idleCall: { kind: 'groan', radius: 10, every: [5, 12] },
  },
  bear: {
    name: '巨熊', beast: true, boss: true, desc: '黑石礦場東南山上的 Boss。很大、很痛，會蓄力直線衝撞：往旁邊閃開，牠撞到牆、樹就會暈一下，那是反擊的機會（暈的時候硬皮沒有用）。皮有 3 級，普通子彈打不太動。不追出牠的山頭。',
    hp: 220, radius: 0.55, speed: 4.4, walk: 1.2, turn: 4, vision: 13, cone: 140, hearing: 0.9, hearingMax: 34, doors: false, hide: 3, headHide: 3, leash: 26,
    attack: { name: '巨熊的熊掌', damage: 34, reach: 1.1, windup: 0.45, recover: 1.0, bleed: 0.6 },
    charge: { name: '巨熊的衝撞', min: 4, max: 13, windup: 0.75, speed: 12, time: 0.9, damage: 50, stun: 2.2, cooldown: 5 },
    call: { kind: 'roar', radius: 34 },
    drops: [{ id: 'loot_bearpelt', chance: 1 }, { id: 'loot_bearbile', chance: 1 }],
  },
  mistman: {
    name: '霧中人', beast: true, boss: true, desc: '黑沼的 Boss，只待在黑沼裡。幾乎看不見，靠聽的：你在黑沼裡走路、開槍，牠就撲過來（被牠察覺時畫面會跳警告）。皮很硬，要穿甲彈；打頭沒有保護。被打痛了會退進霧裡，再撲回來。', hp: 200, radius: 0.4, speed: 5.8, walk: 1.4, turn: 7, vision: 4, cone: 360,
    hearing: 1.2, hearingMax: 30, doors: true, hide: 3, leash: 22,
    attack: { name: '霧中人的利爪', damage: 30, reach: 1.0, windup: 0.3, recover: 0.85, bleed: 0.6 },
    call: { kind: 'shriek', radius: 30 },
    weave: { amp: 1.1, freq: 4.5 },
    lurk: { hurt: 45, retreat: 2, hide: [3, 5], cooldown: 7 },
    drops: [{ id: 'loot_mistheart', chance: 1 }, { id: 'loot_jade', chance: 1 }],
  },
};
