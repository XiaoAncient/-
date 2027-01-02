// 第一人稱：自訂按鍵（fkeys.js）：互換、擋掉不能用的鍵、存起來的壞資料、畫面上的字跟著換
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULTS, GROUPS, K, actionOf, capped, changed, codeOf, keyOf, keysVer, canCtrl, noGood, pressed, quickKeys, rebind, setBinds, usesCtrl } from '../demo/fps/fkeys.js';
import { ours, takeKeys } from '../demo/fps/fctrl.js';
import { ITEMS } from '../src/data/items.js';
import { helpOf, notes, tipText } from '../demo/fps/fbag.js';
import { promptText } from '../demo/fps/fhud.js';
import { TEXT } from '../demo/fps/fguide.js';
import * as talk from '../demo/fps/ftalk.js';

const reset = () => setBinds({});

test('自訂按鍵：原本的鍵沒有重複，每一個都能用', () => {
  reset();
  const ids = GROUPS.flatMap(([, list]) => list.map(([id]) => id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(Object.values(DEFAULTS)).size, ids.length);
  for (const id of ids) {
    assert.equal(noGood(DEFAULTS[id]), null, id);
    assert.equal(actionOf(DEFAULTS[id]), id);
  }
  assert.equal(actionOf('ShiftRight'), 'sprint');
  assert.equal(actionOf('KeyI'), undefined);
  assert.deepEqual(changed(), {});
});

test('自訂按鍵：換成沒人用的、撞到別人就對調、滑鼠側鍵也可以', () => {
  reset();
  const v = keysVer();
  assert.deepEqual(rebind('crouch', 'KeyN'), { swap: undefined });
  assert.equal(actionOf('KeyN'), 'crouch');
  assert.equal(actionOf('KeyC'), undefined);
  assert.equal(rebind('use', 'KeyE').swap, 'leanR');
  assert.equal(codeOf('use'), 'KeyE');
  assert.equal(codeOf('leanR'), 'KeyF');
  assert.deepEqual(rebind('use', 'KeyE'), {}); // 一樣的鍵：沒事
  rebind('frag', 'Mouse4');
  assert.equal(actionOf('Mouse4'), 'frag');
  rebind('crouch', 'ShiftRight'); // 右邊的 Shift 也是 Shift
  assert.equal(actionOf('ShiftLeft'), 'crouch');
  assert.equal(codeOf('sprint'), 'KeyN');
  assert.ok(keysVer() > v);
  assert.equal(new Set(Object.keys(DEFAULTS).map(codeOf)).size, Object.keys(DEFAULTS).length);
  // 存起來再讀回來
  const saved = JSON.parse(JSON.stringify(changed()));
  reset();
  setBinds(saved);
  assert.deepEqual(changed(), saved);
  reset();
});

test('自訂按鍵：會關掉網頁的鍵不給用，原本的不變', () => {
  reset();
  for (const code of ['Escape', 'ControlLeft', 'AltLeft', 'MetaLeft', 'F5', 'F12', 'ContextMenu', 'PrintScreen', '', 'Mouse9', '__proto__']) {
    assert.ok(rebind('jump', code).bad, code);
    assert.equal(codeOf('jump'), 'Space');
  }
});

test('自訂按鍵：存檔壞掉就用原本的', () => {
  for (const bad of [undefined, null, 5, 'KeyA', [], { jump: 5 }, { jump: 'Escape' }, { nope: 'KeyK' }, { jump: 'KeyF' }, { jump: 'KeyK', lamp: 'KeyK' }, { sprint: 'ShiftRight' }]) {
    setBinds(bad);
    assert.deepEqual(changed(), {}, JSON.stringify(bad));
  }
});

test('畫面上的字：沒改過的時候一個字都不變', () => {
  reset();
  const lines = [...Object.values(TEXT).flatMap((g) => g.steps), ...talk.TIPS.flat(3), ...talk.HELLO.flat(3), ...Object.values(ITEMS).flatMap((d) => [d.name, d.desc ?? '']), '按 4～8 使用', '按 [Shift] 跑', '按 [1] [2] [3] 換別的武器']
    .filter((s) => typeof s === 'string' && !/\{(fire|aim)\}/.test(s));
  assert.ok(lines.length > 200);
  for (const s of lines) assert.equal(K(s), s);
  assert.equal(K('[{aim}] 瞄準、[{fire}] 開槍'), '[右鍵] 瞄準、[左鍵] 開槍');
  assert.equal(quickKeys(), '4～8');
});

test('畫面上的字：跟著改的鍵走，兩個鍵對調也不會換兩次', () => {
  reset();
  rebind('use', 'KeyE');
  rebind('leanL', 'KeyK');
  rebind('bag', 'KeyI');
  rebind('fire', 'KeyJ');
  rebind('jump', 'Mouse3');
  rebind('slot1', 'KeyU');
  assert.equal(K('按 [F] 搜，用 [Q] [E] 探頭'), '按 [E] 搜，用 [K] [F] 探頭');
  assert.equal(K('Tab 打開背包'), 'I 打開背包');
  assert.equal(K('按空白鍵會翻過去'), '按側鍵 1會翻過去');
  assert.equal(K('按 [1] [2] 換武器，按 1 拿槍'), '按 [U] [2] 換武器，按 U 拿槍');
  assert.equal(K('[{fire}] 開槍'), '[J] 開槍');
  assert.equal(K('Shift＋左鍵放進安全包，G胖、Lv2、CC0、HP'), 'Shift＋左鍵放進安全包，G胖、Lv2、CC0、HP');
  rebind('sprint', 'KeyN');
  assert.equal(K('（Shift＋F 往回）'), '（N＋E 往回）');
  assert.equal(K('Shift＋右鍵丟掉'), 'Shift＋右鍵丟掉'); // 背包裡的不能改
  // 名字裡的英文字母不是按鍵
  const name = 'F 隊友';
  assert.equal(K`快去扶${name}（按住 F）`, '快去扶F 隊友（按住 E）');
  assert.equal(pressed('F 隊友：按 F 打開，快捷欄 4～8'), 'F 隊友：按 E 打開，快捷欄 4～8');
  assert.equal(capped('按 [F] 拿 F 型槍'), '按 [E] 拿 F 型槍');
  rebind('quick5', 'KeyM');
  assert.equal(K('按 4～8 使用'), '按 4、M、6、7、8 使用');
  // 真的用到的地方
  assert.match(promptText({ kind: 'trader' }), /^E　/);
  assert.match(promptText({ kind: 'dummy', cls: 2 }), /（N＋E 往回）/);
  assert.deepEqual(helpOf(false).at(-1), ['E／I／Esc', '關閉']);
  assert.match(tipText('快捷欄：按 5 或點一下使用（用背包裡的），右鍵清掉'), /^快捷欄：按 M 或按右鍵使用/);
  assert.ok(notes({ id: 'throw_smoke', n: 1 }).some((s) => s.startsWith('B 丟出去')));
  reset();
});

// 假的瀏覽器：能不能全螢幕、能不能把鍵交給網頁
const browser = ({ full = true, lock = true, refuse = false } = {}) => {
  const log = [];
  const doc = { fullscreenEnabled: full, fullscreenElement: null, documentElement: { async requestFullscreen() {
    if (refuse) throw new TypeError('不給');
    log.push('全螢幕');
    doc.fullscreenElement = doc.documentElement;
  } } };
  return { log, doc, nav: lock ? { keyboard: { async lock(codes) { log.push(codes); } } } : {} };
};

test('自訂按鍵 Ctrl：能開全螢幕又能把鍵交給網頁的瀏覽器才給選，左右兩個當成同一個', () => {
  reset();
  for (const [o, ok] of [[{}, true], [{ full: false }, false], [{ lock: false }, false]]) {
    const { nav, doc } = browser(o);
    assert.equal(canCtrl(nav, doc), ok);
    for (const code of ['ControlLeft', 'ControlRight']) assert.equal(noGood(code, canCtrl(nav, doc)) === null, ok);
  }
  assert.match(noGood('ControlLeft', false), /全螢幕/);
  for (const code of ['AltLeft', 'MetaLeft']) assert.ok(noGood(code, true)); // 這兩個還是不行
  assert.equal(usesCtrl(), false);
});

test('自訂按鍵 Ctrl：有用到才進全螢幕、把鍵拿過來，存起來再讀還在；開不了全螢幕會說', async () => {
  reset();
  const plain = browser();
  assert.equal(await takeKeys(plain.doc, plain.nav), '');
  assert.deepEqual(plain.log, []); // 沒有用 Ctrl：不會進全螢幕
  assert.equal(ours({ ctrlKey: true, code: 'KeyW' }), false);
  const was = ['navigator', 'document'].map((k) => Object.getOwnPropertyDescriptor(globalThis, k));
  const b = browser();
  Object.defineProperty(globalThis, 'navigator', { value: b.nav, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: b.doc, configurable: true });
  try {
    assert.deepEqual(rebind('crouch', 'ControlRight'), { swap: undefined });
    assert.equal(keyOf('crouch'), 'Ctrl');
    assert.equal(actionOf('ControlLeft'), 'crouch');
    assert.equal(actionOf('ControlRight'), 'crouch');
    const saved = JSON.parse(JSON.stringify(changed()));
    setBinds(saved);
    assert.equal(codeOf('crouch'), 'ControlLeft');
    assert.equal(usesCtrl(), true);
    assert.equal(await takeKeys(), '');
    assert.equal(b.log[0], '全螢幕');
    for (const k of ['KeyW', 'KeyT', 'KeyN', 'Digit1', 'ControlLeft']) assert.ok(b.log[1].includes(k), k);
    assert.ok(!b.log[1].includes('Escape'), 'Esc 要留著離開全螢幕');
    assert.equal(ours({ ctrlKey: true, code: 'KeyW' }), true);
    assert.equal(ours({ ctrlKey: true }), true); // Ctrl＋滾輪
    assert.equal(ours({ ctrlKey: false, code: 'KeyW' }), false);
    assert.equal(ours({ ctrlKey: true, code: 'F5' }), false);
    const no = browser({ refuse: true });
    assert.match(await takeKeys(no.doc, no.nav), /全螢幕/);
  } finally {
    was.forEach((d, i) => { const k = ['navigator', 'document'][i]; if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; });
    reset();
  }
});

test('遊戲裡的句子：提到按鍵的都會跟著換，沒有漏掉沒包起來的', () => {
  // 把每個檔案裡寫到按鍵的句子找出來：不是包在 K( )、K`` 裡，就要是在顯示的時候才換的那幾個檔
  const later = new Set(['fguide.js', 'ftalk.js', 'ftips.js', 'fschool.js', 'fspot.js', 'fkeys.js', 'fkeyui.js']);
  const dir = new URL('../demo/fps/', import.meta.url);
  const miss = [];
  for (const f of fs.readdirSync(dir).filter((q) => q.endsWith('.js') && !later.has(q))) {
    fs.readFileSync(new URL(f, dir), 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/ .*$/, '');
      for (const m of code.matchAll(/(K\(|K)?(['`])((?:(?!\2)[^\\]|\\.)*)\2/g)) {
        if (!m[1] && /按(住)? ?\[?[A-Z]\]?(?![A-Za-z])|^F　/.test(m[3]) && !/按 [EZV]$|按 [ZEFV]/.test(m[3].trim())) miss.push(`${f}:${i + 1} ${m[3].slice(0, 40)}`);
      }
    });
  }
  assert.deepEqual(miss, []);
});
