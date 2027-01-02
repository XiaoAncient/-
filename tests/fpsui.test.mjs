import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld, eyeOf } from '../demo/fps/fsim.js';
import { AMBIENT, NUMBERS, PING_UI, TRACER, TUNE, TUNE_INFO } from '../demo/fps/fdata.js';
import { beatOf, isFight, musicFiles, trackOf } from '../demo/fps/fambience.js';
import { Marks, Numbers, choiceOf, pointAt, project } from '../demo/fps/fmarks.js';
import { TEXT } from '../demo/fps/fguide.js';
import { lowOf, toastOf } from '../demo/fps/fhud.js';
import { tracerOf } from '../demo/fps/fgore.js';
import { GUIDES } from '../src/ui/guide.js';
import { ITEMS, MEDS } from '../src/data/items.js';
import { PING_STYLE } from '../src/render/pings.js';
import { B } from '../src/sim/tiles.js';

// 第一人稱原型（demo/fps.html）：配樂、心跳、警告、標記、傷害數字、子彈顏色、新手指引、設定

test('第一人稱配樂：標題、安全屋、林場、礦場、市區、交戰、殭屍模式各一首，檔案都在', () => {
  assert.equal(trackOf({ on: false, home: false, combat: true }), 'title');
  assert.equal(trackOf({ on: true, home: true, combat: true }), 'safe');
  assert.equal(trackOf({ on: true, home: false, combat: false }), 'forest');
  assert.equal(trackOf({ on: true, home: false, combat: false, map: 'mine' }), 'mine');
  assert.equal(trackOf({ on: true, home: false, combat: false, map: 'city' }), 'city');
  assert.equal(trackOf({ on: true, home: false, combat: true }), 'combat');
  for (const f of musicFiles()) assert.ok(fs.existsSync(new URL(`../assets/fps-audio/shared/${f}`, import.meta.url)), f);
  assert.equal(trackOf({ on: true, home: false, combat: false, map: 'asylum' }), 'asylum');
  assert.equal(trackOf({ on: true, home: false, combat: false, map: 'school' }), 'forest', '新手教學沒有自己的曲子，不會去讀不存在的檔');
  assert.equal(musicFiles().length, 7);
});

test('第一人稱配樂：附近有人開槍、你打到人或中彈才算交戰，靶場和自己流血不算', () => {
  const w = { player: { id: 1, x: 10, y: 10 } };
  assert.ok(isFight({ type: 'shot', x: 10 + AMBIENT.near - 1, y: 10 }, w));
  assert.ok(!isFight({ type: 'shot', x: 10 + AMBIENT.near + 1, y: 10 }, w));
  assert.ok(isFight({ type: 'hit', id: 2, by: 1, mine: true }, w));
  assert.ok(isFight({ type: 'hit', id: 1, by: 2, me: true }, w));
  assert.ok(!isFight({ type: 'hit', id: 1, by: 1, me: true }, w));
  assert.ok(!isFight({ type: 'hit', id: 3, by: 2 }, w), '別人打別人');
  assert.ok(!isFight({ type: 'shot', x: 10, y: 10 }, { ...w, safehouse: true }));
});

test('第一人稱心跳和血量警告：低於三成聽得到，越少越快；一半、四分之一各警告一次', () => {
  const p = { hp: 31, maxHp: 100, dead: false };
  assert.equal(beatOf(p, false), null);
  const a = beatOf({ ...p, hp: 25 }, false);
  const b = beatOf({ ...p, hp: 5 }, false);
  assert.ok(a.every > b.every && a.vol < b.vol);
  assert.equal(beatOf({ ...p, hp: 5 }, true), null, '安全屋');
  assert.equal(beatOf({ ...p, hp: 0, dead: true }, false), null);
  assert.deepEqual([80, 49, 24].map((hp) => lowOf({ ...p, hp })), [0, 1, 2]);
  assert.equal(lowOf({ ...p, hp: 0, dead: true }), 0);
});

test('第一人稱提示：霧中人察覺、針劑藥效過了會跳字', () => {
  const w = createWorld(7);
  assert.equal(toastOf({ type: 'alerted', me: true, beast: 'mistman' }, w)[0], '你已被霧中人察覺！');
  assert.equal(toastOf({ type: 'alerted', beast: 'mistman' }, w), null, '察覺的是別人');
  const item = Object.keys(MEDS).find((k) => MEDS[k].side);
  assert.match(toastOf({ type: 'stimEnd', me: true, item }, w)[0], new RegExp(`藥效過了：${MEDS[item].side.name}`));
});

test('第一人稱標記：世界的位置換成螢幕的位置，背後的知道在背後', () => {
  const v = { eye: [10, 1.6, 10], yaw: 0, pitch: 0, roll: 0, fov: 90, w: 1000, h: 500 };
  const mid = project({ x: 15, y: 10, z: 1.6 }, v);
  assert.ok(mid.front && Math.abs(mid.x - 500) < 1e-6 && Math.abs(mid.y - 250) < 1e-6);
  const right = project({ x: 15, y: 15, z: 1.6 }, v);
  assert.ok(Math.abs(right.x - 1000) < 1e-6, `右邊 45 度剛好在畫面邊 ${right.x}`);
  assert.ok(project({ x: 15, y: 10, z: 0 }, v).y > 250, '地上在下面');
  assert.ok(!project({ x: 5, y: 10, z: 1.6 }, v).front);
});

test('第一人稱標記：標在準星指的地方；按住往四個方向選、不動是一般標記', () => {
  const w = createWorld(7);
  const p = w.player;
  for (let y = 125; y < 136; y++) for (let x = 125; x < 150; x++) w.map.setBlock(x, y, B.NONE);
  Object.assign(p, { x: 130.5, y: 130.5, px: 130.5, py: 130.5 });
  for (let y = 126; y < 135; y++) w.map.setBlock(138, y, B.WALL);
  const at = pointAt(w, { x: 1, y: 0, z: 0 });
  assert.ok(Math.abs(at.x - 138) < 0.05 && Math.abs(at.y - 130.5) < 0.01);
  const z = eyeOf(p).z;
  const d = { x: Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 };
  assert.ok(Math.abs(pointAt(w, d).x - (130.5 + z)) < 0.05, '看著地上');

  const n = PING_UI.dead + 5;
  assert.equal(choiceOf(3, -4), 'spot');
  const four = [choiceOf(n, 0), choiceOf(0, n), choiceOf(-n, 0), choiceOf(0, -n)];
  assert.equal(new Set(four).size, 4);
  for (const k of four) assert.ok(PING_STYLE[k] && k !== 'spot');
  assert.deepEqual(four, ['warn', 'help', 'ask', 'loot']); // 和選單畫的位置一樣
  assert.ok(new Marks() instanceof Marks);
});

test('第一人稱傷害數字：一槍好幾顆加在一起，爆頭、背刺、彈開分得出來，火燒的和別人打的不算', () => {
  const n = new Numbers();
  const hit = (o) => n.add({ type: 'hit', id: 5, mine: true, dmg: 10, x: 1, y: 1, z: 1, ...o });
  hit();
  hit({ head: true });
  assert.equal(n.list.length, 1);
  assert.deepEqual([n.list[0].dmg, n.list[0].head], [20, true]);
  n.list[0].age = NUMBERS.join + 0.01;
  hit({ dmg: 0, bounced: true, head: true });
  assert.equal(n.list.length, 2);
  assert.ok(n.list[1].bounced && !n.list[1].head);
  hit({ id: 6, crit: true });
  assert.ok(n.list[2].crit);
  hit({ id: 7, mine: false });
  hit({ id: 7, fire: true });
  n.add({ type: 'shot', id: 7 });
  assert.equal(n.list.length, 3);
  n.show({ eye: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, fov: 90, w: 1, h: 1 }, NUMBERS.crit + 1);
  assert.equal(n.list.length, 0, '時間到就不見');
  for (let i = 0; i < NUMBERS.max + 5; i++) hit({ id: 100 + i });
  assert.equal(n.list.length, NUMBERS.max);
});

test('第一人稱子彈：顏色照階級、長度照口徑，消音比較淡，弩箭畫成箭', () => {
  const t = (tier, cal = '556', o = {}) => tracerOf({ tier, cal, ...o });
  const [r, g, b] = t(2).col;
  assert.ok(b > r && b > g, '第 2 階偏藍');
  assert.ok(t(3).col[0] > t(3).col[1] * 3, '第 3 階偏紅');
  assert.ok(t(4).halo && !t(3).halo && !t(4, '556', { quiet: true }).halo);
  assert.ok(t(1, '308').long > t(1, '9mm').long);
  assert.ok(t(1, '556', { quiet: true }).col[0] < t(1).col[0]);
  const bolt = t(2, 'bolt');
  assert.ok(bolt.bolt && bolt.tip);
  assert.deepEqual(bolt.col, TRACER.bolt);
  assert.deepEqual(t(99).col, t(0).col, '不認得的階級');
});

test('第一人稱新手指引：步驟和原版一樣多，按鍵是第一人稱的', () => {
  for (const k of ['safe', 'raid']) {
    assert.equal(TEXT[k].steps.length, GUIDES[k].steps.length, k);
    for (const s of TEXT[k].steps) assert.doesNotMatch(s, /按 E/, s);
  }
});

test('第一人稱設定：每一項都有預設值，在範圍裡；開關只有 0 和 1', () => {
  for (const k of ['volume', 'ambience', 'music', 'ripples', 'numbers', 'shake', 'gore', 'guide', 'spot']) {
    const [lo, hi, , name] = TUNE_INFO[k];
    assert.ok(name && TUNE[k] >= lo && TUNE[k] <= hi, k);
  }
  for (const k of ['ripples', 'numbers', 'shake', 'gore', 'guide', 'spot']) assert.deepEqual([TUNE[k], ...TUNE_INFO[k].slice(0, 2)], [1, 0, 1], k);
});

test('出發的面板：視窗裝不下就要能捲，「和朋友一起玩」在寬的螢幕自己一欄', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../demo/fps/shop.css', import.meta.url), 'utf8');
  const rule = css.match(/^\.deploy-panel \{([^}]*)\}/m)[1];
  assert.match(rule, /max-height: \d+vh/);
  assert.match(rule, /overflow-y: auto/, '不能捲的話，下面的按鈕會被截掉');
  assert.match(css, /@media \(min-width: 1200px\) \{[\s\S]*?#netbox \{ grid-column: 3;/);
});
