// 第一人稱的背包、搜刮介面：點擊、拖曳、指令全部用原版的（src/ui/inventory.js），這裡只換版面和樣子（bag.css）
import { InventoryUI, describe } from '../../src/ui/inventory.js';
import { ITEMS, RARITY, CALIBER_NAME, CATEGORY_NAME, headshotMult } from '../../src/data/items.js';
import { attList } from '../../src/data/attachments.js';
import { weaponStats } from '../../src/sim/stats.js';
import { capacity, secureSlots } from '../../src/sim/inventory.js';
import { usedSlots } from '../../src/sim/stash.js';
import { containerName } from '../../src/sim/containers.js';
import { GUNPLAY } from './fdata.js';
import { hasPic, pic } from './ficons.js';

const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
// 圖用 ficons.js 的，原版的像素圖用不到：先給一張空白的
export const BLANK = new Proxy({}, { get: () => 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });
// 空的裝備格：淡淡的影子，看得出來是放什麼的
const GHOST = { w0: 'rifle_ar', w1: 'pistol_service', melee: 'melee_knife', armor: 'armor_military', helmet: 'helmet_military', backpack: 'bag_military' };
// 箱子裡面是什麼做的（bag.css 的底圖）
const INSIDE = { stashbox: 'wood', crate: 'wood', cabinet: 'wood', stash: 'wood', corpse: 'cloth', pile: 'dirt', medbox: 'metal', gunbox: 'green', safe: 'metal' };
export const insideOf = (kind) => INSIDE[kind] ?? 'cloth';

// 原版的說明有幾句在第一人稱不對：爆頭率（這裡瞄到頭就算）、子彈速度和散佈（fdata.js 的 GUNPLAY 改過）、按鍵
export function notes(it) {
  const d = ITEMS[it.id];
  const w = d.cat === 'weapon' ? weaponStats(it) : null;
  const k = d.pellets > 1 ? GUNPLAY.pellet : null;
  return describe(it).map((s) =>
    s
      .replace(/^(✦ .*)爆頭率 \+(\d+)%/, (_, a, v) => `${a}爆頭傷害 +${v * GUNPLAY.deadeye}%`)
      .replace(/^爆頭率 .*?）　/, () => `爆頭 ×${headshotMult(d)}（瞄到頭就算）　`)
      .replace(/子彈速度 [\d.]+/, () => `子彈速度 ${Math.round(d.speed * GUNPLAY.speedMul)} 公尺/秒`)
      .replace(/^散佈 .*?）/, () => `散佈 ${(w.spread * (k ?? GUNPLAY.hip)).toFixed(1)}°（瞄準 ${(w.aimSpread * (k ?? GUNPLAY.aim)).toFixed(1)}°）`)
      .replace(/^F 丟出去/, 'B 丟出去')
      .replace('面向門按 E', '面向門按 F'),
  );
}
// 一行說明拆成一格一格：「傷害 28　射速 600 發/分」→ [['傷害', '28'], ['射速', '600 發/分']]，拆不開的整句留著 [null, 句子]
export function rowsOf(line) {
  const parts = line.split('　');
  const out = parts.map((s) => /^(\p{Script=Han}{2,5}) ([^，。]+)$/u.exec(s)?.slice(1, 3) ?? [null, s]);
  return out.some(([k]) => k) ? out : [[null, line]];
}
// 操作提示：[按鍵, 做什麼]
export function helpOf(looting, safe = false) {
  if (safe) return looting
    ? [['左鍵', '從倉庫拿走'], ['右鍵', '背包的放進倉庫'], ['Shift＋左鍵', '放進安全包'], ['Ctrl＋左鍵', '拿一半、槍退彈'], ['拖曳', '移動'], ['F／Tab／Esc', '關閉']]
    : [['左鍵', '使用、裝備'], ['右鍵', '放進倉庫'], ['Shift＋左鍵', '放進、拿出安全包'], ['Ctrl＋左鍵', '切一半、槍退彈'], ['拖曳', '移動，拖到外面放進倉庫'], ['F／Tab／Esc', '關閉']];
  return looting
    ? [['左鍵', '拿走'], ['Shift＋左鍵', '放進安全包'], ['Ctrl＋左鍵', '拿一半、槍退彈'], ['右鍵', '背包的放進箱子'], ['拖曳', '移動'], ['F／Tab／Esc', '關閉']]
    : [['左鍵', '使用、裝備'], ['右鍵', '丟在地上'], ['Shift＋左鍵', '放進、拿出安全包'], ['Ctrl＋左鍵', '切一半、槍退彈'], ['拖曳', '移動，拖到外面丟掉'], ['F／Tab／Esc', '關閉']];
}

// 物品說明（背包、商人、工作檯共用）：上面大圖，數字一格一格排好。more：最後面再加的
export function fillTip(tip, it, more = []) {
  const d = ITEMS[it.id];
  const head = make('div', 't-head');
  const photo = pic(it.id, '', d.cat === 'weapon' && hasPic(it.id, 'guns') ? 'guns' : 'items');
  const name = make('div', 't-name', d.name);
  head.append(...(photo ? [photo] : []), name, make('div', 't-sub', `${RARITY[d.rarity].name}・${CATEGORY_NAME[d.cat]}`));
  const stats = make('div', 't-stats');
  for (const [k, v] of notes(it).flatMap(rowsOf)) {
    if (k) stats.append(make('span', '', k), make('b', '', v));
    else stats.append(make('p', /^[✦◆]/.test(v) ? 'mark' : '', v));
  }
  tip.className = `tooltip r-${d.rarity}`;
  tip.replaceChildren(head, stats, make('div', 't-desc', d.desc), ...more);
  tip.hidden = false;
}
// 放在滑鼠旁邊，不超出畫面
export function placeTip(tip, root, e) {
  const r = root.getBoundingClientRect();
  const x = e.clientX - r.left + 18;
  const y = e.clientY - r.top + 14;
  tip.style.left = `${x + tip.offsetWidth + 6 > r.width ? Math.max(4, x - tip.offsetWidth - 36) : x}px`;
  tip.style.top = `${Math.max(4, Math.min(y, r.height - tip.offsetHeight - 6))}px`;
}

export class Bag extends InventoryUI {
  constructor(root) {
    super(root, BLANK);
    const $ = (s) => root.querySelector(s);
    // 三欄：身上、背包（安全包、快捷欄）、箱子
    const body = make('section', 'inv-body');
    const [title] = root.querySelectorAll('.inv-self h3');
    title.textContent = '身上';
    body.append(title, this.el.equip);
    $('.inv-self').append(this.el.quickRow);
    $('.inv-panel').prepend(body);
    this.el.secTitle.querySelector('.sec-note').textContent = '死了也帶得出去';
    this.el.quickRow.querySelector('.sec-note').textContent = '把醫療用品拖進來，按 4～8 使用';
    for (const h of root.querySelectorAll('h3')) h.classList.add('head');
    this.el.help.replaceChildren();
    this.bar = make('div', 'cap-bar');
    this.bar.append(make('i'));
    this.el.invGrid.before(this.bar);
    this.found = [null, 0]; // 上次畫的箱子、搜到第幾件：剛搜到的那一格閃一下
  }

  // 格子：圖、名字、數量，稀有度是右上角的色角
  cell(it, attrs) {
    const d = super.cell(it, attrs);
    const def = ITEMS[it.id];
    d.querySelector('img').replaceWith(pic(it.id, def.name) ?? '');
    d.append(make('span', 'nm', def.name));
    if (it.max && it.dur / it.max < 0.35) d.classList.add('worn');
    return d;
  }

  render(p, c) {
    this.safe = Boolean(this.world?.safehouse);
    super.render(p, c);
    const E = this.el;
    for (const box of E.equip.children) this.dress(box, p);
    const [used, cap] = [p.inv.length, capacity(p)];
    E.cap.textContent = `${used} / ${cap}`;
    this.bar.firstChild.style.width = `${Math.min(100, (used / Math.max(1, cap)) * 100)}%`;
    this.bar.classList.toggle('full', used >= cap);
    E.secCap.textContent = `${p.secure?.length ?? 0} / ${secureSlots(p)}`;
    E.side.hidden = !c;
    if (c) {
      const busy = c.revealed < c.items.length;
      E.otherTitle.replaceChildren(containerName(c), ' ', make('span', 'cap', busy ? `搜索中 ${c.revealed} / ${c.items.length}` : c.kind === 'stashbox' ? `${usedSlots(c.items)} / ${c.capacity} 格　子彈、貴重品、醫療品不佔格` : c.items.length ? `${c.items.length} 件` : '空的'));
      E.other.dataset.inside = insideOf(c.kind);
      const [id, n] = this.found;
      if (id === c.id && c.revealed > n) E.lootGrid.children[c.revealed - 1]?.classList.add('fresh');
      this.found = [c.id, c.revealed];
    } else this.found = [null, 0];
    E.help.replaceChildren(...helpOf(Boolean(c), this.safe).map(([k, s]) => {
      const q = make('span');
      q.append(make('kbd', '', k), s);
      return q;
    }));
    if (this.drag) this.markZones();
  }

  // 裝備格：槍放側面的大圖，旁邊寫口徑、子彈、配件
  dress(box, p) {
    const k = box.dataset.slot;
    const gun = k === 'w0' || k === 'w1';
    const cell = box.querySelector('.cell');
    box.classList.toggle('gun', gun);
    const it = k === 'w0' ? p.weapons[0] : k === 'w1' ? p.weapons[1] : p[k];
    if (!it) {
      const shade = pic(GHOST[k], '', gun ? 'guns' : 'items');
      if (shade) cell.append(shade);
      return;
    }
    if (!gun) return;
    const wide = pic(it.id, ITEMS[it.id].name, 'guns');
    if (wide) cell.querySelector('.pic').replaceWith(wide);
    for (const q of cell.querySelectorAll('.n, .att')) q.remove();
    const d = ITEMS[it.id];
    const info = make('span', 'load');
    info.append(make('b', '', String(it.mag)), ` / ${weaponStats(it).mag}`, make('em', '', it.ammoId ? ITEMS[it.ammoId].name : CALIBER_NAME[d.caliber]));
    const parts = make('span', 'parts');
    for (const a of attList(it)) {
      const q = pic(a.id, ITEMS[a.id].name);
      if (q) parts.append(q);
    }
    cell.append(info, parts);
  }

  // 正在搜的那一格：外圈慢慢轉滿
  updateProgress(c) {
    super.updateProgress(c);
    const bar = this.el.lootGrid.querySelector('.prog');
    if (bar) bar.parentElement.style.setProperty('--p', bar.style.width || '0%');
  }

  startDrag(src) {
    super.startDrag(src);
    const g = this.drag?.ghost;
    if (!g) return;
    const { id } = this.drag.it;
    const gun = hasPic(id, 'guns');
    g.classList.toggle('gun', gun);
    g.querySelector('img').replaceWith(pic(id, '', gun ? 'guns' : 'items') ?? '');
  }

  onHover(e) {
    super.onHover(e);
    const tip = this.el.tip;
    const it = tip.hidden ? null : this.itemAt(e.target);
    if (!it) return;
    fillTip(tip, it, [...tip.querySelectorAll('.t-sub')].slice(1)); // 後面放原版的提示（安全包、退彈、快捷欄）
    placeTip(tip, this.root, e);
  }
}
