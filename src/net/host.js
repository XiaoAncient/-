import { DOWNED, reviveTime } from '../sim/combat.js';
import { playerHearMul } from '../sim/noise.js';
import { createWorld, stepWorldMulti, addPlayer, removePlayer, emptyInput, teamList, spawnNear } from '../sim/world.js';
import { sanitizeInput } from '../sim/player.js';
import { timeLeft, raidTime, raidEndAt, updateRaid } from '../sim/raid.js';
import { sameTeam, hasTeam } from '../sim/entity.js';
import { GAME_VERSION, SIM_HZ } from '../config.js';
import { WEAPONS } from '../data/items.js';
import { MAX_PLAYERS, VIEW_RANGE, EVENT_RANGE, HELLO_TIMEOUT, MAX_MSGS_PER_SEC, MSG_BURST, FLOOD_KICK, INPUT_IDLE, JOIN_MIN_LEFT, NEXT_RAID_DELAY, SILENT_KICK, LOBBY_AUTO_START, MAX_INFLIGHT, EVQ_MAX, cleanName, cleanCode, mergeInputs, holdInput, r3, THROW_CODES } from './protocol.js';
import { mapDef, cleanMapId, MAP_IDS } from '../data/maps.js';
import { ITEMS, RARITY } from '../data/items.js';
import { OPAQUE, OPAQUE_NO_BUSH } from '../sim/tiles.js';
import { lineClear, coverHides } from '../sim/visibility.js';
import { smokeBlocks } from '../sim/throwables.js';
import { zoneOf } from '../sim/zones.js';
import { VISION } from '../config.js';
import { TDROP_KINDS } from '../data/train.js';
import { zombiesLeft, ZM, DROP_KINDS, rollTime, TURRET, turretMaxHp, FLAME, fuelPct, turretLevel } from '../sim/zombies.js';
import { OT_MARKS, OT_ENDS, OT_STAFF } from '../data/overtime.js';
import { ENEMIES } from '../data/enemies.js';
import { SPECIAL_KINDS } from '../data/specials.js';
import { TRACER_CALS } from '../data/tracers.js';
import { lampFx } from '../sim/light.js';
import { HS_PHASES, DEP_KINDS, setHeistDiff } from '../sim/heist.js';
import { ALARM_WHY } from '../sim/stealth.js';
import { BAG_KINDS, CLASS_IDS, HOLD_KINDS, DEPLOYS } from '../data/heist.js';
import { TM, CAR_IDS, LOCO_UP_IDS, RAID_KINDS, TKINDS, TSPIKE, CABDOOR, WINX, TSPEC } from '../data/train.js';
import { cleanAff } from '../data/trainfaction.js';
import { leftBehind, inTrain, doorStation, emptyBoxIds } from '../sim/trainloot.js';
import { trainDay, daySend } from '../sim/trainsight.js';
import { trainBuy, trainSell } from '../sim/traintrade.js';
import { depotCar, depotLup, depotWinBr, depotTspec } from '../sim/traincars.js';
import { trainCraftItem, trainAffix } from '../sim/traincraft.js';
import { TMAT_KEYS } from '../data/trainmelee.js';
import { tmEncodeAct, tmEncodeHold, tmEncodeDown, tmEncodeFull } from '../sim/trainmelee.js';
import { passEncode, passEncodeList } from '../sim/trainpass.js';
import { publicRun, nextWorldRun, nextPeople, stationSeed, trainVote, trainPick, TRAIN_PHASES, REWARD_KINDS, personOf, uniqueName, keepSpot, placeAt, swapRec, trainIntroStart, trainIntroDone, trainIntroWait, setLoco, setFog, startRun, setBps } from '../sim/trainrun.js';
import { hasLoco, locoId, cleanLocos, cleanFog, cleanBps } from '../data/trainmeta.js';
import { TU_KINDS, TMOD, TAIM, TDROP, TBOLT, TRAP_KINDS } from '../data/train.js';
import { cleanStart, startCost } from '../data/train.js';

// 1.48.2 全面審查：身上的東西（失蹤的保險用）、這一局結束時他的結果（'x' 撤離、'd' 死了／失蹤、'' 還在）
function carried(p) {
  return [...(p.weapons ?? []), p.melee, p.armor, p.helmet, p.backpack, ...(p.inv ?? [])].filter(Boolean);
}
function endRes(p) {
  return p?.result?.extracted ? 'x' : p?.dead || p?.result ? 'd' : '';
}

const ZSTATES = ['pre', 'active', 'break', 'over', 'calm']; // calm：火車模式（0.77）打完了、休息站、補給站
const RESET_COOLDOWN = 30; // 同一張地圖重置時間之後，幾秒內不能再重置
const ZOMBIE_MAX_PLAYERS = 4; // 殭屍模式最多 4 個人

// 這一局最多幾個人（殭屍模式、搶劫模式 4 個；0.76 火車模式 5 個）
function maxPlayers(world) {
  if (world.zm?.train) return TM.maxPlayers;
  return world.zm || world.hs ? ZOMBIE_MAX_PLAYERS : MAX_PLAYERS;
}

// 殭屍模式、搶劫模式：這一場還剩多久能加入（結束了就是 0；不然當作很久）
function joinLeft(world) {
  if (world.zm) return world.zm.over ? 0 : 99999;
  if (world.hs) return world.hs.over ? 0 : 99999;
  return timeLeft(world);
}

// 殭屍模式、搶劫模式（回合制、沒有時間限制、結束了幾秒後換新的一場）
function modeOver(world) {
  return world.zm?.over ?? world.hs?.over ?? null;
}

// 有位置的事件送給多遠的人（聽得到、看得到的範圍；送太遠，改過的遊戲就能知道牆後面的人在哪）
const EVENT_RADIUS = { say: 26, zap: 30, zblast: 30, zchain: 40, throw: 12, land: 16, lunge: 16, bite: 16, smoke: 24, charge: 30, stun: 30, swing: 20, slash: 20, ignite: 30 };

// 開房的那一邊（純邏輯，不碰網路）：跑這一局的遊戲邏輯，收每個人的輸入，每一步把畫面狀態送給每個人。
// 網路的部分在 tools/lanhost.mjs：它把每個連線包成 { send, close }，收到的文字交給 message()。
//
// 安全：別人送來的東西一律當成不可信任。
//   - 訊息解析失敗、格式不對、太頻繁：記一次違規，太多次就斷線
//   - 輸入用 sanitizeInput 整理、裝備用 sanitizeLoadout 檢查、名字用 cleanName 清理
//   - 送回去的都是數字和固定格式的資料；名字在畫面上只用 textContent 顯示

export const ID_EVENTS = new Set(['tbed', 'tammoRack', 'tmcharged', 'tmtired', 'tmlost', 'tcraft', 'taffix', 'tbench', 'hsMask', 'hsEscort', 'hsWarn', 'hsCamCall', 'hsBag', 'hsUse', 'hsAmmo', 'zpts', 'zgun', 'zbuy', 'zperk', 'zammo', 'zpap', 'notice', 'reveal', 'pickup', 'equip', 'moved', 'useStart', 'healed', 'bleedStart', 'bleedStop', 'stimEnd', 'dryfire', 'repaired', 'extracted', 'alerted', 'reloaded', 'fracture', 'boneFixed', 'blinded', 'burnStart', 'extinguish']);
const ALL_DROPS = [...DROP_KINDS, ...TDROP_KINDS]; // 1.12.0 地上的掉落：殭屍模式的、火車模式的（連線送第幾個）
const DROP_SEND = TDROP.max + TBOLT.max; // 1.46.1 審查：弩砲的箭另外算（不擠掉零件、砲塔彈藥箱）
export const GLOBAL_EVENTS = new Set(['powerOn', 'txtrap', 'tlure', 'tmodpick', 'tman', 'tmortar', 'tcrane', 'tcranedrop', 'ttide', 'tquarrel', 'tquarrelEnd', 'tallyhelp', 'tallybye', 'taff', 'tgift', 'tprank', 'ttroubleoff', 'tsteal', 'tnurse', 'tcarNew', 'tswap', 'tpassGone', 'traid', 'traidGone', 'tleg', 'tturretOff', 'tdev', 'tdevc', 'tdevfx', 'troof', 'trwd', 'tlup', 'tswitch', 'tseg', 'tpay', 'tdepot', 'tcar', 'twinup', 'twinbr', 'twinx', 'ttspec', 'tammoBoom', 'tboilup', 'tboiler', 'tboom', 'tfix', 'tmile', 'tvoteopen', 'tpassgo', 'tpasswait', 'tpasson', 'tpassoff', 'tpassdie', 'tpasslost', 'tpassheal', 'tintro', 'tscavenge', 'talarm', 'tlootgo', 'thorde', 'tevent', 'tbuy', 'tsell', 'tplan', 'tspike', 'tspikeBreak', 'tcabdoor', 'ttool', 'thorn', 'tvent', 'tvoted', 'treward', 'tpick', 'tgear', 'tfuelOut', 'twhistle', 'tdeposit', 'tleft', 'tbuild', 'tturretDry', 'hsOpDown', 'hsPick', 'hsLocker', 'hsFile', 'hsTrade', 'hsPager', 'hsPagerOk', 'hsCamDead', 'hsLoop', 'hsCode', 'hsAlarm', 'hsPhase', 'hsSecure', 'hsOpen', 'hsCard', 'hsCardDoor', 'hsBack', 'hsOver', 'hsJam', 'hsDrill', 'hsFix', 'hsDep', 'zpowerOff', 'extractOpen', 'extractClose', 'join', 'leave', 'downed', 'revived', 'zround', 'zroundEnd', 'zover', 'zdoor', 'zrespawn', 'zpower', 'zpickup', 'zgrab', 'zhook', 'zboss', 'zbossDown', 'ztrap', 'zotCast', 'zotLamp', 'zotRehire', 'zotEnd', 'zotCall']); // z…：殭屍模式（回合、開門、重來）大家都要知道 // 倒地、扶起：只有合作模式有，隊友都要知道
const POS_EVENTS = new Set(['tcaralarm', 'tclimb', 'tpsay', 'tloot', 'twinzap', 'zacidw', 'tpasscry', 'tpasshurt', 'tmswing', 'tmend', 'tmhit', 'tmwhiff', 'tmshove', 'tmpush', 'tmslam', 'tmburst', 'hsBody', 'hsDump', 'hsSubdue', 'hsTaseW', 'hsTase', 'hsCloak', 'hsKick', 'hsShield', 'hsTie', 'hsScream', 'hsSmash', 'hsGlass', 'hsSentry', 'hsThrow', 'hsDodge', 'hsEcm', 'hit', 'armorBreak', 'death', 'slash', 'swing', 'bulletEnd', 'generatorStart', 'lunge', 'bite', 'throw', 'land', 'smoke', 'charge', 'stun', 'barrierBreak', 'ignite', 'zboard', 'zbox', 'zdrop', 'zspit', 'zacid', 'zscream', 'zdog', 'zap', 'zblast', 'zchain', 'zleap', 'zturret', 'zturretEnd', 'zturretHit', 'zturretBreak', 'zturretFix', 'zturretUp', 'zvest', 'inject', 'zfuelOut', 'zflame', 'zhookW', 'zhookFly', 'zretreat', 'zjump', 'zsummon', 'zsplit', 'zslamW', 'zslam', 'zvanish', 'say', 'zotHit', 'zotPie', 'zotFine', 'tkick', 'tdebris', 'tsmash', 'troofDrop', 'tsplash']);

export class GameHost {
  // map：哪一張地圖（data/maps.js 的 id），或 'rotate' 每一局換一張
  // mode：'ffa' 各自為戰、'coop' 合作（同一間房的人全部是隊友：打到隊友傷害減半，小地圖上看得到隊友）
  // lobby：有大廳（加入的人先在大廳按「準備好」，開始之後才進去；開始之後晚到的人直接進這一局）
  // hostKey：房主的密碼（只有開房的那台電腦拿得到）；帶著它加入的人可以按開始。沒有房主在大廳時，大家都準備好就自動開始
  // squads：伺服器的一般地圖（0.52）：這一局一直開著，進來的人選單人（直接進去）或組隊（先進組隊房間，隊長按開始才一起進去，同一隊的是隊友）
  // leader：大廳、組隊房間的隊長是第一個進來的人（隊長走了換下一個）；大家都準備好了隊長按開始（伺服器的殭屍模式、組隊）
  // snapEvery：每幾步送一次畫面狀態（伺服器是 SNAP_EVERY，每秒 30 次；只開一間測試的時候每一步都送）
  constructor({ seed, code, name = '霧嵐林場', map = 'forest', mode = 'ffa', lobby = false, hostKey = null, squads = false, leader = false, snapEvery = 1 }) {
    this.code = code;
    this.snapEvery = Number.isInteger(snapEvery) && snapEvery >= 1 && snapEvery <= 6 ? snapEvery : 1;
    this.useLobby = lobby === true;
    this.squads = squads === true;
    this.leaderMode = leader === true || this.squads;
    this.teamSeq = 0; // 第幾隊（組隊開始時加一）
    this.lastReset = -Infinity; // 上次重置時間的步數（30 秒內只能重置一次）
    this.hostKey = typeof hostKey === 'string' && hostKey.length >= 16 ? hostKey : null;
    this.ticks = 0; // 房主自己數的步數（大廳時遊戲不跑，world.tick 不會動）
    this.mode = mode === 'coop' || mapDef(cleanMapId(map)).zombies || mapDef(cleanMapId(map)).heist ? 'coop' : 'ffa'; // 殭屍模式、搶劫模式一定是合作
    this.name = cleanName(name);
    this.mapMode = map === 'rotate' ? 'rotate' : cleanMapId(map);
    this.raidNo = 0; // 第幾局（換局時加一）
    this.sessions = new Set();
    this.ended = false;
    this.newRaid(seed);
  }

  newRaid(seed) {
    this.raidNo++;
    this.seed = seed >>> 0;
    // 輪流：第 1 局霧嵐林場、第 2 局黑石礦場、第 3 局市區…
    this.mapId = this.mapMode === 'rotate' ? MAP_IDS[(this.raidNo - 1) % MAP_IDS.length] : this.mapMode;
    this.world = createWorld(this.seed, null, { players: 0, map: this.mapId });
    this.world.coop = this.mode === 'coop' || Boolean(this.world.zm) || Boolean(this.world.hs); // 殭屍模式、搶劫模式一定是合作
    this.phase = this.useLobby ? 'lobby' : 'raid'; // 大廳時遊戲不跑、時間不算
    this.autoT = 0;
    this.lobbyDirty = true;
    this.world.map.changes.length = 0;
    this.pristine = Uint8Array.from(this.world.map.block); // 開局時的地圖，用來算「改過哪些格子」
    this.world.events.length = 0;
    this.evBuf = []; // 還沒送出去的事件、地圖改動（0.53：每 snapEvery 步送一次）
    this.tickets = new Map(); // 組隊的回隊證（0.63）：證 → { team 哪一隊, id 拿著它的人 }；死掉的人帶著它回到這一局
    this.mapBuf = new Set();
    for (const s of this.sessions ?? []) {
      s.evk = [];
      s.evq = [];
      s.mpq = new Set();
    }
  }

  // 新連線：send(text) 送訊息、close() 斷線
  connect(send, close) {
    // wait：等 hello 等了幾步（用自己的計數，不看 world.time：開新的一局時 world.time 會歸零）
    // idle：幾步沒收到輸入　player：自己的角色（撤離後會從這一局拿掉，但還是要把結果送給他）
    // sent：送了幾則畫面狀態　got：他說收到第幾則了　ackIn：處理到他的第幾個輸入　evq、mpq：網路跟不上先不送的事件、地圖改動
    const sess = { send, close, stage: 'hello', id: null, player: null, wait: 0, idle: 0, silent: 0, tokens: MSG_BURST, flood: 0, queue: [], last: emptyInput(), strikes: 0, msgs: 0, invSig: '', lootSig: '', badCode: false, sent: 0, got: 0, ackIn: -1, evk: [], evq: [], mpq: new Set() };
    this.sessions.add(sess);
    return sess;
  }

  // 網路跟不上先不送：事件留著等下次。和他有關的（他自己的、他打的、大家都要知道的）另外放，不會被別人的槍聲擠掉；
  // 別人的私人事件（提示、撿到東西）本來就不會送給他，直接不要
  hold(sess, events, mapIdx) {
    for (const e of events) {
      if (isMine(e, sess.id)) sess.evk.push(e);
      else if (!ID_EVENTS.has(e.type)) sess.evq.push(e);
    }
    if (sess.evk.length > EVQ_MAX) sess.evk.splice(0, sess.evk.length - EVQ_MAX);
    if (sess.evq.length > EVQ_MAX) sess.evq.splice(0, sess.evq.length - EVQ_MAX);
    for (const i of mapIdx) sess.mpq.add(i);
  }

  // 他說收到第幾則畫面狀態了（只收合理的：比之前的大、不超過送出去的）
  gotSnap(sess, a) {
    if (Number.isInteger(a) && a > sess.got && a <= sess.sent) sess.got = a;
  }

  strike(sess) {
    if (++sess.strikes >= 5) this.kick(sess);
  }

  kick(sess, text) {
    if (text) this.sendTo(sess, { t: 'x', text });
    this.disconnect(sess);
    sess.close();
  }

  sendTo(sess, msg) {
    try {
      sess.send(JSON.stringify(msg));
    } catch {
      // 送不出去就算了，斷線會另外處理
    }
  }

  message(sess, text) {
    if (!this.sessions.has(sess)) return;
    // 沒有令牌了：這則丟掉（不處理、不解析）；一秒內丟太多就是洗版
    if (sess.tokens < 1) {
      if (++sess.flood > FLOOD_KICK) this.kick(sess, '訊息太多，已經斷線');
      return;
    }
    sess.tokens -= 1;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return sess.stage === 'hello' ? this.kick(sess) : this.strike(sess);
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return sess.stage === 'hello' ? this.kick(sess) : this.strike(sess);
    sess.silent = 0; // 有收到東西：連線還在
    if (sess.stage === 'hello') {
      if (msg.t === 'info') return this.info(sess, msg);
      if (msg.t !== 'hello') return this.kick(sess);
      return this.hello(sess, msg);
    }
    if (sess.stage === 'lobby') return this.lobbyMessage(sess, msg);
    if (sess.stage !== 'play') return;
    if (msg.t === 'in') {
      const inp = sanitizeInput(msg.i);
      if (Number.isInteger(msg.q) && msg.q >= 0) inp.q = msg.q; // 第幾個輸入（處理完告訴他，他那邊自己的角色才對得齊）
      this.gotSnap(sess, msg.a);
      if (sess.queue.length >= 8) sess.queue[sess.queue.length - 1] = mergeInputs(sess.queue[sess.queue.length - 1], inp);
      else sess.queue.push(inp);
    } else if (msg.t === 'claim') {
      this.sendTo(sess, { t: 'ins', back: this.claimInsurance(sess) }); // 死了、要離開：保險
    } else if (msg.t === 'watch') {
      this.watch(sess, msg.dir); // 觀戰：換下一個（死掉、撤離之後才可以）
    } else if (msg.t === 'gear' || msg.t === 'loco' || msg.t === 'fog' || msg.t === 'tstart' || msg.t === 'diff') {
      // 大廳裡改了保險、選的車頭、霧濃度、出發的時候、難度，開始之後才送到：已經進去了，不理（不算違規；1.6.1 審查）
    } else if (msg.t === 'p') {
      // 「我還在」：視窗縮小時畫面不更新、不送輸入，但連線還在
      this.gotSnap(sess, msg.a);
    } else if (msg.t === 'vote') {
      // 火車模式（0.77）：投票（路線、休息站）。不合規矩的票（不是投票的時候、去不了的站）不理，不算違規
      if (this.world.zm?.train && sess.id !== null) trainVote(this.world, sess.id, msg.c);
    } else if (msg.t === 'intro') {
      // 火車模式（0.93）：玩法介紹看完了（按了「開始」）
      if (this.world.zm?.train && sess.id !== null) trainIntroDone(this.world, sess.id);
    } else if (msg.t === 'pick') {
      // 火車模式（0.77.1）：獎勵畫面選一個（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) trainPick(this.world, sess.id, msg.i);
    } else if (msg.t === 'buy') {
      // 火車模式（0.81）：跟商人買東西（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) trainBuy(this.world, sess.id, msg.i);
    } else if (msg.t === 'sell') {
      // 1.25.0 火車模式：賣貴重品給商人（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) trainSell(this.world, sess.id, msg.k);
    } else if (msg.t === 'tspec') {
      // 1.33.0 機廠：砲塔的專精（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) depotTspec(this.world, sess.id, msg.k);
    } else if (msg.t === 'winbr') {
      // 1.32.0 機廠：窗戶的最後一級選哪一種（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) depotWinBr(this.world, sess.id, msg.k);
    } else if (msg.t === 'lup') {
      // 1.7.0 機廠：車頭升級（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) depotLup(this.world, sess.id, msg.k);
    } else if (msg.t === 'car') {
      // 火車模式（0.98）：機廠加掛車廂（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) depotCar(this.world, sess.id, msg.k);
    } else if (msg.t === 'craft') {
      // 火車模式（0.89）：工作台做第 r 個配方（不合規矩的不理）
      if (this.world.zm?.train && sess.id !== null) trainCraftItem(this.world, sess.id, msg.r);
    } else if (msg.t === 'affix') {
      // 火車模式（0.89）：工作台幫手上的近戰武器加、拿掉詞條
      if (this.world.zm?.train && sess.id !== null) trainAffix(this.world, sess.id, msg.k, msg.off === true);
    } else if (msg.t === 'bye') {
      this.disconnect(sess);
      sess.close();
    } else {
      this.strike(sess);
    }
  }

  // 查詢：這一局還剩多久、幾個人（要知道房號才能查），回答完就斷線
  info(sess, msg) {
    if (msg.v !== GAME_VERSION) return this.kick(sess, `版本不同：房主是 ${GAME_VERSION}`);
    if (cleanCode(msg.code) !== this.code) {
      sess.badCode = true;
      return this.kick(sess, '房號不對');
    }
    const players = [...this.sessions].filter((s) => s.stage === 'play' || s.stage === 'lobby').length;
    this.sendTo(sess, { t: 'i', name: this.name, left: r3(joinLeft(this.world)), total: this.world.zm || this.world.hs ? 0 : raidTime(this.world), zr: this.world.zm ? (this.world.zm.train ? this.world.zm.train.run.station + 1 : this.world.zm.round) : undefined, hw: this.world.hs ? this.world.hs.wave : undefined, players, max: maxPlayers(this.world), raid: this.raidNo, v: GAME_VERSION, map: this.mapId, mapName: mapDef(this.mapId).name, mode: this.mode, phase: this.phase });
    this.disconnect(sess);
    sess.close();
  }

  hello(sess, msg) {
    if (this.ended) return this.kick(sess, '這一局已經結束了');
    // 別人送來的東西不能直接 String()：{"toString":1} 這種物件會讓轉換丟例外
    const theirs = typeof msg.v === 'string' ? msg.v.slice(0, 16) : '不明';
    if (msg.v !== GAME_VERSION) return this.kick(sess, `版本不同：房主是 ${GAME_VERSION}，你是 ${theirs}。請更新到同一個版本。`);
    if (cleanCode(msg.code) !== this.code) {
      sess.badCode = true; // 讓 lanhost 記下猜錯一次（它會限制猜錯的次數）
      return this.kick(sess, '房號不對');
    }
    const playing = [...this.sessions].filter((s) => s.stage === 'play' || s.stage === 'lobby').length;
    if (playing >= maxPlayers(this.world)) return this.kick(sess, `房間滿了（最多 ${maxPlayers(this.world)} 人）`);
    const join = { name: cleanName(msg.name), loadout: msg.loadout ?? undefined, upgrades: msg.upgrades ?? undefined, heist: msg.heist ?? undefined, tal: msg.tal ?? undefined, locos: msg.locos ?? undefined, fogMax: msg.fogMax ?? undefined, ups: msg.ups ?? undefined, miles: msg.miles ?? undefined, bps: msg.bps ?? undefined }; // 1.43.0 bps：解鎖的藍圖（房長的才有用） // 1.3.0 ups：出發升級；miles：有多少里程（房長出發的時候花） // 1.2.0 fogMax：霧濃度開到第幾級（房長的才有用） // 1.1.0 locos：解鎖的車頭（房長的才有用：大廳選車頭） // heist：搶劫模式帶的（addPlayer → heist.js 的 cleanPick 檢查）；tal：1.0.0 火車模式的天賦（addPlayer → cleanTal 檢查）
    sess.isHost = this.hostKey !== null && msg.hostKey === this.hostKey; // 開房的那台電腦（大廳按開始、殭屍模式的加班測試）
    // 組隊死掉的人回到這一局（0.63）：帶著回隊證，和還活著的隊友同一隊、出生在隊友旁邊
    if (this.squads && this.phase !== 'lobby' && msg.rejoin !== undefined) return this.rejoin(sess, join, msg.rejoin);
    // 還在大廳：先等，開始的時候才進去。組隊（伺服器的一般地圖）：先進組隊房間，隊長按開始才一起進去
    if (this.phase === 'lobby' || (this.squads && msg.squad === true)) {
      sess.stage = 'lobby';
      sess.join = join;
      sess.ready = false;
      sess.squad = this.phase !== 'lobby';
      this.lobbyDirty = true;
      return;
    }
    // 這一局快結束了：不讓人加入（等下一局）
    if (modeOver(this.world)) return this.kick(sess, `這一場結束了，${NEXT_RAID_DELAY} 秒後${this.useLobby ? '回到大廳' : '開始新的一場'}`);
    const left = timeLeft(this.world);
    if (left < JOIN_MIN_LEFT) return this.kick(sess, `這一局只剩 ${Math.ceil(left)} 秒，${Math.ceil(left + NEXT_RAID_DELAY)} 秒後${this.useLobby ? '回到大廳' : '開始新的一局'}`);
    this.spawn(sess, join);
  }

  // 回到隊伍（0.63）：回隊證要對、拿著它的人死了、隊友還有人活著（沒撤離）、時間還夠
  rejoin(sess, join, key) {
    const t = typeof key === 'string' && /^[0-9a-f]{32}$/.test(key) ? this.tickets.get(key) : undefined;
    if (!t) return this.kick(sess, '回不了隊伍：這一局已經結束了，或不是這一局的隊伍');
    if (!this.world.byId.get(t.id)?.dead) return this.kick(sess, '回不了隊伍：只有死掉的人可以回去');
    const alive = this.world.players.filter((q) => q.team === t.team && !q.dead && !q.result);
    if (!alive.length) return this.kick(sess, '回不了隊伍：隊友都不在了（死掉或撤離了）');
    const left = timeLeft(this.world);
    if (left < JOIN_MIN_LEFT) return this.kick(sess, `這一局只剩 ${Math.ceil(left)} 秒，回不了隊伍`);
    this.tickets.delete(key);
    this.spawn(sess, join, t.team, alive.find((q) => !q.downed) ?? alive[0]);
  }

  // 進這一局：帶進來的裝備由 addPlayer 檢查（沒帶就用起始裝備）。team：組隊（同一隊的一起出生、是隊友）
  // mate：回到隊伍的人出生在這個隊友旁邊（0.63）
  // trainRec：火車模式（0.77）換站的時候，這個人的樣子（身上的東西、生命；死掉的醒來）；station：換站（歡迎訊息加上 st，加入的人換世界、不用重新進來）
  spawn(sess, join, team = null, mate = null, trainRec = null, station = false) {
    if (this.world.zm?.train && !station) join = { ...join, name: uniqueName(this.world, join.name) }; // 火車模式：名字不重複（換站、離開又回來都是照名字）
    const p = addPlayer(this.world, { ...join, team, ...(mate ? { spawn: spawnNear(this.world, mate) } : {}), ...(trainRec ? { trainRec } : {}) });
    // 組隊：給他一張回隊證（死掉之後帶著它回到這一局；只有他自己收到）
    let rj;
    if (team !== null && this.squads) {
      rj = ticketKey();
      if (rj) this.tickets.set(rj, { team, id: p.id });
    }
    sess.join = null;
    // 保了險的東西（記號）：他死了以後，離開時屍體上還在的會收回去還他
    sess.insTokens = new Set([...p.weapons, p.melee, p.armor, p.helmet, p.backpack, ...p.inv].filter((it) => it && it.ins).map((it) => it.ins));
    sess.stage = 'play';
    sess.id = p.id;
    sess.player = p;
    const map = this.world.map;
    const diff = [];
    for (let i = 0; i < map.block.length; i++) if (map.block[i] !== this.pristine[i]) diff.push([i, map.block[i]]);
    const T = this.world.zm?.train;
    const run = T ? { run: { ...publicRun(T.run), cars: T.lay.cars.map((c) => c.type), ...(T.lay.flatX ? {} : { lups: (publicRun(T.run).lups ?? []).filter((k) => k !== 'flatx') }) } } : {}; // 1.36.1 審查：平車擴充下一段路才掛上（之前加入的人多兩個砲塔座） // 火車模式（0.77）：這一趟旅程現在在哪一站；0.99.1 cars：這一站真的掛著的（在機廠剛買的照 tn[20]，下一段路才掛上）
    this.sendTo(sess, { t: 'w', id: p.id, seed: this.seed, mapId: this.mapId, v: GAME_VERSION, tick: this.world.tick, time: r3(this.world.time), map: diff, coop: this.mode === 'coop', sq: p.team !== null ? 1 : 0, raid: this.raidNo, ...(rj ? { rj } : {}), ...run, ...(station ? { st: 1 } : {}) });
  }

  // 火車模式（0.77）：換到下一站（新的世界），大家留在連線上。照名字把每個人的樣子帶過去，重新送「歡迎」（st：換站）；
  // 換站的時候不在的人（斷線了）記下來，下一站回來照舊（死掉的人醒來）
  // 0.78：站 → 開車 → 下一站（nextWorldRun）。火車在每一張地圖的位置都一樣：活著的人站在原地；死掉的人到了下一站才醒來
  nextStation() {
    const old = this.world;
    const run = nextWorldRun(old);
    const wake = !run.drive;
    const left = []; // 0.79 搜刮站：開車的時候不在車上的人（被丟在站上：算死掉，下一站醒來）
    const gone = nextPeople(old); // 換站的時候不在的人（照名字）
    this.seed = stationSeed(run);
    this.world = createWorld(this.seed, null, { players: 0, map: this.mapId, run });
    this.world.coop = true;
    this.world.map.changes.length = 0;
    this.pristine = Uint8Array.from(this.world.map.block);
    this.evBuf = [];
    this.mapBuf = new Set();
    for (const s of this.sessions) {
      s.evk = [];
      s.evq = [];
      s.mpq = new Set();
      s.seen = new Map();
      s.watch = null;
      s.invSig = ''; // 新的世界：身上的東西、搜刮面板一定重新送（不然內容剛好一樣就不送，加入的人手上沒有槍）
      s.lootSig = '';
      s.teSig = ''; // 1.16.1 審查：眼尖的空箱子清單也重新送（新的車站剛好跟上一站一樣就不送，加入的人每個箱子都畫叉）
      if (s.stage !== 'play' || !s.player) continue;
      // 每個人帶自己的樣子（不是照名字找：名字一樣的人不會拿錯）
      const dropped = leftBehind(old, s.player);
      const rec = { ...swapRec(s.player, run), ...(dropped ? { dead: true } : {}) };
      const at = keepSpot(s.player, old); // 0.98 old：加掛了車廂，在駕駛室的跟著往前移
      gone.delete(s.player.name);
      this.spawn(s, { name: s.player.name, tal: s.player.tal, ups: s.player.ups }, null, null, rec, true); // 1.0.0 天賦跟著到下一站（1.3.0 出發升級也是）
      placeAt(this.world, this.world.byId.get(s.id) ?? s.player, at);
      if (dropped) left.push(s.id);
    }
    this.world.events.length = 0; // 重新放進來的「加入」不要每一站都跳提示
    for (const id of left) this.world.events.push({ type: 'tleft', id });
    // 0.84 審查：離開的位置只在同一站有用；在搜刮站離開的時候人在車外：一樣被丟在站上
    const lootOld = doorStation(old.zm.train); // 1.9.1 審查：獎勵關卡也是（1.12.0 精英站、終點站的車門也是）
    this.world.zm.train.gone = new Map([...gone].slice(-8).map(([n, g]) => [n, { ...g, at: null, wake: wake || g.wake === true, ...(lootOld && g.at && !inTrain(g.at, old) ? { dead: true } : {}) }]));
  }

  // 保險：他死了的話，把屍體上還在、他保了險的東西收走，回傳記號（被別人撿走的不在屍體上，就回不來）。只算一次
  //   1.48.2 全面審查：失蹤的只算還在他身上的（之前全部送回來：先丟給隊友再等時間到，會變成兩份）
  claimInsurance(sess) {
    const p = this.world.byId.get(sess.id) ?? sess.player;
    const back = [];
    if (!p || !p.dead || !sess.insTokens || !sess.insTokens.size) return back;
    const c = this.world.containers.find((k) => k.kind === 'corpse' && k.entityId === sess.id);
    if (p.corpse === undefined) {
      for (const it of carried(p)) if (it.ins && sess.insTokens.has(it.ins)) back.push(it.ins); // 失蹤（時間到）：沒有屍體，身上的跟著消失
    } else if (c) {
      for (let i = c.items.length - 1; i >= 0; i--) {
        const it = c.items[i];
        if (!it || !it.ins || !sess.insTokens.has(it.ins)) continue;
        back.push(it.ins);
        c.items.splice(i, 1);
        if (i < c.revealed) c.revealed--;
      }
    }
    sess.insTokens.clear();
    return back;
  }

  // 觀戰：死掉或撤離之後，看還活著的人（合作模式大家都是隊友；各自為戰看所有人）。dir：-1 上一個、1 下一個、0 目前這個
  watch(sess, dir) {
    const me = this.world.byId.get(sess.id) ?? sess.player;
    if (!me || !(me.dead || me.result)) return;
    // 組隊（不是整間合作）：只看得到隊友，不然死了可以看著敵人幫隊友報位置
    const mates = hasTeam(this.world, me) && !this.world.coop;
    const list = this.world.players.filter((q) => q.id !== sess.id && !q.dead && !q.result && (!mates || sameTeam(this.world, me, q))).sort((a, b) => a.id - b.id);
    if (!list.length) {
      sess.watch = null;
      return;
    }
    const step = dir === -1 ? -1 : dir === 1 ? 1 : 0;
    const i = list.findIndex((q) => q.id === sess.watch);
    sess.watch = list[i < 0 ? 0 : (i + step + list.length) % list.length].id;
  }

  // 正在看的人（死了、撤離了就換下一個）
  watched(sess, p) {
    if (sess.watch === undefined || sess.watch === null || !p || !(p.dead || p.result)) return null;
    let v = this.world.byId.get(sess.watch);
    if (!v || v.kind !== 'player' || v.dead || v.result) {
      this.watch(sess, 1);
      v = sess.watch !== null ? this.world.byId.get(sess.watch) : null;
    }
    return v ?? null;
  }

  // 大廳裡的人：準備好、（房主）開始
  lobbyMessage(sess, msg) {
    if (msg.t === 'ready') {
      sess.ready = msg.on === true;
      this.lobbyDirty = true;
    } else if (msg.t === 'start') {
      if (Array.isArray(msg.bps) && sess.join && this.phase === 'lobby') sess.join.bps = cleanBps(msg.bps); // 1.43.0 房長現在解鎖了哪些藍圖（跟 hello 一樣是他自己的存檔）
      if (this.isLeader(sess) && this.canStart()) {
        if (this.phase === 'lobby') this.startRaid();
        else if (sess.squad) this.startSquad();
      }
    } else if (msg.t === 'loco') {
      // 1.1.0 火車模式的車頭：房長在大廳選（要是他解鎖了的；開始之後不能改）。locos：在大廳的時候去機務段解鎖了新的（跟 hello 一樣是他自己的存檔）
      if (Array.isArray(msg.locos) && sess.join && this.phase === 'lobby') sess.join.locos = cleanLocos(msg.locos);
      if (this.world.zm?.train && this.phase === 'lobby' && this.isLeader(sess) && hasLoco(sess.join?.locos, msg.id)) {
        this.loco = locoId(msg.id);
        this.lobbyDirty = true;
      }
    } else if (msg.t === 'tstart') {
      // 1.3.0 出發的時候加掛、升級一節（房長選、花房長的里程；里程不夠的不算；null：不加）
      if (Number.isInteger(msg.miles) && sess.join && this.phase === 'lobby') sess.join.miles = Math.max(0, msg.miles);
      const o = cleanStart(msg.opt);
      if (this.world.zm?.train && this.phase === 'lobby' && this.isLeader(sess) && (!o || startCost(o) <= (Number.isInteger(sess.join?.miles) ? sess.join.miles : 0))) {
        this.startOpt = o;
        this.startBy = sess;
        this.lobbyDirty = true;
      }
    } else if (msg.t === 'fog') {
      // 1.2.0 火車模式的霧濃度：房長在大廳選（他開到的等級以內；開始之後不能改）。fogMax：他現在開到第幾級（跟 hello 一樣是他自己的存檔）
      if (Number.isInteger(msg.fogMax) && sess.join && this.phase === 'lobby') sess.join.fogMax = cleanFog(msg.fogMax);
      if (this.world.zm?.train && this.phase === 'lobby' && this.isLeader(sess) && Number.isInteger(msg.n) && msg.n >= 0 && msg.n <= cleanFog(sess.join?.fogMax)) {
        this.fog = cleanFog(msg.n);
        this.lobbyDirty = true;
      }
    } else if (msg.t === 'diff') {
      // 搶劫模式的難度（0.67）：房長在大廳選（開始之後不能改）
      if (this.world.hs && this.phase === 'lobby' && this.isLeader(sess)) {
        setHeistDiff(this.world, msg.d);
        this.lobbyDirty = true;
      }
    } else if (msg.t === 'gear') {
      // 大廳裡買了保險：帶進去的裝備換成新的（進去的時候 addPlayer 一樣會檢查）
      if (msg.loadout && typeof msg.loadout === 'object' && !Array.isArray(msg.loadout) && sess.join) sess.join.loadout = msg.loadout;
    } else if (msg.t === 'p') {
      // 「我還在」
    } else if (msg.t === 'bye') {
      this.disconnect(sess);
      sess.close();
    } else {
      this.strike(sess);
    }
  }

  lobbySessions() {
    return [...this.sessions].filter((s) => s.stage === 'lobby');
  }

  allReady() {
    const lobby = this.lobbySessions();
    return lobby.length > 0 && lobby.every((s) => s.ready);
  }

  // 可以按開始的人：隊長（第一個進來的；leaderMode），或帶著房主密碼的人
  isLeader(sess) {
    return this.leaderMode ? this.lobbySessions()[0] === sess : sess.isHost === true;
  }

  // 1.3.0 出發的時候加掛、升級一節：房長選的（房長換人了：不算，新房長要自己選、自己付）
  trainStartOpt() {
    const lead = this.lobbySessions().find((s) => this.isLeader(s));
    return lead && this.startBy === lead && this.startOpt && startCost(this.startOpt) <= (Number.isInteger(lead.join?.miles) ? lead.join.miles : 0) ? this.startOpt : null;
  }

  // 開始的時候照新的旅程重蓋第一站（1.3.0 出發的時候加掛了一節：火車變長）。大廳的時候還沒有人在裡面
  rebuildStation(run) {
    this.world = createWorld(this.seed, null, { players: 0, map: this.mapId, run });
    this.world.coop = true;
    this.world.map.changes.length = 0;
    this.pristine = Uint8Array.from(this.world.map.block);
    this.world.events.length = 0;
    this.evBuf = [];
    this.mapBuf = new Set();
  }

  // 1.2.0 火車模式這一趟的霧濃度：房長選的（房長換人了，新的房長還沒開到這一級：他開到的最高那一級）
  trainFog() {
    const lead = this.lobbySessions().find((s) => this.isLeader(s));
    return lead ? Math.min(cleanFog(this.fog), cleanFog(lead.join?.fogMax)) : 0;
  }

  // 1.1.0 火車模式這一趟的車頭：房長選的（房長換人了，新的房長沒解鎖這一個：舊蒸汽）
  trainLoco() {
    const lead = this.lobbySessions().find((s) => this.isLeader(s));
    return lead && hasLoco(lead.join?.locos, this.loco) ? locoId(this.loco) : 'steam';
  }

  // 組隊：這一局快結束了，不能開始（等下一局）
  squadLate() {
    return this.phase !== 'lobby' && (this.world.zm || this.world.hs ? Boolean(modeOver(this.world)) : timeLeft(this.world) < JOIN_MIN_LEFT);
  }

  // 火車模式（0.76）：大廳裡至少要幾個人才能開始（單人只有測試網址）
  minPlayers() {
    return this.world.zm?.train ? TM.minPlayers : 1;
  }

  // 可以開始了嗎：隊長模式是「其他人都準備好了」（隊長自己按開始就算）；房主模式是大家都準備好
  canStart() {
    const lobby = this.lobbySessions();
    if (!lobby.length || this.squadLate()) return false;
    if (this.phase === 'lobby' && lobby.length < this.minPlayers()) return false; // 火車模式：2 個人以上
    if (!this.leaderMode) return this.allReady();
    return lobby.every((s, i) => i === 0 || s.ready);
  }

  // 組隊房間的人一起進這一局：同一隊（一起出生、是隊友），其他人（單人進來的、別的隊伍）都是敵人
  startSquad() {
    if (this.phase === 'lobby' || this.squadLate()) return;
    const team = ++this.teamSeq;
    for (const s of this.lobbySessions()) this.spawn(s, s.join, team);
    this.lobbyDirty = true;
  }

  // 伺服器的房間清單用：這一間現在的狀態（剩多久、幾個人、在組隊房間等的、裡面活著的）
  roomInfo() {
    const world = this.world;
    const live = [...this.sessions].filter((s) => s.stage === 'play' || s.stage === 'lobby');
    return {
      id: this.mapId,
      left: r3(joinLeft(world)),
      total: world.zm || world.hs ? 0 : raidTime(world),
      zr: world.zm ? (world.zm.train ? world.zm.train.run.station + 1 : world.zm.round) : undefined, // 火車模式（0.77）：第幾站
      hw: world.hs ? world.hs.wave : undefined, // 搶劫模式：第幾波（0：警報還沒響）
      hd: world.hs ? world.hs.diff : undefined, // 搶劫模式的難度（0.67）
      players: live.length,
      max: maxPlayers(world),
      phase: this.phase,
      lobby: this.lobbySessions().length,
      inside: world.players.filter((p) => !p.dead && !p.result).length,
      raid: this.raidNo, // 第幾局（回到隊伍的按鈕：同一局才有）
    };
  }

  // 時間重置（伺服器的一般地圖）：裡面沒有活著的人才可以；還連著的人（死了停在結算畫面的）請他離開，開新的一局。
  // 在組隊房間等的人不用離開（開始的時候進新的這一局）。回傳錯誤訊息（成功是 null）
  resetRaid() {
    if (this.world.zm || this.world.hs || this.useLobby) return '這裡不能重置時間';
    const alive = this.world.players.filter((p) => !p.dead && !p.result).length;
    if (alive) return `裡面還有 ${alive} 個人，沒人的時候才能重置`;
    const wait = Math.ceil(RESET_COOLDOWN - (this.ticks - this.lastReset) / SIM_HZ);
    if (wait > 0) return `剛重置過，${wait} 秒後才能再重置`;
    this.lastReset = this.ticks;
    for (const s of [...this.sessions]) {
      if (s.stage !== 'play') continue;
      this.sendTo(s, { t: 'end', reason: 'raid', ins: this.claimInsurance(s) });
      this.disconnect(s);
      s.close();
    }
    this.newRaid((this.seed * 1103515245 + 12345) >>> 0);
    return null;
  }

  // 開始：大廳裡的人照加入的順序進去
  startRaid() {
    if (this.phase !== 'lobby') return;
    this.phase = 'raid';
    this.autoT = 0;
    const train = Boolean(this.world.zm?.train);
    const lead = train ? this.lobbySessions().find((s) => this.isLeader(s)) : null;
    const opt = train ? this.trainStartOpt() : null;
    if (train) {
      if (opt) this.rebuildStation(startRun({ ...publicRun(this.world.zm.train.run) }, opt)); // 1.3.0 出發的時候加掛、升級一節（照新的旅程重蓋第一站）
      setLoco(this.world, this.trainLoco()); // 1.1.0 房長選的車頭（鍋爐的血量；歡迎訊息的 run 帶著它，加入的人畫一樣的車頭）
      setFog(this.world, this.trainFog()); // 1.2.0 房長選的霧濃度
      setBps(this.world, lead?.join?.bps); // 1.43.0 房長解鎖的藍圖：這一趟全隊都能蓋
    }
    for (const s of this.lobbySessions()) this.spawn(s, s.join);
    if (opt && lead?.id !== null && lead?.id !== undefined) {
      // 1.3.0 房長付里程（他自己的存檔：收到這個事件扣掉）；大家看得到出發的時候加了什麼
      this.world.events.push({ type: 'tpay', id: lead.id, n: startCost(opt), k: opt.k === 'add' ? 0 : 1, t: opt.k === 'add' ? CAR_IDS.indexOf(opt.id) : ['living', 'flat'].indexOf(opt.id) });
      this.startOpt = null; // 付過了：下一趟要重新選
    }
    if (this.world.zm?.train) trainIntroStart(this.world); // 0.93 火車模式：先看玩法介紹，大家都看完第一波才開始倒數
  }

  // 大廳：沒有房主在（伺服器.bat，或房主離開了）時，大家都準備好就倒數自動開始；有變動就告訴大廳裡的人
  tickLobby() {
    const lobby = this.lobbySessions();
    const hostHere = lobby.some((s) => s.isHost);
    const auto = !this.leaderMode && !hostHere; // 隊長模式：一定是隊長按開始
    if (auto && this.allReady()) {
      if (this.autoT <= 0) {
        this.autoT = LOBBY_AUTO_START;
        this.lobbyDirty = true;
      }
      const before = Math.ceil(this.autoT);
      this.autoT -= 1 / SIM_HZ;
      if (this.autoT <= 0) return this.startRaid();
      if (Math.ceil(this.autoT) !== before) this.lobbyDirty = true;
    } else if (this.autoT > 0) {
      this.autoT = 0; // 有人取消準備、有新的人進來：重新倒數
      this.lobbyDirty = true;
    }
    if (!this.lobbyDirty && this.ticks % (SIM_HZ * 2) !== 0) return;
    this.lobbyDirty = false;
    const ready = this.canStart();
    const players = lobby.map((s, i) => ({ name: s.join.name, ready: this.leaderMode ? i === 0 || s.ready : s.ready, host: this.leaderMode ? i === 0 : s.isHost }));
    const squad = this.phase !== 'lobby';
    for (const s of lobby) {
      const lead = this.isLeader(s);
      this.sendTo(s, {
        t: 'lobby',
        players: players.map((q, i) => (lobby[i] === s ? { ...q, you: true } : q)),
        isHost: lead,
        canStart: lead && ready,
        auto,
        lead: this.leaderMode,
        squad,
        left: squad && !this.world.zm && !this.world.hs ? r3(timeLeft(this.world)) : 0,
        late: this.squadLate(),
        countdown: this.autoT > 0 ? Math.ceil(this.autoT) : 0,
        mode: this.mode,
        diff: this.world.hs ? this.world.hs.diff : undefined, // 搶劫模式的難度（0.67）
        loco: this.world.zm?.train ? this.trainLoco() : undefined, // 1.1.0 火車模式的車頭（房長選的）
        fog: this.world.zm?.train ? this.trainFog() : undefined, // 1.2.0 火車模式的霧濃度（房長選的）
        start: this.world.zm?.train ? this.trainStartOpt() : undefined, // 1.3.0 出發的時候加掛、升級一節（房長選的）
        need: this.minPlayers() > 1 ? this.minPlayers() : undefined, // 火車模式（0.76）：至少要幾個人
        map: this.mapId,
      });
    }
  }

  // 連線層的回應（pong）：連線還在
  alive(sess) {
    sess.silent = 0;
  }

  // 斷線或離開：角色從這一局消失（已經死掉的屍體留著）
  disconnect(sess) {
    if (!this.sessions.has(sess)) return;
    this.sessions.delete(sess);
    if (sess.id !== null) removePlayer(this.world, sess.id);
    if (sess.stage === 'lobby') this.lobbyDirty = true;
    sess.stage = 'gone';
  }

  // 開房的人結束：大家都算撤離成功（東西保留）
  end(reason = 'host') {
    this.ended = true;
    for (const sess of [...this.sessions]) {
      this.sendTo(sess, { t: 'end', reason, ins: this.claimInsurance(sess) });
      this.disconnect(sess);
      sess.close();
    }
  }

  tick() {
    this.ticks++;
    const world = this.world;
    const inputs = new Map();
    for (const sess of this.sessions) {
      // 令牌慢慢補回來；洗版的計數每秒重算
      sess.tokens = Math.min(MSG_BURST, sess.tokens + MAX_MSGS_PER_SEC / SIM_HZ);
      if (this.ticks % SIM_HZ === 0) sess.flood = 0;
      if (sess.stage === 'hello' && ++sess.wait > HELLO_TIMEOUT * SIM_HZ) {
        this.kick(sess);
        continue;
      }
      if (sess.stage !== 'play' && sess.stage !== 'lobby') continue;
      if (++sess.silent > SILENT_KICK * SIM_HZ) {
        this.kick(sess, '太久沒有回應，已經斷線');
        continue;
      }
      if (sess.stage === 'lobby') continue;
      let inp;
      // 一陣子沒收到輸入（視窗縮小、網路卡住）：放開所有按鍵，不要一直跑、一直開槍
      if (!sess.queue.length) inp = ++sess.idle > INPUT_IDLE * SIM_HZ ? emptyInput() : holdInput(sess.last);
      else {
        sess.idle = 0;
        inp = sess.queue.shift();
        // 累積太多（網路卡了一下）：合併掉，不要越來越延遲
        while (sess.queue.length > 2) inp = mergeInputs(inp, sess.queue.shift());
        if (Number.isInteger(inp.q)) sess.ackIn = inp.q;
      }
      sess.last = inp;
      inputs.set(sess.id, inp);
    }
    if (this.phase === 'lobby') return this.tickLobby();
    // 有房間的殭屍模式：開始之後大家都走了（第 1 回合還沒開始，這一場不會自己結束）：回到房間
    if (this.useLobby && (world.zm || world.hs) && !world.players.length && ![...this.sessions].some((s) => s.stage === 'play')) {
      this.newRaid((this.seed * 1103515245 + 12345) >>> 0);
      return;
    }
    // 伺服器的地圖（0.52）：裡面沒有人的時候只跑時間（撤離點、火車照時間開關），敵人停著不動，省電腦
    if (this.squads && !world.players.length) idleStep(world);
    else stepWorldMulti(world, inputs);
    if (world.zm?.train?.swap) return this.nextStation(); // 火車模式（0.77）：開到下一站了
    if (this.squads) this.tickLobby();
    // 換局：時間到之後幾秒，還連著的人（死掉、失蹤、撤離後停在結算畫面）都請他離開，開新的一局。
    // 要先斷線再換世界，不然編號會和新一局的人重複
    // 殭屍模式：沒有時間限制，結束（全滅或撐過最後一回合）之後幾秒換新的一場
    // 0.62：這一局第一次有人進下水道，整局的時間重新計算（raidEndAt 跟著往後）
    const endAt = world.zm ? (world.zm.overAt ?? Infinity) : world.hs ? (world.hs.overAt ?? Infinity) : raidEndAt(world);
    if (world.time >= endAt + NEXT_RAID_DELAY) {
      for (const s of [...this.sessions]) {
        if (s.stage !== 'play') continue;
        this.sendTo(s, { t: 'end', reason: 'raid', ins: this.claimInsurance(s), res: endRes(s.player) }); // 1.48.2 res：這一局他是撤離了、還是死了／失蹤（快照卡住沒收到的時候照這個算）
        this.disconnect(s);
        s.close();
      }
      this.newRaid((this.seed * 1103515245 + 12345) >>> 0);
      return;
    }
    // 0.53：事件、地圖改動先收起來，每 snapEvery 步送一次
    const map = world.map;
    for (const e of world.events.splice(0)) this.evBuf.push(e);
    for (const i of map.changes.splice(0)) this.mapBuf.add(i);
    if (this.ticks % this.snapEvery !== 0) return;
    const events = this.evBuf.splice(0);
    const mapIdx = [...this.mapBuf];
    this.mapBuf.clear();
    for (const sess of this.sessions) {
      if (sess.stage !== 'play') continue;
      // 網路跟不上（送出去的還有很多沒收到）：這次先不送，事件、地圖改動留給下次。
      // 從來沒說過收到第幾則的（舊的寫法、測試）照舊一直送
      if (sess.got > 0 && sess.sent - sess.got >= MAX_INFLIGHT) {
        this.hold(sess, events, mapIdx);
        continue;
      }
      let evs = events;
      if (sess.evk.length || sess.evq.length) {
        // 和他有關的放前面（用戶端一次最多收 256 個）
        evs = sess.evk.concat(events.filter((e) => isMine(e, sess.id)), sess.evq, events.filter((e) => !isMine(e, sess.id)));
        sess.evk = [];
        sess.evq = [];
      }
      let idx = mapIdx;
      if (sess.mpq.size) {
        for (const i of mapIdx) sess.mpq.add(i);
        idx = [...sess.mpq];
        sess.mpq.clear();
      }
      this.sendTo(sess, this.snapshot(sess, evs, idx.map((i) => [i, map.block[i]])));
    }
  }

  // 這個角色要不要送給他：看得到才送（和畫面同一套規則：貼身的灌木、煙也擋不住；遠的會被牆、樹、灌木、煙擋住）
  canShow(p, e) {
    const map = this.world.map;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d <= VISION.nearRadius + 0.5) return lineClear(map, OPAQUE_NO_BUSH, p.x, p.y, e.x, e.y);
    if (smokeBlocks(this.world, p.x, p.y, e.x, e.y)) return false;
    if (coverHides(map, p.x, p.y, e)) return false; // 蹲在沙包後面
    if (lineClear(map, OPAQUE, p.x, p.y, e.x, e.y)) return true;
    // 身體的兩側：躲在牆角、樹幹後面只露出一半也看得到
    const r = (e.radius ?? 0.34) * 0.9;
    const nx = (-(e.y - p.y) / d) * r;
    const ny = ((e.x - p.x) / d) * r;
    return lineClear(map, OPAQUE, p.x, p.y, e.x + nx, e.y + ny) || lineClear(map, OPAQUE, p.x, p.y, e.x - nx, e.y - ny);
  }

  // 搶劫模式（0.69）：隊友的視野共享：活著、還在這一局的隊友看得到也送（畫面上只畫在隊友的視野裡：renderer.js 的 mateLamps）
  teamSees(p, e) {
    if (!this.world.hs) return false;
    for (const q of this.world.players) if (q !== p && q !== e && !q.dead && !q.result && this.canShow(q, e)) return true;
    return false;
  }

  // 這一步要不要把這個角色送給他：看得到，或是 0.2 秒內看得到過
  shownTo(sess, p, e) {
    const t = this.world.time;
    sess.seen ??= new Map();
    // 1.31.3 火車模式的白天：外面全亮（隔著牆也看得到）、自己那一間室內也是（sim/trainsight.js；只送畫面附近的）
    if ((e.marked && !e.dead) || this.canShow(p, e) || this.teamSees(p, e) || (this.day && daySend(this.world, p, e))) { // 0.72：被標記的敵人全隊都看得到（隔著牆）
      sess.seen.set(e.id, t);
      return true;
    }
    const last = sess.seen.get(e.id);
    if (last === undefined) return false;
    if (t - last <= 0.2) return true;
    sess.seen.delete(e.id);
    return false;
  }

  // 事件裡的位置：看不到的人發出的聲音只給大概的位置、不說是誰；別人中彈不送從哪裡打來的
  redact(ev, p, shown) {
    if (!p) return ev;
    if (ev.type === 'hit' && ev.id !== p.id) {
      const { fromX, fromY, ...rest } = ev;
      return rest;
    }
    if (ev.type === 'noise' && ev.noise.sourceId !== p.id && !shown.has(ev.noise.sourceId)) {
      const n = ev.noise;
      const f = 0.5 + Math.hypot(n.x - p.x, n.y - p.y) * 0.08;
      return { type: 'noise', noise: { ...n, x: n.x + (Math.random() * 2 - 1) * f, y: n.y + (Math.random() * 2 - 1) * f, sourceId: -1 } };
    }
    // 看不到的人說話：只送大概的位置、不說是誰（和聲音一樣）
    if (ev.type === 'say' && !shown.has(ev.id)) {
      const f = 0.5 + Math.hypot(ev.x - p.x, ev.y - p.y) * 0.08;
      return { ...ev, id: -1, x: ev.x + (Math.random() * 2 - 1) * f, y: ev.y + (Math.random() * 2 - 1) * f };
    }
    if (ev.type === 'muzzle' && ev.id !== p.id && !shown.has(ev.id)) {
      const f = 0.5 + Math.hypot(ev.sx - p.x, ev.sy - p.y) * 0.08;
      const dx = (Math.random() * 2 - 1) * f;
      const dy = (Math.random() * 2 - 1) * f;
      return { ...ev, id: -1, sx: ev.sx + dx, sy: ev.sy + dy, x: ev.x + dx, y: ev.y + dy };
    }
    return ev;
  }

  // 給一個人的畫面狀態：他附近的角色、子彈、容器、和他有關的事件，加上他自己的完整狀態
  snapshot(sess, events, mapChanges) {
    const world = this.world;
    // 撤離成功的人已經從這一局拿掉了，但還是要把「撤離成功」送給他
    const p = world.byId.get(sess.id) ?? sess.player ?? null;
    const v = this.watched(sess, p); // 觀戰中：看他看得到的
    const view = v ?? p;
    const cx = view ? view.x : 0;
    const cy = view ? view.y : 0;
    // 大樓（市區）：只送同一個 zone（同一層、同樣在外面）的東西
    const vz = view ? zoneOf(world, cx, cy) : 0;
    // linked：第一人稱的大樓，站在樓梯附近看得到隔壁那一層（demo/fps/fstack.js）
    const near = (x, y, r) => (Math.hypot(x - cx, y - cy) <= r && (!world.zoneGrid || zoneOf(world, x, y) === vz)) || Boolean(view && world.linked?.(view, x, y, r));
    this.day = trainDay(world); // 1.31.3 火車模式的白天（shownTo 用）
    const ents = [];
    const shown = new Set(); // 這一步送給他的角色（看得到的）
    // 被閃光彈閃到（還很亮）：只送貼身的人（改過的遊戲拿掉白畫面也看不到）
    const blinded = view && view.blind && view.blind.t > 1;
    for (const e of world.entities) {
      if (e === p || (!near(e.x, e.y, VIEW_RANGE) && !(e.marked && !e.dead))) continue; // 0.72：被標記的敵人再遠也送（小地圖）
      if (blinded && !near(e.x, e.y, VISION.nearRadius)) continue;
      if (view && !this.shownTo(sess, view, e)) continue;
      shown.add(e.id);
      ents.push(encodeEntity(e, world.time));
    }
    if (sess.seen && sess.seen.size > 4096) sess.seen.clear();
    const bullets = [];
    for (const b of world.bullets) {
      if (!near(b.x, b.y, VIEW_RANGE)) continue;
      // 上一次送的時候在哪裡（每 snapEvery 步送一次，畫面從那裡畫到現在，才不會少一段；剛射出去的從槍口開始）
      const back = Math.min(b.traveled, Math.hypot(b.x - b.px, b.y - b.py) * this.snapEvery);
      bullets.push([r3(b.x), r3(b.y), r3(b.x - b.dx * back), r3(b.y - b.dy * back), r3(b.dx), r3(b.dy), r3(b.traveled), WEAPONS[b.weapon]?.type === 'bow' ? 1 : 0, b.tier ?? 0, TRACER_CALS.indexOf(b.cal), b.quiet ? 1 : 0]); // 曳光（0.61）：階級、口徑、消音
    }
    // 投擲物、煙霧（煙霧大，範圍放寬一點）
    // 看得到的才送（牆後面飛的手榴彈、榴彈不送，不然改過的遊戲從剛丟出去的位置就知道是誰在哪裡）；自己丟的一定送
    const seeThrow = (g) => {
      if (!view || g.owner === view.id) return true;
      const d = Math.hypot(g.x - view.x, g.y - view.y);
      return lineClear(world.map, d <= VISION.nearRadius + 0.5 ? OPAQUE_NO_BUSH : OPAQUE, view.x, view.y, g.x, g.y);
    };
    const th = world.throwables.filter((g) => near(g.x, g.y, VIEW_RANGE) && seeThrow(g)).map((g) => [r3(g.x), r3(g.y), Math.max(0, THROW_CODES.indexOf(g.kind))]);
    // 火（汽油彈）：和煙一樣只送位置、時間、大小（不送是誰丟的）
    const fi = (world.fires ?? []).filter((f) => near(f.x, f.y, VIEW_RANGE + f.radius)).map((f) => [r3(f.x), r3(f.y), r3(f.t), f.dur, f.radius]);
    const sm = world.smokes.filter((s) => near(s.x, s.y, VIEW_RANGE + 8)).map((s) => [r3(s.x), r3(s.y), r3(s.t), s.dur, s.radius]);
    // 狙擊手的紅外線（0.56）：線經過他附近的（同一個 zone）。最後一格：1 指著他、2 指著他看得到的人、0 沒指著人（不送是誰）。
    // 指著他看不到的人：只送到牆（紅點不會停在牆後面、黑暗裡的人身上，不然等於告訴他那裡有人）
    const lz = [];
    for (const l of world.lasers ?? []) {
      if (lz.length >= 16) break;
      if (world.zoneGrid && zoneOf(world, l.x0, l.y0) !== vz) continue;
      if (segDist(cx, cy, l) > VIEW_RANGE) continue;
      const me = Boolean(view) && l.on === view.id;
      const hid = l.on >= 0 && !me && !shown.has(l.on);
      lz.push([r3(l.x0), r3(l.y0), r3(hid ? l.wx : l.x1), r3(hid ? l.wy : l.y1), me ? 1 : l.on >= 0 && !hid ? 2 : 0]);
    }
    const cons = [];
    for (const c of world.containers) {
      if ((c.kind !== 'pile' && c.kind !== 'corpse') || !near(c.x, c.y, VIEW_RANGE)) continue;
      const owner = c.entityId !== undefined ? world.byId.get(c.entityId) : null;
      const inst = owner ? (owner.slot === 2 ? owner.melee : owner.weapons[owner.slot]) : null;
      cons.push([c.id, c.kind, r3(c.x), r3(c.y), c.items.length, c.name ?? '', c.entityId ?? -1, inst && c.items.includes(inst) ? 1 : 0]);
    }
    const ev = [];
    for (const e of events) {
      // 標記：合作的時候整間房的人都看得到；各自為戰只有自己（不然等於告訴別人你在哪裡）
      if (e.type === 'ping') {
        if (p && (e.id === p.id || sameTeam(world, p, world.byId.get(e.id)))) ev.push(e); // 合作：整間；組隊：同一隊
        continue;
      }
      // 倒地、扶起：合作的時候大家都知道；組隊、各自為戰只給自己和隊友（不然等於告訴別人誰在哪裡倒下）
      if ((e.type === 'downed' || e.type === 'revived') && !world.coop && !(p && (e.id === p.id || sameTeam(world, p, world.byId.get(e.id))))) continue;
      if (!relevant(e, p, near, shown)) continue;
      // 看不到的人中彈（不是自己打的、也不是自己被打）：不送（不然看得出牆後面有人）
      if (p && e.type === 'hit' && e.id !== p.id && e.by !== p.id && !shown.has(e.id)) continue;
      // 火燒到看不到的人：丟的人也不送（不然每秒都知道牆後面的人在哪裡）
      if (p && e.type === 'hit' && e.fire && e.id !== p.id && !shown.has(e.id)) continue;
      ev.push(this.redact(e, view, shown));
    }
    const snap = {
      t: 's',
      sn: ++sess.sent, // 第幾則（他收到了會告訴我，見 gotSnap）
      k: world.tick,
      tm: r3(world.time),
      e: ents,
      b: bullets,
      c: cons,
      ev,
      rd: world.raid.extracts.map((s) => (s.enabled ? 1 : 0) | (s.open ? 2 : 0)),
      ga: r3(world.raid.generatorAt),
      pa: r3(world.raid.powerAt ?? -1), // 下水道來電的時間、誰在拉電閘、拉了幾秒（0.60）
      pu: world.raid.pullId ?? -1,
      pp: r3(world.raid.pull ?? 0),
      rc: r3(world.raid.clockAt ?? 0), // 這一局的時間從什麼時候算起（0.62：第一次有人進下水道重新計算）
    };
    if (th.length) snap.th = th;
    if (sm.length) snap.sm = sm;
    if (fi.length) snap.fi = fi;
    if (lz.length) snap.lz = lz;
    if (mapChanges.length) snap.mp = mapChanges;
    if (p) snap.me = this.encodeMe(sess, p);
    // 合作：左上角的隊友欄（每個人：名字、顏色、剩幾成血、狀態 0 好好的 1 倒地 2 死了 3 撤離了）。各自為戰不送（別人的血是秘密）
    if (p && hasTeam(this.world, p)) snap.team = teamList(this.world, p).map((o) => [o.id, o.name, o.color, Math.round(o.hp * 100), o.state]);
    // 隊友的位置（小地圖）、面向、燈（0.63：下水道裡看得到隊友的燈照的地方；0 是沒有燈）
    if (p && hasTeam(this.world, p)) snap.mates = this.world.players.filter((o) => o !== p && !o.dead && sameTeam(this.world, p, o)).slice(0, 8).map((o) => [o.id, r3(o.x), r3(o.y), o.downed ? 1 : 0, r3(o.angle), mateLamp(o)]);
    if (v) snap.wv = [v.id, Math.ceil(v.hp), v.maxHp, v.name, v.downed ? 1 : 0];
    if (world.zm) snap.zm = encodeZombies(world);
    if (world.hs) snap.hs = encodeHeist(world);
    return snap;
  }

  encodeMe(sess, p) {
    const me = {
      ...encodeEntity(p, this.world.time),
      hp: r3(p.hp), mh: p.maxHp, st: r3(p.stamina), sx: p.staminaMax, pk: p.pocketBonus, sw: p.sewn ?? 0, sb: p.secureBonus, ex: p.exhausted, cr: p.crouching, sp: p.sprinting, am: p.aiming,
      sl: p.slot, rl: r3(p.reloadT), bl: p.bleeding, bm: r3(p.bloom), mv: Boolean(p.moving), fc: r3(p.fireCd),
      us: p.using ? { uid: p.using.uid, id: p.using.id, t: r3(p.using.t), total: p.using.total } : null,
      rg: p.regen ? 1 : 0, lt: p.looting, et: r3(p.extractT), ei: p.extractId, res: p.result,
      nz: r3(p.noise), vx: r3(p.vx), vy: r3(p.vy), bo: p.boost ? { t: r3(p.boost.t), f: p.boost.free ? 1 : 0, r: p.boost.regen ?? 1 } : null,
    };
    if (p.dead) me.dt = r3(p.deathTime);
    if (sess.ackIn >= 0) me.aq = sess.ackIn; // 處理到他的第幾個輸入（他那邊自己的角色先動，靠這個對齊）
    if (this.world.zm?.train && p.tm) me.tmx = tmEncodeFull(p.tm, this.world.time);
    if (this.world.zm?.train && p.man !== undefined && p.man !== null) me.mn = 1; // 1.46.1 審查：坐在手動機槍座上（tman 事件掉了也對得上） // 0.93.1 自己的完整近戰狀態（他那邊自己先揮，收到之後從這裡接著算）
    // 走路、體力的倍率（自己的角色先動要用，和房主同一套才算得準）：踩在酸液裡還剩幾秒、耐力、健身角、體力回復的延遲
    if (p.zslow > this.world.time) me.zs = r3(p.zslow - this.world.time);
    if ((p.sprintMul ?? 1) !== 1) me.sm = p.sprintMul;
    if ((p.staminaRegenMul ?? 1) !== 1) me.rm = p.staminaRegenMul;
    if ((p.staminaDelayMul ?? 1) !== 1) me.dm = p.staminaDelayMul;
    if (p.staminaDelay > 0) me.sd = r3(p.staminaDelay);
    if (p.tfin) me.tf = p.tfin; // 1.16.0 天賦的最終升級（搬運工的格子、眼尖的空箱子）
    if ((p.tfin & 4) && this.world.zm?.train?.lootMap) {
      // 1.16.0 眼尖：空的箱子（有變動才送）
      const te = emptyBoxIds(this.world);
      const tsig = te.join(',');
      if (tsig !== sess.teSig) {
        sess.teSig = tsig;
        me.te = te;
      }
    }
    // 背包、裝備：有變動才送
    const inv = { weapons: p.weapons, melee: p.melee, armor: p.armor, helmet: p.helmet, backpack: p.backpack, inv: p.inv, secure: p.secure ?? [] };
    const sig = JSON.stringify(inv);
    if (sig !== sess.invSig) {
      sess.invSig = sig;
      me.inv = inv;
    }
    // 正在搜的容器：內容有變動才送完整的東西，搜刮進度每一步都送
    const c = p.looting !== null ? this.world.containerById.get(p.looting) : null;
    if (c) {
      const lsig = JSON.stringify([c.id, c.items, c.revealed]);
      me.lk = { id: c.id, kind: c.kind, name: c.name ?? '', x: r3(c.x), y: r3(c.y), revealed: c.revealed, searchT: r3(c.searchT) };
      me.lk.count = c.items.length;
      const next = c.items[c.revealed];
      if (next) me.lk.need = RARITY[ITEMS[next.id].rarity].reveal;
      if (lsig !== sess.lootSig) {
        sess.lootSig = lsig;
        me.lk.items = c.items.slice(0, c.revealed); // 還沒搜到的不送（改過的遊戲也看不到）
      }
    } else {
      sess.lootSig = '';
    }
    // 骨折（1 腳、2 手）、被閃光彈閃到（還剩幾秒、一開始幾秒）：只有自己
    const fr = (p.fracture?.leg ? 1 : 0) | (p.fracture?.arm ? 2 : 0);
    if (fr) me.fr = fr;
    if (p.blind && p.blind.t > 0) me.bd = [r3(p.blind.t), r3(p.blind.max)];
    if (p.burn) me.bn = r3(Math.max(0.05, p.burn.t));
    if (p.downed) me.dn = [r3(p.downed.t), r3(p.downed.revive)];
    // 針劑：作用中的、副作用（只有自己）
    if (p.stims?.length) me.fx = p.stims.slice(0, 12).map((s) => [s.id, r3(s.t)]);
    if (p.sides?.length) me.fs = p.sides.slice(0, 12).map((s) => [s.id, r3(s.t)]);
    if (p.reviving) me.rv = r3(Math.min(1, p.reviving.t / reviveTime(p)));
    // 搶劫模式：護甲條、倒地幾次、職業、部署物、背著的袋子、按住 E 的進度、走路的倍率（自己的角色先動要用）
    if (this.world.hs) {
      me.ha = [r3(p.hsArmor ?? 0), p.hsArmorMax ?? 0];
      me.hd = p.hsDowns ?? 0;
      me.hk = CLASS_IDS.indexOf(p.hsClass);
      me.hdp = p.hsDep ? DEP_KINDS.indexOf(p.hsDep) : -1;
      me.hdn = p.hsDep ? p.hsDepN ?? 1 : 0; // 0.65：部署物還剩幾個、最多倒地幾次、自己爬起來幾次（不屈）、散佈的倍率（準星）
      me.hdm = p.hsDownMax ?? 3;
      me.mk = p.hsMasked ? 1 : 0; // 0.66：戴面具了沒、戴到一半（剩幾秒）、被發現到幾成
      if (p.hsMaskT > 0) me.mt = r3(p.hsMaskT);
      me.sn = r3(p.hsSeen ?? 0);
      me.hbb = p.hsBodyBags ?? 0; // 0.75 還有幾個屍袋
      if (p.hsWarned) me.hw = 1; // 0.74：被請出去過、還有幾秒要離開員工區
      if (p.hsEscortT > 0) me.he = r3(p.hsEscortT);
      if (p.hsTased) me.tz = 1; // 0.67：被電擊（不能走）
      me.hsv = p.hsSelfRev ?? 0;
      me.hsr = r3(p.hsSpread ?? 1);
      if (p.hsMods?.c4) me.hc4 = p.hsMods.c4; // 炸藥專家（門禁門的提示）
      me.hb = p.hsBag ?? -1;
      if (p.hsHold) me.hh = [Math.max(0, HOLD_KINDS.indexOf(p.hsHold.kind)), r3(Math.min(1, p.hsHold.t / p.hsHold.need))];
      me.hv = r3(p.hsSpeed ?? 1);
      if (p.hsNoSprint) me.hn = 1;
    }
    if (this.world.zm) {
      me.zp = p.perks ?? []; // 殭屍模式：喝了哪些能力飲料
      me.za = p.zammoRound ?? -1; // 哪一回合用過彈藥箱
      me.zt = p.zturret ?? 0; // 身上有沒有機槍塔
      me.zb = p.otPies ?? 0; // 加班回合拿到的大餅（沒有任何效果）
    }
    return me;
  }
}

// 殭屍模式的狀態：回合、還剩幾隻、倒數、神秘箱（轉完才送轉到什麼）、開了哪幾扇門、每個人的分數
function encodeZombies(world) {
  const zm = world.zm;
  const box = zm.box ?? { spot: 0, away: 0, roll: null }; // 火車模式沒有神秘箱
  const r = box.roll;
  const shown = r && r.t >= rollTime(r) ? (r.teddy ? '!' : r.weapon) : '';
  const ot = zm.ot;
  return {
    r: zm.round, s: ZSTATES.indexOf(zm.state), l: zombiesLeft(world), t: r3(Math.max(0, zm.timer)),
    b: [box.spot, r3(box.away), r ? r3(r.t) : -1, r ? r.owner : -1, shown, r ? r3(rollTime(r)) : 0], // 最後一個：要轉幾秒（加班回合要簽核）
    d: zm.doors.reduce((m, o, i) => m | (o ? 1 << i : 0), 0),
    pl: world.players.slice(0, 8).map((q) => [q.id, q.name, q.pts ?? 0, q.zkills ?? 0, q.dead ? 1 : q.downed ? 2 : 0]),
    ov: zm.over ? (zm.over.won ? 1 : 0) : -1,
    pw: zm.power ? 1 : 0,
    dk: zm.dark ?? 0, // 停電還要撐幾回合
    pu: [r3(zm.insta), r3(zm.double)],
    dg: zm.dogs ? 1 : 0,
    sk: zm.sp ? SPECIAL_KINDS.indexOf(zm.sp) : -1, // 特殊回合（data/specials.js 的第幾個）
    ht: zm.sp === 'horde' ? r3(zm.hordeT) : 0, // 屍潮回合還要撐幾秒
    dr: zm.drops.slice(-DROP_SEND).map((d) => [ALL_DROPS.indexOf(d.kind), r3(d.x), r3(d.y), r3(d.t)]), // 1.12.0 火車模式的掉落也送（最新的 24 個）
    sp: zm.spits.slice(0, 32).map((s) => [r3(s.x), r3(s.y), s.fire ? 1 : 0]), // 1：火彈
    ac: zm.acids.slice(0, 32).map((a) => [r3(a.x), r3(a.y), r3(a.t), a.dur, a.r, a.lcd ? 1 : a.gas ? 2 : 0]), // 1：加班回合的液晶、2：毒氣回合的毒氣
    // 機槍塔、火焰塔：剩幾成血（0～100）、壞了沒、哪一種（1：火焰塔）、燃料剩幾成、正在噴火、等級
    tu: zm.turrets.slice(0, 8).map((k) => [k.id, r3(k.x), r3(k.y), r3(k.angle), Math.round((Math.max(0, k.hp) / turretMaxHp(k)) * 100), k.owner, k.broken ? 1 : 0, Math.max(0, TU_KINDS.indexOf(k.kind)), k.kind === 'flame' ? fuelPct(k) : 0, k.firing ? 1 : 0, turretLevel(k), k.slot ?? 0, k.off ? 1 : 0, k.mod ? TMOD.kinds.indexOf(k.mod) + 1 : 0, k.modPick ?? 0, TAIM.kinds.indexOf(k.aim ?? 'auto')]), // 1.46.0 改裝（0 還沒選）、改裝要選哪一種、攻擊目標 // 0.99：火車模式的第幾座砲塔（0 平車、1 裝甲車廂）；1.12.0 最後一個：關掉了（不開火）
    tr: zm.traps.map((t) => [r3(t.left), r3(t.coolLeft)]), // 陷阱：還開著幾秒、還要等幾秒
    bs: zm.bossBar ? [zm.bossBar.type, Math.ceil(zm.bossBar.hp), zm.bossBar.max, r3(zm.bossBar.x), r3(zm.bossBar.y), zm.bossBar.hidden ? 1 : 0] : null, // Boss 的血條、位置（小地圖；消失在霧裡就不畫）
    // 加班回合：過了幾秒、第幾階段、隊友互打還剩幾秒、畫面多亮、怎麼結束的；地上的預警、畫的餅、燈
    ot: ot ? [r3(ot.t), ot.phase, r3(ot.ff), r3(ot.glare), ot.end ? OT_ENDS.indexOf(ot.end) + 1 : 0, ot.called ?? 0] : null,
    // 場上的小 Boss（畫面上方的血條）：哪一個、剩幾成血
    os: ot ? world.entities.filter((e) => e.ot && e.type !== 'aiwang' && !e.dead && !e.despawn).slice(0, 8).map((e) => [OT_STAFF.indexOf(e.type), otPct(e)]) : null,
    om: ot ? ot.marks.slice(0, 48).map((m) => [OT_MARKS.indexOf(m.k), r3(m.x), r3(m.y), r3(m.x2), r3(m.y2), r3(m.r), r3(m.t), r3(m.dur), r3(m.w)]) : null,
    op: ot ? ot.pies.slice(0, 16).map((q) => [r3(q.x), r3(q.y)]) : null,
    ol: ot && ot.lamp ? [r3(ot.lamp.x), r3(ot.lamp.y), ot.lamp.cx, ot.lamp.cy] : null,
    // 火車模式（0.76）：第幾波、一共幾波、全隊的木板；0.77：進行到哪裡、燃料、霧在第幾欄、開車倒數、投票（[玩家編號, 選項]）、決定去哪一站
    tn: zm.train ? [zm.train.wave, zm.train.waves, zm.train.wood, TRAIN_PHASES.indexOf(zm.train.phase), Math.round(zm.train.run.fuel * 10) / 10, zm.train.run.mist, r3(zm.train.timer), Object.entries(zm.train.votes).slice(0, 8).map(([id, c]) => [Number(id), c]), zm.train.next ?? -1,
      // 0.77.1 獎勵畫面：[玩家編號, 死了, 多一個繃帶, 選了第幾個（-1 還沒選）, [[種類, 數量], ...]]
      Object.entries(zm.train.rewards ?? {}).slice(0, 8).map(([id, r]) => [Number(id), r.dead ? 1 : 0, r.bandage ? 1 : 0, r.pick ?? -1, r.opts.map((o) => [REWARD_KINDS.indexOf(o.k), o.n])]),
      // 0.78 開車：檔位、開了多遠（格）、燃料燒完了
      zm.train.drive ? [zm.train.drive.gear, r3(zm.train.drive.done), zm.train.drive.crawl ? 1 : 0, r3(zm.train.drive.halt ?? 0), zm.train.drive.evc ?? -1, zm.train.drive.evOpen ? 1 : 0] : null, // 1.11.0 停車、路上的事件
      // 0.79 搜刮站：還有幾秒火車就走、汽笛響了沒
      zm.train.loot ? [r3(zm.train.loot.left), zm.train.loot.whistled ? 1 : 0, zm.train.loot.horde ? 1 : 0, zm.train.loot.waiting ?? 0, zm.train.loot.started ? 1 : 0, zm.train.loot.alarm ? 1 : 0, zm.train.loot.voteOpen ? 1 : 0] : null, // 0.91 開始倒數了沒、警報響了沒；0.93.3 可以投票了沒
      // 0.80 零件、砲塔彈藥箱、砲塔裡的子彈、這一站守住拿到的零件和彈藥箱
      [zm.train.run.parts ?? 0, zm.train.run.tammo ?? 0, zm.turrets.find((k) => k.train && !k.slot)?.ammo ?? 0, zm.train.won?.parts ?? 0, zm.train.won?.tammo ?? 0, zm.turrets.find((k) => k.train && k.slot === 1)?.ammo ?? 0, zm.train.run.steel ?? 0, zm.turrets.find((k) => k.train && k.slot === 2)?.ammo ?? 0, zm.turrets.find((k) => k.train && k.slot === 3)?.ammo ?? 0, zm.train.run.shells ?? 0, zm.turrets.find((k) => k.train && k.slot === 4)?.ammo ?? 0], // 1.44.0 [9]：全隊的砲彈箱；1.46.0 [10]：車頭前面那一座的子彈 // 1.34.0 平車擴充的兩座的子彈 // 0.99：裝甲車廂的砲塔的子彈；1.25.0 最後一個：全隊的鐵板
      // 0.81 商人：每一樣還有幾個
      zm.train.shop ? zm.train.shop.map((s) => s.left) : null,
      // 0.82 事件：哪一個、選了哪一個、機率走哪一邊
      zm.train.event ? [zm.train.event.e, zm.train.event.c ?? -1, zm.train.event.r ?? -1, ...(zm.train.event.pick ? [zm.train.event.pick] : [])] : null, // 0.95 出發獎勵：抽到哪幾個
      // 0.89 全隊的材料庫（照 TMAT_KEYS 的順序）、這一站守住拿到幾個材料
      [TMAT_KEYS.map((k) => zm.train.run.mats?.[k] ?? 0), zm.train.won?.mats ?? 0],
      // 0.93 開始前的玩法介紹：還有誰沒看完（null：沒有在等）
      zm.train.intro ? trainIntroWait(world).slice(0, 8) : null,
      // 0.94 乘客（車上、跟著人、在等的）：[種類, 狀態, 到第幾站下車]
      passEncodeList(world),
      // 0.96 鍋爐的血量
      Math.round(zm.train.run.boiler ?? 0),
      // 0.97 機廠：鍋爐加固了幾次、每一扇窗戶升到第幾級
      [zm.train.run.boilerUp ?? 0, (zm.train.run.winLv ?? []).slice(0, 24), (zm.train.run.winX ?? []).slice(0, 24), WINX.kinds.indexOf(zm.train.run.winBr), TSPEC.kinds.indexOf(zm.train.run.tspec)], // 1.32.0 窗戶的最後一級；1.33.0 砲塔的專精 // 1.1.0 柴油車頭加掛 4 節：17 扇窗
      // 0.98 加掛的車廂（CAR_IDS 的第幾種；在機廠剛買的也在裡面）
      (zm.train.run.cars ?? []).map((t) => CAR_IDS.indexOf(t)),
      // 0.99.1 這一趟遇過的事件（事件站選完才加進去：瞭望車廂偵察下一站的事件）
      (zm.train.run.evs ?? []).slice(0, 32),
      // 1.4.0 第幾段、路線圖上的位置（打完一段的 Boss 在同一個世界換到下一段）
      [zm.train.run.seg ?? 1, zm.train.run.col, zm.train.run.node, zm.train.run.path.slice(0, 16)],
      // 1.7.0 車頭升級（LOCO_UP_IDS 的第幾種）
      (zm.train.run.lups ?? []).map((u) => LOCO_UP_IDS.indexOf(u)),
      // 1.8.0 獎勵關卡：被丟下的車廂打開了沒（不是獎勵關卡：-1）
      zm.train.rwd ? (zm.train.rwd.open ? 1 : 0) : -1,
      // 1.19.0 人類敵人：[哪一群, 還剩幾個, 來了幾個, 來了沒, 跟著屍群一起（1.20.0）]
      zm.train.raid ? [RAID_KINDS.indexOf(zm.train.raid.k), zm.train.raid.left ?? 0, zm.train.raid.n ?? 0, zm.train.raid.on ? 1 : 0, zm.train.raid.mix ? 1 : 0, zm.train.exit ? 1 : 0] : null,
      // 1.26.0 空的砲塔座按 E 會蓋哪一種（TKINDS 的第幾種）
      (zm.train.plan ?? []).slice(0, 5).map((k) => Math.max(0, TKINDS.indexOf(k))), // 1.46.1 審查：第 5 個是車頭前面的
      // 1.27.0 每一扇窗外的尖刺護欄還剩幾成（0～100）
      (zm.train.run.spikes ?? []).slice(0, 24).map((v) => Math.round((Math.max(0, v) / TSPIKE.hp) * 100)),
      // 1.28.0 驅屍汽笛、蒸汽噴口還要等幾秒
      [r3(Math.max(0, (zm.train.hornAt ?? 0) - world.time)), r3(Math.max(0, (zm.train.ventAt ?? 0) - world.time))],
      // 1.31.5 鍋爐房前面的安全門還剩幾成（0：沒有）
      Math.round((Math.max(0, zm.train.run.cabDoor ?? 0) / CABDOOR.hp) * 100),
      // 1.32.1 釘板陷阱 [x × 10, y × 10, 還能踩幾次]、加固過的窗戶（第幾扇）
      (zm.train.run.ntraps ?? []).slice(0, 12).map((k) => [Math.round(k.x * 10), Math.round(k.y * 10), k.n]),
      (zm.train.brace ?? []).slice(0, 32),
      // 1.37.0 陣營的好感度（FAC_IDS 的順序）
      cleanAff(zm.train.run.aff),
      // 1.42.0 地圖機制：漲潮的水位、吊車用過了沒
      [zm.train.tide?.level ?? 0, zm.train.crane?.used ? 1 : 0],
      // 1.48.0 陷阱 [第幾種, x × 10, y × 10, 耐久 × 10]、窗外的通電鐵網（每一扇還能電幾下）
      (zm.train.run.xtraps ?? []).slice(0, 24).map((k) => [TRAP_KINDS.indexOf(k.k), Math.round(k.x * 10), Math.round(k.y * 10), Math.round(k.n * 10)]),
      (zm.train.run.wires ?? []).slice(0, 24)] : null, // 1.20.1 審查：事件站打完開了車門
  };
}

// 搶劫模式的狀態：第幾波、倒數、警報、鑽頭、門禁卡、贓款袋（合作：大家都看得到）、搬上車幾袋、部署物、地上的子彈盒、上車倒數、結局
function encodeHeist(world) {
  const hs = world.hs;
  return {
    ph: HS_PHASES.indexOf(hs.phase), t: r3(Math.max(0, hs.timer)), w: hs.wave, al: hs.alarm ? 1 : 0,
    dr: hs.drills.map((d) => [d.placed ? 1 : 0, d.done ? 1 : 0, d.jam ? 1 : 0, r3(d.t), r3(d.need)]),
    cd: hs.card ? (hs.card.taken ? 1 : 0) : -1,
    hc: hs.hasCard ? 1 : 0,
    bg: hs.bags.slice(0, 64).map((b) => [b.id, BAG_KINDS.indexOf(b.kind), r3(b.x), r3(b.y), b.carrier ?? -1, b.fly > 0 ? 1 : 0]), // 最後一個：飛行中
    sc: BAG_KINDS.map((k) => hs.secured[k] ?? 0),
    dp: hs.deps.slice(0, 16).map((k) => [k.id, DEP_KINDS.indexOf(k.kind), k.owner, r3(k.x), r3(k.y), k.kind === 'sentry' ? k.ammo : k.uses, r3(k.angle), r3(Math.max(0, k.t)), k.max ?? 0, r3(k.radius ?? 0), k.kind === 'sentry' ? r3(Math.max(0, k.hp ?? 0) / (k.hpMax || DEPLOYS.sentry.hp)) : 1, k.broken ? 1 : 0]), // 一開始有多少、干擾器的範圍（技能）；0.72 砲塔的生命（0～1）、壞了沒
    pk: hs.pickups.slice(0, 32).map((k) => [r3(k.x), r3(k.y), k.item ? 1 : 0]), // 0.71：1 是閃光彈
    es: r3(hs.escapeT),
    ov: hs.over ? [hs.over.won ? 1 : 0, hs.over.pay, hs.over.bags] : null,
    // 0.66 潛入：呼叫器（位置、還剩幾秒）、監視器（面向、打壞了、看到幾成；位置照種子自己算）、重播畫面、金庫密碼、殺了幾個平民、警報為什麼響
    pg: (hs.pagers ?? []).slice(0, 8).map((g) => [r3(g.x), r3(g.y), r3(Math.max(0, g.t))]),
    cm: (hs.cams ?? []).map((c) => [r3(c.angle), c.dead ? 1 : 0, r3(c.detect)]),
    lp: hs.looped ? 1 : 0,
    od: hs.opDown ? 1 : 0, // 0.74 看監視器的保全倒了
    kc: hs.code ? 1 : 0,
    ck: hs.civKilled ?? 0,
    wy: Math.max(0, ALARM_WHY.indexOf(hs.why ?? '')),
    // 0.67：難度、手上幾個人質、幾個人被抓
    df: hs.diff ?? 0,
    hg: hs.hostages ?? 0,
    cu: hs.custody ?? 0,
    fk: hs.fileKnown ? 1 : 0, // 0.68 警察局：查出關鍵證物在哪一櫃了（哪一櫃照種子自己算）
  };
}

// 加班回合的人剩幾成血（0～100）
function otPct(e) {
  return Math.max(0, Math.min(100, Math.round((Math.max(0, e.hp) / Math.max(1, e.maxHp)) * 100)));
}

// 點到線段（紅外線）的距離
function segDist(px, py, l) {
  const dx = l.x1 - l.x0;
  const dy = l.y1 - l.y0;
  const t = Math.max(0, Math.min(1, ((px - l.x0) * dx + (py - l.y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(l.x0 + dx * t - px, l.y0 + dy * t - py);
}

// 角色：位置、面向、手上的武器（決定外觀）、揮砍動作、死亡、頭上的！／？
export function encodeEntity(e, now = 0) {
  const inst = e.slot === 2 ? e.melee : e.weapons[e.slot];
  const o = { i: e.id, k: e.kind === 'npc' ? 'n' : 'p', x: r3(e.x), y: r3(e.y), a: r3(e.angle) };
  if (inst) o.w = inst.id;
  if (e.slot === 2) o.m = 1;
  if (e.swing) o.sw = [e.swing.weapon, r3(e.swing.t)];
  // 0.93 火車模式的近戰：正在揮、推（tm），按著左鍵、蓄力（th）；殭屍被打倒在地（zd）、被電到（zp）
  if (e.tm) {
    if (e.tm.act) o.tm = tmEncodeAct(e.tm.act);
    if (e.tm.hold) o.th = tmEncodeHold(e.tm.hold, e.tm.swingDir);
  }
  if (e.tmDown && !e.dead) o.zd = tmEncodeDown(e, now);
  if (e.tmZap > now && !e.dead) o.zp = 1;
  if ((e.burn || e.aflame) && !e.dead) o.bn = 1; // 身上著火（看得到火苗；焚化爐屍一直著火）
  if (e.dead) {
    o.d = 1;
    o.da = r3(e.deathAngle);
    if (e.gibbed) o.g = 1;
    if (e.corpse) o.c = e.corpse;
    if (e.bagged) o.bb = 1; // 0.75 裝進屍袋了（不畫屍體）
  }
  if (e.kind === 'npc') {
    if (e.state === 'combat' || e.state === 'chase' || e.state === 'hunt' || e.state === 'relocate' || e.state === 'hold') o.s = 'c'; // relocate：狙擊手換位置
    else if (e.state === 'investigate' || e.state === 'search' || e.awareness > 0.35) o.s = 'q';
    if (e.type && e.type !== 'scav') o.t = e.type;
    if (e.tpass) o.tp = passEncode(e); // 0.94 火車模式的乘客：種類、狀態、帶他的人、到第幾站下車
    if (e.tally) o.ta = e.tally.f; // 1.39.0 來幫忙的盟友：哪一個陣營
    if (e.marked) o.tg = 1; // 0.72 被標記了
    if (e.bite || e.tbite || e.bbite) o.bt = r3((e.bite ?? e.tbite ?? e.bbite).t); // tbite：在打機槍塔（動作一樣）；0.97.1 bbite：在打鍋爐
    if (e.charge) o.cs = { windup: 1, run: 2, stun: 3 }[e.charge.phase] ?? 4; // 巨熊衝撞的階段（畫面用）
    if (e.spitW) o.sp = 1; // 吐酸屍準備吐（畫面用）
    if (e.leapS) o.lp = e.leapS.phase === 'windup' ? 1 : e.leapS.phase === 'air' ? 2 : 3; // 跳屍：蹲低、在空中、落地
    if (e.grab || e.grabW) o.gb = 1; // 纏人屍：抓著人（或正要抓）
    if (e.cloaked) o.ck = 1; // 隱形屍：看不見（只畫一點影子）
    if (e.vest === 0) o.vo = 1; // 盔甲屍：防彈衣被打壞了
    if (e.hook) o.hk = e.hook.phase === 'windup' ? [1] : e.hook.phase === 'fly' ? [2, r3(e.hook.x), r3(e.hook.y)] : [3, e.hook.id]; // 勾人屍：舉手、鉤子飛出去（鉤子在哪）、拉著誰
    if (e.slamW) o.sl = r3(Math.min(1, e.slamW.t / (ENEMIES[e.type]?.slam?.windup ?? 1))); // 巨屍、霧之母準備跺地：地上的紅圈滿了多少
    if (e.vanish > 0) o.vn = 1; // 消失在霧裡（只畫一點影子）
    if (e.otSkill && !e.otSkill.done) o.os = 1; // 加班回合：AI wang 結巴（準備出招）
    if (e.ot && !e.dead) o.oh = otPct(e); // 加班回合：頭上的血條（0～100）
    if (e.tied && !e.civ) o.td = 1; // 0.75 被制伏、綁起來的保全
    if (e.state === 'escort') o.es = 1; // 0.75 正在請人出去（不能從背後制伏）
    if (e.civ) { // 搶劫模式的平民（0.66）：1 綁起來了、2 趴著；經理（金庫密碼）
      if (e.civState === 'tied') o.td = 1;
      else if (e.civState === 'down') o.td = 2;
      if (e.manager) o.mg = 1;
    }
    if (e.tase) o.tz = [e.tase.id, e.tase.phase === 'zap' ? 2 : 1]; // 0.67 電擊特警：電誰（1 舉槍、2 電著）
  } else {
    o.nm = e.name;
    if (e.crouching) o.cr = 1; // 蹲著（外觀）
    if (e.downed) o.dn = 1; // 倒地（合作模式）
    o.cl = e.color ?? 0; // 顏色（data/players.js）
    if (e.pinned) o.pn = 1; // 被纏人屍抓住（殭屍模式）
    if (e.hooked) o.hd = 1; // 被勾人屍勾住（殭屍模式）
    if (e.hsMasked) o.mk = 1; // 搶劫模式：戴著面具
  }
  return o;
}

// 回隊證（0.63）：16 個隨機位元組（猜不到）；沒有安全的亂數就不發（null）
function ticketKey() {
  if (!globalThis.crypto?.getRandomValues) return null;
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// 隊友的燈（0.63）：[看多遠、多寬的倍率]，沒有燈是 0
function mateLamp(o) {
  const l = lampFx(o);
  return l ? [r3(l.view), r3(l.cone)] : 0;
}

// 這個事件要不要送給這個人
// 沒有人在裡面的地圖（伺服器的一般地圖）：只往前跑時間和撤離點（敵人、子彈都不動），事件丟掉（沒人收）
function idleStep(world) {
  world.tick++;
  world.time += 1 / SIM_HZ;
  updateRaid(world, 1 / SIM_HZ);
  world.events.length = 0;
  world.noises.length = 0;
}

// 和這個人有關的事件（網路跟不上先不送的時候，這些不會被擠掉）
function isMine(ev, id) {
  return GLOBAL_EVENTS.has(ev.type) || ev.type === 'ping' || (id !== null && (ev.id === id || ev.by === id));
}

function relevant(ev, p, near, shown) {
  if (GLOBAL_EVENTS.has(ev.type)) return true;
  if (!p) return false;
  if (ID_EVENTS.has(ev.type)) return ev.id === p.id;
  if (ev.type === 'noise') return ev.noise.sourceId !== p.id ? near(ev.noise.x, ev.noise.y, ev.noise.radius * playerHearMul(ev.noise.kind)) : !ev.noise.echo; // 自己的回音不送
  // 開槍：自己、看得到開槍的人（看得到火光），或聽得到這一槍（照這一槍的槍聲範圍，滅音器很小）
  if (ev.type === 'muzzle') {
    if (ev.id === p.id || (shown && shown.has(ev.id))) return true;
    const r = Number.isFinite(ev.noise) && ev.noise > 0 ? ev.noise : 90;
    return near(ev.sx, ev.sy, r * playerHearMul('gun') + 1);
  }
  if (ev.type === 'explode') return near(ev.x, ev.y, 110); // 爆炸聲很遠都聽得到
  if (ev.type === 'flash') return near(ev.x, ev.y, 70); // 閃光彈：一聲巨響、一陣強光
  if (POS_EVENTS.has(ev.type)) return ev.id === p.id || ev.by === p.id || near(ev.x, ev.y, EVENT_RADIUS[ev.type] ?? EVENT_RANGE);
  return false;
}
