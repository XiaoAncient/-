// 火車模式的工作台畫面（0.89，A 批）：在生活車廂的長桌按 E 打開（sim 送 tbench），E、ESC 關掉，走開了自動關
//   上面：全隊的木板、零件、材料，自己的布
//   做東西：每一個配方一張卡（名字、要什麼、效果）；不夠的灰掉，寫還缺什麼
//   詞條：手上那把近戰武器的詞條（✕ 拿掉），可以加的詞條一張卡（價格、效果）
//   一律用 textContent 畫字
import { tmFeelText } from '../data/trainmelee.js';
import { RECIPES, TAFFIX_COST, TAFFIX_KEYS, TMATS, SEW, TTOOL } from '../data/trainmelee.js';
import { ITEMS, MELEE, WEAPONS } from '../data/items.js';
import { AFFIXES, affixText } from '../data/affixes.js';
import { ZOMBIE_MELEE } from '../sim/combat.js';
import { meleeStats } from '../sim/stats.js';
import { nearBench, clothOf, slotsOf, missing, costText, affixCost, recipeNeed, recipeLock } from '../sim/traincraft.js';
import { passHas } from '../sim/trainpass.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// 近戰武器的一行說明：打殭屍一下多少、揮一下幾秒、距離、特殊效果
export function meleeLine(def) {
  const tags = [];
  if ((def.cleave ?? 1) > 1) tags.push(`一下打 ${def.cleave} 隻`);
  if (def.knock > 0) tags.push(`打退 ${Math.round(def.knock * 10) / 10} 格`);
  if (def.stun > 0) tags.push(`打暈 ${def.stun} 秒`);
  if (def.burn >= 1) tags.push('著火');
  else if (def.burn > 0) tags.push(`${Math.round(def.burn * 100)}% 著火`);
  if (def.slow > 0) tags.push(`變慢 ${def.slow} 秒`);
  if (def.light) tags.push('晚上照亮');
  const base = `一下 ${Math.round(def.damage * ZOMBIE_MELEE)}・${(def.windup + def.recover).toFixed(2)} 秒・距離 ${Math.round(def.reach * 10) / 10} 格`;
  return tags.length ? `${base}・${tags.join('、')}` : base;
}

const OTHER = {
  med_bandage_rough: '止血，慢慢回血（最多回到 50 生命）',
  throw_molotov: 'X 丟出去，落地燒 8 秒（殭屍走過去會著火）',
  ammo_bolt: '獵弩、自製十字弩的箭（射出去大部分撿得回來）',
  ammo_nail: '氣動釘槍的子彈',
  sew_pocket: '自己的背包 +2 格（每個人最多縫兩次）', // 1.9.0
  // 1.32.1 工作台新增的
  train_nailtrap: `背包點一下放在腳下：殭屍踩到受傷、變慢（踩 ${TTOOL.trap.uses} 次就壞）`, // 1.49.0 照 TTOOL（試玩：5 → 8 次）
  train_brace: '對著一扇窗在背包點一下：殭屍拆這扇要兩倍時間，撐到離開這一站',
  train_patch: '站在鍋爐旁邊在背包點一下：鍋爐 +60',
  throw_noise: 'Z 丟出去，響 8 秒把附近的殭屍引過去（不會爆炸）',
  coal_brick: '全隊燃料 +0.5（多的木板換燃料）',
  throw_pipebomb: 'G 丟出去，2.5 秒後爆炸（一般的殭屍炸得死）',
  train_armguard: '放在背包裡就有效：被咬、被抓少扣兩成',
  tammo_box: '全隊砲塔彈藥 +1 箱（60 發）',
  train_passguard: '站在乘客旁邊在背包點一下：他被咬只扣一半（穿到他下車）',
};

// 0.90 槍的一行說明：一發多少（打殭屍）、彈匣、聲音
export function gunLine(def) {
  const tags = [def.noise <= 10 ? '幾乎沒有聲音' : `聲音 ${def.noise} 格`];
  if (def.pierce > 0) tags.push(`打穿 ${def.pierce} 隻`);
  return `一發 ${def.damage}${def.pellets > 1 ? ` × ${def.pellets}` : ''}・彈匣 ${def.mag}・${tags.join('、')}`;
}

export class CraftUi {
  constructor(root, { onCraft, onAffix }) {
    this.onCraft = onCraft;
    this.onAffix = onAffix;
    this.el = el('div', 'train-ui tcraft');
    this.el.hidden = true;
    this.title = el('div', 'tu-title', '工作台');
    this.head = el('div', 'tc-head');
    this.body = el('div', 'tc-body');
    const nav = el('div', 'tu-nav');
    const close = el('button', 'small', '關掉（E / ESC）');
    close.addEventListener('click', () => this.close());
    nav.append(close);
    this.el.append(this.title, this.head, this.body, nav);
    root.append(this.el);
    this.open = false;
    this.key = '';
  }

  show() {
    this.open = true;
    this.el.hidden = false;
    this.key = '';
  }

  close() {
    this.open = false;
    this.el.hidden = true;
  }

  // 每一幀（main.js）：死了、倒地、走開了就關掉；內容變了才重畫
  update(world) {
    if (!this.open) return;
    const T = world.zm?.train;
    const p = world.player;
    if (!T || !p || p.dead || p.downed || !nearBench(p, world)) { // 1.36.1 審查：沒傳 world 只認得生活車廂那一台（工作車廂的打開下一步就關掉）
      this.close();
      return;
    }
    this.smith = passHas(world, 'smith'); // 0.94 鐵匠在車上：詞條便宜三成
    this.world = world; // 0.99 醫療車廂（繃帶的配方）
    const key = JSON.stringify([T.run.steel ?? 0, T.run.fuel ?? 0, (T.lay ?? null)?.cars?.map((c) => c.type) ?? [], T.wood, T.run.parts ?? 0, T.run.mats ?? {}, clothOf(p), p.melee?.id ?? null, p.melee?.aff ?? null, p.inv.map((it) => it.id), this.smith, p.sewn ?? 0]); // 1.9.0 縫過幾次
    if (key === this.key) return;
    this.key = key;
    this.render(T, p);
  }

  render(T, p) {
    const mats = TMATS.map((m) => `${m.name} ${T.run.mats?.[m.k] ?? 0}`).join('　');
    this.head.replaceChildren(
      el('div', 'tc-res', `全隊：木板 ${T.wood}　零件 ${T.run.parts ?? 0}　鐵板 ${T.run.steel ?? 0}　｜　你的乾淨的布 ${clothOf(p)}`), // 1.32.1 鐵板
      el('div', 'tc-mats', `材料：${mats}`),
    );
    // 做東西
    const grid = el('div', 'tc-grid');
    RECIPES.forEach((r, i) => {
      const d = ITEMS[r.id] ?? { name: r.name }; // 1.9.0 縫口袋不是東西
      const need = recipeNeed(this.world, r); // 0.99 醫療車廂：簡易繃帶少用一塊布
      const miss = missing(T, p, need);
      const b = el('button', 'tu-card');
      b.append(el('div', 'tu-card-name', r.n > 1 ? `${d.name} ×${r.n}` : d.name), el('div', 'tu-card-desc', costText(need)), el('div', 'tc-fx', MELEE[r.id] ? meleeLine(MELEE[r.id]) : WEAPONS[r.id] ? gunLine(WEAPONS[r.id]) : OTHER[r.id] ?? ''));
      if (MELEE[r.id]) b.append(el('div', 'tc-fx', tmFeelText(r.id))); // 0.93 輕重、重擊
      const full = r.sew && (p.sewn ?? 0) >= SEW.max; // 1.9.0 縫滿了
      const lock = recipeLock(this.world, r); // 1.32.1 要掛著工作車廂
      if (lock) b.append(el('div', 'tc-miss', lock));
      else if (full) b.append(el('div', 'tc-miss', `縫滿了（${SEW.max} 次）`));
      else if (miss.length) b.append(el('div', 'tc-miss', `還缺：${miss.join('、')}`));
      b.disabled = miss.length > 0 || full || Boolean(lock);
      b.addEventListener('click', () => this.onCraft?.(i));
      grid.append(b);
    });
    // 詞條：手上那把近戰武器
    const m = p.melee && MELEE[p.melee.id] ? p.melee : null;
    const aff = el('div', 'tc-affix');
    if (!m) aff.append(el('div', 'tu-note', '手上沒有近戰武器：拿著近戰武器（3）才能加詞條'));
    else {
      const slots = slotsOf(m.id);
      const list = m.aff ?? [];
      aff.append(el('div', 'tc-weapon', `手上：${ITEMS[m.id].name}（${MELEE[m.id].crafted ? '自己做的' : '搜到的'}，詞條 ${list.length}/${slots} 格）　${meleeLine(meleeStats(m))}`));
      aff.append(el('div', 'tc-fx', tmFeelText(m.id))); // 0.93 輕重、重擊
      const cur = el('div', 'tc-cur');
      for (const a of list) {
        const b = el('button', 'small tc-off', `✦ ${affixText(a)}　✕ 拿掉`);
        b.addEventListener('click', () => this.onAffix?.(TAFFIX_KEYS.indexOf(a.k), true));
        cur.append(b);
      }
      if (!list.length) cur.append(el('div', 'tc-none', '還沒有詞條'));
      aff.append(cur);
      const cards = el('div', 'tc-grid');
      TAFFIX_KEYS.forEach((k, i) => {
        const has = list.some((a) => a.k === k);
        const need = affixCost(k, this.smith);
        const miss = missing(T, p, need);
        const full = list.length >= slots;
        const b = el('button', 'tu-card');
        b.append(el('div', 'tu-card-name', AFFIXES[k].name), el('div', 'tu-card-desc', costText(need) + (this.smith ? '（鐵匠便宜三成）' : '')), el('div', 'tc-fx', AFFIXES[k].text(AFFIXES[k].values[0])));
        const why = has ? '已經有了' : full ? '詞條格滿了：先拿掉一條' : miss.length ? `還缺：${miss.join('、')}` : '';
        if (why) b.append(el('div', 'tc-miss', why));
        b.disabled = Boolean(why);
        b.addEventListener('click', () => this.onAffix?.(i, false));
        cards.append(b);
      });
      aff.append(cards);
    }
    this.body.replaceChildren(el('div', 'tc-sec', '做東西'), grid, el('div', 'tc-sec', '近戰武器的詞條（花零件）'), aff);
  }
}
