// 1.19.0 火車模式的人類敵人（企劃書：只從事件出現；2026-11-23 使用者：比殭屍難一點、掉的東西比較好、打人的傷害打五折）
//   事件選了要打人的（['raid', 群]，sim/trainevent.js）：這一站打一場（T.fight.raid），到時間從地圖兩邊的空地走過來、開槍、找掩護
//   （用拾荒者的 AI：sim/ai.js）。數量照 THUMAN（2 個人的數字；人多一點多幾個）。
//   全部倒下才打完（zombies.js 的 updateZombieMode）；打太久（THUMAN.give 秒）剩下的撤退，不會一直卡著。
//   屍體搜得到（combat.js 的 kill）：他的槍、子彈、身上的東西（THUMAN.loot）
//   T.raid：{ k 哪一群, n 來了幾個, left 還剩幾個, t 打了幾秒, on 來了沒, hunt 下一次找人的倒數 }（連線送 [k, left, n, on]）
//   車廂裡走不進去（窗戶、牆）：往離那個人最近的窗戶外面幾格跑（開槍的位置），看到人就打；在車外的人直接追
import { THUMAN, RAID_KINDS } from '../data/train.js';
import { makeItem } from './inventory.js';
import { spawnEnemy } from './world.js';
import { enterCombat, setGoal } from './ai.js';
import { inTrain } from './trainloot.js';

// 這一群來幾個（players：房間裡的人）
export function raidCount(kind, players) {
  const G = THUMAN.groups[kind];
  if (!G) return 0;
  return Math.min(THUMAN.max, G.n + THUMAN.per * Math.max(0, players - 2));
}

// 事件選了要打人的（還沒來）：右上角先寫誰要來了
export function pendingRaid(kind, mix = false) {
  return { k: kind, n: 0, left: 0, t: 0, on: false, hunt: THUMAN.hunt, mix };
}

// 場上還有幾個（倒下、撤退的不算）
export function raidersLeft(world) {
  let n = 0;
  for (const e of world.entities) if (e.traid && !e.dead && !e.despawn) n++;
  return n;
}

function nearest(list, x, y) {
  let best = null;
  let bd = Infinity;
  for (const p of list) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function weighted(rng, pool) {
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of pool) if ((x -= w) < 0) return k;
  return pool[pool.length - 1][0];
}

// 屍體上的東西（槍、手榴彈另外算）：他的槍的子彈，再擲幾樣
function raidLoot(world, e) {
  const L = THUMAN.loot[e.type];
  const rng = world.zm.rng;
  const out = [];
  if (!L) return out;
  const gun = e.weapons?.[0];
  if (gun?.ammoId) {
    const a = makeItem(world, gun.ammoId, 1);
    a.n = rng.int(L.ammo[0], L.ammo[1]);
    out.push(a);
  }
  const k = rng.int(L.count[0], L.count[1]);
  for (let i = 0; i < k; i++) out.push(makeItem(world, weighted(rng, L.table), 1));
  return out;
}

// 開槍的位置：離 p 最近的三扇窗戶挑一扇，窗外 3～6 格的空地（擋住就近一點；都擋住就窗戶外面）
export function firingSpot(world, p) {
  const zm = world.zm;
  const wins = zm.windows.filter((w) => !w.steel).map((w) => ({ w, d: Math.hypot(w.x + 0.5 - p.x, w.y + 0.5 - p.y) })).sort((a, b) => a.d - b.d).slice(0, 3);
  if (!wins.length) return null;
  const { w } = wins[zm.rng.int(0, wins.length - 1)];
  const ok = (x, y) => x > 1 && y > 1 && x < world.map.w - 1 && y < world.map.h - 1 && !world.map.isSolid(Math.floor(x), Math.floor(y));
  for (let r = zm.rng.range(3, 6); r >= 0.5; r -= 1) {
    const x = w.ax + w.dx * r;
    const y = w.ay + w.dy * r;
    if (ok(x, y)) return { x, y };
  }
  return { x: w.ax, y: w.ay };
}

// 往 p 那邊過去：在車廂裡的跑到窗外開槍的位置（看到人就打）；在車外的直接追
function goAfter(world, e, p, react) {
  if (!inTrain(p, world)) {
    e.raidSpot = null;
    enterCombat(world, e, p, react);
    return;
  }
  const s = firingSpot(world, p);
  if (!s) return;
  e.raidSpot = s; // 打的時候太遠也往這裡靠近（ai.js 的 combatMove）
  setGoal(e, s.x, s.y, 'chase', true);
  e.targetId = p.id;
  e.awareness = 1;
  e.lastSeen = { x: p.x, y: p.y };
}

// 來了（zombies.js 的 startWave）：從地圖兩邊（殭屍出來的地方）輪流出來，離玩家遠一點、彼此分開一點；一出來就往最近的人過去
//   mix：跟著屍群一起來（1.20.0 霧之教團的報復）
export function startRaid(world, kind, mix = false) {
  const zm = world.zm;
  const T = zm.train;
  const G = THUMAN.groups[kind];
  if (!G) return 0;
  const live = world.players.filter((p) => !p.dead && !p.result);
  const n = raidCount(kind, world.players.filter((p) => !p.result).length);
  const used = [];
  let made = 0;
  for (let i = 0; i < n; i++) {
    const list = T.sources?.[i % 2 ? 'south' : 'north'] ?? [];
    const far = list.filter((c) => !live.some((p) => Math.hypot(p.x - c.x - 0.5, p.y - c.y - 0.5) < THUMAN.far));
    const apart = far.filter((c) => !used.some((u) => Math.hypot(u.x - c.x, u.y - c.y) < 2.5));
    const pool = apart.length ? apart : far.length ? far : list;
    if (!pool.length) continue;
    const c = pool[zm.rng.int(0, pool.length - 1)];
    used.push(c);
    const x = c.x + 0.5;
    const y = c.y + 0.5;
    const tgt = nearest(live, x, y);
    const e = spawnEnemy(world, G.type, x, y, tgt ? Math.atan2(tgt.y - y, tgt.x - x) : 0);
    if (!e) continue;
    e.traid = kind;
    e.armor = null;
    e.helmet = null;
    e.carry = raidLoot(world, e);
    if (tgt) goAfter(world, e, tgt, zm.rng.range(0.8, 1.6));
    made++;
  }
  T.raid = { ...pendingRaid(kind, mix), n: made, left: made, on: true };
  world.events.push({ type: 'traid', k: RAID_KINDS.indexOf(kind), n: made, mix });
  return made;
}

// 每一步（打的時候）：沒在打、沒在跑過去的（找不到人、走不通）往最近的人過去（他們知道火車在哪裡）；打太久剩下的撤退
export function raidTick(world, dt) {
  const T = world.zm.train;
  const R = T?.raid;
  if (!R?.on) return;
  const list = world.entities.filter((e) => e.traid && !e.dead && !e.despawn);
  R.left = list.length;
  if (!list.length) return;
  R.t += dt;
  if (R.t >= THUMAN.give) {
    for (const e of list) e.despawn = true;
    R.left = 0;
    R.fled = true; // 1.20.1 審查：帶著東西撤退了（事件說的東西不給：trainevent.js 的 eventFightWon）
    world.events.push({ type: 'traidGone', k: RAID_KINDS.indexOf(R.k), n: list.length });
    return;
  }
  R.hunt -= dt;
  if (R.hunt > 0) return;
  R.hunt = THUMAN.hunt;
  const live = world.players.filter((p) => !p.dead && !p.downed && !p.result);
  for (const e of list) {
    if (e.state === 'combat') {
      // 在打的：要打的人在車廂裡，靠近的位置跟著他換（他走到別的窗戶那邊了）；在車外的直接靠近
      const t = world.byId.get(e.targetId);
      if (t && !t.dead && inTrain(t, world) && (!e.raidSpot || Math.hypot(e.raidSpot.x - t.x, e.raidSpot.y - t.y) > 10)) e.raidSpot = firingSpot(world, t);
      else if (t && !inTrain(t, world)) e.raidSpot = null;
      continue;
    }
    if (e.state === 'chase') continue;
    const t = nearest(live, e.x, e.y);
    if (t) goAfter(world, e, t, 0.3);
  }
}
