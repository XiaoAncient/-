import { WEAPONS, MELEE, GEAR } from '../data/items.js';
import { affixValue } from '../data/affixes.js';
import { ATT_SLOTS, attEffects } from '../data/attachments.js';

// 一件東西「實際上」的數值：基本數值（data/items.js）再套上它身上的詞條（data/affixes.js）和配件（data/attachments.js）。
// 遊戲邏輯、介面都用這裡的數值，才會一致。沒有詞條也沒有配件的直接回傳原本的資料（不複製）。

const cache = new WeakMap(); // 物品 → { key, def }（詞條、配件沒變就不重算）

const hasAtt = (inst) => Boolean(inst.att) && ATT_SLOTS.some((s) => inst.att[s]);

function cached(inst, build) {
  const key = `${(inst.aff ?? []).map((a) => a.k + a.t).join(',')}|${inst.att ? ATT_SLOTS.map((s) => inst.att[s] ?? '').join(',') : ''}|${inst.pap ? 1 : 0}`;
  const c = cache.get(inst);
  if (c && c.key === key) return c.def;
  const def = build();
  cache.set(inst, { key, def });
  return def;
}

// 槍：詞條先算，再乘上配件的倍率。彈匣：詞條和配件各自照「基本彈匣」加（各自至少多 1 發），不會越乘越多
export function weaponStats(inst) {
  const base = WEAPONS[inst.id];
  if ((!inst.aff || !inst.aff.length) && !hasAtt(inst) && !inst.pap) return base;
  return cached(inst, () => papStats(inst, base, () => {
    const v = (k) => affixValue(inst, k) / 100;
    const fx = attEffects(inst);
    const more = (p) => (p > 0 ? Math.max(1, Math.round(base.mag * p)) : 0);
    return {
      ...base,
      recoil: base.recoil * (1 - v('steady')) * fx.recoil,
      spread: base.spread * (1 - v('accurate')) * fx.spread,
      aimSpread: base.aimSpread * (1 - v('accurate')) * fx.aimSpread,
      reload: base.reload * (1 - v('quick')) * fx.reload,
      mag: base.mag + more(v('extended')) + more(fx.magPct / 100),
      damage: base.damage * (1 + v('heavy')) * fx.damage,
      noise: base.noise * (1 - v('quiet')) * fx.noise,
      hsBonus: v('deadeye'),
      // 配件才有的：sup 滅音器、laser 紅外線、aimMoveMul／aimRangeMul 狙擊鏡、viewMul／coneMul／noticedMul 戰術燈
      sup: fx.sup,
      laser: fx.laser,
      aimMoveMul: fx.aimMove,
      aimRangeMul: fx.aimRange,
      viewMul: fx.view,
      coneMul: fx.cone,
      noticedMul: fx.noticed,
    };
  }));
}

// 殭屍模式的強化台強化過的槍（inst.pap）：傷害 ×2（榴彈的直接命中也是）、彈匣 ×1.5、穿甲 +2、
// 會穿透的槍多穿一隻、名字加「（強化）」、算傳說
export const PAP = { damage: 2, mag: 1.5, pen: 2, pierce: 1 };
function papStats(inst, base, build) {
  const s = build();
  if (!inst.pap) return s;
  return {
    ...s,
    damage: s.damage * PAP.damage,
    direct: base.direct ? base.direct * PAP.damage : base.direct,
    mag: Math.ceil(s.mag * PAP.mag),
    penBonus: (base.penBonus ?? 0) + PAP.pen,
    pierce: base.pierce ? base.pierce + PAP.pierce : base.pierce,
    name: `${base.name}（強化）`,
    rarity: 'legendary',
  };
}

export function meleeStats(inst) {
  const base = MELEE[inst.id];
  if (!inst.aff || !inst.aff.length) return base;
  return cached(inst, () => {
    const v = (k) => affixValue(inst, k) / 100;
    const fast = 1 - v('swift');
    return { ...base, damage: base.damage * (1 + v('sharp')), windup: base.windup * fast, recover: base.recover * fast, bleed: Math.min(1, base.bleed * (1 + v('bleeder'))) };
  });
}

// 穿著這件防彈衣的移動速度倍率（輕量詞條減少減速）
export function armorSpeedMul(armor) {
  const mul = GEAR[armor.id].speedMul ?? 1;
  return 1 - (1 - mul) * (1 - affixValue(armor, 'light') / 100);
}

// 護甲磨損倍率（耐磨詞條）
export function wearMul(gear) {
  return 1 - affixValue(gear, 'sturdy') / 100;
}

// 中彈時流血機率的倍率（緩衝詞條）
export function bleedMul(gear) {
  return 1 - affixValue(gear, 'padded') / 100;
}
