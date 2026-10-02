import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 所有程式檔的語法都要正確：畫面、介面的檔案沒有被其他測試載入，打錯字只有開遊戲才會發現（整個遊戲打不開）
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : /\.(m?js)$/.test(d.name) ? [p] : [];
  });
}

test('src/、tools/ 的每個程式檔語法都正確', () => {
  const list = [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'tools'))];
  assert.ok(list.length > 30);
  for (const f of list) {
    const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${path.relative(ROOT, f)}：${(r.stderr || '').split('\n').slice(0, 5).join('\n')}`);
  }
});
