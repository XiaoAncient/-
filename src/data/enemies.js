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
// drops：死後身上一定（或有機率）有的東西（n：[最少, 最多] 幾個，沒寫就是 1 個）　desc：說明（物品清單、說明文件用）
// sewer：城市下水道的怪物（0.58）：只待在下水道（不會爬出人孔）；沒有眼睛（vision 只有貼身），聽到人的聲音就撲過去
// feral：會攻擊傭兵（不只玩家），傭兵也會打牠
// sure：一定帶著的東西（不擲骰：後來才加的，原本身上的東西、後面的敵人都不會變）
// kit：身上一定帶的投擲物（取代 grenades 的隨機手榴彈）　ammoDrop：身上帶的子彈改成這一種（取代用槍的子彈）　att：槍上一定裝的配件
// sniper：狙擊手（src/sim/sniper.js）。scope／cone：狙擊鏡看多遠、角度多寬　aim：紅外線瞄滿幾秒才開槍　reaim：開過槍之後再瞄幾秒
//   lead：提前量（1 = 照你跑的方向算準）　watch：你躲起來之後盯著那裡幾秒　scan：每個狙擊點站幾秒　close：幾格內就換位置　roam：沿著地圖給的路線巡邏整張地圖

export const ENEMIES = {
  scav: { name: '拾荒者', human: true, hp: 80, carry: 'scav', desc: '到處都有。裝備普通，越弱的越不準；有的是固守崗位的哨兵（被打到會離開崗位找你一陣子）。' },
  merc: {
    name: '傭兵', human: true, hp: 100, skill: 'elite', carry: 'merc', desc: '守在值錢的據點：霧嵐林場的雷達站、炸藥庫、療養院、霧神祠；黑石礦場的選礦廠、調車場；市區的公司大樓廣場、醫院停車場、警察局門口、貨櫃場、銀行。很準、反應快，穿好的護甲，身上的東西也比較好。',
    weapons: { rifle_ar: 35, rifle_556: 30, smg_compact: 15, rifle_carbine: 10, shotgun_auto: 5, rifle_battle: 5 },
    armor: { armor_police: 40, armor_military: 45, armor_heavy: 15 },
    helmet: { none: 10, helmet_police: 50, helmet_military: 40 },
    ammoTier: { 1: 20, 2: 60, 3: 20 },
    grenades: 2, // 帶幾顆手榴彈（躲在掩體後面、躲起來不出來時會丟）
  },
  boss: {
    name: '祠主', human: true, boss: true, hp: 200, skill: 'boss', carry: 'merc', desc: '霧神祠正殿的 Boss，兩個傭兵護衛。戰鬥步槍、重型防彈衣，非常準。被打到會帶著護衛離開正殿，循著槍聲找你；看不到你也會朝子彈打過來的地方還擊。一定帶著祭刀和偏殿的鑰匙。',
    weapons: { rifle_battle: 100 },
    armor: { armor_heavy: 100 },
    helmet: { helmet_military: 100 },
    ammoTier: { 2: 100 },
    grenades: 2,
    drops: [{ id: 'melee_ritual', chance: 1 }, { id: 'key_shrine', chance: 1 }, { id: 'loot_jade', chance: 0.5 }, { id: 'rifle_silenced', chance: 0.15 }],
  },
  foreman: {
    name: '工頭', human: true, boss: true, hp: 220, skill: 'boss', carry: 'merc', desc: '黑石礦場選礦廠的 Boss，帶著傭兵護衛。拿著大彈匣的鎮暴霰彈槍，近距離非常危險；重型防彈衣、防彈面罩頭盔。被打到會帶著護衛循著槍聲找你。一定帶著辦公室的鑰匙。',
    weapons: { shotgun_foreman: 100 },
    armor: { armor_heavy: 100 },
    helmet: { helmet_visor: 100 },
    ammoTier: { 1: 60, 2: 40 },
    grenades: 2,
    drops: [{ id: 'key_office', chance: 1 }, { id: 'loot_ingot', chance: 0.3 }, { id: 'rifle_silenced', chance: 0.15 }],
  },
  // ---------- 市區 ----------
  elite: {
    name: '精英傭兵', human: true, hp: 110, skill: 'elite', carry: 'merc', desc: '市區公司大樓的樓上、屋頂，警察局 2 樓的軍械室。穿 5、6 級的防彈衣，拿好槍、好子彈。',
    weapons: { rifle_battle: 30, rifle_556: 25, rifle_dmr: 15, lmg_556: 10, smg_silenced: 10, rifle_ar: 10 },
    armor: { armor_assault: 70, armor_juggernaut: 30 },
    helmet: { helmet_military: 50, helmet_visor: 50 },
    ammoTier: { 2: 50, 3: 50 },
    grenades: 2,
  },
  commander: {
    name: '傭兵指揮官', human: true, boss: true, hp: 240, skill: 'boss', carry: 'merc', desc: '市區公司大樓 3 樓的 Boss，身邊是精英傭兵。軍規突擊步槍、6 級重裝護甲、防彈面罩頭盔。被打到會帶著精英傭兵循著槍聲找你；看不到你也會朝子彈打過來的地方還擊。一定帶著機房的鑰匙和下水道鑰匙。',
    weapons: { rifle_mil: 100 },
    armor: { armor_juggernaut: 100 },
    helmet: { helmet_visor: 100 },
    ammoTier: { 2: 60, 3: 40 },
    grenades: 3,
    drops: [{ id: 'key_server', chance: 1 }, { id: 'loot_luxwatch', chance: 0.5 }],
    sure: ['key_sewer'], // 0.57
  },
  // ---------- 0.56：狙擊手（每張地圖都有）、王牌狙擊手（市區的 Boss） ----------
  sniper: {
    name: '狙擊手', human: true, hp: 90, skill: 'sniper', carry: 'merc',
    desc: '每張地圖都有幾個。在附近幾個視野好的地方輪流站著，用狙擊鏡掃視：面向的方向很遠就看得到你（樹、灌木、煙擋得住）。被他盯上時你身上會有一條紅色的紅外線：瞄滿一段時間才開槍，而且會往你跑的方向多瞄一點——聽到槍聲就換方向或停下來，子彈要一下子才飛到。你躲起來他就盯著那裡等，不會追過來；靠太近會丟閃光彈、丟煙霧彈換位置。身上有 8～12 發 .308 穿甲彈、煙霧彈、閃光彈。',
    weapons: { sniper_heavy: 100 },
    armor: { armor_cloth: 30, armor_police: 45, armor_military: 25 },
    helmet: { none: 45, helmet_hard: 30, helmet_police: 25 },
    ammoTier: { 1: 50, 2: 50 },
    grenades: 0,
    kit: { throw_smoke: 2, throw_flash: 1 },
    ammoDrop: { id: 'ammo_308_ap', n: [8, 12] },
    att: { sight: 'att_scope' },
    sniper: { scope: 40, cone: 36, aim: 1.6, reaim: 1, lead: 0.9, watch: 6, scan: [10, 16], close: 9 },
  },
  sniperboss: {
    name: '王牌狙擊手', human: true, boss: true, hp: 200, skill: 'ace', carry: 'merc',
    desc: '市區的 Boss。一個人沿著大街巡邏整張地圖，每走到一個路口就停下來用狙擊鏡掃視：比一般的狙擊手看得更遠、瞄得更快、更準，提前量也算得很準。穿 3 級軍用防彈衣、3 級軍用頭盔。被他盯上時身上一樣有紅外線，聽到槍聲就要閃。被打到會轉過來找你、丟煙霧彈換位置；靠近會丟閃光彈。身上有 10～12 發 .308 高穿甲彈。',
    weapons: { sniper_heavy: 100 },
    armor: { armor_military: 100 }, // 0.57：3 級（以前 5 級，太難打）
    helmet: { helmet_military: 100 },
    ammoTier: { 3: 100 },
    grenades: 0,
    kit: { throw_smoke: 2, throw_flash: 2 },
    ammoDrop: { id: 'ammo_308_hap', n: [10, 12] },
    att: { sight: 'att_scope' },
    sniper: { scope: 50, cone: 30, aim: 1.1, reaim: 0.7, lead: 1, watch: 9, scan: [8, 12], close: 9, roam: true },
    drops: [{ id: 'sniper_mist', chance: 0.2 }, { id: 'loot_luxwatch', chance: 0.4 }],
  },
  director: {
    name: '發瘋的院長', beast: true, boss: true, desc: '市區精神病院 2 樓的 Boss。拿著骨鋸，跑得很快，被砍到很容易流血；被打痛了會躲進病房，再撲回來。被打到會循著槍聲追出來找你。身邊都是病患。一定帶著醫院藥局的鑰匙。',
    hp: 260, radius: 0.36, speed: 5, walk: 1.2, turn: 7, vision: 12, cone: 150, hearing: 1.1, hearingMax: 34, doors: true, leash: 18,
    attack: { name: '院長的骨鋸', damage: 26, reach: 0.95, windup: 0.3, recover: 0.75, bleed: 0.75 },
    call: { kind: 'shriek', radius: 30 },
    weave: { amp: 0.7, freq: 5 },
    lurk: { hurt: 50, retreat: 2, hide: [3, 5], cooldown: 8 },
    drops: [{ id: 'key_pharmacy', chance: 1 }, { id: 'loot_jewelry', chance: 0.3 }],
  },
  patient: {
    name: '病患', beast: true, desc: '市區精神病院裡的病患。比霧屍快，一群一群的，發現你會尖叫叫同伴過來。頭是弱點。',
    hp: 55, radius: 0.32, speed: 3.6, walk: 0.9, turn: 5, vision: 9, cone: 140, hearing: 1, hearingMax: 40, doors: true, headWeak: 0.25, carry: 'zombie',
    attack: { name: '病患的抓咬', damage: 14, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0.35 },
    call: { kind: 'shriek', radius: 16 },
  },
  mutant: {
    name: '隧道變異體', beast: true, boss: true, desc: '市區捷運隧道裡的 Boss。很大，皮有 4 級硬甲；會蓄力直線衝撞（隧道很窄，往旁邊的維修間躲）。撞到牆會暈一下。被打到會循著槍聲追出隧道找你。一定帶著隧道盡頭維修門的鑰匙。',
    hp: 260, radius: 0.55, speed: 4.6, walk: 1, turn: 4, vision: 11, cone: 140, hearing: 1, hearingMax: 34, doors: false, hide: 4, headHide: 3, leash: 30,
    attack: { name: '變異體的爪子', damage: 32, reach: 1.1, windup: 0.45, recover: 1, bleed: 0.6 },
    charge: { name: '變異體的衝撞', min: 4, max: 14, windup: 0.8, speed: 12, time: 1, damage: 48, stun: 2, cooldown: 5 },
    call: { kind: 'roar', radius: 34 },
    drops: [{ id: 'key_subway', chance: 1 }, { id: 'loot_goldbar', chance: 0.4 }],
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
    name: '巨熊', beast: true, boss: true, desc: '黑石礦場東南山上的 Boss。很大、很痛，會蓄力直線衝撞：往旁邊閃開，牠撞到牆、樹就會暈一下，那是反擊的機會（暈的時候硬皮沒有用）。皮有 3 級，普通子彈打不太動。平常不離開牠的山頭，但被打到會循著槍聲追出來找你（一陣子沒打到牠才回去）。',
    hp: 220, radius: 0.55, speed: 4.4, walk: 1.2, turn: 4, vision: 13, cone: 140, hearing: 0.9, hearingMax: 34, doors: false, hide: 3, headHide: 3, leash: 26,
    attack: { name: '巨熊的熊掌', damage: 34, reach: 1.1, windup: 0.45, recover: 1.0, bleed: 0.6 },
    charge: { name: '巨熊的衝撞', min: 4, max: 13, windup: 0.75, speed: 12, time: 0.9, damage: 50, stun: 2.2, cooldown: 5 },
    call: { kind: 'roar', radius: 34 },
    drops: [{ id: 'loot_bearpelt', chance: 1 }, { id: 'loot_bearbile', chance: 1 }],
  },
  mistman: {
    name: '霧中人', beast: true, boss: true, desc: '黑沼的 Boss，只待在黑沼裡。幾乎看不見，靠聽的：你在黑沼裡走路、開槍，牠就撲過來（被牠察覺時畫面會跳警告）。皮很硬，要穿甲彈；打頭沒有保護。被打到就會盯上打牠的人：追出黑沼也窮追不捨，直到你死掉、撤離（或把牠打死）；不會被打痛就躲。', hp: 200, radius: 0.4, speed: 5.8, walk: 1.4, turn: 7, vision: 4, cone: 360,
    hearing: 1.2, hearingMax: 30, doors: true, hide: 3, leash: 22, territory: 'marsh', // 地盤是黑沼（地圖上實際的格子）；沒有黑沼的地圖（測試）才用 leash 的圓
    attack: { name: '霧中人的利爪', damage: 30, reach: 1.0, windup: 0.3, recover: 0.85, bleed: 0.6 },
    call: { kind: 'shriek', radius: 30 },
    weave: { amp: 1.1, freq: 4.5 },
    relentless: true, // 窮追不捨：被玩家打到就盯上他，追出黑沼也照追，直到他死掉、撤離（不會被打痛就躲）
    drops: [{ id: 'loot_mistheart', chance: 1 }, { id: 'loot_jade', chance: 1 }],
  },
  // ---------- 0.58：城市下水道的怪物（只在下水道裡）。都沒有眼睛，靠聽的：你走路、開槍、開門就撲過來，蹲著走聽不到。
  // 皮都有 3 級甲程度（普通子彈只擦傷，要穿甲彈；頭的皮薄一點）。會攻擊傭兵，傭兵也會打牠們 ----------
  sewerhunter: {
    name: '盲獵者', beast: true, sewer: true, feral: true, desc: '城市下水道裡最多的怪物，三四隻一群。沒有眼睛，靠聽的：你走路、開槍、開門，牠就左右閃著衝過來，比你跑得還快；尖叫一聲同一群的都會來。蹲著慢慢走牠聽不到。皮有 3 級甲程度（頭薄一點）。也會撲傭兵。',
    hp: 70, radius: 0.32, speed: 5.6, walk: 1.4, turn: 8, vision: 1.5, cone: 360, hearing: 1.5, hearingMax: 45, doors: true, hide: 3, headHide: 2, headWeak: 0.15,
    attack: { name: '盲獵者的利爪', damage: 16, reach: 0.75, windup: 0.25, recover: 0.7, bleed: 0.45 },
    call: { kind: 'shriek', radius: 22 },
    weave: { amp: 0.6, freq: 6 },
    drops: [{ id: 'loot_gland', chance: 0.3 }], // 0.59
  },
  sewerpouncer: {
    name: '撲擊者', beast: true, sewer: true, feral: true, desc: '城市下水道的怪物。沒有眼睛，靠聽的；在幾格外蹲低（看得到牠縮起來），再一下撲過來，撲中很痛。往旁邊閃開，牠撲到牆上會暈一下（暈的時候硬皮沒有用）。皮有 3 級甲程度。',
    hp: 85, radius: 0.34, speed: 5.2, walk: 1.3, turn: 7, vision: 1.5, cone: 360, hearing: 1.5, hearingMax: 45, doors: true, hide: 3, headHide: 2, headWeak: 0.15,
    attack: { name: '撲擊者的利齒', damage: 18, reach: 0.8, windup: 0.3, recover: 0.8, bleed: 0.4 },
    charge: { name: '撲擊者的飛撲', min: 3, max: 8, windup: 0.5, speed: 13, time: 0.55, damage: 34, stun: 1.2, cooldown: 4 },
    call: { kind: 'shriek', radius: 18 },
    drops: [{ id: 'loot_gland', chance: 0.45 }],
  },
  sewerlurker: {
    name: '潛伏者', beast: true, sewer: true, feral: true, desc: '城市下水道的怪物，躲在維修間、抽水站裡。比較大、比較硬，爪子很容易讓人流血；被打痛了會先退進黑暗裡躲一下，再撲回來。沒有眼睛，靠聽的。皮有 3 級甲程度。',
    hp: 130, radius: 0.38, speed: 5, walk: 1.2, turn: 6, vision: 1.5, cone: 360, hearing: 1.4, hearingMax: 40, doors: true, hide: 3, headHide: 2, headWeak: 0.1,
    attack: { name: '潛伏者的鉤爪', damage: 26, reach: 0.9, windup: 0.35, recover: 0.85, bleed: 0.6 },
    lurk: { hurt: 45, retreat: 2, hide: [3, 5], cooldown: 7 },
    call: { kind: 'groan', radius: 14 },
    drops: [{ id: 'loot_gland', chance: 0.6 }, { id: 'loot_mycel', chance: 0.4, n: [1, 2] }],
  },
  sewerboss: {
    name: '汙水巨獸', beast: true, boss: true, sewer: true, feral: true, desc: '城市下水道的 Boss，住在正中間的匯流大廳：目前最強的怪物。很大、皮有 4 級甲程度（頭 3 級），爪子一下 42、會把人推開；中距離會蓄力直線衝撞（撞到 60），撞到牆會暈一下，暈的時候硬皮沒有用。沒有眼睛，靠聽的；一發現你就大吼，附近的怪物都會跟著過來。被打到會追出大廳找你。也會攻擊傭兵。',
    hp: 700, radius: 0.6, speed: 5.2, walk: 1.2, turn: 4.5, vision: 1.8, cone: 360, hearing: 1.6, hearingMax: 55, doors: false, hide: 4, headHide: 3, leash: 22,
    attack: { name: '汙水巨獸的巨爪', damage: 42, reach: 1.2, windup: 0.45, recover: 0.9, bleed: 0.7, shove: 1 },
    charge: { name: '汙水巨獸的衝撞', min: 4, max: 15, windup: 0.8, speed: 13, time: 1.1, damage: 60, stun: 2.4, cooldown: 4.5 },
    call: { kind: 'roar', radius: 45 }, // 附近的下水道怪物聽到了都會來（beasts.js 的 hear）
    drops: [{ id: 'loot_gland', chance: 1, n: [2, 3] }, { id: 'loot_goldbar', chance: 1 }, { id: 'loot_diamond', chance: 0.5 }, { id: 'sniper_amr', chance: 0.35 }, { id: 'bow_steel', chance: 0.25 }, { id: 'loot_chip', chance: 0.5 }],
  },
  // ---- 殭屍模式才有的（horde: true；霧屍也會出現）。生命、速度、傷害照回合另外算（src/sim/zombies.js） ----
  runner: {
    name: '跑屍', beast: true, horde: true, desc: '殭屍模式：第 4 回合開始出現。一直用跑的，比你走路還快，但生命比較少。',
    hp: 40, radius: 0.32, speed: 4.5, walk: 1.2, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.25,
    attack: { name: '跑屍的撲咬', damage: 30, reach: 0.75, windup: 0.3, recover: 0.8, bleed: 0 },
  },
  crawler: {
    name: '爬屍', beast: true, horde: true, low: true, desc: '殭屍模式：第 3 回合開始出現。下半身沒了，趴在地上爬，很慢，但很矮、頭不好打。',
    hp: 50, radius: 0.3, speed: 1.2, walk: 0.8, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.1,
    attack: { name: '爬屍的抓咬', damage: 25, reach: 0.7, windup: 0.35, recover: 0.9, bleed: 0 },
  },
  bloater: {
    name: '爆屍', beast: true, horde: true, desc: '殭屍模式：第 5 回合開始出現。很胖、很硬、走得慢；死掉的時候會爆炸，旁邊的人和殭屍都會被炸到（不要用刀砍）。',
    hp: 100, radius: 0.45, speed: 2.0, walk: 0.8, turn: 3, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.2,
    attack: { name: '爆屍的撲咬', damage: 40, reach: 0.85, windup: 0.55, recover: 1.2, bleed: 0 },
    explode: { name: '爆屍的爆炸', radius: 3, damage: 55 },
  },
  spitter: {
    name: '吐酸屍', beast: true, horde: true, desc: '殭屍模式：第 8 回合開始出現。在幾格外停下來吐酸液，地上留一灘：踩到會扣血、走得慢。看到牠低頭就閃開。',
    hp: 60, radius: 0.33, speed: 2.2, walk: 0.8, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '吐酸屍的抓咬', damage: 25, reach: 0.75, windup: 0.4, recover: 1, bleed: 0 },
    spit: { name: '吐酸屍的酸液', min: 3, max: 9, windup: 0.6, speed: 9, radius: 1.3, dur: 6, dps: 10, cooldown: 5 },
  },
  armored: {
    name: '盔甲屍', beast: true, horde: true, desc: '殭屍模式：第 9 回合開始出現。穿著防暴裝甲（2 級）：打身體先打在防彈衣上（手槍、普通子彈幾乎沒用），防彈衣吃滿跟牠的生命一樣多的傷害才會壞掉，壞了之後才扣得到血；頭沒有保護，打頭最快。',
    hp: 60, radius: 0.36, speed: 2.4, walk: 0.8, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, hide: 2, headHide: 0, headWeak: 0.35,
    attack: { name: '盔甲屍的撲咬', damage: 40, reach: 0.75, windup: 0.45, recover: 1.1, bleed: 0 },
  },
  screamer: {
    name: '尖叫者', beast: true, horde: true, desc: '殭屍模式：第 10 回合開始出現。每隔幾秒尖叫一次，附近的殭屍會跑得更快一陣子。先打牠。',
    hp: 50, radius: 0.32, speed: 3.2, walk: 1, turn: 5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '尖叫者的抓咬', damage: 25, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0 },
    scream: { every: [9, 14], radius: 12, boost: 1.35, dur: 6 },
  },
  // ---- 0.34 ----
  // attack.shove：咬中把人推開幾格　tear：拆窗戶一次拆幾片
  tank: {
    name: '重屍', beast: true, horde: true, desc: '殭屍模式：第 12 回合開始出現。很大、很硬（生命是霧屍的 4 倍），走得慢；打一下很痛還會把人推開，拆窗戶一次拆兩片。',
    hp: 240, radius: 0.5, speed: 1.6, walk: 0.7, turn: 2.8, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.15,
    attack: { name: '重屍的重拳', damage: 55, reach: 0.9, windup: 0.6, recover: 1.3, bleed: 0, shove: 1.3 },
    tear: 2,
  },
  // leap：飛撲（距離 min～max 格、中間沒有東西擋，蹲低 windup 秒後以 speed 直線撲過去；撲中 damage；cooldown 秒才能再撲）
  jumper: {
    name: '跳屍', beast: true, horde: true, desc: '殭屍模式：第 7 回合開始出現。在 3～7 格外先蹲低（看得到），再一下撲跳過來；看到牠蹲低就往旁邊閃。',
    hp: 45, radius: 0.32, speed: 3.2, walk: 1, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '跳屍的撲咬', damage: 25, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0 },
    leap: { name: '跳屍的飛撲', min: 3, max: 7, windup: 0.55, speed: 12, damage: 35, reach: 0.9, cooldown: 4 },
  },
  // grab：纏抱（貼到 reach 格內，準備 windup 秒後抓住；抓住的人每秒扣 dps，不能動、不能開槍，隊友把牠打死才放開）
  grabber: {
    name: '纏人屍', beast: true, horde: true, desc: '殭屍模式（只有合作才有）：第 11 回合開始出現。撲到人就抓住不放：被抓的人不能動、不能開槍，一直扣血，要隊友把牠打死才放開。',
    hp: 65, radius: 0.34, speed: 3.3, walk: 1, turn: 5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '纏人屍的抓咬', damage: 20, reach: 0.75, windup: 0.4, recover: 1, bleed: 0 },
    grab: { name: '纏人屍的纏抱', reach: 0.85, windup: 0.4, dps: 15, cooldown: 3 },
  },
  // ---- 0.42 ----
  // cloak：隱形（平常看不見，只看得到一點點扭曲的影子；離你 near 格內看得到淡淡的輪廓；被打到之後 reveal 秒、撲咬的時候、爬窗戶的時候現形）
  shade: {
    name: '隱形屍', beast: true, horde: true, desc: '殭屍模式：第 8 回合開始出現。平常看不見，只看得到一點點扭曲的影子、聽得到牠的低吼；貼近了才看得到淡淡的輪廓。被打到、撲上來咬、爬窗戶的時候會現形一下。',
    hp: 50, radius: 0.32, speed: 3.2, walk: 1, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '隱形屍的抓咬', damage: 30, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0 },
    cloak: { reveal: 1.5, near: 2.5 },
  },
  // hook：勾人（距離 min～max 格、中間沒有東西擋，舉手 windup 秒（地上一條紅線）後丟出鉤子，飛 speed 格/秒；勾到的人被拉向牠 pull 格/秒（不能走，可以開槍），
  //   拉到身邊咬一口 damage。牠在拉的時候受到生命 breakHp 成以上的傷害、中間被牆擋住、拉了 maxPull 秒，就鬆開；cooldown 秒才能再丟）
  snagger: {
    name: '勾人屍', beast: true, horde: true, desc: '殭屍模式：第 10 回合開始出現。手上綁著一條鐵鍊和肉鉤，在幾格外舉手（地上一條紅線）把鉤子丟過來：被勾到的人會被拉過去，不能走，但可以開槍；打牠打夠痛就會鬆開。看到紅線就往旁邊閃。',
    hp: 70, radius: 0.34, speed: 2.6, walk: 1, turn: 5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '勾人屍的抓咬', damage: 25, reach: 0.75, windup: 0.4, recover: 1, bleed: 0 },
    hook: { name: '勾人屍的肉鉤', min: 3.5, max: 10, windup: 0.8, speed: 24, pull: 4.5, damage: 30, breakHp: 0.3, maxPull: 3.5, cooldown: 6 },
  },
  // ---- 0.47 ----
  // fireproof：不怕火（汽油彈、火焰塔、火牆陷阱都燒不到；火焰塔一下只扣 1 點）
  fireman: {
    name: '防火屍', beast: true, horde: true, fireproof: true, desc: '殭屍模式：第 8 回合開始出現。穿著消防隊的防火衣、戴著頭盔、背著氧氣瓶，不怕火：汽油彈、火牆陷阱燒不到牠，火焰塔一下只扣 1 點（範圍裡有別的殭屍時先燒別的），要用子彈打。',
    hp: 70, radius: 0.36, speed: 2.4, walk: 0.9, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '防火屍的撲咬', damage: 35, reach: 0.75, windup: 0.45, recover: 1.1, bleed: 0 },
  },
  // ---- 殭屍模式的小 Boss（zboss: 'mini'：第 5、15、25、35、45 回合隨機一種，可以重複；生命照回合、人數另外算，見 zombies.js 的 BOSS） ----
  // summon：每隔 every 秒叫 n 隻殭屍從地上爬出來，和你保持 keep 格的距離
  // 0.90 火車模式：穿制服的殭屍（跟霧屍一樣，只是打倒之後身上偶爾有一點子彈：ammoDrop { 子彈, [幾發], 機率 }）
  zcop: {
    name: '警察殭屍', beast: true, horde: true, uniform: true, desc: '火車模式：穿著警察制服的殭屍，跟霧屍一樣。打倒之後身上偶爾有幾發 9mm。',
    hp: 60, radius: 0.34, speed: 2.7, walk: 0.8, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '警察殭屍的撲咬', damage: 18, reach: 0.75, windup: 0.45, recover: 1.1, bleed: 0.4 },
    ammoDrop: { id: 'ammo_9mm', n: [2, 5], chance: 0.6 },
  },
  zsoldier: {
    name: '軍人殭屍', beast: true, horde: true, uniform: true, desc: '火車模式：穿著迷彩服、戴著鋼盔的殭屍，比霧屍硬一點。打倒之後身上偶爾有幾發 5.56。',
    hp: 60, radius: 0.34, speed: 2.7, walk: 0.8, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '軍人殭屍的撲咬', damage: 18, reach: 0.75, windup: 0.45, recover: 1.1, bleed: 0.4 },
    ammoDrop: { id: 'ammo_556', n: [1, 3], chance: 0.5 },
  },
  // 1.35.0 火車模式市區線（第二段）的殭屍：
  //   腐蝕屍：走到離窗戶 acid.min～max 格就停下來，對著窗戶吐腐蝕液（蓄力 windup 秒），一口融掉一片木板，冷卻 cd 秒；木板沒了才走過來爬
  //   防暴屍：拿著防暴盾，正面 shield.arc 度打來的子彈只剩 shield.front（霰彈、穿甲彈、火、爆炸、近戰照常）；從旁邊、後面打照常
  zacid: {
    name: '腐蝕屍', beast: true, horde: true, desc: '火車模式市區線：綠色、喉嚨腫起來的殭屍。站在幾格外對著窗戶吐腐蝕液，一口融掉一片木板（尖刺、電網碰不到牠）；木板沒了才走過來爬。要先打死牠。',
    hp: 60, radius: 0.33, speed: 2.3, walk: 0.8, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.35,
    attack: { name: '腐蝕屍的抓咬', damage: 20, reach: 0.75, windup: 0.4, recover: 1, bleed: 0 },
    acid: { min: 2, max: 6.5, windup: 0.9, cd: 3.5 },
  },
  zriot: {
    name: '防暴屍', beast: true, horde: true, desc: '火車模式市區線：穿著防暴裝、拿著盾牌的殭屍。正面打來的子彈只剩兩成（機槍、手槍幾乎打不動）；霰彈、穿甲彈、火、爆炸、近戰照常，從旁邊、後面打也照常。',
    hp: 60, radius: 0.36, speed: 2.1, walk: 0.75, turn: 3, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.15,
    attack: { name: '防暴屍的盾撞', damage: 25, reach: 0.8, windup: 0.5, recover: 1.2, bleed: 0 },
    shield: { arc: 120, front: 0.2, pen: 6 },
  },
  // 1.36.0 火車模式海港線（第三段）的殭屍：
  //   水鬼：站上南邊是海的時候從海裡爬上岸；走到車邊（窗戶還有木板）不拆窗戶，站著爬 roof.climb 秒（離窗戶 roof.reach 格內）上車頂，
  //         在車頂走幾秒，從平車、瞭望車廂的梯口跳進來（跟 1.10.0 車頂的殭屍一樣）；車頂滿了、窗戶沒木板：照常爬窗
  //   浸水屍：不怕火（fireproof）；身上濕的，電網電牠 wet 倍
  zwater: {
    name: '水鬼', beast: true, horde: true, desc: '火車模式海港線：從海裡爬上來、全身濕透、掛著海草的殭屍。走到車邊不拆窗戶，直接爬上車頂（爬的時候貼在車邊不動，打得到），在車頂走幾秒，從平車或瞭望車廂的梯口跳進車裡。窗戶的木板沒了就直接爬窗。',
    hp: 60, radius: 0.33, speed: 2.8, walk: 0.8, turn: 4.5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '水鬼的抓咬', damage: 20, reach: 0.75, windup: 0.4, recover: 1, bleed: 0.3 },
    roof: { reach: 1, climb: 1.5 },
  },
  zsoak: {
    name: '浸水屍', beast: true, horde: true, fireproof: true, wet: 2, desc: '火車模式海港線：在海水裡泡得腫腫的、一直滴水的殭屍。不怕火（火焰塔只扣 1 點，燃燒彈、汽油彈、油罐都點不著）；身上濕的，電網電牠兩倍痛。血多、走得慢。',
    hp: 60, radius: 0.4, speed: 2, walk: 0.7, turn: 3, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '浸水屍的撲咬', damage: 30, reach: 0.8, windup: 0.5, recover: 1.2, bleed: 0.2 },
  },
  // 0.91 火車模式：警報屍（看不到、聽聲音；聽到附近有聲音、被打了沒死、聽到槍聲就張嘴尖叫，叫完屍潮提早來）
  zalarm: {
    name: '警報屍', beast: true, horde: true, alarm: true, desc: '火車模式：喉嚨腫得很大、紅紅的殭屍。聽到附近有聲音、被打了沒死、聽到槍聲，就張大嘴尖叫 1.5 秒：叫完屍潮 20 秒後就來。比霧屍硬，要偷偷靠近一下解決牠（偷襲 ×3）。',
    hp: 60, radius: 0.33, speed: 2.4, walk: 0.8, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '警報屍的抓咬', damage: 18, reach: 0.75, windup: 0.4, recover: 1, bleed: 0.3 },
  },
  butcher: {
    name: '屠夫', beast: true, horde: true, zboss: 'mini', desc: '殭屍模式的小 Boss：很壯，拿著剁肉刀，會蓄力直線衝撞（看到牠低頭就往旁邊閃）。撞到牆會暈 2 秒，暈的時候受到的傷害加倍。',
    hp: 4000, radius: 0.6, speed: 2.6, walk: 1, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.1,
    attack: { name: '屠夫的剁肉刀', damage: 60, reach: 1.1, windup: 0.55, recover: 1.1, bleed: 0, shove: 0.8 },
    charge: { name: '屠夫的衝撞', min: 4, max: 14, windup: 0.9, speed: 11, time: 1.1, damage: 70, stun: 2, cooldown: 6 },
  },
  plague: {
    name: '毒婦', beast: true, horde: true, zboss: 'mini', desc: '殭屍模式的小 Boss：渾身膿包，在幾格外停下來一次朝你吐 3 口酸液（扇形），地上留好幾灘。看到牠低頭就往旁邊跑。',
    hp: 4000, radius: 0.5, speed: 2.3, walk: 0.9, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.2,
    attack: { name: '毒婦的抓咬', damage: 40, reach: 0.9, windup: 0.5, recover: 1.1, bleed: 0 },
    spit: { name: '毒婦的酸液', min: 3, max: 12, windup: 0.8, speed: 10, radius: 1.5, dur: 7, dps: 15, cooldown: 3.5, n: 3, spread: 24 },
  },
  summoner: {
    name: '喚屍者', beast: true, horde: true, zboss: 'mini', desc: '殭屍模式的小 Boss：穿著破舊的長袍，和你保持距離，每隔幾秒叫 4 隻殭屍從地上爬出來。先打牠。',
    hp: 4000, radius: 0.45, speed: 2.9, walk: 1, turn: 5, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.3,
    attack: { name: '喚屍者的爪子', damage: 35, reach: 0.85, windup: 0.4, recover: 1, bleed: 0 },
    summon: { name: '喚屍者的召喚', every: [8, 11], n: 4, keep: [6, 11] },
  },
  // ---- 殭屍模式的大 Boss（zboss: 'big'：第 10、20、30、40 回合，四種同一場各出一次；第 50 回合是 'final' 霧之母） ----
  // slam：跺地／尖叫震波（距離 range 格內就準備 windup 秒，地上先出現紅圈；圈內 radius 格的人扣 damage（邊緣一半）、被推開 push 格、slow 秒走得慢；cooldown 秒才能再來）
  // split：死掉時裂成 n 隻 into，每隻的生命是牠的 hp 倍（全部打死才算打倒）
  // trail：走過的地方每隔 every 秒留下一團火（radius 格、燒 dur 秒）　fireImmune：不怕火
  // vanish：每隔 every 秒消失 dur 秒（只看得到一點點影子），消失的時候跑得快 speed 倍
  // summon.type：只叫這一種（沒寫就照回合隨機）；沒有 keep 就不會保持距離
  giant: {
    name: '巨屍', beast: true, horde: true, zboss: 'big', desc: '殭屍模式的大 Boss：比重屍還大好幾倍，走得慢。靠近牠會跺地：地上先出現紅圈，1 秒後震下來（圈裡的人扣血、被震開）；中距離會衝撞，撞牆會暈。',
    hp: 15000, radius: 0.85, speed: 2.1, walk: 1, turn: 2.6, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.1,
    attack: { name: '巨屍的重拳', damage: 80, reach: 1.3, windup: 0.7, recover: 1.3, bleed: 0, shove: 1.5 },
    charge: { name: '巨屍的衝撞', min: 5, max: 14, windup: 1, speed: 10, time: 1.2, damage: 90, stun: 2.5, cooldown: 8 },
    slam: { name: '巨屍的跺地', range: 3.5, windup: 1, radius: 3.4, damage: 60, push: 2, slow: 0, cooldown: 5 },
  },
  stitch: {
    name: '縫合怪', beast: true, horde: true, zboss: 'big', desc: '殭屍模式的大 Boss：好幾具屍體縫在一起。打死之後會裂成 3 隻縫合怪的碎塊（比較小、比較快），全部打死才算打倒。',
    hp: 15000, radius: 0.7, speed: 2.6, walk: 1, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.15,
    attack: { name: '縫合怪的重拳', damage: 65, reach: 1.1, windup: 0.55, recover: 1.1, bleed: 0, shove: 1 },
    split: { into: 'stitchling', n: 3, hp: 0.25 },
  },
  stitchling: {
    name: '縫合怪的碎塊', beast: true, horde: true, zboss: 'part', desc: '殭屍模式：縫合怪死掉時裂出來的碎塊，3 隻全部打死才算打倒縫合怪。比較小、比較快。',
    hp: 3000, radius: 0.45, speed: 3.6, walk: 1, turn: 5, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.25,
    attack: { name: '碎塊的抓咬', damage: 35, reach: 0.85, windup: 0.4, recover: 0.9, bleed: 0 },
  },
  burner: {
    name: '焚化爐屍', beast: true, horde: true, zboss: 'big', fireImmune: true, desc: '殭屍模式的大 Boss：全身著火，不怕火。走過的地方留下一團一團的火，在幾格外會朝你丟火彈（落地燒起來）。不要讓牠追著你繞圈。',
    hp: 15000, radius: 0.65, speed: 2.5, walk: 1, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.15,
    attack: { name: '焚化爐屍的火拳', damage: 55, reach: 1, windup: 0.5, recover: 1, bleed: 0 },
    spit: { name: '焚化爐屍的火彈', min: 4, max: 13, windup: 0.9, speed: 9, radius: 1.8, dur: 6, dps: 0, cooldown: 4.5, fire: true },
    trail: { every: 1.2, radius: 1, dur: 4 },
  },
  warden: {
    name: '瘋院長', beast: true, horde: true, zboss: 'big', desc: '殭屍模式的大 Boss：療養院的院長，穿著沾血的白袍。每隔一陣子消失在霧裡（只看得到一點影子），很快地繞到你身邊再出來；會叫一群跑屍。',
    hp: 15000, radius: 0.45, speed: 3.4, walk: 1.2, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.3,
    attack: { name: '瘋院長的手術刀', damage: 50, reach: 0.95, windup: 0.35, recover: 0.8, bleed: 0 },
    vanish: { every: [9, 13], dur: 3, speed: 1.8 },
    summon: { name: '瘋院長的呼喚', every: [14, 18], n: 3, type: 'runner' },
  },
  mistmother: {
    name: '霧之母', beast: true, horde: true, zboss: 'final', desc: '殭屍模式的最終 Boss（第 50 回合）：霧的源頭。會尖叫放出震波（地上先出現紅圈；被震到的人扣血、被推開、走得慢），叫一群野狗，也會消失在霧裡。',
    hp: 30000, radius: 0.8, speed: 2.8, walk: 1, turn: 3.5, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.15,
    attack: { name: '霧之母的利爪', damage: 70, reach: 1.2, windup: 0.6, recover: 1.1, bleed: 0, shove: 1.2 },
    slam: { name: '霧之母的尖叫', range: 9, windup: 1.2, radius: 8, damage: 30, push: 1.5, slow: 3, cooldown: 9, scream: true },
    summon: { name: '霧之母的呼喚', every: [16, 20], n: 4, type: 'dog' },
    vanish: { every: [14, 18], dur: 3, speed: 1.6 },
  },
  // ---- 加班回合（殭屍模式的彩蛋，ot: true；0.41）：AI wang 和他叫出來的同事。頭是照片（render/faces.js），招式在 src/sim/overtime.js ----
  // 生命、速度照 data/overtime.js 另外算（至少照第 10 回合）；同事都會像跳屍一樣撲人
  aiwang: {
    name: 'AI wang', beast: true, horde: true, zboss: 'ot', ot: true, desc: '加班回合的 Boss：講話會結巴，結巴越多次招越大（畫大餅、高鐵、市值崩盤、公司和諧是不好的、開會）。血打光會說「明年營運一定轉正」再回一半血。撐到 00:00 他就下班了。',
    hp: 20000, radius: 0.6, speed: 2.7, walk: 1, turn: 4, vision: 30, cone: 360, hearing: 1, hearingMax: 60, doors: false, headWeak: 0.15,
    attack: { name: 'AI wang 的拍肩', damage: 60, reach: 1.1, windup: 0.5, recover: 1, bleed: 0, shove: 1.2 },
  },
  ot_ccw: {
    name: 'CCW', beast: true, horde: true, ot: true, desc: '加班回合：會撲人。打倒了有一半機會被回聘（血剩一半）。',
    hp: 60, radius: 0.33, speed: 3.3, walk: 1, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: 'CCW 的抓咬', damage: 25, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0 },
    leap: { name: 'CCW 的飛撲', min: 3, max: 7, windup: 0.55, speed: 12, damage: 35, reach: 0.9, cooldown: 4 },
  },
  ot_cto: {
    name: 'CTO', beast: true, horde: true, ot: true, desc: '加班回合：會撲人。旁邊有同事時，打他的傷害有一半甩鍋到同事身上。',
    hp: 60, radius: 0.34, speed: 3.1, walk: 1, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: 'CTO 的抓咬', damage: 25, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0 },
    leap: { name: 'CTO 的飛撲', min: 3, max: 7, windup: 0.55, speed: 12, damage: 35, reach: 0.9, cooldown: 4 },
  },
  ot_maran: {
    name: 'Maran', beast: true, horde: true, ot: true, desc: '加班回合：照節奏撲人（嘟嘟嚕三小跳、搭搭搭一大撲），落地留一灘液晶，踩到走得慢。',
    hp: 60, radius: 0.33, speed: 3.2, walk: 1, turn: 7, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: 'Maran 的抓咬', damage: 22, reach: 0.75, windup: 0.3, recover: 0.8, bleed: 0 },
    leap: { name: 'Maran 的搭搭搭', min: 2, max: 8, windup: 0.5, speed: 13, damage: 40, reach: 0.9, cooldown: 4 },
  },
  ot_sch: {
    name: 'SCH', beast: true, horde: true, ot: true, desc: '加班回合：會撲人，喊「加油拚上市」讓附近的同事變快；咬到你就排你輪早班（體力歸零）。',
    hp: 60, radius: 0.33, speed: 3.3, walk: 1, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: 'SCH 的抓咬', damage: 22, reach: 0.75, windup: 0.35, recover: 0.9, bleed: 0 },
    leap: { name: 'SCH 的飛撲', min: 3, max: 7, windup: 0.55, speed: 12, damage: 30, reach: 0.9, cooldown: 4 },
  },
  ot_zhu: {
    name: '朱老師', beast: true, horde: true, ot: true, desc: '加班回合：咬一口就跳開（同學再見）；會叫你去關燈，不關的話畫面越來越亮。',
    hp: 60, radius: 0.33, speed: 3.4, walk: 1, turn: 6, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.3,
    attack: { name: '朱老師的抓咬', damage: 25, reach: 0.75, windup: 0.3, recover: 0.8, bleed: 0 },
    leap: { name: '朱老師的飛撲', min: 3, max: 7, windup: 0.5, speed: 12, damage: 30, reach: 0.9, cooldown: 3.5 },
  },
  ot_boss: {
    name: '慣老闆', beast: true, horde: true, ot: true, desc: '加班回合：比較硬，一陣子沒被打就把傷回滿（這個還好吧）；咬到你會退件重做（彈匣清空）。',
    hp: 60, radius: 0.36, speed: 3, walk: 1, turn: 5, vision: 30, cone: 360, hearing: 1, hearingMax: 45, doors: false, headWeak: 0.25,
    attack: { name: '慣老闆的抓咬', damage: 28, reach: 0.8, windup: 0.4, recover: 1, bleed: 0 },
    leap: { name: '慣老闆的飛撲', min: 3, max: 7, windup: 0.6, speed: 11, damage: 35, reach: 0.9, cooldown: 4.5 },
  },
  // ---- 搶劫模式（0.64，src/sim/heist.js）：保全、警察。police：警報響了之後一波一波從地圖邊上進來，一直找玩家（不會守崗位）；noLoot：死了沒有屍體可以搜（物品清單不列） ----
  guard: {
    name: '保全', human: true, hp: 80, skill: 'weak', noLoot: true, desc: '搶劫模式：銀樓、銀行裡的保全。拿制式手槍，看到你、聽到槍聲就會叫警察（警報響）。',
    weapons: { pistol_service: 100 },
    armor: { none: 50, armor_cloth: 50 },
    helmet: { none: 100 },
    ammoTier: { 1: 100 },
    grenades: 0,
  },
  cop: {
    name: '巡警', human: true, hp: 90, skill: 'weak', noLoot: true, police: true, desc: '搶劫模式：最先到的警察。制式手槍或警用霰彈槍，大部分沒穿防彈衣，不太準。',
    weapons: { pistol_service: 65, shotgun_police: 35 },
    armor: { none: 60, armor_police: 40 },
    helmet: { none: 100 },
    ammoTier: { 1: 100 },
    grenades: 0,
  },
  swat: {
    name: '特警', human: true, hp: 100, skill: 'normal', noLoot: true, police: true, desc: '搶劫模式：第一波就有，越後面越多。衝鋒槍或步槍、2～3 級防彈衣、警用頭盔，會丟閃光彈。',
    weapons: { smg_compact: 50, rifle_556: 50 },
    armor: { armor_police: 40, armor_military: 60 },
    helmet: { helmet_police: 100 },
    ammoTier: { 1: 60, 2: 40 },
    grenades: 0,
    kit: { throw_flash: 1 },
  },
  heavy: {
    name: '重裝特警', human: true, hp: 130, skill: 'strong', noLoot: true, police: true, desc: '搶劫模式：第二波開始出現。4 級重型防彈衣、防彈面罩頭盔，拿霰彈槍或突擊步槍、穿甲彈：用穿甲高的槍，或幾個人一起打。',
    weapons: { shotgun_police: 50, rifle_ar: 50 },
    armor: { armor_heavy: 100 },
    helmet: { helmet_visor: 100 },
    ammoTier: { 2: 100 },
    grenades: 0,
  },
  // 0.66 潛入：平民（不是用槍的人，AI 在 src/sim/heist.js 的 updateCivilian）。civ：看到戴面具的人、員工區裡的人就跑去報警；按住 E 綁起來
  civilian: {
    name: '平民', civ: true, noLoot: true, hp: 60, radius: 0.3,
    desc: '搶劫模式：銀樓、銀行、百貨公司裡的客人、員工（銀行經理身上有金庫密碼）。看到戴面具的人（或員工區裡的人）會尖叫、跑去報警，幾秒後警報就響；按住 E 把他綁起來就不會報警。殺了要扣錢。',
  },
  // 1.19.0 火車模式的人類敵人（只從事件出現；data/train.js 的 THUMAN、sim/trainraid.js）：用拾荒者的 AI（會開槍、會躲），
  //   拿火車模式撿得到的槍（子彈無限），沒有防彈衣、頭盔；打玩家的傷害打五折。打倒了搜屍體：他的槍、子彈、身上的東西（比殭屍掉的好）
  tbandit: {
    name: '搶匪', human: true, hp: 60, skill: 'normal', train: true,
    weapons: { pistol_service: 35, smg_worn: 25, shotgun_double: 25, shotgun_pump: 15 },
    armor: { none: 1 }, helmet: { none: 1 }, ammoTier: { 1: 1 }, grenades: 0,
    desc: '火車模式：搶匪的路障、遠處照明彈的陷阱。拿手槍、衝鋒槍、霰彈槍，會躲、會繞過來；打玩家的傷害打五折。打倒了搜屍體：他的槍、子彈，常常有燃料、零件。',
  },
  tmerc: {
    name: '商隊護衛', human: true, hp: 80, skill: 'strong', train: true,
    weapons: { rifle_556: 40, smg_worn: 30, shotgun_pump: 30 },
    armor: { none: 1 }, helmet: { none: 1 }, ammoTier: { 1: 1 }, grenades: 0, kit: { throw_frag: 1 }, // 1.20.1 審查：一定是破片手榴彈（隨機的會抽到閃光彈、汽油彈）
    desc: '火車模式：武裝商隊的護衛（硬闖平交道的時候）。比搶匪準、血多，拿步槍、衝鋒槍、霰彈槍，帶一顆手榴彈；打玩家的傷害打五折。屍體上的東西比搶匪好（急救包、砲塔彈藥）。',
  },
  tcult: {
    name: '霧之教徒', human: true, hp: 55, skill: 'normal', train: true,
    weapons: { pistol_old: 35, shotgun_double: 30, smg_worn: 20, pistol_service: 15 },
    armor: { none: 1 }, helmet: { none: 1 }, ammoTier: { 1: 1 }, grenades: 0,
    desc: '火車模式（1.20.0）：霧之教團。拒絕獻上物資的話，兩站以後跟著屍群一起來報復；也可以當場趕走他們。拿舊槍、霰彈槍，打玩家的傷害打五折。屍體上常有繃帶、布。',
  },
  tcrew: {
    name: '別的車隊', human: true, hp: 70, skill: 'normal', train: true,
    weapons: { rifle_556: 25, shotgun_pump: 25, pistol_service: 25, smg_worn: 25 },
    armor: { none: 1 }, helmet: { none: 1 }, ammoTier: { 1: 1 }, grenades: 0,
    desc: '火車模式（1.20.0）：並排的火車上的人（選了「搶他們」）。槍比較雜，打玩家的傷害打五折。屍體上常有煤袋、零件、砲塔彈藥箱。',
  },
  // 0.94 火車模式的避難乘客（不是敵人；AI 在 src/sim/trainpass.js）
  tpass: {
    name: '乘客', passenger: true, noLoot: true, hp: 60, radius: 0.3,
    desc: '火車模式：躲在車站裡的倖存者。按 E 帶他回車上，坐 2～4 站，下車給報酬；在車上的時候有的會幫忙。',
  },
  // 1.39.1 審查：來幫忙守一波的盟友（sim/trainfaction.js）。要在這裡：加入的人只認得這張表裡的種類（不然當成一般的敵人）
  tally: {
    name: '盟友', passenger: true, noLoot: true, hp: 999, radius: 0.3,
    desc: '火車模式：陣營變成盟友之後，戰鬥站的最後一波派來車上幫忙開槍的人（打不到、不會被咬，打完就走）。',
  },
  // 0.67 特殊警察（第 2、3 波開始，難度越高越早、越多；行為在 src/sim/copspecial.js）。special：哪一種　moveMul：走路速度倍率
  hshield: {
    name: '盾牌特警', human: true, hp: 110, skill: 'normal', noLoot: true, police: true, special: 'shield', moveMul: 0.75,
    desc: '搶劫模式：拿著防彈盾牌，正面打來的子彈都擋掉（穿甲 4 以上才打得穿）。繞到旁邊、後面打，或用手榴彈、汽油彈。走得比較慢。',
    weapons: { pistol_service: 60, smg_compact: 40 },
    armor: { armor_military: 100 },
    helmet: { helmet_police: 100 },
    ammoTier: { 1: 50, 2: 50 },
    grenades: 0,
  },
  htaser: {
    name: '電擊特警', human: true, hp: 120, skill: 'normal', noLoot: true, police: true, special: 'taser',
    desc: '搶劫模式：9 格內看得到你就舉起電擊槍（嗶嗶聲），被電到不能走、護甲一直掉，4 秒後倒地。隊友打倒他、閃光彈閃到他，或躲到他看不到的地方就沒事。',
    weapons: { smg_compact: 100 },
    armor: { armor_military: 100 },
    helmet: { helmet_police: 100 },
    ammoTier: { 2: 100 },
    grenades: 0,
  },
  hcloaker: {
    name: '隱形人', human: true, hp: 110, skill: 'strong', noLoot: true, police: true, special: 'cloaker', moveMul: 1.15, silent: true,
    desc: '搶劫模式：黑衣、綠色夜視鏡，不說話、腳步很輕，悄悄靠近，4 格內衝過來一腳把你踢倒（不管護甲、生命）。聽到電流的嗡嗡聲就轉身開槍。',
    weapons: { smg_compact: 100 },
    armor: { armor_police: 100 },
    helmet: { none: 100 },
    ammoTier: { 2: 100 },
    grenades: 0,
  },
  hdozer: {
    name: '推土機', human: true, hp: 600, skill: 'strong', noLoot: true, police: true, special: 'dozer', moveMul: 0.7, radius: 0.42,
    desc: '搶劫模式：全身 5 級防爆裝甲加面罩，600 生命，拿霰彈槍或輕機槍，走得慢但打得很痛。護甲打久了會磨損：一起集中火力、用穿甲高的槍、手榴彈。',
    weapons: { shotgun_police: 60, lmg_556: 40 },
    armor: { armor_assault: 100 },
    helmet: { helmet_visor: 100 },
    ammoTier: { 2: 100 },
    grenades: 0,
  },
  hsniper: {
    name: '警察狙擊手', human: true, hp: 90, skill: 'sniper', noLoot: true, police: true,
    desc: '搶劫模式：第二波開始，站在大街的兩頭用狙擊鏡掃。被他盯上時身上有紅色的紅外線，瞄滿才開槍：聽到槍聲、看到紅線就躲。',
    weapons: { sniper_heavy: 100 },
    armor: { armor_police: 100 },
    helmet: { none: 100 },
    ammoTier: { 1: 100 },
    grenades: 0,
    att: { sight: 'att_scope' },
    sniper: { scope: 40, cone: 36, aim: 1.8, reaim: 1.1, lead: 0.8, watch: 6, scan: [10, 16], close: 9 },
  },
};
