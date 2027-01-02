// 瀏覽器當房主（demo/fps/frtc.js、froom.js、fworker.js）：配對服務和 WebRTC 用假的，遊戲是真的
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GAME_VERSION } from '../src/config.js';
import { NET, ROOM } from '../demo/fps/fdata.js';
import { Broker, Caller, cleanRoomCode, joiner, newCode, pieces, roomId } from '../demo/fps/frtc.js';
import { INNER, Room } from '../demo/fps/froom.js';
import { serve } from '../demo/fps/fworker.js';
import { build, buildOnline } from '../tools/webdemo.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(10)) if (fn()) return;
  assert.fail(`等不到：${what}`);
}

// 假的配對服務：照 PeerServer 的規則轉送
function fakeBroker() {
  const on = new Map();
  class Socket {
    constructor(url) {
      this.id = new URL(url).searchParams.get('id');
      this.readyState = 0;
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
        if (on.has(this.id)) return this.say({ type: 'ID-TAKEN' });
        on.set(this.id, this);
        this.say({ type: 'OPEN' });
      });
    }
    say(m) {
      this.onmessage?.({ data: JSON.stringify(m) });
    }
    send(text) {
      const m = JSON.parse(text);
      if (m.type === 'HEARTBEAT') return;
      const to = on.get(m.dst);
      setTimeout(() => (to ? to.say({ ...m, src: this.id }) : this.say({ type: 'EXPIRE', src: m.dst })));
    }
    close() {
      if (this.readyState > 1) return;
      this.readyState = 3;
      if (on.get(this.id) === this) on.delete(this.id);
      setTimeout(() => this.onclose?.());
    }
  }
  return { Socket, on, url: 'ws://fake/peerjs' };
}

// 假的 WebRTC：sdp 就是編號，兩邊都設定好就通了
function fakeRTC(t) {
  const all = new Map();
  let n = 0;
  class Channel extends EventTarget {
    constructor(label) {
      super();
      Object.assign(this, { label, readyState: 'connecting', bufferedAmount: 0 });
    }
    open() {
      this.readyState = 'open';
      this.onopen?.();
    }
    send(data) {
      assert.equal(this.readyState, 'open');
      setTimeout(() => this.other.readyState === 'open' && this.other.onmessage?.({ data }));
    }
    close() {
      setTimeout(() => {
        for (const c of [this, this.other]) {
          if (!c || c.readyState === 'closed') continue;
          c.readyState = 'closed';
          c.onclose?.();
          c.dispatchEvent(new Event('close'));
        }
      });
    }
  }
  class PC {
    constructor() {
      this.id = String(++n);
      all.set(this.id, this);
      this.mine = [];
      this.connectionState = 'new';
    }
    createDataChannel(label) {
      const c = new Channel(label);
      this.mine.push(c);
      if (this.up) this.pair(c);
      return c;
    }
    pair(c) {
      const d = new Channel(c.label);
      c.other = d;
      d.other = c;
      setTimeout(() => {
        this.far.ondatachannel?.({ channel: d });
        d.open();
        c.open();
      });
    }
    async createOffer() {
      return { type: 'offer', sdp: this.id };
    }
    async createAnswer() {
      return { type: 'answer', sdp: this.id };
    }
    async setLocalDescription(d) {
      this.localDescription = d;
    }
    async setRemoteDescription(d) {
      this.remoteDescription = d;
      this.far = all.get(d.sdp);
      if (d.type !== 'answer') return;
      this.up = this.far.up = true;
      this.mine.forEach((c) => this.pair(c));
    }
    async addIceCandidate() {}
    close() {
      for (const c of this.mine) c.close();
    }
  }
  const old = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = PC;
  t.after(() => (globalThis.RTCPeerConnection = old));
}
// 假的 Worker：遊戲在同一個執行緒跑
function fakeWorker() {
  const { port1, port2 } = new MessageChannel();
  serve(port2);
  port1.terminate = () => {
    port1.close();
    port2.close();
  };
  return port1;
}
const talk = (link) => {
  const got = [];
  link.onmessage = (m) => got.push(JSON.parse(m.data));
  link.onclose = () => got.push({ t: 'closed' });
  return got;
};
const hello = (name) => JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: INNER, room: 'forest', name, loadout: null, upgrades: {} });

test('房號：六個不容易看錯的字，打小寫、中間空一格也可以', () => {
  for (let i = 0; i < 200; i++) assert.equal(cleanRoomCode(newCode()).length, 6);
  assert.equal(cleanRoomCode(' k7m-2qp '), 'K7M2QP');
  for (const bad of ['', null, 5, 'K7M2Q', 'K7M2QPP', 'K7M2Q0', 'K7M2QI', '<b>123']) assert.equal(cleanRoomCode(bad), '');
});

test('長的訊息切開送、接得回來；亂送的、太長的不收', () => {
  const text = '霧'.repeat(ROOM.chunk * 2 + 5);
  const join = joiner(ROOM.maxOut);
  const parts = pieces(text);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => join(p)), [null, null, text]);
  assert.equal(joiner(100)('{"t":1}'), false);
  assert.equal(joiner(100)(new ArrayBuffer(4)), false);
  const small = joiner(100);
  assert.equal(small(`+${'a'.repeat(60)}`), null);
  assert.equal(small(`+${'a'.repeat(60)}`), false);
});

test('配對服務：名字有人用了、連不上，都說得出原因；斷了會自己重連', async () => {
  const net = fakeBroker();
  const a = new Broker(roomId('AAAAAA'), { ...net, keep: true });
  await a.start();
  await assert.rejects(new Broker(roomId('AAAAAA'), net).start(), (why) => why === 'taken');
  await assert.rejects(new Broker('x', { ...net, Socket: class { constructor() { throw new Error('擋住了'); } } }).start(), (why) => why === 'down');
  const seen = [];
  a.onState = (on) => seen.push(on);
  net.on.get(roomId('AAAAAA')).close();
  await until(() => seen.length === 2, '重連');
  assert.deepEqual(seen, [false, true]);
  a.stop();
});

test('開房、用房號加入、一起在同一局；房主關掉的時候大家都收得到', async (t) => {
  fakeRTC(t);
  const net = fakeBroker();
  const room = new Room({ name: '阿明的房間', make: fakeWorker, ...net });
  await room.start();
  t.after(() => room.stop(true));
  const caller = new Caller(room.code, net);

  const ask = caller.open();
  const info = talk(ask);
  ask.onopen = () => ask.send(JSON.stringify({ t: 'info', v: GAME_VERSION, code: INNER }));
  await until(() => info.length, '房間資料');
  assert.equal(info[0].t, 'i');
  assert.equal(info[0].name, '阿明的房間');
  assert.deepEqual(info[0].rooms.map((r) => r.map ?? r.id).length, 4);

  const mine = room.open();
  const a = talk(mine);
  mine.onopen = () => mine.send(hello('阿明'));
  const far = caller.open();
  const b = talk(far);
  far.onopen = () => far.send(hello('小華'));
  await until(() => a.some((m) => m.t === 'w') && b.some((m) => m.t === 'w'), '兩個人都進去');
  await until(() => a.some((m) => m.t === 's') && b.some((m) => m.t === 's'), '遊戲在跑');
  assert.equal(room.friends, 1);
  assert.equal(await caller.probe(), 'alive', '房主還在：自己斷線的算失蹤');

  room.stop();
  await until(() => b.some((m) => m.t === 'end'), '朋友收到房間關了');
  assert.equal(b.find((m) => m.t === 'end').reason, 'host');
  assert.ok(a.some((m) => m.t === 'end'));
  await until(() => b.at(-1).t === 'closed', '連線關掉');
  assert.equal(await caller.probe(), 'gone', '房主不在了：算撤離');
});

test('網頁直接關掉：來不及等背景的遊戲，也會先告訴朋友', async (t) => {
  fakeRTC(t);
  const net = fakeBroker();
  const room = new Room({ make: fakeWorker, ...net });
  await room.start();
  const far = new Caller(room.code, net).open();
  const got = talk(far);
  far.onopen = () => far.send(hello('小華'));
  await until(() => got.some((m) => m.t === 'w'), '進去');
  room.stop(true);
  await until(() => got.some((m) => m.t === 'end' && m.reason === 'host'), '收到房間關了');
});

test('房號不對：說沒有這個房間；一台電腦不能一直開新的連線', async (t) => {
  fakeRTC(t);
  const net = fakeBroker();
  const none = new Caller('ZZZZZZ', net);
  const link = none.open();
  const got = talk(link);
  await until(() => got.length, '連不上');
  assert.equal(got[0].t, 'closed');
  assert.equal(none.why, 'none');

  const room = new Room({ make: fakeWorker, ...net });
  await room.start();
  t.after(() => room.stop(true));
  const caller = new Caller(room.code, net);
  const links = Array.from({ length: ROOM.links + 2 }, () => caller.open());
  await until(() => links.filter((l) => l.readyState === 1).length === ROOM.links && links.filter((l) => l.readyState === 3).length === 2, '多的被擋下來');
});

test('帶連線的網頁版：檔案都有、沒有同事的原始照片；Claude 上的網頁不帶', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpsroom-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const list = await buildOnline(path.join(dir, 'on'));
  for (const f of ['fnet', 'frtc', 'froom', 'fworker', 'fhost', 'fproto']) assert.ok(list.includes(`demo/fps/${f}.js`), f);
  assert.ok(fs.existsSync(path.join(dir, 'on/demo/fps/net.css')));
  assert.match(fs.readFileSync(path.join(dir, 'on/index.html'), 'utf8'), /<html [^>]*data-online="1"/);
  for (const f of list) assert.doesNotMatch(f, /Boss photo/, f);
  // 測試網址：寫著哪一版，房號和正式的不一樣
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'on/index.html'), 'utf8'), /data-test/);
  await buildOnline(path.join(dir, 'test'), 'abc1234');
  assert.match(fs.readFileSync(path.join(dir, 'test/index.html'), 'utf8'), /<html [^>]*data-online="1" data-test="abc1234">/);
  const prefix = (d) => /prefix: '([^']+)'/.exec(fs.readFileSync(path.join(dir, d, 'demo/fps/fdata.js'), 'utf8'))[1];
  assert.notEqual(prefix('test'), prefix('on'));
  await assert.rejects(buildOnline(path.join(dir, 'bad'), '"><script>'));
  const plain = await build(path.join(dir, 'off'));
  assert.ok(!plain.some((f) => /fnet|frtc|froom|fworker|fhost/.test(f)));
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'off/index.html'), 'utf8'), /data-online/);
});
