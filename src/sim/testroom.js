import { GameMap } from './map.js';
import { F, B } from './tiles.js';
import { createWorld, addPlayer, addTarget, removePlayer, spawnEnemy } from './world.js';
import { ITEMS, WEAPONS, defaultAmmo } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { makeItem, addItem } from './inventory.js';
import { dropToGround, restockContainers } from './containers.js';
import { RANGE_ARMORS } from './profile.js';
import { Rng } from './rng.js';
import { ZOMBIE_MAP } from '../data/maps.js';
import { BUY_DOORS, PERKS, TURRET_MAX_LV } from '../data/asylum.js';
import { SPECIALS } from '../data/specials.js';
import { revive } from './combat.js';
import { skipToRound, openBuyDoor, testZombie, testPap, applyPerks, addDrop, addPoints, giveWeapon, DROP_KINDS, HP_MUL, MINI_BOSSES, BIG_BOSSES, FINAL_BOSS, BOX_POOL, TURRET, FLAME } from './zombies.js';

// 測試房間（0.50）：要密碼才進得去的小地圖，什麼東西都拿得到、什麼敵人都叫得出來，也可以直接開殭屍模式的第幾回合。
// 只在這台電腦上跑（單人）：不標記「在一局裡」，裡面的東西帶不出去，存檔不會變。
// 面板在 src/ui/testpanel.js（P 打開），進出在 main.js。地圖不在 data/maps.js 的清單裡：連線收到的地圖 id 永遠變不成測試房間

export const TEST_W = 64;
export const TEST_H = 44;
export const TEST_SPAWN = { x: 14.5, y: 12.5 };
export const TEST_ROOM = {
  id: 'testroom', name: '測試房間', w: TEST_W, h: TEST_H, spawns: [{ id: 'T1', x: 14, y: 12 }], extracts: [], raidTime: Infinity, test: true,
  desc: '測試房間：大廳（各種箱子、上鎖的小房間）、東邊的靶場、南邊的院子（樹、灌木、水池、圍籬、沙包、廢車、小倉庫）。',
};

// 進測試房間的密碼：只存雜湊（原始碼裡看不到密碼）。這只是一道門：測試房間只在這台電腦上跑，東西帶不出去、存檔不會變
const PW_SALT = 'mist-forest-test:';
const PW_HASH = 0xf5933787;
export function testPassword(s) {
  if (typeof s !== 'string' || s.length > 32) return false;
  let h = 0x811c9dc5;
  for (const c of PW_SALT + s.trim()) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h === PW_HASH;
}

// ---------- 地圖 ----------

export function generateTestRoom() {
  const map = new GameMap(TEST_W, TEST_H);
  const rect = (x0, y0, w, h, fn) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) fn(x, y);
  };
  const floor = (x, y, w, h, f) => rect(x, y, w, h, (xx, yy) => map.setFloor(xx, yy, f));
  const walls = (x, y, w, h) => rect(x, y, w, h, (xx, yy) => {
    if (xx === x || yy === y || xx === x + w - 1 || yy === y + h - 1) map.setBlock(xx, yy, B.WALL);
  });
  const put = (b, ...cells) => {
    for (const [x, y] of cells) map.setBlock(x, y, b);
  };
  walls(0, 0, TEST_W, TEST_H);

  // 大廳（出生的地方）：北邊一排各種箱子，東北角是上鎖的小房間（雷達站機房鑰匙）
  floor(4, 4, 22, 14, F.WOOD);
  walls(3, 3, 24, 16);
  put(B.DOOR, [14, 18], [26, 10]);
  put(B.WINDOW, [18, 3], [19, 3], [3, 10], [3, 11]);
  put(B.CRATE, [5, 4], [15, 4]);
  put(B.CABINET, [7, 4]);
  put(B.MEDBOX, [9, 4]);
  put(B.GUNBOX, [11, 4]);
  put(B.SAFE, [13, 4]);
  for (let y = 4; y <= 8; y++) map.setBlock(20, y, B.WALL);
  for (let x = 20; x <= 25; x++) map.setBlock(x, 8, B.WALL);
  put(B.LOCKED, [22, 8]);
  put(B.SAFE, [22, 5]);
  put(B.GUNBOX, [24, 5]);
  const locks = [{ x: 22, y: 8, lock: ITEMS.key_radar.lock }];

  // 東邊的靶場：水泥地，靶子在 x = 50（防彈衣 0～6 級各一個，見 createTestRoom），後面一道牆擋子彈；中間有沙包
  floor(27, 1, 36, 16, F.CONCRETE);
  floor(27, 10, 2, 2, F.CONCRETE);
  for (let y = 1; y <= 16; y++) map.setBlock(54, y, B.WALL);
  put(B.BARRIER, [34, 4], [34, 5], [34, 12], [34, 13], [42, 8], [42, 9]);

  // 南邊的院子：碎石路、樹林、灌木、水池（中間是深水）、圍籬、沙包圍起來的掩體、廢車、小倉庫
  floor(14, 19, 2, 23, F.GRAVEL);
  rect(4, 22, 9, 11, (x, y) => {
    if ((x * 7 + y * 3) % 5 === 0) map.setBlock(x, y, B.TREE);
    else if ((x + y * 2) % 7 === 0) map.setBlock(x, y, B.BUSH);
  });
  rect(18, 22, 8, 7, (x, y) => {
    if ((x + y) % 2 === 0) map.setBlock(x, y, B.BUSH);
  });
  put(B.ROCK, [20, 33], [22, 35], [6, 38]);
  rect(38, 21, 13, 10, (x, y) => {
    const dx = (x - 44) / 6.5;
    const dy = (y - 25.5) / 5;
    if (dx * dx + dy * dy <= 1) map.setFloor(x, y, F.WATER);
    if (dx * dx + dy * dy <= 0.3) map.setBlock(x, y, B.DEEP);
  });
  for (let x = 26; x <= 36; x++) map.setBlock(x, 33, B.FENCE);
  floor(26, 34, 11, 8, F.DIRT);
  for (let x = 28; x <= 34; x++) map.setBlock(x, 36, B.BARRIER);
  put(B.BARRIER, [28, 37], [28, 38], [28, 39], [34, 37], [34, 38], [34, 39]);
  put(B.WRECK, [54, 24], [55, 24], [56, 24]);
  floor(51, 34, 9, 7, F.CONCRETE);
  walls(50, 33, 11, 9);
  put(B.DOOR, [50, 37]);
  put(B.WINDOW, [55, 33]);
  put(B.CRATE, [52, 35], [58, 35]);
  put(B.MEDBOX, [58, 39]);
  put(B.STASH, [8, 36], [24, 40]);
  return { map, spawn: { ...TEST_SPAWN }, npcSpawns: [], locks };
}

// 靶子：沒有防彈衣、1～6 級各一個（同一級有好幾件就用第一件）
function rangeArmors() {
  const out = [null];
  for (const id of RANGE_ARMORS) if (id && !out.some((x) => x && ITEMS[x].cls === ITEMS[id].cls)) out.push(id);
  return out;
}

// opts：帶進來的裝備、安全屋升級（和平常出發一樣；裡面的東西不會存回去）
export function createTestRoom(seed, opts = {}) {
  const world = createWorld(seed, generateTestRoom(), { def: TEST_ROOM, loadout: opts.loadout, upgrades: opts.upgrades });
  world.test = { god: false, ammo: false, frozen: false, see: false };
  world.testRng = new Rng((seed + 2468) >>> 0);
  world.player.angle = world.player.pangle = 0;
  world.targets = rangeArmors().map((id, i) => addTarget(world, 50.5, 3.6 + i * 1.6, id));
  return world;
}

// 殭屍模式的測試：round 從第幾回合開始（1 = 照平常開局）、pts 分數、doors 堵住的門全開、power 有電
export function createTestZombies(seed, opts = {}) {
  const world = createWorld(seed, null, { map: ZOMBIE_MAP });
  world.test = { god: false, ammo: false, frozen: false, see: false };
  world.testRng = new Rng((seed + 2468) >>> 0);
  const zm = world.zm;
  const p = world.player;
  const round = Math.max(1, Math.min(50, Math.round(Number(opts.round) || 1)));
  p.pts = Math.max(0, Math.min(1e7, Math.round(Number(opts.pts) || 0)));
  if (opts.doors) BUY_DOORS.forEach((_, i) => openBuyDoor(world, i, null));
  if (opts.power) zm.power = true;
  if (round > 1) zSkip(world, round);
  world.events.length = 0;
  return world;
}

// ---------- 給東西、叫敵人 ----------

// 測試房間拿得到的東西：主遊戲的全部（殭屍模式專用的另外在殭屍模式的分頁給）
export function testItems(cat) {
  return Object.values(ITEMS).filter((d) => !d.zombieOnly && (cat === 'gear' ? ['armor', 'helmet', 'backpack'].includes(d.cat) : d.cat === cat));
}

// 給一疊（槍：彈匣是滿的；子彈、醫療品：一整疊）。背包放不下的放在腳下。回傳 { name, n, dropped }，給不了是 null
export function giveItem(world, p, id) {
  const d = ITEMS[id];
  if (!Object.hasOwn(ITEMS, id) || d.zombieOnly || p.dead) return null;
  const n = d.stack;
  const it = makeItem(world, id, n);
  const left = addItem(world, p, it);
  if (left > 0 && !dropToGround(world, p.x, p.y, it)) return { name: d.name, n, dropped: left, lost: true };
  return { name: d.name, n, dropped: left };
}

// 身上每一把槍的子彈各一疊（彈匣裡裝的那一種）
export function giveAmmoForGuns(world, p) {
  const ids = new Set();
  for (const w of p.weapons) if (w && WEAPONS[w.id]) ids.add(w.ammoId ?? defaultAmmo(WEAPONS[w.id].caliber));
  for (const id of ids) if (id) giveItem(world, p, id);
  return ids.size;
}

export function clearBag(p) {
  const n = p.inv.length;
  p.inv.splice(0);
  p.using = null;
  return n;
}

// 主遊戲的敵人（殭屍模式的殭屍另外列）
export const TEST_ENEMIES = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].horde && !ENEMIES[k].civ && !ENEMIES[k].passenger); // 0.94 火車模式的乘客也不算 // 平民只有搶劫模式有（AI 在 heist.js）
// 殭屍模式：一般的殭屍、Boss（加班回合的 AI wang 要從「下一回合加班」叫；縫合怪的碎塊是縫合怪打死才有）
export const TEST_ZOMBIES = Object.keys(HP_MUL);
export const TEST_BOSSES = [...MINI_BOSSES, ...BIG_BOSSES, FINAL_BOSS];
export const TEST_ZGUNS = Object.keys(BOX_POOL);

// 面前的空地：從身邊往面向的方向走，撞到牆、箱子之前最遠的那一點（最多 dist 格），四周要空得下一個人。
// 面前沒有（貼著牆、箱子）：在身邊一圈一圈找，中間沒有被擋住的空地；都沒有就是自己站的地方
function spotAhead(world, p, dist) {
  const map = world.map;
  const free = (x, y) => [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45], [0, 0]].every(([dx, dy]) => !map.isSolid(Math.floor(x + dx), Math.floor(y + dy)));
  const open = (a, r) => {
    for (let s = 0.25; s < r; s += 0.25) if (map.isSolid(Math.floor(p.x + Math.cos(a) * s), Math.floor(p.y + Math.sin(a) * s))) return false;
    return true;
  };
  let best = null;
  for (let r = 1; r <= dist; r += 0.5) {
    const x = p.x + Math.cos(p.angle) * r;
    const y = p.y + Math.sin(p.angle) * r;
    if (map.isSolid(Math.floor(x), Math.floor(y))) break;
    if (r >= 1.5 && free(x, y)) best = { x, y };
  }
  if (best) return best;
  for (let r = 1.5; r <= 4; r += 0.5) {
    for (let k = 1; k < 16; k++) {
      const a = p.angle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8); // 先找面前左右兩邊，再往後
      const x = p.x + Math.cos(a) * r;
      const y = p.y + Math.sin(a) * r;
      if (free(x, y) && open(a, r)) return { x, y };
    }
  }
  return { x: p.x, y: p.y };
}

// 在面前叫一個敵人（殭屍模式：殭屍）。world.test.frozen：站著不動（當活的靶子）
export function spawnTestEnemy(world, p, type) {
  const at = spotAhead(world, p, 6);
  const face = Math.atan2(p.y - at.y, p.x - at.x);
  const e = world.zm ? testZombie(world, type, at.x, at.y) : spawnEnemy(world, type, at.x, at.y, face);
  if (!e) return null;
  e.angle = e.pangle = e.look = face;
  if (world.test?.frozen) e.frozen = true;
  return e;
}

// 敵人、屍體、地上的東西全部清掉（殭屍模式：場上的殭屍消失，Boss 也是）
export function clearEnemies(world) {
  let n = 0;
  if (world.zm) {
    for (const e of world.entities) {
      if (!e.horde || e.dead || e.despawn) continue;
      e.despawn = true;
      n++;
    }
    world.zm.bossPending = null;
    return n;
  }
  for (let i = world.entities.length - 1; i >= 0; i--) {
    const e = world.entities[i];
    const body = e.kind === 'player' && e.dead && !world.players.includes(e); // 重來之前的自己
    if (e.kind !== 'npc' && !body) continue;
    world.entities.splice(i, 1);
    world.byId.delete(e.id);
    if (e.kind === 'npc' && !e.dead) n++;
  }
  for (let i = world.containers.length - 1; i >= 0; i--) {
    const c = world.containers[i];
    if (c.kind !== 'corpse' && c.kind !== 'pile') continue;
    world.containers.splice(i, 1);
    world.containerById.delete(c.id);
  }
  for (const p of world.players) if (p.looting !== null && !world.containerById.has(p.looting)) p.looting = null;
  return n;
}

export function restock(world) {
  return restockContainers(world, world.testRng);
}

// ---------- 自己 ----------

// 生命、體力回滿，流血、骨折、著火、閃光、針劑和副作用都清掉（倒地的也扶起來）
export function healTester(world, p) {
  if (p.dead) return;
  if (p.downed) revive(world, p, p);
  Object.assign(p, { hp: p.maxHp, bleeding: false, fracture: null, burn: null, blind: null, regen: null, stims: [], sides: [], stamina: p.staminaMax, exhausted: false, staminaDelay: 0 });
}

export function hurtTester(world, p, what) {
  if (p.dead) return;
  if (what === 'hp') p.hp = Math.max(1, p.hp - 30);
  else if (what === 'bleed' && p.canBleed && !p.bleeding) {
    p.bleeding = true;
    world.events.push({ type: 'bleedStart', id: p.id });
  } else if ((what === 'leg' || what === 'arm') && p.canBleed) {
    p.fracture = { leg: Boolean(p.fracture?.leg) || what === 'leg', arm: Boolean(p.fracture?.arm) || what === 'arm' };
    world.events.push({ type: 'fracture', id: p.id, limb: what });
  } else if (what === 'blind') p.blind = { t: 3, max: 3 };
}

export function toSpawn(world, p) {
  if (p.dead) return;
  p.x = p.px = world.spawn.x;
  p.y = p.py = world.spawn.y;
  p.looting = null;
}

// 「子彈無限」：換彈不用子彈（敵人本來就是這樣）
export function setInfiniteAmmo(world, on) {
  world.test.ammo = Boolean(on);
  for (const p of world.players) p.infiniteAmmo = world.test.ammo || undefined;
}

// 死了：在出生點重來（屍體留在原地，身上的東西可以去撿回來）。opts：重來時帶的裝備（和進來的時候一樣）
export function respawnTester(world, opts = {}) {
  const old = world.player;
  removePlayer(world, old.id);
  const p = addPlayer(world, { spawn: { ...world.spawn }, name: old.name, loadout: opts.loadout, upgrades: opts.upgrades });
  p.color = old.color;
  p.angle = p.pangle = 0;
  if (world.test.ammo) p.infiniteAmmo = true;
  world.player = p;
  return p;
}

// ---------- 殭屍模式 ----------

// 跳回合：這一回合的特殊回合、加班回合直接收掉（平常是回合結束時收的），下一個特殊回合排在跳過去的回合後面
export function zSkip(world, r) {
  const round = Math.max(1, Math.min(50, Math.round(r)));
  const zm = world.zm;
  skipToRound(world, round);
  Object.assign(zm, { ot: null, sp: null, dogs: false, hordeT: 0, bossPending: null });
  if (zm.dogRound <= round) zm.dogRound = round + zm.rng.int(4, 6);
}

export function zPoints(world, p, n) {
  addPoints(world, p, n, false);
}

// 叫 Boss 出來（場上已經有就不行）；回合之間叫：這一回合變成只有 Boss（打倒就到下一回合）
export function zBoss(world, type) {
  const zm = world.zm;
  if (!TEST_BOSSES.includes(type)) return '不是 Boss';
  // 場上還有 Boss（縫合怪裂開的碎塊、加班回合的人也算）：不能再叫，不然打倒的獎勵會算到新的那一隻
  if (zm.bossPending || world.entities.some((e) => e.horde && (e.zboss || e.ot) && !e.dead && !e.despawn)) return '場上已經有 Boss 了';
  if (zm.round < 1) zm.round = 1;
  if (zm.state !== 'active') Object.assign(zm, { state: 'active', toSpawn: 0, spawnT: 1, sp: null, dogs: false });
  zm.bossPending = { type, t: 0, tries: 9 };
  return null;
}

export function zDrop(world, p, kind) {
  if (!DROP_KINDS.includes(kind)) return;
  const at = spotAhead(world, p, 2);
  addDrop(world, kind, at.x, at.y);
}

export function zGun(world, p, id) {
  if (!TEST_ZGUNS.includes(id)) return;
  giveWeapon(world, p, id);
}

export { testPap as zPap };

// 能力飲料：喝、吐掉（測試房間不限種數）
export function zPerk(world, p, id) {
  if (!Object.hasOwn(PERKS, id)) return;
  p.perks ??= [];
  const before = p.maxHp;
  if (p.perks.includes(id)) {
    p.perks = p.perks.filter((k) => k !== id);
    if (id === 'mule') {
      p.weapons.length = 2;
      if (p.slot === 2) p.slot = 0;
    }
  } else {
    p.perks.push(id);
    world.events.push({ type: 'zperk', id: p.id, perk: id });
  }
  applyPerks(p);
  if (p.maxHp > before) p.hp += p.maxHp - before;
}

// 身上多一座機槍塔／火焰塔（lv 級），按 B 放下
export function zTurret(p, kind, lv) {
  if ((p.zturret ?? 0) > 0) return '身上已經有一座了（按 B 放下）';
  const flame = kind === 'flame';
  p.zturret = flame ? 2 : 1;
  p.zturretHp = flame ? FLAME.hp : TURRET.hp;
  p.zturretFuel = FLAME.fuel;
  p.zturretLv = Math.max(1, Math.min(TURRET_MAX_LV, Math.round(Number(lv) || 1)));
  return null;
}

// 有電（停電也一起結束）
export function zPower(world, p) {
  const zm = world.zm;
  zm.dark = 0;
  if (zm.power) return;
  zm.power = true;
  world.events.push({ type: 'zpower', by: p.id });
}

export function zDoors(world) {
  BUY_DOORS.forEach((_, i) => {
    if (!world.zm.doors[i]) openBuyDoor(world, i, null);
  });
}

export function zSpecial(world, k) {
  if (!Object.hasOwn(SPECIALS, k)) return;
  world.zm.spForce = k;
}

export function zOvertime(world) {
  world.zm.otForce = true;
}

// 這一回合不再出新的殭屍（場上的打完就到下一回合）
export function zStop(world) {
  world.zm.toSpawn = 0;
}
