import { Rng } from './rng.js';
import { cleanAff, allyCount } from '../data/trainfaction.js';
import { boardsAt, B } from './tiles.js';
import { ITEMS, WEAPONS, defaultAmmo } from '../data/items.js';
import { makeItem, addItem } from './inventory.js';
import { dropToGround } from './containers.js';
import { CURSE, TSPIKE, TKINDS, CABDOOR, cleanWinBr, cleanTspec, shellsOn, TSHELL, cleanMod, cleanAim } from '../data/train.js';
import { cleanTraps } from './traintools.js';
import { cleanXTraps, cleanWires } from './traintraps.js';
import { REWARD_STAGE, fuelCap, cleanLups, SWITCH, MYSTERY, FOGZONE, SEGS, segOf, TM, ROUTE, LINES, NODE_NAMES, REWARD, TRAIN_KIT, AMMO_CARD, DRIVE, LOOT_STATION, PARTS, TTURRET, ELITE, END_FIGHT, NIGHT, isNight, MILES, MILE_KINDS, BOILER, DEPOT, boilerMax, CAR_IDS, XCAR, CARS, TOP, layOf, TRAIN_WINDOWS, cleanStart } from '../data/train.js';
import { turretState } from './trainbuild.js';
import { TMAT_KEYS, TMAT_WEIGHT, TMAT_WIN, SEW } from '../data/trainmelee.js';
import { lootTick, inTrain, doorStation } from './trainloot.js';
import { eventChoice, optionOk, startBonusVote, eventDef } from './trainevent.js';
import { passOut, cleanPass, fuelMul } from './trainpass.js';
import { PASS, PASS_TYPES } from '../data/trainpass.js';
import { storeOut, attachCar } from './traincars.js';
import { locoId, locoOf, FOG, fogLv, cleanFog, fogMiles, talentStats, cleanBps } from '../data/trainmeta.js';

// 火車模式的一趟旅程（0.77，第 2 批）：路線圖、現在在哪一站、霧、燃料、木板，每一站之間要帶著走的東西。
//   run（一趟旅程，可以送給加入的人的部分）：{ seed, seg, col, node, path, mist, fuel, wood, station }
//     col：第幾欄（0 起點）　node：那一欄的第幾站　path：每一欄走過哪一站　mist：霧在第幾欄（col - mist 是還差幾站）
//     station：這是第幾站（0 起點）
//   每一站是一個新的世界（createWorld 的 opts.run）；房主（net/host.js 的 nextStation）、單人測試（main.js）在站和站之間換世界。
//   一站的流程（zm.train.phase）：fight 打屍群 → route 投票選下一站 → depart 倒數 → 換世界
//     休息站：rest 投票（休息回五成／睡覺回滿、霧追近）→ route；補給站：到站就拿燃料、木板 → route
//   投票：要等每個人（連著的、活著或死了的）都投了才會動；一樣就照走，不一樣就從大家的票裡抽一張
//   0.78 開車：倒數完先換到「開車」的世界（run.drive = { to 開去哪一站, cost 這段路中速燒幾燃料, gear 檔位 }，phase drive），
//     開到了再換到下一站的世界。燃料在開車的時候照檔位慢慢燒（可以有小數），燒完了只能慢慢開（霧多追近）。見 sim/traindrive.js

export function newRun(seed, loco = 'steam') {
  // 0.80：parts 零件、tammo 砲塔彈藥箱、turret 平車上的砲塔（{ lv, hp, ammo }；還沒蓋：null）
  // 0.89：mats 全隊的材料庫（{ nail: 2, … }，見 data/trainmelee.js）
  const run = { seed: seed >>> 0, seg: 1, col: 0, node: 0, path: [0], mist: -ROUTE.startGap, fuel: ROUTE.fuel, wood: TM.wood, station: 0, parts: PARTS.start, tammo: 0, shells: 0, steel: 0, turret: null, mats: {}, boiler: BOILER.hp, boilerUp: 0, winLv: [], loco: locoId(loco) }; // 0.96 boiler：鍋爐的血量；0.97 機廠：鍋爐加固了幾次、每一扇窗戶升到第幾級；1.1.0 loco：車頭
  run.boiler = boilerMax(run);
  return run;
}

// 1.4.0 打倒這一段的 Boss（不是最後一段）：換到下一段的路線圖，這一站就是下一段的起點（霧重新在後面）
export function nextSeg(world) {
  const T = world.zm.train;
  const r = T.run;
  if ((r.seg ?? 1) >= SEGS) return false;
  r.seg = (r.seg ?? 1) + 1;
  r.col = 0;
  r.node = 0;
  r.path = [0];
  r.mist = -ROUTE.startGap + (fogLv(r) >= 2 ? FOG.mist : 0); // 1.7.1 審查：霧濃度 2 級起照樣近一站
  T.misty = false; // 霧重新在後面：這一站不算在霧裡了（加入的人也是這樣算）
  if (T.station) T.station = { ...T.station, misty: false };
  world.events.push({ type: 'tseg', seg: r.seg });
  return true;
}

// 1.3.0 出發的時候（房長在大廳選、花房長的里程）：加掛一節（一開始就掛著）或升級一節（那一節的窗戶都變鐵網）。
//   改的是旅程（還沒蓋世界：加掛的車廂要照它蓋）；run.start 記下來（右上角、結算寫）
export function startRun(run, opt) {
  const o = cleanStart(opt);
  if (!o || (run.station ?? 0) !== 0) return run;
  if (o.k === 'add') attachCar(run, o.id);
  else {
    const wl = Array.isArray(run.winLv) ? run.winLv : (run.winLv = []);
    TRAIN_WINDOWS.forEach((w, i) => {
      if (w.car === o.id) wl[i] = Math.max(1, wl[i] ?? 0);
    });
    for (let i = 0; i < wl.length; i++) wl[i] ??= 0;
  }
  run.start = o;
  return run;
}

// 1.2.0 這一趟的霧濃度（房長在大廳選的；開始的時候、第一站）：霧近一站、零件、燃料少一點（照之前的等級補回來再扣：叫兩次也一樣）、第一站的屍群
export function setFog(world, n) {
  const T = world.zm?.train;
  if (!T || (T.run.station ?? 0) !== 0 || T.run.drive) return false;
  const was = fogLv(T.run);
  const lv = cleanFog(n);
  const at = (k, l) => (l >= k ? 1 : 0);
  T.run.mist += FOG.mist * (at(2, lv) - at(2, was));
  T.run.parts = Math.max(0, (T.run.parts ?? 0) - FOG.parts * (at(4, lv) - at(4, was)));
  T.run.fuel = Math.max(0, T.run.fuel - FOG.fuel * (at(6, lv) - at(6, was)));
  T.run.fog = lv;
  if (T.fight) Object.assign(T.fight, fightOf(T.run)); // 第一站的屍群（殭屍多一成、強一級）
  T.misty = T.run.mist >= T.run.col;
  return true;
}

// 1.43.0 這一趟蓋得了的藍圖（房長解鎖的；開始的時候、第一站）
export function setBps(world, bps) {
  const T = world.zm?.train;
  if (!T || (T.run.station ?? 0) !== 0 || T.run.drive) return false;
  T.run.bps = cleanBps(bps);
  return true;
}

// 1.1.0 這一趟開哪一個車頭（房長在大廳選的；開始的時候、第一站）：鍋爐的血量照車頭算
export function setLoco(world, id) {
  const T = world.zm?.train;
  if (!T || (T.run.station ?? 0) !== 0 || T.run.drive) return false;
  T.run.loco = locoId(id);
  T.run.boiler = boilerMax(T.run);
  return true;
}

// 這一站的世界用的種子
export function stationSeed(run) {
  return (Math.imul(run.seed ^ 0x9e3779b9, 31) + run.station * 104729 + run.col * 7919 + run.node * 131 + (run.drive ? 977 + run.drive.to * 53 : 0)) >>> 0 || 1;
}

// 開車的那一段（0.78）：路有多長（格）、殭屍的強度、每開幾格出一隻（2 個人）
//   0.78.1 開往屍潮的站：只能慢慢開、路比較長、殭屍比較密比較強（DRIVE.horde）
export function driveOf(run) {
  const cost = run.drive?.cost ?? 1;
  const base = 2 + Math.floor(Math.max(0, run.col) / 3);
  const horde = routeMap(run.seed, run.seg).cols[run.col + 1]?.[run.drive?.to]?.type === 'horde';
  const H = horde ? DRIVE.horde : null;
  return {
    horde, dist: Math.round(cost * DRIVE.perCost * (H?.dist ?? 1)), diff: base + 1 + (H?.diff ?? 0) + (fogLv(run) >= 7 ? FOG.diff : 0) + segOf(run).diff, // 1.2.0 霧濃度 7 級起再強一級；1.4.0 第二、三段更強
    gap: DRIVE.gap * Math.max(0.6, 1 - DRIVE.gapCol * run.col) * (H?.gap ?? 1), cap: H?.cap ?? DRIVE.cap,
  };
}

const routeCache = new Map(); // 最多留 16 張（伺服器開很久也不會越來越多）

// 這一段的路線圖：cols[欄] = [{ type, y（0～1 上下的位置）, name }]，links[欄][第幾站] = [[下一欄第幾站, 燃料], ...]
// 照種子算（房主、加入的人算出來一樣）；連線不會交叉、每一站都走得到也走得出去
export function routeMap(seed, seg = 1) {
  const key = `${seed}:${seg}`;
  if (routeCache.has(key)) return routeCache.get(key);
  const rng = new Rng((Math.imul(seed >>> 0, 7) + seg * 7919 + 4111) >>> 0);
  const C = ROUTE.cols;
  const line = LINES[(seg - 1) % LINES.length];
  const cols = [[{ type: 'start', y: 0.5 }]];
  for (let c = 1; c < C - 1; c++) {
    const n = c === C - 2 ? 2 : rng.int(2, 4);
    cols.push(Array.from({ length: n }, (_, i) => ({ type: null, y: Math.min(0.94, Math.max(0.06, (i + 0.5) / n + rng.range(-0.05, 0.05))) })));
  }
  cols.push([{ type: 'end', y: 0.5 }]);
  // 連線：第 i 站接到下一欄位置最接近的那一站（照順序，不會交叉）；沒人接到的補上；有時候多接一條
  const links = [];
  for (let c = 0; c < C - 1; c++) {
    const a = cols[c].length;
    const b = cols[c + 1].length;
    const base = Array.from({ length: a }, (_, i) => Math.round((a === 1 ? 0.5 : i / (a - 1)) * (b - 1)));
    const out = base.map((j) => new Set([j]));
    for (let j = 0; j < b; j++) {
      if (out.some((s) => s.has(j))) continue;
      let i = -1;
      for (let k = 0; k < a; k++) if (base[k] < j) i = k;
      out[Math.max(0, i)].add(j);
    }
    for (let i = 0; i < a; i++) {
      const max = Math.max(...out[i]);
      const nextMin = i + 1 < a ? Math.min(...out[i + 1]) : Infinity;
      if (max + 1 < b && max + 1 <= nextMin && rng.float() < 0.35) out[i].add(max + 1);
    }
    links.push(out.map((s) => [...s].sort((x, y) => x - y).map((j) => [j, rng.float() < 0.3 ? 2 : 1])));
  }
  // 1.5.0 未知 ？？ 6%、霧區 4%（戰鬥、屍潮、搜刮、商人、事件少一點）
  // 種類：第 1 欄都是戰鬥；終點前一欄是休息、補給；其他的：戰鬥 30%、精英 6%（第 3 欄開始）、屍潮 10%、搜刮 12%、商人 7%、事件 12%（屍潮、搜刮、商人、事件第 2 欄開始才有，
  //   第 1 欄是戰鬥、補給）、補給 11%、休息 12%（上一欄有休息就不放休息）
  for (let c = 1; c < C - 1; c++) {
    const prevRest = cols[c - 1].some((n) => n.type === 'rest');
    for (const n of cols[c]) {
      if (c === 1) n.type = 'fight';
      else if (c === C - 2) n.type = null;
      else {
        const r = rng.float();
        n.type = r < 0.26 ? 'fight' : r < 0.32 ? (c >= 3 ? 'elite' : 'fight') : r < 0.4 ? (c >= 2 ? 'horde' : 'fight') : r < 0.45 ? (c >= 2 ? 'loot' : 'supply') : r < 0.51 ? (c >= 3 ? 'wreck' : c >= 2 ? 'loot' : 'supply') : r < 0.57 ? (c >= 2 ? 'trade' : 'supply') : r < 0.66 ? (c >= 2 ? 'event' : 'fight') : r < 0.72 ? (c >= 2 ? 'mystery' : 'fight') : r < 0.76 ? (c >= 3 ? 'fogzone' : 'fight') : r < 0.89 || prevRest ? 'supply' : 'rest'; // 1.5.0 未知 6%（第 2 欄開始）、霧區 4%（第 3 欄開始）；1.17.0 使用者：中間不再有機廠（原本的 9% 還給補給，0.97 就是從補給分出來的）
      }
    }
    if (c === C - 2) {
      const flip = rng.float() < 0.5;
      cols[c][0].type = flip ? 'rest' : 'supply';
      cols[c][1].type = flip ? 'supply' : 'rest';
    }
  }
  // 1.17.0 使用者：機廠改成終點前一欄（休息、補給）順便有（stationOf 的 depot），中間不再放（1.3.0 的「每一張地圖一定有一個機廠」拿掉）
  // 站名：起點、終點固定，中間的從這一段的站名裡挑（不重複）
  const names = [...line.names];
  for (let i = names.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [names[i], names[j]] = [names[j], names[i]];
  }
  let k = 0;
  for (let c = 0; c < C; c++) for (const n of cols[c]) n.name = n.type === 'start' ? line.start : n.type === 'end' ? line.end : names[k++ % names.length];
  const out = { cols, links, line: line.name };
  if (routeCache.size >= 16) routeCache.delete(routeCache.keys().next().value);
  routeCache.set(key, out);
  return out;
}

// 現在這一站（路線圖上的節點）
export function stationOf(run) {
  const m = routeMap(run.seed, run.seg);
  const n = m.cols[run.col]?.[run.node] ?? m.cols[0][0];
  // 1.5.0 未知 ？？：照這一站的種子決定（開車的那一段也一樣：不算 drive）；霧區：一定在霧裡的車站
  const { type, reward } = resolveNode(n.type, stationSeed({ seed: run.seed, station: run.station, col: run.col, node: run.node }));
  return { ...n, type, reward, raw: n.type, mystery: n.type === 'mystery', fogzone: n.type === 'fogzone', wreck: n.type === 'wreck', col: run.col, node: run.node, depot: type === 'depot' || run.col === ROUTE.cols - 2, // 1.17.0 終點前一欄（休息、補給）順便有機廠
    misty: run.mist >= run.col || n.type === 'fogzone', night: isNight(run.col, type, fogLv(run)) }; // 0.84 夜晚（1.2.0 霧濃度 9 級起比較多）
}

// 1.8.0 路線圖上的種類 → 真的是什麼（未知照種子開；霧區是車站；獎勵關卡開到「藏著的機廠」就是機廠）。reward：獎勵關卡給哪一種
export function resolveNode(raw, seed) {
  if (raw === 'fogzone') return { type: 'fight', reward: null };
  if (raw === 'wreck') return { type: 'loot', reward: null }; // 1.29.0 殘骸：照搜刮站的規則（地圖是出軌的列車）
  if (raw !== 'mystery') return { type: raw, reward: null };
  const t = mysteryOf(seed);
  if (t !== 'reward') return { type: t, reward: null };
  const k = rewardKindOf(seed);
  return { type: 'reward', reward: k }; // 1.17.0 拿掉「藏著的機廠」
}
export function rewardKindOf(seed) {
  const rng = new Rng(((seed >>> 0) + 7349) >>> 0);
  let x = rng.float() * REWARD_STAGE.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of REWARD_STAGE) if ((x -= w) < 0) return k;
  return REWARD_STAGE[0][0];
}

// 1.5.0 未知 ？？ 是什麼（照這一站的種子；瞭望車廂偵察也用這個）
export function mysteryOf(seed) {
  const rng = new Rng(((seed >>> 0) + 7331) >>> 0);
  let x = rng.float() * MYSTERY.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of MYSTERY) if ((x -= w) < 0) return k;
  return MYSTERY[0][0];
}

// 從這一站可以去哪幾站：[{ node, cost, type, name }]
// 1.6.0 轉轍器：連過去的站旁邊的站（沒連過去的）也可以選，要付 sw 個零件（連過去的排在前面）
export function nextChoices(run) {
  const m = routeMap(run.seed, run.seg);
  const links = m.links[run.col]?.[run.node] ?? [];
  const col = m.cols[run.col + 1] ?? [];
  const out = links.map(([node, cost]) => ({ node, cost, type: col[node].type, name: col[node].name }));
  const near = new Set(links.flatMap(([j]) => [j - 1, j + 1]));
  col.forEach((n, node) => {
    if (near.has(node) && !links.some(([j]) => j === node)) out.push({ node, cost: SWITCH.cost, type: n.type, name: n.name, sw: run.dispatch ? Math.ceil(SWITCH.parts * PASS.dispatch) : SWITCH.parts }); // 1.38.0 調度員在車上：便宜一半
  });
  return out;
}

// 打屍群的站：幾波、每一波的強度（殭屍模式第幾回合的生命、速度）、每一波幾隻（2 個人的數字）
//   越後面越強；被霧追上的站多 3 成、強一級
//   1.12.0 使用者：一開始的站一波（三波的殭屍一次來）；終點站兩波（總數不變，END_FIGHT）；精英站照舊三波
export function fightOf(run) {
  const st = stationOf(run);
  const end = st.type === 'end';
  const start = st.type === 'start';
  const base = 2 + Math.floor(Math.max(0, run.col - 1) / 3);
  const extra = (st.misty ? ROUTE.misty.diff : 0) + (fogLv(run) >= 7 ? FOG.diff : 0) + segOf(run).diff; // 1.2.0 霧濃度 7 級起：再強一級；1.4.0 第二、三段更強
  const arrive = st.type === 'fight'; // 0.92 車站：進站的聲音引來一波（清完下車搜）
  const diff = (end ? END_FIGHT.diff.map((d) => base + d) : arrive || start ? [base + 1] : [base, base + 1, base + 2]).map((d) => d + extra);
  const mul = (1 + 0.04 * Math.max(0, run.col - 1)) * (st.misty ? ROUTE.misty.count : 1) * (st.night ? NIGHT.count : 1) * (fogLv(run) >= 1 ? FOG.count : 1) * segOf(run).count; // 0.84 晚上多兩成；1.2.0 霧濃度 1 級起多一成；1.4.0 第二段 ×1.4、第三段 ×1.8
  const count = (end ? END_FIGHT.count : arrive ? [TM.arrive * (locoOf(run).arrive ?? 1)] : start ? [TM.start] : TM.count).map((n) => Math.max(1, Math.round(n * mul))); // 1.1.0 柴油車頭不冒煙：車站引來的少一點
  return { waves: diff.length, diff, count };
}

// 送給加入的人的旅程（不含每個人的東西）：檢查過的數字
export function cleanRun(r) {
  if (!r || typeof r !== 'object') return null;
  const int = (v, lo, hi, d) => (Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const seed = Number.isInteger(r.seed) && r.seed >= 0 ? r.seed >>> 0 : 1;
  const col = int(r.col, 0, ROUTE.cols - 1, 0);
  const seg = Number.isInteger(r.seg) ? Math.max(1, Math.min(SEGS, r.seg)) : 1; // 1.4.0 第幾段
  const m = routeMap(seed, seg);
  const node = int(r.node, 0, m.cols[col].length - 1, 0);
  const path = Array.isArray(r.path) ? r.path.slice(0, ROUTE.cols).map((v, c) => int(v, 0, (m.cols[c]?.length ?? 1) - 1, 0)) : [0];
  const fuel = Number.isFinite(r.fuel) ? Math.round(Math.max(0, Math.min(999, r.fuel)) * 10) / 10 : 0; // 0.78：開車的時候慢慢燒，有小數
  const out = {
    seed, seg, col, node, path: path.length ? path : [0],
    mist: int(r.mist, -20, ROUTE.cols, col - ROUTE.startGap), fuel, wood: int(r.wood, 0, 9999, 0), station: int(r.station, 0, 999, 0),
    parts: int(r.parts, 0, 99999, 0), tammo: int(r.tammo, 0, 999, 0), shells: int(r.shells, 0, 999, 0), steel: int(r.steel, 0, 999, 0), turret: null, // 1.25.0 鐵板；1.44.0 砲彈箱
    evs: Array.isArray(r.evs) ? r.evs.filter((v) => Number.isInteger(v) && v >= 0 && v < 64).slice(0, 32) : [], // 0.82 這一趟遇過的事件
  };
  // 0.89 全隊的材料庫
  out.mats = cleanMats(r.mats);
  out.pass = cleanPass(r.pass); // 0.94 車上的乘客
  out.loco = locoId(r.loco); // 1.1.0 車頭（鍋爐的上限照它算：要在 boiler 前面）
  out.fog = cleanFog(r.fog); // 1.2.0 霧濃度
  out.lups = cleanLups(r.lups); // 1.7.0 車頭升級
  out.start = cleanStart(r.start); // 1.3.0 出發的時候加掛、升級了什麼
  out.bless = r.bless === true; // 1.20.0 霧之教團
  out.cult = Number.isInteger(r.cult) && r.cult >= 0 ? Math.min(999, r.cult) : -1;
  out.curse = int(r.curse, 0, 9, 0); // 1.23.0
  out.boilerUp = int(r.boilerUp, 0, DEPOT.boiler.max + DEPOT.boiler.more, 0); // 1.34.0 第三段多兩次 // 0.97 機廠：鍋爐加固了幾次
  out.winLv = Array.isArray(r.winLv) ? r.winLv.slice(0, 24).map((v) => int(v, 0, DEPOT.win.tear.length - 1, 0)) : [];
  out.winX = Array.isArray(r.winX) ? r.winX.slice(0, 24).map((v) => (v === 1 ? 1 : 0)) : []; // 1.32.0 窗戶的最後一級（哪幾扇升過了）
  out.winBr = cleanWinBr(r.winBr); // 1.32.0 選了哪一種（整列火車都一樣）
  out.aff = cleanAff(r.aff); // 1.37.0 陣營的好感度
  out.tspec = cleanTspec(r.tspec); // 1.33.0 砲塔 Lv5 的專精 // 每一扇窗戶升到第幾級
  out.bps = cleanBps(r.bps); // 1.43.0 這一趟蓋得了的藍圖（房長解鎖的）
  out.spikes = Array.isArray(r.spikes) ? r.spikes.slice(0, 24).map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(TSPIKE.hp, Math.round(v))) : 0)) : []; // 1.27.0 每一扇窗外的尖刺護欄還剩多少
  out.cabDoor = Number.isFinite(r.cabDoor) ? Math.max(0, Math.min(CABDOOR.hp, Math.round(r.cabDoor))) : 0; // 1.31.5 鍋爐房前面的安全門還剩多少（0：沒有）
  out.boiler = Number.isFinite(r.boiler) ? Math.max(0, Math.min(boilerMax(out), Math.round(r.boiler))) : boilerMax(out); // 0.96 鍋爐
  out.cars = cleanCars(r.cars); // 0.98 加掛的車廂
  out.ntraps = cleanTraps(r.ntraps, out.cars); // 1.32.1 車上的釘板陷阱
  out.xtraps = cleanXTraps(r.xtraps, out.cars); // 1.48.0 車上的拒馬、詭雷、油桶
  out.wires = cleanWires(r.wires); // 1.48.0 窗外的通電鐵網
  out.beds = Array.isArray(r.beds) ? r.beds.filter((s) => typeof s === 'string').slice(0, 8).map((s) => s.slice(0, 24)) : []; // 0.99 醫療床躺過的人
  out.racks = Array.isArray(r.racks) ? r.racks.filter((s) => typeof s === 'string').slice(0, 8).map((s) => s.slice(0, 24)) : []; // 1.32.0 彈藥架拿過的人
  const t2 = r.turret2; // 0.99 裝甲車廂的砲塔
  out.tx = (Array.isArray(r.tx) ? r.tx.slice(0, 3) : []).map((t) => (t && typeof t === 'object' ? { lv: int(t.lv, 1, 5, 1), hp: Number.isFinite(t.hp) ? Math.max(0, Math.min(1e5, t.hp)) : 0, ammo: int(t.ammo, 0, TTURRET.cap, 0), ...(t.off === true ? { off: true } : {}), ...turretKind(t) } : null)); // 1.34.0 平車擴充的兩座
  out.turret2 = t2 && typeof t2 === 'object' ? { lv: int(t2.lv, 1, 5, 1), hp: Number.isFinite(t2.hp) ? Math.max(0, Math.min(1e5, t2.hp)) : 0, ammo: int(t2.ammo, 0, TTURRET.cap, 0), ...(t2.off === true ? { off: true } : {}), ...turretKind(t2) } : null; // 1.12.0 off：關掉了
  // 0.88.2 窗戶上還有幾片木板（跟著火車走；每一格 0～6）
  if (Array.isArray(r.boards)) out.boards = r.boards.slice(0, 64).map((v) => int(v, 0, 6, 6));
  // 0.80 平車上的砲塔
  const t = r.turret;
  if (t && typeof t === 'object') out.turret = { lv: int(t.lv, 1, 5, 1), hp: Number.isFinite(t.hp) ? Math.max(0, Math.min(1e5, t.hp)) : 0, ammo: int(t.ammo, 0, TTURRET.cap, 0), ...(t.off === true ? { off: true } : {}), ...turretKind(t) };
  // 0.78 開車的那一段：開去下一欄的第幾站（要是這一站接得到的；不然當成第一個）
  const d = r.drive;
  if (d && typeof d === 'object' && col < ROUTE.cols - 1) {
    const ch = nextChoices(out); // 1.6.0 轉轍器的也算
    const hit = ch.find((o) => o.node === d.to) ?? ch[0];
    if (hit) out.drive = { to: hit.node, cost: hit.cost, gear: int(d.gear, 0, DRIVE.gears.length - 1, DRIVE.start) };
  }
  return out;
}

// 0.98 加掛的車廂：認得的、不重複、最多 XCAR.max 節
export function cleanCars(v) {
  return Array.isArray(v) ? [...new Set(v.filter((t) => CAR_IDS.includes(t)))].slice(0, XCAR.max) : [];
}

// 0.89 材料庫：只留認得的材料、0～999 的整數
export function cleanMats(m) {
  const out = {};
  if (!m || typeof m !== 'object') return out;
  for (const k of TMAT_KEYS) if (Number.isInteger(m[k]) && m[k] > 0) out[k] = Math.min(999, m[k]);
  return out;
}

// 1.27.1 審查：cleanRun 留著砲塔的種類、火焰塔的燃料（之前丟掉了：加入的人第一個畫面是機槍塔）
function turretKind(t) {
  const extra = { ...(cleanMod(t.mod) ? { mod: cleanMod(t.mod) } : {}), ...(cleanAim(t.aim) !== 'auto' ? { aim: cleanAim(t.aim) } : {}) }; // 1.46.0 改裝、攻擊目標
  const kind = TKINDS.includes(t.kind) && t.kind !== 'mg' ? t.kind : null;
  if (!kind) return extra;
  return { kind, ...extra, ...(kind === 'flame' && Number.isFinite(t.fuel) ? { fuel: Math.max(0, Math.min(999, Math.round(t.fuel * 10) / 10)) } : {}) };
}

export function publicRun(run) {
  const { seed, seg, col, node, path, mist, fuel, wood, station } = run;
  return {
    seed, seg, col, node, path: [...path], mist, fuel: Math.round(fuel * 10) / 10, wood, station, parts: run.parts ?? 0, tammo: run.tammo ?? 0, shells: run.shells ?? 0, steel: run.steel ?? 0, evs: [...(run.evs ?? [])],
    turret: run.turret ? { ...run.turret } : null, mats: { ...(run.mats ?? {}) }, ...(run.drive ? { drive: { ...run.drive } } : {}), ...(run.boards ? { boards: [...run.boards] } : {}),
    pass: (run.pass ?? []).map((r) => ({ ...r })), // 0.94 車上的乘客
    boiler: run.boiler ?? BOILER.hp, // 0.96 鍋爐的血量
    boilerUp: run.boilerUp ?? 0, winLv: [...(run.winLv ?? [])], // 0.97 機廠升級的
    winX: [...(run.winX ?? [])], winBr: run.winBr ?? null, // 1.32.0 窗戶的最後一級
    tspec: run.tspec ?? null, // 1.33.0 砲塔 Lv5 的專精
    bps: cleanBps(run.bps), // 1.43.0 這一趟蓋得了的藍圖（房長解鎖的）
    aff: cleanAff(run.aff), // 1.37.0 陣營的好感度
    spikes: [...(run.spikes ?? [])], // 1.27.0 尖刺護欄
    cabDoor: run.cabDoor ?? 0, // 1.31.5 鍋爐房前面的安全門（1.32.1：之前忘了帶到下一站，換站就不見了）
    ntraps: cleanTraps(run.ntraps, run.cars), // 1.32.1 車上的釘板陷阱（車外的留在這一站）
    xtraps: cleanXTraps(run.xtraps, run.cars), wires: cleanWires(run.wires), // 1.48.0 拒馬、詭雷、油桶（車上的）、通電鐵網
    cars: [...(run.cars ?? [])], // 0.98 加掛的車廂（置物櫃裡的東西不送：storeOut 另外帶）
    beds: [...(run.beds ?? [])], // 0.99 醫療床：這一站躺過的人（名字）
    racks: [...(run.racks ?? [])], // 1.32.0 彈藥架：這一站拿過的人（名字）
    turret2: run.turret2 ? { ...run.turret2 } : null, // 0.99 裝甲車廂的砲塔
    tx: (run.tx ?? []).slice(0, 3).map((t) => (t ? { ...t } : null)), // 1.34.0 平車擴充的兩座（1.46.0 第 3 個：車頭前面的）
    loco: locoId(run.loco), // 1.1.0 車頭
    fog: fogLv(run), // 1.2.0 霧濃度
    lups: [...(run.lups ?? [])], // 1.7.0 車頭升級
    start: run.start ? { ...run.start } : null, // 1.3.0 出發的時候加掛、升級了什麼
    bless: run.bless === true, cult: Number.isInteger(run.cult) ? run.cult : -1, // 1.20.0 霧之教團：霧的祝福、第幾站以後來報復（-1：沒有）
    curse: Number.isInteger(run.curse) ? run.curse : 0, // 1.23.0 霧之母的詛咒：還有幾站
  };
}

// ---------- 每個人的狀態（照名字；換站、離開又回來都用這個） ----------

// 這個人現在的樣子（死了、倒地的時候離開都算死了）。
// 倒地時「最後一搏」借來的手槍、子彈不算（還原成原本的副武器）
export function personOf(p) {
  const L = p.lastStand;
  const weapons = L ? [p.weapons[0], L.item ?? null, ...p.weapons.slice(2)] : p.weapons;
  const inv = L ? p.inv.filter((it) => it.uid !== L.ammo) : p.inv;
  return {
    dead: Boolean(p.dead || p.downed), hp: p.hp, weapons, melee: p.melee, armor: p.armor, helmet: p.helmet, backpack: p.backpack,
    inv, secure: p.secure ?? [], zkills: p.zkills ?? 0, bleeding: Boolean(p.bleeding), fracture: p.fracture ?? null, lastGun: p.lastGun ?? null, sewn: p.sewn ?? 0, // 1.9.0 縫過幾次口袋
    bleedLeft: p.bleeding && Number.isFinite(p.bleedLeft) ? p.bleedLeft : null, // 1.13.2 流血還剩幾秒（回來接著算）
  };
}

// 火車模式的名字不能重複（換站、離開又回來都照名字）：一樣的話後面加數字
export function uniqueName(world, name) {
  const used = new Set(world.players.map((p) => p.name));
  if (!used.has(name)) return name;
  for (let k = 2; k < 100; k++) {
    const n = `${String(name).slice(0, 10)}${k}`;
    if (!used.has(n)) return n;
  }
  return name;
}

// 照記下來的樣子還原（東西的編號重新給：每一站是新的世界，編號從頭算）。wake：換站了，死掉的人在床上醒來（兩成生命）
// wake：死掉的人醒來（換到下一站；g.wake 是 false 的話不醒：開車的路上還是死的）
export function applyPerson(world, p, g, wake = false) {
  if (g.wake === false) wake = false;
  const items = [...g.weapons, g.melee, g.armor, g.helmet, g.backpack, ...g.inv, ...(g.secure ?? [])].filter(Boolean);
  for (const it of items) it.uid = world.nextUid++;
  Object.assign(p, { weapons: g.weapons, melee: g.melee, armor: g.armor, helmet: g.helmet, backpack: g.backpack, inv: g.inv, secure: g.secure ?? [], zkills: g.zkills, bleeding: g.bleeding, fracture: g.fracture, lastGun: g.lastGun ?? null });
  p.slot = p.weapons[0] ? 0 : p.weapons[1] ? 1 : p.melee ? 2 : 0;
  // 1.9.0 縫過的口袋（天賦的格子照 applyTalents 算過的）
  p.sewn = Number.isInteger(g.sewn) ? Math.max(0, Math.min(SEW.max, g.sewn)) : 0;
  p.pocketBonus = talentStats(p.tal).slots + p.sewn * SEW.slots;
  if (g.dead && !wake) Object.assign(p, { hp: 0, dead: true, deathTime: world.time, deathAngle: p.angle });
  else if (g.dead) Object.assign(p, { hp: Math.max(1, Math.round(p.maxHp * TM.reviveHp)), bleeding: false });
  else p.hp = Math.max(1, Math.min(p.maxHp, g.hp));
  // 1.13.2 流血接著剩下的秒數（沒記下來的：combat.js 的 bleedTick 重新算 5 秒）
  const left = p.bleeding && Number.isFinite(g.bleedLeft) ? Math.max(0, Math.min(TM.bleed.secs, g.bleedLeft)) : null;
  Object.assign(p, { bleedUntil: left === null ? null : world.time + left, bleedLeft: left });
}

// ---------- 一站的流程（zombies.js 的 tick 在 phase 不是 fight 的時候叫這裡） ----------

const PHASES = ['fight', 'route', 'rest', 'depart', 'done', 'supply', 'drive', 'horde', 'event', 'depot']; // 連線送的是第幾個（新的加在後面）
export { PHASES as TRAIN_PHASES };

function voters(world) {
  return world.players.filter((p) => !p.result);
}

// 投票：c 是選項（路線：下一欄第幾站；休息站：0 休息、1 睡覺）
export function trainVote(world, id, c) {
  const T = world.zm?.train;
  const dev = T?.phase === 'drive' && T.drive?.evOpen === true; // 1.11.0 開車途中的事件
  if (!T || world.zm.over || (T.phase !== 'route' && T.phase !== 'rest' && T.phase !== 'event' && !dev)) return false;
  const p = world.players.find((q) => q.id === id && !q.result);
  if (!p || !Number.isInteger(c)) return false;
  if (T.phase === 'route' && T.loot && !T.loot.voteOpen) return false; // 0.93.3 車站、搜刮站：先下車搜，大家都回到車上才能投
  // 0.82 事件：選得了的選項（零件不夠的不能選）
  const ok = dev ? c === 0 || c === 1 : T.phase === 'route' ? nextChoices(T.run).some((o) => o.node === c && (!o.sw || (T.run.parts ?? 0) >= o.sw)) : T.phase === 'event' ? optionOk(T, c) : c === 0 || c === 1; // 1.6.0 轉轍器：零件要夠
  if (!ok) return false;
  T.votes[id] = c;
  return true;
}

// 每一步：大家都投了就決定；開車倒數
export function trainPhaseTick(world, dt) {
  const T = world.zm.train;
  if (!T.drive && !T.depotIn && T.station?.depot && T.station.type !== 'depot') {
    T.depotIn = true; // 1.17.0 終點前一站（休息、補給）的機廠：到站鍋爐修好、窗戶的木板補滿（跟機廠一樣）
    depotArrive(world);
  }
  if (T.phase === 'depart' || T.phase === 'done') autoPick(world); // 開車倒數時才回來的人：沒得選了，直接拿子彈（拿過的不會再拿）
  if (T.phase === 'supply') {
    stationSupply(world); // 補給站：到站就拿（只有房主、單人跑這裡；加入的人看房主送來的數字）
    T.phase = 'route';
    return;
  }
  if (T.phase === 'depot') {
    depotArrive(world); // 0.97 機廠：鍋爐修好、木板補滿；窗戶、鍋爐按 E 升級（zombies.js 的 zombieUse）
    T.phase = 'route';
    return;
  }
  if (T.phase === 'horde') {
    stationWin(world); // 0.78.1 撐過屍潮了：跟守住一站一樣選獎勵（到站的時候死掉的人已經醒了）
    T.phase = 'route';
    return;
  }
  if (T.loot) lootTick(world, dt); // 0.79 搜刮站：倒數、汽笛、殭屍（開車倒數的時候也一樣出）
  if (T.phase === 'depart') {
    // 0.85 搜刮站：活著的人都上車了才倒數（有人在車外就一直等；車外的人死了就開）
    if (doorStation(T)) { // 1.8.0 獎勵關卡也是：下了車的人都回來才開（1.12.0 精英站、終點站的車門也是）
      const out = world.players.filter((p) => !p.dead && !p.result && !inTrain(p, world)).length;
      if (out > 0) {
        if (T.loot) T.loot.waiting = out;
        T.timer = LOOT_STATION.depart * (locoOf(T.run).depart ?? 1);
        return;
      }
      if (T.loot) T.loot.waiting = 0;
    }
    T.timer = Math.max(0, T.timer - dt);
    if (T.timer <= 0) {
      T.phase = 'done';
      T.swap = true; // 房主、單人測試看到這個就換到下一站
    }
    return;
  }
  if (T.phase !== 'route' && T.phase !== 'rest' && T.phase !== 'event') return;
  if (T.phase === 'route') syncRewards(world);
  const vs = voters(world);
  // 0.79 搜刮站：時間到了火車一定會走（還沒投完：從投了的票裡抽一張；沒人投就隨便一站）
  const forced = T.phase === 'route' && T.loot && T.loot.left <= 0;
  if (!forced && (!vs.length || !vs.every((p) => Number.isInteger(T.votes[p.id])))) return;
  let picks = vs.map((p) => T.votes[p.id]).filter((c) => Number.isInteger(c));
  if (!picks.length) {
    const ch = T.phase === 'route' ? nextChoices(T.run).filter((o) => !o.sw) : nextChoices(T.run); // 1.7.1 審查：沒人投的時候不會自己花零件走轉轍器
    if (!ch.length) return;
    picks = [ch[world.zm.rng.int(0, ch.length - 1)].node];
  }
  let fell = false;
  if (T.phase === 'event') {
    // 1.20.1 審查：投完之後零件變少了（投票的時候還夠）：買不起的票不算；1.23.1 審查：都買不起就選不用付的（不算大家都選）
    const ok = picks.filter((v) => optionOk(T, v));
    if (ok.length) picks = ok;
    else {
      const opts = eventDef(T)?.opts ?? [];
      const free = opts.findIndex((o) => !o.req);
      const i = free >= 0 ? free : opts.findIndex((_, j) => optionOk(T, j));
      picks = [i >= 0 ? i : picks[0]];
      fell = true;
    }
  }
  const same = !fell && picks.every((c) => c === picks[0]);
  const c = same ? picks[0] : picks[world.zm.rng.int(0, picks.length - 1)];
  T.votes = {};
  if (T.phase === 'event') return eventChoice(world, c, same); // 0.82 事件
  if (T.phase === 'rest') {
    restChoice(world, c);
    world.events.push({ type: 'tvoted', c, u: same, rest: true });
    T.phase = 'route';
    return;
  }
  let o = nextChoices(T.run).find((q) => q.node === c);
  const run = T.run;
  // 1.6.0 轉轍器：付零件換軌（1.7.1 審查：投票之後零件不夠了，從其他還走得了的票裡重抽；都不行才走第一條連過去的，並且說一聲）
  if (o?.sw && (run.parts ?? 0) < o.sw) {
    const ok = picks.map((v) => nextChoices(run).find((q) => q.node === v)).filter((q) => q && (!q.sw || (run.parts ?? 0) >= q.sw));
    o = ok.length ? ok[world.zm.rng.int(0, ok.length - 1)] : nextChoices(run)[0];
    world.events.push({ type: 'tswitch', n: 0 });
  }
  if (o?.sw) {
    run.parts -= o.sw;
    world.events.push({ type: 'tswitch', n: o.sw });
  }
  T.next = o?.node ?? c;
  // 開一站霧也前進一站（最多追到火車這一站）。燃料在開車的時候才燒（0.78：照檔位；crawl：中速開不到，會沒燃料）
  run.mist = Math.min(run.col + 1, run.mist + 1);
  T.phase = 'depart';
  T.timer = (T.loot ? LOOT_STATION.depart : ROUTE.depart) * (locoOf(T.run).depart ?? 1); // 1.1.0 柴油車頭起步快：倒數少一半
  const need = Math.round(o.cost * fuelMul(world) * 10) / 10; // 0.94 乘客多燒的燃料
  world.events.push({ type: 'tvoted', c: T.next, u: same, cost: need, crawl: run.fuel < need - 1e-6, ...(T.loot ? { loot: true } : {}) });
  if (T.loot) world.events.push({ type: 'twhistle', go: true }); // 搜刮站：汽笛長鳴，快上車
  autoPick(world); // 0.77.1：還沒選獎勵的自動拿子彈（提示放在「開車了」後面，背包滿了才看得到）
}

// 休息站：0 休息（全隊回五成）、1 睡覺（全隊回滿，霧追近一站）
function restChoice(world, c) {
  const run = world.zm.train.run;
  for (const p of world.players) {
    if (p.dead || p.result) continue;
    p.hp = c === 1 ? p.maxHp : Math.min(p.maxHp, p.hp + p.maxHp * ROUTE.rest.heal);
  }
  if (c === 1) run.mist = Math.min(run.col, run.mist + ROUTE.sleepMist);
  run.boiler = Math.min(boilerMax(run), (run.boiler ?? BOILER.hp) + boilerMax(run) * BOILER.rest); // 0.96 休息站：鍋爐也修一些
}

// 獎勵的種類（連線送的是第幾個）
export const REWARD_KINDS = ['ammo', 'bandage', 'wood', 'fuel', 'splint', 'bigammo', 'firstaid', 'adrenaline', 'frag', 'rifle', 'hike', 'milbag', 'tvest']; // 1.0.0 背包（新的加在後面）；1.9.0 戰術背心
export const REWARD_ITEM = { bandage: 'med_bandage', splint: 'med_splint', firstaid: 'med_firstaid', adrenaline: 'med_adrenaline', frag: 'throw_frag', rifle: 'rifle_556', hike: 'bag_hiking', milbag: 'bag_military', tvest: 'vest_tactical' };

function weighted(rng, pool) {
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of pool) if ((x -= w) < 0) return k;
  return pool[pool.length - 1][0];
}

// 一個人的選項：子彈（一定有）、第二個（繃帶或全隊的木板、燃料）、有機率第三個
// third：一定有第三個（0.83 精英的站）；mul：子彈的倍率（1.15.0 照第幾段，SEG 的 ammo）
export function rollOffer(rng, third = false, mul = 1) {
  const opts = [{ k: 'ammo', n: Math.round(rng.int(REWARD.ammo[0], REWARD.ammo[1]) * mul) }];
  const second = weighted(rng, REWARD.second);
  opts.push({ k: second, n: second === 'wood' ? REWARD.wood : second === 'fuel' ? REWARD.fuel : 1 });
  if (rng.float() < REWARD.third || third) {
    const t = weighted(rng, third ? REWARD.elitePool : REWARD.thirdPool); // 0.90 精英的站：另一套（有 5.56 突擊步槍）
    opts.push({ k: t, n: t === 'bigammo' ? Math.round(rng.int(REWARD.bigAmmo[0], REWARD.bigAmmo[1]) * mul) : 1 });
  }
  return opts;
}

// 1.7.1 霧區多的那一張：照精英站的稀有選項抽
export function rareCard(rng, mul = 1) {
  const t = weighted(rng, REWARD.elitePool);
  return { k: t, n: t === 'bigammo' ? Math.round(rng.int(REWARD.bigAmmo[0], REWARD.bigAmmo[1]) * mul) : 1 };
}

// 0.89 全隊的材料庫多 n 個隨機的材料（照 TMAT_WEIGHT 的比重）
export function addMats(run, rng, n) {
  run.mats ??= {};
  for (let i = 0; i < n; i++) {
    const k = weighted(rng, TMAT_WEIGHT);
    run.mats[k] = (run.mats[k] ?? 0) + 1;
  }
}

// 0.88 加燃料：最多到 ROUTE.fuelCap（煤水車就這麼大），回傳真的加了多少
export function addFuel(run, n) {
  const add = Math.max(0, Math.min(n, fuelCap(run) - run.fuel)); // 1.7.0 煤水車擴充過的多一點
  run.fuel = Math.round((run.fuel + add) * 10) / 10;
  return add;
}

// 0.82 給一個人子彈（手上那把槍的）、東西（背包滿了放腳邊）：事件用
export function giveAmmo(world, p, n) {
  const c = ammoCard(p, n); // 0.90 照拿著的槍換算
  return addStack(world, p, c.ammo, c.n);
}
export function giveItem(world, p, id, n) {
  return addStack(world, p, id, n);
}

// 子彈卡給哪一把槍的子彈：手上那把槍（拿著近戰武器就看副武器、主武器）
//   兩把槍都丟了：最後開槍的那把（一槍都沒開過：老舊手槍）
export function cardGun(p) {
  const gun = p.weapons[p.slot === 0 || p.slot === 1 ? p.slot : 1] ?? p.weapons[1] ?? p.weapons[0];
  return gun && WEAPONS[gun.id] ? gun.id : WEAPONS[p.lastGun] ? p.lastGun : TRAIN_KIT.gun;
}

// 0.90 子彈卡（卡片上是 9mm 的發數）照這一把槍換算：{ gun 哪一把, ammo 哪一種子彈, n 幾發 }（介面也用）
export function ammoCard(p, n) {
  const gun = cardGun(p);
  const cal = WEAPONS[gun].caliber;
  const mul = AMMO_CARD.by[gun] ?? AMMO_CARD.cal[cal] ?? 1;
  return { gun, ammo: defaultAmmo(cal, 1), n: Math.max(1, Math.round(n * mul)) };
}

// 1.12.0 這一站的選卡是不是守住了才選（精英站、終點站、霧區守住了、屍潮撐過去了）；不是的話：撐過那一段路就選（legArrive）
export function winCards(st) {
  return Boolean(st) && (st.type === 'elite' || st.type === 'end' || st.type === 'horde' || Boolean(st.fogzone));
}

// 1.12.0 每撐過一段路（開車到了這一站，第一步：zombies.js 的 tick）：每個人選一個（跟以前守住一站的選卡一樣，2～3 張）
//   run.leg：開到的時候還站著的人（名字；nextWorldRun 記的）。在路上死掉、倒地的人醒來了，沒有選項（一半機會多一個繃帶）
//   精英站、終點站、霧區、屍潮的站：守住了才一起選（stationWin）；沒開車就到的（大家都死了跳過那一段）：沒有
export function legArrive(world) {
  const T = world.zm.train;
  T.legIn = true;
  const names = T.run.leg;
  if (!Array.isArray(names) || T.phase === 'drive' || winCards(T.station)) return false;
  const rng = world.zm.rng;
  T.rewards = {};
  for (const p of world.players) {
    if (p.result) continue;
    T.rewards[p.id] = { name: p.name, dead: false, bandage: false, opts: [], pick: null };
    if (p.dead || !names.includes(p.name)) deadReward(world, p, T.rewards[p.id]);
    else {
      T.rewards[p.id].opts = rollOffer(rng, false, segOf(T.run).ammo ?? 1); // 1.15.0 子彈照第幾段
      if (allyCount(T.run) > 0) T.rewards[p.id].opts.push(rareCard(rng, segOf(T.run).ammo ?? 1)); // 1.37.0 有盟友：每個人多一張稀有的
    }
  }
  world.events.push({ type: 'tleg', fight: T.phase === 'fight' });
  return true;
}

// 開到下一站的時候還站著的人（名字）
function legNames(world) {
  return world.players.filter((p) => !p.dead && !p.downed && !p.result).map((p) => p.name);
}

// 守住一站（0.77.1）：全隊的燃料、木板直接加上去；每個活著的人抽 2～3 個選項（獎勵畫面選一個）；
// 死掉的人沒有選項，有機率醒來時身上多一個繃帶（現在就放進他身上，換站帶過去）
// 1.12.0 一般的戰鬥站：只拿全隊的（選卡改到每一段路，T.rewards 是到站的時候抽的，不動）
export function stationWin(world) {
  const T = world.zm.train;
  const W = ROUTE.win;
  const gotFuel = addFuel(T.run, W.fuel);
  T.wood += W.wood; // 戰鬥中用掉的木板已經扣在 T.wood 了
  T.run.wood = T.wood;
  const rng = world.zm.rng;
  const elite = T.station.type === 'elite' || T.station.type === 'end'; // 1.4.0 段尾的 Boss 站（不是最後一段）：獎勵跟精英一樣
  if (T.station.type === 'elite') world.events.push({ type: 'tmile', k: MILE_KINDS.indexOf('elite'), n: fogMiles(T.run, MILES.elite) }); // 0.96 里程：守住精英的站（1.2.0 照霧濃度多幾成）
  const cards = winCards(T.station);
  if (cards) {
    T.rewards = {};
    for (const p of world.players) {
      if (p.result) continue;
      T.rewards[p.id] = { name: p.name, dead: false, bandage: false, opts: [], pick: null };
      if (p.dead) deadReward(world, p, T.rewards[p.id]);
      else {
        T.rewards[p.id].opts = rollOffer(rng, elite, segOf(T.run).ammo ?? 1); // 1.15.0 子彈照第幾段
        if (T.station.fogzone) T.rewards[p.id].opts.push(rareCard(rng, segOf(T.run).ammo ?? 1));
        if (allyCount(T.run) > 0) T.rewards[p.id].opts.push(rareCard(rng, segOf(T.run).ammo ?? 1)); // 1.37.0 有盟友：每個人多一張稀有的 // 1.5.0 霧區：每個人多一張稀有的（1.7.1 審查：真的多一張，照精英的那一套抽）
      }
    }
  }
  // 0.80 零件、有機率一箱砲塔彈藥（全隊的）；0.83 精英的站比較多
  const parts = Math.round((elite ? rng.int(ELITE.parts[0], ELITE.parts[1]) : rng.int(PARTS.win[0], PARTS.win[1])) * segOf(T.run).parts * (T.station.fogzone ? FOGZONE.parts : 1) * (T.fight?.cursed ? CURSE.parts : 1)); // 1.23.0 詛咒的站：零件多三成 // 1.4.0 第二段 ×1.2、第三段 ×1.4；1.5.0 霧區兩倍
  const box = elite ? ELITE.tammo : rng.float() < TTURRET.winBox ? 1 : 0;
  T.run.parts = (T.run.parts ?? 0) + parts;
  T.run.tammo = (T.run.tammo ?? 0) + box;
  const shells = !shellsOn(T.run) ? 0 : elite ? TSHELL.elite : rng.float() < TSHELL.win ? 1 : 0; // 1.44.0 砲彈箱（這一趟有藍圖才有；沒有：不多擲一次）
  T.run.shells = (T.run.shells ?? 0) + shells;
  // 0.89 材料（全隊的材料庫）：TMAT_WIN 個
  const mats = rng.int(TMAT_WIN[0], TMAT_WIN[1]) * (T.station.fogzone ? FOGZONE.mats : 1); // 1.5.0 霧區兩倍
  addMats(T.run, rng, mats);
  T.won = { parts, tammo: box, mats };
  world.events.push({ type: 'treward', fuel: gotFuel, wood: W.wood, parts, tammo: box, mats, shells, ...(cards ? {} : { noCard: true }) });
}

// 死掉的人的獎勵：沒有選項，一半機率醒來多一個繃帶（現在就放進身上）
function deadReward(world, p, r) {
  r.dead = true;
  r.opts = [];
  r.pick = null;
  r.bandage = world.zm.rng.float() < REWARD.deadBandage;
  if (r.bandage) addStack(world, p, 'med_bandage', 1);
}

// 打完之後才死掉的人（倒地沒被扶起來、死著回來）：還沒選的獎勵換成死掉的
function syncRewards(world) {
  for (const [id, r] of Object.entries(world.zm.train.rewards ?? {})) {
    if (r.dead || r.pick !== null) continue;
    const p = world.players.find((q) => q.id === Number(id) && !q.result);
    if (p?.dead) deadReward(world, p, r);
  }
}

// 選一個獎勵（i：第幾個選項）。選過了、死了、倒地、不是自己的、開車了（auto：開車時自動拿的）：不算
export function trainPick(world, id, i, auto = false) {
  const T = world.zm?.train;
  const r = T?.rewards?.[id];
  if (!r || r.dead || r.pick !== null || !Number.isInteger(i) || i < 0 || i >= r.opts.length) return false;
  if (!auto && (T.phase === 'drive' || T.phase === 'depart' || T.phase === 'done')) return false; // 1.12.0 撐過一段路的選卡：到站的時候（打那一波的時候也可以）就能選
  const p = world.players.find((q) => q.id === id && !q.result && !q.dead);
  if (!p || (p.downed && !auto)) return false; // 倒地的時候不能選（最後一搏借來的子彈會被疊進去、扶起來就沒了）
  const o = r.opts[i];
  let ground = false;
  let got = o.n;
  if (o.k === 'ammo' || o.k === 'bigammo') {
    const c = ammoCard(p, o.n); // 0.90 照拿著的槍換算（12 號、槓桿步槍、弩箭比較少）
    got = c.n;
    if (c.ammo) ground = addStack(world, p, c.ammo, c.n);
  } else if (o.k === 'wood') {
    T.wood += o.n;
    T.run.wood = T.wood;
  } else if (o.k === 'fuel') addFuel(T.run, o.n);
  else ground = addStack(world, p, REWARD_ITEM[o.k], o.n);
  r.pick = i;
  world.events.push({ type: 'tpick', id, k: REWARD_KINDS.indexOf(o.k), n: got, ground, auto });
  return true;
}

// 開車的時候還沒選的：自動拿第一個（子彈）。這時候還倒著的人下一站算死掉醒來：換成死掉的獎勵
// （開車倒數、換站前才回來的人：trainPhaseTick 每一步都看一次）
export function autoPick(world) {
  for (const [id, r] of Object.entries(world.zm.train.rewards ?? {})) {
    if (r.dead || r.pick !== null) continue;
    const p = world.players.find((q) => q.id === Number(id) && !q.result);
    if (!p) continue;
    if (p.dead || p.downed) deadReward(world, p, r);
    else trainPick(world, p.id, 0, true);
  }
}

// 補給站：到站就拿
export function stationSupply(world) {
  const T = world.zm.train;
  const S = ROUTE.supply;
  const gotFuel = addFuel(T.run, S.fuel);
  T.wood += S.wood;
  T.run.wood = T.wood;
  world.events.push({ type: 'treward', fuel: gotFuel, wood: S.wood, supply: true });
}

// 放進背包（能疊的先疊）；背包滿了放不下的放在腳邊地上（回傳 true）
export function addStack(world, p, id, n) {
  const max = ITEMS[id].stack ?? 1;
  let dropped = false;
  while (n > 0) {
    const k = Math.min(max, n);
    const it = makeItem(world, id, k);
    it.n = k;
    n -= k;
    if (addItem(world, p, it) > 0 && dropToGround(world, p.x, p.y, it)) dropped = true;
  }
  return dropped;
}

// 換站：下一站的旅程（每個人的東西另外照名字帶過去，見 nextPeople）
export function nextRun(world) {
  const T = world.zm.train;
  const run = T.run;
  const { drive, ...rest } = publicRun(run);
  return { ...rest, col: run.col + 1, node: T.next, path: [...run.path, T.next], station: run.station + 1, wood: T.wood, turret: turretState(world), turret2: turretState(world, 1), tx: [turretState(world, 2), turretState(world, 3), turretState(world, 4)], boards: boardsOf(world), ...passOut(world), ...storeOut(world) };
}

// 0.88.2 窗戶上還有幾片木板（換世界的時候帶過去：被拆掉的到下一站還是拆掉的）
export function boardsOf(world) {
  return world.zm.windows.map((w) => {
    const n = boardsAt(world.map.getBlock(w.x, w.y));
    return n >= 0 ? n : 6;
  });
}

// 換世界的時候這個人的樣子（0.78）：開車的那一段死掉的人還是死的（到了站才醒）；出發的時候倒地的人被拖上車（兩成生命）
export function swapRec(p, run) {
  const rec = { ...personOf(p), wake: !run.drive };
  if (run.drive && p.downed && !p.dead && !p.result) Object.assign(rec, { dead: false, hp: Math.max(1, Math.round((p.maxHp || 100) * TM.reviveHp)) });
  return rec;
}

// 0.78 換世界的時候站在原地（火車在每一張地圖的位置都一樣）：活著、沒倒地的人記下位置
//   0.98 world：那時候的火車（fx：煤水車、車頭往前移了幾格）。在機廠加掛了車廂，站在煤水車、駕駛室的人跟著往前移
export function keepSpot(p, world = null) {
  return p && !p.dead && !p.downed && !p.result ? { x: p.x, y: p.y, angle: p.angle, fx: layOf(world).fx } : null;
}
export function placeAt(world, p, at) {
  if (!p || !at || p.dead) return;
  let x = at.x;
  const fx = layOf(world).fx;
  if (Number.isFinite(at.fx) && fx !== at.fx && x >= CARS.tender.x0 + at.fx && at.y >= TOP && at.y < TOP + 6) x += fx - at.fx;
  const b = world.map.getBlock(Math.floor(x), Math.floor(at.y));
  if (b !== 0) return; // 擋住了（不應該發生）：照出生點
  p.x = x;
  p.y = at.y;
  p.angle = at.angle;
}

// 0.78 換世界：站 → 開車（還在這一欄，run.drive 是要開去哪裡）；開車 → 下一站（nextRun）
export function nextWorldRun(world) {
  const out = nextWorldRun0(world);
  // 1.31.2 審查：驅屍汽笛、蒸汽噴口還要等幾秒，帶到下一個世界（以前一換世界就好了：60 秒的冷卻變成每一站都能拉一次）
  const T = world.zm.train;
  out.locoCd = [T.hornAt, T.ventAt].map((at) => Math.round(Math.max(0, (at ?? 0) - world.time) * 10) / 10);
  return out;
}

function nextWorldRun0(world) {
  const T = world.zm.train;
  if (T.run.drive) return { ...nextRun(world), leg: legNames(world) }; // 1.12.0 撐過這一段路的人（到站選獎勵）
  const o = nextChoices(T.run).find((q) => q.node === T.next) ?? nextChoices(T.run)[0];
  // 出發的時候沒有人站著（只剩死掉的人在投票、活著的都被丟在搜刮站）：開車的那一段跳過（不然一開車就全滅），
  // 燃料照中速扣、不夠就慢慢開；跳過的是屍潮那一段的話，到站沒有獎勵（沒打）
  if (!world.players.some((p) => !p.dead && !p.downed && !p.result && !(doorStation(T) && !inTrain(p, world)))) {
    const next = nextRun(world);
    next.skipped = true;
    const cost = Math.round((o?.cost ?? 1) * fuelMul(world) * 10) / 10; // 0.94 乘客多燒的燃料
    if (next.fuel >= cost) next.fuel = Math.round((next.fuel - cost) * 10) / 10;
    else {
      next.fuel = 0;
      next.mist = Math.min(T.run.col + 1, next.mist + ROUTE.crawlMist);
    }
    return next;
  }
  return { ...publicRun(T.run), wood: T.wood, turret: turretState(world), turret2: turretState(world, 1), tx: [turretState(world, 2), turretState(world, 3), turretState(world, 4)], boards: boardsOf(world), drive: { to: o?.node ?? 0, cost: o?.cost ?? 1, gear: DRIVE.start }, ...passOut(world), ...storeOut(world) };
}

// 換站：離開了的人的樣子（照名字；還在的人換站的時候各自帶自己的 personOf）
export function nextPeople(world) {
  const out = new Map(world.zm.train.gone ?? []);
  for (const p of world.players) out.delete(p.name);
  return out;
}

export function nodeName(type) {
  return NODE_NAMES[type] ?? '';
}

// ---------- 0.93 開始前的玩法介紹 ----------
// 新的一趟（第一站、第一波還沒開始）：每個人先看玩法介紹，大家都按了「開始」第一波才開始倒數（沒有時間限制，跟投票一樣等每個人；斷線的人不算）
//   T.intro.done：按了「開始」的人；後來才加入的人（還在介紹的時候）也要看完
export function trainIntroStart(world) {
  const T = world.zm?.train;
  if (!T || (T.run.station ?? 0) !== 0 || world.zm.state !== 'pre' || T.phase !== 'fight') return false;
  T.intro = { done: [] };
  return true;
}

// 某個人看完了（按了「開始」）
export function trainIntroDone(world, id) {
  const T = world.zm?.train;
  if (!Array.isArray(T?.intro?.done) || T.intro.done.includes(id) || !world.players.some((p) => p.id === id)) return false; // 0.93.2 加入的人的畫面（只有 wait）：不算
  T.intro.done.push(id);
  return true;
}

// 還沒看完的人（活著、還在這一局的）
export function trainIntroWait(world) {
  const T = world.zm?.train;
  if (!T?.intro) return [];
  return world.players.filter((p) => !p.dead && !p.result && !T.intro.done.includes(p.id)).map((p) => p.id);
}

// 每一步（zombies.js 第一波倒數之前）：大家都看完了就開始倒數
export function trainIntroTick(world) {
  const T = world.zm?.train;
  if (!T?.intro || !world.players.length || trainIntroWait(world).length) return;
  T.intro = null;
  world.events.push({ type: 'tintro' });
  startBonusVote(world); // 0.95 出發準備：大家投票選一個出發獎勵，選完才開始第一波倒數
}

// ---------- 0.96 里程：到了新的一站（第一步，zombies.js 的 tick；開車的路上、第一站不算） ----------
export function mileArrive(world) {
  const T = world.zm.train;
  T.mileIn = true;
  if (T.phase === 'drive' || (T.run.station ?? 0) <= 0) return;
  world.events.push({ type: 'tmile', k: MILE_KINDS.indexOf('station'), n: fogMiles(T.run, MILES.station) }); // 1.2.0 照霧濃度多幾成
}

// ---------- 0.97 機廠：到站鍋爐修好、窗戶的木板補滿（免費） ----------
export function depotArrive(world) {
  const T = world.zm.train;
  T.run.boiler = boilerMax(T.run);
  for (const w of world.zm.windows) world.map.setBlock(w.x, w.y, B.BOARDS_6);
  world.events.push({ type: 'tdepot' });
}
