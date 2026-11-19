// 近戰手感 Demo（火車模式）：武器、殭屍、可以調的數字。
// 原本的數字照遊戲（src/data/items.js、src/sim/zombies.js、src/data/enemies.js）；新的欄位是這次要加的「沉重」近戰。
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

// ---------- 新的近戰（沉重） ----------
//   左鍵點一下（tap 秒內放開）：輕擊。按住：蓄力，蓄滿放開是重擊（沒蓄滿放開還是輕擊）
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
  hitstop: { base: 0.035, perWeight: 0.018, heavy: 1.6, kill: 0.03, max: 0.14 }, // 頓幀（秒）：越重停越久
  strike: { sweep: 0.075, thrust: 0.07, chop: 0.085, slam: 0.09, spin: 0.38, burst: 0.06 }, // 刀劃過去要幾秒
  lungeTime: 0.1, // 往前踏一步要幾秒
  poise: 1.0, // 殭屍「加強」：被打斷之後幾秒內，輕擊打不斷（重擊、推可以）
  killFly: 2.2, // 打死的屍體往外滑（格/秒，重擊再加）
};

// 揮的時候走多慢（越重越慢）
export function swingMove(w) {
  return Math.max(0.45, Math.min(0.9, 1.05 - 0.17 * w.weight));
}
// 輕擊往前踏多遠（格）
export function lightLunge(w) {
  return 0.12 + 0.04 * w.weight;
}

// 武器：light 輕擊的樣子（sweep 橫揮、thrust 戳）；heavy.kind 重擊的樣子（sweep 全力橫掃、thrust 突刺、chop 往下劈、slam 砸地、spin 轉一圈、burst 放電）
//   weight 多重（1～3）：頓幀、鏡頭、破風聲、揮的時候走多慢　cost 輕擊花多少體力（重擊 ×2.2）　charge 蓄滿要幾秒
//   flinch 輕擊讓殭屍愣住幾秒（打斷牠咬人）　push 輕擊把殭屍往後推幾格　sound 打中的聲音
//   heavy：mul 傷害倍率　arc、reach 範圍（reach 是加多少格）　cleave 一下打幾隻　knock 打退幾格　down 打倒在地幾秒　stagger 愣住幾秒　lunge 往前踏幾格　gib 打死會打爛
export const WEAPONS = [
  {
    id: 'melee_knife', name: '生鏽小刀', art: 'knife', damage: 34, windup: 0.12, recover: 0.33, reach: 0.7, arc: 80,
    light: 'sweep', weight: 1, cost: 0.45, charge: 0.45, flinch: 0.28, push: 0.12, sound: 'blade', color: [235, 240, 245],
    heavy: { kind: 'thrust', mul: 2.4, arc: 30, reach: 0.35, cleave: 1, lunge: 0.5, stagger: 0.7, knock: 0.3 },
    tip: '最快、最省力。重擊：往前刺一下（很痛，只刺一隻）',
  },
  {
    id: 'melee_bat', name: '球棒', art: 'bat', damage: 38, windup: 0.15, recover: 0.4, reach: 1.0, arc: 110, knock: 0.8,
    light: 'sweep', weight: 1.6, cost: 0.6, charge: 0.65, flinch: 0.35, push: 0.35, sound: 'wood', color: [225, 212, 185],
    heavy: { kind: 'sweep', mul: 1.9, arc: 150, reach: 0.15, cleave: 3, knock: 1.4, down: 1.4, lunge: 0.35 },
    tip: '重擊：全力橫掃三隻，把殭屍打倒在地',
  },
  {
    id: 'melee_axe', name: '消防斧', art: 'axe', damage: 50, windup: 0.3, recover: 0.6, reach: 1.1, arc: 100,
    light: 'sweep', weight: 2.2, cost: 0.85, charge: 0.85, flinch: 0.4, push: 0.2, sound: 'chop', color: [235, 225, 220],
    heavy: { kind: 'chop', mul: 2.6, arc: 60, reach: 0.1, cleave: 1, lunge: 0.3, stagger: 0.9, knock: 0.5, gib: true },
    tip: '慢、很痛。重擊：往下劈，一般殭屍一下劈死',
  },
  {
    id: 'melee_sledge', name: '大錘', art: 'sledge', damage: 80, windup: 0.4, recover: 0.85, reach: 1.2, arc: 120, cleave: 3, knock: 1.5,
    light: 'sweep', weight: 3, cost: 1.1, charge: 1.0, flinch: 0.5, push: 0.6, sound: 'blunt', color: [205, 205, 210],
    heavy: { kind: 'slam', mul: 1.8, radius: 1.5, ahead: 1.0, cleave: 8, knock: 1.6, down: 2.0, lunge: 0.2, gib: true },
    tip: '很慢、很累。重擊：往地上砸，前面一圈全部打倒',
  },
  {
    id: 'melee_shovel', name: '鐵鏟', art: 'shovel', damage: 40, windup: 0.2, recover: 0.5, reach: 1.2, arc: 130, cleave: 2,
    light: 'sweep', weight: 1.8, cost: 0.7, charge: 0.7, flinch: 0.35, push: 0.3, sound: 'metal', color: [215, 220, 228],
    heavy: { kind: 'sweep', mul: 1.6, arc: 200, reach: 0.2, cleave: 5, knock: 1.2, down: 1.0, lunge: 0.25 },
    tip: '揮得寬、一下兩隻。重擊：一大圈橫掃，打倒五隻',
  },
  {
    id: 'melee_spear', name: '自製長矛', art: 'spear', damage: 36, windup: 0.14, recover: 0.36, reach: 2.0, arc: 24, pierce: 2,
    light: 'thrust', weight: 1.3, cost: 0.5, charge: 0.6, flinch: 0.3, push: 0.25, sound: 'stab', color: [230, 232, 236],
    heavy: { kind: 'thrust', mul: 2.0, arc: 20, reach: 0.6, cleave: 3, lunge: 1.0, knock: 0.9, stagger: 0.7 },
    tip: '戳兩格遠、穿兩隻（窗邊很好用）。重擊：往前衝一步刺穿三隻',
  },
  {
    id: 'melee_flail', name: '鏈條連枷', art: 'flail', damage: 34, windup: 0.25, recover: 0.5, reach: 1.5, arc: 200, cleave: 4,
    light: 'sweep', weight: 2, cost: 0.8, charge: 0.9, flinch: 0.3, push: 0.35, sound: 'metal', color: [210, 214, 222],
    heavy: { kind: 'spin', mul: 1.7, reach: 0.1, cleave: 10, knock: 1.3, down: 1.0, lunge: 0, dur: 0.38 },
    tip: '揮很寬、一下四隻。重擊：轉一整圈（被圍住的時候）',
  },
  {
    id: 'melee_baton', name: '電擊棍', art: 'baton', damage: 28, windup: 0.13, recover: 0.37, reach: 0.9, arc: 90, stun: 2,
    light: 'sweep', weight: 1.2, cost: 0.55, charge: 0.7, flinch: 0.3, push: 0.12, sound: 'zap', color: [150, 215, 255],
    heavy: { kind: 'burst', mul: 1.3, radius: 1.8, arc: 220, cleave: 8, stun: 2.5, lunge: 0.15 },
    tip: '不太痛，打中會麻 2 秒。重擊：前面一大片放電，全部麻 2.5 秒',
  },
  {
    id: 'melee_torch', name: '火把', art: 'torch', damage: 30, windup: 0.14, recover: 0.36, reach: 0.9, arc: 95, burn: true,
    light: 'sweep', weight: 1.1, cost: 0.5, charge: 0.7, flinch: 0.28, push: 0.15, sound: 'fire', color: [255, 170, 70],
    heavy: { kind: 'sweep', mul: 1.4, arc: 170, reach: 0.2, cleave: 4, knock: 0.6, stagger: 0.5, fire: true, lunge: 0.3 },
    tip: '打中會著火。重擊：一大片火，全部點著',
  },
];
export const BURN = { t: 3, dps: 0.1, min: 3 }; // 著火：3 秒，每秒扣這一回合血量的一成（遊戲的 TMELEE_FX.burn）

// 殭屍（照遊戲的數字）：big 大隻的（推不太動、打不倒；「加強」之後輕擊也打不斷）
export const ZTYPES = {
  zombie: { name: '霧屍', hpMul: 1, dmg: 40, radius: 0.34, reach: 0.75, windup: 0.45, recover: 1.1, climb: 1.2, turn: 3.5, weight: 60 },
  runner: { name: '跑屍', hpMul: 0.65, dmg: 30, radius: 0.32, reach: 0.75, windup: 0.3, recover: 0.8, climb: 0.7, turn: 6, speed: [4.3, 4.8], weight: 18 },
  armored: { name: '盔甲屍', hpMul: 1.4, dmg: 40, radius: 0.36, reach: 0.75, windup: 0.45, recover: 1.1, climb: 1.4, turn: 3.5, big: true, vest: true, weight: 12 },
  tank: { name: '重屍', hpMul: 4, dmg: 55, radius: 0.5, reach: 0.9, windup: 0.6, recover: 1.3, climb: 1.8, turn: 2.8, big: true, tear: 2, shove: 1.3, weight: 8 },
};

// 殭屍「加強」（規劃，只有火車模式）
//   hp 血量倍率　poise 被打斷之後幾秒內輕擊打不斷（MELEE.poise）　big 大隻的輕擊打不斷　count 數量倍率　tear 拆木板時間倍率（越小越快）
export const BUFF = { hp: 1.25, count: 1.15, tear: 0.85 };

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
