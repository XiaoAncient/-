// 第一人稱安全屋的商人：打招呼、教技巧、閒聊、對買賣碎念
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CALL, CHAT, DEAL, HELLO, TIPS, Talk, dealOf } from '../demo/fps/ftalk.js';
import { LAMP_OFF, MOVES } from '../demo/fps/fdata.js';
import { NOISE, NPC } from '../src/config.js';
import { SELL_RATE } from '../src/sim/trader.js';
import { newProfile } from '../src/sim/profile.js';

const ALL = [...TIPS.map(([, s]) => s), ...HELLO.flatMap((h) => h.say), ...CALL, ...CHAT.flatMap((c) => [c.say, ...c.me, ...c.back]), ...Object.values(DEAL).flat()];

test('第一人稱的商人：話夠多、沒有重複，沒有留下程式的字，不會太長', () => {
  assert.ok(TIPS.length >= 25 && CHAT.length >= 10 && CALL.length >= 6, `${TIPS.length} ${CHAT.length}`);
  assert.equal(new Set(ALL).size, ALL.length);
  for (const s of ALL) {
    assert.ok(s.length >= 2 && s.length <= 90, `${s.length} ${s}`);
    assert.doesNotMatch(s, /undefined|NaN|null|\[object|\$\{/, s);
  }
  for (const c of CHAT) assert.equal(c.me.length, c.back.length);
  for (const t of ['保命', '槍', '賺錢', '撤離', '敵人']) assert.ok(TIPS.some(([k]) => k === t), t);
});

test('第一人稱的商人：技巧的數字和遊戲一樣，按鍵和操作說明一樣，不提沒有的地圖、連線打人、同事的東西', () => {
  const text = TIPS.map(([, s]) => s).join('\n');
  for (const n of [`走路傳 ${NOISE.walk} 公尺`, `跑步 ${NOISE.sprint} 公尺`, `${NPC.visionRange} 公尺剩 ${Math.round(NPC.visionRange * LAMP_OFF.seen)} 公尺`, `只剩 ${Math.round(MOVES.proneSeen * 100)}%`, `只收 ${Math.round(SELL_RATE.default * 100)}%`, '一局 25 分鐘']) assert.ok(text.includes(n), n);
  const html = fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8');
  for (const [k, say] of [['L', '按 L 把燈關掉'], ['Z', '趴下按 Z'], ['H', '按 H'], ['Y', '按 Y']]) assert.ok(html.includes(`<kbd>${k}</kbd>`) && ALL.some((s) => s.includes(say)), k);
  for (const s of ALL) assert.doesNotMatch(s, /礦場|市區|下水道|火車|殭屍|搶劫|同事|加班|老闆娘/, s);
});

test('第一人稱的商人：打招呼看上一局怎麼了；技巧、閒聊講完一輪才重複', () => {
  let seed = 7;
  const t = new Talk(() => ((seed = (seed * 16807) % 2147483647) / 2147483647));
  const p = newProfile();
  const from = (s, i) => HELLO[i].say.some((q) => q.replace(/\{\w+\}/g, '') === s || new RegExp(`^${q.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '\\d+')}$`).test(s));
  assert.ok(from(t.hello(p), 0), '第一次來');
  p.stats.raids = 1;
  t.raid(false);
  assert.ok(from(t.hello(p), 2), '死了回來');
  assert.ok(!from(t.hello(p), 2), '同一局只說一次');
  t.raid(false);
  t.raid(false);
  const s = t.hello(p);
  assert.ok(from(s, 1) && !s.includes('{'), s);
  t.raid(true, 8);
  assert.ok(from(t.hello(p), 3));
  t.raid(true, 1);
  assert.ok(from(t.hello(p), 4));
  p.money = 0;
  assert.ok(from(t.hello(p), 5));
  p.money = 99999;
  assert.ok(from(t.hello(p), 6));
  p.money = 1500;
  assert.ok(from(t.hello(p), 7));
  for (const [list, next] of [[TIPS, () => t.tip().say], [CHAT, () => t.chat().say]]) {
    const one = list.map(next);
    assert.equal(new Set(one).size, list.length, '一輪不重複');
    assert.notEqual(next(), one.at(-1), '換一輪不會剛好同一句');
  }
});

test('第一人稱的商人：買賣的時候碎念，認得原版的狀態文字，不會每次都說', () => {
  for (const [s, bad, k] of [['錢不夠', true, 'poor'], ['背包和倉庫都滿了', true, 'full'], ['賣了 懷錶，拿到 1,000 元', false, 'sold'], ['買了 繃帶', false, 'bought'], ['領到了：老舊手槍', false, 'aid'], ['保好了：這一局死掉、失蹤會送回來', false, 'insured'], ['再按一次賣出 懷錶（100 元）', false, null], ['取消了，保費退還', false, null], ['', false, null]]) assert.equal(dealOf(s, bad), k, s);
  // 原版的狀態文字還是這樣寫
  const src = fs.readFileSync(new URL('../src/ui/shop.js', import.meta.url), 'utf8');
  for (const s of ['`買了 $', '`賣了 $', '`領到了：', "'保好了："]) assert.ok(src.includes(s), s);
  const t = new Talk();
  const said = Array.from({ length: 9 }, () => t.deal('買了 繃帶', false)).filter(Boolean).length;
  assert.ok(said >= 3 && said <= 4, String(said));
  assert.ok(t.deal('錢不夠', true));
});
