// 最小的 WebSocket 伺服器端（不用第三方套件）。只處理遊戲需要的部分：
//   文字訊息、分段訊息、ping/pong、關閉。
// 安全規則：
//   - 用戶端送來的每一個 frame 都必須加遮罩（規格要求），不然斷線
//   - 單一訊息最大 maxMessage 位元組，超過就斷線；累積在緩衝區的資料也有上限
//   - 只接受文字訊息，而且必須是正確的 UTF-8
//   - 對方收得太慢（緩衝區堆太多）就斷線，不會把伺服器記憶體撐爆
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_BACKLOG = 1 << 20; // 送不出去的資料超過 1 MB 就斷線
const MAX_FRAGMENTS = 64; // 一則訊息最多分幾段（空的分段也要算，不然對方一直送空分段會把記憶體撐爆）
const utf8 = new TextDecoder('utf-8', { fatal: true });

// HTTP 升級成 WebSocket。格式不對就回 400 並關閉，回傳 null
export function acceptUpgrade(req, socket, { maxMessage = 16 * 1024 } = {}) {
  const key = req.headers['sec-websocket-key'];
  const ok =
    String(req.headers.upgrade).toLowerCase() === 'websocket' &&
    typeof key === 'string' &&
    /^[A-Za-z0-9+/]{22}==$/.test(key) &&
    req.headers['sec-websocket-version'] === '13';
  if (!ok) {
    reject(socket, 400);
    return null;
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  return new Conn(socket, maxMessage);
}

export function reject(socket, status) {
  const text = { 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 503: 'Service Unavailable' }[status] ?? 'Error';
  try {
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  } catch {
    // 已經斷了
  }
  socket.destroy();
}

export class Conn extends EventEmitter {
  constructor(socket, maxMessage) {
    super();
    this.socket = socket;
    this.maxMessage = maxMessage;
    this.buf = Buffer.alloc(0);
    this.parts = null; // 分段訊息收到一半
    this.partsLen = 0;
    this.closed = false;
    socket.setNoDelay(true);
    socket.on('data', (d) => this.onData(d));
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
  }

  onData(chunk) {
    if (this.closed) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const b = this.buf;
      // 剩下還沒收完的那一段：不會比一則訊息加上表頭還大（大的話一定是亂送的）
      if (b.length > this.maxMessage + 14 && !this.frameReady(b)) return this.fail(1009);
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const rsv = b[0] & 0x70;
      const op = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (rsv || !masked) return this.fail(1002);
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        if (b.readUInt32BE(2) !== 0) return this.fail(1009);
        len = b.readUInt32BE(6);
        off = 10;
      }
      if (len > this.maxMessage) return this.fail(1009);
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      if (op >= 8) {
        // 控制訊息：不能分段、最多 125 位元組
        if (!fin || len > 125) return this.fail(1002);
        if (op === 8) return this.close(1000);
        if (op === 9) this.write(0x8a, payload);
        if (op === 10) this.emit('pong'); // 我們送出的 ping 的回應：連線還在
        continue;
      }
      if (op === 2) return this.fail(1003); // 不收二進位資料
      if (op === 1) {
        if (this.parts) return this.fail(1002);
        this.parts = [payload];
        this.partsLen = len;
      } else if (op === 0) {
        if (!this.parts) return this.fail(1002);
        if (this.parts.length >= MAX_FRAGMENTS) return this.fail(1009);
        this.parts.push(payload);
        this.partsLen += len;
      } else {
        return this.fail(1002);
      }
      if (this.partsLen > this.maxMessage) return this.fail(1009);
      if (!fin) continue;
      const data = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
      this.parts = null;
      this.partsLen = 0;
      let text;
      try {
        text = utf8.decode(data);
      } catch {
        return this.fail(1007);
      }
      this.emit('message', text);
      if (this.closed) return;
    }
  }

  // 緩衝區開頭那則訊息收完了沒（收完了就照常處理，不算太大）
  frameReady(b) {
    if (b.length < 2) return false;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) {
      if (b.length < 4) return false;
      len = b.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (b.length < 10) return false;
      len = b.readUInt32BE(6);
      off = 10;
    }
    return len <= this.maxMessage && b.length >= off + 4 + len;
  }

  // 送 ping：瀏覽器會自動回 pong（就算分頁在背景、網頁的程式被暫停也會回）
  ping() {
    this.write(0x89, Buffer.alloc(0));
  }

  write(opcode, payload) {
    if (this.closed) return;
    const len = payload.length;
    const head = len < 126 ? Buffer.from([opcode, len]) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    if (len >= 126 && len < 65536) {
      head[0] = opcode;
      head[1] = 126;
      head.writeUInt16BE(len, 2);
    } else if (len >= 65536) {
      head[0] = opcode;
      head[1] = 127;
      head.writeUInt32BE(0, 2);
      head.writeUInt32BE(len, 6);
    }
    this.socket.write(Buffer.concat([head, payload]));
    // 對方收得太慢：斷線，不要讓資料一直堆在記憶體裡
    if (!this.closing && this.socket.writableLength > MAX_BACKLOG) this.fail(1008);
  }

  send(text) {
    this.write(0x81, Buffer.from(text, 'utf8'));
  }

  close(code = 1000) {
    if (this.closed || this.closing) return;
    this.closing = true;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code, 0);
    try {
      this.write(0x88, p);
      this.socket.end();
    } catch {
      // 已經斷了
    }
    this.finish();
    setTimeout(() => this.socket.destroy(), 1000).unref();
  }

  fail(code) {
    this.close(code);
  }

  finish() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}
