// 火車模式的開車（0.78，第 3 批）：一站和下一站中間開一段路。火車不動、地面往後捲（畫面在 render/trainart.js、renderer.js）。
//   開車的世界（mapgen_train.js 的 generateTrainDrive）：一樣的火車、玩家站在原地，外面是空曠的野地。
//   zm.train.drive：{ to 開去哪一站, toName, cost 這段路中速燒幾燃料, gear 檔位, dist 路有多長（格）, done 開了多遠, crawl 燃料燒完了,
//                     spawnT 開車幾秒後才開始出, spawnD 再開幾格出下一隻, debrisT, gap 每開幾格出一隻, leverT }
//   檔位（data/train.js 的 DRIVE.gears）：平車前面的拉桿按 E 換（慢 → 中 → 快 → 慢）。
//     追得上的殭屍跟著火車跑（扒窗戶、拆木板、爬進來）；追不上的被甩在後面（往左漂，出了地圖就不見了）
//   F：把扒在窗戶上、爬到一半的殭屍踹下去（摔在地上幾秒，這段時間被火車甩在後面；重屍踹不動）
//   燃料：照檔位一邊開一邊燒（有小數）；燒完了只能慢慢開（霧多追近，一段路只算一次）
//   開到了：phase done、swap（房主、單人測試換到下一站的世界）
import { fuelMul } from './trainpass.js';
import { DRIVE, ROUTE } from '../data/train.js';
import { driveOf, nextChoices } from './trainrun.js';
import { spawnHordeAt, aliveCount } from './zombies.js';
import { B, boardsAt } from './tiles.js';
import { dealDamage } from './combat.js';
import { inTrain } from './trainloot.js';
import { locoOf, FOG, fogLv } from '../data/trainmeta.js';
import { boilerMax, segOf, hasLup } from '../data/train.js';

const KICK = { name: '踹', rarity: 'common' };

// 現在的檔位（燃料燒完了：慢慢開）
export function gearOf(T) {
  return T?.drive?.crawl ? DRIVE.crawl : DRIVE.gears[T?.drive?.gear ?? DRIVE.start] ?? DRIVE.gears[DRIVE.start];
}

// 開車的世界一開始（zombies.js 的 trainState）
export function driveState(run) {
  const D = driveOf(run);
  const to = nextChoices(run).find((o) => o.node === run.drive.to);
  return {
    to: run.drive.to, toName: to?.name ?? '', toType: to?.type ?? 'fight', cost: run.drive.cost, gear: D.horde ? 0 : run.drive.gear ?? DRIVE.start,
    dist: D.dist, done: 0, crawl: false, spawnT: DRIVE.first, spawnD: 0, debrisT: DRIVE.debris.every, gap: D.gap, cap: D.cap, horde: D.horde, leverT: 0,
  };
}

// 1.1.0 火車開多快（格/秒）：檔位 × 車頭（輕便快、裝甲和工程慢）。追不追得上還是照檔位
export function trainSpeed(T) {
  return gearOf(T).speed * locoOf(T?.run).speed;
}

// 這一種殭屍追不追得上火車
export function canChase(T, type) {
  if (DRIVE.never.includes(type)) return false;
  const g = gearOf(T);
  return g.chase === null || g.chase.includes(type);
}

// 還要開幾秒（照現在的檔位）
export function driveLeft(T) {
  const D = T.drive;
  return D ? Math.max(0, (D.dist - D.done) / trainSpeed(T)) : 0;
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
  // 出殭屍：照開了多遠（開得慢不會比較多，只是追得上的比較多）
  if (D.spawnT > 0) D.spawnT -= dt;
  else {
    D.spawnD -= step;
    if (D.spawnD <= 0) {
      const n = world.players.filter((p) => !p.result).length;
      D.spawnD = (D.gap / (1 + DRIVE.per * (Math.max(2, n) - 2)) / (L.chase ?? 1) / (fogLv(run) >= 1 ? FOG.count : 1) / segOf(run).drive) * zm.rng.range(0.7, 1.3); // 1.1.0 柴油車頭很吵：追上來的多五成；1.2.0 霧濃度 1 級起多一成
      if (aliveCount(world) < Math.round((D.cap ?? DRIVE.cap) * (L.chase ?? 1))) spawnDriver(world);
    }
  }
  if (L.selfFix && run.boiler < boilerMax(run)) run.boiler = Math.min(boilerMax(run), run.boiler + L.selfFix * dt); // 1.1.0 工程車頭：開車的時候鍋爐自己慢慢修
  if (D.gear === 2 && !D.crawl && !L.plow && !hasLup(run, 'catcher')) { // 1.1.0 破障車頭的大犁：樹枝打不到（1.7.0 排障器也是）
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
  if (D.done >= D.dist) {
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
  if (!canChase(T, e.type)) drift(world, e, v * dt);
  return e.despawn === true;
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
