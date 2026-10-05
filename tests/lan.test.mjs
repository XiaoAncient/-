import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { startLanHost } from '../tools/lanhost.mjs';
import { GAME_VERSION } from '../src/config.js';

// 真的開一個房（只綁在 127.0.0.1，系統挑連接埠），用真的連線測
const CODE = '654321';
let host;
test.before(async () => {
  host = await startLanHost({ port: 0, bind: '127.0.0.1', code: CODE, seed: 7331, lobby: false }).ready; // 測連線本身：不用大廳
});
test.after(() => host.stop());

const url = () => `ws://127.0.0.1:${host.port}/game`;
const GOOD_ORIGIN = 'http://127.0.0.1:8787';

function open(origin = GOOD_ORIGIN) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url(), { headers: origin ? { origin } : {} });
    const inbox = [];
    ws.onmessage = (m) => inbox.push(JSON.parse(m.data));
    ws.onopen = () => resolve({ ws, inbox, ok: true });
    ws.onerror = () => resolve({ ws, inbox, ok: false });
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await wait(10);
  }
  return false;
}

// 自己手寫 HTTP 升級，用來送不合規格的東西
function raw(path = '/game', origin = GOOD_ORIGIN) {
  return new Promise((resolve) => {
    const s = net.connect(host.port, '127.0.0.1');
    let head = '';
    let done = false;
    s.on('data', (d) => {
      if (done) return;
      head += d.toString('latin1');
      if (head.includes('\r\n\r\n')) {
        done = true;
        resolve({ s, status: Number(head.split(' ')[1]) });
      }
    });
    s.on('error', () => {});
    const key = crypto.randomBytes(16).toString('base64');
    s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nOrigin: ${origin}\r\n\r\n`);
  });
}

const closed = (s) => new Promise((r) => (s.destroyed ? r(true) : s.on('close', () => r(true))));

test('從遊戲自己的網頁連進來，加入之後每一步都收到畫面狀態', async () => {
  const c = await open();
  assert.ok(c.ok);
  c.ws.send(JSON.stringify({ t: 'hello', v: GAME_VERSION, code: CODE, name: '測試' }));
  assert.ok(await until(() => c.inbox.some((m) => m.t === 'w')), '應該收到歡迎訊息');
  assert.ok(await until(() => c.inbox.filter((m) => m.t === 's').length >= 10), '應該持續收到畫面狀態');
  c.ws.close();
});

test('別的網站想透過瀏覽器連進來：Origin 不對，拒絕', async () => {
  for (const origin of ['http://evil.example', 'http://192.168.1.5:8787', 'null', '']) {
    const { status, s } = await raw('/game', origin);
    assert.equal(status, 403, `Origin「${origin}」應該被拒絕`);
    s.destroy();
  }
});

test('不是 /game 的路徑、一般的網頁請求：一律 404', async () => {
  const { status, s } = await raw('/etc/passwd');
  assert.equal(status, 404);
  s.destroy();
  const res = await fetch(`http://127.0.0.1:${host.port}/index.html`);
  assert.equal(res.status, 404);
});

test('沒有加遮罩的封包（違反規格）：斷線', async () => {
  const { s } = await raw();
  s.write(Buffer.from([0x81, 0x02, 0x68, 0x69])); // 文字「hi」，沒有遮罩
  assert.ok(await closed(s));
});

test('超過 16 KB 的訊息：斷線', async () => {
  const { s } = await raw();
  const len = 64 * 1024;
  const head = Buffer.alloc(14);
  head[0] = 0x81;
  head[1] = 0x80 | 127;
  head.writeUInt32BE(0, 2);
  head.writeUInt32BE(len, 6);
  s.write(head); // 只送標頭就知道太大
  assert.ok(await closed(s));
});

test('二進位訊息、不是 UTF-8 的文字：斷線', async () => {
  const mask = [1, 2, 3, 4];
  const frame = (op, bytes) => Buffer.from([0x80 | op, 0x80 | bytes.length, ...mask, ...bytes.map((b, i) => b ^ mask[i & 3])]);
  const a = await raw();
  a.s.write(frame(2, [1, 2, 3]));
  assert.ok(await closed(a.s));
  const b = await raw();
  b.s.write(frame(1, [0xff, 0xfe]));
  assert.ok(await closed(b.s));
});

test('房號不對：收到原因後被斷線', async () => {
  const c = await open();
  c.ws.send(JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '000000' }));
  assert.ok(await until(() => c.ws.readyState === 3));
  assert.match(c.inbox.find((m) => m.t === 'x').text, /房號/);
});

test('一則惡意訊息不會讓開房的電腦當掉；之後的人照樣能加入', async () => {
  const mask = [1, 2, 3, 4];
  const text = (str) => {
    const b = [...Buffer.from(str)];
    return Buffer.from([0x81, 0x80 | b.length, ...mask, ...b.map((x, i) => x ^ mask[i & 3])]);
  };
  const a = await raw();
  a.s.write(text('{"t":"hello","v":{"toString":1}}'));
  assert.ok(await closed(a.s));
  const c = await open();
  c.ws.send(JSON.stringify({ t: 'hello', v: GAME_VERSION, code: CODE, name: '還活著' }));
  assert.ok(await until(() => c.inbox.some((m) => m.t === 'w')), '伺服器應該還活著');
  c.ws.close();
});

test('一直送空的分段訊息：斷線（不會把記憶體撐爆）', async () => {
  const { s } = await raw();
  const mask = [0, 0, 0, 0];
  s.write(Buffer.from([0x01, 0x80, ...mask])); // 文字訊息的第一段，還沒結束
  const empty = Buffer.from([0x00, 0x80, ...mask]); // 空的後續分段
  for (let i = 0; i < 100; i++) s.write(empty);
  assert.ok(await closed(s));
});

// 放在最後：這個測試會讓 127.0.0.1 被封鎖
test('房號猜錯 5 次：這台電腦被封鎖，不能再連', async () => {
  for (let i = 0; i < 5; i++) {
    const c = await open();
    c.ws.send(JSON.stringify({ t: 'hello', v: GAME_VERSION, code: String(100000 + i) }));
    assert.ok(await until(() => c.ws.readyState === 3));
  }
  await wait(50);
  const { status, s } = await raw();
  assert.equal(status, 403);
  s.destroy();
});

test('網路卡了一下、一次湧進很多則小訊息：照常處理，不會斷線', async () => {
  const { Conn } = await import('../tools/ws.mjs');
  const { EventEmitter } = await import('node:events');
  const sock = Object.assign(new EventEmitter(), { setNoDelay() {}, write() {}, end() {}, destroy() {}, writableLength: 0 });
  const conn = new Conn(sock, 16 * 1024);
  const got = [];
  conn.on('message', (t) => got.push(t));
  const mask = [7, 8, 9, 10];
  const frame = (text) => {
    const b = [...Buffer.from(text)];
    return Buffer.from([0x81, 0x80 | 126, (b.length >> 8) & 255, b.length & 255, ...mask, ...b.map((x, i) => x ^ mask[i & 3])]);
  };
  const one = frame(JSON.stringify({ t: 'in', i: { moveX: 1, pad: 'x'.repeat(200) } }));
  sock.emit('data', Buffer.concat(Array.from({ length: 300 }, () => one))); // 約 70 KB 一次到
  assert.equal(got.length, 300);
  assert.equal(conn.closed, false);
});
