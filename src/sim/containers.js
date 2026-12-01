import { PLAYER } from '../config.js';
import { climbTarget, craneTarget } from './trainmapfx.js';
import { ITEMS, RARITY, AMMO } from '../data/items.js';
import { CONTAINERS, NPC_CARRY, AMMO_ROLL, EXTRA_LOOT, SITE_LOOT, EXTRA_DROPS, ATT_LOOSE, ATT_FOUND_GUN, ATT_NPC, ATT_RARITY, EXTRA_GEAR, FIND_LOOT, FIND_SITE, FIND_DROPS, SITE_REPLACE, GUNBOX_RARITY, FIND_WEAPON_MUL, MED_LOOT, MED_SITE, MED_DROPS, NEEDLE_MIX, NEEDLE_DROPS, NEEDLE_LOOT, NEEDLE_SITE, SEWER_LOOT, MAP_FINDS, SEWER_FINDS, GOLD_FINDS, GOLD_AMMO, GOLD_AMMO_N } from '../data/loot.js';
import { ENEMIES } from '../data/enemies.js';
import { inSewer } from './zones.js';
import { ATTACHMENTS } from '../data/items.js';
import { attFits } from '../data/attachments.js';
import { B, CONTAINER_KIND, REACH_BLOCK } from './tiles.js';
import { castRayMask, angleDiff } from './visibility.js';
import { makeItem, sameStack } from './inventory.js';
import { emitNoise } from './noise.js';
import { lockAt, keyFor } from './doors.js';
import { AFFIX_CATS, FOUND_AFFIX_CHANCE, rollAffixes } from '../data/affixes.js';
import { weaponStats } from './stats.js';
import { zombieTargetAt, fuelPct, FUEL_ASK, upgradePrice, turretLevel } from './zombies.js';
import { heistTargets } from './heist.js';
import { inTrain } from './trainloot.js';
import { PASS_TYPES } from '../data/trainpass.js';
import { TURRET_FIX, FLAME_FIX, FLAME_FUEL, TURRET_MAX_LV } from '../data/asylum.js';
import { slotsLeft } from './stash.js';

// 容器（純邏輯）：地圖上的木箱、櫃子…、倒下的人、丟在地上的東西。
// 容器：{ id, kind, x, y, tile?, items: [...], revealed: 已揭露幾件, searchT: 目前這件搜了多久 }

const reachRay = { dist: 0, tx: 0, ty: 0, hit: false };

// 依類別分好的物品清單（掉落用）。special 的物品只有特定敵人身上有，箱子裡不會出現
const POOLS = {};
for (const d of Object.values(ITEMS)) if (!d.special && !d.noPool) (POOLS[d.cat] ??= []).push(d);

export function pickWeighted(rng, table) {
  const entries = Object.entries(table).filter(([, w]) => w > 0);
  let r = rng.float() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) {
    r -= w;
    if (r < 0) return k;
  }
  return entries[entries.length - 1][0];
}

// 抽一件物品：先抽類別，再抽稀有度（只從這個類別有的稀有度裡抽），最後隨機一件
export function rollItem(world, rng, cats, rarityTable) {
  const pool = POOLS[pickWeighted(rng, cats)];
  const byRarity = {};
  for (const d of pool) (byRarity[d.rarity] ??= []).push(d);
  const table = {};
  for (const [r, w] of Object.entries(rarityTable)) if (byRarity[r] && w > 0) table[r] = w;
  const list = Object.keys(table).length ? byRarity[pickWeighted(rng, table)] : pool;
  const d = list[Math.floor(rng.float() * list.length)];
  const it = makeItem(world, d.id, 1);
  if (d.cat === 'ammo') {
    const [lo, hi] = AMMO_ROLL[d.caliber] ?? AMMO_ROLL.default;
    it.n = rng.int(lo, hi);
  }
  else if (d.cat === 'valuable' || d.cat === 'material') it.n = rng.int(1, Math.max(1, Math.ceil(d.stack / 3)));
  // 武器、護甲偶爾自帶一條詞條（只會是 1～2 階）
  if (AFFIX_CATS.includes(d.cat) && rng.chance(FOUND_AFFIX_CHANCE)) it.aff = rollAffixes(rng, d.cat, d.rarity, 1, { 1: 70, 2: 30 }, d.id);
  if (d.cat === 'weapon') it.mag = rng.int(0, weaponStats(it).mag);
  else if (it.max) it.dur = Math.round(it.max * rng.range(0.4, 1));
  return it;
}

// 武器箱：第一件一定是槍；稀有度照地圖（林場好槍少、市區多）
// sewer：城市下水道裡的（0.57）：比較好、比較多、很少空的（SEWER_LOOT）
function rollContents(world, rng, kind, sewer = false) {
  const t = CONTAINERS[kind];
  if (rng.chance(t.empty * (sewer ? SEWER_LOOT.emptyMul : 1))) return [];
  const n = rng.int(t.count[0], t.count[1] + (sewer ? SEWER_LOOT.extra : 0));
  const rarity = sewer ? (kind === 'safe' ? SEWER_LOOT.safe : SEWER_LOOT.rarity) : containerRarity(world, kind);
  const items = [];
  for (let i = 0; i < n; i++) items.push(rollItem(world, rng, i === 0 && t.first ? { [t.first]: 1 } : t.cats, rarity));
  return items;
}

export function containerRarity(world, kind) {
  return (kind === 'gunbox' && GUNBOX_RARITY[world.mapId]) || CONTAINERS[kind].rarity;
}

export function addContainer(world, c) {
  c.id = world.nextContainerId++;
  c.revealed = c.revealed ?? 0;
  c.searchT = 0;
  world.containers.push(c);
  world.containerById.set(c.id, c);
  if (c.tile !== undefined) world.containerAt.set(c.tile, c);
  return c;
}

// 抽一個配件：照 ATT_RARITY 的比重；fits 只抽裝得上的（沒有就是 null）
function pickAttachment(rng, fits = () => true, minRarity = null) {
  const order = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const ids = Object.keys(ATTACHMENTS).filter((id) => !ATTACHMENTS[id].noPool && fits(id) && (!minRarity || order.indexOf(ATTACHMENTS[id].rarity) >= order.indexOf(minRarity)));
  const total = ids.reduce((s, id) => s + (ATT_RARITY[ATTACHMENTS[id].rarity] ?? 0), 0);
  if (total <= 0) return null;
  let r = rng.next() * total;
  for (const id of ids) {
    r -= ATT_RARITY[ATTACHMENTS[id].rarity] ?? 0;
    if (r < 0) return id;
  }
  return ids[ids.length - 1];
}

// 槍裝上一個抽到的配件（空的格子才裝）
function fitRandom(rng, gun) {
  const id = pickAttachment(rng, (a) => attFits(gun.id, a) && !gun.att?.[ATTACHMENTS[a].slot]);
  if (id) gun.att = { ...gun.att, [ATTACHMENTS[id].slot]: id };
}

// 武器配件：武器箱、保險箱多一個配件；箱子裡、敵人身上的槍有時已經裝了配件（用自己的亂數，原本的內容不受影響）
// 要在 rollCraftLoot 之前：多出來的配件放在原本的東西後面、做子彈的素材前面
export function rollAttachments(world, rng) {
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    for (const it of c.items) if (ITEMS[it.id].cat === 'weapon' && rng.chance(ATT_FOUND_GUN)) fitRandom(rng, it);
    const loose = ATT_LOOSE[c.kind] ?? 0;
    if (loose > 0 && rng.chance(loose)) {
      const id = pickAttachment(rng, undefined, c.kind === 'safe' ? 'rare' : null);
      if (id) c.items.push(makeItem(world, id, 1));
    }
  }
  for (const e of world.entities) {
    const t = e.kind === 'npc' ? ATT_NPC[e.type] : null;
    const gun = t ? e.weapons?.[0] : null;
    if (!gun || !rng.chance(t.chance)) continue;
    const n = rng.int(1, t.max);
    for (let i = 0; i < n; i++) fitRandom(rng, gun);
    gun.mag = weaponStats(gun).mag; // 敵人子彈無限：加長彈匣就裝滿
  }
}

// 做子彈的素材：箱子、炸藥庫和火藥庫、敵人身上另外擲（用自己的亂數，原本的內容不受影響）
export function rollCraftLoot(world, rng) {
  const roll = (list, out) => {
    for (const r of list ?? []) {
      if (!rng.chance(r.chance)) continue;
      out.push(makeItem(world, r.id, rng.int(r.n[0], r.n[1])));
    }
  };
  const sites = (world.buildings ?? []).filter((b) => Object.hasOwn(SITE_LOOT, b.name));
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    roll(EXTRA_LOOT[c.kind], c.items);
    const b = sites.find((s) => c.x > s.x && c.x < s.x + s.w && c.y > s.y && c.y < s.y + s.h);
    if (b) roll(SITE_LOOT[b.name][c.kind], c.items);
  }
  for (const e of world.entities) {
    if (e.kind === 'npc' && EXTRA_DROPS[e.type]) roll(EXTRA_DROPS[e.type], (e.carry ??= []));
  }
}

// 夾板、閃光彈、汽油彈：每個容器照種類另外擲（用自己的亂數，原本的內容不受影響；放在最後面）
export function rollExtraGear(world, rng) {
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    for (const r of EXTRA_GEAR[c.kind] ?? []) {
      if (!rng.chance(r.chance)) continue;
      const n = rng.int(r.n[0], r.n[1]);
      c.items.push(makeItem(world, r.id, n));
    }
  }
}

// 0.25 的新東西（新槍、榴彈發射器、40mm、新的貴重品）：每個容器、這些建築、敵人身上另外擲
// （用自己的亂數，原本的內容不受影響；放在最後面）。找到的槍和箱子裡的一樣：彈匣隨機、偶爾帶一條詞條、箱子裡的 20% 已經裝了配件
export function rollNewFinds(world, rng) {
  const mul = FIND_WEAPON_MUL[world.mapId] ?? 1; // 箱子裡的新槍：林場少、市區多
  const roll = (list, out, inBox = true, weaponMul = 1) => {
    for (const r of list ?? []) {
      if (!rng.chance(r.chance * (ITEMS[r.id].cat === 'weapon' ? weaponMul : 1))) continue;
      const d = ITEMS[r.id];
      const it = makeItem(world, r.id, rng.int(r.n[0], r.n[1]));
      if (d.cat === 'weapon') {
        if (rng.chance(FOUND_AFFIX_CHANCE)) it.aff = rollAffixes(rng, 'weapon', d.rarity, 1, { 1: 70, 2: 30 }, d.id);
        it.mag = rng.int(0, weaponStats(it).mag);
        if (inBox && rng.chance(ATT_FOUND_GUN)) fitRandom(rng, it);
      }
      out.push(it);
    }
  };
  // 抽一次（SITE_REPLACE）：抽中好東西，沒抽中就是 plain 裡很一般的一樣（武器箱是普通的槍），一半的機率再加 extra 裡一樣；原本的東西拿掉
  const replace = (rule) => {
    const out = [];
    const one = (p) => roll([{ ...p, chance: 1 }], out);
    let r = rng.float();
    const hit = rule.pick.find((p) => (r -= p.chance) < 0);
    one(hit ?? rule.plain[rng.int(0, rule.plain.length - 1)]);
    if (rule.extra && rng.chance(0.5)) one(rule.extra[rng.int(0, rule.extra.length - 1)]);
    return out;
  };
  const sites = (world.buildings ?? []).filter((b) => Object.hasOwn(FIND_SITE, b.name) || Object.hasOwn(SITE_REPLACE, b.name));
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    const b = sites.find((s) => c.x > s.x && c.x < s.x + s.w && c.y > s.y && c.y < s.y + s.h);
    const rule = b && SITE_REPLACE[b.name]?.[c.kind];
    if (rule) {
      c.items = replace(rule);
      continue;
    }
    roll(FIND_LOOT[c.kind], c.items, true, mul);
    if (b) roll(FIND_SITE[b.name]?.[c.kind], c.items);
  }
  for (const e of world.entities) {
    if (e.kind === 'npc' && FIND_DROPS[e.type]) roll(FIND_DROPS[e.type], (e.carry ??= []), false);
  }
}

// 0.39：做醫療品的素材（布、醫用酒精、草藥、藥品原料）：每個容器、醫院這些建築、敵人身上另外擲
// （用自己的亂數，原本的內容不受影響；放在最後面）
export function rollMedMats(world, rng) {
  const roll = (list, out) => {
    for (const r of list ?? []) {
      if (!rng.chance(r.chance)) continue;
      out.push(makeItem(world, r.id, rng.int(r.n[0], r.n[1])));
    }
  };
  const sites = (world.buildings ?? []).filter((b) => Object.hasOwn(MED_SITE, b.name));
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    roll(MED_LOOT[c.kind], c.items);
    const b = sites.find((s) => c.x > s.x && c.x < s.x + s.w && c.y > s.y && c.y < s.y + s.h);
    if (b) roll(MED_SITE[b.name][c.kind], c.items);
  }
  for (const e of world.entities) {
    if (e.kind === 'npc' && MED_DROPS[e.type]) roll(MED_DROPS[e.type], (e.carry ??= []));
  }
}

// 0.48 針劑：傭兵、精英傭兵、Boss 身上，醫療櫃、櫃子、保險箱，醫院、療養院的醫療櫃另外擲
// （用自己的亂數，原本的內容不受影響；放在最後面）。同一種疊在一起
export function rollNeedles(world, rng) {
  const pick = (mix) => {
    const w = NEEDLE_MIX[mix];
    let x = rng.float() * Object.values(w).reduce((sum, v) => sum + v, 0);
    for (const [id, v] of Object.entries(w)) if ((x -= v) < 0) return id;
    return Object.keys(w)[0];
  };
  const roll = (r, out) => {
    if (!r || !rng.chance(r.chance)) return;
    const n = rng.int(r.n[0], r.n[1]);
    for (let i = 0; i < n; i++) {
      const id = pick(r.mix);
      const same = out.find((it) => it && it.id === id && it.n < (ITEMS[id].stack ?? 1));
      if (same) same.n++;
      else out.push(makeItem(world, id, 1));
    }
  };
  const sites = (world.buildings ?? []).filter((b) => Object.hasOwn(NEEDLE_SITE, b.name) || Object.hasOwn(SITE_REPLACE, b.name));
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    const b = sites.find((q) => c.x > q.x && c.x < q.x + q.w && c.y > q.y && c.y < q.y + q.h);
    if (b && SITE_REPLACE[b.name]?.[c.kind]) continue; // 整箱只抽一次的（公司大樓的保險箱）：不加
    roll(NEEDLE_LOOT[c.kind], c.items);
    if (b) roll(NEEDLE_SITE[b.name]?.[c.kind], c.items);
  }
  for (const e of world.entities) {
    if (e.kind === 'npc' && Object.hasOwn(NEEDLE_DROPS, e.type)) roll(NEEDLE_DROPS[e.type], (e.carry ??= []));
  }
}

// 開場時替地圖上每個可搜刮的地物產生內容（依種子，每次都一樣）
export function setupContainers(world, rng) {
  const map = world.map;
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const kind = CONTAINER_KIND[map.getBlock(x, y)];
      if (!kind || inSewer(world, x + 0.5, y + 0.5)) continue; // 下水道的另外擲（setupSewerContainers）
      addContainer(world, { kind, x: x + 0.5, y: y + 0.5, tile: y * map.w + x, items: rollContents(world, rng, kind) });
    }
  }
}

// 城市下水道的箱子（0.57）：東西比較好、比較多。開局時所有東西都擲完才加進來，額外的掉落（配件、素材、針劑…）用自己的亂數另外擲
// （原本的箱子、敵人身上的東西都不變）
// goldRng：金色的東西（0.60）用的亂數，最後才擲（0.59 下水道限定的東西不變）
export function setupSewerContainers(world, rng, goldRng) {
  const map = world.map;
  const list = [];
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const kind = CONTAINER_KIND[map.getBlock(x, y)];
      if (!kind || !inSewer(world, x + 0.5, y + 0.5)) continue;
      list.push(addContainer(world, { kind, x: x + 0.5, y: y + 0.5, tile: y * map.w + x, items: rollContents(world, rng, kind, true) }));
    }
  }
  if (list.length) rollExtras(world, rng, { containers: list, gold: false });
  // 0.59 只有下水道才有的槍、素材（走私者的倉庫另外再擲 SEWER_FINDS.warehouse）
  const wh = (world.buildings ?? []).filter((b) => b.name === 'sewer_warehouse');
  for (const c of list) {
    const extra = [...(SEWER_FINDS[c.kind] ?? []), ...(wh.some((b) => c.x > b.x && c.x < b.x + b.w && c.y > b.y && c.y < b.y + b.h) ? SEWER_FINDS.warehouse : [])];
    for (const r of extra) if (rng.chance(r.chance)) c.items.push(makeItem(world, r.id, rng.int(r.n[0], r.n[1])));
  }
  if (list.length && goldRng) rollGoldFinds(extrasView(world, [], list), goldRng);
}

// 金色的子彈、金色背包、頭燈、夜視儀（GOLD_FINDS，0.60）：箱子（地上、下水道）、Boss、精英傭兵身上另外擲
export function rollGoldFinds(world, rng) {
  const give = (r, out) => {
    if (!rng.chance(r.chance)) return;
    if (r.id === 'gold_ammo') {
      const id = GOLD_AMMO[rng.int(0, GOLD_AMMO.length - 1)];
      out.push(makeItem(world, id, rng.int(GOLD_AMMO_N[id][0], GOLD_AMMO_N[id][1])));
    } else out.push(makeItem(world, r.id, rng.int(r.n[0], r.n[1])));
  };
  const sites = (world.buildings ?? []).filter((b) => Object.hasOwn(SITE_REPLACE, b.name));
  for (const c of world.containers) {
    if (c.tile === undefined) continue;
    if (sites.some((q) => SITE_REPLACE[q.name][c.kind] && c.x > q.x && c.x < q.x + q.w && c.y > q.y && c.y < q.y + q.h)) continue; // 整箱只抽一次的（公司大樓的保險箱）：不加
    for (const r of (inSewer(world, c.x, c.y) ? GOLD_FINDS.sewer : GOLD_FINDS.loot)[c.kind] ?? []) give(r, c.items);
  }
  for (const e of world.entities) {
    if (e.kind !== 'npc' || e.dead) continue;
    const list = ENEMIES[e.type]?.boss ? GOLD_FINDS.boss : e.type === 'elite' ? GOLD_FINDS.elite : null;
    for (const r of list ?? []) give(r, (e.carry ??= []));
  }
}

// 只有某張地圖才有的東西（MAP_FINDS，0.57）：市區地上的保險箱偶爾有下水道鑰匙
export function rollMapFinds(world, rng) {
  const table = MAP_FINDS[world.mapId];
  if (!table) return;
  const sites = (world.buildings ?? []).filter((b) => Object.hasOwn(SITE_REPLACE, b.name));
  for (const c of world.containers) {
    if (c.tile === undefined || !table[c.kind] || inSewer(world, c.x, c.y)) continue;
    if (sites.some((q) => SITE_REPLACE[q.name][c.kind] && c.x > q.x && c.x < q.x + q.w && c.y > q.y && c.y < q.y + q.h)) continue; // 整箱只抽一次的（公司大樓的保險箱）：不加
    for (const r of table[c.kind]) if (rng.chance(r.chance)) c.items.push(makeItem(world, r.id, rng.int(r.n[0], r.n[1])));
  }
}

// 測試房間：地圖上的箱子全部重新裝滿（重新擲，要重新搜；開局時的額外掉落也照擲）
export function restockContainers(world, rng) {
  const list = [];
  for (const c of world.containers) {
    if (c.tile === undefined || !Object.hasOwn(CONTAINERS, c.kind)) continue;
    c.items = rollContents(world, rng, c.kind);
    c.revealed = 0;
    c.searchT = 0;
    list.push(c);
  }
  rollExtras(world, rng, { containers: list });
  return list.length;
}

// 只看給的這些敵人、箱子的世界（別的不會多拿一份）；物品編號照樣接著世界的往下編
function extrasView(world, entities, containers) {
  return Object.create(world, {
    entities: { value: entities },
    containers: { value: containers },
    nextUid: { get: () => world.nextUid, set: (v) => { world.nextUid = v; } },
  });
}

// 開局之後才加進來的敵人、箱子（測試房間）：照開局時的順序把額外的掉落（配件、做子彈的素材、夾板和投擲物、新槍、
// 做醫療品的素材、針劑、金色的東西）擲一次。gold: false：金色的不擲（下水道的箱子另外擲）
export function rollExtras(world, rng, { entities = [], containers = [], gold = true } = {}) {
  const view = extrasView(world, entities, containers);
  for (const pass of [rollAttachments, rollCraftLoot, rollExtraGear, rollNewFinds, rollMedMats, rollNeedles, rollMapFinds]) pass(view, rng);
  if (gold) rollGoldFinds(view, rng);
}

// 敵人身上帶的東西（生成時就決定好）：子彈和雜物；武器、護甲是身上裝備的那些
// ammoId：沒有槍的（野獸）是 null　table：雜物的掉落表（loot.js 的 CARRY）
export function rollNpcCarry(world, rng, ammoId, table = NPC_CARRY) {
  const items = ammoId ? [makeItem(world, ammoId, rng.int(6, 20))] : [];
  const n = rng.int(table.count[0], table.count[1]);
  for (let i = 0; i < n; i++) items.push(rollItem(world, rng, table.cats, table.rarity));
  return items;
}

// 倒下的人變成可以搜的容器：武器、護甲、頭盔、身上的東西
export function makeCorpseContainer(world, e) {
  const items = [];
  for (const w of e.weapons) if (w) items.push(w);
  if (e.melee) items.push(e.melee);
  if (e.armor) items.push(e.armor);
  if (e.helmet) items.push(e.helmet);
  if (e.backpack) items.push(e.backpack);
  items.push(...(e.inv ?? []), ...(e.carry ?? []));
  return addContainer(world, { kind: 'corpse', entityId: e.id, x: e.x, y: e.y, items, name: e.name });
}

// 放進安全屋的倉庫：同種的先疊上去，剩下的開新格子（子彈、貴重品不佔格數，見 stash.js）。放不下回傳 false（什麼都不動）
export function putInStash(stash, it) {
  const d = ITEMS[it.id];
  let free = 0;
  for (const s of stash.items) if (sameStack(s, it) && d.stack > 1) free += d.stack - s.n;
  const slots = slotsLeft({ items: stash.items, capacity: stash.capacity ?? MAX_CONTAINER_ITEMS }, it.id);
  if (free < it.n && slots <= 0) return false;
  let left = it.n;
  for (const s of stash.items) {
    if (left <= 0 || !sameStack(s, it) || d.stack <= 1) continue;
    const k = Math.min(left, d.stack - s.n);
    s.n += k;
    left -= k;
  }
  if (left > 0) {
    it.n = left;
    stash.items.push(it);
  }
  stash.revealed = stash.items.length;
  return true;
}

// 一個容器（地上一堆）最多幾件、地上最多幾堆：防止有人一直加入丟東西，把開房的電腦拖慢
export const MAX_CONTAINER_ITEMS = 48;
export const MAX_PILES = 300;

// 丟在地上：附近已經有一堆（還放得下）就疊在那堆，不用搜就看得到。地上放不下了就回傳 null
export function dropToGround(world, x, y, item) {
  let pile = null;
  let piles = 0;
  for (const c of world.containers) {
    if (c.kind !== 'pile') continue;
    piles++;
    if (!pile && c.items.length < MAX_CONTAINER_ITEMS && Math.hypot(c.x - x, c.y - y) < 0.8) pile = c;
  }
  if (!pile && piles >= MAX_PILES) return null;
  if (!pile) pile = addContainer(world, { kind: 'pile', x, y, items: [] });
  pile.items.push(item);
  pile.revealed = pile.items.length;
  return pile;
}

export function containerName(c) {
  if (c.kind === 'corpse') return `${c.name}的屍體`;
  if (c.kind === 'pile') return '地上的東西';
  if (c.kind === 'stashbox') return '倉庫';
  if (c.kind === 'tlocker') return '倉庫車廂的置物櫃'; // 0.98 火車模式（全隊共用，換站不會丟）
  if (c.kind === 'tbox') return '雜物箱'; // 1.14.0 火車模式：生活車廂的（全隊共用，換站不會丟）
  if (c.kind === 'cargo') return '貨物箱'; // 1.29.0 火車模式：殘骸的車廂裡
  return CONTAINERS[c.kind]?.name ?? '箱子';
}

// 手伸不伸得到：中間不能隔著牆、窗、樹（目標格子本身不算）
function reachable(world, p, x, y, tx, ty) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  const r = castRayMask(world.map, REACH_BLOCK, p.x, p.y, dx / d, dy / d, d, reachRay);
  return !r.hit || (r.tx === tx && r.ty === ty);
}

// 容器伸不伸手拿得到（搜刮中每一步都會檢查）
export function canReach(world, p, c) {
  const tx = c.tile !== undefined ? c.tile % world.map.w : -9999;
  const ty = c.tile !== undefined ? Math.floor(c.tile / world.map.w) : -9999;
  return reachable(world, p, c.x, c.y, tx, ty);
}

// 面前最近、可以互動的東西（門或容器）。畫面上的「E 搜索」提示也用這個
export function findInteractable(world, p) {
  const map = world.map;
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  let best = null;
  let bestScore = Infinity;
  const consider = (target, x, y, tx, ty, range, bias = 0) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > range || !reachable(world, p, x, y, tx, ty)) return;
    const facing = Math.cos(angleDiff(Math.atan2(y - p.y, x - p.x), p.angle));
    const score = d - facing * 0.5 + bias; // bias：比較不優先（旁邊有別的東西時讓給它）
    if (score < bestScore) {
      bestScore = score;
      best = target;
    }
  };
  for (let y = cy - 2; y <= cy + 2; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) {
      const b = map.getBlock(x, y);
      if (b === B.DOOR || b === B.DOOR_OPEN) consider({ kind: 'door', x, y, open: b === B.DOOR_OPEN }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange);
      if (b === B.LOCKED && !(world.hs && (p.hsMasked || world.hs.alarm))) { // 0.74 搶劫模式：戴了面具是撬鎖（heist.js 的 hspick）
        const lock = lockAt(world, x, y);
        consider({ kind: 'locked', x, y, lock, key: keyFor(p, lock)?.id ?? null }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange);
      }
      if (b === B.GENERATOR && !world.zm) consider({ kind: 'generator', x, y, started: world.raid ? world.raid.generatorAt >= 0 : false }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange);
      // 大樓的大門、樓梯（市區）：按 E 傳送到另一邊
      if (b === B.ENTRANCE || b === B.STAIRS || b === B.MANHOLE || b === B.MANHOLE_LOCKED) {
        const portal = world.portalAt?.get(y * map.w + x);
        // 下水道的人孔（0.57）：鎖著的要看身上有沒有鑰匙（提示用）
        const lock = b === B.MANHOLE_LOCKED ? { locked: true, key: keyFor(p, portal?.lock)?.id ?? null } : {};
        if (portal) consider({ kind: 'portal', portal, x, y, ...lock }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.3);
      }
      // 安全屋：工作檯、出發的門
      if (b === B.BENCH) consider({ kind: 'bench', x, y }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.3);
      if ((b === B.BREAKER || b === B.BREAKER_ON) && world.raid) consider({ kind: 'breaker', x, y, on: b === B.BREAKER_ON }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange); // 下水道的電閘（0.60，按住 E：player.js）
      if (b === B.RELOADER && !world.safehouse) consider({ kind: 'reloader', x, y }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.3); // 野外的裝彈台（0.57）：面板在這台電腦開（main.js）
      if (b === B.EXIT) consider({ kind: 'exit', x, y }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.3);
      if (b === B.MAPTABLE) consider({ kind: 'read', what: 'maps', x, y }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.3);
      if (b === B.BOARD) consider({ kind: 'read', what: 'guide', x, y }, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.3);
      // 殭屍模式：窗戶（按住 E 修）、牆上的槍、堵住的門、神秘箱
      if (world.zm) {
        const z = zombieTargetAt(world, p, x, y, b);
        if (z) consider(z, x + 0.5, y + 0.5, x, y, PLAYER.interactRange + 0.2);
      }
      const c = map.inBounds(x, y) ? world.containerAt.get(y * map.w + x) : null;
      if (c) consider({ kind: 'container', c }, c.x, c.y, x, y, PLAYER.interactRange);
    }
  }
  for (const c of world.containers) {
    if (c.tile !== undefined || !c.items.length) continue;
    consider({ kind: 'container', c }, c.x, c.y, -9999, -9999, 1.3);
  }
  // 殭屍模式：壞掉的機槍塔、火焰塔（按 E 修理）；火焰塔燃料不滿（按 E 加燃料）；都好好的、還沒到最高級（按 E 升級）。
  // 旁邊有窗戶、別的東西時讓給它們（修窗戶不會不小心花掉分數）
  for (const k of world.zm?.turrets ?? []) {
    if (k.train) continue; // 0.84 審查：火車模式的砲塔用零件（砲塔座按 E，trainbuild.js）
    const tkind = k.kind === 'flame' ? 'flame' : 'mg';
    if (k.broken) consider({ kind: 'zfix', id: k.id, x: k.x - 0.5, y: k.y - 0.5, price: tkind === 'flame' ? FLAME_FIX : TURRET_FIX, owner: k.owner, tkind }, k.x, k.y, -9999, -9999, 1.5, 1);
    else if (tkind === 'flame' && fuelPct(k) <= FUEL_ASK) consider({ kind: 'zfuel', id: k.id, x: k.x - 0.5, y: k.y - 0.5, price: FLAME_FUEL, owner: k.owner, fuel: fuelPct(k) / 100 }, k.x, k.y, -9999, -9999, 1.5, 1);
    else if (turretLevel(k) < TURRET_MAX_LV) consider({ kind: 'zup', id: k.id, x: k.x - 0.5, y: k.y - 0.5, price: upgradePrice(k), owner: k.owner, tkind, level: turretLevel(k) }, k.x, k.y, -9999, -9999, 1.5, 1);
  }
  // 搶劫模式（0.64）：贓款袋、門禁卡、鑽頭、珠寶櫃、門禁門、醫療包、彈藥包（heist.js）
  if (world.hs) for (const t of heistTargets(world, p)) consider(t, t.cx, t.cy, t.tx, t.ty, t.range, t.bias ?? 0);
  // 0.94 火車模式的乘客：躲著的、在等的、跟著人走的；1.38.0 在車上的（叫他換位子，比較不優先）、搗蛋乘客（趕不走）
  if (world.zm?.train) {
    for (const e of world.entities) {
      if (!e.tpass || e.dead) continue;
      const P = e.tpass;
      if (PASS_TYPES[P.t]?.trouble) continue; // 1.39.1 審查：搗蛋乘客按 E 沒用（在車廂裡晃來晃去會擋住門、雜物箱、工作台）
      consider({ kind: 'tpass', id: e.id, x: e.x - 0.5, y: e.y - 0.5, t: P.t, s: P.s, lead: P.lead, dest: P.dest, move: Boolean(P.move) }, e.x, e.y, -9999, -9999, 1.8, P.s === 'aboard' ? 1.2 : 0); // 1.39.1 審查：在車上的讓給旁邊的工作台、雜物箱（0.6 → 1.2）
      // 換位子跟著你：E「坐這裡」（你站的地方；旁邊有別的東西時讓給它）
      if (P.move && P.lead === p.id && inTrain(p, world)) consider({ kind: 'tsit', id: e.id, x: p.x - 0.5, y: p.y - 0.5, t: P.t }, p.x, p.y, -9999, -9999, 1, 1.6);
    }
    // 1.42.0 地圖機制：矮牆（翻過去）、吊車的操作亭
    const cl = climbTarget(world, p);
    if (cl) consider({ kind: 'tclimb', ...cl }, cl.x + 0.5, cl.y + 0.5, -9999, -9999, 1.6, 0.4);
    const K = craneTarget(world, p);
    if (K) consider({ kind: 'tcrane', x: K.booth.x, y: K.booth.y }, K.booth.x + 0.5, K.booth.y + 0.5, -9999, -9999, 1.8);
  }
  // 商人：隔著櫃台也能交易
  for (const e of world.entities) {
    if (e.kind === 'merchant') consider({ kind: 'trader', x: e.x - 0.5, y: e.y - 0.5, id: e.id }, e.x, e.y, -9999, -9999, 2.8);
  }
  return best;
}

// 搜刮：一件一件揭露，稀有度越高越久。每揭露一件會發出一點聲音
export function searchTick(world, p, c, dt) {
  if (c.revealed >= c.items.length) return;
  if (c.searchTick === world.tick) return; // 這一步已經有人搜過了（進度大家共用，先拿先贏）
  c.searchTick = world.tick;
  if (world.zm?.train && ((p.tfin ?? 0) & 4)) {
    // 1.16.0 天賦「搜刮」的最終升級（眼尖）：一打開，裡面的東西馬上全部看到（響一聲，照最好的那一件）
    const best = c.items.slice(c.revealed).reduce((b, it) => (RARITY[ITEMS[it.id].rarity].reveal > RARITY[ITEMS[b.id].rarity].reveal ? it : b));
    c.revealed = c.items.length;
    c.searchT = 0;
    emitNoise(world, c.x, c.y, 5, 'search', p.id);
    world.events.push({ type: 'reveal', id: p.id, rarity: ITEMS[best.id].rarity });
    return;
  }
  c.searchT += dt * (p.searchMul ?? 1); // 1.0.0 火車模式的天賦「搜刮」：搜得比較快
  const it = c.items[c.revealed];
  if (c.searchT < RARITY[ITEMS[it.id].rarity].reveal) return;
  c.searchT = 0;
  c.revealed++;
  emitNoise(world, c.x, c.y, 5, 'search', p.id);
  world.events.push({ type: 'reveal', id: p.id, rarity: ITEMS[it.id].rarity });
}

export function isAmmo(id) {
  return Boolean(AMMO[id]);
}
