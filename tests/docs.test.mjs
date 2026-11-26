import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildItemLists } from '../tools/itemlist.mjs';

// 物品、掉落表、工作檯價格改了之後，要重新產生物品清單（npm run items）
test('遊戲內的更新資訊 src/data/changelog.js 是最新的；最上面那一筆是現在的版本（改版一定要寫進度報告）', async () => {
  const { buildChangelog } = await import('../tools/changelog.mjs');
  const file = fs.readFileSync(new URL('../src/data/changelog.js', import.meta.url), 'utf8');
  assert.ok(file === buildChangelog(), '更新資訊過期了：請執行 npm run items 重新產生 src/data/changelog.js');
  const { CHANGELOG } = await import('../src/data/changelog.js');
  const { GAME_VERSION } = await import('../src/config.js');
  assert.equal(CHANGELOG[0].v, GAME_VERSION, '進度報告最上面要有這一版的小節（### 標題（版本））');
  assert.ok(CHANGELOG.length > 30);
  for (const e of CHANGELOG) {
    assert.match(e.v, /^\d+\.\d+\.\d+$/);
    assert.ok(e.title && !/\d+\.\d+\.\d+/.test(e.title), `標題不要留版本號：${e.title}`);
    assert.ok(e.body.length > 0, `${e.v} 有內文`);
    for (const b of e.body) assert.ok(['li', 'p', 'note', 'table'].includes(b[0]));
  }
});

// 2026-11-26 使用者：「每個版本都應該要在火車模式進度報告上更新」。每一版的 ### 小節上面那些總覽也要跟著改，
// 以前好幾次只加了小節、總覽留在舊的版本（連線版本寫 0.88.0、企劃書寫「殘骸還沒做」），所以交給測試檢查
test('進度報告上面的總覽跟著這一版：版本、連線版本、目前的樣子、還沒試玩的數字、兩份的日期；企劃書的製作順序寫到每一批', async () => {
  const { GAME_VERSION: V } = await import('../src/config.js');
  const read = (n) => fs.readFileSync(new URL(`../docs/${n}`, import.meta.url), 'utf8').replace(/\r/g, '');
  const main = read('進度報告.md');
  const train = read('火車模式進度報告.md');
  const plan = read('火車模式企劃.md');
  for (const s of [`版本 **${V}**`, `朋友要一起換成 ${V} 才連得上`]) assert.ok(main.includes(s), `進度報告.md 最上面要寫「${s}」`);
  for (const s of [`版本 **${V}**`, `朋友要一起換成 ${V} 才連得上`, `## 目前的樣子（${V}）`]) assert.ok(train.includes(s), `火車模式進度報告.md 要寫「${s}」`);
  const date = (md) => md.match(/^# .*進度報告（(\d{4}-\d{2}-\d{2})）/)?.[1];
  assert.ok(date(main) && date(main) === date(train), `兩份進度報告標題的日期一起改（${date(main)}、${date(train)}）`);
  const has = (text, v) => new RegExp(`(?<![\\d.])${v.replace(/\./g, '\\.')}(?!\\d)`).test(text);
  // 主進度報告「〇、最新（0.12.1～x）」的範圍寫到裡面最新的那一版
  const latest = main.slice(main.indexOf('\n## 〇、最新')).match(/\n### .*?(\d+\.\d+\.\d+)[^\n]*/)[1];
  assert.match(main, new RegExp(`\\n## 〇、最新（[^～\\n]*～${latest.replace(/\./g, '\\.')}`), `進度報告.md「〇、最新」的範圍寫到 ${latest}`);
  // 火車模式每一批（x.y.0）都寫進企劃書的製作順序
  const top = train.slice(0, train.indexOf('\n## 〇、最新'));
  const heads = train.slice(train.indexOf('\n## 〇、最新')).split('\n').filter((l) => l.startsWith('### '));
  const minors = [...new Set(heads.flatMap((l) => l.match(/\d+\.\d+\.0(?!\d)/g) ?? []))];
  assert.ok(minors.length > 40);
  const order = plan.slice(plan.indexOf('## 十、製作順序'));
  for (const v of minors) assert.ok(has(order, v), `火車模式企劃.md 的製作順序要寫到 ${v}`);
  // 做好的不能還寫「還沒做」（以前「殘骸還沒做」留在第 2 批）；還沒做的寫在火車模式進度報告的「還沒做」
  assert.ok(!/還沒做|還在做/.test(order), '火車模式企劃.md 的製作順序還寫著「還沒做」：做好了改成版本，沒排的寫「沒排進任何一批」');
  // 最新的一批（x.y.0）寫進「我自己定的、還沒試玩確認的數字」（沒有新的數字也寫一句）
  const nums = top.split('\n').find((l) => l.startsWith('**我自己定的、還沒試玩確認的數字**')) ?? '';
  assert.ok(has(nums, minors[0]), `火車模式進度報告.md「我自己定的、還沒試玩確認的數字」要寫到 ${minors[0]}`);
  // 上面的總覽不會留著「還在做」
  assert.ok(!/還在做|做到一半/.test(top), '火車模式進度報告.md 上面的總覽還寫著「還在做」');
});

test('更新資訊的拆法：標題的版本、批次，項目、子項目、表格、引言、接續的行', async () => {
  const { parseChangelog } = await import('../tools/changelog.mjs');
  const md = [
    '# 標題', '', '## 〇、最新（0.1.0～0.3.0）', '',
    '### 新東西（第二批，0.2.0、0.2.1）', '- **粗的**：一',
    '  接下去的字', '  - 子項目 [連結](http://x) `碼`', '', '  | a | b |', '  |---|---|', '  | 1 | 2 |', '', '> 引言', '一般的段落',
    '### 沒有版本的小節', '- 不會出現',
    '### 舊的（0.1.0）', '- 舊', '', '## 一、別的章', '### 不算（9.9.9）', '- 不會出現',
  ].join('\r\n');
  const list = parseChangelog(md);
  assert.deepEqual(list.map((e) => [e.v, e.label, e.title]), [['0.2.1', '0.2.0、0.2.1', '新東西（第二批）'], ['0.1.0', '0.1.0', '舊的']]);
  assert.deepEqual(list[0].body, [
    ['li', 0, '**粗的**：一接下去的字'],
    ['li', 1, '子項目 連結 碼'],
    ['table', 1, [['a', 'b'], ['1', '2']]],
    ['note', 0, '引言'],
    ['p', 0, '一般的段落'],
  ]);
});

test('更新資訊：版本比較', async () => {
  const { newerVersion } = await import('../src/ui/news.js');
  assert.equal(newerVersion('0.47.1', '0.47.0'), true);
  assert.equal(newerVersion('0.47.0', '0.47.0'), false);
  assert.equal(newerVersion('0.10.0', '0.9.9'), true);
  assert.equal(newerVersion('0.46.0', '0.47.0'), false);
});

test('物品清單是最新的（1.18.0 照模式分開：docs/items.md 是目錄，每個模式一份）', () => {
  const lists = buildItemLists();
  assert.deepEqual(Object.keys(lists), ['items.md', '物品清單-搜打撤.md', '物品清單-搶劫.md', '物品清單-殭屍.md', '物品清單-火車.md']);
  for (const [name, text] of Object.entries(lists)) {
    const file = fs.readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
    assert.ok(file === text, `物品清單過期了：請執行 npm run items 重新產生 docs/${name}`);
  }
});
