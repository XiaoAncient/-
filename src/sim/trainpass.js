// 火車模式（0.94，D 批）：避難乘客（數字在 data/trainpass.js）
//   躲著（hide）：車站下車搜的時候小聲喊救命（tpasscry，殭屍聽不到）；按 E 帶他走
//   跟著走（follow）：照帶他的人走（殭屍的找路，關著的門會開）；你蹲他也蹲，沒蹲著走路殭屍聽得到；離太遠就跟丟（在原地等）
//   在原地等（wait）：誰按 E 都可以帶他走
//   在車上（aboard）：走到生活車廂的位子；醫生、鐵路技師、獵人、退伍軍人、鐵匠、司爐有各自的幫忙
//   殭屍貼著乘客會咬他（只有這裡扣血：子彈、手榴彈、火、近戰都打不到乘客）
//   換世界：在車上的跟著火車走（run.pass：[{ t 種類, dest 到第幾站下車 }]），沒上車的（跟著你、在等你的）留在這一站
//   只在房主那邊算；加入的人照畫面狀態畫（host.js 的 tp、tn[17]）
import { PASS, PASS_TYPES, PASS_IDS, PASS_STATES } from '../data/trainpass.js';
import { TTOOL } from '../data/trainmelee.js';
import { MELEE, WEAPONS } from '../data/items.js';
import { NOISE } from '../config.js';
import { ROUTE, LOOT_DOOR, TOP, MILES, MILE_KINDS, CARS, layOf, XCAR, hasLup, LOCO_UPS } from '../data/train.js';
import { Rng } from './rng.js';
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

const typeOf = (e) => PASS_TYPES[e.tpass.t] ?? PASS_TYPES[0];
const idOf = (t) => PASS_IDS[t] ?? PASS_IDS[0];
const live = (world) => world.players.filter((p) => !p.dead && !p.result);
const pick = (rng, pool) => {
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of pool) if ((x -= w) < 0) return k;
  return pool[pool.length - 1][0];
};

// ---------- 開局（world.js 的 createWorld，房主、加入的人都跑；加入的人之後拿掉，照房主送來的畫面狀態） ----------

// 生一個乘客。s：一開始的狀態（測試也用：spawnPassenger）
export function spawnPassenger(world, rec, x, y, s) {
  return spawn(world, rec, x, y, s);
}
function spawn(world, rec, x, y, s) {
  const def = PASS_TYPES[rec.t] ?? PASS_TYPES[0];
  const e = addEntity(world, combatant({
    kind: 'npc', type: 'tpass', name: def.name, x, y, angle: Math.PI / 2, radius: 0.3, hp: PASS.hp, maxHp: PASS.hp,
    weapons: [null, null], state: 'idle', awareness: 0, noLoot: true, crouching: s !== 'aboard', speed: PASS.follow.speed, turnRate: 9,
    goal: null, path: null, repathT: 0, stuckT: 0, stuckCount: 0, pathFailT: 0, moveSpeed: 0,
    tpass: { t: rec.t, s, lead: -1, dest: rec.dest, cryT: 1 + (world.seed % 3), noiseT: 0, hurtT: 0, atkT: 0, seat: -1, ...(rec.g === 1 ? { guard: true } : {}) }, // 1.32.1 guard：穿了防咬護具
  }));
  // 獵人拿著槓桿步槍、退伍軍人拿著柴刀（畫面上看得到）
  if (def.id === 'hunter') e.weapons = [makeItem(world, PASS.hunter.weapon), null];
  if (def.id === 'veteran') {
    e.melee = makeItem(world, PASS.vet.weapon);
    e.slot = 2;
  }
  return e;
}

// 這一站一開始：車上的乘客坐回位子（下車的到了站再給報酬，見 passArrive）；車站、搜刮站大約三成有人躲著
export function setupPassengers(world) {
  const T = world.zm?.train;
  if (!T) return;
  const run = T.run;
  const drive = T.phase === 'drive';
  const recs = Array.isArray(run.pass) ? run.pass : [];
  T.passOff = drive ? [] : recs.filter((r) => r.dest <= run.station); // 到站了（第一步給報酬）
  const stay = drive ? recs : recs.filter((r) => r.dest > run.station);
  stay.slice(0, PASS.max).forEach((r, i) => {
    const s = PASS.seats[i] ?? PASS.seats[0];
    const e = spawn(world, r, s.x, s.y, 'aboard');
    e.tpass.seat = i;
  });
  T.passIn = false;
  if (drive || !T.lootMap || stay.length >= PASS.max) return;
  const rng = new Rng((stationSeed(run) + 9241) >>> 0);
  if (rng.float() >= PASS.chance) return;
  const spot = hideSpot(world, rng);
  if (!spot) return;
  const used = new Set(stay.map((r) => r.t));
  const free = PASS_TYPES.map((_, i) => i).filter((i) => !used.has(i));
  const t = free[rng.int(0, free.length - 1)] ?? 0;
  const dest = Math.min(run.station + (ROUTE.cols - 1 - run.col), run.station + rng.int(PASS.ride[0], PASS.ride[1])); // 1.7.1 審查：最多到這一段的終點站（之前夾成第 9 站：第二、三段沒有人躲著）
  if (dest <= run.station) return; // 終點站：沒有下一站了
  spawn(world, { t, dest }, spot.x, spot.y, 'hide');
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
  else if (P.s === 'aboard') aboardTick(world, e, dt);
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
function followTick(world, e, dt) {
  const P = e.tpass;
  const F = PASS.follow;
  const L = world.byId.get(P.lead);
  const d = L ? Math.hypot(L.x - e.x, L.y - e.y) : Infinity;
  if (!L || L.kind !== 'player' || L.dead || L.downed || L.result || d > F.lost) {
    stopWait(world, e, L);
    return;
  }
  // 帶他的人上車了，他也進了車廂：接到了
  if (inTrain(e, world) && inTrain(L, world)) {
    board(world, e);
    return;
  }
  e.crouching = Boolean(L.crouching);
  if (d <= F.gap) {
    e.angle = Math.atan2(L.y - e.y, L.x - e.x);
    return;
  }
  const jog = d > F.jog && !e.crouching;
  e.speed = e.crouching ? F.crouch : jog ? F.speed * F.jogMul : F.speed;
  walkTo(world, e, L.x, L.y, dt);
  if (e.crouching) return; // 蹲著走：聽不到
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
  P.lead = -1;
  e.path = null;
  e.goal = null;
  e.crouching = true;
}

// 接到了：走到生活車廂的空位子
function board(world, e) {
  const P = e.tpass;
  const by = P.lead;
  P.s = 'aboard';
  P.lead = -1;
  const taken = new Set(world.entities.filter((o) => o !== e && o.tpass && !o.dead && o.tpass.s === 'aboard').map((o) => o.tpass.seat));
  P.seat = PASS.seats.findIndex((_, i) => !taken.has(i));
  if (P.seat < 0) P.seat = 0;
  e.crouching = false;
  e.path = null;
  e.goal = null;
  world.events.push({ type: 'tpasson', id: e.id, by, pt: P.t, n: Math.max(1, P.dest - world.zm.train.run.station) });
}

// 在車上：坐在位子上；獵人從窗戶打殭屍、退伍軍人打爬進來的殭屍
function aboardTick(world, e, dt) {
  const P = e.tpass;
  const id = idOf(P.t);
  if (P.atkT > 0) P.atkT -= dt;
  if (id === 'veteran' && vetTick(world, e, dt)) return;
  if (id === 'hunter') hunterTick(world, e);
  const s = PASS.seats[P.seat] ?? PASS.seats[0];
  if (Math.hypot(s.x - e.x, s.y - e.y) > 0.25) {
    e.speed = PASS.follow.speed;
    e.crouching = false;
    walkTo(world, e, s.x, s.y, dt);
  } else e.crouching = true; // 坐著
}

const zombies = (world) => world.entities.filter((z) => z.horde && !z.dead && !z.despawn);

// 退伍軍人：車廂裡有爬進來的殭屍（看得到他的、在附近）：走過去拿刀砍（打斷、愣住一下）。回傳 true：在打
function vetTick(world, e, dt) {
  const V = PASS.vet;
  let best = null;
  let bd = V.range;
  for (const z of zombies(world)) {
    if (z.zstate !== 'in' || !inTrain(z, world) || unaware(z)) continue;
    const d = Math.hypot(z.x - e.x, z.y - e.y);
    if (d < bd) {
      bd = d;
      best = z;
    }
  }
  if (!best) return false;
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
  e.tpass.atkT = H.every;
  e.angle = Math.atan2(best.y - e.y, best.x - e.x);
  const def = WEAPONS[H.weapon];
  world.events.push({ type: 'muzzle', id: e.id, weapon: H.weapon, angle: e.angle, sx: e.x, sy: e.y, x: e.x + Math.cos(e.angle) * 0.6, y: e.y + Math.sin(e.angle) * 0.6 });
  dealDamage(world, best, H.dmg, e, def, {});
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
  }
  if (e.hp > 0) return;
  e.hp = 0;
  e.dead = true;
  e.deathTime = world.time;
  e.deathAngle = e.angle;
  world.events.push({ type: 'tpassdie', id: e.id, pt: P.t, x: e.x, y: e.y });
  if (P.s === 'aboard') addAff(world, typeOf(e).fac, AFF.die); // 1.37.0 死在車上：那個陣營的好感度
}

// ---------- 按 E（player.js） ----------
// 躲著的、在等的：帶他走（車上加跟著走的最多 2 個）；正在跟著自己的：叫他在這裡等；跟著別人的：換你帶
export function passengerUse(world, p, id) {
  const e = world.byId.get(id);
  if (!e?.tpass || e.dead || p.dead || p.downed) return;
  const P = e.tpass;
  if (P.s === 'aboard') return;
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
}

// 已經帶走的乘客（在車上、跟著人、在等）
function carried(world) {
  return world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s !== 'hide').length;
}

// ---------- 到站（zombies.js 的 updateZombieMode 第一步；只有房主） ----------
// 留在上一站的：說一聲；到站了：醫生幫大家看病、到了的下車給報酬
export function passArrive(world) {
  const T = world.zm.train;
  T.passIn = true;
  const run = T.run;
  for (const t of run.passLost ?? []) world.events.push({ type: 'tpasslost', pt: t });
  run.passLost = [];
  if (T.phase === 'drive') return;
  const recs = run.pass ?? [];
  if (recs.some((r) => idOf(r.t) === 'doctor')) {
    for (const p of live(world)) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * PASS.heal);
    world.events.push({ type: 'tpassheal', n: Math.round(PASS.heal * 100) });
  }
  const rng = new Rng((stationSeed(run) + 9257) >>> 0);
  for (const r of T.passOff ?? []) {
    reward(world, r, rng);
    world.events.push({ type: 'tpassoff', pt: r.t });
    addAff(world, (PASS_TYPES[r.t] ?? PASS_TYPES[0]).fac, AFF.deliver); // 1.37.0 送到了：那個陣營的好感度
    world.events.push({ type: 'tmile', k: MILE_KINDS.indexOf('pass'), n: fogMiles(world.zm.train.run, MILES.pass) }); // 0.96 里程：乘客平安下車（1.2.0 照霧濃度）
  }
  T.passOff = [];
  factionGifts(world); // 1.37.0 盟友：有機會送東西
}

// 下車給的：東西放在生活車廂的地上（門邊）；零件、燃料、材料是全隊的；子彈給每個活著的人
function reward(world, r, rng) {
  const g = (PASS_TYPES[r.t] ?? PASS_TYPES[0]).give;
  const run = world.zm.train.run;
  let k = 0;
  const drop = (id, n = 1) => {
    const x = 19.5 + (k % 3) * 0.5;
    const y = TOP + 3.3 + Math.floor(k / 3) * 0.5;
    k++;
    dropToGround(world, x, y, makeItem(world, id, n));
  };
  for (const [id, n] of g.items ?? []) for (let i = 0; i < n; i++) drop(id);
  if (g.parts) run.parts = (run.parts ?? 0) + g.parts;
  if (g.fuel) addFuel(run, g.fuel);
  if (g.mats) addMats(run, rng, g.mats);
  if (g.ammo) for (const p of live(world)) giveAmmo(world, p, g.ammo);
  if (g.melee) drop(g.melee[rng.int(0, g.melee.length - 1)]);
  for (let i = 0; i < (g.rare ?? 0); i++) {
    const id = pick(rng, PASS.rare);
    if (id !== 'bigammo') drop(id);
    else {
      const ps = live(world);
      if (ps.length) giveAmmo(world, ps[rng.int(0, ps.length - 1)], 60); // 一大盒子彈（給一個人）
    }
  }
}

// ---------- 換世界（trainrun.js 的 nextRun、nextWorldRun） ----------
// 在車上的跟著火車走；帶走了還沒上車的（跟著人、在等）留在這一站
export function passOut(world) {
  const list = world.entities.filter((o) => o.tpass && !o.dead);
  return {
    pass: list.filter((o) => o.tpass.s === 'aboard').slice(0, PASS.max).map((o) => ({ t: o.tpass.t, dest: o.tpass.dest, ...(o.tpass.guard ? { g: 1 } : {}) })), // 1.32.1 g：穿了防咬護具
    passLost: list.filter((o) => o.tpass.s === 'follow' || o.tpass.s === 'wait').map((o) => o.tpass.t),
  };
}

// 送給加入的人的旅程：檢查過的乘客
export function cleanPass(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, PASS.max).filter((r) => r && Number.isInteger(r.t) && r.t >= 0 && r.t < PASS_TYPES.length && Number.isInteger(r.dest) && r.dest >= 0 && r.dest < 999).map((r) => ({ t: r.t, dest: r.dest, ...(r.g === 1 ? { g: 1 } : {}) })); // 1.32.1 g：穿了防咬護具
}

// ---------- 乘客的效果（房主照場上的人；加入的人照房主送來的名單 T.pass） ----------
// 名單：[{ t, s, dest }]（s：狀態的名字）。同一步算一次就好
export function passList(world) {
  const T = world.zm?.train;
  if (!T) return [];
  if (world.mirror) return T.pass ?? [];
  if (world.passTick === world.tick && world.passCache) return world.passCache;
  world.passTick = world.tick;
  world.passCache = world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s !== 'hide').map((o) => ({ t: o.tpass.t, s: o.tpass.s, dest: o.tpass.dest, id: o.id }));
  return world.passCache;
}
// 車上有沒有這一種（tech 鐵路技師、smith 鐵匠…）
export function passHas(world, id) {
  return passList(world).some((r) => r.s === 'aboard' && idOf(r.t) === id);
}
// 燃料的倍率：每一個乘客多燒兩成（司爐反而少一成）；0.98 每多掛一節車廂多燒一成（在機廠剛買的也算：下一段路就掛上了）；1.1.0 再乘上車頭的
export function fuelMul(world) {
  let m = 1;
  for (const r of passList(world)) if (r.s === 'aboard') m += (PASS_TYPES[r.t] ?? PASS_TYPES[0]).fuel ?? PASS.fuel;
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
// 每個乘客：[種類, 狀態, 帶他的人, 到第幾站下車]
export function passEncode(e) {
  const P = e.tpass;
  return [P.t, Math.max(0, PASS_STATES.indexOf(P.s)), P.lead ?? -1, P.dest];
}
export function passDecode(v) {
  if (!Array.isArray(v) || v.length < 4) return null;
  const t = Number.isInteger(v[0]) && v[0] >= 0 && v[0] < PASS_TYPES.length ? v[0] : 0;
  const s = PASS_STATES[Number.isInteger(v[1]) ? v[1] : 0] ?? 'hide';
  return { t, s, lead: Number.isInteger(v[2]) ? v[2] : -1, dest: Number.isInteger(v[3]) ? Math.max(0, Math.min(999, v[3])) : 0 };
}
// 火車的狀態（tn[17]）：車上、跟著人、在等的乘客 [[種類, 狀態, 到第幾站]]
export function passEncodeList(world) {
  return passList(world).slice(0, 4).map((r) => [r.t, Math.max(0, PASS_STATES.indexOf(r.s)), r.dest]);
}
export function passDecodeList(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 4).filter(Array.isArray).map((r) => passDecode([r[0], r[1], -1, r[2]])).filter(Boolean);
}

// ---------- 測試網址（main.js）：tpass=doctor,hunter 車上的乘客；tpasshide=1 旁邊躲著一個（看喊救命、頭上的名字、按 E 的提示） ----------
export function testPassengers(world, ids, hide) {
  const T = world.zm?.train;
  if (!T) return;
  ids.slice(0, PASS.max).forEach((id, i) => {
    const t = PASS_IDS.indexOf(id);
    if (t < 0) return;
    const s = PASS.seats[i];
    spawn(world, { t, dest: T.run.station + 2 }, s.x, s.y, 'aboard').tpass.seat = i;
  });
  const p = world.player;
  if (hide && p) spawn(world, { t: 0, dest: T.run.station + 1 }, p.x + 1.4, p.y, 'hide');
}
