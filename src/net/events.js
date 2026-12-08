import { PASS_TYPES } from '../data/trainpass.js';
import { ITEMS, WEAPONS, MELEE, RARITY } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { cleanName, cleanText } from './protocol.js';
import { PERKS, DROP_KINDS, PAP_PRICES } from '../data/asylum.js';
import { PING_KINDS } from '../sim/ping.js';
import { LINE_KEYS } from '../data/voices.js';
import { OT_SKILLS, OT_MARKS, OT_ENDS, OT_STAFF } from '../data/overtime.js';
import { SPECIAL_KINDS } from '../data/specials.js';
import { BAG_KINDS } from '../data/heist.js';
import { TM_KINDS, TM_CLASS_KEYS, TM_SOUNDS, TMAT_KEYS } from '../data/trainmelee.js';
import { TDROP_KINDS } from '../data/train.js';

// 房主送來的遊戲事件（槍口火光、命中、爆炸、聲音…）：加入的那一邊只相信檢查過的欄位。
// 畫面、音效、介面直接讀這些欄位，壞掉的數字（NaN、字串、物件）會讓 canvas、Web Audio 丟例外，
// 所以每一種事件都照表檢查：認得的種類、該有的欄位、合理的範圍；不認得的事件、壞掉的必要欄位一律丟掉。
// 回傳的是新的物件（只有表上的欄位），原本的物件不會被用到。

const NOISE_KINDS = new Set([
  'step', 'gun', 'shout', 'door', 'impact', 'reload', 'search', 'swing', 'whistle', 'generator', 'meleeHit',
  'bark', 'groan', 'shriek', 'roar', 'explosion', 'smoke', 'thud', 'breaker', 'alarm', // 1.42.1 汽車警報
]);
const EXTRACT_KINDS = new Set(['always', 'random', 'train', 'generator', 'key', 'timed', 'power']);
const THROW_KINDS = new Set(['frag', 'smoke', 'flash', 'molotov', 'shell', 'ray', 'decoy']);

// 欄位種類：
//   id 整數（不是就 -1）　pos 座標（必要：壞掉就丟掉整個事件）　pos? 座標（可以沒有）　ang 角度
//   bool　gun／melee 武器 id（必要）　item 物品 id（不認得就 null）　rarity　beast（必要）
//   text、name、sid 字串　reach、blast、dmg、n 有範圍的數字
const S = {
  muzzle: { id: 'id', weapon: 'gun', angle: 'ang', sx: 'pos', sy: 'pos', x: 'pos', y: 'pos', bow: 'bool', noise: 'noiseR', sup: 'bool' },
  slash: { id: 'id', weapon: 'melee', x: 'pos', y: 'pos', angle: 'ang', reach: 'reach', hit: 'bool' },
  swing: { id: 'id', weapon: 'melee', x: 'pos', y: 'pos', angle: 'ang' },
  hit: { id: 'id', by: 'id', damage: 'dmg', headshot: 'bool', bounced: 'bool', melee: 'bool', crit: 'bool', fire: 'bool', x: 'pos', y: 'pos', fromX: 'pos?', fromY: 'pos?', tur: 'bool', ar: 'ar', tm: 'bool' }, // ar：命中的結果（0.61）；tm：0.93 火車模式的近戰（血、刀光另外畫）
  // 0.93 火車模式的近戰：揮出去、揮完（刀光）、打中、重的揮空、推、被推的、砸地、放電、蓄滿了、沒力了
  tmswing: { id: 'id', aid: 'seq', x: 'pos', y: 'pos', a0: 'ang', heavy: 'bool', kind: 'tmKind', cls: 'tmCls' },
  tmend: { id: 'id', aid: 'seq', x: 'pos', y: 'pos', a0: 'ang', dir: 'sign', arc: 'arc', reach: 'len', kind: 'tmKind', heavy: 'bool', melee: 'melee' },
  tmhit: { id: 'id', by: 'id', aid: 'seq', x: 'pos', y: 'pos', ang: 'ang', bang: 'ang', heavy: 'bool', cls: 'tmCls', snd: 'tmSnd', kill: 'bool', gib: 'bool', hs: 'secs', fl: 'secs', side: 'sign' },
  tmwhiff: { id: 'id', aid: 'seq', x: 'pos', y: 'pos', a0: 'ang', cls: 'tmCls' },
  tmshove: { id: 'id', aid: 'seq', x: 'pos', y: 'pos', a0: 'ang', n: 'n', weak: 'bool' },
  tmpush: { x: 'pos', y: 'pos' },
  tmslam: { id: 'id', aid: 'seq', x: 'pos', y: 'pos', r: 'len' },
  tmburst: { id: 'id', aid: 'seq', x: 'pos', y: 'pos', a0: 'ang', arc: 'arc', r: 'len', pts: 'path?' },
  tmcharged: { id: 'id', hid: 'seq' }, // hid：第幾次按（0.93.1 自己先算過的不要再放）
  tvoteopen: { skip: 'bool' }, // 1.49.0 skip：沒人下車也可以走了；0.93.3 車站、搜刮站：大家都回到車上了，可以投票選下一站
  tmile: { k: 'n', n: 'n' }, // 0.96 里程：哪一種、幾里
  tboiler: { hp: 'unit' }, // 0.96 鍋爐被打了（剩幾成）
  tboom: { x: 'pos', y: 'pos' }, // 0.96 鍋爐爆了
  tfix: { id: 'id', hp: 'unit' }, // 0.96 有人修鍋爐
  tdepot: {}, // 0.97 到了機廠（鍋爐修好、木板補滿）
  twinup: { id: 'id', wi: 'n', lv: 'n' }, // 0.97 誰把哪一扇窗戶升到第幾級
  twinbr: { id: 'id', k: 'n' },
  ttspec: { id: 'id', k: 'n' }, // 1.33.0 誰選了砲塔的專精（TSPEC.kinds 的第幾種） // 1.32.0 誰選了窗戶的最後一級（WINX.kinds 的第幾種）
  twinx: { id: 'id', wi: 'n' }, // 1.32.0 誰把哪一扇窗戶升到最後一級
  twinzap: { x: 'pos', y: 'pos' }, // 1.32.0 電網電到拆窗戶的殭屍
  tboilup: { id: 'id', lv: 'n' }, // 0.97 誰加固了鍋爐（第幾次）
  tcar: { id: 'id', k: 'n' }, // 0.98 誰在機廠加掛了第 k 種車廂
  tseg: { seg: 'n' }, // 1.4.0 打完一段的 Boss：換到第幾段
  tswitch: { n: 'n' }, // 1.6.0 轉轍器：付了幾個零件換軌（1.7.1 0：零件不夠，沒換軌）
  tlup: { id: 'id', k: 'n' }, // 1.7.0 誰在機廠買了第 k 種車頭升級
  trwd: { id: 'id', k: 'n' }, // 1.8.0 誰打開了獎勵關卡的車廂（REWARD_STAGE_INFO 的第幾種）
  tpay: { id: 'id', n: 'n', k: 'n', t: 'n' }, // 1.3.0 房長花里程：出發的時候加掛（k 0，t 車廂的第幾種）、升級（k 1，t 0 生活車廂、1 平車）
  tbed: { id: 'id', n: 'n' }, // 0.99 在醫療床上躺了一下（回了幾點生命）
  tammoRack: { id: 'id', n: 'n', ammo: 'item' }, // 1.32.0 從彈藥架拿了幾發什麼子彈
  tammoBoom: { x: 'pos', y: 'pos', oil: 'bool' }, // 1.32.0 彈藥車廂被炸到，連環爆
  // 0.94 火車模式的乘客：喊救命、被咬、帶走了、在等、上車了、下車了、死了、留在上一站、醫生看病
  tpasscry: { id: 'id', x: 'pos', y: 'pos' },
  tpasshurt: { id: 'id', x: 'pos', y: 'pos' },
  tpassgo: { id: 'id', by: 'id', pt: 'ptype', n: 'n', first: 'bool' },
  tpasswait: { id: 'id', by: 'id', pt: 'ptype' },
  tpasson: { id: 'id', by: 'id', pt: 'ptype', n: 'n' },
  tpassoff: { pt: 'ptype', n: 'n', half: 'bool' }, // 1.38.0 n：坐了幾站；1.39.0 half：吵架吵輸提早下車（一半的報酬）
  tquarrel: { a: 'ptype', b: 'ptype' }, // 1.39.0 乘客吵起來了
  tquarrelEnd: { c: 'n', a: 'ptype', b: 'ptype', off: 'pts' }, // 1.39.0 吵架怎麼收場（c 選了哪一個；off 誰氣得下車：-1 沒有）
  tallyhelp: { f: 'n' }, // 1.39.0 盟友派人來幫忙守一波
  tallybye: {}, // 1.39.0 幫忙的人下車了
  tcaralarm: { x: 'pos', y: 'pos', w: 'n', h: 'n' }, // 1.42.0 汽車警報響了
  tclimb: { id: 'id', x: 'pos', y: 'pos' }, // 1.42.0 翻矮牆
  tcrane: { x: 'pos', y: 'pos', t: 'n', by: 'id' }, // 1.42.0 開吊車（t 秒後砸下來）
  tcranedrop: { x: 'pos', y: 'pos' }, // 1.42.0 吊車的貨櫃砸下來了
  tman: { id: 'id', on: 'bool', x: 'pos', y: 'pos' },
  tlure: { x: 'pos', y: 'pos', t: 'n', hx: 'pos', hy: 'pos' },
  txtrap: { what: 'n', k: 'n', by: 'id', x: 'pos', y: 'pos' }, // 1.48.0 陷阱：what 0 放好、1 壞了、2 爆了／破了、3 詭雷喀一聲；k：TRAP_KINDS 的第幾種 // 1.47.0 誘餌喇叭響了：(x, y) 是誘餌的那一點，t 秒；(hx, hy) 是喇叭 // 1.45.0 坐上、離開手動機槍座
  tmortar: { x: 'pos', y: 'pos', t: 'n', r: 'n' }, // 1.44.0 迫擊砲的砲彈 t 秒後落在這裡（r：爆炸範圍）
  ttide: { up: 'bool' }, // 1.42.0 漲潮、退潮
  tpsay: { id: 'id', pt: 'ptype', line: 'n', v: 'n', x: 'pos', y: 'pos' }, // 1.38.0 乘客說話（字在 data/trainpass.js：只送哪一種話、第幾句）
  tprank: { id: 'id', pt: 'ptype', k: 'n', x: 'pos', y: 'pos' }, // 1.38.0 搗蛋乘客搞事（k：traintrouble.js 的 PRANKS）
  ttroubleoff: { pt: 'ptype' }, // 1.38.0 搗蛋乘客下車
  tsteal: { pt: 'ptype', item: 'item' }, // 1.38.0 乘客下車順手拿走一樣東西
  tnurse: { id: 'id', n: 'n' }, // 1.38.0 護士幫一個人止血
  taff: { f: 'n', n: 'pts', v: 'pts', s: 'pts' }, // 1.37.0 陣營的好感度變了（f 第幾個陣營、n 加了多少、v 現在、s 拉攏教團其他陣營降了多少）
  tgift: { f: 'n' }, // 1.37.0 盟友送東西來了
  tpassdie: { id: 'id', pt: 'ptype', x: 'pos', y: 'pos' },
  tpasslost: { pt: 'ptype' },
  tpassheal: { n: 'n' },
  tmtired: { id: 'id' },
  tmlost: { id: 'id' }, // 被殭屍打到，蓄到一半的力散了
  tintro: {}, // 0.93 大家都看完玩法介紹了（第一波開始倒數）
  armorBreak: { id: 'id', head: 'bool', x: 'pos', y: 'pos' }, // 護甲被打壞（0.61）
  death: { id: 'id', by: 'id', x: 'pos', y: 'pos', angle: 'ang', gibbed: 'bool', tur: 'bool' }, // tur：殭屍模式的機槍塔打的
  bulletEnd: { x: 'pos', y: 'pos', hit: 'hitKind' },
  extractOpen: { extract: 'sid', kind: 'exKind', x: 'pos', y: 'pos' },
  extractClose: { extract: 'sid', kind: 'exKind', x: 'pos', y: 'pos' },
  extracted: { id: 'id', extract: 'sid' },
  join: { id: 'id', name: 'name' },
  leave: { id: 'id', x: 'pos?', y: 'pos?' },
  notice: { id: 'id', text: 'text' },
  reveal: { id: 'id', rarity: 'rarity' },
  pickup: { id: 'id' },
  equip: { id: 'id' },
  moved: { id: 'id' },
  bleedStart: { id: 'id' },
  bleedStop: { id: 'id', self: 'bool' }, // 1.12.0 self：火車模式流 5 秒自己停
  dryfire: { id: 'id' },
  downed: { id: 'id', by: 'id', x: 'pos', y: 'pos' },
  barrierBreak: { x: 'pos', y: 'pos' },
  revived: { id: 'id', by: 'id', x: 'pos', y: 'pos' },
  generatorStart: { id: 'id' },
  powerOn: { id: 'id' }, // 下水道來電（0.60）
  useStart: { id: 'id', item: 'item' },
  healed: { id: 'id', item: 'item' },
  repaired: { id: 'id', item: 'item', dur: 'n', max: 'n' },
  lunge: { id: 'id', beast: 'beast', x: 'pos', y: 'pos', angle: 'ang' },
  bite: { id: 'id', beast: 'beast', x: 'pos', y: 'pos', angle: 'ang', hit: 'bool' },
  throw: { id: 'id', x: 'pos', y: 'pos', kind: 'throwKind' },
  land: { x: 'pos', y: 'pos', kind: 'throwKind' },
  smoke: { x: 'pos', y: 'pos' },
  flash: { x: 'pos', y: 'pos', radius: 'blast' },
  ignite: { x: 'pos', y: 'pos', radius: 'blast' },
  blinded: { id: 'id', k: 'unit' },
  fracture: { id: 'id', limb: 'limb' },
  boneFixed: { id: 'id' },
  burnStart: { id: 'id' },
  extinguish: { id: 'id' },
  explode: { x: 'pos', y: 'pos', radius: 'blast' },
  charge: { id: 'id', x: 'pos', y: 'pos', angle: 'ang' },
  stun: { id: 'id', x: 'pos', y: 'pos' },
  unlock: { id: 'id', x: 'pos', y: 'pos', key: 'item' },
  alerted: { id: 'id', by: 'id', beast: 'beast' },
  reloaded: { id: 'id' },
  // 殭屍模式
  zround: { round: 'n', dogs: 'bool', ot: 'bool', sp: 'spKind', train: 'bool', bless: 'bool', curse: 'bool' }, // 1.23.0 curse：霧之母的詛咒 // 1.20.1 bless：霧的祝福（火車模式） // ot：加班回合（彩蛋）　sp：特殊回合（不認得：null）　train：火車模式的第幾波（0.76）
  zpowerOff: {}, // 停電回合：停電了
  zretreat: { x: 'pos', y: 'pos' }, // 屍潮結束：一隻殭屍退回霧裡
  zjump: { x: 'pos', y: 'pos' }, // 跳屍回合：一隻跳屍從天花板掉下來
  zperk: { id: 'id', perk: 'perk' },
  zammo: { id: 'id', weapon: 'gun' },
  zpap: { id: 'id', weapon: 'gun', level: 'papLv' },
  zap: { x: 'pos', y: 'pos', radius: 'blast' },
  zblast: { id: 'id', x: 'pos', y: 'pos', angle: 'ang' },
  zchain: { id: 'id', pts: 'path', x: 'pos?', y: 'pos?' }, // 1.48.2 位置
  zpower: { by: 'id', back: 'bool', on: 'bool' }, // back：停電結束自己恢復（on：有沒有電）
  zdrop: { kind: 'drop', x: 'pos', y: 'pos', quiet: 'bool' }, // 1.12.0 quiet：火車模式打死殭屍掉的（小聲）
  zpickup: { kind: 'drop', by: 'id' },
  zspit: { id: 'id', x: 'pos', y: 'pos' },
  zacid: { x: 'pos', y: 'pos' },
  zacidw: { x: 'pos', y: 'pos', tx: 'pos', ty: 'pos' }, // 1.35.0 腐蝕屍吐窗戶（從哪裡吐到哪一扇窗；1.36.1 審查：之前叫 zacid，跟吐酸屍的撞名）
  zscream: { id: 'id', x: 'pos', y: 'pos' },
  zdog: { x: 'pos', y: 'pos' },
  zroundEnd: { round: 'n', sp: 'spKind', train: 'bool', last: 'bool' }, // sp：剛結束的是哪一種特殊回合　last：火車模式這一站的最後一波（守住了）
  tvoted: { c: 'n', u: 'bool', cost: 'n', crawl: 'bool', rest: 'bool', loot: 'bool' }, // 火車模式（0.77）：投票決定了（u：大家都一樣；不然是抽的）
  treward: { fuel: 'n', wood: 'n', supply: 'bool', parts: 'n', tammo: 'n', shells: 'n', mats: 'n', noCard: 'bool' }, // 火車模式（0.77）：守住一站全隊拿到的、補給站拿到的（1.12.0 noCard：一般的戰鬥站不選卡）
  tleg: { fight: 'bool' }, // 1.12.0 撐過這一段路：每個人選一個獎勵（fight：到站在打殭屍）
  tturretOff: { on: 'bool', by: 'id', x: 'pos', y: 'pos', a: 'n', k: 'n' }, // 1.48.1 k：哪一種（TKINDS） // 1.46.0 a：攻擊目標（TAIM 的第幾種）
  tmodpick: { m: 'n', by: 'id', x: 'pos', y: 'pos' }, // 1.46.0 Lv3 改裝：B 換成另一種（m：TMOD 的第幾種） // 1.12.0 砲塔的開關（B）
  tloot: { id: 'id', k: 'n', n: 'n', x: 'pos', y: 'pos', m: 'tmat' }, // 1.12.0 撿到殭屍掉的東西（k：TDROP_KINDS 第幾個；m：哪一種材料）
  tpick: { ground: 'bool', auto: 'bool', id: 'id', k: 'n', n: 'n' }, // 火車模式（0.77.1）：獎勵畫面誰選了什麼
  tkick: { id: 'id', x: 'pos', y: 'pos', hit: 'bool', heavy: 'bool' }, // 火車模式（0.78）：F 踹（hit 踹到了；heavy 重屍踹不動）
  tgear: { g: 'n', by: 'id' }, // 火車模式（0.78）：換檔
  tfuelOut: {}, // 火車模式（0.78）：開到一半燃料燒完了
  tdebris: { x: 'pos', y: 'pos' }, // 火車模式（0.78）：開太快，樹枝打掉一片木板
  tsmash: { x: 'pos', y: 'pos' }, // 火車模式（0.78）：車頭撞飛一隻
  traid: { k: 'n', n: 'n', mix: 'bool' }, // 1.19.0 人類敵人來了（RAID_KINDS 第幾群、幾個；1.20.0 mix：跟著屍群一起來）
  traidGone: { k: 'n', n: 'n' },
  tswap: { a: 'n', b: 'n' },
  tcarNew: { b: 'n' }, // 1.23.0 被屍圍住的貨運列車：多一節車廂（CAR_IDS 第幾種；-1：掛滿了，換成零件） // 1.22.0 另一列火車的車長：換車廂（CAR_IDS 第幾種 → 第幾種）
  tpassGone: { t: 'n' }, // 1.22.0 少了一個乘客（下車了、屍變了；PASS_TYPES 第幾種） // 1.19.0 打太久：剩下的撤退了
  tdev: { e: 'n' }, // 1.11.0 路上有狀況（DRIVE_EVENTS 第幾個）：投票要不要停車
  tdevc: { e: 'n', c: 'n' }, // 1.11.0 決定了（0 停車、1 不停）
  tdevfx: { e: 'n', c: 'n', safe: 'bool', pass: 'bool' }, // 1.11.0 拿到了、扣了（safe：大犁撞得開；pass：多一個乘客）
  troof: { x: 'pos', y: 'pos', tx: 'pos', ty: 'pos', t: 'n', k: 'n' }, // 1.10.0 一隻殭屍上了車頂（tx、ty：從哪裡下來；t 幾秒後；k 1：跳屍跳上來的）
  troofDrop: { x: 'pos', y: 'pos' }, // 1.10.0 車頂的殭屍跳下來了
  tsplash: { x: 'pos', y: 'pos', kill: 'bool' }, // 1.10.0 長橋：殭屍掉進河裡（kill：被踹下去的）
  thorde: {}, // 火車模式（0.85）：搜刮站時間到了，屍潮來了
  twhistle: { go: 'bool' }, // 火車模式（0.79）：搜刮站的汽笛（go：決定了，要開車了）
  tdeposit: { id: 'id', fuel: 'n', wood: 'n', parts: 'n', tammo: 'n', shells: 'n', mats: 'n', steel: 'n' }, // 1.25.0 steel：鐵板 // 火車模式（0.79）：帶回來的煤袋、木板放下了（0.80：零件、砲塔彈藥箱）
  tevent: { e: 'n', c: 'n', r: 'n', u: 'bool' }, // 火車模式（0.82）：事件決定了（e 哪一個、c 選了哪一個、r 機率走哪一邊）
  tbuy: { id: 'id', k: 'n' }, // 火車模式（0.81）：跟商人買了第 k 種
  tsell: { id: 'id', k: 'n', n: 'n', parts: 'n' }, // 1.25.0 賣了幾個第 k 種貴重品（TVAL_IDS），換到幾個零件
  tbuild: { what: 'n', lv: 'n', by: 'id', x: 'pos', y: 'pos', k: 'n', m: 'n' }, // 1.46.0 what 6：改裝（m：TMOD 的第幾種） // 1.26.0 k：哪一種（TKINDS）；what 5：火焰塔加滿燃料
  tplan: { slot: 'n', k: 'n', by: 'id', x: 'pos', y: 'pos' }, // 1.26.0 空的砲塔座換成要蓋第 k 種（B）
  tspike: { by: 'id', wi: 'n', renew: 'bool', x: 'pos', y: 'pos' }, // 1.27.0 誰在第 wi 扇窗外裝了尖刺護欄（renew：換新的）
  tspikeBreak: { wi: 'n', x: 'pos', y: 'pos' }, // 1.27.0 尖刺護欄磨壞了
  ttool: { what: 'n', by: 'id', x: 'pos', y: 'pos' }, // 1.32.1 工作台做的工具：what 0 放了釘板、1 加固了窗戶、2 補了鍋爐、3 幫乘客穿了護具、4 釘板踩壞了
  tcabdoor: { what: 'n', by: 'id', hp: 'n', x: 'pos', y: 'pos' }, // 1.31.5 鍋爐房前面的安全門：what 0 裝了、1 被打（hp 剩幾成）、2 打爛了、3 修了一點
  thorn: { by: 'id', n: 'n', x: 'pos', y: 'pos' }, // 1.28.0 誰拉了驅屍汽笛、嚇跑幾隻
  tvent: { by: 'id', n: 'n', x: 'pos', y: 'pos' }, // 1.28.0 誰開了蒸汽噴口、燙到幾隻 // 火車模式（0.80）：砲塔 0 蓋好、1 修好、2 裝了一箱子彈、3 升級、4 自己裝了一箱（1.15.0 Lv5，by -1）
  tturretDry: { x: 'pos', y: 'pos' }, // 火車模式（0.80）：砲塔沒子彈了
  tcraft: { id: 'id', r: 'n' }, // 火車模式（0.79）：工作台做了一個簡易繃帶（0.89：r 第幾個配方，data/trainmelee.js 的 RECIPES）
  taffix: { id: 'id', k: 'n', off: 'bool' }, // 火車模式（0.89）：工作台幫手上的近戰武器加了（off：拿掉了）第 k 種詞條（TAFFIX_KEYS）
  tbench: { id: 'id' },
  talarm: { go: 'bool', x: 'pos', y: 'pos' }, // 火車模式（0.91）：警報屍開始叫（go：叫完了，屍潮提早來）
  tlootgo: { left: 'n' },
  tscavenge: { big: 'bool', left: 'n' }, // 火車模式（0.92）：車站守住了，車門打開（下車偷偷搜） // 火車模式（0.91）：有人下車了，搜刮站開始倒數 // 火車模式（0.89）：在工作台按 E（打開製作畫面）
  tleft: { id: 'id' }, // 火車模式（0.79）：開車的時候不在車上，被丟在站上
  zover: { won: 'n', round: 'n', train: 'bool' },
  zpts: { id: 'id', n: 'pts' },
  zboard: { x: 'pos', y: 'pos', n: 'n', fix: 'bool' },
  zbuy: { id: 'id', x: 'pos', y: 'pos' },
  zgun: { id: 'id', weapon: 'item' }, // 神秘箱也會給誘餌娃娃（不是槍）
  zdoor: { door: 'sid', x: 'pos', y: 'pos', area: 'text', by: 'id' },
  zbox: { x: 'pos', y: 'pos', open: 'bool', leave: 'bool', arrive: 'bool' },
  zrespawn: { id: 'id', x: 'pos', y: 'pos' },
  zleap: { id: 'id', x: 'pos', y: 'pos' }, // 跳屍蹲低準備撲
  zgrab: { id: 'id', by: 'id', x: 'pos', y: 'pos' }, // 纏人屍抓住了誰
  zhookW: { id: 'id', x: 'pos', y: 'pos' }, // 勾人屍舉手準備丟鉤子
  zhookFly: { id: 'id', x: 'pos', y: 'pos' }, // 勾人屍把鉤子丟出去
  zhook: { id: 'id', by: 'id', x: 'pos', y: 'pos' }, // 勾人屍勾到了誰
  zturret: { id: 'id', x: 'pos', y: 'pos', flame: 'bool' }, // 放下機槍塔（flame：火焰塔）
  zturretEnd: { x: 'pos', y: 'pos' }, // 機槍塔收掉
  zturretHit: { x: 'pos', y: 'pos' }, // 機槍塔被殭屍打（火花）
  zturretBreak: { train: 'bool', id: 'id', x: 'pos', y: 'pos', flame: 'bool' }, // 機槍塔被打壞了（id：放的人；flame：火焰塔）
  zturretFix: { id: 'id', x: 'pos', y: 'pos', fuel: 'bool' }, // 機槍塔修好了（id：修的人；fuel：火焰塔加滿燃料）
  zturretUp: { id: 'id', x: 'pos', y: 'pos', level: 'n', flame: 'bool' }, // 升級了（id：升的人；level：升到第幾級）
  zvest: { x: 'pos', y: 'pos' }, // 盔甲屍的防彈衣被打壞了
  inject: { id: 'id', x: 'pos', y: 'pos' }, // 敵人打了一針（聲音）
  stimEnd: { id: 'id', item: 'item' }, // 自己的針效果結束了（副作用開始）
  zfuelOut: { id: 'id', x: 'pos', y: 'pos' }, // 火焰塔沒燃料了（id：放的人）
  zflame: { x: 'pos', y: 'pos', angle: 'ang' }, // 火焰塔噴火（聲音）
  zboss: { kind: 'beast', x: 'pos', y: 'pos' }, // Boss 出場
  zbossDown: { kind: 'beast', by: 'id' }, // 打倒 Boss
  zsummon: { id: 'id', x: 'pos', y: 'pos' }, // 喚屍者叫殭屍出來
  zsplit: { id: 'id', x: 'pos', y: 'pos' }, // 縫合怪裂開
  zslamW: { id: 'id', kind: 'beast', x: 'pos', y: 'pos' }, // 巨屍、霧之母準備跺地／尖叫
  zslam: { id: 'id', kind: 'beast', x: 'pos', y: 'pos', r: 'blast' }, // 震下來了
  zvanish: { id: 'id', x: 'pos', y: 'pos', on: 'bool' }, // 消失在霧裡／出來了
  ztrap: { i: 'n', on: 'bool', x: 'pos', y: 'pos' }, // 陷阱開了／關了
  ping: { id: 'id', name: 'name', k: 'pingKind', x: 'pos', y: 'pos' }, // 標記（滑鼠中鍵）
  say: { id: 'id', kind: 'beast', line: 'sayKey', v: 'n', x: 'pos', y: 'pos' }, // 敵人說話（只送哪一種話、第幾句，字在 data/voices.js）
  // 加班回合（殭屍模式的彩蛋）
  zotCast: { id: 'id', k: 'otSkill', x: 'pos', y: 'pos', ff: 'bool' }, // AI wang 出招（ff：隊友的子彈打得到彼此）
  zotHit: { k: 'otMark', x: 'pos', y: 'pos' }, // 大餅、K 棒砸下來，高鐵撞到人
  zotPie: { id: 'id', x: 'pos', y: 'pos' }, // 走到畫的餅上：是畫的
  zotLamp: { x: 'pos', y: 'pos', on: 'bool', by: 'id' }, // 朱老師的燈開了／關了
  zotRehire: { id: 'id', x: 'pos', y: 'pos' }, // CCW 被回聘
  zotFine: { id: 'id', x: 'pos', y: 'pos' }, // 慣老闆：這個還好吧（回滿血）
  zotCall: { kind: 'otStaff', x: 'pos', y: 'pos' }, // AI wang 叫一個同事（小 Boss）來加班
  zotEnd: { how: 'otEnd', down: 'bool' }, // 加班結束：pay 薪資單、leave 下班了
  // 搶劫模式（0.64）
  hsAlarm: { why: 'n' }, // 警報響了（why：為什麼，stealth.js 的 ALARM_WHY）
  hsPhase: { phase: 'n', wave: 'n' }, // 突擊、喘息開始（phase：heist.js 的 HS_PHASES 第幾個）
  hsSecure: { id: 'id', kind: 'bagKind', n: 'n', x: 'pos', y: 'pos' }, // 一袋搬上車（n：一共幾袋）
  hsOpen: { x: 'pos', y: 'pos', kind: 'n' }, // 金庫門、保險櫃鑽開了
  hsCard: { id: 'id', x: 'pos', y: 'pos' }, // 拿到門禁卡
  hsCardDoor: { id: 'id', x: 'pos', y: 'pos' }, // 門禁門打開
  hsBack: { id: 'id', x: 'pos', y: 'pos' }, // 被捕的人回來了
  hsOver: { won: 'n', pay: 'money' }, // 結束（pay：每個人分到多少）
  hsJam: { x: 'pos', y: 'pos' }, // 鑽頭卡住了
  hsDrill: { id: 'id', x: 'pos', y: 'pos' }, // 裝上鑽頭
  hsFix: { id: 'id', x: 'pos', y: 'pos' }, // 修好鑽頭
  hsDep: { id: 'id', kind: 'n', x: 'pos', y: 'pos' }, // 放下部署物（kind：heist.js 的 DEP_KINDS 第幾個）
  hsBag: { id: 'id', kind: 'bagKind' }, // 自己撿起一袋
  hsUse: { id: 'id', kind: 'n', left: 'n' }, // 自己用了醫療包、彈藥包（left：還剩幾次）
  hsAmmo: { id: 'id', kind: 'n' }, // 自己撿到子彈盒（kind 0）、閃光彈（1，0.71）
  hsSmash: { id: 'id', x: 'pos', y: 'pos' }, // 打破珠寶櫃
  hsGlass: { x: 'pos', y: 'pos' }, // 0.70 窗戶被打破
  hsSentry: { id: 'id', kind: 'n', x: 'pos', y: 'pos' }, // 0.72 砲塔：0 收回、1 補了子彈、2 修好、3 被打壞（id：誰的）
  hsThrow: { id: 'id', x: 'pos', y: 'pos' }, // 丟袋子
  hsDodge: { id: 'id', x: 'pos', y: 'pos' }, // 幽靈閃過一發子彈
  hsEcm: { x: 'pos', y: 'pos' }, // 干擾器發出一陣干擾
  // 0.66 潛入
  hsMask: { id: 'id' }, // 自己戴好面具了
  hsPager: { x: 'pos', y: 'pos' }, // 保全的呼叫器響了（屍體在哪裡）
  hsPagerOk: { id: 'id', n: 'n', max: 'n' }, // 回了呼叫器（n：這一局回了幾次、max：最多幾次）
  hsTie: { id: 'id', x: 'pos', y: 'pos' }, // 把平民綁起來
  hsScream: { id: 'id', x: 'pos', y: 'pos' }, // 平民尖叫、跑去報警
  hsCamDead: { x: 'pos', y: 'pos' }, // 監視器被打壞
  hsLoop: { id: 'id' }, // 保全室的電腦：監視器重播畫面
  hsCode: { id: 'id' }, // 問出金庫密碼
  // 0.74 潛入改版
  hsEscort: { id: 'id', by: 'id' }, // 保全發現你在員工區（沒戴面具）：走過來要請你出去
  hsWarn: { id: 'id', by: 'id', t: 'n' }, // 被保全抓到：t 秒內離開員工區（第二次就算可疑）
  hsCamCall: { id: 'id', ok: 'n' }, // 監視器拍到你在員工區：保全室叫保全過來看（ok：有人過來）
  hsOpDown: {}, // 看監視器的保全倒了：監視器沒人看
  hsPick: { id: 'id', x: 'pos', y: 'pos' }, // 撬開員工區的後門
  // 0.75 屍袋、制伏
  hsBody: { id: 'id', x: 'pos', y: 'pos', n: 'n' }, // 屍體裝進屍袋（n：還剩幾個屍袋）
  hsDump: { id: 'id', x: 'pos', y: 'pos' }, // 屍袋藏好了（垃圾子母車、逃亡車）
  hsSubdue: { id: 'id', x: 'pos', y: 'pos' }, // 從背後制伏保全、綁起來
  // 0.67 特殊警察、人質
  hsTaseW: { id: 'id', x: 'pos', y: 'pos' }, // 電擊特警舉槍（嗶嗶聲）
  hsTase: { id: 'id', by: 'id', x: 'pos', y: 'pos' }, // 被電到了（id：被電的人）
  hsCloak: { id: 'id', x: 'pos', y: 'pos' }, // 隱形人衝過來（電流的嗡嗡聲）
  hsKick: { id: 'id', by: 'id', x: 'pos', y: 'pos' }, // 被隱形人踢倒
  hsShield: { x: 'pos', y: 'pos' }, // 子彈打在盾牌上
  hsTrade: { id: 'id', who: 'id', x: 'pos', y: 'pos' }, // 交換人質（who：回來的人）
  hsLocker: { id: 'id', kind: 'n', x: 'pos', y: 'pos' }, // 0.68 打開證物櫃（kind：BAG_KINDS 的第幾個 + 1，0 是空的）
  hsFile: { id: 'id' }, // 0.68 檔案室的電腦查出關鍵證物在哪一櫃
};

// 一則畫面狀態裡，每一種事件最多收幾個（房主送一大堆爆炸也不會把畫面卡住）
const CAP = { tmhit: 32, tmpush: 16, tmswing: 16, tmend: 16, tmburst: 4, tmslam: 4, hsBody: 4, hsDump: 4, hsSubdue: 4, hsEscort: 4, hsWarn: 4, hsCamCall: 4, hsOpDown: 1, hsPick: 4, hsLocker: 8, hsFile: 1, hsTaseW: 4, hsTase: 4, hsCloak: 4, hsKick: 4, hsShield: 32, hsTrade: 4, hsMask: 4, hsPager: 4, hsPagerOk: 4, hsTie: 8, hsScream: 8, hsCamDead: 4, hsLoop: 1, hsCode: 1, hsAlarm: 1, hsPhase: 2, hsOver: 1, hsOpen: 2, hsCard: 2, hsCardDoor: 2, hsDrill: 2, hsJam: 4, hsFix: 4, hsBack: 4, hsDep: 4, hsUse: 4, hsAmmo: 4, hsBag: 4, hsEcm: 4, hsSecure: 8, hsSmash: 8, hsGlass: 16, hsSentry: 8, hsThrow: 8, hsDodge: 8, zflame: 8, zretreat: 48, ping: 10, say: 16, zpts: 64, zboard: 32, zap: 16, twinzap: 8, zchain: 8, zblast: 8, explode: 4, smoke: 4, flash: 4, ignite: 4, blinded: 4, fracture: 4, charge: 4, stun: 4, throw: 8, land: 8, join: 8, leave: 8, muzzle: 64, hit: 64, bulletEnd: 64, noise: 96, death: 32 };
const DEFAULT_CAP = 24;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 檢查一個欄位。回傳 undefined 表示整個事件要丟掉
function field(kind, v, size) {
  switch (kind) {
    case 'id':
      return Number.isInteger(v) ? v : -1;
    case 'pos':
    case 'pos?':
      if (!isNum(v)) return kind === 'pos' ? undefined : null;
      return clamp(v, -8, size + 8);
    case 'ang':
      return isNum(v) ? v : 0;
    case 'bool':
      return v === true;
    case 'ar':
      return Number.isInteger(v) && v >= 0 && v <= 5 ? v : -1;
    case 'gun':
      return typeof v === 'string' && Object.hasOwn(WEAPONS, v) ? v : undefined;
    case 'melee':
      return typeof v === 'string' && Object.hasOwn(MELEE, v) ? v : undefined;
    case 'item':
      return typeof v === 'string' && Object.hasOwn(ITEMS, v) ? v : null;
    case 'rarity':
      return typeof v === 'string' && Object.hasOwn(RARITY, v) ? v : 'common';
    case 'beast':
      return typeof v === 'string' && Object.hasOwn(ENEMIES, v) ? v : undefined;
    case 'text':
      return cleanText(v);
    case 'name':
      return cleanName(v);
    case 'sid':
      return typeof v === 'string' ? v.slice(0, 8) : '';
    case 'exKind':
      return typeof v === 'string' && EXTRACT_KINDS.has(v) ? v : 'always';
    case 'limb':
      return v === 'arm' ? 'arm' : 'leg';
    case 'unit':
      return isNum(v) ? clamp(v, 0, 1) : 0;
    case 'throwKind':
      return typeof v === 'string' && THROW_KINDS.has(v) ? v : 'frag';
    case 'hitKind':
      return v === 'wall' ? 'wall' : 'body';
    case 'reach':
      return isNum(v) ? clamp(v, 0.1, 3) : 1;
    case 'blast':
      return isNum(v) ? clamp(v, 0.5, 12) : 6;
    case 'dmg':
      return isNum(v) ? clamp(v, 0, 1000) : 0;
    case 'noiseR':
      return isNum(v) ? clamp(v, 0, 200) : null;
    case 'n':
      return isNum(v) ? clamp(v, 0, 1000) : 0;
    case 'money':
      return Number.isInteger(v) ? clamp(v, 0, 1e8) : 0;
    case 'bagKind':
      return typeof v === 'string' && BAG_KINDS.includes(v) ? v : undefined;
    case 'pts':
      return Number.isInteger(v) ? clamp(v, -100000, 100000) : 0;
    case 'path':
    case 'path?': {
      // 雷電槍的電流：最多 12 個點，每個點都是座標（path?：沒有也可以）
      if (!Array.isArray(v)) return kind === 'path' ? undefined : null;
      const pts = v.slice(0, 12).filter((q) => Array.isArray(q) && isNum(q[0]) && isNum(q[1])).map((q) => [clamp(q[0], -8, size + 8), clamp(q[1], -8, size + 8)]);
      return pts.length >= 2 ? pts : kind === 'path' ? undefined : null;
    }
    case 'tmKind':
      return typeof v === 'string' && TM_KINDS.includes(v) ? v : 'sweep';
    case 'tmCls':
      return typeof v === 'string' && TM_CLASS_KEYS.includes(v) ? v : 'medium';
    case 'tmSnd':
      return typeof v === 'string' && TM_SOUNDS.includes(v) ? v : 'blunt';
    case 'sign':
      return v === -1 ? -1 : 1;
    case 'ptype':
      return Number.isInteger(v) && v >= 0 && v < PASS_TYPES.length ? v : 0; // 0.94 乘客的種類
    case 'seq':
      return Number.isInteger(v) && v >= 0 && v < 2 ** 31 ? v : -1; // 0.93.1 近戰動作的編號
    case 'arc':
      return isNum(v) ? clamp(v, 0, Math.PI * 2) : Math.PI / 2;
    case 'len':
      return isNum(v) ? clamp(v, 0.1, 6) : 1;
    case 'secs':
      return isNum(v) ? clamp(v, 0, 5) : 0;
    case 'papLv':
      return Number.isInteger(v) ? clamp(v, 1, PAP_PRICES.length) : 1;
    case 'perk':
      return typeof v === 'string' && Object.hasOwn(PERKS, v) ? v : undefined;
    case 'drop':
      return typeof v === 'string' && (DROP_KINDS.includes(v) || TDROP_KINDS.includes(v)) ? v : undefined; // 1.12.0 火車模式的掉落也算
    case 'tmat':
      return typeof v === 'string' && TMAT_KEYS.includes(v) ? v : null; // 沒有（不是材料）、不認得：不送這一欄
    case 'sayKey':
      return typeof v === 'string' && LINE_KEYS.includes(v) ? v : undefined;
    case 'otStaff':
      return typeof v === 'string' && OT_STAFF.includes(v) ? v : undefined;
    case 'otSkill':
      return typeof v === 'string' && OT_SKILLS.includes(v) ? v : undefined;
    case 'otMark':
      return typeof v === 'string' && OT_MARKS.includes(v) ? v : undefined;
    case 'otEnd':
      return typeof v === 'string' && OT_ENDS.includes(v) ? v : undefined;
    case 'spKind':
      return typeof v === 'string' && SPECIAL_KINDS.includes(v) ? v : null;
    case 'pingKind':
      return typeof v === 'string' && PING_KINDS.includes(v) ? v : undefined;
    default:
      return undefined;
  }
}

function cleanNoise(n, w, h) {
  if (!n || typeof n !== 'object' || typeof n.kind !== 'string' || !NOISE_KINDS.has(n.kind)) return null;
  if (!isNum(n.x) || !isNum(n.y) || !isNum(n.radius)) return null;
  return {
    id: Number.isInteger(n.id) ? n.id : 0,
    x: clamp(n.x, -8, w + 8),
    y: clamp(n.y, -8, h + 8),
    radius: clamp(n.radius, 0, 200),
    kind: n.kind,
    sourceId: Number.isInteger(n.sourceId) ? n.sourceId : -1,
    time: isNum(n.time) ? n.time : 0,
  };
}

// 檢查一則畫面狀態裡的事件列表，回傳檢查過的新事件
export function cleanEvents(list, w, h) {
  const out = [];
  const count = {};
  for (const ev of list.slice(0, 256)) {
    if (!ev || typeof ev !== 'object' || typeof ev.type !== 'string') continue;
    const type = ev.type;
    if (type !== 'noise' && !Object.hasOwn(S, type)) continue;
    count[type] = (count[type] ?? 0) + 1;
    if (count[type] > (CAP[type] ?? DEFAULT_CAP)) continue;
    if (type === 'noise') {
      const noise = cleanNoise(ev.noise, w, h);
      if (noise) out.push({ type, noise });
      continue;
    }
    const clean = { type };
    let ok = true;
    for (const [k, kind] of Object.entries(S[type])) {
      const size = k === 'y' || k === 'sy' || k === 'fromY' ? h : k === 'pts' ? Math.max(w, h) : w;
      const v = field(kind, ev[k], size);
      if (v === undefined) {
        ok = false;
        break;
      }
      if (v !== null) clean[k] = v;
    }
    if (ok) out.push(clean);
  }
  return out;
}
