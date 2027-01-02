// 聲音檔有沒有合起來放。專案裡一個聲音一個檔（null）；網頁版一次最多放 512 個檔案，tools/webdemo.mjs 會把聲音合成幾個大檔，
// 這裡換成 [{ file, items: [[名字, 從第幾個位元組開始, 長度], …] }, …]，常用的在前面
export const PACK = null;
