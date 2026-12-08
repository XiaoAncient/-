// 火車模式的搜刮站（0.79，第 4 批）：下車搜，汽笛響了要回到車上。
//   一到站就可以投票選下一站；LOOT_STATION.time 秒之後火車一定會走（還沒投完，從投了的票裡抽一張；沒人投就隨便一站）。
//   剩 whistle 秒汽笛響；決定之後倒數 depart 秒開車；開車的時候不在車上的人被丟在站上（算死掉，下一站在床上醒來）。
//   箱子（月台上、田裡的小屋）：TRAIN_LOOT 這一套（煤袋、一捆木板、子彈、乾淨的布、一點藥、近戰武器）；房主、加入的人照種子擲一樣的
//   殭屍：從地圖邊上走過來（越後面越多）；車外有人就去追他，大家都上車了就去拆窗戶
//   煤袋、一捆木板：走進車廂就放下（全隊的燃料 +1、木板 +2；每一站都算，不只搜刮站）
//   工作台（生活車廂的長桌）：E 打開製作畫面（0.89，sim/traincraft.js）
import { FOG, fogLv } from '../data/trainmeta.js';
import { xcarProps, shellsOn } from '../data/train.js';
import { fuelCap, segOf, ROUTE, LOOT_STATION, TRAIN_LOOT, TRAIN_AMMO_BY, FOUND_GUNS, CARS, TOP, TRAIN_PROPS, PARTS, BLIND, LOOT_DOOR, STATION_LOOT, STATION_SITES, layOf, STEEL, TVAL, trainDoors } from '../data/train.js';
import { B } from './tiles.js';
const STATION_MATS = Object.fromEntries(STATION_SITES.map((s) => [s.id, Object.entries(s.mats)]));
import { makeBlind, bigMap } from './trainblind.js';
import { FOUND_MELEE, FOUND_AFFIX, TMAT_WEIGHT, TMATS, TMAT_OF_ITEM } from '../data/trainmelee.js';
import { TRAIN_AFFIXES } from '../data/affixes.js';
import { Rng } from './rng.js';
import { makeItem, addItem } from './inventory.js';
import { addContainer, dropToGround } from './containers.js';
import { spawnHordeAt, aliveCount, pickType, fromSea } from './zombies.js';

// 在不在車上（生活車廂到駕駛室；0.98 world：照這一趟的火車，加掛了車廂駕駛室往前移）
// 1.9.1 審查：還有幾個人在車外（搜刮站：房主送來的；獎勵關卡：照大家的位置算，加入的人一樣）
export function outsideCount(world) {
  const T = world?.zm?.train;
  if (T?.loot) return T.loot.waiting ?? 0;
  if (!T?.rwd && !T?.exit) return 0; // 1.12.0 精英站、終點站的車門也是
  return world.players.filter((p) => !p.dead && !p.result && !inTrain(p, world)).length;
}

// 1.12.0 這一站下得了車（搜刮站、車站下車搜、獎勵關卡、精英站和終點站的車門）：開車要等大家都回到車上，不在車上的算被丟下
export function doorStation(T) {
  return Boolean(T?.loot || T?.rwd || T?.exit);
}

export function inTrain(e, world = null) {
  return e.x >= CARS.living.x0 && e.x < layOf(world).boiler && e.y >= TOP && e.y < TOP + 6; // 0.97.1：煤水車的走道、駕駛室也算（之前到平車為止）
}

// 搜刮站的箱子：[x, y, 種類]（0.86：地圖產生的時候決定，mapgen_loot.js）
export function lootBoxes(world) {
  return world.zm?.train?.lootMap?.boxes ?? [];
}

// 1.31.2 審查：殘骸關著門的車廂（rust）裡面。外面晃的殭屍不放在裡面、不往裡面的箱子走（門關著出不來、進不去：
//   以前一半的車廂裡關著殭屍，有的是警報屍，開槍吵醒了在車廂裡叫、打不到）；躲在車廂裡的只有 traps 那幾節
function inWreckCar(world, x, y) {
  for (const b of world.zm.train.lootMap?.buildings ?? []) if (b.mat === 'rust' && x >= b.x0 && x < b.x1 + 1 && y >= b.y0 && y < b.y1 + 1) return true;
  return false;
}
function openBoxes(world) {
  return lootBoxes(world).filter(([x, y]) => !inWreckCar(world, x + 0.5, y + 0.5));
}

// 1.16.0 天賦「搜刮」的最終升級（眼尖）：空的箱子（搜刮站、車站地上的箱子；雜物箱、置物櫃不算）的編號
export function emptyBoxIds(world) {
  const boxes = lootBoxes(world);
  if (!boxes.length) return [];
  const out = [];
  for (const [x, y] of boxes) {
    const c = world.containerAt.get(y * world.map.w + x);
    if (c && c.items.length === 0) out.push(c.id);
  }
  return out.slice(0, 200);
}
// 畫面上這個箱子算不算空的：加入的人照房主送的（T.emptyBoxes，有變動才送）；還沒收到：都不算（加入的人這邊箱子的東西是清空的，不能照自己的算）
export function boxLooksEmpty(world, c) {
  if (world.mirror) return Boolean(world.zm?.train?.emptyBoxes?.has(c.id));
  return c.items.length === 0;
}

// 工作台的格子（生活車廂的長桌）
const BENCH = TRAIN_PROPS.find((p) => p.kind === 'bench');
export function isBench(x, y, world = null) {
  const at = (q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
  return (Boolean(BENCH) && at(BENCH)) || (world ? workBenches(world).some(at) : false); // 1.33.0 工作車廂的工作台
}
// 1.33.0 工作車廂的工作台（這一個世界的火車）
export function workBenches(world) {
  return layOf(world).cars.filter((c) => c.type === 'work').flatMap((c) => xcarProps(c).filter((p) => p.kind === 'bench'));
}

// 到站的時候（zombies.js 的 trainState）
//   0.91：started 有人下車了才開始倒數；placed 外面晃的殭屍放好了沒；extraN、extraCd 開槍引來的；alarm 警報響了
export function lootState(time = LOOT_STATION.time) {
  return { time, left: time, whistled: false, t: 0, spawnT: 0, horde: false, waiting: 0, started: false, placed: false, extraN: 0, extraCd: 0, alarm: false, voteOpen: false };
}

// 活著的人是不是都在車上了（倒地的也要在車上；沒有活著的人：false）
export function allAboard(world) {
  const live = world.players.filter((p) => !p.dead && !p.result);
  return live.length > 0 && live.every((p) => inTrain(p, world));
}

function weighted(rng, table) {
  let x = rng.float() * table.reduce((s, r) => s + r[1], 0);
  for (const r of table) if ((x -= r[1]) < 0) return r;
  return table[table.length - 1];
}

// 一個箱子裡有什麼
export function rollTrainLoot(world, rng, kind) {
  const LM = world.zm?.train?.lootMap;
  const tables = LM?.station ? STATION_LOOT : TRAIN_LOOT; // 0.92 車站：另一套（材料多、子彈少、沒有藥和煤）
  const def = tables[kind] ?? tables.crate;
  const fog = fogLv(world.zm?.train?.run); // 1.2.0 霧濃度 8 級起：醫療櫃更常是空的
  if (rng.float() < (kind === 'medbox' && fog >= 8 ? Math.max(def.empty, FOG.medEmpty) : def.empty)) return [];
  const n = rng.int(def.count[0], def.count[1]);
  const site = world.zm?.train?.lootMap?.site; // 哪一種搜刮站（村子、工廠…）
  const sm = STEEL.more[site] ?? 1; // 1.25.0 工廠、調車場的工具箱鐵板多一點
  const base = shellsOn(world.zm?.train?.run) ? def.table : def.table.filter((r) => r[0] !== 'train_shell'); // 1.44.0 砲彈箱：這一趟有榴彈塔、迫擊砲的藍圖才有（沒有：跟以前一模一樣）
  const table = sm === 1 ? base : base.map((r) => (r[0] === 'train_steel' ? [r[0], r[1] * sm] : r));
  const out = [];
  for (let i = 0; i < n; i++) {
    const k = weighted(rng, table)[0];
    if (k === 'ammo') {
      const [id, , [a, b]] = weighted(rng, TRAIN_AMMO_BY[site] ?? TRAIN_AMMO_BY.default); // 0.90 照搜刮站的種類
      const it = makeItem(world, id, 1);
      it.n = rng.int(a, b);
      out.push(it);
    } else if (k === 'melee') out.push(foundMelee(world, rng, FOUND_MELEE[site] ?? FOUND_MELEE.default));
    else if (k === 'mat') {
      const mk = weighted(rng, (LM?.station && STATION_MATS[LM.site]) || TMAT_WEIGHT)[0]; // 0.89 材料（釘子、膠帶、鐵管…；0.92 車站照種類）
      out.push(makeItem(world, TMATS.find((m) => m.k === mk).item, 1));
    }
    else if (k === 'frag') out.push(makeItem(world, 'throw_frag', 1)); // 0.89 破片手榴彈
    else if (k === 'val') out.push(makeItem(world, weighted(rng, Object.entries(TVAL).map(([id, [, w]]) => [id, w]))[0], 1)); // 1.25.0 貴重品
    else if (k === 'gun') out.push(makeItem(world, weighted(rng, FOUND_GUNS[site] ?? FOUND_GUNS.default)[0])); // 0.90 照搜刮站的種類
    else out.push(makeItem(world, k, 1));
  }
  return out;
}

// 0.89 外面搜到的近戰武器（照這一種搜刮站的比重）：FOUND_AFFIX 的機率自帶一條詞條
export function foundMelee(world, rng, table) {
  const it = makeItem(world, weighted(rng, table)[0]);
  if (rng.float() < FOUND_AFFIX) it.aff = [{ k: TRAIN_AFFIXES[rng.int(0, TRAIN_AFFIXES.length - 1)], t: 1 }];
  return it;
}

// 開局（world.js 的 createWorld，房主、加入的人都跑）：搜刮站的箱子
export function setupTrainLoot(world, gen) {
  const T = world.zm?.train;
  if (!T || !gen?.loot || (!T.loot && !gen.loot.station)) return; // 0.92 車站：一開始還沒有 T.loot（守住了才下車搜），箱子先放好
  T.lootMap = gen.loot; // 0.86 哪一種搜刮站、房子、箱子（畫面也用）
  const rng = new Rng((world.seed + 4243) >>> 0);
  for (const [x, y, kind] of gen.loot.boxes) {
    addContainer(world, { kind, x: x + 0.5, y: y + 0.5, tile: y * world.map.w + x, items: rollTrainLoot(world, rng, kind) });
  }
}

// 每一步（trainrun.js 的 trainPhaseTick）：倒數、汽笛、出殭屍
export function lootTick(world, dt) {
  const zm = world.zm;
  const T = zm.train;
  const L = T.loot;
  L.t += dt;
  if (!L.placed) placeRoamers(world); // 0.91 一到站：外面已經有看不到、聽聲音的殭屍在晃（還有警報屍）
  // 0.91 有人下車了才開始倒數（在車上整理、做東西不算時間）
  if (!L.started && world.players.some((p) => !p.dead && !p.result && !inTrain(p, world))) {
    L.started = true;
    world.events.push({ type: 'tlootgo', left: Math.ceil(L.left) });
  }
  if (!L.horde) gunExtras(world); // 0.91 開槍：地圖邊上多來幾隻（往槍聲走過去）
  // 0.93.3 要先下車搜：有人下過車、活著的人都回到車上了才能投票選下一站（打開了就一直開著）；時間到了、屍潮來了、警報響了照樣可以投
  const skip = !L.started && L.t >= LOOT_STATION.skip; // 1.49.0 試玩：沒人下車：也可以不搜直接走（之前一直等到有人下車；要大家都投才會開，下了車的人照舊等他上車）
  if (!L.voteOpen && (L.left <= 0 || L.horde || L.alarm || skip || (L.started && world.players.every((p) => p.dead || p.result || inTrain(p, world))))) {
    L.voteOpen = true;
    if (skip) world.events.push({ type: 'tvoteopen', skip: true });
    else if (L.started && !L.horde && !L.alarm && L.left > 0) world.events.push({ type: 'tvoteopen' });
  }
  if ((T.phase === 'route' || T.phase === 'depart') && L.started) {
    L.left = Math.max(0, L.left - dt); // 決定好了、等人上車的時候一樣在倒數
    if (!L.whistled && L.left <= LOOT_STATION.whistle) {
      L.whistled = true;
      world.events.push({ type: 'twhistle' });
    }
    // 0.85 時間到了：屍潮（很難，一直出到開車）
    if (!L.horde && L.left <= 0) {
      L.horde = true;
      L.spawnT = 0;
      L.hordeBase = aliveCount(world); // 0.91 外面本來就有一群在晃：屍潮再多 BLIND.hordeMore 隻（最少到 horde.cap）
      zm.round += LOOT_STATION.horde.diff;
      world.events.push({ type: 'thorde' });
    }
  }
  if (L.t < LOOT_STATION.first || (T.phase !== 'route' && T.phase !== 'depart')) return;
  L.spawnT -= dt;
  if (L.spawnT > 0) return;
  const k = Math.min(1, L.t / (L.time ?? LOOT_STATION.time)); // 0.92 審查：照這一站的時間（小站 120 秒）
  const n = world.players.filter((p) => !p.result).length;
  const per = 1 + 0.25 * (Math.max(2, n) - 2);
  const G = BLIND.stream.gap; // 0.91 屍潮之前：慢慢多出來的（看不到、聽聲音的，走去某個箱子附近）
  L.spawnT = (L.horde ? LOOT_STATION.horde.gap : G[0] + (G[1] - G[0]) * k) / per;
  if (aliveCount(world) < (L.horde ? Math.max(LOOT_STATION.horde.cap, (L.hordeBase ?? 0) + BLIND.hordeMore) : BLIND.stream.cap)) spawnLooter(world);
}

// 0.91 一到站：外面已經有殭屍在晃（大多在箱子附近，離火車、離人遠一點），還有警報屍
function placeRoamers(world) {
  const zm = world.zm;
  zm.train.loot.placed = true;
  const size = bigMap(world) ? 'big' : 'small';
  const live = world.players.filter((p) => !p.dead && !p.result);
  const per = (1 + 0.25 * (Math.max(2, live.length) - 2)) * (fogLv(zm.train.run) >= 1 ? FOG.count : 1) * segOf(zm.train.run).drive; // 1.2.0 霧濃度 1 級起多一成；1.4.0 第二、三段多一點
  const n = Math.round(zm.rng.int(BLIND.roam[size][0], BLIND.roam[size][1]) * per);
  const alarms = BLIND.alarm[size];
  const boxes = openBoxes(world);
  for (let i = 0; i < alarms + n; i++) {
    const at = roamSpot(world, boxes);
    const w = at && nearestWindow(world, at.x, at.y);
    if (!w) continue;
    const e = spawnHordeAt(world, i < alarms ? 'zalarm' : pickType(zm.rng, zm.round, live.length >= 2), w, at.x, at.y);
    e.noDoors = true;
    makeBlind(world, e, 'idle');
  }
  // 1.29.0 殘骸：有的車廂門後面躲著殭屍（關著的門出不來；開門的聲音吵醒牠們）
  for (const R of zm.train.lootMap?.traps ?? []) {
    for (let i = 0; i < R.n; i++) {
      let at = null;
      for (let k = 0; k < 20 && !at; k++) {
        const x = zm.rng.int(R.x0, R.x1);
        const y = zm.rng.int(R.y0, R.y1);
        if (world.map.getBlock(x, y) === B.NONE) at = { x: x + 0.5, y: y + 0.5 };
      }
      const w = at && nearestWindow(world, at.x, at.y);
      if (!w) continue;
      const e = spawnHordeAt(world, pickType(zm.rng, zm.round, live.length >= 2), w, at.x, at.y);
      e.noDoors = true;
      e.wreckTrap = true;
      makeBlind(world, e, 'idle', at.x, at.y);
    }
  }
}

// 放殭屍的地方：七成在某個箱子附近，其他隨便；要是空地、離車門 14 格以上、不在鐵軌月台、離每個人 12 格以上
function roamSpot(world, boxes) {
  const rng = world.zm.rng;
  for (let k = 0; k < 30; k++) {
    let x;
    let y;
    if (boxes.length && rng.float() < 0.7) {
      const [bx, by] = boxes[rng.int(0, boxes.length - 1)];
      x = bx + 0.5 + rng.range(-2.5, 2.5);
      y = by + 0.5 + rng.range(-2.5, 2.5);
    } else {
      x = rng.range(2, world.map.w - 2);
      y = rng.range(2, world.map.h - 2);
    }
    if (world.map.getBlock(Math.floor(x), Math.floor(y)) !== 0 || inWreckCar(world, x, y)) continue;
    if (Math.hypot(x - LOOT_DOOR.x, y - LOOT_DOOR.y) < 14 || (y > TOP - 3 && y < TOP + 9)) continue;
    if (world.players.some((p) => Math.hypot(p.x - x, p.y - y) < 12)) continue;
    return { x, y };
  }
  return null;
}

// 0.91 開槍（不是消音的）：地圖邊上多來幾隻，往槍聲走過去（每一槍 per 隻、冷卻 cd 秒、這一站最多 cap 隻）
function gunExtras(world) {
  const L = world.zm.train.loot;
  if (world.time < L.extraCd || L.extraN >= BLIND.extra.cap) return;
  for (const n of world.noises) {
    if (n.kind !== 'gun' || n.radius < BLIND.loudGun || world.byId.get(n.sourceId)?.kind !== 'player') continue; // 0.91 審查：釘槍（14 格）不算
    L.extraCd = world.time + BLIND.extra.cd;
    for (let i = 0; i < BLIND.extra.per && L.extraN < BLIND.extra.cap; i++) if (spawnLooter(world, n)) L.extraN++;
    return;
  }
}

// 從地圖邊上出一隻（離每個人 9 格以上）。屍潮：往最近的窗戶走（車外有人就追）；
// 0.91 屍潮之前：看不到、聽聲音的，走去某個箱子附近（to：開槍引來的，走去槍聲那裡）
function spawnLooter(world, to = null) {
  const zm = world.zm;
  const T = zm.train;
  const list = [...(T.sources.north ?? []), ...(T.sources.south ?? [])];
  if (!list.length) return false;
  const live = world.players.filter((p) => !p.dead && !p.result);
  const far = list.filter((c) => !live.some((p) => Math.hypot(p.x - c.x - 0.5, p.y - c.y - 0.5) < 9));
  const pool = far.length ? far : list;
  const c = pool[zm.rng.int(0, pool.length - 1)];
  const x = c.x + 0.5;
  const y = c.y + 0.5;
  const w = nearestWindow(world, x, y);
  if (!w) return false;
  const e = spawnHordeAt(world, pickType(zm.rng, zm.round, live.length >= 2), w, x, y);
  fromSea(world, e); // 1.36.0 水鬼：從海裡爬上岸
  e.noDoors = true; // 0.84 審查：關著的車門擋得住（開著才進得來）
  if (!T.loot?.horde) {
    const boxes = openBoxes(world);
    const b = to ?? (boxes.length ? boxes[zm.rng.int(0, boxes.length - 1)].map((v, i) => (i < 2 ? v + 0.5 : v)) : null);
    const gx = to ? to.x : b ? b[0] : x;
    const gy = to ? to.y : b ? b[1] : y;
    makeBlind(world, e, 'go', gx, gy);
    e.blind.since = world.time;
  }
  return e;
}

function nearestWindow(world, x, y) {
  let best = null;
  let bd = Infinity;
  for (const w of world.zm.windows) {
    const d = Math.hypot(w.ax - x, w.ay - y);
    if (d < bd) {
      bd = d;
      best = w;
    }
  }
  return best;
}

const standing = (q) => q && !q.dead && !q.result && !q.downed;

// 搜刮站的殭屍（zombies.js 的 updateZombie 先叫這裡）：車外附近有人就去追他；大家都上車了，追人的回去拆窗戶
export function lootZombie(world, e) {
  if (!e.horde || e.dead || e.despawn || e.zboss || e.blind) return; // 0.91 看不到的殭屍：trainblind.js
  if (e.zstate === 'out' || e.zstate === 'tear') {
    const q = world.players.some((p) => standing(p) && !inTrain(p, world) && Math.hypot(p.x - e.x, p.y - e.y) < 10);
    if (q) Object.assign(e, { zstate: 'in', hunt: true, bite: null, tearT: 0, state: 'idle', goal: null, path: null, prog: { x: e.x, y: e.y, t: world.time } });
  } else if (e.zstate === 'in' && e.hunt && !inTrain(e, world)) {
    if (!world.players.some((p) => standing(p) && !inTrain(p, world))) {
      const w = nearestWindow(world, e.x, e.y);
      if (w) Object.assign(e, { zstate: 'out', hunt: false, win: w.i, tearT: 0, climbT: 0, bite: null });
    }
  }
}

// 煤袋、一捆木板：走進車廂就放下（全隊的燃料、木板）
export function trainDeposit(world) {
  const T = world.zm.train;
  for (const p of world.players) {
    if (p.dead || p.result || !inTrain(p, world)) continue;
    const n = { train_coal: 0, train_planks: 0, train_parts: 0, train_tammo: 0, train_steel: 0, train_shell: 0 }; // 1.25.0 鐵板；1.44.0 砲彈箱
    for (const it of p.inv) if (Object.hasOwn(n, it.id)) n[it.id] += it.n;
    // 0.89 材料（釘子、膠帶…）：放進全隊的材料庫
    const mats = {};
    let matN = 0;
    for (const it of p.inv) {
      const k = TMAT_OF_ITEM[it.id];
      if (!k) continue;
      mats[k] = (mats[k] ?? 0) + it.n;
      matN += it.n;
    }
    // 0.88 煤水車滿了：放得下幾袋就放幾袋，其他的煤袋留在身上（燃料用掉了再放）
    const room = Math.max(0, Math.floor(fuelCap(T.run) - T.run.fuel)); // 1.7.0 煤水車擴充過的多一點
    const coal = Math.min(n.train_coal, room);
    const keepCoal = n.train_coal - coal;
    if (!coal && !n.train_planks && !n.train_parts && !n.train_tammo && !n.train_steel && !n.train_shell && !matN) {
      if (keepCoal && !p.coalWarned) { // 1.9.1 審查：一站說一次
        p.coalWarned = true;
        world.events.push({ type: 'notice', id: p.id, text: `煤水車滿了（燃料 ${fuelCap(T.run)}）：煤袋留在身上，燃料用掉了再放` });
      }
      continue;
    }
    let drop = coal;
    p.inv = p.inv.filter((it) => {
      if (it.id === 'train_coal') {
        if (drop <= 0) return true;
        drop -= it.n;
        return false;
      }
      return !Object.hasOwn(n, it.id) && !TMAT_OF_ITEM[it.id];
    });
    T.run.mats ??= {};
    for (const [k, v] of Object.entries(mats)) T.run.mats[k] = (T.run.mats[k] ?? 0) + v;
    T.run.fuel += coal;
    n.train_coal = coal;
    if (keepCoal) world.events.push({ type: 'notice', id: p.id, text: `煤水車滿了（燃料 ${fuelCap(T.run)}）：還有 ${keepCoal} 袋煤留在身上` });
    T.wood += n.train_planks * 2;
    T.run.wood = T.wood;
    const bag = Math.round(PARTS.bag * segOf(T.run).parts); // 1.4.0 第二段 ×1.2、第三段 ×1.4
    T.run.parts = (T.run.parts ?? 0) + n.train_parts * bag; // 0.80 零件、砲塔彈藥箱
    T.run.tammo = (T.run.tammo ?? 0) + n.train_tammo;
    T.run.steel = (T.run.steel ?? 0) + n.train_steel; // 1.25.0
    T.run.shells = (T.run.shells ?? 0) + n.train_shell; // 1.44.0 砲彈箱
    world.events.push({ type: 'tdeposit', id: p.id, fuel: n.train_coal, wood: n.train_planks * 2, parts: n.train_parts * bag, tammo: n.train_tammo, mats: matN, steel: n.train_steel, shells: n.train_shell });
  }
}

// 0.92 車站守住了：車門打開，下車偷偷搜（下車才開始倒數：小站 120 秒、大站 180 秒；跟搜刮站一樣，殭屍看不到、聽聲音）
export function startScavenge(world) {
  const T = world.zm.train;
  const site = STATION_SITES.find((s) => s.id === T.lootMap?.site);
  if (!site) return false;
  T.loot = lootState(site.time);
  for (const d of trainDoors(layOf(world))) world.map.setBlock(d.x, d.y, B.DOOR); // 1.31.5 每一節車廂上下各一扇
  world.events.push({ type: 'tscavenge', big: Boolean(site.big), left: site.time });
  return true;
}

// 開車的時候不在車上的人：被丟在站上（net/host.js 的 nextStation、main.js 的 localNextStation）
export function leftBehind(world, p) {
  return doorStation(world.zm?.train) && !p.dead && !p.result && !inTrain(p, world); // 1.8.0 獎勵關卡也是（1.12.0 精英站、終點站的車門也是）
}
