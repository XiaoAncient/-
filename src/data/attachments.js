import { ITEMS, WEAPONS, WEAPON_TYPES, ATTACHMENTS } from './items.js';

// 武器配件的規則：哪一把槍有哪些格子、哪個配件裝得上哪裡、效果怎麼算、存檔和連線收到的資料怎麼檢查。
// 配件的資料（名稱、效果、價值）在 data/items.js 的 ATTACHMENTS。
// 槍身上的配件：it.att = { sight: 'att_reddot', muzzle: 'att_suppressor', ... }（格子 → 配件 id，一格一個）

export const ATT_SLOTS = ['sight', 'laser', 'muzzle', 'grip', 'magazine', 'light'];
export const ATT_SLOT_NAME = { sight: '瞄具', laser: '雷射', muzzle: '槍口', grip: '握把', magazine: '彈匣', light: '戰術燈' };

// 這把槍（id）有哪些配件格
export function weaponSlots(weaponId) {
  const w = Object.hasOwn(WEAPONS, weaponId) ? WEAPONS[weaponId] : null;
  if (!w) return [];
  const blocked = w.noSlots ?? [];
  return WEAPON_TYPES[w.type].slots.filter((s) => !blocked.includes(s));
}

// 這個配件裝不裝得上這把槍
export function attFits(weaponId, attId) {
  const a = typeof attId === 'string' && Object.hasOwn(ATTACHMENTS, attId) ? ATTACHMENTS[attId] : null;
  const w = Object.hasOwn(WEAPONS, weaponId) ? WEAPONS[weaponId] : null;
  return Boolean(a && w && weaponSlots(weaponId).includes(a.slot) && (!a.types || a.types.includes(w.type)));
}

// 存檔、連線收到的配件：只留下合法的（照固定的格子順序讀，不讀其他的鍵：__proto__ 之類的不會被當成格子）。
// 回傳新的物件；一個都沒有就是 undefined（不寫這個欄位）
export function cleanAttachments(raw, weaponId) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.hasOwn(WEAPONS, weaponId)) return undefined;
  const out = {};
  for (const s of ATT_SLOTS) {
    if (!Object.hasOwn(raw, s)) continue;
    const id = raw[s];
    if (attFits(weaponId, id) && ATTACHMENTS[id].slot === s) out[s] = id;
  }
  return Object.keys(out).length ? out : undefined;
}

// 槍上的配件（照格子順序）：[{ slot, id }]
export function attList(it) {
  if (!it || !it.att) return [];
  return ATT_SLOTS.filter((s) => it.att[s] && Object.hasOwn(ATTACHMENTS, it.att[s])).map((s) => ({ slot: s, id: it.att[s] }));
}

// 槍上配件的總價值（賣槍、保險用）
export function attValue(it) {
  return attList(it).reduce((v, a) => v + ITEMS[a.id].value, 0);
}

// 槍上所有配件的效果合起來：倍率相乘、magPct 相加、sup／laser 有一個就算
export function attEffects(it) {
  const fx = { spread: 1, aimSpread: 1, recoil: 1, noise: 1, damage: 1, reload: 1, magPct: 0, aimMove: 1, aimRange: 1, view: 1, cone: 1, noticed: 1, sup: false, laser: false };
  for (const { id } of attList(it)) {
    for (const [k, v] of Object.entries(ATTACHMENTS[id].fx)) {
      if (k === 'magPct') fx.magPct += v;
      else if (k === 'sup' || k === 'laser') fx[k] = fx[k] || v === true;
      else fx[k] *= v;
    }
  }
  return fx;
}

// 效果的說明文字（介面、物品清單用）
const pct = (v) => `${v < 1 ? '−' : '+'}${Math.round(Math.abs(1 - v) * 100)}%`;
export function attEffectText(id) {
  const fx = ATTACHMENTS[id].fx;
  const out = [];
  if (fx.aimSpread) out.push(`瞄準時散佈 ${pct(fx.aimSpread)}`);
  if (fx.spread) out.push(`腰射散佈 ${pct(fx.spread)}`);
  if (fx.aimRange) out.push(`瞄準時看得遠 ${pct(fx.aimRange)}`);
  if (fx.aimMove) out.push(`瞄準時走路 ${pct(fx.aimMove)}`);
  if (fx.recoil) out.push(`後座力 ${pct(fx.recoil)}`);
  if (fx.noise) out.push(`槍聲 ×${fx.noise}`);
  if (fx.sup) out.push('沒有槍口火光');
  if (fx.damage) out.push(`傷害 ${pct(fx.damage)}`);
  if (fx.magPct) out.push(`彈匣 +${fx.magPct}%（至少多 1 發）`);
  if (fx.reload) out.push(`換彈時間 ${pct(fx.reload)}`);
  if (fx.view) out.push(`看得遠 ${pct(fx.view)}`);
  if (fx.cone) out.push(`視野寬 ${pct(fx.cone)}`);
  if (fx.noticed) out.push(`敵人發現你的距離 ${pct(fx.noticed)}`);
  if (fx.laser) out.push('紅線只有自己看得到');
  return out.join('、');
}

// 裝得上哪幾類槍（說明用）
export function attTypesText(id) {
  const a = ATTACHMENTS[id];
  return Object.keys(WEAPON_TYPES).filter((t) => WEAPON_TYPES[t].slots.includes(a.slot) && (!a.types || a.types.includes(t))).map((t) => WEAPON_TYPES[t].name).join('、');
}
