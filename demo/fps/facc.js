// 槍有多準（度）：玩家的槍。狙擊槍照舊；其他的槍沒裝配件的時候比較不準，配件裝齊了才是最準的樣子（使用者決定的，原版沒有）
import { ATTACHMENTS } from '../../src/data/items.js';
import { attEffects, attFits, weaponSlots } from '../../src/data/attachments.js';
import { GUNPLAY } from './fdata.js';

// 這幾格配件裝齊了幾成（0～1）。這把槍沒有的格子不算；一格都沒有就當作裝齊了
function filled(inst, share) {
  let all = 0;
  let got = 0;
  for (const slot of weaponSlots(inst.id)) {
    const k = share[slot];
    if (!k) continue;
    all += k;
    const id = inst.att?.[slot];
    if (id) got += k * (slot === 'sight' && !ATTACHMENTS[id].fx.aimRange && attFits(inst.id, 'att_scope') ? GUNPLAY.dotShare : 1); // 裝得上狙擊鏡的槍，紅點只算一部分
  }
  return all > 0 ? got / all : 1;
}

// def：weaponStats 算好的數值。plain：不管配件（殭屍模式的槍不能裝配件，維持原本的準度）
// 回傳 { hip 腰射, aim 瞄準 } 幾度
export function accuracy(inst, def, { plain = false, pellets = def.pellets } = {}) {
  const G = GUNPLAY;
  const rare = G.raritySpread[def.rarity] ?? 1;
  const many = pellets > 1;
  let [hip, aim] = [def.spread, def.aimSpread];
  if (def.type !== 'sniper' && !plain) {
    const fx = attEffects(inst);
    const loose = (k, share) => k - (k - 1) * filled(inst, share);
    hip *= loose(many ? G.loose.pellet : G.loose.hip, G.share.hip) / fx.spread;
    aim *= loose(many ? G.loose.pellet : G.loose.aim, many ? G.share.hip : G.share.aim) / fx.aimSpread;
  }
  return { hip: hip * (many ? G.pellet : G.hip) * rare, aim: aim * (many ? G.pellet : G.aim) * rare };
}
// 配件裝齊了會有多準；已經是最準的（狙擊槍）回傳 null
export function best(inst, def) {
  if (def.type === 'sniper') return null;
  const fx = attEffects(inst);
  return accuracy({ id: inst.id }, { ...def, spread: def.spread / fx.spread, aimSpread: def.aimSpread / fx.aimSpread }, { plain: true });
}
