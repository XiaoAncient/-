import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { roomMode } from '../src/ui/menu.js';
import { HEIST_MAPS } from '../src/data/heist.js';

// 0.73：選擇模式的畫面（搜打撤、搶劫、殭屍分開），連線的清單三個畫面共用、各自只列自己的房間

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const screen = (name) => {
  const i = html.indexOf(`data-screen="${name}"`);
  assert.ok(i > 0, `${name} 的畫面`);
  const j = html.indexOf('<div class="screen', i + 10);
  return html.slice(i, j < 0 ? undefined : j);
};

test('房間屬於哪一個模式：搶劫、殭屍、其他都是搜打撤', () => {
  for (const id of HEIST_MAPS) assert.equal(roomMode(id), 'heist');
  assert.equal(roomMode('asylum'), 'zombie');
  for (const id of ['forest', 'mine', 'city']) assert.equal(roomMode(id), 'extract');
});

test('畫面：選擇模式三張卡片；出發只有搜打撤的地圖；搶劫、殭屍有自己的畫面；連線的區塊只有一份', () => {
  const modes = screen('modes');
  for (const m of ['extract', 'heist', 'zombie']) assert.ok(modes.includes(`data-mode="${m}"`), m);
  assert.ok(modes.includes('data-action="testRoom"'), '測試房間移到選擇模式');
  const deploy = screen('deploy');
  assert.ok(!deploy.includes('heistGo') && !deploy.includes('zombieGo') && !deploy.includes('heistPrep'), '出發畫面沒有搶劫、殭屍的按鈕');
  for (const m of ['forest', 'mine', 'city']) assert.ok(deploy.includes(`data-map="${m}"`));
  assert.ok(screen('heist').includes('heistPrep') && screen('heist').includes('heist-cards'));
  assert.ok(screen('zombie').includes('zombieGo'));
  for (const s of ['deploy', 'heist', 'zombie']) assert.ok(screen(s).includes('net-slot'), `${s} 有連線的位置`);
  assert.equal(html.split('class="net-box"').length - 1, 1, '連線的區塊只有一份');
  assert.equal(html.split('class="server-list"').length - 1, 1);
  for (const a of ["'modeGo'", "'modes'", "'heistDiff'"]) assert.ok(main.includes(`action === ${a}`), a);
});
