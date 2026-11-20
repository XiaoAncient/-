// 1.0.0 機務段的面板（火車模式的畫面按「機務段」打開；畫在商人的框裡：shop.js 的 tdepot 模式，跟搶劫準備一樣）
//   天賦：用自己的里程學（存檔的 profile.train；安全屋每秒存檔），加入火車的房間時帶給房主
//   之後（G 批的下一步）：車頭（房長解鎖、房長選）、霧濃度、出發升級
import { TALENTS, TALENT_IDS, TALENT_MAX, TALENT_COST, cleanTal, talentCost, learnTalent } from '../data/trainmeta.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function renderTrainDepot(E, save) {
  const tal = cleanTal(save?.tal);
  const miles = save?.miles ?? 0;
  E.title.textContent = '機務段';
  E.money.textContent = `你的里程：${miles}`;
  const box = el('div', 'hs-prep');
  box.append(el('h4', '', '天賦（自己的：只加在你身上，每一種 3 級）'));
  const cols = el('div', 'hs-trees');
  for (const id of TALENT_IDS) {
    const T = TALENTS[id];
    const now = tal[id];
    const col = el('div', 'hs-tree');
    col.append(el('div', 'hs-tname', `${T.name}（${now} / ${TALENT_MAX} 級）`));
    for (let n = 1; n <= TALENT_MAX; n++) {
      const card = el('div', `hs-skill${now >= n ? ' lv2' : n === now + 1 ? ' lv1' : ''}`);
      card.append(el('div', 'hs-sname', `第 ${n} 級${now >= n ? '（學了）' : ''}`), el('div', `hs-stext${now >= n ? ' got' : ''}`, T.text(n)));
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
  E.body.replaceChildren(box);
  E.help.textContent = `里程：每走一站、守住精英的站、打倒 Boss、乘客平安下車、通關都會拿到（每個人自己存）　每一級 ${TALENT_COST.join('／')} 里程　學了就一直有，進火車的房間自動帶著　ESC 或 E 關閉`;
}

// 點了面板上的按鈕（學天賦）。回傳給 shop.say 的訊息 [文字, 是不是錯誤]（沒點到東西：null）
export function clickTrainDepot(t, profile) {
  if (t.disabled || t.dataset.kind !== 'ttal' || !profile) return null;
  profile.train ??= { miles: 0, runs: 0, cleared: 0 };
  const id = t.dataset.id;
  const err = learnTalent(profile.train, id);
  if (err) return [err, true];
  const n = profile.train.tal[id];
  return [`${TALENTS[id].name}：第 ${n} 級（${TALENTS[id].text(n)}）`, false];
}
