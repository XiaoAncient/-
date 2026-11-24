// 產生物品清單（直接讀遊戲資料，數字永遠和遊戲一致）。
// 用法：npm run items
// 物品資料改了之後要重新產生；tests/docs.test.mjs 會檢查清單是不是最新的。
// 1.18.0 使用者：照模式分開（之後也要分開）：docs/items.md 是目錄，
//   docs/物品清單-搜打撤.md、物品清單-搶劫.md、物品清單-殭屍.md、物品清單-火車.md（搶劫、火車在 tools/itemlist-modes.mjs）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ITEMS, RARITY, RARITY_ORDER, WEAPONS, WEAPON_TYPES, CALIBER_NAME, MELEE, AMMO, GEAR, MEDS, REPAIR, REPAIR_MAX_LOSS,
  VALUABLES, MATERIALS, KEYS, THROWABLES, ATTACHMENTS, CATEGORY_NAME, headshotChance,
} from '../src/data/items.js';
import { ATT_SLOTS, ATT_SLOT_NAME, weaponSlots, attEffectText, attTypesText } from '../src/data/attachments.js';
import { CONTAINERS, NPC_CARRY, CARRY, AMMO_ROLL, EXTRA_LOOT, SITE_LOOT, EXTRA_DROPS, ATT_LOOSE, ATT_FOUND_GUN, ATT_NPC, EXTRA_GEAR, NPC_THROW_MIX, FIND_LOOT, FIND_SITE, FIND_DROPS, SITE_REPLACE, GUNBOX_RARITY, FIND_WEAPON_MUL, MED_LOOT, MED_SITE, MED_DROPS, NEEDLE_MIX, NEEDLE_DROPS, NEEDLE_LOOT, NEEDLE_SITE, MAP_FINDS, SEWER_FINDS } from '../src/data/loot.js';
import { stimText, OVERDOSE, NPC_STIMS, INJECT_TIME } from '../src/sim/stims.js';
import { BURN } from '../src/sim/throwables.js';
import { ENEMIES } from '../src/data/enemies.js';
import { AFFIXES, AFFIX_SLOTS, AFFIX_TIER_WEIGHT, FOUND_AFFIX_CHANCE, REROLL_COST, REFINE_COST } from '../src/data/affixes.js';
import { UPGRADES, UPGRADE_KEYS } from '../src/data/upgrades.js';
import { BENCH_COST_PER_POINT, BENCH_MATERIALS, BENCH_POINTS_PER_SET, AMMO_RECIPES, ATT_RECIPES, MED_RECIPES, DISMANTLE, DISMANTLE_ITEMS, DISMANTLE_RATE, REPAIR_DISCOUNT } from '../src/data/workbench.js';
import { dismantleMaterials } from '../src/sim/bench.js';
import { armorResult, PIERCE } from '../src/sim/combat.js';
import { generateMap } from '../src/sim/mapgen.js';
import { generateMine } from '../src/sim/mapgen_mine.js';
import { generateCity } from '../src/sim/mapgen_city.js';
import { MAPS } from '../src/data/maps.js';
import { ZM, BOX_POOL, roundCount, roundHp, reserveFor, dogCount, ammoBoxPrice, blastMul, TURRET, FLAME, turretDamage, BOSS, MINI_BOSSES, BIG_BOSSES, FINAL_BOSS, bossHp, TURRET_LV, SPECIAL_SPEED } from '../src/sim/zombies.js';
import { PAP } from '../src/sim/stats.js';
import { SPECIALS, SPECIAL_KINDS, SILENT } from '../src/data/specials.js';
import { AREAS, BUY_DOORS, WALL_BUYS, WINDOWS, BOX_PRICE, PERKS, PERK_SPOTS, PERK_MAX, GENERATOR, DROP_KINDS, DROP_NAMES, AMMO_SPOTS, AMMO_BOX, PAP_SPOT, PAP_PRICES, TURRET_SPOT, TURRET_PRICE, TURRET_FIX, FLAME_SPOT, FLAME_PRICE, FLAME_FIX, FLAME_FUEL, TRAP, TRAPS, TURRET_UP, FLAME_UP, TURRET_MAX_LV } from '../src/data/asylum.js';
import { createWorld, SCAV_KEYS } from '../src/sim/world.js';
import { CONTAINER_KIND } from '../src/sim/tiles.js';
import { STOCK_TABLE, SELL_RATE, buyPack, sellPrice } from '../src/sim/trader.js';
import { START_MONEY, STASH_SLOTS } from '../src/sim/profile.js';
import { GAME_VERSION, DEFAULT_SEED, PLAYER, NPC_SKILL } from '../src/config.js';
import { FREE_STACKS } from '../src/sim/stash.js';

import { buildHeist, buildTrain } from './itemlist-modes.mjs';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');

const rar = (r) => RARITY[r].name;
const pct = (v) => `${Math.round(v * 100)}%`;
const fmt = (v) => (v === 0 ? '0' : v < 0.1 ? '<0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v)));
const cell = (s) => String(s).replace(/\|/g, '｜');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

// 同一類別裡依稀有度、價值排序
const byRarity = (list) => [...list].sort((a, b) => RARITY_ORDER.indexOf(a[1].rarity) - RARITY_ORDER.indexOf(b[1].rarity) || a[1].value - b[1].value);

// 1.18.0 照模式分開：火車模式才有的（train 標記、train_ 開頭，還有幾件沒有標記的）、殭屍模式才有的（zombieOnly，火車的不算）、搜打撤的（其他）
const TRAIN_EXTRA = new Set(['med_bandage_rough', 'vest_work', 'vest_tactical']);
const isTrainOnly = (id) => Boolean(ITEMS[id].train) || id.startsWith('train_') || TRAIN_EXTRA.has(id);
const isZombieOnly = (id) => Boolean(ITEMS[id].zombieOnly) && !isTrainOnly(id);
const inExtraction = (id) => !ITEMS[id].zombieOnly && !isTrainOnly(id);
const ex = (obj) => Object.entries(obj).filter(([id]) => inExtraction(id));

// ---------- 地圖上大約有幾個（預設地圖、預設種子） ----------
// 和 src/sim/containers.js 的 rollItem 同一套規則：先抽類別，再抽這個類別有的稀有度，最後在同稀有度裡平均抽
// special 的物品只有特定敵人身上有，不會從箱子裡抽到
const POOLS = {};
for (const d of Object.values(ITEMS)) if (!d.special && !d.noPool) (POOLS[d.cat] ??= []).push(d);

function rollChance(d, cats, rarityTable) {
  if (d.special || d.noPool) return 0;
  const total = Object.values(cats).reduce((s, w) => s + (w > 0 ? w : 0), 0);
  const pCat = (cats[d.cat] ?? 0) / total;
  if (!pCat) return 0;
  const pool = POOLS[d.cat];
  const table = {};
  for (const [r, w] of Object.entries(rarityTable)) if (w > 0 && pool.some((x) => x.rarity === r)) table[r] = w;
  const sum = Object.values(table).reduce((s, w) => s + w, 0);
  if (!sum) return pCat / pool.length;
  const same = pool.filter((x) => x.rarity === d.rarity).length;
  return pCat * ((table[d.rarity] ?? 0) / sum) / same;
}

// 一次抽到時平均有幾個（子彈是發數）
function avgAmount(d) {
  if (d.cat === 'ammo') {
    const [lo, hi] = AMMO_ROLL[d.caliber] ?? AMMO_ROLL.default;
    return (lo + hi) / 2;
  }
  if (d.cat === 'valuable' || d.cat === 'material') return (1 + Math.max(1, Math.ceil(d.stack / 3))) / 2;
  return 1;
}

function mapCounts(gen = generateMap) {
  const { map } = gen(DEFAULT_SEED);
  const counts = {};
  for (const b of map.block) {
    const k = CONTAINER_KIND[b];
    if (k) counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}

const SITE_NAME = {
  bunker: '炸藥庫', magazine: '火藥庫', radar: '氣象雷達站', sanatorium: '療養院', shrine: '霧神祠', visitor: '遊客中心', school: '廢棄分校',
  house: '民宅', cabin: '小屋、獵寮、管理站', plant: '選礦廠', dorm: '礦工宿舍', railoffice: '站房', damhouse: '水壩控制室',
  gunshop: '市區的槍械店', police: '市區的警察局', tower: '市區的公司大樓', hospital: '市區的醫院', mall: '市區的百貨公司', teaching: '市區的大學教學大樓', psych: '市區的精神病院', jewelry: '市區的銀樓', bank: '市區的銀行', office: '市區的辦公室', store: '市區的便利商店', apartment: '市區的公寓', library: '市區的大學圖書館',
};
function siteCounts(gen = generateMap) {
  const g = gen(DEFAULT_SEED);
  const out = {};
  for (const b of g.buildings) {
    if (!Object.hasOwn(SITE_LOOT, b.name) && !Object.hasOwn(FIND_SITE, b.name) && !Object.hasOwn(SITE_REPLACE, b.name) && !Object.hasOwn(MED_SITE, b.name)) continue;
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        const k = CONTAINER_KIND[g.map.getBlock(x, y)];
        if (k) (out[b.name] ??= {})[k] = (out[b.name][k] ?? 0) + 1;
      }
    }
  }
  return out;
}
// 另外擲的掉落表（火藥、彈芯）：平均每次擲到幾個
const extraAvg = (list, id) => (list ?? []).filter((r) => r.id === id).reduce((v, r) => v + r.chance * ((r.n[0] + r.n[1]) / 2), 0);

// 一個容器平均抽到幾個（武器箱：第一件一定是槍、稀有度照地圖）
function perContainer(d, kind, mapId) {
  const t = CONTAINERS[kind];
  const rar = (kind === 'gunbox' && GUNBOX_RARITY[mapId]) || t.rarity;
  const avgN = (t.count[0] + t.count[1]) / 2;
  const each = t.first ? rollChance(d, { [t.first]: 1 }, rar) + (avgN - 1) * rollChance(d, t.cats, rar) : avgN * rollChance(d, t.cats, rar);
  return (1 - t.empty) * each * avgAmount(d);
}
// 0.25 的新槍：照地圖再乘一次
const findAvg = (list, d, mapId) => extraAvg(list, d.id) * (d.cat === 'weapon' ? FIND_WEAPON_MUL[mapId] ?? 1 : 1);

function expectedOnMap(containerCounts, npcCounts, sites = {}, mapId = 'forest') {
  const out = {};
  for (const d of Object.values(ITEMS)) {
    let n = 0;
    for (const kind of Object.keys(CONTAINERS)) n += perContainer(d, kind, mapId) * (containerCounts[kind] ?? 0);
    for (const [kind, list] of Object.entries(EXTRA_LOOT)) n += extraAvg(list, d.id) * (containerCounts[kind] ?? 0);
    for (const [kind, list] of Object.entries(EXTRA_GEAR)) n += extraAvg(list, d.id) * (containerCounts[kind] ?? 0);
    for (const [kind, list] of Object.entries(FIND_LOOT)) n += findAvg(list, d, mapId) * (containerCounts[kind] ?? 0);
    for (const [kind, list] of Object.entries(MED_LOOT)) n += extraAvg(list, d.id) * (containerCounts[kind] ?? 0);
    for (const [site, kinds] of Object.entries(sites)) {
      for (const [kind, c] of Object.entries(kinds)) {
        n += extraAvg(MED_SITE[site]?.[kind], d.id) * c; // 做醫療品的素材：抽一次的地方也照擲（放在最後面）
        const rule = SITE_REPLACE[site]?.[kind];
        if (!rule) {
          n += (extraAvg(SITE_LOOT[site]?.[kind], d.id) + extraAvg(FIND_SITE[site]?.[kind], d.id)) * c;
          continue;
        }
        // 抽一次的地方：原本的東西拿掉，換成抽中的好東西或很一般的東西
        n -= perContainer(d, kind, mapId) * c;
        n -= (findAvg(FIND_LOOT[kind], d, mapId) + extraAvg(EXTRA_LOOT[kind], d.id) + extraAvg(EXTRA_GEAR[kind], d.id)) * c;
        n += extraAvg(rule.pick, d.id) * c;
        const miss = 1 - rule.pick.reduce((s, p) => s + p.chance, 0);
        const avgOf = (list) => list.filter((p) => p.id === d.id).reduce((s, p) => s + (p.n[0] + p.n[1]) / 2, 0) / list.length;
        n += avgOf(rule.plain) * miss * c + (rule.extra ? avgOf(rule.extra) * 0.5 * c : 0);
      }
    }
    out[d.id] = n + (npcCounts[d.id] ?? 0);
  }
  return out;
}

// 敵人身上的東西（預設種子實際產生的結果）
function npcGear(mapId = 'forest') {
  const w = createWorld(DEFAULT_SEED, null, { players: 0, map: mapId });
  const counts = {};
  const byType = {};
  const add = (it) => {
    if (it) counts[it.id] = (counts[it.id] ?? 0) + (it.n || 1);
  };
  let npcs = 0;
  for (const e of w.entities) {
    if (e.kind !== 'npc') continue;
    npcs++;
    byType[e.type] = (byType[e.type] ?? 0) + 1;
    e.weapons.forEach(add);
    add(e.melee);
    add(e.armor);
    add(e.helmet);
    (e.carry ?? []).forEach(add);
    (e.inv ?? []).forEach(add); // 身上的投擲物
  }
  return { counts, npcs, byType };
}

// 用最普通的子彈打倒生命 100 的人要幾發（每發都中身體；彈開就是打不倒）
function shotsToDown(w, cls) {
  const ammo = Object.values(AMMO).find((a) => a.caliber === w.caliber && a.tier === 1);
  const pellets = ammo.pellets ?? w.pellets;
  const dmg = w.damage * ammo.dmgMul;
  const r = cls ? armorResult(ammo.pen, cls) : { factor: 1 };
  const per = r.bounce ? 0 : (r.flat !== undefined ? Math.min(r.flat, dmg) : dmg * r.factor) * pellets;
  return per > 0 ? String(Math.ceil(PLAYER.hp / per)) : '彈開';
}

// 地圖上特定位置的敵人才有的東西（例如守在雷達站的傭兵帶著機房鑰匙）
const SPAWN_DROPS = [[generateMap(DEFAULT_SEED), MAPS.forest.name], [generateMine(DEFAULT_SEED), MAPS.mine.name], [generateCity(DEFAULT_SEED), MAPS.city.name]].flatMap(([g, mapName]) => g.npcSpawns.flatMap((s) => (s.drops ?? []).map((d) => ({ ...d, type: s.type ?? 'scav', mapName }))));
// 黑石礦場上各種敵人有幾個（預設種子）
const MINE_COUNT = {};
for (const e of createWorld(DEFAULT_SEED, null, { players: 0, map: 'mine' }).entities) if (e.kind === 'npc') MINE_COUNT[e.type] = (MINE_COUNT[e.type] ?? 0) + 1;
const CITY_COUNT = {};
for (const e of createWorld(DEFAULT_SEED, null, { players: 0, map: 'city' }).entities) if (e.kind === 'npc') CITY_COUNT[e.type] = (CITY_COUNT[e.type] ?? 0) + 1;

// 哪些容器、哪些敵人身上會出現這件
function whereFound(d) {
  if (d.zombieOnly) return '殭屍模式的神秘箱（帶不出殭屍模式）';
  const out = [];
  const seenDrop = new Set();
  for (const sd of SPAWN_DROPS) {
    if (sd.id !== d.id) continue;
    const text = `${sd.mapName}${sd.type === 'zombie' ? '坑道裡' : `守在${KEYS[d.id]?.area ?? '附近'}`}的${ENEMIES[sd.type].name}身上（${pct(sd.chance)}）`;
    if (!seenDrop.has(text)) out.push(text);
    seenDrop.add(text);
  }
  const scavMaps = Object.values(MAPS).filter((m) => (m.scavKeys ?? SCAV_KEYS).includes(d.id)).map((m) => m.name);
  if (d.cat === 'key' && scavMaps.length) out.push(`${scavMaps.join('、')}的少數拾荒者身上`);
  if (d.cat === 'key' && STOCK_TABLE.some((t) => t.id === d.id)) out.push('商人（不一定有貨）');
  for (const t of Object.values(CONTAINERS)) if (rollChance(d, t.cats, t.rarity) > 0) out.push(t.name);
  for (const [kind, list] of Object.entries(EXTRA_LOOT)) for (const r of list) if (r.id === d.id) out.push(`${CONTAINERS[kind].name}（${pct(r.chance)}）`);
  for (const [kind, list] of Object.entries(EXTRA_GEAR)) for (const r of list) if (r.id === d.id) out.push(`${CONTAINERS[kind].name}（${pct(r.chance)}）`);
  for (const [kind, list] of Object.entries(FIND_LOOT)) for (const r of list) if (r.id === d.id) out.push(`${CONTAINERS[kind].name}（${pct(r.chance)}）`);
  for (const [kind, list] of Object.entries(MED_LOOT)) for (const r of list) if (r.id === d.id) out.push(`${CONTAINERS[kind].name}（${pct(r.chance)}）`);
  if (d.noPool && STOCK_TABLE.some((t) => t.id === d.id)) out.push(STOCK_TABLE.find((t) => t.id === d.id).chance >= 1 ? '商人（一定有貨）' : '商人（不一定有貨）');
  const siteText = {};
  for (const [site, kinds] of [...Object.entries(SITE_LOOT), ...Object.entries(FIND_SITE), ...Object.entries(MED_SITE)]) {
    for (const [kind, list] of Object.entries(kinds)) for (const r of list) if (r.id === d.id) (siteText[`${CONTAINERS[kind].name}（${pct(r.chance)}）`] ??= []).push(SITE_NAME[site] ?? site);
  }
  for (const [site, kinds] of Object.entries(SITE_REPLACE)) {
    for (const [kind, rule] of Object.entries(kinds)) for (const r of rule.pick) if (r.id === d.id) (siteText[`${CONTAINERS[kind].name}（${pct(r.chance)}，沒抽中是很一般的東西）`] ??= []).push(SITE_NAME[site] ?? site);
  }
  for (const [what, sites] of Object.entries(siteText)) out.push(`${[...new Set(sites)].join('、')}的${what}`);
  // 0.48 針劑：有沒有針、是這一種的機率（同一個規則的敵人寫在一起）
  const share = (mix) => (NEEDLE_MIX[mix]?.[d.id] ?? 0) / Object.values(NEEDLE_MIX[mix] ?? { x: 1 }).reduce((sum, v) => sum + v, 0);
  const needleText = (r) => `${r.chance >= 1 ? '一定有' : `${pct(r.chance)} 有`}${r.n[1] > 1 ? ` ${r.n[0]}～${r.n[1]} 支` : ''}針，每支是這種的機率 ${pct(share(r.mix))}`;
  for (const [kind, r] of Object.entries(NEEDLE_LOOT)) if (share(r.mix) > 0) out.push(`${CONTAINERS[kind].name}（${needleText(r)}）`);
  for (const [site, kinds] of Object.entries(NEEDLE_SITE)) for (const [kind, r] of Object.entries(kinds)) if (share(r.mix) > 0) out.push(`${SITE_NAME[site] ?? site}的${CONTAINERS[kind].name}（${needleText(r)}）`);
  const byRule = new Map();
  for (const [type, r] of Object.entries(NEEDLE_DROPS)) if (share(r.mix) > 0) (byRule.get(r) ?? byRule.set(r, []).get(r)).push(ENEMIES[type].name);
  for (const [r, names] of byRule) out.push(`${names.join('、')}身上（${needleText(r)}）`);
  // 0.59：只有城市下水道才有的（下水道的箱子、走私者倉庫的箱子）
  for (const [kind, list] of Object.entries(SEWER_FINDS)) for (const r of list) if (r.id === d.id) out.push(`${kind === 'warehouse' ? '下水道走私者倉庫的箱子（另外再擲' : `下水道的${CONTAINERS[kind].name}（`}${pct(r.chance)}）`);
  // 0.57：只有某張地圖才有的（市區地上的保險箱的下水道鑰匙）
  for (const [mapId, kinds] of Object.entries(MAP_FINDS)) for (const [kind, list] of Object.entries(kinds)) for (const r of list) if (r.id === d.id) out.push(`${MAPS[mapId].name}地上的${CONTAINERS[kind].name}（${pct(r.chance)}）`);
  for (const [type, list] of [...Object.entries(EXTRA_DROPS), ...Object.entries(FIND_DROPS), ...Object.entries(MED_DROPS)]) for (const r of list) if (r.id === d.id) out.push(`${ENEMIES[type].name}身上（${r.chance >= 1 ? '一定有' : pct(r.chance)}）`);
  for (const [type, e] of Object.entries(ENEMIES)) {
    if (e.noLoot || e.train) continue; // 搶劫模式的保全、警察：沒有屍體可以搜；1.18.0 火車模式的人類敵人不算搜打撤的
    const gear = [e.weapons, e.armor, e.helmet].some((t) => t && t[d.id] > 0);
    const drop = (e.drops ?? []).find((x) => x.id === d.id);
    const carry = e.carry && rollChance(d, CARRY[e.carry].cats, CARRY[e.carry].rarity) > 0;
    // 投擲物：帶手榴彈的敵人每一個隨機是哪一種（拾荒者只有少數人帶）
    const throws = Object.hasOwn(NPC_THROW_MIX, d.id) && ((e.grenades ?? 0) > 0 || type === 'scav');
    // 0.56：一定帶的投擲物（kit）、身上帶的子彈（ammoDrop）、槍上一定裝的配件（att）
    const fixed = e.kit?.[d.id] ? `${e.kit[d.id]} 個` : e.ammoDrop?.id === d.id ? `${e.ammoDrop.n[0]}～${e.ammoDrop.n[1]} 發` : Object.values(e.att ?? {}).includes(d.id) ? '槍上裝著' : e.sure?.includes(d.id) ? '一定有' : null;
    if (fixed) out.push(`${e.name}身上（${fixed}）`);
    else if (drop) out.push(`${e.name}身上（${drop.chance >= 1 ? '一定有' : pct(drop.chance)}）`);
    else if (gear || carry || (type === 'scav' && ['pistol_old', 'smg_worn', 'shotgun_pump', 'shotgun_double', 'armor_cloth', 'armor_police', 'helmet_hard'].includes(d.id))) out.push(`${e.name}身上`);
    else if (throws) out.push(type === 'scav' ? `${e.name}身上（少數）` : `${e.name}身上`);
  }
  return out.join('、') || '—';
}

export function buildItemList() { // 搜打撤（1.18.0 只列搜打撤的；名字照舊，給測試、別的工具用）
  const cc = mapCounts();
  const npc = npcGear();
  const onMap = expectedOnMap(cc, npc.counts, siteCounts(), 'forest');
  const ccMine = mapCounts(generateMine);
  const npcMine = npcGear('mine');
  const onMine = expectedOnMap(ccMine, npcMine.counts, siteCounts(generateMine), 'mine');
  const ccCity = mapCounts(generateCity);
  const npcCity = npcGear('city');
  const onCity = expectedOnMap(ccCity, npcCity.counts, siteCounts(generateCity), 'city');
  // 地圖上約：霧嵐林場／黑石礦場／市區
  const map = (id) => `${fmt(onMap[id])}／${fmt(onMine[id])}／${fmt(onCity[id])}`;
  const L = [];
  const h2 = (t) => L.push('', `## ${t}`, '');

  L.push('# 霧嵐林場 物品清單：搜打撤');
  L.push('');
  L.push(`> 這份清單是從遊戲資料自動產生的（\`npm run items\`），請不要手動修改。遊戲版本 ${GAME_VERSION}。`);
  L.push('> 只列搜打撤（霧嵐林場、黑石礦場、市區）拿得到、用得到的東西和安全屋；殭屍模式、火車模式專用的另外列，其他模式的清單見 [items.md](items.md)。');
  L.push('> 資料來源：`src/data/items.js`（物品數值）、`src/data/loot.js`（掉落表）、`src/data/workbench.js`（工作檯修理）。');
  L.push(`> 「地圖上約」是三張地圖（種子 ${DEFAULT_SEED}）上平均會有幾個，寫成「霧嵐林場／黑石礦場／市區」：箱子裡的期望值，加上敵人身上實際帶的（林場 ${npc.npcs} 個、礦場 ${npcMine.npcs} 個、市區 ${npcCity.npcs} 個敵人）。子彈是發數。`);

  h2('總覽');
  const cats = {};
  const exIds = Object.keys(ITEMS).filter(inExtraction);
  for (const id of exIds) cats[ITEMS[id].cat] = (cats[ITEMS[id].cat] ?? 0) + 1;
  L.push(table(['類別', '件數'], [...Object.entries(cats).map(([k, n]) => [CATEGORY_NAME[k] ?? k, n]), ['**合計**', `**${exIds.length}**`]]));

  h2('稀有度');
  L.push(table(['稀有度', '顏色', '槍的基礎爆頭率', '搜刮揭露時間'], RARITY_ORDER.map((r) => [RARITY[r].name, RARITY[r].color, pct(RARITY[r].headshot), `${RARITY[r].reveal} 秒`])));

  h2(`槍械（${ex(WEAPONS).length}）`);
  L.push('爆頭率：腰射／按住右鍵瞄準。霰彈槍的爆頭率是每顆彈丸。');
  L.push('「打倒一個人」：用最普通的子彈、每發都打中身體（霰彈是全部彈丸都中）、不算爆頭和護甲磨損，打倒生命 100 的人要幾發：沒穿甲／2 級甲／4 級甲。');
  L.push('0.25 的新槍（新款 .45 手槍、警用霰彈槍、新款衝鋒槍、新款精準步槍、軍規突擊步槍、榴彈發射器）不在箱子的類別抽籤裡，另外擲，哪裡拿得到見下面的「哪裡找得到」。');
  L.push('');
  L.push(table(
    ['名稱', '類型', '稀有度', '口徑', '傷害', '射速（發/分）', '彈匣', '換彈', '散佈（腰射/瞄準）', '射程', '子彈速度', '槍聲', '爆頭率', '打倒一個人', '配件格', '價值', '地圖上約', '說明'],
    byRarity(ex(WEAPONS)).map(([id, w]) => [
      w.name + (w.moveMul ? `（移動 ×${w.moveMul}）` : ''), WEAPON_TYPES[w.type].name, rar(w.rarity), CALIBER_NAME[w.caliber], w.launcher ? `爆炸 ${w.damage}（${w.blastRadius} 格）＋直接打中 ${w.direct}` : w.pellets > 1 ? `${w.damage} × ${w.pellets}` : w.damage,
      `${w.rpm}${w.auto ? '（全自動）' : ''}`, w.mag, `${w.reload} 秒`, `${w.spread}° / ${w.aimSpread}°`, `${w.range} 格`, w.speed, `${w.noise} 格`,
      w.launcher ? '—' : `${pct(headshotChance(w, false))} / ${pct(headshotChance(w, true))}`, w.launcher ? '—' : [0, 2, 4].map((c) => shotsToDown(w, c)).join('／'), weaponSlots(id).map((x) => ATT_SLOT_NAME[x]).join('、') || '—', w.value, map(id), w.desc,
    ]),
  ));

  {
    const gl = WEAPONS.launcher_40;
    L.push('');
    L.push(`榴彈發射器：射出去的 40mm 榴彈飛向準心（最遠 ${gl.range} 格、每秒 ${gl.speed} 格），撞到人、牆或飛到準心就爆：${gl.blastRadius} 格內中心傷害 ${gl.damage}（1.2 格內全額，越遠越小，穿甲 ${AMMO.ammo_40mm.pen}），直接打中的人再加 ${gl.direct}。飛不到 ${gl.arm} 格就撞到東西的是啞彈（不會爆，打到人只有一半的直接傷害）。和手榴彈一樣會飛過沙包、圍籬，牆、沙包後面的炸不到，自己也會被炸到。安全屋裡不能開。敵人不會拿。`);
  }

  h2(`近戰武器（${ex(MELEE).length}）`);
  L.push('無視護甲（頭盔也不算）、不會爆頭、揮砍聲很小。開局就帶著生鏽小刀。');
  L.push('');
  L.push(table(
    ['名稱', '稀有度', '傷害', `砍死一個人（生命 ${PLAYER.hp}）`, '每下間隔', '攻擊距離', '流血機率', '揮砍聲', '價值', '地圖上約', '說明'],
    byRarity(ex(MELEE)).map(([id, m]) => [
      m.name, rar(m.rarity), m.damage, `${Math.ceil(PLAYER.hp / m.damage)} 下`, `${(m.windup + m.recover).toFixed(2)} 秒`, `${m.reach} 格`, pct(m.bleed), `${m.noise} 格`, m.value, map(id), m.desc,
    ]),
  ));

  h2(`彈藥（${ex(AMMO).length}）`);
  L.push('每個口徑三階：普通 → 穿甲 → 高穿甲，越好的越稀有（弩箭兩種、40mm 榴彈一種）。價值是每發。');
  L.push('');
  L.push(table(
    ['名稱', '口徑', '階', '穿甲', '傷害倍率', '稀有度', '一疊', '價值', '地圖上約', '說明'],
    ex(AMMO).map(([id, a]) => [
      a.name, CALIBER_NAME[a.caliber], a.tier, a.pen, a.dmgMul === 1 ? '—' : `×${a.dmgMul}${a.pellets ? `（${a.pellets} 顆）` : ''}`, rar(a.rarity), ITEMS[id].stack, a.value, `${map(id)} 發`, a.desc,
    ]),
  ));

  h2('穿甲對照表');
  L.push('子彈打在護甲上剩下的傷害（固定規則，不擲骰）。護甲沒被打穿也會慢慢磨損。');
  L.push('');
  const res = (pen, cls) => {
    const r = armorResult(pen, cls);
    return r.bounce ? '彈開' : r.flat !== undefined ? `${r.flat} 點` : `×${r.factor}`;
  };
  L.push(table(['子彈', '穿甲', ...[1, 2, 3, 4, 5, 6].map((c) => `${c} 級`)], ex(AMMO).map(([, a]) => [a.name, a.pen, ...[1, 2, 3, 4, 5, 6].map((c) => res(a.pen, c))])));

  const gear = (cat) => byRarity(ex(GEAR).filter(([, g]) => g.cat === cat));
  h2(`防彈衣（${gear('armor').length}）`);
  L.push(table(['名稱', '稀有度', '等級', '耐久', '移動速度', '價值', '地圖上約', '說明'], gear('armor').map(([id, g]) => [g.name, rar(g.rarity), g.cls, g.dur, g.speedMul ? `×${g.speedMul}` : '—', g.value, map(id), g.desc])));
  h2(`頭盔（${gear('helmet').length}）`);
  L.push(table(['名稱', '稀有度', '等級', '耐久', '價值', '地圖上約', '說明'], gear('helmet').map(([id, g]) => [g.name, rar(g.rarity), g.cls, g.dur, g.value, map(id), g.desc])));
  h2(`背包（${gear('backpack').length}）`);
  L.push('口袋固定 8 格，背包再往上加。');
  L.push('');
  L.push(table(['名稱', '稀有度', '格數', '價值', '地圖上約', '說明'], gear('backpack').map(([id, g]) => [g.name, rar(g.rarity), `+${g.slots}`, g.value, map(id), g.desc])));

  const needles = byRarity(ex(MEDS).filter(([, m]) => m.stim));
  h2(`醫療（${ex(MEDS).length - needles.length}）`);
  L.push(table(['名稱', '稀有度', '使用時間', '效果', '一疊', '價值', '地圖上約', '說明'], byRarity(ex(MEDS).filter(([, m]) => !m.stim)).map(([id, m]) => {
    const boost = m.boost ? (m.boost.free ? `${m.boost.time} 秒內奔跑不耗體力` : `${m.boost.time} 秒內體力回復 ×${m.boost.regen}`) : '';
    const fx = [m.heal ? `回復 ${m.heal}` : '', m.regen ? `${m.regenTime} 秒內回復 ${m.regen}` : '', m.stopBleed ? '止血' : '', m.fixBone ? '治好骨折' : '', m.stamina ? '體力回滿' : '', boost].filter(Boolean).join('、');
    return [m.name, rar(m.rarity), `${m.use} 秒`, fx, m.stack, m.value, map(id), m.desc];
  })));
  L.push('');
  L.push(`夾板不在箱子的抽籤裡，另外擲：${['med_splint'].map((id) => `${ITEMS[id].name}（${whereFound(ITEMS[id])}）`).join('；')}。免費補給也送 1 個夾板。`);

  h2(`針劑（${needles.length}，0.48）`);
  L.push(`打一針 ${needles[0][1].use} 秒：照常走路（也可以跑），開槍會中斷（中斷了不會用掉）。打下去有一段時間的效果，效果結束後有副作用。同一種再打一次：效果時間重算，藥效過了每一針的副作用都算（時間累加，續命針每一針都扣生命上限）；不同的針可以同時有效，但同時 ${OVERDOSE.n} 種以上在作用就是「${OVERDOSE.name}」：${OVERDOSE.time} 秒內每秒扣 ${OVERDOSE.dps} 生命。H 快速治療不會挑針，要放在快捷欄（4～8）或從背包用。畫面左下角會列出作用中的針（綠）和副作用（紅）。都不在箱子的抽籤裡，另外擲（傭兵、Boss 身上，醫療櫃、保險箱）。舊存檔裡的止痛藥、止血帶照原價換成錢。`);
  L.push('');
  L.push(table(['名稱', '稀有度', '效果', '副作用', '一疊', '價值', '哪裡有', '說明'], needles.map(([id, m]) => {
    const t = stimText(m);
    return [m.name, rar(m.rarity), [t.now, t.effect].filter(Boolean).join('；'), t.side.replace(/^副作用/, ''), m.stack, m.value, whereFound(ITEMS[id]), m.desc];
  })));
  L.push('');
  const npcNames = { merc: ENEMIES.merc.name, elite: ENEMIES.elite.name, boss: '人類 Boss（祠主、工頭、傭兵指揮官）' };
  L.push(`敵人也會打針：${Object.entries(NPC_STIMS).map(([k, list]) => `${npcNames[k]}血掉到 ${list.map((s) => `${Math.round(s.at * 100)}%`).join('、')} 以下${list.length > 1 ? "各" : ""}打一次（${list.map((s) => ITEMS[s.id].name).join('、')}）`).join('；')}。打的時候 ${INJECT_TIME} 秒站著不開槍、聽得到打針的聲音（反擊的機會）；打了不會讓他身上掉出來的針變少。`);

  h2(`投擲物（${ex(THROWABLES).length}）`);
  L.push('G 破片手榴彈、F 煙霧彈、V 閃光彈、X 汽油彈：丟向滑鼠的位置（最遠 14 格），碰到牆、樹、關著的門會停下來，圍籬、沙包、木箱、灌木丟得過去。引信從丟出去開始算（汽油彈落地就燒）。');
  L.push('破片會被防彈衣擋（算穿甲等級），牆、樹、沙包、木箱後面的炸不到，自己也會被炸到。敵人看到腳邊的手榴彈會跑開。');
  L.push('閃光彈：範圍內、看得到它（中間沒有牆和煙）的人看不到東西，2 格內全額、越遠越短（邊緣 30%），背對著 ×0.45、側面 ×0.75；敵人被閃到時站在原地不開槍。汽油彈：火裡的人每秒受傷（護甲擋不住、不會流血、不會骨折），敵人會跑出來；倒地的人不會被燒。');
  L.push(`敵人身上：傭兵、祠主、工頭帶 2 個，拾荒者一成的人帶 1 個；每一個隨機是${Object.entries(NPC_THROW_MIX).map(([id, w]) => `${ITEMS[id].name} ${pct(w)}`).join('、')}（沒丟完的會留在屍體上）。被汽油彈燒到會著火：離開火之後再燒 ${BURN.time} 秒、每秒 ${BURN.dmg}，走進水裡就熄。`);
  L.push(`閃光彈、汽油彈不在箱子的抽籤裡，另外擲：${['throw_flash', 'throw_molotov'].map((id) => `${ITEMS[id].name}（${whereFound(ITEMS[id])}）`).join('；')}。`);
  L.push('');
  L.push(table(['名稱', '稀有度', '引信', '範圍', '效果', '一疊', '價值', '地圖上約', '說明'], byRarity(ex(THROWABLES)).map(([id, t]) => [
    t.name, rar(t.rarity), t.impact ? '落地就燒' : `${t.fuse} 秒`, `${t.radius} 格`,
    t.kind === 'frag' ? `中心傷害 ${t.damage}（1.2 格內全額，越遠越小）、穿甲 ${t.pen}、爆炸聲 ${t.noise} 格`
      : t.kind === 'flash' ? `看得到的人最多 ${t.blind} 秒看不到、聲音 ${t.noise} 格`
        : t.kind === 'molotov' ? `燒 ${t.duration} 秒，火裡每秒 ${t.damage} 傷害（護甲擋不住）`
          : `擋住所有人的視線 ${t.duration} 秒`,
    t.stack, t.value, map(id), t.desc,
  ])));

  h2(`修理工具（${Object.keys(REPAIR).length}）`);
  L.push(`野外修補每次會讓最大耐久少掉修補量的 ${pct(REPAIR_MAX_LOSS)}（安全屋的工作檯修理不會）。`);
  L.push('');
  L.push(table(['名稱', '稀有度', '修什麼', '回復耐久', '使用時間', '一疊', '價值', '地圖上約', '說明'], byRarity(Object.entries(REPAIR)).map(([id, r]) => [r.name, rar(r.rarity), r.target === 'armor' ? '防彈衣' : '頭盔', r.amount, `${r.use} 秒`, r.stack, r.value, map(id), r.desc])));

  h2(`貴重品（${Object.keys(VALUABLES).length}）`);
  L.push('專門帶出去賣錢。之後刷詞條、升級安全屋都要花錢，這是主要收入。價值是每個。');
  L.push('');
  L.push(table(['名稱', '稀有度', '價值', '一疊', '地圖上約', '說明'], byRarity(Object.entries(VALUABLES)).map(([id, v]) => [v.name, rar(v.rarity), v.value, v.stack, map(id), v.desc])));
  L.push('');
  L.push(`0.25 的新貴重品不在箱子的抽籤裡，另外擲：${Object.keys(VALUABLES).filter((id) => VALUABLES[id].noPool).map((id) => `${ITEMS[id].name}（${whereFound(ITEMS[id])}）`).join('；')}。`);

  h2(`素材（${ex(MATERIALS).length}）`);
  L.push('可以賣錢，也是工作檯修理、改造詞條、升級安全屋的材料。');
  L.push('');
  const benchUse = (id) => [
    BENCH_MATERIALS.some((m) => m.items[id]) ? '工作檯修理' : '',
    Object.values(REROLL_COST).some((c) => c.mats[id]) ? '改造詞條' : '',
    REFINE_COST.mats[id] ? '精煉詞條' : '',
    Object.values(AMMO_RECIPES).some((r) => r.mats[id]) ? '做子彈' : '',
    Object.values(ATT_RECIPES).some((r) => r.mats[id]) ? '做配件' : '',
    Object.values(MED_RECIPES).some((r) => r.mats[id]) ? '做醫療品' : '',
    UPGRADE_KEYS.some((k) => UPGRADES[k].levels.some((l) => l.mats[id])) ? '升級安全屋' : '',
  ].filter(Boolean).join('、');
  L.push(table(['名稱', '稀有度', '價值', '一疊', '用途', '地圖上約', '說明'], byRarity(ex(MATERIALS)).map(([id, m]) => [m.name, rar(m.rarity), m.value, m.stack, benchUse(id) || '（之後）', map(id), m.desc])));

  h2(`鑰匙（${Object.keys(KEYS).length}）`);
  L.push('打開地圖上上鎖的房間，裡面有保險箱、武器箱。鑰匙不會壞、可以一直用，但要帶在身上（背包、口袋、安全包）才打得開。放在安全包裡死了也不會掉。箱子裡搜不到。');
  L.push('');
  L.push(table(['名稱', '稀有度', '開哪裡', '哪裡拿得到', '價值', '說明'], byRarity(Object.entries(KEYS)).map(([id, k]) => [k.name, rar(k.rarity), k.where, whereFound(ITEMS[id]), k.value, k.desc])));

  h2(`配件（${Object.keys(ATTACHMENTS).length}）`);
  L.push('裝在槍上的零件：在安全屋工作檯的「配件」分頁裝、拆（要先蓋配件台）。一格裝一個，同一格的效果不會疊；不同格的效果相乘。配件跟著槍走：死了跟著槍掉，賣槍、保險都算配件的價值，分解槍時配件會退回來。局裡不能拆。');
  L.push(`哪裡拿得到：武器箱 ${pct(ATT_LOOSE.gunbox)}、保險箱 ${pct(ATT_LOOSE.safe)}（只出稀有以上）、櫃子 ${pct(ATT_LOOSE.cabinet)} 多一個配件；箱子裡的槍 ${pct(ATT_FOUND_GUN)} 已經裝了一個；敵人的槍：${Object.entries(ATT_NPC).map(([t, a]) => `${ENEMIES[t].name} ${pct(a.chance)}（最多 ${a.max} 個）`).join('、')}。商人賣普通的幾種，配件台 2、3 級可以自己做。`);
  L.push('');
  const attCount = (mapId) => {
    const w = createWorld(DEFAULT_SEED, null, { players: 0, map: mapId });
    const n = {};
    const add = (id) => (n[id] = (n[id] ?? 0) + 1);
    for (const c of w.containers) for (const it of c.items) {
      if (ITEMS[it.id].cat === 'attachment') add(it.id);
      for (const id of Object.values(it.att ?? {})) add(id);
    }
    for (const e of w.entities) for (const g of e.weapons ?? []) for (const id of Object.values(g?.att ?? {})) add(id);
    return n;
  };
  const attF = attCount('forest');
  const attM = attCount('mine');
  const attC = attCount('city');
  L.push(table(['名稱', '格子', '稀有度', '效果', '裝得上', '價值', '商人', '自己做', `這個種子的地圖上（林場／礦場／市區）`, '說明'], byRarity(Object.entries(ATTACHMENTS)).map(([id, a]) => [
    a.name, ATT_SLOT_NAME[a.slot], rar(a.rarity), attEffectText(id), attTypesText(id), a.value,
    STOCK_TABLE.some((t) => t.id === id) ? '有（不一定有貨）' : '—', ATT_RECIPES[id] ? `配件台 ${ATT_RECIPES[id].lv} 級` : '—', `${attF[id] ?? 0}／${attM[id] ?? 0}／${attC[id] ?? 0}`, a.desc,
  ])));
  L.push('');
  L.push(`每類槍的配件格：${Object.entries(WEAPON_TYPES).map(([, t]) => `${t.name}（${t.slots.map((x) => ATT_SLOT_NAME[x]).join('、')}）`).join('；')}。`);
  L.push(`例外：${ex(WEAPONS).filter(([, w]) => w.noSlots).map(([, w]) => `${w.name}沒有${w.noSlots.map((x) => ATT_SLOT_NAME[x]).join('、')}格`).join('、')}（內建滅音器的槍沒有槍口格；一次只裝一兩發的沒有彈匣格）。`);

  h2('哪裡找得到');
  L.push(`每個容器開局時抽幾件：先依「類別」權重抽類別，再依「稀有度」權重抽稀有度，最後在同稀有度的物品裡平均抽一件。預設地圖上的容器數量（藏匿點每局位置、數量都不同）：`);
  L.push('');
  const catNames = [...new Set(Object.values(CONTAINERS).flatMap((t) => Object.keys(t.cats)))];
  const share = (t, k) => {
    const total = Object.values(t.cats).reduce((s, w) => s + w, 0);
    return t.cats[k] ? pct(t.cats[k] / total) : '—';
  };
  const rshare = (t, r) => {
    const total = Object.values(t.rarity).reduce((s, w) => s + w, 0);
    return t.rarity[r] ? pct(t.rarity[r] / total) : '—';
  };
  const rows = [
    ...Object.entries(CONTAINERS).map(([kind, t]) => [t.name, `${cc[kind] ?? 0}／${ccMine[kind] ?? 0}／${ccCity[kind] ?? 0}`, `${t.count[0]}～${t.count[1]}`, pct(t.empty), ...catNames.map((k) => share(t, k)), ...RARITY_ORDER.map((r) => rshare(t, r))]),
    ...Object.entries(CARRY).map(([key, t]) => {
      const types = Object.keys(ENEMIES).filter((k) => ENEMIES[k].carry === key);
      const n = `${types.reduce((s, k) => s + (npc.byType[k] ?? 0), 0)}／${types.reduce((s, k) => s + (npcMine.byType[k] ?? 0), 0)}／${types.reduce((s, k) => s + (npcCity.byType[k] ?? 0), 0)}`;
      return [`${types.map((k) => ENEMIES[k].name).join('、')}身上的雜物`, n, `${t.count[0]}～${t.count[1]}`, '—', ...catNames.map((k) => share(t, k)), ...RARITY_ORDER.map((r) => rshare(t, r))];
    }),
  ];
  L.push(table(['容器', '地圖上幾個（林場／礦場／市區）', '每個幾件', '空的機率', ...catNames.map((k) => CATEGORY_NAME[k] ?? k), ...RARITY_ORDER.map((r) => RARITY[r].name)], rows));
  L.push('');
  L.push('**武器箱一定有一把槍**（第一件一定是槍，其他件照上面的類別抽）。武器箱的稀有度照地圖（槍、子彈、護甲都照這個；上面那一列是礦場的）：林場好槍少、普通槍多，市區好槍多一些，礦場在中間。0.25 的新槍另外擲的機率也照地圖乘一次（林場 ×' + FIND_WEAPON_MUL.forest + '、礦場 ×' + FIND_WEAPON_MUL.mine + '、市區 ×' + FIND_WEAPON_MUL.city + '）。');
  L.push('');
  L.push(table(['武器箱', ...RARITY_ORDER.map((r) => RARITY[r].name)], [['霧嵐林場', 'forest'], ['黑石礦場', 'mine'], ['市區', 'city']].map(([name, id]) => {
    const t = GUNBOX_RARITY[id];
    const total = Object.values(t).reduce((x, w) => x + w, 0);
    const pct1 = (v) => `${Math.round(v * 1000) / 10}%`;
    return [name, ...RARITY_ORDER.map((r) => pct1(t[r] / total))];
  })));
  L.push('');
  // 拾荒者身上的裝備（預設種子實際產生的），死後全部可以從屍體搜到
  const worn = Object.entries(npc.counts).filter(([id]) => ['weapon', 'melee', 'armor', 'helmet'].includes(ITEMS[id].cat)).sort((a, b) => b[1] - a[1]);
  L.push(`${npc.npcs} 個敵人身上的裝備（死後全部可以從屍體搜到）：${worn.map(([id, n]) => `${ITEMS[id].name} ×${n}`).join('、')}。`);
  L.push('');
  L.push(table(['物品', '會出現在'], Object.values(ITEMS).filter((d) => inExtraction(d.id)).map((d) => [d.name, whereFound(d)])));

  h2(`敵人（${Object.values(ENEMIES).filter((e) => (e.human && !e.noLoot && !e.train) || (e.beast && !e.horde)).length} 種）`); // 1.18.0 只算搜打撤的（殭屍在殭屍模式、警察在搶劫模式、火車模式的人類敵人在火車模式）
  L.push('敵人的數值在 `src/data/enemies.js`。打倒之後都可以搜屍體：身上的裝備、雜物，加上「一定有」的東西。');
  L.push('');
  const w = (t) => (t ? Object.keys(t).filter((k) => k !== 'none').map((k) => ITEMS[k].name).join('、') : '—');
  const drops = (e) => [...(e.drops ?? []).map((x) => `${ITEMS[x.id].name}（${x.chance >= 1 ? '一定有' : pct(x.chance)}）`), ...(e.sure ?? []).map((id) => `${ITEMS[id].name}（一定有）`)].join('、') || '—';
  L.push('**用槍的**（和拾荒者同一套 AI：交火時會橫移、大喊叫同伴過來，你躲起來會追過去找）');
  L.push('');
  const count = (type) => `${npc.byType[type] ?? 0}／${MINE_COUNT[type] ?? 0}／${CITY_COUNT[type] ?? 0}`;
  // 有護甲上限的地圖（霧嵐林場）：Boss 以外的敵人只穿到幾級
  const capNote = (e) => (e.boss ? '' : Object.values(MAPS).filter((m) => m.gearMax).map((m) => `（${m.name}最多 ${m.gearMax} 級）`).join(''));
  L.push(`「地圖上幾個」：霧嵐林場／黑石礦場／市區（預設種子 ${DEFAULT_SEED}）。`);
  L.push('');
  L.push(table(['名稱', '地圖上幾個', '生命', '準度', '武器', '防彈衣', '頭盔', '一定有', '說明'], Object.entries(ENEMIES).filter(([, e]) => e.human && !e.noLoot && !e.train).map(([type, e]) => [
    e.name, count(type), e.hp, e.skill ? NPC_SKILL[e.skill].name : '依裝備（弱～強）',
    type === 'scav' ? '老舊手槍、磨損衝鋒槍、泵動霰彈槍、雙管獵槍' : w(e.weapons), type === 'scav' ? '布質防刺背心、警用防彈衣（一半的人沒有）' : w(e.armor) + capNote(e),
    type === 'scav' ? '工地安全帽（四分之一）' : w(e.helmet) + (e.helmet && e.helmet.none ? '（有的沒有）' : '') + capNote(e), drops(e), e.desc,
  ])));
  L.push('');
  L.push('**野獸**（近身撲咬：撲過來之前有一小段準備動作，看得到、躲得掉；咬人無視護甲）');
  L.push('');
  L.push(table(['名稱', '地圖上幾個', '生命', '速度（追／走）', '視野', '攻擊', '流血機率', '天生硬皮', '一定有', '說明'], Object.entries(ENEMIES).filter(([, e]) => e.beast && !e.horde).map(([type, e]) => [
    e.name, count(type), e.hp, `${e.speed}／${e.walk} 格/秒`, `${e.vision} 格${e.cone >= 360 ? '（四面八方）' : `（${e.cone}°）`}`,
    `${e.attack.damage}（每 ${(e.attack.windup + e.attack.recover).toFixed(2)} 秒）`, pct(e.attack.bleed), e.hide ? `${e.hide} 級` : '—', drops(e), e.desc,
  ])));
  L.push('');
  L.push(`玩家走路 ${PLAYER.speedWalk}、奔跑 ${PLAYER.speedSprint} 格/秒。`);

  h2('安全屋的商人');
  L.push(`開始的錢：${START_MONEY.toLocaleString()} 元　倉庫：${STASH_SLOTS} 格（子彈、貴重品不佔格，另外最多 ${FREE_STACKS} 疊）。每打完一局（撤離或死掉）回到安全屋，商人的貨架就換一批。`);
  L.push('');
  L.push(`收購：貴重品、素材照原價（×${SELL_RATE.valuable}）；其他東西 ×${SELL_RATE.default}；防彈衣、頭盔再乘上剩下的耐久比例；槍裡的子彈另外算錢。`);
  L.push('');
  L.push(table(['東西', '有貨的機率', '一次進貨', '單價', '一次買', '一次花'], STOCK_TABLE.map((t) => {
    const d = ITEMS[t.id];
    const price = Math.ceil(d.value * t.markup);
    const pack = buyPack(t.id);
    const unit = d.cat === 'ammo' ? '發' : '個';
    return [d.name, pct(t.chance), `${t.n[0]}～${t.n[1]} ${unit}`, `${price} 元（原價 ×${t.markup}）`, `${pack} ${unit}`, `${price * pack} 元`];
  })));

  h2('詞條');
  L.push(`槍、近戰武器、防彈衣、頭盔可以有詞條（普通、優良 ${AFFIX_SLOTS.common} 條；稀有以上 ${AFFIX_SLOTS.rare} 條）。每條三階，數值見下表。`);
  L.push(`安全屋的工作檯「改造詞條」：花錢和電子零件整個重抽（1 階 ${AFFIX_TIER_WEIGHT[1]}%、2 階 ${AFFIX_TIER_WEIGHT[2]}%、3 階 ${AFFIX_TIER_WEIGHT[3]}%）；「精煉」：花 ${REFINE_COST.money.toLocaleString()} 元和霧之心 ${REFINE_COST.mats.loot_mistheart} 個，所有詞條升到 3 階。`);
  L.push(`箱子裡搜到的武器、護甲有 ${pct(FOUND_AFFIX_CHANCE)} 機率自帶一條 1～2 階的詞條。有詞條的東西賣給商人比較貴（每一階 +12%）。`);
  L.push('');
  const catName = { weapon: '槍', melee: '近戰', armor: '防彈衣', helmet: '頭盔' };
  L.push(table(['詞條', '誰可以有', '1 階', '2 階', '3 階'], Object.values(AFFIXES).map((a) => [a.name, a.cats.map((c) => catName[c]).join('、'), ...a.values.map((v) => a.text(v))])));
  L.push('');
  L.push(table(['稀有度', '改造一次'], Object.entries(REROLL_COST).map(([r, c]) => [RARITY[r].name, `${c.money.toLocaleString()} 元、${Object.entries(c.mats).map(([id, n]) => `${ITEMS[id].name} ${n}`).join('、')}`])));

  h2('安全屋升級');
  L.push('在工作檯的「升級安全屋」分頁花錢和素材，永久提升。死掉也不會不見。');
  L.push('');
  L.push(table(['升級', '效果', '等級', '累計效果', '價格', '素材'], UPGRADE_KEYS.flatMap((k) => UPGRADES[k].levels.map((l, i) => [
    i === 0 ? UPGRADES[k].name : '', i === 0 ? UPGRADES[k].what : '', i + 1, UPGRADES[k].labels ? UPGRADES[k].labels[i + 1] : UPGRADES[k].base ? `${UPGRADES[k].base + l.bonus} ${UPGRADES[k].unit}（一開始 ${UPGRADES[k].base}）` : `+${l.bonus} ${UPGRADES[k].unit}`, `${l.money.toLocaleString()} 元`,
    Object.entries(l.mats).map(([id, n]) => `${ITEMS[id].name} ${n}`).join('、'),
  ]))));

  h2('做子彈（裝彈台）');
  L.push('工作檯的「做子彈」分頁。要先在「升級安全屋」蓋裝彈台：裝彈台幾級，就做得出幾階的子彈。幾階的子彈就要幾個火藥，高穿甲彈還要 1 個碳化鎢彈芯；配方不吃子彈。');
  L.push('做起來大約是商人價的 75%（高穿甲彈 85%），但光是錢就比做出來的子彈賣回去的多，不能拿來賺錢。.308 高穿甲彈、40mm 榴彈不能做。火藥、碳化鎢彈芯商人不賣。');
  L.push('');
  const storePrice = (id) => {
    const st = STOCK_TABLE.find((x) => x.id === id);
    return st ? Math.ceil(ITEMS[id].value * st.markup) : null;
  };
  L.push(table(['做出來的子彈', '發數', '要幾級', '錢', '素材', '每發（錢＋素材）', '商人每發'], Object.entries(AMMO_RECIPES).map(([id, r]) => {
    const matV = Object.entries(r.mats).reduce((v, [m, n]) => v + ITEMS[m].value * n, 0);
    return [ITEMS[id].name, r.n, `${AMMO[id].tier} 級`, `${r.money.toLocaleString()} 元`, Object.entries(r.mats).map(([m, n]) => `${ITEMS[m].name} ${n}`).join('、'), ((r.money + matV) / r.n).toFixed(1), storePrice(id) ?? '—'];
  })));

  h2('做配件（配件台）');
  L.push('工作檯的「配件」分頁。配件台 2 級做得出普通配件、3 級做得出進階配件；滅音器做不出來。光是錢就比做出來的配件賣給商人拿到的多，不能拿來賺錢。');
  L.push('');
  L.push(table(['做出來的配件', '要幾級', '錢', '素材', '錢＋素材', '配件價值'], Object.entries(ATT_RECIPES).map(([id, r]) => {
    const matV = Object.entries(r.mats).reduce((v, [m, n]) => v + ITEMS[m].value * n, 0);
    return [ITEMS[id].name, `${r.lv} 級`, `${r.money.toLocaleString()} 元`, Object.entries(r.mats).map(([m, n]) => `${ITEMS[m].name} ${n}`).join('、'), r.money + matV, ITEMS[id].value];
  })));

  h2('做醫療品（醫療站）');
  L.push('工作檯的「做醫療品」分頁（0.39）。醫療站 1 級做得出繃帶、夾板，2 級再做得出再生針、鎮痛針、能量飲料、急救包，3 級再做得出軍用醫療包、腎上腺素、護體針、專注針、手術包（續命針做不出來）。光是錢就比做出來的賣給商人拿到的多，不能拿來賺錢；錢＋素材比跟商人買便宜。布、醫用酒精商人有賣，草藥、藥品原料要自己找。');
  L.push('');
  L.push(table(['做出來的', '個數', '要幾級', '錢', '素材', '錢＋素材', '商人賣'], Object.entries(MED_RECIPES).map(([id, r]) => {
    const matV = Object.entries(r.mats).reduce((v, [m, n]) => v + ITEMS[m].value * n, 0);
    const shop = storePrice(id);
    return [ITEMS[id].name, r.n, `${r.lv} 級`, `${r.money.toLocaleString()} 元`, Object.entries(r.mats).map(([m, n]) => `${ITEMS[m].name} ${n}`).join('、'), r.money + matV, shop ? shop * r.n : '—'];
  })));

  h2('分解');
  L.push(`工作檯的「分解」分頁：背包、倉庫裡的東西拆成素材（身上裝備的要先卸下來，保了險的不能拆）。拆出來的素材總共值賣價的 ${DISMANTLE_RATE.map((r) => `${Math.round(r * 100)}%`).join('／')}（工具組 0／1／2 級），一定比直接賣掉少；每種素材一次最多拆出一疊。槍裡的子彈會退回來。`);
  L.push('');
  const mixName = (list) => list.map(([id, sh]) => `${ITEMS[id].name} ${Math.round(sh * 100)}%`).join('、');
  const catLabel = { weapon: '槍', melee: '近戰武器', armor: '防彈衣', helmet: '頭盔', backpack: '背包', ammo: '子彈', attachment: '配件' };
  L.push(table(['東西', '拆成（份額）'], [...Object.entries(DISMANTLE).map(([c, list]) => [catLabel[c] ?? c, mixName(list)]), ...Object.entries(DISMANTLE_ITEMS).map(([id, list]) => [ITEMS[id].name, mixName(list)])]));
  L.push('');
  L.push('全新、沒有詞條時拆出來的東西（子彈是一整疊）：');
  L.push('');
  const disIds = Object.keys(ITEMS).filter((id) => Object.hasOwn(DISMANTLE, ITEMS[id].cat) || Object.hasOwn(DISMANTLE_ITEMS, id));
  const yieldText = (it, lv) => dismantleMaterials(it, { upgrades: { tools: lv } }).map((g) => `${ITEMS[g.id].name} ${g.n}`).join('、') || '—';
  L.push(table(['東西', '直接賣', ...DISMANTLE_RATE.map((_, lv) => `工具組 ${lv} 級`)], disIds.map((id) => {
    const d = ITEMS[id];
    const it = { id, n: d.cat === 'ammo' ? d.stack : 1, ...(d.dur ? { dur: d.dur, max: d.dur } : {}) };
    return [`${d.name}${it.n > 1 ? ` ×${it.n}` : ''}`, `${sellPrice(it).toLocaleString()} 元`, ...DISMANTLE_RATE.map((_, lv) => yieldText(it, lv))];
  })));

  h2('安全屋工作檯修理');
  L.push(`修到滿、不會降低最大耐久。每修 ${BENCH_POINTS_PER_SET} 點（不滿也算一份）要一份素材。工具組升級後修理費（錢）少 ${REPAIR_DISCOUNT.slice(1).map((r) => `${Math.round(r * 100)}%`).join('／')}。`);
  L.push('');
  const matName = (items) => Object.entries(items).map(([id, n]) => `${ITEMS[id].name} ${n}`).join('、');
  L.push(table(['護甲等級', '每點耐久', '每份素材'], [1, 2, 3, 4, 5, 6].map((c) => [`${c} 級`, `${BENCH_COST_PER_POINT[c]} 元`, matName((BENCH_MATERIALS.find((m) => c <= m.maxCls) ?? BENCH_MATERIALS.at(-1)).items)])));
  L.push('');
  return L.join('\n');
}

// 1.18.0 殭屍模式（療養院）的清單：專用的槍、子彈、道具，和牆上的槍、神秘箱、強化台、能力飲料、砲塔、Boss
function buildZombie() {
  const L = [];
  const h2 = (t) => L.push('', `## ${t}`, '');
  L.push('# 霧嵐林場 物品清單：殭屍模式');
  L.push('');
  L.push(`> 這份清單是從遊戲資料自動產生的（\`npm run items\`），請不要手動修改。遊戲版本 ${GAME_VERSION}。`);
  L.push('> 資料來源：`src/data/asylum.js`（地圖的配置）、`src/sim/zombies.js`（規則）、`src/data/items.js`（數值）。其他模式的清單見 [items.md](items.md)。');
  L.push('');
  L.push('牆上的槍、神秘箱裡也有一般的槍（數值見 [搜打撤的清單](物品清單-搜打撤.md) 的槍械），下面先列殭屍模式專用的。');
  const zw = Object.entries(WEAPONS).filter(([id]) => isZombieOnly(id));
  h2(`殭屍模式專用的槍（${zw.length}）`);
  L.push(table(['名稱', '類型', '稀有度', '口徑', '傷害', '射速（發/分）', '彈匣', '換彈', '穿透', '槍聲', '說明'], zw.map(([, w]) => [
    w.name, WEAPON_TYPES[w.type].name, rar(w.rarity), CALIBER_NAME[w.caliber], w.launcher ? `爆炸 ${w.damage}（${w.blastRadius} 格）` : w.pellets > 1 ? `${w.damage} × ${w.pellets}` : w.damage,
    `${w.rpm}${w.auto ? '（全自動）' : ''}`, w.mag, `${w.reload} 秒`, w.pierce ? `${w.pierce} 隻` : '—', `${w.noise} 格`, w.desc,
  ])));
  const zo = Object.entries(ITEMS).filter(([id, d]) => isZombieOnly(id) && d.cat !== 'weapon');
  h2(`殭屍模式專用的子彈、道具（${zo.length}）`);
  L.push(table(['名稱', '類別', '一疊', '說明'], zo.map(([, d]) => [d.name, CATEGORY_NAME[d.cat] ?? d.cat, d.stack ?? 1, d.desc])));
  h2('殭屍模式（療養院）');
  L.push('和主遊戲完全分開：裝備帶不進去、東西帶不出來，存檔不會變。玩法在 `src/sim/zombies.js`，地圖的配置在 `src/data/asylum.js`。');
  L.push('');
  L.push(`開局：老舊手槍＋${reserveFor('pistol_old')} 發 9mm、生鏽小刀、2 顆手榴彈、${ZM.startPoints} 分。每一回合多 1 顆手榴彈（最多 ${ZM.grenadesMax} 顆）。撐過第 ${ZM.maxRound} 回合就贏。`);
  L.push('');
  L.push(`分數：打中 +${ZM.hit}（同一隻同一下只算一次）、打死 +${ZM.kill}（爆頭再 +${ZM.head}、刀砍再 +${ZM.melee}）、修一片木板 +${ZM.board}（每回合最多 ${ZM.boardCap}）。刀砍殭屍的傷害 ×${ZM.meleeMul}。${ZM.regenDelay} 秒沒受傷就回血（每秒 ${ZM.regenRate}）。`);
  L.push('');
  L.push('霧屍的生命：第 9 回合以前每回合 +25，之後每回合 ×1.03（跑屍 ×0.65、爬屍 ×0.8、爆屍 ×1.7、吐酸屍 ×0.8、盔甲屍 ×1.4、尖叫者 ×0.8、野狗 ×0.35）。數量是 (4 + 2 × 回合 + 0.12 × 回合²) × 1.5，多一個人再 +50%。');
  L.push('');
  L.push(table(['回合', '一個人', '四個人', '霧屍的生命', '手榴彈正中央'], [1, 2, 3, 5, 10, 15, 20, 30, 40, 50].map((r) => [r, roundCount(r, 1), roundCount(r, 4), Math.round(roundHp(r)), Math.round(THROWABLES.throw_frag.damage * blastMul(r))])));
  L.push('');
  L.push('爆炸（手榴彈、榴彈、誘餌娃娃）打殭屍跟著回合變強：正中央大約炸死一隻同回合的霧屍（霧光槍不算）。');
  L.push('');
  L.push(`場上${Number.isFinite(ZM.maxAlive) ? `最多 ${ZM.maxAlive} 隻` : '的殭屍沒有上限'}。特殊殭屍（霧屍、野狗以外的）跑得比原本的速度快 ${Math.round((SPECIAL_SPEED - 1) * 100)}%。窗戶 ${WINDOWS.length} 扇，每扇兩格寬、每格 6 片木板（一格一次一隻，一扇窗最多兩隻一起拆、一起爬進來）。`);
  L.push('');
  L.push(table(['殭屍', '說明'], Object.entries(ENEMIES).filter(([type, e]) => (e.horde && !e.ot) || type === 'zombie').map(([, e]) => [e.name, e.horde ? e.desc : '殭屍模式：最多的那一種。前幾回合用走的，後面開始有小跑、跑的。'])));
  L.push('');
  L.push('另外還有一個很少出現的彩蛋回合（不列出來，遇到就知道了）。');
  L.push('');
  L.push(table(['堵住的門', '分數', '連接'], BUY_DOORS.map((d) => [d.id, d.price, d.areas.map((a) => AREAS[a].name).join(' ↔ ')])));
  L.push('');
  const areaOf = (g) => AREAS.find((a) => g.x >= a.x - 1 && g.x <= a.x + a.w && g.y >= a.y - 1 && g.y <= a.y + a.h)?.name ?? '';
  L.push(table(['牆上的槍', '在哪', '買', '補子彈'], WALL_BUYS.map((g) => [ITEMS[g.weapon].name, areaOf(g), g.price, Math.ceil(g.price / 2)])));
  L.push('');
  const boxTotal = Object.values(BOX_POOL).reduce((s, v) => s + v, 0);
  L.push(`神秘箱：${BOX_PRICE} 分隨機一把（不會抽到身上已經有的）。抽了 4～9 次之後會抽到熊：分數退回，箱子搬到別的地方。`);
  L.push('');
  L.push(table(['神秘箱的槍', '機率', '彈匣', '拿到時的備彈', '彈藥箱'], Object.entries(BOX_POOL).sort((a, b) => b[1] - a[1]).map(([id, w]) => (ITEMS[id].cat === 'weapon' ? [ITEMS[id].name, pct(w / boxTotal), ITEMS[id].mag, reserveFor(id), ammoBoxPrice(id)] : [ITEMS[id].name, pct(w / boxTotal), '—', '3 個', '—']))));
  L.push('');
  L.push('備彈：牆上的槍、開局的手槍是彈匣 × 5（30～300 發）；神秘箱的槍是彈匣 × 8（霰彈槍、狙擊槍至少 50，最多 400 發）。同口徑的子彈共用。');
  L.push('');
  L.push(`強化台：在${areaOf(PAP_SPOT)}，要有電。花分數強化手上那把槍，每把可以強化兩次（第二次要先強化過一次）。數值都是和原本的槍比；強化過的槍補子彈比較貴。`);
  L.push('');
  L.push(table(['強化', '分數', '傷害', '彈匣和備彈', '穿甲', '穿透', '射速', '換彈時間', '名字', '彈藥箱', '牆上補子彈'], PAP.map((k, i) => [
    i === 0 ? '第一次' : '第二次', PAP_PRICES[i], `×${k.damage}`, `×${k.mag}`, `+${k.pen}`, `+${k.pierce} 隻（會穿透的槍）`, k.rpm === 1 ? '—' : `×${k.rpm}`, k.reload === 1 ? '—' : `×${k.reload}`, `加「${k.name.slice(1, -1)}」`, `×${k.ammoBox}`, `×${k.wall}`,
  ])));
  L.push('');
  const ZW = Object.keys(ITEMS).filter((id) => ITEMS[id].zombieOnly && (ITEMS[id].cat === 'weapon' || ITEMS[id].cat === 'throw'));
  L.push(table(['殭屍模式專用', '哪裡拿', '彈匣', '備彈', '穿透', '說明'], ZW.map((id) => {
    const d = ITEMS[id];
    const wb = WALL_BUYS.find((g) => g.weapon === id);
    const where = wb ? `牆上（${areaOf(wb)}，${wb.price} 分）` : `神秘箱 ${pct(BOX_POOL[id] / boxTotal)}`;
    return d.cat === 'weapon' ? [d.name, where, d.mag, reserveFor(id), d.pierce ? `${d.pierce} 隻` : '—', d.desc] : [d.name, where, '—', 3, '—', d.desc];
  })));
  L.push('');
  L.push(`穿透：子彈打穿殭屍之後繼續飛，最多再打表上的隻數，每穿一隻傷害 ×${PIERCE.falloff}。`);
  L.push('');
  L.push(`機槍塔箱：在${areaOf(TURRET_SPOT)}，${TURRET_PRICE} 分買一座機槍塔（每個人最多一座：身上的、場上的都算），按 B 放在面前：自動打 ${TURRET.range} 格內看得到的殭屍，每分鐘 ${TURRET.rpm} 發，沒有時間限制。殭屍會打它（離殭屍 ${TURRET.aggro} 格內、比最近的人還近就先打機槍塔；一下扣那隻殭屍咬人的傷害，爆屍爆炸 ×${TURRET.blast}），生命 ${TURRET.hp}，打壞了就不會動，走過去按 E 修理（${TURRET_FIX} 分，誰修都可以）。沒壞的時候站在旁邊按 B 收回來（血不會回）。打 Boss（加班回合的 AI wang、同事也算）傷害 ×${TURRET.bossMul}。打死的分數算放的人的。一發的傷害跟著回合變強：第 1 回合 ${Math.round(turretDamage(1))}、第 20 回合 ${Math.round(turretDamage(20))}、第 50 回合 ${Math.round(turretDamage(50))}。`);
  L.push(`升級（0.47）：機槍塔、火焰塔買來是 Lv1，站在旁邊按 E 升級（誰升都可以；壞了要先修，火焰塔燃料不到九成先加燃料），最高 Lv${TURRET_MAX_LV}，收回再放下等級不變。機槍塔、火焰塔寫的數值都是 Lv${TURRET_MAX_LV}（Lv1 的轉速、射速、傷害照下表打折）。`);
  L.push(table(['等級', '轉速', '射速（火焰塔：多久燒一次）', '傷害（火焰塔的著火也是）', '機槍塔升到這一級', '火焰塔升到這一級'], TURRET_LV.turn.map((_, i) => [`Lv${i + 1}`, `×${TURRET_LV.turn[i]}`, `×${TURRET_LV.rate[i]}`, `×${TURRET_LV.dmg[i]}`, i ? `${TURRET_UP[i - 1]} 分` : '買來就是', i ? `${FLAME_UP[i - 1]} 分` : '買來就是'])));
  L.push(`火焰塔箱（0.45）：在${areaOf(FLAME_SPOT)}，${FLAME_PRICE} 分買一座火焰塔（和機槍塔分開算：每種每個人最多一座；身上一次只帶得了一座），按 B 放在面前：轉向 ${FLAME.range} 格內最近的殭屍噴火（轉得比機槍塔慢；有小怪就先打小怪，只有 Boss 才打 Boss），前方 ${FLAME.cone * 2} 度扇形裡的殭屍每 ${FLAME.tick} 秒燒一次，一下是同一回合霧屍生命的 ${Math.round(FLAME.dmg * 100)}%（最少 ${FLAME.minDmg}）；燒到的著火 ${FLAME.burn.t} 秒（每秒霧屍生命的 ${Math.round(FLAME.burn.dps * 100)}%）、變慢 ${FLAME.slow.t} 秒（速度 ×${FLAME.slow.mul}，Boss ×${FLAME.slow.boss}）。打 Boss 傷害 ×${FLAME.bossMul}；焚化爐屍、防火屍不怕火：不會著火、不會變慢，一下只扣 ${FLAME.immune} 點（範圍裡有別的小怪時先燒別的）。燒到的不算「打中」的分數，打死照算。一隻的傷害：第 10 回合每秒約 ${Math.round(Math.max(FLAME.minDmg, roundHp(10) * FLAME.dmg) / FLAME.tick + roundHp(10) * FLAME.burn.dps)}（機槍塔約 ${Math.round(turretDamage(10) * TURRET.rpm / 60)}），但一次燒好幾隻。燃料 ${FLAME.fuel} 秒（噴火的時候才用），用完就停，按 E 加滿（${FLAME_FUEL} 分）。生命 ${FLAME.hp}，壞了按 E 修理（${FLAME_FIX} 分），其他和機槍塔一樣。`);
  L.push('');
  L.push(`小 Boss：第 5、15、25、35、45 回合，${MINI_BOSSES.map((t) => ENEMIES[t].name).join('、')}隨機一種（可以重複），回合開始 ${BOSS.delay} 秒後出現在開著的區域裡；一般的殭屍照常來。生命是同一回合霧屍的 ${BOSS.miniHp} 倍（多一個人 +${Math.round(BOSS.perMate * 100)}%）。Boss 沒死這一回合不會結束；打死牠的人 +${BOSS.kill} 分，掉一個彈藥補滿。一擊必殺、全場爆炸、誘餌娃娃對 Boss 沒用，氣爆炮震不動牠。`);
  L.push('');
  L.push(table(['小 Boss 回合', '一個人', '兩個人', '四個人'], [5, 15, 25, 35, 45].map((r) => [r, bossHp(r, 1), bossHp(r, 2), bossHp(r, 4)])));
  L.push('');
  L.push(`大 Boss：第 10、20、30、40 回合，${BIG_BOSSES.map((t) => ENEMIES[t].name).join('、')}一場裡每種各出一次（順序每場不一樣）；第 50 回合是最終 Boss ${ENEMIES[FINAL_BOSS].name}。生命是同一回合霧屍的 ${BOSS.bigHp} 倍（最終 Boss ${BOSS.finalHp} 倍），多一個人 +${Math.round(BOSS.perMate * 100)}%。打倒了：打死的人 +${BOSS.kill}、每個人 +${BOSS.team}，掉彈藥補滿和另一個道具（一擊必殺、雙倍分數、木板全修其中一個）。縫合怪死掉會裂成 ${ENEMIES.stitch.split.n} 隻碎塊（每隻 ${Math.round(ENEMIES.stitch.split.hp * 100)}% 生命），全部打死才算。`);
  L.push('');
  L.push(table(['大 Boss 回合', '一個人', '兩個人', '四個人'], [10, 20, 30, 40, 50].map((r) => [r === 50 ? '50（最終）' : r, bossHp(r, 1, r === 50 ? 'final' : 'big'), bossHp(r, 2, r === 50 ? 'final' : 'big'), bossHp(r, 4, r === 50 ? 'final' : 'big')])));
  L.push('');
  L.push(`陷阱：每一扇堵住的門（${TRAPS.map((t) => `${t.door} ${t.kind === 'fire' ? '火牆' : '電網'}`).join('、')}）旁邊的牆上有開關。門打開了、有電才能開：${TRAP.price} 分開 ${TRAP.dur} 秒，關掉之後要等 ${TRAP.cool} 秒才能再開。開著的時候，門口那一塊（門的兩格和前後各一格）裡的殭屍每 ${TRAP.tick} 秒扣一次血、不會馬上死：每秒扣同一回合霧屍生命的 ${Math.round(TRAP.dps * 100)}%（走路的大概走到另一邊就死了，跑的過得去），Boss 每秒扣 ${Math.round(TRAP.bossPct * 100)}% 的生命，人走進去每秒扣 ${TRAP.hurt}。火牆燒不到不怕火的焚化爐屍、防火屍。陷阱打死的不算分數。`);
  L.push('');
  L.push('最後一搏：倒地的時候（合作等人扶、單人自救）會換成手槍，還可以開槍、換彈（不能換武器、不能丟東西）；身上沒有手槍就先借一把老舊手槍和兩個彈匣，站起來還原本的槍。');
  L.push('');
  L.push(`纏人屍只有合作才有：抓住的人不能動、不能開槍，每秒扣 ${ENEMIES.grabber.grab.dps}，隊友把牠打死才放開（打死牠的人多拿 ${ZM.rescue} 分）。殭屍模式裡子彈會穿過隊友（打不到隊友，也不會被隊友擋住）。`);
  L.push('');
  L.push(`彈藥箱：每一區一個（${AMMO_SPOTS.map((c) => areaOf(c)).join('、')}），按 E 補滿手上那把槍（彈匣＋備彈），每一回合每個人用一次。牆上的槍照牆上補子彈的價錢（半價），開局的老舊手槍 ${AMMO_BOX.starter} 分，神秘箱的槍 ${AMMO_BOX.price} 分。`);
  L.push('');
  L.push(`能力飲料機：要先開發電機（在${areaOf(GENERATOR)}，按 E，免費），自救不用電。最多同時 ${PERK_MAX} 種；倒地或死掉就全部沒了。`);
  L.push('');
  L.push(table(['能力飲料', '在哪', '分數', '效果'], PERK_SPOTS.map((k) => [PERKS[k.perk].name, areaOf(k), PERKS[k.perk].coopPrice ? `${PERKS[k.perk].price}（合作 ${PERKS[k.perk].coopPrice}）` : PERKS[k.perk].price, PERKS[k.perk].desc])));
  L.push('');
  const DROP_DESC = {
    ammo: '每個人的槍彈匣、備用子彈補滿，手榴彈補到 4 顆',
    insta: `${ZM.powerTime} 秒內打殭屍一下就死`,
    double: `${ZM.powerTime} 秒內賺的分數 ×2`,
    nuke: `場上的殭屍全部死掉（不算分數），每個人 +${ZM.nukePts}`,
    carpenter: `每扇窗戶的木板都釘回 6 片，每個人 +${ZM.carpenterPts}`,
  };
  L.push(`掉落道具：打死一隻殭屍有 ${Math.round(ZM.drop * 1000) / 10}% 的機率掉一個（一回合最多 ${ZM.dropsPerRound} 個；${DROP_KINDS.map((k) => `${DROP_NAMES[k]} ${Math.round(((ZM.drop * ZM.dropW[k]) / DROP_KINDS.reduce((s, q) => s + ZM.dropW[q], 0)) * 10000) / 100}%`).join('、')}），走過去就撿到、大家一起生效；${ZM.dropLife} 秒沒撿就消失。`);
  L.push('');
  L.push(table(['掉落道具', '效果'], DROP_KINDS.map((k) => [DROP_NAMES[k], DROP_DESC[k]])));
  L.push('');
  L.push(`特殊回合（0.43）：第 5～7 回合其中一回合開始，之後每 4～6 回合一次（不搶 Boss 回合、加班回合）。第一次一定是野狗回合，之後從已經解鎖的裡面隨機挑一種，不會連續兩次一樣；每一種結束時最後一隻死的地方一定掉一個彈藥補滿。暫停選單可以指定下一回合是哪一種（測試用）。`);
  L.push(table(['特殊回合', '第幾回合起', '內容'], SPECIAL_KINDS.map((k) => [SPECIALS[k].name, SPECIALS[k].from, k === 'dogs' ? `全部是野狗（一個人：第 6 回合 ${dogCount(6)} 隻、第 15 回合 ${dogCount(15)} 隻），直接出現在屋子裡` : k === 'horde' ? `${SPECIALS[k].hint}（每 ${SPECIALS[k].gap} 秒一隻、生命 ×${SPECIALS[k].hp}，時間到全部退走、不算分數）` : k === 'silent' ? `${SPECIALS[k].hint}（${SILENT.touch} 格內聞得到；聽到聲音 ${SILENT.chase} 秒內、離那個人 ${SILENT.near} 格內就追他，不然走到聲音的地方找）` : `${SPECIALS[k].hint}${SPECIALS[k].count ? `（隻數 ×${SPECIALS[k].count}${SPECIALS[k].inside ? '，照野狗回合算' : ''}）` : ''}`])));

  L.push('');
  return L.join('\n');
}

// 1.18.0 目錄（docs/items.md）
function buildIndex() {
  const L = [];
  L.push('# 霧嵐林場 物品清單');
  L.push('');
  L.push(`> 這份清單是從遊戲資料自動產生的（\`npm run items\`），請不要手動修改。遊戲版本 ${GAME_VERSION}。`);
  L.push('');
  L.push('照模式分開（1.18.0）：每一個模式的東西都分開，帶不進別的模式。同一件東西（例如老舊手槍）可能出現在好幾個模式，數值一樣，但哪裡拿得到不一樣，看那個模式的清單。');
  L.push('');
  L.push(table(['模式', '清單', '內容'], [
    ['搜打撤', '[物品清單-搜打撤.md](物品清單-搜打撤.md)', `霧嵐林場、黑石礦場、市區：槍、近戰、子彈、護甲、背包、藥、針、投擲物、修理工具、貴重品、素材、鑰匙、配件（${Object.keys(ITEMS).filter(inExtraction).length} 件）；哪裡找得到、敵人；安全屋（商人、詞條、升級、做子彈、做配件、做醫療品、分解、修理）`],
    ['搶劫', '[物品清單-搶劫.md](物品清單-搶劫.md)', '武器庫（槍、防彈衣、投擲物）、職業和部署物、子彈、贓款袋、技能、保全和警察'],
    ['殭屍', '[物品清單-殭屍.md](物品清單-殭屍.md)', `專用的槍、子彈、道具（${Object.keys(ITEMS).filter(isZombieOnly).length} 件）；牆上的槍、神秘箱、強化台、砲塔、Boss、陷阱、能力飲料、掉落道具、特殊回合`],
    ['火車', '[物品清單-火車.md](物品清單-火車.md)', '開局、殭屍的血、槍（秒殺）、子彈、近戰、工作台和詞條、藥、資源和材料、背包和背心、箱子、商人、獎勵卡、殭屍掉的東西、砲塔、車頭、機廠（車頭升級、加掛車廂）、乘客'],
  ]));
  L.push('');
  L.push('## 稀有度（每個模式都一樣）');
  L.push('');
  L.push(table(['稀有度', '顏色', '槍的基礎爆頭率', '搜刮揭露時間'], RARITY_ORDER.map((r) => [RARITY[r].name, RARITY[r].color, pct(RARITY[r].headshot), `${RARITY[r].reveal} 秒`])));
  L.push('');
  return L.join('\n');
}

// 全部的清單：{ docs 底下的檔名: 內容 }
export function buildItemLists() {
  return {
    'items.md': buildIndex(),
    '物品清單-搜打撤.md': buildItemList(),
    '物品清單-搶劫.md': buildHeist(),
    '物品清單-殭屍.md': buildZombie(),
    '物品清單-火車.md': buildTrain(),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync(DOCS, { recursive: true });
  for (const [file, text] of Object.entries(buildItemLists())) {
    fs.writeFileSync(path.join(DOCS, file), text);
    console.log(`已產生 ${path.relative(process.cwd(), path.join(DOCS, file))}`);
  }
}
