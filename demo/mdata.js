// 近戰手感 Demo（火車模式）：武器、殭屍、可以調的數字。
// 原本的數字照遊戲（src/data/items.js、src/sim/zombies.js、src/data/enemies.js）；新的欄位是這次要加的近戰。
// 這個資料夾只是 Demo，不會打包進遊戲。覺得 OK 之後再搬進遊戲。

export const ZOMBIE_MELEE = 2.5; // 遊戲：刀砍殭屍的傷害倍率（combat.js 的 ZOMBIE_MELEE）
export const ZOMBIE_DMG = 0.2; // 火車模式：殭屍打人只有五分之一（TM.zombieDmg）
export const PLAYER = { radius: 0.34, walk: 3.2, sprint: 5.4, accel: 14, meleeMove: 1.08, hp: 100 };
export const SWIPE = 2.0; // 窗外的殭屍抓得到窗內幾格的人（zombies.js 的 SWIPE_REACH）
export const WINDOW_THICK = 1.0; // 隔著窗戶砍：窗戶的厚度不算距離（TMELEE_FX.window）

// 第幾回合的殭屍血量、拆一片木板幾秒（zombies.js）
export function roundHp(r) {
  return r <= 9 ? 60 + 25 * (r - 1) : 260 * 1.03 ** (r - 9);
}
export function tearTime(r) {
  return Math.max(0.45, 1.3 - 0.03 * (r - 1));
}
export function walkerSpeed(rng, r) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pRun = clamp((r - 7) * 0.08, 0, 0.6);
  const pJog = clamp((r - 2) * 0.15, 0, 1 - pRun);
  const x = rng.float();
  const base = x < pRun ? 3.6 : x < pRun + pJog ? 2.4 : 1.35;
  return base * rng.range(0.92, 1.08);
}

// ---------- 新的近戰 ----------
//   左鍵點一下：輕擊（按下去就開始揮）。按住：蓄力，蓄滿放開是重擊（沒蓄滿放開還是輕擊）
//   F（或右鍵）：推。體力：揮刀、重擊、推、跑步都花（同一條）
export const MELEE = {
  tap: 0.18, // 按住超過幾秒才開始蓄力
  heavyCost: 2.2, // 重擊花的體力是輕擊的幾倍
  heavyWindup: 0.6, // 蓄滿放開：揮下去的準備時間是輕擊的幾倍（已經舉好了）
  heavyRecover: 1.35, // 重擊的收招比較久
  chargeMove: 0.5, // 蓄力的時候走路速度
  queue: 0.3, // 揮完前幾秒內按的，揮完接著出（不會漏按）
  stamina: { max: 6, regen: 1.5, delay: 0.8 }, // 跟遊戲跑步的體力一樣（6 秒、每秒回 1.5、停 0.8 秒才開始回）
  tired: { back: 1.5, slow: 1.5, dmg: 0.75, flinch: 0.5 }, // 體力用完：回到 1.5 才恢復；揮得慢 1.5 倍、傷害 ×0.75、愣住減半、不能重擊
  shove: { cost: 1.0, cd: 0.55, windup: 0.07, strike: 0.05, recover: 0.28, arc: 150, reach: 1.0, push: 1.3, stagger: 0.7, bigPush: 0.5, bigStagger: 0.3 },
  hitstopKill: 0.02, // 打死的那一下再多停一點
  lungeTime: 0.1, // 往前踏一步要幾秒
  killFly: 2.2, // 打死的屍體往外滑（格/秒，重擊再加）
};

// ---------- 武器的輕重（四級）：手感照這個分 ----------
//   move 揮的時候走路速度　sprint 揮的時候可以照樣跑　lunge 輕擊往前踏幾格　turn 準備、蓄力的時候每秒最多轉幾弧度（0：隨便轉）
//   strike 刀劃過去幾秒　ez 劃過去的快慢（out 一開始就最快、inout 先慢後快再慢、in 越劃越快）
//   hs、hsHeavy 打中停頓（秒；輕擊、重擊）　kick、kickHeavy 鏡頭往打的方向推幾像素　trauma 畫面震（重擊再 ×1.5）　whoosh 揮出去的時候鏡頭推多少
//   hitRecover 打中的話收招 × 幾（輕的打中可以馬上接）　missRecover 揮空的話收招 × 幾（重的揮空會被武器帶過去）
//   aimFree 收招做到幾成就可以轉身（1：收完才能轉）　pull、over、hold 動作：往後舉多少、揮過頭多少、揮完停多久（收招的幾成）
//   regenDelay 揮完幾秒體力才開始回　trail 刀光的內圈（越小刀光越粗）　trailLife 刀光留多久　grunt 重擊會用力哼一聲
//   lightDown 輕擊也會把一般殭屍打倒幾秒
export const CLASSES = {
  light: {
    name: '輕', move: 0.95, sprint: true, lunge: 0, turn: 0, strike: 0.05, ez: 'out', hs: 0.016, hsHeavy: 0.045, kick: 0.6, kickHeavy: 1.8, trauma: 0, whoosh: 0.2,
    hitRecover: 0.75, missRecover: 1, aimFree: 0.3, pull: 0.12, over: 0.1, hold: 0.05, regenDelay: 0.45, trail: 0.66, trailLife: 0.1, grunt: false,
    desc: '快、脆：打中幾乎不停、鏡頭不太晃；揮的時候照樣跑；打中收招變快可以一直接；殭屍只愣一下、不太退',
  },
  medium: {
    name: '中', move: 0.75, sprint: false, lunge: 0.15, turn: 0, strike: 0.075, ez: 'out', hs: 0.045, hsHeavy: 0.075, kick: 1.6, kickHeavy: 3, trauma: 0, whoosh: 0.6,
    hitRecover: 1, missRecover: 1, aimFree: 1, pull: 0.22, over: 0.22, hold: 0.18, regenDelay: 0.7, trail: 0.5, trailLife: 0.14, grunt: false,
    desc: '平衡：打中停一下、殭屍退半格；重擊把殭屍打倒在地',
  },
  heavy: {
    name: '重', move: 0.55, sprint: false, lunge: 0.25, turn: 7, strike: 0.1, ez: 'inout', hs: 0.08, hsHeavy: 0.11, kick: 3, kickHeavy: 4.5, trauma: 0.1, whoosh: 1,
    hitRecover: 1, missRecover: 1.35, aimFree: 1, pull: 0.35, over: 0.35, hold: 0.3, regenDelay: 0.9, trail: 0.35, trailLife: 0.2, grunt: true,
    desc: '慢、痛：舉起來的時候轉身慢；打中停很久、鏡頭推很大；揮空會被武器帶過去（收招比較久）；重擊一下劈死',
  },
  massive: {
    name: '超重', move: 0.4, sprint: false, lunge: 0.3, turn: 3.5, strike: 0.13, ez: 'in', hs: 0.11, hsHeavy: 0.14, kick: 4, kickHeavy: 6, trauma: 0.22, whoosh: 1.5,
    hitRecover: 1, missRecover: 1.5, aimFree: 1, pull: 0.45, over: 0.45, hold: 0.35, regenDelay: 1.0, trail: 0.28, trailLife: 0.24, grunt: true, lightDown: 0.8,
    desc: '很慢、很累：舉起來幾乎轉不動（要先瞄好）；越揮越快；打中畫面會震；輕擊也會把殭屍打倒；揮空被帶很遠',
  },
};
export const CLASS_KEYS = ['light', 'medium', 'heavy', 'massive'];

// 武器：cls 輕重　light 輕擊的樣子（sweep 橫揮、thrust 戳）；heavy.kind 重擊的樣子（sweep 全力橫掃、thrust 突刺、chop 往下砍、slam 砸地、spin 轉一圈、burst 放電）
//   damage、reach、arc、cleave 照遊戲；windup、recover 輕的比遊戲快一點　weight 多重（1～3）：破風聲、屍體飛多遠
//   cost 輕擊花多少體力（重擊 ×2.2）　charge 蓄滿要幾秒　flinch 輕擊讓殭屍愣住幾秒（打斷牠咬人）　push 輕擊把殭屍往後推幾格　sound 打中的聲音
//   heavy：mul 傷害倍率　arc、reach 範圍（reach 是加多少格）　cleave 一下打幾隻　knock 打退幾格　down 打倒在地幾秒　stagger 愣住幾秒　lunge 往前踏幾格　gib 打死會打爛
export const WEAPONS = [
  // ---- 輕 ----
  {
    id: 'melee_knife', name: '生鏽小刀', art: 'knife', cls: 'light', damage: 34, windup: 0.1, recover: 0.28, reach: 0.7, arc: 80,
    light: 'sweep', weight: 1, cost: 0.3, charge: 0.35, flinch: 0.2, push: 0.05, sound: 'blade', color: [235, 240, 245],
    heavy: { kind: 'thrust', mul: 2.4, arc: 30, reach: 0.35, cleave: 1, lunge: 0.45, stagger: 0.6, knock: 0.25 },
    tip: '最快、最省力。重擊：往前刺一下（很痛，只刺一隻）',
  },
  {
    id: 'melee_machete', name: '柴刀', art: 'machete', cls: 'light', damage: 40, windup: 0.12, recover: 0.32, reach: 0.9, arc: 95,
    light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.4, flinch: 0.22, push: 0.08, sound: 'blade', color: [228, 234, 240],
    heavy: { kind: 'sweep', mul: 2.0, arc: 120, reach: 0.1, cleave: 2, lunge: 0.3, stagger: 0.55, knock: 0.3 },
    tip: '快、刀刃長一點。重擊：大力斜劈兩隻',
  },
  {
    id: 'melee_baton', name: '電擊棍', art: 'baton', cls: 'light', damage: 28, windup: 0.11, recover: 0.3, reach: 0.9, arc: 90, stun: 2,
    light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.45, flinch: 0.2, push: 0.05, sound: 'zap', color: [150, 215, 255],
    heavy: { kind: 'burst', mul: 1.3, radius: 1.8, arc: 220, cleave: 8, stun: 2.5, lunge: 0.15, knock: 0.2 },
    tip: '不太痛，打中會麻 2 秒。重擊：前面一大片放電，全部麻 2.5 秒',
  },
  {
    id: 'melee_torch', name: '火把', art: 'torch', cls: 'light', damage: 30, windup: 0.11, recover: 0.3, reach: 0.9, arc: 95, burn: true,
    light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.45, flinch: 0.2, push: 0.06, sound: 'fire', color: [255, 170, 70],
    heavy: { kind: 'sweep', mul: 1.4, arc: 170, reach: 0.2, cleave: 4, knock: 0.5, stagger: 0.45, fire: true, lunge: 0.25 },
    tip: '打中會著火。重擊：一大片火，全部點著',
  },
  // ---- 中 ----
  {
    id: 'melee_crowbar', name: '撬棍', art: 'crowbar', cls: 'medium', damage: 42, windup: 0.13, recover: 0.37, reach: 0.9, arc: 85,
    light: 'sweep', weight: 1.4, cost: 0.55, charge: 0.6, flinch: 0.32, push: 0.25, sound: 'metal', color: [205, 210, 220],
    heavy: { kind: 'chop', mul: 2.2, arc: 50, reach: 0.1, cleave: 1, lunge: 0.25, down: 1.2, knock: 0.5 },
    tip: '比較快的鈍器。重擊：往下砸一隻，打倒在地',
  },
  {
    id: 'melee_bat', name: '球棒', art: 'bat', cls: 'medium', damage: 38, windup: 0.15, recover: 0.4, reach: 1.0, arc: 110,
    light: 'sweep', weight: 1.6, cost: 0.6, charge: 0.65, flinch: 0.35, push: 0.35, sound: 'wood', color: [225, 212, 185],
    heavy: { kind: 'sweep', mul: 1.9, arc: 150, reach: 0.15, cleave: 3, knock: 1.4, down: 1.4, lunge: 0.35 },
    tip: '重擊：全力橫掃三隻，把殭屍打倒在地',
  },
  {
    id: 'melee_nailbat', name: '釘板棍', art: 'nailbat', cls: 'medium', damage: 38, windup: 0.15, recover: 0.4, reach: 1.0, arc: 110,
    light: 'sweep', weight: 1.6, cost: 0.6, charge: 0.65, flinch: 0.35, push: 0.3, sound: 'wood', color: [225, 205, 180],
    heavy: { kind: 'sweep', mul: 1.9, arc: 150, reach: 0.15, cleave: 3, knock: 1.2, down: 1.3, lunge: 0.35 },
    tip: '跟球棒差不多（自己做的，會流血）。重擊：全力橫掃三隻打倒',
  },
  {
    id: 'melee_spear', name: '自製長矛', art: 'spear', cls: 'medium', damage: 36, windup: 0.14, recover: 0.36, reach: 2.0, arc: 24, pierce: 2,
    light: 'thrust', weight: 1.3, cost: 0.5, charge: 0.6, flinch: 0.3, push: 0.2, sound: 'stab', color: [230, 232, 236],
    heavy: { kind: 'thrust', mul: 2.0, arc: 20, reach: 0.6, cleave: 3, lunge: 1.0, knock: 0.9, stagger: 0.7 },
    tip: '戳兩格遠、穿兩隻（窗邊很好用）。重擊：往前衝一步刺穿三隻',
  },
  {
    id: 'melee_pipespear', name: '鐵管長矛', art: 'pipespear', cls: 'medium', damage: 44, windup: 0.15, recover: 0.4, reach: 2.0, arc: 24, pierce: 2,
    light: 'thrust', weight: 1.4, cost: 0.55, charge: 0.65, flinch: 0.32, push: 0.22, sound: 'stab', color: [220, 224, 230],
    heavy: { kind: 'thrust', mul: 2.0, arc: 20, reach: 0.6, cleave: 3, lunge: 1.0, knock: 0.9, stagger: 0.7 },
    tip: '比自製長矛痛。重擊：往前衝一步刺穿三隻',
  },
  {
    id: 'melee_shovel', name: '鐵鏟', art: 'shovel', cls: 'medium', damage: 40, windup: 0.2, recover: 0.5, reach: 1.2, arc: 130, cleave: 2,
    light: 'sweep', weight: 1.8, cost: 0.65, charge: 0.7, flinch: 0.35, push: 0.3, sound: 'metal', color: [215, 220, 228],
    heavy: { kind: 'sweep', mul: 1.6, arc: 200, reach: 0.2, cleave: 5, knock: 1.2, down: 1.0, lunge: 0.25 },
    tip: '揮得寬、一下兩隻。重擊：一大圈橫掃，打倒五隻',
  },
  // ---- 重 ----
  {
    id: 'melee_axe', name: '消防斧', art: 'axe', cls: 'heavy', damage: 50, windup: 0.3, recover: 0.6, reach: 1.1, arc: 100,
    light: 'sweep', weight: 2.2, cost: 0.85, charge: 0.85, flinch: 0.45, push: 0.4, sound: 'chop', color: [235, 225, 220],
    heavy: { kind: 'chop', mul: 2.6, arc: 60, reach: 0.1, cleave: 1, lunge: 0.3, stagger: 0.9, knock: 0.5, gib: true },
    tip: '重擊：往下劈，一般殭屍一下劈死',
  },
  {
    id: 'melee_sawaxe', name: '鋸片斧', art: 'sawaxe', cls: 'heavy', damage: 60, windup: 0.28, recover: 0.57, reach: 1.1, arc: 105, cleave: 2,
    light: 'sweep', weight: 2.2, cost: 0.85, charge: 0.85, flinch: 0.45, push: 0.4, sound: 'chop', color: [232, 228, 222],
    heavy: { kind: 'chop', mul: 2.3, arc: 70, reach: 0.1, cleave: 2, lunge: 0.3, stagger: 0.9, knock: 0.5, gib: true },
    tip: '比消防斧痛、一下兩隻。重擊：往下劈兩隻',
  },
  {
    id: 'melee_pickaxe', name: '十字鎬', art: 'pickaxe', cls: 'heavy', damage: 64, windup: 0.3, recover: 0.7, reach: 1.1, arc: 70,
    light: 'sweep', weight: 2.3, cost: 0.9, charge: 0.9, flinch: 0.5, push: 0.35, sound: 'chop', color: [220, 222, 226],
    heavy: { kind: 'chop', mul: 2.8, arc: 40, reach: 0.1, cleave: 1, lunge: 0.3, stagger: 1.0, knock: 0.4, gib: true },
    tip: '揮得窄、很痛。重擊：鎬尖往下刺，最痛的一下',
  },
  {
    id: 'melee_wrench', name: '巨型管鉗', art: 'wrench', cls: 'heavy', damage: 70, windup: 0.38, recover: 0.7, reach: 1.1, arc: 110,
    light: 'sweep', weight: 2.4, cost: 1.0, charge: 0.95, flinch: 0.5, push: 0.6, sound: 'blunt', color: [205, 205, 210],
    heavy: { kind: 'chop', mul: 2.0, arc: 60, reach: 0.1, cleave: 1, lunge: 0.3, down: 1.6, knock: 0.9 },
    tip: '很重的鈍器。重擊：往頭上砸，打倒很久',
  },
  {
    id: 'melee_flail', name: '鏈條連枷', art: 'flail', cls: 'heavy', damage: 34, windup: 0.25, recover: 0.5, reach: 1.5, arc: 200, cleave: 4,
    light: 'sweep', weight: 2, cost: 0.8, charge: 0.9, flinch: 0.4, push: 0.45, sound: 'metal', color: [210, 214, 222],
    heavy: { kind: 'spin', mul: 1.7, reach: 0.1, cleave: 10, knock: 1.3, down: 1.0, lunge: 0, dur: 0.38 },
    tip: '揮很寬、一下四隻（鏈子甩出去有慣性）。重擊：轉一整圈',
  },
  // ---- 超重 ----
  {
    id: 'melee_sledge', name: '大錘', art: 'sledge', cls: 'massive', damage: 80, windup: 0.4, recover: 0.85, reach: 1.2, arc: 120, cleave: 3,
    light: 'sweep', weight: 3, cost: 1.15, charge: 1.1, flinch: 0.6, push: 0.8, sound: 'blunt', color: [205, 205, 210],
    heavy: { kind: 'slam', mul: 1.8, radius: 1.5, ahead: 1.0, cleave: 8, knock: 1.6, down: 2.0, lunge: 0.2, gib: true },
    tip: '重擊：往地上砸，前面一圈全部打倒',
  },
  {
    id: 'melee_spikehammer', name: '道釘大錘', art: 'spikehammer', cls: 'massive', damage: 80, windup: 0.38, recover: 0.82, reach: 1.2, arc: 120, cleave: 3, stun: 1,
    light: 'sweep', weight: 3, cost: 1.15, charge: 1.1, flinch: 0.6, push: 0.8, sound: 'blunt', color: [210, 200, 190],
    heavy: { kind: 'slam', mul: 1.8, radius: 1.5, ahead: 1.0, cleave: 8, knock: 1.6, down: 2.0, stun: 1, lunge: 0.2, gib: true },
    tip: '打中的停住 1 秒。重擊：砸地，一圈全部打倒',
  },
];
export const BURN = { t: 3, dps: 0.1, min: 3 }; // 著火：3 秒，每秒扣這一回合血量的一成（遊戲的 TMELEE_FX.burn）

export const clsOf = (wpn) => CLASSES[wpn.cls] ?? CLASSES.medium;

// 殭屍（照遊戲的數字，2026-11-19 決定不加強）：big 很重的（重屍）推不太動、打不倒
export const ZTYPES = {
  zombie: { name: '霧屍', hpMul: 1, dmg: 40, radius: 0.34, reach: 0.75, windup: 0.45, recover: 1.1, climb: 1.2, turn: 3.5, weight: 60 },
  runner: { name: '跑屍', hpMul: 0.65, dmg: 30, radius: 0.32, reach: 0.75, windup: 0.3, recover: 0.8, climb: 0.7, turn: 6, speed: [4.3, 4.8], weight: 18 },
  armored: { name: '盔甲屍', hpMul: 1.4, dmg: 40, radius: 0.36, reach: 0.75, windup: 0.45, recover: 1.1, climb: 1.4, turn: 3.5, vest: true, weight: 12 },
  tank: { name: '重屍', hpMul: 4, dmg: 55, radius: 0.5, reach: 0.9, windup: 0.6, recover: 1.3, climb: 1.8, turn: 2.8, big: true, tear: 2, shove: 1.3, weight: 8 },
};

// 面板上可以調的倍率（1 = 上面的數字）
export const TUNE = { hitstop: 1, shake: 1, knock: 1, flinch: 1, charge: 1, cost: 1, regen: 1, move: 1, lunge: 1, volume: 0.8 };
export const TUNE_INFO = [
  ['hitstop', '打中停頓', 0, 3],
  ['shake', '鏡頭晃動', 0, 3],
  ['knock', '打退距離', 0, 3],
  ['flinch', '愣住、倒地', 0, 3],
  ['charge', '蓄力時間', 0.4, 2],
  ['cost', '體力消耗', 0, 3],
  ['regen', '體力回復', 0.5, 3],
  ['move', '揮刀時走速', 0.5, 1.6],
  ['lunge', '往前踏', 0, 3],
  ['volume', '音量', 0, 1],
];
