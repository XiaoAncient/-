import { GameHost } from './host.js';
import { GAME_VERSION, SIM_HZ } from '../config.js';
import { HELLO_TIMEOUT, SNAP_EVERY, cleanCode, cleanName } from './protocol.js';
import { mapDef, MAP_IDS, ZOMBIE_MAP, TRAIN_MAP } from '../data/maps.js';
import { HEIST_MAPS } from '../data/heist.js';
import { raidTime } from '../sim/raid.js';

// 伺服器（0.52）：一個伺服器同時開三張地圖、殭屍模式、搶劫模式（0.64：銀樓、銀行），每一張是一個 GameHost（src/net/host.js）。
//   一般地圖：一直開著（時間到了自動開新的一局），隨時可以進去；三張的剩餘時間錯開。
//     進去時選「單人」（直接進去）或「組隊」（先進那張地圖的組隊房間，大家都準備好了隊長按開始，一起進去；同一隊的是隊友，其他人都是敵人）。
//     裡面沒有活著的人的時候，可以按「重置時間」開新的一局。
//   殭屍模式、搶劫模式：第一個進來的人是房長，大家都準備好了房長按開始；開始之後進來的人直接加入；結束之後回到房間。
//
// 網路的部分在 tools/lanhost.mjs（和單一房間一樣的介面：connect、message、disconnect、alive、kick、tick、end）。
// 一條連線的第一則訊息決定它要做什麼：info 查詢所有房間、reset 重置一張地圖的時間（都是回答完就斷線）、hello 進某一間。
// 安全：房號、版本照 GameHost 一樣檢查；房間的代號只接受認得的；進了房間之後的訊息全部交給那一間的 GameHost 檢查。

export const ROOM_IDS = [...MAP_IDS, ZOMBIE_MAP, ...HEIST_MAPS, TRAIN_MAP];

export class GameServer {
  // stagger：三張地圖的剩餘時間錯開（霧嵐林場剛開始、黑石礦場過了三分之一、市區過了三分之二）
  constructor({ seed = 1, code, name = '霧嵐林場伺服器', hostKey = null, stagger = true }) {
    this.code = code;
    this.name = cleanName(name);
    this.hostKey = hostKey;
    this.rooms = new Map();
    this.make = new Map(); // 房間 → 開一間新的（那一間出錯的時候重開）
    MAP_IDS.forEach((id, i) => this.make.set(id, (n = 0) => new GameHost({ seed: (seed + i * 7919 + n * 104729) >>> 0, code, name: this.name, map: id, mode: 'ffa', squads: true, hostKey, snapEvery: SNAP_EVERY })));
    this.make.set(ZOMBIE_MAP, (n = 0) => new GameHost({ seed: (seed + 31337 + n * 104729) >>> 0, code, name: this.name, map: ZOMBIE_MAP, lobby: true, leader: true, hostKey, snapEvery: SNAP_EVERY }));
    // 搶劫模式（0.64）：和殭屍模式一樣，第一個進來的人是房長
    HEIST_MAPS.forEach((id, i) => this.make.set(id, (n = 0) => new GameHost({ seed: (seed + 64646 + i * 7919 + n * 104729) >>> 0, code, name: this.name, map: id, lobby: true, leader: true, hostKey, snapEvery: SNAP_EVERY })));
    // 火車模式（0.76）：和殭屍模式一樣，第一個進來的人是房長；2 個人以上才能開始（host.js 的 minPlayers）
    this.make.set(TRAIN_MAP, (n = 0) => new GameHost({ seed: (seed + 76767 + n * 104729) >>> 0, code, name: this.name, map: TRAIN_MAP, lobby: true, leader: true, hostKey, snapEvery: SNAP_EVERY }));
    this.restarts = 0;
    MAP_IDS.forEach((id, i) => {
      const h = this.make.get(id)();
      if (stagger) h.world.time = (raidTime(h.world) * i) / MAP_IDS.length;
      this.rooms.set(id, h);
    });
    this.rooms.set(ZOMBIE_MAP, this.make.get(ZOMBIE_MAP)());
    for (const id of HEIST_MAPS) this.rooms.set(id, this.make.get(id)());
    this.rooms.set(TRAIN_MAP, this.make.get(TRAIN_MAP)());
    this.links = new Set(); // 還沒決定要做什麼的連線
  }

  // 給 tools/server.mjs 顯示狀態用：所有房間裡的連線
  get sessions() {
    return [...this.rooms.values()].flatMap((h) => [...h.sessions]);
  }

  connect(send, close) {
    const link = { send, close, host: null, sess: null, wait: 0, bad: false };
    // lanhost 斷線時看 badCode（猜錯房號的次數）
    Object.defineProperty(link, 'badCode', { get: () => link.bad || Boolean(link.sess?.badCode) });
    this.links.add(link);
    return link;
  }

  sendTo(link, msg) {
    try {
      link.send(JSON.stringify(msg));
    } catch {
      // 送不出去就算了
    }
  }

  // 回答完就斷線（查詢、重置）
  done(link, msg) {
    if (msg) this.sendTo(link, msg);
    this.links.delete(link);
    link.close();
  }

  message(link, text) {
    if (link.sess) return link.host.message(link.sess, text);
    if (!this.links.has(link)) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return this.done(link);
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return this.done(link);
    // 版本、房號（info、reset 在這裡檢查；hello 交給房間檢查，訊息一樣）
    if (msg.t === 'info' || msg.t === 'reset') {
      if (msg.v !== GAME_VERSION) return this.done(link, { t: 'x', text: `版本不同：伺服器是 ${GAME_VERSION}` });
      if (cleanCode(msg.code) !== this.code) {
        link.bad = true;
        return this.done(link, { t: 'x', text: '房號不對' });
      }
    }
    if (msg.t === 'info') return this.done(link, { t: 'i', v: GAME_VERSION, name: this.name, rooms: [...this.rooms.values()].map((h) => h.roomInfo()) });
    if (msg.t === 'reset') {
      const h = typeof msg.room === 'string' && MAP_IDS.includes(msg.room) ? this.rooms.get(msg.room) : null;
      const err = h ? h.resetRaid() : '這裡不能重置時間';
      return this.done(link, { t: 'rs', ok: !err, text: err ?? `${mapDef(msg.room).name}重新開始了` });
    }
    if (msg.t !== 'hello') return this.done(link);
    const room = typeof msg.room === 'string' && ROOM_IDS.includes(msg.room) ? msg.room : MAP_IDS[0];
    const host = this.rooms.get(room);
    this.links.delete(link);
    link.host = host;
    link.sess = host.connect(link.send, link.close);
    host.message(link.sess, text);
  }

  alive(link) {
    if (link.sess) link.host.alive(link.sess);
  }

  disconnect(link) {
    this.links.delete(link);
    if (link.sess) link.host.disconnect(link.sess);
  }

  kick(link, text) {
    if (link.sess) return link.host.kick(link.sess, text);
    this.done(link, text ? { t: 'x', text } : null);
  }

  tick() {
    // 連上了卻一直不說要做什麼：斷線
    for (const link of [...this.links]) if (++link.wait > HELLO_TIMEOUT * SIM_HZ) this.done(link);
    for (const [id, h] of this.rooms) {
      try {
        h.tick();
      } catch (err) {
        // 這一間的遊戲邏輯出錯：只關這一間（裡面的人算撤離成功），重開一間新的；別的房間照常
        console.error(`${mapDef(id).name}的遊戲邏輯出錯，已經重開這一間`, err);
        try {
          h.end('host');
        } catch {
          // 關的時候又出錯：直接換掉
        }
        this.rooms.set(id, this.make.get(id)(++this.restarts));
      }
    }
  }

  end(reason = 'host') {
    for (const link of [...this.links]) this.done(link);
    for (const h of this.rooms.values()) h.end(reason);
  }
}
