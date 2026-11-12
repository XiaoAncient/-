import { WEAPONS, RARITY, CALIBERS, ITEMS, GEAR } from '../data/items.js';
import { ARMORY, THROW_KIT, CLASSES, CLASS_IDS, DEPLOYS, HEIST, SKILL_TREES, SKILLS, TIER_NEED, MAX_LEVEL, DIFFS, heistBuy, heistEquip, heistLearn, heistRespec, cleanPick, cleanDiff, levelOf, armoryLevel, skillPoints, treePoints, skillCost } from '../data/heist.js';
import { heistAmmo, armorMax } from '../sim/heist.js';

// 安全屋的「搶劫準備」面板（0.64，畫在商人的框裡：shop.js 的 heist 模式）：
//   gear 分頁：選職業、武器庫（用贓款買槍、防彈衣，選要帶進去的；0.65 起要等級）
//   skills 分頁（0.65）：等級、經驗值、四棵技能樹（點數＋贓款學，重置錢全退）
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
// 0.71 投擲物欄：按哪個鍵、拿來做什麼
const THROW_TEXT = {
  throw_smoke: 'F 丟：一大團煙，誰都看不穿（搬袋子過大街、躲狙擊手）',
  throw_flash: 'V 丟：看得到的人好幾秒什麼都看不到（架槍的警察閃到就打不了你）',
  throw_molotov: 'X 丟：落地燒 8 秒（擋住門口、走廊，推進的警察過不來）',
};

export function renderHeistPrep(E, save, tab = 'gear') {
  const lv = levelOf(save.xp);
  const free = lv.level - skillPoints(save.skills);
  E.title.textContent = '搶劫準備';
  E.money.textContent = `${lv.level} 級　贓款：${money(save.cash)}`;
  const tabs = el('div', 'bench-tabs');
  for (const [id, name] of [['gear', '職業和武器庫'], ['skills', `技能樹${free > 0 ? `（還有 ${free} 點）` : ''}`]]) {
    const b = el('button', `bench-tab${tab === id ? ' on' : ''}`, name);
    b.dataset.kind = 'htab';
    b.dataset.tab = id;
    tabs.append(b);
  }
  const box = el('div', 'hs-prep');
  box.append(tabs);
  if (tab === 'skills') skillPage(box, save, lv, free);
  else gearPage(box, save, lv);
  E.body.replaceChildren(box);
  E.help.textContent = tab === 'skills'
    ? `一級 1 個技能點（${MAX_LEVEL} 級最多 ${MAX_LEVEL} 點），點數可以點任何一棵樹　第 2 層要這棵樹先點 ${TIER_NEED[1]} 點、第 3 層要 ${TIER_NEED[2]} 點　學一級要點數加贓款　重置技能錢全退　ESC 或 E 關閉`
    : `搶劫的贓款和主遊戲的錢分開　買了就是你的，死了也不會掉　越好的槍要越高的等級　子彈任務給（不用買）　急救包 ${HEIST.firstAid} 個、手榴彈 ${HEIST.grenades} 顆（投擲物欄再選一種）　生命不會自己回（急救包、醫療包）　ESC 或 E 關閉`;
}

function gearPage(box, save, lv) {
  const pick = cleanPick(save.pick);
  // 難度（0.67，單人練習用；伺服器的房間是房長在大廳選）
  box.append(el('h4', '', '難度（單人；伺服器的房間是房長在大廳選）'));
  const diffs = el('div', 'hs-diffs');
  DIFFS.forEach((d, i) => {
    const on = cleanDiff(save.diff) === i;
    const b = el('button', `bench-go${on ? ' on' : ''}`, `${d.name}${on ? '（選了）' : ''}　錢 ×${d.pay}　經驗 ×${d.xp}${lv.level < d.level ? `（要 ${d.level} 級）` : ''}`);
    b.dataset.kind = 'hdiff';
    b.dataset.id = String(i);
    b.disabled = on || lv.level < d.level;
    diffs.append(b);
  });
  box.append(diffs);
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
  // 買的按鈕：已經有就是「帶這把」；等級不夠、錢不夠就不能按
  const buyBtn = (kind, key, price, own, on, onText, pickText) => {
    const need = armoryLevel(kind, key);
    const b = el('button', 'bench-go', on ? onText : own ? pickText : lv.level < need ? `要 ${need} 級` : `買 ${money(price)}`);
    b.dataset.kind = own ? 'hpick' : 'hbuy';
    b.dataset.slot = kind;
    b.dataset.id = String(key);
    b.disabled = on || (!own && (save.cash < price || lv.level < need));
    return b;
  };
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
      row.append(name, el('span', 'hs-stat', `${CALIBERS[d.caliber] ?? d.caliber}　傷害 ${d.damage}${d.pellets > 1 ? `×${d.pellets}` : ''}　每分鐘 ${d.rpm} 發　彈匣 ${d.mag}　${d.auto ? '全自動' : '半自動'}${d.noise <= 10 ? '　消音' : ''}　（任務給的子彈：${ammo}${d.caliber === '12g' ? '＋獨頭彈' : ''}）`));
      row.append(buyBtn(kind, id, price, own, on, '帶著', '帶這把'));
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
    row.append(buyBtn('armor', c, price, own, on, '穿著', '穿這件'));
    box.append(row);
  });
  // 0.71 投擲物欄：手榴彈照樣帶，再選一種
  box.append(el('h4', '', `投擲物（G 手榴彈 ${HEIST.grenades} 顆照樣帶，再選一種帶進去；喘息、彈藥包每次補 1 個，特警掉的閃光彈撿得到）`));
  const none = el('div', `hs-row${pick.throw ? '' : ' on'}`);
  none.append(el('span', 'hs-name', '不帶'), el('span', 'hs-stat', '只帶手榴彈'), buyBtn('throw', '', 0, true, !pick.throw, '選了', '不帶'));
  box.append(none);
  for (const [id, price] of Object.entries(ARMORY.throw)) {
    const own = (save.throws ?? []).includes(id);
    const on = pick.throw === id;
    const row = el('div', `hs-row${on ? ' on' : ''}`);
    const name = el('span', 'hs-name', `${ITEMS[id].name} × ${THROW_KIT[id]}`);
    name.style.color = RARITY[ITEMS[id].rarity].color;
    row.append(name, el('span', 'hs-stat', THROW_TEXT[id] ?? ''));
    row.append(buyBtn('throw', id, price, own, on, '帶著', '帶這種'));
    box.append(row);
  }
}

// 技能樹：上面是等級、經驗值、重置；下面四棵樹並排，每棵三層
function skillPage(box, save, lv, free) {
  const head = el('div', 'hs-lvl');
  head.append(el('span', 'hs-lvname', `${lv.level} 級`), el('span', '', lv.level < MAX_LEVEL ? `經驗 ${lv.into.toLocaleString()} / ${lv.need.toLocaleString()}` : '滿級了'), el('span', '', `技能點：用了 ${skillPoints(save.skills)}、還有 ${free}`));
  const bar = el('div', 'bar hs-xpbar');
  const fill = el('div', 'bar-fill');
  fill.style.width = `${lv.need ? Math.round((lv.into / lv.need) * 100) : 100}%`;
  bar.append(fill);
  const reset = el('button', 'bench-go', '重置技能（錢全退）');
  reset.dataset.kind = 'hrespec';
  reset.disabled = !skillPoints(save.skills);
  head.append(bar, reset);
  box.append(head);
  const trees = el('div', 'hs-trees');
  for (const id of CLASS_IDS) {
    const col = el('div', 'hs-tree');
    col.append(el('div', 'hs-tname', `${CLASSES[id].name}（${treePoints(save.skills, id)} 點）`));
    for (const tier of [3, 2, 1]) {
      const spent = SKILL_TREES[id].filter((s) => s.tier < tier).reduce((n, s) => n + (save.skills[s.id] ?? 0), 0);
      const open = spent >= TIER_NEED[tier - 1];
      col.append(el('div', `hs-tier${open ? '' : ' locked'}`, `第 ${tier} 層${open ? '' : `（這棵樹先點 ${TIER_NEED[tier - 1]} 點）`}`));
      for (const s of SKILL_TREES[id].filter((q) => q.tier === tier)) {
        const now = save.skills[s.id] ?? 0;
        const card = el('div', `hs-skill lv${now}${open ? '' : ' locked'}`);
        card.append(el('div', 'hs-sname', `${s.name}${now === 2 ? '（精通）' : now === 1 ? '（基本）' : ''}`), el('div', `hs-stext${now >= 1 ? ' got' : ''}`, `基本：${s.text[0]}`), el('div', `hs-stext${now >= 2 ? ' got' : ''}`, `精通：${s.text[1]}`));
        if (now < 2) {
          const cost = skillCost(s.id, now + 1);
          const b = el('button', 'bench-go small', `${now ? '精通' : '學'} ${money(cost)}`);
          b.dataset.kind = 'hlearn';
          b.dataset.id = s.id;
          b.disabled = !open || free <= 0 || save.cash < cost;
          card.append(b);
        }
        col.append(card);
      }
    }
    trees.append(col);
  }
  box.append(trees);
}

// 點了面板上的按鈕：選職業、買、帶這一把、學技能、重置。回傳給 shop.say 的訊息 [文字, 是不是錯誤]（沒點到東西是 null）
export function clickHeistPrep(t, save) {
  if (t.disabled) return null;
  const k = t.dataset.kind;
  if (k === 'hcls') {
    const err = heistEquip(save, 'cls', t.dataset.id);
    return [err ?? `職業：${CLASSES[t.dataset.id]?.name}`, Boolean(err)];
  }
  if (k === 'hlearn') {
    const id = t.dataset.id;
    const err = heistLearn(save, id);
    return [err ?? `${SKILLS[id].name}：${save.skills[id] === 2 ? `精通了（${SKILLS[id].text[1]}）` : `學會了（${SKILLS[id].text[0]}）`}`, Boolean(err)];
  }
  if (k === 'hdiff') {
    const i = cleanDiff(Number(t.dataset.id));
    if (levelOf(save.xp).level < DIFFS[i].level) return [`要 ${DIFFS[i].level} 級才能選`, true];
    save.diff = i;
    return [`難度：${DIFFS[i].name}（警察更多、更痛；錢 ×${DIFFS[i].pay}、經驗 ×${DIFFS[i].xp}）`, false];
  }
  if (k === 'hrespec') {
    const back = heistRespec(save);
    return [`技能都重置了，退回 ${money(back)}`, false];
  }
  if (k !== 'hbuy' && k !== 'hpick') return null;
  const slot = t.dataset.slot;
  if (slot !== 'primary' && slot !== 'secondary' && slot !== 'armor' && slot !== 'throw') return null;
  const key = slot === 'armor' ? Number(t.dataset.id) : t.dataset.id;
  const err = k === 'hbuy' ? heistBuy(save, slot, key) : heistEquip(save, slot, key);
  const name = slot === 'armor' ? (key ? `${key} 級防彈衣` : '不穿防彈衣') : slot === 'throw' ? (key ? ITEMS[key]?.name ?? '' : '只帶手榴彈') : WEAPONS[key]?.name ?? '';
  return [err ?? (k === 'hbuy' ? `買了 ${name}，帶著它` : `帶著 ${name}`), Boolean(err)];
}
