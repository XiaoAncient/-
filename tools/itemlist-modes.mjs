// 物品清單：搶劫模式、火車模式（1.18.0 使用者：物品清單照模式分開；tools/itemlist.mjs 叫這裡）
// 直接讀遊戲資料，數字永遠和遊戲一致。用法：npm run items
import { ITEMS, RARITY, WEAPONS, WEAPON_TYPES, CALIBER_NAME, MELEE, AMMO, MEDS, GEAR, THROWABLES, TTOOLS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { AFFIXES } from '../src/data/affixes.js';
import { GAME_VERSION } from '../src/config.js';
import { CLASSES, DEPLOYS, HEIST, BAGS, ARMORY, THROW_KIT, STARTER, SKILL_TREES, SKILL_COST, TIER_NEED, STEALTH, DIFFS, armoryLevel } from '../src/data/heist.js';
import {
  TM, ROUTE, TRAIN_KIT, TRAIN_DESC, TRAIN_LOOT, STATION_LOOT, STATION_SITES, LOOT_SITES, TRAIN_AMMO_BY, FOUND_GUNS, TRADE, REWARD, REWARD_INFO,
  REWARD_STAGE, REWARD_STAGE_INFO, REWARD_AMMO, AMMO_CARD, TDROP, TDROP_NAMES, TTURRET, TZ, TGUN, PARTS, SEG, TBOX,
  WINX, TSPEC, LINE_Z, LINES, LOCO_UPS, CAR_TYPES, XCAR, START_CAR, DEPOT, MILES, BOILER, THUMAN, RAID_KINDS, ELITE, STEEL, TVAL, TKINDS, TKIND_NAME, TBUILD, TSHOT, TFLAME, TLAMP, TSPIKE, WRECK,
} from '../src/data/train.js';
import { OT, OT_TRAIN, OT_STAFF, STAFF_HP } from '../src/data/overtime.js';
import { TRAIN_EVENTS } from '../src/data/trainevents.js';
import { LOCOS, BLUEPRINTS } from '../src/data/trainmeta.js';
import { TGUNS, TGREN, TMORTAR, TSHELL, TBOLT, TNAIL, TMOD, TSHIELD, TAIM, TLURE, TRACK } from '../src/data/train.js';
import { PASS, PASS_TYPES } from '../src/data/trainpass.js';
import { FACTIONS, FAC_NAME, AFF, TIER_NAMES } from '../src/data/trainfaction.js';
import { TRAIN_EVENTS as FAC_EVENTS } from '../src/data/trainevents.js';
import { RECIPE_CAR } from '../src/data/trainmelee.js';
import { TMATS, TMAT_WEIGHT, TMAT_PACK, FOUND_MELEE, FOUND_AFFIX, MELEE_SLOTS, RECIPES, SEW, BOLT_BACK, TAFFIX_COST, TM_CLASSES, TM_HEAVY_TEXT, feelOf } from '../src/data/trainmelee.js';
import { HP_MUL, TURRET_LV, TURRET, FLAME } from '../src/sim/zombies.js';
import { TURRET_MAX_LV } from '../src/data/asylum.js';
import { ZOMBIE_MELEE } from '../src/sim/combat.js';
import { REWARD_ITEM } from '../src/sim/trainrun.js';
import { BASE_SLOTS } from '../src/sim/inventory.js';

const pct = (v) => `${Math.round(v * 100)}%`;
const pct1 = (v) => `${Math.round(v * 1000) / 10}%`;
const cell = (s) => String(s).replace(/\|/g, '｜');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const name = (id) => ITEMS[id]?.name ?? id;
const money = (n) => n.toLocaleString();
const header = (title, src) => [
  `# 霧嵐林場 物品清單：${title}`,
  '',
  `> 這份清單是從遊戲資料自動產生的（\`npm run items\`），請不要手動修改。遊戲版本 ${GAME_VERSION}。`,
  `> 資料來源：${src}。其他模式的清單見 [items.md](items.md)。`,
];

// ---------------- 搶劫模式 ----------------
export function buildHeist() {
  const L = header('搶劫模式', '`src/data/heist.js`（武器庫、職業、技能、袋子）、`src/data/items.js`（槍的數值）');
  const h2 = (t) => L.push('', `## ${t}`, '');
  L.push('');
  L.push('搶劫模式的東西和其他模式分開：用贓款在武器庫買槍、防彈衣、投擲物（買了就是你的），任務給子彈；局裡搶到的是贓款袋，不是物品。');

  h2('開局');
  L.push(`一開始就有：主武器${name(STARTER.primary)}、副武器${name(STARTER.secondary)}、${STARTER.armor} 級防彈衣、職業${CLASSES[STARTER.cls].name}。每一局另外帶 ${HEIST.grenades} 顆${name('throw_frag')}、${HEIST.firstAid} 個急救包（H：回血；沒有隊友站著的時候倒地也能自己爬起來），可以倒地 ${HEIST.downs} 次（再倒一次就被捕）。`);

  h2('職業和部署物');
  L.push('出發前選一個職業：帶的部署物（B 放在面前，一局一個）和一個被動技能。');
  L.push('');
  const depText = {
    medbag: (d) => `${d.uses} 次，按 E 補滿生命、倒地次數歸零`,
    ammobag: (d) => `${d.uses} 次，按 E 把身上每一把槍的備用子彈補滿`,
    sentry: (d) => `自動打 ${d.range} 格內看得到的警察：${d.ammo} 發、每分鐘 ${d.rpm} 發、一發 ${d.dmg}（穿甲 ${d.pen}）；生命 ${d.hp}，壞了按住 E ${d.fix} 秒修好；子彈打完按住 E 用手上那把槍的備用子彈補；${d.back} 格內按 B 收回來`,
    ecm: (d) => `放下後 ${d.dur} 秒內，每 ${d.every} 秒讓 ${d.radius} 格內的警察暈 ${d.stun} 秒`,
  };
  L.push(table(['職業', '部署物', '部署物做什麼', '被動技能', '說明'], Object.values(CLASSES).map((c) => [c.name, DEPLOYS[c.dep].name, depText[c.dep](DEPLOYS[c.dep]), c.passive, c.desc])));

  h2('武器庫：槍');
  L.push('用贓款買，買了就是你的；要先升到幾級才買得到。價錢 0 的是一開始就有的。子彈是任務給的（見下面）。');
  const gunRows = (list) => Object.entries(list).sort((a, b) => armoryLevel('gun', a[0]) - armoryLevel('gun', b[0]) || a[1] - b[1]).map(([id, price]) => {
    const w = WEAPONS[id];
    return [w.name, WEAPON_TYPES[w.type].name, CALIBER_NAME[w.caliber], w.pellets > 1 ? `${w.damage} × ${w.pellets}` : w.damage, `${w.rpm}${w.auto ? '（全自動）' : ''}`, w.mag, `${w.reload} 秒`, `${w.noise} 格`, price ? money(price) : '一開始就有', `${armoryLevel('gun', id)} 級`];
  });
  const gh = ['名稱', '類型', '口徑', '傷害', '射速（發/分）', '彈匣', '換彈', '槍聲', '贓款', '要幾級'];
  L.push('', '**主武器**', '', table(gh, gunRows(ARMORY.primary)), '', '**副武器**', '', table(gh, gunRows(ARMORY.secondary)));

  h2('武器庫：防彈衣、投擲物');
  L.push(`防彈衣是一條護甲條：被打先扣護甲，${HEIST.regenDelay} 秒沒被打到開始回，${HEIST.regenTime} 秒回滿。執法者的護甲條 ×${HEIST.enforcer}。`);
  L.push('');
  L.push(table(['防彈衣', '護甲條', '贓款', '要幾級'], HEIST.armor.map((a, i) => [i ? `${i} 級` : '不穿', a, ARMORY.armor[i] ? money(ARMORY.armor[i]) : '一開始就有', `${armoryLevel('armor', i)} 級`])));
  L.push('');
  L.push(`投擲物：${name('throw_frag')}每一局都帶 ${HEIST.grenades} 顆；另外選一種帶進去（喘息的時候每一種補 1 個、彈藥包每用一次補 1 個，最多補到帶的數量）。`);
  L.push('');
  L.push(table(['投擲物', '帶幾個', '贓款', '要幾級', '說明'], Object.entries(ARMORY.throw).map(([id, price]) => [name(id), THROW_KIT[id], money(price), `${armoryLevel('throw', id)} 級`, ITEMS[id].desc])));

  h2('子彈');
  L.push(`子彈是任務給的，不扣倉庫：每一把槍的備用子彈 = 彈匣 × ${HEIST.mags}（主武器 ${HEIST.reserve.primary[0]}～${HEIST.reserve.primary[1]} 發、副武器 ${HEIST.reserve.secondary[0]}～${HEIST.reserve.secondary[1]} 發），給的是${HEIST.ammoTier}階的穿甲彈（12 號給獨頭彈，另外給一樣多的鹿彈）。警察死掉 ${pct(HEIST.pickup)} 掉一盒子彈（走過去自動撿：每一把槍補上限的 ${pct(HEIST.pickupFrac)}，${HEIST.pickupLife} 秒沒撿就不見）。`);

  h2('贓款袋');
  L.push(`局裡搶到的東西都裝成袋子：背著走得慢，可以丟（G），丟上逃亡車才算。拿到的錢 = 上車的袋子加起來 × 沒有人被抓多 ${pct(HEIST.allOut)} × 沒響警報多 ${pct(STEALTH.bonus)}（殺一個平民扣 ${pct(STEALTH.civPenalty)}，最多扣 ${pct(STEALTH.civMax)}）× 難度（${DIFFS.map((d) => `${d.name} ×${d.pay}`).join('、')}）。`);
  L.push('');
  L.push(table(['袋子', '一袋多少', '背著走的速度', '背著能跑', '丟多遠'], Object.values(BAGS).map((b) => [b.name, b.value ? money(b.value) : '不算錢', `×${b.speed}`, b.sprint ? '能' : '不能', `${b.throw} 格`])));

  h2('技能');
  L.push(`每個職業一棵技能樹（點數可以點任何一棵），每棵 3 層 × 3 個技能，每個技能「基本」「精通」兩級，一級 1 點。第 2 層要這棵樹先點 ${TIER_NEED[1]} 點、第 3 層要 ${TIER_NEED[2]} 點。學一級要點數加贓款，重置技能錢全退。`);
  for (const [tree, list] of Object.entries(SKILL_TREES)) {
    L.push('', `**${CLASSES[tree].name}**`, '');
    L.push(table(['層', '技能', '基本', '精通', '贓款（基本／精通）'], list.map((s) => [s.tier, s.name, s.text[0], s.text[1], SKILL_COST[s.tier - 1].map(money).join('／')])));
  }

  h2('保全、警察');
  L.push('都沒有屍體可以搜（noLoot）。數值在 `src/data/enemies.js`。');
  L.push('');
  L.push(table(['名稱', '生命', '說明'], Object.values(ENEMIES).filter((e) => e.noLoot && e.human).map((e) => [e.name, e.hp, e.desc])));
  L.push('');
  return L.join('\n');
}

// ---------------- 火車模式 ----------------
const BOX_NAME = { crate: '木箱', cabinet: '櫃子', medbox: '醫療櫃', coalpile: '煤堆', toolbox: '工具箱', gunbox: '武器箱', cargo: '貨物箱（殘骸）' }; // 1.29.0 cargo // 搜刮站（倉庫區的武器箱）
const STATION_BOX = { ...BOX_NAME, gunbox: '武器櫃' }; // 車站
const PICK_NAME = { mat: '材料（隨機一種）', ammo: '子彈', melee: '近戰武器', gun: '槍', frag: name('throw_frag'), val: '貴重品（隨機一種）' };
const SITE = Object.fromEntries(LOOT_SITES.map((s) => [s.id, s.name]));
const share = (list, id) => {
  const total = list.reduce((s, r) => s + r[1], 0);
  const w = list.filter((r) => r[0] === id).reduce((s, r) => s + r[1], 0);
  return w ? w / total : 0;
};
const tradeOf = (id) => TRADE.goods.find((g) => g.item === id);
const recipeOf = (id) => RECIPES.find((r) => r.id === id);
const rewardKeys = (id) => Object.entries(REWARD_ITEM).filter(([, v]) => v === id).map(([k]) => k).filter((k) => Object.hasOwn(REWARD_INFO, k));
const needText = (n) => [
  n.item ? `拿一把${name(n.item)}來改` : '',
  n.cloth ? `乾淨的布 ${n.cloth}` : '',
  n.wood ? `全隊木板 ${n.wood}` : '',
  n.parts ? `全隊零件 ${n.parts}` : '',
  n.steel ? `全隊鐵板 ${n.steel}` : '', // 1.32.1
  ...Object.entries(n.mats ?? {}).map(([k, v]) => `${TMATS.find((m) => m.k === k)?.name ?? k} ${v}`),
].filter(Boolean).join('、');

// 這件東西在火車模式哪裡拿得到
function trainWhere(id) {
  const out = [];
  if (id === TRAIN_KIT.gun || id === TRAIN_KIT.melee || TRAIN_KIT.items.some(([i]) => i === id)) out.push('開局');
  for (const [site, list] of Object.entries(FOUND_GUNS)) if (site !== 'default' && share(list, id)) out.push(`${SITE[site]}的槍 ${pct(share(list, id))}`);
  for (const [site, list] of Object.entries(FOUND_MELEE)) if (site !== 'default' && share(list, id)) out.push(`${SITE[site]}的近戰 ${pct(share(list, id))}`);
  if (share(FOUND_MELEE.default, id)) out.push(`車站的武器櫃、工具箱的近戰 ${pct(share(FOUND_MELEE.default, id))}`);
  for (const [kind, d] of Object.entries(TRAIN_LOOT)) if (share(d.table, id)) out.push(`搜刮站的${BOX_NAME[kind]}`);
  for (const [kind, d] of Object.entries(STATION_LOOT)) if (share(d.table, id) && !(d.empty >= 1)) out.push(`車站的${STATION_BOX[kind]}`);
  const t = tradeOf(id);
  if (t) out.push(`商人 ${t.price} 零件${t.n > 1 ? `（${t.n} 個）` : ''}`);
  const r = recipeOf(id);
  if (r) out.push(`工作台（${needText(r.need)}${r.n > 1 ? `，一次 ${r.n} 個` : ''}${r.car ? `；要${RECIPE_CAR[r.car].name}` : ''}）`); // 1.32.1 car
  for (const k of rewardKeys(id)) out.push(`獎勵卡「${REWARD_INFO[k].name}」`);
  for (const [k, , n] of TDROP.table) if ({ cloth: 'loot_cloth', band: 'med_bandage' }[k] === id) out.push(`打死殭屍掉（${pct1(TDROP.table.find((r) => r[0] === k)[1])}）`);
  if (id.startsWith('train_') && TMATS.some((m) => m.item === id)) out.push('箱子裡的「材料」');
  return out.join('、') || '—';
}

export function buildTrain() {
  const L = header('火車模式', '`src/data/train.js`（箱子、商人、獎勵、掉落、砲塔）、`src/data/trainmelee.js`（近戰、材料、工作台）、`src/data/items.js`（數值）');
  const h2 = (t) => L.push('', `## ${t}`, '');
  L.push('');
  L.push('火車模式的東西和其他模式分開：帶不進來、帶不出去。煤袋、木板、零件、砲塔彈藥箱、材料帶回車上（走進車廂）就變成全隊的，不佔背包。');

  h2('開局');
  L.push(`每個人：${name(TRAIN_KIT.gun)}＋${TRAIN_KIT.ammo} 發 ${name(`ammo_${WEAPONS[TRAIN_KIT.gun].caliber}`)}、${name(TRAIN_KIT.melee)}、${TRAIN_KIT.items.map(([id, n]) => `${name(id)} ${n}`).join('、')}；口袋 ${BASE_SLOTS} 格（沒有背包）。全隊：零件 ${PARTS.start}、木板 ${TM.wood}、燃料 ${ROUTE.fuel}（最多 ${ROUTE.fuelCap}）。`);

  h2('殭屍的血（看要打幾下）');
  L.push(`一般殭屍固定 ${TZ.hp}（每一站、每一段都一樣），其他種類照倍率，警報屍 ${TZ.alarm}（一下就死）；Boss 照段落變強（不在表上）。近戰打殭屍的傷害 ×${ZOMBIE_MELEE}。`);
  L.push('');
  L.push(table(['殭屍', '生命'], Object.entries(HP_MUL).filter(([t]) => ENEMIES[t]).map(([t, m]) => [ENEMIES[t].name, t === 'zalarm' ? TZ.alarm : Math.round(TZ.hp * m)])));
  // 1.35.0 每一條線自己的殭屍
  for (const [seg, Z] of Object.entries(LINE_Z)) L.push('', `**${LINES[seg - 1].name}（第 ${seg} 段）自己的殭屍**：一般的霧屍有 ${Math.round(Z.chance * 100)}% 換成${Z.types.map((t) => ENEMIES[t].name).join('或')}（平分）。`, ...Z.types.map((t) => `- ${ENEMIES[t].name}：${ENEMIES[t].desc.replace(/^火車模式[^：]*：/, '')}`));

  // 火車模式用得到的東西
  const guns = [...new Set([TRAIN_KIT.gun, ...Object.entries(FOUND_GUNS).filter(([s]) => s !== 'default').flatMap(([, l]) => l.map(([id]) => id)), ...TRADE.goods.filter((g) => WEAPONS[g.item]).map((g) => g.item), REWARD_ITEM.rifle, ...RECIPES.filter((r) => WEAPONS[r.id]).map((r) => r.id)])];
  h2(`槍（${guns.length}）`);
  L.push('秒殺：玩家的槍打到一般殭屍，有機率一發打死（平常／按住右鍵瞄準）；盔甲屍、重屍改成那一發 ×' + TGUN.toughMul + '，Boss、砲塔不會。霰彈槍一槍算一次，照距離。');
  L.push(`「一般殭屍幾發」：每發都打中身體、不算爆頭和秒殺（殭屍的頭是弱點，實際上常常更少）。`);
  L.push('');
  const oneShot = (id) => {
    const w = WEAPONS[id];
    if (w.pellets > 1) return `${TGUN.shotgun.near} 格內 ${pct(TGUN.shotgun.chance[0])}、遠一點 ${pct(TGUN.shotgun.chance[1])}`;
    const [a, b] = TGUN.oneShot[id] ?? TGUN.other;
    return `${pct(a)}／${pct(b)}`;
  };
  L.push(table(['名稱', '類型', '口徑', '傷害', '射速（發/分）', '彈匣', '換彈', '槍聲', '秒殺', '一般殭屍幾發', '哪裡有', '說明'], guns.map((id) => {
    const w = WEAPONS[id];
    return [w.name, WEAPON_TYPES[w.type].name, CALIBER_NAME[w.caliber], w.pellets > 1 ? `${w.damage} × ${w.pellets}` : w.damage, `${w.rpm}${w.auto ? '（全自動）' : ''}`, w.mag, `${w.reload} 秒`, `${w.noise} 格`, oneShot(id), Math.ceil(TZ.hp / (w.damage * (w.pellets || 1))), trainWhere(id), w.desc];
  })));

  const ammo = [...new Set(Object.values(TRAIN_AMMO_BY).flatMap((l) => l.map(([id]) => id)).concat(RECIPES.filter((r) => AMMO[r.id]).map((r) => r.id)))];
  h2(`子彈（${ammo.length}）`);
  const cardMul = (id) => {
    const a = AMMO[id];
    const by = Object.entries(AMMO_CARD.by).filter(([g]) => WEAPONS[g].caliber === a.caliber).map(([g, m]) => `${WEAPONS[g].name} ×${m}`);
    return [`×${AMMO_CARD.cal[a.caliber] ?? 1}`, ...by].join('；');
  };
  L.push(`搜刮站、車站的箱子抽到「子彈」時是哪一種、幾發（照搜刮站的種類）。獎勵卡的子彈是 9mm 的發數（第一段 ${REWARD.ammo[0]}～${REWARD.ammo[1]}，大盒 ${REWARD.bigAmmo[0]}～${REWARD.bigAmmo[1]}；第二段 ×${SEG[1].ammo}、第三段 ×${SEG[2].ammo}），照手上那把槍換算。弩箭射出去大約 ${pct(BOLT_BACK)} 撿得回來。`);
  L.push('');
  const sites = Object.keys(TRAIN_AMMO_BY).filter((s) => s !== 'default');
  L.push(table(['子彈', '一次幾發', ...sites.map((s) => SITE[s]), '車站', '獎勵卡換算', '商人', '工作台'], ammo.map((id) => {
    const row = Object.values(TRAIN_AMMO_BY).flatMap((l) => l).find((r) => r[0] === id);
    const t = tradeOf(id);
    const r = recipeOf(id);
    return [name(id), row ? `${row[2][0]}～${row[2][1]}` : '—', ...sites.map((s) => (share(TRAIN_AMMO_BY[s], id) ? pct(share(TRAIN_AMMO_BY[s], id)) : '—')), share(TRAIN_AMMO_BY.default, id) ? pct(share(TRAIN_AMMO_BY.default, id)) : '—', cardMul(id), t ? `${t.n} 發 ${t.price} 零件` : '—', r ? `${r.n ?? 1} 個：${needText(r.need)}` : '—'];
  })));

  const crafted = new Set(RECIPES.filter((r) => MELEE[r.id]).map((r) => r.id));
  const melee = [...new Set([TRAIN_KIT.melee, ...Object.values(FOUND_MELEE).flatMap((l) => l.map(([id]) => id)), ...TRADE.goods.filter((g) => MELEE[g.item]).map((g) => g.item), ...crafted])];
  h2(`近戰武器（${melee.length}）`);
  L.push(`輕擊（點一下）、重擊（按住蓄力）、推（右鍵）。外面搜到的詞條 ${MELEE_SLOTS.found} 格（${pct(FOUND_AFFIX)} 自帶一條），工作台做的 ${MELEE_SLOTS.crafted} 格。隔著窗戶就砍得到窗外的殭屍。`);
  L.push(`「打殭屍」是輕擊的傷害（×${ZOMBIE_MELEE}）；重擊 = 輕擊 × 倍率。體力：輕擊花表上的數字，重擊 ×${2.2}。`);
  L.push('');
  L.push(table(['名稱', '輕重', '打殭屍（輕擊）', `一般殭屍幾下`, '重擊', '重擊倍率', '輕擊體力', '詞條格', '哪裡有', '說明'], melee.map((id) => {
    const m = MELEE[id];
    const f = feelOf(id);
    const hit = m.damage * ZOMBIE_MELEE;
    return [m.name, TM_CLASSES[f.cls].name, Math.round(hit), Math.ceil(TZ.hp / hit), TM_HEAVY_TEXT[id] ?? '—', `×${f.heavy.mul}`, f.cost, crafted.has(id) ? MELEE_SLOTS.crafted : MELEE_SLOTS.found, trainWhere(id), m.desc];
  })));

  h2('工作台');
  L.push('生活車廂的長桌（E）：做東西、幫近戰武器加詞條、縫口袋。布用自己背包的，木板、零件、材料用全隊的。');
  L.push('');
  L.push(table(['做出來的', '一次幾個', '要什麼'], RECIPES.map((r) => [(r.sew ? `${r.name}（背包 +${SEW.slots} 格，每個人最多 ${SEW.max} 次）` : r.team ? `${r.name}（${r.team.fuel ? `全隊燃料 +${r.team.fuel}` : `全隊砲塔彈藥 +${r.team.tammo} 箱`}）` : name(r.id)) + (r.car ? `（要${RECIPE_CAR[r.car].name}）` : ''), r.n ?? 1, needText(r.need)]))); // 1.32.1 team、car
  L.push('');
  L.push('**近戰武器的詞條**（加在手上那把；一把同一種詞條只能一次，格子滿了先拿掉一條，拿掉不用錢）');
  L.push('');
  L.push(table(['詞條', '效果', '要什麼'], Object.entries(TAFFIX_COST).map(([k, c]) => [AFFIXES[k].name, AFFIXES[k].text(AFFIXES[k].values[0]), needText(c)])));

  const meds = ['med_bandage', 'med_bandage_rough', 'med_firstaid', 'med_adrenaline'];
  const throws = ['throw_frag', 'throw_molotov', 'throw_noise', 'throw_pipebomb']; // 1.32.1 噪音罐、土製炸彈
  h2('藥、投擲物');
  L.push('火車模式不會自己回血（天賦「自癒」除外），會流血（5 秒，每秒扣 1；繃帶止血）。');
  L.push('');
  const medFx = (m) => [m.heal ? `回復 ${m.heal}` : '', m.regen ? `${m.regenTime} 秒內回復 ${m.regen}${m.capHp ? `（最多回到 ${m.capHp}）` : ''}` : '', m.stopBleed ? '止血' : '', m.stamina ? '體力回滿' : '', m.stim?.free ? `${m.stim.time} 秒內跑不累` : ''].filter(Boolean).join('、');
  L.push(table(['名稱', '效果', '一疊', '哪裡有'], [
    ...meds.map((id) => [name(id), medFx(MEDS[id]), ITEMS[id].stack, trainWhere(id)]),
    ...throws.map((id) => [name(id), ITEMS[id].desc, ITEMS[id].stack, trainWhere(id)]),
  ]));
  // 1.32.1 工作台做的工具（在背包點一下用）
  L.push('');
  L.push('**工具**（工作台做的；在背包點一下用，跟藥一樣要花一點時間；鐵皮護臂放在背包裡就有效）');
  L.push('');
  L.push(table(['名稱', '效果', '一疊', '哪裡有'], Object.keys(TTOOLS).map((id) => [name(id), ITEMS[id].desc, ITEMS[id].stack, trainWhere(id)])));

  const res = ['train_coal', 'train_planks', 'train_parts', 'train_tammo', 'loot_cloth'];
  h2('資源、材料');
  L.push(`材料箱子裡抽到「材料」時是哪一種的比重：${TMAT_WEIGHT.map(([k, w]) => `${TMATS.find((m) => m.k === k).name} ${w}`).join('、')}（車站照車站的種類，見下面）；商人的材料包一次 ${TMAT_PACK} 個。`);
  L.push('');
  L.push(table(['名稱', '一疊', '說明', '哪裡有'], [...res, ...TMATS.map((m) => m.item)].map((id) => [name(id), ITEMS[id].stack, TRAIN_DESC[id] ?? ITEMS[id].desc, trainWhere(id)])));
  L.push('');
  const segText = (q) => (q.seg ?? [1, 2, 3]).map((k) => ['', '林場線', '市區線', '海港線'][k]).join('、'); // 1.30.0 每一段自己的
  L.push(table(['車站', '大小', '哪幾段', '下車搜幾秒', '材料比較多的（比重）'], STATION_SITES.map((s) => [s.name, s.big ? '大站' : '小站', segText(s), s.time, Object.entries(s.mats).sort((a, b) => b[1] - a[1]).map(([k, w]) => `${TMATS.find((m) => m.k === k)?.name ?? k} ${w}`).join('、')])));

  const bags = ['bag_hiking', 'bag_military', 'vest_work', 'vest_tactical'];
  h2('背包、背心');
  L.push(`開局沒有背包（口袋 ${BASE_SLOTS} 格）。工作台縫口袋 +${SEW.slots} 格（最多 ${SEW.max} 次）；背心穿在背心那一格（不擋子彈）；天賦「背包」+1～+3 格，最終升級「搬運工」只有材料佔格子。生活車廂的雜物箱 ${TBOX.slots} 格（全隊共用）。`);
  L.push('');
  L.push(table(['名稱', '多幾格', '哪裡有', '說明'], bags.map((id) => [name(id), `+${GEAR[id].slots ?? GEAR[id].pouch ?? 0}`, trainWhere(id), ITEMS[id].desc])));

  h2('箱子裡有什麼');
  L.push('每一件照比重抽（「子彈」「材料」「槍」「近戰武器」再照搜刮站的種類抽是哪一種，見上面）。比重是這個箱子裡每一件抽到的機率。');
  const boxTable = (tables, names) => table(['箱子', '每個幾件', '空的機率', '裡面（每一件的機率）'], Object.entries(tables).filter(([, d]) => !(d.empty >= 1)).map(([kind, d]) => {
    const total = d.table.reduce((s, r) => s + r[1], 0);
    return [names[kind] ?? kind, `${d.count[0]}～${d.count[1]}`, pct(d.empty), [...d.table].sort((a, b) => b[1] - a[1]).map(([k, w]) => `${PICK_NAME[k] ?? name(k)} ${pct1(w / total)}`).join('、')];
  }));
  L.push('', `**殘骸**（1.29.0，路線圖第 3 欄開始；照搜刮站的規則）：出軌的列車，${WRECK.cars[0]}～${WRECK.cars[1]} 節生鏽的車廂倒在鐵軌南邊。車廂的門都關著，裡面 2～3 個箱子（貨物箱比較多，也有工具箱、武器箱、醫療櫃）；車廂外面散著掉出來的木箱、貨物箱。每一節車廂有 ${pct(WRECK.trap)} 的機會門後面躲著 ${WRECK.trapN[0]}～${WRECK.trapN[1]} 隻殭屍：關著的門牠們出不來，開門的聲音會吵醒牠們。`);
  L.push('', `**搜刮站**（${LOOT_SITES.map((q) => `${q.name}（${(q.seg ?? [1, 2, 3]).map((k) => ['', '林場線', '市區線', '海港線'][k]).join('、')}）`).join('、')}；一站 35～60 個箱子）`, '', boxTable(TRAIN_LOOT, BOX_NAME), '', '**車站**（戰鬥站守住了下車搜）', '', boxTable(STATION_LOOT, STATION_BOX));

  // 1.25.0 鐵板、貴重品
  h2('鐵板、貴重品');
  const steelAt = Object.entries(STEEL.more).map(([s, m]) => `${[...LOOT_SITES, ...STATION_SITES].find((x) => x.id === s)?.name ?? s} ×${m}`).join('、');
  L.push(`**鐵板**：全隊的數量（跟木板一樣，帶回車上就放下，不佔背包；HUD 寫「鐵板」）。機廠把窗戶從鐵網升成鋼板要鐵板 ${DEPOT.win.steel[1]} 片 + 零件 ${DEPOT.win.cost[1]} 個（升到鐵網照舊零件 ${DEPOT.win.cost[0]} 個）。哪裡有：搜刮站、車站的工具箱（${steelAt}）、商人（全隊鐵板 +2）、獎勵關卡的鐵板車（+${REWARD_STAGE_INFO.steel.n}）。一格疊 ${ITEMS.train_steel.stack} 片。`);
  L.push('');
  const valTotal = Object.values(TVAL).reduce((s, v) => s + v[1], 0);
  L.push('**貴重品**：只拿來跟商人換零件（商人站的「賣貴重品」，同一種一次全部賣掉）。放在背包裡佔格子，要不要帶回來自己決定。箱子抽到「貴重品」的時候照下面的比重抽一樣：');
  L.push('');
  L.push(table(['貴重品', '商人收（一個）', '一格疊幾個', '抽到的機率'], Object.entries(TVAL).map(([id, [price, w]]) => [name(id), `${price} 個零件`, ITEMS[id].stack ?? 1, pct(w / valTotal)])));

  h2('商人');
  L.push(`用全隊的零件買。「一定有」的每一站都有，其他的每一站 ${pct(TRADE.show)} 的機會擺出來（有寫機會的照自己的）。`);
  L.push('');
  L.push(table(['東西', '零件', '每一站幾個', '有沒有'], TRADE.goods.map((g) => [g.name, g.price, `${g.stock[0]}～${g.stock[1]}`, g.shells ? '這一趟有榴彈塔、迫擊砲的藍圖才賣（一定有）' : g.always ? '一定有' : pct(g.show ?? TRADE.show)])));

  h2('獎勵卡');
  L.push('每撐過一段路，到站的時候每個人選一張（精英站、終點站、霧區守住了才選；屍潮一到站就選）。開車的時候還沒選的自動拿子彈。');
  L.push('');
  const poolText = (pool) => {
    const total = pool.reduce((s, r) => s + r[1], 0);
    return pool.map(([k, w]) => `${REWARD_INFO[k]?.name ?? k} ${pct(w / total)}`).join('、');
  };
  L.push(table(['選項', '內容'], [
    ['第一張（一定有）', `${REWARD_INFO.ammo.name} ${REWARD.ammo[0]}～${REWARD.ammo[1]} 發（第二段 ×${SEG[1].ammo}、第三段 ×${SEG[2].ammo}）`],
    ['第二張（一定有）', `${poolText(REWARD.second)}（木板 ${REWARD.wood} 塊、燃料 ${REWARD.fuel} 給全隊）`],
    ['第三張', `${pct(REWARD.third)} 機會：${poolText(REWARD.thirdPool)}（大盒子彈 ${REWARD.bigAmmo[0]}～${REWARD.bigAmmo[1]} 發）`],
    ['精英站、終點站的第三張（一定有）', poolText(REWARD.elitePool)],
    ['死掉的人', `沒有卡，${pct(REWARD.deadBandage)} 機會醒來身上多一個繃帶`],
  ]));
  L.push('');
  L.push('**獎勵關卡**（未知 ？？ 開出來的；田裡被丟下的車廂，按 E 打開，全隊的）');
  L.push('');
  const stTotal = REWARD_STAGE.reduce((s, r) => s + r[1], 0);
  L.push(table(['車廂', '機率', '內容'], REWARD_STAGE.map(([k, w]) => [REWARD_STAGE_INFO[k].name, pct(w / stTotal), k === 'ammo' ? `${REWARD_STAGE_INFO[k].text}（9mm ${REWARD_AMMO} 發，照拿著的槍換算）` : REWARD_STAGE_INFO[k].text])));

  h2('打死殭屍掉的');
  L.push(`自己打死的、砲塔打死的、乘客和盟友打死的（1.48.3）都會掉（Boss 叫出來的不掉）；每一種分開擲，一隻可能掉好幾種。掉在死掉的地方（死在窗外的掉在窗戶裡面），走過去就撿到，${TDROP.life} 秒沒撿就不見（地上最多 ${TDROP.max} 個）。零件、木板、材料、砲塔彈藥箱是全隊的；布、繃帶進撿的人的背包。`);
  L.push('');
  L.push(table(['掉什麼', '機率', '幾個'], TDROP.table.map(([k, c, [a, b]]) => [TDROP_NAMES[`t${k}`] ?? k, pct1(c), a === b ? a : `${a}～${b}`])));

  h2('砲塔');
  L.push(`平車中間的砲塔座（掛了裝甲車廂多一座）：站在旁邊按 E。空的砲塔座按 B 換要蓋哪一種（${TKINDS.map((k) => TKIND_NAME[k]).join(' → ')}），E 蓋；蓋好了 B 是開火／停火。壞了修 ${TTURRET.fix} 零件，升級的零件每一種一樣。等級、血、子彈（燃料）、種類都跟著火車到下一站。打 Boss 一半（重機槍塔 ${TGUNS.hmg.boss} 倍、狙擊塔不減半），不會秒殺。${Object.keys(BLUEPRINTS).map((k) => TKIND_NAME[k]).join('、')}要藍圖：機務段用里程解鎖（${Object.entries(BLUEPRINTS).map(([k, b]) => `${TKIND_NAME[k]} ${b.cost}`).join('、')} 里程），你當房長的時候這一趟全隊都能蓋（1.43.0）。榴彈塔、迫擊砲用砲彈箱（跟砲塔彈藥箱分開；這一趟有它們的藍圖才撿得到、買得到：箱子、守住一站 ${Math.round(TSHELL.win * 100)}% 一箱、精英站 ${TSHELL.elite} 箱、商人、殭屍偶爾掉，1.44.0）；自己的榴彈、迫擊砲不會炸到人、不會炸到彈藥車廂。`);
  L.push('');
  L.push(`砲塔座：平車中間、裝甲車廂、平車擴充兩座（第三段的機廠），還有**車頭前面**一座（1.46.0：砲塔在車頭前面那一格，站在駕駛室對著上面的牆（操作盤）按 E、B）。Lv3 改裝二選一（升到 Lv3 之後按 E 選、B 換，不用零件）：${TMOD.kinds.map((k) => `${TMOD.names[k]}（${TMOD.desc[k]}）`).join('、')}。Lv${TURRET_MAX_LV} 裝甲護盾：被殭屍打只扣 ${TSHIELD.mul * 100}%。攻擊目標：站在砲塔旁邊按 B 輪流換 ${TAIM.kinds.map((k) => TAIM.names[k]).join(' → ')} → 停火（探照燈只有開關；手動機槍座是坐上去）。`);
  L.push('');
  L.push(table(['種類', '蓋', '射程', '一下', '子彈'], [
    [TKIND_NAME.mg, `${TBUILD.mg} 零件`, `${TURRET.range} 格`, `一發 ${TTURRET.dmg}，每分鐘 ${TURRET.rpm} 發`, `砲塔彈藥箱：一箱 ${TTURRET.box} 發，最多裝 ${TTURRET.cap} 發；Lv${TURRET_MAX_LV} 打完一箱自己裝下一箱`],
    [TKIND_NAME.shot, `${TBUILD.shot} 零件`, `${TSHOT.range} 格（近）`, `一槍 ${TSHOT.pellets} 顆 × ${TSHOT.dmg}，散開 ${TSHOT.spread} 度，每分鐘 ${TSHOT.rpm} 槍`, `砲塔彈藥箱，一槍用 ${TSHOT.ammo} 發（一箱 ${TTURRET.box / TSHOT.ammo} 槍）；Lv${TURRET_MAX_LV} 一樣自己裝`],
    ...Object.entries(TGUNS).map(([k, G]) => [`${TKIND_NAME[k]}${BLUEPRINTS[k] ? '（藍圖）' : ''}`, `${TBUILD[k]} 零件`, `${G.range} 格`, `一發 ${G.dmg}，每分鐘 ${G.rpm} 槍${G.pierce ? `，打穿 ${G.pierce} 隻` : ''}${G.tough ? '；先打最硬的（Boss、精英、血多的）' : ''}${G.manual ? '；不會自己打：B 坐上去，滑鼠瞄準、按著左鍵開火' : ''}${G.quiet ? '；沒有聲音' : ''}；轉得${G.turn < 1 ? `慢（${G.turn} 倍）` : G.turn > 1 ? `快（${G.turn} 倍）` : '一樣快'}`, k === 'ballista' ? `一箱砲塔彈藥做成 ${TBOLT.box} 支箭（最多 ${TBOLT.cap} 支）；箭停下來的地方 ${Math.round(BOLT_BACK * 100)}% 掉一支，走過去撿放回弩砲（地上留 ${TBOLT.life} 秒）` : k === 'nail' ? `釘子：沒釘子了自己拿全隊 ${TNAIL.parts} 個零件做 ${TNAIL.per} 根（不用按 E）；全隊零件剩 ${TNAIL.keep} 個以下不拿` : `砲塔彈藥箱，一槍用 ${G.ammo} 發（一箱 ${Math.floor(TTURRET.box / G.ammo)} 槍）；Lv${TURRET_MAX_LV} 一樣自己裝`]),
    [`${TKIND_NAME.gren}（藍圖）`, `${TBUILD.gren} 零件`, `${TGREN.arm}～${TGREN.range} 格（要看得到）`, `榴彈打爆炸範圍裡殭屍最多的地方：中心 ${TGREN.dmg}、範圍 ${TGREN.radius} 格、直接打中多 ${TGREN.direct}；每分鐘 ${TGREN.rpm} 發；打 Boss ${TGREN.boss} 倍`, `砲彈箱：一箱 ${TSHELL.box} 顆、最多裝 ${TSHELL.cap} 顆，一發用 ${TGREN.ammo} 顆；Lv${TURRET_MAX_LV} 一樣自己裝`],
    [`${TKIND_NAME.mortar}（藍圖）`, `${TBUILD.mortar} 零件`, `${TMORTAR.min}～${TMORTAR.range} 格（越過牆、房子）`, `砲彈 ${TMORTAR.fly} 秒後落在殭屍最擠的地方（地上先出現紅圈）：中心 ${TMORTAR.dmg}、範圍 ${TMORTAR.radius} 格；每分鐘 ${TMORTAR.rpm} 發；打 Boss ${TMORTAR.boss} 倍`, `砲彈箱，一發用 ${TMORTAR.ammo} 顆（一箱 ${TSHELL.box / TMORTAR.ammo} 發）`],
    [TKIND_NAME.flame, `${TBUILD.flame} 零件`, `${FLAME.range} 格（扇形，左右各 ${FLAME.cone} 度）`, `每 ${FLAME.tick} 秒燒一次 ${Math.round(TZ.hp * FLAME.dmg * 10) / 10}，著火 ${FLAME.burn.t} 秒（每秒 ${Math.round(TZ.hp * FLAME.burn.dps * 10) / 10}）、變慢 ${FLAME.slow.t} 秒`, `燃料罐 ${FLAME.fuel} 秒（噴火的時候才用）：剩不到 ${pct(TFLAME.low)} 按 E 加滿，全隊燃料 −${TFLAME.fuel}；蓋好的時候全隊燃料 ${TFLAME.keep} 以上順便加滿；不會自己加`],
    [TKIND_NAME.lamp, `${TBUILD.lamp} 零件`, `${TLAMP.range} 格（左右各 ${Math.round((TLAMP.half * 180) / Math.PI)} 度）`, `不打人：轉向最近的殭屍（沒有就慢慢掃）；照到的走得慢 ×${TLAMP.slow}（Boss ×${TLAMP.boss}）、隱形屍現形；晚上、隧道裡照得到的地方看得見`, '不用子彈，不能升級（B 關掉就不照）'],
    [TKIND_NAME.lure, `${TBUILD.lure} 零件`, `車外 ${TLURE.dist} 格的一點（那一點 ${TLURE.near} 格內）`, `不打人：每 ${TLURE.every} 秒響 ${TLURE.on} 秒，窗外的殭屍離開窗戶跑到那一點（北邊、南邊挑殭屍多的；車頭前面的：再往前；Boss 不理）；每秒一聲 ${TLURE.noise} 格（看不到的殭屍也過來）`, '不用子彈，不能升級（B 開、關）'],
    [TKIND_NAME.rack, `${TBUILD.rack} 零件`, `${TRACK.near} 格內的砲塔`, `不打人：旁邊的砲塔打完一箱自己裝下一箱（跟 Lv5 一樣）；站在旁邊按 E 拿手上那把槍的子彈（每一站每個人一次，跟彈藥車廂的彈藥架算同一次）`, '不用子彈，不能升級（B 開、關）'],
  ]));
  L.push('');
  L.push(table(['等級', '升到這一級', '機槍一發', '霰彈一顆', '射速（火焰塔：多久燒一次）', '轉速'], TURRET_LV.dmg.map((d, i) => [`Lv${i + 1}`, i ? `${TTURRET.up[i - 1]} 零件` : '蓋好', Math.round(TTURRET.dmg * d * 100) / 100, Math.round(TSHOT.dmg * d * 100) / 100, `×${TURRET_LV.rate[i]}`, `×${TURRET_LV.turn[i]}`])));
  L.push('', '火焰塔的傷害、著火也乘「機槍一發」那一欄的倍率。');
  L.push('', `**尖刺護欄**（陷阱）：在車廂裡面對著窗戶（E 的提示是那一扇窗）按 B 裝在窗外，${TSPIKE.cost} 個零件。殭屍在窗外拆窗戶的時候每秒扣 ${TSPIKE.dps}（Boss 一半），刺死的算砲塔打死的（照樣掉東西）；每扣一點護欄就磨損一點，總共 ${TSPIKE.hp} 點，磨完就壞了。剩不到 ${pct(TSPIKE.low)} 按 B 換新的（照樣 ${TSPIKE.cost} 個零件）。每一扇窗一個，跟著火車到下一站。`);

  // 2026-11-24 使用者：火車清單也要有車頭的種類和作用、乘客（倖存者）的功用
  h2(`車頭（${Object.keys(LOCOS).length}）`);
  L.push('在機務段用自己的里程解鎖；你當房長的時候，在大廳按開始之前選這一趟開哪一個。速度、燃料是跟舊蒸汽車頭比的倍率。');
  L.push('');
  L.push(table(['車頭', '解鎖', '速度', '燃料', '鍋爐的血', '最多加掛', '好處', '壞處'], Object.values(LOCOS).map((l) => [
    l.name, l.cost ? `${l.cost} 里程` : '一開始就有', `×${l.speed}`, `×${l.fuel}`, Math.round(BOILER.hp * l.boiler), `${l.cars} 節`, l.good, l.bad,
  ])));

  h2('機廠（每一段終點前一站）');
  L.push('每一段打 Boss 前一站（休息、補給都有）順便有機廠：到站鍋爐修好、窗戶的木板補滿（免費）；下面這些用全隊的零件。');
  L.push('');
  L.push(table(['項目', '零件', '效果'], [
    ...DEPOT.win.cost.map((c, i) => [`窗戶：${DEPOT.win.names[i]} → ${DEPOT.win.names[i + 1]}`, c, `殭屍拆一片木板的時間 ×${DEPOT.win.tear[i + 1]}（一扇一扇升，帶到下一站）`]),
    ['加固鍋爐', DEPOT.boiler.cost, `鍋爐的最大血量 +${DEPOT.boiler.hp}（最多 ${DEPOT.boiler.max} 次）`],
  ]));
  // 1.32.0 窗戶的最後一級
  L.push('', `**窗戶的最後一級**（1.32.0，第 ${WINX.seg} 段的機廠開始）：機廠的面板先選一種（整列火車都一樣，這一趟不能換），鋼板的窗戶再按 E 升級，每一扇 ${WINX.cost} 個零件 + ${WINX.steel} 片鐵板。`, '');
  L.push(table(['種類', '效果'], WINX.kinds.map((k) => [WINX.names[k], WINX.desc[k]])));
  // 1.33.0 砲塔 Lv5 的專精
  L.push('', `**砲塔 Lv5 的專精**（1.33.0，第 ${TSPEC.seg} 段的機廠開始）：機廠的面板選一種（整列火車都一樣，這一趟不能換），${TSPEC.cost} 個零件；Lv5 的機槍塔、霰彈塔都會變（火焰塔、探照燈不算）。`, '');
  L.push(table(['種類', '效果'], TSPEC.kinds.map((k) => [TSPEC.names[k], TSPEC.desc[k]])));
  L.push('', '**車頭升級**（一種一次，這一趟都有）', '');
  L.push(table(['升級', '零件', '效果'], Object.values(LOCO_UPS).map((u) => [u.name, u.cost, u.desc])));
  L.push('', `**加掛車廂**（接在平車前面，一種一節；每多一節燃料多燒 ${pct(XCAR.fuel)}；最多幾節看車頭，見上面）`, '');
  L.push(table(['車廂', '零件', '作用'], Object.values(CAR_TYPES).map((c) => [c.name, c.cost, c.desc])));
  L.push('');
  L.push(`出發的時候（房長在大廳選，花房長的里程，二選一，可以不選）：加掛一節車廂 ${START_CAR.add} 里程；或升級一節（${Object.values(START_CAR.upCars).join('或')}的窗戶一開始都是鐵網）${START_CAR.up} 里程。`);

  h2(`乘客（${PASS_TYPES.filter((t) => !t.trouble).length} 種，還有 ${PASS_TYPES.filter((t) => t.trouble).length} 種搗蛋乘客）`);
  const stoker = PASS_TYPES.find((t) => t.id === 'stoker');
  L.push(`大約 ${pct(PASS.chance)} 的車站（戰鬥站下車搜的時候、搜刮站）有人躲在房子裡，靠近會聽到小聲喊救命（殭屍聽不到）。按 E 帶他走（他跟著你，你蹲他也蹲），安全帶回車上才算接到。車上最多 ${PASS.max} 個，坐 ${PASS.ride[0]}～${PASS.ride[1]} 站，到了下車給報酬，平安下車全隊里程 +${MILES.pass}。每一個乘客燃料多燒 ${pct(PASS.fuel)}${stoker ? `（${stoker.name}反而少 ${pct(-stoker.fuel)}）` : ''}。乘客生命 ${PASS.hp}，爬進車廂的殭屍會咬他，死了就沒有報酬；開車的時候還沒上車的，留在那一站。獎勵關卡的「倖存者營地」也是兩個乘客（車上坐滿了換成零件）。`);
  L.push('');
  const helpMore = {
    hunter: `（每 ${PASS.hunter.every} 秒一槍，${PASS.hunter.range} 格內，一發 ${PASS.hunter.dmg}）`,
    veteran: `（每 ${PASS.vet.every} 秒一刀，一刀 ${Math.round(PASS.vet.dmg * ZOMBIE_MELEE)}）`,
  };
  L.push(`1.38.0：生活車廂有 ${PASS.seats.length} 個位子（床邊、火爐旁邊、長桌旁邊、角落）；在車上按 E 叫乘客跟你走，走到車上想讓他坐的地方（駕駛室、加掛的車廂也可以）再按 E「坐這裡」。爬進來的殭屍靠近 ${PASS.flee.near} 格內，乘客會自己躲到離牠遠的地方。坐越久給越多：坐 ${PASS.ride[0]} 站照表上的，之後每多一站多 ${pct(PASS.rideMul)}。開車的時候乘客偶爾會聊天（頭上的字＋一段像講話的聲音）。`);
  L.push('');
  L.push(table(['乘客', '陣營', '在車上的時候', '特性', '下車給的'], PASS_TYPES.filter((t) => !t.trouble).map((t) => [t.name, FAC_NAME[t.fac] ?? '', t.help + (helpMore[t.id] ?? ''), t.quirk ?? '', t.giveText])));
  L.push('');
  L.push(`**搗蛋乘客**：大約 ${pct(PASS.trouble.chance)} 的車站（下車搜的時候）站在外面，一定會跑過來黏著你、大聲講話（殭屍聽得到 ${PASS.trouble.noise} 格）；按 E 沒用、趕不走，你上車他就跟著上車；不佔位子，坐 ${PASS.trouble.ride[0]}～${PASS.trouble.ride[1]} 站，沒有報酬（車上已經有一個就不會再來）。`);
  L.push('');
  L.push(table(['搗蛋乘客', '在車上的時候', '下車的時候'], PASS_TYPES.filter((t) => t.trouble).map((t) => [t.name, t.help, t.giveText.replace(/^沒有（|）$/g, '')])));
  L.push('');
  const rareTotal = PASS.rare.reduce((s, r) => s + r[1], 0);
  L.push(`小孩、老奶奶的「稀有的東西」每一樣從這裡抽：${PASS.rare.map(([k, w]) => `${REWARD_INFO[k]?.name ?? name(k)} ${pct(w / rareTotal)}`).join('、')}。`);

  // 1.37.0 陣營的好感度
  h2('陣營的好感度');
  L.push(`好感度只算這一趟，每個陣營 ${AFF.min}～+${AFF.max}，開始都是 0（路線圖 M 下面看得到）。送到一個乘客 +${AFF.deliver}、乘客死在車上 ${AFF.die}、在商人買一樣東西商隊 +${AFF.buy}；事件的選項也會加減（寫在選項上）。拉攏霧之教團：教團每多 1 點，其他四個陣營各降 ${AFF.cultSpill} 點（四捨五入）。`);
  L.push('');
  L.push(table(['陣營', '誰'], FACTIONS.map((x) => [x.name, x.who])));
  L.push('');
  L.push(table(['等級', '好感度', '效果'], [
    [TIER_NAMES.hostile, `≤ ${AFF.hostile}`, `他們的人不肯上車；跟他們交易貴 ${Math.round((AFF.price.cold - 1) * 100)}%；他們的事件一看到你們就開打（只能選要打的選項）`],
    [TIER_NAMES.cold, `≤ ${AFF.cold}`, `跟他們交易貴 ${Math.round((AFF.price.cold - 1) * 100)}%（商人站：商隊；事件裡付零件的選項：那個事件的陣營）`],
    [TIER_NAMES.neutral, `${AFF.cold + 1}～${AFF.friendly - 1}`, '沒有'],
    [TIER_NAMES.friendly, `≥ ${AFF.friendly}`, `交易 ${Math.round(AFF.price.friendly * 10)} 折；他們的事件多一個好選項（★）`],
    [TIER_NAMES.ally, `≥ ${AFF.ally}`, `友好的效果，加上：選獎勵的時候每個人多一張稀有卡；每到一站 ${pct(AFF.gift)} 的機會送東西；戰鬥站的最後一波派 ${AFF.help.n} 個人上車幫忙開槍（最多 ${AFF.help.max} 個陣營；打不到、不會被咬，打完就走）`],
  ]));
  L.push('');
  L.push(table(['盟友送的東西', '內容'], FACTIONS.map((x) => [x.name, AFF.gifts[x.id].text])));
  L.push('');
  L.push(`**乘客吵架**（1.39.0）：到站的時候車上有兩個不同陣營的乘客，${pct(AFF.quarrel.chance)} 會吵起來（有搗蛋乘客一定吵）。大家投票：挺 A（A 的陣營 +${AFF.quarrel.side}、B 的陣營 −${AFF.quarrel.side}，B ${pct(AFF.quarrel.leave)} 的機會氣得提早下車、只給一半的報酬；搗蛋乘客趕不走）、挺 B（反過來）、花 ${AFF.quarrel.mediate} 個零件調解（不加不減）。`);
  L.push('');
  L.push(table(['有陣營的事件', '陣營', '★ 友好才有的選項'], FAC_EVENTS.filter((e) => e.fac).map((e) => [e.title, FAC_NAME[e.fac], e.opts.filter((o) => o.fr).map((o) => `${o.label}：${o.desc}`).join('')])));
  L.push('');

  // 1.19.0 人類敵人（只從事件出現）
  h2('人類敵人（事件才會遇到）');
  L.push(`有的事件選了「開打」會打一場人類敵人（這一場不出殭屍）：從地圖兩邊過來，跑到窗外開槍、會躲、會換位置；打玩家的傷害 ×${THUMAN.dmg}（殭屍 ×${TM.zombieDmg}）。2 個人的時候來幾個寫在表上，多一個人 +${THUMAN.per}，最多 ${THUMAN.max} 個；全部倒下才打完，打了 ${THUMAN.give} 秒還沒打完剩下的撤退。刀砍得到（不乘打殭屍的 ×${ZOMBIE_MELEE}，打不倒、只會愣一下），平車的砲塔也打他們。不算殺了幾隻殭屍，也不掉殭屍掉的東西；打倒了搜屍體：他的槍、子彈（槍的子彈無限，屍體上照下面的發數），加上下面擲到的東西。`);
  L.push('');
  const fxOf = (o) => o.fx.flatMap((f) => (f[0] === 'chance' ? [...f[2], ...f[3]] : [f]));
  const where = (k) => TRAIN_EVENTS.filter((e) => e.opts.some((o) => fxOf(o).some((f) => f[0] === 'raid' && f[1] === k))).map((e) => e.title).join('、');
  const weights = (tbl) => {
    const total = Object.values(tbl).reduce((s, w) => s + w, 0);
    return Object.entries(tbl).map(([id, w]) => `${name(id)} ${pct(w / total)}`).join('、');
  };
  L.push(table(['敵人', '哪個事件', '幾個（2 個人）', '生命', '槍', '屍體上'], RAID_KINDS.map((k) => {
    const g = THUMAN.groups[k];
    const def = ENEMIES[g.type];
    const lt = THUMAN.loot[g.type];
    const total = lt.table.reduce((s, r) => s + r[1], 0);
    return [def.name, where(k), g.n, def.hp, weights(def.weapons) + (def.grenades ? `；手榴彈 ${def.grenades}` : ''), `子彈 ${lt.ammo[0]}～${lt.ammo[1]} 發；再擲 ${lt.count[0]}～${lt.count[1]} 樣：${lt.table.map(([id, w]) => `${name(id)} ${pct(w / total)}`).join('、')}`];
  })));
  L.push('');

  // 1.24.0 加班列車（事件）：AI wang 和同事（殭屍模式的加班回合搬過來）
  h2('加班列車：AI wang 和同事（事件才會遇到）');
  L.push(`「加班列車」選「守住」：一波屍群（殭屍 × ${OT_TRAIN.count}），AI wang 從窗戶爬進車廂，**爬進來了才開始出招、叫同事**（一次一個，他的血每掉 1/${OT_STAFF.length} 叫下一個，每個人只出場一次；轉正之後還沒來的都會來）。招式、同事的小巧思、CCW 回聘、公司和諧是不好的（隊友的子彈互相打得到 ${OT.harmony.dur} 秒）都跟殭屍模式的加班回合一樣；朱老師不叫你關燈。`);
  L.push('');
  L.push(`- 生命照精英 Boss 的算法（這一站的強度；2 個人以上每多一個人 +${pct(ELITE.perMate)}）：AI wang 是 ${OT_TRAIN.boss} 倍（跟精英 Boss 一樣；第一次血打光說「明年營運一定轉正」回 ${pct(OT.turn)}），同事是下表的倍數。`);
  L.push(`- 招式打到人是殭屍模式的 ${pct(OT_TRAIN.skill)}（畫大餅 ${OT.pie.dmg * OT_TRAIN.skill}、高鐵 ${OT.train.dmg * OT_TRAIN.skill}、市值崩盤 ${OT.crash.dmg * OT_TRAIN.skill}）；同事咬人跟殭屍一樣 × ${TM.zombieDmg}。市值崩盤沒有分數可以扣：打到一個人全隊零件 −${OT_TRAIN.parts}。`);
  L.push(`- 打倒 AI wang：跳薪資單，加班費全隊零件 +${OT_TRAIN.pay}、每人 ${OT_TRAIN.ammo} 發子彈（照手上那把槍換算，跟其他事件一樣）。撐到 00:00（${OT.dur} 秒）他和同事下班了：加班費沒有（責任制），剩下的殭屍打完照樣開車。`);
  L.push('');
  const zhu = '咬一口就跳開（同學再見）。火車模式不叫你關燈。';
  L.push(table(['同事', '生命（這一站強度的幾倍）', '小巧思'], OT_STAFF.map((t) => [ENEMIES[t].name, Math.round(STAFF_HP[t] * OT_TRAIN.staff * 100) / 100, t === 'ot_zhu' ? zhu : ENEMIES[t].desc.replace('加班回合：', '')])));
  L.push('');
  return L.join('\n');
}
