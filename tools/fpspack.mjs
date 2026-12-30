// 第一人稱版自己一包：產生可以直接傳給朋友的 dist/霧嵐林場第一人稱-第N版.zip（N：demo/fps/fdata.js 的 NET.ver）
//   裡面有第一人稱版、第一人稱.bat（開遊戲）、第一人稱伺服器.bat（開伺服器）、說明，還有這台電腦的 Node.js（朋友不用另外安裝）。
//   只有第一人稱版用得到的：沒有原版的其他模式、同事的角色（和網頁版一樣，見 webdemo.mjs）。
//   存檔在「文件\霧嵐林場\第一人稱存檔」，更新時整個資料夾換掉就好。
// 用法：npm run fpspack（Windows 才會附 Node.js、壓縮；其他系統只做出資料夾）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from './webdemo.mjs';
import { NET } from '../demo/fps/fdata.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BATS = ['第一人稱.bat', '第一人稱伺服器.bat'];

export async function pack(out) {
  fs.mkdirSync(out, { recursive: true });
  const list = await build(out, ['demo/fps/fnet.js', 'tools/serve.mjs', 'tools/fpsserver.mjs']);
  const put = (f, text) => {
    fs.writeFileSync(path.join(out, f), text);
    list.push(f);
  };
  for (const f of [...BATS, 'demo/fps.html', 'demo/fps/net.css']) put(f, fs.readFileSync(path.join(ROOT, f)));
  put('package.json', '{ "name": "mist-forest-fps", "private": true, "type": "module" }\n');
  put('先看我.txt', [
    `霧嵐林場第一人稱版（第 ${NET.ver} 版）`,
    '',
    '1. 雙擊「第一人稱.bat」開始遊戲（會自動打開瀏覽器，請用 Chrome 或 Edge）。黑色視窗不要關。',
    '2. 自己玩：從安全屋出發就可以，不用網路。',
    '3. 和朋友一起玩：安全屋的出發門 →「和朋友一起玩」，輸入朋友的 IP 和房號；',
    '   或是其中一人在那裡按「在這台電腦開伺服器」，也可以雙擊「第一人稱伺服器.bat」開一個一直開著的。',
    '   大家要在同一個網路（同一個 Wi-Fi，或 Tailscale、Radmin VPN 這種虛擬區網），而且都是同一版。',
    '4. 第一次開伺服器時，Windows 可能會問要不要允許 Node.js 連線：請選「私人網路」允許。',
    '5. 存檔在「文件\\霧嵐林場\\第一人稱存檔」，更新遊戲時把這個資料夾整個換掉就好，存檔不會不見。',
    '',
  ].join('\r\n'));
  return list;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const name = `霧嵐林場第一人稱-第${NET.ver}版`;
  const out = path.join(ROOT, 'dist', name);
  const zip = `${out}.zip`;
  fs.rmSync(out, { recursive: true, force: true });
  fs.rmSync(zip, { force: true });
  const list = await pack(out);
  console.log(`已經放到 ${path.relative(ROOT, out)}（${list.length} 個檔案）`);
  if (process.platform === 'win32') {
    fs.mkdirSync(path.join(out, 'node'), { recursive: true });
    fs.copyFileSync(process.execPath, path.join(out, 'node', 'node.exe'));
    console.log('壓縮中…');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${out}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
    console.log(`完成：${path.relative(ROOT, zip)}（${(fs.statSync(zip).size / 1048576).toFixed(1)} MB）`);
  } else console.log('這台不是 Windows：沒有附 Node.js，也沒有壓縮。要給朋友的請在 Windows 上做。');
}
