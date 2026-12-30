// 第一人稱版的連線：出發面板裡的「和朋友一起玩」、連到伺服器、組隊房間、回到隊伍。
// 只有從自己電腦的伺服器（第一人稱.bat、tools/serve.mjs）開的時候才會載入；網頁版、單一檔案沒有連線。
// 連線的規則、伺服器清單、房號、重置時間和原版一樣（src/net/client.js、src/main.js），加入之後的世界見 fmirror.js
import { NetClient, applyMapChanges, createMirror, queryServer, resetRoom } from '../../src/net/client.js';
import { JOIN_MIN_LEFT, cleanCode, cleanName, ipLabel } from '../../src/net/protocol.js';
import { GAME_VERSION } from '../../src/config.js';
import { MAPS } from '../../src/data/maps.js';
import { NET, PLACES } from './fdata.js';
import { Mirror } from './fmirror.js';
import { Pals } from './fpals.js';

export { chaseCam } from './fpals.js';

const KEY = 'fpsNet1'; // 名字、伺服器清單
const HOST = /^[A-Za-z0-9.-]{1,253}$/;
const MAX_SERVERS = 20;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class FpsClient extends NetClient {
  // room：哪一張地圖
  constructor({ tune, port = NET.port, room = PLACES[0], ...opt }) {
    super({ ...opt, port, room });
    this.tune = tune;
    this.mirror = null;
  }

  connect() {
    super.connect();
    const { ws } = this;
    if (!ws) return;
    ws.onopen = () => ws.send(JSON.stringify({
      t: 'hello', v: GAME_VERSION, fv: NET.ver, code: this.code, name: this.name, loadout: this.loadout, upgrades: this.upgrades, room: this.room,
      ...(this.squad ? { squad: true } : {}), ...(this.hostKey ? { hostKey: this.hostKey } : {}), ...(this.rejoin ? { rejoin: this.rejoin } : {}),
    }));
  }

  handle(msg) {
    if (msg.t === 'w') {
      if (this.world || !Number.isInteger(msg.id) || !Number.isInteger(msg.seed)) return;
      const w = createMirror(msg.seed, msg.id, this.room);
      w.time = Number.isFinite(msg.time) ? msg.time : 0;
      w.tick = Number.isInteger(msg.tick) ? msg.tick : 0;
      w.coop = true;
      w.raidNo = Number.isInteger(msg.raid) ? msg.raid : 0;
      w.rejoinKey = typeof msg.rj === 'string' && /^[0-9a-f]{32}$/.test(msg.rj) ? msg.rj : null;
      if (Array.isArray(msg.map)) applyMapChanges(w, msg.map, 1 << 16);
      w.since = w.time; // 這一局開始多久之後才進來的
      this.world = w;
      this.mirror = new Mirror(w, msg.seed, this.tune, (c) => this.sendInput(c));
      this.onWelcome?.(w);
    } else if (msg.t === 's') {
      if (!this.mirror) return;
      this.mirror.receive(msg);
      this.gotSnapshot(msg);
    } else super.handle(msg);
  }
}

// ---------- 設定 ----------

export function cleanNet(v) {
  const o = v && typeof v === 'object' ? v : {};
  const servers = [];
  for (const s of Array.isArray(o.servers) ? o.servers : []) {
    if (!s || typeof s.host !== 'string' || !HOST.test(s.host) || !cleanCode(s.code)) continue;
    if (!servers.some((q) => q.host === s.host && q.code === cleanCode(s.code))) servers.push({ host: s.host, code: cleanCode(s.code) });
  }
  return { name: typeof o.name === 'string' && o.name.trim() ? cleanName(o.name) : '', servers: servers.slice(0, MAX_SERVERS) };
}

// 伺服器那一行寫什麼、能不能進去
export function statusOf(st, now = Date.now(), room = PLACES[0]) {
  if (!st) return { text: '查詢中…', open: false };
  if (st.error) return { text: st.error, open: false };
  const r = st.rooms?.find((q) => q.id === room);
  if (!r) return { text: `這台沒有第一人稱的${MAPS[room].name}`, open: false };
  const left = Math.max(0, r.left - (now - (st.at ?? now)) / 1000);
  const full = r.players + r.lobby >= r.max;
  const who = `${r.players}／${r.max} 人${r.lobby ? `　組隊房間 ${r.lobby} 人` : ''}`;
  if (full) return { text: `滿了　${who}`, open: false, left };
  if (left < JOIN_MIN_LEFT) return { text: `這一局快結束了，${Math.ceil(left) + 5} 秒後開新的一局　${who}`, open: false, squad: true, left };
  return { text: `這一局還剩 ${clock(left)}　${who}`, open: true, squad: true, left };
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const o = await res.json();
  if (!res.ok) throw new Error(o.error || '沒有回應');
  return o;
}

const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text, fn, cls = '') => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
};

// ---------- 出發面板的連線 ----------

export class Online {
  // game：主程式給的 { tune, place() 選了哪一張地圖, storage, gear() 存檔裡帶進去的東西, enter(client) 進去了, ended(client, info) 斷線、結束了 }
  constructor(box, game) {
    this.box = box;
    this.game = game;
    let old = null;
    try {
      old = JSON.parse(game.storage?.getItem(KEY));
    } catch {
      // 讀不到就用預設
    }
    this.set = cleanNet(old);
    this.c = null; // 現在的連線（連線中、組隊房間、在一局裡）
    this.hosting = null;
    this.status = new Map();
    this.ticket = null; // 回隊證 { host, room, raid, key }
    this.lobby = null;
    this.asked = 0;
    this.pals = new Pals(document.getElementById('hud'));
    this.build();
  }

  save() {
    try {
      this.game.storage?.setItem(KEY, JSON.stringify(this.set));
    } catch {
      // 存不了就算了
    }
  }

  build() {
    const field = (id, name, more) => {
      const label = el('label', '', name);
      const input = Object.assign(el('input'), { id, autocomplete: 'off', spellcheck: false, ...more });
      label.append(input);
      return [label, input];
    };
    const [nameRow, name] = field('netname', '你的名字', { maxLength: 12, placeholder: '玩家', value: this.set.name });
    name.addEventListener('change', () => {
      this.set.name = name.value.trim() ? cleanName(name.value) : '';
      name.value = this.set.name;
      this.save();
    });
    this.name = name;
    this.list = el('div', 'servers');
    const [ipRow, ip] = field('netip', '朋友的 IP', { maxLength: 253, placeholder: '192.168.1.23' });
    const [codeRow, code] = field('netcode', '房號', { maxLength: 10, placeholder: '6 位數字', inputMode: 'numeric' });
    this.ip = ip;
    this.code = code;
    const addRow = el('form', 'add');
    addRow.append(ipRow, codeRow, Object.assign(button('加入清單', () => {}, 'small'), { type: 'submit' }));
    addRow.addEventListener('submit', (e) => {
      e.preventDefault();
      this.add();
    });
    this.msg = el('p', 'netmsg');
    this.msg.setAttribute('role', 'status');
    this.room = el('div', 'squad');
    this.room.hidden = true;
    this.mine = el('div', 'mine');
    this.rest = el('div');
    this.rest.append(nameRow, this.list, addRow, this.mine);
    this.box.append(
      el('h3', '', '和朋友一起玩'),
      el('p', '', '最多 5 個人，大家都是隊友，只打電腦敵人，打不到自己人。連線中遊戲不會暫停。'),
      this.rest, this.room, this.msg,
    );
    this.box.hidden = false;
  }

  say(text, bad = false) {
    this.msg.textContent = text;
    this.msg.classList.toggle('bad', bad);
  }

  servers() {
    const own = this.hosting ? [{ host: '127.0.0.1', code: this.hosting.code, own: true }] : [];
    return [...own, ...this.set.servers];
  }
  add() {
    const host = this.ip.value.trim();
    const code = cleanCode(this.code.value);
    if (!HOST.test(host)) return this.say('請輸入伺服器的 IP（例如 192.168.1.23）', true);
    if (!code) return this.say('房號是 6 位數字', true);
    if (!this.set.servers.some((s) => s.host === host && s.code === code)) this.set.servers = [...this.set.servers, { host, code }].slice(-MAX_SERVERS);
    this.save();
    this.ip.value = this.code.value = '';
    this.say('');
    this.refresh();
  }

  // 面板打開
  async open() {
    this.say('');
    this.render();
    clearInterval(this.timer);
    this.timer = setInterval(() => (this.asked = (this.asked + 1) % 10) ? this.render() : this.refresh(), 1000);
    try {
      const info = await api('/api/fps/host');
      this.hosting = info.running ? info : null;
    } catch {
      this.hosting = null;
    }
    this.refresh();
  }
  // 面板關掉：還沒進去的取消
  close() {
    clearInterval(this.timer);
    if (this.c && !this.c.world) this.leave();
  }

  refresh() {
    this.asked = 0;
    this.render();
    for (const s of this.servers()) {
      const k = `${s.host}|${s.code}`;
      queryServer(s.host, NET.port, s.code).then((r) => {
        this.status.set(k, { ...r, at: Date.now() });
        this.render();
      });
    }
  }

  render() {
    const busy = Boolean(this.c);
    const place = this.game.place();
    const say = [place, this.lobby ? JSON.stringify(this.lobby) : '', busy, JSON.stringify(this.hosting), this.ticket?.key, ...this.servers().map((s) => `${s.host}|${s.code}|${JSON.stringify(statusOf(this.status.get(`${s.host}|${s.code}`)))}`)].join('\n');
    if (say === this.shown) return;
    this.shown = say;
    this.rest.hidden = Boolean(this.lobby);
    this.room.hidden = !this.lobby;
    if (this.lobby) return this.renderLobby(this.lobby);
    const on = (b, ok) => Object.assign(b, { disabled: !ok || busy });
    this.list.replaceChildren(...this.servers().map((s) => {
      const st = this.status.get(`${s.host}|${s.code}`);
      const now = statusOf(st, Date.now(), place);
      const raid = st?.rooms?.find((r) => r.id === place)?.raid;
      const row = el('div', 'server');
      const head = el('div', 'head', s.own ? '這台電腦的伺服器' : `${st?.name ? `${st.name}　` : ''}${ipLabel(s.host)}　房號 ${s.code}`);
      const btns = el('div', 'btns');
      if (this.ticket && this.ticket.host === s.host && this.ticket.room === place && this.ticket.raid === raid && now.left >= JOIN_MIN_LEFT) btns.append(on(button('回到隊伍', () => this.join(s, { back: true }), 'go'), true));
      btns.append(
        on(button('直接進去', () => this.join(s), 'go'), now.open),
        on(button('組隊一起進去', () => this.join(s, { squad: true })), now.squad),
        on(button('重置時間', async () => {
          this.say('重置中…');
          const r = await resetRoom(s.host, NET.port, s.code, place);
          this.say(r.text || (r.ok ? '重新開始了' : '沒有成功'), !r.ok);
          this.refresh();
        }, 'small'), now.squad),
      );
      if (!s.own) btns.append(on(button('刪除', () => {
        this.set.servers = this.set.servers.filter((q) => q.host !== s.host || q.code !== s.code);
        this.save();
        this.render();
      }, 'small'), true));
      row.append(head, el('div', 'state', now.text), btns);
      return row;
    }));
    const h = this.hosting;
    this.mine.replaceChildren(...(h ? [
      el('p', '', `伺服器開著。叫朋友輸入　房號 ${h.code}　IP ${h.ips.map(ipLabel).join(' 或 ') || '（找不到這台電腦的區網 IP）'}${h.locked ? '\n有人一直猜房號，已經不讓新的人加入：請停止再重開' : ''}`),
      button('複製給朋友', async (e) => {
        const text = `霧嵐林場第一人稱　IP ${h.ips.join(' 或 ')}　房號 ${h.code}`;
        await navigator.clipboard.writeText(text).then(() => (e.target.textContent = '複製好了'), () => this.say(text));
      }, 'small'),
      on(button('停止伺服器', () => this.host(false), 'small'), true),
    ] : [on(button('在這台電腦開伺服器', () => this.host(true), 'small'), true)]));
  }

  async host(on) {
    this.say(on ? '開伺服器…' : '停止中…');
    try {
      const info = await api(on ? '/api/fps/host' : '/api/fps/host/stop', {});
      this.hosting = info.running ? info : null;
      this.say(on ? 'Windows 問要不要允許 Node.js 連線的時候，請選「私人網路」允許。關掉黑色視窗，伺服器就會停。' : '');
    } catch (err) {
      this.say(`伺服器開不起來：${err.message}`, true);
    }
    this.refresh();
  }

  // ---------- 加入 ----------

  // squad：先進組隊房間，大家一起出生在同一個地方；back：死掉之後帶著回隊證回到隊友旁邊
  join(s, { squad = false, back = false } = {}) {
    if (this.c) return;
    const key = back && this.ticket?.host === s.host ? this.ticket.key : null;
    if (back && !key) return this.say('回不了隊伍：這一局的隊伍已經不在了', true);
    const { loadout, upgrades } = this.game.gear();
    const room = this.game.place();
    const c = new FpsClient({ tune: this.game.tune, room, host: s.host, code: s.code, name: this.set.name || '玩家', loadout, upgrades, hostKey: s.own ? this.hosting?.hostKey : undefined, squad, rejoin: key });
    this.c = c;
    this.say('連線中…');
    this.render();
    c.onReject = (text) => {
      if (key && text.startsWith('回不了隊伍')) this.ticket = null;
    };
    c.onLobby = (l) => {
      if (this.c !== c) return;
      if (!this.lobby) this.say('');
      this.lobby = l;
      this.render();
    };
    c.onWelcome = (w) => {
      if (this.c !== c) return c.leave();
      this.lobby = null;
      this.say('');
      clearInterval(this.timer);
      if (w.rejoinKey) this.ticket = { host: s.host, room, raid: w.raidNo, key: w.rejoinKey };
      w.hostNote = s.own && this.hosting ? `房號 ${this.hosting.code}　IP ${this.hosting.ips.join(' 或 ')}` : '';
      this.game.enter(c, { back: Boolean(key) });
    };
    c.onEnd = ({ reason, rejected, insBack }) => {
      if (this.c !== c) return;
      this.c = null;
      this.lobby = null;
      if (c.world) return this.game.ended(c, { reason, insBack, res: c.endRes ?? null });
      this.say(rejected || (reason === 'failed' ? '連不上：請確認 IP、房號、對方有沒有開伺服器，以及防火牆' : '連線中斷'), true);
      this.refresh();
    };
    c.connect();
  }

  // 自己離開
  leave() {
    const { c } = this;
    this.c = null;
    this.lobby = null;
    clearInterval(c?.ping);
    c?.leave();
    this.say('');
    this.render();
  }

  renderLobby(l) {
    const me = l.players.find((q) => q.you);
    const list = el('ul');
    for (const q of l.players) list.append(el('li', q.ready || (l.lead && q.host) ? 'ready' : '', `${q.name}${q.you ? '（你）' : ''}　${l.lead && q.host ? '隊長' : q.ready ? '準備好了' : '還沒準備'}`));
    const btns = el('div', 'btns');
    if (l.lead && l.isHost) btns.append(Object.assign(button('大家一起進去', () => this.c?.start(), 'go'), { disabled: !l.canStart }));
    else btns.append(button(me?.ready ? '取消準備' : '準備好了', () => this.c?.setReady(!me?.ready), 'go'));
    btns.append(button('離開房間', () => {
      this.leave();
      this.refresh();
    }));
    const wait = l.countdown ? `${l.countdown} 秒後開始` : l.late ? '這一局快結束了，等下一局才能進去' : l.isHost ? (l.canStart ? '大家都準備好了' : '等大家按「準備好了」') : '等隊長按開始';
    this.room.replaceChildren(el('h4', '', `組隊房間　${MAPS[this.c?.room]?.name ?? ''}　這一局還剩 ${clock(l.left)}`), list, el('p', '', `${wait}。關掉這個畫面就會離開房間。`), btns);
  }
}

// 主程式載入這個檔案之後叫這個
export function setup(box, game) {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./net.css', import.meta.url).href }));
  return new Online(box, game);
}
