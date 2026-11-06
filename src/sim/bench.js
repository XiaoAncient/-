import { ITEMS } from '../data/items.js';
import { benchRepairCost, benchRepair, AMMO_RECIPES, ATT_RECIPES, MED_RECIPES, DISMANTLE, DISMANTLE_ITEMS, DISMANTLE_RATE, REPAIR_DISCOUNT } from '../data/workbench.js';
import { attFits, attList, itemSlots } from '../data/attachments.js';
import { AMMO } from '../data/items.js';
import { upgradeBonus, UPGRADES } from '../data/upgrades.js';
import { AFFIX_CATS, REROLL_COST, REFINE_COST, rollAffixes } from '../data/affixes.js';
import { weaponStats } from './stats.js';
import { makeItem, addItem, capacity, roomCount } from './inventory.js';
import { putInStash } from './containers.js';
import { cancelUse } from './medical.js';
import { isFree, usedSlots, freeStacks, stashRoom, FREE_STACKS } from './stash.js';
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
// 子彈以外疊在一起的東西（筆電、手機…）：一次只拆一個（見 dismantleUses）
export function dismantleMaterials(it, profile) {
  const recipe = dismantleRecipe(it);
  if (!recipe) return [];
  const one = ITEMS[it.id]?.cat === 'ammo' ? {} : { n: 1 };
  const total = sellPrice({ ...it, ...one, mag: 0, att: undefined }) * dismantleRate(profile); // 槍上的配件不算（會退回來）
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

// 子彈：只拆「換得到這些火藥」要用的發數，多的留著（湊不滿一罐的零頭不會白白拆掉）。回傳要用掉幾發（其他東西：一個）
export function dismantleUses(it, profile) {
  const n = it.n || 1;
  if (n <= 1) return n;
  if (ITEMS[it.id]?.cat !== 'ammo') return 1;
  const count = (m) => m.reduce((s, g) => s + g.n, 0);
  const want = count(dismantleMaterials(it, profile));
  if (!want) return n;
  let lo = 1;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (count(dismantleMaterials({ ...it, n: mid }, profile)) >= want) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// 拆出來的東西放不放得下（照實際放的順序算：先疊背包裡同種的、背包空格，再疊倉庫裡同種的、倉庫空格）。
// freed：拆掉的那件（freedId）原本在背包（'inv'）還是倉庫（'stash'），它的格子會空出來
// 倉庫：子彈、貴重品不佔格（另外算疊數，見 stash.js）
function fitsAll(p, stash, outs, freed, freedId) {
  let bag = capacity(p) - p.inv.length + (freed === 'inv' ? 1 : 0);
  const boxes = { slot: 0, free: 0 };
  if (stash) {
    boxes.slot = (stash.capacity ?? 60) - usedSlots(stash.items);
    boxes.free = FREE_STACKS - freeStacks(stash.items);
    if (freed === 'stash') boxes[isFree(freedId) ? 'free' : 'slot']++;
  }
  for (const { id, n } of outs) {
    const k = isFree(id) ? 'free' : 'slot';
    const max = ITEMS[id].stack ?? 1;
    let left = n;
    const partial = (list) => (max > 1 ? list.reduce((s, x) => s + (x.id === id ? Math.max(0, max - x.n) : 0), 0) : 0);
    left -= Math.min(left, partial(p.inv));
    while (left > 0 && bag > 0) {
      left -= Math.min(left, max);
      bag--;
    }
    if (stash) left -= Math.min(left, partial(stash.items));
    while (left > 0 && boxes[k] > 0) {
      left -= Math.min(left, max);
      boxes[k]--;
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
  const used = dismantleUses(it, profile);
  const left = (it.n || 1) - used; // 子彈：多的留著
  const outs = [...mats];
  // 槍：彈匣裡的子彈退出來
  if (ITEMS[it.id].cat === 'weapon' && it.mag > 0 && it.ammoId && ITEMS[it.ammoId]) outs.push({ id: it.ammoId, n: it.mag });
  for (const a of attList(it)) outs.push({ id: a.id, n: 1 }); // 槍上的配件拆下來還你
  if (!fitsAll(p, stash, outs, left > 0 ? null : entry.where === '背包' ? 'inv' : 'stash', it.id)) return { err: '背包和倉庫都放不下拆出來的東西' };
  const list = entry.where === '背包' ? p.inv : stash.items;
  if (left > 0) it.n = left; // 只拆一部分：那一疊還在原地
  else list.splice(list.indexOf(it), 1);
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
  return { got: mats, toStash, used, left };
}

// ---------- 配件（配件台） ----------

// 配件台幾級（1 級：裝、拆；2、3 級：做配件）
export function attachLevel(profile) {
  return upgradeBonus(profile.upgrades, 'attach');
}

// 可以裝配件的槍、頭盔（0.60）：身上、背包、倉庫裡的
export function attachGuns(p, stash) {
  const out = [];
  const add = (it, where) => {
    if (it && itemSlots(it.id).length) out.push({ it, where });
  };
  for (const w of p.weapons) add(w, '身上');
  add(p.helmet, '頭上');
  for (const it of p.inv) add(it, '背包');
  for (const it of stash ? stash.items : []) add(it, '倉庫');
  return out;
}

// 背包、倉庫裡的配件：{ 配件 id: 幾個 }
export function looseAttachments(p, stash) {
  const out = {};
  for (const s of [...p.inv, ...(stash ? stash.items : [])]) if (ITEMS[s.id]?.cat === 'attachment') out[s.id] = (out[s.id] ?? 0) + s.n;
  return out;
}

// 裝、拆之前共同的檢查：回傳 { gun } 或 { err }
function modTarget(world, profile, gunUid) {
  if (attachLevel(profile) < 1) return { err: `要先蓋${UPGRADES.attach.name}（到「升級安全屋」分頁）` };
  const entry = attachGuns(world.player, world.stash).find((r) => r.it.uid === gunUid);
  if (!entry) return { err: '找不到這件東西' };
  // 保了險的槍：保費是照保的時候的樣子算的，改了配件，取消保險時退的錢會對不上
  if (entry.it.ins) return { err: '保了險的東西不能改配件（先到商人那裡取消保險）' };
  return { gun: entry.it };
}

// 換了配件之後，彈匣裡多出來的子彈（拿掉加長彈匣時）
function magOverflow(gun, att) {
  const max = weaponStats({ id: gun.id, aff: gun.aff, att }).mag;
  return Math.max(0, (gun.mag ?? 0) - max);
}

// 拿回來的配件：放背包，放不下放倉庫（呼叫前已經用 fitsAll 確認放得下）
function giveBack(world, id) {
  const it = makeItem(world, id, 1);
  if (addItem(world, world.player, it) > 0 && world.stash) putInStash(world.stash, it);
}

// 裝上配件（從背包或倉庫拿一個）；同一格原本有的換下來。回傳錯誤訊息，成功是 null
export function attachTo(world, profile, gunUid, attId) {
  const p = world.player;
  const stash = world.stash;
  const { gun, err } = modTarget(world, profile, gunUid);
  if (err) return err;
  if (!attFits(gun.id, attId)) return ITEMS[gun.id].cat === 'helmet' ? '頭盔裝不上這個配件' : '這把槍裝不上這個配件';
  if (countMaterial(p, stash, attId) < 1) return '背包和倉庫裡沒有這個配件';
  const slot = ITEMS[attId].slot;
  const old = gun.att?.[slot] ?? null;
  if (old === attId) return '已經裝著一樣的了';
  const next = { ...gun.att, [slot]: attId };
  const extra = gun.ammoId ? magOverflow(gun, next) : 0;
  const outs = [...(old ? [{ id: old, n: 1 }] : []), ...(extra > 0 ? [{ id: gun.ammoId, n: extra }] : [])];
  // 拿走的配件原本那一格會空出來（先從背包拿）
  const freed = p.inv.some((s) => s.id === attId) ? 'inv' : 'stash';
  if (outs.length && !fitsAll(p, stash, outs, freed, attId)) return '背包和倉庫都放不下換下來的東西';
  takeMaterial(p, stash, attId, 1);
  gun.att = next;
  if (old) giveBack(world, old);
  fixMag(world, gun);
  return null;
}

// 拆下配件：放背包，放不下放倉庫。回傳錯誤訊息，成功是 null
export function detachFrom(world, profile, gunUid, slot) {
  const p = world.player;
  const stash = world.stash;
  const { gun, err } = modTarget(world, profile, gunUid);
  if (err) return err;
  const old = itemSlots(gun.id).includes(slot) ? gun.att?.[slot] : null;
  if (!old) return '這一格沒有配件';
  const next = { ...gun.att };
  delete next[slot];
  const extra = gun.ammoId ? magOverflow(gun, next) : 0;
  const outs = [{ id: old, n: 1 }, ...(extra > 0 ? [{ id: gun.ammoId, n: extra }] : [])];
  if (!fitsAll(p, stash, outs, null)) return '背包和倉庫都放不下拆下來的東西';
  if (Object.keys(next).length) gun.att = next;
  else delete gun.att;
  giveBack(world, old);
  fixMag(world, gun);
  return null;
}

// 做配件（配件台 2、3 級）：回傳 { err } 或 { toStash }。失敗時什麼都不扣
export function craftAttachment(world, profile, id) {
  const p = world.player;
  const stash = world.stash;
  const r = Object.hasOwn(ATT_RECIPES, id) ? ATT_RECIPES[id] : null;
  if (!r || ITEMS[id]?.cat !== 'attachment') return { err: '沒有這個配方' };
  const lv = attachLevel(profile);
  if (lv <= 0) return { err: `要先蓋${UPGRADES.attach.name}（到「升級安全屋」分頁）` };
  if (lv < r.lv) return { err: `${UPGRADES.attach.name}要升到 ${r.lv} 級` };
  if (!roomForN(p, stash, id, 1)) return { err: '背包和倉庫都放不下' };
  const err = pay(p, stash, profile, r);
  if (err) return { err };
  const it = makeItem(world, id, 1);
  const left = addItem(world, p, it);
  if (left > 0) putInStash(stash, it);
  return { toStash: left > 0 };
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
  if (stash) room += stashRoom(stash, id);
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

// 醫療站幾級（做得出幾級的醫療品）
export function medbayLevel(profile) {
  return upgradeBonus(profile.upgrades, 'medbay');
}

// 做醫療品（醫療站 1～3 級）：回傳 { err } 或 { n, toStash }。失敗時什麼都不扣
export function craftMed(world, profile, id) {
  const p = world.player;
  const stash = world.stash;
  const r = Object.hasOwn(MED_RECIPES, id) ? MED_RECIPES[id] : null;
  if (!r || ITEMS[id]?.cat !== 'med') return { err: '沒有這個配方' };
  const lv = medbayLevel(profile);
  if (lv <= 0) return { err: `要先蓋${UPGRADES.medbay.name}（到「升級安全屋」分頁）` };
  if (lv < r.lv) return { err: `${UPGRADES.medbay.name}要升到 ${r.lv} 級` };
  if (!roomForN(p, stash, id, r.n)) return { err: '背包和倉庫都放不下' };
  const err = pay(p, stash, profile, r);
  if (err) return { err };
  if (p.using && !p.inv.some((s) => s.uid === p.using.uid)) cancelUse(p); // 正在用的那一個被拿去當素材了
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
  if (entry.it.ins) return '保了險的東西不能改造（先到商人那裡取消保險）';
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
  if (it.ins) return '保了險的東西不能改造（先到商人那裡取消保險）';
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
