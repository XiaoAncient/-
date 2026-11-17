// 美術實驗室的截圖：開一個只給自己用的小伺服器（127.0.0.1，預設 8791），用無頭 Chrome 截圖，截完就關掉。
// 不會動到 8787（玩家自己開的遊戲）。
// 用法：node tools/artlab/shot.mjs <頁面?參數> <輸出.png> <寬> <高> [<頁面> <輸出> <寬> <高> ...]
// 例：node tools/artlab/shot.mjs "train.html?view=scene" out.png 1280 720
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const LAB = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(LAB, '../..');
const PORT = Number(process.env.PORT) || 8791;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png' };
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];

const server = http.createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = null;
  if (url.startsWith('/lab/')) file = path.join(LAB, url.slice(5));
  else if (url.startsWith('/src/') || url.startsWith('/assets/')) file = path.join(ROOT, url.slice(1));
  if (!file || !file.startsWith(ROOT + path.sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));

async function findChrome() {
  for (const c of CHROME) {
    try {
      await fs.access(c);
      return c;
    } catch {}
  }
  throw new Error('找不到 Chrome 或 Edge');
}

function shoot(exe, page, out, w, h) {
  const profile = path.join(os.tmpdir(), 'artlab-chrome');
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`,
    `--window-size=${w},${h}`, `--screenshot=${path.resolve(out)}`, '--virtual-time-budget=5000', `http://127.0.0.1:${PORT}/lab/${page}`];
  return new Promise((ok) => {
    const p = spawn(exe, args, { stdio: 'ignore' });
    const kill = setTimeout(() => p.kill(), 40000);
    p.on('exit', () => {
      clearTimeout(kill);
      ok();
    });
  });
}

try {
  const exe = await findChrome();
  const list = process.argv.slice(2);
  for (let i = 0; i + 1 < list.length; i += 4) {
    const [page, out, w = '1280', h = '720'] = list.slice(i, i + 4);
    await shoot(exe, page, out, Number(w), Number(h));
    console.log('截圖：', path.resolve(out));
  }
} finally {
  server.close();
}
