// 產生遊戲內的「更新資訊」src/data/changelog.js：從 docs/進度報告.md 的「〇、最新」那一章拆出每一版（每個「### 標題（版本）」一筆）。
// 0.76：火車模式的進度另外寫在 docs/火車模式進度報告.md（同樣的格式），兩份合在一起照版本排（新的在上面）。
// 用法：node tools/changelog.mjs（npm run items 也會一起跑）。測試會檢查是不是最新的、最上面那一筆是不是現在的版本。
// 只留純文字和結構（段落、項目、表格、粗體），遊戲裡一律用 textContent 畫，不會把文字當成 HTML。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'docs', '進度報告.md');
const TRAIN_SRC = path.join(ROOT, 'docs', '火車模式進度報告.md'); // 0.76 火車模式的進度報告（另外一份）
const OUT = path.join(ROOT, 'src', 'data', 'changelog.js');
const VER = /\d+\.\d+\.\d+/g;

// 一行裡的連結 [字](網址) 只留字，`程式碼` 只留裡面的字（粗體 ** 留著，遊戲裡畫成粗體）
function inline(s) {
  return s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`([^`]*)`/g, '$1').trim();
}

// 標題：「殭屍模式：大 Boss（第三批，0.36.0）」→ 版本 0.36.0、標題「殭屍模式：大 Boss（第三批）」
function heading(h) {
  const m = h.match(/^(.*)（([^（）]*)）\s*$/);
  const vers = (m ? m[2] : h).match(VER) ?? [];
  if (!vers.length) return null;
  let title = m ? m[1].trim() : h.trim();
  if (m) {
    const rest = m[2].replace(VER, '').replace(/^[、，,～~\s]+|[、，,～~\s]+$/g, '').replace(/[、，,～~]\s*[、，,～~]/g, '、');
    if (rest) title += `（${rest}）`;
  }
  return { v: vers.at(-1), label: vers.join('、'), title: inline(title) };
}

// 內文：['p', 縮排, 字]、['li', 層, 字]、['note', 0, 字]、['table', 0, [[格, …], …]]（第一列是表頭）
function body(lines) {
  const out = [];
  let last = null; // 上一個可以接續的段落、項目
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      last = null;
      continue;
    }
    const indent = line.match(/^\s*/)[0].length;
    const t = line.trim();
    if (t.startsWith('|')) {
      if (/^\|[\s:|-]+\|$/.test(t)) continue; // 表格的分隔線
      const cells = t.replace(/^\||\|$/g, '').split('|').map((c) => inline(c));
      const prev = out.at(-1);
      if (prev && prev[0] === 'table' && last === prev) prev[3].push(cells);
      else out.push((last = ['table', Math.floor(indent / 2), '', [cells]]));
      continue;
    }
    const li = t.match(/^[-*]\s+(.*)$/);
    if (li) {
      out.push((last = ['li', Math.min(3, Math.floor(indent / 2)), inline(li[1])]));
      continue;
    }
    if (t.startsWith('>')) {
      out.push((last = ['note', 0, inline(t.replace(/^>\s*/, ''))]));
      continue;
    }
    // 接在上一個項目、段落後面的字（換行接下去）
    if (last && (last[0] === 'li' || last[0] === 'p' || last[0] === 'note') && (indent > 0 || last[0] === 'p')) last[2] += inline(t);
    else out.push((last = ['p', Math.min(3, Math.floor(indent / 2)), inline(t)]));
  }
  return out.map((b) => (b[0] === 'table' ? ['table', b[1], b[3]] : b));
}

export function parseChangelog(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^## 〇、最新/.test(l));
  if (start < 0) return [];
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  const list = [];
  let cur = null;
  for (const l of lines.slice(start + 1, end)) {
    if (l.startsWith('### ')) {
      const h = heading(l.slice(4));
      cur = h ? { ...h, body: [] } : null; // 沒有版本的小節不放進遊戲
      if (cur) list.push(cur);
      continue;
    }
    if (cur) cur.body.push(l);
  }
  return list.map((e) => ({ ...e, body: body(e.body) }));
}

// 版本比大小（新的排前面）
function cmpVersion(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i];
  return 0;
}

// 兩份進度報告合在一起：照版本排（同一版兩份都有的話，原本的進度報告在前）
export function mergeChangelogs(...lists) {
  return lists.flatMap((l, k) => l.map((e, i) => ({ e, k, i }))).sort((a, b) => cmpVersion(a.e.v, b.e.v) || a.k - b.k || a.i - b.i).map((x) => x.e);
}

export function buildChangelog() {
  const train = fs.existsSync(TRAIN_SRC) ? parseChangelog(fs.readFileSync(TRAIN_SRC, 'utf8')) : [];
  const list = mergeChangelogs(parseChangelog(fs.readFileSync(SRC, 'utf8')), train);
  return [
    '// 自動產生（node tools/changelog.mjs 從 docs/進度報告.md、docs/火車模式進度報告.md 拆出來）：不要手動改，改進度報告再重新產生。',
    '// 每一筆：v 版本、label 標題上寫的版本、title 標題、body 內文（[種類, 縮排, 字或表格]，粗體用 **）',
    'export const CHANGELOG = [',
    ...list.map((e) => `  ${JSON.stringify(e)},`),
    '];',
    '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.writeFileSync(OUT, buildChangelog());
  console.log(`已產生 ${path.relative(ROOT, OUT)}`);
}
