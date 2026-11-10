import { WEAPONS, RARITY, CALIBERS, ITEMS, GEAR } from '../data/items.js';
import { ARMORY, CLASSES, CLASS_IDS, DEPLOYS, HEIST, heistBuy, heistEquip, cleanPick } from '../data/heist.js';
import { heistAmmo, armorMax } from '../sim/heist.js';

// 安全屋的「搶劫準備」面板（0.64，畫在商人的框裡：shop.js 的 heist 模式）：選職業、武器庫（用贓款買槍、防彈衣，選要帶進去的）。
// 改的是存檔的 heist（profile.heist），main.js 每秒存檔

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const money = (n) => `${n.toLocaleString()} 元`;
const ARMOR_NAMES = ['不穿', '布質防刺背心', '警用防彈衣', '軍用防彈衣', '重型防彈衣', '突擊插板背心', '重裝護甲'];
const ARMOR_ITEM = [null, 'armor_cloth', 'armor_police', 'armor_military', 'armor_heavy', 'armor_assault', 'armor_juggernaut'];

export function renderHeistPrep(E, save) {
  E.title.textContent = '搶劫準備';
  E.money.textContent = `贓款：${money(save.cash)}`;
  const box = el('div', 'hs-prep');
  const pick = cleanPick(save.pick);
  box.append(el('h4', '', '職業（出發前選一個：帶的部署物 B、免費的被動技能）'));
  const cls = el('div', 'hs-classes');
  for (const id of CLASS_IDS) {
    const c = CLASSES[id];
    const b = el('div', `hs-class${pick.cls === id ? ' on' : ''}`);
    b.dataset.kind = 'hcls';
    b.dataset.id = id;
    b.append(el('div', 'hs-cname', `${c.name}${pick.cls === id ? '（選了）' : ''}`), el('div', 'hs-cdesc', `部署物：${DEPLOYS[c.dep].name}　${c.desc}`), el('div', 'hs-cdesc', `被動：${c.passive}`));
    cls.append(b);
  }
  box.append(cls);
  const gunRows = (kind, title) => {
    box.append(el('h4', '', title));
    for (const [id, price] of Object.entries(ARMORY[kind])) {
      const d = WEAPONS[id];
      const own = save.guns.includes(id);
      const on = pick[kind] === id;
      const row = el('div', `hs-row${on ? ' on' : ''}`);
      const name = el('span', 'hs-name', d.name);
      name.style.color = RARITY[d.rarity].color;
      const ammo = ITEMS[heistAmmo(id)]?.name ?? '';
      row.append(name, el('span', 'hs-stat', `${CALIBERS[d.caliber] ?? d.caliber}　傷害 ${d.damage}${d.pellets > 1 ? `×${d.pellets}` : ''}　每分鐘 ${d.rpm} 發　彈匣 ${d.mag}　${d.auto ? '全自動' : '半自動'}　（任務給的子彈：${ammo}${d.caliber === '12g' ? '＋獨頭彈' : ''}）`));
      const b = el('button', 'bench-go', on ? '帶著' : own ? '帶這把' : `買 ${money(price)}`);
      b.dataset.kind = own ? 'hpick' : 'hbuy';
      b.dataset.slot = kind;
      b.dataset.id = id;
      b.disabled = on || (!own && save.cash < price);
      row.append(b);
      box.append(row);
    }
  };
  gunRows('primary', '主武器');
  gunRows('secondary', '副武器（倒地的時候用手槍還擊）');
  box.append(el('h4', '', '防彈衣（護甲條：被打到先扣這個，3 秒沒被打到回滿；越重走得越慢）'));
  ARMORY.armor.forEach((price, c) => {
    const own = c === 0 || save.armor.includes(c);
    const on = pick.armor === c;
    const row = el('div', `hs-row${on ? ' on' : ''}`);
    const name = el('span', 'hs-name', c ? `${c} 級 ${ARMOR_NAMES[c]}` : '不穿防彈衣');
    if (c) name.style.color = RARITY[ITEMS[ARMOR_ITEM[c]].rarity].color;
    const speed = GEAR[ARMOR_ITEM[c]]?.speedMul ?? 1;
    row.append(name, el('span', 'hs-stat', `護甲條 ${armorMax(c, null)}（執法者 ${armorMax(c, 'enforcer')}）${speed < 1 ? `　走路 −${Math.round((1 - speed) * 100)}%` : ''}`));
    const b = el('button', 'bench-go', on ? '穿著' : own ? '穿這件' : `買 ${money(price)}`);
    b.dataset.kind = own ? 'hpick' : 'hbuy';
    b.dataset.slot = 'armor';
    b.dataset.id = String(c);
    b.disabled = on || (!own && save.cash < price);
    row.append(b);
    box.append(row);
  });
  E.body.replaceChildren(box);
  E.help.textContent = `搶劫的贓款和主遊戲的錢分開　買了就是你的，死了也不會掉　子彈任務給（不用買）　急救包 ${HEIST.firstAid} 個、手榴彈 ${HEIST.grenades} 顆　生命不會自己回（急救包、醫療包）　ESC 或 E 關閉`;
}

// 點了面板上的按鈕：選職業、買、帶這一把。回傳給 shop.say 的訊息 [文字, 是不是錯誤]（沒點到東西是 null）
export function clickHeistPrep(t, save) {
  if (t.disabled) return null;
  const k = t.dataset.kind;
  if (k === 'hcls') {
    const err = heistEquip(save, 'cls', t.dataset.id);
    return [err ?? `職業：${CLASSES[t.dataset.id]?.name}`, Boolean(err)];
  }
  if (k !== 'hbuy' && k !== 'hpick') return null;
  const slot = t.dataset.slot;
  if (slot !== 'primary' && slot !== 'secondary' && slot !== 'armor') return null;
  const key = slot === 'armor' ? Number(t.dataset.id) : t.dataset.id;
  const err = k === 'hbuy' ? heistBuy(save, slot, key) : heistEquip(save, slot, key);
  const name = slot === 'armor' ? (key ? `${key} 級防彈衣` : '不穿防彈衣') : WEAPONS[key]?.name ?? '';
  return [err ?? (k === 'hbuy' ? `買了 ${name}，帶著它` : `帶著 ${name}`), Boolean(err)];
}
