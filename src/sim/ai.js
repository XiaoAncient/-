import { coveredFrom, bulletRay } from './cover.js';
import { throwItem, throwLanding, THROW_RANGE } from './throwables.js';
import { NPC, NPC_SKILL, NOISE } from '../config.js';
import { tmZombie } from './trainmelee.js'; // 1.20.1
import { B, F, OPAQUE, OPAQUE_NO_BUSH, FLOOR_INFO, BLOCK_INFO } from './tiles.js';
import { lineClear, angleDiff, coverHides } from './visibility.js';
import { moveCircle } from './collision.js';
import { findPath, findNearest, walkableLine } from './pathfind.js';
import { fire, startReload, currentWeapon, updateWeaponTimers, roughFrom } from './combat.js';
import { canHear, emitNoise, stepNoise } from './noise.js';
import { openDoor } from './doors.js';
import { smokeBlocks, inFire } from './throwables.js';
import { zoneOf } from './zones.js';
import { usePortal, nextPortal, followTrail } from './portals.js';
import { say } from './voice.js';
import { npcInject, updateStims } from './stims.js';
import { updateSniper, sniperHear } from './sniper.js';
import { lightFx } from './light.js';
import { targetable, visibleIn, seeRate, trespasser, suspect, startEscort, escortTick } from './stealth.js';
import { diffOf } from './heist.js';
import { PUSH } from '../data/heist.js';
import { sentryProxy } from './sentry.js';
import { copSpecial, copStunned } from './copspecial.js';

// 拾荒者 AI。狀態：
//   idle 站著張望 → patrol 在家附近閒晃
//   investigate 聽到聲音／瞄到可疑的東西，過去看看 → search 到了四處張望
//   combat 看到你，開火 → chase 你躲起來了，追到最後看到你的位置
// 公平性規則：視野和玩家一樣會被牆、樹、灌木擋；發現到開槍有反應時間；轉身有速度上限；有額外散佈。

const HALF_CONE = (NPC.coneDeg * Math.PI) / 360;
// 0.54：Boss 被玩家打到之後這麼多秒內（每被打一次重新算）不守崗位：循著打過來的方向、聽到的槍聲去找打他的人，
// 身邊 ESCORT_RANGE 格內的護衛（哨兵）一起去。時間到了還找不到人就回崗位
export const BOSS_HUNT = 45;
const ESCORT_RANGE = 14;
// 0.55：小怪（拾荒者、傭兵、精英傭兵）也會：被打到之後 MOB_HUNT 秒內（哨兵也離開崗位）循著打過來的方向找人。
// 比 Boss 笨：時間短、盲射更不準、撐得更短，走到了只找一下（MOB_SEARCH 秒），不會叫別人一起來
export const MOB_HUNT = 15;
export const MOB_SEARCH = [2, 3.5];
// 看不到打他的人、但打過來的地方中間沒擋住、在射程內：朝那裡還擊（多偏 error 度），最後一次被子彈打到之後 hold 秒內，之後就去找
const SUPPRESS = { boss: { error: 4, hold: 3 }, mob: { error: 8, hold: 1.5 } };
const SUPPRESS_MIN = 8; // 打過來的地方比這個近：看不到就是人不在那裡了，直接過去找
const SQUEEZE_R = 0.42; // 大隻的卡住時縮到多大（比 1 格寬的縫小）
const PATH_BUDGET = 3; // 下水道的怪物一步最多幾隻重新找路

// 朝子彈打過來的地方還擊（e.hitOrigin：被子彈打到時記下來；爆炸、火不算）。p：正在對付的人（倒地、死了、撤離了就不打）
function suppressing(world, e, p) {
  const o = e.hitOrigin;
  if (!(e.huntUntil > world.time) || !o || world.time - o.t > SUPPRESS[e.boss ? 'boss' : 'mob'].hold) return false;
  if (!p || p.dead || p.downed || p.result) return false; // 倒地的人不打
  const cw = currentWeapon(e);
  const d = Math.hypot(o.x - e.x, o.y - e.y);
  if (!cw || d < SUPPRESS_MIN || d > cw.def.range * 0.9) return false;
  return lineClear(world.map, OPAQUE, e.x, e.y, o.x, o.y) && !smokeBlocks(world, e.x, e.y, o.x, o.y);
}

// 門口附近：不會開門的大隻不縮（擠進屋裡，門被關上就出不來了）
function nearDoor(map, x, y) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const b = map.getBlock(Math.floor(x) + dx, Math.floor(y) + dy);
      if (b === B.DOOR || b === B.DOOR_OPEN) return true;
    }
  }
  return false;
}

// 哨兵：固守崗位（不巡邏、不離開去查看聲音、不追人）。Boss 被打到之後的 BOSS_HUNT 秒內不算（連他的護衛）
function guarding(world, e) {
  return e.guard && !(e.huntUntil > world.time);
}

// Boss 被打到：離開崗位去找打他的人，身邊的護衛一起來。from：打過來的地方
function bossHunt(world, e, hitter, from) {
  const until = world.time + BOSS_HUNT;
  e.huntUntil = until;
  const zone = world.zoneGrid ? zoneOf(world, e.x, e.y) : 0;
  for (const q of world.entities) {
    if (q === e || q.kind !== 'npc' || q.beast || q.dead || !q.guard || q.boss) continue;
    if (Math.hypot(q.x - e.x, q.y - e.y) > ESCORT_RANGE) continue;
    if (world.zoneGrid && zoneOf(world, q.x, q.y) !== zone) continue; // 大樓的別層、外面的不算
    q.huntUntil = until;
    if (q.state !== 'combat' && q.state !== 'chase') {
      q.targetId = hitter.id;
      enterCombat(world, q, from, 0.4);
    }
  }
}

export function turnToward(e, target, maxStep) {
  const d = angleDiff(target, e.angle);
  e.angle += Math.abs(d) <= maxStep ? d : Math.sign(d) * maxStep;
}

// 敵人多遠看得到這個人：玩家拿著裝了戰術燈的槍、頭盔裝了頭燈（0.60），光會被看到，比較遠就發現
export function sightRange(t) {
  return NPC.visionRange * (t.kind === 'player' ? lightFx(t).noticed : 1);
}

export function canSee(world, e, t) {
  if ((e.blindT ?? 0) > 0) return false; // 被閃光彈閃到
  const dx = t.x - e.x;
  const dy = t.y - e.y;
  const d = Math.hypot(dx, dy);
  if (d > sightRange(t)) {
    // 0.56 狙擊手的狙擊鏡：面向的窄角度裡看得很遠（一樣會被牆、樹、灌木、煙、沙包擋住）
    const sc = e.scope;
    if (!sc || d > sc.range || Math.abs(angleDiff(Math.atan2(dy, dx), e.angle)) > sc.half) return false;
    if (coverHides(world.map, e.x, e.y, t)) return false;
    return lineClear(world.map, OPAQUE, e.x, e.y, t.x, t.y) && !smokeBlocks(world, e.x, e.y, t.x, t.y);
  }
  // 貼身範圍：背後也察覺得到，灌木、煙霧也藏不住。但蹲著的人在背後就察覺不到（可以偷偷摸過去背刺）
  const near = d <= NPC.nearRadius;
  if (near && !t.crouching) return lineClear(world.map, OPAQUE_NO_BUSH, e.x, e.y, t.x, t.y);
  if (Math.abs(angleDiff(Math.atan2(dy, dx), e.angle)) > HALF_CONE) return false;
  if (near) return lineClear(world.map, OPAQUE_NO_BUSH, e.x, e.y, t.x, t.y);
  if (coverHides(world.map, e.x, e.y, t)) return false; // 蹲在沙包後面
  return lineClear(world.map, OPAQUE, e.x, e.y, t.x, t.y) && !smokeBlocks(world, e.x, e.y, t.x, t.y);
}

// 這一步要對付哪個玩家：正在交戰的那個還看得到就繼續打他；不然就是看得到的人裡最近的
export function pickTarget(world, e) {
  const cur = e.targetId !== null ? world.byId.get(e.targetId) : null;
  if (cur && !cur.dead && !cur.downed && targetable(world, cur) && canSee(world, e, cur) && visibleIn(world, e, cur)) return { p: cur, sees: true }; // targetable：搶劫模式警報響之前只看可疑的人；visibleIn（0.74）：暗處看不到
  // 剛被他打到（例如從背後開槍）：先轉過去找他，不要馬上改打別人
  if (cur && !cur.dead && !cur.downed && e.lastHitBy === cur.id && world.time - e.lastHitTime < 2.5) return { p: cur, sees: false };
  let best = null;
  let bestD = Infinity;
  for (const q of world.players) {
    if (q.dead || q.result || q.downed || !targetable(world, q)) continue; // 倒地的人不打；搶劫模式警報響之前，沒戴面具、不在員工區的人不可疑
    const d = Math.hypot(q.x - e.x, q.y - e.y);
    if (d < bestD && canSee(world, e, q) && visibleIn(world, e, q)) {
      bestD = d;
      best = q;
    }
  }
  // 0.58：下水道的怪物（feral）也是敵人：看得到就打（和玩家一樣，打近的）
  for (const q of world.ferals ?? []) {
    if (q.dead) continue;
    const d = Math.hypot(q.x - e.x, q.y - e.y);
    if (d < bestD && d <= NPC.visionRange && canSee(world, e, q)) {
      bestD = d;
      best = q;
    }
  }
  // 0.72 搶劫模式：警察（特殊警察、狙擊手以外）也會打看得到、還在開槍（有子彈）的砲塔（比較近就先打它）
  if (world.hs && e.police && !e.hsSpec && !e.sniper) {
    for (const k of world.hs.deps) {
      if (k.kind !== 'sentry' || k.broken || k.ammo <= 0) continue; // 沒子彈的砲塔不理（不會變成誘餌）
      const d = Math.hypot(k.x - e.x, k.y - e.y);
      if (d < bestD && canSee(world, e, sentryProxy(k))) {
        bestD = d;
        best = sentryProxy(k);
      }
    }
  }
  if (best) return { p: best, sees: true };
  // 誰都看不到：還記得正在追的那個人
  return { p: cur && !cur.dead ? cur : null, sees: false };
}

export function updateNpc(world, e, dt) {
  if (e.dead) return;
  // 0.75 搶劫模式：被綁起來的保全不動、不看、不聽；被從背後抓著（制伏到一半）不能動，放開了就轉過來打抓他的人
  if (e.tied) {
    e.moveSpeed = 0;
    return;
  }
  if (e.grab) {
    if (world.time - e.grab.t <= 0.12) {
      e.moveSpeed = 0;
      return;
    }
    const g = world.byId.get(e.grab.id);
    e.grab = null;
    if (g && !g.dead && !g.downed) {
      e.targetId = g.id;
      e.angle = Math.atan2(g.y - e.y, g.x - e.x);
      enterCombat(world, e, g, 0.2);
    }
  }
  if (e.traid && (tmZombie(world, e, dt) || (e.zstunUntil ?? 0) > world.time)) {
    e.moveSpeed = 0; // 1.19.0 火車模式的人類敵人：被刀砍到愣一下（trainmelee.js 的 react）；1.20.1 審查：打退、停頓也照殭屍的算
    return;
  }
  updateWeaponTimers(world, e, dt);
  updateStims(world, e, dt); // 針劑的時間：被閃到、躲火的時候也照樣在走
  if (e.nadeCd > 0) e.nadeCd -= dt;
  const wasBlind = (e.blindT ?? 0) > 0;
  if (wasBlind) e.blindT = Math.max(0, e.blindT - dt);
  const bx = e.x;
  const by = e.y;
  e.laser = null; // 狙擊手的紅外線：這一步有在瞄才打開（sniper.js）

  if (e.sniper) sniperHear(world, e);
  else hear(world, e);
  // 站在火裡：先跑出來（最優先）
  if (evadeFire(world, e, dt)) {
    if (e.hsSpec) copStunned(world, e); // 0.67：跑出火：放開電擊、停下衝刺
    const moved = Math.hypot(e.x - bx, e.y - by);
    e.moveSpeed = moved / dt;
    stepNoise(world, e, moved, NOISE.jog);
    return;
  }
  // 被閃光彈閃到：站在原地亂轉，不開槍、不追人；恢復之後要重新反應一下才開槍
  if (wasBlind) {
    if (e.blindT > 0) {
      if (e.hsSpec) copStunned(world, e); // 0.67 特殊警察：放開電擊、停下衝刺
      turnToward(e, e.angle + (world.rng.float() - 0.5) * 2, NPC.turnRate * 0.5 * dt);
      e.moveSpeed = 0;
      return;
    }
    e.reactT = Math.max(e.reactT ?? 0, 0.5);
  }
  if (evadeGrenade(world, e, dt)) {
    if (e.hsSpec) copStunned(world, e); // 0.67：躲手榴彈：放開電擊、停下衝刺
    const moved = Math.hypot(e.x - bx, e.y - by);
    e.moveSpeed = moved / dt;
    stepNoise(world, e, moved, NOISE.jog);
    return;
  }
  // 針劑：傭兵、Boss 血掉到一半左右打一針（0.5 秒站著不開槍）
  if (npcInject(world, e, dt)) {
    e.moveSpeed = 0;
    return;
  }
  const { p, sees } = pickTarget(world, e);
  if (e.sniper) updateSniper(world, e, p, sees, dt); // 0.56：狙擊手（sniper.js）
  else if (!(e.hsSpec && copSpecial(world, e, p, sees, dt))) regular(world, e, p, sees, dt); // 0.67：搶劫模式的特殊警察（copspecial.js）

  const moved = e.portalTick === world.tick ? 0 : Math.hypot(e.x - bx, e.y - by); // 走大門、樓梯傳送過去的不算走路
  e.moveSpeed = moved / dt;
  const floor = world.map.getFloor(Math.floor(e.x), Math.floor(e.y));
  stepNoise(world, e, moved, (e.jogging ? NOISE.jog : NOISE.walk) * FLOOR_INFO[floor].noiseMul * (e.quietMul ?? 1)); // quietMul：隱形人腳步很輕
}

// 一般用槍的敵人（拾荒者、傭兵、Boss）：被打到、發現你、狀態
function regular(world, e, p, sees, dt) {
  // 被玩家打到：立刻對付打他的人
  if (e.lastHitTime > e.handledHit) {
    e.handledHit = e.lastHitTime;
    const hitter = world.byId.get(e.lastHitBy);
    if (hitter && hitter.kind === 'player' && !hitter.dead && !hitter.downed) { // 倒地的人打到的（子彈在他倒地之後才打到）：不轉過去打他
      // 打過來的地方：子彈是開槍的位置；爆炸、火是爆炸點，改成丟的人大概的方向（不準）
      const from = e.lastHitArea ? roughFrom(world, e, hitter) : e.lastHitFrom;
      e.hitOrigin = e.lastHitArea ? null : { x: from.x, y: from.y, t: world.time }; // 只朝子彈打過來的地方還擊
      if (e.boss) bossHunt(world, e, hitter, from); // 0.54：Boss 去找打他的人
      else e.huntUntil = Math.max(e.huntUntil ?? 0, world.time + MOB_HUNT); // 0.55：小怪也去找（時間短）
      if (hitter !== p) {
        p = hitter;
        sees = canSee(world, e, hitter);
      }
      e.targetId = hitter.id;
      if (!sees && !e.blindHunt && e.state !== 'combat' && e.state !== 'chase') e.blindHunt = true; // 看不到是誰打的（找到了就清掉）
      if (e.state === 'combat' || e.state === 'chase') {
        if (!sees) e.lastSeen = { x: from.x, y: from.y };
        // 在追：打得到打過來的地方就停下來還擊；不然離原本要去的地方很遠就改去那裡
        if (!sees && e.state === 'chase') {
          if (suppressing(world, e, hitter)) enterCombat(world, e, from, 0.3);
          else if (!e.goal || Math.hypot(e.goal.x - from.x, e.goal.y - from.y) > 4) setGoal(e, from.x, from.y, 'chase', true);
        }
      } else {
        enterCombat(world, e, from, 0.25);
      }
    } else if (hitter && hitter.feral && !hitter.dead) {
      // 0.58：被下水道的怪物咬到：轉過去打牠
      if (hitter !== p) {
        p = hitter;
        sees = canSee(world, e, hitter);
      }
      e.targetId = hitter.id;
      if (e.state !== 'combat') enterCombat(world, e, hitter, 0.2);
    }
  }
  if (e.state === 'escort') {
    // 0.74 搶劫模式：請沒戴面具的人出去（stealth.js）；路上看到別的可疑的人照樣會發現（另外算，和平常一樣慢慢變滿）
    const s = e.escort;
    if (s && p && sees && p.id !== s.id && suspect(world, p)) {
      const keep = e.awareness;
      e.awareness = s.other ?? 0;
      notice(world, e, p, sees, dt);
      if (e.state === 'escort') {
        s.other = e.awareness;
        e.awareness = keep;
        e.targetId = s.id;
      }
    } else if (s) s.other = Math.max(0, (s.other ?? 0) - 0.3 * dt);
  } else if (e.state !== 'combat' && e.state !== 'chase' && e.state !== 'hold') notice(world, e, p, sees, dt);

  switch (e.state) {
    case 'idle':
      idle(world, e, dt);
      break;
    case 'patrol': {
      const r = followPath(world, e, NPC.speedWalk, dt, true);
      if (r === 'failed' && e.route) e.routeI = (e.routeI + 1) % e.route.length; // 0.74 巡邏：走不到（逃亡車停在那裡）就換下一個點
      if (r !== 'moving') toIdle(world, e);
      break;
    }
    case 'investigate':
      if (followPath(world, e, e.jogging ? NPC.speedJog : NPC.speedWalk, dt, true) !== 'moving') toSearch(world, e, 4, 6);
      break;
    case 'search':
      if (guarding(world, e)) turnToward(e, e.look, 2.5 * dt);
      else lookAround(world, e, dt, 2.2);
      e.stateT -= dt;
      if (e.stateT <= 0) {
        setGoal(e, e.home.x, e.home.y, 'patrol', false);
        say(world, e, 'calm', 0.5);
      }
      break;
    case 'chase': {
      if (sees) {
        enterCombat(world, e, p, 0.15);
        break;
      }
      const r = followPath(world, e, NPC.speedJog, dt, true);
      // 0.71 搶劫模式的一般警察：照路走到離你 PUSH.stop 格內就停下來，對著你會走出來的門口、轉角架槍
      if (holdCop(world, e) && e.path?.length && pathLeft(e) <= PUSH.stop) {
        toHold(e, pathPeek(world, e), e.goal ?? null);
        break;
      }
      if (r !== 'moving') {
        // 0.55：小怪被看不到的人打到、找過來：只找一下（比較笨）
        if (e.blindHunt && !e.boss) toSearch(world, e, MOB_SEARCH[0], MOB_SEARCH[1]);
        else toSearch(world, e, 5, 8);
        e.blindHunt = false;
        say(world, e, 'search', 0.8);
      }
      break;
    }
    case 'hold':
      // 0.71 架槍：你從瞄著的地方冒出來，他已經瞄好了（反應快很多）；推進了就去找你
      if (sees) enterCombat(world, e, p, holdReact(world, e, p));
      else if (!holdCop(world, e) && world.time >= (e.pushGo ?? 0)) setGoal(e, e.holdFor.x, e.holdFor.y, 'chase', true); // 推進
      else if (!holdCop(world, e)) turnToward(e, Math.atan2(e.y - e.holdAt.y, e.x - e.holdAt.x), NPC.turnRate * dt); // 丟了閃光彈：背對著等它爆了再衝（不要閃到自己）
      else turnToward(e, Math.atan2(e.holdAt.y - e.y, e.holdAt.x - e.x), NPC.turnRate * dt);
      break;
    case 'combat':
      combat(world, e, p, sees, dt);
      break;
    case 'escort':
      escortTick(world, e, dt);
      break;
    default:
      toIdle(world, e);
  }
}

// 站在火裡：找最近的一格「走得到的、火外面的空地」，照路走過去（牆角、兩團火中間、要開門也出得來）。
// 找不到路、卡住了：照常打（不要一直卡在火裡不還手），隔一下再找
function evadeFire(world, e, dt) {
  if (!inFire(world, e.x, e.y, 0.4)) {
    e.fireEsc = null;
    e.fireEscRetry = 0;
    return false;
  }
  const map = world.map;
  if (!e.fireEsc || !e.fireEsc.length) {
    e.fireEsc = null;
    if (world.time < (e.fireEscRetry ?? 0)) return false;
    const pad = 0.4 + (e.radius ?? 0.3);
    const path = findNearest(map, Math.floor(e.x), Math.floor(e.y), (tx, ty) => !inFire(world, tx + 0.5, ty + 0.5, pad), 400, Boolean(e.noDoors));
    if (!path || !path.length) {
      e.fireEscRetry = world.time + 0.5;
      return false;
    }
    e.fireEsc = path;
  }
  const path = e.fireEsc;
  while (path.length > 1 && walkableLine(map, e.x, e.y, path[1][0], path[1][1], e.radius)) path.shift();
  const [wx, wy] = path[0];
  const dx = wx - e.x;
  const dy = wy - e.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.3) {
    path.shift();
    if (!path.length) e.fireEsc = null;
    return true;
  }
  // 路上有關著的門：開門（和平常走路一樣）
  const doorX = Math.floor(wx);
  const doorY = Math.floor(wy);
  if (!e.noDoors && map.getBlock(doorX, doorY) === B.DOOR && len < 1.4) openDoor(world, doorX, doorY, e);
  const sp = NPC.speedJog * dt;
  const ox = e.x;
  const oy = e.y;
  moveCircle(map, e, (dx / len) * sp, (dy / len) * sp, e.radius);
  turnToward(e, Math.atan2(dy, dx), NPC.turnRate * dt);
  e.path = null; // 原本要走的路可能穿過火：出來之後重新找路
  e.awareness = Math.max(e.awareness, 0.6);
  // 卡住了：放棄這條路，這一步照常打（隔一下再找）
  if (Math.hypot(e.x - ox, e.y - oy) < sp * 0.2) {
    e.fireEsc = null;
    e.fireEscRetry = world.time + 0.5;
    return false;
  }
  return true;
}

// 附近有看得到的手榴彈（還沒爆）：先跑開。跑開的時候不開槍
function evadeGrenade(world, e, dt) {
  let g = null;
  let best = 6;
  for (const t of world.throwables) {
    if (t.kind !== 'frag') continue;
    const d = Math.hypot(t.x - e.x, t.y - e.y);
    if (d < best && lineClear(world.map, OPAQUE, e.x, e.y, t.x, t.y)) {
      best = d;
      g = t;
    }
  }
  if (!g) return false;
  if (e.evadeG !== g.id) {
    e.evadeG = g.id;
    say(world, e, 'nade');
  }
  let ax = e.x - g.x;
  let ay = e.y - g.y;
  const len = Math.hypot(ax, ay) || 1;
  ax /= len;
  ay /= len;
  const sp = NPC.speedJog * dt;
  const ox = e.x;
  const oy = e.y;
  moveCircle(world.map, e, ax * sp, ay * sp, e.radius);
  // 被牆擋住：往旁邊跑
  if (Math.hypot(e.x - ox, e.y - oy) < sp * 0.3) moveCircle(world.map, e, -ay * sp, ax * sp, e.radius);
  turnToward(e, Math.atan2(ay, ax), NPC.turnRate * dt);
  e.awareness = Math.max(e.awareness, 0.6);
  return true;
}

// ---------- 0.71 搶劫模式：警察架槍 ----------
// 架槍的：警報響了的一般警察（特殊警察、狙擊手一直衝；推進中的 hsPush 也是）
function holdCop(world, e) {
  return Boolean(world.hs?.alarm) && Boolean(e.police) && !e.hsSpec && !e.sniper && !(e.hsPush > world.time);
}
function toHold(e, at, from) {
  e.state = 'hold';
  e.awareness = 1; // 知道你在附近（背刺不算偷襲）
  e.holdAt = { x: at.x, y: at.y };
  e.holdFor = from ? { x: from.x, y: from.y } : { x: at.x, y: at.y };
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.flank = null;
}
// 照路還要走多遠
function pathLeft(e) {
  let len = 0;
  let px = e.x;
  let py = e.y;
  for (const [x, y] of e.path) {
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return len;
}
// 沿著路往前看得到的最遠一點（你會從那裡出來：門口、轉角）
function pathPeek(world, e) {
  let last = { x: e.path[0][0], y: e.path[0][1] };
  for (const [x, y] of e.path) {
    if (!lineClear(world.map, OPAQUE, e.x, e.y, x, y)) break;
    last = { x, y };
  }
  return last;
}
// 剛好從瞄著的地方冒出來：反應很快；不然照平常
function holdReact(world, e, p) {
  const a = Math.atan2(p.y - e.y, p.x - e.x);
  return Math.abs(angleDiff(a, e.angle)) < PUSH.cone ? world.rng.range(PUSH.react[0], PUSH.react[1]) : undefined;
}

export function setGoal(e, x, y, state, jog) {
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
  e.stateT = world.rng.range(3, 8);
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.shouted = false;
  e.blindHunt = false;
}

function toSearch(world, e, min, max) {
  e.state = 'search';
  e.stateT = world.rng.range(min, max);
  e.jogging = false;
  e.goal = null;
  e.path = null;
}

function skillOf(e) {
  return NPC_SKILL[e.skill] ?? NPC_SKILL.normal;
}

// 投擲物：有帶、自己 20 秒內沒丟過、全場 5 秒內沒有別人丟過、距離夠（各種東西最近要隔多遠才丟）～14 格。
// 閃光彈要在它的範圍外（9 格）才丟，不會閃到自己；汽油彈不要燒到自己
const NADE = { cd: 20, global: 5, min: 4, err: 1.5 };
const NPC_THROWS = { frag: { id: 'throw_frag', min: 4 }, molotov: { id: 'throw_molotov', min: 5 }, flash: { id: 'throw_flash', min: 11 }, smoke: { id: 'throw_smoke', min: 2 } }; // 煙霧彈：狙擊手換位置用（sniper.js）
export function carriesThrow(e, kind) {
  return Boolean(e.inv) && e.inv.some((s) => s.id === NPC_THROWS[kind].id && s.n > 0);
}
// 這個情況要丟哪一種（kinds 裡挑身上有的、距離夠的；好幾種就隨機挑一種）。不能丟就是 null
export function pickThrow(world, e, x, y, kinds) {
  if ((e.blindT ?? 0) > 0 || (e.nadeCd ?? 0) > 0 || !e.inv) return null;
  if (world.time - (world.npcNadeAt ?? -99) < NADE.global) return null;
  const d = Math.hypot(x - e.x, y - e.y);
  if (d > THROW_RANGE) return null;
  const ok = kinds.filter((k) => carriesThrow(e, k) && d >= NPC_THROWS[k].min);
  if (!ok.length) return null;
  return ok.length === 1 ? ok[0] : ok[Math.floor(world.rng.float() * ok.length)];
}
// 逼你出來（你躲在掩體後、躲起來不見了）：手榴彈、汽油彈，夠遠的話閃光彈也可以
const FLUSH = ['frag', 'molotov', 'flash'];
// 落點至少要離自己多遠（閃光彈在範圍外、汽油彈燒不到自己）
const NADE_SAFE = { frag: 3, molotov: 4, flash: 10, smoke: 1.5 };
export function throwNade(world, e, x, y, kind = 'frag') {
  let tx = x + world.rng.range(-NADE.err, NADE.err);
  let ty = y + world.rng.range(-NADE.err, NADE.err);
  const safe = NADE_SAFE[kind] ?? 3;
  const d = Math.hypot(tx - e.x, ty - e.y);
  // 亂偏偏到自己旁邊：拉回安全距離（同一個方向）
  if (d < safe) {
    const k = d > 1e-3 ? safe / d : 0;
    tx = k ? e.x + (tx - e.x) * k : e.x + Math.cos(e.angle) * safe;
    ty = k ? e.y + (ty - e.y) * k : e.y + Math.sin(e.angle) * safe;
  }
  // 中間有窗戶、櫃檯（看得過去但丟不過去）：會掉在自己附近，就不丟
  const land = throwLanding(world, e.x, e.y, tx, ty);
  if (Math.hypot(land.x - e.x, land.y - e.y) < safe - 0.01) return false;
  e.throwCd = 0;
  e.angle = Math.atan2(ty - e.y, tx - e.x);
  if (!throwItem(world, e, kind, tx, ty)) return false;
  e.nadeCd = NADE.cd;
  world.npcNadeAt = world.time;
  if (kind !== 'flash') emitNoise(world, e.x, e.y, 14, 'shout', e.id); // 丟之前喊一聲（閃光彈不喊）
  say(world, e, kind);
  return true;
}

// 繞過去：在他旁邊找一個看得到他、子彈不會被沙袋擋住的位置（離自己最近的）
function flankSpot(world, e, p) {
  const map = world.map;
  const base = Math.atan2(e.y - p.y, e.x - p.x);
  const r = Math.max(6, Math.min(11, Math.hypot(e.x - p.x, e.y - p.y)));
  let best = null;
  let bd = Infinity;
  // 0.71 搶劫地圖（柱子、花台多）：多試幾個距離、角度
  const rings = world.hs ? [r, 4.5, 8, 10] : [r];
  const offs = world.hs ? [0.6, -0.6, 1, -1, 1.5, -1.5, 2, -2] : [1, -1, 1.5, -1.5, 2, -2];
  for (const rr of rings) for (const off of offs) {
    const x = p.x + Math.cos(base + off) * rr;
    const y = p.y + Math.sin(base + off) * rr;
    if (!map.inBounds(x, y) || map.isSolid(Math.floor(x), Math.floor(y))) continue;
    if (!lineClear(map, OPAQUE, x, y, p.x, p.y)) continue;
    if (coveredFrom(world, { id: e.id, x, y }, p)) continue;
    if (world.hs && hardBlocked(world, { id: e.id, x, y }, p)) continue; // 0.70：中間隔著打不壞的花台、櫃台也不行
    const d = Math.hypot(x - e.x, y - e.y);
    if (d < bd) {
      bd = d;
      best = { x, y };
    }
  }
  return best;
}

// 0.70 搶劫地圖：從 e 打過去，子彈會先打在打不壞、看得穿的東西上（花台、大理石櫃台、保險櫃、電腦…；自己旁邊的矮掩體打得過去）。沙包打得爛，照舊
const HARD_RETRY = 5; // 一直打不到：幾秒後重新想辦法（丟東西、繞過去）
function hardBlocked(world, e, p) {
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  if (d < 0.5) return false;
  const r = bulletRay(world, { x: e.x, y: e.y, dx: (p.x - e.x) / d, dy: (p.y - e.y) / d, ox: e.x, oy: e.y, aim: null, shooter: e.id }, d);
  if (!r.hit || r.dist >= d - (p.radius ?? 0.3)) return false;
  const b = world.map.getBlock(r.tx, r.ty);
  return b !== B.BARRIER && b !== B.BARRIER_DMG;
}

export function enterCombat(world, e, pos, react) {
  e.state = 'combat';
  e.alertAt = world.time; // 最後一次發現敵人的時間（背刺要等他放鬆下來）
  e.lastSeen = { x: pos.x, y: pos.y };
  e.aimAt = { x: pos.x, y: pos.y };
  e.lostT = 0;
  e.awareness = 1;
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.reactT = (react ?? world.rng.range(NPC.reaction[0], NPC.reaction[1])) * skillOf(e).react;
  e.combatStart = world.time;
  e.burstLeft = world.rng.int(3, 6);
  e.burstCd = 0;
  e.strafeT = 0;
  if (!e.shouted) {
    e.shouted = true;
    emitNoise(world, e.x, e.y, NOISE.shout, 'shout', e.id);
    say(world, e, 'spot');
  }
}

function idle(world, e, dt) {
  if (e.route) return routeIdle(world, e, dt); // 0.74 搶劫模式的保全：照路線巡邏
  // 哨兵：站在崗位上，只在負責的方向左右看
  if (guarding(world, e)) {
    if (Math.hypot(e.x - e.home.x, e.y - e.home.y) > 1.2) {
      setGoal(e, e.home.x, e.home.y, 'patrol', false);
      return;
    }
    e.lookT -= dt;
    if (e.lookT <= 0) {
      e.lookT = world.rng.range(1.5, 3.5);
      e.look = e.post + world.rng.range(-(e.lookSpan ?? 0.7), e.lookSpan ?? 0.7); // lookSpan：看監視器的保全只看螢幕附近（0.74）
    }
    turnToward(e, e.look, 1.8 * dt);
    return;
  }
  lookAround(world, e, dt, 1);
  e.stateT -= dt;
  if (e.stateT > 0) return;
  const pt = randomOpenPoint(world, e.home.x, e.home.y, NPC.homeRadius);
  if (pt) setGoal(e, pt.x, pt.y, 'patrol', false);
  else e.stateT = 3;
}

// 0.74 巡邏：走到路線上的點，停幾秒左右看，再走下一個點（home 跟著換：去查看、找人之後回到這裡）
function routeIdle(world, e, dt) {
  const r = e.route;
  const pt = r[e.routeI] ?? r[0];
  if (Math.hypot(e.x - pt.x, e.y - pt.y) > 1.2) {
    e.home = { x: pt.x, y: pt.y };
    setGoal(e, pt.x, pt.y, 'patrol', false);
    return;
  }
  if (!(e.routeWait > 0)) e.routeWait = pt.wait * world.rng.range(0.8, 1.25);
  lookAround(world, e, dt, 1);
  e.routeWait -= dt;
  if (e.routeWait > 0) return;
  e.routeWait = 0;
  e.routeI = (e.routeI + 1) % r.length;
  const n = r[e.routeI];
  e.home = { x: n.x, y: n.y };
  setGoal(e, n.x, n.y, 'patrol', false);
}

function lookAround(world, e, dt, mul) {
  e.lookT -= dt * mul;
  if (e.lookT <= 0) {
    e.lookT = world.rng.range(1.5, 3.5);
    e.look = e.angle + world.rng.range(-1.6, 1.6);
  }
  turnToward(e, e.look, 1.8 * mul * dt);
}

function randomOpenPoint(world, cx, cy, r) {
  const map = world.map;
  for (let i = 0; i < 8; i++) {
    const a = world.rng.range(-Math.PI, Math.PI);
    const d = world.rng.range(1, r);
    const tx = Math.floor(cx + Math.cos(a) * d);
    const ty = Math.floor(cy + Math.sin(a) * d);
    if (!map.isSolid(tx, ty) && map.getFloor(tx, ty) !== F.WATER && map.getBlock(tx, ty) !== B.BUSH) return { x: tx + 0.5, y: ty + 0.5 };
  }
  return null;
}

// 看到可疑的東西：越近、你動得越多，越快發現。發現前會先「？」過來看看
function notice(world, e, p, sees, dt) {
  if (!sees) {
    e.awareness = Math.max(0, e.awareness - 0.3 * dt);
    return;
  }
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  e.targetId = p.id;
  // 0.74 搶劫模式警報響之前：亮的地方 5 格 2 秒、10 格 3.5 秒（data/heist.js 的 STEALTH.see；暗處在 pickTarget 就看不到了）
  let rate = world.hs && !world.hs.alarm ? seeRate(d) : d <= NPC.nearRadius ? 8 : 2.4 * (1 - (0.65 * d) / sightRange(p));
  if (p.crouching) rate *= 0.55;
  if (p.detectMul) rate *= p.detectMul; // 搶劫模式的技能：躲藏
  if (world.hs) rate *= diffOf(world.hs).detect; // 搶劫模式的難度（0.67）
  if (p.sprinting) rate *= 1.3;
  else if (Math.hypot(p.vx, p.vy) < 0.3) rate *= 0.75;
  if (e.state === 'investigate' || e.state === 'search') rate *= 1.5;
  e.awareness += rate * dt;
  if (e.awareness >= 1) {
    if (world.hs && !world.hs.alarm && trespasser(world, p)) startEscort(world, e, p); // 0.74 沒戴面具走進員工區：請出去（不會響）
    else enterCombat(world, e, p);
  } else if (e.awareness > 0.35 && (e.state === 'idle' || e.state === 'patrol')) {
    if (e.op) { // 0.74 看監視器的保全：不離開位置，轉過去看
      e.look = Math.atan2(p.y - e.y, p.x - e.x);
      toSearch(world, e, 3, 5);
    } else setGoal(e, p.x, p.y, 'investigate', false);
    say(world, e, 'hear', 0.7);
  }
}

// 聽覺：處理還沒處理過的聲音。同伴的腳步、換彈、開門聲不理會；槍聲和喊叫會過去支援
function hear(world, e) {
  for (const n of world.noises) {
    if (n.id <= e.lastNoise) continue;
    e.lastNoise = n.id;
    if (n.sourceId === e.id || e.state === 'combat' || e.state === 'escort' || n.crouch) continue; // 蹲著走的腳步聲不理會；0.74 請人出去的時候不理會
    const src = world.byId.get(n.sourceId);
    const ally = src && src.kind === 'npc';
    if (src && src.kind === 'player' && !targetable(world, src)) continue; // 搶劫模式警報響之前：沒戴面具的客人走路、開門不理會
    const quiet = n.kind === 'step' || n.kind === 'reload' || n.kind === 'door' || n.kind === 'search' || n.kind === 'swing';
    // 同伴的腳步、換彈…不理會；野獸的叫聲、撲咬也不理會（牠們不會攻擊拾荒者）
    if (ally && (quiet || src.beast || n.kind === 'meleeHit')) continue;
    if (!canHear(world, n, e.x, e.y, NPC.hearing, NPC.hearingMax)) continue;
    // 聽聲辨位有誤差：越遠越不準
    const fuzz = Math.hypot(n.x - e.x, n.y - e.y) * 0.12;
    let tx = n.x + (world.rng.float() * 2 - 1) * fuzz;
    let ty = n.y + (world.rng.float() * 2 - 1) * fuzz;
    // 誤差跑到別的 zone（大樓的牆外是黑色區域）：用聲音本來的位置，不然會走出大樓去找
    if (world.zoneGrid && zoneOf(world, tx, ty) !== (n.zone ?? 0)) {
      tx = n.x;
      ty = n.y;
    }
    if (e.state === 'hold') { // 0.71 架槍：不離開，槍口轉向開槍、爆炸的地方
      if (!ally && (n.kind === 'gun' || n.kind === 'explosion')) e.holdAt = { x: tx, y: ty };
      continue;
    }
    if (e.state === 'chase') {
      if (!ally && n.kind === 'gun' && (!e.guard || e.huntUntil > world.time)) e.goal = { x: tx, y: ty }; // 哨兵：找人的時間過了就不再跟著槍聲走
      continue;
    }
    // 哨兵不離開崗位：轉頭看聲音的方向，提高警覺
    if (guarding(world, e)) {
      e.look = Math.atan2(n.y - e.y, n.x - e.x);
      e.awareness = Math.min(0.9, e.awareness + (quiet ? 0.25 : 0.45));
      if (e.state !== 'search') {
        toSearch(world, e, 3, 5);
        say(world, e, 'hear', 0.5);
      }
      continue;
    }
    if (quiet) e.awareness = Math.min(0.9, e.awareness + 0.25);
    e.look = Math.atan2(n.y - e.y, n.x - e.x);
    // 已經在往附近查看了：只更新目標，不重新找路（交火時聲音很多）
    if (e.state === 'investigate' && e.goal && Math.hypot(e.goal.x - tx, e.goal.y - ty) < 4) {
      e.goal = { x: tx, y: ty };
      e.jogging = e.jogging || !quiet;
      continue;
    }
    const was = e.state;
    setGoal(e, tx, ty, 'investigate', !quiet);
    if (was === 'idle' || was === 'patrol') say(world, e, 'hear', 0.6);
  }
}

// 沿著路徑走，回傳 'moving' / 'arrived' / 'failed'
// e.noDoors：不會開門（野狗）　e.turnRate：轉身速度（沒寫就用拾荒者的）
export function followPath(world, e, speed, dt, faceMove) {
  const map = world.map;
  if (!e.goal) return 'arrived';
  // 目標在別的樓層、大樓裡外（市區的大樓）：先走到這一邊的大門、樓梯，到了就過去
  let goal = e.goal;
  if (world.zoneGrid && e.zoneBound && zoneOf(world, goal.x, goal.y) !== zoneOf(world, e.x, e.y)) {
    e.goal = null; // 下水道的怪物（0.58）：不會走大門、樓梯、人孔到別的地方
    return 'failed';
  }
  if (world.zoneGrid) {
    const hop = nextPortal(world, zoneOf(world, e.x, e.y), zoneOf(world, goal.x, goal.y));
    if (hop) {
      if (Math.hypot(hop.ax - e.x, hop.ay - e.y) < 0.8) {
        usePortal(world, e, hop);
        e.path = null;
        e.hopId = null;
        return 'moving';
      }
      goal = { x: hop.ax, y: hop.ay };
      if (e.hopId !== hop.id) {
        e.hopId = hop.id;
        e.path = null;
      }
    } else if (e.hopId != null) {
      e.hopId = null;
      e.path = null;
    }
  }
  if (goal === e.goal && Math.hypot(e.goal.x - e.x, e.goal.y - e.y) < 0.5) {
    e.path = null;
    return 'arrived';
  }
  e.repathT -= dt;
  if (!e.path || e.repathT <= 0) {
    // 剛找不到路就先等一下，不要每一幀都重跑尋路
    if (e.pathFailT > 0) {
      e.pathFailT -= dt;
      return 'failed';
    }
    // 剛剛才找不到路的地方（例如一直聽到同一個走不到的聲音）：幾秒內不再算（尋路很花時間）
    const fg = e.failGoal;
    if (fg && world.time < fg.until && Math.hypot(fg.x - e.goal.x, fg.y - e.goal.y) < 3) {
      e.goal = null;
      return 'failed';
    }
    // 下水道的怪物（0.58）一大群一起追：一步最多 PATH_BUDGET 隻重新找路，其他的下一步再算（不要同一步全部一起算）
    if (e.zoneBound) {
      if (world.pathTick !== world.tick) {
        world.pathTick = world.tick;
        world.pathCount = 0;
      }
      if (++world.pathCount > PATH_BUDGET) return 'moving';
    }
    e.path = findPath(map, Math.floor(e.x), Math.floor(e.y), Math.floor(goal.x), Math.floor(goal.y), 12000, Boolean(e.noDoors));
    e.repathT = 1.5;
    if (!e.path) {
      e.pathFailT = 1;
      e.failGoal = { x: e.goal.x, y: e.goal.y, until: world.time + 3 };
      e.goal = null;
      return 'failed';
    }
  }
  while (e.path.length > 1 && walkableLine(map, e.x, e.y, e.path[1][0], e.path[1][1], e.radius)) e.path.shift();
  const via = goal !== e.goal; // 正在走向大門、樓梯：走到了也還沒到目標
  if (!e.path.length) return via ? 'moving' : 'arrived';
  const [wx, wy] = e.path[0];
  const dx = wx - e.x;
  const dy = wy - e.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.3) {
    e.path.shift();
    return e.path.length || via ? 'moving' : 'arrived';
  }
  // 下一格是關著的門就打開
  const tx = Math.floor(wx);
  const ty = Math.floor(wy);
  if (!e.noDoors && map.getBlock(tx, ty) === B.DOOR && len < 1.4) openDoor(world, tx, ty, e);

  const tile = map.getBlock(Math.floor(e.x), Math.floor(e.y));
  const sp = speed * (e.moveMul ?? 1) * FLOOR_INFO[map.getFloor(Math.floor(e.x), Math.floor(e.y))].speedMul * BLOCK_INFO[tile].speedMul * dt; // moveMul：搶劫模式的特殊警察
  const ox = e.x;
  const oy = e.y;
  // 0.54：大隻的（巨熊、變異體）卡住的時候縮起身子：1 格寬的樹縫、門也擠得過去（路是照格子找的，沒算身體的大小）
  // 1.12.0 火車模式的 Boss：生活車廂的車門（1 格寬）擠得過去（下車把它引開，它要追得出來、追得回去）
  const doorBoss = Boolean(e.zboss && world.zm?.train) && nearDoor(map, e.x, e.y);
  const r = (e.squeezeT > world.time && !nearDoor(map, e.x, e.y)) || doorBoss ? Math.min(e.radius, SQUEEZE_R) : e.radius;
  moveCircle(map, e, (dx / len) * sp, (dy / len) * sp, r);
  if (faceMove) turnToward(e, Math.atan2(dy, dx), (e.turnRate ?? NPC.turnRate) * dt);

  // 卡住了：重新找路，連續卡太多次就放棄
  if (Math.hypot(e.x - ox, e.y - oy) < sp * 0.2) {
    e.stuckT += dt;
    if (e.stuckT > 0.8) {
      e.stuckT = 0;
      e.path = null;
      if (e.radius > SQUEEZE_R && !e.horde && !nearDoor(map, e.x, e.y)) e.squeezeT = world.time + 2.5; // 殭屍模式不縮（療養院照原本的設計）
      if (++e.stuckCount > 3) {
        e.goal = null;
        return 'failed';
      }
    }
  } else {
    e.stuckT = 0;
  }
  return 'moving';
}

function combat(world, e, p, sees, dt) {
  if (!p || p.dead) {
    e.targetId = null;
    toIdle(world, e);
    return;
  }
  e.targetId = p.id;
  if (sees) {
    e.lastSeen = { x: p.x, y: p.y };
    e.lastVel = { x: p.vx || 0, y: p.vy || 0 };
    e.lostT = 0;
    e.nadeTried = false;
    e.blindHunt = false; // 看到了：照平常的打法
  } else {
    e.lostT += dt;
    if (e.lostT > 0.8 && !suppressing(world, e, p) && !(e.flank && holdCop(world, e))) { // 0.71：架槍的警察正在繞過去：先繞完（下面的 combatMove 照路走）
      // 你躲起來了（跑進房子、躲到牆後）：有時候先丟一顆過去
      if (!e.nadeTried) {
        e.nadeTried = true;
        const kind = pickThrow(world, e, e.lastSeen.x, e.lastSeen.y, FLUSH);
        if (kind && world.rng.chance(0.4)) throwNade(world, e, e.lastSeen.x, e.lastSeen.y, kind);
        e.flashTried = false; // 下次再看到你，可以再考慮丟閃光彈
      }
      // 哨兵不追：盯著你消失的方向一陣子，然後回崗位
      if (guarding(world, e)) {
        toSearch(world, e, 4, 7);
        e.look = Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x);
        say(world, e, 'lost', 0.7);
        return;
      }
      // 0.71 搶劫模式的一般警察：不追，對著你消失的地方架槍（推進交給 heist.js 的 pushTick）
      if (holdCop(world, e)) {
        toHold(e, e.lastSeen, e.lastSeen);
        return;
      }
      // 追到最後看到你的地方，再往你跑的方向多追一段（猜你躲去哪）；看到你走進大樓、上下樓，就跟過去
      const guess = followTrail(world, e, p) ?? guessWhere(world, e);
      setGoal(e, guess.x, guess.y, 'chase', true);
      say(world, e, 'lost', 0.7);
      return;
    }
  }
  // 瞄準點慢慢追上你：越弱的敵人追得越慢，你橫移、奔跑時就容易打在你身後
  if (sees) {
    if (!e.aimAt) e.aimAt = { x: p.x, y: p.y };
    const k = Math.min(1, skillOf(e).track * dt);
    e.aimAt.x += (p.x - e.aimAt.x) * k;
    e.aimAt.y += (p.y - e.aimAt.y) * k;
  }
  // 看得到你、你在閃光彈的範圍外：有時候先丟一顆閃光彈（你看不到的時候他就能打你）。一次交戰只考慮一次
  if (sees && !e.flashTried && p.kind === 'player') { // 下水道的怪物沒有眼睛：不丟閃光彈
    const kind = pickThrow(world, e, p.x, p.y, ['flash']);
    if (kind) {
      e.flashTried = true;
      if (world.rng.chance(0.35)) throwNade(world, e, p.x, p.y, kind);
    }
  }
  const at = sees ? e.aimAt : e.lastSeen;
  turnToward(e, Math.atan2(at.y - e.y, at.x - e.x), NPC.turnRate * dt);
  // 你躲在沙袋後面：過一下子決定怎麼辦——丟手榴彈、繞過去找打得到的位置，或繼續打沙袋（打爛它）
  const hard = sees && Boolean(world.hs) && hardBlocked(world, e, p); // 0.70：打不壞的掩體擋住：不浪費子彈，像躲在沙包後面一樣想辦法
  const covered = sees && (hard || coveredFrom(world, e, p));
  if (sees && !hard && world.hs && e.police && p.kind === 'player') world.hs.seenAt = world.time; // 0.71：警察看得到、打得到人（推進從頭算）
  if (covered) e.coverT = (e.coverT ?? 0) + dt;
  else if (sees) {
    e.coverT = 0;
    e.coverPlan = false;
  }
  if (covered && e.coverT > 1.2 && !e.coverPlan && !e.flank) {
    e.coverPlan = true;
    const kind = pickThrow(world, e, p.x, p.y, FLUSH);
    if (kind && world.rng.chance(0.6)) throwNade(world, e, p.x, p.y, kind);
    else if (!guarding(world, e) && (e.type !== 'scav' || world.rng.chance(0.6))) {
      const spot = flankSpot(world, e, p);
      if (spot) {
        e.flank = { x: spot.x, y: spot.y, t: 8 };
        e.path = null;
        e.repathT = 0;
        say(world, e, 'flank', 0.7);
      }
    }
  }
  if (hard && e.coverPlan && !e.flank && e.coverT > HARD_RETRY) { // 打不壞：過一陣子再想一次辦法（沙包打得爛，照舊繼續打）
    e.coverPlan = false;
    e.coverT = 0;
  }
  combatMove(world, e, sees, dt);
  if (e.burstCd > 0) e.burstCd -= dt;
  if (sees) {
    e.reactT -= dt;
    if (e.reactT <= 0 && !(e.flank && covered) && !hard) shoot(world, e, p); // 繞路的時候不浪費子彈打沙袋；打不壞的花台、櫃台不打
  } else if (suppressing(world, e, p)) {
    // 0.54：被遠處打到、看不到人：朝打過來的地方還擊（比較不準；0.55 起小怪也會，更不準）
    e.aimAt = { x: e.hitOrigin.x, y: e.hitOrigin.y };
    e.lastSeen = { x: e.hitOrigin.x, y: e.hitOrigin.y };
    e.reactT -= dt;
    if (e.reactT <= 0) shoot(world, e, e.hitOrigin, SUPPRESS[e.boss ? 'boss' : 'mob'].error);
  }
}

// 你最後看到的位置 + 當時跑的方向 × 1.5 秒（中間有牆就只追到最後看到的位置）
function guessWhere(world, e) {
  const v = e.lastVel;
  const at = e.lastSeen;
  if (!v || Math.hypot(v.x, v.y) < 0.5) return at;
  const gx = at.x + v.x * 1.5;
  const gy = at.y + v.y * 1.5;
  return walkableLine(world.map, at.x, at.y, gx, gy, 0.2) ? { x: gx, y: gy } : at;
}

// 戰鬥走位：太遠就靠近、太近就後退、中距離左右橫移
function combatMove(world, e, sees, dt) {
  // 正在繞過去：跑到那個位置（跑到了、跑不過去、太久了就停）
  if (e.flank) {
    e.flank.t -= dt;
    e.goal = { x: e.flank.x, y: e.flank.y };
    const r = followPath(world, e, NPC.speedJog, dt, false);
    if (r !== 'moving' || e.flank.t <= 0) {
      e.flank = null;
      e.coverPlan = false;
      e.coverT = 0;
    }
    return;
  }
  const cw = currentWeapon(e);
  const d = Math.hypot(e.lastSeen.x - e.x, e.lastSeen.y - e.y);
  const want = cw ? Math.min(cw.def.range * 0.6, 9) : 6;
  // 哨兵只在崗位附近移動：離崗位太遠就退回去
  if (guarding(world, e) && Math.hypot(e.x - e.home.x, e.y - e.home.y) > 5) {
    e.goal = { x: e.home.x, y: e.home.y };
    followPath(world, e, NPC.speedWalk, dt, false);
    return;
  }
  if (guarding(world, e) && (!sees || d > want + 3)) return;
  if (!sees && holdCop(world, e)) return; // 0.71 架槍的警察：你不見了就站著（不往你消失的地方走）
  if (!sees || d > want + 3) {
    const g = e.traid && e.raidSpot ? e.raidSpot : e.lastSeen; // 1.19.0 火車模式的人類敵人：人在車廂裡走不進去，往窗外開槍的位置靠近（sim/trainraid.js）
    e.goal = { x: g.x, y: g.y };
    followPath(world, e, NPC.speedWalk, dt, false);
    return;
  }
  const ux = (e.lastSeen.x - e.x) / d;
  const uy = (e.lastSeen.y - e.y) / d;
  let mx = 0;
  let my = 0;
  if (d < 3.5) {
    mx = -ux;
    my = -uy;
  } else {
    e.strafeT -= dt;
    if (e.strafeT <= 0) {
      e.strafeDir = world.rng.chance(0.5) ? 1 : -1;
      e.strafeT = world.rng.range(0.8, 1.8);
      e.strafeHold = world.rng.chance(0.35);
    }
    if (!e.strafeHold) {
      mx = -uy * e.strafeDir;
      my = ux * e.strafeDir;
    }
  }
  if (mx === 0 && my === 0) return;
  const sp = NPC.speedWalk * 0.8 * (e.moveMul ?? 1) * dt;
  const ox = e.x;
  const oy = e.y;
  moveCircle(world.map, e, mx * sp, my * sp, e.radius);
  if (Math.hypot(e.x - ox, e.y - oy) < sp * 0.3) e.strafeDir *= -1; // 撞牆就換邊
}

// widen：散佈很大（盲射）時，射線兩邊每一格再多算幾格
export function allyInLine(world, e, dist, widen = 0) {
  const dx = Math.cos(e.angle);
  const dy = Math.sin(e.angle);
  for (const o of world.entities) {
    if (o === e || o.dead || o.kind !== 'npc' || o.feral) continue; // 下水道的怪物不是同伴
    if (e.traid && !o.traid) continue; // 1.20.1 審查：火車模式的人類敵人：殭屍、乘客不是同伴（子彈也穿過乘客）
    const ox = o.x - e.x;
    const oy = o.y - e.y;
    const along = ox * dx + oy * dy;
    if (along <= 0 || along > dist) continue;
    const side = Math.abs(ox * dy - oy * dx);
    if (side < o.radius + 0.3 + along * (0.12 + widen)) return true;
  }
  return false;
}

// extra：多偏幾度（看不到人、朝打過來的地方還擊）
function shoot(world, e, p, extra = 0) {
  const cw = currentWeapon(e);
  if (!cw || e.reloadT > 0) return;
  if (cw.inst.mag <= 0) {
    startReload(world, e);
    say(world, e, 'reload', 0.6);
    return;
  }
  if (Math.hypot(p.x - e.x, p.y - e.y) > cw.def.range * 0.9) return;
  const at = e.aimAt ?? p;
  if (Math.abs(angleDiff(Math.atan2(at.y - e.y, at.x - e.x), e.angle)) > 0.2) return;
  if (e.burstCd > 0) return;
  // 越弱越不準；剛發現你的第一秒更不準
  const sk = skillOf(e);
  const aimError = sk.aimError + (world.time - e.combatStart < 1 ? sk.opening : 0) + extra;
  // 不要打到自己人：同伴在射線附近（考慮散佈）就先換位置。盲射（extra）：整條射線、整個散佈範圍都要避開
  const dist = Math.hypot(p.x - e.x, p.y - e.y);
  const widen = extra ? Math.tan(((aimError + cw.def.spread) * Math.PI) / 180) : 0;
  if (allyInLine(world, e, extra ? cw.def.range : dist, widen)) {
    e.strafeT = 0;
    return;
  }
  e.aimError = aimError;
  // 戰鬥橫移時是穩著步伐開槍的，只有小跑時才算移動中
  if (!fire(world, e, e.angle, false, e.moveSpeed > NPC.speedWalk * 1.1)) return;
  if (cw.def.auto) {
    if (--e.burstLeft <= 0) {
      e.burstLeft = world.rng.int(3, 6);
      e.burstCd = world.rng.range(0.5, 0.9);
    }
  } else {
    e.burstCd = world.rng.range(0.3, 0.65);
  }
}
