import { Rng } from './rng.js';
import { ITEMS, WEAPONS, defaultAmmo } from '../data/items.js';
import { makeItem } from './inventory.js';
import { TM, ROUTE, LINES, NODE_NAMES } from '../data/train.js';

// 火車模式的一趟旅程（0.77，第 2 批）：路線圖、現在在哪一站、霧、燃料、木板，每一站之間要帶著走的東西。
//   run（一趟旅程，可以送給加入的人的部分）：{ seed, seg, col, node, path, mist, fuel, wood, station }
//     col：第幾欄（0 起點）　node：那一欄的第幾站　path：每一欄走過哪一站　mist：霧在第幾欄（col - mist 是還差幾站）
//     station：這是第幾站（0 起點）
//   每一站是一個新的世界（createWorld 的 opts.run）；房主（net/host.js 的 nextStation）、單人測試（main.js）在站和站之間換世界。
//   一站的流程（zm.train.phase）：fight 打屍群 → route 投票選下一站 → depart 倒數 → 換世界
//     休息站：rest 投票（休息回五成／睡覺回滿、霧追近）→ route；補給站：到站就拿燃料、木板 → route
//   投票：要等每個人（連著的、活著或死了的）都投了才會動；一樣就照走，不一樣就從大家的票裡抽一張

export function newRun(seed) {
  return { seed: seed >>> 0, seg: 1, col: 0, node: 0, path: [0], mist: -ROUTE.startGap, fuel: ROUTE.fuel, wood: TM.wood, station: 0 };
}

// 這一站的世界用的種子
export function stationSeed(run) {
  return (Math.imul(run.seed ^ 0x9e3779b9, 31) + run.station * 104729 + run.col * 7919 + run.node * 131) >>> 0 || 1;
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
  // 種類：第 1 欄都是戰鬥；終點前一欄是休息、補給；其他的：戰鬥 6 成、補給 2 成多、休息 2 成（上一欄有休息就不放休息）
  for (let c = 1; c < C - 1; c++) {
    const prevRest = cols[c - 1].some((n) => n.type === 'rest');
    for (const n of cols[c]) {
      if (c === 1) n.type = 'fight';
      else if (c === C - 2) n.type = null;
      else {
        const r = rng.float();
        n.type = r < 0.6 ? 'fight' : r < 0.82 || prevRest ? 'supply' : 'rest';
      }
    }
    if (c === C - 2) {
      const flip = rng.float() < 0.5;
      cols[c][0].type = flip ? 'rest' : 'supply';
      cols[c][1].type = flip ? 'supply' : 'rest';
    }
  }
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
  return { ...n, col: run.col, node: run.node, misty: run.mist >= run.col };
}

// 從這一站可以去哪幾站：[{ node, cost, type, name }]
export function nextChoices(run) {
  const m = routeMap(run.seed, run.seg);
  const links = m.links[run.col]?.[run.node] ?? [];
  return links.map(([node, cost]) => ({ node, cost, type: m.cols[run.col + 1][node].type, name: m.cols[run.col + 1][node].name }));
}

// 打屍群的站：幾波、每一波的強度（殭屍模式第幾回合的生命、速度）、每一波幾隻（2 個人的數字）
//   越後面越強；終點站 4 波；被霧追上的站多 3 成、強一級
export function fightOf(run) {
  const st = stationOf(run);
  const end = st.type === 'end';
  const base = 2 + Math.floor(Math.max(0, run.col - 1) / 3);
  const extra = st.misty ? ROUTE.misty.diff : 0;
  const diff = (end ? [base + 1, base + 2, base + 2, base + 3] : [base, base + 1, base + 2]).map((d) => d + extra);
  const mul = (1 + 0.04 * Math.max(0, run.col - 1)) * (st.misty ? ROUTE.misty.count : 1);
  const count = (end ? [10, 12, 14, 16] : TM.count).map((n) => Math.max(1, Math.round(n * mul)));
  return { waves: diff.length, diff, count };
}

// 送給加入的人的旅程（不含每個人的東西）：檢查過的數字
export function cleanRun(r) {
  if (!r || typeof r !== 'object') return null;
  const int = (v, lo, hi, d) => (Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const seed = Number.isInteger(r.seed) && r.seed >= 0 ? r.seed >>> 0 : 1;
  const col = int(r.col, 0, ROUTE.cols - 1, 0);
  const m = routeMap(seed, 1);
  const node = int(r.node, 0, m.cols[col].length - 1, 0);
  const path = Array.isArray(r.path) ? r.path.slice(0, ROUTE.cols).map((v, c) => int(v, 0, (m.cols[c]?.length ?? 1) - 1, 0)) : [0];
  return {
    seed, seg: 1, col, node, path: path.length ? path : [0],
    mist: int(r.mist, -20, ROUTE.cols, col - ROUTE.startGap), fuel: int(r.fuel, 0, 999, 0), wood: int(r.wood, 0, 9999, 0), station: int(r.station, 0, 999, 0),
  };
}

export function publicRun(run) {
  const { seed, seg, col, node, path, mist, fuel, wood, station } = run;
  return { seed, seg, col, node, path: [...path], mist, fuel, wood, station };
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
    inv, secure: p.secure ?? [], zkills: p.zkills ?? 0, bleeding: Boolean(p.bleeding), fracture: p.fracture ?? null,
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
export function applyPerson(world, p, g, wake = false) {
  const items = [...g.weapons, g.melee, g.armor, g.helmet, g.backpack, ...g.inv, ...(g.secure ?? [])].filter(Boolean);
  for (const it of items) it.uid = world.nextUid++;
  Object.assign(p, { weapons: g.weapons, melee: g.melee, armor: g.armor, helmet: g.helmet, backpack: g.backpack, inv: g.inv, secure: g.secure ?? [], zkills: g.zkills, bleeding: g.bleeding, fracture: g.fracture });
  p.slot = p.weapons[0] ? 0 : p.weapons[1] ? 1 : p.melee ? 2 : 0;
  if (g.dead && !wake) Object.assign(p, { hp: 0, dead: true, deathTime: world.time, deathAngle: p.angle });
  else if (g.dead) Object.assign(p, { hp: Math.max(1, Math.round(p.maxHp * TM.reviveHp)), bleeding: false });
  else p.hp = Math.max(1, Math.min(p.maxHp, g.hp));
}

// ---------- 一站的流程（zombies.js 的 tick 在 phase 不是 fight 的時候叫這裡） ----------

const PHASES = ['fight', 'route', 'rest', 'depart', 'done', 'supply'];
export { PHASES as TRAIN_PHASES };

function voters(world) {
  return world.players.filter((p) => !p.result);
}

// 投票：c 是選項（路線：下一欄第幾站；休息站：0 休息、1 睡覺）
export function trainVote(world, id, c) {
  const T = world.zm?.train;
  if (!T || world.zm.over || (T.phase !== 'route' && T.phase !== 'rest')) return false;
  const p = world.players.find((q) => q.id === id && !q.result);
  if (!p || !Number.isInteger(c)) return false;
  const ok = T.phase === 'route' ? nextChoices(T.run).some((o) => o.node === c) : c === 0 || c === 1;
  if (!ok) return false;
  T.votes[id] = c;
  return true;
}

// 每一步：大家都投了就決定；開車倒數
export function trainPhaseTick(world, dt) {
  const T = world.zm.train;
  if (T.phase === 'supply') {
    stationSupply(world); // 補給站：到站就拿（只有房主、單人跑這裡；加入的人看房主送來的數字）
    T.phase = 'route';
    return;
  }
  if (T.phase === 'depart') {
    T.timer = Math.max(0, T.timer - dt);
    if (T.timer <= 0) {
      T.phase = 'done';
      T.swap = true; // 房主、單人測試看到這個就換到下一站
    }
    return;
  }
  if (T.phase !== 'route' && T.phase !== 'rest') return;
  const vs = voters(world);
  if (!vs.length || !vs.every((p) => Number.isInteger(T.votes[p.id]))) return;
  const picks = vs.map((p) => T.votes[p.id]);
  const same = picks.every((c) => c === picks[0]);
  const c = same ? picks[0] : picks[world.zm.rng.int(0, picks.length - 1)];
  T.votes = {};
  if (T.phase === 'rest') {
    restChoice(world, c);
    world.events.push({ type: 'tvoted', c, u: same, rest: true });
    T.phase = 'route';
    return;
  }
  const o = nextChoices(T.run).find((q) => q.node === c);
  const run = T.run;
  T.next = c;
  // 燒燃料；不夠就慢慢開（霧多追近一點）。開一站霧也前進一站（最多追到火車這一站）
  let crawl = false;
  if (run.fuel >= o.cost) run.fuel -= o.cost;
  else {
    run.fuel = 0;
    crawl = true;
    run.mist += ROUTE.crawlMist;
  }
  run.mist = Math.min(run.col + 1, run.mist + 1);
  T.phase = 'depart';
  T.timer = ROUTE.depart;
  world.events.push({ type: 'tvoted', c, u: same, cost: o.cost, crawl });
}

// 休息站：0 休息（全隊回五成）、1 睡覺（全隊回滿，霧追近一站）
function restChoice(world, c) {
  const run = world.zm.train.run;
  for (const p of world.players) {
    if (p.dead || p.result) continue;
    p.hp = c === 1 ? p.maxHp : Math.min(p.maxHp, p.hp + p.maxHp * ROUTE.rest.heal);
  }
  if (c === 1) run.mist = Math.min(run.col, run.mist + ROUTE.sleepMist);
}

// 守住一站：站上撿到的（全隊的燃料、木板；活著的人一些子彈、有機率多一個繃帶）
export function stationWin(world) {
  const T = world.zm.train;
  const W = ROUTE.win;
  T.run.fuel += W.fuel;
  T.wood += W.wood; // 戰鬥中用掉的木板已經扣在 T.wood 了
  T.run.wood = T.wood;
  const rng = world.zm.rng;
  const got = [];
  for (const p of world.players) {
    if (p.dead || p.result) continue;
    const gun = p.weapons[p.slot === 0 || p.slot === 1 ? p.slot : 1] ?? p.weapons[1] ?? p.weapons[0];
    const ammoId = gun && WEAPONS[gun.id] ? defaultAmmo(WEAPONS[gun.id].caliber, 1) : null;
    if (ammoId) {
      const n = rng.int(W.ammo[0], W.ammo[1]);
      addStack(world, p, ammoId, n);
      got.push([p.id, n]);
    }
  }
  if (rng.float() < W.bandage) {
    const live = world.players.filter((p) => !p.dead && !p.result);
    if (live.length) addStack(world, live[rng.int(0, live.length - 1)], 'med_bandage', 1);
  }
  world.events.push({ type: 'treward', fuel: W.fuel, wood: W.wood, ammo: got.length ? got[0][1] : 0 });
}

// 補給站：到站就拿
export function stationSupply(world) {
  const T = world.zm.train;
  const S = ROUTE.supply;
  T.run.fuel += S.fuel;
  T.wood += S.wood;
  T.run.wood = T.wood;
  world.events.push({ type: 'treward', fuel: S.fuel, wood: S.wood, ammo: 0, supply: true });
}

function addStack(world, p, id, n) {
  const max = ITEMS[id].stack ?? 1;
  for (const it of p.inv) {
    if (n <= 0) break;
    if (it.id !== id || it.n >= max) continue;
    const k = Math.min(max - it.n, n);
    it.n += k;
    n -= k;
  }
  while (n > 0) {
    const k = Math.min(max, n);
    const it = makeItem(world, id, k);
    it.n = k;
    p.inv.push(it);
    n -= k;
  }
}

// 換站：下一站的旅程（每個人的東西另外照名字帶過去，見 nextPeople）
export function nextRun(world) {
  const T = world.zm.train;
  const run = T.run;
  return { ...publicRun(run), col: run.col + 1, node: T.next, path: [...run.path, T.next], station: run.station + 1, wood: T.wood };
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
