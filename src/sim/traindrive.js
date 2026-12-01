// 火車模式的開車（0.78，第 3 批）：一站和下一站中間開一段路。火車不動、地面往後捲（畫面在 render/trainart.js、renderer.js）。
//   開車的世界（mapgen_train.js 的 generateTrainDrive）：一樣的火車、玩家站在原地，外面是空曠的野地。
//   zm.train.drive：{ to 開去哪一站, toName, cost 這段路中速燒幾燃料, gear 檔位, dist 路有多長（格）, done 開了多遠, crawl 燃料燒完了,
//                     spawnT 開車幾秒後才開始出, spawnD 再開幾格出下一隻, debrisT, gap 每開幾格出一隻, leverT }
//   檔位（data/train.js 的 DRIVE.gears）：平車前面的拉桿按 E 換（慢 → 中 → 快 → 慢）。
//     追得上的殭屍跟著火車跑（扒窗戶、拆木板、爬進來）；追不上的被甩在後面（往左漂，出了地圖就不見了）
//   F：把扒在窗戶上、爬到一半的殭屍踹下去（摔在地上幾秒，這段時間被火車甩在後面；重屍踹不動）
//   燃料：照檔位一邊開一邊燒（有小數）；燒完了只能慢慢開（霧多追近，一段路只算一次）
//   開到了：phase done、swap（房主、單人測試換到下一站的世界）
import { fuelMul, spawnPassenger, passList } from './trainpass.js';
import { PASS, PASS_TYPES } from '../data/trainpass.js';
import { DRIVE_EV, DRIVE_EVENTS } from '../data/trainevents.js';
import { DRIVE, ROUTE, DRIVE_SECS, ROOF, TOP, CARS } from '../data/train.js';
import { Rng } from './rng.js';
import { driveOf, nextChoices, addFuel, giveAmmo, addStack } from './trainrun.js';
import { spawnHordeAt, aliveCount } from './zombies.js';
import { B, boardsAt } from './tiles.js';
import { dealDamage } from './combat.js';
import { inTrain } from './trainloot.js';
import { locoOf, FOG, fogLv } from '../data/trainmeta.js';
import { boilerMax, segOf, hasLup, locoSpeedMul } from '../data/train.js';

const KICK = { name: '踹', rarity: 'common' };

// 現在的檔位（燃料燒完了：慢慢開）
export function gearOf(T) {
  return T?.drive?.crawl ? DRIVE.crawl : DRIVE.gears[T?.drive?.gear ?? DRIVE.start] ?? DRIVE.gears[DRIVE.start];
}

// 開車的世界一開始（zombies.js 的 trainState）
export function driveState(run) {
  const D = driveOf(run);
  const to = nextChoices(run).find((o) => o.node === run.drive.to);
  return withEvent({
    to: run.drive.to, toName: to?.name ?? '', toType: to?.type ?? 'fight', cost: run.drive.cost, gear: D.horde ? 0 : run.drive.gear ?? DRIVE.start,
    dist: D.dist, done: 0, crawl: false, spawnT: DRIVE.first, spawnD: 0, debrisT: DRIVE.debris.every, gap: D.gap, cap: D.cap, horde: D.horde, leverT: 0,
    secs: legSecs(run.seed, run.seg, run.col, run.node, run.drive.to, D.horde), sec: null, pre: null, roof: [], // 1.10.0 隧道、長橋、車頂的殭屍
    ev: null, evc: -1, evOpen: false, halt: 0, haltT: 0, // 1.11.0 路上的事件、停車
  }, run);
}
// 1.11.0 driveState 之後才算（要先知道隧道、長橋在哪裡）
function withEvent(D, run) {
  D.ev = legEvent(run.seed, run.seg, run.col, run.node, run.drive.to, D.horde, D.secs, D.dist);
  return D;
}

// 1.11.0 這一段路的事件（大約兩成）：{ e 第幾個（DRIVE_EVENTS）, at 開到這段路的幾成跳出來 }；不在隧道、長橋上；屍潮的路沒有
//   照種子算（房主、加入的人一樣）
//   1.13.1 審查：跳出來的地方前面要留一段路投票（中速 DRIVE_EV.room 秒；進隧道、長橋、到站之前要投完），dist 這段路多長（格）
export function legEvent(seed, seg, col, node, to, horde = false, secs = [], dist = 440) {
  if (horde || !Number.isInteger(to) || to < 0) return null;
  const rng = new Rng((Math.imul(((seed >>> 0) + 9157) >>> 0, 37) + (seg ?? 1) * 6113 + col * 1013 + node * 151 + to * 23) >>> 0);
  if (rng.float() >= DRIVE_EV.chance) return null;
  const e = rng.int(0, DRIVE_EVENTS.length - 1);
  let at = rng.range(DRIVE_EV.at[0], DRIVE_EV.at[1]);
  const room = Math.min(0.3, (DRIVE_EV.room * DRIVE.gears[DRIVE.start].speed) / Math.max(1, dist));
  // 擋到的隧道、長橋：在上面，或是前面不到 room 就到了
  const hit = (x) => secs.filter((s) => (x >= s.a - 0.03 && x < s.b + 0.03) || (s.a > x && s.a - x < room)).sort((p, q) => p.a - q.a)[0] ?? null;
  const ok = (x) => x >= 0.08 && 1 - x >= room + 0.03 && !hit(x);
  if (!ok(at)) {
    // 往後挪到出來之後（太後面就挪到前面）
    const s = hit(at);
    at = s ? [s.b + 0.05, s.a - room - 0.03].find(ok) : undefined;
    if (at === undefined) return null;
  }
  return { e, at: Math.round(at * 1000) / 1000 };
}

// 1.10.0 這一段路（第 col 欄第 node 站開到下一欄第 to 站）的隧道、長橋：[{ k: 'tunnel' | 'bridge', a, b }]（這段路的幾成，0～1）
//   照種子算（房主、加入的人、路線圖一樣）；屍潮的路沒有；兩個都有的話不重疊
export function legSecs(seed, seg, col, node, to, horde = false) {
  if (horde || !Number.isInteger(to) || to < 0) return [];
  const rng = new Rng((Math.imul(((seed >>> 0) + 6007) >>> 0, 31) + (seg ?? 1) * 7717 + col * 977 + node * 131 + to * 17) >>> 0);
  const i = Math.max(0, Math.min(2, (seg ?? 1) - 1));
  const C = DRIVE_SECS;
  const ks = ['tunnel', 'bridge'].filter((k) => rng.float() < C.chance[k][i]);
  if (ks.length === 2 && rng.float() < 0.5) ks.reverse();
  return ks.map((k, j) => {
    const len = rng.range(C.len[k][0], C.len[k][1]);
    const [lo, hi] = ks.length === 1 ? [0.12, 0.9] : j === 0 ? [0.1, 0.5] : [0.52, 0.92];
    const a = rng.range(lo, Math.max(lo, hi - len));
    return { k, a: Math.round(a * 1000) / 1000, b: Math.round((a + len) * 1000) / 1000 };
  });
}

// 1.10.0 現在在隧道、長橋上嗎（照開了多遠：房主、加入的人一樣）
export function secAt(T) {
  const D = T?.drive;
  if (!D?.secs?.length || T.phase !== 'drive' || !(D.dist > 0)) return null;
  const f = D.done / D.dist;
  return D.secs.find((s) => f >= s.a && f < s.b) ?? null;
}
export const inTunnel = (T) => secAt(T)?.k === 'tunnel';
export const onBridge = (T) => secAt(T)?.k === 'bridge';
// 前面還有隧道、長橋：{ k, t 再幾秒到（照現在的速度） }
export function nextSec(T) {
  const D = T?.drive;
  if (!D?.secs?.length || T.phase !== 'drive' || !(D.dist > 0)) return null;
  const f = D.done / D.dist;
  const s = D.secs.filter((q) => q.a > f).sort((a, b) => a.a - b.a)[0];
  return s ? { k: s.k, t: ((s.a - f) * D.dist) / Math.max(0.1, trainSpeed(T)) } : null;
}
// 畫面上：路程的這一點現在在哪一格（火車中間是現在開到的地方）
export function driveMid(lay) {
  return (CARS.living.x0 + lay.loco.x1 + 1) / 2;
}

// 1.1.0 火車開多快（格/秒）：檔位 × 車頭（輕便快、裝甲和工程慢）。追不追得上還是照檔位
export function trainSpeed(T) {
  if ((T?.drive?.halt ?? 0) > 0) return 0; // 1.11.0 停車處理路上的事件
  return gearOf(T).speed * locoOf(T?.run).speed * locoSpeedMul(T?.run); // 1.34.0 鍋爐 Lv1～3
}

// 這一種殭屍追不追得上火車
export function canChase(T, type) {
  if ((T?.drive?.halt ?? 0) > 0) return true; // 1.11.0 停車了：都追得上
  if (DRIVE.never.includes(type)) return false;
  const g = gearOf(T);
  return g.chase === null || g.chase.includes(type);
}

// 還要開幾秒（照現在的檔位）
export function driveLeft(T) {
  const D = T.drive;
  return D ? Math.max(0, (D.dist - D.done) / (gearOf(T).speed * locoOf(T?.run).speed * locoSpeedMul(T?.run))) + (D.halt ?? 0) : 0; // 1.11.0 停車的秒數也算
}

// 每一步（zombies.js 的 tick）：往前開、燒燃料、出殭屍、樹枝、開到了
export function driveTick(world, dt) {
  const zm = world.zm;
  const T = zm.train;
  const D = T.drive;
  const run = T.run;
  const g = gearOf(T);
  const L = locoOf(run); // 1.1.0 車頭
  const v = trainSpeed(T);
  const step = Math.min(v * dt, D.dist - D.done);
  D.done += step;
  if (D.dist - D.done < 1e-6) D.done = D.dist; // 小數的誤差：最後一步就是開到了
  if (!D.crawl && g.fuel > 0) {
    run.fuel = Math.max(0, run.fuel - step * (D.cost / D.dist) * g.fuel * fuelMul(world)); // 0.94 每一個乘客多燒兩成（司爐反而少一成）
    if (run.fuel <= 1e-6 && D.dist - D.done > 0.5) { // 燃料剛好夠：最後一點點的誤差不算沒燃料
      run.fuel = 0;
      D.crawl = true;
      run.mist = Math.min(run.col + 1, run.mist + ROUTE.crawlMist);
      world.events.push({ type: 'tfuelOut' });
    }
  }
  // 1.10.0 進出隧道、長橋
  const sk = secAt(T)?.k ?? null;
  if (sk !== (D.sec ?? null)) secChange(world, D.sec ?? null, sk);
  // 出殭屍：照開了多遠（開得慢不會比較多，只是追得上的比較多）
  if (D.spawnT > 0) D.spawnT -= dt;
  else {
    D.spawnD -= step;
    if (D.spawnD <= 0) {
      const n = world.players.filter((p) => !p.result).length;
      const secMul = D.sec === 'tunnel' ? DRIVE_SECS.tunnel.gap : D.sec === 'bridge' ? DRIVE_SECS.bridge.slow : 1; // 1.10.0 隧道比較密、長橋（車頂）比較少
      D.spawnD = (D.gap / (1 + DRIVE.per * (Math.max(2, n) - 2)) / (L.chase ?? 1) / (fogLv(run) >= 1 ? FOG.count : 1) / segOf(run).drive) * secMul * zm.rng.range(0.7, 1.3); // 1.1.0 柴油車頭很吵：追上來的多五成；1.2.0 霧濃度 1 級起多一成
      const cap = Math.round((D.cap ?? DRIVE.cap) * (L.chase ?? 1));
      if (D.sec === 'bridge') {
        if (aliveCount(world) + (D.roof?.length ?? 0) < cap) roofAdd(world, weighted(zm.rng, DRIVE_SECS.bridge.mix), null, null); // 1.10.0 長橋：從鋼架跳到車頂
      } else if (aliveCount(world) + (D.roof?.length ?? 0) < cap) spawnDriver(world);
    }
  }
  roofTick(world, dt); // 1.10.0 車頂的殭屍
  if (D.halt > 0) {
    // 1.11.0 停車：照時間出殭屍（四面八方都追得上）
    D.haltT -= dt;
    if (D.haltT <= 0) {
      const n = world.players.filter((p) => !p.result).length;
      D.haltT = (DRIVE_EV.haltGap / (1 + DRIVE.per * (Math.max(2, n) - 2))) * zm.rng.range(0.8, 1.2);
      spawnOne(world);
    }
  }
  driveEventTick(world, dt); // 1.11.0 路上的事件
  if (L.selfFix && run.boiler < boilerMax(run)) run.boiler = Math.min(boilerMax(run), run.boiler + L.selfFix * dt); // 1.1.0 工程車頭：開車的時候鍋爐自己慢慢修
  if (D.gear === 2 && !D.crawl && !(D.halt > 0) && !L.plow && !hasLup(run, 'catcher')) { // 1.11.0 停車的時候沒有樹枝 // 1.1.0 破障車頭的大犁：樹枝打不到（1.7.0 排障器也是）
    D.debrisT -= dt;
    if (D.debrisT <= 0) {
      D.debrisT = DRIVE.debris.every;
      if (zm.rng.float() < DRIVE.debris.chance) debris(world);
    }
  }
  // 地上的屍體（車外的）也被甩在後面
  for (const e of world.entities) {
    if (!e.horde || !e.dead || e.despawn || inTrain(e, world)) continue;
    e.x -= v * dt;
    if (e.x < 0.3) e.despawn = true;
  }
  if (D.done >= D.dist && !(D.halt > 0) && !D.evOpen) { // 1.13.1 審查：停車、投票的時候不會到站（到站之前一定投完）
    T.phase = 'done';
    T.swap = true;
  }
}

function weighted(rng, pool) {
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of pool) if ((x -= w) < 0) return k;
  return pool[pool.length - 1][0];
}

// 出一隻：追得上的從後面、兩邊衝過來；追不上的出在前面（看得到被火車甩在後面）
function spawnDriver(world) {
  const zm = world.zm;
  const T = zm.train;
  const rng = zm.rng;
  const type = weighted(rng, T.drive.horde ? DRIVE.horde.mix : DRIVE.mix);
  const chase = canChase(T, type);
  const wins = chase ? zm.windows : zm.windows.filter((q) => q.dx === 0); // 追不上的不從車尾出（一出來就被甩掉）
  const w = wins[rng.int(0, wins.length - 1)];
  if (!w) return false;
  const W = world.map.w;
  const H = world.map.h;
  let x;
  let y;
  if (T.drive.sec === 'tunnel') {
    // 1.10.0 隧道：只從車和隧道牆中間的縫過來（前後兩頭）
    const band = DRIVE_SECS.tunnel.band;
    x = rng.float() < 0.5 || w.dx < 0 ? rng.range(0.6, 4) : rng.range(W - 4, W - 0.6);
    y = w.dx < 0 ? w.y + 0.5 + rng.range(-1.5, 1.5) : w.dy < 0 ? rng.range(TOP - band, TOP - 0.7) : rng.range(TOP + 6.7, TOP + 6 + band);
    return spawnHordeAt(world, type, w, x, y);
  }
  if (w.dx < 0) {
    // 車尾的窗：從後面的鐵軌上追過來
    x = rng.range(0.6, 3);
    y = w.y + 0.5 + rng.range(-5, 5);
  } else {
    y = w.dy < 0 ? rng.range(0.6, 2.4) : H - rng.range(0.6, 2.4);
    x = chase ? rng.range(Math.max(0.6, w.x - 24), w.x + 2) : rng.range(Math.min(W - 8, w.x + 6), W - 0.6);
  }
  return spawnHordeAt(world, type, w, x, y);
}

// 開車的時候每一隻殭屍（zombies.js 的 updateZombie 先叫這裡）：回傳 true 就不跑原本的 AI
//   被踹下去的：摔在地上 zfall 秒（被甩在後面）；追不上的：一直往後漂（自己還是會往窗戶走）；出了地圖就不見了
export function driveZombie(world, e, dt) {
  const T = world.zm.train;
  if (T?.phase !== 'drive' || !e.horde || e.zstate === 'in' || e.zstate === 'climb') return false;
  const v = trainSpeed(T);
  if (e.zfall > 0) {
    e.zfall = Math.max(0, e.zfall - dt);
    drift(world, e, v * dt);
    e.bite = null;
    e.moveSpeed = 0;
    return true;
  }
  if (e.zstate === 'out' && T.drive?.sec === 'bridge') {
    // 1.10.0 長橋：兩邊是河，還在跑的（還沒扒上窗戶的）掉下去
    splash(world, e);
    return true;
  }
  if (e.type === 'jumper' && e.zstate === 'out' && T.drive) {
    // 1.10.0 跳屍：追到窗邊就跳上車頂
    const w = world.zm.windows[e.win];
    if (w && Math.hypot(e.x - w.ax, e.y - w.ay) < ROOF.jump && roofAdd(world, e.type, e.x, e.y)) {
      e.despawn = true;
      return true;
    }
  }
  if (!canChase(T, e.type)) drift(world, e, v * dt);
  return e.despawn === true;
}

// 1.11.0 出一隻（停車的時候、事件的殭屍）：長橋上跳到車頂，其他的照 spawnDriver（隧道裡從縫過來）
function spawnOne(world) {
  const T = world.zm.train;
  const D = T.drive;
  const cap = Math.round((D.cap ?? DRIVE.cap) * (locoOf(T.run).chase ?? 1));
  if (aliveCount(world) + (D.roof?.length ?? 0) >= cap) return false;
  return D.sec === 'bridge' ? roofAdd(world, weighted(world.zm.rng, DRIVE_SECS.bridge.mix), null, null) : spawnDriver(world);
}

// 1.11.0 路上的事件：開到那裡跳出來 → 大家投票（vote 秒；開車照樣繼續）→ 停車（停完才拿到）或不停（有的有代價）
function driveEventTick(world, dt) {
  const T = world.zm.train;
  const D = T.drive;
  if (!D.ev) return;
  if (D.halt > 0) {
    D.halt = Math.max(0, D.halt - dt);
    if (D.halt <= 0) driveFx(world, D.evc);
    return;
  }
  if (D.evc >= 0) return;
  if (!D.evOpen) {
    if (D.done / D.dist < D.ev.at) return;
    D.evOpen = true;
    T.votes = {};
    T.timer = Math.min(DRIVE_EV.vote, voteRoom(T));
    world.events.push({ type: 'tdev', e: D.ev.e });
    return;
  }
  T.timer = Math.max(0, Math.min(T.timer - dt, voteRoom(T) - dt)); // 1.13.1 審查：進隧道、長橋、到站之前投完（開得快投票的時間短一點；差一步就到也算到了）
  const live = world.players.filter((p) => !p.dead && !p.result);
  const all = live.length > 0 && live.every((p) => T.votes[p.id] === 0 || T.votes[p.id] === 1);
  if (!all && T.timer > 0) return;
  const n0 = live.filter((p) => T.votes[p.id] === 0).length;
  const n1 = live.filter((p) => T.votes[p.id] === 1).length;
  const c = n0 > n1 ? 0 : 1; // 沒投、平手：不停
  D.evc = c;
  D.evOpen = false;
  T.votes = {};
  T.timer = 0;
  const o = DRIVE_EVENTS[D.ev.e].opts[c];
  world.events.push({ type: 'tdevc', e: D.ev.e, c });
  for (let i = 0; i < (o.fx?.extra ?? 0); i++) spawnDriver(world); // 一停下來就跑出來的
  if (o.halt) {
    D.halt = o.halt;
    D.haltT = 1;
  } else driveFx(world, c);
}

// 1.13.1 審查：還有幾秒進隧道、長橋或到站（照現在的速度；已經在上面：0）
function voteRoom(T) {
  const D = T.drive;
  if (secAt(T) || D.done >= D.dist) return 0;
  return Math.min(nextSec(T)?.t ?? Infinity, (D.dist - D.done) / Math.max(0.1, trainSpeed(T)));
}

// 1.11.0 事件的結果（停車的：停完才拿到；不停的：馬上）
function driveFx(world, c) {
  const T = world.zm.train;
  const D = T.drive;
  const run = T.run;
  const o = DRIVE_EVENTS[D.ev.e]?.opts[c];
  const fx = o?.fx ?? {};
  const live = world.players.filter((p) => !p.dead && !p.result);
  const safe = fx.plowSafe && (locoOf(run).plow || hasLup(run, 'catcher'));
  if (fx.wood) {
    T.wood += fx.wood;
    run.wood = T.wood;
  }
  if (fx.parts) run.parts = (run.parts ?? 0) + fx.parts;
  if (fx.fuel) addFuel(run, fx.fuel);
  if (fx.fuel && D.crawl && run.fuel > 0) {
    // 1.13.1 審查：燃料燒完了停下來搬煤：不用再慢慢開（換回中速）
    D.crawl = false;
    if (D.sec === 'tunnel') D.pre = DRIVE.start;
    else D.gear = DRIVE.start;
  }
  if (fx.ammo) for (const q of live) giveAmmo(world, q, fx.ammo);
  if (fx.bandage) for (const q of live) addStack(world, q, 'med_bandage', fx.bandage);
  let pass = false;
  if (fx.pass) {
    // 多一個乘客：坐空的位子（坐滿了：零件 +10）
    const list = passList(world);
    const taken = new Set(world.entities.filter((e) => e.tpass && !e.dead).map((e) => e.tpass.seat));
    const seat = PASS.seats.findIndex((_, i) => i < PASS.max && !taken.has(i));
    if (seat >= 0 && list.filter((r) => r.s === 'aboard' || r.s === 'follow' || r.s === 'wait').length < PASS.max) {
      const used = new Set(list.map((r) => r.t));
      const free = PASS_TYPES.map((_, i) => i).filter((i) => !used.has(i));
      const t = free[world.zm.rng.int(0, free.length - 1)] ?? 0;
      const next = run.station + 1;
      const dest = Math.min(next + (ROUTE.cols - 2 - run.col), next + world.zm.rng.int(PASS.ride[0], PASS.ride[1]));
      const s = PASS.seats[seat];
      spawnPassenger(world, { t, dest: Math.max(next, dest) }, s.x, s.y, 'aboard').tpass.seat = seat;
      pass = true;
    } else run.parts = (run.parts ?? 0) + 10;
  }
  if (fx.boiler && !safe) run.boiler = Math.max(1, run.boiler - fx.boiler);
  if (fx.boards && !safe) {
    const list = world.zm.windows.filter((w) => boardsAt(world.map.getBlock(w.x, w.y)) > 0);
    const w = list.length ? list[world.zm.rng.int(0, list.length - 1)] : null;
    if (w) {
      const n = Math.max(0, boardsAt(world.map.getBlock(w.x, w.y)) - fx.boards);
      world.map.setBlock(w.x, w.y, B.BOARDS_0 + n);
      world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n });
    }
  }
  world.events.push({ type: 'tdevfx', e: D.ev.e, c, safe: Boolean(safe && (fx.boiler || fx.boards)), pass });
}

// 1.10.0 掉進河裡（長橋）：不見了，水花
function splash(world, e) {
  e.despawn = true;
  world.events.push({ type: 'tsplash', x: e.x, y: e.y });
}

// 1.10.0 進出隧道、長橋
function secChange(world, from, to) {
  const T = world.zm.train;
  const D = T.drive;
  D.sec = to;
  if (from === 'tunnel' && Number.isInteger(D.pre) && !D.crawl) D.gear = D.pre; // 出了隧道：換回原本的檔位
  D.pre = null;
  if (to === 'tunnel') {
    D.pre = D.gear;
    D.gear = 0;
    const band = DRIVE_SECS.tunnel.band + 0.5;
    // 田裡的被擋在隧道外面
    for (const e of world.entities) if (e.horde && !e.dead && !e.despawn && e.zstate === 'out' && (e.y < TOP - band || e.y > TOP + 6 + band)) e.despawn = true;
  }
  if (to === 'bridge') for (const e of world.entities) if (e.horde && !e.dead && !e.despawn && e.zstate === 'out') splash(world, e);
}

// 1.10.0 車頂的殭屍從哪裡下來：平車（沒有車頂）兩個地方、每一節瞭望車廂的梯子下面
export function roofDrops(world) {
  const lay = world.zm?.train?.lay;
  const out = [{ x: 27.5, y: TOP + 2.5 }, { x: 32.5, y: TOP + 3.5 }];
  for (const c of lay?.cars ?? []) if (c.type === 'look') out.push({ x: c.x0 + 6.5, y: TOP + 2.5 });
  return out.filter((q) => world.map.getBlock(Math.floor(q.x), Math.floor(q.y)) === B.NONE);
}
// 離 x 最近的那一個
export function roofDropFor(world, x) {
  let best = null;
  for (const q of roofDrops(world)) if (!best || Math.abs(q.x - x) < Math.abs(best.x - x)) best = q;
  return best;
}

// 1.10.0 一隻殭屍上了車頂（x、y：從哪裡上來的；沒有：隨便一節車廂上面）
//   1.36.0 停在站上也可以（水鬼：放在 T.roof）；hp：爬上去的時候還剩多少血（跳下來照這個）
export function roofAdd(world, type, x, y, hp = null) {
  const zm = world.zm;
  const D = zm.train ? zm.train.drive ?? zm.train : null;
  if (!D || (D.roof ??= []).length >= ROOF.max) return false;
  const lay = zm.train.lay;
  const sx = x ?? zm.rng.range(CARS.living.x0 + 1, (lay?.loco.x0 ?? CARS.loco.x0) - 1);
  const sy = Math.max(TOP + 0.5, Math.min(TOP + 4.5, y ?? (zm.rng.float() < 0.5 ? TOP + 0.5 : TOP + 4.5)));
  const to = roofDropFor(world, sx);
  if (!to) return false;
  const t = zm.rng.range(ROOF.walk[0], ROOF.walk[1]);
  D.roof.push({ type, t, to, hp });
  world.events.push({ type: 'troof', x: sx, y: sy, tx: to.x, ty: to.y, t, k: type === 'jumper' ? 1 : 0 });
  return true;
}

// 每一步：走完了就從梯口、平車跳下來（在車裡面，直接找人）
export function roofTick(world, dt) {
  const D = world.zm.train.drive ?? world.zm.train;
  if (!D.roof?.length) return;
  for (const r of D.roof) {
    r.t -= dt;
    if (r.t > 0) continue;
    const e = spawnHordeAt(world, r.type, { i: -1, dx: 0, dy: -1 }, r.to.x, r.to.y);
    Object.assign(e, { zstate: 'in', win: -1 });
    if (r.hp > 0) e.hp = e.lastHp = Math.min(e.maxHp, r.hp); // 1.36.0 水鬼：爬上去之前被打掉的血不會回來
    world.events.push({ type: 'troofDrop', x: r.to.x, y: r.to.y });
  }
  D.roof = D.roof.filter((r) => r.t > 0);
}

// 往後漂：漂出地圖就不見了；撞到火車（在車頭前面）就被撞飛
function drift(world, e, d) {
  const nx = e.x - d;
  if (nx < 0.3) {
    e.despawn = true;
    return;
  }
  const b = world.map.getBlock(Math.floor(nx), Math.floor(e.y));
  if (b !== B.NONE && b !== undefined) {
    e.despawn = true;
    world.events.push({ type: 'tsmash', x: e.x, y: e.y });
    return;
  }
  e.x = nx;
}

// F：把扒在窗戶上、爬到一半的殭屍踹下去（最近的那一隻）
// 0.93 F：開車的時候窗邊（扒著、爬窗）有踹得下去的殭屍（不是太重的）才踹，不然是推
export function kickTarget(world, p) {
  if ((p.kickAt ?? -9) > world.time) return null;
  let best = null;
  let bd = Infinity;
  for (const e of world.entities) {
    if (!e.horde || e.dead || e.despawn || (e.zstate !== 'tear' && e.zstate !== 'climb') || DRIVE.kick.heavy.includes(e.type)) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d <= DRIVE.kick.range && d < bd) {
      best = e;
      bd = d;
    }
  }
  return best;
}

export function trainKick(world, p) {
  const T = world.zm?.train;
  if (!T || p.dead || p.downed || p.result) return false;
  if ((p.kickAt ?? -9) > world.time) return false;
  if (T.phase !== 'drive') {
    if (world.time - (p.kickWarn ?? -9) > 2) {
      p.kickWarn = world.time;
      world.events.push({ type: 'notice', id: p.id, text: '停車的時候踹不下去（開車的時候才能把殭屍踹下車）' });
    }
    return false;
  }
  p.kickAt = world.time + DRIVE.kick.cd;
  // 0.93.2 踹得動的優先（跟 kickTarget 一樣）；只有重屍的話才是「太重了」
  let best = null;
  let bd = Infinity;
  let big = null;
  let bb = Infinity;
  for (const e of world.entities) {
    if (!e.horde || e.dead || e.despawn || (e.zstate !== 'tear' && e.zstate !== 'climb')) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d > DRIVE.kick.range) continue;
    if (DRIVE.kick.heavy.includes(e.type)) {
      if (d < bb) {
        big = e;
        bb = d;
      }
    } else if (d < bd) {
      best = e;
      bd = d;
    }
  }
  if (!best) best = big;
  const heavy = Boolean(best && DRIVE.kick.heavy.includes(best.type));
  world.events.push({ type: 'tkick', id: p.id, x: p.x, y: p.y, hit: Boolean(best), heavy });
  if (!best || heavy) return false;
  const w = world.zm.windows[best.win];
  Object.assign(best, { zstate: 'out', climbT: 0, tearT: 0, bite: null, zfall: DRIVE.kick.down });
  if (w) {
    best.x = w.ax + w.dx * 1.2;
    best.y = w.ay + w.dy * 1.2;
  }
  if (onBridge(T)) {
    // 1.10.0 長橋：踹下去就掉進河裡（直接死，算踹的人的）
    dealDamage(world, best, best.hp + 1000, p, KICK, { melee: true, bleed: 0, raw: true });
    if (!best.dead) best.hp = 0;
    best.despawn = true;
    world.events.push({ type: 'tsplash', x: best.x, y: best.y, kill: true });
    return true;
  }
  dealDamage(world, best, DRIVE.kick.damage, p, KICK, { melee: true, bleed: 0 });
  return true;
}

// 平車前面的拉桿（E）：換檔（慢 → 中 → 快 → 慢）
export function trainLever(world, p) {
  const T = world.zm?.train;
  if (!T) return false;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  if (T.phase !== 'drive') return say('停車中：開車的時候才能換檔'), false;
  if (T.drive.crawl) return say('燃料燒完了：只能慢慢開'), false;
  const sec = secAt(T); // 1.10.0
  if (sec) return say(sec.k === 'tunnel' ? '隧道裡只能慢慢開（出了隧道換回原本的檔位）' : '長橋上不能換檔'), false;
  if (T.drive.horde && !locoOf(T.run).plow) return say('屍潮：鐵軌上都是殭屍，只能慢慢開'), false; // 1.1.0 破障車頭的大犁推得開
  if (T.drive.leverT > world.time) return false;
  T.drive.leverT = world.time + 0.4;
  T.drive.gear = (T.drive.gear + 1) % DRIVE.gears.length;
  world.events.push({ type: 'tgear', g: T.drive.gear, by: p.id });
  return true;
}

// 快速的時候：路邊的樹枝打掉一扇窗的一片木板
function debris(world) {
  const zm = world.zm;
  const list = zm.windows.filter((w) => boardsAt(world.map.getBlock(w.x, w.y)) > 0);
  if (!list.length) return;
  const w = list[zm.rng.int(0, list.length - 1)];
  const n = boardsAt(world.map.getBlock(w.x, w.y)) - 1;
  world.map.setBlock(w.x, w.y, B.BOARDS_0 + n);
  world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n });
  world.events.push({ type: 'tdebris', x: w.x + 0.5, y: w.y + 0.5 });
}
