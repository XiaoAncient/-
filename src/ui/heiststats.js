import { BAGS, BAG_KINDS, HEIST, STEALTH, DIFFS } from '../data/heist.js';
import { ALARM_TEXT } from './hud.js';

// 搶劫的結算統計（0.68，heist.js 的 endStats；連線的是 client.js 的 cleanHeistStats 檢查過的）：
// 花了多久、撐過幾波、警報為什麼響；錢怎麼算的；每個人打倒幾個、搬了幾袋、倒地、被抓、扶人、平民（每一欄最多的變亮）

const COLS = [['k', '打倒'], ['s', '特殊警察'], ['b', '搬上車'], ['d', '倒地'], ['c', '被抓'], ['r', '扶人'], ['v', '平民']];
const KEYS = ['k', 's', 'b', 'd', 'c', 'r', 'v'];
const GOOD = new Set(['k', 's', 'b', 'r']); // 越多越好的（最多的人變亮）

const clock = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });

// 錢怎麼算的一行（won：成功才有錢；pay：每個人分到多少）
export function payLine(st, won, pay) {
  const bags = BAG_KINDS.map((k, i) => [k, st.sec[i]]).filter(([, n]) => n > 0).map(([k, n]) => `${BAGS[k].name} ×${n}`);
  const what = `搬上車：${bags.length ? bags.join('、') : '沒有'}（${st.base.toLocaleString()} 元）`;
  if (!won) return `${what}　任務失敗，沒有錢`;
  const parts = [what];
  if (st.all) parts.push(`大家都上車 +${Math.round(HEIST.allOut * 100)}%`);
  if (st.why < 0) parts.push(`沒響警報 +${Math.round(STEALTH.bonus * 100)}%`);
  if (st.civ) parts.push(`殺了 ${st.civ} 個平民 −${Math.round(Math.min(STEALTH.civMax, st.civ * STEALTH.civPenalty) * 100)}%`);
  if (st.df) parts.push(`${DIFFS[st.df].name} ×${DIFFS[st.df].pay}`);
  return `${parts.join(' → ')} ＝ ${pay.toLocaleString()} 元`;
}

// 畫在結算畫面（死亡畫面）的「killer」下面；me：自己的 player id（那一列變亮；加入的人自己的名字是「你」，所以照 id）
export function renderHeistStats(screen, st, won, pay, me) {
  for (const old of screen.querySelectorAll('.heist-stats')) old.remove();
  if (!st) return;
  const box = el('div', 'heist-stats');
  const why = st.why < 0 ? '沒響警報（潛入成功）' : `警報：${ALARM_TEXT[st.why] || '響了'}`;
  box.append(el('div', 'hst-sum', `花了 ${clock(st.t)}　撐過 ${st.w} 波　${why}`));
  box.append(el('div', 'hst-pay', payLine(st, won, pay)));
  if (st.pl.length) {
    const table = el('table', 'hst-table');
    const head = el('tr');
    head.append(el('th', '', ''), ...COLS.map(([, name]) => el('th', '', name)));
    table.append(head);
    const best = Object.fromEntries(KEYS.map((k, i) => [k, Math.max(0, ...st.pl.map((r) => r[i + 1]))]));
    for (const r of st.pl) {
      const tr = el('tr', r[KEYS.length + 1] === me ? 'me' : '');
      tr.append(el('td', 'hst-name', r[0]));
      KEYS.forEach((k, i) => tr.append(el('td', GOOD.has(k) && r[i + 1] > 0 && r[i + 1] === best[k] && st.pl.length > 1 ? 'best' : '', String(r[i + 1]))));
      table.append(tr);
    }
    box.append(table);
  }
  screen.querySelector('nav')?.before(box);
}
