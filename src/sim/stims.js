import { MEDS } from '../data/items.js';
import { PLAYER } from '../config.js';
import { dealDamage } from './combat.js';

// 針劑（0.48）：打一針（0.5 秒，照常走路，開槍會中斷）有一段時間的效果（MEDS 的 stim），效果結束後有副作用（side）。
//   e.stims：作用中的針 [{ id, t 還剩幾秒 }]　e.sides：副作用 [{ id, t }]（id 'overdose'：打太多針）
//   同一種再打一次：效果時間重算，副作用時間累加；不同的針可以同時有效。玩家、傭兵、Boss 都用這一套
//   （移動速度、體力、視野只對玩家有用；回血、受到的傷害、散佈、換彈敵人也算）

// 打太多針：同時 n 種以上在作用，time 秒內每秒扣 dps 生命
export const OVERDOSE = { n: 3, time: 20, dps: 1, name: '打太多針' };
const OVERDOSE_DEF = { name: '打太多針', rarity: 'common' };

export function isNeedle(id) {
  return typeof id === 'string' && Object.hasOwn(MEDS, id) && Boolean(MEDS[id].stim);
}

// 倍率：作用中的針和副作用乘起來（dmg 受到的傷害、speed 移動速度、spread 開槍散佈、reload 換彈時間、view 看得到的範圍、
// staminaRegen 體力回復、staminaMax 體力上限）
export function stimMul(e, key) {
  let v = 1;
  for (const s of e.stims ?? []) v *= MEDS[s.id]?.stim?.[key] ?? 1;
  for (const s of e.sides ?? []) v *= MEDS[s.id]?.side?.[key] ?? 1;
  return v;
}

// 作用中的針有沒有這個效果：noBleed 不會流血、bone 骨折沒有影響、free 跑不會累、undying 生命不會低於 1
export function hasStim(e, flag) {
  for (const s of e.stims ?? []) if (MEDS[s.id]?.stim?.[flag]) return true;
  return false;
}

// 打一針：馬上的效果（回血、體力、止血），開始計時。打太多針：開始扣血
export function inject(world, e, id) {
  const m = isNeedle(id) ? MEDS[id] : null;
  if (!m || e.dead) return false;
  e.stims ??= [];
  e.sides ??= [];
  const cur = e.stims.find((s) => s.id === id);
  if (cur) {
    cur.t = m.stim.time; // 效果時間重算
    cur.n = (cur.n ?? 1) + 1; // 打了幾針：藥效過了每一針的副作用都算
  } else e.stims.push({ id, t: m.stim.time, n: 1 });
  if (m.heal) e.hp = Math.min(e.maxHp, e.hp + m.heal);
  if (m.stamina && e.kind === 'player') {
    e.stamina = staminaCap(e);
    e.exhausted = false;
  }
  if (m.stim.noBleed && e.bleeding) {
    e.bleeding = false;
    world.events.push({ type: 'bleedStop', id: e.id });
  }
  if (e.stims.length >= OVERDOSE.n) {
    const od = e.sides.find((s) => s.id === 'overdose');
    if (od) od.t = OVERDOSE.time;
    else e.sides.push({ id: 'overdose', t: OVERDOSE.time, tick: 0 });
    if (e.kind === 'player') world.events.push({ type: 'notice', id: e.id, text: `打太多針了：${OVERDOSE.time} 秒內每秒扣 ${OVERDOSE.dps} 生命` });
  }
  return true;
}

// 現在的體力上限（腎上腺素的副作用：減半）
export function staminaCap(p) {
  return (p.staminaMax ?? PLAYER.staminaMax) * stimMul(p, 'staminaMax');
}

// 每一步：倒數、再生針回血；效果結束就換成副作用；打太多針每秒扣血
export function updateStims(world, e, dt) {
  if (!e.stims?.length && !e.sides?.length) return;
  if (e.dead) {
    e.stims = [];
    e.sides = [];
    return;
  }
  for (let i = e.stims.length - 1; i >= 0; i--) {
    const s = e.stims[i];
    const m = MEDS[s.id];
    if (m.stim.regen && !e.downed) e.hp = Math.min(e.maxHp, e.hp + m.stim.regen * Math.min(dt, s.t));
    s.t -= dt;
    if (s.t > 0) continue;
    e.stims.splice(i, 1);
    if (m.side) startSide(world, e, s.id, m.side, s.n ?? 1);
  }
  for (let i = e.sides.length - 1; i >= 0; i--) {
    const s = e.sides[i];
    if (s.id === 'overdose') {
      s.tick = (s.tick ?? 0) + dt;
      while (s.tick >= 1 && !e.dead) {
        s.tick -= 1;
        dealDamage(world, e, OVERDOSE.dps, { id: -7, kind: 'env', name: OVERDOSE.name, x: e.x, y: e.y, overdose: true }, OVERDOSE_DEF, { bleed: 0 });
      }
      if (e.dead) return; // 扣死了：kill() 已經把針劑、副作用清掉
    }
    s.t -= dt;
    if (s.t <= 0) e.sides.splice(i, 1);
  }
}

// 副作用開始（n：連打了幾針，每一針都算；同一種還在：時間累加）。續命針：這一局剩下的時間生命上限變少
function startSide(world, e, id, side, n = 1) {
  const cur = e.sides.find((s) => s.id === id);
  if (cur) cur.t += side.time * n;
  else e.sides.push({ id, t: side.time * n });
  if (side.maxHp) {
    e.maxHp = Math.max(30, e.maxHp - side.maxHp * n);
    e.hp = Math.min(e.hp, e.maxHp);
  }
  if (e.kind === 'player') world.events.push({ type: 'stimEnd', id: e.id, item: id });
}

// ---------- 說明（背包、物品清單、畫面左下角都用這個） ----------

const MUL_NAMES = [['dmg', '受到的傷害'], ['speed', '移動速度'], ['spread', '開槍散佈'], ['reload', '換彈時間'], ['view', '看得到的範圍'], ['staminaRegen', '體力回復'], ['staminaMax', '體力上限']];
const pct = (v) => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`;

// { now 打下去馬上, effect 效果（time 秒內）, side 副作用 }
export function stimText(m) {
  const s = m.stim;
  const f = m.side;
  const now = [m.heal ? `回復 ${m.heal} 生命` : '', m.stamina ? '體力回滿' : '', s.noBleed ? '止血' : ''].filter(Boolean);
  const eff = [
    s.regen ? `每秒回 ${s.regen} 生命` : '',
    s.noBleed ? '不會流血' : '',
    s.bone ? '骨折沒有影響（腳斷了也能跑、手斷了不會抖）' : '',
    s.free ? '跑不會累' : '',
    s.undying ? '生命不會掉到 1 以下（不會死、不會倒地）' : '',
    ...MUL_NAMES.filter(([k]) => s[k] !== undefined).map(([k, name]) => `${name} ${pct(s[k])}`),
  ].filter(Boolean);
  const bad = f ? [...MUL_NAMES.filter(([k]) => f[k] !== undefined).map(([k, name]) => `${name} ${pct(f[k])}`), f.maxHp ? `這一局剩下的時間生命上限 −${f.maxHp}` : ''].filter(Boolean) : [];
  return {
    now: now.length ? `打下去：${now.join('、')}` : '',
    effect: `${s.time} 秒內：${eff.join('、')}`,
    side: f ? `副作用（效果結束後 ${f.time} 秒，「${f.name}」）：${bad.join('、')}` : '',
  };
}

// ---------- 敵人打針 ----------

// 傭兵、精英傭兵、人類 Boss：血掉到 at（生命的幾成）以下打一針。打的時候 INJECT_TIME 秒不開槍、不走（聽得到：反擊的機會）。
// 身上帶的針（死了掉出來的）不會因為打了就少
export const INJECT_TIME = 0.5;
export const NPC_STIMS = {
  merc: [{ id: 'med_regen', at: 0.5 }],
  elite: [{ id: 'med_regen', at: 0.55 }, { id: 'med_guard', at: 0.3 }],
  boss: [{ id: 'med_guard', at: 0.6 }, { id: 'med_regen', at: 0.35 }],
};
const NPC_PLAN = { merc: 'merc', elite: 'elite', boss: 'boss', foreman: 'boss', commander: 'boss', sniper: 'merc', sniperboss: 'boss' };

// 回傳 true：這一步在打針（不做別的事）
export function npcInject(world, e, dt) {
  if (e.injectT > 0) {
    e.injectT -= dt;
    if (e.injectT <= 0) inject(world, e, e.injectId);
    return true;
  }
  const plan = NPC_STIMS[NPC_PLAN[e.type]];
  if (!plan || (e.state !== 'combat' && e.state !== 'chase')) return false;
  const next = plan[e.injected ?? 0];
  if (!next || e.hp > e.maxHp * next.at) return false;
  e.injected = (e.injected ?? 0) + 1;
  e.injectId = next.id;
  e.injectT = INJECT_TIME;
  world.events.push({ type: 'inject', id: e.id, x: e.x, y: e.y });
  return true;
}
