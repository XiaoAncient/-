// 第一人稱原型：數值都在這裡（地圖、槍、子彈的基本數值用遊戲本體 src/ 的，這裡只放第一人稱才需要的）
// 1 格 = 1 公尺。高度的單位也是公尺（0 = 地面）
import { B } from '../../src/sim/tiles.js';
import { LIGHT, NPC, VISION } from '../../src/config.js';

export const DT = 1 / 60;
export const WALL_H = 2.8; // 牆頂＝天花板
export const DOOR_H = 2.1;
export const TREE_H = 7;

// 每一種地物的高度。parts：[從多高, 到多高, 擋子彈, 擋視線]；r：圓的（樹、岩石），沒寫就是整格
// 畫面（fgeo.js）和子彈、視線都讀這張表，看到的高度和打得到的高度才會一致
const box = (h, bullet = true, sight = true) => ({ parts: [[0, h, bullet, sight]] });
export const SOLIDS = {
  [B.WALL]: box(WALL_H),
  [B.WINDOW]: { parts: [[0, 1, true, true], [2, WALL_H, true, true]] }, // 中間是玻璃：看得穿、打得穿
  [B.DOOR]: { parts: [[0, DOOR_H, false, true], [DOOR_H, WALL_H, true, true]] }, // 門板和原版一樣擋不住子彈
  [B.DOOR_OPEN]: { parts: [[DOOR_H, WALL_H, true, true]] },
  [B.LOCKED]: box(WALL_H),
  [B.TREE]: { r: 0.3, parts: [[0, TREE_H, true, true]] },
  [B.BUSH]: box(1.3, false, true),
  [B.ROCK]: { r: 0.42, parts: [[0, 1.15, true, true]] },
  [B.FENCE]: box(1.2, false, false),
  [B.CRATE]: box(1),
  [B.CABINET]: box(1.9, false, true),
  [B.MEDBOX]: box(1.5, false, true),
  [B.GUNBOX]: box(0.7),
  [B.SAFE]: box(0.95),
  [B.GENERATOR]: box(1.3),
  [B.STASH]: box(0.3, false, false),
  [B.BARRIER]: box(0.95),
  [B.BARRIER_DMG]: box(0.95),
  [B.WRECK]: box(1.5),
  [B.RELOADER]: box(1),
  [B.CAVE]: box(WALL_H),
};

// 身體的判定區：頭是一顆球、身體是一根圓柱
export const BODY = {
  r: 0.27,
  stand: { eye: 1.62, top: 1.46, head: 1.62 }, // top：身體（肩膀）到多高；head：頭的中心
  crouch: { eye: 1.05, top: 0.92, head: 1.06 },
  prone: { eye: 0.35, top: 0.32, head: 0.35 },
  headR: 0.16,
  // 趴著：身體在頭的後面，一節一節的球 [往後幾公尺]
  lying: [0.35, 0.7, 1.05, 1.4], lyingR: 0.2, lyingZ: 0.18,
};

// 夜晚，照原版的視野規則（src/config.js 的 VISION、LIGHT）：自己的燈照多遠、多寬，瞄準的時候比較窄、比較遠
export const NIGHT = {
  range: VISION.range, cone: VISION.coneDeg, aimRange: VISION.aimRange, aimCone: VISION.aimConeDeg,
  scope: 1.3, // 狙擊鏡：再遠一點（和原版的狙擊鏡一樣）
  keep: [0.92, LIGHT.edgeKeep], // 六成遠、最遠的地方剩多亮
  fade: 1.45, // 超過之後，到幾倍遠完全照不到
  soft: 14, edge: 0.12, // 光圈邊緣幾度變暗、外面剩多亮
  flash: 0.05, // 槍口火光照亮旁邊幾秒
};

export const TUNE = {
  sens: 1, // 滑鼠靈敏度
  fov: 80, // 視角（左右）
  view: 130, // 看得到幾公尺（霧）
  headMul: 1, // 爆頭傷害再乘多少（1 = 和原版一樣：多數槍 2 倍，狙擊槍 2.5 倍）
  recoil: 1, // 後座力（畫面往上跳）
  enemyAim: 1, // 敵人的準度誤差倍率（越大越不準）
  bright: 1, // 畫面多亮（每台螢幕不一樣）
};
// [最小, 最大, 一格, 名稱]
export const TUNE_INFO = {
  sens: [0.2, 3, 0.1, '滑鼠靈敏度'],
  fov: [60, 110, 5, '視角（度）'],
  view: [60, 200, 10, '看多遠（公尺）'],
  headMul: [0.5, 3, 0.25, '爆頭傷害倍率'],
  recoil: [0, 2, 0.1, '後座力'],
  enemyAim: [0.5, 3, 0.1, '敵人的誤差'],
  bright: [0.5, 2.5, 0.1, '亮度'],
};

// 滑鼠：擋掉瀏覽器偶爾送來的假移動量（fmouse.js）。most：一筆超過視窗的幾成；big：多大才算可疑（點）；moving：每毫秒幾點算在移動；burst：突然快幾倍；memory：看最近幾毫秒
// 沒辦法鎖滑鼠的時候：edge：畫面邊邊幾成算在邊邊；turn：一秒往左右、上下轉幾弧度
export const MOUSE = { most: 0.5, big: 70, moving: 0.6, burst: 8, memory: 40, edge: 0.04, turn: [2.4, 1.1] };

// 畫質。scale：畫面解析度的倍率、msaa：邊緣平滑、shadow：影子貼圖的大小和幾層、rays：光束（0 不做）、near：多近的樹畫細的、grass：草長到幾公尺外
export const QUALITY = {
  high: { name: '高（要有獨立顯示卡）', scale: 1, msaa: 4, shadow: 2048, layers: 3, rays: 22, near: 42, grass: 46, bloom: true },
  medium: { name: '中', scale: 0.85, msaa: 2, shadow: 1536, layers: 2, rays: 12, near: 28, grass: 32, bloom: true },
  low: { name: '低（內建顯示）', scale: 0.65, msaa: 0, shadow: 1024, layers: 1, rays: 0, near: 16, grass: 18, bloom: false },
};

export const GUNPLAY = {
  // 散佈（原版是給俯視用的，第一人稱要準很多，「瞄到頭就爆頭」才成立）
  hip: 0.55, aim: 0.2, pellet: 0.6, bloom: 0.25, move: 0.6,
  speedMul: 4, // 子彈速度（原版一秒 45～120 格，第一人稱看起來太慢）
  rangeMul: 1.8, // 射程（原版的畫面看不到那麼遠）
  // 爆頭改成瞄準之後，稀有的槍原本「比較容易爆頭」沒有了：換成後座力比較小
  rarityKick: { common: 1, uncommon: 0.92, rare: 0.84, epic: 0.76, legendary: 0.68 },
  bloomDecay: 9,
  zoom: { pistol: 1.25, smg: 1.3, shotgun: 1.2, rifle: 1.6, sniper: 4 },
  aimTime: 0.18,
  switchTime: 0.42, // 換槍：前四成放下舊的、後六成拿起新的
  stanceSpread: [1, 0.75, 0.5], // 站、蹲、趴的散佈
};

// 後座力：照真的槍算。子彈的衝量 ÷ 槍的重量 ＝ 槍往後的速度，再乘上這種槍「往上翻」的程度
// 衝量（公斤・公尺／秒）是常見彈頭重量、初速估的概略值；重量（公斤）是同類真槍的大概重量
export const IMPULSE = { '9mm': 3.3, 45: 4.6, '556': 5.8, '762': 7.8, 308: 11.6, '12g': 15, bolt: 0.6 };
// flip：每 1 公尺／秒往上幾度　side：左右亂跳（往上的幾成）　drift：固定偏右（往上的幾成）
// stay：跳上去之後不會自己回來的部分（連發要自己往下拉）　w：彈回來多快（越大越快）　push：槍身往後撞幾公尺
export const RECOIL = {
  pistol: { kg: 0.85, flip: 0.6, side: 0.3, drift: 0.05, stay: 0.2, w: 15, push: 0.03 }, // 槍輕、沒有槍托：手腕往上翻，回得快
  smg: { kg: 3, flip: 0.5, side: 0.55, drift: 0.1, stay: 0.4, w: 22, push: 0.012 }, // 一發很小，但一直抖
  rifle: { kg: 3.8, flip: 0.52, side: 0.35, drift: 0.22, stay: 0.45, w: 16, push: 0.03 }, // 連發往右上爬
  lmg: { kg: 7.5, flip: 0.6, side: 0.4, drift: 0.12, stay: 0.4, w: 16, push: 0.025 },
  shotgun: { kg: 3.3, flip: 0.95, side: 0.2, drift: 0.08, stay: 0.3, w: 9, push: 0.075 }, // 重重一撞，慢慢回來
  sniper: { kg: 4.3, flip: 1.2, side: 0.15, drift: 0.1, stay: 0.25, w: 8, push: 0.085 },
  bow: { kg: 3.5, flip: 0.5, side: 0.2, drift: 0, stay: 0.2, w: 14, push: 0.01 },
  stance: [1, 0.85, 0.5], // 站、蹲、趴：趴著有地面撐住
  hip: 1.25, // 沒有抵肩
};

// 換彈：mag 換彈匣（打光了要多拉一次槍機，比較久）、shell 一發一發塞（塞到一半可以開槍）
export const RELOAD = { shell: ['shotgun_pump'], empty: 1.25, first: 0.35 };

// 自己開槍的煙：每一發固定幾團（不看畫面更新率），往兩邊、往上散開，不要擋住準星
export const SMOKE = {
  puffs: { pistol: 1, smg: 1, rifle: 1, lmg: 1, shotgun: 3, sniper: 2 },
  size: 0.02, grow: 2.2, a: 0.06, life: 0.28, // 一開始多大（公尺）、會變大幾倍、多濃、幾秒散掉
  side: 1.5, up: 0.9, // 往旁邊、往上飄多快
  aim: 0.45, // 瞄準的時候再淡到幾成
};

// 血、斷肢。cut：打死的那一發，打到 [手腳, 身體, 頭] 有多少機會斷掉（打到身體時斷的是旁邊的手）
export const GORE = {
  cut: { shotgun: [0.95, 0.45, 0.9], sniper: [0.85, 0, 0.9], rifle: [0.35, 0, 0.12], lmg: [0.4, 0, 0.2], smg: [0.08, 0, 0], pistol: [0.05, 0, 0] },
  near: 9, // 霰彈要在幾公尺以內才打得斷
  second: 0.3, // 霰彈一次斷兩個地方的機會
  arm: 0.14, elbow: 1.12, hip: 0.82, knee: 0.5, // 手：離身體中心多遠以外；手肘、骨盆、膝蓋的高度
  hat: 0.7, // 爆頭時帽子飛掉的機會
  spurt: 1.8, // 斷口噴血幾秒
  pool: [0.62, 7], // 血灘最大半徑（公尺）、幾秒擴散完
  stains: 170, // 地上、牆上最多幾塊血跡
  gibs: 40, // 最多幾塊掉在地上的東西（舊的先消失）
};

// 探頭（Q／E）、姿勢
export const MOVES = {
  lean: 0.42, leanRoll: 13, leanTime: 0.16, leanDrop: 0.07, leanProne: 0.55, // 頭往旁邊幾公尺、歪幾度、多快、低多少、趴著剩幾成
  proneSpeed: 0.75, proneTime: 0.75, // 爬多快；趴下、爬起來要多久（這段時間不能開槍）
  proneNoise: 1,
  hide: [1, 0.85, 0.55], // 站、蹲、趴：還沒發現你的敵人看得到你的距離
};

export const LOADOUT = ['pistol_service', 'rifle_ar', 'shotgun_pump', 'sniper_bolt'];

export const PLAYER_FP = {
  reach: 2.3, // 開門（F）
  regenDelay: 6, regen: 14, // 原型還沒有醫療品：6 秒沒受傷就自己回血
};

// 敵人：先只有拾荒者
export const SCAV = {
  guns: [['pistol_old', 4], ['smg_worn', 2], ['rifle_carbine', 2], ['shotgun_double', 2]],
  sight: NPC.visionRange, coneDeg: 120, near: 2.5, // 和原版一樣：敵人在黑暗裡看不到比你更遠
  dmg: 0.6, // 打你的傷害倍率（原型沒有防彈衣可以穿）
  aimMul: 0.5, // 瞄準誤差（原版的誤差加上高低之後，8 公尺站著不動都打不太到人）
  headChance: 0.05, // 敵人打你照樣是機率爆頭，不看打到哪裡（不然準的敵人會一直爆你的頭）
  react: [0.45, 0.9],
  burst: [2, 4], pause: [0.7, 1.4],
  sleep: 70, // 比這個遠、又沒事的敵人不用算
  forget: 9, // 看不到你之後還會找幾秒
};

// 慢慢被發現（0～1，數字照原版 src/sim/ai.js 的 notice）：越近、你動得越多，漲得越快；到 look 會走過來看，到 1 就是發現了
export const AWARE = {
  near: NPC.nearRadius, nearRate: 8, // 貼著他：馬上發現
  rate: 2.4, far: 0.65, // 一秒漲多少、最遠的地方少掉幾成
  stance: [1, 0.55, 0.35], run: 1.3, still: 0.75, head: 0.6, // 站蹲趴、跑步、不動、只露出頭
  search: 1.5, // 他正在找你
  decay: 0.3, look: 0.35, lost: 0.6, // 看不到之後一秒退多少、多少會過來看、追丟的時候剩多少
  quiet: 0.25, loud: 0.45, max: 0.9, // 聽到腳步和開門、槍聲加多少，光聽聲音最多到多少
};

// 敵人說的話：和原版一樣（src/data/voices.js），每一句都有錄音（assets/fps-audio/v誰_哪一種_第幾句.mp3），改了字要重錄
export const LINES = {
  spot: ['在那裡！', '發現目標！', '有人！', '找到你了！'],
  hear: ['嗯？', '什麼聲音？', '誰在那裡？', '有動靜…'],
  lost: ['躲哪去了？', '別跑！', '追！'],
  search: ['人呢？', '出來啊！', '我知道你在附近…'],
  calm: ['大概是聽錯了。', '算了，回去守著。', '沒事了。'],
  reload: ['換彈！', '掩護我，換彈！', '彈匣空了！'],
  hurt: ['啊！', '可惡！', '我中彈了！', '呃！'],
  die: ['呃啊…', '不…', '啊——'],
  kill: ['解決了。', '倒了！', '搞定。'],
};
// 說話：幾個人的聲音、同一個人隔幾秒、叫痛隔幾秒、兩個人之間隔幾秒、多遠聽得到（公尺，喊的、平常講的）、字幕多遠還看得到
export const SAY = { voices: 4, cd: 3.5, hurtCd: 2, gap: 0.7, shout: 55, talk: 22, text: 26, calm: ['hear', 'search', 'calm', 'kill'] };

// 子彈從旁邊幾公尺內飛過去，聽得到
export const WHIZ = 1.8;

export const SPAWN_FIGHT = { id: 'V', name: '村莊外圍（馬上有敵人）', x: 148, y: 130 };
