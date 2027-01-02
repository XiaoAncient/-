// 瀏覽器和瀏覽器直接連（WebRTC）：先用房號在配對服務（PeerJS）找到對方，交換連線的資料，之後遊戲的內容就不經過配對服務。
// 連好之後的每一條 Link 用起來和 WebSocket 一樣（send、close、onopen、onmessage、onclose），遊戲的連線程式不用改。
// 配對服務的格式照 PeerJS 的（https://github.com/peers/peerjs-server，MIT），沒有用它的程式
import { ROOM } from './fdata.js';

const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);
export const randomId = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => (b % 36).toString(36)).join('');
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(ROOM.size))].map((b) => ROOM.letters[b % ROOM.letters.length]).join('');
// 房號：小寫、空格、連字號都收；不對的回傳空字串
export function cleanRoomCode(v) {
  const s = typeof v === 'string' ? v.toUpperCase().replace(/[\s-]/g, '') : '';
  return s.length === ROOM.size && [...s].every((c) => ROOM.letters.includes(c)) ? s : '';
}
export const roomId = (code) => ROOM.prefix + code;

// ---------- 配對服務 ----------

export class Broker {
  // id：我在配對服務的名字。keep：斷了自己重連（房主要一直掛著，朋友才找得到）
  constructor(id, { url = ROOM.broker, keep = false, Socket = globalThis.WebSocket } = {}) {
    Object.assign(this, { id, url, keep, Socket });
    this.token = randomId();
    this.on = false; // 連著嗎
    this.stopped = false;
    this.tries = 0;
    this.onMessage = null; // (msg) 別人傳來的
    this.onState = null; // (連著嗎)
  }

  // 連上才算好。失敗：'taken' 這個名字有人用了、'down' 連不到配對服務
  start() {
    return new Promise((resolve, reject) => this.dial(resolve, reject));
  }

  dial(resolve, reject) {
    let ws;
    let opened = false;
    const fail = (why) => {
      clearTimeout(timer);
      if (opened) {
        this.on = false;
        this.onState?.(false);
      } else reject?.(why);
      if (this.ws === ws) this.ws = null;
      if (this.stopped || !this.keep || (!opened && resolve)) return;
      this.again = setTimeout(() => this.stopped || this.dial(), Math.min(30, 2 ** ++this.tries) * 1000);
    };
    const timer = setTimeout(() => ws?.close(), 10000);
    try {
      ws = new this.Socket(`${this.url}?key=${ROOM.key}&id=${this.id}&token=${this.token}&version=1.5.5`);
    } catch {
      return fail('down');
    }
    this.ws = ws;
    let why = 'down';
    const ready = () => {
      if (opened || ws !== this.ws) return;
      clearTimeout(timer);
      opened = this.on = true;
      this.tries = 0;
      this.onState?.(true);
      resolve?.();
    };
    // 重連的時候，配對服務還留著上一條的話不會說 OPEN：沒有被趕出來就是好了
    if (!resolve) ws.onopen = () => setTimeout(() => ws.readyState === 1 && why !== 'taken' && ready(), 1500);
    ws.onmessage = (m) => {
      let msg = null;
      try {
        msg = str(m.data, 1 << 17) && JSON.parse(m.data);
      } catch {
        // 格式不對
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'OPEN') ready();
      else if (msg.type === 'ID-TAKEN') {
        why = 'taken';
        ws.close();
      } else if (msg.type === 'ERROR') ws.close();
      else if (str(msg.src, 80)) this.onMessage?.(msg);
    };
    ws.onerror = () => {};
    ws.onclose = () => fail(why);
  }

  send(type, dst, payload) {
    if (this.on && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type, dst, payload }));
  }
  // 每幾秒叫一次，不然配對服務會當作離開了
  beat() {
    if (this.on && this.ws?.readyState === 1) this.ws.send('{"type":"HEARTBEAT"}');
  }

  stop() {
    this.stopped = true;
    this.on = false;
    clearTimeout(this.again);
    this.ws?.close();
  }
}

// ---------- 一條遊戲連線 ----------

// 長的訊息切開送：每一段第一個字是 +（還有）或 .（最後一段）
export function pieces(text, size = ROOM.chunk) {
  const out = [];
  let i = 0;
  for (; text.length - i > size; i += size) out.push(`+${text.slice(i, i + size)}`);
  out.push(`.${text.slice(i)}`);
  return out;
}
// 接回來。太長的回傳 false
export function joiner(max) {
  let buf = '';
  return (data) => {
    if (typeof data !== 'string' || (data[0] !== '+' && data[0] !== '.') || buf.length + data.length > max + 1) return false;
    buf += data.slice(1);
    if (data[0] === '+') return null;
    const text = buf;
    buf = '';
    return text;
  };
}

export class Link {
  constructor(dc, max = ROOM.maxOut) {
    this.dc = dc;
    this.readyState = 0;
    this.onopen = this.onmessage = this.onclose = this.onerror = null;
    const join = joiner(max);
    const open = () => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.();
    };
    dc.onopen = open;
    if (dc.readyState === 'open') queueMicrotask(open);
    dc.onclose = dc.onerror = () => this.dead();
    dc.onmessage = (m) => {
      if (this.readyState > 1) return;
      const text = join(m.data);
      if (text === false) this.close();
      else if (text !== null) this.onmessage?.({ data: text });
    };
  }

  send(text) {
    if (this.readyState !== 1) return;
    try {
      if (this.dc.bufferedAmount > ROOM.backlog) throw new Error('塞住了');
      for (const p of pieces(text)) this.dc.send(p);
    } catch {
      this.close();
    }
  }

  // 已經送出去的會先送完
  close() {
    if (this.readyState > 1) return;
    try {
      this.dc.close();
    } catch {
      // 已經關了
    }
    this.dead();
  }
  dead() {
    if (this.readyState > 1) return;
    this.readyState = 3;
    queueMicrotask(() => this.onclose?.());
  }
}

// ---------- 和一台電腦的連線 ----------

// 一台電腦一個，裡面可以開好幾條 Link。ctl 那一條只用來打招呼，確認對方還在
export class Peer {
  constructor(broker, to, conn, { ice = ROOM.ice, max = ROOM.maxOut } = {}) {
    Object.assign(this, { broker, to, conn, max });
    this.pc = new RTCPeerConnection({ iceServers: ice });
    this.links = new Set();
    this.waiting = []; // 對方的資料還沒設定好就先到的 ICE
    this.heard = performance.now();
    this.ready = false;
    this.gone = false;
    this.answered = false; // 對方回過話（加入的人用來分辨房主還在不在）
    this.onReady = null;
    this.onGone = null; // (原因)
    this.onLink = null; // 對方開了一條新的
    this.pc.onicecandidate = (e) => e.candidate && this.tell('CANDIDATE', { candidate: e.candidate.toJSON() });
    this.pc.onconnectionstatechange = () => ['failed', 'closed'].includes(this.pc.connectionState) && this.die('lost');
    this.pc.ondatachannel = ({ channel }) => {
      if (channel.label === 'ctl') return this.setCtl(channel);
      const link = this.wrap(channel);
      if (link) this.onLink?.(link);
    };
  }

  tell(type, more) {
    this.broker.send(type, this.to, { type: 'data', connectionId: this.conn, ...more }); // 配對服務會檢查格式，欄位要和 PeerJS 的一樣
  }

  setCtl(dc) {
    if (this.ctl) return dc.close();
    this.ctl = dc;
    const open = () => {
      if (this.ready || this.gone) return;
      this.ready = true;
      this.heard = performance.now();
      this.onReady?.();
    };
    dc.onopen = open;
    dc.onmessage = () => (this.heard = performance.now());
    dc.onclose = () => this.die('lost');
    if (dc.readyState === 'open') open();
  }

  wrap(dc) {
    if (this.gone || this.links.size >= ROOM.links) return void dc.close();
    const link = new Link(dc, this.max);
    this.links.add(link);
    dc.addEventListener('close', () => this.links.delete(link));
    return link;
  }
  open() {
    return this.wrap(this.pc.createDataChannel('g'));
  }

  // 加入的人先開口
  async call() {
    this.setCtl(this.pc.createDataChannel('ctl'));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    this.tell('OFFER', { sdp: { type: 'offer', sdp: this.pc.localDescription.sdp }, label: this.conn, reliable: true, serialization: 'raw' });
  }

  // 配對服務轉來的
  async take(msg) {
    const p = msg.payload;
    try {
      if (msg.type === 'CANDIDATE') {
        const c = p.candidate;
        if (!c || typeof c !== 'object' || this.waiting.length > 60) return;
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(c);
        else this.waiting.push(c);
        return;
      }
      const sdp = str(p.sdp?.sdp, 40000);
      if (!sdp) return;
      if (msg.type === 'ANSWER') this.answered = true;
      await this.pc.setRemoteDescription({ type: msg.type === 'OFFER' ? 'offer' : 'answer', sdp });
      for (const c of this.waiting.splice(0)) await this.pc.addIceCandidate(c);
      if (msg.type !== 'OFFER') return;
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      this.tell('ANSWER', { sdp: { type: 'answer', sdp: this.pc.localDescription.sdp } });
    } catch (err) {
      if (!this.gone) console.error('直接連線的資料有問題', err);
    }
  }

  // 每 ROOM.beat 秒叫一次
  beat() {
    if (this.gone) return;
    const quiet = (performance.now() - this.heard) / 1000;
    if (quiet > (this.ready ? ROOM.dead : ROOM.dial)) return this.die(this.ready ? 'lost' : 'far');
    if (this.ctl?.readyState === 'open') this.ctl.send('p');
  }

  die(why) {
    if (this.gone) return;
    this.gone = true;
    for (const l of [...this.links]) l.close();
    this.links.clear();
    // 等一下再關：剛送出去的（房間關掉了）才送得到
    setTimeout(() => this.pc.close(), 300);
    this.onGone?.(why);
  }
}

// ---------- 加入的人 ----------

// 到一個房間的連線：第一次用的時候才連，之後查詢、加入都用同一條；斷了下次再重連
export class Caller {
  constructor(code, opt = {}) {
    this.code = code;
    this.opt = opt;
    this.peer = null;
    this.why = ''; // 上一次為什麼連不上：'none' 沒有這個房間、'far' 連不到對方、'down' 連不到配對服務
  }

  // 連好了回傳 Peer，連不上丟出原因
  async reach(limit = ROOM.dial) {
    if (this.going) return this.going;
    this.why = '';
    const broker = new Broker(`${ROOM.prefix}p-${randomId()}`, this.opt);
    const to = roomId(this.code);
    const going = (async () => {
      const t0 = performance.now();
      try {
        await broker.start();
      } catch {
        throw 'down';
      }
      const peer = new Peer(broker, to, `dc_${randomId()}`, this.opt);
      this.peer = peer;
      const timer = setInterval(() => {
        peer.beat();
        if (++this.beats % 2 === 0) broker.beat();
      }, ROOM.beat * 1000);
      this.beats = 0;
      return new Promise((resolve, reject) => {
        const late = setTimeout(() => peer.die(peer.answered ? 'far' : 'none'), Math.max(1, limit * 1000 - (performance.now() - t0)));
        broker.onMessage = (msg) => {
          if (msg.src !== to) return;
          if (msg.type === 'EXPIRE') return void (peer.answered || peer.die('none'));
          if (msg.payload?.connectionId === peer.conn && ['ANSWER', 'CANDIDATE'].includes(msg.type)) peer.take(msg);
        };
        peer.onReady = () => {
          clearTimeout(late);
          resolve(peer);
          setTimeout(() => broker.stop(), 5000); // 連好了就用不到配對服務了（多留一下，等備用的路線送完）
        };
        peer.onGone = (why) => {
          clearTimeout(late);
          clearInterval(timer);
          broker.stop();
          this.why = why;
          this.going = this.peer = null; // 下次要用再重連
          reject(why);
        };
        peer.call().catch(() => peer.die('far'));
      });
    })();
    this.going = going;
    going.catch((why) => {
      this.why = String(why);
      if (this.going === going) this.going = null;
      broker.stop();
    });
    return going;
  }

  // 開一條，用起來和 WebSocket 一樣（還沒連好的時候也可以先拿到）
  open() {
    const out = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null };
    let link = null;
    out.send = (text) => link?.send(text);
    out.close = () => {
      if (link) return link.close();
      if (out.readyState > 1) return;
      out.readyState = 3;
      queueMicrotask(() => out.onclose?.());
    };
    this.reach().then((peer) => {
      if (out.readyState !== 0) return;
      link = peer.open();
      if (!link) return out.close();
      link.onopen = () => {
        out.readyState = 1;
        out.onopen?.();
      };
      link.onmessage = (m) => out.onmessage?.(m);
      link.onclose = () => {
        out.readyState = 3;
        out.onclose?.();
      };
    }, () => out.close());
    return out;
  }

  // 玩到一半斷了：房主還在嗎。'alive' 還在（是自己這邊斷的）、'gone' 找不到房主了、'down' 自己的網路也不通
  async probe() {
    const c = new Caller(this.code, this.opt);
    try {
      await c.reach(ROOM.probe);
      return 'alive';
    } catch (why) {
      return why === 'none' ? 'gone' : why === 'down' ? 'down' : 'alive';
    } finally {
      c.stop();
    }
  }

  stop() {
    this.peer?.die('bye');
  }
}
