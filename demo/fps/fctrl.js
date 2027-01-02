// 把 Ctrl 當成遊戲的鍵：Ctrl＋W 平常會關掉分頁，Chrome、Edge 只有在全螢幕的時候才肯把這些鍵交給網頁。
// 所以按鍵裡有用到 Ctrl 的人，開始玩就進全螢幕；離開全螢幕就暫停
import { usesCtrl } from './fkeys.js';

// 交給遊戲的鍵。Esc 不拿：拿了要按住兩秒才能離開全螢幕
const CODES = ['ControlLeft', 'ControlRight', 'Tab', ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `Key${c}`), ...[...'0123456789'].map((c) => `Digit${c}`)];

// 一定要在按下「開始」的當下呼叫。回傳 ''（好了、不需要）或為什麼不行
export async function takeKeys(doc = document, nav = navigator) {
  if (!usesCtrl()) return '';
  try {
    if (!doc.fullscreenElement) await doc.documentElement.requestFullscreen();
  } catch {
    return '沒辦法開全螢幕，按 Ctrl 的時候小心不要碰到 W（會關掉網頁）';
  }
  await nav.keyboard?.lock?.(CODES).catch(() => {}); // 不給也沒關係：全螢幕的時候 Ctrl＋W 會先問網頁
  return '';
}
// 這一下瀏覽器不要處理（放大縮小、另存新檔、關分頁……）
export const ours = (e) => usesCtrl() && e.ctrlKey && !/^(Escape|F\d+)$/.test(e.code ?? '');
