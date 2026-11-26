// 火車模式的工作台（0.89，A 批）：生活車廂的長桌按 E 打開製作畫面（ui/traincraft.js），在畫面上點了才做
//   做東西（RECIPES）：乾淨的布用自己背包的；木板、零件、材料用全隊的；要拿一把近戰武器來改的，先用背包裡的，沒有才用手上的
//   做好的近戰武器直接拿在手上（原本手上的放進背包，放不下放腳邊）；其他的放進背包
//   詞條（TAFFIX_COST）：加在手上那把近戰武器上（搜到的 1 格、自己做的 2 格），同一種一把只能一次；拿掉不用錢（不退錢）
//   連線：加入的人送 craft / affix 給房主（net/host.js），房主照這裡檢查
import { passHas } from './trainpass.js';
import { PASS } from '../data/trainpass.js';
import { tmCancel } from './combat.js';
import { RECIPES, TAFFIX_COST, TAFFIX_KEYS, MELEE_SLOTS, TMAT_NAME, SEW, RECIPE_CAR } from '../data/trainmelee.js';
import { hasCar } from './traincars.js';
import { addFuel } from './trainrun.js';
import { fuelCap } from '../data/train.js';
import { TRAIN_PROPS, CAR_TYPES, layOf } from '../data/train.js';
import { ITEMS, MELEE, WEAPONS } from '../data/items.js';
import { makeItem, addItem } from './inventory.js';
import { dropToGround } from './containers.js';
import { workBenches } from './trainloot.js';

const BENCH = TRAIN_PROPS.find((q) => q.kind === 'bench');
const BENCH_REACH = 2.2; // 離工作台幾格內才做得了東西（按 E 的時候是站在旁邊，做的時候走開了就不行）

export function nearBench(p, world = null) {
  if (!p) return false;
  const near = (q) => Math.hypot(p.x - Math.max(q.x, Math.min(q.x + q.w, p.x)), p.y - Math.max(q.y, Math.min(q.y + q.h, p.y))) <= BENCH_REACH;
  return (Boolean(BENCH) && near(BENCH)) || (world ? workBenches(world).some(near) : false); // 1.33.0 工作車廂的工作台也算
}

// 背包裡有幾塊乾淨的布
export function clothOf(p) {
  return p.inv.filter((it) => it.id === 'loot_cloth').reduce((s, it) => s + it.n, 0);
}

// 這一把近戰武器有幾格詞條
export function slotsOf(id) {
  return MELEE[id]?.crafted ? MELEE_SLOTS.crafted : MELEE_SLOTS.found;
}

function hasItem(p, id) {
  return p.melee?.id === id || p.inv.some((it) => it.id === id);
}

// 還缺什麼（介面也用）：回傳缺的東西（空的就是夠了）
export function missing(T, p, need) {
  const out = [];
  if (need.item && !hasItem(p, need.item)) out.push(ITEMS[need.item].name);
  if (need.cloth && clothOf(p) < need.cloth) out.push(`乾淨的布 ${need.cloth}`);
  if (need.wood && T.wood < need.wood) out.push(`木板 ${need.wood}`);
  if (need.parts && (T.run.parts ?? 0) < need.parts) out.push(`零件 ${need.parts}`);
  if (need.steel && (T.run.steel ?? 0) < need.steel) out.push(`鐵板 ${need.steel}`); // 1.32.1
  for (const [k, n] of Object.entries(need.mats ?? {})) if ((T.run.mats?.[k] ?? 0) < n) out.push(`${TMAT_NAME[k]} ${n}`);
  return out;
}

// 價格的文字（介面用）：「鐵管 1、膠帶 1、零件 5」
export function costText(need) {
  const out = [];
  if (need.item) out.push(ITEMS[need.item].name);
  if (need.cloth) out.push(`乾淨的布 ${need.cloth}`);
  if (need.wood) out.push(`木板 ${need.wood}`);
  for (const [k, n] of Object.entries(need.mats ?? {})) out.push(`${TMAT_NAME[k]} ${n}`);
  if (need.steel) out.push(`鐵板 ${need.steel}`); // 1.32.1
  if (need.parts) out.push(`零件 ${need.parts}`);
  return out.join('、');
}

function pay(T, p, need) {
  let cloth = need.cloth ?? 0;
  for (const it of p.inv) {
    if (it.id !== 'loot_cloth' || cloth <= 0) continue;
    const k = Math.min(it.n, cloth);
    it.n -= k;
    cloth -= k;
  }
  p.inv = p.inv.filter((it) => it.n > 0);
  if (need.wood) {
    T.wood -= need.wood;
    T.run.wood = T.wood;
  }
  if (need.parts) T.run.parts -= need.parts;
  if (need.steel) T.run.steel -= need.steel; // 1.32.1
  for (const [k, n] of Object.entries(need.mats ?? {})) {
    T.run.mats[k] -= n;
    if (T.run.mats[k] <= 0) delete T.run.mats[k];
  }
}

function usable(world, id) {
  const T = world.zm?.train;
  const p = T && world.players.find((q) => q.id === id && !q.result && !q.dead);
  if (!p || p.downed) return null;
  return { T, p, say: (text) => world.events.push({ type: 'notice', id: p.id, text }) };
}

// 在工作台按 E（zombies.js 的 zombieUse）：打開製作畫面
export function benchUse(world, p) {
  world.events.push({ type: 'tbench', id: p.id });
  return true;
}

// 做第 r 個配方
// 0.99 這個配方要什麼（掛了醫療車廂：簡易繃帶少用一塊布，最少一塊）
export function recipeNeed(world, rec) {
  const m = CAR_TYPES.med.cloth;
  if (rec.id === 'med_bandage_rough' && (rec.need.cloth ?? 0) > 1 && layOf(world).cars.some((c) => c.type === 'med')) return { ...rec.need, cloth: Math.max(1, rec.need.cloth - m) };
  return rec.need;
}

// 1.32.1 這個配方現在做不做得出來（要掛著哪一種車廂）：做得出來 null，不然是為什麼
export function recipeLock(world, rec) {
  const c = RECIPE_CAR[rec.car];
  if (rec.car && !hasCar(world, rec.car)) return `要${c?.name ?? '車廂'}（${c?.where ?? '機廠'}）才做得出來`;
  return null;
}

export function trainCraftItem(world, id, r) {
  const u = usable(world, id);
  const rec = Number.isInteger(r) ? RECIPES[r] : null;
  if (!u || !rec) return false;
  const { T, p, say } = u;
  if (!nearBench(p, world)) return say('要站在工作台（生活車廂的長桌、工作車廂）旁邊才做得了'), false;
  const lock = recipeLock(world, rec);
  if (lock) return say(lock), false;
  const need = recipeNeed(world, rec);
  const miss = missing(T, p, need);
  if (miss.length) return say(`不夠：${miss.join('、')}`), false;
  if (rec.team) {
    // 1.32.1 不是東西：做完直接加到全隊（煤磚 → 燃料、砲塔彈藥箱）
    if (rec.team.fuel && (T.run.fuel ?? 0) >= fuelCap(T.run)) return say('燃料滿了'), false;
    pay(T, p, need);
    if (rec.team.fuel) addFuel(T.run, rec.team.fuel);
    if (rec.team.tammo) T.run.tammo = (T.run.tammo ?? 0) + rec.team.tammo;
    world.events.push({ type: 'tcraft', id: p.id, r });
    return true;
  }
  if (rec.sew) {
    // 1.9.0 縫口袋：自己的背包 +2 格（最多兩次）
    if ((p.sewn ?? 0) >= SEW.max) return say(`口袋縫滿了（最多 ${SEW.max} 次）`), false;
    pay(T, p, need);
    p.sewn = (p.sewn ?? 0) + 1;
    p.pocketBonus = (p.pocketBonus ?? 0) + SEW.slots;
    world.events.push({ type: 'tcraft', id: p.id, r });
    return true;
  }
  // 要拿一把近戰武器來改：先用背包裡的，沒有才用手上的（身上的詞條跟著不見）
  if (rec.need.item) {
    const i = p.inv.findIndex((it) => it.id === rec.need.item);
    if (i >= 0) p.inv.splice(i, 1);
    else {
      p.melee = null;
      p.swing = null;
      tmCancel(p);
    }
  }
  pay(T, p, need);
  const it = makeItem(world, rec.id, rec.n ?? 1);
  it.n = rec.n ?? 1; // 0.90 弩箭 ×5、釘條 ×10
  if (WEAPONS[rec.id]) it.mag = 0; // 0.90 自己做的槍：沒有裝子彈
  if (MELEE[rec.id]) equipMelee(world, p, it);
  else if (addItem(world, p, it) > 0) dropToGround(world, p.x, p.y, it);
  world.events.push({ type: 'tcraft', id: p.id, r });
  return true;
}

// 做好的近戰武器拿在手上：原本手上的放進背包（放不下放腳邊）
function equipMelee(world, p, it) {
  const old = p.melee;
  p.melee = it;
  p.swing = null;
  tmCancel(p);
  if (old && addItem(world, p, old) > 0) dropToGround(world, p.x, p.y, old);
}

// 幫手上的近戰武器加（off：拿掉）第 k 種詞條
export function trainAffix(world, id, k, off = false) {
  const u = usable(world, id);
  const key = Number.isInteger(k) ? TAFFIX_KEYS[k] : null;
  if (!u || !key) return false;
  const { T, p, say } = u;
  if (!nearBench(p, world)) return say('要站在工作台（生活車廂的長桌、工作車廂）旁邊才改得了'), false;
  const m = p.melee;
  if (!m || !MELEE[m.id]) return say('手上沒有近戰武器'), false;
  const list = m.aff ?? [];
  if (off) {
    if (!list.some((a) => a.k === key)) return false;
    m.aff = list.filter((a) => a.k !== key);
    if (!m.aff.length) delete m.aff;
    world.events.push({ type: 'taffix', id: p.id, k, off: true });
    return true;
  }
  if (list.some((a) => a.k === key)) return say('這把已經有這個詞條了'), false;
  const slots = slotsOf(m.id);
  if (list.length >= slots) return say(`詞條格滿了（${slots} 格）：先拿掉一條`), false;
  const need = affixNeed(world, key);
  const miss = missing(T, p, need);
  if (miss.length) return say(`不夠：${miss.join('、')}`), false;
  pay(T, p, need);
  m.aff = [...list, { k: key, t: 1 }];
  world.events.push({ type: 'taffix', id: p.id, k });
  return true;
}

// 0.94 鐵匠在車上：詞條的零件便宜三成（smith：介面照房主送來的乘客名單）
export function affixCost(key, smith) {
  const need = TAFFIX_COST[key];
  if (!need || !smith) return need;
  return { ...need, parts: Math.ceil((need.parts ?? 0) * PASS.smith) };
}
export function affixNeed(world, key) {
  return affixCost(key, passHas(world, 'smith'));
}
