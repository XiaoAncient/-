// 1.0.0 機務段的面板（火車模式的畫面按「機務段」打開；畫在商人的框裡：shop.js 的 tdepot 模式，跟搶劫準備一樣）
//   天賦：用自己的里程學（存檔的 profile.train；安全屋每秒存檔），加入火車的房間時帶給房主
//   1.1.0 車頭：用自己的里程解鎖；你當房長的時候在大廳選這一趟開哪一個
//   之後（G 批的下一步）：霧濃度、出發升級
import { TALENTS, TALENT_IDS, TALENT_MAX, TALENT_COST, cleanTal, talentCost, learnTalent, LOCOS, LOCO_IDS, hasLoco, unlockLoco, FOG, cleanFog, UPS, UP_IDS, cleanUps, unlockUp, BLUEPRINTS, BP_IDS, cleanBps, unlockBp } from '../data/trainmeta.js';
import { START_CAR } from '../data/train.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// tab：tal 天賦、loco 車頭（1.1.0 分兩頁：一頁放不下）
export function renderTrainDepot(E, save, tab = 'tal') {
  const tal = cleanTal(save?.tal);
  const miles = save?.miles ?? 0;
  E.title.textContent = '機務段';
  E.money.textContent = `你的里程：${miles}`;
  const box = el('div', 'hs-prep');
  const tabs = el('div', 'bench-tabs');
  for (const [id, name] of [['tal', '天賦'], ['loco', '車頭'], ['bp', '藍圖'], ['start', '出發'], ['fog', '霧濃度']]) {
    const b = el('button', `bench-tab${tab === id ? ' on' : ''}`, name);
    b.dataset.kind = 'ttab';
    b.dataset.tab = id;
    tabs.append(b);
  }
  box.append(tabs);
  if (tab === 'loco') locoPage(box, save, miles);
  else if (tab === 'bp') bpPage(box, save, miles); // 1.43.0
  else if (tab === 'fog') fogPage(box, save);
  else if (tab === 'start') startPage(box, save, miles);
  else talentPage(box, tal, miles);
  E.body.replaceChildren(box);
  E.help.textContent = tab === 'start'
    ? '出發升級是你解鎖的，房間裡有人解鎖就算（大家的出發準備一樣）；加掛、升級一節是房長在大廳選、開始的時候花房長的里程　ESC 或 E 關閉'
    : tab === 'fog'
    ? '霧濃度不用里程：通關一次開下一級（最多 10 級），你當房長的時候在大廳選；一級一級疊上去，每高一級里程多一成　ESC 或 E 關閉'
    : tab === 'bp'
    ? '藍圖照房長解鎖的：你當房長的時候，這一趟全隊都能蓋（空的砲塔座按 B 換種類）；解鎖了就一直有　ESC 或 E 關閉'
    : tab === 'loco'
    ? '車頭照房長解鎖的：你當房長的時候，在大廳按開始之前選這一趟開哪一個（每一種有好處也有壞處）　ESC 或 E 關閉'
    : `里程：每走一站、守住精英的站、打倒 Boss、乘客平安下車、通關都會拿到（每個人自己存）　第 1～${TALENT_MAX - 1} 級 ${TALENT_COST.slice(0, -1).join('／')} 里程、最終升級 ${TALENT_COST[TALENT_COST.length - 1]} 里程，學了就一直有，進火車的房間自動帶著　ESC 或 E 關閉`;
}

function talentPage(box, tal, miles) {
  box.append(el('h4', '', `天賦（自己的：只加在你身上，每一種 ${TALENT_MAX - 1} 級＋最終升級；最終升級要先學滿前面 ${TALENT_MAX - 1} 級）`));
  const cols = el('div', 'hs-trees');
  for (const id of TALENT_IDS) {
    const T = TALENTS[id];
    const now = tal[id];
    const col = el('div', 'hs-tree');
    col.append(el('div', 'hs-tname', `${T.name}（${now} / ${TALENT_MAX} 級）`));
    for (let n = 1; n <= TALENT_MAX; n++) {
      const fin = n === TALENT_MAX; // 1.16.0 最終升級：金色的框
      const card = el('div', `hs-skill${now >= n ? ' lv2' : n === now + 1 ? ' lv1' : ''}${fin ? ' final' : ''}`);
      card.append(el('div', 'hs-sname', `${fin ? `最終升級「${T.final}」` : `第 ${n} 級`}${now >= n ? '（學了）' : ''}`), el('div', `hs-stext${now >= n ? ' got' : ''}`, fin ? T.finalText : T.text(n)));
      if (n === now + 1) {
        const cost = talentCost(tal, id);
        const b = el('button', 'bench-go small', `學（${cost} 里程）`);
        b.dataset.kind = 'ttal';
        b.dataset.id = id;
        b.disabled = miles < cost;
        card.append(b);
      }
      col.append(card);
    }
    cols.append(col);
  }
  box.append(cols);
}

// 1.1.0 車頭：解鎖了的，你當房長的時候在大廳選
function locoPage(box, save, miles) {
  box.append(el('h4', '', '車頭（解鎖了的，你當房長的時候在大廳選；每一種有好處也有壞處）'));
  for (const id of LOCO_IDS) {
    const L = LOCOS[id];
    const own = hasLoco(save?.locos, id);
    const row = el('div', `hs-row${own ? ' on' : ''}`);
    row.append(el('span', 'hs-name', L.name), el('span', 'hs-stat', `好處：${L.good}　壞處：${L.bad}`));
    if (own) row.append(el('span', 'hs-own', id === 'steam' ? '一開始就有' : '解鎖了'));
    else {
      const b = el('button', 'bench-go small', `解鎖（${L.cost} 里程）`);
      b.dataset.kind = 'tloco';
      b.dataset.id = id;
      b.disabled = miles < L.cost;
      row.append(b);
    }
    box.append(row);
  }
}

// 1.43.0 藍圖：解鎖了的，你當房長的時候這一趟全隊都能蓋
function bpPage(box, save, miles) {
  box.append(el('h4', '', '砲塔的藍圖（解鎖了就一直有；你當房長的時候，這一趟全隊都能蓋：空的砲塔座按 B 換種類）'));
  const own = cleanBps(save?.bps);
  for (const id of BP_IDS) {
    const P = BLUEPRINTS[id];
    const has = own.includes(id);
    const row = el('div', `hs-row${has ? ' on' : ''}`);
    row.append(el('span', 'hs-name', P.name), el('span', 'hs-stat', P.desc));
    if (has) row.append(el('span', 'hs-own', '解鎖了'));
    else {
      const b = el('button', 'bench-go small', `解鎖（${P.cost} 里程）`);
      b.dataset.kind = 'tbp';
      b.dataset.id = id;
      b.disabled = miles < P.cost;
      row.append(b);
    }
    box.append(row);
  }
}

// 1.3.0 出發：出發升級（用里程解鎖，一直有）、出發的時候加掛或升級一節（房長在大廳選，每一趟花一次）
function startPage(box, save, miles) {
  box.append(el('h4', '', '出發升級（解鎖了就一直有；房間裡有人解鎖就算）'));
  const ups = cleanUps(save?.ups);
  for (const id of UP_IDS) {
    const U = UPS[id];
    const own = ups.includes(id);
    const row = el('div', `hs-row${own ? ' on' : ''}`);
    row.append(el('span', 'hs-name', U.name), el('span', 'hs-stat', U.desc));
    if (own) row.append(el('span', 'hs-own', '解鎖了'));
    else {
      const b = el('button', 'bench-go small', `解鎖（${U.cost} 里程）`);
      b.dataset.kind = 'tup';
      b.dataset.id = id;
      b.disabled = miles < U.cost;
      row.append(b);
    }
    box.append(row);
  }
  box.append(el('h4', '', '出發的時候（你當房長的時候在大廳選，每一趟花一次，二選一，可以不選）'));
  const r1 = el('div', 'hs-row');
  r1.append(el('span', 'hs-name', '加掛一節車廂'), el('span', 'hs-stat', `一開始就掛著倉庫、醫療、瞭望、裝甲其中一節（不管什麼車頭，一開始的車廂都一樣；之後照舊在機廠用零件加掛）`), el('span', 'hs-own off', `${START_CAR.add} 里程`));
  const r2 = el('div', 'hs-row');
  r2.append(el('span', 'hs-name', '升級一節車廂'), el('span', 'hs-stat', `${Object.values(START_CAR.upCars).join('或')}的窗戶一開始都是鐵網（殭屍拆得慢 1.6 倍）`), el('span', 'hs-own off', `${START_CAR.up} 里程`));
  box.append(r1, r2);
}

// 1.2.0 霧濃度：通關一次開下一級（不用里程），房長在大廳選
function fogPage(box, save) {
  const max = cleanFog(save?.fogMax);
  box.append(el('h4', '', `霧濃度（你開到 ${max} 級；一級一級疊上去：選 3 級就有 1～3 級的；通關一次開下一級，你當房長的時候在大廳選）`));
  for (let n = 1; n <= FOG.max; n++) {
    const open = n <= max;
    const row = el('div', `hs-row${open ? ' on' : ''}`);
    row.append(el('span', 'hs-name', `${n} 級`), el('span', 'hs-stat', `多了：${FOG.text[n - 1]}　里程多 ${n} 成`));
    row.append(el('span', `hs-own${open ? '' : ' off'}`, open ? '開了' : n === max + 1 ? `通關 ${n - 1} 級開` : '還沒開'));
    box.append(row);
  }
}

// 點了面板上的按鈕（學天賦、解鎖車頭）。回傳給 shop.say 的訊息 [文字, 是不是錯誤]（沒點到東西：null）
export function clickTrainDepot(t, profile) {
  if (t.disabled || !profile) return null;
  const k = t.dataset.kind;
  if (k !== 'ttal' && k !== 'tloco' && k !== 'tup' && k !== 'tbp') return null;
  profile.train ??= { miles: 0, runs: 0, cleared: 0 };
  const id = t.dataset.id;
  if (k === 'tbp') {
    const err = unlockBp(profile.train, id); // 1.43.0
    return err ? [err, true] : [`解鎖了${BLUEPRINTS[id].name}的藍圖：你當房長的時候，這一趟全隊都能蓋`, false];
  }
  if (k === 'tup') {
    const err = unlockUp(profile.train, id);
    return err ? [err, true] : [`解鎖了${UPS[id].name}`, false];
  }
  if (k === 'tloco') {
    const err = unlockLoco(profile.train, id);
    return err ? [err, true] : [`解鎖了${LOCOS[id].name}：你當房長的時候在大廳選`, false];
  }
  const err = learnTalent(profile.train, id);
  if (err) return [err, true];
  const n = profile.train.tal[id];
  return [n >= TALENT_MAX ? `${TALENTS[id].name}：學會了最終升級「${TALENTS[id].final}」（${TALENTS[id].finalText}）` : `${TALENTS[id].name}：第 ${n} 級（${TALENTS[id].text(n)}）`, false];
}
