// 全域參數：數值集中在這裡，調整手感時只改這個檔案

export const VIEW_W = 640; // 內部解析度（像素），畫面再整數倍放大
export const VIEW_H = 360;
export const TILE = 16; // 1 格 = 16 px = 1 公尺
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
export const DEFAULT_SEED = 7331;
// 同時在地上、飛行中的投擲物（含榴彈）上限（防止連線的人一直丟，拖慢房主）
export const MAX_THROWABLES = 40;
// 遊戲版本：區網連線時開房的人和加入的人必須一樣（不同版本的遊戲規則可能不同）
export const GAME_VERSION = '1.37.0';

export const PLAYER = {
  hp: 100,
  radius: 0.34,
  speedWalk: 3.2, // 格/秒
  speedSprint: 5.4,
  speedCrouch: 1.6,
  aimSpeedMul: 0.6, // 瞄準時的移動速度倍率
  accel: 14, // 越大越跟手
  staminaMax: 6, // 可連續奔跑的秒數
  staminaRegen: 1.5,
  staminaRegenDelay: 0.8,
  staminaMinToSprint: 1.5, // 跑到沒力之後，要回復到這個值才能再跑
  interactRange: 1.6,
  meleeSpeedMul: 1.08, // 拿著近戰武器時走得比較快
};

export const VISION = {
  coneDeg: 100,
  range: 17,
  aimConeDeg: 55,
  aimRange: 22,
  nearRadius: 1.6, // 近身感知圈：背後也察覺得到，但一樣會被牆擋住
};

// 聲音可聽半徑（格）。隔著牆、門、窗會減半。槍聲半徑寫在各武器資料裡
export const NOISE = {
  crouch: 2,
  walk: 8,
  sprint: 20,
  jog: 14, // NPC 小跑
  bushRustle: 3, // 在灌木裡移動額外的沙沙聲
  door: 10,
  reload: 5,
  impact: 6, // 子彈打在牆上
  shout: 14, // NPC 發現你時大喊，會叫來附近的同伴
  meleeHit: 6, // 近戰砍中人（揮空的聲音寫在各近戰武器資料裡）
  stride: 1.6, // 每走幾格發出一次腳步聲
};

// 拾荒者 NPC
export const NPC = {
  hp: 80,
  radius: 0.34,
  speedWalk: 2.4,
  speedJog: 4.0,
  turnRate: 4.5, // 轉身速度（弧度/秒），太快會像開外掛
  visionRange: 17, // 和玩家一樣遠，玩家不能在遠處單方面打他們
  coneDeg: 100,
  nearRadius: 1.6,
  reaction: [0.45, 0.8], // 發現你到開第一槍的反應時間（秒）
  homeRadius: 7, // 平常在出生點附近多遠的範圍閒晃
  hearing: 0.5, // 聽力倍率：聲音半徑 × 這個值才是拾荒者聽得到的距離（玩家自己聽的範圍不受影響）
  hearingMax: 28, // 再大聲也最多只聽得到這麼遠（格）
};

// 敵人強弱分級：越弱越不準、反應越慢、瞄準越跟不上移動中的目標
// aimError：比玩家多的散佈（度）　opening：剛發現你的第一秒再多加的散佈　react：反應時間倍率
// track：瞄準點追上目標的速度（每秒）。越小越跟不上：你橫移、奔跑時，弱的敵人會一直打在你身後
export const NPC_SKILL = {
  weak: { name: '弱', aimError: 8, opening: 5, react: 1.3, track: 2.5 },
  normal: { name: '普通', aimError: 4.5, opening: 3.5, react: 1, track: 5 },
  strong: { name: '強', aimError: 2.5, opening: 3, react: 0.85, track: 8 },
  elite: { name: '菁英', aimError: 1.2, opening: 2, react: 0.7, track: 14 }, // 傭兵
  boss: { name: 'Boss', aimError: 0.6, opening: 1.5, react: 0.6, track: 20 }, // 祠主、工頭
  // 0.56 狙擊手：用狙擊鏡瞄（開槍前紅外線要瞄滿一段時間，見 data/enemies.js 的 sniper），所以剛發現你不會更不準
  sniper: { name: '狙擊手', aimError: 0.35, opening: 0, react: 0.8, track: 12 },
  ace: { name: '王牌', aimError: 0.15, opening: 0, react: 0.6, track: 24 }, // 王牌狙擊手
};

export const CAMERA = {
  lookAhead: 0.45, // 鏡頭往滑鼠方向偏移的比例
  maxOffset: 7, // 最多偏移幾格
  aimLookAhead: 0.8,
  aimMaxOffset: 11,
  smooth: 9,
};

export const LIGHT = {
  outside: 'rgba(6, 8, 12, 0.74)', // 視野外：地形還看得到，但很暗
  edgeKeep: 0.55, // 視野最遠處保留多少亮度（0~1）
  wallLit: 0.72, // 被看到的牆面、樹的亮度
  heistOutside: 'rgba(8, 10, 14, 0.5)', // 搶劫模式（0.69）：亮一點（城市的路燈、室內的燈）
  heistEdge: 0.8,
};
