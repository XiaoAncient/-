import { depotAt, BOILER, DEPOT, boilerMax, boilerUps, layOf, trainLay, turretSpots } from '../data/train.js';
import { bedUse, isMedBed, rackUse, isAmmoRack } from './traincars.js';
import { ammoCarBlast } from './trainammo.js';
import { mileArrive, legArrive, addStack } from './trainrun.js';
import { TMAT_WEIGHT } from '../data/trainmelee.js';
import { MILES, MILE_KINDS } from '../data/train.js';
import { passArrive, passHas, passRecHas } from './trainpass.js';
import { allyHelp, allyBye } from './trainfaction.js';
import { mapFxTick } from './trainmapfx.js';
import { PASS } from '../data/trainpass.js';
import { locoOf, FOG, fogLv, fogMiles } from '../data/trainmeta.js';
import { WEAPONS, ITEMS, THROWABLES, defaultAmmo } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { B, BULLETPROOF, REACH_BLOCK, OPAQUE, boardsAt, FLOOR_INFO } from './tiles.js';
import { AREAS, WINDOWS, BUY_DOORS, WALL_BUYS, BOX_SPOTS, BOX_PRICE, ASYLUM_SPAWNS, PERKS, PERK_SPOTS, PERK_MAX, STAMINA_PERK, GENERATOR, DROP_KINDS, DROP_NAMES, AMMO_SPOTS, AMMO_BOX, PAP_SPOT, PAP_PRICES, TURRET_SPOT, TURRET_PRICE, TURRET_FIX, FLAME_PRICE, FLAME_FIX, FLAME_FUEL, TRAP, TRAPS, trapZone, TURRET_MAX_LV, TURRET_UP, FLAME_UP } from '../data/asylum.js';
import { PLAYER, MAX_THROWABLES } from '../config.js';
import { windowOut, windowPair } from './mapgen_asylum.js';
import { Rng } from './rng.js';
import { makeItem } from './inventory.js';
import { combatant, addEntity } from './entity.js';
import { makeBeast, updateBeast, separate } from './beasts.js';
import { applyDamage, dealDamage, swapHolster, tmCancel } from './combat.js';
import { tmZombie } from './trainmelee.js';
import { emitNoise, canHear } from './noise.js';
import { lineClear, angleDiff } from './visibility.js';
import { walkableLine } from './pathfind.js';
import { moveCircle } from './collision.js';
import { followPath, turnToward } from './ai.js';
import { findInteractable, dropToGround } from './containers.js';
import { spawnFire, turretBlast } from './throwables.js';
import { xtrapTick, wireTick } from './traintraps.js';
import { weaponStats, PAP, papLevel, papOf } from './stats.js';
import { otRoll, startOvertime, updateOvertime, otBoss, otStaff, otLeap, otLeapStart, otLanded, otEvent, otEnd, otBossHp, otPoints, lampOff } from './overtime.js';
import { OT, OT_TRAIN } from '../data/overtime.js';
import { SPECIALS, SPECIAL_KINDS, SILENT } from '../data/specials.js';
import { CULT, CURSE } from '../data/train.js';
import { TSHOT, TLAMP, TSPIKE, THORN, TVENT, CABDOOR, AISLE, WINX, winTear, cleanWinBr, TSPEC, CAR_TYPES, LINE_Z, TGUN_KINDS, TGUNS, TKIND_NAME, shellsOn, TSHELL_KINDS, TGREN, TMORTAR, TBOLT, TMOD, TSHIELD, TLURE } from '../data/train.js';
import { cabTools, hornUse, ventUse, hornWait, ventWait, hornCalm } from './trainloco.js';
import { TM, TRAIN_KIT, TRAIN_SPAWNS, LEVER, TTURRET, ELITE, CARS, TOP, SEGS, segOf, hasLup, LOCO_UPS, ROUTE, REWARD_CAR, TDROP, TDROP_KINDS, TBOSS, TZ, trainDoors } from '../data/train.js';
import { rewardOpen } from './trainreward.js';
import { newRun, stationOf, fightOf, personOf, applyPerson, trainPhaseTick, stationWin, driveOf, keepSpot, placeAt, trainIntroTick, nextSeg } from './trainrun.js';
import { driveState, driveTick, driveZombie, trainLever, roofAdd, roofTick } from './traindrive.js';
import { lootState, lootZombie, trainDeposit, isBench, inTrain, startScavenge } from './trainloot.js';
import { cabDoorTick, cabDoorFront, atCabDoor, cabDoorShut, hurtCabDoor, cabDoorRepair, cabDoorHp } from './traincab.js'; // 1.31.5 鍋爐房前面的安全門
import { trapTick, braceMul, armMul } from './traintools.js'; // 1.32.1 工作台做的工具
import { benchUse } from './traincraft.js';
import { blindZombie, unaware } from './trainblind.js';
import { placeTrainTurret, trainTurretUse, trainTurret, turretAction, trainTurretAuto, spikeTick, spikeInfo, winxTick, tspecOf, boltHome } from './trainbuild.js';
import { talentTick, talentKill } from './traintalent.js';
import { startRaid, raidTick, raidersLeft } from './trainraid.js';
import { tradeState } from './traintrade.js';
import { pickEvent, eventFightWon } from './trainevent.js';

// 殭屍模式（和主遊戲完全分開：裝備帶不進來、東西帶不出去，存檔不動）。
//   回合：每一回合殭屍更多、更硬、更快。殭屍從窗外走過來，一片一片拆窗戶的木板，拆光就爬進來
//   分數：打中 +10、打死 +50（爆頭、刀砍再多一點）、修一片木板 +10（每回合有上限）
//   花分數：牆上的槍（已經有就是補子彈，半價）、神秘箱（隨機一把槍；抽幾次之後會搬家）、堵住的門（打開新的區域）
//   一陣子沒受傷會回血；單人倒下就結束，合作時隊友來扶，沒扶起來的人下一回合用老舊手槍重來（分數保留）
//   0.30：發電機、能力飲料機（倒地就沒了）、掉落道具（彈藥補滿、一擊必殺、雙倍分數、全場爆炸、木板全修）、
//         吐酸屍（地上的酸液）、盔甲屍、尖叫者（附近的殭屍變快）、野狗回合
//   0.41：加班回合（彩蛋，src/sim/overtime.js）
//   0.43：特殊回合（data/specials.js：野狗、跳屍、毒氣、爆屍、濃霧、靜音、屍潮、停電），zm.sp 是這一回合是哪一種
// 地圖的配置在 data/asylum.js。只有開房的那一邊（和單人）跑這裡；加入的人看房主送來的狀態（net/host.js 的 zm）
//   0.76 火車模式（zm.train，data/train.js）：同一套窗戶、拆木板、爬進來，但沒有分數、買的東西、掉落道具、特殊回合、Boss、回血；
//         一站三波（startWave），撐過最後一波就贏；補木板用全隊的木板材料；殭屍從地圖邊上走過來（zm.train.sources）

export const ZM = {
  maxRound: 50, // 撐過這一回合就贏
  startPoints: 500,
  firstDelay: 8, // 第 1 回合開始前幾秒
  breakTime: 12, // 回合之間休息幾秒
  maxAlive: Infinity, // 場上最多幾隻（0.47：沒有上限，太多會卡再說）
  // 出怪的節奏跟著打死的速度（0.38）：打死一隻，下一隻提早「間隔 × haste」秒出來（最快隔 minGap 秒）；
  // 場上的殭屍少於「lowAlive × 人數」隻：間隔再 × lowGap（殺光了就趕快補上來）
  haste: 0.5,
  minGap: 0.25,
  lowAlive: 3,
  lowGap: 0.6,
  hit: 10, // 打中（同一隻同一步只算一次：霰彈的彈丸不會一發算 8 次）
  kill: 50,
  head: 50, // 爆頭打死再多
  melee: 80, // 用刀砍死再多
  board: 10, // 修一片木板
  boardCap: 300, // 每一回合修木板最多拿多少分
  repairTime: 0.55, // 按住 E 幾秒釘回一片
  regenDelay: 4, // 幾秒沒受傷開始回血
  regenRate: 30, // 每秒回多少
  meleeMul: 2.5, // 刀砍殭屍的傷害倍率（第 1、2 回合一刀一隻；實際用 combat.js 的 ZOMBIE_MELEE）
  grenadesMax: 4,
  boxRoll: 4, // 神秘箱轉幾秒
  boxTake: 10, // 轉出來之後幾秒內要拿，不然就沒了
  boxAway: 6, // 搬家：幾秒後在別的地方出現
  bodies: 5, // 屍體留幾秒
  stuck: 25, // 幾秒沒有前進（附近也沒有人）就換一隻（卡住了）
  drop: 0.015, // 打死一隻掉道具的機率
  // 掉哪一種（權重）：0.47 特殊效果少掉一半，彈藥補滿一樣（打死一隻 0.5%）
  dropW: { ammo: 2, insta: 1, double: 1, nuke: 1, carpenter: 1 },
  dropsPerRound: 4, // 一回合最多掉幾個
  dropLife: 25, // 道具在地上留幾秒
  powerTime: 30, // 一擊必殺、雙倍分數幾秒
  nukePts: 400, // 全場爆炸：每個人 +400
  carpenterPts: 200, // 木板全修：每個人 +200
  selfRevives: 3, // 單人「自救」一場最多買幾次
  rescue: 100, // 打死抓著隊友的纏人屍：多拿這麼多分
};

// 機槍塔（車庫院子的機槍塔箱買，按 B 放在面前）：自動打附近看得到的殭屍，沒有時間限制。每個人最多一座
//   range 射程（格）　rpm 每分鐘幾發　turn 轉動速度（弧度/秒）　spread 散佈（度）　speed 子彈速度　pen 穿甲
//   傷害跟著回合變強（turretDamage）；打死的分數算放的人的
//   hp：殭屍會打它（離殭屍 aggro 格內、比最近的人還近：先打機槍塔），一下扣那隻殭屍咬人的傷害；爆屍爆炸 × blast
//   打壞了就不會動，走過去按 E 修理（TURRET_FIX 分）；沒壞的時候站在旁邊（pick 格內）按 B 收回來（血不會回）
//   radius：殭屍打它的時候算的大小　bossMul：打 Boss（加班回合的 AI wang、同事也算）的傷害倍率
export const TURRET = { hp: 1200, aggro: 2.6, radius: 0.3, blast: 3, pick: 1.6, range: 14, rpm: 440, turn: 4, spread: 3, speed: 80, pen: 3, weapon: 'lmg_556', bossMul: 0.5 };
// 火焰塔（0.45，停屍間的火焰塔箱買）：朝 range 格內最近的殭屍噴火（轉得比機槍塔慢），扇形 cone 度內的殭屍每 tick 秒燒一次：
//   一下的傷害 = 這一回合霧屍的生命 × dmg（最少 minDmg）；著火 burn.t 秒（每秒 burn.dps × 霧屍的生命）、變慢 slow.t 秒（速度 × slow.mul；Boss × slow.boss）
//   瞄準：範圍裡有小怪就先打小怪（最近的），只有 Boss 才打 Boss（加班回合的 AI wang、同事也算 Boss）
//   打 Boss 傷害 × bossMul；焚化爐屍不怕火（不會著火、不會變慢），一下只扣 immune 點；燒到的不算「打中」的分數（打死照算）
//   fuel：燃料（秒，噴火的時候才會用），用完就停，按 E 加滿（FLAME_FUEL 分）。生命、被殭屍打、修理（FLAME_FIX 分）、收回都和機槍塔一樣
export const FLAME = { hp: 1200, range: 5.5, cone: 22, turn: 3, aim: 0.35, tick: 0.2, dmg: 0.08, minDmg: 6, burn: { t: 5, dps: 0.12, min: 3 }, slow: { t: 3, mul: 0.6, boss: 0.85 }, fuel: 40, bossMul: 0.5, immune: 1 };
const FLAME_DEF = { name: '火焰塔', rarity: 'rare' };
// 升級（0.47）：Lv1～5 的轉速、射速（火焰塔：多久燒一次）、傷害（火焰塔的著火也是）倍率；Lv5 = 上面的 TURRET、FLAME
export const TURRET_LV = { turn: [0.5, 0.625, 0.75, 0.875, 1], rate: [0.6, 0.7, 0.8, 0.9, 1], dmg: [0.5, 0.625, 0.75, 0.875, 1] };
export function turretLevel(k) {
  return Number.isInteger(k?.level) ? Math.max(1, Math.min(TURRET_MAX_LV, k.level)) : 1;
}
export function turretLv(k) {
  const i = turretLevel(k) - 1;
  return { turn: TURRET_LV.turn[i], rate: TURRET_LV.rate[i], dmg: TURRET_LV.dmg[i] * (k?.mod === 'power' ? TMOD.power.dmg : 1) }; // 1.46.0 火車模式的 Lv3 強化改裝
}
// 升到下一級要多少分（已經最高：0）
export function upgradePrice(k) {
  return (k.kind === 'flame' ? FLAME_UP : TURRET_UP)[turretLevel(k) - 1] ?? 0;
}
// 這一座的生命上限（機槍塔、火焰塔）
export function turretMaxHp(k) {
  return k.kind === 'flame' ? FLAME.hp : TURRET.hp;
}
const TNAME = { mg: '機槍塔', flame: '火焰塔' };

export function turretDamage(r) {
  return Math.max(30, roundHp(r) * 0.15);
}

// Boss 回合（一般殭屍照常出；Boss 沒死，這一回合不會結束）：
//   第 5、15、25、35、45 回合是小 Boss（MINI_BOSSES 隨機一種，可以重複）
//   第 10、20、30、40 回合是大 Boss（BIG_BOSSES 一場裡每種各一次，順序每場不一樣），第 50 回合是最終 Boss（FINAL_BOSS）
//   delay：回合開始幾秒後出現　miniHp／bigHp／finalHp：生命是同一回合霧屍的幾倍　perMate：多一個人生命多幾成
//   kill：打死的人多拿幾分　team：大 Boss、最終 Boss 打倒了，每個人都拿幾分
//   打倒了：掉一個彈藥補滿（大 Boss 再多掉一個一擊必殺、雙倍分數、木板全修其中一個）
export const MINI_BOSSES = ['butcher', 'plague', 'summoner'];
export const BIG_BOSSES = ['giant', 'stitch', 'burner', 'warden'];
export const FINAL_BOSS = 'mistmother';
export const BOSS = { delay: 5, miniHp: 25, mini5: 16, bigHp: 45, finalHp: 75, perMate: 0.6, kill: 500, team: 1000 };
const BIG_DROPS = ['insta', 'double', 'carpenter'];
// 1.49.0 試玩：第 5 回合的小 Boss 25 → 16 倍（要打第 4 回合整波的 2.4 倍）、大 Boss 60 → 45 倍（40 次死掉有 28 次在 Boss 回合）
export function bossHp(r, n = 1, kind = 'mini') {
  const mul = kind === 'final' ? BOSS.finalHp : kind === 'big' ? BOSS.bigHp : r === 5 ? BOSS.mini5 : BOSS.miniHp;
  return Math.round(roundHp(r) * mul * (1 + BOSS.perMate * (Math.max(1, n) - 1)));
}
// 這一回合有沒有 Boss：'mini' 小 Boss、'big' 大 Boss、'final' 最終 Boss，沒有：null
export function bossRound(r) {
  if (r % 10 === 5) return 'mini';
  if (r > 0 && r % 10 === 0) return r >= ZM.maxRound ? 'final' : 'big';
  return null;
}
// 一場裡大 Boss 的順序（照種子打亂；獨立的亂數，其他東西出現的順序不會變）
function bigOrder(seed) {
  const rng = new Rng((seed + 4747) >>> 0);
  const list = [...BIG_BOSSES];
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export { DROP_KINDS, DROP_NAMES }; // 掉落道具（data/asylum.js）
const NUKE = { id: -2, kind: 'env', name: '全場爆炸', x: 0, y: 0 };
const NUKE_DEF = { name: '全場爆炸', rarity: 'common' };

// 0.90 火車模式：霧屍裡面穿制服的有多少（chance），其中軍人佔多少（soldier；其他是警察）
export const UNIFORM = { chance: 0.1, soldier: 0.3 };
export const HP_MUL = { zombie: 1, runner: 0.65, crawler: 0.8, bloater: 1.7, spitter: 0.8, armored: 1.4, screamer: 0.8, dog: 0.35, tank: 4, jumper: 0.75, grabber: 1.1, shade: 0.8, snagger: 1.1, fireman: 1.2, zcop: 1, zsoldier: 1.1, zalarm: 1.5, zacid: 0.8, zriot: 1.6, zwater: 0.9, zsoak: 1.5 };
const DMG = { zombie: 40, runner: 30, crawler: 25, bloater: 40, spitter: 25, armored: 40, screamer: 25, dog: 20, tank: 55, jumper: 25, grabber: 20, shade: 30, snagger: 25, fireman: 35, zcop: 40, zsoldier: 40, zalarm: 25, zacid: 25, zriot: 40, zwater: 30, zsoak: 40 }; // 一下咬多少（100 血：被咬 3 下倒地）
const CLIMB = { zombie: 1.2, runner: 0.7, crawler: 1.6, bloater: 1.5, spitter: 1.2, armored: 1.4, screamer: 0.9, tank: 1.8, jumper: 0.6, grabber: 1, shade: 0.8, snagger: 1.1, fireman: 1.3, zcop: 1.2, zsoldier: 1.2, zalarm: 1, zacid: 1.2, zriot: 1.7, zwater: 1, zsoak: 1.5 }; // 爬窗戶要幾秒
const LEAP_DEFS = {};
const GRAB_DEFS = {};
const HOOK_DEFS = {};
const SPIT_DEFS = {};
const GAS_DEF = { name: '爬屍的毒氣', rarity: 'common' };
const SWIPE_REACH = 2.0; // 在窗外抓得到窗內的人（站在窗邊修木板會被抓）
const APPROACH = 0.92; // 拆木板時站在窗戶外面多遠（窗戶的中心算起）
const EXPLODE_DEFS = {};
const SWIPE_DEFS = {};

// 神秘箱裡的槍（權重）。牆上買得到的便宜槍很少出現
export const BOX_POOL = {
  pistol_auto: 5, pistol_45: 5, pistol_revolver: 3, smg_compact: 4, smg_45: 4, smg_rapid: 5, smg_silenced: 4,
  shotgun_pump: 3, shotgun_police: 5, shotgun_auto: 5, shotgun_foreman: 2,
  rifle_ar: 5, rifle_556: 5, rifle_battle: 4, rifle_marksman: 5, rifle_dmr: 4, rifle_mil: 3, rifle_silenced: 3,
  sniper_bolt: 3, sniper_mist: 1.5, lmg_556: 4, crossbow: 3, launcher_40: 2.5,
  // 殭屍模式專用：一般的槍
  zw_drum: 4, zw_dual: 4, zw_belt: 2.5, zw_amr: 2.5,
  // 殭屍模式專用：特殊武器
  zw_raygun: 0, zw_thunder: 1, zw_tesla: 1.5, throw_decoy: 3,
};
// 霧光槍：抽到的機率是 RAYGUN_CHANCE（整個箱子的 2%；身上已經有的槍不會再抽到，所以那時候會再高一點點）
export const RAYGUN_CHANCE = 0.02;
BOX_POOL.zw_raygun = Math.round(((Object.values(BOX_POOL).reduce((s, w) => s + w, 0) * RAYGUN_CHANCE) / (1 - RAYGUN_CHANCE)) * 1000) / 1000;
// 殭屍模式專用的槍拿到時的備彈
const Z_RESERVE = { zw_raygun: 160, zw_thunder: 12, zw_tesla: 15 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 這一回合有幾隻（n：幾個玩家）
export function roundCount(r, n = 1) {
  return Math.round((4 + 2 * r + 0.12 * r * r) * 1.5 * (1 + 0.5 * (Math.max(1, n) - 1)));
}

// 霧屍這一回合的生命：第 9 回合以前每回合 +25，之後每回合 ×1.03（血量不要太多，數量多一點）
export function roundHp(r) {
  return r <= 9 ? 60 + 25 * (r - 1) : 260 * 1.03 ** (r - 9);
}

// 1.13.0 火車模式（使用者）：殭屍的血固定，不跟著站、段變（TZ.hp；Boss 另外算，照段落升）。其他模式照回合
export function hordeHp(world, r = world?.zm?.round ?? 1) {
  return world?.zm?.train ? TZ.hp : roundHp(r);
}
// 這一種殭屍的血（火車模式：固定的 × 種類的倍率；警報屍一下就死）
export function typeHp(world, type, r = world?.zm?.round ?? 1) {
  if (world?.zm?.train && type === 'zalarm') return TZ.alarm;
  return Math.max(1, Math.round(hordeHp(world, r) * (HP_MUL[type] ?? 1)));
}

// 手榴彈、榴彈、誘餌娃娃打殭屍的倍率：正中央大約炸死一隻同回合的霧屍（第 1 回合 ×1）
export function blastMul(r) {
  return Math.max(1, (roundHp(r) / roundHp(1)) * 0.55);
}
// 1.13.0 火車模式：殭屍的血固定，爆炸的倍率也固定
function blastMulOf(world, r) {
  return world.zm?.train ? Math.max(1, (TZ.hp / roundHp(1)) * 0.55) : blastMul(r);
}

// 這一隻是哪一種：爬屍第 3 回合、跑屍第 4、爆屍第 5、跳屍第 7、吐酸屍第 8、隱形屍第 8、防火屍第 8、盔甲屍第 9、尖叫者第 10、
// 勾人屍第 10、纏人屍第 11（只有合作：coop）、重屍第 12 回合開始
export function pickType(rng, r, coop = false) {
  const mix = [
    ['bloater', r >= 5 ? Math.min(0.1, 0.04 + (r - 5) * 0.005) : 0],
    ['crawler', r >= 3 ? 0.08 : 0],
    ['runner', r >= 4 ? Math.min(0.25, (r - 3) * 0.04) : 0],
    ['spitter', r >= 8 ? 0.06 : 0],
    ['armored', r >= 9 ? Math.min(0.12, 0.03 + (r - 9) * 0.01) : 0],
    ['screamer', r >= 10 ? 0.05 : 0],
    ['jumper', r >= 7 ? Math.min(0.08, 0.03 + (r - 7) * 0.005) : 0],
    ['shade', r >= 8 ? Math.min(0.06, 0.03 + (r - 8) * 0.003) : 0],
    ['snagger', r >= 10 ? Math.min(0.05, 0.025 + (r - 10) * 0.0025) : 0],
    ['fireman', r >= 8 ? Math.min(0.06, 0.03 + (r - 8) * 0.003) : 0],
    ['grabber', coop && r >= 11 ? 0.04 : 0],
    ['tank', r >= 12 ? Math.min(0.06, 0.02 + (r - 12) * 0.004) : 0],
  ];
  const total = mix.reduce((s, [, p]) => s + p, 0);
  let x = rng.float() * Math.max(1, total / SPECIAL_MAX);
  for (const [type, p] of mix) if ((x -= p) < 0) return type;
  return 'zombie';
}
// 特殊殭屍最多佔幾成（後面的回合每一種的機率加起來超過的話，照比例縮小）
export const SPECIAL_MAX = 0.9;

// 野狗回合有幾隻
export function dogCount(r, n = 1) {
  return Math.round((6 + Math.floor(r / 3)) * (1 + 0.5 * (Math.max(1, n) - 1)));
}

// 霧屍走多快：前幾回合用走的，後面開始有小跑、跑的
function walkerSpeed(rng, r) {
  const pRun = clamp((r - 7) * 0.08, 0, 0.6);
  const pJog = clamp((r - 2) * 0.15, 0, 1 - pRun);
  const x = rng.float();
  const base = x < pRun ? 3.6 : x < pRun + pJog ? 2.4 : 1.35;
  return base * rng.range(0.92, 1.08);
}

// 特殊殭屍（霧屍、野狗以外的）跑得快一點（0.47）
export const SPECIAL_SPEED = 1.1;
export function speedFor(type, rng, r) {
  const v = baseSpeed(type, rng, r);
  return type === 'zombie' || type === 'dog' || ENEMIES[type]?.uniform || ENEMIES[type]?.alarm ? v : v * SPECIAL_SPEED;
}

function baseSpeed(type, rng, r) {
  if (type === 'runner') return rng.range(4.3, 4.8);
  if (type === 'crawler') return Math.min(1.8, 1 + 0.03 * r) * rng.range(0.9, 1.1);
  if (type === 'screamer') return rng.range(3, 3.6);
  if (type === 'dog') return rng.range(4.8, 5.2);
  if (type === 'jumper') return rng.range(3, 3.4);
  if (type === 'grabber') return rng.range(3.1, 3.5);
  if (type === 'shade') return rng.range(3, 3.5);
  if (type === 'snagger') return rng.range(2.4, 2.8);
  const w = walkerSpeed(rng, r);
  if (type === 'tank') return Math.min(1.9, w * 0.75);
  if (type === 'bloater') return Math.min(2.4, w * 0.8);
  if (type === 'spitter') return Math.min(2.6, w * 0.9);
  if (type === 'armored') return Math.min(3, w);
  if (type === 'fireman') return Math.min(2.8, w);
  if (type === 'zriot' || type === 'zsoak') return Math.min(2.1, w * 0.8); // 1.36.0 防暴屍（1.35.0 漏了，原本比霧屍還快）、浸水屍：走得慢
  if (type === 'zwater') return Math.max(w, rng.range(2.5, 2.9)); // 1.36.0 水鬼：至少小跑
  return w;
}

// 這一種的特性：盔甲屍的防彈衣（吃滿跟牠的生命一樣多的傷害才壞，combat.js）、防火屍不怕火
function traits(e, type) {
  if (type === 'armored') e.vest = e.maxHp;
  if (ENEMIES[type]?.fireproof) e.fireImmune = true;
}

// 一片木板要拆幾秒（回合越後面拆越快）
export function tearTime(r) {
  return Math.max(0.45, 1.3 - 0.03 * (r - 1));
}

// 下一隻多久之後出現（基本的間隔）
export function spawnGap(r) {
  return Math.max(0.4, 2.2 - 0.08 * (r - 1));
}

// 現在的間隔：場上快沒殭屍了就快一點
function currentGap(world) {
  if (world.zm.sp === 'horde') return SPECIALS.horde.gap; // 屍潮：一直衝進來
  const n = Math.max(1, world.players.filter((p) => !p.result).length);
  return spawnGap(world.zm.round) * (aliveCount(world) < ZM.lowAlive * n ? ZM.lowGap : 1);
}

// 打死一隻：下一隻提早出來（殺得越快出得越快）
function hasten(world) {
  const zm = world.zm;
  if (zm.state !== 'active' || zm.toSpawn <= 0) return;
  zm.spawnT = Math.min(zm.spawnT, Math.max(ZM.minGap, zm.spawnT - spawnGap(zm.round) * ZM.haste));
}

// ---------- 開局 ----------

// gen：地圖產生的結果（火車模式的窗戶、殭屍從哪裡來在裡面）
// run：火車模式（0.77）的一趟旅程（現在在哪一站；沒給就是新的一趟的第一站，見 sim/trainrun.js）
export function setupZombies(world, gen = null, run = null) {
  const rng = new Rng((world.seed + 3131) >>> 0);
  const train = Boolean(world.mapDef.train && gen?.zwindows); // 火車模式（0.76）：窗戶在火車上（mapgen_train.js）
  const src = train ? gen.zwindows.map((w) => ({ ...w, area: 0 })) : WINDOWS.flatMap((w) => windowPair(w).map((t) => ({ ...t, area: w.area })));
  const windows = src.map((w, i) => {
    const [dx, dy] = w.out ?? windowOut(w);
    return {
      i, area: w.area, x: w.x, y: w.y, dx, dy, side: w.side ?? null, steel: Boolean(w.steel), wi: w.wi ?? -1, // side：火車模式的殭屍從哪一邊來（north、south）；steel：0.96 駕駛室的鐵門；wi：0.97 第幾扇（機廠升級）
      ax: w.x + 0.5 + dx * APPROACH, ay: w.y + 0.5 + dy * APPROACH, // 窗外：拆木板的地方
      ix: w.x + 0.5 - dx, iy: w.y + 0.5 - dy, // 窗內：爬進來的地方
      sx: w.x + 0.5 + dx * 7, sy: w.y + 0.5 + dy * 7, // 殭屍出現的地方（窗外的路上）
    };
  });
  // 0.88.2 火車模式：窗戶上的木板跟著火車走（上一站被拆掉的還是拆掉的）
  if (train && Array.isArray(run?.boards)) {
    const tech = !run.drive && passRecHas(run, 'tech'); // 0.94 鐵路技師在車上：每到一站木板免費補滿
    windows.forEach((w, i) => {
      const n = tech ? 6 : run.boards[i];
      if (Number.isInteger(n) && n >= 0 && n <= 6) world.map.setBlock(w.x, w.y, B.BOARDS_0 + n);
    });
  }
  const first = rng.int(0, 2); // 一開始在大廳、病房區、車庫院子其中一個
  world.zm = {
    rng,
    round: 0,
    state: 'pre', // pre 第 1 回合之前、active 回合中、break 回合之間、over 結束
    timer: train ? TM.first : ZM.firstDelay,
    toSpawn: 0, // 這一回合還有幾隻沒出來
    spawnT: 0,
    areas: train ? [true] : AREAS.map((a) => a.id === 0), // 開了哪幾區（火車模式只有一區）
    doors: train ? [] : BUY_DOORS.map(() => false),
    windows,
    box: train ? null : { spot: first, uses: 0, moveAfter: rng.int(4, 9), roll: null, away: 0, next: -1 }, // 火車模式沒有神秘箱
    over: null,
    overAt: null,
    blastMul: 1, // 爆炸打殭屍的倍率（開回合時照回合算）
    power: false, // 發電機開了沒
    dark: 0, // 停電還要撐幾回合（停電回合開始時是 3，那一回合也算；0：沒停電）。停電的時候發電機修不好
    darkPower: false, // 停電前有沒有電（停電結束時照這個恢復）
    insta: 0, // 一擊必殺還剩幾秒
    double: 0, // 雙倍分數還剩幾秒
    drops: [], // 地上的掉落道具：{ kind, x, y, t 還剩幾秒 }
    dropsRound: 0, // 這一回合掉了幾個
    spits: [], // 飛行中的酸液
    acids: [], // 地上的酸液：{ x, y, t, dur, r, dps, owner }
    dogs: false, // 這一回合是野狗回合（zm.sp === 'dogs'）
    dogRound: rng.int(5, 7), // 下一個特殊回合（第一次一定是野狗回合）
    sp: null, // 這一回合是哪一種特殊回合（data/specials.js；不是：null）
    spLast: null, // 上一次的特殊回合（不會連續兩次一樣）
    spCount: 0, // 這一場有過幾次特殊回合
    spForce: null, // 下一回合一定是這種特殊回合（暫停選單的測試開關）
    hordeT: 0, // 屍潮回合還要撐幾秒
    lastKill: null, // 最後一隻死在哪裡（野狗回合結束時彈藥補滿掉在這裡）
    turrets: [], // 放下的機槍塔：{ id, owner, x, y, angle, hp, broken 打壞了, cd }
    turretSeq: 1,
    bossPending: null, // 這一回合還沒出來的 Boss：{ type, t 幾秒後出來 }
    bossId: null, // 場上的 Boss
    bossParts: [], // 縫合怪裂開的碎塊（全部打死才算打倒）
    bossType: null, // 這一回合的 Boss 是哪一種（碎塊的血條、獎勵照這個）
    bossBar: null, // 畫面上方的 Boss 血條：{ type, hp, max, x, y, hidden }（加入的人看房主送來的）
    bigOrder: bigOrder(world.seed), // 第 10、20、30、40 回合的大 Boss
    traps: train ? [] : TRAPS.map(() => ({ left: 0, coolLeft: 0, by: -1, tick: 0 })), // 陷阱：還開著幾秒、還要等幾秒才能再開、誰開的
    ot: null, // 加班回合（彩蛋）進行中的狀態（src/sim/overtime.js）
    otDone: false, // 這一場加班過了（一場最多一次）
    otForce: false, // 下一回合一定加班（暫停選單的測試開關）
    // 火車模式（0.76）：第幾波（0：還沒開始）、一共幾波、全隊的木板、殭屍從哪裡走過來
    //   0.77：run 這一趟旅程、station 這一站（路線圖的節點）、fight 這一站的屍群、phase 這一站進行到哪裡（fight、route、rest、depart、done、supply）、
    //         votes 投票（玩家編號 → 選項）、timer 開車倒數、next 決定去哪一站、swap 該換到下一站了、gone 離開的人（照名字）
    train: train ? trainState(world, gen, run) : null,
  };
  if (train) placeTrainTurret(world, world.zm.train.run.turret); // 0.80 平車上的砲塔（跟著火車走）
  if (train) placeTrainTurret(world, world.zm.train.run.turret2, 1); // 0.99 裝甲車廂的砲塔（沒掛裝甲車廂：放不了）
  if (train) for (const i of [0, 1, 2]) placeTrainTurret(world, world.zm.train.run.tx?.[i], 2 + i); // 1.34.0 平車擴充的兩座（沒裝：放不了）；1.46.0 第 4 座：車頭前面的
  if (train && Array.isArray(run?.locoCd)) { // 1.31.2 審查：驅屍汽笛、蒸汽噴口的冷卻接著算（房主換世界的時候帶過來；加入的人看快照）
    world.zm.train.hornAt = world.time + Math.max(0, Math.min(THORN.cd, Number(run.locoCd[0]) || 0));
    world.zm.train.ventAt = world.time + Math.max(0, Math.min(TVENT.cd, Number(run.locoCd[1]) || 0));
  }
  if (train && world.zm.train.exit) for (const d of trainDoors(layOf(world))) world.map.setBlock(d.x, d.y, B.DOOR); // 1.31.5 每一節車廂上下各一扇 // 1.12.0 精英站、終點站：生活車廂的門打得開（房主、加入的人都在這裡放：打完一段才加入的也一樣）
  if (!train) world.map.setBlock(BOX_SPOTS[first].x, BOX_SPOTS[first].y, B.MYSTERYBOX);
  else if (world.zm.train.phase === 'drive') {
    // 0.78 開車：一開車殭屍就追過來（強度照第幾欄）
    world.zm.state = 'active';
    world.zm.timer = 0;
    world.zm.round = driveOf(world.zm.train.run).diff;
    world.zm.blastMul = blastMulOf(world, world.zm.round);
  } else if (world.zm.train.phase !== 'fight') {
    if (world.zm.train.loot) world.zm.round = 2 + Math.floor(world.zm.train.run.col / 3) + (fogLv(world.zm.train.run) >= 7 ? FOG.diff : 0) + segOf(world.zm.train.run).diff; // 0.79 搜刮站：慢慢走過來的殭屍的強度（1.2.0 霧濃度 7 級起再強一級；1.4.0 第二、三段更強）
    world.zm.state = 'calm'; // 休息站、補給站：沒有屍群
    world.zm.timer = 0;
  }
}

// 0.83 火車模式：車廂裡面（openSpot：卡住的 Boss 放回車上的空地；0.98 加掛的車廂也算）
const TRAIN_INSIDE = [
  { x: CARS.living.x0 + 1, y: TOP + 1, w: CARS.living.x1 - CARS.living.x0 - 1, h: 4 },
  { x: CARS.flat.x0 + 1, y: TOP + 1, w: CARS.flat.x1 - CARS.flat.x0 - 1, h: 4 },
];
function trainInside(world) {
  return [...TRAIN_INSIDE, ...layOf(world).cars.map((c) => ({ x: c.x0 + 1, y: TOP + 1, w: c.x1 - c.x0 - 1, h: 4 }))];
}

function trainState(world, gen, run) {
  const r = run ? { ...run, path: [...run.path], ...(run.drive ? { drive: { ...run.drive } } : {}) } : newRun(world.seed);
  // 1.7.1 審查：打完一段的 Boss 之後才加入的人（第二段以後、第 0 欄、不是第一站）：這一站其實是上一段的終點站（霧重新在後面）
  const segEnd = (r.seg ?? 1) > 1 && r.col === 0 && (r.station ?? 0) > 0 && !r.drive;
  const station = segEnd ? { ...stationOf({ ...r, seg: r.seg - 1, col: ROUTE.cols - 1, node: 0 }), misty: false } : stationOf(r);
  // 0.78 開車的世界：還在這一欄（station 是剛離開的那一站），開到了換到 drive.to
  if (r.drive) {
    return {
      wave: 0, waves: 0, wood: r.wood, sources: gen.zsources ?? { north: [], south: [] }, lay: gen.lay ?? trainLay(r.cars, hasLup(r, 'flatx')), // 0.98 lay：這一趟的火車（加掛的車廂）
      run: r, station, fight: null, misty: false, phase: 'drive', votes: {}, timer: 0, next: r.drive.to, swap: false, gone: null, drive: driveState(r),
    };
  }
  const fight = ['rest', 'supply', 'horde', 'loot', 'trade', 'event', 'depot', 'reward'].includes(station.type) ? null : fightOf(r); // 1.8.0 獎勵關卡：沒有屍群 // 0.97 機廠：沒有屍群
  if (fight && station.type === 'elite') fight.boss = ELITE.types[new Rng((world.seed + 913) >>> 0).int(0, ELITE.types.length - 1)]; // 0.83 精英：最後一波的小 Boss
  // 1.20.0 霧之教團：霧的祝福（下一個有殭屍的站，每一波少一些；用掉）；拒絕的：那一站以後的第一個戰鬥站，教徒跟著第一波來報復
  if (fight && r.bless) {
    fight.count = fight.count.map((c) => Math.max(1, Math.round(c * CULT.bless)));
    fight.blessed = true;
    r.bless = false;
  }
  if (fight && (r.curse ?? 0) > 0) {
    // 1.23.0 霧之母的詛咒、霧中人跟著：這一站每一波多兩成（守住了零件多三成：trainrun.js 的 stationWin）
    fight.count = fight.count.map((c) => Math.max(1, Math.round(c * CURSE.count)));
    fight.cursed = true;
    r.curse -= 1;
  }
  if (fight && station.type === 'fight' && Number.isInteger(r.cult) && r.cult >= 0 && (r.station ?? 0) >= r.cult) {
    fight.raidMix = 'cult';
    r.cult = -1;
  }
  if (fight && station.type === 'end') fight.boss = ELITE.endTypes[new Rng((world.seed + 917) >>> 0).int(0, ELITE.endTypes.length - 1)]; // 0.83 終點站：最後一波的大 Boss // 0.78.1 屍潮的站：路上打過了，到站選獎勵
  const loot = station.type === 'loot'; // 0.79 搜刮站：一到站就可以投票，時間到了火車就走（sim/trainloot.js）
  const trade = station.type === 'trade'; // 0.81 商人：一到站就可以投票、買東西（sim/traintrade.js）
  return {
    wave: 0, waves: fight ? fight.waves : 0, wood: r.wood, sources: gen.zsources ?? { north: [], south: [] }, lay: gen.lay ?? trainLay(r.cars, hasLup(r, 'flatx')), // 0.98 lay：這一趟的火車（加掛的車廂）
    run: r, station, fight, misty: station.misty, phase: fight ? 'fight' : loot || trade || station.type === 'reward' || (r.skipped && station.type === 'horde') ? 'route' : station.type, votes: {}, timer: 0, next: null, swap: false, gone: null, // 0.84 審查：跳過開車到屍潮的站：沒打，不給獎勵（直接投票）
    ...(loot ? { loot: lootState() } : {}),
    ...(trade ? { shop: tradeState(world.seed, passRecHas(r, 'smuggler'), shellsOn(r)) } : {}), // 1.38.0 走私販在車上：多一樣貨；1.44.0 有藍圖才賣砲彈箱
    ...(station.type === 'event' ? { event: { e: pickEvent(world.seed, r), c: null, r: -1 } } : {}), // 0.82 事件
    ...(station.type === 'reward' ? { rwd: { k: station.reward, open: false } } : {}), // 1.8.0 獎勵關卡
    ...(station.type === 'elite' || station.type === 'end' ? { exit: true } : {}), // 1.12.0 精英站、終點站：車門打得開（mapgen_train.js），下車把 Boss 引開
  };
}

// 火車模式：這一波有幾隻（2 個人的數字；人越多越多，單人測試照 2 個人算）。count：這一站每一波的數字（sim/trainrun.js 的 fightOf）
export function trainCount(wave, n = 2, count = TM.count) {
  const base = count[wave - 1] ?? count[count.length - 1];
  return Math.max(1, Math.round(base * (1 + TM.per * (Math.max(2, n) - 2))));
}

// 火車模式：下一波開始（強度照 TM.diff：用殭屍模式那一回合的生命、速度、拆窗速度）
function startWave(world) {
  const zm = world.zm;
  const T = zm.train;
  T.wave++;
  const F = T.fight;
  zm.round = F.diff[T.wave - 1] ?? F.diff[F.diff.length - 1];
  zm.state = 'active';
  zm.blastMul = blastMulOf(world, zm.round);
  zm.sp = null;
  zm.dogs = false;
  zm.bossPending = null;
  zm.toSpawn = trainCount(T.wave, world.players.filter((p) => !p.result).length, F.count);
  zm.spawnT = 1.5;
  for (const p of world.players) p.zrepair = 0;
  if (F.raid) {
    // 1.19.0 事件的人類敵人：這一場不出殭屍
    zm.toSpawn = 0;
    startRaid(world, F.raid.k);
    if (F.boss) trainBoss(world, F.boss); // 1.23.1 審查：人類敵人那一場也有 Boss 的話照樣出
    return;
  }
  world.events.push({ type: 'zround', round: T.wave, train: true, ...(F.ot && T.wave === T.waves ? { ot: true } : {}), ...(F.blessed && T.wave === 1 ? { bless: true } : {}), ...(F.cursed && T.wave === 1 ? { curse: true } : {}) }); // 1.23.0 詛咒 // 1.20.1 審查：霧的祝福（加入的人那邊算不出來）
  if (F.raidMix && T.wave === 1) startRaid(world, F.raidMix, true); // 1.20.0 霧之教團的報復：跟著第一波屍群來（兩種都倒下才打完）
  if (F.boss && T.wave === T.waves && T.station.type === 'end' && fogLv(T.run) >= 10) trainBoss(world, ELITE.types[new Rng((world.seed + 919) >>> 0).int(0, ELITE.types.length - 1)]); // 1.2.0 霧濃度 10 級：終點站多一隻精英 Boss（先出，大 Boss 的血條照舊）
  if (F.boss && T.wave === T.waves) trainBoss(world, F.boss); // 0.83 精英的站：最後一波多一隻小 Boss
  if (T.wave === T.waves) allyHelp(world); // 1.39.0 盟友派人來幫忙守最後一波
  if (F.ot && T.wave === T.waves) {
    // 1.24.0 加班列車（事件）：AI wang 從窗戶爬進來，進來了才開始出招、叫同事（sim/overtime.js）
    startOvertime(world);
    trainBoss(world, 'aiwang');
  }
}

// 1.24.0 火車模式的 Boss 的生命：這一站的強度 × mul（多一個人多 ELITE.perMate；霧濃度 3 級起多兩成）。加班列車的同事也照這個算
export function trainBossHp(world, mul) {
  const zm = world.zm;
  const n = world.players.filter((p) => !p.result).length;
  return Math.round(roundHp(zm.round) * mul * (1 + ELITE.perMate * (Math.max(1, n) - 1)) * (fogLv(zm.train.run) >= 3 ? FOG.bossHp : 1));
}

// 0.83 火車模式的小 Boss：從地圖邊上走過來、拆窗戶爬進來（生命照 ELITE，比殭屍模式少很多：子彈少）
function trainBoss(world, type) {
  const zm = world.zm;
  const T = zm.train;
  const def = ENEMIES[type];
  const live = world.players.filter((p) => !p.dead && !p.result);
  const wins = zm.windows.filter((q) => !q.steel); // 0.97.1 Boss 不從駕駛室的鐵門進來
  const w = wins[zm.rng.int(0, wins.length - 1)];
  const list = T.sources[w.side] ?? [];
  const far = list.filter((c) => !live.some((p) => Math.hypot(p.x - c.x - 0.5, p.y - c.y - 0.5) < 10));
  const pool = far.length ? far : list;
  const c = pool.length ? pool[zm.rng.int(0, pool.length - 1)] : { x: w.sx - 0.5, y: w.sy - 0.5 };
  const e = spawnHordeAt(world, type, w, c.x + 0.5, c.y + 0.5);
  e.noDoors = false; // 1.12.0 Boss 會開車門（下車把它引開，它照樣追出來、追進去）
  const hp = trainBossHp(world, def.ot ? OT_TRAIN.boss : def.zboss === 'big' ? ELITE.endHpMul : ELITE.hpMul); // 1.2.0 霧濃度 3 級起血多兩成；1.24.0 AI wang
  Object.assign(e, { zboss: def.zboss, hp, maxHp: hp, lastHp: hp, dmg: def.attack.damage, groanT: 2 });
  if (def.ot) Object.assign(e, { ot: true, otGuard: true, groanT: 99, lastHitTime: world.time }); // 1.24.0 AI wang：第一次血打光不會死（轉正）
  if (def.fireImmune) Object.assign(e, { fireImmune: true, aflame: true }); // 1.48.2 全面審查：焚化爐屍不怕火、身上一直著火（跟殭屍模式一樣）
  e.speed = e.baseSpeed = def.speed;
  e.bossGroup = e.id;
  zm.bossId = e.id;
  zm.bossParts = [];
  zm.bossType = type;
  emitNoise(world, e.x, e.y, 60, 'roar', e.id);
  world.events.push({ type: 'zboss', kind: type, x: e.x, y: e.y });
  updateBossBar(world);
}

// 火車模式：離開這一站（world.js 的 removePlayer）就記下來；同一個名字回來（addPlayer 的 trainRejoin）照舊：
//   死了（倒地的時候離開也算）還是死的、生命、身上的東西、流血骨折、殺了幾隻。不然斷線重連就能滿血、滿子彈
//   0.77：換站的時候也是照名字帶過去（net/host.js 的 nextStation 直接給 rec；死掉的人在下一站的床上醒來）
const TRAIN_GONE_MAX = 8;
export function trainLeave(world, p) {
  const T = world.zm?.train;
  if (!T || world.zm.over || p.result) return;
  T.gone ??= new Map();
  T.gone.delete(p.name);
  if (T.gone.size >= TRAIN_GONE_MAX) T.gone.delete(T.gone.keys().next().value);
  T.gone.set(p.name, { ...personOf(p), at: keepSpot(p, world) }); // 0.84 審查：記下位置（回來站在原地，不會一下子回到車上）
  if (T.votes) delete T.votes[p.id]; // 0.77：離開的人的票拿掉
}
// rec：換站時直接給這個人的樣子（wake：死掉的人醒來）；沒給就看這一站有沒有記下這個名字
export function trainRejoin(world, p, rec = null) {
  const T = world.zm?.train;
  if (rec) return applyPerson(world, p, rec, true);
  const g = T?.gone?.get(p.name);
  if (!g) return;
  T.gone.delete(p.name);
  applyPerson(world, p, g, g.wake === true);
  if (g.at) placeAt(world, p, g.at);
  // 0.77.1：獎勵畫面還沒選的，跟著換到新的編號
  for (const [id, r] of Object.entries(T.rewards ?? {})) {
    if (r.name !== p.name || world.players.some((q) => q.id === Number(id) && !q.result)) continue; // 還在的人（名字一樣）的不動
    T.rewards[p.id] = r;
    delete T.rewards[id];
  }
}

// 火車模式的開局裝備：老舊手槍＋子彈、生鏽小刀、繃帶、夾板（data/train.js 的 TRAIN_KIT；1.9.0 沒有背包）
function trainKit(world) {
  const K = TRAIN_KIT;
  return {
    weapons: [null, makeItem(world, K.gun)],
    melee: makeItem(world, K.melee),
    armor: null,
    helmet: null,
    backpack: K.backpack ? makeItem(world, K.backpack) : null, // 1.9.0 開局沒有背包
    inv: [...stacks(world, ammoFor(K.gun), K.ammo), ...K.items.flatMap(([id, n]) => stacks(world, id, n))],
    secure: [],
  };
}

// 開局（和重來）的裝備：老舊手槍＋子彈、小刀、2 顆手榴彈
export function zombieKit(world) {
  if (world.zm?.train) return trainKit(world);
  const gun = makeItem(world, 'pistol_old');
  return {
    weapons: [null, gun],
    melee: makeItem(world, 'melee_knife'),
    armor: null,
    helmet: null,
    backpack: null,
    inv: [...stacks(world, ammoFor('pistol_old'), reserveFor('pistol_old')), ...stacks(world, 'throw_frag', 2)],
    secure: [],
  };
}

function stacks(world, id, n) {
  const out = [];
  const max = ITEMS[id].stack ?? 1;
  while (n > 0) {
    const k = Math.min(max, n);
    const it = makeItem(world, id, k);
    it.n = k;
    out.push(it);
    n -= k;
  }
  return out;
}

// 大廳的出生點（旁邊沒有人站著的）
export function zombieSpawn(world) {
  const list = world.zm?.train ? TRAIN_SPAWNS : ASYLUM_SPAWNS;
  for (const s of list) {
    const x = s.x + 0.5;
    const y = s.y + 0.5;
    if (!world.players.some((q) => !q.dead && Math.hypot(q.x - x, q.y - y) < 0.9)) return { x, y };
  }
  return { x: list[0].x + 0.5, y: list[0].y + 0.5 };
}

// ---------- 子彈、槍 ----------

export function ammoFor(id) {
  return defaultAmmo(WEAPONS[id].caliber, 1);
}

// 買槍時給多少備用子彈
//   牆上的槍、開局的手槍：彈匣 × 7（30～300；1.49.0 試玩：× 5 → × 7，卡賓槍只有 50 發，第 5 回合前就要補 5～10 次）　神秘箱的槍：彈匣 × 8（霰彈槍、狙擊槍至少 50，最多 400）
//   強化過的（pap：強化了幾次）照強化台的倍率（第一次 × 1.5、第二次 × 2）
export function reserveFor(id, pap = 0) {
  const base = baseReserve(id);
  const k = papOf(pap);
  return k ? Math.ceil(base * k.mag) : base;
}
function baseReserve(id) {
  const d = WEAPONS[id];
  if (Object.hasOwn(Z_RESERVE, id)) return Z_RESERVE[id];
  if (d.launcher) return 8;
  if (d.type === 'bow') return 20;
  if (Object.hasOwn(BOX_POOL, id) && !WALL_GUNS.has(id)) return Math.min(400, Math.max(d.type === 'shotgun' || d.type === 'sniper' ? 50 : 30, d.mag * 8));
  return Math.min(300, Math.max(30, d.mag * 7));
}
// 彈匣滿的時候有幾發（強化過的比較多）
function fullMag(inst) {
  return weaponStats(inst).mag;
}
const WALL_GUNS = new Set(WALL_BUYS.map((g) => g.weapon));

// 彈藥箱：補滿手上那把槍要多少分（牆上的槍：牆上補子彈的價錢；開局的手槍 300；其他（神秘箱的槍）1500）。每一回合每個人用一次
//   強化過的槍：第一次 × 2、第二次 × 3
export function ammoBoxPrice(id, pap = 0) {
  const wb = WALL_BUYS.find((g) => g.weapon === id);
  const base = wb ? Math.ceil(wb.price / 2) : id === 'pistol_old' ? AMMO_BOX.starter : AMMO_BOX.price;
  return base * (papOf(pap)?.ammoBox ?? 1);
}

function ammoCount(p, ammoId) {
  return p.inv.reduce((s, it) => s + (it.id === ammoId ? it.n : 0), 0);
}

// 子彈是滿的（彈匣滿、備用的也夠）
export function ammoFull(p, id) {
  const w = p.weapons.find((it) => it && it.id === id);
  return Boolean(w) && w.mag >= fullMag(w) && ammoCount(p, ammoFor(id)) >= reserveFor(id, w.pap);
}

// 拿到一把槍（牆上買的、神秘箱的）。已經有同一把：補滿子彈。沒有空的位置就換掉手上那一把
export function giveWeapon(world, p, id) {
  if (ITEMS[id]?.cat === 'throw') return giveDecoys(world, p, id);
  let slot = p.weapons.findIndex((w) => w && w.id === id);
  if (slot === 2) {
    // 背在背上（多帶一把槍）：拿出來，和手上那把交換
    swapHolster(p);
    slot = p.slot;
    p.weapons[slot].mag = fullMag(p.weapons[slot]);
  } else if (slot < 0) {
    const hand = p.slot === 1 ? 1 : 0;
    if (!p.weapons[0]) slot = 0;
    else if (!p.weapons[1]) slot = 1;
    else if ((p.perks ?? []).includes('mule') && !p.weapons[2]) {
      p.weapons[2] = p.weapons[hand]; // 多帶一把槍：手上那把背到背上
      slot = hand;
    } else slot = hand;
    p.weapons[slot] = makeItem(world, id);
  } else {
    p.weapons[slot].mag = fullMag(p.weapons[slot]);
  }
  if (p.reloadSlot === slot) p.reloadT = 0;
  p.slot = slot;
  p.swing = null;
  tmCancel(p);
  p.fireCd = Math.max(p.fireCd, 0.35);
  fillAmmo(world, p, id);
  world.events.push({ type: 'zgun', id: p.id, weapon: id });
}

// 誘餌娃娃（神秘箱）：補到 3 個；之後彈藥補滿也會補
const DECOYS = 3;
function giveDecoys(world, p, id) {
  p.hasDecoy = true;
  const have = p.inv.reduce((s, it) => s + (it.id === id ? it.n : 0), 0);
  if (have < DECOYS) p.inv.push(...stacks(world, id, DECOYS - have));
  world.events.push({ type: 'zgun', id: p.id, weapon: id });
}

// 同口徑的子彈補到這把槍的量（不會變少；強化過的槍比較多）
function fillAmmo(world, p, id) {
  const ammoId = ammoFor(id);
  const inst = p.weapons.find((w) => w && w.id === id);
  const want = reserveFor(id, inst?.pap) - ammoCount(p, ammoId);
  if (want > 0) {
    const max = ITEMS[ammoId].stack ?? 1;
    let left = want;
    for (const it of p.inv) {
      if (it.id !== ammoId || it.n >= max) continue;
      const k = Math.min(max - it.n, left);
      it.n += k;
      left -= k;
    }
    p.inv.push(...stacks(world, ammoId, left));
  }
}

// 加減分數。earn：打殭屍、修窗戶這種賺來的（雙倍分數時 ×2）；退錢不算
export function addPoints(world, p, n, earn = true) {
  if (!p || p.kind !== 'player' || !n) return;
  if (n > 0 && earn && world.zm.double > 0) n *= 2;
  p.pts = Math.min(9999999, (p.pts ?? 0) + n);
  if (n > 0) p.zearned = (p.zearned ?? 0) + n;
  world.events.push({ type: 'zpts', id: p.id, n });
}

function notice(world, p, text) {
  world.events.push({ type: 'notice', id: p.id, text });
}

// ---------- 按 E：牆上的槍、神秘箱、堵住的門（player.js 呼叫） ----------

export function zombieUse(world, p, t) {
  const zm = world.zm;
  if (!zm || zm.over || p.dead || p.downed) return;
  if (zm.only?.off(t)) return notice(world, p, '這個還沒開放');
  if (t.kind === 'tlever') return void trainLever(world, p); // 0.78 火車模式：換檔
  if (t.kind === 'tbench') return void benchUse(world, p); // 0.79 火車模式：工作台（0.89：打開製作畫面）
  if (t.kind === 'tturret') return void trainTurretUse(world, p, t.slot ?? 0); // 0.80 火車模式：平車的砲塔（0.99 slot 1：裝甲車廂的）
  if (t.kind === 'tbed') return void bedUse(world, p); // 0.99 醫療床
  if (t.kind === 'tammoRack') return void rackUse(world, p); // 1.32.0 彈藥車廂的彈藥架
  if (t.kind === 'trwd') return void rewardOpen(world, p); // 1.8.0 獎勵關卡：被丟下的車廂
  if (t.kind === 'twinup' || t.kind === 'tboilup') return void depotUse(world, p, t); // 0.97 機廠：升級窗戶、加固鍋爐
  if (t.kind === 'thorn') return void hornUse(world, p); // 1.28.0 驅屍汽笛
  if (t.kind === 'tvent') return void ventUse(world, p); // 1.28.0 蒸汽噴口
  if (t.kind === 'zbuy') {
    const wb = WALL_BUYS[t.i];
    if (!wb) return;
    const held = p.weapons.find((w) => w && w.id === wb.weapon);
    const has = Boolean(held);
    const price = wallPrice(wb, held);
    if (has && ammoFull(p, wb.weapon)) return notice(world, p, '子彈已經是滿的');
    if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
    addPoints(world, p, -price);
    giveWeapon(world, p, wb.weapon);
    world.events.push({ type: 'zbuy', id: p.id, x: wb.x + 0.5, y: wb.y + 0.5 });
  } else if (t.kind === 'zdoor') {
    const i = BUY_DOORS.findIndex((d) => d.id === t.door);
    if (i < 0 || zm.doors[i]) return;
    const d = BUY_DOORS[i];
    if (p.pts < d.price) return notice(world, p, `分數不夠（要 ${d.price}）`);
    addPoints(world, p, -d.price);
    openBuyDoor(world, i, p);
  } else if (t.kind === 'zbox') {
    useBox(world, p);
  } else if (t.kind === 'zammo') {
    const cw = p.slot === 0 || p.slot === 1 ? p.weapons[p.slot] : null;
    if (!cw) return notice(world, p, '手上要拿著槍');
    if ((p.zammoRound ?? -1) === zm.round) return notice(world, p, '彈藥箱這一回合用過了（下一回合再來）');
    if (ammoFull(p, cw.id)) return notice(world, p, '子彈已經是滿的');
    const price = ammoBoxPrice(cw.id, cw.pap);
    if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
    addPoints(world, p, -price);
    p.zammoRound = zm.round;
    cw.mag = fullMag(cw);
    fillAmmo(world, p, cw.id);
    world.events.push({ type: 'zammo', id: p.id, weapon: cw.id });
  } else if (t.kind === 'zpap') {
    // 強化台：要有電、手上要拿著槍；每把可以強化兩次（第二次比較貴）
    const cw = p.slot === 0 || p.slot === 1 ? p.weapons[p.slot] : null;
    if (!zm.power) return notice(world, p, zm.dark > 0 ? '停電中：強化台不能用' : '沒有電：先去停屍間開發電機');
    if (!cw) return notice(world, p, '手上要拿著槍');
    const lv = papLevel(cw);
    if (lv >= PAP.length) return notice(world, p, '這把已經強化到最高了');
    const price = PAP_PRICES[lv];
    if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
    addPoints(world, p, -price);
    cw.pap = lv + 1;
    cw.mag = fullMag(cw);
    if (p.reloadSlot === p.slot) p.reloadT = 0;
    fillAmmo(world, p, cw.id);
    world.events.push({ type: 'zpap', id: p.id, weapon: cw.id, level: lv + 1 });
  } else if (t.kind === 'zturret') {
    // 機槍塔箱、火焰塔箱：買一座（每種每個人最多一座：身上的、場上的都算；身上一次只帶得了一座），按 B 放下
    const kind = t.tkind === 'flame' ? 'flame' : 'mg';
    const price = kind === 'flame' ? FLAME_PRICE : TURRET_PRICE;
    if ((p.zturret ?? 0) > 0) return notice(world, p, `身上已經有一座${TNAME[carried(p)]}了（按 B 放下）`);
    if (zm.turrets.some((k) => k.owner === p.id && (k.kind ?? 'mg') === kind)) return notice(world, p, `你已經有一座${TNAME[kind]}了（站在旁邊按 B 收回；壞了按 E 修理）`);
    if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
    addPoints(world, p, -price);
    p.zturret = kind === 'flame' ? 2 : 1;
    p.zturretHp = kind === 'flame' ? FLAME.hp : TURRET.hp;
    p.zturretFuel = FLAME.fuel;
    p.zturretLv = 1;
    world.events.push({ type: 'zbuy', id: p.id, x: t.x + 0.5, y: t.y + 0.5 });
    notice(world, p, `買了一座${TNAME[kind]}：按 B 放在面前`);
  } else if (t.kind === 'zfix') {
    fixTurret(world, p, t.id);
  } else if (t.kind === 'zfuel') {
    refuel(world, p, t.id);
  } else if (t.kind === 'zup') {
    upgradeTurret(world, p, t.id);
  } else if (t.kind === 'ztrap') {
    useTrap(world, p, t.i);
  } else if (t.kind === 'zperk') {
    buyPerk(world, p, t.perk);
  } else if (t.kind === 'zlamp') {
    lampOff(world, p); // 加班回合：幫朱老師關燈
  } else if (t.kind === 'zpower') {
    if (zm.power) return;
    if (zm.dark > 0) return notice(world, p, `停電中：發電機修不好（還要撐 ${zm.dark} 回合）`);
    zm.power = true;
    emitNoise(world, GENERATOR.x + 0.5, GENERATOR.y + 0.5, 40, 'generator', p.id);
    world.events.push({ type: 'zpower', by: p.id });
  }
}

// ---------- 陷阱 ----------

const TRAP_DEFS = { shock: { name: '電網', rarity: 'common' }, fire: { name: '火牆', rarity: 'common', kind: 'molotov' } };

// 開陷阱：門要打開了、要有電、沒在開、沒在冷卻
function useTrap(world, p, i) {
  const zm = world.zm;
  const def = TRAPS[i];
  const t = zm.traps[i];
  if (!def || !t) return;
  if (!zm.doors[BUY_DOORS.findIndex((d) => d.id === def.door)]) return notice(world, p, '門還沒打開');
  if (!zm.power) return notice(world, p, zm.dark > 0 ? '停電中：陷阱不能用' : '沒有電：先去停屍間開發電機');
  if (t.left > 0) return;
  if (t.coolLeft > 0) return notice(world, p, `陷阱冷卻中（${Math.ceil(t.coolLeft)} 秒後可以再開）`);
  if (p.pts < TRAP.price) return notice(world, p, `分數不夠（要 ${TRAP.price}）`);
  addPoints(world, p, -TRAP.price);
  Object.assign(t, { left: TRAP.dur, coolLeft: TRAP.dur + TRAP.cool, by: p.id, tick: 0 });
  world.events.push({ type: 'ztrap', i, on: true, x: def.x + 0.5, y: def.y + 0.5 });
}

// 開著的陷阱：走進門口那一塊的殭屍每 TRAP.tick 秒扣一次血（0.47：不會馬上死，走得慢的走不過去），Boss 扣得少，人也會被扣血。陷阱打死的不算分數
function updateTraps(world, dt) {
  const zm = world.zm;
  zm.traps.forEach((t, i) => {
    t.coolLeft = Math.max(0, t.coolLeft - dt);
    if (t.left <= 0) return;
    t.left -= dt;
    const def = TRAPS[i];
    const z = trapZone(def);
    const inZone = (e) => e.x >= z.x0 && e.x < z.x1 + 1 && e.y >= z.y0 && e.y < z.y1 + 1;
    const src = { id: -3, kind: 'env', name: TRAP_DEFS[def.kind].name, x: (z.x0 + z.x1 + 1) / 2, y: (z.y0 + z.y1 + 1) / 2 };
    const info = { fire: def.kind === 'fire', bleed: 0 };
    t.tick += dt;
    if (t.tick >= TRAP.tick) {
      t.tick -= TRAP.tick;
      const hp = hordeHp(world);
      for (const e of world.entities.slice()) {
        if (e.dead || e.despawn || !inZone(e)) continue;
        if (e.horde && !e.zboss && !e.ot) dealDamage(world, e, hp * TRAP.dps * TRAP.tick, src, TRAP_DEFS[def.kind], info); // 一般殭屍：這一回合霧屍生命的 dps 倍／秒
        else if (e.horde) dealDamage(world, e, e.maxHp * TRAP.bossPct * TRAP.tick, src, TRAP_DEFS[def.kind], info); // Boss（加班回合的人也算）：每秒生命的 bossPct
        else if (standing(e)) dealDamage(world, e, TRAP.hurt * TRAP.tick, src, TRAP_DEFS[def.kind], info);
      }
    }
    if (t.left <= 0) {
      t.left = 0;
      world.events.push({ type: 'ztrap', i, on: false, x: def.x + 0.5, y: def.y + 0.5 });
    }
  });
}

// ---------- 能力飲料 ----------

export function perkPrice(world, id) {
  const k = PERKS[id];
  return id === 'revive' && world.coop ? k.coopPrice : k.price;
}

function buyPerk(world, p, id) {
  const zm = world.zm;
  const k = PERKS[id];
  if (!k) return;
  if ((id !== 'revive' || zm.dark > 0) && !zm.power) return notice(world, p, zm.dark > 0 ? '停電中：能力飲料機不能用' : '沒有電：先去停屍間開發電機'); // 停電：連自救也不能買
  p.perks ??= [];
  if (p.perks.includes(id)) return notice(world, p, `已經喝過${k.name}了`);
  if (p.perks.length >= PERK_MAX) return notice(world, p, `能力飲料最多同時 ${PERK_MAX} 種`);
  if (id === 'revive' && !world.coop && (p.zrevives ?? 0) >= ZM.selfRevives) return notice(world, p, `自救一場最多買 ${ZM.selfRevives} 次`);
  const price = perkPrice(world, id);
  if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
  addPoints(world, p, -price);
  p.perks.push(id);
  if (id === 'revive' && !world.coop) p.zrevives = (p.zrevives ?? 0) + 1;
  const before = p.maxHp;
  applyPerks(p);
  if (p.maxHp > before) p.hp += p.maxHp - before; // 生命上限：多出來的那一段直接補滿
  world.events.push({ type: 'zperk', id: p.id, perk: id });
}

// 照喝了哪些能力飲料設定數值（生命上限、換彈、射速、體力）
export function applyPerks(p) {
  const has = (k) => (p.perks ?? []).includes(k);
  p.maxHp = has('jug') ? 250 : PLAYER.hp;
  if (p.hp > p.maxHp) p.hp = p.maxHp;
  p.reloadMul = has('speed') ? 0.5 : 1;
  p.fireMul = has('tap') ? 0.75 : 1;
  const S = has('stamina') ? STAMINA_PERK : null; // 耐力
  p.sprintMul = S ? S.sprint : 1;
  p.staminaMax = PLAYER.staminaMax * (S ? S.max : 1);
  p.staminaRegenMul = S ? S.regen : 1;
  p.staminaDelayMul = S ? S.delay : 1;
  if (p.stamina > p.staminaMax) p.stamina = p.staminaMax;
}

// 倒地、死掉：能力飲料全部沒了
function clearPerks(p) {
  if (!p.perks?.length) return;
  p.perks = [];
  applyPerks(p);
  p.weapons.length = 2; // 多帶一把槍：背上那把不見了
}

export function openBuyDoor(world, i, by) {
  const zm = world.zm;
  const d = BUY_DOORS[i];
  zm.doors[i] = true;
  for (const c of d.cells) world.map.setBlock(c.x, c.y, B.NONE);
  const fresh = d.areas.filter((a) => !zm.areas[a]);
  for (const a of d.areas) zm.areas[a] = true;
  const c = d.cells[0];
  emitNoise(world, c.x + 0.5, c.y + 0.5, 20, 'door', by ? by.id : -1);
  world.events.push({ type: 'zdoor', door: d.id, x: c.x + 0.5, y: c.y + 0.5, area: fresh.length ? AREAS[fresh[0]].name : '', by: by ? by.id : -1 });
}

function useBox(world, p) {
  const zm = world.zm;
  const box = zm.box;
  if (box.away > 0) return;
  const r = box.roll;
  if (r) {
    if (r.owner !== p.id) return notice(world, p, '別人在抽');
    if (r.t < rollTime(r) || r.teddy || !r.weapon) return;
    giveWeapon(world, p, r.weapon);
    box.roll = null;
    return;
  }
  if (p.pts < BOX_PRICE) return notice(world, p, `分數不夠（要 ${BOX_PRICE}）`);
  addPoints(world, p, -BOX_PRICE);
  box.uses++;
  const teddy = box.uses > box.moveAfter; // 抽了幾次之後：抽到熊（退錢，箱子搬家）
  box.roll = { t: 0, owner: p.id, teddy, weapon: teddy ? null : rollBoxWeapon(zm.rng, p, zm.only?.skip), dur: ZM.boxRoll * (zm.ot ? OT.boxMul : 1) }; // 加班回合：要簽核（轉比較久）
  const s = BOX_SPOTS[box.spot];
  world.events.push({ type: 'zbox', x: s.x + 0.5, y: s.y + 0.5, open: true });
}

// 神秘箱轉幾秒（加班回合開始抽的要簽核，比較久）
export function rollTime(r) {
  return r && r.dur > 0 ? r.dur : ZM.boxRoll;
}

// 牆上的槍：買的價錢；已經有了是補子彈（半價；強化過的第一次 × 3、第二次 × 4）
function wallPrice(wb, held) {
  if (!held) return wb.price;
  return Math.ceil(wb.price / 2) * (papOf(held)?.wall ?? 1);
}

// skip：先不要抽到的
export function rollBoxWeapon(rng, p, skip = null) {
  const pool = Object.entries(BOX_POOL).filter(([id]) => !skip?.includes(id) && !p.weapons.some((w) => w && w.id === id) && !(id === 'throw_decoy' && p.inv.some((it) => it.id === id)));
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [id, w] of pool) if ((x -= w) < 0) return id;
  return pool[pool.length - 1][0];
}

function updateBox(world, dt) {
  const zm = world.zm;
  const box = zm.box;
  if (!box) return; // 火車模式沒有神秘箱
  if (box.away > 0) {
    box.away -= dt;
    if (box.away <= 0) {
      box.away = 0;
      box.spot = box.next;
      box.uses = 0;
      box.moveAfter = zm.rng.int(4, 9);
      const s = BOX_SPOTS[box.spot];
      world.map.setBlock(s.x, s.y, B.MYSTERYBOX);
      world.events.push({ type: 'zbox', x: s.x + 0.5, y: s.y + 0.5, arrive: true });
    }
    return;
  }
  const r = box.roll;
  if (!r) return;
  r.t += dt;
  if (r.teddy && r.t >= rollTime(r)) {
    // 熊：退錢，箱子飛走，過一下在別的地方出現（可能是還沒開的區域）
    const owner = world.byId.get(r.owner);
    if (owner && owner.kind === 'player') {
      addPoints(world, owner, BOX_PRICE, false);
      notice(world, owner, '抽到熊：分數退給你，箱子搬到別的地方了');
    }
    const s = BOX_SPOTS[box.spot];
    world.map.setBlock(s.x, s.y, B.NONE);
    world.events.push({ type: 'zbox', x: s.x + 0.5, y: s.y + 0.5, leave: true });
    const others = BOX_SPOTS.map((_, i) => i).filter((i) => i !== box.spot);
    box.next = others[zm.rng.int(0, others.length - 1)];
    box.away = ZM.boxAway;
    box.roll = null;
  } else if (r.t >= rollTime(r) + ZM.boxTake) {
    box.roll = null; // 沒拿：槍收回去了
  }
}

// ---------- 修窗戶（按住 E；player.js 每一步呼叫） ----------

export function zombieRepair(world, p, held, dt) {
  if (!held || !world.zm || world.zm.over) {
    p.zrepairT = 0;
    return;
  }
  const t = findInteractable(world, p);
  if (t && t.kind === 'tboiler') return boilerRepair(world, p, dt); // 0.96 修鍋爐
  if (t && t.kind === 'tcabdoor') return cabDoorRepair(world, p, dt); // 1.31.5 修安全門
  if (!t || t.kind !== 'zwindow' || t.boards >= 6) {
    p.zrepairT = 0;
    return;
  }
  // 換了一扇窗：重新算（進度不會帶過去）
  const at = t.y * world.map.w + t.x;
  if (p.zrepairAt !== at) {
    p.zrepairAt = at;
    p.zrepairT = 0;
  }
  const T = world.zm.train;
  if (T && T.wood <= 0) {
    // 火車模式：木板用完了（兩秒提醒一次，不要每一步都跳）
    p.zrepairT = 0;
    if (world.time - (p.zwoodWarn ?? -9) > 2) {
      p.zwoodWarn = world.time;
      notice(world, p, '木板用完了：修不了窗戶');
    }
    return;
  }
  p.zrepairT = (p.zrepairT ?? 0) + dt;
  if (p.zrepairT < ZM.repairTime) return;
  p.zrepairT = 0;
  const n = t.boards + 1;
  if (T) {
    T.wood--;
    world.map.setBlock(t.x, t.y, B.BOARDS_0 + n);
    emitNoise(world, t.x + 0.5, t.y + 0.5, 10, 'impact', p.id);
    world.events.push({ type: 'zboard', x: t.x + 0.5, y: t.y + 0.5, n, fix: true });
    return;
  }
  world.map.setBlock(t.x, t.y, B.BOARDS_0 + n);
  emitNoise(world, t.x + 0.5, t.y + 0.5, 10, 'impact', p.id);
  world.events.push({ type: 'zboard', x: t.x + 0.5, y: t.y + 0.5, n, fix: true });
  const add = Math.min(ZM.board, ZM.boardCap - (p.zrepair ?? 0));
  if (add > 0) {
    p.zrepair = (p.zrepair ?? 0) + add;
    addPoints(world, p, add);
  }
}

// ---------- 每一步：回合、出殭屍、分數、神秘箱、回血 ----------

// ev0：這一步的事件從哪裡開始（world.js 傳進來）
export function updateZombieMode(world, dt, ev0) {
  scoreEvents(world, ev0);
  const mid = world.events.length;
  cleanup(world);
  tick(world, dt);
  scoreEvents(world, mid); // 這裡面才發生的（全場爆炸炸死的、酸液…）也要算，不然下一步就漏掉了
}

function tick(world, dt) {
  const zm = world.zm;
  if (zm.over) return;
  if (zm.train && !zm.train.passIn) passArrive(world); // 0.94 到站：留在上一站的乘客、醫生看病、到了的下車給報酬
  if (zm.train && !zm.train.mileIn) mileArrive(world); // 0.96 里程：到站 +1
  if (zm.train && !zm.train.legIn) legArrive(world); // 1.12.0 撐過這一段路：每個人選一個獎勵
  if (zm.train) talentTick(world, dt); // 1.16.0 天賦的最終升級「自癒」
  updateBox(world, dt);
  zm.insta = Math.max(0, zm.insta - dt);
  zm.double = Math.max(0, zm.double - dt);
  updateDrops(world, dt);
  updateSpits(world, dt);
  updateAcids(world, dt);
  updateTurrets(world, dt);
  updateTraps(world, dt);
  for (const p of world.players) {
    if ((p.downed || p.dead) && p.perks?.length) clearPerks(p); // 倒地、死掉：能力飲料全部沒了（酸液、爆炸、咬…不管怎麼倒的）
    if (p.pinned && !grabbing(world, p)) p.pinned = null; // 抓著他的纏人屍死了、放開了
    if (p.hooked && !hooking(world, p)) p.hooked = null; // 勾著他的勾人屍死了、放開了
    regen(world, p, dt);
  }
  if (!world.players.length) {
    if (zm.round > 0) gameOver(world, false); // 大家都走了
    return;
  }
  if (zm.train) zm.train.run.dispatch = passHas(world, 'dispatcher'); // 1.38.0 調度員：轉轍器便宜一半
  if (zm.train) trainDeposit(world); // 0.79 火車模式：煤袋、一捆木板走進車廂就放下
  if (zm.train) cabDoorTick(world); // 1.31.5 鍋爐房前面的安全門：人靠近自己開、走開自己關
  if (zm.train) trapTick(world); // 1.32.1 殭屍踩到釘板陷阱
  if (zm.train) xtrapTick(world, dt); // 1.48.0 拒馬、詭雷、油桶
  if (world.players.every((p) => p.dead || p.result)) {
    // 0.77 火車模式：打完之後只剩死掉的人：不算全滅，照樣投票、開車（下一站醒來）。0.78：開車的路上全死了就是全滅
    // 0.85 搜刮站全部死掉也是全滅（火車要等活著的人上車）
    if (zm.train && zm.train.phase !== 'fight' && zm.train.phase !== 'drive' && !zm.train.loot) return trainPhaseTick(world, dt);
    return gameOver(world, false);
  }
  if (zm.train?.lootMap && zm.train.phase !== 'drive') mapFxTick(world, dt); // 1.42.0 地圖機制（汽車警報、吊車、漲潮）
  if (zm.train?.roof?.length && zm.train.phase !== 'drive') roofTick(world, dt); // 1.36.0 停在站上：車頂的水鬼走完了跳進來
  if (zm.train?.phase === 'drive') return driveTick(world, dt); // 0.78 火車模式：開車（往前開、燒燃料、殭屍追上來）
  if (zm.train && zm.train.phase !== 'fight') return trainPhaseTick(world, dt); // 0.77 火車模式：投票、開車、休息站、補給站
  if (zm.state === 'pre' || zm.state === 'break') {
    if (zm.train?.intro) {
      trainIntroTick(world); // 0.93 大家都看完玩法介紹，第一波才開始倒數
      if (zm.train.intro) return;
    }
    zm.timer -= dt;
    if (zm.timer <= 0) {
      if (zm.train) startWave(world);
      else startRound(world, zm.round + 1);
    }
    return;
  }
  updateOvertime(world, dt);
  hordeTick(world, dt);
  if (zm.train) raidTick(world, dt); // 1.19.0 人類敵人
  if (zm.bossPending) {
    // 找不到地方出來：1 秒後再試；試了 3 次還不行，哪裡空著就出來（不然這一回合永遠結束不了）
    const bp = zm.bossPending;
    bp.t -= dt;
    if (bp.t <= 0) {
      if (spawnBoss(world, bp.type, (bp.tries ?? 0) >= 3 ? 0 : 10)) zm.bossPending = null;
      else Object.assign(bp, { t: 1, tries: (bp.tries ?? 0) + 1 });
    }
  }
  updateBossBar(world);
  if (zm.toSpawn > 0) {
    zm.spawnT -= dt;
    if (zm.spawnT <= 0) {
      zm.spawnT = currentGap(world);
      const full = zm.ot ? normalAlive(world) >= OT.zombieCap : aliveCount(world) >= ZM.maxAlive; // 加班回合：一般殭屍最多 20 隻
      if (!full && spawnOne(world)) zm.toSpawn--;
    }
  } else if (aliveCount(world) === 0 && !(zm.train && raidersLeft(world) > 0) && !zm.bossPending && !(zm.ot?.end && zm.ot.endT > 0)) endRound(world); // 1.19.0 人類敵人也要全部倒下 // 加班結束：等大家消失（發薪水、下班）
}

// 場上的一般殭屍（不算加班回合的 AI wang、同事）
function normalAlive(world) {
  let n = 0;
  for (const e of world.entities) if (e.horde && !e.ot && !e.dead && !e.despawn) n++;
  return n;
}

export function aliveCount(world) {
  let n = world.zm?.train?.drive ? 0 : world.zm?.train?.roof?.length ?? 0; // 1.36.0 停在站上爬到車頂的水鬼也算（開車的時候 traindrive.js 另外加）
  for (const e of world.entities) if (e.horde && !e.dead && !e.despawn) n++;
  return n;
}

function startRound(world, r) {
  const zm = world.zm;
  zm.round = r;
  zm.state = 'active';
  zm.blastMul = blastMul(r);
  const forced = !zm.otForce && SPECIALS[zm.spForce] && bossRound(r) !== 'final' ? zm.spForce : null; // 測試開關：下一回合一定是這種特殊回合（這一回合沒有 Boss；最終 Boss 不換）
  zm.spForce = null;
  const only = zm.only; // 第一人稱的殭屍模式還沒做好的先不出現（demo/fps/fzombie.js）；原版不會設，什麼都不變
  const boss = forced || only?.boss === false ? null : bossRound(r);
  const ot = forced || only?.ot === false ? false : otRoll(world, r, boss); // 加班回合（彩蛋）：AI wang 和他叫的同事，一般殭屍也照常出（場上最多 20 隻）
  if ((boss || ot) && zm.dogRound === r) zm.dogRound = r + 1; // 特殊回合不和 Boss 回合、加班回合撞在一起
  const sp = ot ? null : forced ?? (r === zm.dogRound ? pickSpecial(world, r) : null);
  zm.sp = sp;
  zm.dogs = sp === 'dogs';
  if (sp) {
    zm.spLast = sp;
    zm.spCount++;
  }
  zm.bossPending = ot ? { type: 'aiwang', t: OT.bossDelay } : boss ? { type: pickBoss(zm, boss, r), t: BOSS.delay } : null;
  const n = world.players.filter((p) => !p.result).length;
  zm.toSpawn = specialCount(sp, r, n); // 加班回合：一般殭屍照常出（場上最多 OT.zombieCap 隻）
  if (ot) startOvertime(world);
  startSpecial(world, sp);
  zm.spawnT = 1.5;
  zm.dropsRound = 0;
  for (const p of world.players) {
    if (p.result) continue;
    if (p.dead) respawn(world, p);
    p.zrepair = 0;
    if (r > 1) giveGrenade(world, p);
  }
  world.events.push({ type: 'zround', round: r, dogs: zm.dogs, ot, sp });
}

// 這一次特殊回合是哪一種：第一次一定是野狗；之後從解鎖的裡面隨機挑（不會連續兩次一樣；停電回合要開過發電機）
function pickSpecial(world, r) {
  const zm = world.zm;
  if (zm.spCount === 0) return 'dogs';
  const pool = SPECIAL_KINDS.filter((k) => (!zm.only?.specials || zm.only.specials.includes(k)) && r >= SPECIALS[k].from && k !== zm.spLast && (!SPECIALS[k].power || zm.power));
  return pool.length ? pool[zm.rng.int(0, pool.length - 1)] : 'dogs';
}

// 這一回合有幾隻（屍潮：不算隻數，時間到就結束）
function specialCount(sp, r, n) {
  if (sp === 'dogs') return dogCount(r, n);
  if (sp === 'horde') return 1e6;
  const S = SPECIALS[sp];
  if (S?.inside) return Math.max(1, Math.round(dogCount(r, n) * (S.count ?? 1)));
  return Math.max(1, Math.round(roundCount(r, n) * (S?.count ?? 1)));
}

// 特殊回合開始：停電（有電才會停）、屍潮的倒數
function startSpecial(world, sp) {
  const zm = world.zm;
  zm.hordeT = sp === 'horde' ? SPECIALS.horde.dur : 0;
  if (sp === 'blackout') {
    // 停電：連 rounds 回合（這一回合也算）沒有電，發電機修不好；停完自動恢復
    if (!(zm.dark > 0)) zm.darkPower = zm.power;
    zm.dark = SPECIALS.blackout.rounds;
    zm.power = false;
    world.events.push({ type: 'zpowerOff' });
    zm.traps.forEach((t, i) => {
      if (t.left <= 0) return;
      t.left = 0; // 陷阱沒電也停了
      world.events.push({ type: 'ztrap', i, on: false, x: TRAPS[i].x + 0.5, y: TRAPS[i].y + 0.5 });
    });
  }
}

// 屍潮回合：時間到了，場上的殭屍全部退回霧裡（不算分數），這一回合結束
function hordeTick(world, dt) {
  const zm = world.zm;
  if (zm.sp !== 'horde' || zm.hordeT <= 0) return;
  zm.hordeT = Math.max(0, zm.hordeT - dt);
  if (zm.hordeT > 0) return;
  zm.toSpawn = 0;
  for (const e of world.entities) {
    if (!e.horde || e.dead || e.despawn || e.zboss || e.ot) continue;
    e.despawn = true;
    world.events.push({ type: 'zretreat', x: e.x, y: e.y });
  }
}

function endRound(world) {
  const zm = world.zm;
  if (zm.train) {
    // 火車模式：撐過最後一波就守住了這一站（0.77：終點站守住了這一段就通關；不然撿東西、投票選下一站）
    const T = zm.train;
    if (T.wave >= T.waves) {
      allyBye(world); // 1.39.0 幫忙的盟友下車
      if (T.station.type === 'end') {
        // 0.96 里程：打倒終點站的 Boss（1.4.0 每一段都有）；最後一段才通關
        world.events.push({ type: 'tmile', k: MILE_KINDS.indexOf('boss'), n: fogMiles(T.run, MILES.boss) }); // 1.2.0 照霧濃度多幾成
        if ((T.run.seg ?? 1) >= SEGS) {
          world.events.push({ type: 'tmile', k: MILE_KINDS.indexOf('clear'), n: fogMiles(T.run, MILES.clear) });
          return gameOver(world, true);
        }
      }
      if (T.eventFight) eventFightWon(world); // 0.82 事件的打完了：拿事件說的東西（沒有守住一站的獎勵）
      else stationWin(world);
      zm.ot = null; // 1.24.0 加班列車打完了（加班費在 eventFightWon 照 zm.ot.end 發）
      if (T.station.type === 'end') nextSeg(world); // 1.4.0 這一段打完了：下一段的路線圖（這一站就是起點）
      T.phase = 'route';
      T.votes = {};
      zm.state = 'calm';
      world.events.push({ type: 'zroundEnd', round: T.wave, train: true, last: true });
      if (!T.eventFight && T.lootMap?.station) startScavenge(world); // 0.92 車站：車門打開，下車偷偷搜（提示放在「守住了」後面）
      return;
    }
    zm.state = 'break';
    zm.timer = TM.break;
    world.events.push({ type: 'zroundEnd', round: zm.train.wave, train: true });
    return;
  }
  if (zm.round >= ZM.maxRound) return gameOver(world, true);
  const sp = zm.sp;
  // 特殊回合結束：最後一隻死的地方掉一個彈藥補滿，下一個特殊回合在 4～6 回合後
  if (zm.sp) {
    const at = zm.lastKill ?? zombieSpawn(world);
    addDrop(world, 'ammo', at.x, at.y);
    zm.dogs = false;
    zm.sp = null;
    zm.hordeT = 0;
    if (zm.round >= zm.dogRound) zm.dogRound = zm.round + zm.rng.int(4, 6); // 測試開關叫出來的不算（原本排好的不變）
  }
  zm.ot = null; // 加班結束
  // 停電：撐過第 3 回合就恢復（停電前有電：燈亮、機器又能用；沒電：只是燈亮了，發電機還要自己開）
  if (zm.dark > 0 && --zm.dark === 0) {
    zm.power = zm.darkPower;
    world.events.push({ type: 'zpower', by: -1, back: true, on: zm.power });
  }
  zm.state = 'break';
  zm.timer = ZM.breakTime;
  world.events.push({ type: 'zroundEnd', round: zm.round, sp }); // sp：屍潮回合撐過去了（提示不一樣）
}

function gameOver(world, won) {
  const zm = world.zm;
  zm.over = { won, round: zm.round };
  zm.overAt = world.time;
  zm.state = 'over';
  zm.ot = null; // 加班中全滅：燈光、紅框不要留在結算畫面後面
  zm.sp = null;
  zm.dark = 0; // 停電也是
  for (const k of zm.turrets) k.firing = false; // 火焰塔不要在結算畫面後面一直噴
  zm.dogs = false;
  const T = zm.train;
  for (const p of world.players) {
    if (p.result) continue;
    p.result = T
      ? {
        killer: '', weapon: '', rarity: 'common', zombies: true, train: true,
        title: won ? `通關！開到了${T.station.name}（三段都開完了）` : T.boom ? `鍋爐爆了！火車停在${T.drive ? `開往${T.drive.toName}的路上` : T.station.name}（第 ${T.run.station + 1} 站）` : T.drive ? `全隊倒在開往${T.drive.toName}的路上（第 ${T.run.station + 1} 站之後）` : T.loot ? `全隊倒在${T.station.name}（第 ${T.run.station + 1} 站，搜刮的時候）` : `全隊倒在${T.station.name}（第 ${T.run.station + 1} 站、第 ${T.wave} 波）`,
        reason: won ? `一路開了 ${T.run.station + 1} 站，你殺了 ${p.zkills ?? 0} 隻殭屍。` : `一路開了 ${T.run.station + 1} 站，你殺了 ${p.zkills ?? 0} 隻殭屍。`,
      }
      : {
        killer: '', weapon: '', rarity: 'common', zombies: true,
        title: won ? `撐過了第 ${ZM.maxRound} 回合！` : `撐到第 ${zm.round} 回合`,
        reason: `殺了 ${p.zkills ?? 0} 隻殭屍，一共拿到 ${p.zearned ?? 0} 分。`,
      };
  }
  world.events.push({ type: 'zover', won: won ? 1 : 0, round: T ? T.wave : zm.round, ...(T ? { train: true } : {}) });
}

// 每一回合多 1 顆手榴彈（最多 4 顆）
function giveGrenade(world, p) {
  const have = p.inv.reduce((s, it) => s + (it.id === 'throw_frag' ? it.n : 0), 0);
  if (have >= ZM.grenadesMax) return;
  const max = ITEMS.throw_frag.stack ?? 1;
  const st = p.inv.find((it) => it.id === 'throw_frag' && it.n < max);
  if (st) st.n++;
  else p.inv.push(...stacks(world, 'throw_frag', 1));
}

// 死掉的人下一回合開始時重來：老舊手槍，分數保留。出現在活著的隊友旁邊（都死了就在大廳）
function respawn(world, p) {
  const mate = world.players.find((q) => q !== p && !q.dead && !q.result && !q.downed);
  let spot = null;
  if (mate) {
    for (let r = 1; r <= 3 && !spot; r++) {
      for (let k = 0; k < 8 && !spot; k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = mate.x + Math.cos(a) * r;
        const y = mate.y + Math.sin(a) * r;
        if (!world.map.isSolid(Math.floor(x), Math.floor(y)) && lineClear(world.map, REACH_BLOCK, mate.x, mate.y, x, y)) spot = { x, y };
      }
    }
  }
  spot ??= zombieSpawn(world);
  clearPerks(p);
  Object.assign(p, zombieKit(world), {
    dead: false, hp: p.maxHp, downed: null, pinned: null, hooked: null, lastStand: null, x: spot.x, y: spot.y, px: spot.x, py: spot.y, slot: 1, reloadT: 0, fireCd: 0.5, swing: null,
    gibbed: false, recentDmg: 0, using: null, regen: null, burn: null, blind: null, looting: null, reviving: null, bleeding: false, fracture: null,
    stamina: p.staminaMax, exhausted: false, crouching: false, sprinting: false,
  });
  world.events.push({ type: 'zrespawn', id: p.id, x: spot.x, y: spot.y });
}

function regen(world, p, dt) {
  if (world.zm.train) return; // 火車模式：不會自己回血（要用藥）
  if (p.dead || p.downed || p.result || p.hp >= p.maxHp) return;
  if (world.zm.ot) return; // 加班回合：責任制，不會自動回血
  if (world.time - p.lastHitTime < ZM.regenDelay) return;
  p.hp = Math.min(p.maxHp, p.hp + ZM.regenRate * dt);
}

// 這一步的事件：打中、打死殭屍的分數；爆屍死掉就爆炸
function scoreEvents(world, ev0) {
  const evs = world.events;
  const hitOnce = new Set();
  const lastHit = new Map();
  for (let i = Math.max(0, ev0); i < evs.length; i++) {
    const ev = evs[i];
    if (world.zm.ot) otEvent(world, ev); // 加班回合：同事咬到人、有人倒地、CCW 回聘
    if (ev.type === 'hit') {
      const t = world.byId.get(ev.id);
      const by = world.byId.get(ev.by);
      if (!t || !t.horde || !by || by.kind !== 'player') continue;
      lastHit.set(ev.id, ev);
      if (ev.tur && ev.fire) continue; // 火焰塔燒到的（一直在燒）：不算打中的分數，打死照算
      if (world.zm.train && t.zboss) bossAggro(world, t, by); // 1.12.0 火車模式的 Boss：誰打它就追誰
      if (world.zm.train) continue; // 火車模式：沒有分數
      const k = `${ev.id}:${ev.by}`;
      if (!hitOnce.has(k)) {
        hitOnce.add(k);
        addPoints(world, by, otPoints(t, ZM.hit)); // 加班回合：做白工，只拿一半
      }
    } else if (ev.type === 'death') {
      const t = world.byId.get(ev.id);
      if (!t || !t.horde) continue;
      const at = dropSpot(world, t);
      world.zm.lastKill = at; // 特殊回合的彈藥補滿掉在這裡
      if (world.zm.sp === 'crawler' && t.type === 'crawler') addGas(world, t);
      if (t.zboss) bossDeath(world, t, world.byId.get(ev.by));
      else hasten(world);
      // 全場爆炸炸死的爆屍不會再爆（不然會炸到人）
      if (ENEMIES[t.type].explode && !t.exploded && ev.by !== NUKE.id) {
        t.exploded = true;
        explode(world, t, ev.by); // 會再推進新的事件（被炸死的殭屍），這個迴圈接著處理
      }
      const by = world.byId.get(ev.by);
      const mine = by?.kind === 'player';
      const helper = Boolean(world.zm.train && (by?.tpass || by?.tally)); // 1.48.3 使用者：乘客（獵人、退伍軍人、警察…）、盟友打死的也照常掉東西（跟砲塔一樣，不算誰的擊殺）
      if (!mine && !(world.zm.train && ev.tur) && !helper) continue; // 1.13.2 使用者：火車模式砲塔（大家的）打死的也掉東西（不算誰的擊殺）
      if (mine) by.zkills = (by.zkills ?? 0) + 1;
      if (world.zm.train) {
        if (mine) talentKill(by); // 1.16.0 天賦的最終升級「越打越有力」：體力回一成
        uniformDrop(world, t, at); // 0.90 穿制服的殭屍：偶爾掉一點子彈
        if (!t.summoned) trainDrop(world, t, at); // 1.12.0 零件、木板、布、材料、砲塔彈藥、繃帶（走過去就撿到）
        continue; // 火車模式：沒有分數
      }
      maybeDrop(world, at.x, at.y); // 死在窗外：掉在窗戶裡面（不然撿不到）
      const h = lastHit.get(ev.id);
      addPoints(world, by, otPoints(t, ZM.kill + (h && h.melee ? ZM.melee : h && h.headshot ? ZM.head : 0)));
      // 救了被纏人屍抓住的隊友（死的時候還抓著人；被抓的人可能在這一步已經先放開了）
      const held = t.grab ? world.byId.get(t.grab.id) : null;
      if (held && held !== by && held.kind === 'player') {
        addPoints(world, by, ZM.rescue);
        notice(world, by, `救了 ${held.name}（+${ZM.rescue}）`);
      }
    }
  }
}

// 毒氣回合：爬屍死掉的地方留下一團毒氣（站在裡面慢慢扣血，不會變慢）。太多團的話最舊的先散掉
function addGas(world, t) {
  const zm = world.zm;
  const G = SPECIALS.crawler.gas;
  const gases = zm.acids.filter((a) => a.gas);
  if (gases.length >= 20) zm.acids.splice(zm.acids.indexOf(gases[0]), 1);
  zm.acids.push({ x: t.x, y: t.y, t: 0, dur: G.dur, r: G.r, dps: G.dps, owner: t.id, type: 'crawler', gas: true });
}

// 爆屍死掉：爆炸。炸到的人算爆屍的，炸到的殭屍算打死爆屍的人的（分數）
function explode(world, z, killerId) {
  const ex = ENEMIES[z.type].explode;
  const def = (EXPLODE_DEFS[z.type] ??= { name: ex.name, rarity: 'common', kind: 'explode' });
  emitNoise(world, z.x, z.y, 40, 'explosion', z.id);
  world.events.push({ type: 'explode', x: z.x, y: z.y, radius: ex.radius });
  const killer = world.byId.get(killerId);
  const credit = killer && killer.kind === 'player' ? { id: killer.id, kind: 'player', name: killer.name, x: z.x, y: z.y } : { id: z.id, kind: 'npc', name: z.name, type: z.type, x: z.x, y: z.y };
  const blame = { id: z.id, kind: 'npc', name: z.name, type: z.type, x: z.x, y: z.y };
  const zdmg = hordeHp(world) * 0.6;
  for (const e of world.entities.slice()) {
    if (e === z || e.dead || e.despawn || (e.kind !== 'player' && !e.horde)) continue;
    const d = Math.hypot(e.x - z.x, e.y - z.y);
    if (d > ex.radius || !lineClear(world.map, BULLETPROOF, z.x, z.y, e.x, e.y)) continue;
    const k = d < 1 ? 1 : 1 - ((d - 1) / (ex.radius - 1)) * 0.6;
    if (e.kind === 'player') applyDamage(world, e, ex.damage * k, 3, false, 1, blame, def, 1, 0, false, true);
    else applyDamage(world, e, zdmg * k, 3, false, 1, credit, def, 1, 0, false, true);
  }
  // 機槍塔：被炸到也會壞
  for (const t of world.zm.turrets.slice()) {
    const d = Math.hypot(t.x - z.x, t.y - z.y);
    if (d > ex.radius || !lineClear(world.map, BULLETPROOF, z.x, z.y, t.x, t.y)) continue;
    hurtTurret(world, t, ex.damage * TURRET.blast * (d < 1 ? 1 : 1 - ((d - 1) / (ex.radius - 1)) * 0.6));
  }
  if (world.zm.train) ammoCarBlast(world, z.x, z.y); // 1.32.0 炸到彈藥車廂：連環爆
}

// 屍體過一陣子就消失；卡住換掉的殭屍拿掉
function cleanup(world) {
  const gone = (e) => (e.horde && (e.despawn || (e.dead && world.time - e.deathTime > ZM.bodies))) || (e.traid && e.despawn); // 1.19.0 撤退的人類敵人（屍體留著給人搜）
  if (!world.entities.some(gone)) return;
  world.entities = world.entities.filter((e) => {
    if (!gone(e)) return true;
    world.byId.delete(e.id);
    return false;
  });
}

// 出一隻：挑開著的區域的窗戶，離玩家越近越容易
function spawnOne(world) {
  const zm = world.zm;
  if (zm.dogs) return spawnDog(world);
  const S = SPECIALS[zm.sp];
  if (S?.inside) return spawnInside(world, S.type); // 跳屍回合：從天花板掉下來
  const open = zm.windows.filter((w) => zm.areas[w.area]);
  if (!open.length) return false;
  const live = world.players.filter((p) => !p.dead && !p.result);
  const weight = open.map((w) => {
    const d = live.length ? Math.min(...live.map((p) => Math.hypot(p.x - w.x, p.y - w.y))) : 20;
    return 1 / (1 + (d / 10) ** 2);
  });
  let x = zm.rng.float() * weight.reduce((s, v) => s + v, 0);
  let w = open[open.length - 1];
  for (let i = 0; i < open.length; i++) if ((x -= weight[i]) < 0) {
    w = open[i];
    break;
  }
  let type = S?.type ?? pickType(zm.rng, zm.round, world.players.filter((p) => !p.result).length >= 2); // 特殊回合：全部是同一種
  if (zm.only?.types && !zm.only.types.includes(type)) type = 'zombie';
  const side = zm.rng.range(-1.2, 1.2);
  let sx = w.sx + (w.dy ? side : 0);
  let sy = w.sy + (w.dx ? side : 0);
  const list = zm.train ? zm.train.sources[w.side] ?? [] : null;
  if (list?.length) {
    // 火車模式：從那一邊的地圖邊上走過來（離每個人 8 格以上的；都太近就隨便一個）
    const live2 = world.players.filter((p) => !p.dead && !p.result);
    const near = list.filter((c) => Math.hypot(c.x - w.x, c.y - w.y) < 50); // 0.92 審查：大地圖（車站）從比較近的地圖邊上出來
    const far = (near.length ? near : list).filter((c) => !live2.some((p) => Math.hypot(p.x - c.x - 0.5, p.y - c.y - 0.5) < 8));
    const pool = far.length ? far : near.length ? near : list;
    const c = pool[zm.rng.int(0, pool.length - 1)];
    sx = c.x + 0.5;
    sy = c.y + 0.5;
  }
  fromSea(world, spawnHordeAt(world, type, w, sx, sy, S)); // 1.36.0 水鬼：從海裡爬上岸
  return true;
}

// 1.36.0 水鬼：這張地圖南邊是海（海港線的站、搜刮站）：改從海裡爬上岸（離每個人 8 格以上的岸邊），往離岸邊最近的窗戶走；開車的時候不算
export function fromSea(world, e) {
  const zm = world.zm;
  const T = zm.train;
  if (!T || T.drive || !e || !ENEMIES[e.type]?.roof) return;
  const shore = (T.shore ??= shoreOf(world.map));
  if (!shore.length) return;
  const live = world.players.filter((p) => !p.dead && !p.result);
  const far = shore.filter((c) => !live.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 8));
  const pool = far.length ? far : shore;
  const c = pool[zm.rng.int(0, pool.length - 1)];
  let w = null;
  for (const q of zm.windows) if (!q.steel && (!w || Math.hypot(q.ax - c.x, q.ay - c.y) < Math.hypot(w.ax - c.x, w.ay - c.y))) w = q;
  if (!w) return;
  Object.assign(e, { x: c.x, y: c.y, win: w.i, angle: Math.atan2(w.ay - c.y, w.ax - c.x), prog: { x: c.x, y: c.y, t: world.time } });
  world.events.push({ type: 'tsplash', x: c.x, y: c.y + 0.6 });
}
// 岸邊：鐵軌南邊、空地、南邊一格是深水（碼頭的木棧道最前面也算）
export function shoreOf(map) {
  const out = [];
  for (let y = TOP + 7; y < map.h - 1; y++) {
    for (let x = 1; x < map.w - 1; x++) if (map.getBlock(x, y) === B.NONE && map.getBlock(x, y + 1) === B.DEEP) out.push({ x: x + 0.5, y: y + 0.5 });
  }
  return out;
}

// 0.90 火車模式：穿制服的殭屍被打倒，偶爾掉一點子彈（死在窗外的掉在窗戶裡面）
function uniformDrop(world, t, at) {
  const d = ENEMIES[t.type]?.ammoDrop;
  if (!d || world.zm.rng.float() >= d.chance) return;
  const it = makeItem(world, d.id, 1);
  it.n = world.zm.rng.int(d.n[0], d.n[1]);
  dropToGround(world, at.x, at.y, it);
}

// 1.12.0 火車模式：打死殭屍掉東西（TDROP 每一種分開擲）。掉在 at（死在窗外的：窗戶裡面）；
//   搜刮站、車站在外面晃的（看不到的、下車追人的）掉在死掉的地方
function trainDrop(world, t, at) {
  const zm = world.zm;
  const out = (t.blind || t.hunt) && !world.map.isSolid(Math.floor(t.x), Math.floor(t.y));
  const x0 = out ? t.x : at.x;
  const y0 = out ? t.y : at.y;
  let k = 0;
  const shells = shellsOn(zm.train?.run); // 1.44.0 砲彈箱：這一趟有藍圖才擲（沒有：亂數跟以前一樣）
  for (const [kind, chance, n] of TDROP.table) {
    if (kind === 'shell' && !shells) continue;
    if (zm.rng.float() >= chance) continue;
    // 好幾樣：排開一點（不疊在一起），擋住了就放在原地
    const a = k * 2.2 + zm.rng.range(0, 0.6);
    const r = k ? 0.35 : 0;
    const x = world.map.isSolid(Math.floor(x0 + Math.cos(a) * r), Math.floor(y0 + Math.sin(a) * r)) ? x0 : x0 + Math.cos(a) * r;
    const y = x === x0 ? y0 : y0 + Math.sin(a) * r;
    k++;
    const d = { kind: `t${kind}`, x, y, t: TDROP.life, n: zm.rng.int(n[0], n[1]) };
    if (kind === 'mat') d.mat = weightedKey(zm.rng, TMAT_WEIGHT);
    zm.drops.push(d);
    const capped = (q) => TDROP_KINDS.includes(q.kind) && q.kind !== 'tbolt'; // 1.45.0 弩砲的箭另外算（TBOLT.max）
    while (zm.drops.filter(capped).length > TDROP.max) zm.drops.splice(zm.drops.findIndex(capped), 1); // 太多了：最舊的先不見
    world.events.push({ type: 'zdrop', kind: d.kind, x, y, quiet: true });
  }
}
function weightedKey(rng, pool) {
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of pool) if ((x -= w) < 0) return k;
  return pool[pool.length - 1][0];
}

// 1.12.0 撿到火車模式的掉落：零件、木板、砲塔彈藥箱、材料進全隊；布、繃帶放進撿的人的背包（滿了放腳邊）
function pickTrainDrop(world, d, by) {
  const T = world.zm.train;
  const n = Math.max(1, d.n ?? 1);
  if (d.kind === 'tparts') T.run.parts = (T.run.parts ?? 0) + n;
  else if (d.kind === 'ttammo') T.run.tammo = (T.run.tammo ?? 0) + n;
  else if (d.kind === 'tshell') T.run.shells = (T.run.shells ?? 0) + n; // 1.44.0 砲彈箱
  else if (d.kind === 'tbolt') { // 1.45.0 弩砲的箭：放回箭最少的那一座
    const k = boltHome(world);
    if (k) k.ammo = Math.min(TBOLT.cap, (k.ammo ?? 0) + n);
  }
  else if (d.kind === 'twood') {
    T.wood += n;
    T.run.wood = T.wood;
  } else if (d.kind === 'tmat') {
    T.run.mats ??= {};
    const k = d.mat ?? TMAT_WEIGHT[0][0];
    T.run.mats[k] = (T.run.mats[k] ?? 0) + n;
  } else if (d.kind === 'tcloth') addStack(world, by, 'loot_cloth', n);
  else if (d.kind === 'tband') addStack(world, by, 'med_bandage', n);
  world.events.push({ type: 'tloot', id: by.id, k: TDROP_KINDS.indexOf(d.kind), n, x: d.x, y: d.y, ...(d.mat ? { m: d.mat } : {}) });
}

// 1.12.0 火車模式的 Boss：誰打它就追誰（hold 秒內不換人；被追的人再打一下就繼續追他）
function bossAggro(world, t, by) {
  const cur = world.byId.get(t.aggroId);
  const ok = cur && standing(cur);
  if (ok && cur.id === by.id) {
    t.aggroHit = world.time;
    return;
  }
  if (ok && world.time - (t.aggroAt ?? -99) < TBOSS.hold) return;
  t.aggroId = by.id;
  t.aggroAt = world.time;
  t.aggroHit = world.time;
}
// Boss 要追的人：打它的人（還站著、forget 秒內打過）；沒有：最近的人
function bossTarget(world, e) {
  const q = world.byId.get(e.aggroId);
  if (q && standing(q) && world.time - (e.aggroHit ?? -99) < TBOSS.forget) return q;
  return null;
}
// 精英站、終點站（車門打得開）：Boss 在外面往窗戶走的時候，車外 see 格內有人（或打它的人在車外）就去追他（會開門）
function bossOut(world, e) {
  if (e.zstate !== 'out' && e.zstate !== 'tear') return;
  const tgt = bossTarget(world, e);
  const near = world.players.some((q) => standing(q) && !inTrain(q, world) && Math.hypot(q.x - e.x, q.y - e.y) < TBOSS.see);
  if (!near && !(tgt && !inTrain(tgt, world))) return;
  Object.assign(e, { zstate: 'in', hunt: true, bite: null, tearT: 0, state: 'idle', goal: null, path: null, prog: { x: e.x, y: e.y, t: world.time } });
}

// 在 (x, y) 出一隻往窗戶 w 走的殭屍（S：特殊回合的倍率）。0.78 火車模式開車的時候也用（traindrive.js）
export function spawnHordeAt(world, type, w, sx, sy, S = null) {
  const zm = world.zm;
  // 0.90 火車模式：有一些霧屍穿著制服（警察、軍人），打倒偶爾掉一點子彈
  const LZ = zm.train ? LINE_Z[zm.train.run?.seg ?? 1] : null; // 1.35.0 這一條線自己的殭屍（市區線：腐蝕屍、防暴屍）
  if (LZ && type === 'zombie' && !S && zm.rng.float() < LZ.chance) type = LZ.types[zm.rng.int(0, LZ.types.length - 1)];
  if (zm.train && type === 'zombie' && !S && zm.rng.float() < UNIFORM.chance) type = zm.rng.float() < UNIFORM.soldier ? 'zsoldier' : 'zcop';
  const e = addEntity(world, combatant(makeBeast(type, { x: sx, y: sy, angle: Math.atan2(-w.dy, -w.dx) }, zm.rng)));
  const hp = Math.max(1, Math.round(typeHp(world, type) * (S?.hp ?? 1))); // 1.13.0 火車模式：固定的血
  Object.assign(e, {
    horde: true, hp, maxHp: hp, lastHp: hp, dmg: DMG[type],
    zstate: 'out', win: w.i, tearT: 0, climbT: 0, groanT: zm.rng.range(1, 6), prog: { x: sx, y: sy, t: world.time },
  });
  traits(e, type);
  e.speed = e.baseSpeed = Math.min(S?.maxSpeed ?? Infinity, speedFor(type, zm.rng, zm.round) * (S?.speed ?? 1)); // 爆屍回合：走得比較快
  if (zm.train) e.noDoors = true; // 1.12.0 火車模式：關著的車門擋得住（精英站、終點站的車門；Boss 另外算）
  return e;
}

// 跳屍回合：直接出現在開著的區域裡（離每個人 9 格以上），像從天花板掉下來
function spawnInside(world, type) {
  const zm = world.zm;
  const spot = openSpot(world, 9);
  if (!spot) return false;
  const e = addEntity(world, combatant(makeBeast(type, { x: spot.x, y: spot.y, angle: zm.rng.range(0, Math.PI * 2) }, zm.rng)));
  const hp = typeHp(world, type);
  Object.assign(e, { horde: true, hp, maxHp: hp, lastHp: hp, dmg: DMG[type], zstate: 'in', win: -1, groanT: zm.rng.range(1, 6), prog: { x: spot.x, y: spot.y, t: world.time } });
  traits(e, type);
  e.speed = e.baseSpeed = speedFor(type, zm.rng, zm.round);
  world.events.push({ type: 'zjump', x: spot.x, y: spot.y });
  return true;
}

// 開著的區域裡隨便一塊空地，離每個人 far 格以上（找不太到就放寬到 4 格）
export function openSpot(world, far) {
  const zm = world.zm;
  const live = world.players.filter((p) => !p.dead && !p.result);
  // 0.83 火車模式：車廂裡面（生活車廂、平車）的空地
  const areas = zm.train ? trainInside(world) : AREAS.filter((a) => zm.areas[a.id]);
  for (let k = 0; k < 40; k++) {
    const a = areas[zm.rng.int(0, areas.length - 1)];
    const x = zm.rng.int(a.x, a.x + a.w - 1);
    const y = zm.rng.int(a.y, a.y + a.h - 1);
    if (world.map.isSolid(x, y)) continue;
    const min = k < 30 ? far : Math.min(far, 4);
    if (live.some((p) => Math.hypot(p.x - x - 0.5, p.y - y - 0.5) < min)) continue;
    return { x: x + 0.5, y: y + 0.5 };
  }
  return null;
}

// 野狗回合：野狗直接出現在開著的區域裡（離每個人 9 格以上的空地）
function spawnDog(world) {
  const zm = world.zm;
  const spot = openSpot(world, 9);
  if (!spot) return false;
  const e = addEntity(world, combatant(makeBeast('dog', { x: spot.x, y: spot.y, angle: 0 }, zm.rng)));
  const hp = typeHp(world, 'dog');
  Object.assign(e, { horde: true, hp, maxHp: hp, lastHp: hp, dmg: DMG.dog, zstate: 'in', win: -1, groanT: 99, prog: { x: spot.x, y: spot.y, t: world.time } });
  e.speed = e.baseSpeed = speedFor('dog', zm.rng, zm.round);
  world.events.push({ type: 'zdog', x: spot.x, y: spot.y });
  return true;
}

// ---------- Boss ----------

// Boss 出場：在開著的區域裡、離大家遠一點（far 格）的地方冒出來（大家都會知道）
function spawnBoss(world, type, far = 10) {
  const zm = world.zm;
  const spot = openSpot(world, far);
  if (!spot) return false;
  const def = ENEMIES[type];
  const n = world.players.filter((p) => !p.result).length;
  const e = addEntity(world, combatant(makeBeast(type, { x: spot.x, y: spot.y, angle: 0 }, zm.rng)));
  const hp = def.ot ? otBossHp(zm.round, n) : bossHp(zm.round, n, def.zboss);
  Object.assign(e, { horde: true, zboss: def.zboss, hp, maxHp: hp, lastHp: hp, dmg: def.attack.damage, zstate: 'in', win: -1, groanT: 2, prog: { x: spot.x, y: spot.y, t: world.time } });
  if (def.ot) Object.assign(e, { ot: true, otGuard: true, groanT: 99, lastHitTime: world.time }); // AI wang：第一次血打光不會死（轉正）
  if (def.fireImmune) Object.assign(e, { fireImmune: true, aflame: true }); // 焚化爐屍：不怕火、身上一直著火
  e.bossGroup = e.id; // 同一隻 Boss（裂開的碎塊也是同一組）：打倒只算一次
  e.speed = e.baseSpeed = def.speed;
  zm.bossId = e.id;
  zm.bossParts = [];
  zm.bossType = type;
  emitNoise(world, spot.x, spot.y, 60, 'roar', e.id);
  world.events.push({ type: 'zboss', kind: type, x: spot.x, y: spot.y });
  updateBossBar(world);
  return true;
}

// 這一回合是哪一種 Boss
function pickBoss(zm, kind, r) {
  if (kind === 'mini') return MINI_BOSSES[zm.rng.int(0, MINI_BOSSES.length - 1)];
  if (kind === 'final') return FINAL_BOSS;
  return zm.bigOrder[(Math.floor(r / 10) - 1) % zm.bigOrder.length];
}

// 還活著的 Boss（本體、碎塊）
function bossAlive(world) {
  const zm = world.zm;
  return [zm.bossId, ...zm.bossParts].map((id) => (id !== null ? world.byId.get(id) : null)).filter((b) => b && !b.dead && !b.despawn);
}

// 畫面上方的血條（碎塊：加起來算）；全部消失在霧裡的時候小地圖上不畫（hidden）。加入的人看房主送來的
function updateBossBar(world) {
  const zm = world.zm;
  const alive = bossAlive(world);
  if (!alive.length) {
    zm.bossId = null;
    zm.bossParts = [];
    zm.bossBar = null;
    return;
  }
  const hp = alive.reduce((s, b) => s + Math.max(0, b.hp), 0);
  const max = alive.reduce((s, b) => s + b.maxHp, 0);
  zm.bossBar = { type: zm.bossType ?? alive[0].type, hp, max, x: alive[0].x, y: alive[0].y, hidden: alive.every((b) => b.vanish > 0) };
}

// Boss 死了：縫合怪裂開；碎塊要全部死了才算打倒（一顆手榴彈同時炸死好幾隻也只算一次：照剩幾隻碎塊數）
//   1.6.1 export：測試用
export function bossDeath(world, t, by) {
  const zm = world.zm;
  const def = ENEMIES[t.type];
  if (def.split) return splitBoss(world, t, def);
  if (t.zboss === 'part') {
    zm.partsLeft = Math.max(0, (zm.partsLeft ?? 0) - 1);
    if (zm.partsLeft > 0) return;
  }
  bossDown(world, t.zboss === 'part' ? zm.bossType ?? t.type : t.type, t, by); // 1.6.1 審查：碎塊才照本體的種類（霧濃度 10 級同時有兩隻 Boss：照自己的）
}

// 打倒 Boss：打死的人多拿分數，掉一個彈藥補滿；大 Boss、最終 Boss 每個人再拿分數，多掉一個道具。同一隻只算一次
function bossDown(world, type, t, by) {
  const zm = world.zm;
  if (t.bossGroup !== undefined && zm.bossDone === t.bossGroup) return;
  zm.bossDone = t.bossGroup;
  if (ENEMIES[type].ot) return otEnd(world, 'pay'); // 打倒 AI wang：只有薪資單（實領 3 分；1.24.0 火車模式：加班費）
  if (zm.train) return void world.events.push({ type: 'zbossDown', kind: type, by: by ? by.id : -1 }); // 0.83 火車模式：沒有分數、掉落（獎勵在守住一站的時候拿）
  if (by && by.kind === 'player') addPoints(world, by, BOSS.kill);
  addDrop(world, 'ammo', t.x, t.y);
  if (ENEMIES[type].zboss !== 'mini') {
    for (const p of world.players) if (!p.result) addPoints(world, p, BOSS.team, false);
    addDrop(world, BIG_DROPS[zm.rng.int(0, BIG_DROPS.length - 1)], t.x, t.y);
  }
  world.events.push({ type: 'zbossDown', kind: type, by: by ? by.id : -1 });
}

// 縫合怪：裂成幾隻碎塊（每隻的生命是本體的幾成），從死掉的地方往旁邊散開
function splitBoss(world, t, def) {
  const zm = world.zm;
  const S = def.split;
  const pdef = ENEMIES[S.into];
  zm.bossParts = [];
  // 1.48.2 全面審查：火車模式死在車外（從窗外打死、被狙擊塔、迫擊砲打死）：碎塊照一般殭屍從車外拆窗戶、會開車門（之前當成在車裡：卡在外面不動）
  const outside = Boolean(zm.train) && !inTrain(t, world);
  const win = outside ? (zm.windows[t.win] && !zm.windows[t.win].steel ? t.win : nearestWindow(zm, t.x, t.y)) : -1;
  for (let k = 0; k < S.n; k++) {
    const a = (k / S.n) * Math.PI * 2;
    let x = t.x + Math.cos(a) * 0.8;
    let y = t.y + Math.sin(a) * 0.8;
    if (world.map.isSolid(Math.floor(x), Math.floor(y))) {
      x = t.x;
      y = t.y;
    }
    const e = addEntity(world, combatant(makeBeast(S.into, { x, y, angle: a }, zm.rng)));
    const hp = Math.max(1, Math.round(t.maxHp * S.hp));
    Object.assign(e, { horde: true, zboss: 'part', bossGroup: t.bossGroup, hp, maxHp: hp, lastHp: hp, dmg: pdef.attack.damage, zstate: outside && win >= 0 ? 'out' : 'in', win: outside ? win : -1, groanT: 2, prog: { x, y, t: world.time } });
    if (zm.train) e.noDoors = false; // 1.48.2 跟 Boss 一樣會開車門
    e.speed = e.baseSpeed = pdef.speed;
    zm.bossParts.push(e.id);
  }
  zm.partsLeft = zm.bossParts.length;
  emitNoise(world, t.x, t.y, 40, 'roar', t.id);
  world.events.push({ type: 'zsplit', id: t.id, x: t.x, y: t.y });
}

// 1.48.2 離 (x, y) 最近的窗戶（駕駛室的鐵門不算）：zm.windows 的第幾格；沒有：-1
function nearestWindow(zm, x, y) {
  let best = -1;
  let bd = Infinity;
  zm.windows.forEach((w, i) => {
    if (w.steel) return;
    const d = Math.hypot(w.ax - x, w.ay - y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

// 巨屍跺地、霧之母尖叫：準備 windup 秒（地上一圈紅色越來越滿），時間到圈裡的人扣血（邊緣一半）、被推開、（尖叫）走得慢。
// 回傳 true：這一步在準備（不走路）
const SLAM_DEFS = {};
function slam(world, e, def, t, dt) {
  const S = def.slam;
  if (e.slamW) {
    e.slamW.t += dt;
    e.moveSpeed = 0;
    if (e.slamW.t < S.windup) return true;
    e.slamW = null;
    e.slamReady = world.time + S.cooldown;
    for (const q of world.players) {
      if (!standing(q)) continue;
      const d = Math.hypot(q.x - e.x, q.y - e.y);
      if (d > S.radius || !lineClear(world.map, BULLETPROOF, e.x, e.y, q.x, q.y)) continue;
      const k = 1 - 0.5 * Math.min(1, d / S.radius);
      dealDamage(world, q, S.damage * k, e, (SLAM_DEFS[e.type] ??= { name: S.name, rarity: 'legendary' }), { melee: true, bleed: 0 });
      if (q.dead || q.downed) continue;
      const ux = d > 0.01 ? (q.x - e.x) / d : Math.cos(e.angle);
      const uy = d > 0.01 ? (q.y - e.y) / d : Math.sin(e.angle);
      moveCircle(world.map, q, ux * S.push * k, uy * S.push * k, q.radius);
      if (S.slow) q.zslow = Math.max(q.zslow ?? 0, world.time + S.slow);
    }
    emitNoise(world, e.x, e.y, 40, S.scream ? 'shriek' : 'explosion', e.id);
    world.events.push({ type: 'zslam', id: e.id, kind: e.type, x: e.x, y: e.y, r: S.radius });
    return true;
  }
  if (!t || e.bite || e.charge || world.time < (e.slamReady ?? 0) || Math.hypot(t.x - e.x, t.y - e.y) > S.range) return false;
  e.slamW = { t: 0 };
  e.path = null;
  e.goal = null;
  e.moveSpeed = 0;
  world.events.push({ type: 'zslamW', id: e.id, kind: e.type, x: e.x, y: e.y });
  return true;
}

// 瘋院長、霧之母：每隔一陣子消失在霧裡幾秒（只看得到一點影子），消失的時候跑得比較快
function vanishTick(world, e, def, dt) {
  const V = def.vanish;
  const zm = world.zm;
  if (e.vanish > 0) {
    e.vanish -= dt;
    e.speed *= V.speed;
    if (e.vanish <= 0) {
      e.vanish = 0;
      world.events.push({ type: 'zvanish', id: e.id, x: e.x, y: e.y, on: false });
    }
    return;
  }
  e.vanishT = (e.vanishT ?? zm.rng.range(V.every[0], V.every[1])) - dt;
  if (e.vanishT > 0) return;
  e.vanishT = zm.rng.range(V.every[0], V.every[1]);
  e.vanish = V.dur;
  e.speed *= V.speed;
  world.events.push({ type: 'zvanish', id: e.id, x: e.x, y: e.y, on: true });
}

// 焚化爐屍：走過的地方每隔幾秒留下一團火（站著不動就不會）
function trailTick(world, e, def, dt) {
  const T = def.trail;
  e.trailT = (e.trailT ?? T.every) - dt;
  if (e.trailT > 0 || (e.moveSpeed ?? 0) < 0.3) return;
  e.trailT = T.every;
  spawnFire(world, e.x, e.y, { radius: T.radius, dur: T.dur, owner: e.id, ownerName: e.name });
}

// 喚屍者：每隔幾秒叫幾隻殭屍從身邊的地上爬出來（場上最多 ZM.maxAlive 隻：滿了就少叫幾隻）
function summon(world, e, def, dt) {
  const S = def.summon;
  const zm = world.zm;
  e.summonT = (e.summonT ?? 3) - dt;
  if (e.summonT > 0) return;
  e.summonT = zm.rng.range(S.every[0], S.every[1]);
  const room = Math.max(0, ZM.maxAlive - aliveCount(world));
  const cap = zm.train ? Math.max(0, ELITE.summonCap - world.entities.filter((m) => m.summoned && !m.dead && !m.despawn).length) : Infinity; // 1.49.0 試玩：火車模式叫出來的同時最多幾隻（喚屍者進得了車廂了，在車廂裡一直叫）
  let made = 0;
  for (let k = 0; k < 16 && made < Math.min(S.n, room, cap); k++) {
    const a = zm.rng.range(0, Math.PI * 2);
    const r = zm.rng.range(1.4, 2.6);
    const x = e.x + Math.cos(a) * r;
    const y = e.y + Math.sin(a) * r;
    if (world.map.isSolid(Math.floor(x), Math.floor(y)) || !walkableLine(world.map, e.x, e.y, x, y, 0.3)) continue;
    const type = S.type ?? pickType(zm.rng, zm.round, world.players.filter((p) => !p.result).length >= 2); // 瘋院長叫跑屍、霧之母叫野狗
    const m = addEntity(world, combatant(makeBeast(type, { x, y, angle: a }, zm.rng)));
    const hp = typeHp(world, type); // 1.13.0 火車模式：固定的血
    Object.assign(m, { horde: true, hp, maxHp: hp, lastHp: hp, dmg: DMG[type], zstate: 'in', win: -1, groanT: zm.rng.range(1, 6), prog: { x, y, t: world.time }, summoned: true }); // 1.13.1 審查：summoned 火車模式不掉東西（不然留著 Boss 一直刷）
    traits(m, type);
    m.speed = m.baseSpeed = speedFor(type, zm.rng, zm.round);
    made++;
  }
  if (!made) return;
  emitNoise(world, e.x, e.y, 30, 'shriek', e.id);
  world.events.push({ type: 'zsummon', id: e.id, x: e.x, y: e.y });
}

// 喚屍者：和你保持距離（太近就往後退，距離剛好又看得到你就站著不動）。回傳 true：這一步自己走了
function keepAway(world, e, def, t, dt) {
  if (!t || e.bite) return false;
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  const [lo, hi] = def.summon.keep;
  if (d <= e.radius + t.radius + def.attack.reach) return false; // 貼到身上了：咬
  const bx = e.x;
  const by = e.y;
  if (d < lo) {
    const a = Math.atan2(e.y - t.y, e.x - t.x);
    walkTo(world, e, e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3, dt);
  } else if (d <= hi && lineClear(world.map, OPAQUE, e.x, e.y, t.x, t.y)) {
    turnToward(e, Math.atan2(t.y - e.y, t.x - e.x), e.turnRate * dt);
  } else return false;
  separate(world, e);
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  return true;
}

// ---------- 靜音回合 ----------

// 正在做什麼動作（撲、抓、吐、勾、咬、打機槍塔）：做完才換靜音的想法
function busy(e) {
  return Boolean(e.bite || e.tbite || e.leapS || e.grabW || e.spitW || e.hook || e.charge || e.slamW);
}

// 靜音回合：這一隻要追誰。貼得很近（touch）就知道；聽到某個人發出聲音（開槍、走路、跑步…，蹲著走不算），
// 剛聽到、離他又不遠就直接追他；不然記住聲音的位置（silentWander 走過去找）。回傳 null：不追人
function silentTarget(world, e, near) {
  if (near && Math.hypot(near.x - e.x, near.y - e.y) <= SILENT.touch) return near;
  const h = e.heard;
  if (!h) return null;
  const who = world.byId.get(h.id);
  if (world.time - h.t <= SILENT.chase && standing(who) && Math.hypot(who.x - e.x, who.y - e.y) <= SILENT.near) return who;
  return null;
}

// 靜音回合：聽這一步新的聲音（人發出的；蹲著走不算；機槍塔的槍聲記在機槍塔那裡）
function listen(world, e) {
  for (const n of world.noises) {
    if (n.id <= (e.heardId ?? 0)) continue;
    e.heardId = n.id;
    if (n.turret) {
      if (canHear(world, n, e.x, e.y, SILENT.hear)) e.heard = { x: n.x, y: n.y, id: -1, t: world.time }; // 機槍塔：走過去找
      continue;
    }
    const src = world.byId.get(n.sourceId);
    if (!src || src.kind !== 'player' || n.crouch || !standing(src)) continue;
    if (canHear(world, n, e.x, e.y, SILENT.hear)) e.heard = { x: n.x, y: n.y, id: src.id, t: world.time };
  }
}

// 靜音回合：沒有要追的人。聽到過聲音就走過去找（記 memory 秒，到了就忘掉），不然在附近慢慢晃
function silentWander(world, e, dt) {
  const zm = world.zm;
  const bx = e.x;
  const by = e.y;
  e.rageId = null;
  e.bite = null;
  e.awareness = 0; // 加入的人頭上的「？」看 state，不要看追過人時留下來的察覺度
  const h = e.heard && world.time - e.heard.t <= SILENT.memory ? e.heard : null;
  if (!h) e.heard = null;
  if (h && Math.hypot(h.x - e.x, h.y - e.y) > 1) {
    e.state = 'investigate';
    walkTo(world, e, h.x, h.y, dt);
  } else {
    if (h) e.heard = null; // 走到了，沒有人：忘掉
    e.state = 'idle';
    e.wanderT = (e.wanderT ?? 0) - dt;
    if (e.wanderT <= 0 || !e.wanderTo) {
      e.wanderT = zm.rng.range(SILENT.wander[0], SILENT.wander[1]);
      const a = zm.rng.range(0, Math.PI * 2);
      const r = zm.rng.range(1.5, 4);
      const x = e.x + Math.cos(a) * r;
      const y = e.y + Math.sin(a) * r;
      e.wanderTo = !world.map.isSolid(Math.floor(x), Math.floor(y)) && walkableLine(world.map, e.x, e.y, x, y, e.radius) ? { x, y } : { x: e.x, y: e.y };
    }
    const speed = e.speed;
    e.speed = speed * SILENT.slow;
    if (Math.hypot(e.wanderTo.x - e.x, e.wanderTo.y - e.y) > 0.3) walkTo(world, e, e.wanderTo.x, e.wanderTo.y, dt);
    e.speed = speed;
  }
  separate(world, e);
  groan(world, e, dt);
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  e.prog = { x: e.x, y: e.y, t: world.time }; // 在晃：不是卡住了
}

// ---------- 每一隻殭屍 ----------
//   out 從窗外的路走向窗戶 → tear 拆木板（窗邊有人就抓他）→ climb 爬進來 → in 追最近的玩家（beasts.js，一直知道你在哪）

export function updateZombie(world, e, dt) {
  const zm = world.zm;
  if (e.dead || e.despawn || !zm) return;
  if (zm.train && tmZombie(world, e, dt)) return;
  if (zm.train?.phase === 'drive' && driveZombie(world, e, dt)) return; // 0.78 火車模式開車：被踹下去的、追不上的被甩在後面
  if (zm.train?.loot || zm.train?.exit) lootZombie(world, e); // 0.79 搜刮站：車外有人就追他，大家都上車了就去拆窗戶（1.12.0 精英站、終點站的車門打得開：也是）
  if (zm.train?.exit && e.zboss) bossOut(world, e); // 1.12.0 Boss：車外有人就下來追（可以下車把它引開）
  const def = ENEMIES[e.type];
  // 0.89 被電擊棍、道釘大錘打暈，被打退愣住：停住（不能拆窗、不能咬、不能走）
  if (e.zstunUntil > world.time) {
    if (e.grab) releaseGrab(world, e, def); // 抓著、勾著人的：放開
    if (e.hook) releaseHook(world, e, def);
    e.bite = null;
    e.bbite = null; // 0.97.1 打鍋爐打到一半的也停
    e.moveSpeed = 0;
    return;
  }
  if (def.cloak) e.cloaked = cloaked(world, e, def);
  e.speed = (e.baseSpeed ?? e.speed) * (e.rushUntil > world.time ? RUSH : 1) * (e.zslowUntil > world.time ? e.zslowMul ?? FLAME.slow.mul : 1) * (e.lampUntil > world.time ? (e.zboss || e.ot ? TLAMP.boss : TLAMP.slow) : 1); // 尖叫者叫過：跑得更快；被火焰塔燒到：變慢（Boss 少一點）；1.27.0 被探照燈照到：走得慢
  if (e.blind && blindZombie(world, e, dt)) return; // 0.91 火車模式：看不到、聽聲音的殭屍（追人的時候交給下面）
  if (e.zstate === 'in') {
    const dec = e.zboss ? null : decoyNear(world, e); // Boss 不理誘餌娃娃
    if (dec) {
      // 誘餌娃娃：抓著人的纏人屍也會放開跑過去（丟誘餌娃娃可以救人）；正要撲、正要抓的也停下來
      if (e.grab) releaseGrab(world, e, def);
      if (e.hook) releaseHook(world, e, def);
      e.grabW = null;
      e.leapS = null;
      e.rageId = null;
      e.bite = null;
      e.tbite = null;
      const bx = e.x;
      const by = e.y;
      if (Math.hypot(dec.x - e.x, dec.y - e.y) > 1.1) walkTo(world, e, dec.x, dec.y, dt);
      separate(world, e);
      groan(world, e, dt);
      e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
      return;
    }
    if (e.grab) return holdGrab(world, e, def, dt);
    let t = (zm.train && e.zboss && bossTarget(world, e)) || nearestStanding(world, e); // 1.12.0 火車模式的 Boss：追打它的人
    if (e.bbite && zm.train && hitBoiler(world, e, def, t, dt)) return; // 0.97.1 打鍋爐打到一半：先做完（不會中途撲、抓、吐）
    if (zm.sp === 'silent' && !e.zboss && !e.ot) listen(world, e); // 靜音回合：一直在聽（動作做到一半也聽得到）
    if (zm.sp === 'silent' && !e.zboss && !e.ot && busy(e)) {
      // 靜音回合、動作做到一半（撲、勾、打機槍塔…）：照原本在追的人（沒有就不追人），不會因為動作中就突然看得到最近的人
      const r = world.byId.get(e.rageId);
      t = standing(r) ? r : null;
    } else if (zm.sp === 'silent' && !e.zboss && !e.ot) {
      t = silentTarget(world, e, t);
      if (!t) {
        if (hitTurret(world, e, def, null, dt)) return; // 旁邊有機槍塔：打它
        return silentWander(world, e, dt); // 沒聽到什麼：在附近慢慢晃
      }
      e.wanderTo = null; // 追丟之後重新挑方向晃
    }
    e.rageId = t ? t.id : null;
    if (e.ot) {
      // 加班回合：AI wang 出招、同事的小巧思（不會低吼）
      if (e.zboss ? otBoss(world, e, def, t, dt) : otStaff(world, e, def, t, dt)) return;
    } else groan(world, e, dt); // 追過來的時候也會低吼（野狗是低咆）
    if (def.scream) scream(world, e, def, t, dt);
    if (def.vanish) vanishTick(world, e, def, dt);
    if (def.trail) trailTick(world, e, def, dt);
    if (def.slam && slam(world, e, def, t, dt)) return;
    if (def.spit && spit(world, e, def, t, dt)) {
      e.moveSpeed = 0;
      return;
    }
    if (def.leap && leap(world, e, def, t, dt)) return;
    if (def.grab && grab(world, e, def, t, dt)) return;
    if (def.hook && hook(world, e, def, t, dt)) return;
    if (def.summon) {
      summon(world, e, def, dt);
      if (def.summon.keep && keepAway(world, e, def, t, dt)) return;
    }
    const rush = Boolean(zm.train) && BOILER.rush.includes(e.type); // 0.97.1 直衝鍋爐的重屍：不理機槍塔
    if (!e.zboss && !e.ot && !rush && hitTurret(world, e, def, t, dt)) return; // 旁邊的機槍塔比人近：先打機槍塔（Boss 不理）
    if (zm.train && hitBoiler(world, e, def, t, dt)) return; // 0.96 火車模式：附近沒人就去打鍋爐（重屍、Boss 直衝）
    updateBeast(world, e, dt);
    stuckCheck(world, e);
    return;
  }
  const w = zm.windows[e.win];
  const bx = e.x;
  const by = e.y;
  if (e.fleeUntil > world.time && e.zstate !== 'climb') {
    // 1.28.0 被驅屍汽笛嚇到：離開窗戶，退到外面（時間到了再回來拆）
    e.zstate = 'out';
    e.bite = null;
    e.tearT = 0;
    walkTo(world, e, w.ax + w.dx * THORN.away, w.ay + w.dy * THORN.away, dt);
    separate(world, e);
    e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
    return;
  }
  // 1.32.1 噪音罐：窗外附近（lure.near 格內）的殭屍離開窗戶跑過去圍著它（Boss 不理；響完了再回來拆）
  const lure = zm.train && !e.zboss && e.zstate !== 'climb' ? lureNear(world, e) : null;
  if (lure) {
    e.zstate = 'out';
    e.bite = null;
    e.tearT = 0;
    walkTo(world, e, lure.x, lure.y, dt);
    separate(world, e);
    e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
    return;
  }
  if (e.bite) updateSwipe(world, e, def, w, dt);
  if (e.zstate === 'climb') {
    e.climbT += dt;
    const k = Math.min(1, e.climbT / (CLIMB[e.type] ?? 1.2));
    e.x = w.ax + (w.ix - w.ax) * k;
    e.y = w.ay + (w.iy - w.ay) * k;
    e.angle = Math.atan2(-w.dy, -w.dx);
    if (k >= 1) {
      e.zstate = 'in';
      e.state = 'idle';
      e.goal = null;
      e.path = null;
      e.bite = null;
      e.prog = { x: e.x, y: e.y, t: world.time };
    }
    e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
    return;
  }
  groan(world, e, dt);
  const s = standAt(w, e); // 1.49.0 試玩：照體型往外站
  const d = Math.hypot(s.x - e.x, s.y - e.y);
  if (e.zstate === 'out') {
    if (def.acid && acidSpit(world, e, def, w, d, dt)) e.moveSpeed = 0; // 1.35.0 腐蝕屍：站在幾格外吐窗戶
    else if (def.roof && roofClimb(world, e, def, w, d, dt)) e.moveSpeed = 0; // 1.36.0 水鬼：爬上車頂
    else if (d < 0.45) e.zstate = 'tear';
    else walkTo(world, e, s.x, s.y, dt);
    separate(world, e);
  } else if (e.zstate === 'tear') {
    if (d > 0.9) e.zstate = 'out'; // 被擠開了
    else tear(world, e, def, w, d, dt);
  }
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  stuckCheck(world, e);
}

// 1.36.0 水鬼：走到車邊（離窗戶 roof.reach 格內、窗戶還有木板）不拆窗戶，貼在車邊爬 roof.climb 秒上車頂（回傳 true：這一步在爬）
//   上了車頂就不在場上（D.roof：開車的時候在 T.drive，停在站上在 T），走幾秒從梯口跳進來，血照爬上去的時候；車頂滿了：照常拆窗戶
function roofClimb(world, e, def, w, d, dt) {
  if (!world.zm.train || e.noRoof || e.bite || d > def.roof.reach || boardsAt(world.map.getBlock(w.x, w.y)) <= 0) {
    e.roofT = 0;
    return false;
  }
  turnToward(e, Math.atan2(-w.dy, -w.dx), e.turnRate * dt);
  e.roofT = (e.roofT ?? 0) + dt;
  if (e.roofT < def.roof.climb) return true;
  if (roofAdd(world, e.type, e.x, e.y, e.hp)) e.despawn = true;
  else e.noRoof = true;
  return true;
}

// 1.35.0 腐蝕屍：窗戶還有木板、離窗戶 min～max 格、中間沒擋：停下來對著窗戶蓄力，吐一口融掉一片木板（回傳 true：這一步在吐）
function acidSpit(world, e, def, w, d, dt) {
  const A = def.acid;
  const n = boardsAt(world.map.getBlock(w.x, w.y));
  if (n <= 0 || d < A.min || d > A.max || !lineClear(world.map, BULLETPROOF, e.x, e.y, w.ax, w.ay)) {
    e.acidT = Math.min(e.acidT ?? 0, 0);
    return false;
  }
  turnToward(e, Math.atan2(w.ay - e.y, w.ax - e.x), e.turnRate * dt);
  e.acidT = (e.acidT ?? 0) + dt;
  if (e.acidT >= 0 && !e.acidCharge) {
    e.acidCharge = true;
    world.events.push({ type: 'zspit', id: e.id, x: e.x, y: e.y }); // 蓄力的聲音（吐酸屍的那一聲）
  }
  if (e.acidT < A.windup) return true;
  e.acidT = -A.cd;
  e.acidCharge = false;
  world.map.setBlock(w.x, w.y, B.BOARDS_0 + n - 1);
  e.prog = { x: e.x, y: e.y, t: world.time }; // 1.36.1 審查：吐掉一片算有進展（stuckCheck：站著吐 25 秒會被當成卡住換掉）
  world.events.push({ type: 'zacidw', x: e.x, y: e.y, tx: w.x + 0.5, ty: w.y + 0.5 }); // 1.36.1 審查：之前叫 zacid，跟吐酸屍的撞名（加入的人收不到 tx、ty，吐酸屍沒聲音）
  world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n: n - 1 });
  emitNoise(world, w.x + 0.5, w.y + 0.5, 14, 'impact', e.id);
  return true;
}

function tear(world, e, def, w, d, dt) {
  const zm = world.zm;
  if (!e.bite) turnToward(e, Math.atan2(-w.dy, -w.dx), e.turnRate * dt);
  if (e.bite) return;
  // 窗邊有人：先抓他（1.15.0 使用者：火車模式窗戶還有木板就抓不到，要拆光了才抓得到）
  const p = !boardedTrain(world, w) && playerAtWindow(world, e);
  if (p) {
    e.targetId = p.id;
    e.bite = { t: 0, struck: false };
    world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
    return;
  }
  if (!frontOf(world, e, w)) {
    // 前面有別隻在拆：往前擠一點
    if (d > 0.3) {
      const s = standAt(w, e);
      walkTo(world, e, s.x, s.y, dt);
    }
    separate(world, e);
    return;
  }
  const n = boardsAt(world.map.getBlock(w.x, w.y));
  if (n > 0) {
    if (zm.train) {
      spikeTick(world, e, w, dt); // 1.27.0 窗外的尖刺護欄：拆窗戶的時候被刺到
      if (!e.dead) wireTick(world, e, w, dt); // 1.48.0 窗外的通電鐵網（1.48.1 審查：尖刺護欄刺死了就不電）
      if (e.dead) return;
      winxTick(world, e, w, dt); // 1.32.0 窗戶的最後一級：電網、尖刺窗
      if (e.dead || e.zstunUntil > world.time) return;
    }
    e.tearT += dt;
    if (e.tearT >= tearTime(zm.round) * (zm.train && passHas(world, 'tech') ? PASS.tear : 1) * (zm.train && fogLv(zm.train.run) >= 5 ? 1 / FOG.tear : 1) * (zm.train ? winTear(zm.train.run, w.wi) * braceMul(world, w.wi) : 1)) { // 0.94 鐵路技師在車上：拆得慢一半；0.97 機廠升級過的窗戶（鐵網、鋼板）；1.12.0 駕駛室的鐵門拿掉了
      e.tearT = 0;
      const left = Math.max(0, n - (def.tear ?? 1)); // 重屍一次拆兩片
      world.map.setBlock(w.x, w.y, B.BOARDS_0 + left);
      emitNoise(world, w.x + 0.5, w.y + 0.5, 14, 'impact', e.id);
      world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n: left });
    }
  } else if (n === 0) {
    e.zstate = 'climb';
    e.climbT = 0;
    e.tearT = 0;
    e.x = w.ax;
    e.y = w.ay;
  }
}

// 窗外的殭屍抓窗內的人：有一小段準備動作（看得到、躲得掉）
function updateSwipe(world, e, def, w, dt) {
  const a = def.attack;
  e.bite.t += dt;
  if (!e.bite.struck && e.bite.t >= a.windup) {
    e.bite.struck = true;
    const t = world.byId.get(e.targetId);
    const hit = t && standing(t) && !boardedTrain(world, w) && Math.hypot(t.x - e.x, t.y - e.y) <= SWIPE_REACH + 0.1 && lineClear(world.map, REACH_BLOCK, e.x, e.y, t.x, t.y); // 1.15.0 抓到一半被釘回木板：抓不到
    world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: Boolean(hit) });
    if (hit) {
      const atk = (SWIPE_DEFS[e.type] ??= { name: a.name, rarity: 'common' });
      dealDamage(world, t, (e.dmg ?? a.damage) * armMul(world, t), e, atk, { melee: true, bleed: 0 }); // 1.32.1 鐵皮護臂
    }
  }
  if (e.bite.t >= a.windup + a.recover) e.bite = null;
}

const standing = (q) => q && q.kind === 'player' && !q.dead && !q.result && !q.downed;
// 1.15.0 使用者：火車模式的窗戶還有木板（鐵網、鋼板也是）：窗外的殭屍抓不到窗內的人（人隔著窗戶砍得到殭屍）
export function boardedTrain(world, w) {
  return Boolean(world.zm?.train && w) && boardsAt(world.map.getBlock(w.x, w.y)) > 0;
}

function playerAtWindow(world, e) {
  for (const q of world.players) {
    if (!standing(q) || Math.hypot(q.x - e.x, q.y - e.y) > SWIPE_REACH) continue;
    if (lineClear(world.map, REACH_BLOCK, e.x, e.y, q.x, q.y)) return q;
  }
  return null;
}

// 1.49.0 試玩：拆窗戶站的地方。w.ax 離牆只有 0.42 格，身體比這個大的（臃腫屍、坦克屍、巨屍、屠夫、所有的 Boss）站不到，
//   之前永遠在窗外不拆（火車模式 14 扇窗全部；殭屍模式要走很久，有的窗戶卡到被拿掉）：照身體半徑往外移
function standAt(w, e) {
  const k = Math.max(0, (e.radius ?? 0) - 0.38);
  return k > 0 ? { x: w.ax + w.dx * k, y: w.ay + w.dy * k } : { x: w.ax, y: w.ay };
}

// 這扇窗前面最靠近窗戶的那一隻（只有牠在拆，其他的排隊）
function frontOf(world, e, w) {
  const de = Math.hypot(e.x - w.ax, e.y - w.ay);
  for (const o of world.entities) {
    if (o === e || !o.horde || o.dead || o.despawn || o.win !== w.i || (o.zstate !== 'tear' && o.zstate !== 'climb')) continue;
    if (o.zstate === 'climb') return false;
    const d = Math.hypot(o.x - w.ax, o.y - w.ay);
    if (d < de || (d === de && o.id < e.id)) return false;
  }
  return true;
}

// 1.32.1 最近的、落地還在響的噪音罐（窗外的殭屍：LURE_NEAR 格內）；1.47.0 誘餌喇叭正在響的那一點（TLURE.near 格內）
const LURE_NEAR = 12;
function lureNear(world, e) {
  let best = null;
  let bd = LURE_NEAR;
  for (const g of world.throwables) {
    if (!g.landed || g.done || !THROWABLES[g.item]?.lure) continue;
    const d = Math.hypot(g.x - e.x, g.y - e.y);
    if (d < bd) {
      bd = d;
      best = g;
    }
  }
  const side = Math.sign(world.zm.windows[e.win]?.dy ?? 0);
  for (const L of world.zm.train?.lures ?? []) {
    if (L.sy && side !== L.sy) continue; // 1.48.1 審查：北邊的誘餌只引北邊的窗（車頭前面的：都可以）
    const d = Math.hypot(L.x - e.x, L.y - e.y);
    if (d < TLURE.near && (!best || d < bd)) {
      bd = d;
      best = L;
    }
  }
  return best;
}

// 1.47.0 誘餌喇叭：每 TLURE.every 秒響 on 秒；響的時候把車外 dist 格的那一點變成誘餌（窗外的殭屍跑過去，見 lureNear），每秒一聲（看不到的殭屍也過來）
//   北邊、南邊挑那一點附近窗外的殭屍多的那一邊（一樣多：輪流）；車頭前面的：再往前。那一點是牆、房子：往回找空地
function updateLure(world, k, dt) {
  const T = world.zm.train;
  if (T.loot && !T.loot.horde) return; // 1.48.1 審查：搜刮的時候不響（屍潮來了才響）
  k.lureT = (k.lureT ?? TLURE.every - TLURE.first) + dt;
  const L = (T.lures ?? []).find((q) => q.id === k.id);
  if (L) {
    if (world.time >= (L.beep ?? 0)) {
      L.beep = world.time + 1;
      emitNoise(world, L.x, L.y, TLURE.noise, 'alarm', -1);
    }
    return;
  }
  if (k.lureT < TLURE.every) return;
  k.lureT = 0;
  const front = turretSpots(layOf(world))[k.slot ?? 0]?.front;
  const sides = front ? [[1, 0]] : [[0, -1], [0, 1]];
  let pick = null;
  let pn = -1;
  sides.forEach(([sx, sy], i) => {
    let at = null;
    for (let d = TLURE.dist; d >= 3 && !at; d--) {
      const x = k.x + sx * d;
      const y = k.y + sy * d;
      if (!world.map.isSolid(Math.floor(x), Math.floor(y))) at = { x, y };
    }
    if (!at) return;
    const n = world.entities.filter((e) => e.horde && !e.dead && !e.despawn && !e.zboss && (e.zstate === 'out' || e.zstate === 'tear') && (sy === 0 || Math.sign(world.zm.windows[e.win]?.dy ?? 0) === sy) && Math.hypot(e.x - at.x, e.y - at.y) < TLURE.near).length + (i === (k.lureSide ?? 0) ? 0.5 : 0); // 一樣多：輪到的那一邊（1.48.1 審查：只算這一邊的窗）
    if (n > pn) {
      pn = n;
      pick = { ...at, side: i, sy };
    }
  });
  if (!pick) return;
  k.lureSide = sides.length > 1 ? 1 - pick.side : 0; // 下次一樣多的時候換另一邊
  (T.lures ??= []).push({ id: k.id, x: pick.x, y: pick.y, sy: pick.sy, until: world.time + TLURE.on, beep: world.time + 1 });
  emitNoise(world, pick.x, pick.y, TLURE.noise, 'alarm', -1);
  world.events.push({ type: 'tlure', x: pick.x, y: pick.y, t: TLURE.on, hx: k.x, hy: k.y });
}

// 最近的、已經落地還沒爆的誘餌娃娃（25 格內）
function decoyNear(world, e) {
  let best = null;
  let bd = 25;
  for (const g of world.throwables) {
    if (g.kind !== 'decoy' || !g.landed || g.done) continue;
    const d = Math.hypot(g.x - e.x, g.y - e.y);
    if (d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}

function nearestStanding(world, e) {
  let best = null;
  let bd = Infinity;
  const outside = e.hunt && !e.zboss && (world.zm.train?.loot || world.zm.train?.exit) && !inTrain(e, world); // 0.84 審查：搜刮站追人的殭屍只追車外的人（追車上的人會卡在車外、或開門進來）；1.12.0 精英站、終點站也是（Boss 會開門，誰都追）
  for (const q of world.players) {
    if (!standing(q) || (outside && inTrain(q, world))) continue;
    const d = Math.hypot(q.x - e.x, q.y - e.y);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

export function walkTo(world, e, x, y, dt) {
  if (walkableLine(world.map, e.x, e.y, x, y, e.radius)) {
    const dx = x - e.x;
    const dy = y - e.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return;
    turnToward(e, Math.atan2(dy, dx), e.turnRate * dt);
    const step = Math.min(len, e.speed * dt * FLOOR_INFO[world.map.getFloor(Math.floor(e.x), Math.floor(e.y))].speedMul); // 1.42.0 淺水（漲潮）走得慢（跟 followPath 一樣）
    moveCircle(world.map, e, (dx / len) * step, (dy / len) * step, e.radius);
    e.path = null;
    e.goal = null;
    return;
  }
  if (!e.goal || Math.hypot(e.goal.x - x, e.goal.y - y) > 0.5) {
    e.goal = { x, y };
    e.path = null;
    e.repathT = 0;
  }
  followPath(world, e, e.speed, dt, true);
}

// 平常的低吼（聽得到就知道窗外有）
function groan(world, e, dt) {
  e.groanT -= dt;
  if (e.groanT > 0) return;
  e.groanT = world.zm.rng.range(4, 9);
  emitNoise(world, e.x, e.y, 10, 'groan', e.id);
}

// 卡住了（很久沒有前進，附近也沒有人）：拿掉，這一回合再出一隻。Boss 不拿掉：換到別的空地（離大家 6 格以上）
function stuckCheck(world, e) {
  if (Math.hypot(e.x - e.prog.x, e.y - e.prog.y) > 2 || e.zstate === 'tear' || world.players.some((q) => standing(q) && Math.hypot(q.x - e.x, q.y - e.y) < 5)) {
    e.prog = { x: e.x, y: e.y, t: world.time };
    return;
  }
  if (world.time - e.prog.t < ZM.stuck) return;
  if (e.zboss || e.ot) { // 加班回合的同事也是：每個人只出場一次，不能拿掉
    const w = world.zm.train && !inTrain(e, world) ? world.zm.windows[e.win] : null; // 0.83 火車模式：在外面卡住的 Boss 放到窗外（接著拆窗戶）；1.13.1 審查：下車追人的 Boss（zstate 'in'）也是在外面
    const s = w ? standAt(w, e) : openSpot(world, 6); // 1.49.0 照體型往外站（不然大隻的卡進車廂的牆）
    if (s) Object.assign(e, { x: s.x, y: s.y, px: s.x, py: s.y, path: null, goal: null, charge: null, spitW: null }, w ? { zstate: 'out', hunt: false, tearT: 0 } : {});
    e.prog = { x: e.x, y: e.y, t: world.time };
    return;
  }
  e.despawn = true;
  world.zm.toSpawn++;
}

// ---------- 跳屍、纏人屍 ----------

// 跳屍：幾格外、中間沒有東西擋，就先蹲低（看得到），再朝你直線撲過去（牆擋得住）；撲中就咬。回傳 true：這一步在跳（不走路）
function leap(world, e, def, t, dt) {
  const j = e.leapS;
  const L = j?.L ?? (e.ot ? otLeap(e, def) : def.leap); // 加班回合的 Maran：照節奏換跳法
  if (j) {
    j.t += dt;
    if (j.phase === 'windup') {
      const tgt = world.byId.get(j.id);
      if (standing(tgt) && j.t < L.windup * 0.7) turnToward(e, Math.atan2(tgt.y - e.y, tgt.x - e.x), e.turnRate * 2 * dt);
      e.moveSpeed = 0;
      if (j.t >= L.windup) Object.assign(j, { phase: 'air', t: 0, dx: Math.cos(e.angle), dy: Math.sin(e.angle) });
      return true;
    }
    if (j.phase === 'air') {
      const step = Math.min(j.left, L.speed * dt);
      const ox = e.x;
      const oy = e.y;
      moveCircle(world.map, e, j.dx * step, j.dy * step, e.radius);
      const moved = Math.hypot(e.x - ox, e.y - oy);
      j.left -= step;
      e.moveSpeed = moved / dt;
      const hit = world.players.find((q) => standing(q) && Math.hypot(q.x - e.x, q.y - e.y) <= e.radius + q.radius + L.reach * 0.5);
      if (hit || j.left <= 1e-3 || moved < step * 0.4) {
        world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: Boolean(hit) });
        if (hit) dealDamage(world, hit, L.damage, e, (LEAP_DEFS[L.name] ??= { name: L.name, rarity: 'common' }), { melee: true, bleed: 0 });
        Object.assign(j, { phase: 'land', t: 0 });
        if (e.ot) otLanded(world, e);
      }
      return true;
    }
    // 落地：愣一下才能再動
    e.moveSpeed = 0;
    if (j.t >= 0.6) {
      e.leapS = null;
      e.leapReady = world.time + L.cooldown;
    }
    return true;
  }
  if (!t || e.bite || e.tbite || world.time < (e.leapReady ?? 0)) return false;
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  if (d < L.min || d > L.max || !walkableLine(world.map, e.x, e.y, t.x, t.y, e.radius)) return false;
  e.leapS = { phase: 'windup', t: 0, id: t.id, left: Math.min(L.max + 0.5, d + 0.6), L };
  e.path = null;
  e.goal = null;
  if (e.ot) otLeapStart(world, e);
  world.events.push({ type: 'zleap', id: e.id, x: e.x, y: e.y });
  return true;
}

// 纏人屍：貼到人旁邊就撲上去（有一小段準備動作，看得到、躲得掉），抓住了就不放。
// 旁邊要有別的隊友站著（能來救）才抓，不然只是一般的咬。回傳 true：這一步在抓（不走路）
function grab(world, e, def, t, dt) {
  const G = def.grab;
  if (e.grabW) {
    e.grabW.t += dt;
    const tgt = world.byId.get(e.grabW.id);
    if (standing(tgt) && e.grabW.t < G.windup * 0.6) turnToward(e, Math.atan2(tgt.y - e.y, tgt.x - e.x), e.turnRate * dt);
    e.moveSpeed = 0;
    if (e.grabW.t < G.windup) return true;
    e.grabW = null;
    const ok = standing(tgt) && !tgt.pinned && !tgt.hooked && helpers(world, tgt) && Math.hypot(tgt.x - e.x, tgt.y - e.y) <= e.radius + tgt.radius + G.reach + 0.2 && lineClear(world.map, REACH_BLOCK, e.x, e.y, tgt.x, tgt.y);
    if (!ok) {
      e.grabReady = world.time + 1.2;
      world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: false });
      return true;
    }
    e.grab = { id: tgt.id };
    e.grabTick = 0;
    tgt.pinned = { by: e.id };
    tgt.sprinting = false;
    tgt.swing = null;
    tmCancel(tgt);
    tgt.reviving = null;
    world.events.push({ type: 'zgrab', id: tgt.id, by: e.id, x: tgt.x, y: tgt.y });
    return true;
  }
  if (!t || e.bite || e.tbite || t.pinned || t.hooked || world.time < (e.grabReady ?? 0) || !helpers(world, t)) return false;
  if (Math.hypot(t.x - e.x, t.y - e.y) > e.radius + t.radius + G.reach || !lineClear(world.map, REACH_BLOCK, e.x, e.y, t.x, t.y)) return false;
  e.grabW = { t: 0, id: t.id };
  e.path = null;
  e.goal = null;
  world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
  return true;
}

// 隱形屍：現在看不看得見（被打到之後一下子、撲咬的時候、爬窗戶的時候現形）
function cloaked(world, e, def) {
  if (e.bite || e.tbite || e.zstate === 'climb' || e.lampUntil > world.time) return false; // 1.27.0 探照燈照到：現形
  return !((e.lastHitTime ?? -1) >= 0 && world.time - e.lastHitTime < def.cloak.reveal);
}

// 勾人屍：幾格外、中間沒有東西擋，就舉手（地上一條紅線）準備丟鉤子；鉤子直直飛出去，勾到人就把他拉過來，拉到身邊咬一口。
// 回傳 true：這一步在勾（不走路）
function hook(world, e, def, t, dt) {
  const H = def.hook;
  const k = e.hook;
  if (k) {
    k.t += dt;
    e.moveSpeed = 0;
    if (k.phase === 'windup') {
      const tgt = world.byId.get(k.id);
      if (standing(tgt) && k.t < H.windup * 0.7) turnToward(e, Math.atan2(tgt.y - e.y, tgt.x - e.x), e.turnRate * 2 * dt);
      if (k.t >= H.windup) {
        Object.assign(k, { phase: 'fly', t: 0, x: e.x, y: e.y, dx: Math.cos(e.angle), dy: Math.sin(e.angle), left: H.max + 0.5 });
        world.events.push({ type: 'zhookFly', id: e.id, x: e.x, y: e.y });
      }
      return true;
    }
    if (k.phase === 'fly') {
      const step = Math.min(k.left, H.speed * dt);
      const nx = k.x + k.dx * step;
      const ny = k.y + k.dy * step;
      const blocked = !lineClear(world.map, REACH_BLOCK, k.x, k.y, nx, ny);
      const hit = blocked ? null : world.players.find((q) => standing(q) && !q.hooked && !q.pinned && segDist(q.x, q.y, k.x, k.y, nx, ny) <= q.radius + 0.25);
      if (!blocked) {
        k.x = nx;
        k.y = ny;
      }
      k.left -= step;
      if (hit) {
        Object.assign(k, { phase: 'pull', t: 0, id: hit.id, hp0: e.hp, stuck: 0 });
        hit.hooked = { by: e.id };
        hit.sprinting = false; // 正在扶人：player.js 下一步會停下來（隊友的進度也會歸零）
        hit.zrepairT = 0;
        world.events.push({ type: 'zhook', id: hit.id, by: e.id, x: hit.x, y: hit.y });
      } else if (blocked || k.left <= 1e-3) {
        // 沒勾到：收回來（打到牆會「鏘」一聲）
        if (blocked) world.events.push({ type: 'bulletEnd', x: k.x, y: k.y, hit: 'wall' });
        e.hook = null;
        e.hookReady = world.time + H.cooldown * 0.5;
      }
      return true;
    }
    // 拉：被拉的人不能走（player.js），一直往牠這邊拉
    const tgt = world.byId.get(k.id);
    if (!standing(tgt) || tgt.hooked?.by !== e.id) {
      releaseHook(world, e, def);
      return true;
    }
    const d = Math.hypot(tgt.x - e.x, tgt.y - e.y);
    const reach = e.radius + tgt.radius + 0.25;
    if (e.hp <= k.hp0 - e.maxHp * H.breakHp || k.t > H.maxPull || (k.stuck ?? 0) > 0.4 || !lineClear(world.map, REACH_BLOCK, e.x, e.y, tgt.x, tgt.y)) {
      // 被打痛了、拉太久、被拉的人卡在牆角、中間被擋住：鬆開
      releaseHook(world, e, def);
      return true;
    }
    turnToward(e, Math.atan2(tgt.y - e.y, tgt.x - e.x), e.turnRate * 2 * dt);
    if (d <= reach + 0.05) {
      // 拉到身邊了：咬一口，放開
      world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: true });
      dealDamage(world, tgt, H.damage * armMul(world, tgt), e, (HOOK_DEFS[e.type] ??= { name: H.name, rarity: 'common' }), { melee: true, bleed: 0 });
      releaseHook(world, e, def);
      return true;
    }
    const step = Math.min(d - reach, H.pull * dt);
    const bx = tgt.x;
    const by = tgt.y;
    moveCircle(world.map, tgt, ((e.x - tgt.x) / d) * step, ((e.y - tgt.y) / d) * step, tgt.radius);
    k.stuck = Math.hypot(tgt.x - bx, tgt.y - by) < step * 0.3 ? (k.stuck ?? 0) + dt : 0;
    return true;
  }
  if (!t || e.bite || e.tbite || t.hooked || t.pinned || world.time < (e.hookReady ?? 0)) return false;
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  if (d < H.min || d > H.max || !lineClear(world.map, REACH_BLOCK, e.x, e.y, t.x, t.y)) return false;
  e.hook = { phase: 'windup', t: 0, id: t.id };
  e.path = null;
  e.goal = null;
  world.events.push({ type: 'zhookW', id: e.id, x: e.x, y: e.y });
  return true;
}

// 收回鉤子（勾著人的話放開他）
export function releaseHook(world, e, def) {
  const k = e.hook;
  const t = k && k.phase === 'pull' ? world.byId.get(k.id) : null;
  if (t && t.hooked?.by === e.id) t.hooked = null;
  e.hook = null;
  e.hookReady = world.time + def.hook.cooldown;
}

// 他被哪一隻勾人屍勾著（沒有：null）
export function hooking(world, p) {
  const g = p.hooked ? world.byId.get(p.hooked.by) : null;
  return g && !g.dead && !g.despawn && g.hook?.phase === 'pull' && g.hook.id === p.id ? g : null;
}

// 點到線段的距離
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const u = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + dx * u), py - (ay + dy * u));
}

// 除了他，還有別的隊友站著（能來救他）
function helpers(world, t) {
  return world.players.some((q) => q !== t && standing(q));
}

// 他被哪一隻纏人屍抓著（沒有：null）
function grabbing(world, p) {
  const g = p.pinned ? world.byId.get(p.pinned.by) : null;
  return g && !g.dead && !g.despawn && g.grab?.id === p.id ? g : null;
}

// 抓住了：貼在他身上，每 0.5 秒扣一次血。他倒地、死掉、被推開（重屍），或牠死掉，才放開
function holdGrab(world, e, def, dt) {
  const G = def.grab;
  const t = world.byId.get(e.grab.id);
  e.moveSpeed = 0;
  if (!standing(t) || t.pinned?.by !== e.id || Math.hypot(t.x - e.x, t.y - e.y) > e.radius + t.radius + 1) return releaseGrab(world, e, def);
  turnToward(e, Math.atan2(t.y - e.y, t.x - e.x), e.turnRate * dt);
  e.grabTick += dt;
  if (e.grabTick < 0.5) return;
  e.grabTick -= 0.5;
  dealDamage(world, t, G.dps * 0.5 * armMul(world, t), e, (GRAB_DEFS[e.type] ??= { name: G.name, rarity: 'common' }), { melee: true, bleed: 0 });
}

// 放開抓著的人
export function releaseGrab(world, e, def) {
  const t = world.byId.get(e.grab.id);
  if (t && t.pinned?.by === e.id) t.pinned = null;
  e.grab = null;
  e.grabReady = world.time + def.grab.cooldown;
}

// ---------- 機槍塔 ----------

// 按 B：把身上的機槍塔放在面前；沒帶著的時候，站在自己的機槍塔旁邊按 B 收回來（壞掉的不行，要先修）
export function placeTurret(world, p) {
  const zm = world.zm;
  if (!zm || zm.over || !standing(p) || zm.train) return; // 火車模式：砲塔蓋在平車上（不能拿著走）
  if (!((p.zturret ?? 0) > 0)) {
    const mine = ownTurretNear(world, p);
    if (!mine) return notice(world, p, '沒有機槍塔（車庫院子的機槍塔箱、停屍間的火焰塔箱買）');
    const name = TNAME[mine.kind ?? 'mg'];
    if (mine.broken) return notice(world, p, `${name}壞了：按 E 修理（${mine.kind === 'flame' ? FLAME_FIX : TURRET_FIX} 分）`);
    removeTurret(world, mine);
    p.zturret = mine.kind === 'flame' ? 2 : 1;
    p.zturretHp = mine.hp; // 血不會因為收起來就回滿
    p.zturretFuel = mine.fuel ?? FLAME.fuel; // 燃料也一樣
    p.zturretLv = turretLevel(mine); // 等級也一樣
    return notice(world, p, `收回${name}：按 B 放在面前`);
  }
  const kind = carried(p);
  const x = p.x + Math.cos(p.angle) * 0.9;
  const y = p.y + Math.sin(p.angle) * 0.9;
  if (world.map.isSolid(Math.floor(x), Math.floor(y)) || !lineClear(world.map, REACH_BLOCK, p.x, p.y, x, y)) return notice(world, p, '這裡放不下');
  if (zm.turrets.some((k) => (k.owner !== p.id || (k.kind ?? 'mg') !== kind) && Math.hypot(k.x - x, k.y - y) < 0.9)) return notice(world, p, '離別的塔太近了');
  for (const k of zm.turrets.filter((k) => k.owner === p.id && (k.kind ?? 'mg') === kind)) removeTurret(world, k);
  const max = kind === 'flame' ? FLAME.hp : TURRET.hp;
  const hp = Math.max(1, Math.min(max, p.zturretHp ?? max));
  const k = { id: zm.turretSeq++, owner: p.id, kind, x, y, angle: p.angle, hp, broken: false, cd: 0.6, hitT: -1, level: turretLevel({ level: p.zturretLv }) };
  if (kind === 'flame') Object.assign(k, { fuel: Math.max(0, Math.min(FLAME.fuel, p.zturretFuel ?? FLAME.fuel)), tickT: 0, firing: false });
  zm.turrets.push(k);
  p.zturret = 0;
  p.zturretHp = null;
  p.zturretFuel = null;
  p.zturretLv = null;
  world.events.push({ type: 'zturret', id: p.id, x, y, flame: kind === 'flame' });
}

// 身上帶的是哪一種（p.zturret：1 機槍塔、2 火焰塔）
function carried(p) {
  return p.zturret === 2 ? 'flame' : 'mg';
}

// 站在旁邊的、自己的機槍塔（B 收回用；畫面的提示也用）
export function ownTurretNear(world, p) {
  let best = null;
  let bd = Infinity;
  for (const k of world.zm?.turrets ?? []) {
    if (k.owner !== p.id) continue;
    const d = Math.hypot(k.x - p.x, k.y - p.y) + (k.broken ? 100 : 0); // 沒壞的優先（壞的只拿來提示要修）
    if (d <= TURRET.pick + (k.broken ? 100 : 0) && d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

// 火焰塔燃料剩幾成（0～100，連線送的也是這個）；FUEL_ASK 以下才問要不要加（剛用一點點就加很浪費）
export function fuelPct(k) {
  return Math.round((Math.max(0, k.fuel ?? 0) / FLAME.fuel) * 100);
}
export const FUEL_ASK = 90;

function removeTurret(world, k) {
  const zm = world.zm;
  zm.turrets.splice(zm.turrets.indexOf(k), 1);
  world.events.push({ type: 'zturretEnd', x: k.x, y: k.y });
}

// 機槍塔被殭屍打（爆屍炸到也算）：血扣光就壞掉（不會動，等人來修）
export function hurtTurret(world, k, dmg) {
  if (k.broken || !(dmg > 0)) return;
  if (k.train && turretLevel(k) >= TURRET_MAX_LV) dmg *= TSHIELD.mul; // 1.46.0 Lv5 裝甲護盾
  k.hp = Math.max(0, k.hp - dmg);
  if (world.time - (k.hitT ?? -1) > 0.2) {
    world.events.push({ type: 'zturretHit', x: k.x, y: k.y }); // 火花、敲到鐵的聲音（同一座一下子被很多隻打，每 0.2 秒最多一次）
    k.hitT = world.time;
  }
  if (k.hp > 0) return;
  k.broken = true;
  k.cd = 0;
  k.firing = false;
  world.events.push({ type: 'zturretBreak', id: k.owner, x: k.x, y: k.y, flame: k.kind === 'flame', ...(k.train ? { train: true } : {}) });
}

// 按 E 修理壞掉的機槍塔（誰修都可以，機槍塔還是放的人的）
function fixTurret(world, p, id) {
  const zm = world.zm;
  const k = zm.turrets.find((q) => q.id === id);
  if (!k || !k.broken) return;
  const price = k.kind === 'flame' ? FLAME_FIX : TURRET_FIX;
  if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
  addPoints(world, p, -price);
  Object.assign(k, { broken: false, hp: turretMaxHp(k), cd: 0.6 });
  world.events.push({ type: 'zturretFix', id: p.id, x: k.x, y: k.y });
}

// 按 E 幫火焰塔加滿燃料（誰加都可以；壞掉的要先修）
function refuel(world, p, id) {
  const k = world.zm.turrets.find((q) => q.id === id);
  if (!k || k.kind !== 'flame' || k.broken || fuelPct(k) > FUEL_ASK) return;
  if (p.pts < FLAME_FUEL) return notice(world, p, `分數不夠（要 ${FLAME_FUEL}）`);
  addPoints(world, p, -FLAME_FUEL);
  k.fuel = FLAME.fuel;
  world.events.push({ type: 'zturretFix', id: p.id, x: k.x, y: k.y, fuel: true });
}

// 按 E 升級（誰升都可以，還是放的人的）：壞掉的要先修
function upgradeTurret(world, p, id) {
  const k = world.zm.turrets.find((q) => q.id === id);
  if (!k || k.broken || turretLevel(k) >= TURRET_MAX_LV) return;
  const price = upgradePrice(k);
  if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
  addPoints(world, p, -price);
  k.level = turretLevel(k) + 1;
  world.events.push({ type: 'zturretUp', id: p.id, x: k.x, y: k.y, level: k.level, flame: k.kind === 'flame' });
}

// 每一座：放的人離開了就收掉；壞掉的不會動；轉向最近的、看得到的殭屍，對準了就開槍（轉速、射速照等級）
function updateTurrets(world, dt) {
  const zm = world.zm;
  if (zm.train?.mortars?.length) tickMortars(world, dt); // 1.44.0 迫擊砲打出去還在飛的砲彈（砲塔壞了照樣落地）
  if (zm.train?.lures?.length) zm.train.lures = zm.train.lures.filter((L) => L.until > world.time && zm.turrets.some((k) => k.id === L.id && !k.broken && !k.off)); // 1.47.0 誘餌喇叭：響完了、關掉了、壞了
  for (const k of zm.turrets.slice()) {
    const owner = world.byId.get(k.owner);
    if (!k.train && (!owner || owner.kind !== 'player' || owner.result)) {
      removeTurret(world, k);
      continue;
    }
    if (k.broken) continue;
    if (k.train) trainTurretAuto(world, k); // 1.15.0 使用者：Lv5 的砲塔打完一箱自己裝下一箱
    if (k.train && k.kind === 'manual') { // 1.45.0 手動機槍座：有人坐著才打（瞄準、左鍵照那個人的：trainbuild.js 的 manTick）
      manualTurret(world, k, dt);
      continue;
    }
    if (k.train && (TGUN_KINDS.includes(k.kind) || TSHELL_KINDS.includes(k.kind)) && !(k.ammo > 0)) continue; // 1.43.0 重機槍塔、狙擊塔也用砲塔子彈；1.44.0 榴彈塔、迫擊砲看砲彈 // 0.80 火車模式的砲塔：沒子彈就不打（砲塔彈藥箱另外裝）；1.26.0 火焰塔看燃料；1.27.0 探照燈不用子彈
    if (k.train && k.off) {
      k.firing = false; // 1.27.1 審查：噴到一半被關掉的火焰塔不要一直畫噴火
      continue; // 1.12.0 關掉了（B）：不開火
    }
    if (k.kind === 'lure') { // 1.47.0 誘餌喇叭
      updateLure(world, k, dt);
      continue;
    }
    if (k.kind === 'rack') continue; // 1.47.0 彈藥架：旁邊的砲塔自己裝（trainbuild.js 的 rackNear）
    if (k.kind === 'lamp') { // 1.27.0 探照燈（B 關掉的時候不亮：上面的 off 已經跳過）
      updateSearchlight(world, k, dt);
      continue;
    }
    if (k.kind === 'flame') {
      updateFlame(world, k, owner, dt);
      continue;
    }
    if (k.train && TSHELL_KINDS.includes(k.kind)) { // 1.44.0 榴彈塔、迫擊砲
      updateShellTurret(world, k, dt);
      continue;
    }
    k.cd -= dt;
    const shot = k.kind === 'shot'; // 1.26.0 火車模式的霰彈塔：近、範圍大
    const G = k.train ? TGUNS[k.kind] : null; // 1.43.0 重機槍塔、狙擊塔
    let best = null;
    let bd = G ? G.range : shot ? TSHOT.range : TURRET.range;
    let bt = -1; // 1.43.0 狙擊塔：先打最硬的（血的上限最多的；一樣硬打最近的）
    const aim = k.train ? k.aim ?? 'auto' : 'auto'; // 1.46.0 攻擊目標（B）
    const tough = aim === 'tough' || (aim === 'auto' && G?.tough);
    const win = aim === 'window' && world.entities.some((e) => atWindowFoe(e) && Math.hypot(e.x - k.x, e.y - k.y) < bd && lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)); // 先打窗邊的（沒有：照自動）
    for (const e of world.entities) {
      if (!(e.horde || e.traid) || e.dead || e.despawn || (e.horde && unaware(e))) continue; // 0.91 審查：還沒發現人的殭屍（看不到、聽聲音的）不打；1.19.0 人類敵人也打
      if (win && !atWindowFoe(e)) continue;
      const d = Math.hypot(e.x - k.x, e.y - k.y);
      if (tough) {
        const hard = (e.zboss || e.ot ? 1e6 : 0) + (e.maxHp ?? e.hp ?? 0);
        if (d < (G?.range ?? (shot ? TSHOT.range : TURRET.range)) && (hard > bt || (hard === bt && d < bd)) && lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)) {
          bt = hard;
          bd = d;
          best = e;
        }
        continue;
      }
      if (d < bd && lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)) {
        bd = d;
        best = e;
      }
    }
    if (!best) continue;
    const L = turretLv(k);
    const want = Math.atan2(best.y - k.y, best.x - k.x);
    const diff = angleDiff(want, k.angle);
    const step = TURRET.turn * L.turn * (G?.turn ?? 1) * dt;
    k.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
    if (k.cd > 0 || Math.abs(angleDiff(want, k.angle)) > (G ? Math.min(0.12, 0.5 / Math.max(1, bd)) : 0.12)) continue; // 1.43.0 射得遠的：對得準一點才開槍
    k.cd = 60 / ((G ? G.rpm : shot ? TSHOT.rpm : TURRET.rpm) * L.rate * (tspecOf(world, k) === 'rapid' ? TSPEC.rapid.rate : 1)); // 1.33.0 專精：速射
    if (G) fireGunT(world, k, G);
    else if (shot) fireShot(world, k);
    else fireTurret(world, k, owner);
  }
}

// 火焰塔：轉向最近的、看得到的殭屍（range 格內），對準了就噴火（用燃料）；每 tick 秒燒扇形裡的每一隻
function updateFlame(world, k, owner, dt) {
  const F = FLAME;
  const zm = world.zm;
  k.firing = false;
  if (!(k.fuel > 0)) return;
  // 瞄準：最近的小怪（燒得到的先，防火屍排後面）；沒有小怪才瞄最近的 Boss
  const near = [null, null, null]; // 燒得到的小怪、防火屍、Boss
  const nd = [F.range, F.range, F.range];
  for (const e of world.entities) {
    if (!(e.horde || e.traid) || e.dead || e.despawn || (e.horde && unaware(e))) continue; // 0.91 審查：還沒發現人的殭屍不打；1.19.0 人類敵人也燒
    const d = Math.hypot(e.x - k.x, e.y - k.y);
    const c = k.aim === 'window' && !atWindowFoe(e) ? 2 : k.aim === 'tough' && (e.zboss || e.ot) ? 0 : e.zboss || e.ot ? 2 : e.fireImmune ? 1 : 0; // 1.46.0 攻擊目標：先打窗邊的、先打硬的
    if (d >= nd[c] || !lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)) continue;
    nd[c] = d;
    near[c] = e;
  }
  const best = near[0] ?? near[1] ?? near[2];
  if (!best) return;
  const L = turretLv(k);
  const want = Math.atan2(best.y - k.y, best.x - k.x);
  const diff = angleDiff(want, k.angle);
  const step = F.turn * L.turn * dt;
  k.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
  if (Math.abs(angleDiff(want, k.angle)) > F.aim) return;
  k.firing = true;
  k.fuel = Math.max(0, k.fuel - dt * (k.mod === 'eco' ? TMOD.eco.fuel : 1)); // 1.46.0 省彈改裝：燃料用得少
  if (k.fuel <= 0) world.events.push({ type: 'zfuelOut', id: k.owner, x: k.x, y: k.y });
  if (world.time - (k.sndT ?? -1) > 0.3) {
    k.sndT = world.time;
    world.events.push({ type: 'zflame', x: k.x, y: k.y, angle: k.angle }); // 噴火的聲音
  }
  if (zm.sp === 'silent' && world.time - (k.noiseT ?? -1) > 0.5) {
    k.noiseT = world.time; // 靜音回合：殭屍聽得到
    emitNoise(world, k.x, k.y, 30, 'gun', owner?.id ?? -1).turret = true;
  }
  k.tickT = (k.tickT ?? 0) - dt;
  if (k.tickT > 0) return;
  k.tickT = F.tick / L.rate;
  const base = hordeHp(world);
  const src = { id: owner?.id ?? -1, kind: 'player', name: owner?.name ?? '火焰塔', x: k.x, y: k.y, turret: true }; // 1.26.0 火車模式的火焰塔（大家的）：沒有放的人
  const half = (F.cone * Math.PI) / 180;
  for (const e of world.entities.slice()) {
    if (!(e.horde || e.traid) || e.dead || e.despawn) continue; // 1.27.1 審查：人類敵人也燒得到（之前瞄準他們、用燃料，卻燒不到）
    const d = Math.hypot(e.x - k.x, e.y - k.y);
    if (d > F.range + (e.radius ?? 0.3)) continue;
    if (d > 0.5 && Math.abs(angleDiff(Math.atan2(e.y - k.y, e.x - k.x), k.angle)) > half) continue;
    if (!lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)) continue;
    if (e.fireImmune) {
      dealDamage(world, e, F.immune, src, FLAME_DEF, { fire: true, chip: true, bleed: 0 }); // 焚化爐屍、防火屍：不怕火，一下只扣 1 點（不會著火、不會變慢）
      continue;
    }
    const boss = Boolean(e.zboss || e.ot);
    const mul = (boss ? F.bossMul : 1) * L.dmg; // 等級越高燒得越痛（著火也是）
    dealDamage(world, e, Math.max(F.minDmg, base * F.dmg) * mul, src, FLAME_DEF, { fire: true, bleed: 0 });
    if (e.dead) continue;
    e.burn = { t: F.burn.t, tick: e.burn?.tick ?? 0, item: null, src, dps: Math.max(F.burn.min, base * F.burn.dps) * mul, def: FLAME_DEF }; // 著火（throwables.js 每秒燒一次）
    e.zslowUntil = world.time + F.slow.t;
    e.zslowMul = boss ? F.slow.boss : F.slow.mul; // Boss：變慢得少一點
  }
}

// 機槍塔開一槍：子彈算放的人的（分數、擊殺），但打到殭屍時不會有命中的提示（turret）
function fireTurret(world, k, owner) {
  const zm = world.zm;
  const a = k.angle + zm.rng.range(-0.5, 0.5) * TURRET.spread * (Math.PI / 180);
  if (k.train) {
    // 0.80 火車模式的砲塔（大家的）：用砲塔彈藥
    useAmmo(world, k, 1); // 1.46.0 省彈改裝
  }
  world.bullets.push({
    x: k.x, y: k.y, px: k.x, py: k.y, dx: Math.cos(a), dy: Math.sin(a), speed: TURRET.speed, left: TURRET.range + 2, traveled: 0,
    shooter: owner?.id ?? -1, shooterName: owner?.name ?? '砲塔', shooterKind: 'player', weapon: TURRET.weapon, pen: TURRET.pen, dmgMul: 1, hs: 0.1, pellets: 1,
    dmg: (k.train ? TTURRET.dmg : turretDamage(zm.round)) * turretLv(k).dmg, shot: 0, quiet: false, ox: k.x, oy: k.y, aim: null, pierce: 0, turret: true, bossMul: TURRET.bossMul,
    ...specBullet(world, k), // 1.33.0 專精：穿甲彈、燃燒彈
  });
  world.events.push({ type: 'muzzle', id: -1, weapon: TURRET.weapon, angle: k.angle, sx: k.x, sy: k.y, bow: false, noise: 40, sup: false, x: k.x + Math.cos(k.angle) * 0.5, y: k.y + Math.sin(k.angle) * 0.5 });
  if (zm.sp === 'silent' && world.time - (k.noiseT ?? -1) > 0.5) {
    // 靜音回合：殭屍聽得到機槍塔的槍聲（每 0.5 秒算一次）
    k.noiseT = world.time;
    emitNoise(world, k.x, k.y, 40, 'gun', owner?.id ?? -1).turret = true;
  }
}

// 1.27.0 探照燈：轉向最近的殭屍（沒有就慢慢掃），照到的走得慢、隱形屍現形（e.lampUntil；晚上看得到是畫面的事）
function updateSearchlight(world, k, dt) {
  let best = null;
  const range = TLAMP.range + (layOf(world).cars.some((c) => c.type === 'power') ? CAR_TYPES.power.lamp : 0); // 1.33.0 發電車廂：照得更遠
  let bd = range;
  for (const e of world.entities) {
    if (!(e.horde || e.traid) || e.dead || e.despawn || (e.horde && unaware(e))) continue;
    const d = Math.hypot(e.x - k.x, e.y - k.y);
    if (d < bd && lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)) {
      bd = d;
      best = e;
    }
  }
  if (best) {
    const diff = angleDiff(Math.atan2(best.y - k.y, best.x - k.x), k.angle);
    const step = TLAMP.turn * dt;
    k.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
  } else k.angle += TLAMP.sweep * dt;
  k.angle = Math.atan2(Math.sin(k.angle), Math.cos(k.angle));
  for (const e of world.entities) {
    if (!e.horde || e.dead || e.despawn) continue;
    const d = Math.hypot(e.x - k.x, e.y - k.y);
    if (d > range + (e.radius ?? 0.3)) continue;
    if (d > 0.5 && Math.abs(angleDiff(Math.atan2(e.y - k.y, e.x - k.x), k.angle)) > TLAMP.half) continue;
    if (!lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y)) continue;
    e.lampUntil = world.time + 0.25;
  }
}

// 1.33.0 砲塔 Lv5 的專精改子彈：穿甲彈（傷害 × dmg、打 Boss 不減半、穿得多）、燃燒彈（打到的著火：combat.js 的 hitWithBullet）
function specBullet(world, k, base = null) {
  const sp = tspecOf(world, k);
  if (sp === 'ap') return { dmg: (base ?? TTURRET.dmg * turretLv(k).dmg) * TSPEC.ap.dmg, bossMul: 1, pen: TSPEC.ap.pen };
  if (sp === 'fire') return { ignite: { t: TSPEC.fire.t, dps: TSPEC.fire.dps, boss: TSPEC.fire.boss } };
  return {};
}

// 1.44.0 榴彈塔、迫擊砲：瞄準爆炸範圍裡殭屍最多的地方（Boss 算 3 隻；一樣多打最近的），每 0.25 秒重新找一次
//   榴彈塔：要看得到、太近（arm 格）不打，榴彈直直飛過去（撞到殭屍、牆就爆：throwables.js 的榴彈）
//   迫擊砲：不用看得到（越過牆、房子），min 格內不打；砲彈飛 fly 秒（落點先出現紅圈：事件 tmortar），落點偏一點
function updateShellTurret(world, k, dt) {
  const M = k.kind === 'mortar';
  const S = M ? TMORTAR : TGREN;
  const zm = world.zm;
  k.cd -= dt;
  k.scanT = (k.scanT ?? 0) - dt;
  if (k.scanT <= 0 || (k.tgt && (k.tgt.dead || k.tgt.despawn))) {
    k.scanT = 0.25;
    k.tgt = null;
    const foes = world.entities.filter((e) => (e.horde || e.traid) && !e.dead && !e.despawn && !(e.horde && unaware(e)));
    const aim = k.aim ?? 'auto'; // 1.46.0 攻擊目標：先打硬的（Boss、精英算 10 隻、血多的算多一點）、先打窗邊的（只瞄窗邊的；沒有：照自動）
    const ok = (e) => {
      const d = Math.hypot(e.x - k.x, e.y - k.y);
      return d >= (M ? S.min : S.arm) && d <= S.range && (M || lineClear(world.map, BULLETPROOF, k.x, k.y, e.x, e.y));
    };
    const win = aim === 'window' && foes.some((e) => atWindowFoe(e) && ok(e));
    let bn = 0;
    let bd = Infinity;
    for (const e of foes) {
      const d = Math.hypot(e.x - k.x, e.y - k.y);
      if ((win && !atWindowFoe(e)) || !ok(e)) continue;
      let n = 0;
      for (const o of foes) if (Math.hypot(o.x - e.x, o.y - e.y) <= S.radius) n += o.zboss || o.ot ? (aim === 'tough' ? 10 : 3) : aim === 'tough' ? Math.max(1, (o.maxHp ?? 160) / 160) : 1;
      if (n > bn || (n === bn && d < bd)) {
        bn = n;
        bd = d;
        k.tgt = e;
      }
    }
  }
  const best = k.tgt;
  if (!best) return;
  const L = turretLv(k);
  const want = Math.atan2(best.y - k.y, best.x - k.x);
  const diff = angleDiff(want, k.angle);
  const step = TURRET.turn * L.turn * (S.turn ?? 1) * dt;
  k.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
  if (k.cd > 0 || Math.abs(angleDiff(want, k.angle)) > (M ? 0.3 : 0.08)) return;
  if (!M && world.throwables.length >= MAX_THROWABLES) return; // 地上、空中的東西太多了：等一下
  k.cd = 60 / (S.rpm * L.rate);
  useAmmo(world, k, S.ammo); // 1.46.0 省彈改裝
  const blast = { radius: S.radius, damage: S.dmg * L.dmg, pen: S.pen, noise: S.noise, boss: S.boss };
  const name = TKIND_NAME[k.kind];
  world.events.push({ type: 'muzzle', id: -1, weapon: 'launcher_40', angle: k.angle, sx: k.x, sy: k.y, bow: false, noise: 45, sup: false, x: k.x + Math.cos(k.angle) * 0.6, y: k.y + Math.sin(k.angle) * 0.6 });
  if (M) {
    // 落點：目標附近偏一點（不會落在牆裡：落在牆裡就照目標的位置）
    const a = zm.rng.range(0, Math.PI * 2);
    const r = zm.rng.range(0, S.spread);
    let x = best.x + Math.cos(a) * r;
    let y = best.y + Math.sin(a) * r;
    if (world.map.isSolid(Math.floor(x), Math.floor(y))) {
      x = best.x;
      y = best.y;
    }
    (zm.train.mortars ??= []).push({ x, y, t: S.fly, blast, name });
    world.events.push({ type: 'tmortar', x, y, t: S.fly, r: S.radius });
    return;
  }
  const d = Math.hypot(best.x - k.x, best.y - k.y);
  world.throwables.push({
    id: world.nextThrowId++, shell: true, kind: 'shell', item: 'ammo_40mm', weapon: 'launcher_40', turret: true,
    owner: -1, ownerName: name, ownerKind: 'player',
    x: k.x, y: k.y, px: k.x, py: k.y, dx: Math.cos(k.angle), dy: Math.sin(k.angle),
    left: d + 0.3, traveled: 0, speed: S.speed, arm: S.arm, direct: S.direct * L.dmg, t: 0, fuse: 10, landed: false, ox: k.x, oy: k.y, blast,
  });
}

// 1.46.0 窗戶外面拆木板、正在爬進來的殭屍（攻擊目標「先打窗邊的」）
function atWindowFoe(e) {
  return Boolean(e.horde) && !e.dead && !e.despawn && (e.zstate === 'tear' || e.zstate === 'climb');
}

// 1.45.0 手動機槍座：坐著的人（p.man）的準心：砲塔轉過去（很快），按著左鍵、有子彈就開火；沒人坐：不動
function manualTurret(world, k, dt) {
  const G = TGUNS.manual;
  k.cd -= dt;
  const by = world.players.find((p) => p.man === k.id && !p.dead && !p.downed && !p.result);
  if (!by) {
    k.manFire = false;
    return;
  }
  if (Number.isFinite(k.aimTo)) {
    const diff = angleDiff(k.aimTo, k.angle);
    const step = TURRET.turn * 2 * G.turn * dt;
    k.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
  }
  if (!k.manFire || k.cd > 0) return;
  if (!(k.ammo > 0)) {
    if (world.time - (k.dryT ?? -9) > 1) {
      k.dryT = world.time;
      world.events.push({ type: 'notice', id: by.id, text: '機槍座沒子彈了：下來（B）按 E 裝一箱砲塔彈藥' });
    }
    return;
  }
  k.cd = 60 / (G.rpm * turretLv(k).rate * (tspecOf(world, k) === 'rapid' ? TSPEC.rapid.rate : 1));
  fireGunT(world, k, G);
}

// 1.44.0 迫擊砲的砲彈：時間到了落地爆炸
function tickMortars(world, dt) {
  const T = world.zm.train;
  for (const m of T.mortars) {
    m.t -= dt;
    if (m.t <= 0) turretBlast(world, m.x, m.y, m.blast, m.name);
  }
  T.mortars = T.mortars.filter((m) => m.t > 0);
}

// 1.43.0 重機槍塔、狙擊塔開一槍（火車模式，大家的）：一槍用 G.ammo 發砲塔子彈（剩不夠也打得出去）；打穿 G.pierce 隻
// 1.46.0 開一槍花子彈（省彈改裝：有機率不花）；花完了：tturretDry
function useAmmo(world, k, n) {
  if (k.mod === 'eco' && world.zm.rng.float() < TMOD.eco.save) return;
  k.ammo = Math.max(0, (k.ammo ?? 0) - n);
  if (k.ammo === 0) world.events.push({ type: 'tturretDry', x: k.x, y: k.y });
}

function fireGunT(world, k, G) {
  const zm = world.zm;
  useAmmo(world, k, G.ammo); // 1.46.0 省彈改裝
  const a = k.angle + zm.rng.range(-0.5, 0.5) * G.spread * (Math.PI / 180);
  const dmg = G.dmg * turretLv(k).dmg;
  const sp = specBullet(world, k, dmg); // 1.33.0 專精
  if (sp.pen) sp.pen = Math.max(sp.pen, G.pen);
  if (sp.bossMul) sp.bossMul = Math.max(sp.bossMul, G.boss);
  world.bullets.push({
    x: k.x, y: k.y, px: k.x, py: k.y, dx: Math.cos(a), dy: Math.sin(a), speed: G.speed, left: G.range + 2, traveled: 0,
    shooter: -1, shooterName: TKIND_NAME[k.kind] ?? '砲塔', shooterKind: 'player', weapon: G.weapon, pen: G.pen, dmgMul: 1, hs: 0.1, pellets: 1,
    dmg, shot: 0, quiet: Boolean(G.quiet), ox: k.x, oy: k.y, aim: null, pierce: G.pierce, turret: true, bossMul: G.boss,
    ...(G.bolt ? { tbolt: true } : {}), // 1.45.0 弩砲的箭：停下來的地方七成掉一支（combat.js）
    ...sp,
  });
  world.events.push({ type: 'muzzle', id: -1, weapon: G.weapon, angle: k.angle, sx: k.x, sy: k.y, bow: Boolean(G.bolt), noise: G.quiet ? 4 : 40, sup: Boolean(G.quiet && !G.bolt), x: k.x + Math.cos(k.angle) * 0.7, y: k.y + Math.sin(k.angle) * 0.7 }); // 1.45.0 弩砲、釘槍塔：沒有火光、很小聲
}

// 1.26.0 火車模式的霰彈塔開一槍：一槍 TSHOT.pellets 顆散開（一顆一顆算），用 TSHOT.ammo 發砲塔子彈（剩一發也打得出去）
function fireShot(world, k) {
  const zm = world.zm;
  useAmmo(world, k, TSHOT.ammo); // 1.46.0 省彈改裝
  const spread = (TSHOT.spread * Math.PI) / 180;
  const dmg = TSHOT.dmg * turretLv(k).dmg;
  for (let i = 0; i < TSHOT.pellets; i++) {
    const a = k.angle + ((i + 0.5) / TSHOT.pellets - 0.5) * spread + zm.rng.range(-0.5, 0.5) * (spread / TSHOT.pellets);
    world.bullets.push({
      x: k.x, y: k.y, px: k.x, py: k.y, dx: Math.cos(a), dy: Math.sin(a), speed: TURRET.speed, left: TSHOT.range + 1, traveled: 0,
      shooter: -1, shooterName: '霰彈塔', shooterKind: 'player', weapon: TSHOT.weapon, pen: TURRET.pen, dmgMul: 1, hs: 0.1, pellets: TSHOT.pellets,
      dmg, shot: 0, quiet: false, ox: k.x, oy: k.y, aim: null, pierce: 0, turret: true, bossMul: TURRET.bossMul,
      ...specBullet(world, k, dmg), // 1.33.0 專精
    });
  }
  world.events.push({ type: 'muzzle', id: -1, weapon: TSHOT.weapon, angle: k.angle, sx: k.x, sy: k.y, bow: false, noise: 40, sup: false, x: k.x + Math.cos(k.angle) * 0.5, y: k.y + Math.sin(k.angle) * 0.5 });
}

// 殭屍打機槍塔：機槍塔在 aggro 格內、比最近的人還近，就走過去打它（和咬人一樣有準備動作）。回傳 true：這一步在打機槍塔
function hitTurret(world, e, def, t, dt) {
  const a = def.attack;
  const zm = world.zm;
  if (e.tbite) {
    const k = zm.turrets.find((q) => q.id === e.tbite.id);
    e.tbite.t += dt;
    e.moveSpeed = 0;
    if (k) turnToward(e, Math.atan2(k.y - e.y, k.x - e.x), e.turnRate * dt);
    if (!e.tbite.struck && e.tbite.t >= a.windup) {
      e.tbite.struck = true;
      const hit = k && !k.broken && Math.hypot(k.x - e.x, k.y - e.y) <= e.radius + TURRET.radius + a.reach + 0.15;
      world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: false });
      if (hit) hurtTurret(world, k, e.dmg ?? a.damage);
    }
    if (e.tbite.t >= a.windup + a.recover) e.tbite = null;
    return true;
  }
  if (e.bite || e.charge || !zm.turrets.length) return false;
  const k = turretFor(world, e, t);
  if (!k) return false;
  const bx = e.x;
  const by = e.y;
  if (Math.hypot(k.x - e.x, k.y - e.y) > e.radius + TURRET.radius + a.reach * 0.8) {
    walkTo(world, e, k.x, k.y, dt);
    separate(world, e);
  } else {
    e.tbite = { t: 0, id: k.id, struck: false };
    e.path = null;
    e.goal = null;
    e.prog = { x: e.x, y: e.y, t: world.time }; // 在打機槍塔：不是卡住了
    world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
  }
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  stuckCheck(world, e);
  return true;
}

// ---------- 0.96 火車模式的鍋爐（火車的命） ----------
// 在車上（生活車廂、平車、煤水車的走道、駕駛室）
export function onTrain(e, world) {
  return inTrain(e, world);
}
// 站在鍋爐前面（打得到；0.98 world：加掛了車廂，鍋爐跟著車頭往前移）
export function atBoiler(e, world = null) {
  const L = layOf(world);
  return e.x > L.stand - 0.6 && e.x < L.boiler && e.y > BOILER.y0 && e.y < BOILER.y1 + 1;
}
// 爬進車上的殭屍：aggro 格內有人就先咬人，不然走去打鍋爐（重屍、Boss 一進來就直衝）。回傳 true：這一步處理完了
function hitBoiler(world, e, def, t, dt) {
  const T = world.zm.train;
  const a = def.attack;
  if (e.bbite) {
    e.bbite.t += dt;
    e.moveSpeed = 0;
    turnToward(e, 0, e.turnRate * dt);
    if (!e.bbite.struck && e.bbite.t >= a.windup) {
      e.bbite.struck = true;
      world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: false });
      if (e.bbite.gate) {
        if (atCabDoor(world, e) && cabDoorShut(world)) hurtCabDoor(world, (e.dmg ?? a.damage) * BOILER.dmg); // 1.31.5 打的是安全門
      } else if (atBoiler(e, world)) hurtBoiler(world, (e.dmg ?? a.damage) * BOILER.dmg);
    }
    if (e.bbite.t >= a.windup + a.recover) e.bbite = null;
    return true;
  }
  if (!T || T.run.boiler === undefined || e.bite || e.charge || e.grab || !onTrain(e, world) || e.zstate !== 'in') return false;
  if (e.noBoilerUntil > world.time) return false; // 0.97.1 走不到鍋爐：放棄一陣子（去咬人）
  const rush = BOILER.rush.includes(e.type); // 1.12.0 使用者：Boss 不直衝鍋爐了（擋不住），照人追
  if (e.zboss && bossTarget(world, e)) return false; // 1.12.0 有人打它（forget 秒內）：多遠都追那個人（遠遠打一槍就引得走）
  if (!rush && t && Math.hypot(t.x - e.x, t.y - e.y) <= (e.zboss ? TBOSS.aggro : BOILER.aggro)) return false; // 附近有人：先咬人（Boss：TBOSS.aggro 格內有人就追人）
  const bx = e.x;
  const by = e.y;
  const L = layOf(world);
  // 1.31.5 鍋爐房前面的安全門關著、牠在門外：先打門（門前排好，照編號分上下兩格）
  const gate = cabDoorFront(world, e);
  if (gate) {
    if (!atCabDoor(world, e)) {
      const d = Math.hypot(gate.x - e.x, gate.y - e.y);
      if (!e.bprog || d < e.bprog.d - 0.5) e.bprog = { d, t: world.time };
      else if (world.time - e.bprog.t > 6) {
        e.noBoilerUntil = world.time + 12;
        e.bprog = null;
        return false;
      }
      walkTo(world, e, gate.x, gate.y, dt);
      separate(world, e);
    } else {
      e.bprog = null;
      e.bbite = { t: 0, struck: false, gate: true };
      e.path = null;
      e.goal = null;
      e.prog = { x: e.x, y: e.y, t: world.time }; // 在打門：不是卡住了
      world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
    }
    e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
    stuckCheck(world, e);
    return true;
  }
  if (!atBoiler(e, world)) {
    // 0.97.1 卡住了（6 秒沒有更靠近鍋爐）：放棄 12 秒
    const d = Math.hypot(L.stand - e.x, (BOILER.y0 + BOILER.y1 + 1) / 2 - e.y);
    if (!e.bprog || d < e.bprog.d - 0.5) e.bprog = { d, t: world.time };
    else if (world.time - e.bprog.t > 6) {
      e.noBoilerUntil = world.time + 12;
      e.bprog = null;
      return false;
    }
    walkTo(world, e, L.stand, BOILER.y0 + 0.5 + (Math.abs(e.id) % (BOILER.y1 - BOILER.y0 + 1)), dt); // 排在爐門前面（照編號分開站）
    separate(world, e);
  } else {
    e.bprog = null;
    e.bbite = { t: 0, struck: false };
    e.path = null;
    e.goal = null;
    e.prog = { x: e.x, y: e.y, t: world.time }; // 在打鍋爐：不是卡住了
    world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
  }
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  stuckCheck(world, e);
  return true;
}
// 鍋爐被打：扣血（被打的提示每幾秒一次）；打爛了：這一趟結束
export function hurtBoiler(world, d) {
  const T = world.zm.train;
  if (!T || world.zm.over || !(d > 0)) return;
  d *= (locoOf(T.run).bdmg ?? 1) * (hasLup(T.run, 'armor') ? LOCO_UPS.armor.bdmg : 1); // 1.12.0 裝甲車頭、車頭裝甲：鍋爐少扣一點
  T.run.boiler = Math.max(0, (T.run.boiler ?? BOILER.hp) - d);
  if (world.time - (T.boilerWarn ?? -99) >= BOILER.warn || T.run.boiler <= 0) {
    T.boilerWarn = world.time;
    world.events.push({ type: 'tboiler', hp: T.run.boiler / boilerMax(T.run) });
  }
  if (T.run.boiler > 0) return;
  T.boom = true;
  world.events.push({ type: 'tboom', x: layOf(world).boiler, y: (BOILER.y0 + BOILER.y1 + 1) / 2 });
  gameOver(world, false);
}
// 按住 E 修鍋爐：每 every 秒花零件修一點（打的時候也能修，但很慢）
function boilerRepair(world, p, dt) {
  const T = world.zm.train;
  const R = BOILER.repair;
  if (!T || T.run.boiler >= boilerMax(T.run)) {
    p.zrepairT = 0;
    return;
  }
  if ((T.run.parts ?? 0) < R.parts) {
    p.zrepairT = 0;
    if (world.time - (p.zwoodWarn ?? -9) > 2) {
      p.zwoodWarn = world.time;
      notice(world, p, '零件不夠：修不了鍋爐');
    }
    return;
  }
  p.zrepairT = (p.zrepairT ?? 0) + dt;
  if (p.zrepairT < R.every) return;
  p.zrepairT = 0;
  T.run.parts -= R.parts;
  T.run.boiler = Math.min(boilerMax(T.run), T.run.boiler + R.hp * (locoOf(T.run).fix ?? 1)); // 1.1.0 工程車頭：一次修兩倍
  world.events.push({ type: 'tfix', id: p.id, hp: T.run.boiler / boilerMax(T.run) });
}

// 1.32.0 機廠：鋼板的窗戶升到最後一級（機廠的面板選好的那一種；第二段的機廠開始）
function winxUp(world, p, wi) {
  const run = world.zm.train.run;
  if ((run.seg ?? 1) < WINX.seg) return notice(world, p, '這扇窗已經是鋼板了（第二段的機廠開始可以再升一級）');
  const br = cleanWinBr(run.winBr);
  if (run.winX?.[wi]) return notice(world, p, `這扇窗已經是${WINX.names[br] ?? '最後一級'}了`);
  if (!br) return notice(world, p, '先在機廠的面板（路線圖那一頁）選窗戶的最後一級要哪一種');
  if ((run.steel ?? 0) < WINX.steel) return notice(world, p, `鐵板不夠：要 ${WINX.steel} 片（全隊有 ${run.steel ?? 0} 片）`);
  if ((run.parts ?? 0) < WINX.cost) return notice(world, p, `零件不夠：要 ${WINX.cost} 個`);
  run.parts -= WINX.cost;
  run.steel -= WINX.steel;
  run.winX = [...(run.winX ?? [])];
  while (run.winX.length <= wi) run.winX.push(0);
  run.winX[wi] = 1;
  world.events.push({ type: 'twinx', id: p.id, wi });
}

// 0.97 機廠：升級窗戶（木板 → 鐵網 → 鋼板）、加固鍋爐（最大血量 +100，最多三次），用全隊的零件
function depotUse(world, p, t) {
  const T = world.zm.train;
  if (!T || !depotAt(T.station)) return; // 1.17.0 終點前一站也有機廠
  const run = T.run;
  if (t.kind === 'twinup') {
    const lv = run.winLv?.[t.wi] ?? 0;
    if (lv >= DEPOT.win.tear.length - 1) return winxUp(world, p, t.wi); // 1.32.0 最後一級
    const cost = DEPOT.win.cost[lv];
    const steel = DEPOT.win.steel[lv] ?? 0; // 1.25.0 鋼板要鐵板
    if ((run.steel ?? 0) < steel) return notice(world, p, `鐵板不夠：要 ${steel} 片（全隊有 ${run.steel ?? 0} 片）`);
    if ((run.parts ?? 0) < cost) return notice(world, p, `零件不夠：要 ${cost} 個`);
    run.parts -= cost;
    run.steel = (run.steel ?? 0) - steel;
    run.winLv = [...(run.winLv ?? [])];
    while (run.winLv.length <= t.wi) run.winLv.push(0);
    run.winLv[t.wi] = lv + 1;
    world.events.push({ type: 'twinup', id: p.id, wi: t.wi, lv: lv + 1 });
    return;
  }
  const up = run.boilerUp ?? 0;
  if (up >= boilerUps(run)) return notice(world, p, up < DEPOT.boiler.max + DEPOT.boiler.more ? '鍋爐已經加固到最好了（第三段的機廠可以再加固兩次）' : '鍋爐已經加固到最好了'); // 1.34.0
  if ((run.parts ?? 0) < DEPOT.boiler.cost) return notice(world, p, `零件不夠：要 ${DEPOT.boiler.cost} 個`);
  run.parts -= DEPOT.boiler.cost;
  run.boilerUp = up + 1;
  run.boiler = Math.min(boilerMax(run), (run.boiler ?? 0) + DEPOT.boiler.hp);
  world.events.push({ type: 'tboilup', id: p.id, lv: run.boilerUp });
}

// 這一隻要打的機槍塔：aggro 格內、沒壞、碰得到（中間沒有牆），而且比最近的人還近
function turretFor(world, e, t) {
  const far = t ? Math.hypot(t.x - e.x, t.y - e.y) : Infinity;
  let best = null;
  let bd = TURRET.aggro;
  for (const k of world.zm.turrets) {
    if (k.broken) continue;
    const d = Math.hypot(k.x - e.x, k.y - e.y);
    if (d < bd && d < far && lineClear(world.map, REACH_BLOCK, e.x, e.y, k.x, k.y)) {
      bd = d;
      best = k;
    }
  }
  return best;
}

// ---------- 吐酸屍、尖叫者 ----------

const RUSH = ENEMIES.screamer.scream.boost;

// 吐酸屍：幾格外看得到你就停下來（低頭準備一下）吐一口酸液，落地變成一灘。回傳 true：這一步在吐（不移動）
function spit(world, e, def, t, dt) {
  const S = def.spit;
  if (e.spitW) {
    e.spitW.t += dt;
    const tgt = world.byId.get(e.spitW.id);
    if (standing(tgt) && e.spitW.t < S.windup * 0.7) {
      turnToward(e, Math.atan2(tgt.y - e.y, tgt.x - e.x), e.turnRate * dt);
      e.spitW.at = { x: tgt.x, y: tgt.y };
    }
    if (e.spitW.t >= S.windup) {
      const at = e.spitW.at;
      const d = Math.hypot(at.x - e.x, at.y - e.y);
      // 毒婦一次吐好幾口（n），扇形散開 spread 度
      const n = S.n ?? 1;
      const a0 = Math.atan2(at.y - e.y, at.x - e.x);
      for (let k = 0; k < n; k++) {
        const a = a0 + (n > 1 ? (k / (n - 1) - 0.5) * 2 * ((S.spread ?? 0) * Math.PI) / 180 : 0);
        world.zm.spits.push({ x: e.x, y: e.y, sx: e.x, sy: e.y, tx: e.x + Math.cos(a) * d, ty: e.y + Math.sin(a) * d, t: 0, dur: Math.max(0.15, d / S.speed), owner: e.id, type: e.type, fire: Boolean(S.fire) });
      }
      e.spitW = null;
      e.spitReady = world.time + S.cooldown;
    }
    return true;
  }
  if (!t || e.bite || e.tbite || world.time < (e.spitReady ?? 0)) return false;
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  if (d < S.min || d > S.max || !lineClear(world.map, OPAQUE, e.x, e.y, t.x, t.y)) return false;
  e.spitW = { t: 0, id: t.id, at: { x: t.x, y: t.y } };
  e.path = null;
  world.events.push({ type: 'zspit', id: e.id, x: e.x, y: e.y });
  return true;
}

// 飛行中的酸液：照直線飛到落點（拋過去，牆擋不住），落地變成一灘
function updateSpits(world, dt) {
  const zm = world.zm;
  for (let i = zm.spits.length - 1; i >= 0; i--) {
    const s = zm.spits[i];
    s.t += dt;
    const k = Math.min(1, s.t / s.dur);
    s.x = s.sx + (s.tx - s.sx) * k;
    s.y = s.sy + (s.ty - s.sy) * k;
    if (k < 1) continue;
    zm.spits.splice(i, 1);
    const S = ENEMIES[s.type].spit;
    if (S.fire) {
      // 焚化爐屍的火彈：落地燒起來（和汽油彈的火一樣）
      spawnFire(world, s.tx, s.ty, { radius: S.radius, dur: S.dur, owner: s.owner, ownerName: ENEMIES[s.type].name, loud: true });
      continue;
    }
    zm.acids.push({ x: s.tx, y: s.ty, t: 0, dur: S.dur, r: S.radius, dps: S.dps, owner: s.owner, type: s.type });
    emitNoise(world, s.tx, s.ty, 6, 'impact', s.owner);
    world.events.push({ type: 'zacid', x: s.tx, y: s.ty });
  }
}

// 地上的酸液：站在裡面每 0.5 秒扣一次血、走得慢（倒地的人不算）
function updateAcids(world, dt) {
  const zm = world.zm;
  for (let i = zm.acids.length - 1; i >= 0; i--) {
    zm.acids[i].t += dt;
    if (zm.acids[i].t >= zm.acids[i].dur) zm.acids.splice(i, 1);
  }
  for (const p of world.players) {
    if (!standing(p)) continue;
    const a = zm.acids.find((k) => Math.hypot(p.x - k.x, p.y - k.y) <= k.r);
    if (!a) {
      p.acidT = 0;
      continue;
    }
    if (!a.gas) p.zslow = world.time + 0.25; // 毒氣：不會變慢
    if (!(a.dps > 0)) continue; // 加班回合的液晶：只會走得慢
    p.acidT = (p.acidT ?? 0) + dt;
    if (p.acidT < 0.5) continue;
    p.acidT -= 0.5;
    const def = a.gas ? GAS_DEF : (SPIT_DEFS[a.type] ??= { name: ENEMIES[a.type].spit.name, rarity: 'common' });
    dealDamage(world, p, a.dps * 0.5, { id: a.owner, kind: 'npc', name: ENEMIES[a.type].name, type: a.type, x: a.x, y: a.y }, def, { fire: true });
  }
}

// 尖叫者：看到附近有人，每隔幾秒尖叫一次，附近的殭屍跑得更快一陣子
function scream(world, e, def, t, dt) {
  const S = def.scream;
  e.screamT = (e.screamT ?? world.zm.rng.range(2, 5)) - dt;
  if (e.screamT > 0 || !t || Math.hypot(t.x - e.x, t.y - e.y) > 14) return;
  e.screamT = world.zm.rng.range(S.every[0], S.every[1]);
  emitNoise(world, e.x, e.y, 20, 'shriek', e.id);
  world.events.push({ type: 'zscream', id: e.id, x: e.x, y: e.y });
  for (const o of world.entities) if (o.horde && !o.dead && Math.hypot(o.x - e.x, o.y - e.y) <= S.radius) o.rushUntil = world.time + S.dur;
}

// ---------- 掉落道具 ----------

// 掉東西的位置：死在窗外（還沒爬進來、正在爬）的算那扇窗的裡面，窗外走不過去、撿不到
function dropSpot(world, t) {
  const w = t.zstate !== 'in' ? world.zm.windows[t.win] : null;
  return w ? { x: w.ix, y: w.iy } : { x: t.x, y: t.y };
}

function maybeDrop(world, x, y) {
  const zm = world.zm;
  if (zm.dogs || zm.ot || zm.dropsRound >= ZM.dropsPerRound || zm.rng.float() >= ZM.drop) return; // 加班回合不掉東西
  zm.dropsRound++;
  addDrop(world, dropKind(zm.rng), x, y);
}

// 掉哪一種（照 ZM.dropW 的權重）
function dropKind(rng) {
  const w = (k) => ZM.dropW[k] ?? 1;
  let x = rng.float() * DROP_KINDS.reduce((s, k) => s + w(k), 0);
  for (const k of DROP_KINDS) if ((x -= w(k)) < 0) return k;
  return DROP_KINDS[0];
}

export function addDrop(world, kind, x, y) {
  world.zm.drops.push({ kind, x, y, t: ZM.dropLife });
  world.events.push({ type: 'zdrop', kind, x, y });
}

// 走過去就撿到（大家一起生效）；放太久就消失
function updateDrops(world, dt) {
  const zm = world.zm;
  for (let i = zm.drops.length - 1; i >= 0; i--) {
    const d = zm.drops[i];
    d.t -= dt;
    const by = world.players.find((p) => standing(p) && Math.hypot(p.x - d.x, p.y - d.y) <= 0.9);
    if (by && d.kind === 'tbolt' && !boltHome(world)) {
      if (d.t <= 0) zm.drops.splice(i, 1); // 1.45.0 弩砲的箭：弩砲都滿了（或拆掉了）就留在地上
    } else if (by) {
      zm.drops.splice(i, 1);
      if (zm.train && TDROP_KINDS.includes(d.kind)) pickTrainDrop(world, d, by); // 1.12.0 火車模式的掉落
      else pickDrop(world, d.kind, by);
    } else if (d.t <= 0) zm.drops.splice(i, 1);
  }
}

function pickDrop(world, kind, by) {
  const zm = world.zm;
  const live = world.players.filter((p) => !p.dead && !p.result);
  if (kind === 'ammo') {
    for (const p of live) {
      for (const w of p.weapons) {
        if (!w) continue;
        w.mag = fullMag(w);
        fillAmmo(world, p, w.id);
      }
      while (p.inv.reduce((s, it) => s + (it.id === 'throw_frag' ? it.n : 0), 0) < ZM.grenadesMax) giveGrenade(world, p);
      if (p.hasDecoy) {
        const have = p.inv.reduce((s, it) => s + (it.id === 'throw_decoy' ? it.n : 0), 0);
        if (have < DECOYS) p.inv.push(...stacks(world, 'throw_decoy', DECOYS - have));
      }
    }
  } else if (kind === 'insta') zm.insta = ZM.powerTime;
  else if (kind === 'double') zm.double = ZM.powerTime;
  else if (kind === 'nuke') {
    // 全場的殭屍都死掉（不算分數），每個人 +400
    for (const e of world.entities.slice()) {
      if (!e.horde || e.dead || e.despawn || e.zboss) continue; // Boss 炸不死
      if (e.vest > 0) e.vest = 0; // 盔甲屍的防彈衣也擋不住
      dealDamage(world, e, e.hp + 1, { ...NUKE, x: e.x, y: e.y }, NUKE_DEF);
    }
    for (const p of live) addPoints(world, p, ZM.nukePts);
  } else if (kind === 'carpenter') {
    for (const w of zm.windows) world.map.setBlock(w.x, w.y, B.BOARDS_6);
    for (const p of live) addPoints(world, p, ZM.carpenterPts);
  }
  world.events.push({ type: 'zpickup', kind, by: by.id });
}

// ---------- 給介面：面前的東西（containers.js 的 findInteractable 呼叫） ----------

export function zombieTargetAt(world, p, x, y, b) {
  const zm = world.zm;
  const lamp = zm?.ot?.lamp;
  if (lamp && lamp.cx === x && lamp.cy === y) return { kind: 'zlamp', x, y }; // 加班回合：朱老師的燈
  const slot = zm?.train ? turretSpots(layOf(world)).findIndex((s) => s && (s.use ? x === s.use.x && y === s.use.y : x === Math.floor(s.x) && y === Math.floor(s.y))) : -1; // 1.34.0 沒掛裝甲車廂：第 1 座是 null；1.46.0 車頭前面的：駕駛室的操作盤
  if (slot >= 0) { // 0.80 平車的砲塔座（0.99 裝甲車廂的是第 1 座）
    const k = trainTurret(world, slot);
    return { kind: 'tturret', slot, x, y, ...turretAction(world, slot), built: Boolean(k), off: Boolean(k?.off), lv: k ? turretLevel(k) : 0, ammo: k?.ammo ?? (slot ? 0 : world.zm.train.turretAmmo ?? 0), parts: zm.train.run.parts ?? 0, tammo: zm.train.run.tammo ?? 0, shells: zm.train.run.shells ?? 0, took: Boolean(p && zm.train.run.racks?.includes(p.name)), mod: k?.mod ?? null, aim: k?.aim ?? 'auto', fuel: k?.fuel ?? 0, teamFuel: Math.round((zm.train.run.fuel ?? 0) * 10) / 10, spec: tspecOf(world, k) }; // 1.33.0 專精 // 1.26.0 火焰塔的燃料、全隊的燃料
  }
  if (zm?.train && isBench(x, y, world)) return { kind: 'tbench', x, y }; // 0.79 工作台（0.89：E 打開製作畫面）
  if (zm?.train && isMedBed(world, x, y)) return { kind: 'tbed', x, y, hp: p?.hp ?? 0, max: p?.maxHp ?? 100 }; // 0.99 醫療床
  if (zm?.train && isAmmoRack(world, x, y)) return { kind: 'tammoRack', x, y, took: Boolean(p && zm.train.run.racks?.includes(p.name)) }; // 1.32.0 彈藥架
  const depot = Boolean(zm?.train && depotAt(zm.train.station) && zm.train.phase !== 'drive'); // 0.97 在機廠（1.17.0 終點前一站也是）
  if (zm?.train && x === layOf(world).boiler && y >= BOILER.y0 && y <= BOILER.y1 && zm.train.run.boiler !== undefined) {
    if (depot) return { kind: 'tboilup', x, y, lv: zm.train.run.boilerUp ?? 0, cap: boilerUps(zm.train.run), cost: DEPOT.boiler.cost, parts: zm.train.run.parts ?? 0, max: boilerMax(zm.train.run) }; // 0.97 機廠：加固鍋爐
    return { kind: 'tboiler', x, y, hp: zm.train.run.boiler, max: boilerMax(zm.train.run), parts: zm.train.run.parts ?? 0, add: BOILER.repair.hp * (locoOf(zm.train.run).fix ?? 1) }; // 0.96 鍋爐（按住 E 修）；1.1.0 add：一次修多少（工程車頭兩倍）
  }
  if (depot && b >= B.BOARDS_0 && b <= B.BOARDS_6) {
    const w = zm.windows.find((q) => q.x === x && q.y === y);
    if (w && !w.steel) {
      const lv = zm.train.run.winLv?.[w.wi] ?? 0;
      const R = zm.train.run;
      const top = lv >= DEPOT.win.tear.length - 1; // 1.32.0 鋼板：再升是最後一級（fin 升過了、ok 這一段開放了、br 選了哪一種）
      return { kind: 'twinup', x, y, wi: w.wi, lv, cost: top ? WINX.cost : DEPOT.win.cost[lv] ?? 0, parts: R.parts ?? 0, steel: top ? WINX.steel : DEPOT.win.steel[lv] ?? 0, has: R.steel ?? 0, fin: R.winX?.[w.wi] ? 1 : 0, ok: (R.seg ?? 1) >= WINX.seg, br: WINX.kinds.indexOf(cleanWinBr(R.winBr)) }; // 0.97 機廠：升級窗戶（1.25.0 鋼板要鐵板）
    }
  }
  if (zm?.train?.rwd) {
    const C = REWARD_CAR; // 1.8.0 獎勵關卡：被丟下的車廂
    if (x >= C.x && x < C.x + C.w && y >= C.y && y < C.y + C.h) return { kind: 'trwd', x, y, open: zm.train.rwd.open, k: zm.train.rwd.k };
  }
  if (zm?.train) {
    // 1.28.0 駕駛室牆上的驅屍汽笛拉繩、蒸汽閥門（機廠裝了才有）
    const C = cabTools(world);
    if (x === C.horn.x && y === C.horn.y && hasLup(zm.train.run, 'horn')) return { kind: 'thorn', x, y, wait: hornWait(world), calm: hornCalm(world) }; // 1.31.2 審查：屍潮還沒來拉不了
    if (x === C.vent.x && y === C.vent.y && hasLup(zm.train.run, 'vent')) return { kind: 'tvent', x, y, wait: ventWait(world), fuel: Math.round((zm.train.run.fuel ?? 0) * 10) / 10 }; // 1.31.2 審查：開車的時候房主那邊是一直在扣的原始數字（4.7382…）
  }
  if (zm?.train && x === layOf(world).gapC && AISLE.includes(y) && zm.train.run.boiler !== undefined) return { kind: 'tcabdoor', x, y, hp: Math.round(cabDoorHp(world)), max: CABDOOR.hp, cost: CABDOOR.cost, parts: zm.train.run.parts ?? 0 }; // 1.31.5 鍋爐房前面的安全門（B 裝、按住 E 修）
  if (zm?.train && x === LEVER.x && y === LEVER.y) return { kind: 'tlever', x, y, drive: zm.train.phase === 'drive', gear: zm.train.drive?.gear ?? 1, crawl: Boolean(zm.train.drive?.crawl), horde: Boolean(zm.train.drive?.horde) && !locoOf(zm.train.run).plow }; // 0.78 火車模式：換檔的拉桿（1.1.0 破障車頭：屍潮也能換）
  if (b >= B.BOARDS_0 && b <= B.BOARDS_6) {
    const w = zm?.train ? zm.windows.find((q) => q.x === x && q.y === y) : null;
    const sp = w ? spikeInfo(world, w) : null; // 1.27.0 尖刺護欄（B）；1.27.1 審查：照這一扇窗（兩格都一樣）
    return { kind: 'zwindow', x, y, boards: b - B.BOARDS_0, steel: Boolean(w?.steel), ...(w ? { spike: sp.left, spikeAct: sp.act, parts: zm.train.run.parts ?? 0 } : {}) }; // 0.96 steel：駕駛室的鐵門
  }
  if (b === B.WALLBUY) {
    const i = WALL_BUYS.findIndex((g) => g.x === x && g.y === y);
    if (i < 0) return null;
    const wb = WALL_BUYS[i];
    const held = p.weapons.find((w) => w && w.id === wb.weapon);
    return { kind: 'zbuy', i, x, y, weapon: wb.weapon, price: wallPrice(wb, held), has: Boolean(held) };
  }
  if (b === B.TURRETBOX) return { kind: 'zturret', tkind: 'mg', x, y, price: TURRET_PRICE, has: (p.zturret ?? 0) > 0, placed: (zm?.turrets ?? []).some((k) => k.owner === p.id && (k.kind ?? 'mg') === 'mg') };
  if (b === B.FLAMEBOX) return { kind: 'zturret', tkind: 'flame', x, y, price: FLAME_PRICE, has: (p.zturret ?? 0) > 0, placed: (zm?.turrets ?? []).some((k) => k.owner === p.id && k.kind === 'flame') };
  if (b === B.TRAP) {
    const i = TRAPS.findIndex((k) => k.x === x && k.y === y);
    if (i < 0 || !zm) return null;
    const t = zm.traps?.[i] ?? { left: 0, coolLeft: 0 };
    const open = Boolean(zm.doors[BUY_DOORS.findIndex((d) => d.id === TRAPS[i].door)]);
    return { kind: 'ztrap', i, x, y, trap: TRAPS[i].kind, price: TRAP.price, open, power: Boolean(zm.power), left: t.left, cool: t.coolLeft };
  }
  if (b === B.PAP) {
    const cw = p.slot === 0 || p.slot === 1 ? p.weapons[p.slot] : null;
    const lv = cw ? papLevel(cw) : 0;
    return { kind: 'zpap', x, y, level: lv, price: PAP_PRICES[lv] ?? 0, weapon: cw ? cw.id : null, done: lv >= PAP.length, power: Boolean(zm?.power) };
  }
  if (b === B.BUYDOOR) {
    const d = BUY_DOORS.find((k) => k.cells.some((c) => c.x === x && c.y === y));
    if (!d) return null;
    const other = d.areas.find((a) => !zm?.areas[a]) ?? d.areas[1];
    return { kind: 'zdoor', door: d.id, x, y, price: d.price, area: AREAS[other].name };
  }
  if (b === B.PERK) {
    const k = PERK_SPOTS.find((s) => s.x === x && s.y === y);
    if (!k) return null;
    return { kind: 'zperk', x, y, perk: k.perk, price: perkPrice(world, k.perk), has: (p.perks ?? []).includes(k.perk), power: Boolean(zm?.power) || (k.perk === 'revive' && !(zm?.dark > 0)) };
  }
  if (b === B.GENERATOR) return { kind: 'zpower', x, y, on: Boolean(zm?.power), dark: zm?.dark ?? 0 };
  if (b === B.AMMOBOX) {
    const cw = p.slot === 0 || p.slot === 1 ? p.weapons[p.slot] : null;
    return { kind: 'zammo', x, y, weapon: cw ? cw.id : null, price: cw ? ammoBoxPrice(cw.id, cw.pap) : 0, used: (p.zammoRound ?? -1) === (zm?.round ?? 0) };
  }
  if (b === B.MYSTERYBOX) {
    const r = zm?.box.roll;
    return { kind: 'zbox', x, y, price: BOX_PRICE, rolling: Boolean(r), mine: Boolean(r) && r.owner === p.id, ready: Boolean(r) && r.t >= rollTime(r) && !r.teddy, weapon: r && r.t >= rollTime(r) ? r.weapon : null, signing: Boolean(r) && rollTime(r) > ZM.boxRoll };
  }
  return null;
}

// 現在的殭屍數量（還沒出來的＋場上的）
export function zombiesLeft(world) {
  const zm = world.zm;
  if (!zm || zm.state !== 'active') return 0;
  if (world.mirror) return zm.left ?? 0; // 加入的人：房主算好送來的
  if (zm.sp === 'horde') return aliveCount(world); // 屍潮：不算還沒出來的（時間到就結束）
  return zm.toSpawn + aliveCount(world) + (zm.bossPending ? 1 : 0); // 還沒出來的 Boss 也算
}

// 測試、除錯用：直接跳到第幾回合
// 測試房間：在 (x, y) 叫一隻殭屍（照這一回合的生命、速度、傷害；種類是 HP_MUL 裡的那些，Boss 另外叫）
export function testZombie(world, type, x, y) {
  const zm = world.zm;
  if (!zm || !Object.hasOwn(HP_MUL, type)) return null;
  const r = Math.max(1, zm.round);
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: 0 }, zm.rng)));
  const hp = typeHp(world, type, r);
  Object.assign(e, { horde: true, hp, maxHp: hp, lastHp: hp, dmg: DMG[type], zstate: 'in', win: -1, groanT: zm.rng.range(1, 6), prog: { x, y, t: world.time } });
  traits(e, type);
  e.speed = e.baseSpeed = speedFor(type, zm.rng, r);
  return e;
}

// 測試房間：手上那把槍強化一次（不用電、不用分數）。回傳錯誤訊息（成功是 null）
export function testPap(world, p) {
  const cw = p.slot === 0 || p.slot === 1 ? p.weapons[p.slot] : null;
  if (!cw) return '手上要拿著槍';
  const lv = papLevel(cw);
  if (lv >= PAP.length) return '這把已經強化到最高了';
  cw.pap = lv + 1;
  cw.mag = fullMag(cw);
  if (p.reloadSlot === p.slot) p.reloadT = 0;
  fillAmmo(world, p, cw.id);
  world.events.push({ type: 'zpap', id: p.id, weapon: cw.id, level: lv + 1 });
  return null;
}

export function skipToRound(world, r) {
  const zm = world.zm;
  for (const e of world.entities) if (e.horde && !e.dead) e.despawn = true;
  zm.round = r - 1;
  zm.state = 'break';
  zm.timer = 0;
}
