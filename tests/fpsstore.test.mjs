// 第一人稱：測試網址和正式網址在同一個網域，存檔不能混在一起（demo/fps/fstore.js）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { openStore, testOf } from '../demo/fps/fstore.js';
import { Slots } from '../demo/fps/fsave.js';

const box = () => {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const page = (localStorage, test) => ({ localStorage, document: { documentElement: { dataset: test ? { test } : {} } } });

test('測試版的存檔、設定和正式版分開，正式版的名字沒有變', () => {
  const real = box();
  const main = openStore(page(real));
  const trial = openStore(page(real, 'abc1234'));
  assert.equal(main, real);
  assert.equal(testOf(page(real, 'abc1234').document), 'abc1234');
  main.setItem('fpsSave1', '正式');
  trial.setItem('fpsSave1', '測試');
  assert.equal(main.getItem('fpsSave1'), '正式');
  assert.equal(trial.getItem('fpsSave1'), '測試');
  assert.equal(trial.getItem('fpsDemo2'), null);
  trial.removeItem('fpsSave1');
  assert.equal(trial.getItem('fpsSave1'), null);
  assert.equal(main.getItem('fpsSave1'), '正式');
  // 存檔真的用它存：正式的一個字都沒有多
  const before = [...real.m.entries()];
  new Slots({ storage: trial }).list[0].write('fpsSave1', { at: 1, data: 'x' });
  assert.deepEqual([...real.m.entries()].filter(([k]) => !k.startsWith('test:')), before);
});

test('瀏覽器不給用儲存空間：不會壞掉', () => {
  const win = { get localStorage() { throw new Error('不給用'); } };
  assert.equal(openStore(win), null);
});

test('第一人稱的程式都用 openStore，沒有直接碰瀏覽器的儲存空間', () => {
  const dir = new URL('../demo/fps/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && n !== 'fstore.js')) {
    const code = fs.readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b(localStorage|sessionStorage)\b/, f);
  }
});

test('第一人稱的每個程式檔語法都對（main.js 要有瀏覽器才能跑，別的測試不會載入它）', () => {
  const dir = new URL('../demo/fps/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', '--input-type=module', '-'], { input: fs.readFileSync(new URL(f, dir)), encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}：${r.stderr}`);
  }
});
