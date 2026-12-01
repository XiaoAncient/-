// 火車模式（1.38.0，第 11 批的第二步）：搗蛋乘客（2026-11-26 使用者定的：網紅、熊孩子、酒鬼大叔、奧客；數字在 data/trainpass.js 的 PASS.trouble）
//   四成的車站站在外面（車門附近空曠的地方，不躲）；一定會發現你：跑過來黏著你（跟丟了換一個人黏），大聲講話（殭屍聽得到）；
//   按 E 沒用、趕不走；你上車他就跟著上車；不佔位子（在車廂裡晃來晃去；奧客霸佔床邊）；坐 1～2 站，沒有報酬
//   在車上的時候每一種會搞不一樣的事（prank）；下車順手偷東西、搞破壞（troubleOff）
//   1.39.0：車上有別的乘客就一定吵架（還沒做）
//   只在房主那邊算
import { PASS, PASS_TYPES, PASS_IDS } from '../data/trainpass.js';
import { TOP, LOOT_DOOR, CARS, layOf, trainDoors, THORN, hasLup, DRIVE } from '../data/train.js';
import { B, boardsAt } from './tiles.js';
import { emitNoise } from './noise.js';
import { findPath } from './pathfind.js';
import { walkTo } from './zombies.js';
import { inTrain, doorStation } from './trainloot.js';
import { openDoor } from './doors.js';
import { secAt } from './traindrive.js';
import { locoOf } from '../data/trainmeta.js';
import { hornWait } from './trainloco.js';
import { passSay, stealBox, spawnPassenger } from './trainpass.js';

export const PRANKS = ['door', 'horn', 'lever', 'board', 'fuel', 'stream', 'seat'];
const idOf = (e) => PASS_IDS[e.tpass.t];

// 站在車門附近空曠的地方（離車門 near 格、走得到）：一出現就去黏最近的人
export function troubleSpawn(world, rng, t, dest) {
  const T = world.zm.train;
  if (dest <= T.run.station) return null;
  const map = world.map;
  const N = PASS.trouble.near;
  for (let k = 0; k < 40; k++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(N[0], N[1]);
    const x = Math.floor(LOOT_DOOR.x + Math.cos(a) * r);
    const y = Math.floor(LOOT_DOOR.y + 1 + Math.abs(Math.sin(a)) * r); // 車門下面（車站、搜刮站都在南邊）
    if (!map.inBounds(x, y) || map.getBlock(x, y) !== B.NONE || world.containerAt.has(y * map.w + x)) continue;
    if (!findPath(map, LOOT_DOOR.x, LOOT_DOOR.y + 1, x, y, 20000, false)) continue;
    const e = spawnPassenger(world, { t, dest }, x + 0.5, y + 0.5, 'wait');
    e.crouching = false;
    troubleFollowLead(world, e);
    return e;
  }
  return null;
}

// 黏著最近的人（站著的）；沒有人：原地等
export function troubleFollowLead(world, e) {
  let best = null;
  let bd = Infinity;
  for (const p of world.players) {
    if (p.dead || p.downed || p.result) continue;
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  const P = e.tpass;
  if (!best) {
    P.s = 'wait';
    P.lead = -1;
    return;
  }
  if (P.s !== 'follow' || P.lead !== best.id) {
    P.s = 'follow';
    P.lead = best.id;
    e.path = null;
    e.goal = null;
  }
}

// 每一步：大聲講話（殭屍聽得到）；在車上的時候晃來晃去、搞事
export function troubleTick(world, e, dt) {
  const P = e.tpass;
  const T = world.zm.train;
  const id = idOf(e);
  P.talkT -= dt;
  if (P.talkT <= 0) {
    P.talkT = world.zm.rng.range(PASS.trouble.talk[0], PASS.trouble.talk[1]);
    passSay(world, e, 'talk', true);
    emitNoise(world, e.x, e.y, PASS.trouble.noise * (id === 'influencer' ? 1.3 : 1), 'shout', e.id);
  }
  if (P.s !== 'aboard') return;
  if (id !== 'karen') wander(world, e, dt);
  P.prankT -= dt;
  if (P.prankT > 0) return;
  P.prankT = world.zm.rng.range(PASS.trouble.prank[0], PASS.trouble.prank[1]);
  const k = prank(world, e, id, T);
  if (k) {
    world.events.push({ type: 'tprank', id: e.id, pt: P.t, k: PRANKS.indexOf(k), x: e.x, y: e.y });
    passSay(world, e, 'prank', true);
  }
}

// 在生活車廂裡晃來晃去（酒鬼走得慢、晃到走道上）
function wander(world, e, dt) {
  const P = e.tpass;
  const rng = world.zm.rng;
  P.wanderT = (P.wanderT ?? 0) - dt;
  if (!P.to || P.wanderT <= 0) {
    P.wanderT = rng.range(3, 7);
    for (let k = 0; k < 10; k++) {
      const x = rng.int(CARS.living.x0 + 1, CARS.living.x1 - 1);
      const y = rng.int(TOP + 1, TOP + 4);
      if (!world.map.isSolid(x, y)) {
        P.to = { x: x + 0.5, y: y + 0.5 };
        break;
      }
    }
  }
  if (!P.to || Math.hypot(P.to.x - e.x, P.to.y - e.y) < 0.3) return;
  e.speed = PASS.follow.speed * (idOf(e) === 'drunk' ? 0.5 : 0.8);
  walkTo(world, e, P.to.x, P.to.y, dt);
}

// 搞一次事（回傳做了什麼：PRANKS 的一種；沒做：null）
function prank(world, e, id, T) {
  const zm = world.zm;
  const run = T.run;
  const fighting = T.phase === 'fight' && zm.state === 'active' && !T.fight?.raid;
  if (id === 'influencer') {
    // 有車門的站：偶爾把一扇關著的車門打開；在打的時候：直播太大聲，多引來一隻
    if (doorStation(T)) {
      const doors = trainDoors(layOf(world)).filter((d) => world.map.getBlock(d.x, d.y) === B.DOOR);
      if (doors.length && zm.rng.float() < 0.5) {
        const d = doors[zm.rng.int(0, doors.length - 1)];
        openDoor(world, d.x, d.y, e);
        return 'door';
      }
    }
    if (fighting && (T.streamN ?? 0) < 6) {
      T.streamN = (T.streamN ?? 0) + 1;
      zm.toSpawn += 1;
      return 'stream';
    }
    return null;
  }
  if (id === 'brat') {
    // 開車的時候：亂扳檔位；不然：拔一片窗戶的木板，或拉汽笛
    if (T.phase === 'drive' && T.drive && !T.drive.crawl && !secAt(T) && !(T.drive.horde && !locoOf(run).plow) && zm.rng.float() < 0.6) {
      const g = T.drive.gear;
      T.drive.gear = (g + 1 + zm.rng.int(0, DRIVE.gears.length - 2)) % DRIVE.gears.length;
      return 'lever';
    }
    if (zm.rng.float() < 0.5) {
      const wins = zm.windows.filter((w) => !w.steel && boardsAt(world.map.getBlock(w.x, w.y)) > 0);
      if (wins.length) {
        const w = wins[zm.rng.int(0, wins.length - 1)];
        const n = boardsAt(world.map.getBlock(w.x, w.y)) - 1;
        world.map.setBlock(w.x, w.y, B.BOARDS_0 + n);
        world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n });
        return 'board';
      }
    }
    // 汽笛：很大聲（遠處的殭屍聽得到）；裝了驅屍汽笛：白白用掉一次（要等冷卻）
    const cab = { x: layOf(world).boiler - 1, y: TOP + 2.5 };
    emitNoise(world, cab.x, cab.y, hasLup(run, 'horn') ? THORN.noise : 30, 'gun', e.id);
    if (hasLup(run, 'horn') && hornWait(world) <= 0) T.hornAt = world.time + THORN.cd;
    if (fighting) zm.toSpawn += THORN.more;
    return 'horn';
  }
  if (id === 'drunk') {
    // 偷喝燃料（全隊的燃料慢慢變少）
    if ((run.fuel ?? 0) <= 0) return null;
    run.fuel = Math.max(0, Math.round((run.fuel - 0.15) * 100) / 100);
    return 'fuel';
  }
  if (id === 'karen') return 'seat'; // 霸佔床邊、抱怨（位子在 trainpass.js 的 assignSeat）
  return null;
}

// 下車（trainpass.js 的 passArrive）：順手偷東西、搞破壞。world.events：ttroubleoff（pt 哪一種）
export function troubleOff(world, r, rng) {
  const T = world.zm.train;
  const run = T.run;
  const id = PASS_IDS[r.t];
  if (id === 'influencer') {
    // 拿走一樣藥：雜物箱裡的，沒有就從隨便一個人的背包
    if (!stealBox(world, r.t, rng, (it) => it.id.startsWith('med_'))) {
      const ps = world.players.filter((p) => !p.dead && !p.result && p.inv.some((it) => it.id.startsWith('med_')));
      const p = ps.length ? ps[rng.int(0, ps.length - 1)] : null;
      const it = p ? p.inv.find((q) => q.id.startsWith('med_')) : null;
      if (it) {
        if (it.n > 1) it.n--;
        else p.inv = p.inv.filter((q) => q !== it);
        world.events.push({ type: 'tsteal', pt: r.t, item: it.id });
      }
    }
  } else if (id === 'brat') stealBox(world, r.t, rng);
  else if (id === 'drunk') run.fuel = Math.max(0, Math.round(((run.fuel ?? 0) - 1) * 10) / 10);
  else if (id === 'karen') {
    run.parts = Math.max(0, (run.parts ?? 0) - 10);
    const wins = world.zm.windows.filter((w) => !w.steel && boardsAt(world.map.getBlock(w.x, w.y)) > 0);
    if (wins.length) {
      const w = wins[rng.int(0, wins.length - 1)];
      world.map.setBlock(w.x, w.y, B.BOARDS_0);
      world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n: 0 });
    }
  }
  world.events.push({ type: 'ttroubleoff', pt: r.t });
  passSay(world, null, 'off', true, { t: r.t, x: LOOT_DOOR.x + 0.5, y: LOOT_DOOR.y - 0.5 });
}

// 測試、說明用：這一種是不是搗蛋乘客
export function isTroubleType(t) {
  return Boolean(PASS_TYPES[t]?.trouble);
}
