import { ATTACHMENTS } from '../data/items.js';
import { currentWeapon } from './combat.js';

// 照明（0.60）：城市下水道很暗，要有燈（手上的槍裝了戰術燈、頭盔裝了頭燈）或夜視儀才看得清楚。
// 頭燈不管手上拿什麼都亮著（和戰術燈一樣看得更遠、更寬，敵人也比較早發現你）；夜視儀只在下水道有用，不會讓敵人比較早發現你

export function helmetAtt(p, slot) {
  const id = p?.helmet?.att?.[slot];
  return id && Object.hasOwn(ATTACHMENTS, id) ? ATTACHMENTS[id] : null;
}

// 'nvg' 夜視儀、'lamp' 有燈、'dark' 什麼都沒有
export function lightOf(p) {
  if (!p) return 'dark';
  if (helmetAtt(p, 'nvg')) return 'nvg';
  if (helmetAtt(p, 'lamp')) return 'lamp';
  const cw = p.weapons ? currentWeapon(p) : null;
  return (cw?.def.viewMul ?? 1) > 1 ? 'lamp' : 'dark';
}

// 會發光的燈（0.63：下水道裡隊友看得到你的燈照的地方）：頭燈、手上的槍的戰術燈（夜視儀不會發光）。沒有燈是 null
export function lampFx(p) {
  const cw = p?.weapons ? currentWeapon(p) : null;
  if (!helmetAtt(p, 'lamp') && (cw?.def.viewMul ?? 1) <= 1) return null;
  const fx = lightFx(p);
  return { view: fx.view, cone: fx.cone };
}

// 平常看多遠、多寬、敵人多遠就注意到你：手上的槍（戰術燈）和頭燈取比較大的（不疊加）
export function lightFx(p) {
  const cw = p?.weapons ? currentWeapon(p) : null;
  const lamp = helmetAtt(p, 'lamp')?.fx ?? {};
  return {
    view: Math.max(cw?.def.viewMul ?? 1, lamp.view ?? 1),
    cone: Math.max(cw?.def.coneMul ?? 1, lamp.cone ?? 1),
    noticed: Math.max(cw?.def.noticedMul ?? 1, lamp.noticed ?? 1),
  };
}
