import { WEAPONS, ITEMS, GEAR, MELEE, defaultAmmo } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { PLAYER } from '../config.js';
import { HEIST, BAGS, BAG_KINDS, CLASSES, DEPLOYS, POLICE, DRILL, SMASH, STEALTH, HEIST_LAYOUTS, SKILLS, XP, SPECIALS, HOSTAGE, DIFFS, EVIDENCE, THROW_KIT, PUSH, cleanDiff, cleanPick } from '../data/heist.js';
import { B, SOLID, BULLETPROOF, REACH_BLOCK } from './tiles.js';
import { Rng } from './rng.js';
import { makeItem } from './inventory.js';
import { revive, dealDamage, currentWeapon } from './combat.js';
import { emitNoise, QUIET_SHOT } from './noise.js';
import { lineClear, angleDiff } from './visibility.js';
import { setGoal, carriesThrow, pickThrow, throwNade } from './ai.js';
import { say } from './voice.js';
import { bulletRay } from './cover.js';
import { spawnEnemy } from './world.js';
import { setupStealth, stealthTick, stealthTargets, STEALTH_HOLDS, stealthNeed, stealthDo, stealthPayMul, ALARM_WHY, hideBody } from './stealth.js';

// 搶劫模式（0.64，像 Payday；數值在 data/heist.js，地圖在 mapgen_heist.js）。只有開房的那一邊（和單人）跑這裡；加入的人看房主送來的狀態（net/host.js 的 hs）
//   一開始：在逃亡車旁邊出生，保全在裡面巡邏。開槍、被保全看到、裝鑽頭、打破珠寶櫃：警報響（calm → arrive）
//   警察：幾秒後到（arrive），之後一波一波突擊（assault，從地圖邊上進來，一直找玩家）和喘息（break：不會再來新的；被抓的人回來）
//   目標：銀樓打破珠寶櫃（一櫃一袋）、鑽開後面的保險櫃；銀行拿門禁卡 → 開門禁門 → 鑽開金庫門 → 金庫裡的錢袋、金條袋
//   贓款袋：E 撿起來背著（走得慢；金條不能跑），G 丟出去；背著走進車旁邊（或丟進去）就算搬上車
//   搬夠了（minBags）：活著站著的人都在車旁邊 2 秒就出發；搬越多分越多（每個人都拿全部的錢）
//   生命：護甲條被打到才會扣血，3 秒沒被打到護甲回滿；血不會回（急救包、醫療包）。倒地 3 次之後再倒就直接被捕
//   被捕（死）：下一次喘息的時候回來（隊友旁邊）；大家都被捕了就失敗

export const HS_PHASES = ['calm', 'arrive', 'assault', 'break', 'over'];
export const DEP_KINDS = Object.keys(DEPLOYS);
const ARMOR_ITEM = [null, 'armor_cloth', 'armor_police', 'armor_military', 'armor_heavy', 'armor_assault', 'armor_juggernaut'];
const DEP_MAX = 24; // 地上最多幾個部署物（有人一直進出也不會越來越多）
// 背著袋子丟出去會飛過的矮東西（櫃台、沙包、珠寶櫃、花台）
const LOW = new Set([B.COUNTER, B.TELLER, B.PLANTER, B.BARRIER, B.BARRIER_DMG, B.DISPLAY, B.DISPLAY_BROKEN, B.CABINET, B.CRATE]);
const BAG_FLY = 12; // 袋子飛的速度（格/秒）
const BAG_REACH = 1.4; // 多近撿得到袋子
// 按住 E 的（執行的時候才看 STEALTH_HOLDS：stealth.js 和這個檔案互相 import，一開始還沒有值）
const EVIDENCE_HOLDS = { hslocker: EVIDENCE.locker, hsrack: EVIDENCE.rack, hsfile: EVIDENCE.records }; // 0.68 警察局
const holdKind = (k) => k === 'hsdrill' || k === 'hscase' || k === 'hsc4' || k === 'hsload' || k === 'hsfix' || Object.hasOwn(EVIDENCE_HOLDS, k) || Boolean(STEALTH_HOLDS[k]);

// ---------- 存檔、職業、帶進去的裝備 ----------

// 這一把槍任務給的子彈（穿甲彈；霰彈槍裝鹿彈，備用的一半鹿彈一半獨頭彈）
export function heistAmmo(id) {
  const cal = WEAPONS[id].caliber;
  if (cal === '12g') return defaultAmmo(cal, 1);
  return defaultAmmo(cal, HEIST.ammoTier) ?? defaultAmmo(cal, 1);
}

// 身上的槍要多少備用子彈：子彈的種類 → 上限（同口徑的兩把槍加在一起）
export function ammoNeeds(p) {
  const need = new Map();
  const add = (id, n) => need.set(id, (need.get(id) ?? 0) + n);
  [p.weapons?.[0], p.weapons?.[1]].forEach((w, slot) => {
    if (!w || !WEAPONS[w.id]) return;
    const d = WEAPONS[w.id];
    const [lo, hi] = slot === 0 ? HEIST.reserve.primary : HEIST.reserve.secondary;
    const n = Math.round(Math.max(lo, Math.min(hi, d.mag * HEIST.mags)) * (1 + (p.hsMods?.reserve ?? 0))); // 彈藥充足、彈藥專家
    if (d.caliber === '12g') {
      add(defaultAmmo('12g', 1), Math.ceil(n / 2));
      add(defaultAmmo('12g', 2), Math.floor(n / 2));
    } else add(heistAmmo(w.id), n);
  });
  return need;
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

function countOf(p, id) {
  return p.inv.reduce((s, it) => s + (it.id === id ? it.n : 0), 0);
}

// 補子彈：每一種補到 frac × 上限（不會超過上限，也不會變少）。回傳補了幾發
export function refillAmmo(world, p, frac = 1) {
  let added = 0;
  for (const [id, max] of ammoNeeds(p)) {
    const want = Math.min(max, countOf(p, id) + Math.ceil(max * frac)) - countOf(p, id);
    if (want <= 0) continue;
    const cap = ITEMS[id].stack ?? 1;
    let left = want;
    for (const it of p.inv) {
      if (it.id !== id || it.n >= cap || left <= 0) continue;
      const k = Math.min(cap - it.n, left);
      it.n += k;
      left -= k;
    }
    p.inv.push(...stacks(world, id, left));
    added += want;
  }
  return added;
}

// 0.71 身上有幾個這種投擲物
export function throwCount(p, id) {
  return (p.inv ?? []).filter((it) => it.id === id).reduce((s, it) => s + (it.n ?? 1), 0);
}
function addThrow(world, p, id, n) {
  const cap = ITEMS[id].stack ?? 1;
  for (const it of p.inv) {
    if (it.id !== id || it.n >= cap || n <= 0) continue;
    const k = Math.min(cap - it.n, n);
    it.n += k;
    n -= k;
  }
  if (n > 0) p.inv.push(...stacks(world, id, n));
}
// 0.71 補投擲物（喘息、彈藥包）：每一種補 n 個，最多補到帶進來的數量；回傳補了幾個
export function refillThrows(world, p, n = 1) {
  let added = 0;
  for (const [id, max] of Object.entries(p.hsThrowMax ?? {})) {
    const k = Math.min(n, max - throwCount(p, id));
    if (k <= 0) continue;
    addThrow(world, p, id, k);
    added += k;
  }
  return added;
}

// 帶進去的裝備（出發、被捕回來）：武器庫選的兩把槍（子彈任務給）、小刀、手榴彈、急救包。防彈衣不是物品：護甲條（armorMax）
export function heistKit(world, pick) {
  const k = cleanPick(pick);
  const m = skillMods(k.skills);
  const gun = (id) => {
    const g = makeItem(world, id);
    g.ammoId = heistAmmo(id);
    g.mag = WEAPONS[id].mag;
    return g;
  };
  const p = { weapons: [gun(k.primary), gun(k.secondary)], inv: [], hsMods: m };
  refillAmmo(world, p, 1);
  p.inv.push(...stacks(world, 'throw_frag', HEIST.grenades + (m.grenades ?? 0)), ...stacks(world, 'med_firstaid', HEIST.firstAid + (m.firstAid ?? 0)));
  if (k.throw) p.inv.push(...stacks(world, k.throw, THROW_KIT[k.throw])); // 0.71 投擲物欄
  return { weapons: p.weapons, melee: makeItem(world, 'melee_knife'), armor: null, helmet: null, backpack: null, inv: p.inv, secure: [] };
}

// 職業、護甲條（addPlayer、被捕回來的時候）
export function heistPlayer(p, pick) {
  const k = cleanPick(pick);
  const m = skillMods(k.skills);
  p.hsPick = k;
  p.hsMods = m; // 技能的效果（0.65）
  p.hsClass = k.cls;
  p.hsArmorCls = k.armor;
  p.hsArmorMax = Math.round(armorMax(k.armor, k.cls) * (1 + (m.armor ?? 0))); // 堅甲
  p.hsArmor = p.hsArmorMax;
  p.maxHp = PLAYER.hp + (m.hp ?? 0); // 鐵人
  p.hp = p.maxHp;
  p.hsDowns = 0;
  p.hsDownMax = HEIST.downs + (m.downs ?? 0); // 包紮
  p.hsSelfRev = m.selfRev ?? 0; // 不屈：自己爬起來幾次
  p.hsDepKind = CLASSES[k.cls].dep;
  p.hsThrowMax = { throw_frag: HEIST.grenades + (m.grenades ?? 0), ...(k.throw ? { [k.throw]: THROW_KIT[k.throw] } : {}) }; // 0.71：補投擲物最多補到帶的數量
  p.hsDepN = 1 + (m.deps ?? 0); // 多帶部署物
  p.hsBodyBags = STEALTH.bodyBags; // 0.75 屍袋
  p.hsDep = p.hsDepKind;
  p.reloadMul = 1 - (m.reload ?? 0); // 彈藥專家（combat.js 的換彈）
  p.hsSpread = 1 - (m.spread ?? 0); // 步槍專家（combat.js 的散佈）
  p.sprintMul = 1 + (m.sprint ?? 0); // 衝刺
  p.staminaMax = PLAYER.staminaMax * (1 + (k.armor <= 2 ? m.stamina ?? 0 : 0)); // 輕裝（1～2 級以下的防彈衣）
  p.stamina = p.staminaMax;
  p.hsBag = null;
  p.hsHold = null;
  p.hsHurtAt = -99;
  p.noHead = true; // 搶劫模式沒有爆頭（護甲條包住全身）
  p.hsMasked = false; // 0.66：一開始沒戴面具（M 戴上；警報響了大家都戴上）
  p.hsMaskT = 0;
  p.hsSeen = 0; // 被發現到幾成（畫面用）
  p.detectMul = 1 - (m.detect ?? 0); // 躲藏：保全、平民、監視器發現你比較慢（ai.js、stealth.js）
  p.canBleed = false;
  p.hsSpeed = speedOf(p, null);
  p.hsNoSprint = false;
  p.hsStats ??= newStats(); // 0.68 結算的統計（被抓回來不會歸零）
}

// 結算的統計（0.68，每個人）：k 打倒的警察、保全　s 其中特殊警察　b 搬上車幾袋　d 倒地幾次　c 被抓幾次　r 扶起隊友幾次　v 殺了幾個平民
export const STAT_KEYS = ['k', 's', 'b', 'd', 'c', 'r', 'v'];
const newStats = () => Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
const stat = (p, k) => {
  if (p?.kind === 'player' && p.hsStats) p.hsStats[k]++;
};

// 中途離開又回來的人（照名字記，最多 GONE_MAX 個）：倒地次數、用過的部署物照舊；被抓了才離開的，回來還是被抓（下一次喘息才回來）
const GONE_MAX = 32;
export function heistRejoin(world, p) {
  const g = world.hs.gone?.get(p.name);
  if (!g) return;
  world.hs.gone.delete(p.name);
  p.hsDowns = Math.min(g.downs, p.hsDownMax);
  p.hsDepN = Math.min(p.hsDepN, g.depLeft);
  if (p.hsDepN <= 0) p.hsDep = null;
  p.hsSentry = g.sentry && p.hsDep === 'sentry' ? { ...g.sentry } : null; // 0.72：收回來的砲塔照舊（不會變新的）
  p.hsSelfRev = Math.min(p.hsSelfRev, g.selfRev);
  p.hsBodyBags = Math.min(p.hsBodyBags ?? 0, g.bodyBags ?? STEALTH.bodyBags); // 0.75
  if (g.stats) p.hsStats = { ...g.stats }; // 0.68：結算的統計接著算
  if (g.caught) Object.assign(p, { hp: 0, dead: true, deathTime: world.time, deathAngle: p.angle });
}

// 離開這一局（world.js 的 removePlayer）：記下來（被抓了、倒地的時候離開算被抓：沒有「大家都上車」的 10%）
export function heistLeave(world, p) {
  const hs = world.hs;
  if (hs.over || p.result) return;
  hs.gone ??= new Map();
  hs.gone.delete(p.name);
  if (hs.gone.size >= GONE_MAX) hs.gone.delete(hs.gone.keys().next().value);
  const caught = Boolean(p.dead || p.downed);
  const stats = p.hsStats ? { ...p.hsStats } : null;
  if (stats && p.downed && !p.dead) stats.c++; // 倒地的時候離開算被抓（統計也算一次）
  hs.gone.set(p.name, { downs: p.hsDowns ?? 0, depLeft: p.hsDep ? p.hsDepN ?? 1 : 0, selfRev: p.hsSelfRev ?? 0, caught, stats, sentry: p.hsSentry ? { ...p.hsSentry } : null, bodyBags: p.hsBodyBags ?? 0 });
}

export function armorMax(cls, klass) {
  return Math.round((HEIST.armor[cls] ?? 0) * (klass === 'enforcer' ? HEIST.enforcer : 1));
}

// 技能的效果（0.65）：把學了的技能（cleanPick 檢查過的）加起來；不同技能的同一種效果相加
export function skillMods(skills) {
  const m = {};
  for (const [id, lv] of Object.entries(skills ?? {})) {
    const s = Object.hasOwn(SKILLS, id) ? SKILLS[id] : null;
    if (!s || (lv !== 1 && lv !== 2)) continue;
    for (const [k, v] of Object.entries(s.mods[lv - 1])) m[k] = (m[k] ?? 0) + v;
  }
  return m;
}

// 走路的速度倍率：防彈衣（4 級以上比較重；重裝：減輕）× 背著的袋子（搬運工：減輕）× 輕裝（1～2 級以下）
function speedOf(p, bag) {
  const m = p.hsMods ?? {};
  const g = GEAR[ARMOR_ITEM[p.hsArmorCls]]?.speedMul ?? 1;
  const armor = 1 - (1 - g) * (1 - Math.min(1, m.armorEase ?? 0));
  const carry = bag ? 1 - (1 - BAGS[bag.kind].speed) * (1 - Math.min(1, m.bagEase ?? 0)) : 1;
  const light = p.hsArmorCls <= 2 ? 1 + (m.lightSpeed ?? 0) : 1;
  return armor * carry * light;
}

const RIFLES = new Set(['rifle', 'lmg', 'sniper']);
// 開槍的時候多穿幾級甲（穿甲彈）：combat.js 的 fire
export function heistPen(e, def) {
  const m = e.hsMods;
  if (!m) return 0;
  return (m.penAll ?? 0) + (RIFLES.has(def.type) ? m.penRifle ?? 0 : 0);
}

// 玩家打警察的傷害倍率（combat.js 的 dealDamage）：霰彈槍、步槍、消音的槍、近戰、打重裝特警、身邊的戰術指揮
export function heistOut(world, src, target, def, info = {}) {
  const m = src.hsMods ?? {};
  let k = 1;
  if (info.melee) k += m.melee ?? 0;
  else if (def && def.damage !== undefined && !info.blast && !info.fire) {
    if (def.type === 'shotgun') k += m.dmgShotgun ?? 0;
    if (RIFLES.has(def.type)) k += m.dmgRifle ?? 0;
    if (def.noise <= QUIET_SHOT) k += m.dmgSup ?? 0;
  }
  if (target.type === 'heavy') k += m.vsHeavy ?? 0;
  let aura = 0;
  for (const q of world.players) if (!q.dead && q.hsMods?.aura && Math.hypot(q.x - src.x, q.y - src.y) <= 8) aura = Math.max(aura, q.hsMods.aura);
  return k + aura;
}

// 被扶起來（combat.js 的 revive）：扶的人有「搶救」：無敵幾秒、護甲回滿
export function heistRevived(world, t, by) {
  const m = by && by !== t ? by.hsMods ?? {} : {}; // 自己爬起來（不屈、急救包）不算
  if (by && by !== t) stat(by, 'r');
  t.hsHold = null;
  if (m.saveInvuln) t.hsInvuln = world.time + m.saveInvuln;
  if (m.saveArmor) t.hsArmor = t.hsArmorMax;
}

// 出生點：逃亡車旁邊（沒有人站著的）
export function heistSpawn(world) {
  const hs = world.hs;
  for (const s of hs.spawns) if (!world.players.some((q) => !q.dead && Math.hypot(q.x - s.x, q.y - s.y) < 0.9)) return { x: s.x, y: s.y };
  return { ...(hs.spawns[0] ?? world.spawn) };
}

// ---------- 開局 ----------

export function setupHeist(world, gen) {
  const L = HEIST_LAYOUTS[world.mapId];
  const h = gen.heist;
  const hs = {
    rng: new Rng((world.seed + 7373) >>> 0),
    phase: 'calm',
    timer: 0,
    wave: 0,
    alarm: false,
    minBags: L.minBags,
    times: { alarm: L.alarm, assault: L.assault, rest: L.rest },
    van: h.van,
    spawns: h.spawns,
    building: h.building,
    drills: h.drills.map((d, i) => ({ i, ...d, placed: false, done: false, jam: false, t: 0, need: drillTime(L, d.kind), jams: [], by: -1, safeBags: d.bags ?? (d.kind === 'safe' ? L.safeBags ?? [] : []) })), // 打開之後掉出來的袋子（保險櫃照地圖、運鈔車每台不一樣）
    lockers: (h.lockers ?? []).map((k, i) => ({ i, x: k.x, y: k.y, bag: k.bag })), // 0.68 警察局的證物櫃（裝什麼：照種子，加入的人也算得出來）
    fileKnown: false, // 檔案室的電腦查出關鍵證物在哪一櫃了
    startAt: world.time, // 結算：花了多久
    diff: 0, // 難度（0.67：DIFFS 的第幾個；setHeistDiff）
    hostages: 0, // 手上幾個人質、幾個人被抓（每一步數；畫面、喘息的時間用）
    custody: 0,
    card: h.card ? { x: h.card.x, y: h.card.y, taken: false } : null,
    hasCard: false,
    cases: h.cases.length,
    bags: [],
    bagSeq: 0,
    secured: Object.fromEntries(BAG_KINDS.map((k) => [k, 0])),
    deps: [],
    depSeq: 0,
    pickups: [],
    pickSeq: 0,
    spawnT: 0,
    huntT: 0,
    escapeT: 0,
    over: null,
    overAt: null,
  };
  world.hs = hs;
  world.coop = true; // 搶劫一定是合作（單人也是：測試、之後的機器人隊友）
  setupStealth(world, h); // 0.66 潛入：監視器、平民、呼叫器（stealth.js）
  for (const l of h.loot) addBag(world, l.kind, l.x, l.y);
}

// 一開始就在的人（world.js 生成完保全之後）：警察局值班的叫值班警察（畫成警察：renderer.js 的 lookOf）
export function heistNpcs(world) {
  if (!HEIST_LAYOUTS[world.mapId]?.officers) return;
  for (const e of world.entities) if (e.type === 'guard') e.name = '值班警察';
}

// 難度（0.67）：開始之前選（伺服器的房長在大廳、單人在搶劫準備）
export function setHeistDiff(world, d) {
  if (world.hs) world.hs.diff = cleanDiff(d);
}
export const diffOf = (hs) => DIFFS[cleanDiff(hs?.diff)];

// 鑽幾秒：保險櫃有自己的時間就用（公司大樓：伺服器 90 秒、保險櫃 45 秒）
const drillTime = (L, kind) => (kind === 'safe' && L.drill.safe ? L.drill.safe : L.drill.time);

export function addBag(world, kind, x, y, carrier = null) {
  const hs = world.hs;
  const b = { id: ++hs.bagSeq, kind, x, y, carrier, by: carrier ?? -1, fly: 0, vx: 0, vy: 0 }; // by：最後背著的人（結算）
  hs.bags.push(b);
  return b;
}

// 拿到一袋（珠寶櫃、架子、證物櫃、槍械架）：手上沒有袋子就直接背起來
export function giveBag(world, p, kind) {
  const b = addBag(world, kind, p.x, p.y);
  if (p.hsBag === null) {
    b.carrier = p.id;
    b.by = p.id;
    p.hsBag = b.id;
  }
  return b;
}

// 搬上車的總價值、袋數
export function securedValue(hs) {
  return BAG_KINDS.reduce((s, k) => s + (hs.secured[k] ?? 0) * BAGS[k].value, 0);
}
export function securedCount(hs) {
  return BAG_KINDS.reduce((s, k) => s + (hs.secured[k] ?? 0), 0);
}
export function canEscape(hs) {
  return securedCount(hs) >= hs.minBags;
}
export function inZone(hs, x, y) {
  const z = hs.van.zone;
  return x >= z.x0 && x < z.x1 && y >= z.y0 && y < z.y1;
}

// ---------- 每一步 ----------

export function updateHeistMode(world, dt, ev0) {
  const hs = world.hs;
  if (hs.over) return;
  stealthTick(world, dt, ev0); // 0.66 潛入：面具、監視器、平民、呼叫器、屍體、槍聲（警報）
  hs.hostages = hs.alarm ? world.entities.filter((e) => e.civ && !e.dead && e.civState === 'tied').length : 0; // 0.67 人質
  hs.custody = world.players.filter((p) => p.dead && !p.result).length;
  for (const p of world.players) playerTick(world, p, dt);
  policeDeaths(world, ev0); // 0.68：放在玩家之後（衝撞撞死的也算到；亂數的順序和以前一樣：玩家這一段不用 hs.rng）
  updateBags(world, dt);
  updateDrills(world, dt);
  updateDeps(world, dt);
  updatePickups(world, dt);
  cleanup(world);
  if (!world.players.length) return;
  if (world.players.every((p) => p.dead)) return heistFinish(world, false);
  phaseTick(world, dt);
  huntTick(world, dt);
  pushTick(world, dt);
  tauntTick(world, dt);
  escapeTick(world, dt);
}

// 警報響了（why：為什麼，stealth.js 的 ALARM_WHY）：警察幾秒後到、保全開始找人、大家都戴上面具
export function soundAlarm(world, why = '') {
  const hs = world.hs;
  if (hs.alarm) return;
  hs.alarm = true;
  hs.why = why;
  hs.phase = 'arrive';
  hs.timer = alarmTime(hs);
  const solo = world.players.filter((p) => !p.result);
  if (solo.length === 1 && HEIST.soloAid > 0) { // 1.49.0 試玩：一個人搶多給急救包
    solo[0].inv.push(...stacks(world, 'med_firstaid', HEIST.soloAid));
    world.events.push({ type: 'notice', id: solo[0].id, text: `一個人搶：多給 ${HEIST.soloAid} 個急救包` });
  }
  for (const e of world.entities) {
    if (e.type !== 'guard' || e.dead || e.tied) continue; // 0.75 綁起來的保全：一直綁著
    Object.assign(e, { police: true, huntUntil: 1e9, guard: false, route: null, escort: null, grab: null }); // 0.74：不巡邏了
    if (e.state === 'escort') e.state = 'idle';
  }
  for (const p of world.players) Object.assign(p, { hsMasked: true, hsMaskT: 0 });
  hs.pagers = [];
  world.events.push({ type: 'hsAlarm', why: Math.max(0, ALARM_WHY.indexOf(why)) });
}

// 1.49.0 試玩：警報響了警察幾秒到（照難度：超殺快一倍）
export function alarmTime(hs) {
  return Math.round(hs.times.alarm * (DIFFS[cleanDiff(hs.diff)].alarm ?? 1));
}

// 突擊、喘息輪流
function phaseTick(world, dt) {
  const hs = world.hs;
  if (hs.phase === 'calm') return;
  hs.timer -= dt;
  if (hs.phase === 'assault') spawnTick(world, dt);
  if (hs.timer > 0) return;
  if (hs.phase === 'arrive' || hs.phase === 'break') {
    hs.phase = 'assault';
    hs.wave++;
    hs.timer = hs.times.assault;
    hs.spawnT = 0;
    hs.pushAt = world.time; // 0.71：推進從這一波開始算
    hs.pushLv = 0;
    placeSnipers(world);
  } else if (hs.phase === 'assault') {
    hs.phase = 'break';
    hs.survived = (hs.survived ?? 0) + 1; // 撐過幾波（經驗值）
    hs.timer = hs.times.rest + Math.min(HOSTAGE.max, hs.hostages * HOSTAGE.bonus); // 0.67：手上的人質讓喘息久一點
    for (const p of world.players) if (p.dead && !p.result) backFromCustody(world, p);
    for (const p of world.players) { // 0.71：喘息的時候投擲物每一種補 1 個
      if (p.dead || p.result || !refillThrows(world, p, 1)) continue;
      world.events.push({ type: 'notice', id: p.id, text: '喘息：投擲物補了一些' });
    }
  }
  world.events.push({ type: 'hsPhase', phase: HS_PHASES.indexOf(hs.phase), wave: hs.wave });
}

const at = (list, w) => list[Math.max(0, Math.min(list.length - 1, w - 1))];
export function policeCap(wave, n, diff = 0) {
  return Math.min(POLICE.maxAlive, Math.round(at(POLICE.cap, wave) * (0.4 + 0.2 * Math.max(1, n)) * DIFFS[cleanDiff(diff)].cap));
}
function policeAlive(world) {
  let n = 0;
  for (const e of world.entities) if (e.police && !e.dead && !e.sniper) n++;
  return n;
}

function spawnTick(world, dt) {
  const hs = world.hs;
  hs.spawnT -= dt;
  if (hs.spawnT > 0) return;
  hs.spawnT = at(POLICE.every, hs.wave) * diffOf(hs).every;
  const n = world.players.filter((p) => !p.result).length;
  if (policeAlive(world) >= policeCap(hs.wave, n, hs.diff)) return;
  const mix = { ...at(POLICE.mix, hs.wave), ...specialMix(world) };
  let r = hs.rng.float() * Object.values(mix).reduce((s, w) => s + w, 0);
  const type = Object.keys(mix).find((k) => (r -= mix[k]) < 0) ?? 'cop';
  const entry = pickEntry(world, HEIST_LAYOUTS[world.mapId].police);
  if (entry) addCop(world, type, entry.x + hs.rng.range(-0.3, 0.3), entry.y + hs.rng.range(-0.3, 0.3));
}

// 這一波可以來的特殊警察（0.67）和權重：到了那一波（難度高的早幾波）、場上還沒滿
export function specialMix(world) {
  const hs = world.hs;
  const D = diffOf(hs);
  const out = {};
  for (const [type, s] of Object.entries(SPECIALS)) {
    if (hs.wave < Math.max(1, s.from - D.spec)) continue;
    const alive = world.entities.filter((e) => e.type === type && !e.dead).length;
    if (alive < s.max + (D.spec >= 2 ? 1 : 0)) out[type] = s.w;
  }
  return out;
}

// 警察進來的地方：離每個人都夠遠的入口隨機挑一個（都太近就挑最遠的）
function pickEntry(world, list) {
  const live = world.players.filter((p) => !p.dead && !p.result);
  const far = (e) => (live.length ? Math.min(...live.map((p) => Math.hypot(p.x - e[0], p.y - e[1]))) : Infinity);
  const ok = list.filter((e) => far(e) >= POLICE.far && !world.map.isSolid(Math.floor(e[0]), Math.floor(e[1])));
  const pool = ok.length ? ok : [list.reduce((a, b) => (far(b) > far(a) ? b : a))];
  const e = pool[world.hs.rng.int(0, pool.length - 1)];
  return e ? { x: e[0], y: e[1] } : null;
}

function addCop(world, type, x, y) {
  const e = spawnEnemy(world, type, x, y, 0);
  if (!e) return null;
  Object.assign(e, { police: true, huntUntil: 1e9, carry: [], noLoot: true });
  const mul = diffOf(world.hs).hp * (ENEMIES[type]?.special ? 1 : HEIST.copHp); // 難度：警察的生命；0.69：一般警察都少一點（特殊警察不變）
  if (mul !== 1) e.hp = e.maxHp = Math.round(e.maxHp * mul);
  if (!e.sniper) hunt(world, e);
  return e;
}

// 狙擊手：這一波要有幾個（站在大街的兩頭）
function placeSnipers(world) {
  const spots = HEIST_LAYOUTS[world.mapId].snipers;
  const want = Math.min(at(POLICE.snipers, world.hs.wave), spots.length);
  for (let i = 0; i < want; i++) {
    if (world.entities.some((e) => e.type === 'hsniper' && !e.dead && e.hsSpot === i)) continue; // 這個位置還有人：補空著的
    const e = addCop(world, 'hsniper', spots[i][0], spots[i][1]);
    if (e) e.hsSpot = i;
  }
}

// 沒在交戰的警察：去最近的玩家那裡（每隔幾秒重新找一次；看到了就照平常打）
function huntTick(world, dt) {
  const hs = world.hs;
  hs.huntT -= dt;
  if (hs.huntT > 0) return;
  hs.huntT = POLICE.hunt;
  for (const e of world.entities) if (e.police && !e.dead && !e.sniper && e.state !== 'combat' && e.cloak?.phase !== 'flee' && !e.tase) hunt(world, e); // 隱形人踢完在跑開、電擊特警在電人：不要叫他去找人
}

function hunt(world, e) {
  let best = null;
  let bd = Infinity;
  for (const p of world.players) {
    if (p.dead || p.result || p.downed) continue;
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (!best) return;
  e.targetId = best.id;
  if (e.state === 'hold' && e.holdFor && Math.hypot(best.x - e.holdFor.x, best.y - e.holdFor.y) < PUSH.drift) return; // 0.71 架槍：你沒走遠就繼續架著
  const r = world.hs.rng;
  setGoal(e, best.x + r.range(-2, 2), best.y + r.range(-2, 2), 'chase', true);
}

// 0.71 推進：全場的警察 wait 秒都沒看到人（ai.js 交火時記 hs.seenAt），挑一部分一般警察推進（特殊警察本來就一直衝）。
// 推進之間看到過人，比例從頭算；一直沒人出來，下一次推得更多
function pushTick(world, dt) {
  const hs = world.hs;
  if (hs.phase !== 'assault') return;
  const wait = PUSH.wait[Math.min(PUSH.wait.length - 1, cleanDiff(hs.diff))];
  const last = Math.max(hs.seenAt ?? -1e9, hs.pushAt ?? -1e9);
  if (world.time - last < wait) return;
  if ((hs.seenAt ?? -1e9) > (hs.pushAt ?? -1e9)) hs.pushLv = 0;
  hs.pushAt = world.time;
  const live = world.players.filter((p) => !p.dead && !p.result);
  if (!live.length) return;
  const near = (e) => Math.min(...live.map((p) => Math.hypot(p.x - e.x, p.y - e.y)));
  const pool = world.entities.filter((e) => e.police && !e.dead && !e.frozen && !e.hsSpec && !e.sniper && !(e.hsPush > world.time)); // frozen：測試叫出來站著不動的
  if (!pool.length) return;
  const rank = { heavy: 0, swat: 1 };
  pool.sort((a, b) => (rank[a.type] ?? 2) - (rank[b.type] ?? 2) || near(a) - near(b));
  const share = PUSH.share[Math.min(hs.pushLv ?? 0, PUSH.share.length - 1)];
  hs.pushLv = (hs.pushLv ?? 0) + 1;
  const group = pool.slice(0, Math.max(1, Math.ceil(pool.length * share)));
  let flash = false;
  group.forEach((e, i) => {
    if (startPush(world, e, live, i === 0)) flash = true;
  });
  if (flash) for (const e of group) { // 丟了閃光彈：大家站著等它爆了再衝（不要閃到自己）
    e.pushGo = world.time + PUSH.flashWait;
    Object.assign(e, { state: 'hold', holdAt: { x: e.holdFor?.x ?? e.x, y: e.holdFor?.y ?? e.y }, goal: null, path: null });
  }
}

function startPush(world, e, live, lead) {
  let p = live[0];
  for (const q of live) if (Math.hypot(q.x - e.x, q.y - e.y) < Math.hypot(p.x - e.x, p.y - e.y)) p = q;
  e.hsPush = world.time + PUSH.commit;
  if (lead) say(world, e, 'push');
  const threw = carriesThrow(e, 'flash') && pickThrow(world, e, p.x, p.y, ['flash']) && throwNade(world, e, p.x, p.y, 'flash'); // 先丟閃光彈
  setGoal(e, p.x, p.y, 'chase', true);
  e.holdFor = { x: p.x, y: p.y };
  e.targetId = p.id;
  return Boolean(threw);
}

// 0.71 架槍的時候喊話：每隔幾秒，離你們不遠的其中一個
function tauntTick(world, dt) {
  const hs = world.hs;
  hs.tauntT = (hs.tauntT ?? 0) - dt;
  if (hs.tauntT > 0 || !hs.alarm) return;
  hs.tauntT = world.rng.range(PUSH.taunt[0], PUSH.taunt[1]);
  const live = world.players.filter((p) => !p.dead && !p.result);
  const who = world.entities.filter((e) => e.state === 'hold' && !e.dead && live.some((p) => Math.hypot(p.x - e.x, p.y - e.y) < 25));
  if (who.length) say(world, who[Math.floor(world.rng.float() * who.length)], 'taunt');
}

// 警察死了：有機會掉一盒子彈。結算的統計（0.68）：誰打倒的（砲塔算放的人）、殺了平民、玩家被抓
function policeDeaths(world, ev0) {
  const hs = world.hs;
  for (let i = Math.max(0, ev0); i < world.events.length; i++) {
    const ev = world.events[i];
    if (ev.type !== 'death') continue;
    const e = world.byId.get(ev.id);
    if (!e) continue;
    if (e.kind === 'player') {
      stat(e, 'c');
      continue;
    }
    const by = world.byId.get(ev.by);
    if (e.civ) stat(by, 'v');
    else if (e.kind === 'npc') {
      stat(by, 'k');
      if (ENEMIES[e.type]?.special) stat(by, 's');
    }
    if (e.police && carriesThrow(e, 'flash')) hs.pickups.push({ id: ++hs.pickSeq, x: e.x + 0.35, y: e.y, t: HEIST.pickupLife, item: 'throw_flash' }); // 0.71：還沒丟出去的閃光彈
    if (!e.police || hs.rng.float() >= HEIST.pickup) continue;
    hs.pickups.push({ id: ++hs.pickSeq, x: e.x, y: e.y, t: HEIST.pickupLife });
  }
}

// 屍體留一陣子就拿掉（太多的話先拿掉最舊的）
function cleanup(world) {
  const dead = world.entities.filter((e) => e.kind === 'npc' && e.dead && (world.hs.alarm || e.police)); // 警報響之前的保全、平民的屍體留著（被看到警報就響）
  const cut = dead.length > HEIST.maxBodies ? dead.length - HEIST.maxBodies : 0;
  const gone = new Set(dead.filter((e, i) => i < cut || world.time - (e.deathTime ?? 0) > HEIST.bodies));
  if (!gone.size) return;
  world.entities = world.entities.filter((e) => !gone.has(e));
  for (const e of gone) world.byId.delete(e.id);
}

// ---------- 玩家 ----------

function playerTick(world, p, dt) {
  if (p.dead || p.result) {
    if (p.hsBag !== null && p.hsBag !== undefined) dropBag(world, p);
    return;
  }
  if (p.downed && p.hsBag !== null) dropBag(world, p);
  // 護甲：幾秒沒被打到就回滿
  if (!p.downed && p.hsArmor < p.hsArmorMax && world.time - (p.hsHurtAt ?? -99) >= HEIST.regenDelay - (p.hsMods?.regen ?? 0)) { // 幻影：早一點開始回
    p.hsArmor = Math.min(p.hsArmorMax, p.hsArmor + (p.hsArmorMax / HEIST.regenTime) * dt);
  }
  const bag = p.hsBag !== null ? world.hs.bags.find((b) => b.id === p.hsBag) : null;
  if (p.hsBag !== null && !bag) p.hsBag = null;
  p.hsSpeed = speedOf(p, bag);
  p.hsNoSprint = Boolean(bag && !BAGS[bag.kind].sprint && !p.hsMods?.bagSprint); // 搬運工精通：背金條也能跑
  if (p.sprinting && p.hsMods?.shove) shove(world, p);
  // 背著袋子走到車旁邊：搬上車
  if (bag && inZone(world.hs, p.x, p.y)) secure(world, bag, p);
}

// 衝撞（執法者的技能）：跑步撞到警察，把他撞暈（同一個人 2 秒內只撞一次）
const SHOVE = { reach: 0.85, again: 2 };
function shove(world, p) {
  for (const e of world.entities) {
    if (!e.police || e.dead || world.time - (e.hsShoveAt ?? -99) < SHOVE.again) continue;
    if (Math.hypot(e.x - p.x, e.y - p.y) > (e.radius ?? 0.3) + p.radius + SHOVE.reach - 0.6) continue;
    e.hsShoveAt = world.time;
    e.blindT = Math.max(e.blindT ?? 0, p.hsMods.shove);
    world.events.push({ type: 'stun', id: e.id, x: e.x, y: e.y });
    if (p.hsMods.shoveDmg) dealDamage(world, e, p.hsMods.shoveDmg, p, MELEE.melee_knife, { raw: true, bleed: 0 }); // raw：不吃技能的加成
  }
}

// 被打到（combat.js 的 dealDamage）：倒地的人打不到、隊友打不到、幽靈有機會閃過；護甲條先吃掉。回傳剩下要扣的血（null：這一下沒事）
export function heistAbsorb(world, t, d, source, info = {}) {
  if (t.downed || (t.hsInvuln ?? 0) > world.time) return null; // 倒地的人、剛被扶起來的（搶救）打不到
  if (source && source.kind === 'player' && source.id !== t.id) return null;
  const m = t.hsMods ?? {};
  const dodge = (t.hsClass === 'ghost' ? HEIST.dodge : 0) + (m.dodge ?? 0) + (t.sprinting ? m.runDodge ?? 0 : 0); // 幽靈、靈巧、閃身
  if (dodge > 0 && !info.blast && !info.fire && !info.melee && world.rng.float() < dodge) {
    world.events.push({ type: 'hsDodge', id: t.id, x: t.x, y: t.y });
    return null;
  }
  if (source && source.kind === 'npc') d *= diffOf(world.hs).copDmg; // 難度
  t.hsHurtAt = world.time;
  if (t.hsArmor > 0) {
    const a = Math.min(t.hsArmor, d);
    t.hsArmor -= a;
    d -= a;
    if (t.hsArmor <= 0) {
      d *= 1 - Math.min(1, m.overflow ?? 0); // 鋼鐵意志：護甲打光的那一下，多出來的傷害少扣（精通：不扣）
      world.events.push({ type: 'armorBreak', id: t.id, head: false, x: t.x, y: t.y });
    }
  }
  return d;
}

// 倒地（combat.js）：倒地次數 +1、護甲歸零
export function heistDowned(world, t) {
  t.hsDowns = (t.hsDowns ?? 0) + 1;
  stat(t, 'd');
  t.hsArmor = 0;
  if (t.downed) {
    t.downed.t += t.hsMods?.downTime ?? 0; // 堅定
    t.downed.at = world.time;
  }
  t.hsHold = null; // 按住 E 的進度（鑽頭、珠寶櫃）重來
  t.hsTased = null; // 倒地了：電擊放開（0.67）
}

// 倒地的時候沒有隊友站著（單人、大家都倒了）：H 用急救包自己爬起來
const SELF_UP = 3; // 不屈：倒地幾秒後才能自己爬起來
export function heistSelfRevive(world, p, helper) {
  if (!p.downed) return false;
  if (p.hsSelfRev > 0) {
    if (world.time - (p.downed.at ?? world.time) < SELF_UP) {
      world.events.push({ type: 'notice', id: p.id, text: `倒地 ${SELF_UP} 秒後才能自己爬起來` });
      return false;
    }
    p.hsSelfRev--;
    revive(world, p, p);
    return true;
  }
  if (helper) return false;
  const kit = p.inv.find((it) => it.id === 'med_firstaid');
  if (!kit) {
    world.events.push({ type: 'notice', id: p.id, text: '沒有急救包了' });
    return false;
  }
  if (--kit.n <= 0) p.inv.splice(p.inv.indexOf(kit), 1);
  revive(world, p, p);
  return true;
}

// 被捕的人回來（喘息的時候）：活著站著的隊友旁邊，裝備、護甲、倒地次數重來
// 交換人質（0.67）：用一個綁著的平民換一個被抓的隊友（馬上回來，在換的人旁邊；人質放走）
export function tradeHostage(world, p, e) {
  const q = world.players.find((x) => x.dead && !x.result);
  if (!q || !world.hs.alarm || !e || e.dead || !e.civ || e.civState !== 'tied') return false;
  world.entities = world.entities.filter((x) => x !== e);
  world.byId.delete(e.id);
  backFromCustody(world, q, p);
  world.events.push({ type: 'hsTrade', id: p.id, who: q.id, x: e.x, y: e.y });
  return true;
}

function backFromCustody(world, p, near = null) {
  const mate = near && !near.dead && !near.result && !near.downed ? near : world.players.find((q) => q !== p && !q.dead && !q.result && !q.downed);
  const spot = (mate && nearSpot(world, mate)) ?? heistSpawn(world);
  const kit = heistKit(world, p.hsPick);
  const selfRev = p.hsSelfRev ?? 0; // 不屈：一局幾次（回來不會補）
  Object.assign(p, kit, {
    dead: false, hp: p.maxHp, downed: null, lastStand: null, x: spot.x, y: spot.y, px: spot.x, py: spot.y, slot: 0, reloadT: 0, fireCd: 0.5, swing: null,
    gibbed: false, recentDmg: 0, using: null, regen: null, burn: null, blind: null, looting: null, reviving: null, bleeding: false, fracture: null,
    stamina: p.staminaMax, exhausted: false, crouching: false, sprinting: false, vx: 0, vy: 0, hsTased: null,
  });
  heistPlayer(p, p.hsPick);
  p.hsDep = null; // 部署物不會再給
  p.hsDepN = 0;
  p.hsMasked = true; // 警報已經響了
  p.hsSelfRev = Math.min(p.hsSelfRev, selfRev);
  world.events.push({ type: 'hsBack', id: p.id, x: spot.x, y: spot.y });
}

function nearSpot(world, mate) {
  for (let r = 1; r <= 3; r++) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const x = mate.x + Math.cos(a) * r;
      const y = mate.y + Math.sin(a) * r;
      if (!world.map.isSolid(Math.floor(x), Math.floor(y)) && lineClear(world.map, REACH_BLOCK, mate.x, mate.y, x, y)) return { x, y };
    }
  }
  return null;
}

// ---------- 贓款袋 ----------

function updateBags(world, dt) {
  const hs = world.hs;
  for (const b of hs.bags.slice()) {
    if (b.carrier !== null) {
      const c = world.byId.get(b.carrier);
      if (!c || c.dead || c.downed || c.result || c.hsBag !== b.id) {
        b.carrier = null;
        if (c && c.hsBag === b.id) c.hsBag = null;
      } else {
        b.x = c.x;
        b.y = c.y;
      }
      continue;
    }
    if (b.fly > 0) flyBag(world, b, dt);
    if (b.fly <= 0 && inZone(hs, b.x, b.y)) secure(world, b, null);
  }
}

// 丟出去的袋子：直直飛，矮的東西（櫃台、沙包）飛得過去，牆、車擋住就停下來；不會停在擋路的格子上
function flyBag(world, b, dt) {
  const map = world.map;
  let left = Math.min(b.fly, BAG_FLY * dt);
  b.fly -= left;
  while (left > 0) {
    const s = Math.min(0.2, left);
    left -= s;
    const nx = b.x + b.vx * s;
    const ny = b.y + b.vy * s;
    const blk = map.inBounds(nx, ny) ? map.getBlock(Math.floor(nx), Math.floor(ny)) : B.WALL;
    if (SOLID[blk] && !LOW.has(blk)) {
      b.fly = 0;
      break;
    }
    b.x = nx;
    b.y = ny;
    if (!SOLID[blk]) {
      b.lx = nx; // 最後一個沒有擋路的位置（停在櫃台上面的話退回這裡）
      b.ly = ny;
    }
  }
  if (b.fly <= 0 && map.isSolid(Math.floor(b.x), Math.floor(b.y))) {
    b.x = b.lx ?? b.x;
    b.y = b.ly ?? b.y;
  }
}

function secure(world, b, p) {
  const hs = world.hs;
  if (b.kind === 'body') return hideBody(world, b, p); // 0.75 屍袋：藏進逃亡車（不算錢）
  hs.bags.splice(hs.bags.indexOf(b), 1);
  hs.secured[b.kind] = (hs.secured[b.kind] ?? 0) + 1;
  stat(p ?? world.byId.get(b.by), 'b'); // 結算：背上車的、最後丟的人
  if (p) p.hsBag = null;
  world.events.push({ type: 'hsSecure', id: p ? p.id : -1, kind: b.kind, n: securedCount(hs), x: hs.van.x + 1.5, y: hs.van.y + 1 });
}

export function pickBag(world, p, id) {
  if (p.hsBag !== null) return false;
  const b = world.hs.bags.find((q) => q.id === id && q.carrier === null);
  if (!b || Math.hypot(b.x - p.x, b.y - p.y) > BAG_REACH + 0.2) return false;
  b.carrier = p.id;
  b.by = p.id;
  b.fly = 0;
  p.hsBag = b.id;
  world.events.push({ type: 'hsBag', id: p.id, kind: b.kind });
  return true;
}

function dropBag(world, p) {
  const b = world.hs.bags.find((q) => q.id === p.hsBag);
  p.hsBag = null;
  if (!b) return;
  b.carrier = null;
  b.x = p.x;
  b.y = p.y;
  b.fly = 0;
}

// G：背著袋子的時候丟袋子（往滑鼠的方向，最遠 throw 格）
export function throwBag(world, p, aimX, aimY) {
  const b = world.hs.bags.find((q) => q.id === p.hsBag);
  if (!b) return false;
  const a = Number.isFinite(aimX) && Number.isFinite(aimY) ? Math.atan2(aimY - p.y, aimX - p.x) : p.angle;
  const far = BAGS[b.kind].throw * (1 + (p.hsMods?.throw ?? 0)); // 臂力
  const want = Number.isFinite(aimX) && Number.isFinite(aimY) ? Math.hypot(aimX - p.x, aimY - p.y) : far;
  p.hsBag = null;
  Object.assign(b, { carrier: null, by: p.id, x: p.x, y: p.y, vx: Math.cos(a), vy: Math.sin(a), fly: Math.max(0.5, Math.min(far, want)), lx: p.x, ly: p.y }); // by：丟上車算丟的人（結算）
  world.events.push({ type: 'hsThrow', id: p.id, x: p.x, y: p.y });
  return true;
}

// ---------- 鑽頭、珠寶櫃、門禁卡 ----------

function updateDrills(world, dt) {
  for (const d of world.hs.drills) {
    if (d.jam && d.autoFix > 0 && world.time - d.jamAt >= d.autoFix) {
      d.jam = false;
      world.events.push({ type: 'hsFix', id: -1, x: d.x, y: d.y });
    }
    if (!d.placed || d.done || d.jam) continue;
    d.t += dt;
    d.noiseT = (d.noiseT ?? 0) - dt;
    if (d.noiseT <= 0 && d.kind !== 'hack') { // 駭客程式（公司大樓）很安靜
      d.noiseT = 1;
      emitNoise(world, d.x, d.y, DRILL.noise, 'generator', -1);
    }
    if (d.jams.length && d.t >= d.jams[0]) {
      d.jams.shift();
      d.jam = true;
      d.jamAt = world.time;
      world.events.push({ type: 'hsJam', x: d.x, y: d.y });
      continue;
    }
    if (d.t >= d.need) openDrilled(world, d);
  }
}

function placeDrill(world, d, p) {
  const L = HEIST_LAYOUTS[world.mapId];
  const r = world.hs.rng;
  d.placed = true;
  d.by = p.id;
  d.t = 0;
  const m = p.hsMods ?? {};
  d.need = drillTime(L, d.kind) / (p.hsClass === 'technician' ? HEIST.drill : 1) / (1 + (m.drill ?? 0)); // 技術員、鑽頭改裝（駭客程式也算）
  d.jams = Array.from({ length: Math.max(0, r.int(L.drill.jams[0], L.drill.jams[1]) - (m.jamLess ?? 0)) }, () => r.range(0.12, 0.88) * d.need).sort((a, b) => a - b); // 自動修復：少卡幾次
  d.autoFix = m.autoFix ?? 0; // 自動修復精通：卡住幾秒後自己修好
  world.events.push({ type: 'hsDrill', id: p.id, x: d.x, y: d.y });
}

function openDrilled(world, d) {
  d.done = true;
  d.jam = false;
  if (d.kind === 'vault' || d.kind === 'hack') for (const t of d.tiles) world.map.setBlock(t.x, t.y, B.NONE);
  else {
    for (const t of d.tiles) world.map.setBlock(t.x, t.y, d.kind === 'truck' ? B.TRUCKDOOR_OPEN : B.HSAFE_OPEN);
    // 掉出來的袋子排在前面（保險櫃左右排、運鈔車的後門上下排）
    const along = d.side?.[0] ? [0, 1] : [1, 0];
    d.safeBags.forEach((k, i) => {
      const o = (i - (d.safeBags.length - 1) / 2) * 0.55;
      addBag(world, k, d.x + along[0] * o, d.y + along[1] * o);
    });
  }
  world.events.push({ type: 'hsOpen', x: d.x, y: d.y, kind: DRILL_KINDS.indexOf(d.kind) });
}
export const DRILL_KINDS = ['vault', 'safe', 'hack', 'truck'];

function smashCase(world, p, x, y) {
  if (world.map.getBlock(x, y) !== B.DISPLAY) return;
  world.map.setBlock(x, y, B.DISPLAY_BROKEN);
  emitNoise(world, x + 0.5, y + 0.5, STEALTH.smash, 'impact', p.id); // 打破玻璃：聽到的人會來看、平民會跑（0.66 起不會直接響警報）
  giveBag(world, p, 'jewel');
  world.events.push({ type: 'hsSmash', id: p.id, x: x + 0.5, y: y + 0.5 });
}

// ---------- 警察局（0.68）：證物櫃、槍械架、檔案室的電腦 ----------

export const lockerAt = (hs, x, y) => hs.lockers?.find((k) => k.x === x && k.y === y) ?? null;
// 關鍵證物還在櫃子裡（還沒打開）
export const fileLocker = (world) => world.hs.lockers?.find((k) => k.bag === 'file' && world.map.getBlock(k.x, k.y) === B.LOCKER) ?? null;

function openLocker(world, p, x, y) {
  const k = lockerAt(world.hs, x, y);
  if (!k || world.map.getBlock(x, y) !== B.LOCKER) return;
  world.map.setBlock(x, y, B.LOCKER_OPEN);
  emitNoise(world, x + 0.5, y + 0.5, EVIDENCE.noise, 'search', p.id);
  if (k.bag) giveBag(world, p, k.bag);
  world.events.push({ type: 'hsLocker', id: p.id, kind: k.bag ? BAG_KINDS.indexOf(k.bag) + 1 : 0, x: x + 0.5, y: y + 0.5 });
}

function takeRack(world, p, x, y) {
  if (world.map.getBlock(x, y) !== B.GUNRACK) return;
  world.map.setBlock(x, y, B.GUNRACK_EMPTY);
  emitNoise(world, x + 0.5, y + 0.5, EVIDENCE.noise, 'search', p.id);
  giveBag(world, p, 'guns');
  world.events.push({ type: 'hsBag', id: p.id, kind: 'guns' });
}

function readRecords(world, p) {
  const hs = world.hs;
  if (hs.fileKnown || !fileLocker(world)) return;
  hs.fileKnown = true;
  world.events.push({ type: 'hsFile', id: p.id });
}

// 炸藥專家：炸開門禁門（很大聲，警報會響）
function blowDoor(world, p, x, y) {
  if (world.map.getBlock(x, y) !== B.CARDDOOR) return;
  world.map.setBlock(x, y, B.DOOR_OPEN);
  emitNoise(world, x + 0.5, y + 0.5, 60, 'explosion', p.id);
  world.hs.doorOpen = true;
  soundAlarm(world, 'boom');
  world.events.push({ type: 'explode', x: x + 0.5, y: y + 0.5, radius: 1.5 }, { type: 'hsCardDoor', id: p.id, x: x + 0.5, y: y + 0.5 });
}

// ---------- 互動（E）----------

// 面前可以互動的東西（containers.js 的 findInteractable 一起比遠近）：{ ...目標, cx, cy 位置, tx, ty 格子（沒有就是 -9999）, range }
export function heistTargets(world, p) {
  const hs = world.hs;
  const out = [];
  if (!hs || (!p.hsMasked && !hs.alarm)) return out; // 沒戴面具：搶劫的東西都不能碰
  if (p.hsBag === null) {
    for (const b of hs.bags) {
      if (b.carrier !== null || b.fly > 0) continue;
      out.push({ kind: 'hsbag', id: b.id, bag: b.kind, x: b.x - 0.5, y: b.y - 0.5, cx: b.x, cy: b.y, tx: -9999, ty: -9999, range: BAG_REACH });
    }
  }
  if (hs.card && !hs.card.taken) out.push({ kind: 'hscard', x: hs.card.x - 0.5, y: hs.card.y - 0.5, cx: hs.card.x, cy: hs.card.y, tx: -9999, ty: -9999, range: 1.4 });
  stealthTargets(world, p, out); // 0.66 潛入：綁平民、問密碼、回呼叫器、保全室的電腦、架子、金庫密碼
  for (const d of hs.drills) {
    if (d.done || (d.placed && !d.jam)) continue;
    if ((d.kind === 'vault' || d.kind === 'hack') && hs.code && !d.placed) continue; // 知道密碼了：輸入密碼（不用鑽、不用駭）
    out.push({ kind: 'hsdrill', i: d.i, drill: d.kind, state: d.jam ? 'fix' : 'place', x: d.x - 0.5, y: d.y - 0.5, cx: d.x, cy: d.y, tx: -9999, ty: -9999, range: 1.6 });
  }
  for (const k of hs.deps) {
    if (k.kind === 'sentry') { // 0.72 砲塔：壞了修、子彈不滿可以補
      if (k.broken) out.push({ kind: 'hsfix', id: k.id, x: k.x - 0.5, y: k.y - 0.5, cx: k.x, cy: k.y, tx: -9999, ty: -9999, range: 1.5, bias: 0.4 });
      else if (k.ammo < k.max) out.push({ kind: 'hsload', id: k.id, ammo: k.ammo, max: k.max, x: k.x - 0.5, y: k.y - 0.5, cx: k.x, cy: k.y, tx: -9999, ty: -9999, range: 1.5, bias: 0.4 });
      continue;
    }
    if (k.kind !== 'medbag' && k.kind !== 'ammobag') continue;
    if (!depUseful(p, k.kind)) continue; // 1.49.0 試玩：用了沒效果的不當目標（之前放在腳下，站在珠寶櫃、鑽頭前面按住 E 一直選到它）
    out.push({ kind: k.kind === 'medbag' ? 'hsmed' : 'hsammo', id: k.id, uses: k.uses, x: k.x - 0.5, y: k.y - 0.5, cx: k.x, cy: k.y, tx: -9999, ty: -9999, range: 1.5, bias: DEP_BIAS });
  }
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  for (let y = cy - 2; y <= cy + 2; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) {
      const blk = world.map.getBlock(x, y);
      if (blk === B.DISPLAY) out.push({ kind: 'hscase', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
      if (blk === B.LOCKER) out.push({ kind: 'hslocker', x, y, file: hs.fileKnown && lockerAt(hs, x, y)?.bag === 'file', cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 }); // 0.68 警察局
      if (blk === B.GUNRACK) out.push({ kind: 'hsrack', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
      if (blk === B.RECORDS && !hs.fileKnown && fileLocker(world)) out.push({ kind: 'hsfile', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
      if (blk === B.CARDDOOR && !hs.hasCard && p.hsMods?.c4) out.push({ kind: 'hsc4', x, y, t: p.hsMods.c4, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 }); // 炸藥專家
      else if (blk === B.CARDDOOR) out.push({ kind: 'hscdoor', x, y, has: hs.hasCard, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
    }
  }
  return out;
}

// 1.49.0 試玩：醫療包、彈藥包用了有沒有效果（血不滿、倒地過；子彈、投擲物不滿）
function depUseful(p, kind) {
  if (kind === 'medbag') return p.hp < p.maxHp || Boolean(p.hsDowns);
  return [...ammoNeeds(p)].some(([id, max]) => countOf(p, id) < max) || Object.entries(p.hsThrowMax ?? {}).some(([id, max]) => throwCount(p, id) < max);
}
// 1.49.0 試玩：醫療包、彈藥包比正對著的珠寶櫃、鑽頭、袋子後面（放在腳下的時候分數 0.4，比正前方一格的 0.5 還優先）
const DEP_BIAS = 0.7;

// E 按一下：撿袋子、拿門禁卡、開門禁門、用醫療包、彈藥包（鑽頭、珠寶櫃是按住：heistHold）
export function heistUse(world, p, t) {
  const hs = world.hs;
  if (!hs || hs.over) return;
  if (t.kind === 'hsbag') pickBag(world, p, t.id);
  else if (t.kind === 'hscard' && hs.card && !hs.card.taken) {
    hs.card.taken = true;
    hs.hasCard = true;
    world.events.push({ type: 'hsCard', id: p.id, x: hs.card.x, y: hs.card.y });
  } else if (t.kind === 'hscdoor') {
    if (!hs.hasCard) return world.events.push({ type: 'notice', id: p.id, text: `門禁門鎖著：要先找到門禁卡（${HEIST_LAYOUTS[world.mapId]?.card?.at ?? '辦公室'}）` });
    if (world.map.getBlock(t.x, t.y) !== B.CARDDOOR) return;
    world.map.setBlock(t.x, t.y, B.DOOR_OPEN);
    world.events.push({ type: 'hsCardDoor', id: p.id, x: t.x + 0.5, y: t.y + 0.5 });
  } else if (t.kind === 'hsmed' || t.kind === 'hsammo') {
    const k = hs.deps.find((q) => q.id === t.id);
    if (!k || k.uses <= 0) return;
    if (k.kind === 'medbag') {
      if (p.hp >= p.maxHp && !p.hsDowns) return world.events.push({ type: 'notice', id: p.id, text: '生命是滿的，也沒有倒地過' });
      p.hp = p.maxHp;
      p.hsDowns = 0;
    } else {
      const ammo = refillAmmo(world, p, 1);
      const nades = refillThrows(world, p, 1); // 0.71：彈藥包也補 1 個投擲物
      if (!ammo && !nades) return world.events.push({ type: 'notice', id: p.id, text: '子彈、投擲物都是滿的' });
    }
    k.uses--;
    world.events.push({ type: 'hsUse', id: p.id, kind: DEP_KINDS.indexOf(k.kind), left: k.uses });
    if (k.uses <= 0) hs.deps.splice(hs.deps.indexOf(k), 1);
  }
}

// E 按住：裝鑽頭、修鑽頭、打破珠寶櫃（移動、放開就重來）
export function heistHold(world, p, held, dt, findTarget) {
  const hs = world.hs;
  // 0.75 制伏到一半：一直抓著同一個人（準星轉到旁邊的門、別的東西不會換目標，不然他被放開就反擊）
  const grabbed = held && !hs.over && p.hsHold?.kind === 'hssubdue' ? world.entities.find((e) => e.grab?.id === p.id && !e.dead && !e.tied && Math.hypot(e.x - p.x, e.y - p.y) <= 1.6) : null;
  const t = grabbed ? { kind: 'hssubdue', id: grabbed.id } : held && !hs.over ? findTarget() : null;
  if (!t || !holdKind(t.kind)) {
    p.hsHold = null;
    return;
  }
  if (t.kind === 'hsbody' && !(p.hsBodyBags > 0)) { // 0.75 屍袋用完了
    p.hsHold = null;
    return;
  }
  if (t.kind === 'hssubdue') { // 0.75 制伏：按著的時候抓住他（不能動、不能看；放開就轉過來打你，ai.js）
    const g = world.byId.get(t.id);
    if (g && !g.dead) g.grab = { id: p.id, t: world.time };
  }
  const key = `${t.kind}${t.id ?? t.i ?? `${t.x},${t.y}`}`;
  const need = STEALTH_HOLDS[t.kind] ? stealthNeed(p, t) : EVIDENCE_HOLDS[t.kind] ?? (t.kind === 'hscase' ? SMASH : t.kind === 'hsc4' ? t.t : t.kind === 'hsfix' ? DEPLOYS.sentry.fix : t.kind === 'hsload' ? DEPLOYS.sentry.load : t.state === 'fix' ? DRILL.fix : DRILL.place);
  if (!p.hsHold || p.hsHold.key !== key) p.hsHold = { key, kind: t.kind, t: 0, need };
  p.hsHold.t += dt;
  if (p.hsHold.t < need) return;
  p.hsHold = null;
  if (t.kind === 'hscase') return smashCase(world, p, t.x, t.y);
  if (t.kind === 'hsc4') return blowDoor(world, p, t.x, t.y);
  if (t.kind === 'hslocker') return openLocker(world, p, t.x, t.y);
  if (t.kind === 'hsrack') return takeRack(world, p, t.x, t.y);
  if (t.kind === 'hsfile') return readRecords(world, p);
  if (t.kind === 'hsfix' || t.kind === 'hsload') { // 0.72 砲塔
    const k = hs.deps.find((q) => q.id === t.id && q.kind === 'sentry');
    if (!k) return;
    if (t.kind === 'hsfix') return fixSentry(world, p, k);
    return loadSentry(world, p, k);
  }
  if (STEALTH_HOLDS[t.kind]) return stealthDo(world, p, t);
  const d = hs.drills[t.i];
  if (!d || d.done) return;
  if (!d.placed) placeDrill(world, d, p);
  else if (d.jam) {
    d.jam = false;
    world.events.push({ type: 'hsFix', id: p.id, x: d.x, y: d.y });
  }
}

// ---------- 部署物（B）----------

export function placeDeploy(world, p) {
  const hs = world.hs;
  if (!hs || hs.over) return;
  // 0.72：手上的部署物放完了，站在自己的砲塔旁邊按 B：收回來（子彈、生命跟著）
  const mine = p.hsDep ? null : ownSentryNear(world, p);
  if (mine) return pickUpSentry(world, p, mine);
  if (!p.hsDep) return world.events.push({ type: 'notice', id: p.id, text: '部署物已經放完了' });
  if (hs.deps.length >= DEP_MAX) return world.events.push({ type: 'notice', id: p.id, text: '地上的部署物太多了' });
  const kind = p.hsDep;
  let x = p.x + Math.cos(p.angle) * 0.8;
  let y = p.y + Math.sin(p.angle) * 0.8;
  if (world.map.isSolid(Math.floor(x), Math.floor(y)) || !lineClear(world.map, SOLID, p.x, p.y, x, y)) {
    x = p.x;
    y = p.y;
  }
  const D = DEPLOYS[kind];
  const m = p.hsMods ?? {};
  // 技能：醫療包、彈藥包多幾次；砲塔子彈、傷害、轉速、射程；干擾器多撐幾秒、範圍
  const uses = (D.uses ?? 0) + (kind === 'medbag' ? m.medUses ?? 0 : kind === 'ammobag' ? m.ammoUses ?? 0 : 0);
  const k = {
    id: ++hs.depSeq, kind, owner: p.id, x, y, angle: p.angle, uses, ammo: Math.round((D.ammo ?? 0) * (1 + (m.sentryAmmo ?? 0))), t: (D.dur ?? 0) + (kind === 'ecm' ? m.ecmTime ?? 0 : 0), cd: 0, pulse: 0,
    max: kind === 'sentry' ? Math.round((D.ammo ?? 0) * (1 + (m.sentryAmmo ?? 0))) : uses, // 一開始有多少（畫面的圈）
    dmgMul: 1 + (m.sentryDmg ?? 0), turnMul: 1 + (m.sentryTurn ?? 0), rangeMul: 1 + (m.sentryRange ?? 0), radius: (DEPLOYS.ecm.radius ?? 0) * (1 + (m.ecmRadius ?? 0)),
  };
  if (kind === 'sentry') {
    k.hp = k.hpMax = DEPLOYS.sentry.hp; // 0.72 警察打得壞
    if (p.hsSentry) { // 收回來的那一台：子彈、生命照舊
      Object.assign(k, { ammo: p.hsSentry.ammo, max: p.hsSentry.max, hp: p.hsSentry.hp, broken: p.hsSentry.broken });
      p.hsSentry = null;
    }
  }
  hs.deps.push(k);
  p.hsDepN = Math.max(0, (p.hsDepN ?? 1) - 1); // 多帶部署物：還剩幾個
  if (p.hsDepN <= 0) p.hsDep = null;
  world.events.push({ type: 'hsDep', id: p.id, kind: DEP_KINDS.indexOf(kind), x, y });
}

function updateDeps(world, dt) {
  const hs = world.hs;
  for (const k of hs.deps.slice()) {
    if (k.kind === 'sentry' && (k.ammo <= 0 || k.broken) && !world.players.some((q) => q.id === k.owner)) hs.deps.splice(hs.deps.indexOf(k), 1); // 0.72：放的人離開了（收不回來）：沒子彈、壞了才收掉
    else if (k.kind === 'sentry') sentryTick(world, k, dt); // 0.72：打完子彈不會消失（補子彈、B 收回）
    else if (k.kind === 'ecm') {
      k.t -= dt;
      k.pulse -= dt;
      if (k.pulse <= 0 && k.t > 0) {
        k.pulse = DEPLOYS.ecm.every;
        for (const e of world.entities) {
          if (!e.police || e.dead || Math.hypot(e.x - k.x, e.y - k.y) > (k.radius || DEPLOYS.ecm.radius)) continue;
          e.blindT = Math.max(e.blindT ?? 0, DEPLOYS.ecm.stun);
        }
        world.events.push({ type: 'hsEcm', x: k.x, y: k.y });
      }
      if (k.t <= 0) hs.deps.splice(hs.deps.indexOf(k), 1);
    }
  }
}

// 0.72 旁邊（back 格內）自己的砲塔（畫面的提示也用）
export function ownSentryNear(world, p) {
  return world.hs?.deps.find((q) => q.kind === 'sentry' && q.owner === p.id && Math.hypot(q.x - p.x, q.y - p.y) <= DEPLOYS.sentry.back) ?? null;
}

// 0.72 收回自己的砲塔（B）：放回身上，子彈、生命跟著；被抓了就沒了（部署物不會再給）
function pickUpSentry(world, p, k) {
  world.hs.deps.splice(world.hs.deps.indexOf(k), 1);
  p.hsSentry = { ammo: k.ammo, max: k.max, hp: k.hp, broken: Boolean(k.broken) };
  p.hsDep = 'sentry';
  p.hsDepN = (p.hsDepN ?? 0) + 1;
  world.events.push({ type: 'hsSentry', id: p.id, kind: 0, x: k.x, y: k.y });
}
// 0.72 修好壞掉的砲塔（按住 E）
function fixSentry(world, p, k) {
  if (!k.broken) return;
  k.broken = false;
  k.hp = k.hpMax ?? DEPLOYS.sentry.hp;
  world.events.push({ type: 'hsSentry', id: p.id, kind: 2, x: k.x, y: k.y });
}

// 0.72 補砲塔的子彈（按住 E）：用手上那把槍的備用子彈（同口徑的都算），一發換一發，霰彈一發換 shell 發
function loadSentry(world, p, k) {
  const w = currentWeapon(p);
  if (!w) return world.events.push({ type: 'notice', id: p.id, text: '拿著槍才能補（用手上那把槍的備用子彈）' });
  const cal = WEAPONS[w.inst.id]?.caliber;
  const per = cal === '12g' ? DEPLOYS.sentry.shell : 1;
  let want = Math.ceil((k.max - k.ammo) / per);
  let took = 0;
  for (const it of p.inv) {
    if (want <= 0) break;
    if (ITEMS[it.id]?.cat !== 'ammo' || ITEMS[it.id].caliber !== cal || !(it.n > 0)) continue;
    const n = Math.min(it.n, want);
    it.n -= n;
    want -= n;
    took += n;
  }
  p.inv = p.inv.filter((it) => !(ITEMS[it.id]?.cat === 'ammo' && it.n <= 0));
  if (!took) return world.events.push({ type: 'notice', id: p.id, text: '手上這把槍沒有備用子彈了' });
  k.ammo = Math.min(k.max, k.ammo + took * per);
  world.events.push({ type: 'hsSentry', id: p.id, kind: 1, x: k.x, y: k.y });
}

// 哨戒砲塔：轉向最近的、看得到的警察（保全也算），對準了就打（打完子彈就停）
function sentryTick(world, k, dt) {
  const S = DEPLOYS.sentry;
  k.cd -= dt;
  if (k.ammo <= 0 || k.broken) return; // 0.72：沒子彈、壞了：停著（不會消失）
  let best = null;
  const range = S.range * (k.rangeMul ?? 1);
  let bd = range;
  for (const e of world.entities) {
    if (e.kind !== 'npc' || e.dead || e.tied || !(e.police || e.type === 'guard')) continue; // 0.75 綁起來的保全不打
    const d = Math.hypot(e.x - k.x, e.y - k.y);
    if (d < bd && d > 0.1 && !bulletRay(world, { x: k.x, y: k.y, dx: (e.x - k.x) / d, dy: (e.y - k.y) / d, ox: k.x, oy: k.y, aim: null, shooter: k.owner }, d).hit) { // 0.70：放在花台、沙包後面也打得出去
      bd = d;
      best = e;
    }
  }
  if (!best) return;
  const want = Math.atan2(best.y - k.y, best.x - k.x);
  const diff = angleDiff(want, k.angle);
  const step = S.turn * (k.turnMul ?? 1) * dt;
  k.angle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
  if (k.cd > 0 || Math.abs(angleDiff(want, k.angle)) > 0.12) return;
  k.cd = 60 / S.rpm;
  k.ammo--;
  const owner = world.byId.get(k.owner);
  const a = k.angle + world.hs.rng.range(-0.5, 0.5) * S.spread * (Math.PI / 180);
  world.bullets.push({
    x: k.x, y: k.y, px: k.x, py: k.y, dx: Math.cos(a), dy: Math.sin(a), speed: S.speed, left: range + 2, traveled: 0,
    shooter: k.owner, shooterName: owner?.name ?? '砲塔', shooterKind: 'player', weapon: S.weapon, pen: S.pen, dmgMul: 1, hs: 0.08, pellets: 1,
    dmg: S.dmg * (k.dmgMul ?? 1), shot: 0, quiet: false, ox: k.x, oy: k.y, aim: null, pierce: 0, turret: true,
  });
  world.events.push({ type: 'muzzle', id: -1, weapon: S.weapon, angle: k.angle, sx: k.x, sy: k.y, bow: false, noise: 40, sup: false, x: k.x + Math.cos(k.angle) * 0.5, y: k.y + Math.sin(k.angle) * 0.5 });
  emitNoise(world, k.x, k.y, 40, 'gun', k.owner); // 0.66：警察、保全、平民聽得到（潛入的時候開槍就響）
}

// 地上的子彈盒：走過去自動撿（每一把槍補上限的 25%；子彈是滿的就不撿）
function updatePickups(world, dt) {
  const hs = world.hs;
  for (const k of hs.pickups.slice()) {
    k.t -= dt;
    const p = world.players.find((q) => !q.dead && !q.result && !q.downed && Math.hypot(q.x - k.x, q.y - k.y) < 0.9);
    if (p && k.item) { // 0.71 地上的閃光彈：最多拿到 3 顆（帶得多的照帶的數量）
      if (throwCount(p, k.item) < Math.max(THROW_KIT[k.item] ?? 1, p.hsThrowMax?.[k.item] ?? 0)) {
        addThrow(world, p, k.item, 1);
        hs.pickups.splice(hs.pickups.indexOf(k), 1);
        world.events.push({ type: 'hsAmmo', id: p.id, kind: 1 });
        continue;
      }
    } else if (p && refillAmmo(world, p, HEIST.pickupFrac) > 0) {
      hs.pickups.splice(hs.pickups.indexOf(k), 1);
      world.events.push({ type: 'hsAmmo', id: p.id, kind: 0 });
      continue;
    }
    if (k.t <= 0) hs.pickups.splice(hs.pickups.indexOf(k), 1);
  }
}

// ---------- 撤離、結算 ----------

function escapeTick(world, dt) {
  const hs = world.hs;
  const standing = world.players.filter((p) => !p.dead && !p.result && !p.downed);
  if (!canEscape(hs) || !standing.length || !standing.every((p) => inZone(hs, p.x, p.y))) {
    hs.escapeT = 0;
    return;
  }
  hs.escapeT += dt;
  if (hs.escapeT >= HEIST.escapeHold) heistFinish(world, true);
}

// 每個人分到多少：搬上車的總價值（大家都上了車、沒有人被抓：多 10%）
export function heistPay(world) {
  const hs = world.hs;
  const k = payParts(world);
  return Math.round(k.base * (k.allOut ? 1 + HEIST.allOut : 1) * stealthPayMul(hs) * diffOf(hs).pay); // 0.66：沒響警報多 30%、殺了平民扣錢；0.67：難度
}

// 錢怎麼算的（0.68：結算畫面列出來）：搬上車的總價值、大家都上了車（沒有人被抓）、沒響警報、殺了幾個平民、難度
export function payParts(world) {
  const hs = world.hs;
  const left = world.players.some((p) => p.dead || (p.downed && !inZone(hs, p.x, p.y))) || [...(hs.gone?.values() ?? [])].some((g) => g.caught);
  return { base: securedValue(hs), allOut: !left, stealth: !hs.alarm, civ: hs.civKilled ?? 0, diff: cleanDiff(hs.diff) };
}

// 結算的統計（0.68）：花了幾秒、撐過幾波、警報為什麼響（-1：沒響）、每一種搬了幾袋、錢怎麼算的、每個人的 STAT_KEYS
function endStats(world, won) {
  const hs = world.hs;
  const k = payParts(world);
  return {
    t: Math.max(0, Math.round(world.time - (hs.startAt ?? 0))), w: hs.survived ?? 0, why: hs.alarm ? Math.max(0, ALARM_WHY.indexOf(hs.why ?? '')) : -1,
    sec: BAG_KINDS.map((b) => hs.secured[b] ?? 0), base: k.base, all: won && k.allOut ? 1 : 0, civ: k.civ, df: k.diff,
    pl: world.players.slice(0, 8).map((q) => [q.name, ...STAT_KEYS.map((s) => q.hsStats?.[s] ?? 0), q.id]), // 最後一個是 id（加入的人自己的名字是「你」：照 id 找自己那一列）
  };
}

export function heistFinish(world, won) {
  const hs = world.hs;
  const pay = won ? heistPay(world) : 0;
  const bags = securedCount(hs);
  const xp = Math.round((bags * XP.bag + (hs.survived ?? 0) * XP.wave + (won ? (XP.win[world.mapId] ?? 0) + (hs.alarm ? 0 : STEALTH.xp) : 0)) * diffOf(hs).xp); // 經驗值（0.65）：每個人一樣；撐過的波數（打到一半的那一波不算）；0.67：難度
  hs.over = { won, pay, bags, xp };
  hs.overAt = world.time;
  hs.phase = 'over';
  const stats = endStats(world, won);
  for (const p of world.players) {
    if (p.result) continue;
    const caught = p.dead || (p.downed && !inZone(hs, p.x, p.y));
    p.result = {
      stats,
      killer: '', weapon: '', rarity: 'common', heist: true, won, pay, xp,
      title: won ? (caught ? '隊友把錢載走了（你被抓了）' : '搶劫成功！') : '任務失敗',
      reason: won ? `搬上車 ${bags} 袋，每個人分到 ${pay.toLocaleString()} 元贓款。${caught ? '被抓的人照樣分錢。' : ''}` : '大家都被抓了，什麼都沒拿到。帶進去的裝備不會少。',
    };
  }
  world.events.push({ type: 'hsOver', won: won ? 1 : 0, pay });
}

// 目標建築裡還有沒有這種地物
// 大樓裡有幾格是這幾種地物
function mapCount(world, ...blks) {
  const b = world.hs.building;
  let n = 0;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (blks.includes(world.map.getBlock(x, y))) n++;
  return n;
}

// 搶劫的目標清單（畫面左上角）：[文字, 完成了沒]
export function objectives(world) {
  const hs = world.hs;
  if (!hs) return [];
  const out = [];
  // 每張地圖有的才列：門禁卡、金庫（銀行）、名牌包的架子（百貨公司）、珠寶櫃、保險櫃
  const L = HEIST_LAYOUTS[world.mapId];
  if (hs.diff) out.push([`難度：${diffOf(hs).name}（錢 ×${diffOf(hs).pay}）`, false]);
  if (hs.card) {
    const door = hs.hasCard || !mapCount(world, B.CARDDOOR); // 炸開了也算
    out.push([hs.hasCard ? '拿到門禁卡了' : door ? '門禁門炸開了' : `找門禁卡（${L.card?.at ?? '辦公室'}）`, door]);
  }
  // 0.68 運鈔車：打開了幾台、正在鑽的進度
  const trucks = hs.drills.filter((d) => d.kind === 'truck');
  if (trucks.length) {
    const open = trucks.filter((d) => d.done).length;
    const busy = trucks.filter((d) => d.placed && !d.done).map((d) => `${Math.floor((d.t / d.need) * 100)}%${d.jam ? '（卡住了）' : ''}`);
    out.push([`鑽開運鈔車的後門（${open}/${trucks.length} 台）${busy.length ? `　鑽 ${busy.join('、')}` : ''}`, open === trucks.length]);
  }
  // 0.68 警察局：查檔案、關鍵證物、證物櫃、槍械架
  if (hs.lockers?.length) {
    const file = hs.lockers.find((k) => k.bag === 'file');
    const got = file && world.map.getBlock(file.x, file.y) !== B.LOCKER;
    if (file) out.push([got ? '拿到關鍵證物了' : hs.fileKnown ? '關鍵證物：打開標出來的證物櫃' : '查出關鍵證物在哪一櫃（檔案室的電腦）', Boolean(got)]);
    const left = mapCount(world, B.LOCKER);
    out.push([`打開證物櫃（${hs.lockers.length - left}/${hs.lockers.length}，有的是空的）`, left === 0]);
  }
  const racks = mapCount(world, B.GUNRACK, B.GUNRACK_EMPTY);
  if (racks) {
    const left = mapCount(world, B.GUNRACK);
    out.push([`拿武器箱（${racks - left}/${racks} 架，很重）`, left === 0]);
  }
  const v = hs.drills.find((d) => d.kind === 'vault' || d.kind === 'hack');
  if (v) {
    const hack = v.kind === 'hack'; // 公司大樓：伺服器（駭客程式）
    const what = hack ? '伺服器' : '金庫門';
    const todo = hs.code ? `知道密碼了：到${what}輸入` : hack ? `駭進伺服器${hs.alarm ? '' : '（或問 CEO 密碼）'}` : `在金庫門裝鑽頭${hs.alarm ? '' : '（或問經理密碼）'}`;
    out.push([v.done ? (hack ? '資料室打開了' : '金庫門打開了') : v.placed ? `${hack ? '駭' : '鑽'}${what} ${Math.floor((v.t / v.need) * 100)}%${v.jam ? (hack ? '（斷線了）' : '（卡住了）') : ''}` : todo, v.done]);
  }
  const shelves = mapCount(world, B.SHELF, B.SHELF_EMPTY);
  if (shelves) {
    const left = mapCount(world, B.SHELF);
    out.push([`拿名牌包（${shelves - left}/${shelves} 架）`, left === 0]);
  }
  if (hs.cases) {
    const left = mapCount(world, B.DISPLAY);
    out.push([`打破珠寶櫃（${hs.cases - left}/${hs.cases}）`, left === 0]);
  }
  const s = hs.drills.find((d) => d.kind === 'safe');
  if (s) out.push([s.done ? '保險櫃鑽開了' : s.placed ? `鑽保險櫃 ${Math.floor((s.t / s.need) * 100)}%${s.jam ? '（卡住了）' : ''}` : `鑽開${L.safeAt ?? '後面房間'}的保險櫃`, s.done]);
  if (!hs.alarm) out.push([`潛入中：沒響警報多 ${Math.round(STEALTH.bonus * 100)}%${hs.pagers.length ? `　呼叫器響了 ${Math.ceil(Math.min(...hs.pagers.map((g) => g.t)))} 秒` : ''}`, false]);
  // 人質（0.67）：警報響了以後
  if (hs.alarm && (hs.hostages || hs.custody)) {
    const extra = Math.min(HOSTAGE.max, hs.hostages * HOSTAGE.bonus);
    out.push([hs.hostages ? `人質 ${hs.hostages} 個（喘息多 ${extra} 秒）${hs.custody ? '　有隊友被抓：對人質按住 E 換回來' : ''}` : '有隊友被抓：綁一個平民當人質（按住 E），就能換他回來', false]);
  }
  const n = securedCount(hs);
  out.push([`搬上車 ${n}/${hs.minBags} 袋（${securedValue(hs).toLocaleString()} 元）`, n >= hs.minBags]);
  if (canEscape(hs)) out.push(['大家都到車旁邊就出發（搬越多賺越多）', false]);
  return out;
}

