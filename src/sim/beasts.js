import { NOISE } from '../config.js';
import { ENEMIES } from '../data/enemies.js';
import { B, F, OPAQUE, OPAQUE_NO_BUSH, REACH_BLOCK, FLOOR_INFO, BLOCK_INFO } from './tiles.js';
import { lineClear, angleDiff, coverHides } from './visibility.js';
import { moveCircle } from './collision.js';
import { walkableLine } from './pathfind.js';
import { canHear, emitNoise, stepNoise } from './noise.js';
import { dealDamage, roughFrom } from './combat.js';
import { turnToward, followPath } from './ai.js';
import { smokeBlocks } from './throwables.js';
import { say } from './voice.js';
import { zoneOf } from './zones.js';

// 野獸 AI（野狗、霧屍、霧中人）：用牙齒、爪子近身攻擊的生物。數值在 data/enemies.js。
//   idle 待著 → wander 在地盤裡閒晃
//   investigate 聽到聲音，過去看看 → search 到了四處聞聞
//   hunt 發現你，衝過來 → 撲咬（有一小段準備動作，看得到、躲得掉）
//   追丟了：跑到最後看到你的地方（往你跑的方向多追一點）→ search → 回地盤
// 野狗：會追氣味（看不到也追得到，走過淺水氣味才會斷）、不會開門、叫一聲同一群的都會來
// 霧屍：慢、看得不遠，但會被遠處的槍聲引過去，而且會留在那附近
// 霧中人：幾乎看不見（4 格），靠聽的：你走路、開槍，他就知道你在哪
// 巨熊：會蓄力直線衝撞（往旁邊閃開）；撞到牆、樹會暈一下，暈的時候硬皮沒有用
// 公平性規則和拾荒者一樣：視線會被牆、樹、灌木擋；轉身有速度上限；撲過來之前有準備動作
// 城市下水道的怪物（0.58，sewer / feral）：沒有眼睛，聽到人的聲音（腳步也算，蹲著走不算）就撲過去；傭兵、拾荒者也是獵物；
// 不會爬出人孔（獵物上去街上就放棄）；汙水巨獸一吼，附近的下水道怪物都跟著去追同一個人

const NEAR = 1.6; // 貼身範圍：背後也察覺得到
const GIVE_UP = 9; // 完全沒有你的消息幾秒就放棄
const ATTACK_DEFS = {}; // 攻擊的名字（死亡畫面顯示「被什麼打死」）
const STEP_NOISE = { dog: 6, zombie: 6, mistman: 3, sewerhunter: 3, sewerpouncer: 3, sewerlurker: 2, sewerboss: 8 }; // 跑起來的腳步聲（霧中人、下水道的怪物很安靜）
const WANDER = { dog: 7, zombie: 5, mistman: 12, sewerhunter: 6, sewerpouncer: 6, sewerlurker: 3, sewerboss: 8 }; // 平常在地盤裡閒晃多遠
// 0.54：Boss 被玩家打到之後這麼多秒內（每被打一次重新算）不管地盤：循著打過來的方向、聽到的槍聲去找打牠的人，
// 在地盤外面打牠也一樣。時間到了、找不到人就回地盤
export const BOSS_RAGE = 45;
// 0.55：小怪（野狗、霧屍、病患）被看不到的人打到，往打過來的地方衝；比較笨：沒有新的消息 MOB_GIVE_UP 秒就放棄，到了只找一下
export const MOB_GIVE_UP = 5;
const MOB_SEARCH = [1.5, 3];

// 地盤限制：有地盤的野獸只管地盤裡的事（地盤外面的人、聲音不理，追出去就回來）。Boss 被打到之後的 BOSS_RAGE 秒內不算
function leashed(world, e, def) {
  return Boolean(def.leash) && !(e.bossRage > world.time);
}

// 這個位置（人、聲音、牠自己）在不在牠的地盤裡。territory：地盤是地圖上的某一塊（霧中人＝黑沼的格子）；
// 不然就是出生點周圍 leash 格。slack：放寬幾格（牠自己追到邊上稍微踩出去一點還算）
function inTerritory(world, e, def, pos, slack = 0) {
  const mask = def.territory ? world.regions?.[def.territory] : null;
  if (!mask) return Math.hypot(pos.x - e.home.x, pos.y - e.home.y) <= def.leash + slack;
  const W = world.map.w;
  const cx = Math.floor(pos.x);
  const cy = Math.floor(pos.y);
  const r = Math.ceil(slack);
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) if (world.map.inBounds(x, y) && mask[y * W + x] && Math.hypot(x + 0.5 - pos.x, y + 0.5 - pos.y) <= slack + 0.71) return true;
  }
  return false;
}

export function beastDef(e) {
  return ENEMIES[e.type];
}

// 產生一隻野獸（位置、面向由地圖生成決定）。回傳的欄位會再經過 world.js 的 combatant() 補齊
export function makeBeast(type, s, rng) {
  const def = ENEMIES[type];
  return {
    kind: 'npc',
    type,
    beast: true,
    boss: Boolean(def.boss),
    name: def.name,
    x: s.x,
    y: s.y,
    angle: s.angle,
    radius: def.radius ?? 0.34,
    hp: def.hp,
    maxHp: def.hp,
    hide: def.hide ?? 0,
    headHide: def.headHide ?? 0,
    headWeak: def.headWeak ?? 0,
    noDoors: def.doors === false,
    feral: Boolean(def.feral), // 下水道的怪物：傭兵、拾荒者也是獵物（傭兵也會打牠）
    zoneBound: Boolean(def.sewer), // 不會走大門、樓梯、人孔到別的地方
    turnRate: def.turn,
    weapons: [null, null],
    carry: [],
    home: { x: s.x, y: s.y },
    pack: s.pack ?? 0, // 同一群（同一群的野狗聽到同伴叫會一起來）
    state: 'idle',
    stateT: rng.range(1, 5),
    goal: null,
    path: null,
    repathT: 0,
    stuckT: 0,
    stuckCount: 0,
    pathFailT: 0,
    awareness: 0,
    look: s.angle,
    lookT: 0,
    lastNoise: 0,
    handledHit: -1,
    targetId: null,
    lastSeen: null,
    lastVel: null,
    lostT: 0,
    guessed: false, // 追丟後已經往你跑的方向多追了一段
    scentLost: false, // 野狗：氣味斷了（你走過淺水）
    called: false, // 這次追擊已經叫過了
    calmT: 0, // 剛放棄追擊、回地盤的途中不理會聲音
    callT: rng.range(2, 10), // 下一次低吼
    bite: null, // 撲咬中：{ t, struck }
    charge: null, // 衝撞中：{ phase: 'windup' | 'run' | 'stun' | 'recover', t, dx, dy }
    chargeReady: 0, // 什麼時候可以再衝
    hurtLog: [], // 最近受到的傷害 [時間, 傷害]（霧中人被打痛了會先退開）
    lurkUntil: 0, // 躲到什麼時候
    lurkReady: 0, // 下一次可以退開的時間
    lastHp: def.hp,
    jogging: false,
    moveSpeed: 0,
  };
}

export function updateBeast(world, e, dt) {
  if (e.dead) return;
  const def = ENEMIES[e.type];
  const bx = e.x;
  const by = e.y;
  if (e.calmT > 0) e.calmT -= dt;
  if (e.blindT > 0) e.blindT = Math.max(0, e.blindT - dt); // 被閃光彈閃到
  if (e.bite) updateBite(world, e, def, dt);
  if (e.charge) updateCharge(world, e, def, dt);
  hear(world, e, def);
  let { p, sees } = sense(world, e, def);

  // 被打到：知道是誰打的，直接衝過去（槍聲就是位置）
  if (e.lastHitTime > e.handledHit) {
    e.handledHit = e.lastHitTime;
    const hitter = world.byId.get(e.lastHitBy);
    if (hitter && hitter.kind === 'player' && !hitter.dead && !hitter.result && def.relentless) {
      // 窮追不捨（霧中人）：誰打牠就盯上誰，在地盤外面打的也一樣
      e.rageId = hitter.id;
    } else if (hitter && prey(e, hitter)) { // 下水道的怪物：被傭兵打到也一樣
      if (def.boss) e.bossRage = world.time + BOSS_RAGE; // 0.54：Boss 被打到就去找打牠的人（地盤外面打的也一樣）
      if (e.lastHitArea) e.lastHitFrom = roughFrom(world, e, hitter); // 爆炸、火：往丟的人大概的方向（不是爆炸點）
      if (leashed(world, e, def) && !inTerritory(world, e, def, hitter)) {
        if (e.state !== 'wander') goHome(world, e, 6);
      } else {
        // 0.54：這一步就對付打牠的人（以前只記下是誰，看不到他的時候這一步沒有目標，就在原地張望）
        if (hitter !== p) {
          p = hitter;
          sees = seesPlayer(world, e, def, hitter);
        }
        e.targetId = hitter.id;
        if (e.state === 'lurk') setLastSeen(e, e.lastHitFrom);
        else if (e.state !== 'hunt') {
          startHunt(world, e, def, e.lastHitFrom);
          if (!sees && !def.boss) e.blindHunt = true; // 看不到是誰打的（找到了就清掉）
        } else if (!sees) setLastSeen(e, e.lastHitFrom);
      }
    }
  }
  // 窮追不捨：盯上的人還在這一局（沒死、沒撤離），就一直追他、一直知道他在哪，追出地盤也照追（他倒地時不咬，等他）
  // 殭屍模式的殭屍（horde）也一樣：zombies.js 每一步把 rageId 設成最近的玩家
  const rage = def.relentless || e.horde ? ragingAt(world, e) : null;
  if (rage) {
    p = rage;
    sees = seesPlayer(world, e, def, rage);
    e.targetId = rage.id;
    if (e.state !== 'hunt') startHunt(world, e, def, rage);
  }
  if (e.state !== 'hunt' && e.state !== 'lurk') notice(world, e, def, p, sees, dt);
  if (def.lurk) checkLurk(world, e, def);

  switch (e.state) {
    case 'idle':
      idle(world, e, def, dt);
      break;
    case 'wander':
      if (followPath(world, e, def.walk, dt, true) !== 'moving') toIdle(world, e);
      break;
    case 'investigate':
      if (followPath(world, e, e.jogging ? def.speed * 0.7 : def.walk * 1.6, dt, true) !== 'moving') toSearch(world, e, 3, 6);
      break;
    case 'search':
      lookAround(world, e, dt, 2.2);
      e.stateT -= dt;
      if (e.stateT <= 0) goHome(world, e, 0);
      break;
    case 'hunt':
      hunt(world, e, def, p, sees, dt);
      break;
    case 'lurk':
      // 退進霧裡：跑到遠離你的地方躲著，時間到了再撲回來（牠還記得你在哪）
      followPath(world, e, def.speed, dt, true);
      if (world.time >= e.lurkUntil) {
        const t = world.byId.get(e.targetId);
        if (prey(e, t)) {
          e.state = 'hunt';
          e.called = false;
          startHunt(world, e, def, t);
        } else toSearch(world, e, 3, 5);
      }
      break;
    default:
      toIdle(world, e);
  }

  // 地盤：你跑出牠的地盤就放棄，回去；牠自己追出地盤（多 2～3 格）也回去，躲起來的時候也一樣
  // （霧中人不會離開黑沼、巨熊不會離開牠的山頭）
  if (leashed(world, e, def) && e.state === 'hunt' && e.rageId == null) {
    const t = world.byId.get(e.targetId);
    if (!t || !inTerritory(world, e, def, t) || !inTerritory(world, e, def, e, def.territory ? 2 : 3)) goHome(world, e, 6);
  } else if (leashed(world, e, def) && e.state === 'lurk' && e.rageId == null && !inTerritory(world, e, def, e, def.territory ? 2 : 3)) goHome(world, e, 6);
  // Boss 沒在追人的時候會慢慢恢復（不能在地盤外面一直放冷槍）
  if (def.boss && e.state !== 'hunt' && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + 4 * dt);

  // 平常偶爾發出的聲音（霧屍的低吼）
  if (def.idleCall && e.state !== 'hunt') {
    e.callT -= dt;
    if (e.callT <= 0) {
      e.callT = world.rng.range(def.idleCall.every[0], def.idleCall.every[1]);
      emitNoise(world, e.x, e.y, def.idleCall.radius, def.idleCall.kind, e.id);
    }
  }

  const moved = Math.hypot(e.x - bx, e.y - by);
  e.moveSpeed = moved / dt;
  const floor = world.map.getFloor(Math.floor(e.x), Math.floor(e.y));
  const loud = e.moveSpeed > def.walk * 1.4;
  stepNoise(world, e, moved, (loud ? STEP_NOISE[e.type] ?? 5 : 2) * FLOOR_INFO[floor].noiseMul);
}

function seesPlayer(world, e, def, q) {
  if ((e.blindT ?? 0) > 0) return false; // 被閃光彈閃到
  const dx = q.x - e.x;
  const dy = q.y - e.y;
  const d = Math.hypot(dx, dy);
  // 貼身範圍背後也察覺得到；蹲著的人在背後就察覺不到
  if (d <= NEAR && !q.crouching) return lineClear(world.map, OPAQUE_NO_BUSH, e.x, e.y, q.x, q.y);
  if (d > def.vision) return false;
  if (def.cone < 360 && Math.abs(angleDiff(Math.atan2(dy, dx), e.angle)) > (def.cone * Math.PI) / 360) return false;
  if (d <= NEAR) return lineClear(world.map, OPAQUE_NO_BUSH, e.x, e.y, q.x, q.y);
  if (coverHides(world.map, e.x, e.y, q)) return false; // 蹲在沙包後面
  return lineClear(world.map, OPAQUE, e.x, e.y, q.x, q.y) && !smokeBlocks(world, e.x, e.y, q.x, q.y);
}

const alive = (q) => Boolean(q) && q.kind === 'player' && !q.dead && !q.result && !q.downed; // 倒地的人不咬
// 下水道的怪物（feral）：用槍的人（傭兵、拾荒者）也是獵物
const human = (q) => Boolean(q) && q.kind === 'npc' && !q.beast && !q.dead;
function prey(e, q) {
  return alive(q) || (e.feral === true && human(q));
}
// 可能的獵物（world.humans：這一步活著的用槍的人，world.js 算好的）
function preyLists(world, e) {
  return e.feral ? [world.players, world.humans ?? []] : [world.players];
}

// 窮追不捨的目標：還在這一局（沒死、沒撤離、沒離開）就繼續；倒地的時候先不追（不咬倒地的人，但還記著他）
function ragingAt(world, e) {
  if (e.rageId == null) return null;
  const t = world.byId.get(e.rageId);
  if (!t || t.dead || t.result) {
    e.rageId = null;
    goHome(world, e, 6); // 他死了、撤離了：回地盤
    return null;
  }
  return t.downed ? null : t;
}

// 正在追的那個還看得到就繼續追他；不然就是看得到的人裡最近的
function sense(world, e, def) {
  const cur = e.targetId !== null ? world.byId.get(e.targetId) : null;
  if (prey(e, cur) && seesPlayer(world, e, def, cur)) return { p: cur, sees: true };
  let best = null;
  let bestD = Infinity;
  for (const list of preyLists(world, e)) {
    for (const q of list) {
      if (!prey(e, q)) continue;
      const d = Math.hypot(q.x - e.x, q.y - e.y);
      if (d < bestD && d <= Math.max(def.vision, NEAR) + 0.5 && seesPlayer(world, e, def, q)) {
        bestD = d;
        best = q;
      }
    }
  }
  if (best) return { p: best, sees: true };
  return { p: prey(e, cur) ? cur : null, sees: false };
}

// 看到你：越近、你動得越多，越快發現。蹲著走比較不容易被發現
function notice(world, e, def, p, sees, dt) {
  if (!sees) {
    e.awareness = Math.max(0, e.awareness - 0.4 * dt);
    return;
  }
  if (leashed(world, e, def) && !inTerritory(world, e, def, p)) return; // 地盤外面的人不理
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  e.targetId = p.id;
  let rate = d <= NEAR ? 10 : 3.2 * (1 - (0.6 * d) / def.vision);
  if (p.crouching) rate *= 0.6;
  if (p.sprinting) rate *= 1.3;
  else if (Math.hypot(p.vx, p.vy) < 0.3) rate *= 0.7;
  if (e.state === 'investigate' || e.state === 'search') rate *= 1.5;
  e.awareness += rate * dt;
  if (e.awareness >= 1) startHunt(world, e, def, p);
  else if (e.awareness > 0.3 && (e.state === 'idle' || e.state === 'wander')) {
    // 覺得有東西：停下來盯著看
    e.state = 'idle';
    e.stateT = 2;
    e.goal = null;
    e.path = null;
    e.look = Math.atan2(p.y - e.y, p.x - e.x);
  }
}

function setLastSeen(e, pos) {
  e.lastSeen = { x: pos.x, y: pos.y };
  e.lostT = 0;
  e.guessed = false;
}

export function startHunt(world, e, def, pos) {
  e.state = 'hunt';
  e.blindHunt = false; // 看不到是誰打的：被打到的那一下會再設（startHunt 之後）
  e.alertAt = world.time; // 最後一次發現獵物的時間（背刺要等牠放鬆下來）
  setLastSeen(e, pos);
  e.lastVel = null;
  e.awareness = 1;
  e.goal = null;
  e.path = null;
  e.scentLost = false;
  e.jogging = true;
  if (def.call && !e.called) {
    e.called = true;
    emitNoise(world, e.x, e.y, def.call.radius, def.call.kind, e.id);
  }
  say(world, e, 'spot'); // 頭上跳叫聲的字（聲音照原本的叫聲）
  alertTarget(world, e, def);
}

// 野獸 Boss：被牠盯上的人畫面上會跳警告（同一個人 20 秒內只跳一次）
function alertTarget(world, e, def) {
  if (!def.boss || e.targetId === null || e.targetId === undefined) return;
  if (e.alertedId === e.targetId && world.time - e.alertedAt < 20) return;
  const t = world.byId.get(e.targetId);
  if (!t || t.kind !== 'player') return;
  e.alertedId = e.targetId;
  e.alertedAt = world.time;
  world.events.push({ type: 'alerted', id: e.targetId, by: e.id, beast: e.type });
}

function hunt(world, e, def, p, sees, dt) {
  if (!p) {
    toSearch(world, e, 3, 5);
    return;
  }
  // 下水道的怪物不會爬出人孔：獵物到了別的地方（上去街上了）就放棄
  if (e.zoneBound && world.zoneGrid && zoneOf(world, p.x, p.y) !== zoneOf(world, e.x, e.y)) {
    e.targetId = null;
    toSearch(world, e, 2, 4);
    return;
  }
  e.targetId = p.id;
  alertTarget(world, e, def); // 追擊中換了目標：新的那個人也要知道
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  // 野狗追氣味：看不到也知道你在哪；你站進淺水、或跑太遠，氣味就斷了
  if (sees) e.scentLost = false;
  else if (def.scent && !e.scentLost && (d > def.scent || inWater(world, p))) e.scentLost = true;
  const tracking = sees || (def.scent && !e.scentLost) || e.rageId === p.id; // 窮追不捨：一直知道你在哪
  if (tracking) {
    setLastSeen(e, p);
    e.lastVel = { x: p.vx || 0, y: p.vy || 0 };
    e.blindHunt = false;
  } else {
    e.lostT += dt;
    // 0.54：Boss 被打到之後（BOSS_RAGE 秒內）一定走到打過來的地方才放棄（遠處打的也一樣），走不到才放棄
    // 0.55：小怪被看不到的人打到找過來：MOB_GIVE_UP 秒沒有新的消息就放棄，只找一下
    if (e.lostT > (e.blindHunt ? MOB_GIVE_UP : GIVE_UP) && !(def.boss && e.bossRage > world.time)) {
      if (e.blindHunt) toSearch(world, e, MOB_SEARCH[0], MOB_SEARCH[1]);
      else toSearch(world, e, 3, 5);
      e.blindHunt = false;
      return;
    }
  }
  // 衝撞中：由 updateCharge 處理移動
  if (e.charge) return;
  // 蓄力衝撞：中距離、看得到你、中間沒有東西擋。下水道的怪物沒有眼睛：剛聽到你在哪（這一步才聽到的）就往那裡撲
  const fresh = def.sewer && !sees && e.lostT <= 0.25 && e.lastSeen;
  const at = sees ? p : e.lastSeen;
  const da = fresh ? Math.hypot(at.x - e.x, at.y - e.y) : d;
  if (def.charge && (sees || fresh) && !e.bite && world.time >= e.chargeReady && da >= def.charge.min && da <= def.charge.max &&
    walkableLine(world.map, e.x, e.y, at.x, at.y, e.radius)) {
    startCharge(world, e, at);
    return;
  }
  // 撲咬中：站穩，稍微跟著你轉
  if (e.bite) {
    if (!e.bite.struck) turnToward(e, Math.atan2(p.y - e.y, p.x - e.x), e.turnRate * 0.5 * dt);
    return;
  }
  // 夠近了：撲上去
  const reach = e.radius + p.radius + def.attack.reach * 0.8;
  if ((sees || e.horde) && d <= reach && lineClear(world.map, REACH_BLOCK, e.x, e.y, p.x, p.y)) { // 殭屍模式：貼身的一定咬得到（蹲在背後也一樣）
    turnToward(e, Math.atan2(p.y - e.y, p.x - e.x), e.turnRate * dt);
    if (Math.abs(angleDiff(Math.atan2(p.y - e.y, p.x - e.x), e.angle)) < 0.6) startBite(world, e);
    return;
  }
  // 追丟了：往你最後跑的方向多追一段（猜你躲去哪），到了還是沒有就四處聞聞
  if (!tracking && !e.guessed && e.lostT > 0.3) {
    e.guessed = true;
    const v = e.lastVel;
    if (v && Math.hypot(v.x, v.y) > 0.5) {
      const gx = e.lastSeen.x + v.x * 1.2;
      const gy = e.lastSeen.y + v.y * 1.2;
      if (walkableLine(world.map, e.lastSeen.x, e.lastSeen.y, gx, gy, 0.2)) e.lastSeen = { x: gx, y: gy };
    }
  }
  if (!tracking && Math.hypot(e.lastSeen.x - e.x, e.lastSeen.y - e.y) < 0.8) {
    if (e.blindHunt) toSearch(world, e, MOB_SEARCH[0], MOB_SEARCH[1]);
    else toSearch(world, e, 4, 7);
    e.blindHunt = false;
    return;
  }
  chase(world, e, def, e.lastSeen, dt, tracking ? e.radius + p.radius + 0.05 : 0);
  separate(world, e);
}

// 被打痛了：短時間內受到太多傷害，就先退開躲一下（打帶跑）
function checkLurk(world, e, def) {
  const L = def.lurk;
  if (e.hp < e.lastHp) e.hurtLog.push([world.time, e.lastHp - e.hp]);
  e.lastHp = e.hp;
  while (e.hurtLog.length && world.time - e.hurtLog[0][0] > L.retreat) e.hurtLog.shift();
  if (e.state !== 'hunt' || world.time < e.lurkReady || e.bite) return;
  const recent = e.hurtLog.reduce((s, [, d]) => s + d, 0);
  if (recent < L.hurt) return;
  const t = world.byId.get(e.targetId);
  if (!t) return;
  // 往遠離你的方向找一個點（找不到就隨便一個方向）
  const away = Math.atan2(e.y - t.y, e.x - t.x);
  let spot = null;
  for (let i = 0; i < 8 && !spot; i++) {
    const a = away + world.rng.range(-1.2, 1.2);
    const d = world.rng.range(8, 13);
    const x = e.x + Math.cos(a) * d;
    const y = e.y + Math.sin(a) * d;
    if (!world.map.isSolid(Math.floor(x), Math.floor(y)) && (!leashed(world, e, def) || inTerritory(world, e, def, { x, y }))) spot = { x, y };
  }
  if (!spot) return;
  e.hurtLog.length = 0;
  e.state = 'lurk';
  e.goal = spot;
  e.path = null;
  e.repathT = 0;
  e.stuckCount = 0;
  e.lurkUntil = world.time + world.rng.range(L.hide[0], L.hide[1]);
  e.lurkReady = e.lurkUntil + L.cooldown;
}

// 往目標衝：中間沒有東西擋就直線衝過去，不然照路徑走（會繞過牆、開門）。stop：停在離目標多遠（不要撞進人裡面）
function chase(world, e, def, at, dt, stop = 0) {
  const map = world.map;
  if (walkableLine(map, e.x, e.y, at.x, at.y, e.radius)) {
    e.path = null;
    e.goal = null;
    const dx = at.x - e.x;
    const dy = at.y - e.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) return;
    turnToward(e, Math.atan2(dy, dx), e.turnRate * dt);
    if (len <= stop) return;
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    const sp = Math.min(len - stop, (e.speed ?? def.speed) * FLOOR_INFO[map.getFloor(cx, cy)].speedMul * BLOCK_INFO[map.getBlock(cx, cy)].speedMul * dt);
    let ux = dx / len;
    let uy = dy / len;
    // 還有一段距離：左右閃著衝過來
    if (def.weave && len > 3) {
      const w = Math.sin(world.time * def.weave.freq + e.id * 1.7) * def.weave.amp;
      const mx = ux - uy * w;
      const my = uy + ux * w;
      const m = Math.hypot(mx, my);
      ux = mx / m;
      uy = my / m;
    }
    moveCircle(map, e, ux * sp, uy * sp, e.radius);
    return;
  }
  // 目標移動了一段距離：重新找路
  if (!e.goal || Math.hypot(e.goal.x - at.x, e.goal.y - at.y) > 2) {
    e.goal = { x: at.x, y: at.y };
    e.path = null;
    e.repathT = 0;
    e.stuckCount = 0;
  }
  if (followPath(world, e, e.speed ?? def.speed, dt, true) === 'failed') toSearch(world, e, 3, 6);
}

// 一群衝過來時不要全部疊在一起，也不要疊在玩家身上
export function separate(world, e) {
  for (const o of world.entities) {
    if (o === e || o.dead || (o.kind !== 'npc' && o.kind !== 'player')) continue;
    const dx = e.x - o.x;
    const dy = e.y - o.y;
    const min = e.radius + o.radius;
    const d = Math.hypot(dx, dy);
    if (d >= min || d < 1e-4) continue;
    const push = (min - d) * 0.5;
    moveCircle(world.map, e, (dx / d) * push, (dy / d) * push, e.radius);
  }
}

function inWater(world, p) {
  return world.map.getFloor(Math.floor(p.x), Math.floor(p.y)) === F.WATER;
}

// ---------- 衝撞（巨熊） ----------
function startCharge(world, e, p) {
  const a = Math.atan2(p.y - e.y, p.x - e.x);
  e.charge = { phase: 'windup', t: 0, dx: Math.cos(a), dy: Math.sin(a), hit: false };
  e.path = null;
  e.goal = null;
  emitNoise(world, e.x, e.y, 26, 'roar', e.id);
  world.events.push({ type: 'charge', id: e.id, x: e.x, y: e.y, angle: a });
}

function updateCharge(world, e, def, dt) {
  const c = e.charge;
  const C = def.charge;
  c.t += dt;
  if (c.phase === 'windup') {
    // 準備時還會跟著你轉（前七成），最後一下就鎖定方向：看到牠低頭就要準備閃（下水道的怪物：跟著聽到的位置轉）
    const t = def.sewer ? e.lastSeen : world.byId.get(e.targetId);
    if (t && !t.dead && c.t < C.windup * 0.7) {
      const a = Math.atan2(t.y - e.y, t.x - e.x);
      turnToward(e, a, e.turnRate * dt);
      c.dx = Math.cos(e.angle);
      c.dy = Math.sin(e.angle);
    }
    if (c.t >= C.windup) {
      c.phase = 'run';
      c.t = 0;
    }
    return;
  }
  if (c.phase === 'run') {
    const sp = C.speed * dt;
    const ox = e.x;
    const oy = e.y;
    moveCircle(world.map, e, c.dx * sp, c.dy * sp, e.radius);
    // 撞到人：重傷，把人撞飛一段
    if (!c.hit) {
      for (const q of preyLists(world, e).flat()) {
        if (!prey(e, q) || Math.hypot(q.x - e.x, q.y - e.y) > e.radius + q.radius + 0.25) continue;
        c.hit = true;
        ATTACK_DEFS[e.type + ':charge'] ??= { name: C.name, rarity: 'legendary' };
        emitNoise(world, q.x, q.y, NOISE.meleeHit, 'meleeHit', e.id);
        dealDamage(world, q, C.damage, e, ATTACK_DEFS[e.type + ':charge'], { melee: true, bleed: 0.5 });
        if (!q.dead) moveCircle(world.map, q, c.dx * 1.6, c.dy * 1.6, q.radius);
        world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: true });
        c.phase = 'recover';
        c.t = 0;
        break;
      }
      if (c.phase !== 'run') return;
    }
    // 撞到牆、樹、岩石：暈一下（硬皮沒有用）
    if (Math.hypot(e.x - ox, e.y - oy) < sp * 0.4) {
      c.phase = 'stun';
      c.t = 0;
      e.hide = 0;
      e.headHide = 0;
      world.events.push({ type: 'stun', id: e.id, x: e.x, y: e.y });
      emitNoise(world, e.x, e.y, 14, 'impact', e.id);
      return;
    }
    if (c.t >= C.time) {
      c.phase = 'recover';
      c.t = 0;
    }
    return;
  }
  if (c.phase === 'stun' ? c.t >= C.stun : c.t >= 0.5) {
    endCharge(e);
    e.chargeReady = world.time + C.cooldown;
  }
}

// 衝撞結束（或被打斷）：硬皮恢復
function endCharge(e) {
  if (!e.charge) return;
  const def = ENEMIES[e.type];
  e.charge = null;
  e.hide = def.hide ?? 0;
  e.headHide = def.headHide ?? 0;
}

export function startBite(world, e) {
  e.bite = { t: 0, struck: false };
  world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
}

export function updateBite(world, e, def, dt) {
  const a = def.attack;
  e.bite.t += dt;
  if (!e.bite.struck && e.bite.t >= a.windup) {
    e.bite.struck = true;
    strike(world, e, def);
  }
  if (e.bite.t >= a.windup + a.recover) e.bite = null;
}

// 撲下去的那一刻：往前衝一小段（不會衝過頭撞進人裡面），咬面前最近的玩家。牆、關著的門、樹後面的咬不到
function strike(world, e, def) {
  const a = def.attack;
  const ahead = world.byId.get(e.targetId);
  const room = ahead && !ahead.dead ? Math.hypot(ahead.x - e.x, ahead.y - e.y) - e.radius - ahead.radius - 0.05 : a.reach;
  const lunge = Math.max(0, Math.min(a.reach * 0.5, room));
  if (lunge > 0) moveCircle(world.map, e, Math.cos(e.angle) * lunge, Math.sin(e.angle) * lunge, e.radius);
  const reach = e.radius + a.reach;
  const half = (70 * Math.PI) / 180;
  let target = null;
  let best = Infinity;
  for (const q of preyLists(world, e).flat()) {
    if (!prey(e, q)) continue;
    const dx = q.x - e.x;
    const dy = q.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d - q.radius > reach) continue;
    const limit = d < e.radius + q.radius + 0.3 ? Math.PI / 2 : half;
    if (d > 0.2 && Math.abs(angleDiff(Math.atan2(dy, dx), e.angle)) > limit) continue;
    if (!lineClear(world.map, REACH_BLOCK, e.x, e.y, q.x, q.y)) continue;
    if (d < best) {
      best = d;
      target = q;
    }
  }
  world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: Boolean(target) });
  if (!target) return;
  emitNoise(world, target.x, target.y, NOISE.meleeHit, 'meleeHit', e.id);
  ATTACK_DEFS[e.type] ??= { name: a.name, rarity: def.boss ? 'legendary' : 'common' };
  dealDamage(world, target, e.dmg ?? a.damage, e, ATTACK_DEFS[e.type], { melee: true, bleed: a.bleed }); // e.dmg：殭屍模式每一隻的傷害
  // 很重的一下（殭屍模式的重屍）：把人推開
  if (a.shove && !target.dead && !target.downed) moveCircle(world.map, target, Math.cos(e.angle) * a.shove, Math.sin(e.angle) * a.shove, target.radius);
}

// 聽覺：玩家的聲音（腳步、開槍、開門…）會引過去；別的敵人的聲音不理會，
// 只有霧屍、霧中人會被任何槍聲引過去。同一群的野狗叫了，其他的也會一起來
function hear(world, e, def) {
  for (const n of world.noises) {
    if (n.id <= e.lastNoise) continue;
    e.lastNoise = n.id;
    if (n.sourceId === e.id || n.crouch) continue; // 蹲著走的腳步聲不理會
    const src = world.byId.get(n.sourceId);
    // 汙水巨獸大吼（0.58）：附近的下水道怪物都跟著去追同一個人
    if (def.sewer && src && src !== e && src.boss && src.beast && ENEMIES[src.type]?.sewer && n.kind === 'roar') {
      if (e.state === 'hunt' || src.state !== 'hunt' || !src.lastSeen) continue;
      if (!canHear(world, n, e.x, e.y, def.hearing, def.hearingMax)) continue;
      e.targetId = src.targetId;
      startHunt(world, e, def, src.lastSeen);
      continue;
    }
    // 同伴在叫：牠正在追人，一起去
    if (src && src.beast && src.type === e.type && src.pack === e.pack && def.call && n.kind === def.call.kind) {
      if (e.state === 'hunt' || e.calmT > 0 || src.state !== 'hunt' || !src.lastSeen) continue;
      if (!canHear(world, n, e.x, e.y, def.hearing, def.hearingMax)) continue;
      e.targetId = src.targetId;
      startHunt(world, e, def, src.lastSeen);
      e.blindHunt = Boolean(src.blindHunt); // 叫的那隻也不知道是誰打的：一樣只找一下
      continue;
    }
    // 開槍的人可能已經離開這一局（撤離、斷線）：當成玩家的聲音
    const fromPlayer = !src || src.kind === 'player' || (e.feral && human(src)); // 下水道的怪物：傭兵的聲音也是獵物的聲音
    const gun = n.kind === 'gun' || n.kind === 'explosion';
    if (!fromPlayer && !(gun && e.type !== 'dog')) continue;
    if (!canHear(world, n, e.x, e.y, def.hearing, def.hearingMax)) continue;
    // 有地盤的 Boss：地盤外面的聲音不理（霧中人只聽得到黑沼裡的聲音）
    if (leashed(world, e, def) && !inTerritory(world, e, def, n)) continue;
    const quiet = n.kind === 'step' || n.kind === 'search' || n.kind === 'swing' || n.kind === 'reload';
    // 聽聲辨位有誤差：越遠越不準
    const fuzz = Math.hypot(n.x - e.x, n.y - e.y) * 0.1;
    let tx = n.x + (world.rng.float() * 2 - 1) * fuzz;
    let ty = n.y + (world.rng.float() * 2 - 1) * fuzz;
    // 誤差跑出地盤（例如黑沼外面）、跑出下水道：用聲音本來的位置，不要走出去找
    if ((leashed(world, e, def) && !inTerritory(world, e, def, { x: tx, y: ty })) || (e.zoneBound && world.zoneGrid && zoneOf(world, tx, ty) !== zoneOf(world, n.x, n.y))) {
      tx = n.x;
      ty = n.y;
    }
    if (e.state === 'hunt' || e.state === 'lurk') {
      // 追擊中看不到你：聽到你的聲音就知道你在哪（霧中人就是這樣追人的）；退開躲著的時候只記住位置
      if (src && src.id === e.targetId && (e.lostT > 0 || e.state === 'lurk')) setLastSeen(e, { x: tx, y: ty });
      continue;
    }
    if (e.calmT > 0) continue;
    // 霧中人、下水道的怪物：聽到玩家（下水道：傭兵也是）的聲音就直接撲過去。
    // 下水道的怪物：從人孔傳下來的聲音（echo）只去爬梯底下看看（街上的人牠們追不到）
    if ((e.type === 'mistman' && fromPlayer && src) || (def.sewer && fromPlayer && src && prey(e, src) && !n.echo)) {
      e.targetId = src.id;
      startHunt(world, e, def, { x: tx, y: ty });
      continue;
    }
    e.look = Math.atan2(n.y - e.y, n.x - e.x);
    if (quiet) e.awareness = Math.min(0.9, e.awareness + 0.2);
    if (e.state === 'investigate' && e.goal && Math.hypot(e.goal.x - tx, e.goal.y - ty) < 4) {
      e.goal = { x: tx, y: ty };
      e.jogging = e.jogging || !quiet;
      continue;
    }
    setGoal(e, tx, ty, 'investigate', !quiet);
  }
}

function setGoal(e, x, y, state, jog) {
  e.state = state;
  e.goal = { x, y };
  e.path = null;
  e.repathT = 0;
  e.jogging = jog;
  e.stuckT = 0;
  e.stuckCount = 0;
  e.pathFailT = 0;
}

function toIdle(world, e) {
  e.state = 'idle';
  e.stateT = world.rng.range(3, 9);
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.called = false;
}

function toSearch(world, e, min, max) {
  e.state = 'search';
  endCharge(e);
  e.stateT = world.rng.range(min, max);
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.bite = null;
  // 霧屍被引到哪裡就在那裡待下來：槍聲響得越多的地方，霧屍會越聚越多
  if (e.type === 'zombie') e.home = { x: e.x, y: e.y };
}

// 放棄，回地盤。calm：回去的路上幾秒內不理會聲音（不然會被同一串槍聲一直拉回來）
function goHome(world, e, calm) {
  endCharge(e);
  setGoal(e, e.home.x, e.home.y, 'wander', false);
  e.called = false;
  e.targetId = null;
  e.awareness = 0;
  e.calmT = calm;
}

function idle(world, e, def, dt) {
  lookAround(world, e, dt, 0.8);
  e.stateT -= dt;
  if (e.stateT > 0) return;
  const pt = randomPoint(world, e, e.home.x, e.home.y, WANDER[e.type] ?? 6);
  if (pt) setGoal(e, pt.x, pt.y, 'wander', false);
  else e.stateT = 3;
}

function lookAround(world, e, dt, mul) {
  e.lookT -= dt * mul;
  if (e.lookT <= 0) {
    e.lookT = world.rng.range(1.5, 4);
    e.look = e.angle + world.rng.range(-1.4, 1.4);
  }
  turnToward(e, e.look, 1.6 * mul * dt);
}

// 地盤裡隨便一個走得到的點（霧中人在沼澤裡，淺水也可以）
function randomPoint(world, e, cx, cy, r) {
  const map = world.map;
  for (let i = 0; i < 8; i++) {
    const a = world.rng.range(-Math.PI, Math.PI);
    const d = world.rng.range(1, r);
    const tx = Math.floor(cx + Math.cos(a) * d);
    const ty = Math.floor(cy + Math.sin(a) * d);
    if (map.isSolid(tx, ty) || map.getBlock(tx, ty) === B.BUSH) continue;
    if (e.type !== 'mistman' && map.getFloor(tx, ty) === F.WATER) continue;
    return { x: tx + 0.5, y: ty + 0.5 };
  }
  return null;
}
