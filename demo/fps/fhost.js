// 第一人稱連線的房主：每張地圖一間。連線、房號、組隊房間、保險、觀戰、重置時間都是原版的（src/net/host.js），
// 殭屍模式一樣照原版：先進房間，隊長按開始，最多 4 個人；死了下一回合回來，全部死掉就結束、回到房間。
// 這裡換掉的是「怎麼跑一步」和「送什麼」：遊戲邏輯用第一人稱的（fsim.js），多送姿勢、有高度的子彈和聲音。
// 只打電腦敵人：大家都是隊友，玩家打不到玩家（world.pve）
import { GLOBAL_EVENTS, GameHost, ID_EVENTS } from '../../src/net/host.js';
import { HELLO_TIMEOUT, INPUT_IDLE, MAX_INFLIGHT, MAX_MSGS_PER_SEC, MSG_BURST, EVQ_MAX, NEXT_RAID_DELAY, SILENT_KICK, SNAP_EVERY, VIEW_RANGE, EVENT_RANGE, cleanCode, cleanName } from '../../src/net/protocol.js';
import { GAME_VERSION, SIM_HZ } from '../../src/config.js';
import { raidEndAt, updateRaid } from '../../src/sim/raid.js';
import { playerHearMul } from '../../src/sim/noise.js';
import { zoneOf } from '../../src/sim/zones.js';
import { carried } from '../../src/sim/insurance.js';
import { MAPS, ZOMBIE_MAP } from '../../src/data/maps.js';
import { DT, NET, PLACES, TUNE } from './fdata.js';
import { hideCases } from './fcase.js';
import { dressHorde, dressPlayer, dressUp, emptyCmd, remember, stepAll } from './fsim.js';
import { cleanCmd, holdCmd, isLocal, mergeCmd, packBody, packEvent, packFlyer, packFoe, packLaser, packSelf } from './fproto.js';

const FAR = { explode: 110, flash: 70, hit: EVENT_RANGE, kill: EVENT_RANGE };
const ALL = new Set([...GLOBAL_EVENTS, 'generatorStart', 'ping']); // 不管多遠都知道（殭屍模式的回合、開門、Boss… 也在裡面）

// 這個事件要不要給他。p：他的角色，at：他在看的人（觀戰的時候是隊友）、w：世界（市區：大樓裡外、不同樓層的聲音聽不到，只有從門口傳過來的）
export function wants(ev, p, at, w = null) {
  if (isLocal(ev) || (ev.echo && ev.id === p.id)) return false;
  if (ev.to !== undefined) return ev.to === p.id;
  if (ALL.has(ev.type)) return true;
  if (ID_EVENTS.has(ev.type)) return ev.id === p.id; // 拿到幾分、買了什麼、自己的提示：只給他
  if (ev.id === p.id || ev.by === p.id) return true;
  if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return false; // 別人的提示、撿到什麼：不用知道
  if (w?.zoneGrid && zoneOf(w, ev.x, ev.y) !== zoneOf(w, at.x, at.y)) return !['heard', 'noise', 'step', 'door', 'shot'].includes(ev.type) && Boolean(w.linked?.(at, ev.x, ev.y, VIEW_RANGE)); // 聲音已經另外傳過來了
  const d = Math.hypot(ev.x - at.x, ev.y - at.y);
  if (ev.type === 'shot') return d <= Math.max(VIEW_RANGE, ev.noise * playerHearMul('gun') + 1);
  if (['heard', 'noise', 'step', 'door'].includes(ev.type)) return d <= Math.max(ev.r ?? 0, 8) * playerHearMul(ev.type === 'step' ? 'step' : ev.kind ?? 'door') + 1;
  return d <= (FAR[ev.type] ?? VIEW_RANGE);
}

const nextSeed = (seed) => (seed * 1103515245 + 12345) >>> 0;
export const ROOMS = [...PLACES, ZOMBIE_MAP]; // 伺服器開哪幾間

export class FpsHost extends GameHost {
  constructor(opt) {
    const horde = opt.map === ZOMBIE_MAP;
    super({ map: PLACES[0], ...opt, mode: 'coop', squads: !horde, lobby: horde, leader: true, snapEvery: opt.snapEvery ?? (horde ? NET.hordeEvery : SNAP_EVERY) });
  }

  newRaid(seed) {
    super.newRaid(seed);
    this.world.pve = true;
    if (this.world.zm) dressHorde(this.world, this.seed, { ...TUNE });
    else {
      hideCases(this.world, this.seed);
      dressUp(this.world, this.seed, { ...TUNE }, null);
    }
    this.pristine = Uint8Array.from(this.world.map.block); // 大樓搬好之後才算「改過哪些格子」（另一邊也會自己搬）
  }

  connect(send, close) {
    const sess = super.connect(send, close);
    sess.last = emptyCmd();
    return sess;
  }

  message(sess, text) {
    if (sess.stage !== 'play' || typeof text !== 'string' || !text.startsWith('{"t":"in"')) return super.message(sess, text);
    if (!this.sessions.has(sess) || sess.tokens < 1) return super.message(sess, text); // 洗版：照原版處理
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return super.message(sess, text);
    }
    sess.tokens -= 1;
    sess.silent = 0;
    const c = cleanCmd(msg.i);
    if (Number.isInteger(msg.q) && msg.q >= 0) c.q = msg.q;
    this.gotSnap(sess, msg.a);
    const { queue } = sess;
    if (queue.length >= 8) queue[queue.length - 1] = mergeCmd(queue[queue.length - 1], c);
    else queue.push(c);
  }

  hello(sess, msg) {
    if (msg.v === GAME_VERSION && msg.fv !== NET.ver) return this.kick(sess, '第一人稱版的版本不同：請大家都更新到同一個版本');
    super.hello(sess, msg);
  }

  spawn(...args) {
    super.spawn(...args);
    dressPlayer(args[0].player);
  }

  // 這一步每個人的操作（逾時、太久沒回應的處理和原版一樣）
  inputs() {
    const cmds = new Map();
    for (const sess of [...this.sessions]) {
      sess.tokens = Math.min(MSG_BURST, sess.tokens + MAX_MSGS_PER_SEC / SIM_HZ);
      if (this.ticks % SIM_HZ === 0) sess.flood = 0;
      if (sess.stage === 'hello' && ++sess.wait > HELLO_TIMEOUT * SIM_HZ) {
        this.kick(sess);
        continue;
      }
      if (sess.stage !== 'play' && sess.stage !== 'lobby') continue;
      if (++sess.silent > SILENT_KICK * SIM_HZ) {
        this.kick(sess, '太久沒有回應，已經斷線');
        continue;
      }
      if (sess.stage === 'lobby') continue;
      let c;
      // 太久沒收到就當成按鍵都放開；只有舉著的手榴彈照舊：放開就是丟出去，網路卡一下不能自己飛出去
      if (!sess.queue.length) c = ++sess.idle > INPUT_IDLE * SIM_HZ ? { ...emptyCmd(), yaw: sess.last.yaw, pitch: sess.last.pitch, throw: sess.last.throw } : holdCmd(sess.last);
      else {
        sess.idle = 0;
        c = sess.queue.shift();
        while (sess.queue.length > 2) c = mergeCmd(c, sess.queue.shift());
        if (Number.isInteger(c.q)) sess.ackIn = c.q;
      }
      sess.last = c;
      cmds.set(sess.id, c);
      // 他開槍的時候，畫面上的敵人是幾步以前的：打不打得中照那時候算，最多 NET.back 步
      const p = this.world.byId.get(sess.id);
      if (p) p.lag = c.view === null || c.view === undefined ? 0 : Math.max(0, Math.min(NET.back, this.world.tick + 1 - c.view));
    }
    return cmds;
  }

  tick() {
    this.ticks++;
    const w = this.world;
    const cmds = this.inputs();
    if (this.phase === 'lobby') return this.tickLobby(); // 殭屍模式：還在房間裡，還沒開始
    if (w.zm && !w.players.length && ![...this.sessions].some((s) => s.stage === 'play')) return this.newRaid(nextSeed(this.seed)); // 大家都走了：回到房間
    if (!w.players.length) {
      // 裡面沒有人：只跑時間（撤離點、火車照時間開關），敵人停著不動，省電腦
      w.tick++;
      w.time += DT;
      updateRaid(w, DT);
      w.events.length = 0;
      w.noises.length = 0;
      w.out.length = 0;
    } else {
      stepAll(w, cmds);
      remember(w);
      for (const p of w.entities) if (p.kind === 'player' && p.dead) p.deadT += DT;
    }
    w.dirty.length = 0; // 畫面用的，房主不用
    if (this.squads) this.tickLobby();
    if (w.time >= (w.zm ? w.zm.overAt ?? Infinity : raidEndAt(w)) + NEXT_RAID_DELAY) return this.nextRaid();
    for (const e of w.out.splice(0)) if (!isLocal(e)) this.evBuf.push(e);
    for (const i of w.map.changes.splice(0)) this.mapBuf.add(i);
    if (this.ticks % this.snapEvery !== 0) return;
    const events = this.evBuf.splice(0);
    const mapIdx = [...this.mapBuf];
    this.mapBuf.clear();
    for (const sess of this.sessions) {
      if (sess.stage !== 'play') continue;
      const p = w.byId.get(sess.id) ?? sess.player;
      const at = this.watched(sess, p) ?? p;
      sess.evq.push(...events.filter((e) => wants(e, p, at, w)));
      // 網路跟不上：這次先不送，事件、地圖改動留著（太多的時候留和他有關的）
      if (sess.evq.length > EVQ_MAX) sess.evq = [...sess.evq.filter((e) => e.to === p.id || e.id === p.id || e.by === p.id).slice(-EVQ_MAX / 2), ...sess.evq.filter((e) => !(e.to === p.id || e.id === p.id || e.by === p.id)).slice(-EVQ_MAX / 2)];
      for (const i of mapIdx) sess.mpq.add(i);
      if (sess.got > 0 && sess.sent - sess.got >= MAX_INFLIGHT) continue;
      const idx = [...sess.mpq];
      sess.mpq.clear();
      this.sendTo(sess, this.snapshot(sess, sess.evq.splice(0), idx.map((i) => [i, w.map.block[i]])));
    }
  }

  // 時間到：還連著的人請他離開，開新的一局（和原版一樣，先斷線再換世界）
  nextRaid() {
    for (const s of [...this.sessions]) {
      if (s.stage !== 'play') continue;
      const { player: p } = s;
      this.sendTo(s, { t: 'end', reason: 'raid', ins: this.claimInsurance(s), res: p?.result?.extracted ? 'x' : p?.dead || p?.result ? 'd' : '' });
      this.disconnect(s);
      s.close();
    }
    this.newRaid(nextSeed(this.seed));
  }

  // 保險：原版只收屍體上、身上的。在局裡換下來丟在地上、放進箱子的也要送回來，隊友拿走的才沒有（拿在他身上，或在他的屍體上）
  claimInsurance(sess) {
    const p = this.world.byId.get(sess.id) ?? sess.player;
    const want = new Set(p?.result?.extracted ? [] : sess.insTokens);
    const back = super.claimInsurance(sess);
    if (p && !p.dead && want.size) { // 活著放棄的：身上的也算（他一走，身上的東西跟著消失）
      for (const it of carried(p)) if (it.ins && want.has(it.ins)) back.push(it.ins);
      sess.insTokens.clear();
    }
    for (const t of back) want.delete(t);
    if (!want.size) return back;
    for (const c of this.world.containers) {
      if (c.kind === 'corpse' && c.entityId !== sess.id && this.world.byId.get(c.entityId)?.kind === 'player') continue;
      for (let i = (c.items?.length ?? 0) - 1; i >= 0; i--) {
        const t = c.items[i]?.ins;
        if (!t || !want.delete(t)) continue;
        back.push(t);
        c.items.splice(i, 1);
        if (i < c.revealed) c.revealed--;
      }
    }
    return back;
  }

  // 延遲：每一則畫面記下幾點送的，他說收到了就知道來回多久（他每一步都會回，比等他的操作處理完準）
  now() {
    return performance.now();
  }
  gotSnap(sess, a) {
    const was = sess.got;
    super.gotSnap(sess, a);
    const at = sess.got > was ? sess.sentAt?.[sess.got % NET.pings] : undefined;
    if (at === undefined) return;
    const ms = Math.min(999, Math.max(0, this.now() - at));
    sess.ping = sess.ping === undefined ? ms : sess.ping + (ms - sess.ping) * 0.15;
  }

  // 大家都是隊友，沒有人要躲著誰：附近的都送
  shownTo() {
    return true;
  }

  snapshot(sess, events, mapChanges) {
    const s = super.snapshot(sess, [], mapChanges);
    const { world } = this;
    (sess.sentAt ??= [])[s.sn % NET.pings] = this.now();
    if (s.sn % NET.pingEvery === 1) s.pg = [...this.sessions].filter((q) => q.stage === 'play' && q.ping !== undefined).map((q) => [q.id, Math.round(q.ping)]);
    delete s.b;
    // 飛著的東西、紅外線換成第一人稱的格式。大家都是隊友，牆後面的也送（撞到牆彈回來的要看得到）
    const mine = world.byId.get(sess.id) ?? sess.player;
    const at = this.watched(sess, mine) ?? mine;
    const near = (x, y) => Math.hypot(x - at.x, y - at.y) <= NET.fly;
    s.th = [];
    s.lz = [];
    const ft = world.throwables.filter((g) => g.owner === sess.id || near(g.x, g.y)).slice(-64).map(packFlyer);
    const fl = (world.lasers ?? []).filter((l) => near(l.x0, l.y0) || near(l.x1, l.y1)).slice(0, 16).map(packLaser);
    if (ft.length) s.ft = ft;
    if (fl.length) s.fl = fl;
    delete s.ev;
    // 一般的殭屍用很短的格式（後面的回合有一兩百隻）
    const full = [];
    const fz = [];
    for (const o of s.e) {
      const z = world.zm ? packFoe(o, world.byId.get(o.i)) : null;
      if (z) fz.push(z);
      else full.push(o);
    }
    s.e = full;
    if (fz.length) s.fz = fz;
    s.fe = full.map((o) => packBody(world.byId.get(o.i)));
    s.fv = events.map(packEvent);
    const p = world.byId.get(sess.id) ?? sess.player;
    if (p && p.eye !== undefined) s.fm = packSelf(p);
    return s;
  }
}

// 伺服器：做好的地圖一張一間，一直開著（介面和原版的 src/net/server.js 一樣，網路的部分在 tools/lanhost.mjs）
export class FpsServer {
  constructor({ seed = 1, code, name = '霧嵐林場第一人稱', hostKey = null }) {
    this.code = code;
    this.name = cleanName(name);
    this.hostKey = hostKey;
    this.seed = seed;
    this.restarts = 0;
    this.links = new Set(); // 還沒決定要做什麼的連線
    this.rooms = new Map();
    for (const id of ROOMS) this.open(id);
  }

  open(map) {
    const { code, name, hostKey } = this;
    this.rooms.set(map, new FpsHost({ map, seed: (this.seed + this.restarts++ * 104729) >>> 0, code, name, hostKey }));
  }

  get sessions() {
    return [...this.rooms.values()].flatMap((h) => [...h.sessions]);
  }

  connect(send, close) {
    const link = { send, close, host: null, sess: null, wait: 0, bad: false };
    Object.defineProperty(link, 'badCode', { get: () => link.bad || Boolean(link.sess?.badCode) }); // lanhost 斷線時看（猜錯房號的次數）
    this.links.add(link);
    return link;
  }

  // 回答完就斷線
  done(link, msg) {
    try {
      if (msg) link.send(JSON.stringify(msg));
    } catch {
      // 送不出去就算了
    }
    this.links.delete(link);
    link.close();
  }

  // 第一則訊息決定要做什麼：info 查詢、reset 重置時間、hello 加入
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
    if (msg.t === 'info' || msg.t === 'reset') {
      if (msg.v !== GAME_VERSION) return this.done(link, { t: 'x', text: `版本不同：伺服器是 ${GAME_VERSION}` });
      if (cleanCode(msg.code) !== this.code) {
        link.bad = true;
        return this.done(link, { t: 'x', text: '房號不對' });
      }
      if (msg.t === 'info') return this.done(link, { t: 'i', v: GAME_VERSION, name: this.name, rooms: [...this.rooms.values()].map((h) => h.roomInfo()) });
      const h = ROOMS.includes(msg.room) ? this.rooms.get(msg.room) : null;
      const err = h ? h.resetRaid() : '沒有這張地圖';
      return this.done(link, { t: 'rs', ok: !err, text: err ?? `${MAPS[msg.room].name}重新開始了` });
    }
    if (msg.t !== 'hello') return this.done(link);
    this.links.delete(link);
    link.host = this.rooms.get(ROOMS.includes(msg.room) ? msg.room : PLACES[0]);
    link.sess = link.host.connect(link.send, link.close);
    link.host.message(link.sess, text);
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
    for (const link of [...this.links]) if (++link.wait > HELLO_TIMEOUT * SIM_HZ) this.done(link);
    for (const [id, host] of this.rooms) {
      try {
        host.tick();
      } catch (err) {
        console.error(`${MAPS[id].name}的遊戲邏輯出錯，已經重開這一局`, err);
        try {
          host.end('host'); // 裡面的人算撤離成功
        } catch {
          // 關的時候又出錯：直接換掉
        }
        this.open(id);
      }
    }
  }

  end(reason = 'host') {
    for (const link of [...this.links]) this.done(link);
    for (const h of this.rooms.values()) h.end(reason);
  }
}
