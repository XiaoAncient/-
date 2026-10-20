// 本機遊戲伺服器：只提供遊戲檔案，只接受這台電腦自己連線（127.0.0.1），不對區網或網路開放。
// 按下遊戲裡的「開房」時，才另外開一個區網連線用的連接埠（見 tools/lanhost.mjs），結束就關掉。
// 用法：node tools/serve.mjs [--open]
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import crypto from 'node:crypto';
import { startLanHost } from './lanhost.mjs';
import { readSave, writeSave, backupSave, saveDir, MAX_SAVE_BYTES } from './saves.mjs';
import { NET_PORT } from '../src/net/protocol.js';
import { GAME_VERSION } from '../src/config.js';

const ROOT = await fs.realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 8787;

// 只公開遊戲需要的檔案與資料夾
const PUBLIC = new Set(['index.html', 'style.css', 'src', 'assets']);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

// 瀏覽器端的安全規則：只能載入本站的程式和資源，不能連到任何外部網站
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self' ws://*:${NET_PORT}`, // 區網連線：只能連到別人電腦上的遊戲連接埠
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function send(res, status, body = '') {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

// 只接受用本機網址連進來的請求。惡意網站就算用 DNS rebinding 把網域指到 127.0.0.1，
// 瀏覽器送來的 Host 也會是那個網域，會在這裡被擋掉。
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);

// 開房：同一時間只有一個房間
let lan = null;

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(obj));
}

// 開房、結束房間：只接受遊戲自己的網頁（同一個來源）用 POST + JSON 呼叫。
// 別的網站沒辦法替你開房：瀏覽器送來的 Origin 不對會被擋；跨站的 JSON POST 也會先被瀏覽器的預檢擋下來
async function api(req, res, urlPath, body) {
  const post = req.method === 'POST';
  if (post) {
    if (!ALLOWED_ORIGINS.has(String(req.headers.origin))) return json(res, 403, { error: 'origin' });
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return json(res, 403, { error: 'site' });
    if (!String(req.headers['content-type']).startsWith('application/json')) return json(res, 415, { error: 'type' });
  } else if (req.method !== 'GET') {
    return json(res, 405, { error: 'method' });
  }
  const info = () => (lan ? { running: true, code: lan.code, port: lan.port, ips: lan.ips, locked: lan.locked, map: lan.game.mapMode, mode: lan.game.mode, hostKey: lan.game.hostKey } : { running: false });
  // 這個伺服器是哪個版本、哪個資料夾（再開一次 start.bat 時用來判斷是不是同一個遊戲）
  if (urlPath === '/api/version' && !post) return json(res, 200, { game: 'mist-forest', version: GAME_VERSION, dir: ROOT });
  if (urlPath === '/api/host' && !post) return json(res, 200, info());
  if (urlPath === '/api/host' && post) {
    // 開哪一張地圖：只接受認得的值，其他一律霧嵐林場
    let map = 'forest';
    let mode = 'ffa'; // 各自為戰／合作
    try {
      const obj = JSON.parse(body || '{}');
      if (obj && typeof obj === 'object' && ['forest', 'mine', 'city', 'rotate', 'asylum'].includes(obj.map)) map = obj.map;
      if (obj && typeof obj === 'object' && obj.mode === 'coop') mode = 'coop';
      if (map === 'asylum') mode = 'coop'; // 殭屍模式一定是合作
    } catch {
      // 格式不對：用預設
    }
    // 已經有房間了，地圖不一樣：告訴他要先結束房間（不會偷偷用舊的地圖）
    if (lan && (lan.game.mapMode !== map || lan.game.mode !== mode)) return json(res, 200, { ...info(), note: '已經有房間開著，地圖或模式和你選的不一樣。要換請先按「結束房間」。' });
    if (!lan) {
      try {
        // LAN_BIND：測試時只綁在 127.0.0.1（不對區網開放，也不會跳出防火牆的詢問）
        lan = await startLanHost({ bind: process.env.LAN_BIND || '0.0.0.0', map, mode, name: '我的房間', hostKey: crypto.randomBytes(16).toString('hex') }).ready;
        const mine = lan;
        // 房間自己關掉了（例如遊戲邏輯出錯）：這裡也要知道，才能再開新的
        lan.onStop = () => {
          if (lan === mine) lan = null;
        };
        console.log(`已開房：房號 ${lan.code}，區網 IP ${lan.ips.join('、') || '（找不到）'}，連接埠 ${lan.port}`);
      } catch (err) {
        lan = null;
        return json(res, 500, { error: err.code === 'EADDRINUSE' ? `連接埠 ${NET_PORT} 被佔用了` : '開房失敗' });
      }
    }
    return json(res, 200, info());
  }
  // 存檔：讀、寫、備份（存在「文件霧嵐林場存檔」）
  if (urlPath === '/api/save' && !post) {
    try {
      return json(res, 200, { save: await readSave(), dir: saveDir() });
    } catch {
      return json(res, 500, { error: '讀不到存檔', dir: saveDir() });
    }
  }
  if (urlPath === '/api/save' && post) {
    let obj;
    try {
      obj = JSON.parse(body);
    } catch {
      return json(res, 400, { error: 'json' });
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !obj.save || typeof obj.save !== 'object') return json(res, 400, { error: 'format' });
    try {
      await writeSave(obj.save);
    } catch {
      return json(res, 500, { error: '存檔失敗' });
    }
    return json(res, 200, { ok: true });
  }
  if (urlPath === '/api/save/backup' && post) return json(res, 200, { ok: await backupSave().catch(() => false) });
  if (urlPath === '/api/host/stop' && post) {
    if (lan) {
      lan.stop();
      lan = null;
      console.log('房間已結束');
    }
    return json(res, 200, info());
  }
  return json(res, 404, { error: 'not found' });
}

// 關掉這個視窗（或 Ctrl+C）時：開著的房間先結束，裡面的人算撤離成功
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  if (lan) lan.stop();
  setTimeout(() => process.exit(0), 400);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, shutdown);

const server = http.createServer(async (req, res) => {
  if (!ALLOWED_HOSTS.has(String(req.headers.host).toLowerCase())) return send(res, 403);
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400);
  }
  if (urlPath.startsWith('/api/')) {
    // 請求內容：存檔最多 1 MB，其他最多 1 KB，超過就斷線
    const limit = urlPath === '/api/save' ? MAX_SAVE_BYTES + 1024 : 1024;
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (d) => {
      size += d.length;
      if (size > limit) {
        tooBig = true;
        req.destroy();
      } else chunks.push(d);
    });
    req.on('end', () => {
      if (!tooBig) api(req, res, urlPath, Buffer.concat(chunks).toString('utf8')).catch(() => json(res, 500, { error: 'server' }));
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405);
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath.includes('\0')) return send(res, 400);

  const rel = path.normalize(urlPath).replace(/^[/\\]+/, '');
  const top = rel.split(/[/\\]/)[0];
  const type = TYPES[path.extname(rel).toLowerCase()];
  if (!PUBLIC.has(top) || !type) return send(res, 404);

  try {
    // realpath 之後再確認一次還在專案資料夾裡，防止用 ../ 或捷徑跑出去
    const file = await fs.realpath(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep)) return send(res, 404);
    const stat = await fs.stat(file);
    if (!stat.isFile()) return send(res, 404);
    const data = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': CSP,
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    send(res, 404);
  }
});

// 連接埠被佔用：看看是誰在用。同一個遊戲（同版本、同資料夾）就直接打開瀏覽器；不然說清楚是誰佔著
async function whoHasPort() {
  // 用不保持連線的請求（不然在 Windows 上結束程式時 Node 會當掉）
  const get = (p) => new Promise((resolve) => {
    const req = http.get({ host: HOST, port: PORT, path: p, agent: false, timeout: 1500 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        if (body.length < 65536) body += c;
      });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
  const v = await get('/api/version');
  if (v && v.status === 200) {
    try {
      const j = JSON.parse(v.body);
      if (j && j.game === 'mist-forest') return { game: true, version: String(j.version), dir: String(j.dir) };
    } catch {
      // 不是這個遊戲
    }
  }
  const home = await get('/');
  if (home && home.status === 200 && home.body.includes('霧嵐林場')) return { game: true, version: '舊版', dir: '' };
  return { game: false };
}

server.on('error', async (err) => {
  if (err.code !== 'EADDRINUSE') {
    console.error(err);
    process.exit(1);
  }
  const url = `http://${HOST}:${PORT}/`;
  const who = await whoHasPort();
  if (who.game && who.version === GAME_VERSION && who.dir === ROOT) {
    console.log(`遊戲已經開著了（版本 ${GAME_VERSION}），幫你打開瀏覽器：${url}`);
    console.log('這個視窗可以關掉，遊戲用原本的那個黑色視窗。');
    if (process.argv.includes('--open') && process.platform === 'win32') exec(`start "" "${url}"`);
    process.exit(0);
  }
  if (who.game) {
    console.error(`另一個霧嵐林場正在執行（版本 ${who.version}${who.dir ? `，資料夾 ${who.dir}` : ''}），佔用了連接埠 ${PORT}。`);
    console.error(`這個是版本 ${GAME_VERSION}（資料夾 ${ROOT}）。請先關掉另一個的黑色視窗，再開一次 start.bat。`);
  } else {
    console.error(`連接埠 ${PORT} 被別的程式佔用了，遊戲開不起來。請關掉那個程式，或重新開機後再試。`);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}/`;
  console.log(`遊戲已啟動：${url}`);
  console.log('關閉這個視窗就會停止。');
  if (process.argv.includes('--open') && process.platform === 'win32') exec(`start "" "${url}"`);
});
