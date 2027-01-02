// 這個瀏覽器的儲存空間。測試網址（tools/webdemo.mjs 的 --test）和正式網址在同一個網域，會用到同一份：
// 測試版每個名字前面都加上 test:，才不會把正式的存檔、設定弄壞
export const testOf = (doc = document) => doc.documentElement.dataset.test ?? ''; // 測試版是哪一版（commit），正式的是空的

export function openStore(win = window) {
  let real;
  try {
    real = win.localStorage;
  } catch {
    return null; // 瀏覽器不給用
  }
  if (!real || !testOf(win.document)) return real;
  return {
    getItem: (k) => real.getItem(`test:${k}`),
    setItem: (k, v) => real.setItem(`test:${k}`, v),
    removeItem: (k) => real.removeItem(`test:${k}`),
  };
}
