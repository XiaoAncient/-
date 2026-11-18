// 火車模式的搜刮站（0.79，第 4 批）：下車搜，汽笛響了要回到車上。
//   一到站就可以投票選下一站；LOOT_STATION.time 秒之後火車一定會走（還沒投完，從投了的票裡抽一張；沒人投就隨便一站）。
//   剩 whistle 秒汽笛響；決定之後倒數 depart 秒開車；開車的時候不在車上的人被丟在站上（算死掉，下一站在床上醒來）。
//   箱子（月台上、田裡的小屋）：TRAIN_LOOT 這一套（煤袋、一捆木板、子彈、乾淨的布、一點藥、近戰武器）；房主、加入的人照種子擲一樣的
//   殭屍：從地圖邊上走過來（越後面越多）；車外有人就去追他，大家都上車了就去拆窗戶
//   煤袋、一捆木板：走進車廂就放下（全隊的燃料 +1、木板 +2；每一站都算，不只搜刮站）
//   工作台（生活車廂的長桌）：E 打開製作畫面（0.89，sim/traincraft.js）
import { ROUTE, LOOT_STATION, TRAIN_LOOT, TRAIN_AMMO_BY, FOUND_GUNS, CARS, TOP, TRAIN_PROPS, PARTS } from '../data/train.js';
import { FOUND_MELEE, FOUND_AFFIX, TMAT_WEIGHT, TMATS, TMAT_OF_ITEM } from '../data/trainmelee.js';
import { TRAIN_AFFIXES } from '../data/affixes.js';
import { Rng } from './rng.js';
import { makeItem, addItem } from './inventory.js';
import { addContainer, dropToGround } from './containers.js';
import { spawnHordeAt, aliveCount, pickType } from './zombies.js';

// 在不在車上（生活車廂、平車的範圍）
export function inTrain(e) {
  return e.x >= CARS.living.x0 && e.x < CARS.flat.x1 + 1 && e.y >= TOP && e.y < TOP + 6;
}

// 搜刮站的箱子：[x, y, 種類]（0.86：地圖產生的時候決定，mapgen_loot.js）
export function lootBoxes(world) {
  return world.zm?.train?.lootMap?.boxes ?? [];
}

// 工作台的格子（生活車廂的長桌）
const BENCH = TRAIN_PROPS.find((p) => p.kind === 'bench');
export function isBench(x, y) {
  return Boolean(BENCH) && x >= BENCH.x && x < BENCH.x + BENCH.w && y >= BENCH.y && y < BENCH.y + BENCH.h;
}

// 到站的時候（zombies.js 的 trainState）
export function lootState() {
  return { left: LOOT_STATION.time, whistled: false, t: 0, spawnT: 0, horde: false, waiting: 0 };
}

// 活著的人是不是都在車上了（倒地的也要在車上；沒有活著的人：false）
export function allAboard(world) {
  const live = world.players.filter((p) => !p.dead && !p.result);
  return live.length > 0 && live.every((p) => inTrain(p));
}

function weighted(rng, table) {
  let x = rng.float() * table.reduce((s, r) => s + r[1], 0);
  for (const r of table) if ((x -= r[1]) < 0) return r;
  return table[table.length - 1];
}

// 一個箱子裡有什麼
export function rollTrainLoot(world, rng, kind) {
  const def = TRAIN_LOOT[kind] ?? TRAIN_LOOT.crate;
  if (rng.float() < def.empty) return [];
  const n = rng.int(def.count[0], def.count[1]);
  const site = world.zm?.train?.lootMap?.site; // 哪一種搜刮站（村子、工廠…）
  const out = [];
  for (let i = 0; i < n; i++) {
    const k = weighted(rng, def.table)[0];
    if (k === 'ammo') {
      const [id, , [a, b]] = weighted(rng, TRAIN_AMMO_BY[site] ?? TRAIN_AMMO_BY.default); // 0.90 照搜刮站的種類
      const it = makeItem(world, id, 1);
      it.n = rng.int(a, b);
      out.push(it);
    } else if (k === 'melee') out.push(foundMelee(world, rng, FOUND_MELEE[site] ?? FOUND_MELEE.default));
    else if (k === 'mat') {
      const mk = weighted(rng, TMAT_WEIGHT)[0]; // 0.89 材料（釘子、膠帶、鐵管…）
      out.push(makeItem(world, TMATS.find((m) => m.k === mk).item, 1));
    }
    else if (k === 'frag') out.push(makeItem(world, 'throw_frag', 1)); // 0.89 破片手榴彈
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
  if (!T?.loot || !gen?.loot) return;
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
  if (T.phase === 'route' || T.phase === 'depart') {
    L.left = Math.max(0, L.left - dt); // 決定好了、等人上車的時候一樣在倒數
    if (!L.whistled && L.left <= LOOT_STATION.whistle) {
      L.whistled = true;
      world.events.push({ type: 'twhistle' });
    }
    // 0.85 時間到了：屍潮（很難，一直出到開車）
    if (!L.horde && L.left <= 0) {
      L.horde = true;
      L.spawnT = 0;
      zm.round += LOOT_STATION.horde.diff;
      world.events.push({ type: 'thorde' });
    }
  }
  if (L.t < LOOT_STATION.first || (T.phase !== 'route' && T.phase !== 'depart')) return;
  L.spawnT -= dt;
  if (L.spawnT > 0) return;
  const k = Math.min(1, L.t / LOOT_STATION.time);
  const n = world.players.filter((p) => !p.result).length;
  const per = 1 + 0.25 * (Math.max(2, n) - 2);
  L.spawnT = (L.horde ? LOOT_STATION.horde.gap : LOOT_STATION.gap[0] + (LOOT_STATION.gap[1] - LOOT_STATION.gap[0]) * k) / per;
  if (aliveCount(world) < (L.horde ? LOOT_STATION.horde.cap : LOOT_STATION.cap)) spawnLooter(world);
}

// 從地圖邊上出一隻（離每個人 9 格以上），先往最近的窗戶走（看到車外的人就追）
function spawnLooter(world) {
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
  e.noDoors = true; // 0.84 審查：關著的車門擋得住（開著才進得來）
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
  if (!e.horde || e.dead || e.despawn || e.zboss) return;
  if (e.zstate === 'out' || e.zstate === 'tear') {
    const q = world.players.some((p) => standing(p) && !inTrain(p) && Math.hypot(p.x - e.x, p.y - e.y) < 10);
    if (q) Object.assign(e, { zstate: 'in', hunt: true, bite: null, tearT: 0, state: 'idle', goal: null, path: null, prog: { x: e.x, y: e.y, t: world.time } });
  } else if (e.zstate === 'in' && e.hunt && !inTrain(e)) {
    if (!world.players.some((p) => standing(p) && !inTrain(p))) {
      const w = nearestWindow(world, e.x, e.y);
      if (w) Object.assign(e, { zstate: 'out', hunt: false, win: w.i, tearT: 0, climbT: 0, bite: null });
    }
  }
}

// 煤袋、一捆木板：走進車廂就放下（全隊的燃料、木板）
export function trainDeposit(world) {
  const T = world.zm.train;
  for (const p of world.players) {
    if (p.dead || p.result || !inTrain(p)) continue;
    const n = { train_coal: 0, train_planks: 0, train_parts: 0, train_tammo: 0 };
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
    const room = Math.max(0, Math.floor(ROUTE.fuelCap - T.run.fuel));
    const coal = Math.min(n.train_coal, room);
    const keepCoal = n.train_coal - coal;
    if (!coal && !n.train_planks && !n.train_parts && !n.train_tammo && !matN) {
      if (keepCoal && world.time - (p.coalWarn ?? -9) > 8) {
        p.coalWarn = world.time;
        world.events.push({ type: 'notice', id: p.id, text: `煤水車滿了（燃料 ${ROUTE.fuelCap}）：煤袋留在身上，燃料用掉了再放` });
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
    if (keepCoal) world.events.push({ type: 'notice', id: p.id, text: `煤水車滿了（燃料 ${ROUTE.fuelCap}）：還有 ${keepCoal} 袋煤留在身上` });
    T.wood += n.train_planks * 2;
    T.run.wood = T.wood;
    T.run.parts = (T.run.parts ?? 0) + n.train_parts * PARTS.bag; // 0.80 零件、砲塔彈藥箱
    T.run.tammo = (T.run.tammo ?? 0) + n.train_tammo;
    world.events.push({ type: 'tdeposit', id: p.id, fuel: n.train_coal, wood: n.train_planks * 2, parts: n.train_parts * PARTS.bag, tammo: n.train_tammo, mats: matN });
  }
}

// 開車的時候不在車上的人：被丟在站上（net/host.js 的 nextStation、main.js 的 localNextStation）
export function leftBehind(world, p) {
  return Boolean(world.zm?.train?.loot) && !p.dead && !p.result && !inTrain(p);
}
