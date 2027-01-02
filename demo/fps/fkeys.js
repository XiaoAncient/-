// 自訂按鍵：有哪些動作、現在用哪個鍵、畫面上的字跟著換。滑鼠的按鍵也用同一種寫法（Mouse0 左鍵、Mouse1 中鍵、Mouse2 右鍵、Mouse3／4 側鍵）

// [動作, 選單上的名字, 原本的鍵]，照選單的順序。同一個鍵在殭屍模式做別的事的，寫在名字後面
export const GROUPS = [
  ['移動', [
    ['fwd', '往前', 'KeyW'], ['back', '往後', 'KeyS'], ['left', '往左', 'KeyA'], ['right', '往右', 'KeyD'],
    ['sprint', '跑', 'ShiftLeft'], ['crouch', '蹲', 'KeyC'], ['prone', '趴', 'KeyZ'], ['jump', '跳、翻過去', 'Space'],
    ['leanL', '往左探頭', 'KeyQ'], ['leanR', '往右探頭', 'KeyE'],
  ]],
  ['戰鬥', [
    ['fire', '開槍、揮刀', 'Mouse0'], ['aim', '瞄準、收回投擲物', 'Mouse2'], ['reload', '換彈', 'KeyR'], ['ammo', '換子彈種類', 'KeyT'],
    ['slot1', '主武器', 'Digit1'], ['slot2', '副武器', 'Digit2'], ['slot3', '近戰武器', 'Digit3'], ['look', '檢視手上的武器', 'KeyY'],
    ['frag', '手榴彈', 'KeyG'], ['flash', '閃光彈（殭屍模式：誘餌娃娃）', 'KeyV'], ['molotov', '汽油彈', 'KeyX'], ['smoke', '煙霧彈（殭屍模式：放塔、收塔）', 'KeyB'],
  ]],
  ['其他', [
    ['use', '開門、搜東西、互動', 'KeyF'], ['bag', '背包', 'Tab'], ['lamp', '開關燈', 'KeyL'], ['heal', '快速治療', 'KeyH'], ['ping', '標記', 'Mouse1'],
    ['quick4', '快捷欄 1（殭屍模式：第三把槍）', 'Digit4'], ['quick5', '快捷欄 2', 'Digit5'], ['quick6', '快捷欄 3', 'Digit6'], ['quick7', '快捷欄 4', 'Digit7'], ['quick8', '快捷欄 5', 'Digit8'],
    ['guide', '收起新手指引', 'KeyO'], ['panel', '測試房間的面板', 'KeyP'],
  ]],
];
const ACTIONS = GROUPS.flatMap(([, list]) => list);
export const DEFAULTS = Object.fromEntries(ACTIONS.map(([id, , code]) => [id, code]));
export const labelOf = (id) => ACTIONS.find(([k]) => k === id)?.[1] ?? '';
const HOME_OF = Object.fromEntries(ACTIONS.map(([id, , code]) => [code, id])); // 原本的鍵是哪個動作

let binds = { ...DEFAULTS };
let ver = 0;
export const keysVer = () => ver; // 改過幾次：畫面上記著舊字的，看這個知道要重畫

// 左右兩個 Shift、Ctrl 當成同一個
export const same = (code) => ({ ShiftRight: 'ShiftLeft', ControlRight: 'ControlLeft' })[code] ?? code;
// Ctrl 要在全螢幕才不會關掉分頁（fctrl.js）：只有 Chrome、Edge 這一類的瀏覽器、而且這個網頁可以全螢幕的時候才行
export const canCtrl = (nav = globalThis.navigator, doc = globalThis.document) => Boolean(nav?.keyboard?.lock && doc?.fullscreenEnabled);
export const usesCtrl = () => Object.values(binds).includes('ControlLeft');
const KEY = /^(Key[A-Z]|Digit\d|Numpad\w{1,10}|Arrow(Up|Down|Left|Right)|ShiftLeft|Space|Tab|Enter|Backspace|CapsLock|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Insert|Delete|Home|End|PageUp|PageDown|IntlBackslash|Mouse[0-4])$/;
// 這個鍵可以用嗎。回傳 null（可以）或為什麼不行
export function noGood(code, ctrl = canCtrl()) {
  if (KEY.test(same(code))) return null;
  if (same(code) === 'ControlLeft') return ctrl ? null : '這裡不能用 Ctrl：Ctrl＋W 會關掉網頁，要能開全螢幕才擋得住。用電腦版的 Chrome 或 Edge 開網址版就可以';
  if (/^(Alt|Meta|OS)/.test(code)) return 'Alt、Windows 鍵不能用：會跳到別的視窗';
  if (/^F\d+$/.test(code)) return 'F1～F12 不能用：瀏覽器自己要用（例如 F5 重新整理）';
  return '這個鍵不能用，換一個';
}

const NAMES = {
  Space: '空白鍵', ShiftLeft: 'Shift', ControlLeft: 'Ctrl', CapsLock: 'Caps', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '左中括號', BracketRight: '右中括號', Backslash: '\\', IntlBackslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'PgUp', PageDown: 'PgDn',
  Mouse0: '左鍵', Mouse1: '中鍵', Mouse2: '右鍵', Mouse3: '側鍵 1', Mouse4: '側鍵 2',
  NumpadAdd: '數字鍵 +', NumpadSubtract: '數字鍵 -', NumpadMultiply: '數字鍵 *', NumpadDivide: '數字鍵 /', NumpadDecimal: '數字鍵 .', NumpadEnter: '數字鍵 Enter',
};
export const nameOfCode = (code) => NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, '數字鍵 ');
export const codeOf = (id) => binds[id];
export const keyOf = (id) => nameOfCode(binds[id]);
// 這個鍵現在是哪個動作（沒有是 undefined）
export const actionOf = (code) => ACTIONS.find(([id]) => binds[id] === same(code))?.[0];

// 存檔裡的：只存和原本不同的。壞掉的、撞在一起的就整個用原本的
export const changed = () => Object.fromEntries(Object.entries(binds).filter(([id, code]) => code !== DEFAULTS[id]));
export function setBinds(saved) {
  const next = { ...DEFAULTS };
  for (const id of Object.keys(DEFAULTS)) if (typeof saved?.[id] === 'string' && same(saved[id]) === saved[id] && !noGood(saved[id])) next[id] = saved[id];
  binds = new Set(Object.values(next)).size === ACTIONS.length ? next : { ...DEFAULTS };
  ver++;
}
// 換一個鍵。那個鍵別的動作正在用：兩個互換。回傳 { bad 為什麼不行 } 或 { swap 和哪個動作換了 }
export function rebind(id, raw) {
  const code = same(raw);
  const bad = noGood(code);
  if (bad) return { bad };
  const other = actionOf(code);
  if (other === id) return {};
  if (other) binds[other] = binds[id];
  binds[id] = code;
  ver++;
  return { swap: other };
}

// ---------- 畫面上的字 ----------

// 句子都照原本的鍵寫（「按 F 搜刮」「[Q] [E] 探頭」），顯示的時候一次換成現在的鍵。滑鼠的左右鍵很多是點背包用的，不會跟著改，所以要換的寫成 {fire}、{aim}
const WORD = /\{(\w+)\}|4～8|空白鍵|Shift(?!＋[左右點拖])|(?<![A-Za-z])Tab(?![A-Za-z])|\[[1-8]\]|(?<=按 )[1-8](?= )|(?<![A-Za-z0-9])[A-Z](?![A-Za-z0-9胖])/g;
const QUICK = ['quick4', 'quick5', 'quick6', 'quick7', 'quick8'];
export const quickKeys = () => (QUICK.every((id) => binds[id] === DEFAULTS[id]) ? '4～8' : QUICK.map(keyOf).join('、'));
function swapWord(m, id) {
  if (id) return DEFAULTS[id] ? keyOf(id) : m;
  if (m === '4～8') return quickKeys();
  const d = /^\[?([1-8])\]?$/.exec(m)?.[1];
  const act = d ? HOME_OF[`Digit${d}`] : HOME_OF[{ 空白鍵: 'Space', Shift: 'ShiftLeft', Tab: 'Tab' }[m] ?? `Key${m}`];
  return act ? (m[0] === '[' ? `[${keyOf(act)}]` : keyOf(act)) : m;
}
// K('按 F 搜刮')，或 K`F　搜索 ${name}`：這樣寫的時候只換句子本身，名字裡有英文字母也不會被換掉
export function K(s, ...vals) {
  if (typeof s === 'string') return s.replace(WORD, swapWord);
  return s.reduce((out, part, i) => out + (i ? String(vals[i - 1]) : '') + part.replace(WORD, swapWord), '');
}
// 遊戲規則丟出來的句子（可能有玩家的名字）：只換「按 X」和快捷欄
export const pressed = (s) => s.replace(/按 (?:[A-Z]|Tab)(?![A-Za-z])|快捷欄 4～8/g, (m) => K(m));
// 教學的句子（可能有槍的名字）：只換 [ ] 框起來的
export const capped = (s) => s.replace(/\[[^\]]+\]/g, (m) => K(m));
