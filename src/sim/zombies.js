import { WEAPONS, ITEMS, defaultAmmo } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { B, BULLETPROOF, REACH_BLOCK, boardsAt } from './tiles.js';
import { AREAS, WINDOWS, BUY_DOORS, WALL_BUYS, BOX_SPOTS, BOX_PRICE, ASYLUM_SPAWNS } from '../data/asylum.js';
import { windowOut } from './mapgen_asylum.js';
import { Rng } from './rng.js';
import { makeItem } from './inventory.js';
import { combatant, addEntity } from './entity.js';
import { makeBeast, updateBeast, separate } from './beasts.js';
import { applyDamage, dealDamage } from './combat.js';
import { emitNoise } from './noise.js';
import { lineClear } from './visibility.js';
import { walkableLine } from './pathfind.js';
import { moveCircle } from './collision.js';
import { followPath, turnToward } from './ai.js';
import { findInteractable } from './containers.js';

// 殭屍模式（和主遊戲完全分開：裝備帶不進來、東西帶不出去，存檔不動）。
//   回合：每一回合殭屍更多、更硬、更快。殭屍從窗外走過來，一片一片拆窗戶的木板，拆光就爬進來
//   分數：打中 +10、打死 +50（爆頭、刀砍再多一點）、修一片木板 +10（每回合有上限）
//   花分數：牆上的槍（已經有就是補子彈，半價）、神秘箱（隨機一把槍；抽幾次之後會搬家）、堵住的門（打開新的區域）
//   一陣子沒受傷會回血；單人倒下就結束，合作時隊友來扶，沒扶起來的人下一回合用老舊手槍重來（分數保留）
// 地圖的配置在 data/asylum.js。只有開房的那一邊（和單人）跑這裡；加入的人看房主送來的狀態（net/host.js 的 zm）

export const ZM = {
  maxRound: 50, // 撐過這一回合就贏
  startPoints: 500,
  firstDelay: 8, // 第 1 回合開始前幾秒
  breakTime: 12, // 回合之間休息幾秒
  maxAlive: 24, // 場上最多幾隻
  hit: 10, // 打中（同一隻同一步只算一次：霰彈的彈丸不會一發算 8 次）
  kill: 50,
  head: 50, // 爆頭打死再多
  melee: 80, // 用刀砍死再多
  board: 10, // 修一片木板
  boardCap: 300, // 每一回合修木板最多拿多少分
  repairTime: 0.55, // 按住 E 幾秒釘回一片
  regenDelay: 4, // 幾秒沒受傷開始回血
  regenRate: 30, // 每秒回多少
  meleeMul: 2.5, // 刀砍殭屍的傷害倍率（第 1、2 回合一刀一隻；實際用 combat.js 的 ZOMBIE_MELEE）
  grenadesMax: 4,
  boxRoll: 4, // 神秘箱轉幾秒
  boxTake: 10, // 轉出來之後幾秒內要拿，不然就沒了
  boxAway: 6, // 搬家：幾秒後在別的地方出現
  bodies: 5, // 屍體留幾秒
  stuck: 25, // 幾秒沒有前進（附近也沒有人）就換一隻（卡住了）
};

const HP_MUL = { zombie: 1, runner: 0.65, crawler: 0.8, bloater: 1.7 };
const DMG = { zombie: 40, runner: 30, crawler: 25, bloater: 40 }; // 一下咬多少（100 血：被咬 3 下倒地）
const CLIMB = { zombie: 1.2, runner: 0.7, crawler: 1.6, bloater: 1.5 }; // 爬窗戶要幾秒
const SWIPE_REACH = 2.0; // 在窗外抓得到窗內的人（站在窗邊修木板會被抓）
const APPROACH = 0.92; // 拆木板時站在窗戶外面多遠（窗戶的中心算起）
const EXPLODE_DEFS = {};
const SWIPE_DEFS = {};

// 神秘箱裡的槍（權重）。牆上買得到的便宜槍很少出現
export const BOX_POOL = {
  pistol_auto: 6, pistol_45: 6, pistol_revolver: 3, smg_compact: 4, smg_45: 4, smg_rapid: 5, smg_silenced: 4,
  shotgun_pump: 3, shotgun_police: 6, shotgun_auto: 5, shotgun_foreman: 2,
  rifle_ar: 6, rifle_556: 6, rifle_battle: 4, rifle_marksman: 5, rifle_dmr: 4, rifle_mil: 3, rifle_silenced: 3,
  sniper_bolt: 3, sniper_mist: 1.5, lmg_556: 4, crossbow: 3, launcher_40: 2.5,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 這一回合有幾隻（n：幾個玩家）
export function roundCount(r, n = 1) {
  return Math.round((4 + 2 * r + 0.12 * r * r) * (1 + 0.5 * (Math.max(1, n) - 1)));
}

// 霧屍這一回合的生命：第 9 回合以前每回合 +25，之後每回合 ×1.07
export function roundHp(r) {
  return r <= 9 ? 60 + 25 * (r - 1) : 260 * 1.07 ** (r - 9);
}

// 這一隻是哪一種：爬屍第 3 回合、跑屍第 4 回合、爆屍第 5 回合開始
export function pickType(rng, r) {
  const bloat = r >= 5 ? Math.min(0.1, 0.04 + (r - 5) * 0.005) : 0;
  const crawl = r >= 3 ? 0.08 : 0;
  const run = r >= 4 ? Math.min(0.25, (r - 3) * 0.04) : 0;
  const x = rng.float();
  if (x < bloat) return 'bloater';
  if (x < bloat + crawl) return 'crawler';
  if (x < bloat + crawl + run) return 'runner';
  return 'zombie';
}

// 霧屍走多快：前幾回合用走的，後面開始有小跑、跑的
function walkerSpeed(rng, r) {
  const pRun = clamp((r - 7) * 0.08, 0, 0.6);
  const pJog = clamp((r - 2) * 0.15, 0, 1 - pRun);
  const x = rng.float();
  const base = x < pRun ? 3.6 : x < pRun + pJog ? 2.4 : 1.35;
  return base * rng.range(0.92, 1.08);
}

export function speedFor(type, rng, r) {
  if (type === 'runner') return rng.range(4.3, 4.8);
  if (type === 'crawler') return Math.min(1.8, 1 + 0.03 * r) * rng.range(0.9, 1.1);
  const w = walkerSpeed(rng, r);
  return type === 'bloater' ? Math.min(2.4, w * 0.8) : w;
}

// 一片木板要拆幾秒（回合越後面拆越快）
export function tearTime(r) {
  return Math.max(0.45, 1.3 - 0.03 * (r - 1));
}

// 下一隻多久之後出現
function spawnGap(r) {
  return Math.max(0.4, 2.2 - 0.08 * (r - 1));
}

// ---------- 開局 ----------

export function setupZombies(world) {
  const rng = new Rng((world.seed + 3131) >>> 0);
  const windows = WINDOWS.map((w, i) => {
    const [dx, dy] = windowOut(w);
    return {
      i, area: w.area, x: w.x, y: w.y, dx, dy,
      ax: w.x + 0.5 + dx * APPROACH, ay: w.y + 0.5 + dy * APPROACH, // 窗外：拆木板的地方
      ix: w.x + 0.5 - dx, iy: w.y + 0.5 - dy, // 窗內：爬進來的地方
      sx: w.x + 0.5 + dx * 7, sy: w.y + 0.5 + dy * 7, // 殭屍出現的地方（窗外的路上）
    };
  });
  const first = rng.int(0, 2); // 一開始在大廳、病房區、車庫院子其中一個
  world.zm = {
    rng,
    round: 0,
    state: 'pre', // pre 第 1 回合之前、active 回合中、break 回合之間、over 結束
    timer: ZM.firstDelay,
    toSpawn: 0, // 這一回合還有幾隻沒出來
    spawnT: 0,
    areas: AREAS.map((a) => a.id === 0), // 開了哪幾區
    doors: BUY_DOORS.map(() => false),
    windows,
    box: { spot: first, uses: 0, moveAfter: rng.int(4, 9), roll: null, away: 0, next: -1 },
    over: null,
    overAt: null,
  };
  world.map.setBlock(BOX_SPOTS[first].x, BOX_SPOTS[first].y, B.MYSTERYBOX);
}

// 開局（和重來）的裝備：老舊手槍＋子彈、小刀、2 顆手榴彈
export function zombieKit(world) {
  const gun = makeItem(world, 'pistol_old');
  return {
    weapons: [null, gun],
    melee: makeItem(world, 'melee_knife'),
    armor: null,
    helmet: null,
    backpack: null,
    inv: [...stacks(world, ammoFor('pistol_old'), reserveFor('pistol_old')), ...stacks(world, 'throw_frag', 2)],
    secure: [],
  };
}

function stacks(world, id, n) {
  const out = [];
  const max = ITEMS[id].stack ?? 1;
  while (n > 0) {
    const k = Math.min(max, n);
    const it = makeItem(world, id, k);
    it.n = k;
    out.push(it);
    n -= k;
  }
  return out;
}

// 大廳的出生點（旁邊沒有人站著的）
export function zombieSpawn(world) {
  for (const s of ASYLUM_SPAWNS) {
    const x = s.x + 0.5;
    const y = s.y + 0.5;
    if (!world.players.some((q) => !q.dead && Math.hypot(q.x - x, q.y - y) < 0.9)) return { x, y };
  }
  return { x: ASYLUM_SPAWNS[0].x + 0.5, y: ASYLUM_SPAWNS[0].y + 0.5 };
}

// ---------- 子彈、槍 ----------

export function ammoFor(id) {
  return defaultAmmo(WEAPONS[id].caliber, 1);
}

// 買槍時給多少備用子彈
export function reserveFor(id) {
  const d = WEAPONS[id];
  if (d.launcher) return 8;
  if (d.type === 'bow') return 20;
  return Math.min(300, Math.max(30, d.mag * 5));
}

function ammoCount(p, ammoId) {
  return p.inv.reduce((s, it) => s + (it.id === ammoId ? it.n : 0), 0);
}

// 子彈是滿的（彈匣滿、備用的也夠）
export function ammoFull(p, id) {
  const w = p.weapons.find((it) => it && it.id === id);
  return Boolean(w) && w.mag >= WEAPONS[id].mag && ammoCount(p, ammoFor(id)) >= reserveFor(id);
}

// 拿到一把槍（牆上買的、神秘箱的）。已經有同一把：補滿子彈。沒有空的位置就換掉手上那一把
export function giveWeapon(world, p, id) {
  let slot = p.weapons.findIndex((w) => w && w.id === id);
  if (slot < 0) {
    slot = !p.weapons[0] ? 0 : !p.weapons[1] ? 1 : p.slot === 1 ? 1 : 0;
    p.weapons[slot] = makeItem(world, id);
  } else {
    p.weapons[slot].mag = WEAPONS[id].mag;
  }
  if (p.reloadSlot === slot) p.reloadT = 0;
  p.slot = slot;
  p.swing = null;
  p.fireCd = Math.max(p.fireCd, 0.35);
  // 同口徑的子彈補到這把槍的量（不會變少）
  const ammoId = ammoFor(id);
  const want = reserveFor(id) - ammoCount(p, ammoId);
  if (want > 0) {
    const max = ITEMS[ammoId].stack ?? 1;
    let left = want;
    for (const it of p.inv) {
      if (it.id !== ammoId || it.n >= max) continue;
      const k = Math.min(max - it.n, left);
      it.n += k;
      left -= k;
    }
    p.inv.push(...stacks(world, ammoId, left));
  }
  world.events.push({ type: 'zgun', id: p.id, weapon: id });
}

function addPoints(world, p, n) {
  if (!p || p.kind !== 'player' || !n) return;
  p.pts = Math.min(9999999, (p.pts ?? 0) + n);
  if (n > 0) p.zearned = (p.zearned ?? 0) + n;
  world.events.push({ type: 'zpts', id: p.id, n });
}

function notice(world, p, text) {
  world.events.push({ type: 'notice', id: p.id, text });
}

// ---------- 按 E：牆上的槍、神秘箱、堵住的門（player.js 呼叫） ----------

export function zombieUse(world, p, t) {
  const zm = world.zm;
  if (!zm || zm.over || p.dead || p.downed) return;
  if (t.kind === 'zbuy') {
    const wb = WALL_BUYS[t.i];
    if (!wb) return;
    const has = p.weapons.some((w) => w && w.id === wb.weapon);
    const price = has ? Math.ceil(wb.price / 2) : wb.price;
    if (has && ammoFull(p, wb.weapon)) return notice(world, p, '子彈已經是滿的');
    if (p.pts < price) return notice(world, p, `分數不夠（要 ${price}）`);
    addPoints(world, p, -price);
    giveWeapon(world, p, wb.weapon);
    world.events.push({ type: 'zbuy', id: p.id, x: wb.x + 0.5, y: wb.y + 0.5 });
  } else if (t.kind === 'zdoor') {
    const i = BUY_DOORS.findIndex((d) => d.id === t.door);
    if (i < 0 || zm.doors[i]) return;
    const d = BUY_DOORS[i];
    if (p.pts < d.price) return notice(world, p, `分數不夠（要 ${d.price}）`);
    addPoints(world, p, -d.price);
    openBuyDoor(world, i, p);
  } else if (t.kind === 'zbox') {
    useBox(world, p);
  }
}

export function openBuyDoor(world, i, by) {
  const zm = world.zm;
  const d = BUY_DOORS[i];
  zm.doors[i] = true;
  for (const c of d.cells) world.map.setBlock(c.x, c.y, B.NONE);
  const fresh = d.areas.filter((a) => !zm.areas[a]);
  for (const a of d.areas) zm.areas[a] = true;
  const c = d.cells[0];
  emitNoise(world, c.x + 0.5, c.y + 0.5, 20, 'door', by ? by.id : -1);
  world.events.push({ type: 'zdoor', door: d.id, x: c.x + 0.5, y: c.y + 0.5, area: fresh.length ? AREAS[fresh[0]].name : '', by: by ? by.id : -1 });
}

function useBox(world, p) {
  const zm = world.zm;
  const box = zm.box;
  if (box.away > 0) return;
  const r = box.roll;
  if (r) {
    if (r.owner !== p.id) return notice(world, p, '別人在抽');
    if (r.t < ZM.boxRoll || r.teddy || !r.weapon) return;
    giveWeapon(world, p, r.weapon);
    box.roll = null;
    return;
  }
  if (p.pts < BOX_PRICE) return notice(world, p, `分數不夠（要 ${BOX_PRICE}）`);
  addPoints(world, p, -BOX_PRICE);
  box.uses++;
  const teddy = box.uses > box.moveAfter; // 抽了幾次之後：抽到熊（退錢，箱子搬家）
  box.roll = { t: 0, owner: p.id, teddy, weapon: teddy ? null : rollBoxWeapon(zm.rng, p) };
  const s = BOX_SPOTS[box.spot];
  world.events.push({ type: 'zbox', x: s.x + 0.5, y: s.y + 0.5, open: true });
}

export function rollBoxWeapon(rng, p) {
  const pool = Object.entries(BOX_POOL).filter(([id]) => !p.weapons.some((w) => w && w.id === id));
  let x = rng.float() * pool.reduce((s, [, w]) => s + w, 0);
  for (const [id, w] of pool) if ((x -= w) < 0) return id;
  return pool[pool.length - 1][0];
}

function updateBox(world, dt) {
  const zm = world.zm;
  const box = zm.box;
  if (box.away > 0) {
    box.away -= dt;
    if (box.away <= 0) {
      box.away = 0;
      box.spot = box.next;
      box.uses = 0;
      box.moveAfter = zm.rng.int(4, 9);
      const s = BOX_SPOTS[box.spot];
      world.map.setBlock(s.x, s.y, B.MYSTERYBOX);
      world.events.push({ type: 'zbox', x: s.x + 0.5, y: s.y + 0.5, arrive: true });
    }
    return;
  }
  const r = box.roll;
  if (!r) return;
  r.t += dt;
  if (r.teddy && r.t >= ZM.boxRoll) {
    // 熊：退錢，箱子飛走，過一下在別的地方出現（可能是還沒開的區域）
    const owner = world.byId.get(r.owner);
    if (owner && owner.kind === 'player') {
      addPoints(world, owner, BOX_PRICE);
      notice(world, owner, '抽到熊：分數退給你，箱子搬到別的地方了');
    }
    const s = BOX_SPOTS[box.spot];
    world.map.setBlock(s.x, s.y, B.NONE);
    world.events.push({ type: 'zbox', x: s.x + 0.5, y: s.y + 0.5, leave: true });
    const others = BOX_SPOTS.map((_, i) => i).filter((i) => i !== box.spot);
    box.next = others[zm.rng.int(0, others.length - 1)];
    box.away = ZM.boxAway;
    box.roll = null;
  } else if (r.t >= ZM.boxRoll + ZM.boxTake) {
    box.roll = null; // 沒拿：槍收回去了
  }
}

// ---------- 修窗戶（按住 E；player.js 每一步呼叫） ----------

export function zombieRepair(world, p, held, dt) {
  if (!held || !world.zm || world.zm.over) {
    p.zrepairT = 0;
    return;
  }
  const t = findInteractable(world, p);
  if (!t || t.kind !== 'zwindow' || t.boards >= 6) {
    p.zrepairT = 0;
    return;
  }
  // 換了一扇窗：重新算（進度不會帶過去）
  const at = t.y * world.map.w + t.x;
  if (p.zrepairAt !== at) {
    p.zrepairAt = at;
    p.zrepairT = 0;
  }
  p.zrepairT = (p.zrepairT ?? 0) + dt;
  if (p.zrepairT < ZM.repairTime) return;
  p.zrepairT = 0;
  const n = t.boards + 1;
  world.map.setBlock(t.x, t.y, B.BOARDS_0 + n);
  emitNoise(world, t.x + 0.5, t.y + 0.5, 10, 'impact', p.id);
  world.events.push({ type: 'zboard', x: t.x + 0.5, y: t.y + 0.5, n, fix: true });
  const add = Math.min(ZM.board, ZM.boardCap - (p.zrepair ?? 0));
  if (add > 0) {
    p.zrepair = (p.zrepair ?? 0) + add;
    addPoints(world, p, add);
  }
}

// ---------- 每一步：回合、出殭屍、分數、神秘箱、回血 ----------

// ev0：這一步的事件從哪裡開始（world.js 傳進來）
export function updateZombieMode(world, dt, ev0) {
  const zm = world.zm;
  scoreEvents(world, ev0);
  cleanup(world);
  if (zm.over) return;
  updateBox(world, dt);
  for (const p of world.players) regen(world, p, dt);
  if (!world.players.length) {
    if (zm.round > 0) gameOver(world, false); // 大家都走了
    return;
  }
  if (world.players.every((p) => p.dead || p.result)) return gameOver(world, false);
  if (zm.state === 'pre' || zm.state === 'break') {
    zm.timer -= dt;
    if (zm.timer <= 0) startRound(world, zm.round + 1);
    return;
  }
  if (zm.toSpawn > 0) {
    zm.spawnT -= dt;
    if (zm.spawnT <= 0) {
      zm.spawnT = spawnGap(zm.round);
      if (aliveCount(world) < ZM.maxAlive && spawnOne(world)) zm.toSpawn--;
    }
  } else if (aliveCount(world) === 0) endRound(world);
}

export function aliveCount(world) {
  let n = 0;
  for (const e of world.entities) if (e.horde && !e.dead && !e.despawn) n++;
  return n;
}

function startRound(world, r) {
  const zm = world.zm;
  zm.round = r;
  zm.state = 'active';
  zm.toSpawn = roundCount(r, world.players.filter((p) => !p.result).length);
  zm.spawnT = 1.5;
  for (const p of world.players) {
    if (p.result) continue;
    if (p.dead) respawn(world, p);
    p.zrepair = 0;
    if (r > 1) giveGrenade(world, p);
  }
  world.events.push({ type: 'zround', round: r });
}

function endRound(world) {
  const zm = world.zm;
  if (zm.round >= ZM.maxRound) return gameOver(world, true);
  zm.state = 'break';
  zm.timer = ZM.breakTime;
  world.events.push({ type: 'zroundEnd', round: zm.round });
}

function gameOver(world, won) {
  const zm = world.zm;
  zm.over = { won, round: zm.round };
  zm.overAt = world.time;
  zm.state = 'over';
  for (const p of world.players) {
    if (p.result) continue;
    p.result = {
      killer: '', weapon: '', rarity: 'common', zombies: true,
      title: won ? `撐過了第 ${ZM.maxRound} 回合！` : `撐到第 ${zm.round} 回合`,
      reason: `殺了 ${p.zkills ?? 0} 隻殭屍，一共拿到 ${p.zearned ?? 0} 分。`,
    };
  }
  world.events.push({ type: 'zover', won: won ? 1 : 0, round: zm.round });
}

// 每一回合多 1 顆手榴彈（最多 4 顆）
function giveGrenade(world, p) {
  const have = p.inv.reduce((s, it) => s + (it.id === 'throw_frag' ? it.n : 0), 0);
  if (have >= ZM.grenadesMax) return;
  const max = ITEMS.throw_frag.stack ?? 1;
  const st = p.inv.find((it) => it.id === 'throw_frag' && it.n < max);
  if (st) st.n++;
  else p.inv.push(...stacks(world, 'throw_frag', 1));
}

// 死掉的人下一回合開始時重來：老舊手槍，分數保留。出現在活著的隊友旁邊（都死了就在大廳）
function respawn(world, p) {
  const mate = world.players.find((q) => q !== p && !q.dead && !q.result && !q.downed);
  let spot = null;
  if (mate) {
    for (let r = 1; r <= 3 && !spot; r++) {
      for (let k = 0; k < 8 && !spot; k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = mate.x + Math.cos(a) * r;
        const y = mate.y + Math.sin(a) * r;
        if (!world.map.isSolid(Math.floor(x), Math.floor(y)) && lineClear(world.map, REACH_BLOCK, mate.x, mate.y, x, y)) spot = { x, y };
      }
    }
  }
  spot ??= zombieSpawn(world);
  Object.assign(p, zombieKit(world), {
    dead: false, hp: p.maxHp, downed: null, x: spot.x, y: spot.y, px: spot.x, py: spot.y, slot: 1, reloadT: 0, fireCd: 0.5, swing: null,
    gibbed: false, recentDmg: 0, using: null, regen: null, burn: null, blind: null, looting: null, reviving: null, bleeding: false, fracture: null,
    stamina: p.staminaMax, exhausted: false, crouching: false, sprinting: false,
  });
  world.events.push({ type: 'zrespawn', id: p.id, x: spot.x, y: spot.y });
}

function regen(world, p, dt) {
  if (p.dead || p.downed || p.result || p.hp >= p.maxHp) return;
  if (world.time - p.lastHitTime < ZM.regenDelay) return;
  p.hp = Math.min(p.maxHp, p.hp + ZM.regenRate * dt);
}

// 這一步的事件：打中、打死殭屍的分數；爆屍死掉就爆炸
function scoreEvents(world, ev0) {
  const evs = world.events;
  const hitOnce = new Set();
  const lastHit = new Map();
  for (let i = Math.max(0, ev0); i < evs.length; i++) {
    const ev = evs[i];
    if (ev.type === 'hit') {
      const t = world.byId.get(ev.id);
      const by = world.byId.get(ev.by);
      if (!t || !t.horde || !by || by.kind !== 'player') continue;
      lastHit.set(ev.id, ev);
      const k = `${ev.id}:${ev.by}`;
      if (!hitOnce.has(k)) {
        hitOnce.add(k);
        addPoints(world, by, ZM.hit);
      }
    } else if (ev.type === 'death') {
      const t = world.byId.get(ev.id);
      if (!t || !t.horde) continue;
      if (ENEMIES[t.type].explode && !t.exploded) {
        t.exploded = true;
        explode(world, t, ev.by); // 會再推進新的事件（被炸死的殭屍），這個迴圈接著處理
      }
      const by = world.byId.get(ev.by);
      if (!by || by.kind !== 'player') continue;
      const h = lastHit.get(ev.id);
      addPoints(world, by, ZM.kill + (h && h.melee ? ZM.melee : h && h.headshot ? ZM.head : 0));
      by.zkills = (by.zkills ?? 0) + 1;
    }
  }
}

// 爆屍死掉：爆炸。炸到的人算爆屍的，炸到的殭屍算打死爆屍的人的（分數）
function explode(world, z, killerId) {
  const ex = ENEMIES[z.type].explode;
  const def = (EXPLODE_DEFS[z.type] ??= { name: ex.name, rarity: 'common', kind: 'explode' });
  emitNoise(world, z.x, z.y, 40, 'explosion', z.id);
  world.events.push({ type: 'explode', x: z.x, y: z.y, radius: ex.radius });
  const killer = world.byId.get(killerId);
  const credit = killer && killer.kind === 'player' ? { id: killer.id, kind: 'player', name: killer.name, x: z.x, y: z.y } : { id: z.id, kind: 'npc', name: z.name, type: z.type, x: z.x, y: z.y };
  const blame = { id: z.id, kind: 'npc', name: z.name, type: z.type, x: z.x, y: z.y };
  const zdmg = roundHp(world.zm.round) * 0.6;
  for (const e of world.entities.slice()) {
    if (e === z || e.dead || e.despawn || (e.kind !== 'player' && !e.horde)) continue;
    const d = Math.hypot(e.x - z.x, e.y - z.y);
    if (d > ex.radius || !lineClear(world.map, BULLETPROOF, z.x, z.y, e.x, e.y)) continue;
    const k = d < 1 ? 1 : 1 - ((d - 1) / (ex.radius - 1)) * 0.6;
    if (e.kind === 'player') applyDamage(world, e, ex.damage * k, 3, false, 1, blame, def, 1, 0, false, true);
    else applyDamage(world, e, zdmg * k, 3, false, 1, credit, def, 1, 0, false, true);
  }
}

// 屍體過一陣子就消失；卡住換掉的殭屍拿掉
function cleanup(world) {
  const gone = (e) => e.horde && (e.despawn || (e.dead && world.time - e.deathTime > ZM.bodies));
  if (!world.entities.some(gone)) return;
  world.entities = world.entities.filter((e) => {
    if (!gone(e)) return true;
    world.byId.delete(e.id);
    return false;
  });
}

// 出一隻：挑開著的區域的窗戶，離玩家越近越容易
function spawnOne(world) {
  const zm = world.zm;
  const open = zm.windows.filter((w) => zm.areas[w.area]);
  if (!open.length) return false;
  const live = world.players.filter((p) => !p.dead && !p.result);
  const weight = open.map((w) => {
    const d = live.length ? Math.min(...live.map((p) => Math.hypot(p.x - w.x, p.y - w.y))) : 20;
    return 1 / (1 + (d / 10) ** 2);
  });
  let x = zm.rng.float() * weight.reduce((s, v) => s + v, 0);
  let w = open[open.length - 1];
  for (let i = 0; i < open.length; i++) if ((x -= weight[i]) < 0) {
    w = open[i];
    break;
  }
  const type = pickType(zm.rng, zm.round);
  const side = zm.rng.range(-1.2, 1.2);
  const sx = w.sx + (w.dy ? side : 0);
  const sy = w.sy + (w.dx ? side : 0);
  const e = addEntity(world, combatant(makeBeast(type, { x: sx, y: sy, angle: Math.atan2(-w.dy, -w.dx) }, zm.rng)));
  const hp = Math.max(1, Math.round(roundHp(zm.round) * HP_MUL[type]));
  Object.assign(e, {
    horde: true, hp, maxHp: hp, lastHp: hp, speed: speedFor(type, zm.rng, zm.round), dmg: DMG[type],
    zstate: 'out', win: w.i, tearT: 0, climbT: 0, groanT: zm.rng.range(1, 6), prog: { x: sx, y: sy, t: world.time },
  });
  return true;
}

// ---------- 每一隻殭屍 ----------
//   out 從窗外的路走向窗戶 → tear 拆木板（窗邊有人就抓他）→ climb 爬進來 → in 追最近的玩家（beasts.js，一直知道你在哪）

export function updateZombie(world, e, dt) {
  const zm = world.zm;
  if (e.dead || e.despawn || !zm) return;
  if (e.zstate === 'in') {
    const t = nearestStanding(world, e);
    e.rageId = t ? t.id : null;
    updateBeast(world, e, dt);
    stuckCheck(world, e);
    return;
  }
  const def = ENEMIES[e.type];
  const w = zm.windows[e.win];
  const bx = e.x;
  const by = e.y;
  if (e.bite) updateSwipe(world, e, def, w, dt);
  if (e.zstate === 'climb') {
    e.climbT += dt;
    const k = Math.min(1, e.climbT / (CLIMB[e.type] ?? 1.2));
    e.x = w.ax + (w.ix - w.ax) * k;
    e.y = w.ay + (w.iy - w.ay) * k;
    e.angle = Math.atan2(-w.dy, -w.dx);
    if (k >= 1) {
      e.zstate = 'in';
      e.state = 'idle';
      e.goal = null;
      e.path = null;
      e.bite = null;
      e.prog = { x: e.x, y: e.y, t: world.time };
    }
    e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
    return;
  }
  groan(world, e, dt);
  const d = Math.hypot(w.ax - e.x, w.ay - e.y);
  if (e.zstate === 'out') {
    if (d < 0.45) e.zstate = 'tear';
    else walkTo(world, e, w.ax, w.ay, dt);
    separate(world, e);
  } else if (e.zstate === 'tear') {
    if (d > 0.9) e.zstate = 'out'; // 被擠開了
    else tear(world, e, def, w, d, dt);
  }
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  stuckCheck(world, e);
}

function tear(world, e, def, w, d, dt) {
  const zm = world.zm;
  if (!e.bite) turnToward(e, Math.atan2(-w.dy, -w.dx), e.turnRate * dt);
  if (e.bite) return;
  // 窗邊有人：先抓他
  const p = playerAtWindow(world, e);
  if (p) {
    e.targetId = p.id;
    e.bite = { t: 0, struck: false };
    world.events.push({ type: 'lunge', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle });
    return;
  }
  if (!frontOf(world, e, w)) {
    // 前面有別隻在拆：往前擠一點
    if (d > 0.3) walkTo(world, e, w.ax, w.ay, dt);
    separate(world, e);
    return;
  }
  const n = boardsAt(world.map.getBlock(w.x, w.y));
  if (n > 0) {
    e.tearT += dt;
    if (e.tearT >= tearTime(zm.round)) {
      e.tearT = 0;
      world.map.setBlock(w.x, w.y, B.BOARDS_0 + n - 1);
      emitNoise(world, w.x + 0.5, w.y + 0.5, 14, 'impact', e.id);
      world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n: n - 1 });
    }
  } else if (n === 0) {
    e.zstate = 'climb';
    e.climbT = 0;
    e.tearT = 0;
    e.x = w.ax;
    e.y = w.ay;
  }
}

// 窗外的殭屍抓窗內的人：有一小段準備動作（看得到、躲得掉）
function updateSwipe(world, e, def, w, dt) {
  const a = def.attack;
  e.bite.t += dt;
  if (!e.bite.struck && e.bite.t >= a.windup) {
    e.bite.struck = true;
    const t = world.byId.get(e.targetId);
    const hit = t && standing(t) && Math.hypot(t.x - e.x, t.y - e.y) <= SWIPE_REACH + 0.1 && lineClear(world.map, REACH_BLOCK, e.x, e.y, t.x, t.y);
    world.events.push({ type: 'bite', id: e.id, beast: e.type, x: e.x, y: e.y, angle: e.angle, hit: Boolean(hit) });
    if (hit) {
      const atk = (SWIPE_DEFS[e.type] ??= { name: a.name, rarity: 'common' });
      dealDamage(world, t, e.dmg ?? a.damage, e, atk, { melee: true, bleed: 0 });
    }
  }
  if (e.bite.t >= a.windup + a.recover) e.bite = null;
}

const standing = (q) => q && q.kind === 'player' && !q.dead && !q.result && !q.downed;

function playerAtWindow(world, e) {
  for (const q of world.players) {
    if (!standing(q) || Math.hypot(q.x - e.x, q.y - e.y) > SWIPE_REACH) continue;
    if (lineClear(world.map, REACH_BLOCK, e.x, e.y, q.x, q.y)) return q;
  }
  return null;
}

// 這扇窗前面最靠近窗戶的那一隻（只有牠在拆，其他的排隊）
function frontOf(world, e, w) {
  const de = Math.hypot(e.x - w.ax, e.y - w.ay);
  for (const o of world.entities) {
    if (o === e || !o.horde || o.dead || o.despawn || o.win !== w.i || (o.zstate !== 'tear' && o.zstate !== 'climb')) continue;
    if (o.zstate === 'climb') return false;
    const d = Math.hypot(o.x - w.ax, o.y - w.ay);
    if (d < de || (d === de && o.id < e.id)) return false;
  }
  return true;
}

function nearestStanding(world, e) {
  let best = null;
  let bd = Infinity;
  for (const q of world.players) {
    if (!standing(q)) continue;
    const d = Math.hypot(q.x - e.x, q.y - e.y);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

function walkTo(world, e, x, y, dt) {
  if (walkableLine(world.map, e.x, e.y, x, y, e.radius)) {
    const dx = x - e.x;
    const dy = y - e.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return;
    turnToward(e, Math.atan2(dy, dx), e.turnRate * dt);
    const step = Math.min(len, e.speed * dt);
    moveCircle(world.map, e, (dx / len) * step, (dy / len) * step, e.radius);
    e.path = null;
    e.goal = null;
    return;
  }
  if (!e.goal || Math.hypot(e.goal.x - x, e.goal.y - y) > 0.5) {
    e.goal = { x, y };
    e.path = null;
    e.repathT = 0;
  }
  followPath(world, e, e.speed, dt, true);
}

// 平常的低吼（聽得到就知道窗外有）
function groan(world, e, dt) {
  e.groanT -= dt;
  if (e.groanT > 0) return;
  e.groanT = world.zm.rng.range(4, 9);
  emitNoise(world, e.x, e.y, 10, 'groan', e.id);
}

// 卡住了（很久沒有前進，附近也沒有人）：拿掉，這一回合再出一隻
function stuckCheck(world, e) {
  if (Math.hypot(e.x - e.prog.x, e.y - e.prog.y) > 2 || e.zstate === 'tear' || world.players.some((q) => standing(q) && Math.hypot(q.x - e.x, q.y - e.y) < 5)) {
    e.prog = { x: e.x, y: e.y, t: world.time };
    return;
  }
  if (world.time - e.prog.t < ZM.stuck) return;
  e.despawn = true;
  world.zm.toSpawn++;
}

// ---------- 給介面：面前的東西（containers.js 的 findInteractable 呼叫） ----------

export function zombieTargetAt(world, p, x, y, b) {
  const zm = world.zm;
  if (b >= B.BOARDS_0 && b <= B.BOARDS_6) return { kind: 'zwindow', x, y, boards: b - B.BOARDS_0 };
  if (b === B.WALLBUY) {
    const i = WALL_BUYS.findIndex((g) => g.x === x && g.y === y);
    if (i < 0) return null;
    const wb = WALL_BUYS[i];
    const has = p.weapons.some((w) => w && w.id === wb.weapon);
    return { kind: 'zbuy', i, x, y, weapon: wb.weapon, price: has ? Math.ceil(wb.price / 2) : wb.price, has };
  }
  if (b === B.BUYDOOR) {
    const d = BUY_DOORS.find((k) => k.cells.some((c) => c.x === x && c.y === y));
    if (!d) return null;
    const other = d.areas.find((a) => !zm?.areas[a]) ?? d.areas[1];
    return { kind: 'zdoor', door: d.id, x, y, price: d.price, area: AREAS[other].name };
  }
  if (b === B.MYSTERYBOX) {
    const r = zm?.box.roll;
    return { kind: 'zbox', x, y, price: BOX_PRICE, rolling: Boolean(r), mine: Boolean(r) && r.owner === p.id, ready: Boolean(r) && r.t >= ZM.boxRoll && !r.teddy, weapon: r && r.t >= ZM.boxRoll ? r.weapon : null };
  }
  return null;
}

// 現在的殭屍數量（還沒出來的＋場上的）
export function zombiesLeft(world) {
  const zm = world.zm;
  if (!zm || zm.state !== 'active') return 0;
  if (world.mirror) return zm.left ?? 0; // 加入的人：房主算好送來的
  return zm.toSpawn + aliveCount(world);
}

// 測試、除錯用：直接跳到第幾回合
export function skipToRound(world, r) {
  const zm = world.zm;
  for (const e of world.entities) if (e.horde && !e.dead) e.despawn = true;
  zm.round = r - 1;
  zm.state = 'break';
  zm.timer = 0;
}
