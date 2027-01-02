// 區網開房：在這台電腦上跑一局遊戲，讓同一個區網的朋友連進來。
// 只有按下「開房」才會開放區網連線（連接埠 NET_PORT），結束後就關掉。
//
// 安全規則：
//   - 只接受 WebSocket 連到 /game，其他任何 HTTP 請求一律 404
//   - 只接受從「遊戲自己的網頁」（每個人自己電腦上的 http://127.0.0.1 或 localhost）發起的連線：
//     別的網站就算想透過你的瀏覽器連進來，Origin 不對也會被拒絕
//   - 要知道 6 位數房號才能加入（同一個 Wi-Fi 的陌生人進不來）
//   - 同時最多 MAX_CONNECTIONS 條連線；每則訊息最大 16 KB；還沒加入的連線 5 秒就斷
//   - 收到的東西一律交給 GameHost 檢查（src/net/host.js），這裡不碰檔案、不執行任何收到的內容
import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import { acceptUpgrade, reject } from './ws.mjs';
import { GameHost } from '../src/net/host.js';
import { GameServer } from '../src/net/server.js';
import { NET_PORT } from '../src/net/protocol.js';
import { SIM_DT } from '../src/config.js';

const MAX_CONNECTIONS = 8; // 單一房間；伺服器（rooms）是 SERVER_CONNECTIONS
const MAX_PER_IP = 3; // 同一台電腦最多幾條連線（一台電腦就算開兩個視窗也夠用）
const MAX_SOCKETS = 32; // 還沒升級成遊戲連線的也算，最多幾條
// 伺服器（三張地圖各 5 人、殭屍模式 4 人，再留幾條給查詢）
const SERVER_CONNECTIONS = 24;
const SERVER_SOCKETS = 48;
// 猜錯房號的限制：6 位數房號只有 90 萬種，不限制的話用程式幾分鐘就能硬猜出來
const MAX_BAD_CODE_PER_IP = 5; // 同一台電腦猜錯 5 次就不讓它再連
const MAX_BAD_CODE = 30; // 整個房間被猜錯 30 次（換 IP 也算）就不再讓新的人加入，要重新開房
const ORIGIN_OK = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;

// 這台電腦在區網上的 IP（給朋友輸入用）
export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

// rooms：伺服器（0.52）：一次開三張地圖和殭屍模式（src/net/server.js）。開房、伺服器.bat 都是這個
// 沒有 rooms（測試用）：只開一張地圖。map：哪一張（'forest'、'mine'、'city'，或 'rotate' 每一局換一張）；lobby：有大廳
// make：自己給遊戲的部分（第一人稱的伺服器用，tools/fpsserver.mjs），連線的安全規則一樣
export function startLanHost({ port = NET_PORT, bind = '0.0.0.0', seed, code, name, map, mode, hostKey, lobby = true, rooms = false, make = null } = {}) {
  const roomCode = code ?? String(crypto.randomInt(100000, 1000000));
  const s = seed ?? crypto.randomInt(1, 2 ** 31);
  const maxConns = rooms ? SERVER_CONNECTIONS : MAX_CONNECTIONS;
  const maxSockets = rooms ? SERVER_SOCKETS : MAX_SOCKETS;
  const game = make ? make({ seed: s, code: roomCode, name, hostKey }) : rooms ? new GameServer({ seed: s, code: roomCode, name, hostKey }) : new GameHost({ seed: s, code: roomCode, name, map, mode, lobby, hostKey });
  const sockets = new Set();
  let conns = 0;
  const perIp = new Map(); // IP → 目前幾條遊戲連線
  const badCode = new Map(); // IP → 猜錯房號幾次
  let badTotal = 0;
  let tickFailed = false;
  const live = new Set(); // 已經升級成遊戲連線的（每秒送 ping）

  const server = http.createServer({ connectionsCheckingInterval: 1000 }, (req, res) => {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end();
  });
  server.headersTimeout = 5000;
  server.requestTimeout = 5000;
  server.on('connection', (s) => {
    if (sockets.size >= maxSockets) return s.destroy();
    // 還沒升級的連線：5 秒沒動靜就斷（headersTimeout 管不到「連上之後什麼都不送」的連線）
    s.setTimeout(5000, () => s.destroy());
    s.on('error', () => {});
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  server.on('upgrade', (req, socket) => {
    let pathname = '';
    try {
      pathname = new URL(req.url, 'http://x').pathname;
    } catch {
      // 格式不對
    }
    if (pathname !== '/game') return reject(socket, 404);
    if (!ORIGIN_OK.test(String(req.headers.origin))) return reject(socket, 403);
    const ip = String(socket.remoteAddress);
    if (badTotal >= MAX_BAD_CODE || (badCode.get(ip) ?? 0) >= MAX_BAD_CODE_PER_IP) return reject(socket, 403);
    if (conns >= maxConns || (perIp.get(ip) ?? 0) >= MAX_PER_IP) return reject(socket, 503);
    const conn = acceptUpgrade(req, socket, { maxMessage: 16 * 1024 });
    if (!conn) return;
    socket.setTimeout(0); // 升級之後改由 hello 逾時、訊息頻率、積壓上限來管
    conns++;
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    const sess = game.connect((text) => conn.send(text), () => conn.close());
    conn.on('pong', () => game.alive(sess));
    live.add(conn);
    conn.on('message', (text) => {
      // 最後一道防線：處理別人的訊息時出了沒想到的錯，只斷這一條連線，不讓整個遊戲伺服器當掉
      try {
        game.message(sess, text);
      } catch (err) {
        console.error('收到無法處理的訊息，已斷線', err);
        game.kick(sess);
      }
    });
    conn.on('close', () => {
      live.delete(conn);
      conns--;
      const n = (perIp.get(ip) ?? 1) - 1;
      if (n > 0) perIp.set(ip, n);
      else perIp.delete(ip);
      game.disconnect(sess);
      if (sess.badCode) {
        badTotal++;
        badCode.set(ip, (badCode.get(ip) ?? 0) + 1);
      }
    });
  });

  // 固定 60 Hz 跑遊戲邏輯（計時器不準時會補跑，但一次最多補 5 步）
  let last = performance.now();
  let acc = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    let n = 0;
    while (acc >= SIM_DT && n < 5) {
      // 最後一道防線：遊戲邏輯出錯時直接關房（大家算撤離成功），不要每秒 60 次一直出錯、也不讓整個伺服器當掉
      try {
        game.tick();
      } catch (err) {
        if (!tickFailed) console.error('遊戲邏輯出錯，已關閉房間', err);
        tickFailed = true;
        api.stop();
        return;
      }
      acc -= SIM_DT;
      n++;
    }
  }, 4);
  // 每秒送一次 ping：瀏覽器會自動回 pong，分頁在背景時也一樣（房主才知道連線還在）
  const pinger = setInterval(() => {
    for (const c of live) c.ping();
  }, 1000);

  const api = {
    code: roomCode,
    port,
    game,
    ips: lanAddresses(),
    // 被猜房號太多次：不再讓新的人加入（要重新開房）
    get locked() {
      return badTotal >= MAX_BAD_CODE;
    },
    stopped: false,
    onStop: null, // 房間結束時通知（例如遊戲邏輯出錯自己關掉的時候）
    stop() {
      if (api.stopped) return;
      api.stopped = true;
      clearInterval(timer);
      clearInterval(pinger);
      game.end('host'); // 大家都收到「房主結束了」：算撤離成功
      server.close();
      setTimeout(() => {
        for (const s of sockets) s.destroy();
      }, 300).unref();
      if (api.onStop) api.onStop();
    },
  };
  // 開好了才 resolve（port 給 0 時會拿到系統挑的連接埠，測試用）
  api.ready = new Promise((resolve, rejectP) => {
    server.once('error', (err) => {
      clearInterval(timer);
      clearInterval(pinger);
      rejectP(err);
    });
    server.listen(port, bind, () => {
      api.port = server.address().port;
      // 開好之後的錯誤：記下來就好，不要讓整個程式當掉
      server.removeAllListeners('error');
      server.on('error', (err) => console.error('區網連線出錯', err.message));
      resolve(api);
    });
  });
  return api;
}
