// 火車模式（0.94，D 批）：避難乘客（數字在 data/trainpass.js）
//   躲著（hide）：車站下車搜的時候小聲喊救命（tpasscry，殭屍聽不到）；按 E 帶他走
//   跟著走（follow）：照帶他的人走（殭屍的找路，關著的門會開）；你蹲他也蹲，沒蹲著走路殭屍聽得到；離太遠就跟丟（在原地等）
//     1.38.0 move：在車上叫他換位子（跟著你走，到了按 E「坐這裡」；你下車了他就坐回原本的位子）
//   在原地等（wait）：誰按 E 都可以帶他走
//   在車上（aboard）：走到自己的位子（P.seat：生活車廂的 4 個位子；P.spot：自己挑的地方）；醫生、鐵路技師、獵人、退伍軍人、鐵匠、司爐…有各自的幫忙
//     1.38.0 爬進來的殭屍靠近：躲到離牠最遠的位子（老奶奶跑不動、退伍軍人留下來打、搗蛋乘客不躲）
//   殭屍貼著乘客會咬他（只有這裡扣血：子彈、手榴彈、火、近戰都打不到乘客）
//   換世界：在車上的跟著火車走（run.pass：[{ t 種類, dest 到第幾站下車, from 第幾站上車, seat 位子, x、y 自己挑的地方, g 護具 }]），
//     沒上車的（跟著你、在等你的）留在這一站
//   1.38.0 搗蛋乘客（trouble）：sim/traintrouble.js
//   只在房主那邊算；加入的人照畫面狀態畫（host.js 的 tp、tn[17]）
import { PASS, PASS_TYPES, PASS_IDS, PASS_STATES, PASS_NORMAL, PASS_TROUBLE, PASS_LINE_KEYS, passLines } from '../data/trainpass.js';
import { TTOOL } from '../data/trainmelee.js';
import { MELEE, WEAPONS } from '../data/items.js';
import { NOISE } from '../config.js';
import { ROUTE, LOOT_DOOR, TOP, MILES, MILE_KINDS, CARS, layOf, XCAR, hasLup, LOCO_UPS, TVAL_IDS } from '../data/train.js';
import { Rng, hash2 } from './rng.js';
import { locoOf, fogMiles } from '../data/trainmeta.js';
import { addEntity, combatant } from './entity.js';
import { makeItem } from './inventory.js';
import { dropToGround } from './containers.js';
import { findPath } from './pathfind.js';
import { lineClear } from './visibility.js';
import { BULLETPROOF } from './tiles.js';
import { emitNoise } from './noise.js';
import { dealDamage } from './combat.js';
import { inTrain } from './trainloot.js';
import { unaware } from './trainblind.js';
import { walkTo } from './zombies.js';
import { stationSeed, addFuel, addMats, giveAmmo } from './trainrun.js';
import { AFF, FAC_NAME, tierFor } from '../data/trainfaction.js';
import { addAff, factionGifts } from './trainfaction.js';
import { troubleSpawn, troubleTick, troubleOff, troubleFollowLead } from './traintrouble.js';
import { boxOf } from './traincars.js';
import { cabDoorShut } from './traincab.js';
import { quarrelCheck } from './trainquarrel.js';

const typeOf = (e) => PASS_TYPES[e.tpass.t] ?? PASS_TYPES[0];
const idOf = (t) => PASS_IDS[t] ?? PASS_IDS[0];
const isTrouble = (t) => Boolean(PASS_TYPES[t]?.trouble);
const live = (world) => world.players.filter((p) => !p.dead && !p.result);
const pick = (rng, pool) => {
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of pool) if ((x -= w) < 0) return k;
  return pool[pool.length - 1][0];
};

// ---------- 1.38.0 說話（頭上的字＋合成的嘰哩咕嚕：tpsay，字在 data/trainpass.js） ----------
// 一個人說一句：key 哪一種話；force：剛說過也說；id -1：沒有人（下車的道謝：寫在門邊）
export function passSay(world, e, key, force = false, at = null) {
  const t = e ? e.tpass.t : at?.t;
  const list = passLines(idOf(t), key);
  const line = PASS_LINE_KEYS.indexOf(key);
  if (!list?.length || line < 0) return false;
  if (e) {
    if (!force && world.time - (e.tpass.sayAt ?? -99) < 3) return false;
    e.tpass.sayAt = world.time;
  }
  const v = Math.floor(hash2(world.tick, e?.id ?? t, line * 31 + 7) * list.length);
  world.events.push({ type: 'tpsay', id: e ? e.id : -1, pt: t, line, v, x: e ? e.x : at.x, y: e ? e.y : at.y });
  return true;
}

// ---------- 開局（world.js 的 createWorld，房主、加入的人都跑；加入的人之後拿掉，照房主送來的畫面狀態） ----------

// 生一個乘客。s：一開始的狀態（測試也用：spawnPassenger）
export function spawnPassenger(world, rec, x, y, s) {
  return spawn(world, rec, x, y, s);
}
function spawn(world, rec, x, y, s) {
  const def = PASS_TYPES[rec.t] ?? PASS_TYPES[0];
  const hp = Math.round(PASS.hp * (def.id === 'smith' ? PASS.smithHp : 1)); // 1.38.0 鐵匠：血多一半
  const e = addEntity(world, combatant({
    kind: 'npc', type: 'tpass', name: def.name, x, y, angle: Math.PI / 2, radius: def.id === 'child' || def.id === 'brat' ? 0.25 : 0.3, hp, maxHp: hp,
    weapons: [null, null], state: 'idle', awareness: 0, noLoot: true, crouching: s !== 'aboard' && !def.trouble, speed: PASS.follow.speed, turnRate: 9,
    goal: null, path: null, repathT: 0, stuckT: 0, stuckCount: 0, pathFailT: 0, moveSpeed: 0,
    tpass: {
      t: rec.t, s, lead: -1, dest: rec.dest, from: Number.isInteger(rec.from) ? rec.from : world.zm?.train?.run?.station ?? 0, cryT: 1 + (world.seed % 3), noiseT: 0, hurtT: 0, atkT: 0,
      seat: Number.isInteger(rec.seat) ? rec.seat : -1, spot: Number.isFinite(rec.x) && Number.isFinite(rec.y) ? { x: rec.x, y: rec.y } : null, own: Number.isFinite(rec.x) && Number.isFinite(rec.y),
      talkT: 4 + (Math.abs(world.seed + rec.t * 7) % 5), prankT: 12 + (Math.abs(world.seed + rec.t * 3) % 8), // 1.38.0 搗蛋乘客
      ...(rec.g === 1 ? { guard: true } : {}), // 1.32.1 guard：穿了防咬護具
    },
  }));
  // 獵人拿著槓桿步槍、退伍軍人拿著柴刀、警察拿著手槍（畫面上看得到）
  if (def.id === 'hunter') e.weapons = [makeItem(world, PASS.hunter.weapon), null];
  if (def.id === 'police') e.weapons = [makeItem(world, PASS.police.weapon), null];
  if (def.id === 'veteran') {
    e.melee = makeItem(world, PASS.vet.weapon);
    e.slot = 2;
  }
  return e;
}

// ---------- 1.38.0 位子 ----------
// 現在坐了人的位子（自己以外）
function takenSeats(world, self = null) {
  return new Set(world.entities.filter((o) => o !== self && o.tpass && !o.dead && (o.tpass.s === 'aboard' || o.tpass.move) && o.tpass.seat >= 0).map((o) => o.tpass.seat));
}
// 駕駛室（司爐上車就走過去）：鍋爐後面那兩格
export function cabSpot(world) {
  const lay = layOf(world);
  return { x: lay.boiler - 1.2, y: TOP + 2.5 }; // 1.39.1 審查：靠鍋爐那一邊（坐下的時候身體完全離開安全門那一格，門才關得起來）
}
// 幫他找位子：自己挑過的地方（還走得到）→ 司爐：駕駛室 → 奧客：床邊（搶過來）→ 廚師：火爐旁邊 → 空的位子 → 站在走道上
export function assignSeat(world, e) {
  const P = e.tpass;
  const id = idOf(P.t);
  const taken = takenSeats(world, e);
  const karen = world.entities.some((o) => o !== e && o.tpass && !o.dead && idOf(o.tpass.t) === 'karen' && o.tpass.s === 'aboard');
  if (P.spot && P.own && inTrain(P.spot, world) && !world.map.isSolid(Math.floor(P.spot.x), Math.floor(P.spot.y))) { // 1.39.1 審查：只有自己挑的（own）
    P.seat = -1;
    return;
  }
  P.spot = null;
  P.own = false;
  if (id === 'stoker') {
    P.spot = cabSpot(world);
    P.seat = -1;
    return;
  }
  if (id === 'karen') {
    P.seat = 0;
    for (const o of world.entities) {
      if (o === e || !o.tpass || o.dead || o.tpass.seat !== 0) continue;
      o.tpass.seat = -1; // 被奧客搶走床邊：換一個位子
      assignSeat(world, o);
    }
    return;
  }
  if (PASS_TYPES[P.t]?.trouble) {
    P.seat = -1; // 不佔位子：在車廂裡晃來晃去（traintrouble.js）
    return;
  }
  const want = id === 'cook' ? [1, 0, 2, 3] : [0, 1, 2, 3];
  const free = want.filter((i) => i < PASS.seats.length && !taken.has(i) && !(karen && i === 0));
  if (Number.isInteger(P.seat) && P.seat >= 0 && free.includes(P.seat) && id !== 'cook') return;
  P.seat = free[0] ?? -1;
  if (P.seat < 0) P.spot = { x: 18.5 + (P.t % 3), y: TOP + 3.5 }; // 位子都滿了（奧客搶走了）：站在走道上
}
// 他要走過去的地方
export function seatOf(e) {
  const P = e.tpass;
  return P.spot ?? PASS.seats[P.seat] ?? PASS.seats[PASS.seats.length - 1];
}

// 1.38.0 給事件、獎勵用的：車上還能再坐幾個一般的乘客、隨機一種車上沒有的
export function seatsLeft(world) {
  return Math.max(0, PASS.max - carried(world));
}
export function freePassType(world, rng) {
  const used = new Set(world.entities.filter((o) => o.tpass && !o.dead).map((o) => o.tpass.t));
  const run = world.zm?.train?.run;
  const ok = PASS_NORMAL.filter((i) => tierFor(run, PASS_TYPES[i].fac) !== 'hostile'); // 1.39.1 審查：敵對的陣營的人不上車（事件、營地、路上也是）
  const free = (ok.length ? ok : PASS_NORMAL).filter((i) => !used.has(i));
  return free.length ? free[rng.int(0, free.length - 1)] : PASS_NORMAL[rng.int(0, PASS_NORMAL.length - 1)];
}
// 直接坐上車（事件、開車途中的事件）
export function addAboard(world, rec) {
  const s = PASS.seats[0];
  const e = spawn(world, rec, s.x, s.y, 'aboard');
  assignSeat(world, e);
  const at = seatOf(e);
  e.x = at.x;
  e.y = at.y;
  return e;
}

// 這一站一開始：車上的乘客坐回位子（下車的到了站再給報酬，見 passArrive）；車站、搜刮站大約一半有人躲著
export function setupPassengers(world) {
  const T = world.zm?.train;
  if (!T) return;
  const run = T.run;
  const drive = T.phase === 'drive';
  const recs = Array.isArray(run.pass) ? run.pass : [];
  T.passOff = drive ? [] : recs.filter((r) => r.dest <= run.station); // 到站了（第一步給報酬）
  const stay = drive ? recs : recs.filter((r) => r.dest > run.station);
  const normal = stay.filter((r) => !isTrouble(r.t)).slice(0, PASS.max);
  const trouble = stay.filter((r) => isTrouble(r.t)).slice(0, 1);
  for (const r of [...trouble, ...normal]) { // 奧客先坐（搶床邊），其他人照順序
    const e = spawn(world, r, PASS.seats[0].x, PASS.seats[0].y, 'aboard');
    assignSeat(world, e);
    const at = seatOf(e);
    e.x = at.x;
    e.y = at.y;
  }
  T.passIn = false;
  if (drive || !T.lootMap) return;
  const rng = new Rng((stationSeed(run) + 9241) >>> 0);
  // 1.38.0 搗蛋乘客：四成的車站站在外面（車上已經有一個就不會再來）
  const tr = new Rng((stationSeed(run) + 9277) >>> 0);
  if (!trouble.length && tr.float() < PASS.trouble.chance) troubleSpawn(world, tr, PASS_TROUBLE[tr.int(0, PASS_TROUBLE.length - 1)], destOf(run, tr, PASS.trouble.ride));
  if (normal.length >= PASS.max || rng.float() >= PASS.chance) return;
  const spot = hideSpot(world, rng);
  if (!spot) return;
  const used = new Set(stay.map((r) => r.t));
  const free = PASS_NORMAL.filter((i) => !used.has(i));
  const t = free[rng.int(0, free.length - 1)] ?? 0;
  const dest = destOf(run, rng, PASS.ride);
  if (dest <= run.station) return; // 終點站：沒有下一站了
  spawn(world, { t, dest }, spot.x, spot.y, 'hide');
}
// 坐到第幾站（1.7.1 審查：最多到這一段的終點站）
export function destOf(run, rng, ride = PASS.ride) {
  return Math.min(run.station + (ROUTE.cols - 1 - run.col), run.station + rng.int(ride[0], ride[1]));
}

// 躲在哪裡：離火車遠一點的箱子旁邊（房子裡），從車門走得到
function hideSpot(world, rng) {
  const map = world.map;
  const boxes = world.containers.filter((c) => c.tile !== undefined && Math.hypot(c.x - LOOT_DOOR.x, c.y - LOOT_DOOR.y) > 16);
  for (let k = 0; k < 14 && boxes.length; k++) {
    const c = boxes.splice(rng.int(0, boxes.length - 1), 1)[0];
    const cx = Math.floor(c.x);
    const cy = Math.floor(c.y);
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const x = cx + dx;
      const y = cy + dy;
      if (!map.inBounds(x, y) || map.getBlock(x, y) !== 0 || world.containerAt.has(y * map.w + x)) continue;
      if (!findPath(map, LOOT_DOOR.x, LOOT_DOOR.y + 1, x, y, 20000, false)) continue;
      return { x: x + 0.5, y: y + 0.5 };
    }
  }
  return null;
}

// ---------- 每一步（world.js；只有房主） ----------

export function updatePassenger(world, e, dt) {
  const T = world.zm?.train;
  if (!T || e.dead || !e.tpass) return;
  const bx = e.x;
  const by = e.y;
  if (e.tpass.s !== 'hide') bitten(world, e, dt); // 躲著的：殭屍沒發現他
  if (e.dead) return;
  const P = e.tpass;
  if (P.s === 'hide') hideTick(world, e, dt);
  else if (P.s === 'follow') followTick(world, e, dt);
  else if (P.s === 'wait' && isTrouble(P.t)) troubleFollowLead(world, e); // 搗蛋乘客：一直黏著人
  else if (P.s === 'aboard') aboardTick(world, e, dt);
  if (isTrouble(P.t)) troubleTick(world, e, dt);
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
}

// 躲著：下車搜的時候每幾秒小聲喊一次救命（玩家聽得到，殭屍聽不到）
function hideTick(world, e, dt) {
  const P = e.tpass;
  if (!world.zm.train.loot) return;
  P.cryT -= dt;
  if (P.cryT > 0) return;
  P.cryT = world.zm.rng.range(PASS.cry.every[0], PASS.cry.every[1]);
  world.events.push({ type: 'tpasscry', id: e.id, x: e.x, y: e.y });
}

// 跟著走：照帶他的人走；蹲著不出聲，走路殭屍聽得到；離太遠跟丟（在原地等）
//   1.38.0 老奶奶走得慢、小孩跑得快；搗蛋乘客跟丟了換一個人黏；move（在車上換位子）：帶他的人下車了就坐回去
function followTick(world, e, dt) {
  const P = e.tpass;
  const F = PASS.follow;
  const L = world.byId.get(P.lead);
  const d = L ? Math.hypot(L.x - e.x, L.y - e.y) : Infinity;
  const id = idOf(P.t);
  if (!L || L.kind !== 'player' || L.dead || L.downed || L.result || (d > F.lost && !isTrouble(P.t)) || (P.move && !inTrain(L, world))) { // 1.39.1 審查：搗蛋乘客多遠都會追過去
    if (P.move) return sitBack(world, e);
    if (isTrouble(P.t)) return troubleFollowLead(world, e);
    stopWait(world, e, L);
    return;
  }
  // 帶他的人上車了，他也進了車廂：接到了（換位子的不算：要按 E「坐這裡」）
  if (!P.move && inTrain(e, world) && inTrain(L, world)) {
    board(world, e);
    return;
  }
  e.crouching = Boolean(L.crouching) && !isTrouble(P.t); // 搗蛋乘客不蹲
  if (d <= F.gap) {
    e.angle = Math.atan2(L.y - e.y, L.x - e.x);
    return;
  }
  const jog = d > F.jog && !e.crouching;
  const mul = id === 'granny' ? PASS.grannySpeed : id === 'child' ? PASS.childSpeed : 1;
  e.speed = (e.crouching ? F.crouch : jog ? F.speed * F.jogMul : F.speed) * mul;
  walkTo(world, e, L.x, L.y, dt);
  if (e.crouching || P.move) return; // 蹲著走：聽不到（在車上換位子也不算）
  P.noiseT -= dt;
  if (P.noiseT <= 0) {
    P.noiseT = F.noiseEvery;
    emitNoise(world, e.x, e.y, jog ? NOISE.jog : NOISE.walk, 'step', e.id);
  }
}

function stopWait(world, e, L) {
  const P = e.tpass;
  P.s = 'wait';
  world.events.push({ type: 'tpasswait', id: e.id, by: L?.kind === 'player' ? L.id : P.lead, pt: P.t });
  passSay(world, e, 'wait');
  P.lead = -1;
  e.path = null;
  e.goal = null;
  e.crouching = true;
}

// 1.38.0 換位子到一半，帶他的人下車了（或倒了）：坐回原本的位子
function sitBack(world, e) {
  const P = e.tpass;
  P.s = 'aboard';
  P.move = false;
  P.lead = -1;
  e.path = null;
  e.goal = null;
}

// 接到了：走到生活車廂的空位子（1.38.0：司爐去駕駛室、廚師坐火爐旁邊、奧客搶床邊；搗蛋乘客不佔位子）
function board(world, e) {
  const P = e.tpass;
  const by = P.lead;
  P.s = 'aboard';
  P.lead = -1;
  P.seat = -1;
  P.spot = null;
  assignSeat(world, e);
  e.crouching = false;
  e.path = null;
  e.goal = null;
  world.events.push({ type: 'tpasson', id: e.id, by, pt: P.t, n: Math.max(1, P.dest - world.zm.train.run.station) });
  passSay(world, e, 'board', true);
}

// 在車上：坐在位子上；獵人從窗戶打殭屍、退伍軍人打爬進來的殭屍、警察拿手槍打；1.38.0 殭屍靠近就躲、小孩會哭
function aboardTick(world, e, dt) {
  const P = e.tpass;
  const id = idOf(P.t);
  if (P.atkT > 0) P.atkT -= dt;
  if (id === 'veteran' && vetTick(world, e, dt)) return;
  if (id === 'hunter') hunterTick(world, e);
  if (id === 'police') policeTick(world, e);
  if (id === 'child') childCry(world, e, dt);
  if (isTrouble(P.t) && id !== 'karen') return; // 搗蛋乘客：traintrouble.js 自己走來走去
  if (fleeTick(world, e, dt)) return;
  let s = seatOf(e);
  const gx = layOf(world).gapC;
  if (s.x > gx && e.x < gx - 0.4 && cabDoorShut(world)) s = { x: gx - 0.7, y: TOP + 2.5 }; // 1.39.1 審查：駕駛室的安全門關著：先走到門前（traincab.js：人走近自己開）
  if (Math.hypot(s.x - e.x, s.y - e.y) > 0.25) {
    e.speed = PASS.follow.speed * (id === 'granny' ? PASS.grannySpeed : 1);
    e.crouching = false;
    walkTo(world, e, s.x, s.y, dt);
  } else e.crouching = true; // 坐著
}

const zombies = (world) => world.entities.filter((z) => z.horde && !z.dead && !z.despawn);
// 車廂裡、離他 r 格內、醒著的殭屍（最近的一隻）
function zombieNear(world, e, r) {
  let best = null;
  let bd = r;
  for (const z of zombies(world)) {
    if (z.zstate !== 'in' || !inTrain(z, world) || unaware(z)) continue;
    const d = Math.hypot(z.x - e.x, z.y - e.y);
    if (d < bd) {
      bd = d;
      best = z;
    }
  }
  return best;
}

// 1.38.0 爬進來的殭屍靠近：躲到離牠最遠的位子（老奶奶跑不動、退伍軍人留下來打、搗蛋乘客不躲）。回傳 true：在躲
function fleeTick(world, e, dt) {
  const P = e.tpass;
  const id = idOf(P.t);
  if (id === 'granny' || id === 'veteran' || isTrouble(P.t)) return false;
  const z = zombieNear(world, e, PASS.flee.near);
  if (z) {
    P.calmT = PASS.flee.calm;
    if (!P.flee || Math.hypot(P.flee.x - z.x, P.flee.y - z.y) < PASS.flee.near) {
      const spots = [...PASS.seats, cabSpot(world), { x: 21.5, y: TOP + 2.5 }, { x: 13.5, y: TOP + 3.5 }];
      let best = null;
      let bd = -1;
      for (const s of spots) {
        if (world.map.isSolid(Math.floor(s.x), Math.floor(s.y))) continue;
        const d = Math.hypot(s.x - z.x, s.y - z.y);
        if (d > bd) {
          bd = d;
          best = s;
        }
      }
      if (best && !P.flee) passSay(world, e, 'near');
      P.flee = best;
    }
  } else if (P.flee) {
    P.calmT = (P.calmT ?? 0) - dt;
    if (P.calmT <= 0) P.flee = null;
  }
  if (!P.flee) return false;
  e.crouching = false;
  e.speed = PASS.flee.speed;
  if (Math.hypot(P.flee.x - e.x, P.flee.y - e.y) > 0.3) walkTo(world, e, P.flee.x, P.flee.y, dt);
  return true;
}

// 1.38.0 小孩：殭屍靠近就哭（殭屍聽得到；老奶奶在車上就不哭）
function childCry(world, e, dt) {
  const P = e.tpass;
  P.cryT -= dt;
  if (P.cryT > 0) return;
  P.cryT = PASS.childCry.every;
  if (!zombieNear(world, e, PASS.childCry.near) || passHas(world, 'granny')) return;
  emitNoise(world, e.x, e.y, PASS.childCry.noise, 'shout', e.id);
  passSay(world, e, 'near', true);
}

// 退伍軍人：車廂裡有爬進來的殭屍（看得到他的、在附近）：走過去拿刀砍（打斷、愣住一下）。回傳 true：在打
function vetTick(world, e, dt) {
  const V = PASS.vet;
  const best = zombieNear(world, e, V.range);
  if (!best) return false;
  const bd = Math.hypot(best.x - e.x, best.y - e.y);
  e.crouching = false;
  e.angle = Math.atan2(best.y - e.y, best.x - e.x);
  if (bd > V.reach + best.radius) {
    e.speed = PASS.follow.speed * 1.2;
    walkTo(world, e, best.x, best.y, dt);
    return true;
  }
  if (e.tpass.atkT > 0) return true;
  e.tpass.atkT = V.every;
  world.events.push({ type: 'swing', id: e.id, weapon: V.weapon, x: e.x, y: e.y, angle: e.angle });
  dealDamage(world, best, V.dmg, e, MELEE[V.weapon], { melee: true });
  if (!best.dead) {
    best.bite = null;
    best.zstunUntil = Math.max(best.zstunUntil ?? 0, world.time + V.stun);
  }
  return true;
}

// 獵人：從位子打殭屍（車上的、窗邊在拆木板的、爬進來的、離車 6 格內在追人的；隔著牆打不到）
function hunterTick(world, e) {
  const H = PASS.hunter;
  if (e.tpass.atkT > 0) return;
  let best = null;
  let bd = H.range;
  for (const z of zombies(world)) {
    if (unaware(z)) continue;
    const d = Math.hypot(z.x - e.x, z.y - e.y);
    if (d >= bd) continue;
    const near = inTrain(z, world) || z.zstate === 'tear' || z.zstate === 'climb' || nearTrain(world, z, 6);
    if (!near || !lineClear(world.map, BULLETPROOF, e.x, e.y, z.x, z.y)) continue;
    bd = d;
    best = z;
  }
  if (!best) return;
  shoot(world, e, best, H, H.every);
}

// 1.38.0 警察：在車廂裡拿手槍打爬進來的殭屍（先打正在咬乘客的；隔著牆打不到）
function policeTick(world, e) {
  const C = PASS.police;
  if (e.tpass.atkT > 0) return;
  const pass = world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s !== 'hide');
  let best = null;
  let bs = Infinity;
  for (const z of zombies(world)) {
    if ((z.zstate !== 'in' && z.zstate !== 'climb') || !inTrain(z, world) || unaware(z)) continue;
    const d = Math.hypot(z.x - e.x, z.y - e.y);
    if (d >= C.range || !lineClear(world.map, BULLETPROOF, e.x, e.y, z.x, z.y)) continue;
    const biting = pass.some((o) => Math.hypot(o.x - z.x, o.y - z.y) <= z.radius + o.radius + PASS.bite.reach);
    const score = d - (biting ? 100 : 0);
    if (score < bs) {
      bs = score;
      best = z;
    }
  }
  if (best) shoot(world, e, best, C, C.every);
}

function shoot(world, e, z, W, every) {
  e.tpass.atkT = every;
  e.angle = Math.atan2(z.y - e.y, z.x - e.x);
  const def = WEAPONS[W.weapon];
  world.events.push({ type: 'muzzle', id: e.id, weapon: W.weapon, angle: e.angle, sx: e.x, sy: e.y, x: e.x + Math.cos(e.angle) * 0.6, y: e.y + Math.sin(e.angle) * 0.6 });
  dealDamage(world, z, W.dmg, e, def, {});
}

// 離火車（生活車廂到駕駛室）幾格內
function nearTrain(world, z, r) {
  const x0 = CARS.living.x0 - r;
  const x1 = layOf(world).boiler + r; // 0.97.1：到駕駛室（0.98 加掛了車廂往前移）
  return z.x >= x0 && z.x <= x1 && z.y >= TOP - r && z.y <= TOP + 6 + r;
}

// 殭屍貼著乘客：咬他（沒發現人的、被打暈的、窗外的不算）
function bitten(world, e, dt) {
  let n = 0;
  for (const z of world.entities) {
    if (!z.horde || z.dead || z.despawn || (z.zstate && z.zstate !== 'in') || unaware(z) || z.zstunUntil > world.time || z.tmDown) continue;
    if (Math.hypot(z.x - e.x, z.y - e.y) > z.radius + e.radius + PASS.bite.reach) continue;
    if (++n >= 2) break;
  }
  if (!n) return;
  const P = e.tpass;
  e.hp -= PASS.bite.dps * n * dt * (e.tpass.guard ? TTOOL.passguard : 1); // 1.32.1 穿了防咬護具：扣一半
  P.hurtT -= dt;
  if (P.hurtT <= 0) {
    P.hurtT = PASS.bite.cry;
    world.events.push({ type: 'tpasshurt', id: e.id, x: e.x, y: e.y });
    passSay(world, e, 'bitten'); // 1.38.0
  }
  if (e.hp > 0) return;
  e.hp = 0;
  e.dead = true;
  e.deathTime = world.time;
  e.deathAngle = e.angle;
  world.events.push({ type: 'tpassdie', id: e.id, pt: P.t, x: e.x, y: e.y });
  if (P.s === 'aboard' || P.move) addAff(world, typeOf(e).fac, AFF.die); // 1.37.0 死在車上：那個陣營的好感度
}

// ---------- 按 E（player.js） ----------
// 躲著的、在等的：帶他走（車上加跟著走的最多 4 個）；正在跟著自己的：叫他在這裡等；跟著別人的：換你帶
// 1.38.0 在車上的：叫他跟你走（換位子）；換位子跟著自己的：坐在他現在站的地方；搗蛋乘客：趕不走
export function passengerUse(world, p, id) {
  const e = world.byId.get(id);
  if (!e?.tpass || e.dead || p.dead || p.downed) return;
  const P = e.tpass;
  if (isTrouble(P.t)) {
    world.events.push({ type: 'notice', id: p.id, text: `${typeOf(e).name}趕不走，到站才會下車` });
    passSay(world, e, 'talk');
    return;
  }
  if (P.s === 'aboard') {
    P.s = 'follow';
    P.move = true;
    P.lead = p.id;
    P.flee = null;
    e.path = null;
    e.goal = null;
    world.events.push({ type: 'notice', id: p.id, text: `${typeOf(e).name}跟著你：走到車上想讓他坐的地方，按 E「坐這裡」` });
    passSay(world, e, 'follow', true);
    return;
  }
  if (P.s === 'follow' && P.move) {
    if (P.lead === p.id) passengerSit(world, p, e.id, e.x, e.y);
    return;
  }
  if (P.s === 'follow' && P.lead === p.id) {
    stopWait(world, e, p);
    return;
  }
  const first = P.s === 'hide';
  const fac = typeOf(e).fac;
  if (first && fac && tierFor(world.zm.train.run, fac) === 'hostile') {
    // 1.37.0 敵對的陣營：他們的人不肯跟你走
    world.events.push({ type: 'notice', id: p.id, text: `${typeOf(e).name}是${FAC_NAME[fac]}的人：「你們這種人，我才不上你們的車！」（${FAC_NAME[fac]}敵對）` });
    return;
  }
  if (first && carried(world) >= PASS.max) {
    world.events.push({ type: 'notice', id: p.id, text: `車上最多 ${PASS.max} 個乘客` });
    return;
  }
  P.s = 'follow';
  P.lead = p.id;
  e.path = null;
  e.goal = null;
  world.events.push({ type: 'tpassgo', id: e.id, by: p.id, pt: P.t, n: Math.max(1, P.dest - world.zm.train.run.station), first });
  passSay(world, e, first ? 'found' : 'follow', true);
}

// 1.38.0 坐這裡（E：跟著自己換位子的乘客坐在 x、y；車上走得到的地方才可以）
export function passengerSit(world, p, id, x = p.x, y = p.y) {
  const e = world.byId.get(id);
  if (!e?.tpass || e.dead || !e.tpass.move || e.tpass.lead !== p.id) return false;
  const tx = Math.floor(x) + 0.5;
  const ty = Math.floor(y) + 0.5;
  if (!inTrain({ x: tx, y: ty }, world) || world.map.isSolid(Math.floor(x), Math.floor(y))) {
    world.events.push({ type: 'notice', id: p.id, text: '要在車上（車廂裡、平車、駕駛室）才能叫他坐' });
    return false;
  }
  const P = e.tpass;
  const seat = PASS.seats.findIndex((s) => Math.hypot(s.x - tx, s.y - ty) < 0.9);
  const taken = takenSeats(world, e);
  P.seat = seat >= 0 && !taken.has(seat) ? seat : -1;
  P.spot = P.seat >= 0 ? null : { x: tx, y: ty };
  P.own = P.seat < 0; // 1.39.1 審查：自己挑的地方（下一站還坐那裡）
  P.s = 'aboard';
  P.move = false;
  P.lead = -1;
  e.path = null;
  e.goal = null;
  passSay(world, e, 'seat', true);
  return true;
}

// 已經帶走的一般乘客（在車上、跟著人、在等；搗蛋乘客不算）
function carried(world) {
  return world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s !== 'hide' && !isTrouble(o.tpass.t)).length;
}

// ---------- 到站（zombies.js 的 updateZombieMode 第一步；只有房主） ----------
// 留在上一站的：說一聲；到站了：醫生、護士、廚師幫大家看病、到了的下車給報酬
export function passArrive(world) {
  const T = world.zm.train;
  T.passIn = true;
  const run = T.run;
  for (const t of run.passLost ?? []) if (!isTrouble(t)) world.events.push({ type: 'tpasslost', pt: t });
  run.passLost = [];
  if (T.phase === 'drive') return;
  const recs = run.pass ?? [];
  const has = (id) => recs.some((r) => idOf(r.t) === id);
  const pair = has('doctor') && has('nurse') ? PASS.medPair : 1; // 1.38.0 醫生和護士都在車上：多一半
  if (has('doctor')) {
    for (const p of live(world)) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * PASS.heal * pair);
    world.events.push({ type: 'tpassheal', n: Math.round(PASS.heal * pair * 100) });
  }
  if (has('cook')) { // 1.38.0 廚師
    for (const p of live(world)) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * PASS.cook);
    world.events.push({ type: 'tpassheal', n: Math.round(PASS.cook * 100) });
  }
  if (has('nurse')) { // 1.38.0 護士：血最少的那個人止血、回三成
    const p = live(world).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (p) {
      p.bleeding = false;
      p.bleedLeft = 0;
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * PASS.nurse * pair);
      world.events.push({ type: 'tnurse', id: p.id, n: Math.round(PASS.nurse * pair * 100) });
    }
  }
  const rng = new Rng((stationSeed(run) + 9257) >>> 0);
  for (const r of T.passOff ?? []) {
    if (isTrouble(r.t)) {
      troubleOff(world, r, rng); // 1.38.0 搗蛋乘客：下車偷東西、搞破壞
      continue;
    }
    reward(world, r, rng);
    world.events.push({ type: 'tpassoff', pt: r.t, n: rideOf(r) });
    passSay(world, null, 'off', true, { t: r.t, x: LOOT_DOOR.x + 0.5, y: LOOT_DOOR.y - 0.5 });
    world.events.push({ type: 'tmile', k: MILE_KINDS.indexOf('pass'), n: fogMiles(world.zm.train.run, MILES.pass) }); // 0.96 里程：乘客平安下車（1.2.0 照霧濃度）
    addAff(world, (PASS_TYPES[r.t] ?? PASS_TYPES[0]).fac, AFF.deliver); // 1.37.0 送到了：那個陣營的好感度
    if (idOf(r.t) === 'smuggler' && ['cold', 'hostile'].includes(tierFor(run, 'caravan'))) stealBox(world, r.t, rng); // 1.38.0 走私販：商隊冷淡的時候順手拿走一樣
  }
  T.passOff = [];
  factionGifts(world); // 1.37.0 盟友：有機會送東西
  quarrelCheck(world); // 1.39.0 乘客吵架
}

// 1.39.0 提早下車（吵架吵輸了）：給 k 倍的報酬（坐了幾站照到這一站算），人不見了
export function passLeave(world, e, rng, k = 0.5) {
  const run = world.zm.train.run;
  const r = { t: e.tpass.t, dest: run.station, from: e.tpass.from };
  reward(world, r, rng, k);
  world.events.push({ type: 'tpassoff', pt: r.t, n: rideOf(r), half: true });
  world.entities = world.entities.filter((o) => o !== e);
  world.byId.delete(e.id);
  world.passCache = null; // 1.39.1 審查：這一步送出去的乘客名單不要還有他
}
// 坐了幾站（上車的那一站到下車的那一站）
export function rideOf(r) {
  return Math.max(1, (r.dest ?? 0) - (Number.isInteger(r.from) ? r.from : (r.dest ?? 0) - PASS.ride[0]));
}
// 報酬的倍率：坐 2 站照原本的，之後每多一站多兩成五
export function rideMul(r) {
  return 1 + PASS.rideMul * Math.max(0, rideOf(r) - PASS.ride[0]);
}

// 1.38.0 從雜物箱拿走一樣（走私販、熊孩子）：回傳拿走的東西（沒有：null）
export function stealBox(world, t, rng, filter = () => true) {
  const b = boxOf(world);
  const list = b ? b.items.filter(filter) : [];
  if (!list.length) return null;
  const it = list[rng.int(0, list.length - 1)];
  b.items = b.items.filter((q) => q !== it);
  b.revealed = Math.min(b.revealed ?? b.items.length, b.items.length);
  world.events.push({ type: 'tsteal', pt: t, item: it.id });
  return it;
}

// 下車給的：東西放在生活車廂的地上（門邊）；零件、燃料、材料是全隊的；子彈給每個活著的人
//   1.38.0 坐越久給越多（rideMul）
function reward(world, r, rng, share = 1) {
  const g = (PASS_TYPES[r.t] ?? PASS_TYPES[0]).give;
  const run = world.zm.train.run;
  const mul = rideMul(r) * share; // 1.39.0 share：吵架提早下車只給一半
  const n = (v) => Math.max(1, Math.round(v * mul));
  let k = 0;
  const drop = (id, c = 1) => {
    const x = 19.5 + (k % 3) * 0.5;
    const y = TOP + 3.3 + Math.floor(k / 3) * 0.5;
    k++;
    dropToGround(world, x, y, makeItem(world, id, c));
  };
  for (const [id, c] of g.items ?? []) for (let i = 0; i < n(c); i++) drop(id);
  if (g.parts) run.parts = (run.parts ?? 0) + n(g.parts);
  if (g.fuel) addFuel(run, Math.round(g.fuel * mul * 10) / 10);
  if (g.mats) addMats(run, rng, n(g.mats));
  if (g.ammo) for (const p of live(world)) giveAmmo(world, p, n(g.ammo));
  if (g.melee) drop(g.melee[rng.int(0, g.melee.length - 1)]);
  for (let i = 0; i < (g.vals ? n(g.vals) : 0); i++) drop(TVAL_IDS[rng.int(0, TVAL_IDS.length - 1)]); // 1.38.0 走私販：貴重品
  for (let i = 0; i < (g.rare ? n(g.rare) : 0); i++) {
    const id = pick(rng, PASS.rare);
    if (id !== 'bigammo') drop(id);
    else {
      const ps = live(world);
      if (ps.length) giveAmmo(world, ps[rng.int(0, ps.length - 1)], 60); // 一大盒子彈（給一個人）
    }
  }
}

// 1.38.0 開車的時候：在車上的乘客偶爾聊天（每 PASS.idle 秒隨機一個；traindrive.js 每一步叫）
export function passChatter(world, dt) {
  const T = world.zm?.train;
  if (!T) return;
  T.chatT = (T.chatT ?? PASS.idle[0]) - dt;
  if (T.chatT > 0) return;
  T.chatT = world.zm.rng.range(PASS.idle[0], PASS.idle[1]);
  const list = world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s === 'aboard' && !isTrouble(o.tpass.t));
  if (list.length) passSay(world, list[world.zm.rng.int(0, list.length - 1)], 'idle', true);
}

// ---------- 換世界（trainrun.js 的 nextRun、nextWorldRun） ----------
// 在車上的跟著火車走（1.38.0：換位子到一半的也算；記得坐哪裡）；帶走了還沒上車的（跟著人、在等）留在這一站
export function passOut(world) {
  const list = world.entities.filter((o) => o.tpass && !o.dead);
  const on = list.filter((o) => o.tpass.s === 'aboard' || o.tpass.move);
  const rec = (o) => ({
    t: o.tpass.t, dest: o.tpass.dest, from: o.tpass.from, ...(o.tpass.seat >= 0 ? { seat: o.tpass.seat } : {}), ...(o.tpass.spot && o.tpass.own && !o.tpass.move ? { x: o.tpass.spot.x, y: o.tpass.spot.y } : {}), // 1.39.1 審查：只記自己挑的
    ...(o.tpass.guard ? { g: 1 } : {}), // 1.32.1 g：穿了防咬護具
  });
  return {
    pass: [...on.filter((o) => !isTrouble(o.tpass.t)).slice(0, PASS.max), ...on.filter((o) => isTrouble(o.tpass.t)).slice(0, 1)].map(rec),
    passLost: list.filter((o) => !o.tpass.move && (o.tpass.s === 'follow' || o.tpass.s === 'wait')).map((o) => o.tpass.t),
  };
}

// 送給加入的人的旅程：檢查過的乘客（1.38.0：最多 4 個一般的＋1 個搗蛋的）
export function cleanPass(v) {
  if (!Array.isArray(v)) return [];
  const ok = v.filter((r) => r && Number.isInteger(r.t) && r.t >= 0 && r.t < PASS_TYPES.length && Number.isInteger(r.dest) && r.dest >= 0 && r.dest < 999);
  const keep = [...ok.filter((r) => !isTrouble(r.t)).slice(0, PASS.max), ...ok.filter((r) => isTrouble(r.t)).slice(0, 1)];
  const xy = (r) => Number.isFinite(r.x) && Number.isFinite(r.y) && r.x >= CARS.living.x0 && r.x < 400 && r.y >= TOP && r.y < TOP + 6;
  return keep.map((r) => ({
    t: r.t, dest: r.dest, ...(Number.isInteger(r.from) && r.from >= 0 && r.from <= r.dest ? { from: r.from } : {}),
    ...(Number.isInteger(r.seat) && r.seat >= 0 && r.seat < PASS.seats.length ? { seat: r.seat } : {}), ...(xy(r) ? { x: r.x, y: r.y } : {}),
    ...(r.g === 1 ? { g: 1 } : {}), // 1.32.1 g：穿了防咬護具
  }));
}

// ---------- 乘客的效果（房主照場上的人；加入的人照房主送來的名單 T.pass） ----------
// 名單：[{ t, s, dest }]（s：狀態的名字）。同一步算一次就好
export function passList(world) {
  const T = world.zm?.train;
  if (!T) return [];
  if (world.mirror) return T.pass ?? [];
  if (world.passTick === world.tick && world.passCache) return world.passCache;
  world.passTick = world.tick;
  world.passCache = world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s !== 'hide').map((o) => ({ t: o.tpass.t, s: o.tpass.move ? 'aboard' : o.tpass.s, dest: o.tpass.dest, id: o.id }));
  return world.passCache;
}
// 車上有沒有這一種（tech 鐵路技師、smith 鐵匠…）
export function passHas(world, id) {
  return passList(world).some((r) => r.s === 'aboard' && idOf(r.t) === id);
}
// 燃料的倍率：每一個乘客多燒兩成（司爐反而少一成；搗蛋乘客不算）；0.98 每多掛一節車廂多燒一成（在機廠剛買的也算：下一段路就掛上了）；1.1.0 再乘上車頭的
export function fuelMul(world) {
  let m = 1;
  for (const r of passList(world)) if (r.s === 'aboard' && !isTrouble(r.t)) m += (PASS_TYPES[r.t] ?? PASS_TYPES[0]).fuel ?? PASS.fuel;
  m += XCAR.fuel * Math.min(XCAR.max, world.zm?.train?.run?.cars?.length ?? 0);
  m *= locoOf(world.zm?.train?.run).fuel; // 1.1.0 車頭（輕便省三成、裝甲多三成…）
  if (hasLup(world.zm?.train?.run, 'eco')) m *= LOCO_UPS.eco.fuel; // 1.7.0 省煤器
  return Math.max(0.5, Math.round(m * 100) / 100);
}
// 這一趟旅程記下來的乘客（還沒開始這一站的世界：鐵路技師到站補木板用）
export function passRecHas(run, id) {
  return (run?.pass ?? []).some((r) => idOf(r.t) === id);
}

// ---------- 連線（host.js、client.js） ----------
// 每個乘客：[種類, 狀態, 帶他的人, 到第幾站下車, 1.38.0 換位子中]
export function passEncode(e) {
  const P = e.tpass;
  return [P.t, Math.max(0, PASS_STATES.indexOf(P.s)), P.lead ?? -1, P.dest, P.move ? 1 : 0];
}
export function passDecode(v) {
  if (!Array.isArray(v) || v.length < 4) return null;
  const t = Number.isInteger(v[0]) && v[0] >= 0 && v[0] < PASS_TYPES.length ? v[0] : 0;
  const s = PASS_STATES[Number.isInteger(v[1]) ? v[1] : 0] ?? 'hide';
  return { t, s, lead: Number.isInteger(v[2]) ? v[2] : -1, dest: Number.isInteger(v[3]) ? Math.max(0, Math.min(999, v[3])) : 0, move: v[4] === 1 };
}
// 火車的狀態（tn[17]）：車上、跟著人、在等的乘客 [[種類, 狀態, 到第幾站]]（1.38.0：最多 4 個＋搗蛋的、跟著走的）
export function passEncodeList(world) {
  return passList(world).slice(0, 8).map((r) => [r.t, Math.max(0, PASS_STATES.indexOf(r.s)), r.dest]);
}
export function passDecodeList(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 8).filter(Array.isArray).map((r) => passDecode([r[0], r[1], -1, r[2]])).filter(Boolean);
}

// ---------- 測試網址（main.js）：tpass=doctor,hunter 車上的乘客（1.38.0：最多 4 個＋一個搗蛋的）；tpasshide=1 旁邊躲著一個 ----------
export function testPassengers(world, ids, hide) {
  const T = world.zm?.train;
  if (!T) return;
  let n = 0;
  let tr = 0;
  for (const id of ids) {
    const t = PASS_IDS.indexOf(id);
    if (t < 0) continue;
    if (isTrouble(t) ? tr++ >= 1 : n++ >= PASS.max) continue;
    addAboard(world, { t, dest: T.run.station + 2, from: T.run.station });
  }
  const p = world.player;
  if (hide && p) spawn(world, { t: 0, dest: T.run.station + 1 }, p.x + 1.4, p.y, 'hide');
}
