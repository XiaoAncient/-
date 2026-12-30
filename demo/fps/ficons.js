// 物品的照片：全部排在一張大圖上（assets/fps/items.webp、guns.webp，tools/fpsicons/ 算出來的），用 CSS 只顯示其中一格
import { SHEET } from './ficonlist.js';

const at = {};
for (const [kind, s] of Object.entries(SHEET)) at[kind] = Object.fromEntries(s.ids.map((id, i) => [id, i]));
export const hasPic = (id, kind = 'items') => Object.hasOwn(at[kind], id);

// 照片放在大圖的哪裡（CSS 的背景大小、位置，百分比）
export function picStyle(id, kind = 'items') {
  const { cols, ids } = SHEET[kind];
  const rows = Math.ceil(ids.length / cols);
  const i = at[kind][id];
  const pct = (k, n) => (n > 1 ? (k / (n - 1)) * 100 : 0);
  return { size: `${cols * 100}% ${rows * 100}%`, position: `${pct(i % cols, cols)}% ${pct(Math.floor(i / cols), rows)}%` };
}

// kind：items 方的、guns 槍的側面（寬的）。沒有照片回傳 null
export function pic(id, name = '', kind = 'items') {
  if (!hasPic(id, kind)) return null;
  const e = document.createElement('i');
  const { size, position } = picStyle(id, kind);
  e.className = `pic ${kind}`;
  e.style.backgroundSize = size;
  e.style.backgroundPosition = position;
  e.setAttribute('role', 'img');
  e.setAttribute('aria-label', name);
  return e;
}
