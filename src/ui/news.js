// 更新資訊（標題畫面、暫停選單的「更新資訊」；新版本第一次打開遊戲時自動跳出來）。
// 資料是 src/data/changelog.js（從 docs/進度報告.md 產生的），一律用 textContent 畫，不會把文字當成 HTML。

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// a 比 b 新（版本號一段一段比）
export function newerVersion(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

// 一行字：** 包起來的畫成粗體
function rich(node, text) {
  String(text).split('**').forEach((part, i) => {
    if (!part) return;
    if (i % 2) node.append(el('b', '', part));
    else node.append(part);
  });
  return node;
}

function block([kind, depth, v]) {
  const pad = `${(Number(depth) || 0) * 1.2}em`;
  if (kind === 'table') {
    const wrap = el('div', 'news-table');
    wrap.style.marginLeft = pad;
    const table = el('table');
    (Array.isArray(v) ? v : []).forEach((row, r) => {
      const tr = el('tr');
      for (const cell of Array.isArray(row) ? row : []) tr.append(rich(el(r ? 'td' : 'th'), cell));
      table.append(tr);
    });
    wrap.append(table);
    return wrap;
  }
  const node = el('div', kind === 'li' ? `news-li${depth ? ' sub' : ''}` : kind === 'note' ? 'news-note' : 'news-p');
  node.style.marginLeft = pad;
  return rich(node, v);
}

// 整個清單：每一版一個可以展開的區塊（點標題展開，內文第一次展開才畫）。
// seen：上次看過的版本：比它新的標「新」、先展開（沒看過任何一版：只標最新的那一版）
export function renderNews(box, list, seen) {
  box.textContent = '';
  list.forEach((e, i) => {
    const fresh = seen ? newerVersion(e.v, seen) : i === 0;
    const d = el('details', `news-item${fresh ? ' fresh' : ''}`);
    const head = el('summary', 'news-head');
    head.append(el('span', 'news-ver', e.label || e.v), el('span', 'news-title', e.title));
    if (fresh) head.append(el('span', 'news-new', '新'));
    d.append(head);
    let drawn = false;
    const draw = () => {
      if (drawn || !d.open) return;
      drawn = true;
      const body = el('div', 'news-body');
      for (const b of e.body ?? []) body.append(block(b));
      d.append(body);
    };
    d.addEventListener('toggle', draw);
    d.open = fresh || i === 0;
    draw();
    box.append(d);
  });
  box.scrollTop = 0;
}
