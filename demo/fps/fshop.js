// 安全屋的面板：商人、工作檯、裝彈台用原版的（src/ui/shop.js，規則、價錢、按鈕都一樣），這裡換樣子（shop.css）、按鍵、第一人稱不一樣的說明
// 地圖桌、牆上的筆記是自己寫的：只有霧嵐林場、只有搜打撤
import { ShopUI } from '../../src/ui/shop.js';
import { ITEMS, AMMO, GEAR, MEDS, CALIBERS } from '../../src/data/items.js';
import { MAPS } from '../../src/data/maps.js';
import { EXTRACT_HOLD, RAID_TIME } from '../../src/data/raid.js';
import { armorResult, BLEED, BACKSTAB, FRACTURE } from '../../src/sim/combat.js';
import { DEFAULT_SEED } from '../../src/config.js';
import { createWorld } from '../../src/sim/world.js';
import { GUNPLAY } from './fdata.js';
import { BLANK, fillTip, placeTip } from './fbag.js';
import { drawForest } from './fmap.js';
import { pic } from './ficons.js';

const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const TABS = [['map', MAPS.forest.name], ['guide', '基礎知識']];
const QUIET = ['repair', 'tab', 'upgrade', 'reroll', 'refine', 'craft', 'craftatt', 'craftmed', 'aid', 'dismantle', 'ins', 'unins', 'insback', 'rtab', 'fieldcraft']; // 按鈕：沒有說明
const TITLE = { trade: '商人', bench: '工作檯', reload: '裝彈台', read: '地圖和筆記' };

// 原版的句子裡，第一人稱不一樣的：按鍵、神射詞條、沒有的地圖、連線才有的
export const reword = (s) =>
  s
    .replace(/ESC、E 或 Tab 關閉|ESC 或 E 關閉/, 'F、Tab 或 Esc 關閉')
    .replace(/爆頭率 \+(\d+)%/g, (_, v) => `爆頭傷害 +${v * GUNPLAY.deadeye}%`)
    .replace('，但被別人撿走就回不來', '')
    .replace('（被別人撿走就沒有）', '')
    .replace('（單人）', '')
    .replace('按 E', '按 F')
    .replace('；炸藥庫、火藥庫裡最多', '；炸藥庫裡最多')
    .replace('祠主、工頭、王牌狙擊手一定有', '祠主一定有')
    .replace('炸藥庫、火藥庫內室', '炸藥庫內室')
    .replace('（炸藥庫、火藥庫、獵人小屋、槍械店、下水道的倉庫）', '（炸藥庫、獵人小屋）')
    .replace('醫院、療養院最多', '療養院最多')
    .replace('醫院、精神病院、療養院比較多', '療養院比較多');

// 整張地圖：地圖桌、出發的面板共用一張，第一次看的時候才畫
let chart = null;
export function forestChart() {
  if (!chart) {
    chart = make('canvas', 'read-img');
    setTimeout(() => drawForest(chart, createWorld(DEFAULT_SEED, null, { map: 'forest' })), 30);
  }
  return chart;
}

export class Shop extends ShopUI {
  constructor(root) {
    super(root, BLANK);
    this.el.help.classList.add('inv-help');
  }

  show(mode, sub) {
    if (mode !== 'read') return super.show(mode, sub);
    this.mode = 'read';
    this.readTab = sub === 'guide' ? 'guide' : 'map';
    this.root.hidden = false;
    this.sig = '';
    super.say('');
  }
  say(text, bad = false) {
    super.say(reword(text), bad);
  }

  cell(it, attrs, extra) {
    const box = super.cell(it, attrs, extra);
    const d = extra ? box.firstChild : box;
    const def = ITEMS[it.id];
    d.querySelector('img').replaceWith(pic(it.id, def.name) ?? '');
    d.append(make('span', 'nm', def.name));
    if (it.max && it.dur / it.max < 0.35) d.classList.add('worn');
    return box;
  }

  render() {
    super.render();
    const { root, el: E } = this;
    root.dataset.mode = this.mode;
    E.title.textContent = TITLE[this.mode] ?? E.title.textContent;
    E.help.textContent = reword(E.help.textContent);
    if (this.mode === 'read') return;
    // 名字用淺色，稀有度看旁邊格子的色角
    for (const q of E.body.querySelectorAll('.bench-name')) q.style.color = '';
    for (const q of E.body.querySelectorAll('.bench-aff, .bench-info > div, .t-desc, .aid-text, .ins-box > h4')) if (!q.children.length) q.textContent = reword(q.textContent);
  }

  renderRead() {
    const E = this.el;
    E.money.textContent = '';
    const bar = make('div', 'bench-tabs');
    for (const [k, name] of TABS) {
      const b = make('button', `bench-tab${this.readTab === k ? ' on' : ''}`, name);
      Object.assign(b.dataset, { kind: 'rtab', tab: k });
      bar.append(b);
    }
    const wrap = make('div', 'read-wrap');
    wrap.append(bar, this.readTab === 'guide' ? guidePage() : this.mapPage());
    E.body.replaceChildren(wrap);
    E.help.textContent = 'F、Tab 或 Esc 關閉';
  }
  mapPage() {
    const box = make('div', 'read-map');
    const d = MAPS.forest;
    const side = make('div', 'read-side');
    side.append(make('p', 'read-p', d.desc), make('h4', 'read-h', '撤離點'));
    for (const e of d.extracts) side.append(make('p', 'read-p', `${e.id} ${e.name}：${reword(e.desc ?? '')}`));
    side.append(make('h4', 'read-h', '要注意的'));
    for (const n of [...(d.notes ?? []), '樹、箱子、敵人的位置每一局不一樣', '炸藥庫、獵人小屋裡有裝彈台，可以用身上的火藥做子彈']) side.append(make('p', 'read-p', n));
    box.append(forestChart(), side);
    return box;
  }

  onClick(e) {
    const t = e.target.closest?.('[data-kind="rtab"]');
    if (!t) return super.onClick(e);
    e.preventDefault();
    this.readTab = t.dataset.tab === 'guide' ? 'guide' : 'map';
    this.sig = '';
    this.update(this.world, this.profile);
  }

  onHover(e) {
    if (!this.world || !this.open) return;
    const t = e.target.closest('[data-kind]');
    const found = t && !QUIET.includes(t.dataset.kind) ? this.itemAt(t) : null;
    if (!found) return this.hideTip();
    fillTip(this.el.tip, { ...found.it, n: found.it.n ?? 1 }, found.price ? [make('div', 't-price', found.price)] : []);
    placeTip(this.el.tip, this.root, e);
  }
}

// 牆上的筆記。數字從遊戲的資料算出來，平衡改了這裡跟著變
export function guidePage() {
  const box = make('div', 'read-guide');
  const h = (t) => box.append(make('h4', 'read-h', t));
  const p = (t) => box.append(make('p', 'read-p', t));

  h('撤離');
  p(`一局 ${RAID_TIME / 60} 分鐘。走到開著的撤離點站滿 ${EXTRACT_HOLD} 秒，身上的東西就全部帶回來。死了、時間到了，身上的東西都沒了。`);
  p('安全包裡的東西死了也帶得出去。沒帶進去的東西留在倉庫，很安全。出發前可以在商人那裡幫裝備買保險，死了會送回來。');

  h('子彈和護甲');
  p('看子彈的「穿甲等級」和護甲的「等級」差多少。打身體看防彈衣，打頭看頭盔。護甲會越打越破，耐久歸零就沒有用了。近戰武器不管護甲。');
  const wrap = make('div', 'read-scroll');
  const table = make('table', 'read-table');
  const classes = [1, 2, 3, 4, 5, 6];
  const row = (cells) => {
    const tr = make('tr');
    tr.append(...cells);
    table.append(tr);
  };
  row([make('th', '', '子彈（穿甲）'), ...classes.map((c) => make('th', '', `${c} 級甲`))]);
  const ammo = Object.entries(AMMO).sort(([, a], [, b]) => (a.caliber === b.caliber ? a.pen - b.pen : String(a.caliber).localeCompare(String(b.caliber))));
  for (const [id, a] of ammo) {
    row([make('td', 'read-ammo', `${ITEMS[id].name}（${a.pen}）`), ...classes.map((c) => {
      const r = armorResult(a.pen, c);
      const pct = Math.round((r.factor ?? 0) * 100);
      return r.bounce ? make('td', 'read-bad', '彈開') : r.flat !== undefined ? make('td', 'read-bad', '1 點') : make('td', pct >= 90 ? 'read-good' : pct >= 60 ? 'read-ok' : 'read-bad', `${pct}%`);
    })]);
  }
  wrap.append(table);
  box.append(wrap);
  const gear = (cat) => Object.entries(GEAR).filter(([id]) => ITEMS[id].cat === cat && !ITEMS[id].zombieOnly).sort((a, b) => a[1].cls - b[1].cls).map(([id, g]) => `${g.cls} 級 ${ITEMS[id].name}`).join('、');
  p(`防彈衣：${gear('armor')}。`);
  p(`頭盔：${gear('helmet')}。`);
  p(`口徑：${Object.values(CALIBERS).join('、')}。槍只能用自己口徑的子彈，按 T 換子彈種類。靶場的假人穿著 1～6 級的防彈衣，可以試。`);

  h('流血和治療');
  p(`中彈可能會流血：護甲擋完還有 ${BLEED.min} 點以上的傷害才會，傷害越高越容易。流血的時候每 3 秒掉 1 點生命。`);
  p(`能止血的：${Object.keys(MEDS).filter((id) => MEDS[id].stopBleed).map((id) => ITEMS[id].name).join('、')}。按 H 自動挑最適合的，4～8 是快捷欄。`);
  p(`身體中彈、護甲擋完還有 ${FRACTURE.min} 點以上的傷害，可能會骨折。腳骨折不能跑，手骨折開槍會不準，要用夾板治。`);

  h('投擲物');
  p('G 手榴彈、V 閃光彈、X 汽油彈、B 煙霧彈，往看的地方丟。閃光彈自己看到也會白掉，背對著比較輕。');

  h('偷偷摸摸');
  p('蹲下（C）、趴下（Z）、不動，都比較慢被發現，開槍也比較穩。準星旁邊的弧線指著正在注意你的人。');
  p(`近戰從背後砍沒發現你的敵人，傷害 ×${BACKSTAB.mult}（Boss ×${BACKSTAB.boss}）。`);
  p('消音槍、弩的聲音很小。敵人倒地有聲音，旁邊的同伴會過來看。');
  return box;
}
