import { ITEMS } from '../data/items.js';
import { benchRepairCost, benchRepair, AMMO_RECIPES, DISMANTLE, DISMANTLE_ITEMS, DISMANTLE_RATE, REPAIR_DISCOUNT } from '../data/workbench.js';
import { AMMO } from '../data/items.js';
import { upgradeBonus, UPGRADES } from '../data/upgrades.js';
import { AFFIX_CATS, REROLL_COST, REFINE_COST, rollAffixes } from '../data/affixes.js';
import { weaponStats } from './stats.js';
import { makeItem, addItem, capacity, roomCount } from './inventory.js';
import { putInStash } from './containers.js';
import { sellPrice } from './trader.js';

// 安全屋的工作檯：修理防彈衣、頭盔（修到滿、不會降低最大耐久）、改造詞條，要花錢和素材。
// 素材先從背包拿，不夠再從倉庫拿。

// 可以修的東西：身上穿的、背包裡的、倉庫裡的防彈衣和頭盔
export function repairables(p, stash) {
  const out = [];
  const add = (it, where) => {
    if (it && (ITEMS[it.id].cat === 'armor' || ITEMS[it.id].cat === 'helmet')) out.push({ it, where });
  };
  add(p.armor, '身上');
  add(p.helmet, '身上');
  for (const it of p.inv) add(it, '背包');
  for (const it of stash ? stash.items : []) add(it, '倉庫');
  return out;
}

// 背包加倉庫總共有幾個
export function countMaterial(p, stash, id) {
  let n = 0;
  for (const s of [...p.inv, ...(stash ? stash.items : [])]) if (s.id === id) n += s.n;
  return n;
}

export function takeMaterial(p, stash, id, n) {
  let need = n;
  for (const list of [p.inv, stash ? stash.items : []]) {
    for (let i = list.length - 1; i >= 0 && need > 0; i--) {
      const s = list[i];
      if (s.id !== id) continue;
      const k = Math.min(s.n, need);
      s.n -= k;
      need -= k;
      if (s.n <= 0) list.splice(i, 1);
    }
  }
  if (stash) stash.revealed = stash.items.length;
}

// 工具組幾級 → 修理費打幾折
export function repairDiscount(profile) {
  return REPAIR_DISCOUNT[upgradeBonus(profile.upgrades, 'tools')] ?? 0;
}

// 修理：回傳提示文字（成功是 null）
export function repairAtBench(p, stash, profile, uid) {
  const entry = repairables(p, stash).find((r) => r.it.uid === uid);
  if (!entry) return '找不到這件東西';
  const it = entry.it;
  const cost = benchRepairCost(it, repairDiscount(profile));
  if (cost.points <= 0) return '不需要修理';
  if (profile.money < cost.money) return '錢不夠';
  for (const [id, n] of Object.entries(cost.materials)) {
    if (countMaterial(p, stash, id) < n) return `${ITEMS[id].name}不夠`;
  }
  profile.money -= cost.money;
  for (const [id, n] of Object.entries(cost.materials)) takeMaterial(p, stash, id, n);
  benchRepair(it);
  return null;
}

// ---------- 分解 ----------

// 這件東西拆成什麼素材（沒有就是 null）
function dismantleRecipe(it) {
  const d = ITEMS[it.id];
  if (!d) return null;
  if (Object.hasOwn(DISMANTLE_ITEMS, it.id)) return DISMANTLE_ITEMS[it.id];
  return Object.hasOwn(DISMANTLE, d.cat) ? DISMANTLE[d.cat] : null;
}

// 可以分解的東西：背包、倉庫裡的（身上裝備的要先卸下來，和賣東西一樣）
export function dismantlables(p, stash) {
  const out = [];
  for (const it of p.inv) if (dismantleRecipe(it)) out.push({ it, where: '背包' });
  for (const it of stash ? stash.items : []) if (dismantleRecipe(it)) out.push({ it, where: '倉庫' });
  return out;
}

// 工具組幾級 → 分解拿回賣價的幾成
export function dismantleRate(profile) {
  return DISMANTLE_RATE[upgradeBonus(profile.upgrades, 'tools')] ?? DISMANTLE_RATE[0];
}

// 拆出來的素材：[{ id, n }]。總價值 = 賣價（不算彈匣裡的子彈）× 比例，一定比賣掉少。
// 每種素材分到它那一份，湊不滿一個的零頭留給後面的；最後一種拿剩下的全部（不會超過總價值）。每種最多一疊
export function dismantleMaterials(it, profile) {
  const recipe = dismantleRecipe(it);
  if (!recipe) return [];
  const total = sellPrice({ ...it, mag: 0 }) * dismantleRate(profile);
  const out = [];
  let used = 0;
  let carry = 0;
  recipe.forEach(([id, share], i) => {
    const v = ITEMS[id].value;
    const pot = i === recipe.length - 1 ? total - used : total * share + carry;
    const n = Math.max(0, Math.min(ITEMS[id].stack ?? 1, Math.floor(pot / v)));
    carry = pot - n * v;
    used += n * v;
    if (n > 0) out.push({ id, n });
  });
  return out;
}

// 拆出來的東西放不放得下（照實際放的順序算：先疊背包裡同種的、背包空格，再疊倉庫裡同種的、倉庫空格）。
// freed：拆掉的那件原本在背包（'inv'）還是倉庫（'stash'），它的格子會空出來
function fitsAll(p, stash, outs, freed) {
  let bag = capacity(p) - p.inv.length + (freed === 'inv' ? 1 : 0);
  let box = stash ? (stash.capacity ?? 60) - stash.items.length + (freed === 'stash' ? 1 : 0) : 0;
  for (const { id, n } of outs) {
    const max = ITEMS[id].stack ?? 1;
    let left = n;
    const partial = (list) => (max > 1 ? list.reduce((s, x) => s + (x.id === id ? Math.max(0, max - x.n) : 0), 0) : 0);
    left -= Math.min(left, partial(p.inv));
    while (left > 0 && bag > 0) {
      left -= Math.min(left, max);
      bag--;
    }
    if (stash) left -= Math.min(left, partial(stash.items));
    while (left > 0 && box > 0) {
      left -= Math.min(left, max);
      box--;
    }
    if (left > 0) return false;
  }
  return true;
}

// 分解：回傳 { err } 或 { got: [{ id, n }], toStash }。失敗時什麼都不動
export function dismantleAt(world, profile, uid) {
  const p = world.player;
  const stash = world.stash;
  const entry = dismantlables(p, stash).find((r) => r.it.uid === uid);
  if (!entry) return { err: '找不到這件東西（身上裝備的要先卸到背包）' };
  const it = entry.it;
  if (it.ins) return { err: '保了險的東西不能拆（先到商人那裡取消保險）' };
  const mats = dismantleMaterials(it, profile);
  if (!mats.length) return { err: '太便宜了，拆不出東西' };
  const outs = [...mats];
  // 槍：彈匣裡的子彈退出來
  if (ITEMS[it.id].cat === 'weapon' && it.mag > 0 && it.ammoId && ITEMS[it.ammoId]) outs.push({ id: it.ammoId, n: it.mag });
  if (!fitsAll(p, stash, outs, entry.where === '背包' ? 'inv' : 'stash')) return { err: '背包和倉庫都放不下拆出來的東西' };
  const list = entry.where === '背包' ? p.inv : stash.items;
  list.splice(list.indexOf(it), 1);
  let toStash = false;
  for (const { id, n } of outs) {
    const max = ITEMS[id].stack ?? 1;
    for (let left = n; left > 0; ) {
      const k = Math.min(left, max);
      const part = makeItem(world, id, k);
      part.n = k;
      const rest = addItem(world, p, part);
      if (rest > 0 && stash) {
        part.n = rest;
        putInStash(stash, part);
        toStash = true;
      }
      left -= k;
    }
  }
  if (stash) stash.revealed = stash.items.length;
  return { got: mats, toStash };
}

// ---------- 改造（詞條） ----------

// 可以改造的東西：身上、背包、倉庫裡的槍、近戰武器、防彈衣、頭盔
export function affixables(p, stash) {
  const out = [];
  const add = (it, where) => {
    if (it && AFFIX_CATS.includes(ITEMS[it.id].cat)) out.push({ it, where });
  };
  for (const w of p.weapons) add(w, '身上');
  add(p.melee, '身上');
  add(p.armor, '身上');
  add(p.helmet, '身上');
  for (const it of p.inv) add(it, '背包');
  for (const it of stash ? stash.items : []) add(it, '倉庫');
  return out;
}

function pay(p, stash, profile, cost) {
  if (profile.money < cost.money) return '錢不夠';
  for (const [id, n] of Object.entries(cost.mats)) {
    if (countMaterial(p, stash, id) < n) return `${ITEMS[id].name}不夠`;
  }
  profile.money -= cost.money;
  for (const [id, n] of Object.entries(cost.mats)) takeMaterial(p, stash, id, n);
  return null;
}

// 背包＋倉庫放不放得下 n 個這種東西（同種沒疊滿的空位＋空格）
function roomForN(p, stash, id, n) {
  let room = roomCount(p.inv, capacity(p), id);
  if (stash) room += roomCount(stash.items, stash.capacity ?? 60, id);
  return room >= n;
}

// 裝彈台幾級（做得出幾階的子彈）
export function reloaderLevel(profile) {
  return upgradeBonus(profile.upgrades, 'reloader');
}

// 做子彈：回傳 { err } 或 { n, toStash }（有一部分放進倉庫）。失敗時什麼都不扣
export function craftAmmo(world, profile, id) {
  const p = world.player;
  const stash = world.stash;
  const r = Object.hasOwn(AMMO_RECIPES, id) ? AMMO_RECIPES[id] : null;
  if (!r || !AMMO[id]) return { err: '沒有這個配方' };
  const lv = reloaderLevel(profile);
  if (lv <= 0) return { err: `要先蓋${UPGRADES.reloader.name}（到「升級安全屋」分頁）` };
  if (lv < AMMO[id].tier) return { err: `${UPGRADES.reloader.name}要升到 ${AMMO[id].tier} 級` };
  if (!roomForN(p, stash, id, r.n)) return { err: '背包和倉庫都放不下' };
  const err = pay(p, stash, profile, r);
  if (err) return { err };
  const it = makeItem(world, id, r.n);
  it.n = r.n;
  const left = addItem(world, p, it);
  if (left > 0) putInStash(stash, it);
  return { n: r.n, toStash: left > 0 };
}

// 改造：詞條整個重抽（種類、階級都隨機）。rng：安全屋世界的亂數
export function rerollAffixes(world, profile, uid) {
  const p = world.player;
  const entry = affixables(p, world.stash).find((r) => r.it.uid === uid);
  if (!entry) return '找不到這件東西';
  const d = ITEMS[entry.it.id];
  if (!roomForMag(world, entry.it)) return '背包和倉庫都滿了，放不下彈匣裡的子彈';
  const err = pay(p, world.stash, profile, REROLL_COST[d.rarity]);
  if (err) return err;
  entry.it.aff = rollAffixes(world.rng, d.cat, d.rarity, undefined, undefined, entry.it.id);
  fixMag(world, entry.it);
  return null;
}

// 精煉：所有詞條升到 3 階（種類不變）
export function refineAffixes(world, profile, uid) {
  const p = world.player;
  const entry = affixables(p, world.stash).find((r) => r.it.uid === uid);
  if (!entry) return '找不到這件東西';
  const it = entry.it;
  if (!it.aff || !it.aff.length) return '沒有詞條，先改造';
  if (it.aff.every((a) => a.t >= 3)) return '已經是最高階了';
  const err = pay(p, world.stash, profile, REFINE_COST);
  if (err) return err;
  it.aff = it.aff.map((a) => ({ k: a.k, t: 3 }));
  fixMag(world, it);
  return null;
}

// 重抽之後彈匣可能變小：多出來的子彈要放得回去（最壞的情況：全部退出來）
// 重抽可能把擴充彈匣抽掉，最多整個彈匣的子彈都要退出來
function roomForMag(world, it) {
  if (ITEMS[it.id].cat !== 'weapon' || !it.mag || !it.ammoId) return true;
  return roomForN(world.player, world.stash, it.ammoId, it.mag);
}

// 擴充彈匣的詞條沒了：彈匣裡多出來的子彈退回背包（放不下就放倉庫）
function fixMag(world, it) {
  if (ITEMS[it.id].cat !== 'weapon') return;
  const max = weaponStats(it).mag;
  const extra = (it.mag ?? 0) - max;
  if (extra > 0 && it.ammoId) {
    const back = makeItem(world, it.ammoId, extra);
    back.n = extra;
    const left = addItem(world, world.player, back);
    // 放不下（前面 roomForMag 已經檢查過，理論上不會）：多的子彈留在彈匣裡，不要憑空消失
    if (left > 0 && !(world.stash && putInStash(world.stash, back))) return;
  }
  it.mag = Math.min(it.mag ?? 0, max);
}
