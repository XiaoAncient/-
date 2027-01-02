// 物品資料。所有數值都在這裡，調平衡只改這個檔案。
// 共 167 件：武器 36、近戰 5、彈藥 27、護甲 6、頭盔 4、背包 4、醫療 12（另外還有做醫療品的素材）、修理工具 4、投擲物 4、貴重品 27、素材 16、鑰匙 12、配件 10（槍 8、頭盔 2）。
// 另外還有殭屍模式專用的 14 件（zombieOnly：武器 9、彈藥 4、投擲物 1），帶不出殭屍模式。
// value 是參考價值（商人收購用）。改造詞條、升級安全屋都要花錢，貴重品就是主要的收入來源

// 稀有度：顏色、武器的基礎爆頭率、搜刮時揭露要花的秒數
export const RARITY = {
  common: { name: '普通', color: '#9d9d9d', headshot: 0.05, reveal: 0.5 },
  uncommon: { name: '優良', color: '#5fae4f', headshot: 0.08, reveal: 0.8 },
  rare: { name: '稀有', color: '#4a8fd6', headshot: 0.12, reveal: 1.2 },
  epic: { name: '史詩', color: '#a45bd6', headshot: 0.16, reveal: 1.6 },
  legendary: { name: '傳說', color: '#e0a53a', headshot: 0.22, reveal: 2.2 },
};
export const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

// 武器類型：爆頭率加成與爆頭傷害倍率
export const WEAPON_TYPES = {
// slots：這一類槍有哪些配件格（個別的槍可以用 noSlots 拿掉幾格，例如內建滅音器的槍沒有槍口格）
  pistol: { name: '手槍', headshotBonus: 0, headshotMult: 2, slots: ['sight', 'laser', 'muzzle', 'magazine', 'light'] },
  smg: { name: '衝鋒槍', headshotBonus: 0, headshotMult: 2, slots: ['sight', 'laser', 'muzzle', 'grip', 'magazine', 'light'] },
  shotgun: { name: '霰彈槍', headshotBonus: 0, headshotMult: 2, slots: ['laser', 'grip', 'magazine', 'light'] },
  rifle: { name: '步槍', headshotBonus: 0.03, headshotMult: 2, slots: ['sight', 'laser', 'muzzle', 'grip', 'magazine', 'light'] },
  sniper: { name: '狙擊槍', headshotBonus: 0.08, headshotMult: 2.5, slots: ['sight', 'laser', 'muzzle', 'magazine'] }, // 0.60：紅外線也裝得上
  lmg: { name: '輕機槍', headshotBonus: 0, headshotMult: 2, slots: ['sight', 'laser', 'muzzle', 'grip', 'light'] },
  bow: { name: '弩', headshotBonus: 0.06, headshotMult: 2.5, slots: ['sight', 'laser'] },
  // 榴彈發射器：沒有爆頭（打到人就爆），只能裝瞄具、戰術燈
  launcher: { name: '榴彈發射器', headshotBonus: 0, headshotMult: 1, slots: ['sight', 'light'] },
};

export const CALIBERS = { '9mm': '9mm', '45': '.45', '12g': '12 號', '556': '5.56mm', '762': '7.62mm', '308': '.308', bolt: '弩箭', '40mm': '40mm 榴彈' };
// 殭屍模式專用的口徑：介面顯示用（不放進 CALIBERS，主遊戲的說明書不會列出來）
export const Z_CALIBERS = { cell: '霧光電池', gas: '壓縮氣罐', tesla: '雷電電池', nail: '釘子' };
export const CALIBER_NAME = { ...CALIBERS, ...Z_CALIBERS };

// 彈藥：每個口徑三階（普通 → 穿甲 → 高穿甲），越好的越稀有（弩箭兩種，40mm 榴彈只有一種）。
// pen：穿甲等級，和護甲等級比較（見 combat.js 的穿甲表）　dmgMul：傷害倍率（穿甲彈對肉體傷害稍低）
// pellets：改變霰彈的彈丸數（獨頭彈 1 顆）　spreadMul：散佈倍率（獨頭彈比鹿彈準很多）
export const AMMO = {
  ammo_9mm: { name: '9mm 軟頭彈', caliber: '9mm', tier: 1, pen: 1, dmgMul: 1, rarity: 'common', value: 4, desc: '最便宜的手槍彈。打 3 級以上的護甲幾乎沒用。' },
  ammo_9mm_ap: { name: '9mm 穿甲彈', caliber: '9mm', tier: 2, pen: 2, dmgMul: 0.95, rarity: 'uncommon', value: 12, desc: '能打穿輕型護甲。' },
  ammo_9mm_hap: { name: '9mm 鎢芯彈', caliber: '9mm', tier: 3, pen: 3, dmgMul: 0.9, rarity: 'rare', value: 35, desc: '手槍彈裡最硬的。' },
  ammo_45: { name: '.45 圓頭彈', caliber: '45', tier: 1, pen: 1, dmgMul: 1, rarity: 'common', value: 6, desc: '大口徑手槍彈，打沒穿甲的人很痛。' },
  ammo_45_ap: { name: '.45 穿甲彈', caliber: '45', tier: 2, pen: 2, dmgMul: 0.95, rarity: 'uncommon', value: 16, desc: '能打穿輕型護甲。' },
  ammo_45_hap: { name: '.45 鋼芯彈', caliber: '45', tier: 3, pen: 3, dmgMul: 0.9, rarity: 'rare', value: 40, desc: '很重的鋼芯，打 3 級甲也有用。' },
  ammo_12g: { name: '12 號鹿彈', caliber: '12g', tier: 1, pen: 1, dmgMul: 1, rarity: 'common', value: 8, desc: '一發 8 顆彈丸，打沒穿甲的人非常致命。' },
  ammo_12g_ap: { name: '12 號獨頭彈', caliber: '12g', tier: 2, pen: 2, dmgMul: 5.5, pellets: 1, spreadMul: 0.35, rarity: 'uncommon', value: 25, desc: '一整顆大彈頭，準而且重。' },
  ammo_12g_hap: { name: '12 號箭形穿甲彈', caliber: '12g', tier: 3, pen: 4, dmgMul: 0.8, rarity: 'epic', value: 90, desc: '8 支鋼箭，連軍用護甲都擋不住。' },
  ammo_556: { name: '5.56mm 普通彈', caliber: '556', tier: 1, pen: 2, dmgMul: 1, rarity: 'uncommon', value: 10, desc: '小口徑步槍彈，後座力小。' },
  ammo_556_ap: { name: '5.56mm 穿甲彈', caliber: '556', tier: 2, pen: 3, dmgMul: 0.95, rarity: 'rare', value: 30, desc: '鋼芯彈頭，能打穿軍用護甲。' },
  ammo_556_hap: { name: '5.56mm 高穿甲彈', caliber: '556', tier: 3, pen: 5, dmgMul: 0.9, rarity: 'epic', value: 100, desc: '碳化鎢彈芯，重甲也擋不住。' },
  ammo_762: { name: '7.62mm 普通彈', caliber: '762', tier: 1, pen: 2, dmgMul: 1, rarity: 'uncommon', value: 12, desc: '突擊步槍用的一般彈。' },
  ammo_762_ap: { name: '7.62mm 穿甲彈', caliber: '762', tier: 2, pen: 3, dmgMul: 0.95, rarity: 'rare', value: 35, desc: '鋼芯彈頭，能打穿軍用護甲。' },
  ammo_762_hap: { name: '7.62mm 高穿甲彈', caliber: '762', tier: 3, pen: 5, dmgMul: 0.9, rarity: 'epic', value: 110, desc: '碳化鎢彈芯。很貴，但值得。' },
  ammo_308: { name: '.308 普通彈', caliber: '308', tier: 1, pen: 3, dmgMul: 1, rarity: 'rare', value: 30, desc: '大口徑，射程遠。' },
  ammo_308_ap: { name: '.308 穿甲彈', caliber: '308', tier: 2, pen: 4, dmgMul: 0.95, rarity: 'epic', value: 90, desc: '能打穿重型護甲。' },
  ammo_bolt: { name: '弩箭', caliber: 'bolt', tier: 1, pen: 2, dmgMul: 1, rarity: 'uncommon', stack: 20, value: 20, desc: '獵弩用的箭，射出去幾乎沒有聲音。' },
  ammo_bolt_ap: { name: '穿甲弩箭', caliber: 'bolt', tier: 2, pen: 4, dmgMul: 0.95, rarity: 'rare', stack: 20, value: 60, desc: '淬火的鋼製箭頭，連重甲都射得穿。' },
  // 0.60：金色（傳說）的子彈，每個口徑一種（.308 本來就有高穿甲彈）。noPool：箱子的抽籤抽不到，另外擲（loot.js 的 GOLD_FINDS）；做不出來
  ammo_9mm_lg: { name: '9mm 特種穿甲彈', caliber: '9mm', tier: 4, pen: 4, dmgMul: 0.95, rarity: 'legendary', noPool: true, value: 90, desc: '特種部隊用的手槍彈，打得穿 3 級甲。' },
  ammo_45_lg: { name: '.45 特種穿甲彈', caliber: '45', tier: 4, pen: 4, dmgMul: 0.95, rarity: 'legendary', noPool: true, value: 110, desc: '很重的鎢芯 .45，打得穿 3 級甲。' },
  ammo_12g_lg: { name: '12 號鎢芯獨頭彈', caliber: '12g', tier: 4, pen: 5, dmgMul: 5.5, pellets: 1, spreadMul: 0.3, rarity: 'legendary', noPool: true, value: 220, desc: '一整顆鎢芯大彈頭，又準又重，連重甲都擋不住。' },
  ammo_556_lg: { name: '5.56mm 特種穿甲彈', caliber: '556', tier: 4, pen: 6, dmgMul: 0.9, rarity: 'legendary', noPool: true, value: 260, desc: '沒有任何護甲擋得住。' },
  ammo_762_lg: { name: '7.62mm 特種穿甲彈', caliber: '762', tier: 4, pen: 6, dmgMul: 0.9, rarity: 'legendary', noPool: true, value: 280, desc: '沒有任何護甲擋得住。' },
  ammo_bolt_lg: { name: '鎢鋼穿甲弩箭', caliber: 'bolt', tier: 4, pen: 6, dmgMul: 1, rarity: 'legendary', stack: 20, noPool: true, value: 180, desc: '整支鎢鋼的弩箭，沒有任何護甲擋得住。' },
  ammo_308_hap: { name: '.308 高穿甲彈', caliber: '308', tier: 3, pen: 6, dmgMul: 0.9, rarity: 'legendary', value: 260, desc: '沒有任何護甲擋得住。' },
  // 40mm 榴彈：只有一種，做不出來（noPool：不參加箱子的抽籤，見 loot.js 的 FIND_LOOT）
  ammo_cell: { name: '霧光電池', caliber: 'cell', tier: 1, pen: 3, dmgMul: 1, rarity: 'epic', stack: 40, noPool: true, zombieOnly: true, value: 1, desc: '殭屍模式：霧光槍用的。' },
  ammo_gas: { name: '壓縮氣罐', caliber: 'gas', tier: 1, pen: 6, dmgMul: 1, rarity: 'epic', stack: 12, noPool: true, zombieOnly: true, value: 1, desc: '殭屍模式：氣爆炮用的。' },
  ammo_tesla: { name: '雷電電池', caliber: 'tesla', tier: 1, pen: 6, dmgMul: 1, rarity: 'epic', stack: 15, noPool: true, zombieOnly: true, value: 1, desc: '殭屍模式：雷電槍用的。' },
  ammo_nail: { name: '釘條', caliber: 'nail', tier: 1, pen: 2, dmgMul: 1, rarity: 'uncommon', stack: 100, noPool: true, zombieOnly: true, value: 1, desc: '殭屍模式：氣動釘槍用的。' },
  ammo_40mm: { name: '40mm 榴彈', caliber: '40mm', tier: 1, pen: 3, dmgMul: 1, rarity: 'rare', stack: 6, noPool: true, value: 300, desc: '榴彈發射器用的高爆榴彈。要飛出去 3 格以上才會爆。' },
};

// damage：每發（霰彈是每顆彈丸）傷害　rpm：每分鐘發數　spread / aimSpread：腰射／瞄準散佈（度）
// recoil：每發增加的散佈　range：射程（格）　noise：槍聲可聽半徑（格）
// speed：子彈飛行速度（格/秒）。是「遊戲速度」不是真實速度：夠慢才有閃避和提前量的操作空間
// art：外觀（沒寫就用 type）　moveMul：拿著這把槍時的移動速度倍率
export const WEAPONS = {
  pistol_old: {
    name: '老舊手槍', type: 'pistol', rarity: 'common', caliber: '9mm', value: 300, desc: '保養得很差，但還能用。',
    damage: 24, pellets: 1, rpm: 300, auto: false, mag: 8, reload: 1.4,
    spread: 5, aimSpread: 2, recoil: 2.5, range: 30, noise: 35, speed: 45,
  },
  pistol_service: {
    name: '制式手槍', type: 'pistol', rarity: 'uncommon', caliber: '9mm', value: 700, desc: '警察的配槍，彈匣比較大。',
    damage: 27, pellets: 1, rpm: 340, auto: false, mag: 12, reload: 1.3,
    spread: 4, aimSpread: 1.6, recoil: 2.2, range: 32, noise: 35, speed: 48,
  },
  smg_worn: {
    name: '磨損衝鋒槍', type: 'smg', rarity: 'uncommon', caliber: '9mm', value: 900, desc: '射速快，但散佈大。',
    damage: 17, pellets: 1, rpm: 700, auto: true, mag: 25, reload: 2.0,
    spread: 7, aimSpread: 3.5, recoil: 1.6, range: 28, noise: 35, speed: 50,
  },
  smg_compact: {
    name: '緊湊衝鋒槍', type: 'smg', rarity: 'rare', caliber: '9mm', value: 1800, desc: '短小精悍，近距離壓制力很強。',
    damage: 18, pellets: 1, rpm: 850, auto: true, mag: 30, reload: 1.9,
    spread: 6, aimSpread: 3, recoil: 1.3, range: 30, noise: 35, speed: 52,
  },
  shotgun_pump: {
    name: '泵動霰彈槍', type: 'shotgun', rarity: 'common', caliber: '12g', value: 600, desc: '每打一發要拉一次，很慢但很痛。',
    damage: 11, pellets: 8, rpm: 70, auto: false, mag: 5, reload: 2.6,
    spread: 11, aimSpread: 7, recoil: 6, range: 14, noise: 45, speed: 38,
  },
  shotgun_auto: {
    name: '半自動霰彈槍', type: 'shotgun', rarity: 'epic', caliber: '12g', value: 3500, desc: '可以連續射擊的霰彈槍，室內的惡夢。',
    damage: 11, pellets: 8, rpm: 180, auto: false, mag: 7, reload: 3.0,
    spread: 10, aimSpread: 6, recoil: 5, range: 15, noise: 45, speed: 40,
  },
  rifle_ar: {
    name: '突擊步槍', type: 'rifle', rarity: 'rare', caliber: '762', value: 2500, desc: '可靠的全自動步槍。',
    damage: 28, pellets: 1, rpm: 450, auto: true, mag: 30, reload: 2.4,
    spread: 5, aimSpread: 1.4, recoil: 1.8, range: 45, noise: 60, speed: 75,
  },
  rifle_battle: {
    name: '戰鬥步槍', type: 'rifle', rarity: 'epic', caliber: '308', value: 4800, desc: '大口徑全自動，後座力很大。',
    damage: 42, pellets: 1, rpm: 380, auto: true, mag: 20, reload: 2.6,
    spread: 5, aimSpread: 1.1, recoil: 2.8, range: 50, noise: 65, speed: 85,
  },
  sniper_bolt: {
    name: '栓動狙擊槍', type: 'sniper', rarity: 'epic', caliber: '308', value: 4200, desc: '一槍一槍來，但每一槍都算數。',
    damage: 80, pellets: 1, rpm: 45, auto: false, mag: 5, reload: 3.0,
    spread: 6, aimSpread: 0.3, recoil: 8, range: 60, noise: 80, speed: 120,
  },
  // ---------- 第二批 ----------
  pistol_revolver: {
    noSlots: ['magazine'], name: '左輪手槍', type: 'pistol', art: 'revolver', rarity: 'uncommon', caliber: '45', value: 900, desc: '六發，每一發都很有份量。換彈要一顆一顆塞。',
    damage: 38, pellets: 1, rpm: 150, auto: false, mag: 6, reload: 2.6,
    spread: 4.5, aimSpread: 1.4, recoil: 5, range: 32, noise: 40, speed: 46,
  },
  pistol_auto: {
    name: '全自動手槍', type: 'pistol', art: 'machinepistol', rarity: 'rare', caliber: '9mm', value: 1600, desc: '手槍大小，扣著不放就會把彈匣打光。',
    damage: 20, pellets: 1, rpm: 900, auto: true, mag: 18, reload: 1.6,
    spread: 7.5, aimSpread: 4, recoil: 2.2, range: 24, noise: 35, speed: 44,
  },
  smg_45: {
    name: '.45 衝鋒槍', type: 'smg', art: 'smg45', rarity: 'uncommon', caliber: '45', value: 1300, desc: '射速不快，但一發很痛。',
    damage: 26, pellets: 1, rpm: 540, auto: true, mag: 25, reload: 2.2,
    spread: 6.5, aimSpread: 3, recoil: 2.4, range: 28, noise: 38, speed: 46,
  },
  smg_silenced: {
    noSlots: ['muzzle'], name: '消音衝鋒槍', type: 'smg', art: 'smgsil', rarity: 'epic', caliber: '9mm', value: 5200, desc: '槍聲小到隔一棟房子就聽不到。',
    damage: 19, pellets: 1, rpm: 800, auto: true, mag: 30, reload: 2.0,
    spread: 5.5, aimSpread: 2.6, recoil: 1.8, range: 30, noise: 6, speed: 48,
  },
  // 消音手槍、消音步槍：槍聲很小（敵人 2、3 格內才聽得到），沒有槍口火光；被打的人沒看到你時只知道大概的方向
  pistol_silenced: {
    noSlots: ['muzzle'], name: '消音手槍', type: 'pistol', art: 'pistolsil', rarity: 'rare', noPool: true, caliber: '9mm', value: 1800, desc: '裝了滅音器的手槍。貼在旁邊才聽得到「噗」的一聲。',
    damage: 22, pellets: 1, rpm: 300, auto: false, mag: 10, reload: 1.5,
    spread: 4, aimSpread: 1.6, recoil: 2, range: 28, noise: 4, speed: 44,
  },
  rifle_silenced: {
    noSlots: ['muzzle'], name: '消音步槍', type: 'rifle', art: 'riflesil', rarity: 'legendary', caliber: '762', value: 9000, desc: '整支槍管都包著滅音器的半自動步槍。不知道是誰帶進山裡的。',
    damage: 34, pellets: 1, rpm: 320, auto: false, mag: 20, reload: 2.4,
    spread: 4, aimSpread: 1, recoil: 2.6, range: 42, noise: 6, speed: 70,
  },
  shotgun_double: {
    noSlots: ['magazine'], name: '雙管獵槍', type: 'shotgun', art: 'doublebarrel', rarity: 'common', caliber: '12g', value: 450, desc: '山上最常見的槍。兩發打完就得找掩護。',
    damage: 12, pellets: 8, rpm: 240, auto: false, mag: 2, reload: 2.2,
    spread: 12, aimSpread: 8, recoil: 7, range: 13, noise: 50, speed: 36,
  },
  shotgun_short: {
    name: '短管霰彈槍', type: 'shotgun', art: 'sawnoff', rarity: 'uncommon', caliber: '12g', value: 1100, desc: '槍管被鋸短了，散得很開，打室內剛好。',
    damage: 11, pellets: 8, rpm: 100, auto: false, mag: 4, reload: 2.0,
    spread: 16, aimSpread: 11, recoil: 7, range: 9, noise: 45, speed: 34,
  },
  rifle_556: {
    name: '5.56 突擊步槍', type: 'rifle', art: 'rifle556', rarity: 'rare', caliber: '556', value: 2800, desc: '後座力小，好控制，連射也打得準。',
    damage: 23, pellets: 1, rpm: 650, auto: true, mag: 30, reload: 2.3,
    spread: 4.5, aimSpread: 1.2, recoil: 1.6, range: 48, noise: 58, speed: 80,
  },
  rifle_carbine: {
    name: '半自動卡賓槍', type: 'rifle', art: 'carbine', rarity: 'uncommon', caliber: '762', value: 1400, desc: '老式的半自動步槍，前期最準的槍。',
    damage: 32, pellets: 1, rpm: 300, auto: false, mag: 10, reload: 2.2,
    spread: 4, aimSpread: 1, recoil: 3, range: 45, noise: 60, speed: 78,
  },
  rifle_dmr: {
    name: '精準射手步槍', type: 'rifle', art: 'dmr', rarity: 'epic', caliber: '308', value: 6500, desc: '介於步槍和狙擊槍之間，可以連續精準射擊。',
    damage: 55, pellets: 1, rpm: 200, auto: false, mag: 10, reload: 2.8,
    spread: 5, aimSpread: 0.6, recoil: 5, range: 58, noise: 70, speed: 110,
  },
  sniper_single: {
    noSlots: ['magazine'], name: '單發獵槍', type: 'sniper', art: 'singleshot', rarity: 'uncommon', caliber: '308', value: 1500, desc: '一次只能裝一發。打不中就要趕快跑。',
    damage: 70, pellets: 1, rpm: 40, auto: false, mag: 1, reload: 2.2,
    spread: 7, aimSpread: 0.5, recoil: 8, range: 55, noise: 75, speed: 110,
  },
  lmg_556: {
    name: '輕機槍', type: 'lmg', art: 'lmg', rarity: 'epic', caliber: '556', value: 7500, desc: '彈匣 60 發，換一次彈要很久。拿著走得比較慢。',
    damage: 24, pellets: 1, rpm: 700, auto: true, mag: 60, reload: 5.5,
    spread: 7, aimSpread: 2.4, recoil: 1.8, range: 50, noise: 70, speed: 80, moveMul: 0.9,
  },
  crossbow: {
    name: '獵弩', type: 'bow', art: 'crossbow', rarity: 'rare', caliber: 'bolt', value: 2600, desc: '幾乎沒有聲音。箭飛得慢，要算好提前量。',
    damage: 75, pellets: 1, rpm: 40, auto: false, mag: 1, reload: 1.8,
    spread: 3, aimSpread: 0.4, recoil: 3, range: 40, noise: 4, speed: 32,
  },
  // 黑石礦場的 Boss「工頭」的槍（箱子裡搜不到）
  shotgun_foreman: {
    name: '工頭的鎮暴霰彈槍', type: 'shotgun', rarity: 'legendary', caliber: '12g', value: 14000, special: true, desc: '彈匣很大的半自動霰彈槍，工頭靠它管住整座礦場。',
    damage: 12, pellets: 8, rpm: 220, auto: false, mag: 8, reload: 3.2,
    spread: 9, aimSpread: 5.5, recoil: 4.5, range: 16, noise: 45, speed: 42,
  },
  sniper_mist: {
    noSlots: ['muzzle'], name: '霧中獵槍', type: 'sniper', rarity: 'legendary', caliber: '308', value: 12000, desc: '槍聲出奇地小。不知道是誰做的。',
    damage: 95, pellets: 1, rpm: 55, auto: false, mag: 5, reload: 2.8,
    spread: 5, aimSpread: 0.2, recoil: 7, range: 65, noise: 40, speed: 130,
  },
  // ---------- 0.25 的新槍：都是 noPool（不參加箱子的類別抽籤，原本的掉落不變），從 loot.js 的 FIND_LOOT／FIND_SITE／FIND_DROPS 拿 ----------
  pistol_45: {
    name: '新款 .45 手槍', type: 'pistol', art: 'pistol45', rarity: 'uncommon', noPool: true, caliber: '45', value: 1000, desc: '新型的 .45 手槍，雙排彈匣一次裝 15 發。',
    damage: 30, pellets: 1, rpm: 280, auto: false, mag: 15, reload: 1.6,
    spread: 4.5, aimSpread: 1.7, recoil: 3, range: 30, noise: 38, speed: 46,
  },
  shotgun_police: {
    name: '警用霰彈槍', type: 'shotgun', art: 'shotgunpolice', rarity: 'rare', noPool: true, caliber: '12g', value: 1900, desc: '警察用的泵動霰彈槍，管狀彈匣裝 7 發，打得比較集中、比較遠。',
    damage: 11, pellets: 8, rpm: 85, auto: false, mag: 7, reload: 2.8,
    spread: 9, aimSpread: 5.5, recoil: 5.5, range: 16, noise: 45, speed: 40,
  },
  smg_rapid: {
    name: '新款衝鋒槍', type: 'smg', art: 'smgrapid', rarity: 'epic', noPool: true, caliber: '9mm', value: 4200, desc: '射速非常快，一下子就把彈匣打光；連射很難壓住。',
    damage: 17, pellets: 1, rpm: 1100, auto: true, mag: 32, reload: 1.9,
    spread: 5.5, aimSpread: 2.4, recoil: 1.2, range: 30, noise: 35, speed: 54,
  },
  rifle_marksman: {
    name: '新款精準步槍', type: 'rifle', art: 'marksman', rarity: 'rare', noPool: true, caliber: '762', value: 3400, desc: '新型的半自動精準步槍，20 發彈匣。裝上狙擊鏡可以從遠處一槍一槍點。',
    damage: 36, pellets: 1, rpm: 240, auto: false, mag: 20, reload: 2.5,
    spread: 4.5, aimSpread: 0.7, recoil: 3.6, range: 54, noise: 62, speed: 95,
  },
  rifle_mil: {
    name: '軍規突擊步槍', type: 'rifle', art: 'riflemil', rarity: 'legendary', noPool: true, caliber: '556', value: 11000, desc: '軍方規格的全自動步槍，後座力小到連射都打得準。',
    damage: 26, pellets: 1, rpm: 750, auto: true, mag: 30, reload: 2.0, // 60 Hz 下實際約 720（720 剛好在邊界上會變成 600）
    spread: 3.8, aimSpread: 0.9, recoil: 1.2, range: 55, noise: 58, speed: 90,
  },
  // 0.56：狙擊手、王牌狙擊手的槍（noPool：只有他們身上有）。子彈很重、飛得慢：遠處開槍，聽到槍聲還來得及閃
  sniper_heavy: {
    name: '重型狙擊槍', type: 'sniper', art: 'amr', rarity: 'epic', noPool: true, caliber: '308', value: 5600, desc: '狙擊手用的長槍管狙擊槍。射程最遠、一槍很重，槍聲大到整片都聽得到；彈頭很重、飛得比較慢，打遠處要算提前量。',
    damage: 88, pellets: 1, rpm: 40, auto: false, mag: 5, reload: 3.4,
    spread: 7, aimSpread: 0.25, recoil: 9, range: 75, noise: 95, speed: 60, moveMul: 0.9,
  },
  // ---------- 0.59：只有城市下水道才有的槍（noPool：下水道的武器箱、保險箱、汙水巨獸身上，見 loot.js 的 SEWER_FINDS） ----------
  bow_steel: {
    name: '穿甲鋼弩', type: 'bow', art: 'crossbow', rarity: 'legendary', noPool: true, caliber: 'bolt', value: 9500, desc: '走私者藏在下水道的軍用鋼弩。幾乎沒有聲音，鎢鋼箭頭多穿 2 級甲：下水道怪物的硬皮也射得穿。',
    damage: 95, pellets: 1, rpm: 40, auto: false, mag: 1, reload: 2.2,
    spread: 2.5, aimSpread: 0.3, recoil: 3, range: 48, noise: 4, speed: 40, penBonus: 2,
  },
  shotgun_drum: {
    name: '彈鼓霰彈槍', type: 'shotgun', art: 'drumshotgun', rarity: 'epic', noPool: true, caliber: '12g', value: 6800, desc: '圓形彈鼓裝 20 發的全自動霰彈槍。下水道的怪物一群衝過來的時候，扣住不放就是一整面鉛彈牆。',
    damage: 11, pellets: 8, rpm: 240, auto: true, mag: 20, reload: 3.8,
    spread: 11, aimSpread: 7, recoil: 4, range: 14, noise: 50, speed: 40,
  },
  smg_sup556: {
    noSlots: ['muzzle'], name: '整合消音衝鋒槍', type: 'smg', art: 'smgsil', rarity: 'legendary', noPool: true, caliber: '556', value: 11000, desc: '用 5.56 步槍彈的短衝鋒槍，整支槍管包著滅音器：很小聲，又打得穿護甲和怪物的硬皮。',
    damage: 23, pellets: 1, rpm: 800, auto: true, mag: 30, reload: 2.1,
    spread: 5, aimSpread: 2.2, recoil: 1.6, range: 34, noise: 6, speed: 60,
  },
  sniper_amr: {
    name: '反器材步槍', type: 'sniper', art: 'amr', rarity: 'legendary', noPool: true, caliber: '308', value: 14000, desc: '打裝甲車用的大口徑步槍：一發 140、多穿 2 級甲，還會打穿一隻怪物繼續飛（最多穿 2 隻）。非常大聲，整個下水道都聽得到。',
    damage: 140, pellets: 1, rpm: 30, auto: false, mag: 5, reload: 3.8,
    spread: 7, aimSpread: 0.2, recoil: 11, range: 75, noise: 110, speed: 150, moveMul: 0.85, pierce: 2, penBonus: 2,
  },
  // ---------- 殭屍模式專用（zombieOnly：只有殭屍模式拿得到，帶不出殭屍模式） ----------
  // 霧光槍：射出發光的能量彈（energy），打到人、牆就小範圍爆開（不會傷到自己），沒有最短距離
  zw_raygun: {
    name: '霧光槍', type: 'pistol', art: 'raygun', rarity: 'legendary', noPool: true, zombieOnly: true, launcher: true, energy: true, caliber: 'cell', value: 1,
    desc: '殭屍模式：療養院地下室的怪東西。射出發光的能量彈，打到就小範圍爆開（不會傷到自己）。',
    damage: 110, pellets: 1, rpm: 180, auto: false, mag: 20, reload: 2.6,
    spread: 1.5, aimSpread: 0.8, recoil: 2, range: 30, noise: 30, speed: 40,
    blastRadius: 1.8, blastNoise: 25, arm: 0, direct: 120,
  },
  // 氣爆炮：前方扇形 cone.range 格、±cone.half 度內的全部震飛（cone.push 格），越遠越輕
  zw_thunder: {
    name: '氣爆炮', type: 'launcher', art: 'thundergun', rarity: 'legendary', noPool: true, zombieOnly: true, caliber: 'gas', value: 1,
    desc: '殭屍模式：一發把前方扇形 9 格內的殭屍全部震飛。彈匣只有 2 發，換彈很慢。',
    damage: 2500, pellets: 1, rpm: 60, auto: false, mag: 2, reload: 3.5,
    spread: 0, aimSpread: 0, recoil: 10, range: 9, noise: 40, speed: 1,
    cone: { range: 9, half: 28, push: 3 },
  },
  // 雷電槍：打中一隻之後電流跳到附近的（chain.jump 格內），一發最多 chain.max 隻，每跳一次 × chain.falloff
  zw_tesla: {
    name: '雷電槍', type: 'rifle', art: 'teslagun', rarity: 'legendary', noPool: true, zombieOnly: true, caliber: 'tesla', value: 1,
    desc: '殭屍模式：打中一隻之後電流跳到附近的殭屍，一發最多連 8 隻。',
    damage: 1500, pellets: 1, rpm: 60, auto: false, mag: 3, reload: 3,
    spread: 0.5, aimSpread: 0.3, recoil: 4, range: 22, noise: 35, speed: 1,
    chain: { range: 22, jump: 4.5, max: 8, falloff: 0.85 },
  },
  // ---------- 殭屍模式專用的一般槍（0.32）：牆上買得到兩把（釘槍、槓桿步槍），其他的從神秘箱抽 ----------
  // pierce：子彈打穿殭屍之後繼續飛，最多再打幾隻（每穿一隻傷害 × 0.8，見 combat.js 的 PIERCE）
  zw_nail: {
    name: '氣動釘槍', type: 'smg', art: 'nailgun', rarity: 'uncommon', noPool: true, zombieOnly: true, nail: true, caliber: 'nail', value: 1,
    desc: '殭屍模式：車庫裡修東西用的釘槍。聲音很小，一根釘子打穿一隻再釘下一隻。',
    damage: 22, pellets: 1, rpm: 600, auto: true, mag: 40, reload: 2.4,
    spread: 5, aimSpread: 2.2, recoil: 0.9, range: 20, noise: 14, speed: 40, pierce: 1,
  },
  zw_lever: {
    name: '槓桿步槍', type: 'rifle', art: 'leverrifle', rarity: 'rare', noPool: true, zombieOnly: true, lever: true, caliber: '762', value: 1,
    desc: '殭屍模式：老警衛留下來的槓桿步槍。一發很重，打穿兩隻還有力。',
    damage: 110, pellets: 1, rpm: 100, auto: false, mag: 10, reload: 3.2,
    spread: 4, aimSpread: 0.9, recoil: 4.5, range: 48, noise: 62, speed: 90, pierce: 2,
  },
  // ---------- 0.90 火車模式才有的槍（data/train.js 的 FOUND_GUNS；自己做的在 data/trainmelee.js 的 RECIPES） ----------
  train_lever: {
    name: '槓桿步槍', type: 'rifle', art: 'leverrifle', rarity: 'rare', noPool: true, zombieOnly: true, train: true, lever: true, caliber: '556', value: 1,
    desc: '火車模式：老獵人的槓桿步槍，改用 5.56。一發很重，打穿兩隻還有力（窗外排隊的殭屍一槍打穿 3 隻）。很大聲。',
    damage: 110, pellets: 1, rpm: 100, auto: false, mag: 10, reload: 3.2,
    spread: 4, aimSpread: 0.9, recoil: 4.5, range: 48, noise: 62, speed: 90, pierce: 2,
  },
  train_xbow: {
    name: '自製十字弩', type: 'bow', art: 'crossbow', rarity: 'uncommon', noPool: true, zombieOnly: true, train: true, crafted: true, caliber: 'bolt', value: 1,
    desc: '火車模式：自己做的：木板、鐵管、膠帶。比獵弩弱一點，一樣幾乎沒有聲音；射出去的箭大部分撿得回來。',
    damage: 55, pellets: 1, rpm: 40, auto: false, mag: 1, reload: 2.0,
    spread: 4, aimSpread: 0.6, recoil: 3, range: 34, noise: 4, speed: 30,
  },
  zw_drum: {
    name: '彈鼓霰彈槍', type: 'shotgun', art: 'drumshotgun', rarity: 'epic', noPool: true, zombieOnly: true, caliber: '12g', value: 1,
    desc: '殭屍模式：圓形彈鼓裝 20 發的全自動霰彈槍，扣住不放就是一整面鉛彈牆。',
    damage: 11, pellets: 8, rpm: 240, auto: true, mag: 20, reload: 3.8,
    spread: 11, aimSpread: 7, recoil: 4, range: 14, noise: 50, speed: 40,
  },
  zw_belt: {
    name: '彈鏈機槍', type: 'lmg', art: 'beltmg', rarity: 'legendary', noPool: true, zombieOnly: true, caliber: '762', value: 1,
    desc: '殭屍模式：一條彈鏈 100 發，子彈打穿一隻再打下一隻。很重，拿著走得慢，換彈要很久。',
    damage: 34, pellets: 1, rpm: 650, auto: true, mag: 100, reload: 7.5,
    spread: 8, aimSpread: 2.8, recoil: 1.6, range: 50, noise: 75, speed: 85, moveMul: 0.85, pierce: 1,
  },
  zw_dual: {
    name: '雙槍', type: 'pistol', art: 'dualpistol', rarity: 'rare', noPool: true, zombieOnly: true, caliber: '9mm', value: 1,
    desc: '殭屍模式：兩手各一把全自動手槍，扣住不放兩把輪流開火。',
    damage: 24, pellets: 1, rpm: 780, auto: true, mag: 40, reload: 2.2,
    spread: 7, aimSpread: 3.5, recoil: 1.4, range: 26, noise: 38, speed: 46,
  },
  zw_amr: {
    name: '反器材狙擊槍', type: 'sniper', art: 'amr', rarity: 'legendary', noPool: true, zombieOnly: true, caliber: '308', value: 1,
    desc: '殭屍模式：打裝甲車用的大口徑狙擊槍，一發打穿一整排（最多 6 隻），盔甲屍也擋不住。',
    damage: 280, pellets: 1, rpm: 45, auto: false, mag: 5, reload: 3.6,
    spread: 7, aimSpread: 0.2, recoil: 10, range: 70, noise: 90, speed: 150, moveMul: 0.9, pierce: 5, penBonus: 3,
  },
  // 榴彈發射器：射出去的是 40mm 榴彈（飛向準心，最遠 range 格），撞到人、牆或飛到準心就爆。
  //   blastRadius／damage：爆炸範圍和中心傷害（1.2 格內全額，和手榴彈一樣越遠越小）　direct：直接打中的人另外再吃的傷害
  //   arm：飛不到這麼遠就撞到東西的是啞彈（不會爆）　blastNoise：爆炸聲　敵人不會拿
  launcher_40: {
    name: '榴彈發射器', type: 'launcher', rarity: 'epic', noPool: true, launcher: true, caliber: '40mm', value: 8000, desc: '單發的 40mm 榴彈發射器。榴彈飛向準心，撞到人、牆就爆；太近（3 格內）不會爆。',
    damage: 100, pellets: 1, rpm: 40, auto: false, mag: 1, reload: 3.0,
    spread: 3, aimSpread: 1.2, recoil: 8, range: 28, noise: 45, speed: 30,
    blastRadius: 4.5, blastNoise: 80, arm: 3, direct: 40,
  },
};

// 近戰武器：無視護甲（頭盔也不算），不會爆頭，揮砍聲很小。最爛的小刀 3 下砍死一個人（生命 100）。
// damage：每下傷害　windup：揮下去之前的準備時間（秒，看得到、躲得掉）　recover：揮完到能再揮的時間
// reach：攻擊距離（格，從身體邊緣往外算）　arc：揮砍的角度範圍（度）　bleed：砍中時造成流血的機率
// noise：揮砍聲可聽半徑（格）　type：外觀　special：箱子裡搜不到，只有特定敵人身上有（祭刀是霧神祠 Boss 的掉落）
export const MELEE = {
  melee_knife: {
    name: '生鏽小刀', type: 'knife', rarity: 'common', value: 120, desc: '刀刃缺了好幾個口，起碼很安靜。',
    damage: 34, windup: 0.12, recover: 0.33, reach: 0.7, arc: 80, bleed: 0.45, noise: 3,
  },
  melee_machete: {
    name: '柴刀', type: 'machete', rarity: 'uncommon', value: 650, desc: '山上的人拿來開路用的。',
    damage: 40, windup: 0.16, recover: 0.42, reach: 0.9, arc: 95, bleed: 0.55, noise: 4,
  },
  // 1.49.1 獵刀、武士刀：noPool（另外擲，見 data/loot.js 的 FIND_LOOT、FIND_SITE），原本箱子裡的東西不變
  melee_hunting: {
    name: '獵刀', type: 'hunting', rarity: 'rare', value: 1600, noPool: true, desc: '獵人剝皮用的，磨得很利，背面有個放血的鉤子。比柴刀短，但揮得快，砍到的人很容易流血。',
    damage: 42, windup: 0.12, recover: 0.33, reach: 0.8, arc: 85, bleed: 0.65, noise: 3,
  },
  melee_axe: {
    name: '消防斧', type: 'axe', rarity: 'rare', value: 1900, desc: '很重，揮得慢，但兩下就夠了。',
    damage: 50, windup: 0.3, recover: 0.6, reach: 1.1, arc: 100, bleed: 0.35, noise: 6,
  },
  melee_wrench: {
    name: '巨型管鉗', type: 'wrench', rarity: 'epic', value: 4800, special: true, desc: '下水道工人留下的大管鉗（0.59，只有下水道有）。比消防斧還重，一下 70，揮得慢；砸下去很少流血。',
    damage: 70, windup: 0.38, recover: 0.7, reach: 1.1, arc: 110, bleed: 0.25, noise: 5,
  },
  melee_katana: {
    name: '武士刀', type: 'katana', rarity: 'epic', value: 5200, noPool: true, desc: '有人掛在牆上當擺飾的，結果是真的開過鋒。砍得最遠、範圍也大，兩下就夠了；揮完要一點時間收回來。',
    damage: 55, windup: 0.2, recover: 0.5, reach: 1.3, arc: 130, bleed: 0.5, noise: 4,
  },
  melee_ritual: {
    name: '霧神祠的祭刀', type: 'ritual', rarity: 'legendary', value: 9500, special: true, desc: '刀身上有擦不掉的水氣。又快又利。',
    damage: 50, windup: 0.13, recover: 0.36, reach: 1.1, arc: 100, bleed: 0.7, noise: 3,
  },
  // ---------- 0.89 火車模式才有的近戰武器（data/trainmelee.js）：外面搜到的、自己在工作台做的（crafted） ----------
  //   cleave：一下最多打幾隻（揮砍範圍內最近的幾隻）　knock：把殭屍打退幾格（會打斷拆窗、爬窗）　stun：打中的殭屍停住幾秒（不能拆窗、不能咬；Boss 不會）
  //   burn：打中讓殭屍著火的機率　light：晚上照亮身邊（火把）
  melee_bat: { name: '球棒', type: 'bat', rarity: 'uncommon', train: true, noPool: true, zombieOnly: true, value: 1, desc: '村子裡找得到的木球棒。打得比較遠，打中會把殭屍打退一點。', damage: 38, windup: 0.15, recover: 0.4, reach: 1.0, arc: 110, bleed: 0.1, noise: 5, knock: 0.8 },
  melee_shovel: { name: '鐵鏟', type: 'shovel', rarity: 'uncommon', train: true, noPool: true, zombieOnly: true, value: 1, desc: '鏟煤、挖土用的大鐵鏟。揮得很寬，一下打得到 2 隻。', damage: 40, windup: 0.2, recover: 0.5, reach: 1.2, arc: 130, bleed: 0.3, noise: 5, cleave: 2 },
  melee_crowbar: { name: '撬棍', type: 'crowbar', rarity: 'uncommon', train: true, noPool: true, zombieOnly: true, value: 1, desc: '撬箱子、撬門的鐵撬棍。揮得快，打中會把殭屍打退一點。', damage: 42, windup: 0.13, recover: 0.37, reach: 0.9, arc: 85, bleed: 0.3, noise: 4, knock: 0.4 },
  melee_pickaxe: { name: '十字鎬', type: 'pickaxe', rarity: 'rare', train: true, noPool: true, zombieOnly: true, value: 1, desc: '挖煤用的十字鎬。揮得窄、揮得慢，但一下很痛。', damage: 64, windup: 0.3, recover: 0.7, reach: 1.1, arc: 70, bleed: 0.4, noise: 6 },
  melee_sledge: { name: '大錘', type: 'sledge', rarity: 'epic', train: true, noPool: true, zombieOnly: true, value: 1, desc: '敲鐵軌用的大鐵錘。很慢，但一下打 3 隻，還會把殭屍打飛。', damage: 80, windup: 0.4, recover: 0.85, reach: 1.2, arc: 120, bleed: 0.1, noise: 7, cleave: 3, knock: 1.5 },
  melee_nailbat: { name: '釘板棍', type: 'nailbat', rarity: 'uncommon', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：木板釘上一排釘子。便宜，打中會把殭屍打退一點。', damage: 38, windup: 0.15, recover: 0.4, reach: 1.0, arc: 110, bleed: 0.5, noise: 5, knock: 0.6 },
  melee_spear: { name: '自製長矛', type: 'spear', rarity: 'uncommon', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：小刀用膠帶綁在木棍上。戳得很遠（2 格），可以站離窗戶兩格戳外面的殭屍；揮得很窄。', damage: 36, windup: 0.14, recover: 0.36, reach: 2.0, arc: 30, bleed: 0.4, noise: 3 },
  melee_pipespear: { name: '鐵管長矛', type: 'pipespear', rarity: 'rare', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：鋸片磨尖綁在鐵管上。戳得很遠（2 格），一下戳穿 2 隻。', damage: 44, windup: 0.15, recover: 0.4, reach: 2.0, arc: 30, bleed: 0.4, noise: 4, cleave: 2 },
  melee_flail: { name: '鏈條連枷', type: 'flail', rarity: 'rare', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：鐵管一頭綁上鏈條。幾乎繞一圈，一下打 4 隻（被圍住的時候用）。', damage: 34, windup: 0.25, recover: 0.5, reach: 1.5, arc: 200, bleed: 0.2, noise: 6, cleave: 4 },
  melee_sawaxe: { name: '鋸片斧', type: 'sawaxe', rarity: 'epic', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：消防斧的斧頭換成兩片鋸片。比消防斧痛，一下打 2 隻。', damage: 60, windup: 0.28, recover: 0.57, reach: 1.1, arc: 105, bleed: 0.6, noise: 6, cleave: 2 },
  melee_spikehammer: { name: '道釘大錘', type: 'spikehammer', rarity: 'epic', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：鐵管頭上焊一團道釘。很慢，一下打 3 隻、把殭屍打飛，打中的殭屍停住 1 秒。', damage: 80, windup: 0.38, recover: 0.82, reach: 1.2, arc: 120, bleed: 0.1, noise: 7, cleave: 3, knock: 1.5, stun: 1 },
  melee_baton: { name: '電擊棍', type: 'baton', rarity: 'rare', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：鐵管接上電池。不太痛，但打中的殭屍會麻 2 秒（不能拆窗、不能咬）。', damage: 28, windup: 0.13, recover: 0.37, reach: 0.9, arc: 90, bleed: 0, noise: 4, stun: 2 },
  melee_torch: { name: '火把', type: 'torch', rarity: 'uncommon', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：木棍綁上浸了油的布。打中的殭屍會著火（燒 3 秒）；晚上拿在手上照亮身邊。', damage: 30, windup: 0.14, recover: 0.36, reach: 0.9, arc: 95, bleed: 0, noise: 3, burn: 1, light: true },
  melee_sawknife: { name: '鋸片刀', type: 'sawknife', rarity: 'uncommon', crafted: true, train: true, noPool: true, zombieOnly: true, value: 1, desc: '自己做的：半片鋸片用膠帶綁在木柄上。便宜、揮得很快，詞條有 2 格。', damage: 38, windup: 0.12, recover: 0.34, reach: 0.85, arc: 95, bleed: 0.5, noise: 3 }, // 1.49.1
};

// 護甲、頭盔、背包。cls：護甲等級　dur：耐久　slots：背包增加的格數
export const GEAR = {
  // 1.9.0 火車模式的背心（只加格子，不擋子彈：耐久 0，打中的時候跳過）
  vest_work: { name: '工作背心', cat: 'armor', rarity: 'uncommon', cls: 0, dur: 0, pouch: 3, value: 200, noPool: true, zombieOnly: true, desc: '口袋很多的帆布背心：背包 +3 格。不擋子彈。' },
  vest_tactical: { name: '戰術背心', cat: 'armor', rarity: 'rare', cls: 0, dur: 0, pouch: 5, value: 800, noPool: true, zombieOnly: true, desc: '一排一排的彈匣袋、雜物袋：背包 +5 格。不擋子彈。' },
  armor_cloth: { name: '布質防刺背心', cat: 'armor', rarity: 'common', cls: 1, dur: 30, pouch: 1, value: 250, desc: '擋得住刀，擋不太住子彈。前面有 1 個小口袋。' },
  armor_police: { name: '警用防彈衣', cat: 'armor', rarity: 'uncommon', cls: 2, dur: 50, pouch: 2, value: 900, desc: '擋得住手槍彈。有 2 個插袋。' },
  armor_military: { name: '軍用防彈衣', cat: 'armor', rarity: 'rare', cls: 3, dur: 60, pouch: 2, value: 2600, desc: '插板式，擋得住步槍彈。有 2 個插袋。' },
  armor_heavy: { name: '重型防彈衣', cat: 'armor', rarity: 'epic', cls: 4, dur: 80, pouch: 3, value: 5200, desc: '很重，移動速度降低 8%。有 3 個插袋。', speedMul: 0.92 },
  armor_assault: { name: '突擊插板背心', cat: 'armor', rarity: 'epic', cls: 5, dur: 90, pouch: 3, value: 8800, desc: '陶瓷插板，擋得住大部分穿甲彈。移動速度降低 10%。有 3 個插袋。', speedMul: 0.9 },
  armor_juggernaut: { name: '重裝護甲', cat: 'armor', rarity: 'legendary', cls: 6, dur: 110, pouch: 4, value: 16000, desc: '幾乎刀槍不入，但走起來像在拖一台冰箱。移動速度降低 18%。有 4 個插袋。', speedMul: 0.82 },
  helmet_hard: { name: '工地安全帽', cat: 'helmet', rarity: 'common', cls: 1, dur: 20, value: 150, desc: '聊勝於無。' },
  helmet_police: { name: '警用頭盔', cat: 'helmet', rarity: 'uncommon', cls: 2, dur: 30, value: 700, desc: '擋得住手槍彈。' },
  helmet_military: { name: '軍用頭盔', cat: 'helmet', rarity: 'rare', cls: 3, dur: 40, value: 2200, desc: '能擋下不少爆頭。' },
  helmet_visor: { name: '防彈面罩頭盔', cat: 'helmet', rarity: 'epic', cls: 4, dur: 55, value: 5600, desc: '連臉都包住了。' },
  bag_small: { name: '小背包', cat: 'backpack', rarity: 'common', slots: 6, value: 300, desc: '背包格數 +6。' },
  bag_hiking: { name: '登山背包', cat: 'backpack', rarity: 'uncommon', slots: 10, value: 900, desc: '背包格數 +10。' },
  bag_military: { name: '軍用背包', cat: 'backpack', rarity: 'rare', slots: 14, value: 2400, desc: '背包格數 +14。' },
  bag_gold: { name: '金色戰術背包', cat: 'backpack', rarity: 'legendary', slots: 18, value: 15000, noPool: true, desc: '背包格數 +18。特種部隊的大背包（0.60）：Boss 身上、保險箱裡偶爾有，下水道的保險箱比較多。' },
};

// 醫療品。use：使用秒數　heal：立即回血　regen/regenTime：在幾秒內慢慢回多少血　stopBleed：止血
// boost：提神（time 秒內 free 奔跑不耗體力、regen 體力回復倍率）　stamina：立刻回滿體力　fixBone：治好骨折。H 鍵快速治療不會挑提神的東西、針劑
// noPool：不參加箱子的類別抽籤（另外擲，見 data/loot.js 的 EXTRA_GEAR、NEEDLE_*），原本的掉落率不變
export const MEDS = {
  med_bandage: { name: '繃帶', rarity: 'common', stack: 5, use: 2, regen: 15, regenTime: 10, stopBleed: true, value: 60, desc: '止血，10 秒內慢慢回復 15 生命。' },
  med_firstaid: { name: '急救包', rarity: 'uncommon', stack: 2, use: 3, heal: 35, stopBleed: true, value: 450, desc: '止血並回復 35 生命。' },
  med_military: { name: '軍用醫療包', rarity: 'rare', stack: 2, use: 4, heal: 70, stopBleed: true, value: 1400, desc: '止血並回復 70 生命。' },
  med_surgery: { name: '手術包', rarity: 'epic', stack: 1, use: 7, heal: 100, stopBleed: true, value: 3200, desc: '完全回復，但要花很久。' },
  med_splint: { name: '夾板', rarity: 'common', stack: 3, use: 4, fixBone: true, noPool: true, value: 120, desc: '把骨折的手腳固定好（腳、手一次都治好）。商人一定有賣，醫療櫃也常常有。' },
  // 0.79 火車模式：生活車廂的工作台用乾淨的布做的。capHp：回血最多回到這麼多（本來就比較多就不回）
  med_bandage_rough: { name: '簡易繃帶', rarity: 'common', stack: 5, use: 2, regen: 15, regenTime: 10, stopBleed: true, capHp: 50, noPool: true, value: 20, desc: '用乾淨的布撕成條做的。止血，慢慢回血，但最多回到 50 生命。火車模式的工作台做得出來。' },
  // ---------- 提神 ----------
  med_energy: { name: '能量飲料', rarity: 'uncommon', stack: 3, use: 2.5, stamina: true, boost: { time: 60, regen: 1.6 }, value: 220, desc: '體力馬上回滿，60 秒內體力回復快 60%。' },
  // ---------- 針劑（0.48，取代止痛藥、止血帶）：打一針 0.5 秒（照常走路，開槍會中斷），一段時間的效果，結束後有副作用（src/sim/stims.js） ----------
  // stim：效果 { time 秒, regen 每秒回血, noBleed 馬上止血、不會流血, bone 骨折沒有影響, free 跑不會累, undying 生命不會低於 1,
  //              dmg 受到的傷害、speed 移動速度、spread 開槍散佈、reload 換彈時間 的倍率 }
  // side：效果結束後的副作用 { time 秒, name 叫什麼, 倍率同上（view 看得到的範圍、staminaRegen 體力回復、staminaMax 體力上限）, maxHp 這一局剩下的時間生命上限少多少 }
  // heal、stamina：打下去馬上回血、體力回滿。都是 noPool（另外擲：傭兵、Boss 身上，醫療櫃、保險箱；見 data/loot.js 的 NEEDLE_*）
  med_regen: { name: '再生針', rarity: 'uncommon', stack: 3, use: 0.5, noPool: true, stim: { time: 60, regen: 1, noBleed: true }, side: { time: 30, name: '體力回得慢', staminaRegen: 0.5 }, value: 600, desc: '打下去馬上止血，接下來一分鐘慢慢回血、不會再流血。打架的時候也來得及打。' },
  med_morphine: { name: '鎮痛針', rarity: 'uncommon', stack: 3, use: 0.5, noPool: true, stim: { time: 90, bone: true, dmg: 0.9 }, side: { time: 45, name: '手抖', spread: 1.25 }, value: 550, desc: '感覺不到痛：骨折了也照樣跑、照樣開槍，挨打也沒那麼痛。藥效過了手會抖一陣子。' },
  med_adrenaline: { name: '腎上腺素', rarity: 'rare', stack: 2, use: 0.5, noPool: true, heal: 20, stamina: true, stim: { time: 20, free: true, speed: 1.1 }, side: { time: 30, name: '虛脫', staminaMax: 0.5 }, value: 950, desc: '打下去回一點血、體力回滿，接下來怎麼跑都不會累，還跑得比較快。藥效過了整個人虛脫。' },
  med_guard: { name: '護體針', rarity: 'rare', stack: 2, use: 0.5, noPool: true, stim: { time: 15, dmg: 0.65 }, side: { time: 40, name: '腿軟', speed: 0.85 }, value: 1800, desc: '硬拼的時候打：短短 15 秒挨打少痛三成多。藥效過了腿軟，走不快。' },
  med_focus: { name: '專注針', rarity: 'rare', stack: 2, use: 0.5, noPool: true, stim: { time: 30, spread: 0.7, reload: 0.75 }, side: { time: 45, name: '視野變窄', view: 0.75 }, value: 1600, desc: '心跳變慢、手很穩：開槍比較準、換彈比較快。藥效過了眼前一圈發黑，看得到的範圍變小。' },
  med_undying: { name: '續命針', rarity: 'epic', stack: 1, use: 0.5, noPool: true, stim: { time: 30, undying: true, noBleed: true }, side: { time: 60, name: '元氣大傷', speed: 0.9, maxHp: 30 }, value: 5000, desc: '最後的王牌：30 秒內怎麼打都死不了（生命最少留 1）。代價很大：這一局剩下的時間生命上限少 30。主要從 Boss 身上拿到。' },
};

// 投擲物：G 破片手榴彈、F 煙霧彈、V 閃光彈、X 汽油彈（丟向滑鼠的位置，最遠 14 格，碰到牆、樹會停下來）。
// fuse：丟出去幾秒後爆炸／冒煙　radius：範圍（格）　damage：爆炸中心的傷害（越遠越小；汽油彈是每秒）　pen：破片的穿甲等級
// noise：爆炸聲可聽半徑　duration：煙霧、火持續幾秒　blind：閃光彈最多讓人看不到幾秒　impact：落地就引燃（不等引信）
export const THROWABLES = {
  throw_smoke: { name: '煙霧彈', kind: 'smoke', rarity: 'uncommon', stack: 3, fuse: 1.5, radius: 4.5, duration: 25, value: 350, desc: '冒出一大團煙，誰都看不穿（子彈打得過去）。用來掩護撤離、衝過空地。' },
  throw_frag: { name: '破片手榴彈', kind: 'frag', rarity: 'rare', stack: 3, fuse: 3, radius: 6, damage: 110, pen: 3, noise: 75, value: 800, desc: '丟出去 3 秒後爆炸。躲在牆後面、沙包後面的炸不到。很大聲。' },
  throw_flash: { name: '閃光彈', kind: 'flash', rarity: 'uncommon', stack: 3, fuse: 1.6, radius: 9, blind: 4.5, noise: 60, noPool: true, value: 450, desc: '丟出去 1.6 秒後一陣強光。看得到它的人（自己也是）會好幾秒什麼都看不到，背對著比較輕。' },
  throw_decoy: { name: '誘餌娃娃', kind: 'decoy', rarity: 'legendary', stack: 3, fuse: 6, radius: 5, damage: 120, pen: 3, noise: 60, noPool: true, zombieOnly: true, value: 1, desc: '殭屍模式：丟出去之後一直放音樂，附近的殭屍都會跑過去圍著它，6 秒後爆炸。按 Z 丟。' },
  // 1.32.1 火車模式的工作台做的（使用者 2026-11-26）：噪音罐（Z，跟誘餌娃娃同一個鍵，lure：不會爆，一直響把殭屍引過去）、土製炸彈（G，跟手榴彈同一個鍵）
  throw_noise: { name: '噪音罐', kind: 'decoy', lure: true, rarity: 'common', stack: 3, fuse: 8, radius: 0, damage: 0, noise: 22, noPool: true, zombieOnly: true, train: true, value: 10, desc: '鐵罐裡塞了一個上好發條的鬧鐘。火車模式：按 Z 丟出去，落地之後一直響 8 秒，附近的殭屍（看不到人、靠聽的也會）都跑過去圍著它，不會爆炸。用來引開屍群、讓隊友脫身。' },
  throw_pipebomb: { name: '土製炸彈', kind: 'frag', rarity: 'uncommon', stack: 2, fuse: 2.5, radius: 5, damage: 170, pen: 2, noise: 85, noPool: true, zombieOnly: true, train: true, value: 10, desc: '鐵管塞滿火藥和釘子。火車模式：按 G 丟（跟手榴彈同一個鍵），2.5 秒後爆炸，一般的殭屍炸得死；牆後面的炸不到。工作台要有工作車廂才做得出來。' },
  throw_molotov: { name: '汽油彈', kind: 'molotov', rarity: 'uncommon', stack: 2, fuse: 6, impact: true, radius: 2.5, duration: 8, damage: 12, noise: 25, noPool: true, value: 420, desc: '落地就燒起來，燒 8 秒。站在火裡每秒受傷（護甲擋不住）。掉在水裡就熄了。' },
};

// 1.32.1 火車模式的工具（工作台做的；使用者 2026-11-26）：在背包點一下用（跟醫療品一樣要花 use 秒，開槍、揮刀會打斷）
//   tool：trap 放在腳下的釘板（sim/traintools.js）、brace 釘在面前那一扇窗（殭屍拆這扇要兩倍時間，撐到離開這一站）、
//         patch 站在鍋爐旁邊補鍋爐、passguard 給旁邊的乘客穿（被咬扣一半）、armguard 放在背包裡就有效（被咬、被抓少扣兩成，不用點）
export const TTOOLS = {
  train_nailtrap: { name: '釘板陷阱', tool: 'trap', rarity: 'common', stack: 3, use: 1.2, icon: 'nailtrap', noPool: true, zombieOnly: true, value: 10, desc: '木板上釘滿長釘。火車模式：在背包點一下放在腳下（車廂裡、車外都可以），殭屍踩到受傷、走得慢；踩幾次就壞了。放在窗戶裡面，爬進來的就踩到。' },
  train_brace: { name: '臨時加固板', tool: 'brace', rarity: 'common', stack: 2, use: 2, icon: 'brace', noPool: true, zombieOnly: true, value: 10, desc: '一片鐵板和幾根長釘。火車模式：對著一扇窗（車廂裡面）在背包點一下釘上去，殭屍拆這扇窗的木板要兩倍時間，撐到離開這一站。' },
  train_patch: { name: '鍋爐修補片', tool: 'patch', rarity: 'common', stack: 3, use: 1.5, icon: 'patch', noPool: true, zombieOnly: true, value: 10, desc: '鐵片和一圈鐵絲。火車模式：站在鍋爐旁邊在背包點一下，鍋爐馬上 +60（不用一直按住 E）。' },
  train_passguard: { name: '乘客的防咬護具', tool: 'passguard', rarity: 'uncommon', stack: 2, use: 1.5, icon: 'passguard', noPool: true, zombieOnly: true, value: 10, desc: '厚布和膠帶纏成的護臂、護頸。火車模式：站在車上的乘客旁邊在背包點一下幫他穿上，他被殭屍咬只扣一半（穿到他下車）。工作台要有工作車廂才做得出來。' },
  // 1.48.0 陷阱（sim/traintraps.js）
  train_wire: { name: '通電鐵網', tool: 'wire', rarity: 'uncommon', stack: 2, use: 2, icon: 'wire', noPool: true, zombieOnly: true, value: 10, desc: '一捲鐵絲網接著電池。火車模式：對著一扇窗（車廂裡面）在背包點一下裝在窗外，正在拆這扇窗的殭屍每 1.5 秒被電一下、停一下（電 24 下就壞；浸水屍電兩倍、掛發電車廂更痛）。跟著火車走。工作台做的。' },
  train_cheval: { name: '拒馬', tool: 'cheval', rarity: 'common', stack: 2, use: 1.5, icon: 'cheval', noPool: true, zombieOnly: true, value: 10, desc: '木頭交叉釘成、綁著道釘的架子。火車模式：在背包點一下放在腳下，殭屍擠過去走得很慢、一直被刺（擠久了就壞）。車上的跟著火車走。工作台做的。' },
  train_mine: { name: '詭雷', tool: 'mine', rarity: 'uncommon', stack: 2, use: 1.2, icon: 'mine', noPool: true, zombieOnly: true, value: 10, desc: '絆線、電池和一罐釘子火藥。火車模式：在背包點一下放在腳下，殭屍靠近就爆（炸不到人；被炸到也會跟著爆）。工作台做的。' },
  train_barrel: { name: '油桶', tool: 'barrel', rarity: 'common', stack: 1, use: 1, icon: 'barrel', noPool: true, zombieOnly: true, value: 10, desc: '裝滿油的鐵桶。火車模式：在背包點一下放在腳下，殭屍撞倒、被炸到就破，地上燒一大片火 10 秒（燒不到人）。工作台做的。' },
  train_armguard: { name: '鐵皮護臂', tool: 'armguard', rarity: 'uncommon', stack: 1, icon: 'armguard', noPool: true, zombieOnly: true, value: 10, desc: '鐵皮綁在前臂上。火車模式：放在背包裡就有效（不用點），被殭屍咬、抓少扣兩成（帶幾個都一樣）。工作台要有工作車廂才做得出來。' },
};

// 修理工具：修防彈衣或頭盔的耐久。跟醫療品一樣要花時間使用，會被開槍、揮砍打斷。
// 野外修補不完美：每修一次，最大耐久會少掉修補量的 10%（安全屋的工作檯修理不會，但要花錢和素材）
// target：修哪一種　amount：回復多少耐久　use：使用秒數
export const REPAIR = {
  repair_armor: { name: '防彈衣修補片', target: 'armor', rarity: 'uncommon', stack: 3, amount: 20, use: 6, value: 700, desc: '把防彈衣上的破洞補起來。' },
  repair_helmet: { name: '頭盔修補組', target: 'helmet', rarity: 'uncommon', stack: 3, amount: 12, use: 5, value: 550, desc: '用樹脂填補頭盔的裂痕。' },
  repair_armor_mil: { name: '軍用護甲維修組', target: 'armor', rarity: 'rare', stack: 2, amount: 50, use: 9, value: 2200, desc: '連碎掉的插板都換得了。' },
  repair_helmet_mil: { name: '軍用頭盔維修組', target: 'helmet', rarity: 'epic', stack: 1, amount: 35, use: 8, value: 2600, desc: '軍方的整套頭盔維修工具。' },
};
export const REPAIR_MAX_LOSS = 0.1; // 野外修補：最大耐久減少修補量的幾成

// 貴重品：專門帶出去賣錢。icon 是圖示的形狀
export const VALUABLES = {
  loot_coins: { name: '舊硬幣', rarity: 'common', stack: 10, value: 25, icon: 'coins', desc: '已經不能用的舊版硬幣，有人收藏。' },
  loot_can: { name: '罐頭', rarity: 'common', stack: 5, value: 40, icon: 'can', desc: '過期了，但商人還是會收。' },
  loot_cigs: { name: '香菸', rarity: 'common', stack: 5, value: 45, icon: 'cigs', desc: '在這裡比錢還好用。' },
  loot_lighter: { name: '打火機', rarity: 'common', stack: 5, value: 70, icon: 'lighter', desc: '還打得著。' },
  loot_liquor: { name: '高粱酒', rarity: 'uncommon', stack: 3, value: 220, icon: 'bottle', desc: '五十八度。' },
  loot_spoon: { name: '銀湯匙', rarity: 'uncommon', stack: 3, value: 260, icon: 'spoon', desc: '背面刻著某戶人家的姓。' },
  loot_record: { name: '黑膠唱片', rarity: 'uncommon', stack: 2, value: 320, icon: 'record', desc: '老歌。封套上的歌手早就不在了。' },
  loot_stamps: { name: '郵票冊', rarity: 'uncommon', stack: 1, value: 380, icon: 'stamps', desc: '有幾張看起來很值錢。' },
  loot_pocketwatch: { name: '懷錶', rarity: 'uncommon', stack: 2, value: 450, icon: 'watch', desc: '指針停在三點十七分。' },
  loot_camera: { name: '舊相機', rarity: 'rare', stack: 1, value: 900, icon: 'camera', desc: '底片還在裡面。' },
  loot_medal: { name: '銀製獎章', rarity: 'rare', stack: 2, value: 950, icon: 'medal', desc: '某場比賽的冠軍。' },
  loot_ring: { name: '金戒指', rarity: 'rare', stack: 3, value: 1200, icon: 'ring', desc: '內側刻著看不懂的字。' },
  loot_bracelet: { name: '翡翠手鐲', rarity: 'rare', stack: 1, value: 1500, icon: 'bracelet', desc: '水頭很好。' },
  loot_drive: { name: '加密硬碟', rarity: 'epic', stack: 1, value: 2800, icon: 'drive', desc: '有人願意花大錢買裡面的資料。' },
  loot_diamond: { name: '鑽石戒指', rarity: 'epic', stack: 1, value: 3600, icon: 'diamond', desc: '是真的鑽石。' },
  loot_goldbar: { name: '金條', rarity: 'epic', stack: 2, value: 4000, icon: 'goldbar', desc: '沉甸甸的。' },
  loot_vase: { name: '古董瓷瓶', rarity: 'epic', stack: 1, value: 5200, icon: 'vase', desc: '居然沒有破。' },
  loot_jade: { name: '奇怪的玉珮', rarity: 'legendary', stack: 1, value: 9000, icon: 'jade', desc: '摸起來冰冰的。拿著它的時候，霧好像變濃了。' },
  loot_lamp: { name: '礦工頭燈', rarity: 'uncommon', stack: 2, value: 280, icon: 'lamp', desc: '燈泡還是好的。' },
  loot_goldore: { name: '金礦石', rarity: 'rare', stack: 3, value: 1100, icon: 'ore', desc: '石頭裡有一條一條亮亮的金色。' },
  loot_bearbile: { name: '熊膽', rarity: 'legendary', stack: 1, value: 11000, icon: 'bile', special: true, desc: '從巨熊身上取下來的。黑市裡有人出高價。' },
  loot_ingot: { name: '金元寶', rarity: 'legendary', stack: 1, value: 12000, icon: 'ingot', desc: '不知道是誰埋在這裡的。' },
  // 0.25 的新貴重品：noPool（不參加箱子的抽籤，原本的掉落不變），從 loot.js 的 FIND_LOOT／FIND_SITE／FIND_DROPS 拿
  loot_phone: { name: '手機', rarity: 'uncommon', stack: 2, value: 400, icon: 'phone', noPool: true, desc: '螢幕裂了，但還開得了機。' },
  loot_laptop: { name: '筆電', rarity: 'rare', stack: 2, value: 1400, icon: 'laptop', noPool: true, desc: '電池沒電了。裡面的資料可能比電腦本身值錢。' },
  loot_luxwatch: { name: '名錶', rarity: 'epic', stack: 1, value: 3200, icon: 'luxwatch', noPool: true, desc: '瑞士機芯，還在走。' },
  loot_jewelry: { name: '珠寶', rarity: 'epic', stack: 1, value: 4500, icon: 'jewelry', noPool: true, desc: '一整盒項鍊和耳環，絨布盒子都褪色了。' },
  loot_art: { name: '藝術品', rarity: 'legendary', stack: 1, value: 10000, icon: 'painting', noPool: true, desc: '一幅捲起來的油畫，畫的是起霧之前的林場。' },
};

// 素材：可以賣錢，也是工作檯修理、改造詞條、升級安全屋的材料
// special：箱子裡搜不到，只有特定敵人身上有（敵人的掉落在 data/enemies.js）
// noPool：不參加箱子的類別抽籤（其他素材的掉落率不變），只從 loot.js 的 EXTRA_LOOT／SITE_LOOT／EXTRA_DROPS（0.25 的新東西是 FIND_LOOT／FIND_SITE／FIND_DROPS）拿得到
export const MATERIALS = {
  loot_screws: { name: '螺絲零件', rarity: 'common', stack: 10, value: 30, icon: 'screws', desc: '一把生鏽的螺絲。工作檯修理、升級安全屋會用到。' },
  loot_tape: { name: '膠帶', rarity: 'common', stack: 5, value: 50, icon: 'tape', desc: '什麼都能修。工作檯修理、升級安全屋會用到。' },
  loot_battery: { name: '電池', rarity: 'common', stack: 5, value: 60, icon: 'battery', desc: '不知道還有沒有電。升級安全屋會用到。' },
  loot_radio: { name: '電子零件', rarity: 'uncommon', stack: 3, value: 300, icon: 'radio', desc: '從舊收音機拆下來的。改造詞條、升級安全屋會用到。' },
  loot_hide: { name: '野狗的毛皮', rarity: 'uncommon', stack: 4, value: 180, icon: 'hide', special: true, desc: '打倒野狗剝下來的。升級安全屋會用到。' },
  loot_bearpelt: { name: '巨熊的毛皮', rarity: 'epic', stack: 1, value: 6000, icon: 'hide', special: true, desc: '又厚又重的熊皮。很值錢。' },
  loot_powder: { name: '火藥', rarity: 'common', stack: 10, value: 40, icon: 'powder', noPool: true, desc: '一罐無煙火藥。安全屋工作檯的「做子彈」要用（要先蓋裝彈台）。木箱、武器箱偶爾有，炸藥庫、火藥庫裡最多。' },
  loot_core: { name: '碳化鎢彈芯', rarity: 'rare', stack: 5, value: 400, icon: 'core', noPool: true, desc: '一小盒碳化鎢彈芯，做高穿甲彈一定要用（裝彈台 3 級）。傭兵身上偶爾有，祠主、工頭一定有，炸藥庫、火藥庫內室的武器箱也可能有。' },
  // 0.39：做醫療品的素材（工作檯的「做醫療品」分頁，要先蓋醫療站）。noPool：另外擲（loot.js 的 MED_LOOT／MED_SITE／MED_DROPS），原本的掉落不變
  // 0.79 火車模式的搜刮站才有：帶回火車上（走進車廂）就變成全隊的燃料、木板
  train_coal: { name: '煤袋', rarity: 'common', stack: 1, value: 10, icon: 'coal', noPool: true, desc: '一袋煤。火車模式：帶回火車上就變成全隊的燃料 +1（很佔位置，一袋一格）。' },
  train_parts: { name: '一袋零件', rarity: 'common', stack: 3, value: 10, icon: 'parts', noPool: true, desc: '螺絲、彈簧、齒輪。火車模式：帶回火車上就變成全隊的零件 +8（第二段 +10、第三段 +11；蓋砲塔、升級、修理用）。三袋疊成一格。' }, // 1.14.0 使用者：疊 3 個
  train_shell: { name: '砲彈箱', rarity: 'uncommon', stack: 1, value: 40, icon: 'tshell', noPool: true, desc: '一箱榴彈塔、迫擊砲用的砲彈（12 顆）。火車模式：帶回車上就放進全隊的庫存（1.44.0）。' },
  train_tammo: { name: '砲塔彈藥箱', rarity: 'uncommon', stack: 1, value: 30, icon: 'tammo', noPool: true, desc: '一箱砲塔用的子彈（60 發）。火車模式：帶回火車上就放進全隊的庫存，站在砲塔旁邊按 E 裝進去（砲塔裡最多裝 120 發；升到 Lv5 的砲塔打完一箱會自己裝下一箱）。' }, // 1.15.0 改正：1.12.0 之後一箱 60 發
  train_steel: { name: '鐵板', rarity: 'uncommon', stack: 2, value: 20, icon: 'steel', noPool: true, desc: '一片厚鐵板。火車模式：帶回火車上就變成全隊的鐵板 +1（機廠把鐵網窗升成鋼板窗要 2 片）。兩片疊成一格。' }, // 1.25.0
  train_planks: { name: '一捆木板', rarity: 'common', stack: 1, value: 10, icon: 'planks', noPool: true, desc: '拆下來的木板。火車模式：帶回火車上就變成全隊的木板 +2（一捆一格）。' },
  // 0.89 火車模式的材料：帶回火車上（走進車廂）就放進全隊的材料庫，工作台做武器用（data/trainmelee.js）
  train_nail: { name: '一包釘子', rarity: 'common', stack: 5, value: 10, icon: 'screws', noPool: true, desc: '一包生鏽的長釘。火車模式：帶回火車上就放進全隊的材料庫（工作台做釘板棍、道釘大錘…）。' },
  train_tape: { name: '一捲膠帶', rarity: 'common', stack: 5, value: 10, icon: 'tape', noPool: true, desc: '一捲布膠帶。火車模式：帶回火車上就放進全隊的材料庫（綁長矛、電擊棍）。' },
  train_pipe: { name: '鐵管', rarity: 'common', stack: 3, value: 10, icon: 'pipe', noPool: true, desc: '一截水管。火車模式：帶回火車上就放進全隊的材料庫（很多武器的柄都要用）。' },
  train_chain: { name: '鏈條', rarity: 'common', stack: 3, value: 10, icon: 'chain', noPool: true, desc: '一段生鏽的鐵鏈。火車模式：帶回火車上就放進全隊的材料庫（做鏈條連枷）。' },
  train_blade: { name: '鋸片', rarity: 'uncommon', stack: 3, value: 10, icon: 'blade', noPool: true, desc: '圓鋸的鋸片。火車模式：帶回火車上就放進全隊的材料庫（做鐵管長矛、鋸片斧）。' },
  train_battery: { name: '一組電池', rarity: 'uncommon', stack: 5, value: 10, icon: 'battery', noPool: true, desc: '還有電的電池。火車模式：帶回火車上就放進全隊的材料庫（做電擊棍）。' },
  train_oil: { name: '一罐油', rarity: 'common', stack: 3, value: 10, icon: 'oil', noPool: true, desc: '一罐機油。火車模式：帶回火車上就放進全隊的材料庫（做火把、汽油彈，浸油詞條）。' },
  train_spike: { name: '道釘', rarity: 'common', stack: 5, value: 10, icon: 'spike', noPool: true, desc: '釘枕木用的大道釘。火車模式：帶回火車上就放進全隊的材料庫（做道釘大錘）。' },
  loot_cloth: { name: '乾淨的布', rarity: 'common', stack: 10, value: 20, icon: 'cloth', noPool: true, desc: '洗過、曬乾的棉布。做繃帶、夾板要用（工作檯的「做醫療品」）。醫療櫃、櫃子、木箱、藏匿點常常有，商人也有賣。' },
  loot_alcohol: { name: '醫用酒精', rarity: 'common', stack: 5, value: 60, icon: 'alcohol', noPool: true, desc: '一瓶 75% 的酒精。做再生針、急救包、軍用醫療包、護體針、手術包要用。醫療櫃、櫃子裡有，醫院、療養院最多，商人偶爾有賣。' },
  loot_herb: { name: '草藥', rarity: 'common', stack: 10, value: 40, icon: 'herb', noPool: true, desc: '山上採的草藥，曬乾綁成一束。做再生針、鎮痛針、能量飲料、專注針要用。野外的藏匿點最多，木箱、櫃子偶爾有。' },
  loot_chem: { name: '藥品原料', rarity: 'uncommon', stack: 5, value: 250, icon: 'chem', noPool: true, desc: '一罐沒有標籤的藥粉。做軍用醫療包、腎上腺素、護體針、專注針、手術包要用。醫療櫃偶爾有，醫院、精神病院、療養院裡比較多，傭兵身上也可能有。' },
  // 0.59：只有城市下水道才有的稀有素材（special：下水道的怪物身上、下水道的箱子裡，見 loot.js 的 SEWER_FINDS）
  loot_gland: { name: '變異腺體', rarity: 'epic', stack: 3, value: 2400, icon: 'bile', special: true, desc: '下水道怪物身上取下來的腺體，還在微微發光。黑市有人出高價。' },
  loot_mycel: { name: '發光菌絲', rarity: 'rare', stack: 5, value: 750, icon: 'herb', special: true, desc: '長在下水道牆上、會發出淡淡綠光的菌絲。有人拿去做藥。' },
  loot_chip: { name: '走私晶片', rarity: 'legendary', stack: 2, value: 6500, icon: 'drive', special: true, desc: '走私者倉庫裡的軍規晶片，一片就值一台車。' },
  loot_mistheart: { name: '霧之心', rarity: 'legendary', stack: 1, value: 15000, icon: 'mistheart', special: true, desc: '霧中人身體裡的東西，還在微微跳動。在工作檯用來「精煉」詞條（全部升到最高階）。' },
};
// 鑰匙：打開地圖上上鎖的房間（裡面有保險箱、武器箱）。不會壞、可以一直用，但死掉就跟著掉了。
// 箱子裡搜不到：從守在那裡的敵人身上找（機率不高），或是花大錢跟商人買（不一定有貨）
// lock：開哪一扇門（templates.js 的 lock）　area／where：在哪個據點、門在哪裡（說明用）
// 武器配件：裝在槍上（工作檯的「配件」分頁，要先蓋配件台）。slot 裝在哪一格，types 只有這幾類槍裝得上（沒寫就是有這一格的都可以）。
// fx 效果（倍率）：spread 腰射散佈、aimSpread 瞄準散佈、recoil 後座力、noise 槍聲、damage 傷害、reload 換彈時間、magPct 彈匣 +%、
//   aimMove 瞄準時走路速度、aimRange 瞄準時看多遠、view／cone 平常看多遠、多寬、noticed 敵人多遠就注意到你、
//   sup 滅音（沒有火光、中彈的人只知道大概的方向）、laser 紅外線（只有自己看得到紅線）
export const ATTACHMENTS = {
  att_reddot: { name: '紅點瞄準器', slot: 'sight', rarity: 'uncommon', value: 900, icon: 'reddot', fx: { aimSpread: 0.8 }, desc: '小小的紅點，瞄準時比較準。' },
  att_scope: { name: '狙擊鏡', slot: 'sight', types: ['rifle', 'sniper', 'lmg'], rarity: 'rare', value: 2600, icon: 'scope', fx: { aimSpread: 0.6, aimRange: 1.3, aimMove: 0.8 }, desc: '放大的瞄準鏡。瞄準時看得更遠、更準，但瞄準時走得更慢。只裝得上步槍、狙擊槍、輕機槍。' },
  att_laser: { name: '紅外線指示器', slot: 'laser', rarity: 'rare', value: 1800, icon: 'laser', fx: { spread: 0.7, laser: true }, desc: '槍口打出一條紅線（只有自己看得到）。不瞄準直接開槍也比較準。' },
  att_suppressor: { name: '滅音器', slot: 'muzzle', rarity: 'epic', value: 4200, icon: 'suppressor', fx: { noise: 0.3, damage: 0.9, sup: true }, desc: '槍聲小很多、沒有槍口火光，被打中的人只知道子彈大概從哪裡來。傷害少一點。' },
  att_brake: { name: '制退器', slot: 'muzzle', rarity: 'uncommon', value: 1200, icon: 'brake', fx: { recoil: 0.75, noise: 1.15 }, desc: '把火藥氣體往旁邊排，連射比較穩。槍聲大一點。' },
  att_grip: { name: '前握把', slot: 'grip', rarity: 'common', value: 500, icon: 'grip', fx: { recoil: 0.85 }, desc: '握得比較穩，後座力小一點。' },
  att_magext: { name: '加長彈匣', slot: 'magazine', rarity: 'rare', value: 1600, icon: 'magext', fx: { magPct: 50, reload: 1.15 }, desc: '多裝一半的子彈，換彈慢一點。' },
  att_light: { name: '戰術燈', slot: 'light', rarity: 'common', value: 600, icon: 'light', fx: { view: 1.2, cone: 1.15, noticed: 1.3 }, desc: '拿著這把槍時看得更遠、更寬（霧裡也照得到），但敵人也比較早發現你。下水道裡拿著它才看得清楚。' },
  // 0.60：頭盔的配件（types: ['helmet']，裝在頭盔上；noPool：不參加配件的抽籤，另外擲，見 loot.js 的 GOLD_FINDS）
  att_headlamp: { name: '頭燈', slot: 'lamp', types: ['helmet'], rarity: 'uncommon', noPool: true, value: 700, icon: 'headlamp', fx: { view: 1.2, cone: 1.15, noticed: 1.3 }, desc: '裝在頭盔上的燈：不管手上拿什麼都照得到（和戰術燈一樣看得更遠、更寬，敵人也比較早發現你）。下水道很暗，要有燈或夜視儀才看得清楚。' },
  att_nvg: { name: '夜視儀', slot: 'nvg', types: ['helmet'], rarity: 'legendary', noPool: true, value: 9000, icon: 'nvg', fx: { nvg: true }, desc: '軍用夜視儀，裝在頭盔上。在下水道裡看得和白天一樣遠（綠色的畫面），而且不像燈一樣會讓敵人比較早發現你。只有精英傭兵身上偶爾有。' },
};

export const KEYS = {
  key_radar: { name: '雷達站機房鑰匙', lock: 'radar', area: '雷達站', where: '氣象雷達站主建築的機房', rarity: 'rare', value: 2400, icon: 'key', desc: '鑰匙圈上掛著「機房」的牌子。' },
  key_bunker: { name: '炸藥庫內室鑰匙', lock: 'bunker', area: '炸藥庫', where: '林務局炸藥庫的內室', rarity: 'rare', value: 2800, icon: 'key', desc: '很重的鐵鑰匙，上面有林務局的編號。' },
  key_sanatorium: { name: '院長室鑰匙', lock: 'sanatorium', area: '療養院', where: '療養院東北角的院長室', rarity: 'rare', value: 2200, icon: 'key', desc: '黃銅鑰匙，已經有點發黑。' },
  key_office: { name: '工頭辦公室鑰匙', lock: 'office', area: '選礦廠', where: '黑石礦場選礦廠東北角的工頭辦公室', rarity: 'epic', value: 5000, icon: 'key', desc: '工頭一直掛在腰上的鑰匙。' },
  key_magazine: { name: '火藥庫內室鑰匙', lock: 'magazine', area: '選礦廠、調車場', where: '黑石礦場火藥庫的內室', rarity: 'rare', value: 2600, icon: 'key', desc: '上面貼著「危險・閒人勿入」。' },
  key_tunnel: { name: '坑道閘門鑰匙', lock: 'tunnel', area: '坑道', where: '黑石礦場坑道西邊盡頭的閘門（撤離點）', rarity: 'rare', value: 1800, icon: 'key', desc: '打開坑道盡頭的閘門，可以從那裡撤離。' },
  key_shrine: { name: '霧神祠偏殿鑰匙', lock: 'shrine', area: '霧神祠', where: '霧神祠東邊的偏殿', rarity: 'epic', value: 5000, icon: 'key', desc: '祠主一直帶在身上的鑰匙。' },
  // 市區
  key_armory: { name: '軍械室鑰匙', lock: 'armory', area: '警察局', where: '市區警察局 2 樓的軍械室', rarity: 'rare', value: 2600, icon: 'key', desc: '警察局的鑰匙，上面打著編號。' },
  key_pharmacy: { name: '藥局鑰匙', lock: 'pharmacy', area: '醫院、精神病院', where: '市區醫院 1 樓的藥局', rarity: 'rare', value: 2400, icon: 'key', desc: '鑰匙圈上掛著紅十字的牌子。' },
  key_server: { name: '機房鑰匙', lock: 'server', area: '公司大樓', where: '市區公司大樓 3 樓的機房', rarity: 'epic', value: 5000, icon: 'key', desc: '傭兵指揮官一直帶在身上的電子鑰匙卡。' },
  key_sewer: { name: '下水道鑰匙', lock: 'sewer', area: '下水道', where: '市區街上的下水道人孔蓋（三個，打開一個就好；打開之後這一局大家都能進出）', rarity: 'epic', value: 4500, icon: 'key', desc: '很重的人孔蓋鑰匙，上面刻著「市政府下水道工程處」。傭兵指揮官一直帶在身上，保險箱裡偶爾也有。' }, // 0.57
  key_subway: { name: '捷運隧道鑰匙', lock: 'subway', area: '捷運站', where: '市區捷運隧道盡頭的維修門（撤離點）', rarity: 'rare', value: 1800, icon: 'key', desc: '打開隧道盡頭的維修門，可以從那裡撤離。' },
};

// 舊名稱：同時包含貴重品和素材（圖示用）
export const LOOT = { ...VALUABLES, ...MATERIALS };

// 已經刪掉的物品：id → 每個值多少錢。讀到舊存檔裡的這些物品時，換成錢還給玩家（物品編號永遠不能重複使用）
// 0.48：止痛藥、止血帶拿掉了（換成針劑），舊存檔裡的照原價換成錢
export const REMOVED_ITEMS = { med_painkiller: 250, med_tourniquet: 220 };

// 所有物品的總表：id → { id, cat, name, rarity, stack, value, desc, ... }
export const ITEMS = {};
for (const [id, w] of Object.entries(WEAPONS)) ITEMS[id] = { id, cat: 'weapon', stack: 1, ...w };
for (const [id, m] of Object.entries(MELEE)) ITEMS[id] = { id, cat: 'melee', stack: 1, ...m };
for (const [id, a] of Object.entries(AMMO)) ITEMS[id] = { id, cat: 'ammo', stack: 60, ...a };
for (const [id, g] of Object.entries(GEAR)) ITEMS[id] = { id, stack: 1, ...g };
for (const [id, m] of Object.entries(MEDS)) ITEMS[id] = { id, cat: 'med', ...m };
for (const [id, r] of Object.entries(REPAIR)) ITEMS[id] = { id, cat: 'repair', ...r };
for (const [id, t] of Object.entries(TTOOLS)) ITEMS[id] = { id, cat: 'ttool', ...t }; // 1.32.1
for (const [id, t] of Object.entries(THROWABLES)) ITEMS[id] = { id, cat: 'throw', ...t };
for (const [id, l] of Object.entries(VALUABLES)) ITEMS[id] = { id, cat: 'valuable', ...l };
for (const [id, l] of Object.entries(MATERIALS)) ITEMS[id] = { id, cat: 'material', ...l };
for (const [id, k] of Object.entries(KEYS)) ITEMS[id] = { id, cat: 'key', stack: 1, special: true, ...k };
for (const [id, a] of Object.entries(ATTACHMENTS)) ITEMS[id] = { id, cat: 'attachment', stack: 1, ...a };

export const CATEGORY_NAME = { weapon: '武器', melee: '近戰武器', ammo: '彈藥', armor: '防彈衣', helmet: '頭盔', backpack: '背包', med: '醫療', throw: '投擲物', repair: '修理工具', ttool: '工具', valuable: '貴重品（賣錢用）', material: '素材', key: '鑰匙', attachment: '配件' };

export function itemDef(id) {
  const d = ITEMS[id];
  if (!d) throw new Error(`沒有這個物品：${id}`);
  return d;
}

// 爆頭率 = 稀有度基礎 + 武器類型加成 + 神射詞條 + 瞄準 3%；多顆彈丸時每顆減半（pellets 可由子彈改變）
export function headshotChance(w, aiming, pellets = w.pellets) {
  const base = RARITY[w.rarity].headshot + WEAPON_TYPES[w.type].headshotBonus + (w.hsBonus || 0) + (aiming ? 0.03 : 0);
  return pellets > 1 ? base * 0.5 : base;
}

export function headshotMult(w) {
  return WEAPON_TYPES[w.type].headshotMult;
}

// 某個口徑的某一階子彈（預設第一階：最普通的）
export function defaultAmmo(caliber, tier = 1) {
  return Object.keys(AMMO).find((id) => AMMO[id].caliber === caliber && AMMO[id].tier === tier);
}
