// 打包：產生可以直接傳給朋友的壓縮檔 dist/霧嵐林場-v版本.zip
//   裡面有遊戲、start.bat（開遊戲）、伺服器.bat（開一直開著的伺服器）、說明，還有這台電腦的 Node.js（朋友不用另外安裝）。
//   存檔不在遊戲資料夾裡（在「文件\霧嵐林場」），所以更新時整個資料夾換掉就好，存檔不會不見。
// 用法：npm run pack
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GAME_VERSION } from '../src/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const name = `霧嵐林場-v${GAME_VERSION}`;
const out = path.join(ROOT, 'dist', name);
const zip = path.join(ROOT, 'dist', `${name}.zip`);

// 要放進去的東西（測試、開發工具不用）
const FILES = ['index.html', 'style.css', 'README.md', 'package.json', 'start.bat', '伺服器.bat', 'docs/items.md', 'docs/map-overview.png', 'docs/map-overview-mine.png'];
const DIRS = ['src', 'assets'];
const PROTO = [path.join('assets', 'fps'), path.join('assets', 'fps-audio')];
const TOOLS = ['serve.mjs', 'lanhost.mjs', 'ws.mjs', 'saves.mjs', 'server.mjs'];

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(zip, { force: true });
fs.mkdirSync(out, { recursive: true });
const copy = (rel) => {
  const from = path.join(ROOT, rel);
  if (!fs.existsSync(from)) return;
  const to = path.join(out, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true, filter: (f) => !PROTO.includes(path.relative(ROOT, f)) }); // assets/fps、assets/fps-audio 是第一人稱原型用的，不打包
};
FILES.forEach(copy);
DIRS.forEach(copy);
TOOLS.forEach((t) => copy(`tools/${t}`));
// Node.js 執行檔：朋友的電腦不用另外安裝
fs.mkdirSync(path.join(out, 'node'), { recursive: true });
fs.copyFileSync(process.execPath, path.join(out, 'node', 'node.exe'));
fs.writeFileSync(path.join(out, '先看我.txt'), [
  `霧嵐林場 v${GAME_VERSION}`,
  '',
  '1. 雙擊 start.bat 開始遊戲（會自動打開瀏覽器）。',
  '2. 要和朋友一起玩：在安全屋東邊的門出發 →「連線伺服器」輸入朋友的 IP 和房號；',
  '   或是其中一人雙擊「伺服器.bat」開一個一直開著的伺服器（房號在視窗裡，也寫在 文件\\霧嵐林場\\伺服器設定.json）。',
  '3. 存檔在「文件\\霧嵐林場\\存檔」，更新遊戲時把這個資料夾整個換掉就好，存檔不會不見。',
  '4. 第一次開房或開伺服器時，Windows 可能會問要不要允許 Node.js 連線：請選「私人網路」允許。',
  '',
  '更多說明看 README.md。',
  '',
].join('\r\n'), 'utf8');

console.log(`已經複製到 ${path.relative(ROOT, out)}，壓縮中…`);
execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${out}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
const mb = (fs.statSync(zip).size / 1048576).toFixed(1);
console.log(`完成：${path.relative(ROOT, zip)}（${mb} MB）`);
