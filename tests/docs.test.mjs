import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildItemList } from '../tools/itemlist.mjs';

// 物品、掉落表、工作檯價格改了之後，要重新產生物品清單（npm run items）
test('物品清單 docs/items.md 是最新的', () => {
  const file = fs.readFileSync(new URL('../docs/items.md', import.meta.url), 'utf8');
  assert.ok(file === buildItemList(), '物品清單過期了：請執行 npm run items 重新產生 docs/items.md');
});
