import { ATTACHMENTS, WEAPONS, MELEE, MEDS, ITEMS } from './data/items.js';
import { gearOf } from './sim/traindrive.js';
import { SOUNDPROOF, F } from './sim/tiles.js';
import { angleDiff, lineClear } from './sim/visibility.js';
import { playerHearMul } from './sim/noise.js';
import { zoneOf } from './sim/zones.js';
import { ENEMIES } from './data/enemies.js';
import { lineText } from './data/voices.js';
import { PASS_IDS, PASS_VOICE, PASS_LINE_KEYS, passLineText } from './data/trainpass.js';
import { BAG_KINDS } from './data/heist.js';
const OTHER_HITS = 6; // 別人互打的命中聲音：每秒最多幾個（0.61）
const MEDS_NEEDLE = new Set(Object.keys(MEDS).filter((id) => MEDS[id].stim));

// 配件最多讓槍聲大幾倍（制退器）：別人聽到的槍聲不能超過原本的 × 這個
const ATT_NOISE_MAX = Math.max(1, ...Object.values(ATTACHMENTS).map((a) => a.fx.noise ?? 1));

// 音效全部用程式即時合成（Web Audio），不需要音檔。
// 聲音有方向（左右聲道看「在哪個方向」，不是看距離）、在背後的聲音比較悶、會隨距離變小、隔著牆會變悶。
// 每個聲音另外送一點到殘響（室內短而亮、室外長而暗；越遠殘響越多）。延遲的聲音一律用音訊時間排程（at 秒後），不用 setTimeout。
//   槍聲：分層合成（擊發的脆響、槍身、低頻的「砰」、尾音），每種槍不一樣；自己開槍有彈殼、上膛聲
//   殭屍、野狗、霧中人：聲帶（鋸齒波＋顫音、喉嚨的抖動）經過共振峰濾波（母音），聽起來像喉嚨發出的聲音
//   背景音：每張地圖一套（風、樹葉、坑道的滴水、遠處的警報、療養院的低鳴…），音量另外調（設定的「背景音」）

const MASTER = 0.8; // 主音量（再乘上設定裡的音量）
const AMB = 0.25; // 背景音的基準音量（再乘上設定裡的背景音量）

// 槍聲：每一種槍分開調。crack 擊發脆響的高通頻率、body 槍身（帶通）的頻率、thump 低頻的「砰」[起, 終, 長度]、tail 尾音多長、vol 音量
const GUN = {
  pistol: { crack: 3800, body: 1500, q: 1.1, bodyDur: 0.11, thump: [150, 48, 0.13], tail: 0.4, vol: 0.85 },
  smg: { crack: 4200, body: 1700, q: 1.2, bodyDur: 0.07, thump: [160, 55, 0.09], tail: 0.28, vol: 0.85 },
  rifle: { crack: 5200, body: 1250, q: 0.9, bodyDur: 0.13, thump: [115, 40, 0.17], tail: 0.65, vol: 0.95 },
  sniper: { crack: 6000, body: 950, q: 0.8, bodyDur: 0.2, thump: [85, 30, 0.32], tail: 1.2, vol: 1 },
  shotgun: { crack: 3200, body: 760, q: 0.7, bodyDur: 0.22, thump: [78, 32, 0.3], tail: 0.9, vol: 1 },
  lmg: { crack: 4800, body: 1050, q: 0.9, bodyDur: 0.14, thump: [100, 38, 0.2], tail: 0.6, vol: 0.95 },
};

// 外部的音效、音樂（0.49，出處和授權見 assets/CREDITS.md）。開遊戲時先載音效（很小），音樂要用到才載；
// 還沒載好、載不到的時候照樣用合成的聲音
export const SFX_FILES = {
  reload_pistol: 'assets/sfx/reload_pistol.wav', reload_rifle: 'assets/sfx/reload_rifle.wav', rack_shotgun: 'assets/sfx/rack_shotgun.wav',
  ui_click: 'assets/sfx/ui_click.ogg', ui_ok: 'assets/sfx/ui_ok.ogg', ui_err: 'assets/sfx/ui_err.ogg',
  // 0.51：背包、箱子打開和關上（布料、皮革、木頭、金屬扣環的聲音，比介面的「喀」柔）
  inv_bag_open: 'assets/sfx/inv_bag_open.ogg', inv_close: 'assets/sfx/inv_close.ogg', inv_corpse: 'assets/sfx/inv_corpse.ogg', inv_pile: 'assets/sfx/inv_pile.ogg',
  inv_crate: 'assets/sfx/inv_crate.ogg', inv_cabinet: 'assets/sfx/inv_cabinet.ogg', inv_latch: 'assets/sfx/inv_latch.ogg', inv_click: 'assets/sfx/inv_click.ogg',
  amb_crickets: 'assets/sfx/amb_crickets.mp3', amb_drips: 'assets/sfx/amb_drips.flac', amb_dungeon: 'assets/sfx/amb_dungeon.ogg',
};
// 0.51：槍聲的錄音（The Free Firearm Sound Library，CC0）：22 種真槍裡挑 19 種，每一種兩發（輪流放，聽起來不會一模一樣）
export const GUN_SOUNDS = ['ppq', 'bersa', '1911', '642', 'm45', 'ppsh', 'ar15', 'ak', 'sks', 'savage', 'tikka', 'mosin', 'arisaka', '1917', 'marlin', 'm12', 'nova', 'cd', 'mossberg'];
for (const g of GUN_SOUNDS) for (const k of [1, 2]) SFX_FILES[`gun_${g}_${k}`] = `assets/sfx/guns/${g}_${k}.wav`;
// 配樂：標題、安全屋、三張地圖、交戰、殭屍模式
export const MUSIC_FILES = {
  title: 'assets/music/title.ogg', safe: 'assets/music/safehouse.ogg', forest: 'assets/music/forest.ogg', mine: 'assets/music/mine.ogg',
  city: 'assets/music/city.ogg', combat: 'assets/music/combat.ogg', zombie: 'assets/music/zombie.mp3',
};
const MUSIC_LEVEL = 0.45; // 配樂的總音量（再乘設定的「音樂」）
const COMBAT_HOLD = 14; // 最後一次交戰（附近開槍、中彈）之後幾秒還是交戰的配樂
// 每一把槍用哪一種槍的錄音（s：GUN_SOUNDS 的哪一種；rate：播放速度，同一種錄音給兩把槍用時調一點分開；vol：音量）
// 照真的槍挑：老舊手槍是 .380 的小手槍、.45 的槍是 1911、左輪是 .38 左輪、衝鋒槍是瑞典 K 和波波沙、
// 突擊步槍是 AK 和 AR-15、狙擊槍是莫辛納甘和有坂、霰彈槍是三種泵動的和一把栓動的
const GUN_REC = {
  pistol_old: { s: 'bersa', rate: 0.97, vol: 0.8 }, pistol_service: { s: 'ppq', vol: 0.85 }, pistol_auto: { s: 'ppq', rate: 1.07, vol: 0.75 },
  pistol_revolver: { s: '642', rate: 0.9, vol: 1 }, pistol_45: { s: '1911', vol: 0.9 },
  smg_worn: { s: 'm45', rate: 0.96, vol: 0.75 }, smg_compact: { s: 'm45', rate: 1.06, vol: 0.72 }, smg_rapid: { s: 'ppsh', rate: 1.03, vol: 0.72 }, smg_45: { s: '1911', rate: 0.93, vol: 0.78 },
  rifle_ar: { s: 'ak', vol: 0.9 }, rifle_battle: { s: 'savage', rate: 0.9, vol: 0.95 }, rifle_556: { s: 'ar15', vol: 0.85 }, rifle_mil: { s: 'ar15', rate: 1.05, vol: 0.85 },
  rifle_carbine: { s: 'sks', rate: 1.03, vol: 0.9 }, rifle_marksman: { s: 'sks', rate: 0.9, vol: 0.92 }, rifle_dmr: { s: 'tikka', vol: 0.95 },
  sniper_bolt: { s: 'mosin', vol: 1 }, sniper_single: { s: 'arisaka', vol: 1 }, sniper_mist: { s: '1917', rate: 1.04, vol: 0.75 }, sniper_heavy: { s: '1917', rate: 0.82, vol: 1 },
  lmg_556: { s: 'ar15', rate: 0.9, vol: 0.95 },
  shotgun_pump: { s: 'm12', vol: 1 }, shotgun_police: { s: 'nova', vol: 1 }, shotgun_auto: { s: 'cd', vol: 0.95 }, shotgun_double: { s: 'mossberg', vol: 1 },
  shotgun_short: { s: 'm12', rate: 0.92, vol: 1 }, shotgun_foreman: { s: 'nova', rate: 0.9, vol: 1 },
  shotgun_drum: { s: 'cd', rate: 0.97, vol: 0.95 }, sniper_amr: { s: '1917', rate: 0.73, vol: 1 }, smg_sup556: { s: 'ar15', rate: 1.1, vol: 0.6 }, // 0.59 下水道的槍
  zw_lever: { s: 'marlin', vol: 1 }, zw_drum: { s: 'cd', rate: 1.05, vol: 0.95 }, zw_belt: { s: 'ak', rate: 0.84, vol: 1 }, zw_dual: { s: 'ppq', rate: 1.03, vol: 0.8 }, zw_amr: { s: '1917', rate: 0.78, vol: 1 },
};
// 沒有列在上面的槍：照種類
const GUN_REC_TYPE = { pistol: { s: 'ppq', vol: 0.85 }, smg: { s: 'm45', vol: 0.75 }, rifle: { s: 'ak', vol: 0.9 }, lmg: { s: 'ar15', rate: 0.9, vol: 0.95 }, sniper: { s: 'mosin', vol: 1 }, shotgun: { s: 'm12', vol: 1 } };
// 這把槍要不要加大口徑的那幾層（0.53）：步槍、機槍、狙擊槍、霰彈槍，槍聲很小的（霧中獵槍）不加
export function heavyOf(w) {
  return w && Object.hasOwn(HEAVY, w.type) && w.noise >= 45 ? HEAVY[w.type] : null;
}
export function gunRec(id) {
  const w = Object.hasOwn(WEAPONS, id) ? WEAPONS[id] : null;
  if (!w) return null;
  return (Object.hasOwn(GUN_REC, id) ? GUN_REC[id] : null) ?? GUN_REC_TYPE[w.type] ?? null;
}
// 0.53：大口徑（步槍、機槍、狙擊槍、霰彈槍）更有魄力。手槍、衝鋒槍不變
//   eq：錄音的低頻加強（[種類, 頻率, 加幾 dB, Q]）　sub：低沉的「轟」（正弦波從幾 Hz 滑到幾 Hz、多長、音量；不是雜訊，聽起來不會沙沙的）
//   low：同一段錄音放慢、只留低頻墊在下面（[速度, 留到幾 Hz, 音量, 放多久]）　echo：回音（[幾秒後, 音量]）　echo2：第二聲更遠、更悶的回音
//   wet：殘響多送一點　vol：錄音大聲一點
export const HEAVY = {
  rifle: { eq: [['lowshelf', 180, 6], ['peaking', 260, 2.5, 1], ['peaking', 2800, 2, 0.8]], sub: [140, 45, 0.22, 0.35], low: [0.55, 420, 0.4, 0.6], echo: [0.2, 0.2], wet: 0.1, vol: 1.15 },
  lmg: { eq: [['lowshelf', 170, 6], ['peaking', 250, 2.5, 1], ['peaking', 2600, 2, 0.8]], sub: [130, 42, 0.22, 0.35], low: [0.55, 400, 0.4, 0.5], echo: [0.2, 0.2], wet: 0.1, vol: 1.15 },
  // 0.53.1：狙擊槍再大聲、更低沉、擊發更脆，多一聲遠遠的回音（像在山谷裡滾過去）
  sniper: { eq: [['lowshelf', 150, 9], ['peaking', 220, 4.5, 1], ['peaking', 3200, 3.5, 0.8]], sub: [120, 30, 0.55, 0.6], low: [0.48, 380, 0.6, 1.1], echo: [0.3, 0.4], echo2: [0.75, 0.2], wet: 0.22, vol: 1.45 },
  shotgun: { eq: [['lowshelf', 150, 7], ['peaking', 300, 3.5, 0.9]], sub: [120, 36, 0.3, 0.5], low: [0.5, 340, 0.5, 0.8], echo: [0.22, 0.24], wet: 0.12, vol: 1.2 },
};

// 背包、箱子打開的聲音（容器的種類 → 錄音、音量、速度）
const INV_OPEN = {
  bag: ['inv_bag_open', 0.55, 1], crate: ['inv_crate', 0.4, 1.05], cabinet: ['inv_cabinet', 0.4, 1.1], medbox: ['inv_latch', 0.35, 1.1], gunbox: ['inv_latch', 0.4, 0.92],
  safe: ['inv_click', 0.4, 0.8], stash: ['inv_corpse', 0.45, 0.95], stashbox: ['inv_crate', 0.35, 0.9], tlocker: ['inv_cabinet', 0.4, 0.95], tbox: ['inv_crate', 0.35, 0.9], corpse: ['inv_corpse', 0.5, 1], pile: ['inv_pile', 0.45, 1],
};

// 母音的共振峰（F1、F2、F3）：喉嚨的聲音經過這些濾波，聽起來就像在「啊」「喔」「嗚」
const VOWEL = { a: [730, 1090, 2440], o: [570, 840, 2410], u: [300, 870, 2240], e: [530, 1840, 2480], i: [270, 2290, 3010], er: [490, 1350, 1690] };

// 殭屍、野獸的聲音（每一種一組）。idle 平常的低吼、alert 發現你（撲過來前）、death 死掉
//   f0、f1：音高（起、終）　dur 長度　v、v2：母音（起、終）　rat：喉嚨抖動（Hz）　ratD 抖動的深度　vib 顫音　br 氣音　lp 最高頻率　vol 音量　fm 共振峰倍率（越大越小隻）
const VOICES = {
  zombie: {
    idle: { f0: [70, 100], f1: 0.78, dur: [1.1, 1.6], v: 'o', v2: 'a', rat: 28, ratD: 0.6, vib: 5, br: 0.25, lp: 1600, vol: 0.36 },
    alert: { f0: [115, 135], f1: 1.3, dur: [0.4, 0.5], v: 'a', v2: 'e', rat: 34, ratD: 0.7, vib: 7, br: 0.3, lp: 2400, vol: 0.45 },
    death: { f0: [85, 100], f1: 0.55, dur: [0.7, 0.9], v: 'a', v2: 'u', rat: 22, ratD: 0.8, vib: 4, br: 0.4, lp: 1400, vol: 0.4 },
  },
  runner: {
    idle: { f0: [150, 190], f1: 1.2, dur: [0.45, 0.6], v: 'a', v2: 'e', rat: 40, ratD: 0.7, vib: 8, br: 0.45, lp: 3200, vol: 0.34 },
    alert: { f0: [260, 300], f1: 1.6, dur: [0.35, 0.45], v: 'e', v2: 'i', rat: 46, ratD: 0.5, vib: 9, br: 0.5, lp: 4000, vol: 0.36 },
    death: { f0: [180, 210], f1: 0.5, dur: [0.5, 0.6], v: 'a', v2: 'u', rat: 30, ratD: 0.7, vib: 6, br: 0.4, lp: 2400, vol: 0.4 },
  },
  crawler: {
    idle: { f0: [55, 70], f1: 0.85, dur: [1.2, 1.5], v: 'u', v2: 'o', rat: 18, ratD: 0.85, vib: 3, br: 0.5, lp: 1100, vol: 0.32, bubbles: 4 },
    alert: { f0: [80, 95], f1: 1.25, dur: [0.45, 0.55], v: 'o', v2: 'a', rat: 24, ratD: 0.8, vib: 4, br: 0.5, lp: 1500, vol: 0.42 },
    death: { f0: [60, 70], f1: 0.6, dur: [0.8, 1], v: 'u', v2: 'u', rat: 15, ratD: 0.9, vib: 3, br: 0.5, lp: 1000, vol: 0.38, bubbles: 6 },
  },
  bloater: {
    idle: { f0: [48, 60], f1: 0.85, dur: [1.3, 1.7], v: 'o', v2: 'u', rat: 12, ratD: 0.7, vib: 2, br: 0.35, lp: 900, vol: 0.36, bubbles: 7 },
    alert: { f0: [70, 80], f1: 1.2, dur: [0.6, 0.7], v: 'o', v2: 'a', rat: 16, ratD: 0.8, vib: 3, br: 0.4, lp: 1200, vol: 0.45, bubbles: 4 },
    death: { f0: [55, 60], f1: 0.6, dur: [0.4, 0.5], v: 'u', v2: 'u', rat: 12, ratD: 0.8, vib: 2, br: 0.4, lp: 900, vol: 0.3, bubbles: 5 },
  },
  spitter: {
    idle: { f0: [85, 100], f1: 0.9, dur: [0.9, 1.2], v: 'er', v2: 'o', rat: 30, ratD: 0.7, vib: 5, br: 0.6, lp: 1800, vol: 0.34, bubbles: 3 },
    alert: { f0: [140, 160], f1: 1.6, dur: [0.3, 0.35], v: 'a', v2: 'i', rat: 38, ratD: 0.6, vib: 6, br: 0.7, lp: 3000, vol: 0.45 },
    death: { f0: [100, 110], f1: 0.55, dur: [0.6, 0.7], v: 'er', v2: 'u', rat: 26, ratD: 0.8, vib: 4, br: 0.6, lp: 1500, vol: 0.38, bubbles: 4 },
  },
  armored: {
    idle: { f0: [65, 85], f1: 0.8, dur: [1.2, 1.6], v: 'o', v2: 'u', rat: 26, ratD: 0.6, vib: 4, br: 0.2, lp: 700, vol: 0.38 },
    alert: { f0: [100, 115], f1: 1.25, dur: [0.45, 0.55], v: 'o', v2: 'a', rat: 30, ratD: 0.7, vib: 6, br: 0.25, lp: 900, vol: 0.48 },
    death: { f0: [80, 90], f1: 0.55, dur: [0.7, 0.9], v: 'o', v2: 'u', rat: 20, ratD: 0.8, vib: 4, br: 0.3, lp: 700, vol: 0.4 },
  },
  screamer: {
    idle: { f0: [120, 150], f1: 1.1, dur: [0.8, 1.1], v: 'e', v2: 'a', rat: 20, ratD: 0.4, vib: 6, br: 0.4, lp: 3500, vol: 0.3, fm: 1.15 },
    alert: { f0: [380, 430], f1: 1.6, dur: [1, 1.2], v: 'a', v2: 'i', rat: 0, vib: 7, vibD: 0.06, br: 0.35, lp: 5500, vol: 0.28, fm: 1.15, harsh: 1.5 },
    death: { f0: [300, 340], f1: 0.4, dur: [0.6, 0.7], v: 'a', v2: 'u', rat: 18, ratD: 0.5, vib: 6, br: 0.4, lp: 4000, vol: 0.45, fm: 1.15 },
  },
  // 重屍：很低、很粗的吼聲（共振峰低：很大隻）
  tank: {
    idle: { f0: [45, 58], f1: 0.8, dur: [1.4, 1.9], v: 'o', v2: 'u', rat: 16, ratD: 0.85, vib: 2, br: 0.3, lp: 800, vol: 0.45, fm: 0.75 },
    alert: { f0: [70, 82], f1: 1.15, dur: [0.7, 0.9], v: 'a', v2: 'o', rat: 20, ratD: 0.9, vib: 3, br: 0.35, lp: 1100, vol: 0.6, fm: 0.75 },
    death: { f0: [55, 62], f1: 0.5, dur: [1.1, 1.4], v: 'o', v2: 'u', rat: 14, ratD: 0.9, vib: 2, br: 0.4, lp: 800, vol: 0.5, fm: 0.75 },
  },
  // 跳屍：尖細、急促的嘶吼
  jumper: {
    idle: { f0: [170, 210], f1: 1.15, dur: [0.35, 0.5], v: 'e', v2: 'i', rat: 44, ratD: 0.6, vib: 9, br: 0.55, lp: 3800, vol: 0.3, fm: 1.1 },
    alert: { f0: [320, 380], f1: 1.5, dur: [0.4, 0.5], v: 'a', v2: 'i', rat: 0, vib: 10, vibD: 0.05, br: 0.45, lp: 5200, vol: 0.34, fm: 1.1, harsh: 1.3 },
    death: { f0: [220, 250], f1: 0.45, dur: [0.45, 0.55], v: 'e', v2: 'u', rat: 30, ratD: 0.6, vib: 7, br: 0.5, lp: 3000, vol: 0.4, fm: 1.1 },
  },
  // 纏人屍：濕濕的、咕嚕咕嚕的喘氣
  grabber: {
    idle: { f0: [75, 95], f1: 0.95, dur: [1, 1.3], v: 'er', v2: 'u', rat: 34, ratD: 0.75, vib: 4, br: 0.6, lp: 1500, vol: 0.34, bubbles: 5 },
    alert: { f0: [120, 140], f1: 1.35, dur: [0.5, 0.6], v: 'o', v2: 'a', rat: 36, ratD: 0.7, vib: 5, br: 0.6, lp: 2200, vol: 0.45, bubbles: 3 },
    death: { f0: [90, 100], f1: 0.55, dur: [0.7, 0.9], v: 'er', v2: 'u', rat: 24, ratD: 0.8, vib: 4, br: 0.6, lp: 1300, vol: 0.4, bubbles: 6 },
  },
  dog: {
    idle: { f0: [85, 95], f1: 1, dur: [0.6, 0.8], v: 'u', v2: 'u', rat: 30, ratD: 0.9, vib: 3, br: 0.3, lp: 900, vol: 0.32, fm: 1.4 },
    alert: { f0: [80, 90], f1: 1.1, dur: [0.55, 0.65], v: 'u', v2: 'o', rat: 32, ratD: 0.95, vib: 4, br: 0.4, lp: 1200, vol: 0.45, fm: 1.4 },
    death: { f0: [600, 700], f1: 0.6, dur: [0.3, 0.4], v: 'i', v2: 'u', rat: 0, vib: 9, vibD: 0.05, br: 0.3, lp: 4500, vol: 0.4, fm: 1.4 },
  },
  mistman: {
    idle: { f0: [180, 220], f1: 0.8, dur: [1, 1.3], v: 'u', v2: 'o', rat: 12, ratD: 0.3, vib: 5, vibD: 0.08, br: 0.7, lp: 2500, vol: 0.25, fm: 1.2 },
    alert: { f0: [500, 560], f1: 1.9, dur: [0.55, 0.65], v: 'a', v2: 'i', rat: 0, vib: 11, vibD: 0.07, br: 0.5, lp: 6500, vol: 0.35, fm: 1.2, harsh: 1.5 },
    death: { f0: [420, 480], f1: 0.3, dur: [0.9, 1.1], v: 'i', v2: 'u', rat: 10, ratD: 0.4, vib: 6, br: 0.6, lp: 6000, vol: 0.5, fm: 1.2 },
  },
  bear: {
    idle: { f0: [60, 70], f1: 0.85, dur: [1, 1.3], v: 'o', v2: 'u', rat: 22, ratD: 0.8, vib: 3, br: 0.4, lp: 900, vol: 0.4, fm: 0.8 },
    alert: { f0: [95, 110], f1: 0.6, dur: [0.9, 1.1], v: 'a', v2: 'o', rat: 26, ratD: 0.9, vib: 4, br: 0.5, lp: 1500, vol: 0.6, fm: 0.8 },
    death: { f0: [80, 90], f1: 0.5, dur: [1.1, 1.3], v: 'a', v2: 'u', rat: 18, ratD: 0.9, vib: 3, br: 0.5, lp: 1100, vol: 0.5, fm: 0.8 },
  },
};
// 其他長得像霧屍的（病患、院長、變異體）用哪一組聲音
const VOICE_OF = { shade: 'jumper', snagger: 'grabber', patient: 'runner', director: 'zombie', mutant: 'bear', sewerhunter: 'runner', sewerpouncer: 'jumper', sewerlurker: 'grabber', sewerboss: 'bear', butcher: 'tank', plague: 'bloater', summoner: 'screamer', giant: 'tank', stitch: 'bloater', stitchling: 'crawler', burner: 'armored', fireman: 'armored', warden: 'runner', mistmother: 'mistman' };
const voiceSet = (type) => VOICES[type] ?? VOICES[VOICE_OF[type]] ?? null;

const rnd = (lo, hi) => lo + Math.random() * (hi - lo);
// 0.93 火車模式的近戰：破風聲照武器的輕重（f 頻率、dur 長短、vol 大小、low 低音那一層）
const TM_WHOOSH = { light: { f: 2600, dur: 0.06, vol: 0.18, low: 0 }, medium: { f: 1600, dur: 0.1, vol: 0.26, low: 0 }, heavy: { f: 1000, dur: 0.16, vol: 0.32, low: 0.16 }, massive: { f: 650, dur: 0.22, vol: 0.36, low: 0.28 } };
const pick = (r) => (Array.isArray(r) ? rnd(r[0], r[1]) : r);

// 加班回合的人講話的音高（AI wang 低沉）
const OT_PITCH = { aiwang: 92, ot_ccw: 130, ot_cto: 108, ot_maran: 104, ot_sch: 126, ot_zhu: 114, ot_boss: 98 };

export class Sound {
  constructor() {
    this.ctx = null;
    this.volume = 1;
    this.ambVolume = 0.6;
    this.scene = null; // 現在的背景音（地圖）
    this.indoor = false; // 聽的人在室內（殘響比較短）
    this.envT = 0;
    this.vocals = []; // 最近播過的殭屍叫聲的時間（一秒內不要疊太多）
    this.buffers = {}; // 載好的錄音（音效、音樂、環境音）
    this.loading = {};
    this.loadErrors = {};
    this.musicVol = 0.5;
    this.music = null; // 現在的配樂 { name, src, gain }
    this.musicWant = null;
    this.combatUntil = 0; // 交戰的配樂放到什麼時候（音訊時鐘）
  }

  // 音樂的音量（0～1）
  setMusic(v) {
    this.musicVol = v;
    if (this.musicBus) this.musicBus.gain.value = MUSIC_LEVEL * v;
  }

  // 載一段錄音（同一段只載一次）；瀏覽器以外（測試）不載
  // music：配樂（用比較低的取樣率解碼，省記憶體）
  load(name, url, music = name.startsWith('music_')) {
    if (this.buffers[name] || this.loading[name] || !this.ctx || typeof document === 'undefined' || typeof fetch !== 'function') return this.loading[name] ?? Promise.resolve(this.buffers[name] ?? null);
    this.loading[name] = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => this.decoder(music).decodeAudioData(b))
      .then((buf) => {
        this.buffers[name] = buf;
        return buf;
      })
      .catch((e) => {
        this.loadErrors[name] = String(e && e.message ? e.message : e); // 載不到：用合成的（原因記下來，測試看得到）
        return null;
      });
    return this.loading[name];
  }

  // 解碼用離線的音訊（解出來的錄音哪一個都能播；有的瀏覽器在沒有喇叭的時候，正式的那個會一直解不完）
  // music：配樂用 32 kHz（背景音樂聽不太出來，記憶體少三分之一）
  decoder(music = false) {
    const key = music ? 'decMusic' : 'dec';
    if (!this[key]) this[key] = typeof OfflineAudioContext === 'function' ? new OfflineAudioContext(1, 1, music ? Math.min(32000, this.ctx.sampleRate) : this.ctx.sampleRate) : this.ctx;
    return this[key];
  }

  // 不用的錄音丟掉（下次要用再載）
  forget(name) {
    delete this.buffers[name];
    delete this.loading[name];
  }

  // 播一段錄音（照 s 的音量、左右、悶的程度、殘響）。沒有這段錄音：回傳 false（照合成的）
  sample(name, s, o = {}) {
    const buf = this.buffers[name];
    if (!buf || !this.ctx) return false;
    const ctx = this.ctx;
    const t = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(20000, s.cutoff ?? 20000);
    const g = ctx.createGain();
    g.gain.value = Math.min(2, Math.max(0, (o.vol ?? 1) * (s.vol ?? 1)));
    // eq：[[種類, 頻率, 加幾 dB, Q], …]（大口徑的槍加強低頻）
    let head = src;
    for (const [type, freq, gain, q] of o.eq ?? []) {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = freq;
      b.gain.value = gain;
      if (q) b.Q.value = q;
      head.connect(b);
      head = b;
    }
    head.connect(f).connect(g).connect(this.out(s, o.bus));
    src.start(t);
    // dur：只放這麼長（後半段淡出），不會整段錄音放完（大口徑的低音層）
    if (o.dur) {
      g.gain.setValueAtTime(g.gain.value, t + o.dur * 0.5);
      g.gain.linearRampToValueAtTime(0.0001, t + o.dur);
      src.stop(t + o.dur + 0.02);
    }
    return true;
  }

  // 背包、箱子：打開（kind：bag 自己的背包，或容器的種類）、關上。0.51：以前是介面的「喀」，太刺耳
  bag(open, kind = 'bag') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const s = { vol: 1, pan: 0, wet: 0.02, cutoff: 7000 };
    if (!open) return this.sample('inv_close', s, { vol: 0.35, rate: 1.1 });
    const [name, vol, rate] = Object.hasOwn(INV_OPEN, kind) ? INV_OPEN[kind] : INV_OPEN.bag;
    this.sample(name, s, { vol, rate: rate * rnd(0.97, 1.03) });
  }

  // 介面的聲音：click 按鈕、ok 成功、err 不行
  ui(kind) {
    if (!this.ctx || this.ctx.state !== 'running') return; // 單人暫停：聲音停住了（不要疊起來，繼續時一次響）
    this.sample(`ui_${kind}`, { vol: 1, pan: 0, wet: 0 }, { vol: kind === 'click' ? 0.35 : 0.5 });
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = MASTER * v;
  }

  // 背景音的音量（0～1）
  setAmbience(v) {
    this.ambVolume = v;
    if (this.ambBus) this.ambBus.gain.value = AMB * v;
  }

  suspend() {
    if (this.ctx && this.ctx.suspend) this.ctx.suspend();
  }

  // 瀏覽器規定要使用者點擊之後才能發出聲音。ctx：測試用（離線算出聲音）
  start(ctx) {
    if (this.ctx) {
      if (this.ctx.resume) this.ctx.resume();
      return;
    }
    if (!ctx) {
      const Ctx = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
      if (!Ctx) return;
      ctx = new Ctx();
    }
    this.ctx = ctx;
    // 最後加一道壓縮器，很多聲音同時響時不會爆音
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.ratio.value = 12;
    this.limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = MASTER * this.volume;
    this.master.connect(this.limiter);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = AMB * this.ambVolume;
    this.ambBus.connect(this.master);
    // 雜訊：白（脆響、沙沙聲）、粉紅（風）、棕（低沉的隆隆聲）
    const sr = ctx.sampleRate;
    this.noise = this.makeNoise(sr * 2, 'white');
    this.pink = this.makeNoise(sr * 4, 'pink');
    this.brown = this.makeNoise(sr * 4, 'brown');
    // 殘響：室內短而亮、室外長而暗
    this.rooms = { in: this.makeRoom(0.7, 0.55), out: this.makeRoom(2.2, 0.25) };
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = MUSIC_LEVEL * this.musicVol;
    this.musicBus.connect(this.master);
    for (const [name, url] of Object.entries(SFX_FILES)) if (!name.startsWith('amb_')) this.load(name, url); // 環境音（比較大）用到才載
  }

  makeNoise(len, color) {
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      } else if (color === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  // 殘響：衰減的雜訊當作房間的回音。bright 越大越亮（室內）
  makeRoom(seconds, bright) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = 1 - i / len;
        lp += ((Math.random() * 2 - 1) - lp) * bright;
        d[i] = lp * k * k * k;
      }
    }
    const input = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const out = ctx.createGain();
    out.gain.value = 0.7;
    input.connect(conv).connect(out).connect(this.master);
    return { input };
  }

  // 一個聲音的出口：左右聲道、送一點到殘響
  out(s, bus = this.sfx) {
    const pn = this.ctx.createStereoPanner();
    pn.pan.value = Math.max(-1, Math.min(1, s.pan ?? 0));
    pn.connect(bus);
    const wet = (s.wet ?? 0.1) * (bus === this.ambBus ? AMB * this.ambVolume : 1); // 背景音的殘響也照背景音量
    if (wet > 0.01) {
      const g = this.ctx.createGain();
      g.gain.value = wet;
      pn.connect(g);
      g.connect((this.indoor ? this.rooms.in : this.rooms.out).input);
    }
    return pn;
  }

  envelope(gain, t, vol, attack, dur) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  // 一段雜訊。o：{ dur, attack, vol, at（幾秒後）, filter（lowpass/highpass/bandpass）, freq, q, buf, rate, bus }
  // 距離、隔牆讓聲音變悶（s.cutoff）：不是低通的濾波器後面再加一道低通
  noise2(s, o) {
    const ctx = this.ctx;
    const t = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = o.buf ?? this.noise;
    src.playbackRate.value = o.rate ?? 0.8 + Math.random() * 0.4;
    const type = o.filter ?? 'lowpass';
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = type === 'lowpass' ? Math.min(o.freq ?? 20000, s.cutoff ?? 20000) : o.freq;
    if (o.freq1) {
      f.frequency.setValueAtTime(f.frequency.value, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freq1), t + o.dur); // 0.93：破風聲越揮越低
    }
    if (o.q) f.Q.value = o.q;
    let last = f;
    if (type !== 'lowpass' && s.cutoff && s.cutoff < 12000) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = s.cutoff;
      f.connect(lp);
      last = lp;
    }
    const g = ctx.createGain();
    this.envelope(g, t, (o.vol ?? 1) * s.vol, o.attack ?? 0.002, o.dur);
    src.connect(f);
    last.connect(g).connect(this.out(s, o.bus));
    const need = o.dur * src.playbackRate.value + 0.05;
    if (need > src.buffer.duration) src.loop = true; // 比雜訊素材還長：循環播放（不然會突然斷掉）
    src.start(t, Math.random() * Math.max(0, src.buffer.duration - (src.loop ? 0.05 : need)));
    src.stop(t + o.dur + 0.05);
  }

  // 舊的寫法（一段低通的雜訊）
  burst(s, dur, attack = 0.002, cutoff = s.cutoff, at = 0) {
    this.noise2({ ...s, cutoff: Math.min(cutoff ?? 20000, s.cutoff ?? 20000) }, { dur, attack, at, vol: 1 });
  }

  tone(s, type, f0, f1, dur, vol, cutoff = 4000, at = 0, bus) {
    const ctx = this.ctx;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(cutoff, s.cutoff ?? 20000);
    const g = ctx.createGain();
    this.envelope(g, t, vol, 0.003, dur);
    o.connect(f).connect(g).connect(this.out(s, bus));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // 喉嚨的聲音：鋸齒波（聲帶）＋顫音、喉嚨的抖動（音量很快地一大一小），經過三個共振峰（母音）。
  // 共振峰會從 v 滑到 v2（「喔—啊」），音高從 f0 滑到 f0 × f1
  voice(s, o, at = 0, bus) {
    const ctx = this.ctx;
    const t = ctx.currentTime + at;
    const dur = o.dur;
    const f0 = o.f0;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f0 * (o.f1 ?? 1), t + dur);
    const stop = t + dur + 0.1;
    if (o.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vib * rnd(0.85, 1.15);
      const lg = ctx.createGain();
      lg.gain.value = f0 * (o.vibD ?? 0.035);
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(stop);
    }
    const src = ctx.createGain();
    if (o.rat) {
      // 喉嚨抖動：音量用方波一大一小（「呃呃呃」的沙啞）
      const depth = o.ratD ?? 0.5;
      src.gain.value = 1 - depth / 2;
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = o.rat * rnd(0.85, 1.15);
      const lg = ctx.createGain();
      lg.gain.value = depth / 2;
      lfo.connect(lg).connect(src.gain);
      lfo.start(t);
      lfo.stop(stop);
    }
    osc.connect(src);
    // 比較刺耳的叫聲：再疊一個音高 × harsh 的聲帶
    let osc2 = null;
    if (o.harsh) {
      osc2 = ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.setValueAtTime(f0 * o.harsh * 1.01, t);
      osc2.frequency.linearRampToValueAtTime(f0 * (o.f1 ?? 1) * o.harsh, t + dur);
      const h = ctx.createGain();
      h.gain.value = 0.35;
      osc2.connect(h).connect(src);
    }
    const mix = ctx.createGain();
    const fm = o.fm ?? 1;
    const A = VOWEL[o.v] ?? VOWEL.a;
    const Bv = VOWEL[o.v2 ?? o.v] ?? A;
    [[6, 1], [8, 0.55], [10, 0.25]].forEach(([q, amp], k) => {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(A[k] * fm, t);
      bp.frequency.linearRampToValueAtTime(Bv[k] * fm, t + dur);
      bp.Q.value = q;
      const ga = ctx.createGain();
      ga.gain.value = amp * 4; // 帶通濾波會吃掉很多音量，補回來
      src.connect(bp).connect(ga).connect(mix);
    });
    if (o.br) {
      // 氣音：雜訊經過第二個共振峰
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true; // 叫得比較久的（爬屍、爆屍）也不會斷掉
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = A[1] * fm;
      bp.Q.value = 1.5;
      const g = ctx.createGain();
      g.gain.value = o.br;
      n.connect(bp).connect(g).connect(mix);
      n.start(t, Math.random() * 0.5);
      n.stop(stop);
    }
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(o.lp ?? 8000, s.cutoff ?? 20000);
    const g = ctx.createGain();
    const vol = Math.max(0.0002, (o.vol ?? 0.3) * s.vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.12, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(vol * 0.7, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mix.connect(lp).connect(g).connect(this.out(s, bus));
    osc.start(t);
    osc.stop(stop);
    if (osc2) {
      osc2.start(t);
      osc2.stop(stop);
    }
    // 冒泡（爬屍、爆屍、吐酸屍）：一串小小的「啵」
    for (let i = 0; i < (o.bubbles ?? 0); i++) {
      const f = rnd(180, 520);
      this.tone({ ...s, wet: 0.05 }, 'sine', f, f * 1.6, 0.04, vol * 0.5, 2000, at + rnd(0.05, dur), bus);
    }
  }

  // 殭屍、野獸叫一聲：kind 是 idle、alert、death。一秒內最多疊 6 聲（一大群的時候不要糊成一片）
  creature(s, type, kind, at = 0, bus) {
    const set = voiceSet(type);
    if (!set) return false;
    const now = this.ctx.currentTime;
    this.vocals = this.vocals.filter((v) => now - v < 1);
    if (this.vocals.length >= 6 && kind !== 'death') return false;
    this.vocals.push(now);
    const p = set[kind] ?? set.idle;
    this.voice(s, { ...p, f0: pick(p.f0), dur: pick(p.dur), vol: p.vol * 0.8 }, at, bus);
    return true;
  }

  handle(events, world) {
    if (!this.ctx) return;
    this.tmHits = 0; // 0.93.2 這一幀放了幾個近戰打中的聲音
    const p = world.viewer ?? world.player; // 觀戰中：聽正在看的人聽到的
    if (!p) return;
    if (!world.safehouse) {
      for (const ev of events) {
        const near = ev.type === 'muzzle' && Number.isFinite(ev.sx) && Math.hypot(ev.sx - p.x, ev.sy - p.y) < 30;
        const fight = ev.type === 'hit' && ev.by > 0 && ev.by !== ev.id && (ev.id === p.id || ev.by === p.id); // 打太多針、火燒自己不算
        if (near || fight) this.combatUntil = this.ctx.currentTime + COMBAT_HOLD;
      }
    }
    // 霰彈一次好幾顆彈丸命中：命中音效、受傷音效每一批只播一次，不要疊加
    let confirm = 0;
    let confirmHead = false;
    let hurt = 0;
    const armorHits = new Map(); // 打在人身上的聲音（0.61）：同一個人一批（霰彈）只播最痛的那一下
    const flat = { pan: 0, wet: 0, vol: 1 }; // 介面的聲音（沒有方向、沒有殘響）
    let shields = 0; // 打在盾牌上（0.67）：一批最多播 3 聲
    // 殭屍模式：木板被拆、釘回去的同時也有一聲 impact，那一聲不要再播（zboard 會播木頭的聲音）
    this.boardAt = events.filter((e) => e.type === 'zboard');
    this.sayAt = events.filter((e) => e.type === 'say'); // 敵人說話：同一個地方的喊叫聲（shout）就不再播
    for (const ev of events) {
      if (ev.type === 'muzzle') this.gunshot(world, ev, p);
      else if (ev.type === 'slash') this.slash(world, ev, p);
      else if (ev.type === 'tboiler' && ev.hp > 0) { // 0.96 鍋爐被打了：警報（兩個音）
        const s = { vol: 1, pan: 0, cutoff: 5000, wet: 0.05 };
        this.tone(s, 'square', 620, 620, 0.16, 0.05, 3000);
        this.tone(s, 'square', 460, 460, 0.16, 0.05, 3000, 0.18);
      } else if (ev.type === 'tboom') { // 0.96 鍋爐爆了
        const s = { vol: 1, pan: 0, cutoff: 4000, wet: 0.2 };
        this.tone(s, 'sine', 60, 25, 1.2, 0.9, 400);
        this.noise2(s, { dur: 1.4, vol: 0.9, filter: 'lowpass', freq: 900, freq1: 200, buf: this.brown });
        this.noise2(s, { dur: 0.8, attack: 0.05, vol: 0.5, filter: 'highpass', freq: 1800, at: 0.1 });
      } else if (ev.type === 'tpasscry') this.passVoice(world, ev, p, 'cry'); // 0.94 火車模式的乘客
      else if (ev.type === 'tpasshurt') this.passVoice(world, ev, p, 'hurt');
      else if (ev.type === 'tpassdie') this.passVoice(world, ev, p, 'die');
      else if (ev.type === 'tpasson' || ev.type === 'tpassoff') this.tone({ vol: 1, pan: 0, cutoff: 7000, wet: 0.03 }, 'triangle', 660, 880, 0.18, 0.08, 6000);
      else if (ev.type === 'tmswing') this.tmSwing(world, ev, p); // 0.93 火車模式的近戰
      else if (ev.type === 'tmhit') this.tmHit(world, ev, p);
      else if (ev.type === 'tmshove') this.tmShove(world, ev, p);
      else if (ev.type === 'tmwhiff') this.tmWhiff(world, ev, p);
      else if (ev.type === 'tmslam') this.tmSlam(world, ev, p);
      else if (ev.type === 'tmburst') this.tmBurst(world, ev, p);
      else if (ev.type === 'tmcharged' && ev.id === p.id) this.tmCharged();
      else if (ev.type === 'tmtired' && ev.id === p.id) this.tmBreath(0);
      else if (ev.type === 'tmlost' && ev.id === p.id) this.tone({ vol: 1, pan: 0, cutoff: 6000, wet: 0.02 }, 'triangle', 500, 300, 0.12, 0.08, 2000);
      else if (ev.type === 'lunge') this.lunge(world, ev, p);
      else if (ev.type === 'explode') this.explosion(world, ev, p);
      else if (ev.type === 'stun') this.stunThud(world, ev, p);
      else if (ev.type === 'throw') this.whoosh(world, ev, p);
      else if (ev.type === 'land' && ev.kind === 'molotov') this.shatter(world, ev, p);
      else if (ev.type === 'land' && ev.kind === 'decoy') this.decoyJingle(world, ev, p);
      else if (ev.type === 'land') this.clink(world, ev, p);
      else if (ev.type === 'zap') this.zap(world, ev, p);
      else if (ev.type === 'zpap' && ev.id === p.id) this.papMachine(ev.level ?? 1);
      else if (ev.type === 'flash') this.flashbang(world, ev, p);
      else if (ev.type === 'ignite') this.whoomp(world, ev, p);
      else if (ev.type === 'blinded' && ev.id === world.player.id && !world.viewer) this.tinnitus(ev.k);
      else if (ev.type === 'fracture' && ev.id === p.id) this.snap();
      else if (ev.type === 'smoke') this.hiss(world, ev, p);
      else if (ev.type === 'bite') this.bite(world, ev, p);
      else if (ev.type === 'death') this.death(world, ev, p);
      else if (ev.type === 'extractOpen' && ev.kind === 'train') this.whistle(world, ev, p);
      else if (ev.type === 'extracted' && ev.id === p.id) this.tone(flat, 'sine', 440, 880, 0.6, 0.12, 4000);
      // 殭屍模式
      else if (ev.type === 'zround') ev.ot ? this.officeRing() : this.roundBell(ev.dogs, ev.sp);
      // 搶劫模式（0.64）：警報、警笛、鑽頭卡住、打破玻璃、搬上車、門禁卡、干擾器
      else if (ev.type === 'hsAlarm') this.alarmBell();
      else if (ev.type === 'hsPhase') ev.phase === 2 ? this.assaultSiren() : this.roundEnd();
      else if (ev.type === 'hsJam') this.jamBeep(world, ev, p);
      else if (ev.type === 'hsSmash' || ev.type === 'hsGlass') this.shatter(world, ev, p); // 0.70 窗戶被打破：一樣的玻璃聲
      else if (ev.type === 'hsSentry' && ev.kind === 3) this.turretBreak(world, ev, p); // 0.72 砲塔被打壞
      else if (ev.type === 'hsSentry' && ev.id === p.id) this.racked(); // 0.70 窗戶被打破：一樣的玻璃聲
      else if (ev.type === 'hsSecure') this.pickupJingle('');
      else if (ev.type === 'hsOpen') this.powerOn();
      else if (ev.type === 'hsCard' || ev.type === 'hsCardDoor' || ev.type === 'hsFix') this.cardBeep();
      else if ((ev.type === 'hsBag' || ev.type === 'hsDep' || ev.type === 'hsUse' || ev.type === 'hsAmmo') && ev.id === p.id) this.racked();
      else if (ev.type === 'hsEcm') this.ecmPulse(world, ev, p);
      // 0.66 潛入：呼叫器、平民尖叫、綁人、戴面具、重播畫面、問出密碼、監視器被打壞
      else if (ev.type === 'hsPager') this.pagerBuzz();
      else if (ev.type === 'hsTaseW') this.taserWarn(world, ev, p); // 0.67 特殊警察
      else if (ev.type === 'hsTase') this.taserZap(world, ev, p);
      else if (ev.type === 'hsCloak') this.cloakerCharge(world, ev, p);
      else if (ev.type === 'hsKick') this.cloakerKick(world, ev, p);
      else if (ev.type === 'tkick' || ev.type === 'tsmash') this.cloakerKick(world, ev, p); // 0.78 火車模式：踹下車、車頭撞飛
      else if (ev.type === 'tgear') this.gearShift();
      else if (ev.type === 'twhistle') this.steamWhistle(ev.go ? 2.2 : 1.3); // 0.79 搜刮站的汽笛
      else if (ev.type === 'thorn') this.steamWhistle(2.4); // 1.28.0 驅屍汽笛（長長的一聲）
      else if (ev.type === 'tvent') this.hiss(world, ev, p); // 1.28.0 蒸汽噴口
      else if (ev.type === 'twinzap') this.elecZap(world, ev, p); // 1.32.0 電網
      else if (ev.type === 'hsShield') { if (++shields <= 3) this.shieldPing(world, ev, p); }
      else if (ev.type === 'hsTrade') this.cardBeep();
      else if (ev.type === 'hsScream') this.civScream(world, ev, p);
      else if ((ev.type === 'hsTie' || ev.type === 'hsMask') && ev.id === p.id) this.racked();
      else if (ev.type === 'hsLoop' || ev.type === 'hsCode' || ev.type === 'hsPagerOk' || ev.type === 'hsFile') this.cardBeep();
      else if (ev.type === 'hsPick' && ev.id === p.id) this.racked(); // 0.74 撬開後門（只有自己聽得到）
      else if ((ev.type === 'hsBody' || ev.type === 'hsDump' || ev.type === 'hsSubdue') && ev.id === p.id) this.racked(); // 0.75 屍袋、制伏
      else if (ev.type === 'hsLocker' && ev.kind === 1 + BAG_KINDS.indexOf('file')) this.pickupJingle(''); // 0.68 關鍵證物
      else if (ev.type === 'hsLocker' && ev.id === p.id) this.racked();
      else if (ev.type === 'hsCamDead') this.shatter(world, ev, p);
      else if (ev.type === 'hsOver') ev.won ? this.pickupJingle('double') : this.sadTrombone();
      else if (ev.type === 'zpowerOff') this.powerOff();
      else if (ev.type === 'zjump' || ev.type === 'troofDrop') this.jumpDrop(world, ev, p); // 1.10.0 車頂的殭屍跳下來
      else if (ev.type === 'troof') this.roofSteps(world, ev, p); // 1.10.0 車頂的腳步聲
      else if (ev.type === 'tsplash') this.splash(world, ev, p); // 1.10.0 掉進河裡
      else if (ev.type === 'tdevc' && ev.c === 0) this.brake(); // 1.11.0 停車：煞車聲
      else if (ev.type === 'zotCast') this.otCast(world, ev, p);
      else if (ev.type === 'zotHit') this.otImpact(world, ev, p);
      else if (ev.type === 'zotPie' && ev.id === p.id) this.sadBlip();
      else if (ev.type === 'zotLamp') this.lampClick(ev.on);
      else if (ev.type === 'zotEnd') ev.how === 'pay' ? this.sadTrombone() : this.offWork();
      else if (ev.type === 'zotRehire' || ev.type === 'zotFine') this.otChime(world, ev, p);
      else if (ev.type === 'zroundEnd') this.roundEnd();
      else if (ev.type === 'zboard') this.board(world, ev, p);
      else if (ev.type === 'zbox') this.mysteryBox(world, ev, p);
      else if ((ev.type === 'zgun' || ev.type === 'zammo') && ev.id === p.id) this.racked();
      else if (ev.type === 'zbuy' && ev.id === p.id) this.chalk();
      else if (ev.type === 'zdoor') this.buyDoor(world, ev, p);
      else if (ev.type === 'zperk' && ev.id === p.id) this.drink();
      else if (ev.type === 'zpower') this.powerOn();
      else if (ev.type === 'zdrop' && ev.quiet) this.tdropAppear(world, ev, p); // 1.12.0 火車模式的掉落：小小一聲
      else if (ev.type === 'zdrop') this.dropAppear(world, ev, p);
      else if (ev.type === 'tloot' && ev.id === p.id) this.tlootPick(); // 1.12.0 撿到殭屍掉的
      else if (ev.type === 'tturretOff') this.lampClick(ev.on); // 1.12.0 砲塔的開關
      else if (ev.type === 'zpickup') this.pickupJingle(ev.kind);
      else if (ev.type === 'zdog') this.dogSpawn(world, ev, p);
      else if (ev.type === 'zspit') this.spitHork(world, ev, p);
      else if (ev.type === 'zacidw') this.hiss(world, { x: ev.tx, y: ev.ty }, p); // 1.35.0 腐蝕液融木板：滋滋的聲音
      else if (ev.type === 'zleap') this.leapCrouch(world, ev, p);
      else if (ev.type === 'zboss') this.bossArrive(world, ev, p);
      else if (ev.type === 'zbossDown') this.bossDown();
      else if (ev.type === 'zsummon') this.summonChant(world, ev, p);
      else if (ev.type === 'zslamW') this.slamWindup(world, ev, p);
      else if (ev.type === 'zslam') this.slamHit(world, ev, p);
      else if (ev.type === 'zvanish') this.vanishWhoosh(world, ev, p);
      else if (ev.type === 'zsplit') this.splitSplat(world, ev, p);
      else if (ev.type === 'ztrap') this.trapSound(world, ev, p);
      else if (ev.type === 'zgrab') this.grabbed(world, ev, p);
      else if (ev.type === 'zhookW') this.hookWindup(world, ev, p);
      else if (ev.type === 'zhookFly') this.hookThrow(world, ev, p);
      else if (ev.type === 'zhook') this.hookSnag(world, ev, p);
      else if (ev.type === 'zturret') this.turretDeploy(world, ev, p);
      else if (ev.type === 'zturretEnd') this.turretDown(world, ev, p);
      else if (ev.type === 'zturretHit') this.turretClang(world, ev, p);
      else if (ev.type === 'zflame') this.flameRoar(world, ev, p);
      else if (ev.type === 'zfuelOut') this.fuelOut(world, ev, p);
      else if (ev.type === 'zturretBreak') this.turretBreak(world, ev, p);
      else if (ev.type === 'zturretFix' || ev.type === 'zturretUp') this.turretFix(world, ev, p);
      else if (ev.type === 'zvest') this.turretClang(world, ev, p); // 防彈衣碎掉：鏗的一聲
      else if (ev.type === 'zacid') this.acidSplat(world, ev, p);
      else if (ev.type === 'zscream') this.scream(world, ev, p);
      else if (ev.type === 'ping') this.pingBeep(ev.k);
      else if (ev.type === 'say') this.babble(world, ev, p);
      else if (ev.type === 'tpsay') this.passBabble(world, ev, p); // 1.38.0 火車模式的乘客說話
      else if (ev.type === 'tcaralarm' || ev.type === 'tcrane' || ev.type === 'tcranedrop' || ev.type === 'tclimb' || ev.type === 'tmortar' || ev.type === 'tman' || ev.type === 'tlure' || ev.type === 'txtrap') this.mapFxSound(world, ev, p); // 1.48.0 陷阱 // 1.47.0 誘餌喇叭 // 1.45.0 坐上、離開手動機槍座（喀一聲） // 1.44.0 迫擊砲的砲彈落下來的哨音 // 1.42.0
      else if (ev.type === 'zover') this.tone(flat, 'sine', ev.won ? 440 : 110, ev.won ? 880 : 55, 2.5, 0.2, 1500);
      else if (ev.type === 'hit') {
        if (!ev.bounced && ev.by === p.id && ev.id !== p.id && !ev.fire && !ev.tur) { // 機槍塔打中的不算（一直響會很吵）
          confirm++;
          confirmHead = confirmHead || ev.headshot || ev.crit;
        }
        if (!ev.bounced && ev.id === p.id && ev.ar !== 4) hurt++; // 擦傷（只扣 1 點）只有護甲的聲音
        if (ev.melee && !ev.tm && (ev.by === p.id || ev.id === p.id)) this.chop(); // 0.93 火車模式的近戰：打中的聲音另外放（tmhit）
        if (ev.ar >= 0 && !ev.melee && !ev.fire && !ev.tur) {
          const prev = armorHits.get(ev.id);
          if (!prev || ev.ar < prev.ar) armorHits.set(ev.id, ev);
        }
      } else if (ev.type === 'armorBreak') this.armorBreak(world, ev, p); else if (ev.type === 'dryfire' && ev.id === p.id) this.click(0.25);
      else if (ev.type === 'reloaded' && ev.id === p.id) this.racked();
      else if (ev.type === 'reveal' && ev.id === p.id) this.reveal(ev.rarity);
      else if ((ev.type === 'pickup' || ev.type === 'equip' || ev.type === 'moved') && ev.id === p.id) this.click(0.15);
      else if (ev.type === 'useStart' && ev.id === p.id) MEDS_NEEDLE.has(ev.item) ? this.needle(flat) : this.burst({ vol: 0.12, pan: 0, wet: 0, cutoff: 2500 }, 0.35, 0.02);
      else if (ev.type === 'inject') {
        const s = this.spatial(world, ev.x, ev.y, p, 16); // 敵人打針：聽得到（反擊的機會）
        if (s) this.needle(s);
      }
      else if (ev.type === 'healed' && ev.id === p.id) this.tone(flat, 'sine', 520, 780, 0.25, 0.08, 3000);
      else if (ev.type === 'bleedStart' && ev.id === p.id) this.tone(flat, 'sine', 70, 55, 0.3, 0.3, 300);
      else if (ev.type === 'noise' && ev.noise.echo && ev.noise.sourceId === p.id) {
        // 自己的聲音從大門、其他樓層傳出去的回音：自己不用再聽一次
      } else if (ev.type === 'noise') {
        // 別人的聲音：玩家聽得比 NPC 遠（base 是原本的範圍，算音量用）
        const mul = ev.noise.sourceId === p.id ? 1 : playerHearMul(ev.noise.kind);
        const n = mul === 1 ? ev.noise : { ...ev.noise, radius: ev.noise.radius * mul, base: ev.noise.radius };
        if (n.kind === 'step') this.step(world, n, p);
        else if (n.kind === 'door') this.door(world, n, p);
        else if (n.kind === 'reload') n.sourceId === p.id ? this.reload(world, p) : this.remoteReload(world, n, p);
        else if (n.kind === 'impact') this.impact(world, n, p);
        else if (n.kind === 'shout') this.shout(world, n, p);
        else if (n.kind === 'generator') this.hum(world, n, p);
        else if (n.kind === 'breaker') this.clank(world, n, p);
        else if (n.kind === 'bark') this.bark(world, n, p);
        else if (n.kind === 'groan') this.groan(world, n, p);
        else if (n.kind === 'shriek') this.shriek(world, n, p);
        else if (n.kind === 'roar') this.roar(world, n, p);
        else if (n.kind === 'thud') this.deathThud(world, n, p);
        else if (n.kind === 'search' && n.sourceId === p.id) this.burst({ vol: 0.06, pan: 0, wet: 0, cutoff: 1800 }, 0.15, 0.02);
      }
    }
    // 自己被打、自己打中的先播，別人互打的排後面（最多 4 個）
    const rank = (ev) => (ev.id === p.id ? 0 : ev.by === p.id ? 1 : 2);
    [...armorHits.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 4).forEach((ev) => this.armorHit(world, ev, p));
    if (confirm) this.hitConfirm(confirmHead);
    if (hurt) this.hurt(Math.min(1, 0.7 + 0.1 * (hurt - 1)));
  }

  // 依距離、方向、有沒有隔牆，算出音量、左右聲道、悶的程度、殘響
  //   左右聲道：看聲音在哪個方向（在右邊就是右邊，不管遠近），貼身的才比較置中
  //   前後：在背後（面向的反方向）的聲音比較悶、稍微小聲，聽得出是前面還是後面
  //   音量：隨距離慢慢變小（不要一下子就聽不到）；殭屍越遠殘響越多
  spatial(world, x, y, p, radius) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) return null;
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > radius) return null;
    const clear = lineClear(world.map, SOUNDPROOF, x, y, p.x, p.y);
    const eff = clear ? radius : radius * 0.5;
    if (d > eff) return null;
    const behind = d > 1 && Math.abs(angleDiff(Math.atan2(y - p.y, x - p.x), p.angle)) > (110 * Math.PI) / 180;
    return {
      vol: Math.pow(1 - d / eff, 0.9) * (behind ? 0.85 : 1),
      pan: Math.max(-1, Math.min(1, ((x - p.x) / Math.max(d, 1.5)) * 0.95)),
      cutoff: ((clear ? 9000 : 1400) * (1 - (0.7 * d) / eff) + 300) * (behind ? 0.55 : 1),
      dist: d,
      wet: 0.08 + 0.32 * (d / eff) + (clear ? 0 : 0.1),
    };
  }

  // 打針：針筒的喀一聲、推藥的嘶聲
  needle(s) {
    this.tone(s, 'square', 2600, 2100, 0.03, s.vol * 0.08, 9000);
    this.burst({ ...s, vol: s.vol * 0.1, cutoff: 5000 }, 0.25, 0.01, 5000, 0.04);
  }

  // ---------- 槍 ----------
  // 分層：擊發的脆響（高通雜訊，很短）、槍身（帶通雜訊）、低頻的「砰」、尾音（低通雜訊＋殘響）。
  // 自己開槍：彈殼掉在地上、泵動霰彈槍和栓動槍的上膛聲
  gunshot(world, ev, p) {
    const w = Object.hasOwn(WEAPONS, ev.weapon) ? WEAPONS[ev.weapon] : null;
    if (!w) return;
    const own = ev.id === p.id;
    // 實際的槍聲範圍（消聲詞條會比較小）
    const noise = Number.isFinite(ev.noise) && ev.noise > 0 ? Math.min(w.noise * ATT_NOISE_MAX, ev.noise) : w.noise;
    const s = own ? { vol: 1, pan: 0, cutoff: 12000, dist: 0, wet: this.indoor ? 0.22 : 0.16 } : this.spatial(world, ev.sx, ev.sy, p, noise);
    if (!s) return;
    if (!own) s.vol = Math.min(1, s.vol * 1.25);
    // 殭屍模式專用的槍
    if (w.energy) return this.rayShot(s);
    if (w.cone) return this.thunderShot(s);
    if (w.chain) return this.teslaShot(s);
    if (w.nail) return this.nailShot(s);
    if (w.type === 'bow') {
      this.tone(s, 'triangle', 320, 170, 0.14, s.vol * 0.35, 2500);
      this.noise2(s, { dur: 0.06, vol: 0.15, freq: 3000 });
      return;
    }
    // 榴彈發射器：低沉的「咚」
    if (w.type === 'launcher') {
      this.tone(s, 'sine', 150, 55, 0.22, s.vol * 0.9, 700);
      this.noise2(s, { dur: 0.12, attack: 0.004, vol: 0.45, freq: 1400 });
      return;
    }
    // 消音武器、裝了滅音器：悶悶的「噗」加上槍機的金屬聲
    if (noise < 20 || ev.sup) {
      const rec = gunRec(ev.weapon);
      if (rec && this.sample(`gun_${rec.s}_1`, { ...s, cutoff: Math.min(s.cutoff ?? 20000, 650), wet: Math.min(0.1, s.wet ?? 0.1) }, { vol: rec.vol * 0.32, rate: (rec.rate ?? 1) * 1.15 })) {
        this.noise2(s, { dur: 0.03, vol: 0.16, filter: 'highpass', freq: 3500, at: 0.012 });
        return;
      }
      this.noise2(s, { dur: 0.09, vol: 0.4, filter: 'bandpass', freq: 1100, q: 1.2 });
      this.noise2(s, { dur: 0.03, vol: 0.18, filter: 'highpass', freq: 3500, at: 0.015 });
      this.tone(s, 'sine', 120, 60, 0.08, s.vol * 0.3, 500);
      return;
    }
    const g = { ...GUN[w.type] ?? GUN.pistol };
    if (w.type === 'pistol' && w.damage >= 30) Object.assign(g, { body: 1200, thump: [120, 40, 0.18], tail: 0.55, vol: 0.92 }); // 左輪、.45：比較重
    if (w.type === 'sniper' && w.damage >= 200) Object.assign(g, { body: 700, thump: [62, 22, 0.45], tail: 1.6 }); // 反器材狙擊槍：更低、更長
    const v = g.vol;
    // 0.51：每一把槍自己的真槍錄音（兩發輪流、每一發速度差一點點）。錄音本身就有尾音和回音，不再疊合成的雜訊（聽起來比較乾淨）
    const rec = gunRec(ev.weapon);
    this.gunRR = ((this.gunRR ?? 0) + 1) % 2;
    const name = rec ? `gun_${rec.s}_${this.gunRR + 1}` : '';
    const rate = rec ? (rec.rate ?? 1) * rnd(0.97, 1.03) : 1;
    const hv = heavyOf(w); // 0.53：大口徑
    const ms = hv ? { ...s, wet: Math.min(0.6, (s.wet ?? 0.1) + hv.wet * (this.indoor ? 0.5 : 1)) } : s;
    if (rec && this.sample(name, ms, { vol: rec.vol * (hv ? hv.vol : 1), rate, eq: hv ? hv.eq : null })) {
      if (hv) this.heavyLayers(s, name, rate, hv);
      if (w.type === 'sniper' && w.damage >= 200) this.tone(s, 'sine', 55, 22, 0.5, Math.min(1, s.vol * 0.8), 400); // 反器材狙擊槍：再低一點
      // 遠處的槍聲：同一段錄音晚一點、很悶地再響一次（山谷、街道的回音）
      if (s.dist > 18) this.sample(`gun_${rec.s}_${this.gunRR + 1}`, { ...s, vol: s.vol * 0.3, cutoff: Math.min(s.cutoff, 900), wet: 0.6 }, { vol: rec.vol, rate: (rec.rate ?? 1) * 0.94, at: 0.12 + s.dist * 0.004 });
      if (own) this.ownGunExtras(world, w, p);
      return;
    } else {
      this.noise2(s, { dur: 0.03, attack: 0.0005, vol: 1.3 * v, filter: 'highpass', freq: g.crack });
      this.noise2(s, { dur: 0.07, attack: 0.0008, vol: 0.9 * v, freq: 6500 });
      this.noise2(s, { dur: g.bodyDur, attack: 0.001, vol: 1.8 * v, filter: 'bandpass', freq: g.body * rnd(0.92, 1.08), q: g.q });
      this.tone(s, 'sine', g.thump[0] * rnd(0.95, 1.05), g.thump[1], g.thump[2], Math.min(1, s.vol * v * 1.2), 600);
    }
    // 尾音：遠的、在外面的比較長（山谷、街道的回聲）
    const tail = g.tail * (this.indoor ? 0.6 : 1) * (1 + Math.min(1, s.dist / 40));
    this.noise2({ ...s, wet: Math.min(0.6, (s.wet ?? 0.1) + 0.15) }, { dur: tail, attack: 0.01, vol: 0.28 * v, freq: Math.min(1400, g.body) });
    // 遠處的槍聲：延遲一點的回音，一聽就知道很遠
    if (s.dist > 20) this.noise2({ ...s, vol: s.vol * 0.35, cutoff: Math.min(s.cutoff, 1200), wet: 0.5 }, { dur: 0.35, attack: 0.02, at: 0.12 + s.dist * 0.004 });
    if (own) this.ownGunExtras(world, w, p);
  }

  // 0.53：大口徑的槍多三層：低沉的「轟」（正弦波）、同一段錄音放慢墊在下面（只留低頻）、回音（連發的時候不要每一發都有，不然糊成一團）
  heavyLayers(s, name, rate, hv) {
    const [f0, f1, dur, v] = hv.sub;
    this.tone(s, 'sine', f0 * rnd(0.96, 1.04), f1, dur, Math.min(1, s.vol * v), 400);
    const [lr, lc, lv, ld] = hv.low;
    const now = this.ctx.currentTime;
    if (s.vol >= 0.12 && now - (this.lowAt ?? -1) >= 0.09) {
      this.lowAt = now;
      this.sample(name, { ...s, cutoff: Math.min(s.cutoff ?? 20000, lc), wet: (s.wet ?? 0.1) * 0.5 }, { vol: lv, rate: rate * lr, dur: ld });
    }
    if (s.dist <= 18 && now - (this.echoAt ?? -1) > 0.15) {
      this.echoAt = now;
      const [at, ev] = hv.echo;
      const k = this.indoor ? 0.5 : 1; // 室內：回音近、小聲
      this.sample(name, { ...s, vol: s.vol * ev * k, cutoff: Math.min(s.cutoff ?? 20000, 1600), wet: 0.55 }, { vol: 1, rate: rate * 0.97, at: at * k });
      if (hv.echo2 && !this.indoor) {
        const [at2, ev2] = hv.echo2;
        this.sample(name, { ...s, vol: s.vol * ev2, cutoff: Math.min(s.cutoff ?? 20000, 800), wet: 0.7 }, { vol: 1, rate: rate * 0.92, at: at2 });
      }
    }
  }

  // 自己的槍：泵動霰彈槍、栓動槍的上膛聲；其他的槍彈殼掉在地上
  ownGunExtras(world, w, p) {
    if (w.type === 'shotgun' && !w.auto && w.rpm <= 120 && w.mag > 2) this.pump(0.28);
    else if ((w.type === 'sniper' && w.rpm <= 60) || w.lever) this.bolt(w.lever ? 0.25 : 0.35);
    else if (w.type !== 'shotgun' && Math.random() < (w.auto ? 0.35 : 0.8)) this.casing(world, p, rnd(0.25, 0.45));
  }

  // 霧光槍：「咻」的能量聲
  rayShot(s) {
    this.tone(s, 'square', 1500, 280, 0.14, s.vol * 0.22, 6000);
    this.tone(s, 'sine', 700, 180, 0.18, s.vol * 0.4, 3000);
    this.noise2(s, { dur: 0.05, vol: 0.4, filter: 'bandpass', freq: 3000, q: 2 });
  }

  // 氣爆炮：一聲很低、很大的轟（空氣被壓出去）
  thunderShot(s) {
    const big = { ...s, wet: Math.max(s.wet ?? 0.2, 0.4) };
    this.noise2(big, { dur: 0.9, attack: 0.005, vol: 1, freq: 1200, buf: this.brown });
    this.noise2(big, { dur: 0.5, attack: 0.002, vol: 0.7, filter: 'bandpass', freq: 400, q: 0.6 });
    this.tone(big, 'sine', 70, 22, 0.9, Math.min(1, s.vol * 1.1), 300);
  }

  // 雷電槍：劈哩啪啦的電流聲＋嗡的一聲
  teslaShot(s) {
    for (let i = 0; i < 7; i++) this.noise2(s, { dur: 0.02, attack: 0.0005, vol: 0.6, filter: 'highpass', freq: 3000, at: i * rnd(0.03, 0.06) });
    this.tone(s, 'square', 110, 90, 0.35, s.vol * 0.12, 1500);
    this.tone(s, 'sawtooth', 2400, 900, 0.2, s.vol * 0.08, 8000);
  }

  // 氣動釘槍：「噗嚓」一聲（空氣噴出來＋釘子打進去），很小聲
  nailShot(s) {
    this.noise2(s, { dur: 0.06, attack: 0.001, vol: 0.5, filter: 'bandpass', freq: 2600, q: 1.4 });
    this.tone(s, 'square', 240, 90, 0.05, s.vol * 0.2, 1200);
    this.noise2(s, { dur: 0.12, attack: 0.01, vol: 0.18, filter: 'highpass', freq: 5000, at: 0.02 });
  }

  // 霧光槍的能量彈爆開：小小的「啵」
  zap(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 25);
    if (!s) return;
    this.noise2(s, { dur: 0.08, vol: 0.4, filter: 'bandpass', freq: 2000, q: 1.5 });
    this.tone(s, 'sine', 900, 200, 0.12, s.vol * 0.3, 3000);
  }

  // 誘餌娃娃落地：一直放八音盒的音樂（大約 5 秒，放完就快爆了）
  decoyJingle(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    s.wet = Math.max(s.wet, 0.2);
    const tune = [784, 988, 1175, 988, 784, 659, 784, 988];
    for (let i = 0; i < 15; i++) this.tone(s, 'triangle', tune[i % tune.length], tune[i % tune.length], 0.25, s.vol * 0.08, 7000, i * 0.32);
  }

  // 強化台：機器嗡嗡地運轉，最後叮一聲（第二次強化：轉得更高，最後多一個高音）
  papMachine(level = 1) {
    const s = { vol: 1, pan: 0, wet: 0.3 };
    const top = level >= 2 ? 260 : 180;
    this.tone(s, 'sawtooth', 60, top, 1.8, 0.1, 900);
    this.noise2({ ...s, vol: 0.15 }, { dur: 1.6, attack: 0.3, filter: 'bandpass', freq: level >= 2 ? 800 : 600, q: 0.8 });
    const notes = level >= 2 ? [[1047, 1.8], [1319, 1.9], [1568, 2], [2093, 2.12]] : [[1047, 1.8], [1319, 1.9], [1568, 2]];
    for (const [f, at] of notes) this.tone(s, 'triangle', f, f, 0.5, 0.08, 7000, at);
  }

  // 彈殼掉在地上：叮叮兩聲（地面不同聲音不同：草地上幾乎聽不到）
  casing(world, p, at) {
    const floor = world.map.getFloor(Math.floor(p.x), Math.floor(p.y));
    const soft = floor === F.GRASS || floor === F.DIRT || floor === F.WATER;
    const s = { vol: soft ? 0.25 : 1, pan: rnd(-0.3, 0.3), wet: 0.05 };
    const f = rnd(4200, 5600);
    this.tone(s, 'triangle', f, f * 0.97, 0.05, 0.035 * s.vol, 9000, at);
    this.tone(s, 'triangle', f * 1.1, f, 0.04, 0.022 * s.vol, 9000, at + rnd(0.07, 0.12));
  }

  pump(at) {
    if (this.sample('rack_shotgun', { vol: 1, pan: 0, wet: 0.05 }, { vol: 0.55, at })) return; // 0.49：錄音
    const s = { vol: 0.5, pan: 0, wet: 0.05 };
    this.noise2(s, { dur: 0.06, vol: 0.6, filter: 'bandpass', freq: 1800, q: 1.5, at });
    this.tone(s, 'square', 300, 220, 0.05, 0.05, 2000, at);
    this.noise2(s, { dur: 0.05, vol: 0.7, filter: 'bandpass', freq: 2600, q: 1.5, at: at + 0.16 });
    this.tone(s, 'square', 420, 300, 0.04, 0.06, 3000, at + 0.16);
  }

  bolt(at) {
    const s = { vol: 0.5, pan: 0, wet: 0.05 };
    this.noise2(s, { dur: 0.04, vol: 0.5, filter: 'highpass', freq: 3000, at });
    this.noise2(s, { dur: 0.09, vol: 0.4, filter: 'bandpass', freq: 1500, q: 2, at: at + 0.1 });
    this.noise2(s, { dur: 0.05, vol: 0.6, filter: 'bandpass', freq: 2200, q: 2, at: at + 0.3 });
    this.tone(s, 'square', 900, 600, 0.03, 0.05, 4000, at + 0.4);
  }

  // 揮砍的破風聲（很小聲，貼近才聽得到）
  slash(world, ev, p) {
    const m = Object.hasOwn(MELEE, ev.weapon) ? MELEE[ev.weapon] : null;
    if (!m) return;
    const s = ev.id === p.id ? { vol: 0.22, pan: 0, cutoff: 3200, wet: 0.03 } : this.spatial(world, ev.x, ev.y, p, m.noise * 2);
    if (!s) return;
    this.noise2(s, { dur: 0.13, attack: 0.03, filter: 'bandpass', freq: 1800, q: 0.8 });
  }

  // ---------- 投擲物 ----------
  // 爆炸：很大聲的低音、碎片和塵土的沙沙聲、很長的回音
  explosion(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 110);
    if (!s) return;
    s.vol = Math.min(1, s.vol * 1.4);
    s.wet = Math.min(0.7, s.wet + 0.2);
    this.noise2(s, { dur: 0.05, attack: 0.001, vol: 0.9, filter: 'highpass', freq: 2500 });
    this.noise2(s, { dur: 1, attack: 0.003, vol: 1, freq: 2500 });
    this.noise2(s, { dur: 1.8, attack: 0.05, vol: 0.45, filter: 'bandpass', freq: 400, q: 0.6, buf: this.brown });
    this.tone(s, 'sine', 70, 24, 1.1, s.vol, 400);
    this.tone(s, 'sawtooth', 110, 40, 0.4, s.vol * 0.3, 600);
    // 碎片落地
    for (let i = 0; i < 6; i++) this.noise2({ ...s, vol: s.vol * 0.4 }, { dur: 0.03, filter: 'bandpass', freq: rnd(1500, 4000), q: 2, at: rnd(0.25, 0.9) });
    if (s.dist > 20) this.noise2({ ...s, vol: s.vol * 0.4, cutoff: Math.min(s.cutoff, 900), wet: 0.6 }, { dur: 0.6, attack: 0.03, at: 0.15 + s.dist * 0.004 });
  }

  // 丟出去的破風聲
  whoosh(world, ev, p) {
    const s = ev.id === p.id ? { vol: 0.18, pan: 0, cutoff: 2500, wet: 0.02 } : this.spatial(world, ev.x, ev.y, p, 8);
    if (!s) return;
    this.noise2(s, { dur: 0.18, attack: 0.05, filter: 'bandpass', freq: 900, q: 0.7 });
  }

  // 掉在地上：鐵殼叮一聲（聽到就要跑）
  clink(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 12);
    if (!s) return;
    this.tone(s, 'triangle', 1800, 1500, 0.06, s.vol * 0.25, 7000);
    this.tone(s, 'triangle', 1600, 1400, 0.05, s.vol * 0.15, 7000, 0.09);
  }

  // 閃光彈：很尖的一聲巨響
  flashbang(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 70);
    if (!s) return;
    s.vol = Math.min(1, s.vol * 1.3);
    this.noise2(s, { dur: 0.3, attack: 0.001, freq: 8000 });
    this.tone(s, 'triangle', 2600, 1200, 0.05, s.vol * 0.4, 9000);
    this.tone(s, 'sine', 160, 50, 0.2, s.vol, 600);
    if (s.dist > 20) this.noise2({ ...s, vol: s.vol * 0.35, cutoff: Math.min(s.cutoff, 1200), wet: 0.5 }, { dur: 0.3, attack: 0.02, at: 0.12 + s.dist * 0.004 });
  }

  // 汽油彈摔破：玻璃碎掉的聲音
  shatter(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    for (let i = 0; i < 5; i++) this.tone(s, 'triangle', rnd(2500, 5000), 2000, rnd(0.03, 0.07), s.vol * 0.18, 9000, Math.random() * 0.06);
    this.noise2(s, { dur: 0.12, vol: 0.4, freq: 7000 });
  }

  // 汽油彈燒起來：「轟」的一聲
  whoomp(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.noise2(s, { dur: 0.7, attack: 0.08, freq: 900 });
    this.tone(s, 'sine', 70, 40, 0.5, s.vol * 0.6, 400);
  }

  // 被閃光彈閃到：耳鳴（越近越大聲、越久）
  tinnitus(k) {
    const v = Math.max(0.05, Math.min(1, Number(k) || 0));
    this.tone({ vol: 1, pan: 0, cutoff: 9000, dist: 0, wet: 0 }, 'sine', 3800, 3700, 1 + 2 * v, 0.06 * v, 9000);
  }

  // 骨折：喀一聲
  snap() {
    const s = { vol: 0.4, pan: 0, cutoff: 3000, dist: 0, wet: 0 };
    this.noise2(s, { dur: 0.04, attack: 0.001, freq: 3000 });
    this.tone(s, 'square', 300, 120, 0.06, 0.15, 1500);
  }

  // 煙霧彈噴出來的嘶嘶聲
  // 1.32.0 電網電到殭屍：劈哩啪啦的一小串
  elecZap(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 22);
    if (!s) return;
    for (let i = 0; i < 5; i++) this.noise2(s, { dur: 0.014, vol: 0.28, filter: 'highpass', freq: 4200, at: i * 0.02 + Math.random() * 0.008 });
    this.tone(s, 'sawtooth', 120, 80, 0.18, s.vol * 0.12, 2400);
  }

  hiss(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    this.noise2(s, { dur: 1.6, attack: 0.1, vol: 0.35, filter: 'highpass', freq: 2500 });
  }

  // ---------- 野獸、殭屍 ----------
  // 狗叫：兩聲短促的吠叫（嘴巴張開的「汪」）
  bark(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    for (const at of [0, rnd(0.15, 0.22)]) {
      this.voice(s, { f0: rnd(380, 460), f1: 0.8, dur: 0.12, v: 'a', v2: 'o', rat: 0, vib: 0, br: 0.5, lp: 3500, vol: 0.4, fm: 1.4 }, at);
      this.noise2(s, { dur: 0.05, vol: 0.15, filter: 'bandpass', freq: 1200, q: 1, at });
    }
  }

  // 低吼（霧屍和殭屍模式的各種殭屍）：看是誰發出來的，各有各的聲音
  groan(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const src = n.sourceId >= 0 ? world.byId.get(n.sourceId) : null;
    if (!this.creature(s, src?.type && voiceSet(src.type) ? src.type : 'zombie', 'idle')) return;
  }

  // 巨熊、變異體的吼聲：發現你、要衝過來了（很低、很長）
  roar(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const src = n.sourceId >= 0 ? world.byId.get(n.sourceId) : null;
    this.creature(s, src?.type === 'mutant' ? 'mutant' : ENEMIES[src?.type]?.sewer ? src.type : 'bear', 'alert'); // 下水道的怪物（0.58）：牠自己的聲音
    this.noise2(s, { dur: 0.7, attack: 0.05, vol: 0.25, freq: 900, buf: this.brown });
  }

  // 巨熊撞上牆：悶悶的一聲
  stunThud(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.tone(s, 'sine', 90, 35, 0.4, s.vol * 0.7, 500);
    this.noise2(s, { dur: 0.25, attack: 0.003, vol: 0.4, freq: 1200 });
  }

  // 尖嘯：霧中人發現你、病患叫同伴（看是誰）
  shriek(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const src = n.sourceId >= 0 ? world.byId.get(n.sourceId) : null;
    if (src?.type === 'screamer') return; // 尖叫者的叫聲由 zscream 事件播
    this.creature(s, src?.type === 'patient' ? 'runner' : ENEMIES[src?.type]?.sewer ? src.type : 'mistman', 'alert');
  }

  // 撲過來之前的一聲（很近才聽得到）：聽到就要閃
  lunge(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 12);
    if (!s) return;
    if (!this.creature(s, ev.beast, 'alert')) this.tone(s, 'sawtooth', 110, 80, 0.35, s.vol * 0.3, 600);
  }

  // 咬下去：咬到是撕肉的聲音，沒咬到是牙齒「喀」一聲
  bite(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 10);
    if (!s) return;
    if (ev.hit) {
      this.noise2(s, { dur: 0.09, attack: 0.002, vol: 1.6, filter: 'bandpass', freq: 700, q: 1.2 });
      this.noise2(s, { dur: 0.12, attack: 0.01, vol: 1, filter: 'bandpass', freq: 1800, q: 3, at: 0.03 });
      this.tone(s, 'sine', 140, 60, 0.1, s.vol * 0.4, 600);
    } else {
      this.noise2(s, { dur: 0.04, vol: 0.25, freq: 2200 });
      this.tone(s, 'square', 900, 700, 0.03, s.vol * 0.12, 3000);
    }
  }

  // 死掉：殭屍、野獸最後的一聲，再加上倒地的悶響
  death(world, ev, p) {
    const e = world.byId.get(ev.id);
    if (!e || e.kind !== 'npc' || !voiceSet(e.type)) return;
    const s = this.spatial(world, ev.x, ev.y, p, 16);
    if (!s) return;
    this.creature(s, e.type, 'death');
    this.tone(s, 'sine', 80, 40, 0.18, s.vol * 0.35, 600, 0.25);
    this.noise2(s, { dur: 0.1, vol: 0.2, freq: 700, at: 0.25 });
  }

  // 火車汽笛：全圖都聽得到（遠的比較小聲、比較悶）
  whistle(world, ev, p) {
    const d = Math.hypot(ev.x - p.x, ev.y - p.y);
    const s = { vol: Math.max(0.06, 0.3 * (1 - d / 300)), pan: Math.max(-1, Math.min(1, ((ev.x - p.x) / Math.max(d, 1.5)) * 0.95)), wet: 0.4 };
    this.tone(s, 'triangle', 620, 600, 1.4, s.vol, d < 60 ? 5000 : 1500);
    this.tone(s, 'triangle', 780, 760, 1.4, s.vol * 0.7, d < 60 ? 5000 : 1500);
  }

  // 發電機運轉的低鳴
  hum(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 58, 56, 1.9, s.vol * 0.12, 400);
  }

  // 下水道的電閘（0.60）：拉的時候金屬的喀喀聲；拉下來（很大聲的那一下）很重的一聲，接著電流的嗡嗡聲
  clank(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const big = (n.base ?? n.radius) >= 40;
    this.tone(s, 'square', big ? 130 : 280, big ? 55 : 210, big ? 0.3 : 0.07, s.vol * (big ? 0.45 : 0.22), 1600);
    this.noise2({ ...s, vol: s.vol * (big ? 0.5 : 0.28) }, { dur: big ? 0.35 : 0.08, freq: 2400 });
    if (big) this.tone(s, 'sawtooth', 48, 62, 2.6, s.vol * 0.14, 450, 0.2);
  }

  // ---------- 0.93 火車模式的近戰（demo/maudio.js 試過的聲音） ----------
  tmS(world, x, y, p, own, r) {
    return own ? { vol: 1, pan: 0, cutoff: 9000, wet: 0.04 } : this.spatial(world, x, y, p, r);
  }

  // 揮出去：破風聲照輕重（輕的短而尖、中的普通、重的長而低、超重的再加一層很低的轟）；重的重擊用力哼一聲
  tmSwing(world, ev, p) {
    const s = this.tmS(world, ev.x, ev.y, p, ev.id === p.id, 16);
    if (!s) return;
    const W = TM_WHOOSH[ev.cls] ?? TM_WHOOSH.medium;
    const k = ev.heavy ? 1.4 : 1;
    if (ev.kind === 'thrust') this.noise2(s, { dur: 0.06 * k, vol: 0.25 * k, filter: 'highpass', freq: 2200, freq1: 1400 });
    else if (ev.kind === 'spin') {
      this.noise2(s, { dur: 0.4, attack: 0.15, vol: 0.4, filter: 'bandpass', freq: 500, freq1: 1400, q: 0.9 });
      this.noise2(s, { dur: 0.4, attack: 0.1, vol: 0.2, filter: 'bandpass', freq: 1800, q: 3, at: 0.05 });
    } else {
      const dur = W.dur * k;
      this.noise2(s, { dur, attack: dur * 0.35, vol: W.vol * k, filter: 'bandpass', freq: W.f, freq1: W.f * 0.55, q: 0.9 });
      if (W.low) this.noise2(s, { dur: dur * 1.15, attack: dur * 0.45, vol: W.low * k, filter: 'lowpass', freq: 380, buf: this.brown });
      if (ev.cls === 'massive') this.tone(s, 'sine', 70, 45, dur * 1.2, 0.18 * k * s.vol, 300);
    }
    if (ev.heavy && (ev.cls === 'heavy' || ev.cls === 'massive')) this.tmGrunt(s, ev.cls === 'massive' ? 1.25 : 1);
    else if (ev.cls === 'massive') this.tmGrunt(s, 0.6);
  }

  // 0.94 乘客的聲音：喊救命（兩個音節，小聲）、被咬（短促）、死掉（拉長往下）。鋸齒波經過兩個共振峰（像人聲）
  passVoice(world, ev, p, kind) {
    const s = this.spatial(world, ev.x, ev.y, p, kind === 'cry' ? 12 : 18);
    if (!s) return;
    const ctx = this.ctx;
    const syl = kind === 'cry' ? [[0, 330, 250, 0.22], [0.26, 300, 220, 0.3]] : kind === 'hurt' ? [[0, 420, 300, 0.16]] : [[0, 440, 160, 0.7]];
    const vol = kind === 'cry' ? 0.07 : kind === 'hurt' ? 0.12 : 0.16;
    for (const [at, f0, f1, dur] of syl) {
      const t = ctx.currentTime + at;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      this.envelope(g, t, vol * s.vol, 0.03, dur);
      for (const [f, q] of [[800, 4], [1300, 5]]) {
        const b = ctx.createBiquadFilter();
        b.type = 'bandpass';
        b.frequency.value = f;
        b.Q.value = q;
        o.connect(b).connect(g);
      }
      g.connect(this.out(s));
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  // 用力的哼聲：鋸齒波（聲帶）經過兩個共振峰，很短
  tmGrunt(s, k = 1) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = rnd(105, 125);
    o.frequency.setValueAtTime(f0 * 1.15, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.85, t + 0.16);
    const g = ctx.createGain();
    this.envelope(g, t, 0.16 * k * s.vol, 0.015, 0.17);
    for (const [f, q] of [[650, 5], [1100, 6]]) {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = q;
      o.connect(b).connect(g);
    }
    g.connect(this.out(s));
    o.start(t);
    o.stop(t + 0.22);
    this.noise2(s, { dur: 0.12, attack: 0.01, vol: 0.06 * k, filter: 'bandpass', freq: 1400, q: 1 });
  }

  // 打中：照武器分聲音（刀刃、戳、劈、木頭、鈍器、鐵器、電、火）；重擊比較大聲、比較低；打死多一聲骨頭碎掉；打爛
  //   0.93.1 加入的人自己先算的（pred）：先放打中的聲音；房主確認的那一份（dup）：只補打死、打爛的聲音
  tmHit(world, ev, p) {
    const s = this.tmS(world, ev.x, ev.y, p, ev.by === p.id || ev.id === p.id, 18);
    if (!s) return;
    if (++this.tmHits > 5) return; // 0.93.2 同一幀最多 5 個（一下打到一大群：聲音不會爆掉）
    if (!ev.dup) this.tmHitBase(s, ev);
    if (ev.pred) return;
    const v = s.vol;
    if (ev.kill) {
      this.noise2(s, { dur: 0.06, vol: 0.35, filter: 'bandpass', freq: 1500, q: 2, at: 0.02 });
      this.tone(s, 'sine', 85, 40, 0.16, 0.4 * v, 400, 0.01);
    }
    if (ev.gib) {
      this.noise2(s, { dur: 0.28, vol: 0.6, filter: 'lowpass', freq: 520, at: 0.01 });
      for (let i = 0; i < 4; i++) this.noise2(s, { dur: 0.04, vol: 0.25, filter: 'lowpass', freq: 900, at: rnd(0.05, 0.3) });
    }
  }

  // 打中的那一聲（照武器）
  tmHitBase(s, ev) {
    const h = ev.heavy ? 1.35 : 1;
    const low = ev.heavy ? 0.8 : 1;
    const v = s.vol;
    const flesh = (vol, freq = 800, dur = 0.1) => this.noise2(s, { dur, vol, filter: 'lowpass', freq, q: 1 });
    switch (ev.snd) {
      case 'blade':
        this.noise2(s, { dur: 0.04, vol: 0.4 * h, filter: 'highpass', freq: 2800 });
        flesh(0.5 * h, 900, 0.09);
        this.tone(s, 'sine', 190 * low, 90, 0.07, 0.3 * h * v, 900);
        break;
      case 'stab':
        this.noise2(s, { dur: 0.03, vol: 0.35 * h, filter: 'highpass', freq: 3200 });
        flesh(0.55 * h, 700, 0.1);
        this.tone(s, 'sine', 160 * low, 80, 0.08, 0.3 * h * v, 800);
        break;
      case 'chop':
        this.tone(s, 'sine', 125 * low, 45, 0.14, 0.65 * h * v, 700);
        flesh(0.6 * h, 750, 0.13);
        this.noise2(s, { dur: 0.03, vol: 0.4 * h, filter: 'bandpass', freq: 2100, q: 3, at: 0.008 });
        break;
      case 'wood':
        this.tone(s, 'triangle', 400 * low, 230, 0.05, 0.28 * h * v, 3000);
        this.tone(s, 'sine', 135 * low, 55, 0.13, 0.6 * h * v, 800);
        flesh(0.4 * h, 600, 0.1);
        break;
      case 'blunt':
        this.tone(s, 'sine', 95 * low, 35, 0.2, 0.8 * h * v, 500);
        this.noise2(s, { dur: 0.08, vol: 0.45 * h, filter: 'bandpass', freq: 1200, q: 1 });
        this.noise2(s, { dur: 0.02, vol: 0.3 * h, filter: 'highpass', freq: 3000, at: 0.015 });
        break;
      case 'metal':
        this.tone(s, 'triangle', 540 * low, 520, 0.22, 0.12 * h * v, 5000);
        this.tone(s, 'triangle', 810 * low, 790, 0.16, 0.08 * h * v, 6000);
        this.tone(s, 'sine', 140 * low, 60, 0.11, 0.5 * h * v, 700);
        flesh(0.35 * h, 700, 0.09);
        break;
      case 'zap':
        for (let i = 0; i < 6; i++) this.noise2(s, { dur: 0.012, vol: 0.3, filter: 'highpass', freq: 4000, at: i * 0.018 + rnd(0, 0.008) });
        this.tone(s, 'sawtooth', 140, 90, 0.16, 0.12 * h * v, 2500);
        this.tone(s, 'sine', 150, 70, 0.07, 0.3 * v, 700);
        break;
      case 'fire':
        this.noise2(s, { dur: 0.2, attack: 0.03, vol: 0.35 * h, filter: 'lowpass', freq: 1500, freq1: 600 });
        for (let i = 0; i < 4; i++) this.noise2(s, { dur: 0.012, vol: 0.2, filter: 'highpass', freq: 3500, at: rnd(0.03, 0.2) });
        this.tone(s, 'sine', 150, 70, 0.07, 0.3 * v, 700);
        break;
      default:
        flesh(0.5, 800, 0.1);
    }
  }

  // 推：衣服、身體撞在一起的悶響（推到人多一聲）
  tmShove(world, ev, p) {
    const s = this.tmS(world, ev.x, ev.y, p, ev.id === p.id, 14);
    if (!s) return;
    this.noise2(s, { dur: 0.09, vol: 0.4, filter: 'lowpass', freq: 420 });
    this.noise2(s, { dur: 0.1, attack: 0.02, vol: 0.15, filter: 'bandpass', freq: 700, q: 4 });
    if (ev.n) this.tone(s, 'sine', 115, 60, 0.11, 0.45 * s.vol, 600);
  }

  // 重的揮空：被武器帶過去（腳在地上拖一下）
  tmWhiff(world, ev, p) {
    const s = this.tmS(world, ev.x, ev.y, p, ev.id === p.id, 12);
    if (!s) return;
    this.noise2(s, { dur: 0.16, attack: 0.02, vol: 0.22, filter: 'lowpass', freq: 380 });
    this.tone(s, 'sine', 95, 60, 0.1, 0.2 * s.vol, 400, 0.05);
  }

  // 砸地：很低的一聲、地在震
  tmSlam(world, ev, p) {
    const s = this.tmS(world, ev.x, ev.y, p, ev.id === p.id, 24);
    if (!s) return;
    this.tone(s, 'sine', 70, 30, 0.35, 0.8 * s.vol, 300);
    this.noise2(s, { dur: 0.4, vol: 0.5, filter: 'lowpass', freq: 500, buf: this.brown });
  }

  // 放電：一串劈啪
  tmBurst(world, ev, p) {
    const s = this.tmS(world, ev.x, ev.y, p, ev.id === p.id, 20);
    if (!s) return;
    for (let i = 0; i < 8; i++) this.noise2(s, { dur: 0.015, vol: 0.25, filter: 'highpass', freq: 4000, at: i * 0.02 + rnd(0, 0.01) });
    this.tone(s, 'sawtooth', 120, 80, 0.25, 0.12 * s.vol, 2200);
  }

  // 蓄滿了：「鏘」一聲
  tmCharged() {
    const s = { vol: 1, pan: 0, cutoff: 9000, wet: 0.02 };
    this.tone(s, 'triangle', 1400, 1500, 0.06, 0.07, 6000);
    this.tone(s, 'triangle', 2100, 2150, 0.1, 0.05, 7000, 0.035);
  }

  // 沒力了：喘氣（一直喘到有力氣）
  tmBreath(at) {
    const s = { vol: 1, pan: 0, cutoff: 6000, wet: 0.02 };
    this.noise2(s, { dur: 0.32, attack: 0.12, vol: 0.13, filter: 'bandpass', freq: 1100, q: 1.4, at });
    this.noise2(s, { dur: 0.4, attack: 0.08, vol: 0.1, filter: 'bandpass', freq: 800, q: 1.4, at: at + 0.48 });
    this.breathT = 1.1;
  }

  // 砍中肉的悶響
  chop() {
    const s = { vol: 1, pan: 0, wet: 0.03 };
    this.tone(s, 'sine', 150, 55, 0.12, 0.35, 900);
    this.noise2({ ...s, vol: 0.25 }, { dur: 0.08, freq: 700 });
  }

  // 腳步聲：別人的腳步要聽得清楚（方向、遠近），跑步比走路大聲很多；地面不同聲音也不同
  step(world, n, p) {
    const own = n.sourceId === p.id;
    let s;
    if (own) {
      s = { vol: 0.07 * Math.min(1.6, n.radius / 8), pan: 0, cutoff: 1800, wet: 0.02 };
    } else {
      s = this.spatial(world, n.x, n.y, p, n.radius);
      if (!s) return;
      s.vol *= Math.max(0.5, Math.min(1.3, (n.base ?? n.radius) / 12)) * 0.85;
    }
    this.footstep(s, world.map.getFloor(Math.floor(n.x), Math.floor(n.y)));
  }

  footstep(s, floor) {
    const c = (max) => Math.min(s.cutoff ?? 20000, max);
    switch (floor) {
      case F.GRAVEL:
      case F.RAIL:
        // 碎石：沙沙兩聲
        this.noise2(s, { dur: 0.05, vol: 0.8, freq: c(4500) });
        this.noise2(s, { dur: 0.04, vol: 0.5, freq: c(3500), at: 0.035 });
        break;
      case F.WOOD:
      case F.PLANK:
        // 木頭：比較空的「咚」
        this.tone(s, 'sine', 170, 90, 0.08, s.vol * 0.7, 900);
        this.noise2(s, { dur: 0.05, attack: 0.003, vol: 0.4, freq: c(1500) });
        break;
      case F.WATER:
        // 踩水：比較長的嘩啦聲
        this.noise2(s, { dur: 0.14, attack: 0.01, vol: 0.9, freq: c(3000) });
        break;
      case F.CONCRETE:
      case F.ASPHALT:
        // 水泥：短而清脆
        this.noise2(s, { dur: 0.035, attack: 0.001, vol: 0.7, freq: c(5000) });
        this.tone(s, 'sine', 120, 70, 0.05, s.vol * 0.4, 700);
        break;
      default:
        // 草地、泥土：悶悶的
        this.noise2(s, { dur: 0.08, attack: 0.006, vol: 0.8, freq: c(1200) });
        this.tone(s, 'sine', 90, 55, 0.07, s.vol * 0.5, 400);
    }
  }

  door(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 210, 150, 0.3, s.vol * 0.12, 1200);
    this.noise2(s, { dur: 0.12, attack: 0.005, vol: 0.3, freq: 900 });
  }

  shout(world, n, p) {
    if (this.sayAt?.some((e) => Math.hypot(e.x - n.x, e.y - n.y) < 3)) return; // 說話的聲音（babble）代替
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.voice(s, { f0: rnd(150, 190), f1: 0.85, dur: 0.35, v: 'a', v2: 'o', rat: 0, vib: 5, br: 0.2, lp: 2500, vol: 0.3 });
  }

  click(vol) {
    this.noise2({ vol, pan: 0, wet: 0 }, { dur: 0.03, attack: 0.001, freq: 5000 });
  }

  // 換彈：退彈匣、彈匣掉地、插新的彈匣
  reload(world, p) {
    const t = ITEMS[p?.weapons?.[p.slot]?.id]?.type;
    const rec = t === 'pistol' || t === 'smg' ? 'reload_pistol' : t === 'rifle' || t === 'lmg' || t === 'sniper' ? 'reload_rifle' : null;
    if (rec && this.sample(rec, { vol: 1, pan: 0, wet: 0.03 }, { vol: 0.45 })) return; // 0.49：錄音
    const s = { vol: 1, pan: 0, wet: 0.03 };
    this.noise2(s, { dur: 0.03, vol: 0.3, filter: 'highpass', freq: 2500 });
    this.noise2(s, { dur: 0.06, vol: 0.3, filter: 'bandpass', freq: 900, q: 1.5, at: 0.12 });
    this.noise2(s, { dur: 0.04, vol: 0.5, filter: 'bandpass', freq: 2000, q: 1.5, at: 0.35 });
  }

  // 換彈完成：槍機歸位的「喀－嚓」，比開始換彈的聲音清楚
  racked() {
    const s = { pan: 0, wet: 0.03, vol: 1 };
    this.noise2({ ...s, vol: 0.3 }, { dur: 0.04, attack: 0.001, freq: 3500 });
    this.tone(s, 'square', 900, 600, 0.03, 0.05, 3000);
    this.noise2({ ...s, vol: 0.42 }, { dur: 0.05, attack: 0.001, freq: 6000, at: 0.11 });
    this.tone(s, 'square', 1500, 1100, 0.035, 0.06, 5000, 0.11);
  }

  // 聽到別人在換彈：這是反擊的好機會
  remoteReload(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const q = { ...s, vol: s.vol * 0.3 };
    this.noise2(q, { dur: 0.03, attack: 0.001, freq: Math.min(q.cutoff, 5000) });
    this.noise2(q, { dur: 0.03, attack: 0.001, freq: Math.min(q.cutoff, 5000), at: 0.35 });
  }

  // 有人倒地：低沉的一聲悶響
  deathThud(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sine', 90, 45, 0.18, s.vol * 0.35, Math.min(s.cutoff, 900));
    this.noise2(s, { dur: 0.08, attack: 0.01, vol: 0.15, freq: 700 });
  }

  impact(world, n, p) {
    // 殭屍模式的窗戶：同一批有木板被拆、釘回去的事件，木頭的聲音由 zboard 播（這裡不要再播一次）
    if (this.boardAt?.some((e) => Math.hypot(e.x - n.x, e.y - n.y) < 0.8)) return;
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.noise2(s, { dur: 0.05, attack: 0.001, vol: 0.35, freq: 3000 });
  }

  // 搜到東西：稀有度越高，音效越明顯
  reveal(rarity) {
    const s = { pan: 0, wet: 0.1, vol: 1 };
    const table = { common: [880], uncommon: [880, 1175], rare: [880, 1175, 1480], epic: [784, 1047, 1319, 1568], legendary: [659, 880, 1109, 1319, 1760] };
    const notes = Object.hasOwn(table, rarity) ? table[rarity] : table.common;
    const vol = rarity === 'common' ? 0.03 : 0.06;
    notes.forEach((f, i) => this.tone(s, 'sine', f, f, rarity === 'legendary' ? 0.5 : 0.18, vol * 0.85, 3500, i * 0.07)); // 0.51：柔一點（以前是三角波，比較刺耳）
  }

  // 敵人說話（用槍的人）：一串短短的音節（母音隨機，音高照誰說的、喊叫比較高），聽起來像在講話但聽不懂。
  // 受傷是短短一聲、死掉是往下掉的長音。野獸不用（原本的叫聲就有）。一秒內最多 4 個人一起講
  // 1.42.0 地圖機制的聲音：汽車警報（兩個音一直交替）、吊車的警告喇叭、貨櫃砸下來、翻矮牆
  mapFxSound(world, ev, p) {
    if (ev.type === 'tcaralarm') {
      const s = this.spatial(world, ev.x, ev.y, p, 50);
      if (!s) return;
      for (let i = 0; i < 18; i++) this.tone(s, 'square', i % 2 ? 920 : 720, i % 2 ? 920 : 720, 0.36, 0.09, 2600, i * 0.44);
    } else if (ev.type === 'tcrane') {
      const s = this.spatial(world, ev.x, ev.y, p, 60);
      if (!s) return;
      for (let i = 0; i < 3; i++) this.tone(s, 'sawtooth', 240, 220, 0.4, 0.16, 1400, i * 0.6);
    } else if (ev.type === 'tcranedrop') {
      const s = this.spatial(world, ev.x, ev.y, p, 70);
      if (!s) return;
      this.noise2(s, { dur: 0.7, vol: 0.8, filter: 'lowpass', freq: 260, buf: this.brown });
      this.tone(s, 'square', 140, 60, 0.5, 0.25, 900);
      this.tone(s, 'triangle', 620, 540, 0.9, 0.08, 3000, 0.05);
    } else if (ev.type === 'txtrap') {
      // 陷阱：放好（叩一聲）、壞了（木頭裂開）、詭雷喀一聲（爆炸、火另外有聲音）
      const s = this.spatial(world, ev.x, ev.y, p, 18);
      if (!s) return;
      if (ev.what === 0) this.noise2(s, { dur: 0.12, vol: 0.25, filter: 'lowpass', freq: 600 });
      else if (ev.what === 1) this.noise2(s, { dur: 0.3, vol: 0.3, filter: 'bandpass', freq: 900 });
      else if (ev.what === 3) this.tone(s, 'square', 1800, 1700, 0.05, 0.12, 4000);
    } else if (ev.type === 'tlure') {
      // 誘餌喇叭：從那一點傳來的、一高一低的警報聲（響 t 秒）
      const s = this.spatial(world, ev.x, ev.y, p, 45);
      if (!s) return;
      const n = Math.max(2, Math.min(12, Math.round((ev.t ?? 6) / 0.5)));
      for (let i = 0; i < n; i++) this.tone(s, 'sawtooth', i % 2 ? 520 : 680, i % 2 ? 520 : 680, 0.42, 0.07, 2200, i * 0.5);
    } else if (ev.type === 'tman') {
      const s = this.spatial(world, ev.x, ev.y, p, 14);
      if (!s) return;
      this.tone(s, 'square', ev.on ? 320 : 240, ev.on ? 180 : 140, 0.08, 0.12, 1800);
    } else if (ev.type === 'tmortar') {
      const s = this.spatial(world, ev.x, ev.y, p, 45);
      if (!s) return;
      const t = Math.max(0.4, Math.min(3, ev.t ?? 1.6));
      this.tone(s, 'sine', 1500, 520, t * 0.9, 0.09, 3200, t * 0.08); // 落下來的哨音（越來越低）
    } else if (ev.type === 'tclimb') {
      const s = this.spatial(world, ev.x, ev.y, p, 16);
      if (!s) return;
      this.noise2(s, { dur: 0.25, vol: 0.2, filter: 'bandpass', freq: 900 });
    }
  }

  // 1.38.0 火車模式的乘客說話：一段像講話的聲音，每一種音高、快慢不一樣（老奶奶慢、小孩又高又快、退伍軍人低沉）
  passBabble(world, ev, p) {
    const V = PASS_VOICE[PASS_IDS[ev.pt]];
    if (!V) return;
    const s = this.spatial(world, ev.x, ev.y, p, 24);
    if (!s) return;
    const now = this.ctx.currentTime;
    this.talks = (this.talks ?? []).filter((t) => now - t < 1);
    if (this.talks.length >= 4) return;
    this.talks.push(now);
    const key = PASS_LINE_KEYS[ev.line] ?? '';
    const loud = key === 'near' || key === 'bitten' || key === 'talk' || key === 'quarrel';
    const text = passLineText(ev.pt, ev.line, ev.v ?? 0).replace(/[！？…。，、—~（）\s]/gu, '');
    const n = Math.max(1, Math.min(7, [...text].length));
    const vowels = ['a', 'e', 'i', 'o', 'u', 'a', 'o', 'er'];
    const base = V.f0 * (0.95 + Math.random() * 0.1);
    let t = 0;
    for (let i = 0; i < n; i++) {
      const dur = (rnd(0.07, 0.11) / V.rate) * (loud ? 0.9 : 1.1);
      const last = i === n - 1;
      const f1 = last ? (key === 'found' || key === 'idle' ? 1.15 : 0.85) : rnd(0.95, 1.08);
      this.voice(s, { f0: base * (loud ? 1.2 : 1) * rnd(0.94, 1.08), f1, dur, v: vowels[Math.floor(Math.random() * vowels.length)], v2: vowels[Math.floor(Math.random() * vowels.length)], rat: 0, vib: 4, br: 0.18, lp: loud ? 3400 : 2600, vol: loud ? 0.26 : 0.16 }, t);
      t += dur + rnd(0.015, 0.04) / V.rate;
    }
  }

  babble(world, ev, p) {
    const def = ENEMIES[ev.kind];
    if (!def || !(def.human || def.ot)) return;
    const s = this.spatial(world, ev.x, ev.y, p, 26);
    if (!s) return;
    const now = this.ctx.currentTime;
    this.talks = (this.talks ?? []).filter((t) => now - t < 1);
    if (this.talks.length >= 4 && ev.line !== 'die') return;
    this.talks.push(now);
    const seed = ((Number.isInteger(ev.id) ? ev.id : 0) * 2654435761) >>> 0;
    const base = (Object.hasOwn(OT_PITCH, ev.kind) ? OT_PITCH[ev.kind] : def.boss ? 88 : ev.kind === 'merc' || ev.kind === 'elite' ? 106 : 122) * (0.9 + (seed % 1000) / 5000);
    if (ev.line === 'die' && !def.ot) return this.voice(s, { f0: base * 1.3, f1: 0.55, dur: 0.6, v: 'a', v2: 'u', rat: 22, ratD: 0.5, vib: 5, br: 0.35, lp: 2600, vol: 0.3 });
    if (ev.line === 'hurt' && !def.ot) return this.voice(s, { f0: base * 1.6, f1: 0.75, dur: 0.18, v: 'a', v2: 'e', rat: 0, vib: 6, br: 0.3, lp: 3200, vol: 0.32 });
    const loud = !['hear', 'search', 'calm'].includes(ev.line);
    const raw = lineText(ev.kind, ev.line, ev.v ?? 0, Boolean(def.ot));
    const text = raw.replace(/[！？…。，、—~（）\s]/gu, '');
    const n = Math.max(1, Math.min(def.ot ? 9 : 6, [...text].length));
    const stutter = def.ot ? (raw.match(/^(?:.、)+/u)?.[0].length ?? 0) / 2 : 0; // 結巴幾次（「這、這、」：2）
    const vowels = ['a', 'e', 'i', 'o', 'u', 'a', 'o', 'er'];
    let t = 0;
    for (let i = 0; i < n; i++) {
      const dur = rnd(0.07, 0.11) * (loud ? 0.9 : 1.15);
      const last = i === n - 1;
      // 問句、找人的句子最後一個音往上；喊叫的往下
      const f1 = last ? (ev.line === 'hear' || ev.line === 'search' ? 1.18 : 0.82) : rnd(0.95, 1.08);
      // 結巴：一開始同一個音短短地重複幾次，中間停一下
      const rep = i < stutter;
      this.voice(s, { f0: base * (loud ? 1.25 : 1) * (rep ? 1.05 : rnd(0.94, 1.08)), f1, dur: rep ? 0.07 : dur, v: rep ? 'e' : vowels[Math.floor(Math.random() * vowels.length)], v2: rep ? 'e' : vowels[Math.floor(Math.random() * vowels.length)], rat: 0, vib: 4, br: 0.18, lp: loud ? 3400 : 2600, vol: loud ? 0.28 : 0.18 }, t);
      t += (rep ? 0.07 + 0.12 : dur + rnd(0.015, 0.04));
    }
  }

  // ---------- 加班回合（殭屍模式的彩蛋） ----------

  // 回合開始：辦公室的電話響（鈴——鈴——）
  officeRing() {
    const s = { vol: 1, pan: 0, wet: 0.25 };
    for (const at of [0, 0.5]) {
      for (let i = 0; i < 8; i++) this.tone(s, 'square', i % 2 ? 1320 : 1480, i % 2 ? 1320 : 1480, 0.045, 0.035, 5000, at + i * 0.045);
    }
  }

  // AI wang 出招
  otCast(world, ev, p) {
    const flat = { vol: 1, pan: 0, wet: 0.3 };
    if (ev.k === 'train') {
      // 高鐵：兩聲喇叭，等一下列車轟隆開過去
      for (const at of [0, 0.45]) {
        this.tone(flat, 'sawtooth', 330, 330, 0.35, 0.05, 2200, at);
        this.tone(flat, 'sawtooth', 415, 415, 0.35, 0.04, 2200, at);
      }
      this.noise2(flat, { dur: 1.2, attack: 0.5, vol: 0.5, freq: 500, buf: this.brown, at: 1.2 });
    } else if (ev.k === 'crash') {
      // 市值崩盤：一路往下掉的音
      this.tone(flat, 'sine', 1400, 120, 1.2, 0.07, 4000);
      this.tone(flat, 'triangle', 700, 60, 1.2, 0.05, 3000, 0.05);
    } else if (ev.k === 'pie') {
      const s = this.spatial(world, ev.x, ev.y, p, 40) ?? flat;
      this.noise2(s, { dur: 0.35, attack: 0.05, vol: 0.4, filter: 'bandpass', freq: 1400, q: 1.2 }); // 丟出去的呼呼聲
    } else if (ev.k === 'harmony') {
      // 不和諧的和弦
      for (const f of [220, 233, 311, 330]) this.tone(flat, 'sawtooth', f, f * 0.98, 1, 0.025, 2000);
    } else if (ev.k === 'meeting') {
      // 會議通知：叮咚
      this.tone(flat, 'sine', 988, 988, 0.4, 0.09, 6000);
      this.tone(flat, 'sine', 784, 784, 0.6, 0.09, 6000, 0.25);
    } else if (ev.k === 'turn') {
      // 轉正：收銀機「鏘鏘」
      for (const [f, at] of [[1568, 0], [2093, 0.08], [2637, 0.16]]) this.tone(flat, 'triangle', f, f, 0.3, 0.06, 8000, at);
    }
  }

  // 大餅、K 棒砸下來，高鐵撞到人：悶悶的一聲
  otImpact(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    if (ev.k === 'train') this.noise2(s, { dur: 0.4, attack: 0.002, vol: 0.9, freq: 900 });
    else if (ev.k === 'pie') this.noise2(s, { dur: 0.18, attack: 0.002, vol: 0.5, freq: 700 }); // 啪
    else this.tone(s, 'square', 260, 90, 0.18, 0.06, 1500);
  }

  // 餅是畫的：往下的兩個音
  sadBlip() {
    const s = { vol: 1, pan: 0, wet: 0.1 };
    this.tone(s, 'triangle', 660, 640, 0.15, 0.07, 5000);
    this.tone(s, 'triangle', 440, 420, 0.3, 0.07, 5000, 0.16);
  }

  // 朱老師的燈：開關「喀」一聲
  lampClick(on) {
    const s = { vol: 1, pan: 0, wet: 0.05 };
    this.noise2(s, { dur: 0.03, attack: 0.001, vol: 0.5, filter: 'highpass', freq: 2500 });
    if (on) this.tone(s, 'sawtooth', 120, 120, 0.5, 0.012, 600, 0.03); // 日光燈的嗡嗡聲
  }

  // 薪資單：哇、哇、哇、哇——（伸縮喇叭）
  sadTrombone() {
    const s = { vol: 1, pan: 0, wet: 0.3 };
    [[392, 0.35], [370, 0.35], [349, 0.35], [330, 1.1]].reduce((at, [f, d]) => {
      this.voice(s, { f0: f / 2, f1: d > 1 ? 0.92 : 0.98, dur: d, v: 'o', v2: 'u', rat: 0, vib: d > 1 ? 6 : 0, vibD: 0.02, br: 0.1, lp: 1800, vol: 0.22 }, at);
      return at + d + 0.05;
    }, 0);
  }

  // 下班了：兩聲輕輕的鐘
  offWork() {
    const s = { vol: 1, pan: 0, wet: 0.5 };
    this.tone(s, 'sine', 659, 655, 1.2, 0.08, 5000);
    this.tone(s, 'sine', 523, 520, 1.6, 0.08, 5000, 0.5);
  }

  // 回聘、這個還好吧：短短的提示音
  otChime(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.tone(s, 'triangle', 880, 1320, 0.2, 0.05, 6000);
  }

  // 標記（滑鼠中鍵）：每一種一個短短的提示音（沒有方向）
  pingBeep(k) {
    const s = { pan: 0, wet: 0.05, vol: 1 };
    const notes = { spot: [[880, 'triangle'], [1175, 'triangle']], ask: [[660, 'triangle'], [990, 'triangle']], help: [[784, 'triangle'], [988, 'triangle'], [1175, 'triangle']], warn: [[1400, 'square'], [1400, 'square']], loot: [[1319, 'sine'], [1760, 'sine']] };
    const list = Object.hasOwn(notes, k) ? notes[k] : notes.spot;
    list.forEach(([f, type], i) => this.tone(s, type, f, f, 0.09, type === 'square' ? 0.03 : 0.06, 6000, i * 0.09));
  }

  hitConfirm(head) {
    const s = { pan: 0, wet: 0, vol: 1 };
    this.tone(s, 'square', head ? 2600 : 1700, head ? 2000 : 1500, 0.05, 0.08, 6000);
    if (head) this.tone(s, 'triangle', 3200, 3000, 0.12, 0.08, 8000, 0.04);
  }

  // 子彈打在人身上（0.61）：聽得出有沒有打穿護甲（要扛還是要退）。自己被打最清楚；自己打中別人、附近別人互打照距離、方向（別人互打小聲一點）。
  // ar：0 打在肉上、1 打穿（裂開＋打進肉裡）、2 勉強打穿（板子裂開的「啪喀」）、3 大部分擋住（悶悶的「咚」）、4 擦傷（短短的「鏗」）、5 彈開（跳彈的「叮～」）。頭盔高音一點
  armorHit(world, ev, p) {
    const self = ev.id === p.id;
    const mine = !self && ev.by === p.id;
    // 別人互打：每秒最多 OTHER_HITS 個（殭屍模式一大群的時候不會太吵、太吃效能）
    if (!self && !mine) {
      const now = this.ctx.currentTime;
      this.otherHits = (this.otherHits ?? []).filter((t) => now - t < 1);
      if (this.otherHits.length >= OTHER_HITS) return;
      this.otherHits.push(now);
    }
    let s = self ? { pan: 0, wet: 0.02, vol: 1, cutoff: 9000 } : this.spatial(world, ev.x, ev.y, p, mine ? 40 : 26);
    // 自己打中的：再遠、隔著窗也聽得到（最小聲 0.35；彈開、擦傷沒有命中音效，只靠這一聲）
    if (mine) s = s ? { ...s, vol: Math.max(0.35, s.vol) } : { pan: 0, wet: 0.05, vol: 0.35, cutoff: 6000 };
    if (!s) return;
    if (!self && !mine) s.vol *= 0.6;
    const v = s.vol;
    const k = ev.headshot ? 1.3 : 1;
    switch (ev.ar) {
      case 0:
        this.tone(s, 'sine', 150, 55, 0.12, 0.4 * v, 500);
        this.noise2(s, { vol: 0.3, dur: 0.07, freq: 600 });
        break;
      case 1:
        this.noise2(s, { vol: 0.4, dur: 0.04, freq: 2600, filter: 'highpass' });
        this.tone(s, 'sine', 130, 50, 0.15, 0.45 * v, 500, 0.01);
        break;
      case 2:
        this.noise2(s, { vol: 0.45, dur: 0.07, freq: 1400 * k, filter: 'bandpass', q: 2 });
        this.tone(s, 'square', 420 * k, 170 * k, 0.08, 0.16 * v, 2500);
        this.tone(s, 'sine', 110, 60, 0.1, 0.25 * v, 400, 0.02);
        break;
      case 3:
        this.tone(s, 'triangle', 240 * k, 170 * k, 0.17, 0.42 * v, 1500);
        this.noise2(s, { vol: 0.2, dur: 0.06, freq: 800 });
        break;
      case 4:
        this.tone(s, 'square', 950 * k, 760 * k, 0.07, 0.18 * v, 5000);
        this.tone(s, 'triangle', 1900 * k, 1700 * k, 0.06, 0.12 * v, 8000);
        break;
      default:
        this.tone(s, 'triangle', 2700 * k, 1500 * k, 0.3, 0.26 * v, 9000);
        this.tone(s, 'sine', 3500 * k, 3000 * k, 0.09, 0.1 * v, 9000);
    }
  }

  // 護甲被打壞（0.61）：碎裂的一聲（自己的最清楚）
  armorBreak(world, ev, p) {
    const s = ev.id === p.id ? { pan: 0, wet: 0.02, vol: 1, cutoff: 9000 } : this.spatial(world, ev.x, ev.y, p, 26);
    if (!s) return;
    this.noise2(s, { vol: 0.5, dur: 0.35, freq: 1800, filter: 'bandpass', q: 1.5 });
    this.tone(s, 'square', ev.head ? 900 : 700, 120, 0.3, 0.2 * s.vol, 3000);
  }

  hurt(k = 1) {
    const s = { vol: 0.5 * k, pan: 0, cutoff: 700, wet: 0 };
    this.noise2(s, { dur: 0.18, attack: 0.003 });
    this.tone(s, 'sine', 110, 50, 0.2, 0.4 * k, 400);
  }

  // ---------- 殭屍模式 ----------
  // 回合開始：遠處的鐘（不和諧的泛音，很長的餘音）；野狗回合：雷聲＋狼嚎；別的特殊回合：鐘敲三下＋低低的嗡聲
  roundBell(dogs, sp = null) {
    const s = { vol: 1, pan: 0, wet: 0.5 };
    for (const [ratio, v] of [[1, 0.28], [2.76, 0.1], [5.4, 0.05], [0.5, 0.12]]) this.tone(s, 'sine', 98 * ratio, 96 * ratio, 3.2, v, 4000);
    this.tone(s, 'sine', 98, 96, 2.6, 0.18, 4000, 1.4);
    if (sp && !dogs) {
      this.tone(s, 'sine', 98, 96, 2.6, 0.16, 4000, 2.6);
      this.tone(s, 'sawtooth', 49, 46, 4, 0.05, 300, 0.2);
    }
    if (dogs) {
      this.noise2({ ...s, vol: 0.6 }, { dur: 2.5, attack: 0.02, freq: 600, buf: this.brown });
      this.voice({ ...s, vol: 1 }, { f0: 420, f1: 1.3, dur: 2, v: 'u', v2: 'o', rat: 0, vib: 5, vibD: 0.03, br: 0.3, lp: 3000, vol: 0.18, fm: 1.4 }, 0.6);
    }
  }

  // 回合結束：一段往上飄的和弦
  // 搶劫模式（0.64）：警報鈴（兩個音一直換）
  alarmBell() {
    const s = { vol: 1, pan: 0, wet: 0.35 };
    for (let i = 0; i < 8; i++) this.tone(s, 'square', i % 2 ? 740 : 980, i % 2 ? 740 : 980, 0.24, 0.05, 3000, i * 0.25);
  }

  // 警笛：突擊開始（上上下下兩次）。1.48.2 全面審查：改名（之前跟後面環境音的 siren(pan) 同名，被蓋掉：突擊開始只聽到很小聲的遠方警笛）
  assaultSiren() {
    const s = { vol: 1, pan: 0, wet: 0.5 };
    for (let i = 0; i < 2; i++) {
      this.tone(s, 'sawtooth', 600, 1150, 0.9, 0.05, 2200, i * 1.8);
      this.tone(s, 'sawtooth', 1150, 600, 0.9, 0.05, 2200, i * 1.8 + 0.9);
    }
  }

  // 鑽頭卡住：嗶嗶兩聲
  jamBeep(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 60) ?? { vol: 0.5, pan: 0, wet: 0.2 };
    for (const at of [0, 0.22]) this.tone(s, 'square', 520, 520, 0.14, Math.max(0.04, s.vol * 0.08), 2500, at);
  }

  // 呼叫器：嗶嗶嗶（大家都聽得到，要趕快去回）
  pagerBuzz() {
    const s = { vol: 1, pan: 0, wet: 0.1 };
    for (const at of [0, 0.18, 0.36, 0.9, 1.08, 1.26]) this.tone(s, 'square', 1320, 1320, 0.1, 0.05, 5000, at);
  }

  // 電擊特警舉槍：嗶嗶的充電聲（越來越高）
  taserWarn(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 25);
    if (!s) return;
    for (const at of [0, 0.25, 0.5]) this.tone(s, 'square', 1500 + at * 1200, 1500 + at * 1200, 0.08, s.vol * 0.06, 6000, at);
  }

  // 電到了：劈哩啪啦的電流聲
  taserZap(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 25) ?? { vol: 0.6, pan: 0, wet: 0.1 };
    for (let i = 0; i < 6; i++) this.noise2(s, { dur: 0.06, vol: 0.25, filter: 'bandpass', freq: 3000 + i * 400, q: 2, at: i * 0.11 });
    this.tone(s, 'sawtooth', 120, 90, 0.7, s.vol * 0.08, 2500);
  }

  // 隱形人衝過來：電流的嗡嗡聲越來越高（聽到就轉身）
  cloakerCharge(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.tone(s, 'sawtooth', 180, 900, 0.7, s.vol * 0.1, 3000);
    this.tone(s, 'square', 360, 1800, 0.7, s.vol * 0.04, 5000);
  }

  // 被踢倒：重重的一腳
  cloakerKick(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 25) ?? { vol: 0.6, pan: 0, wet: 0.1 };
    this.noise2(s, { dur: 0.18, vol: 0.6, filter: 'lowpass', freq: 600 });
    this.tone(s, 'sine', 110, 50, 0.25, s.vol * 0.3, 800);
  }

  // 子彈打在盾牌上：鏘
  shieldPing(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.tone(s, 'triangle', 2600, 2200, 0.12, s.vol * 0.08, 8000);
    this.noise2(s, { dur: 0.05, vol: 0.2, filter: 'highpass', freq: 3500 });
  }

  // 平民尖叫（看到你、要跑去報警）
  civScream(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.voice(s, { f0: 620, f1: 1.25, dur: 0.9, v: 'a', v2: 'e', rat: 0, vib: 7, vibD: 0.05, br: 0.35, lp: 4200, vol: 0.2, fm: 1.3 });
  }

  // 刷門禁卡、修好鑽頭：短短的「嗶」
  cardBeep() {
    const s = { vol: 1, pan: 0, wet: 0.05 };
    this.tone(s, 'sine', 1760, 1760, 0.09, 0.06, 6000);
  }

  // 干擾器：高頻的「嗡」一下
  ecmPulse(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    this.tone(s, 'sawtooth', 2400, 300, 0.35, s.vol * 0.08, 5000);
  }

  roundEnd() {
    const s = { vol: 1, pan: 0, wet: 0.45 };
    [220, 261.6, 329.6, 415.3].forEach((f, i) => this.tone(s, 'triangle', f, f * 1.003, 2.2, 0.08, 2500, i * 0.18));
  }

  // 窗戶的木板：被拆（木頭裂開、碎片）、釘回去（敲兩下釘子）
  board(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, ev.fix ? 12 : 18);
    if (!s) return;
    if (ev.fix) {
      for (const at of [0, 0.14]) {
        this.tone(s, 'sine', 560, 280, 0.05, s.vol * 0.35, 3000, at);
        this.noise2(s, { dur: 0.015, attack: 0.0005, vol: 0.45, filter: 'highpass', freq: 3000, at });
      }
      this.tone(s, 'sine', 320, 190, 0.08, s.vol * 0.25, 1200, 0.2);
      return;
    }
    this.noise2(s, { dur: 0.09, attack: 0.001, vol: 2, filter: 'bandpass', freq: 1800, q: 0.8 });
    this.noise2(s, { dur: 0.22, attack: 0.004, vol: 0.9, freq: 450 });
    this.tone(s, 'sawtooth', 170, 85, 0.14, s.vol * 0.25, 1500);
    this.tone(s, 'sine', 110, 55, 0.12, s.vol * 0.4, 500);
    for (let i = 0; i < 3; i++) this.tone(s, 'triangle', rnd(2800, 5000), 2500, 0.02, s.vol * 0.15, 8000, rnd(0.03, 0.12));
  }

  // 神秘箱：打開時一段八音盒的旋律（轉的那幾秒）；飛走時往下掉的聲音；出現時亮一下
  mysteryBox(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    s.wet = Math.max(s.wet, 0.3);
    if (ev.open) {
      const notes = [659, 784, 988, 784, 880, 1047, 988, 784, 659, 784, 988, 1319];
      notes.forEach((f, i) => this.tone(s, 'triangle', f, f, 0.32, s.vol * 0.12, 6000, i * 0.31));
    } else if (ev.leave) {
      this.tone(s, 'sine', 600, 90, 1.4, s.vol * 0.18, 2000);
      this.noise2(s, { dur: 1.2, attack: 0.1, vol: 0.2, filter: 'bandpass', freq: 800, q: 0.7 });
    } else if (ev.arrive) {
      this.tone(s, 'sine', 300, 900, 0.8, s.vol * 0.12, 4000);
    }
  }

  // 買牆上的槍：粉筆、紙鈔的沙沙聲
  chalk() {
    this.noise2({ vol: 0.18, pan: 0, wet: 0.02 }, { dur: 0.12, attack: 0.02, filter: 'bandpass', freq: 3000, q: 1 });
    this.racked();
  }

  // 堵住的門打開：木板、雜物被推開、倒下
  buyDoor(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.noise2(s, { dur: 0.6, attack: 0.02, vol: 0.5, freq: 900, buf: this.brown });
    for (let i = 0; i < 4; i++) this.noise2(s, { dur: 0.06, vol: 0.4, filter: 'bandpass', freq: rnd(900, 2500), q: 1.2, at: rnd(0.05, 0.6) });
    this.tone(s, 'sine', 90, 40, 0.4, s.vol * 0.4, 500, 0.5);
  }

  // 喝能力飲料：咕嚕咕嚕兩口，再一聲叮
  drink() {
    const s = { vol: 1, pan: 0, wet: 0.05 };
    for (const at of [0, 0.22]) this.tone(s, 'sine', 300, 180, 0.15, 0.1, 1500, at);
    this.tone(s, 'triangle', 520, 880, 0.5, 0.06, 5000, 0.45);
  }

  // 發電機發動：越來越快的低鳴
  // 停電：電流聲往下掉、啪一聲
  powerOff() {
    const s = { vol: 1, pan: 0, wet: 0.3 };
    this.tone(s, 'sawtooth', 120, 30, 1.6, 0.12, 600);
    this.noise2(s, { dur: 0.12, vol: 0.5, filter: 'bandpass', freq: 2500, q: 2, at: 1.5 });
  }

  // 跳屍從天花板掉下來：碰一聲＋尖細的嘶吼
  // 1.10.0 車頂：咚一聲跳上來，接著鐵皮上的腳步聲
  roofSteps(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 40) ?? { vol: 0.5, pan: 0, wet: 0.1 };
    this.noise2(s, { dur: 0.16, vol: 0.55, filter: 'lowpass', freq: 380, buf: this.brown });
    this.tone(s, 'triangle', 150, 70, 0.22, s.vol * 0.18, 900);
    const n = Math.max(2, Math.min(14, Math.round((ev.t ?? 4) * 2.2)));
    for (let i = 1; i <= n; i++) this.tone(s, 'triangle', 120 + (i % 2) * 25, 80, 0.07, s.vol * 0.09, 700, i * 0.42 + Math.random() * 0.06);
  }

  // 1.11.0 火車煞車：鐵輪磨鐵軌的尖聲
  brake() {
    const s = { vol: 0.6, pan: 0, wet: 0.2 };
    this.tone(s, 'sawtooth', 1900, 1100, 1.6, 0.035, 5000);
    this.tone(s, 'sawtooth', 2350, 1500, 1.4, 0.025, 6000, 0.1);
    this.noise2(s, { dur: 1.6, vol: 0.12, filter: 'highpass', freq: 2500 });
  }

  // 1.10.0 長橋：殭屍掉進河裡
  splash(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.noise2(s, { dur: 0.5, vol: 0.45, filter: 'bandpass', freq: 1400, freq1: 500, at: 0.35 });
    this.noise2(s, { dur: 0.25, vol: 0.25, filter: 'lowpass', freq: 500, buf: this.brown, at: 0.35 });
  }

  jumpDrop(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.noise2(s, { dur: 0.15, vol: 0.5, freq: 300, buf: this.brown });
    this.creature(s, 'jumper', 'alert');
  }

  powerOn() {
    const s = { vol: 1, pan: 0, wet: 0.3 };
    this.tone(s, 'sawtooth', 40, 120, 2, 0.12, 600);
    this.noise2(s, { dur: 2, attack: 0.5, vol: 0.12, freq: 500, buf: this.brown });
  }

  // 地上冒出一個掉落道具：閃亮的一聲
  dropAppear(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 25);
    if (!s) return;
    for (const [f, at] of [[1319, 0], [1760, 0.08], [2093, 0.16]]) this.tone(s, 'sine', f, f, 0.3, s.vol * 0.06, 8000, at);
  }

  // 1.12.0 火車模式：殭屍掉東西（很常掉，小聲一點）、撿到（叮一聲）
  tdropAppear(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 18);
    if (!s) return;
    this.tone(s, 'sine', 1568, 1568, 0.12, s.vol * 0.025, 8000);
  }

  tlootPick() {
    const s = { vol: 1, pan: 0, wet: 0.2 };
    [988, 1319].forEach((f, i) => this.tone(s, 'triangle', f, f, 0.12, 0.05, 6000, i * 0.06));
  }

  // 撿到掉落道具：每一種不一樣的提示音（全場爆炸是一聲巨響）
  pickupJingle(kind) {
    const s = { vol: 1, pan: 0, wet: 0.3 };
    if (kind === 'nuke') {
      this.noise2({ ...s, vol: 0.8 }, { dur: 1.6, attack: 0.01, freq: 1500 });
      this.tone(s, 'sine', 60, 22, 1.6, 0.6, 400);
      return;
    }
    const tunes = { ammo: [523, 659, 784], insta: [392, 523, 392, 523], double: [659, 988, 1319], carpenter: [440, 554, 659] };
    (tunes[kind] ?? [880, 1320]).forEach((f, i) => this.tone(s, 'triangle', f, f, 0.22, 0.09, 6000, i * 0.1));
  }

  // 野狗出現：一道閃電（劈啪聲和低沉的雷聲）
  dogSpawn(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 40);
    if (!s) return;
    s.wet = Math.max(s.wet, 0.4);
    this.noise2(s, { dur: 0.15, attack: 0.001, vol: 0.6, filter: 'highpass', freq: 2000 });
    this.noise2(s, { dur: 1.2, attack: 0.02, vol: 0.5, freq: 400, buf: this.brown, at: 0.05 });
  }

  // 吐酸屍吐出來：「嘔」一聲
  spitHork(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 18);
    if (!s) return;
    this.creature(s, 'spitter', 'alert');
    this.noise2(s, { dur: 0.2, attack: 0.02, vol: 0.4, filter: 'bandpass', freq: 1300, q: 1.2, at: 0.25 });
  }

  // 跳屍蹲低準備撲：尖叫一聲（聽到就往旁邊閃）
  leapCrouch(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    this.creature(s, 'jumper', 'alert');
    this.noise2(s, { dur: 0.12, attack: 0.04, vol: 0.25, filter: 'bandpass', freq: 900, q: 1.5, at: 0.35 });
  }

  // 纏人屍抓住人：濕濕的一聲抓住；被抓的、隊友都聽得到一聲警告
  grabbed(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30) ?? { vol: 0.3, pan: 0, cutoff: 3000, dist: 30, wet: 0.4 };
    this.noise2(s, { dur: 0.18, attack: 0.003, vol: 0.6, filter: 'bandpass', freq: 600, q: 1 });
    this.creature(s, 'grabber', 'alert');
    const flat = { vol: 1, pan: 0, wet: 0.1 };
    for (const [f, at] of [[740, 0], [554, 0.14], [740, 0.28]]) this.tone(flat, 'square', f, f, 0.1, 0.05, 3000, at);
  }

  // Boss 出場：很低的號角聲（整張地圖都聽得到），再從牠那邊傳來一聲吼
  bossArrive(world, ev, p) {
    const flat = { vol: 1, pan: 0, wet: 0.45 };
    this.tone(flat, 'sawtooth', 55, 52, 1.6, 0.12, 700);
    this.tone(flat, 'sawtooth', 82, 78, 1.6, 0.08, 900, 0.05);
    this.noise2({ ...flat, vol: 0.4 }, { dur: 1.4, attack: 0.3, freq: 300, buf: this.brown });
    const s = this.spatial(world, ev.x, ev.y, p, 80) ?? { vol: 0.35, pan: 0, cutoff: 1500, dist: 60, wet: 0.5 };
    this.creature({ ...s, vol: Math.min(1, s.vol * 1.4) }, ev.kind, 'alert', 0.9);
  }

  // 打倒 Boss：往上的和弦
  bossDown() {
    const flat = { vol: 1, pan: 0, wet: 0.3 };
    for (const [f, at] of [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36]]) this.tone(flat, 'triangle', f, f, 0.6, 0.1, 7000, at);
  }

  // 巨屍準備跺地：低吼；霧之母準備尖叫：吸一口氣
  slamWindup(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 40);
    if (!s) return;
    if (ev.kind === 'mistmother') this.noise2(s, { dur: 1, attack: 0.8, vol: 0.4, filter: 'bandpass', freq: 900, q: 0.8 });
    else this.creature(s, ev.kind, 'alert');
  }

  // 震下來了：巨屍是很重的一聲「咚」；霧之母是很尖、很長的尖叫
  slamHit(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 60) ?? { vol: 0.3, pan: 0, cutoff: 1500, dist: 50, wet: 0.5 };
    const big = { ...s, vol: Math.min(1, s.vol * 1.3), wet: Math.max(s.wet ?? 0.2, 0.35) };
    if (ev.kind === 'mistmother') {
      this.creature(big, 'mistman', 'alert');
      this.noise2(big, { dur: 1.2, attack: 0.02, vol: 0.5, filter: 'highpass', freq: 2500 });
      return;
    }
    this.noise2(big, { dur: 0.8, attack: 0.003, vol: 1, freq: 500, buf: this.brown });
    this.tone(big, 'sine', 60, 25, 0.8, Math.min(1, s.vol * 1.2), 300);
  }

  // 消失在霧裡、從霧裡出來：一陣風聲
  vanishWhoosh(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 25);
    if (!s) return;
    this.noise2(s, { dur: 0.6, attack: ev.on ? 0.05 : 0.4, vol: 0.4, filter: 'bandpass', freq: ev.on ? 1800 : 900, q: 0.7 });
  }

  // 陷阱：開的時候電流嗡的一聲（電網）或呼的一聲燒起來（火牆），關的時候往下的一聲
  trapSound(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 35);
    if (!s) return;
    if (!ev.on) {
      this.tone(s, 'square', 160, 60, 0.5, s.vol * 0.1, 1200);
      return;
    }
    this.tone(s, 'sawtooth', 60, 120, 0.4, s.vol * 0.15, 2000);
    for (let i = 0; i < 6; i++) this.noise2(s, { dur: 0.03, attack: 0.001, vol: 0.4, filter: 'highpass', freq: 3500, at: 0.1 + i * rnd(0.04, 0.08) });
    this.noise2({ ...s, wet: 0.3 }, { dur: 0.9, attack: 0.15, vol: 0.4, freq: 1200, buf: this.brown });
  }

  // 縫合怪裂開：很濕的一聲
  splitSplat(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 40);
    if (!s) return;
    this.noise2(s, { dur: 0.4, attack: 0.003, vol: 0.8, filter: 'bandpass', freq: 500, q: 0.8 });
    this.creature(s, 'stitch', 'death');
  }

  // 喚屍者叫殭屍出來：低低的唸咒聲，地底下轟一聲
  summonChant(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 40);
    if (!s) return;
    this.creature(s, 'summoner', 'idle');
    this.noise2({ ...s, wet: 0.5 }, { dur: 0.8, attack: 0.2, vol: 0.5, freq: 400, buf: this.brown, at: 0.2 });
    this.tone(s, 'sine', 220, 110, 1, s.vol * 0.12, 1500, 0.1);
  }

  // 放下機槍塔：金屬架子打開、上膛
  turretDeploy(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 18);
    if (!s) return;
    this.noise2(s, { dur: 0.06, vol: 0.5, filter: 'bandpass', freq: 2200, q: 2 });
    this.tone(s, 'square', 300, 180, 0.08, s.vol * 0.15, 2500, 0.05);
    this.noise2(s, { dur: 0.05, vol: 0.6, filter: 'bandpass', freq: 3000, q: 2, at: 0.25 });
    this.tone(s, 'sine', 880, 1320, 0.15, s.vol * 0.12, 6000, 0.4);
  }

  // 機槍塔收掉：往下的嗶一聲
  turretDown(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 18);
    if (!s) return;
    this.tone(s, 'sine', 990, 440, 0.35, s.vol * 0.15, 5000);
    this.noise2(s, { dur: 0.08, vol: 0.4, filter: 'bandpass', freq: 1500, q: 2, at: 0.3 });
  }

  // 勾人屍舉手：鐵鍊甩動的嘩啦聲（看不到也聽得到：快閃開）
  hookWindup(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 22);
    if (!s) return;
    this.creature(s, 'grabber', 'alert');
    for (let i = 0; i < 5; i++) this.noise2(s, { dur: 0.04, vol: 0.35, filter: 'bandpass', freq: 2400 + i * 300, q: 3, at: i * 0.11 });
  }

  // 鉤子丟出去：咻
  hookThrow(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 22);
    if (!s) return;
    this.noise2(s, { dur: 0.25, vol: 0.4, filter: 'bandpass', freq: 1800, q: 1.2 });
  }

  // 勾到人：金屬「喀」一聲，鐵鍊拉緊
  hookSnag(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.noise2(s, { dur: 0.06, vol: 0.6, filter: 'bandpass', freq: 3000, q: 3 });
    this.tone(s, 'square', 220, 160, 0.3, s.vol * 0.1, 1500, 0.05);
    for (let i = 0; i < 6; i++) this.noise2(s, { dur: 0.03, vol: 0.3, filter: 'bandpass', freq: 2200, q: 3, at: 0.1 + i * 0.08 });
  }

  // 火焰塔噴火：低低的「呼——」
  flameRoar(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    this.noise2(s, { dur: 0.4, attack: 0.05, vol: 0.45, freq: 700, buf: this.brown });
    this.noise2(s, { dur: 0.3, attack: 0.03, vol: 0.15, filter: 'bandpass', freq: 1800, q: 0.8 });
  }

  // 火焰塔沒燃料：噗噗兩聲、嘶
  fuelOut(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    for (const at of [0, 0.15]) this.noise2(s, { dur: 0.08, vol: 0.4, freq: 400, buf: this.brown, at });
    this.noise2(s, { dur: 0.5, vol: 0.12, filter: 'highpass', freq: 3000, at: 0.3 });
  }

  // 機槍塔被殭屍打：敲到鐵的「鏘」
  turretClang(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 14);
    if (!s) return;
    this.noise2(s, { dur: 0.05, vol: 0.35, filter: 'bandpass', freq: 3200, q: 4 });
    this.tone(s, 'triangle', 1400, 1250, 0.12, s.vol * 0.08, 6000);
  }

  // 機槍塔被打壞了：碎掉的金屬聲、往下的嗶嗶
  turretBreak(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.noise2(s, { dur: 0.3, vol: 0.7, filter: 'bandpass', freq: 1800, q: 1.5 });
    this.tone(s, 'square', 660, 220, 0.25, s.vol * 0.12, 3000, 0.1);
    this.tone(s, 'square', 440, 110, 0.4, s.vol * 0.12, 2500, 0.4);
  }

  // 機槍塔修好了：棘輪轉幾下、上膛
  turretFix(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 18);
    if (!s) return;
    for (let i = 0; i < 4; i++) this.noise2(s, { dur: 0.03, vol: 0.4, filter: 'bandpass', freq: 2600, q: 3, at: i * 0.07 });
    this.tone(s, 'sine', 660, 990, 0.15, s.vol * 0.12, 6000, 0.32);
  }

  // 酸液落地：濕濕的一聲，再嘶嘶冒煙
  acidSplat(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 16);
    if (!s) return;
    this.noise2(s, { dur: 0.25, attack: 0.005, vol: 0.5, filter: 'bandpass', freq: 800, q: 1 });
    this.noise2(s, { dur: 2.5, attack: 0.2, vol: 0.12, filter: 'highpass', freq: 4000, at: 0.1 });
  }

  // 尖叫者叫：很長、很尖
  scream(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.creature(s, 'screamer', 'alert');
  }

  // ---------- 背景音 ----------
  // 每一幀呼叫：照這張地圖換一套背景音（慢慢淡入淡出），隨機放一些遠處的聲音；生命很低時有心跳聲。
  // active：遊戲畫面（標題、選單時背景音淡出）
  update(world, dt, active = true) {
    if (!this.ctx || !Number.isFinite(dt)) return;
    if (this.ctx.state === 'suspended') return; // 單人暫停：音訊時鐘停住了，計時也停（不然繼續時會一次冒出來）
    const p = world && (world.viewer ?? world.player);
    this.updateMusic(world, p, active);
    // 0.93 火車模式的近戰：沒力的時候一直喘
    if (active && p && world.zm?.train && p.exhausted && !p.dead) {
      this.breathT = (this.breathT ?? 0) - dt;
      if (this.breathT <= 0) this.tmBreath(0);
    } else this.breathT = 0;
    const want = active && p ? sceneOf(world) : null;
    if (want !== (this.scene?.name ?? null)) {
      if (this.scene) this.fadeScene(this.scene);
      this.scene = want ? this.buildScene(want) : null;
    }
    if (!this.scene || !p) return;
    const sc = this.scene;
    // 在室內：風小一點、殘響短一點（半秒看一次）
    this.envT -= dt;
    if (this.envT <= 0) {
      this.envT = 0.5;
      this.indoor = indoorAt(world, p);
      const t = this.ctx.currentTime;
      if (sc.wind) sc.wind.gain.setTargetAtTime(sc.windLevel * (this.indoor ? 0.3 : 1), t, 1);
      if (sc.rustle) sc.rustle.gain.setTargetAtTime(this.indoor ? 0 : sc.rustleLevel, t, 1);
      // 殭屍模式：回合中低鳴比較大聲、比較亮，回合之間比較安靜
      if (sc.drone && world.zm) {
        const busy = world.zm.state === 'active';
        sc.drone.gain.setTargetAtTime(busy ? 0.16 : 0.08, t, 2);
        sc.droneLp.frequency.setTargetAtTime(busy ? 420 : 220, t, 2);
      }
    }
    // 0.78 火車模式開車：車輪「喀噹、喀噹」（越快越密）、隆隆聲和風照檔位
    if (sc.name === 'trainDrive' && world.zm?.train?.drive) {
      const T = world.zm.train;
      const speed = gearOf(T).speed;
      if (this.envT >= 0.49) {
        // 半秒調一次（上面剛看過在不在室內）
        if (sc.rumble) sc.rumble.g.gain.setTargetAtTime(0.18 + speed * 0.035, this.ctx.currentTime, 0.8);
        if (sc.wind && !this.indoor) sc.wind.gain.setTargetAtTime(0.12 + speed * 0.04, this.ctx.currentTime, 0.8);
      }
      this.clackT = (this.clackT ?? 0) - dt;
      if (this.clackT <= 0 && T.phase === 'drive' && !world.zm.over) {
        this.clackT = 3.4 / speed;
        this.railClack(this.indoor ? 0.6 : 1);
      }
    }
    // 隨機的遠處聲音
    for (const ev of sc.events) {
      ev.t -= dt;
      if (ev.t > 0) continue;
      const busy = world.zm && world.zm.state === 'active';
      ev.t = rnd(ev.every[0], ev.every[1]) * (ev.busy && !busy ? 2 : 1);
      if (ev.outdoor && this.indoor) continue;
      this[ev.fn](rnd(-0.9, 0.9));
    }
    // 心跳：生命低於 3 成（死了、在安全屋不算）
    const low = !world.safehouse && !p.dead && p.hp > 0 && p.hp < (p.maxHp || 100) * 0.3;
    if (low) {
      this.beatT = (this.beatT ?? 0) - dt;
      if (this.beatT <= 0) {
        const k = 1 - p.hp / ((p.maxHp || 100) * 0.3);
        this.beatT = 60 / (70 + 50 * k);
        this.heartbeat(0.14 + 0.16 * k);
      }
    } else this.beatT = 0;
  }

  // 一套背景音：持續的聲音（風、樹葉、低鳴…）接到這一套的音量上（淡入），加上隨機的遠處聲音
  buildScene(name) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(1, t + 3);
    gain.connect(this.ambBus);
    const sc = { name, gain, nodes: [], events: [] };
    const loop = (buf, filter, freq, q, level) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filter;
      f.frequency.value = freq;
      if (q) f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(f).connect(g).connect(gain);
      src.start(t, Math.random() * buf.duration);
      sc.nodes.push(src);
      return { src, f, g };
    };
    const lfo = (target, rate, depth) => {
      const o = ctx.createOscillator();
      o.frequency.value = rate;
      const g = ctx.createGain();
      g.gain.value = depth;
      o.connect(g).connect(target);
      o.start(t);
      sc.nodes.push(o);
    };
    const wind = (level, freq) => {
      const w = loop(this.pink, 'bandpass', freq, 0.6, level);
      lfo(w.f.frequency, 0.07, freq * 0.4); // 風聲高低變化
      lfo(w.g.gain, 0.11, level * 0.5); // 一陣一陣
      sc.wind = w.g;
      sc.windLevel = level;
    };
    // 錄音的環境音（0.49）：載好了才接上（還沒載好就先載，載好時這一套還在才接）
    const rec = (key, level, filter, freq) => {
      const attach = (buf) => {
        if (!buf || this.scene !== sc) return;
        const r = loop(buf, filter ?? 'lowpass', freq ?? 20000, 0, level);
        r.g.gain.setValueAtTime(0.0001, ctx.currentTime);
        r.g.gain.exponentialRampToValueAtTime(level, ctx.currentTime + 3);
      };
      if (this.buffers[key]) queueMicrotask(() => attach(this.buffers[key]));
      else this.load(key, SFX_FILES[key])?.then(attach);
    };
    const used = { forest: ['amb_crickets'], mine: ['amb_drips', 'amb_dungeon'], zombie: ['amb_dungeon'] }[name] ?? [];
    for (const k of ['amb_crickets', 'amb_drips', 'amb_dungeon']) if (!used.includes(k)) this.forget(k); // 換地方：用不到的環境音丟掉（正在淡出的還會播完）
    if (name === 'forest') rec('amb_crickets', 0.28, 'lowpass', 7000);
    else if (name === 'mine') {
      rec('amb_drips', 0.45);
      rec('amb_dungeon', 0.25, 'lowpass', 2500);
    } else if (name === 'zombie') rec('amb_dungeon', 0.12, 'lowpass', 1800);
    if (name === 'forest') {
      wind(0.35, 500);
      const r = loop(this.noise, 'highpass', 3500, 0, 0.04); // 樹葉沙沙
      lfo(r.g.gain, 0.11, 0.03);
      sc.rustle = r.g;
      sc.rustleLevel = 0.04;
      sc.events.push({ fn: 'crow', every: [20, 45], t: rnd(8, 20), outdoor: true }, { fn: 'farCreak', every: [25, 50], t: rnd(10, 25) });
    } else if (name === 'mine') {
      wind(0.18, 350);
      loop(this.brown, 'lowpass', 120, 0, 0.3); // 坑道深處的隆隆聲
      sc.events.push({ fn: 'drip', every: [1.5, 5], t: 2 }, { fn: 'rockSettle', every: [25, 55], t: rnd(10, 30) });
    } else if (name === 'city') {
      wind(0.45, 650);
      loop(this.brown, 'lowpass', 90, 0, 0.2); // 城市遠處的低鳴
      sc.events.push({ fn: 'siren', every: [40, 80], t: rnd(10, 30) }, { fn: 'farBark', every: [25, 50], t: rnd(15, 30) }, { fn: 'metalClank', every: [30, 60], t: rnd(10, 40) });
    } else if (name === 'safe') {
      loop(this.brown, 'lowpass', 160, 0, 0.12); // 房間裡很安靜的底噪
      sc.events.push({ fn: 'farCreak', every: [20, 40], t: rnd(8, 20) });
    } else if (name === 'zombie') {
      wind(0.2, 420);
      // 低鳴：兩個低音（五度）＋一個不和諧的音，經過慢慢開合的低通
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      const dg = ctx.createGain();
      dg.gain.value = 0.08;
      lp.connect(dg).connect(gain);
      for (const [f, type] of [[55, 'sawtooth'], [82.6, 'sawtooth'], [58.3, 'triangle']]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.detune.value = rnd(-8, 8);
        o.connect(lp);
        o.start(t);
        sc.nodes.push(o);
      }
      lfo(lp.frequency, 0.05, 80);
      sc.drone = dg;
      sc.droneLp = lp;
      // 很高、很小聲、互相打架的兩個音（不安）
      for (const f of [622, 659]) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = 0.006;
        o.connect(g).connect(gain);
        o.start(t);
        sc.nodes.push(o);
      }
      sc.events.push({ fn: 'farMoan', every: [4, 11], t: 3, busy: true }, { fn: 'thunder', every: [40, 80], t: rnd(20, 40) });
    } else if (name === 'trainDrive') {
      // 0.78 火車模式開車：風（開得越快越大）、車底的隆隆聲；車輪壓過鐵軌接縫的「喀噹」在 update 裡照速度打拍子
      wind(0.3, 900);
      sc.rumble = loop(this.brown, 'lowpass', 150, 0, 0.3);
      sc.events.push({ fn: 'farMoan', every: [5, 12], t: 4, busy: true });
    }
    return sc;
  }

  // 配樂：標題畫面、安全屋、地圖（各張不一樣）、交戰（附近開槍、中彈之後一陣子）、殭屍模式。換的時候淡出淡入
  updateMusic(world, p, active) {
    const now = this.ctx.currentTime;
    let want;
    if (!active || !p) want = 'title';
    else if (world.safehouse) want = 'safe';
    else if (world.zm) want = 'zombie';
    else if (now < this.combatUntil) want = 'combat';
    else want = ['forest', 'mine', 'city'].includes(world.mapId) ? world.mapId : 'forest';
    // 殭屍模式：回合之間小聲一點
    const level = world.zm && active && world.zm.state !== 'active' ? 0.55 : 1;
    if (this.music && this.music.name === want) {
      this.musicWant = want; // 中途又換回來：正在載的那一首載好了也不要放
      if (this.music.level !== level) {
        this.music.level = level;
        this.music.gain.gain.setTargetAtTime(level, now, 1.5);
      }
      return;
    }
    if (this.musicWant === want) return; // 正在載
    this.musicWant = want;
    this.load(`music_${want}`, MUSIC_FILES[want]).then((buf) => {
      if (this.musicWant !== want || !this.ctx) return;
      const t = this.ctx.currentTime;
      if (this.music) {
        const old = this.music;
        old.gain.gain.cancelScheduledValues(t);
        old.gain.gain.setValueAtTime(Math.max(0.0001, old.gain.gain.value), t);
        old.gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
        old.src.stop(t + 2.6);
        this.music = null;
        // 記憶體：只留現在這一首、剛剛那一首、交戰的（其他的下次再載）
        for (const k of Object.keys(MUSIC_FILES)) if (k !== want && k !== old.name && k !== 'combat') this.forget(`music_${k}`);
      }
      if (!buf) return; // 載不到：舊的淡出，這裡就安靜
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(level, t + 2.5);
      src.connect(gain).connect(this.musicBus);
      src.start(t);
      this.music = { name: want, src, gain, level };
    });
  }

  fadeScene(sc) {
    const t = this.ctx.currentTime;
    sc.gain.gain.cancelScheduledValues(t);
    sc.gain.gain.setValueAtTime(Math.max(0.0001, sc.gain.gain.value), t);
    sc.gain.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    for (const n of sc.nodes) n.stop(t + 2.1);
  }

  // 背景的遠處聲音（pan：左右）。都走背景音的音量
  amb(pan, wet = 0.6) {
    return { vol: 1, pan, wet, cutoff: 2500 };
  }

  crow(pan) {
    const s = { ...this.amb(pan), cutoff: 3500 };
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) this.voice(s, { f0: rnd(480, 560), f1: 0.8, dur: 0.22, v: 'a', v2: 'er', rat: 60, ratD: 0.6, vib: 0, br: 0.6, lp: 3500, vol: 0.12, fm: 1.3 }, i * 0.38, this.ambBus);
  }

  farCreak(pan) {
    this.voice(this.amb(pan, 0.5), { f0: rnd(120, 180), f1: 0.7, dur: rnd(0.6, 1), v: 'er', v2: 'u', rat: 40, ratD: 0.9, vib: 0, br: 0, lp: 1500, vol: 0.06, fm: 2 }, 0, this.ambBus);
  }

  drip(pan) {
    const f = rnd(900, 1600);
    this.tone(this.amb(pan, 0.7), 'sine', f, f * 0.5, 0.06, 0.1, 4000, 0, this.ambBus);
  }

  rockSettle(pan) {
    const s = this.amb(pan, 0.7);
    this.noise2(s, { dur: 1.2, attack: 0.05, vol: 0.35, freq: 300, buf: this.brown, bus: this.ambBus });
    for (let i = 0; i < 4; i++) this.noise2(s, { dur: 0.04, vol: 0.12, filter: 'bandpass', freq: rnd(1500, 3500), q: 2, at: rnd(0.2, 1.2), bus: this.ambBus });
  }

  siren(pan) {
    const s = { ...this.amb(pan, 0.7), cutoff: 1500 };
    for (let i = 0; i < 2; i++) {
      this.tone(s, 'sine', 620, 920, 1.8, 0.035, 1500, i * 3.6, this.ambBus);
      this.tone(s, 'sine', 920, 620, 1.8, 0.035, 1500, i * 3.6 + 1.8, this.ambBus);
    }
  }

  farBark(pan) {
    const s = { ...this.amb(pan, 0.7), cutoff: 1800 };
    for (const at of [0, 0.25, 0.9]) this.voice(s, { f0: rnd(380, 440), f1: 0.8, dur: 0.12, v: 'a', v2: 'o', rat: 0, vib: 0, br: 0.4, lp: 1800, vol: 0.1, fm: 1.4 }, at, this.ambBus);
  }

  metalClank(pan) {
    const s = this.amb(pan, 0.7);
    for (const [f, at] of [[220, 0], [330, 0.02], [470, 0.04]]) this.tone(s, 'triangle', f, f * 0.98, 1.2, 0.03, 2000, at, this.ambBus);
  }

  farMoan(pan) {
    const s = { ...this.amb(pan, 0.75), cutoff: 900 };
    const types = ['zombie', 'zombie', 'runner', 'crawler', 'bloater'];
    const set = VOICES[types[Math.floor(Math.random() * types.length)]].idle;
    this.voice(s, { ...set, f0: pick(set.f0), dur: pick(set.dur), vol: set.vol * 0.35 }, 0, this.ambBus);
  }

  // 0.78 火車的車輪壓過鐵軌接縫：「喀噹—喀噹」（前後兩組輪子）
  railClack(k = 1) {
    const s = { vol: 1, pan: 0, wet: 0.05 };
    for (const at of [0, 0.11]) {
      this.noise2(s, { dur: 0.06, vol: 0.16 * k, filter: 'bandpass', freq: 1800, q: 1.2, at, bus: this.ambBus });
      this.tone(s, 'sine', 120, 70, 0.08, 0.1 * k, 400, at, this.ambBus);
    }
  }

  // 0.79 蒸汽汽笛：兩個有點不和的音（和弦）、一點顫音，後面是蒸汽聲
  steamWhistle(dur = 1.3) {
    const s = { vol: 1, pan: 0, wet: 0.35 };
    for (const f of [466, 554, 698]) {
      this.tone(s, 'sawtooth', f, f * 0.985, dur, 0.035, 2600);
      this.tone(s, 'triangle', f * 1.003, f * 0.99, dur, 0.05, 3000);
    }
    this.noise2(s, { dur: dur + 0.3, attack: 0.05, vol: 0.12, filter: 'highpass', freq: 2500 });
  }

  // 換檔：拉桿「喀」一聲、蒸汽「嘶」
  gearShift() {
    const s = { vol: 1, pan: 0, wet: 0.1 };
    this.noise2(s, { dur: 0.05, vol: 0.4, filter: 'bandpass', freq: 2400, q: 2 });
    this.tone(s, 'square', 220, 180, 0.06, 0.08, 1200);
    this.noise2(s, { dur: 0.7, attack: 0.05, vol: 0.18, filter: 'highpass', freq: 3000, at: 0.08 });
  }

  thunder(pan) {
    const s = { ...this.amb(pan, 0.6), cutoff: 700 };
    this.noise2(s, { dur: 3, attack: 0.3, vol: 0.5, freq: 400, buf: this.brown, bus: this.ambBus });
  }

  // 心跳：「咚—咚」
  heartbeat(vol) {
    const s = { vol: 1, pan: 0, wet: 0 };
    this.tone(s, 'sine', 62, 40, 0.12, vol, 300);
    this.tone(s, 'sine', 55, 36, 0.1, vol * 0.7, 300, 0.2);
  }
}

// 這個世界用哪一套背景音
export function sceneOf(world) {
  if (world.safehouse) return 'safe';
  if (world.zm?.train?.drive) return 'trainDrive'; // 0.78 火車模式開車：車輪、隆隆聲、風
  if (world.zm) return 'zombie';
  return ['forest', 'mine', 'city'].includes(world.mapId) ? world.mapId : 'forest';
}

// 聽的人在不在室內：大樓裡（市區的樓層），或四周大部分方向 20 格內都有牆
export function indoorAt(world, p) {
  if (world.safehouse) return true;
  if (world.zoneGrid && zoneOf(world, p.x, p.y) > 0) return true;
  let walls = 0;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    for (let r = 1; r <= 20; r++) {
      const x = Math.floor(p.x + Math.cos(a) * r);
      const y = Math.floor(p.y + Math.sin(a) * r);
      if (world.map.maskAt(SOUNDPROOF, x, y)) {
        walls++;
        break;
      }
    }
  }
  return walls >= 6;
}
